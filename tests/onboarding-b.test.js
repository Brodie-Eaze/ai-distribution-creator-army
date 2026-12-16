const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { privacy, tokenHash } = require('../backend/lib/security');
const hub = require('../backend/lib/hub');

// Affiliate part B over HTTP: the full journey from application to "all set", the agreement page, the mobile endpoints and the admin
// pages. No real email goes anywhere: the outbox is read from the database and the test send uses a fake transport.
module.exports = async function onboardingBTests(t, { pool, env, server, request, cookies, csrf, applicant, adminLogin }) {
  const p = privacy(env), admin = await adminLogin();
  const sys = server.system;
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const mails = async like => (await pool.query("SELECT * FROM messages WHERE idempotency_key LIKE $1 ORDER BY id", [like])).rows.map(m => ({ ...m, payload: JSON.parse(p.decrypt(m.payload_enc, 'messages.payload_enc')) }));
  const adminPost = (route, body = {}) => request(route, { csrf: admin.key, ...body }, { Cookie: admin.cookie });
  // A refused publish comes back to /admin/agreement with the reason as the page's result line, never an error page.
  const refused = async (body, reason) => {
    const r = await adminPost('/admin/agreement/publish', body);
    assert.equal(r.status, 303); assert.equal(r.headers.get('location'), '/admin/agreement');
    const said = /ca_said=([^;]+)/.exec(r.headers.get('set-cookie') || '')?.[1];
    assert.match(decodeURIComponent(said || ''), reason);
    const html = await (await request('/admin/agreement', undefined, { Cookie: `${admin.cookie}; ca_said=${said}` })).text();
    assert.match(html, /<p class="v-said" role="status"><span>/); assert.match(html.replace(/&#39;/g, "'"), reason);
    assert.doesNotMatch(html, /We could not complete that request/, "no error page");
  };
  const PRICE = /\$\s?6,?997|699700|\bseats?\b|\bbought\b/i, DASH = /[–—]/;
  const visible = html => html.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  let c, session, key, onboardingUrl, api, gateOff;

  await t.test('journey: apply sends a receipt once, approve sends the welcome email once with the one-time link', async () => {
    const email = 'onb-journey@example.test';
    assert.equal((await request('/api/apply', { ...applicant, email })).status, 200);
    const app = await row("SELECT id FROM applications WHERE email_hmac=$1", [p.email(email)]);
    // The receipt is queued after the response, so wait for it.
    let receipt = [];
    for (let i = 0; i < 40 && !receipt.length; i++) { receipt = await mails(`creator.applied:app:${app.id}`); if (!receipt.length) await new Promise(r => setTimeout(r, 50)); }
    assert.equal(receipt.length, 1); assert.equal(receipt[0].payload.to, email); assert.match(receipt[0].payload.subject, /We got your application/);
    const res = await adminPost(`/admin/applications/${app.id}/approve`);
    assert.equal(res.status, 200);
    const page = await res.text();
    onboardingUrl = /data-copy="([^"]*\/start\/[^"]+)"/.exec(page)[1];
    c = await row('SELECT * FROM creators WHERE email_hmac=$1', [p.email(email)]);
    const welcome = await mails(`creator.approved:${c.id}:%`);
    assert.equal(welcome.length, 1, 'one welcome email');
    assert.equal(welcome[0].payload.to, email); assert.equal(welcome[0].payload.subject, "You're in. Here's how to start");
    assert.ok(welcome[0].payload.html.includes(onboardingUrl.replace(/^https?:\/\/[^/]+/, '')), 'the button carries the one-time onboarding link');
    assert.match(welcome[0].payload.html, /Start setup/); assert.ok(welcome[0].payload.body.length > 50);
    assert.equal((await adminPost(`/admin/applications/${app.id}/approve`)).status, 409, 'a second approve is refused');
    assert.equal((await mails(`creator.approved:${c.id}:%`)).length, 1, 'still one email');
  });

  await t.test('journey: the setup page opens on the portal shell, and says the agreement is not available until the owner publishes it', async () => {
    const res = await request(onboardingUrl.replace(/^https?:\/\/[^/]+/, ''));
    assert.equal(res.status, 200);
    session = cookies(res);
    const html = await res.text(); key = csrf(html);
    assert.match(html, /class="cx cxp"/); assert.match(html, /0 of 4 required/); assert.match(html, /start\.css/); assert.match(html, /console\.css/);
    // The page opens on the next step the creator can act on, so step 1 shows only when they choose it.
    assert.match(await (await request('/hub/start?step=agreement', undefined, { Cookie: session })).text(), /The creator agreement is not available yet/);
    assert.doesNotMatch(html, /lawyer|DRAFT|legal review/i, 'the review note is for the owner only');
    assert.doesNotMatch(html, /class="av[^"]*"[^>]*>[A-Z]</, 'no initials avatar');
    assert.doesNotMatch(visible(html), PRICE);
    const ag = await (await request('/hub/agreement', undefined, { Cookie: session })).text();
    assert.match(ag, /not available yet/);
    // The landing footer links to /terms before anything is published: a plain page, not a 404.
    const pending = await request('/terms'); assert.equal(pending.status, 200); const pt = await pending.text(); assert.match(pt, /terms are being finalised/); assert.match(pt, /<body class="terms">/, 'the pending page is dark like the published one');
    // Nothing is published and links are not gated: step 1 is muted "Not available yet", Copy your link is not Locked, and Home asks for the rules check instead.
    assert.match(html, /<em class="st-na">Not available yet<\/em>/); assert.doesNotMatch(html, /Locked/);
    assert.match(html, /Accept the creator agreement<\/span><em class="st-na">Not available yet/); assert.match(html, /Copy your link<\/span><\/a>/, 'an open step carries no status word');
    assert.match(html, /<h2 class="st-gh">Required<\/h2>[\s\S]*<h2 class="st-gh">Optional<\/h2>/); assert.doesNotMatch(html, /Recommended|st-pb/);
    assert.match(html, /<div class="wrap"><div class="st">/, 'the page has the portal side padding');
    const home = await (await request('/hub', undefined, { Cookie: session })).text();
    assert.match(home, /class="v-setup st-strip"/); assert.match(home, /<b class="st-sl">0 of 4 required<\/b>/, 'Home says progress the way the setup page does'); assert.doesNotMatch(home, /Setup: \d of 8/); assert.match(home, /Next: Pass the rules check/); assert.doesNotMatch(home.slice(home.indexOf('st-strip'), home.indexOf('st-strip') + 600), /Accept the creator agreement/);
    const accept = await request('/hub/agreement', { csrf: key, version: '2026-01-01', typed_name: 'Pat Creator', read: 'on', age: 'on', disclosure: 'on', claims: 'on' }, { Cookie: session });
    assert.equal(accept.status, 303); assert.match(accept.headers.get('location'), /err=/, 'nothing to accept yet');
  });

  await t.test('admin: publishing needs the business details and an approval tick, and never invents them', async () => {
    await refused({ approved: 'on', change_summary: 'x' }, /in the business details before publishing/);
    assert.equal((await adminPost('/admin/agreement/business', { legal_entity_name: 'Test Pty Ltd', business_abn: '12345678901', business_address: '1 Test St, Brisbane QLD 4000', business_contact_email: 'legal@example.test' })).status, 400, 'bad ABN check digit');
    assert.equal((await adminPost('/admin/agreement/business', { legal_entity_name: 'Test Pty Ltd', business_abn: '51 824 753 556', business_address: '1 Test St, Brisbane QLD 4000', business_contact_email: 'legal@example.test' })).status, 303);
    await refused({ change_summary: '' }, /Tick the box to confirm/);
    const page = await (await request('/admin/agreement', undefined, { Cookie: admin.cookie })).text();
    assert.match(page, /Needs a lawyer's review/); assert.match(page, /Ready to publish/);
    assert.doesNotMatch(page, /<h1>Creator agreement<\/h1><p>|<p class="v-said" role="note">|Creators must accept again before|<label class="st-r"><span><b>[^<]*<\/b><small>/, 'no subtitle, the draft note is one plain line, rows carry a label only');
    assert.equal((await adminPost('/admin/agreement/publish', { approved: 'on' })).status, 303);
    const v = await row('SELECT * FROM agreement_versions');
    assert.equal(v.material, true); assert.equal(v.body_sha256, crypto.createHash('sha256').update(v.body).digest('hex'));
    assert.match(v.body, /Test Pty Ltd \(ABN 51 824 753 556\)/); assert.doesNotMatch(v.body, /\{\{/); assert.match(v.body, /Queensland, Australia/);
    assert.doesNotMatch(v.body, DASH); assert.doesNotMatch(v.body, PRICE);
    for (let n = 1; n <= 21; n++) assert.match(v.body, new RegExp(`## ${n}\\. `), `clause ${n}`);
    await refused({ approved: 'on', change_summary: 'same' }, /The text is the same as the published version/);
  });

  await t.test('agreement page: branded, summary on top, no draft note, separate unticked boxes, honest accept', async () => {
    const html = await (await request('/hub/agreement', undefined, { Cookie: session })).text();
    assert.match(html, /class="cx cxp"/); assert.match(html, /In short/); assert.ok(html.indexOf('In short') < html.indexOf('The full agreement'));
    assert.doesNotMatch(html, /lawyer|DRAFT|legal review/i); assert.doesNotMatch(visible(html), PRICE);
    const boxes = [...html.matchAll(/<input type="checkbox" name="(\w+)" required>/g)].map(m => m[1]);
    assert.deepEqual(boxes, ['read', 'age', 'disclosure', 'claims']); assert.doesNotMatch(html, /type="checkbox"[^>]*checked/);
    assert.match(html, /\/hub\/agreement\/print/);
    const version = /name="version" value="([^"]+)"/.exec(html)[1];
    const post = body => request('/hub/agreement', { csrf: key, version, ...body }, { Cookie: session });
    assert.equal((await request('/hub/agreement', { version })).status, 404, 'no session');
    assert.equal((await request('/hub/agreement', { version }, { Cookie: session })).status, 403, 'CSRF required');
    for (const bad of [{ typed_name: 'Pat', read: 'on', age: 'on', disclosure: 'on', claims: 'on' }, { typed_name: 'Pat Creator', read: 'on', age: 'on', disclosure: 'on' }, { typed_name: '<b>x</b> y', read: 'on', age: 'on', disclosure: 'on', claims: 'on' }, { typed_name: 'x'.repeat(200) + ' y', read: 'on', age: 'on', disclosure: 'on', claims: 'on' }])
      assert.match((await post(bad)).headers.get('location'), /err=/);
    assert.equal(await row('SELECT count(*)::int n FROM agreement_acceptances WHERE creator_id=$1', [c.id]).then(r => r.n), 0, 'nothing was recorded for a bad submit');
    const ok = { typed_name: 'Pat Creator', read: 'on', age: 'on', disclosure: 'on', claims: 'on' };
    assert.equal((await post(ok)).headers.get('location'), '/hub/start');
    await post(ok);
    const a = await row('SELECT * FROM agreement_acceptances WHERE creator_id=$1', [c.id]);
    assert.equal(a.version, version); assert.equal(a.body_sha256.length, 64); assert.equal(a.ip_hmac.length, 64); assert.equal(a.surface, 'portal'); assert.deepEqual(a.consents, { read: true, age: true, disclosure: true, claims: true });
    assert.equal(p.decrypt(a.typed_name_enc, 'agreement_acceptances.typed_name'), 'Pat Creator'); assert.ok(!JSON.stringify(a).includes('Pat Creator'));
    assert.equal((await pool.query('SELECT count(*)::int n FROM agreement_acceptances WHERE creator_id=$1', [c.id])).rows[0].n, 1, 'a double click is one acceptance');
    await assert.rejects(() => pool.query('UPDATE agreement_acceptances SET surface=$1', ['app']), /append-only/);
    await assert.rejects(() => pool.query('DELETE FROM agreement_versions'), /append-only/);
    const print = await (await request('/hub/agreement/print', undefined, { Cookie: session })).text();
    assert.match(print, /<body class="terms">/); assert.doesNotMatch(print, /class="stp"/); assert.match(print, /data-print/); assert.match(print, /src="\/start\.js"/); assert.match(print, /Accepted by/); assert.equal((await request('/hub/agreement/print')).status, 302);
    const terms = await request('/terms'); assert.equal(terms.status, 200); const tt = await terms.text(); assert.match(tt, /Creator Agreement/); assert.doesNotMatch(tt, /Accepted by/);
  });

  await t.test('journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once', async () => {
    // With "credit only onboarded creators" off (the default) nothing is locked. This journey turns it on, since that is when links wait for steps 1 and 2.
    let html = await (await request('/hub/start?step=links', undefined, { Cookie: session })).text();
    assert.doesNotMatch(html, /Finish steps 1 and 2|Locked/);
    await pool.query("INSERT INTO platform_settings(key,value) VALUES('links_require_onboarding','on') ON CONFLICT(key) DO UPDATE SET value='on'");
    html = await (await request('/hub/start?step=links', undefined, { Cookie: session })).text();
    assert.match(html, /Finish steps 1 and 2 to switch on your links/); assert.match(html, /1 of 4 required/);
    // Locked means locked everywhere: no page, caption or app answer hands the link out early.
    const mdata = require('../backend/lib/mobile-data'), me = () => row('SELECT * FROM creators WHERE id=$1', [c.id]), link = await require('../backend/lib/links').mainUrl(pool, sys.env, await me());
    const opens = async () => { const at = []; for (const u of ['/hub', '/hub/links', '/hub/content', '/hub/kit', '/hub/workshops']) if ((await (await request(u, undefined, { Cookie: session })).text()).includes(link)) at.push(u);
      const m = await mdata.me(sys, await me()); if (m.main_link) at.push('me'); if (JSON.stringify(await mdata.kit(sys, await me(), new URLSearchParams())).includes(link)) at.push('kit'); try { await mdata.links(sys, await me(), new URLSearchParams()); at.push('links'); } catch (e) { assert.equal(e.status, 422); } return at; };
    assert.deepEqual(await opens(), [], 'locked');
    await pool.query("UPDATE platform_settings SET value='off' WHERE key='links_require_onboarding'"); gateOff = await opens();
    await pool.query("UPDATE platform_settings SET value='on' WHERE key='links_require_onboarding'");
    // Order: required steps first.
    const titles = [...html.matchAll(/<span class="st-t">([^<]+)/g)].map(m => m[1]);
    assert.deepEqual(titles.slice(0, 4), ['Accept the creator agreement', 'Pass the rules check', 'Copy your link', 'Payout and tax details']);
    assert.equal((await request('/hub/start/copied', { csrf: key }, { Cookie: session })).status, 200);
    assert.equal((await row('SELECT onboarding_completed_at FROM creators WHERE id=$1', [c.id])).onboarding_completed_at, null);
    const answers = Object.fromEntries(hub.QUIZ.map(([, ok], i) => ['q' + i, ok ? 'yes' : 'no']));
    assert.equal((await request('/hub/rules', { csrf: key, ...answers }, { Cookie: session })).status, 200);
    html = await (await request('/hub/start?step=links', undefined, { Cookie: session })).text();
    assert.doesNotMatch(html, /Finish steps 1 and 2/); assert.match(html, /3 of 4 required/);
    const open = await opens(); assert.ok(open.includes('/hub') && open.includes('me') && open.includes('links'), 'open after steps 1 and 2: ' + open);
    assert.ok(gateOff.includes('/hub') && gateOff.includes('me'), 'the switch off leaves links on from day one: ' + gateOff);
    const bad = await request('/hub/tax', { csrf: key, tax_residency: 'AU', abn: '12345678901', gst_registered: 'no' }, { Cookie: session });
    assert.match(bad.headers.get('location'), /err=/);
    assert.equal((await request('/hub/tax', { csrf: key, tax_residency: 'AU' }, { Cookie: session })).headers.get('location').includes('err='), true, 'ABN or the no-ABN tick is needed');
    assert.equal((await request('/hub/tax', { csrf: key, tax_residency: 'AU', abn: '51 824 753 556', gst_registered: 'yes' }, { Cookie: session })).headers.get('location'), '/hub/start');
    const t1 = await row('SELECT abn_enc,abn_last3,gst_registered FROM creators WHERE id=$1', [c.id]);
    assert.equal(t1.abn_last3, '556'); assert.ok(!t1.abn_enc.includes('51824753556')); assert.equal(p.decrypt(t1.abn_enc, `creators.abn:${c.id}`), '51824753556'); assert.equal(t1.gst_registered, true);
    assert.equal((await row('SELECT onboarding_completed_at FROM creators WHERE id=$1', [c.id])).onboarding_completed_at, null, 'payout details still open');
    await request('/hub/start/payout', { csrf: key, account_name: 'Pat Creator', bsb: '062000', account_number: '12345678' }, { Cookie: session });
    const done = await row('SELECT onboarding_completed_at FROM creators WHERE id=$1', [c.id]);
    assert.ok(done.onboarding_completed_at, 'steps 1 to 4 are done');
    for (let n = 0; n < 3; n++) await request('/hub/start', undefined, { Cookie: session });
    const all = await mails(`onb:${c.id}:done`);
    assert.equal(all.length, 1, 'one You are all set email'); assert.equal(all[0].payload.subject, "You're all set"); assert.match(all[0].payload.body, /#ad/);
    assert.equal((await pool.query("SELECT count(*)::int n FROM events WHERE type='creator.onboarded' AND creator_id=$1", [c.id])).rows[0].n, 1);
    html = await (await request('/hub/start', undefined, { Cookie: session })).text();
    assert.match(html, /You&rsquo;re all set/); assert.match(html, /href="\/hub">Go to Home</); assert.match(html, /data-copy="[^"]+">Copy my link</);
    assert.match(html, /<details class="fin-meter"><summary><span class="fin-seg" aria-hidden="true">(<i( class="on")?><\/i>){8}<\/span><span>\d of 8 steps done<\/span><\/summary>/);
    // Optional steps still open are listed with their own action, not hidden: Get the app goes straight to /get-app.
    assert.match(html, /<h2 class="st-gh">Optional<\/h2><div class="fin-tiles">/); assert.match(html, />Get the app<\/a><a class="kb kb-g kb-s" href="\/get-app">Download the app<\/a>/);
    assert.doesNotMatch(html, /st-dot/);
    // Step 8 is optional: setup is complete with it still open, and its one button goes to /get-app, never the /app/ preview build.
    const app = await (await request('/hub/start?step=app', undefined, { Cookie: session })).text();
    assert.match(app, /Setup complete/); assert.match(app, /<a class="kb kb-p" href="\/get-app">Download the app<\/a>/);
    assert.doesNotMatch(app, /href="[^"]*\/app\/"/); assert.doesNotMatch(app, /st-qr/, 'no QR while no store link is set');
    const store = await request('/get-app', undefined, { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' });
    assert.equal(store.status, 200, 'no store link set: no redirect'); assert.match(await store.text(), /href="\/app\/">Open the web app</);
    // creator-lifecycle.md 3: with the gate on, a creator who accepted the published agreement and passed the rules is credited.
    await request('/c/' + c.code, undefined, { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15' });
    assert.equal((await row('SELECT filter_reason FROM clicks WHERE creator_id=$1 ORDER BY id DESC LIMIT 1', [c.id])).filter_reason, null, 'the click counts');
    await pool.query("DELETE FROM platform_settings WHERE key='links_require_onboarding'");
  });

  await t.test('profile, password and tenancy: forms save only for the signed in creator', async () => {
    const other = await row("SELECT id FROM creators WHERE id<>$1 ORDER BY id LIMIT 1", [c.id]);
    const before = await row('SELECT niche,bio FROM creators WHERE id=$1', [other.id]);
    const res = await request('/hub/profile', { csrf: key, creator_id: other.id, display_name: 'Pat C', niche: 'Small business tips', bio: 'x'.repeat(100) }, { Cookie: session });
    assert.equal(res.status, 303);
    // No photo yet: what was typed is saved, and the step says the photo is what is missing instead of closing silently.
    assert.match(decodeURIComponent(res.headers.get('location')), /step=profile&err=Saved\. Add a photo to finish this step\./);
    assert.deepEqual(await row('SELECT niche,bio FROM creators WHERE id=$1', [other.id]), before);
    assert.equal((await row('SELECT niche FROM creators WHERE id=$1', [c.id])).niche, 'Small business tips');
    assert.match((await request('/hub/profile', { csrf: key, display_name: 'Pat C', niche: 'n'.repeat(61) }, { Cookie: session })).headers.get('location'), /err=/);
    assert.match((await request('/hub/profile', { csrf: key, display_name: 'Pat C', niche: 'ok', bio: 'b'.repeat(281) }, { Cookie: session })).headers.get('location'), /err=/);
    assert.match((await request('/hub/start/password', { csrf: key, password: 'short', confirm: 'short' }, { Cookie: session })).headers.get('location'), /err=/);
    assert.equal((await request('/hub/start/password', { csrf: key, password: 'a long enough password', confirm: 'a long enough password' }, { Cookie: session })).headers.get('location'), '/hub/start');
    const html = await (await request('/hub/start?step=profile', undefined, { Cookie: session })).text();
    assert.match(html, /Small business tips/); assert.doesNotMatch(visible(html), PRICE);
    assert.match(html, /<input id="photo" name="photo" type="file"[^>]* required>/, 'the photo is marked required while there is none');
  });

  await t.test('mobile: GET /onboarding matches the portal, accept and profile and tax work, an old creator needs the new version', async () => {
    const tokenValue = crypto.randomBytes(32).toString('base64url'), cr = await row('SELECT * FROM creators WHERE id=$1', [c.id]);
    await pool.query('INSERT INTO mobile_sessions(creator_id,token_hash,binding,device_label) VALUES($1,$2,$3,$4)', [c.id, tokenHash(tokenValue), cr.dashboard_token_hash, 'test']);
    api = (path, body, method) => fetch(`http://127.0.0.1:${server.address().port}/api/m/v1${path}`, { method: method || (body === undefined ? 'GET' : 'POST'), headers: { authorization: 'Bearer ' + tokenValue, 'content-type': 'application/json', 'x-real-ip': '192.0.2.77' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const ob = await (await api('/onboarding')).json();
    assert.equal(ob.complete, true); assert.equal(ob.total, 8); assert.deepEqual(ob.steps.slice(0, 4).map(s => s.key), ['agreement', 'rules', 'links', 'payout']);
    assert.equal(ob.done, (await (await request('/hub/start', undefined, { Cookie: session })).text()).match(/(\d) of 8 steps done/)[1] * 1, 'portal and app agree');
    const me = await (await api('/me')).json();
    assert.deepEqual(me.path.steps.map(s => [s.key, s.title, s.done]), ob.steps.map(s => [s.key, s.title, s.done]), 'GET /me path is the same setup model');
    assert.equal(me.path.done, ob.done); assert.equal(me.path.of, ob.total);
    const ag = await (await api('/onboarding/agreement')).json();
    assert.equal(ag.accepted, true); assert.equal(ag.consents.length, 4); assert.ok(ag.summary_markdown.includes('You earn'));
    assert.equal((await api('/agreement/accept', { version: ag.version, typed_name: 'Pat Creator', consents: { read: true } })).status, 400, 'missing ticks are refused');
    assert.equal((await api('/me/profile', { niche: 'Money tips', bio: 'Hello' }, 'PATCH')).status, 200);
    assert.equal((await row('SELECT niche FROM creators WHERE id=$1', [c.id])).niche, 'Money tips');
    assert.equal((await api('/me/tax', { tax_residency: 'other' }, 'PATCH')).status, 200);
    assert.equal((await row('SELECT tax_residency,abn_enc FROM creators WHERE id=$1', [c.id])).abn_enc, null);
    assert.equal((await api('/me/tax', { tax_residency: 'AU', abn: '11111111111', gst_registered: 'no' }, 'PATCH')).status, 400);
    assert.deepEqual(Object.keys(await (await fetch(`http://127.0.0.1:${server.address().port}/api/m/v1/auth/agreement`)).json()), ['text_markdown']);
  });

  await t.test('creator copy: rendered portal pages and app responses never say seat or sale, a price, or the rate', async () => {
    const BANNED = /\b(seats?|sales?)\b/i, RATE = /\b\d+(\.\d+)?\s?%/;
    const agents = new RegExp(require('../apps/creator-portal/backend/path-views').agents.map(([a]) => a).join('|'), 'g');
    const text = html => visible(html).replace(/<[^>]+>/g, ' ').replace(agents, '');
    // The agreement and setup pages never state the rate either (owner decision 14 Dec 2026).
    for (const route of ['/hub', '/hub/content', '/hub/training', '/hub/results', '/hub/leaderboard', '/hub/payouts', '/hub/settings', '/hub/rules', '/hub/links', '/hub/drop', '/hub/hooks', '/hub/offer', '/hub/start', '/hub/start?step=links', '/hub/agreement']) {
      const res = await request(route, undefined, { Cookie: session });
      assert.equal(res.status, 200, route);
      const t = text(await res.text());
      assert.doesNotMatch(t, BANNED, route); assert.doesNotMatch(t, PRICE, route); assert.doesNotMatch(t, DASH, route);
      if (!/\/hub$|results|links/.test(route)) assert.doesNotMatch(t, RATE, route);
    }
    for (const route of ['/me', '/home', '/onboarding', '/onboarding/rules', '/kit', '/content/drop', '/content/hooks', '/content/offer', '/lessons', '/leaderboard', '/notifications', '/results', '/notification-preferences']) {
      const res = await api(route);
      if (res.status === 404) continue;
      assert.equal(res.status, 200, route);
      // Every string the app shows: values with a space in them. Keys and enum values ('sale') are not copy.
      const words = [], walk = v => typeof v === 'string' ? / /.test(v) && words.push(v) : v && typeof v === 'object' && Object.values(v).forEach(walk);
      walk(await res.json());
      const t = words.join('\n').replace(agents, '');
      assert.doesNotMatch(t, BANNED, route); assert.doesNotMatch(t, PRICE, route); assert.doesNotMatch(t, DASH, route);
    }
  });

  await t.test('agreement versions: a material version is announced once to every creator and must be re-accepted, a plain one is not', async () => {
    const creators = (await pool.query("SELECT id FROM creators WHERE status='active'")).rows.length;
    const draft = (await (await request('/admin/agreement', undefined, { Cookie: admin.cookie })).text()).match(/<textarea[^>]*>([\s\S]*?)<\/textarea>/)[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    assert.equal((await adminPost('/admin/agreement/save', { body: draft.replace('We do not promise any earnings', 'We make no promise of any earnings') })).status, 303);
    assert.equal((await adminPost('/admin/agreement/publish', { approved: 'on', change_summary: 'Wording change.' })).status, 303, 'a plain version');
    assert.equal((await pool.query("SELECT count(*)::int n FROM messages WHERE idempotency_key LIKE 'creator.agreement_updated:%'")).rows[0].n, creators, 'every creator is told');
    const std = await require('../backend/lib/agreement').standing(pool, c.id);
    assert.equal(std.ok, true, 'a non material change does not lock links'); assert.equal(std.onCurrent, false);
    assert.equal((await adminPost('/admin/agreement/save', { body: draft.replace('Queensland, Australia', 'Queensland, Australia (updated)') })).status, 303);
    await refused({ approved: 'on', material: 'on', change_summary: 'Governing law wording.', effective_at: '2020-01-01' }, /A material change needs at least \d+ days' notice/);
    const soon = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10);
    assert.equal((await adminPost('/admin/agreement/publish', { approved: 'on', material: 'on', change_summary: 'Governing law wording.', effective_at: soon })).status, 303);
    const s2 = await require('../backend/lib/agreement').standing(pool, c.id);
    assert.equal(s2.ok, true, 'links keep crediting until the effective date'); assert.ok(s2.pending, 'the page shows a pending update');
    const start = await (await request('/hub/start?step=agreement', undefined, { Cookie: session })).text();
    assert.match(start, /A new version takes effect on/);
  });

  await t.test('admin emails: list, preview, test send goes only to the owner, nothing in demo mode, double click is one send', async () => {
    const list = await (await request('/admin/emails', undefined, { Cookie: admin.cookie })).text();
    assert.match(list, /creator\.approved/); assert.match(list, /registrant\.confirmed/); assert.match(list, /owner\.zoom_registration_failed/);
    const page = await (await request('/admin/emails/creator.approved', undefined, { Cookie: admin.cookie })).text();
    assert.match(page, /Send test to me/); assert.match(page, /preview\.html/);
    assert.doesNotMatch(page, /<h1>[^<]*<\/h1><p>|Test sends are switched off|An account email\. It cannot|Has an unsubscribe line/, 'the template page has no subtitle or demo line');
    // The whole row opens the preview, the key is secondary text, and nothing is inline (CSP style-src 'self').
    assert.match(list, /<a class="v-row v-em go" href="\/admin\/emails\/creator\.approved">/); assert.doesNotMatch(list, /<table/);
    for (const html of [list, page, await (await request('/admin/agreement', undefined, { Cookie: admin.cookie })).text()]) assert.doesNotMatch(html, /\sstyle="/);
    assert.match(await (await request('/admin/agreement', undefined, { Cookie: admin.cookie })).text(), /id="s-ag"/);
    const frame = await request('/admin/emails/creator.approved/preview.html', undefined, { Cookie: admin.cookie });
    assert.equal(frame.status, 200); assert.match(frame.headers.get('content-security-policy'), /'unsafe-inline'/); assert.match(await frame.text(), /<table/);
    assert.equal((await request('/admin/emails/creator.approved/preview.html')).status, 302, 'admin only');
    assert.equal((await request('/admin/emails/nope.x/preview.html', undefined, { Cookie: admin.cookie })).status, 404);
    assert.equal((await request('/admin/emails/creator.approved/test', {}, { Cookie: admin.cookie })).status, 403, 'CSRF');
    await pool.query("INSERT INTO platform_settings(key,value) VALUES('owner_notify_email','owner@example.test') ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value");
    const sent = []; sys.mailSenders = { email: { send: async m => { sent.push(m); return {}; } } };
    try {
      env.DEMO_MODE = '1';
      assert.equal((await adminPost('/admin/emails/creator.approved/test')).status, 303); assert.equal(sent.length, 0, 'demo mode sends nothing');
      delete env.DEMO_MODE;
      await adminPost('/admin/emails/creator.approved/test'); await adminPost('/admin/emails/creator.approved/test');
      assert.equal(sent.length, 1, 'a double click is one email, and no other queued email is flushed'); assert.equal(sent[0].to, 'owner@example.test'); assert.match(sent[0].subject, /^\[Test\] /);
      assert.ok(sent[0].html.includes('<table') && sent[0].body.length > 20);
      assert.equal((await adminPost('/admin/emails/not.real/test')).status, 404);
    } finally { delete sys.mailSenders; delete env.DEMO_MODE; }
    assert.ok((await pool.query("SELECT 1 FROM admin_audit WHERE action='email test sent'")).rows.length >= 1, 'logged');
  });

  await t.test('admin console: creators list and profile show onboarding, and the stuck list names the step', async () => {
    const list = await (await request('/admin/creators', undefined, { Cookie: admin.cookie })).text();
    assert.match(list, /Done|\d of 8/);
    const profile = await (await request(`/admin/creators/${c.id}`, undefined, { Cookie: admin.cookie })).text();
    assert.match(profile, /Setup: \d of 8/); assert.match(profile, /Tax details on file/); assert.doesNotMatch(profile, /51824753556|51 824 753 556/);
  });
};
