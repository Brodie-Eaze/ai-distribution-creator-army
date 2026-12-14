const assert = require('node:assert/strict');
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const hub = require('../backend/lib/hub');
const links = require('../backend/lib/links');
const payouts = require('../backend/lib/payouts');

// The journey audit of 15 Dec: one number per fact on every surface, refunds never celebrated, every visible control works.
module.exports = async function journeyAuditTests(t, { pool, env, server, request, cookies, csrf, applicant, stripe, charge, adminLogin }) {
  const p = privacy(env), store = new Store(pool, p), DAY = 86400000, system = server.system;
  const make = async email => store.approve((await store.apply(cleanApplication({ ...applicant, email }), 'test-ip')).id);
  const session = async c => { const cookie = cookies(await request(`/me/${c.dashboard}`)); return { cookie, key: csrf(await (await request('/hub', undefined, { Cookie: cookie })).text()) }; };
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

  await t.test('audit 4, 17: one code and one main link everywhere; the old code keeps crediting; Results and Links show the same address', async () => {
    const c = await make('ja-link@example.test'), s = await session(c), me = await cr(c);
    const slug = await links.publicSlug(pool, me), main = await links.mainUrl(pool, env, me);
    assert.notEqual(slug, me.code, 'this creator has a link name and an older code');
    assert.equal(main, `${env.PUBLIC_URL}/c/${slug}`);
    const x = await data.context(system, me, await data.kit(system, me, await hub.postStats(pool, me.id)));
    assert.equal(x.link, main, 'portal top bar');
    assert.equal((await require('../backend/lib/mobile-data').me(system, me)).main_link, main, 'app');
    assert.equal((await require('../backend/lib/mobile-data').me(system, me)).code, slug, 'app code');
    const settings = await get('/hub/settings', s);
    assert.match(settings, new RegExp(`Creator code</b><small>${slug}</small>`)); assert.ok(!settings.includes(me.code), 'the older code is never shown');
    assert.ok([302, 303].includes((await request(`/c/${me.code}`)).status), 'the older code still resolves');
    const link = await links.createLink(pool, me.id, { source: 'tiktok', label: 'TikTok bio' });
    const shown = (await links.creatorLinks(pool, me, env)).links.find(l => String(l.id) === String(link.id)).url;
    assert.equal(shown, `${env.PUBLIC_URL}/c/${slug}/${link.campaign}`);
    const results = await get('/hub/results', s);
    assert.ok(results.includes(shown), 'Results shows the /hub/links address'); assert.doesNotMatch(results, /utm_campaign=/);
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

  await t.test('audit 12: a second application from the same email is refused kindly and makes no task', async () => {
    const body = { ...applicant, email: 'Ja-Dup@Example.test' };
    const first = await request('/api/apply', body, { 'x-real-ip': '198.51.100.21' });
    assert.equal(first.status, 200);
    const again = await request('/api/apply', { ...body, email: 'ja-dup@example.TEST' }, { 'x-real-ip': '198.51.100.22' });
    assert.equal(again.status, 409);
    assert.match((await again.json()).message, /already have an application or an account for this email/);
    assert.equal((await pool.query('SELECT count(*)::int n FROM applications WHERE email_hmac=$1', [p.email('ja-dup@example.test')])).rows[0].n, 1);
    const creator = await make('ja-dup-creator@example.test');
    assert.ok(creator.creator.id);
    assert.equal((await request('/api/apply', { ...applicant, email: 'JA-DUP-CREATOR@example.test' }, { 'x-real-ip': '198.51.100.23' })).status, 409, 'an existing creator too');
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
