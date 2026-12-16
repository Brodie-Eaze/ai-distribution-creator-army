const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const hub = require('../backend/lib/hub');
const links = require('../backend/lib/links');
const payouts = require('../backend/lib/payouts');
const creatorSession = require('./creator-session');

// The journey audit of 15 Dec: one number per fact on every surface, refunds never celebrated, every visible control works.
module.exports = async function journeyAuditTests(t, { pool, env, server, request, cookies, csrf, applicant, stripe, charge, adminLogin }) {
  const p = privacy(env), store = new Store(pool, p), DAY = 86400000, system = server.system;
  const make = async email => store.approve((await store.apply(cleanApplication({ ...applicant, email }), 'test-ip')).id);
  const session = async c => { const cookie = await creatorSession(pool, env, c.dashboard); return { cookie, key: csrf(await (await request('/hub', undefined, { Cookie: cookie })).text()) }; };
  const get = async (route, s) => (await request(route, undefined, { Cookie: s.cookie })).text();
  const data = require('../apps/creator-portal/backend/portal-data');
  const cr = async c => store.decode((await pool.query('SELECT * FROM creators WHERE id=$1', [c.creator.id])).rows[0]);
  // A seat sale credited to c: a click carrying the buyer's email, then the Stripe charge.
  const sale = async (c, tag, buyer, created = Date.now()) => {
    await pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,email_hmac,ts) VALUES($1,$2,'ip','','{}',$3,$4)", [c.creator.id, 'ja-' + tag, p.email(buyer), new Date(created - DAY)]);
    assert.equal((await stripe('evt_ja_' + tag, 'charge.succeeded', { ...charge, id: 'ch_ja_' + tag, created: Math.floor(created / 1000), billing_details: { email: buyer } })).status, 200);
  };
  const minimum = v => pool.query("INSERT INTO platform_settings(key,value) VALUES('payout_minimum_cents',$1) ON CONFLICT (key) DO UPDATE SET value=$1", [v]);

  await t.test('audit 1, 2: a refund before payout is never celebrated; the bell and Results show the reversal', async () => {
    const c = await make('ja-refund@example.test'), s = await session(c);
    await sale(c, 'refund', 'ja-refund-buyer@example.test');
    assert.match(await get('/hub', s), /A referral joined as a partner/, 'the sale shows before the refund');
    assert.equal((await stripe('evt_ja_refund_r', 'charge.refunded', { ...charge, id: 'ch_ja_refund', created: Math.floor(Date.now() / 1000), billing_details: { email: 'ja-refund-buyer@example.test' }, amount_refunded: charge.amount })).status, 200);
    const home = await get('/hub', s);
    assert.doesNotMatch(home, /A referral joined as a partner/, 'a fully refunded referral is not "joined"');
    assert.doesNotMatch(home, /You earned \$0\.00|\$0\.00 on hold/, 'nothing celebrates a zero');
    assert.match(home, /A commission was reversed/, 'the bell says what happened');
    assert.equal(await data.celebration(pool, await cr(c)), null, 'no celebration');
    const report = await require('../backend/lib/portal').report(pool, c.creator.id, new URLSearchParams('range=30'));
    const rev = report.events.filter(e => e.kind === 'reversal');
    assert.equal(rev.length, 1, 'Results activity carries the reversal line');
    assert.ok(Number(rev[0].amount) < 0);
  });

  await t.test('audit 3, 20: the payout minimum holds for requests and owner payouts; a cancelled request reaches the bell', async () => {
    const c = await make('ja-min@example.test'), s = await session(c);
    await sale(c, 'min', 'ja-min-buyer@example.test', Date.now() - 30 * DAY);
    await pool.query("UPDATE commissions SET payable_at=now()-interval '1 day',review_status='clear' WHERE creator_id=$1", [c.creator.id]);
    await pool.query("UPDATE payments SET fee_pending=false WHERE id IN (SELECT payment_id FROM commissions WHERE creator_id=$1)", [c.creator.id]);
    await pool.query("UPDATE creators SET payout_details_enc='v2:x',payout_method='bank',payout_last3='123' WHERE id=$1", [c.creator.id]);
    await minimum('5000');
    try {
      const en = await payouts.earnings(pool, await cr(c));
      assert.ok(en.totals.available > 0 && en.totals.available < 5000, 'a small amount is ready');
      assert.equal(en.canRequest, false, 'Request payout is off under the minimum');
      assert.match(en.short, /^Payouts start at \$50\.00\. You have \$\d+\.\d\d ready\.$/);
      assert.equal(payouts.belowMinimum(1200, 5000, true), 'Payouts start at $50.00. You have $12.00 ready after what you owe.', 'netted only says so when something is owed');
      assert.match(await get('/hub/payouts', s), /Payouts start at \$50\.00/);
      await assert.rejects(payouts.requestPayout(pool, c.creator.id), e => e.status === 409 && /Payouts start at \$50\.00/.test(e.publicMessage));
      await assert.rejects(payouts.payAll(pool, c.creator.id, 'BANK-1'), e => e.status === 409 && /payout minimum\. Nothing was recorded\./.test(e.publicMessage));
      assert.equal((await pool.query('SELECT count(*)::int n FROM payout_requests WHERE creator_id=$1', [c.creator.id])).rows[0].n, 0);
    } finally { await minimum('0'); }
    const req = await payouts.requestPayout(pool, c.creator.id);
    await payouts.cancel(pool, req.id, 'Your bank details bounced. Please check them.');
    assert.ok((await pool.query('SELECT cancelled_at FROM payout_requests WHERE id=$1', [req.id])).rows[0].cancelled_at, 'the cancel time is kept');
    assert.match(await get('/hub', s), /Your payout request was cancelled<\/b> · Your bank details bounced/);
  });

  // A creator with commission past its hold, fees confirmed and bank details on file: everything payAll would record.
  const ready = async (email, tag, count = 1) => {
    const c = await make(email);
    for (let i = 0; i < count; i++) await sale(c, `${tag}${i}`, `${tag}${i}-buyer@example.test`, Date.now() - 30 * DAY);
    await pool.query("UPDATE commissions SET payable_at=now()-interval '1 day',review_status='clear' WHERE creator_id=$1", [c.creator.id]);
    await pool.query('UPDATE payments SET fee_pending=false WHERE id IN (SELECT payment_id FROM commissions WHERE creator_id=$1)', [c.creator.id]);
    await pool.query("UPDATE creators SET payout_details_enc='v2:x',payout_method='bank',payout_last3='123' WHERE id=$1", [c.creator.id]);
    return c;
  };

  await t.test('review 6: the owner console shows a balance under the minimum as waiting, with no pay control, outside To pay', async () => {
    const c = await ready('ja-below@example.test', 'below'), id = String(c.creator.id);
    await minimum('5000');
    try {
      const g = (await hub.pendingPayouts(store)).find(r => String(r.creator_id) === id);
      assert.ok(g.payable > 0 && g.payable < 5000); assert.equal(g.below, true);
      const d = require('../backend/lib/console-data'), q = await d.toPay(system);
      assert.ok(!q.payable.some(r => String(r.creator_id) === id), 'not in To pay'); assert.ok(q.below.some(r => String(r.creator_id) === id));
      const o = await d.owed(system); assert.equal(o.ready, q.open.filter(r => r.currency === 'aud').reduce((n, r) => n + Number(r.amount_cents), 0) + q.payable.reduce((n, r) => n + r.payable, 0));
      const page = await require('../backend/lib/console-pages').payoutsPage(system);
      assert.ok(!page.pay.some(r => r.creatorId === id), 'no pay row'); assert.ok(page.below.some(r => r.creatorId === id));
      const { cookie } = await adminLogin(), html = await (await request('/admin/payouts', undefined, { Cookie: cookie })).text();
      assert.match(html, /Below the \$50\.00 minimum/); assert.doesNotMatch(html, new RegExp(`data-post="/admin/creators/${id}/pay"`), 'no pay checkbox');
      const classic = require('../apps/admin-portal/backend/admin-views').payouts([{ ...g, name: 'Below', code: 'x' }], 'k', [], new URLSearchParams('tab=pending'));
      assert.match(classic, /Below the \$50\.00 minimum/); assert.doesNotMatch(classic, new RegExp(`/admin/creators/${id}/pay`));
      const csv = await (await request('/admin/payouts.csv', undefined, { Cookie: cookie })).text();
      assert.ok(!csv.includes(g.code), 'the payouts export leaves out a balance under the minimum');
    } finally { await minimum('0'); }
    assert.equal((await hub.pendingPayouts(store)).find(r => String(r.creator_id) === id).below, false, 'over the minimum it is payable again');
  });

  await t.test('review 7: pay all applies the A$ minimum to AUD only and records the other currency', async () => {
    const c = await ready('ja-usd@example.test', 'usd', 2);
    const { rows: [one] } = await pool.query('SELECT payment_id FROM commissions WHERE creator_id=$1 ORDER BY id LIMIT 1', [c.creator.id]);
    await pool.query("UPDATE payments SET currency='usd' WHERE id=$1", [one.payment_id]);
    await minimum('5000');
    try { await payouts.payAll(pool, c.creator.id, 'BANK-USD'); } finally { await minimum('0'); }
    const paid = (await pool.query('SELECT currency FROM payout_requests WHERE creator_id=$1', [c.creator.id])).rows.map(r => r.currency);
    assert.deepEqual(paid, ['usd'], 'the USD group is recorded; the short AUD group waits');
    assert.equal((await pool.query("SELECT count(*)::int n FROM commissions WHERE creator_id=$1 AND status='pending'", [c.creator.id])).rows[0].n, 1);
  });

  await t.test('review nice: app earnings lines have unique ids when a partly reversed payment is clawed back too', async () => {
    const c = await make('ja-feed@example.test');
    await sale(c, 'feed', 'ja-feed-buyer@example.test');
    const { rows: [k] } = await pool.query("UPDATE commissions SET reversed_amount=1 WHERE creator_id=$1 RETURNING payment_id", [c.creator.id]);
    await pool.query("INSERT INTO commissions(payment_id,creator_id,amount,status,ts) VALUES($1,$2,-1,'clawback_owed',now())", [k.payment_id, c.creator.id]);
    const ids = (await require('../backend/lib/mobile-data').earnings(system, await cr(c), new URLSearchParams())).seat_sales.map(l => l.id);
    assert.equal(ids.length, 3); assert.equal(new Set(ids).size, ids.length, ids.join(', '));
  });

  await t.test('audit 4, 17: one code and one main link everywhere; the old code keeps crediting; Results and Links show the same address', async () => {
    const c = await make('ja-link@example.test'), s = await session(c), me = await cr(c);
    const slug = await links.publicSlug(pool, me), main = await links.mainUrl(pool, env, me);
    assert.notEqual(slug, me.code, 'this creator has a link name and an older code');
    assert.equal(main, `${env.PUBLIC_URL}/c/${slug}`);
    const x = await data.context(system, me, await data.kit(system, me, await hub.postStats(pool, me.id)));
    assert.equal(x.link, main, 'portal top bar');
    assert.equal((await require('../backend/lib/mobile-data').me(system, me)).main_link, main, 'app');
    assert.equal((await require('../backend/lib/mobile-data').me(system, me)).code, slug, 'app code');
    assert.equal((await require('../backend/lib/mobile-data').me(system, { ...me, photo_url: '/media/p.jpg' })).photo_url, new URL('/media/p.jpg', env.PUBLIC_URL).href, 'the app gets a full photo address');
    const settings = await get('/hub/settings', s);
    assert.match(settings, new RegExp(`Creator code</b><small>${slug}</small>`)); assert.ok(!settings.includes(me.code), 'the older code is never shown');
    assert.ok([302, 303].includes((await request(`/c/${me.code}`)).status), 'the older code still resolves');
    const link = await links.createLink(pool, me.id, { source: 'tiktok', label: 'TikTok bio' });
    const shown = (await links.creatorLinks(pool, me, env)).links.find(l => String(l.id) === String(link.id)).url;
    assert.equal(shown, `${env.PUBLIC_URL}/c/${slug}/${link.campaign}`);
    const results = await get('/hub/results', s);
    assert.ok(results.includes(shown), 'Results shows the /hub/links address'); assert.doesNotMatch(results, /utm_campaign=/);
  });

  await t.test('review 3: a link name equal to another creator\'s code is refused, so their old links stay theirs', async () => {
    const a = await cr(await make('ja-code-a@example.test')), b = await make('ja-code-b@example.test');
    for (const slug of [a.code.toLowerCase(), a.code.toUpperCase()])
      await assert.rejects(links.changeSlug(pool, { creatorId: b.creator.id, slug, by: 'owner', actor: 'owner' }), e => e.status === 409 && /not available/.test(e.publicMessage));
    assert.equal((await links.resolveCreator(pool, a.code)).creator.id, a.id, '/c/<old code> still credits its owner');
  });

  await t.test('audit 5: a typed code signs up on the main link in the app and on the web, with no rate over 100', async () => {
    const c = await make('ja-typed@example.test'), me = await cr(c);
    for (const email of ['ja-t1@example.test', 'ja-t2@example.test']) await pool.query("INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,cookie_id,attributed_at) VALUES($1,$2,$3,'ip',$4,now())", [me.id, p.email(email), p.encrypt('{}', 'registrations.payload_enc'), 'ja-typed-' + email]);
    await pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,ts) VALUES($1,'ja-typed-click','ip','','{}',now())", [me.id]);
    const app = (await links.creatorLinks(pool, me, env)).links.find(l => l.is_default);
    const web = (await require('../backend/lib/portal').report(pool, me.id, new URLSearchParams('range=30'))).links;
    assert.equal(app.registrations, 2, 'the app counts typed-code sign-ups on the main link');
    assert.equal(app.clicks, 1);
    const webMain = web.find(l => l.is_default) || web[0];
    assert.equal(webMain.registrations, app.registrations, 'web and app agree');
    assert.equal(webMain.conversion, null, 'no rate when sign-ups outnumber clicks');
    assert.doesNotMatch(await get('/hub/links', await session(c)), /200 per 100 clicks|[1-9]\d{2,}%/);
  });

  await t.test('audit 6: one kit for the nav, the bell, the web kit and the app; text pieces count as text in the console', async () => {
    const c = await make('ja-kit@example.test'), me = await cr(c);
    const text = await hub.saveItem(pool, 'content', { title: 'Text only piece', body: 'Plain words', platform: 'any', item_type: 'caption', published: 'on' });
    const hook = await hub.saveItem(pool, 'content', { title: 'A hook', body: 'Hook words', platform: 'any', item_type: 'hook', published: 'on' });
    const web = await data.kit(system, me, await hub.postStats(pool, me.id));
    const app = (await require('../backend/lib/mobile-data').kit(system, me, new URLSearchParams())).items;
    assert.deepEqual(app.map(i => String(i.id)).sort(), web.map(i => String(i.id)).sort(), 'the app and the web show the same pieces');
    assert.ok(web.some(i => String(i.id) === String(text)), 'a text piece is a kit piece'); assert.ok(!web.some(i => String(i.id) === String(hook)), 'a hook is not');
    const fresh = web.filter(i => +new Date(i.created) > Date.now() - 7 * DAY).length;
    const html = await get('/hub', await session(c));
    assert.match(html, new RegExp(`<span class="tip">Content kit</span><span class="ri-n">${fresh}</span>`), 'nav badge');
    if (fresh) assert.match(html, new RegExp(`${fresh} new (piece|pieces)`), 'bell kit line counts the same pieces');
    const { contentPage } = require('../apps/admin-portal/backend/console-views-more');
    const page = contentPage([{ id: '1', title: 'a', type: 'caption', visible: true }, { id: '2', title: 'b', type: 'image', visible: true }, { id: '3', title: 'c', type: 'reel', visible: true }], 'x', '');
    assert.match(page, /Images <span>1<\/span>/); assert.match(page, /Text <span>1<\/span>/); assert.match(page, /Reels <span>1<\/span>/);
    await pool.query('UPDATE hub_items SET deleted_at=now() WHERE id=ANY($1::bigint[])', [[text, hook]]);
  });

  await t.test('audit 9: Forgot password sends a sign-in email, or says plainly that email is not set up', async () => {
    // Covered over HTTP in journeys-portal ("journey sign-in"); here the template stays a sign-in email.
    const T = require('../backend/lib/mail-templates'), out = T.compose('creator.signin', T.sample(), { origin: 'https://app.example.com' });
    assert.match(out.html, /start\/sample-token\?next=hub/); assert.doesNotMatch(out.text, /setup|how to start/i);
  });

  await t.test('review 4, 5: a login page sign-in link works once for 30 minutes and leaves the welcome link working', async () => {
    const fresh = await make('ja-signin@example.test'), welcome = `/start/${fresh.onboarding}`;
    const one = await store.signinLink(fresh.creator.id);
    const page = await request(`/start/${one.signin}?next=hub`);
    assert.equal(page.status, 200); assert.match(await page.text(), new RegExp(`action="/start/${one.signin}" method="post"`), 'opening the link only shows a Sign in button');
    const opened = cookies(page); assert.match(opened, /ca_signin=/);
    assert.equal((await request(`/start/${one.signin}?next=hub`)).status, 200, 'a mail scanner opening the link first does not spend it');
    assert.equal((await request(`/start/${one.signin}`, {})).status, 403, 'a form posted from another site, without the page cookie, cannot spend it');
    const hop = await request(`/start/${one.signin}`, {}, { Cookie: opened });
    assert.equal(hop.status, 302); assert.equal(hop.headers.get('location'), '/start?next=hub', 'a creator not set up goes back into setup');
    const cookie = cookies(hop); assert.match(cookie, /ca_creator=/);
    assert.match(await (await request('/start?next=hub', undefined, { Cookie: cookie })).text(), /\d of 4 required|Setup complete|all set/, 'signed in on the setup page');
    assert.equal((await request(`/start/${one.signin}`, {}, { Cookie: opened })).status, 404, 'the second use is refused');
    const spent = await request(`/start/${one.signin}?next=hub`);
    assert.equal(spent.status, 404); assert.match(await spent.text(), /This link has expired\.<\/h1><a class="er-btn" href="\/login">Sign in<\/a>/, 'and the spent link says how to get a new one: one line, one button, no subtitle');
    assert.equal((await request(welcome)).status, 200, 'the welcome link still works');
    const late = await store.signinLink(fresh.creator.id), lateCookie = cookies(await request(`/start/${late.signin}`));
    await pool.query("UPDATE creators SET signin_expires_at=now()-interval '1 second' WHERE id=$1", [fresh.creator.id]);
    assert.equal((await request(`/start/${late.signin}?next=hub`)).status, 404, 'past 30 minutes it is refused');
    assert.equal((await request(`/start/${late.signin}`, {}, { Cookie: lateCookie })).status, 404, 'and cannot be spent');
    const done = await make('ja-signin-done@example.test'); await pool.query('UPDATE creators SET onboarding_completed_at=now() WHERE id=$1', [done.creator.id]);
    const link = await store.signinLink(done.creator.id), first = await request(`/start/${link.signin}`, {}, { Cookie: cookies(await request(`/start/${link.signin}`)) });
    const hub2 = await request('/start?next=hub', undefined, { Cookie: cookies(first) });
    assert.equal(hub2.status, 302); assert.equal(hub2.headers.get('location'), '/hub', 'a set-up creator lands on the hub');
  });

  await t.test('welcome links expire: 14 days, cleared once set up, reissue renews; /me/<token> no longer signs in; sessions survive', async () => {
    const fresh = await make('ja-expiry@example.test'), id = fresh.creator.id, welcome = `/start/${fresh.onboarding}`;
    const expired = async (path, body) => { const r = await request(path, body); const html = await r.text();
      assert.equal(r.status, 404, path); assert.match(html, /This link has expired\./); assert.match(html, /<a class="er-btn" href="\/login">Sign in<\/a>/); assert.doesNotMatch(html, /login-box|errbox/);
      assert.doesNotMatch(String(r.headers.get('set-cookie')), /ca_creator=[^;]/, 'no session'); return html.replace(/[\w-]{43}/g, ''); };
    const unknown = await expired(`/me/${fresh.dashboard}`);
    assert.equal(await expired(`/start/${'z'.repeat(43)}`), unknown, 'an unknown link looks the same, so links do not tell who has an account');
    const days = (await pool.query("SELECT round(extract(epoch FROM onboarding_expires_at-now())/86400)::int d FROM creators WHERE id=$1", [id])).rows[0].d;
    assert.equal(days, 14, 'a new welcome link lasts 14 days');
    const opened = await request(welcome); assert.equal(opened.status, 200); const session = cookies(opened);
    await pool.query("UPDATE creators SET onboarding_expires_at=now()-interval '1 second' WHERE id=$1", [id]);
    assert.equal(await expired(welcome), unknown, 'past 14 days the welcome link is the same expired page');
    assert.equal((await request('/hub', undefined, { Cookie: session })).status, 200, 'a session already signed in keeps working');
    const again = await store.reissue(id);
    assert.equal((await request(`/start/${again.onboarding}`)).status, 200, 'a reissued link works again with a fresh 14 days');
    await expired(welcome);
    await pool.query("UPDATE creators SET onboarding_expires_at=now()+interval '1 day' WHERE id=$1", [id]);
    const signin = await store.signinLink(id), page = await request(`/start/${signin.signin}`), button = cookies(page);
    assert.equal((await request(`/start/${signin.signin}`, {}, { Cookie: button })).status, 302);
    assert.equal(await expired(`/start/${signin.signin}?next=hub`), unknown, 'a used sign-in link gives the same page');
    // Migration 068 on tokens already out: finished creators lose theirs, the rest get 14 days from the deploy.
    const done = await make('ja-expiry-done@example.test');
    await pool.query("UPDATE creators SET onboarding_completed_at=now(),onboarding_expires_at=NULL WHERE id=$1", [done.creator.id]);
    await pool.query('UPDATE creators SET onboarding_expires_at=NULL WHERE id=$1', [id]);
    for (const sql of fs.readFileSync(path.join(__dirname, '../database/migrations/068-welcome-link-expiry.sql'), 'utf8').split(';').filter(q => /^\s*(--[^\n]*\n\s*)*UPDATE/.test(q))) await pool.query(sql);
    assert.equal((await pool.query('SELECT onboarding_token_hash FROM creators WHERE id=$1', [done.creator.id])).rows[0].onboarding_token_hash, null);
    await expired(`/start/${done.onboarding}`);
    assert.equal((await pool.query("SELECT round(extract(epoch FROM onboarding_expires_at-now())/86400)::int d FROM creators WHERE id=$1", [id])).rows[0].d, 14);
    assert.equal((await request(`/start/${again.onboarding}`)).status, 200);
  });

  await t.test('a creator who finished setup gets no welcome link back: Reissue sends a sign-in link, remind skips them', async () => {
    const done = await make('ja-reissue-done@example.test'), id = done.creator.id;
    await pool.query('UPDATE creators SET onboarding_completed_at=now(),onboarding_token_hash=NULL,onboarding_expires_at=NULL WHERE id=$1', [id]);
    const welcome = async () => (await pool.query('SELECT onboarding_token_hash h,onboarding_expires_at x FROM creators WHERE id=$1', [id])).rows[0];
    const r = await store.reissue(id);
    assert.equal(r.onboarding, null); assert.deepEqual(await welcome(), { h: null, x: null }, 'no welcome token and no expiry');
    const { cookie, key } = await adminLogin();
    const page = await (await request(`/admin/creators/${id}/reissue`, { csrf: key }, { Cookie: cookie })).text();
    assert.match(page, /Sign-in link/); assert.doesNotMatch(page, /Portal invite/);
    assert.ok(await store.signinValid(/\/start\/([\w-]{43})\?next=hub/.exec(page)[1]), 'the link shown is a live one-use sign-in link');
    assert.deepEqual(await welcome(), { h: null, x: null });
    const bulk = await request('/admin/creators/bulk', { csrf: key, action: 'remind', ids: String(id) }, { Cookie: cookie });
    assert.equal(bulk.status, 303); assert.deepEqual(await welcome(), { h: null, x: null }, 'remind skips a finished creator');
    assert.match(decodeURIComponent(String(bulk.headers.get('set-cookie'))), /They have all finished setup, so no invite was sent\./);
  });

  await t.test('migration 072: a welcome token written the old way, with no expiry, gets 14 days', async () => {
    const { token, tokenHash } = require('../backend/lib/security');
    const c = await make('ja-oldway@example.test'), id = c.creator.id;
    const days = async (who = id) => (await pool.query('SELECT round(extract(epoch FROM onboarding_expires_at-now())/86400)::int d FROM creators WHERE id=$1', [who])).rows[0].d;
    await pool.query("UPDATE creators SET onboarding_expires_at=now()-interval '1 day' WHERE id=$1", [id]);
    const fresh = token();
    await pool.query('UPDATE creators SET onboarding_token_hash=$1 WHERE id=$2', [tokenHash(fresh), id]); // the old reissue: a new token, nothing else
    assert.equal(await days(), 14);
    assert.equal((await request(`/start/${fresh}`)).status, 200, 'and the link works');
    await pool.query("UPDATE creators SET onboarding_token_hash=$1,onboarding_expires_at=now()+interval '2 days' WHERE id=$2", [tokenHash(token()), id]);
    assert.equal(await days(), 2, 'an expiry set in the same statement is kept');
    await pool.query("UPDATE creators SET display_name=display_name WHERE id=$1", [id]);
    assert.equal(await days(), 2, 'other updates leave it alone');
    const app = await store.apply(cleanApplication({ ...applicant, email: 'ja-oldway-insert@example.test' }), 'test-ip');
    const old = (await pool.query("INSERT INTO creators(application_id,code,display_name,dashboard_token_hash,onboarding_token_hash) VALUES($1,'ja-oldway-x',$2,$3,$4) RETURNING id",
      [app.id, p.encrypt('Old Way', 'creators.display_name'), tokenHash(token()), tokenHash(token())])).rows[0].id; // the old approve: no expiry column
    assert.equal(await days(old), 14);
  });

  await t.test('audit 10: the Send test result shows on an email page whose path looks like a file, then clears', async () => {
    const { cookie } = await adminLogin();
    const res = await request('/admin/emails/creator.paid', undefined, { Cookie: `${cookie}; ca_said=Test%20sent%20to%20you.` });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Test sent to you\./);
    assert.match(String(res.headers.get('set-cookie')), /ca_said=; Path=\/admin; Max-Age=0/);
  });

  await t.test('audit 11: /hub/workshops lists the dates Home and /w/ use, and hides a destination form with nothing to choose', async () => {
    const c = await make('ja-ws@example.test'), s = await session(c);
    await pool.query('UPDATE creators SET quiz_passed_at=now() WHERE id=$1', [c.creator.id]);
    const at = new Date(Date.now() + 5 * DAY);
    const { rows: [d] } = await pool.query("INSERT INTO workshop_dates(starts_at,title) VALUES($1,'Audit workshop') RETURNING id", [at]);
    try {
      const html = await get('/hub/workshops', s);
      assert.doesNotMatch(html, /No open sessions/); assert.match(html, /Audit workshop/);
      if (!(await require('../backend/lib/funnels').linkTargets(pool)).length) assert.doesNotMatch(html, /Campaign link destinations/);
    } finally { await pool.query('DELETE FROM workshop_dates WHERE id=$1', [d.id]); }
  });

  await t.test('audit 12: a second application from the same email makes no task and answers exactly like a new one', async () => {
    const body = { ...applicant, email: 'Ja-Dup@Example.test' };
    const first = await request('/api/apply', body, { 'x-real-ip': '198.51.100.21' });
    assert.equal(first.status, 200);
    const firstBody = await first.text();
    const again = await request('/api/apply', { ...body, email: 'ja-dup@example.TEST' }, { 'x-real-ip': '198.51.100.22' });
    assert.equal(again.status, 200, 'no 409 that tells a stranger this email is known');
    assert.equal(await again.text(), firstBody, 'the same body as a new application');
    assert.equal((await pool.query('SELECT count(*)::int n FROM applications WHERE email_hmac=$1', [p.email('ja-dup@example.test')])).rows[0].n, 1);
    const creator = await make('ja-dup-creator@example.test');
    assert.ok(creator.creator.id);
    const known = await request('/api/apply', { ...applicant, email: 'JA-DUP-CREATOR@example.test' }, { 'x-real-ip': '198.51.100.23' });
    assert.equal(known.status, 200, 'an existing creator too'); assert.equal(await known.text(), firstBody);
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../apps/landing/index.html'), 'utf8'), /status===409/, 'the form has no duplicate branch');
  });

  await t.test('audit 23: a removed kit piece is a proper 404 with the way back to the kit', async () => {
    const c = await make('ja-gone@example.test'), s = await session(c);
    const id = await hub.saveItem(pool, 'content', { title: 'Soon gone', body: 'x', platform: 'any', item_type: 'caption', published: 'on' });
    await pool.query('UPDATE hub_items SET deleted_at=now() WHERE id=$1', [id]);
    const res = await request(`/hub/content/${id}`, undefined, { Cookie: s.cookie });
    assert.equal(res.status, 404);
    const html = await res.text();
    assert.match(html, /This piece was removed from the kit\./); assert.match(html, /href="\/hub\/content">Back to the kit/);
    assert.doesNotMatch(html, /Link not found|Ask the owner/);
  });
};
