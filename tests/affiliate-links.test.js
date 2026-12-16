// Affiliate links, part A: money M1-M9, attribution windows A1-A10, clicks C1-C17,
// registrations R1-R5 and Links control L1-L8. Own Postgres schema (TEST_DATABASE_URL or local initdb). No outbound calls.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate } = require('../backend/lib/db');
const { privacy, signSession } = require('../backend/lib/security');
const { Store } = require('../backend/lib/store');
const { cleanApplication, cleanRegistration } = require('../backend/lib/input');
const { handleStripe, reviewCommission } = require('../backend/lib/payments');
const { createServer } = require('../backend/server');
const links = require('../backend/lib/links');
const consoleLinks = require('../backend/lib/console-links');
const payouts = require('../backend/lib/payouts');
const tracking = require('../backend/lib/tracking');
const creatorSession = require('./creator-session');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;
const DAY = 86400000;
// Errors carry their user-facing text in publicMessage; the Error message is generic.
const refuses = (promise, re) => assert.rejects(promise, e => re.test(e.publicMessage || e.message));
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const INSTAGRAM = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21A329 Instagram 300.0.0.0.0 (iPhone14,5; iOS 17_0; en_US; en-US; scale=3.00; 1170x2532; 123456789)';
const TIKTOK = 'Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230901.001) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 musical_ly_2023 BytedanceWebview/d8a21c6';
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

test('bot list: every named agent is filtered, in-app browsers are people (spec 7.3, C5-C7)', () => {
  const ua = v => ({ 'user-agent': v });
  for (const bad of ['facebookexternalhit/1.1', 'Facebot', 'Twitterbot/1.0', 'Slackbot-LinkExpanding 1.0', 'Slack-ImgProxy', 'WhatsApp/2.23', 'TelegramBot', 'Discordbot/2.0', 'LinkedInBot/1.0', 'Googlebot/2.1', 'bingbot/2.0',
    'curl/8.4.0', 'python-requests/2.31', 'python-httpx/0.27', 'Go-http-client/2.0', 'HeadlessChrome/120', 'PhantomJS/2.1', 'InspectionTool/1.0', 'facebookcatalog/1.0', ''])
    assert.ok(tracking.botReason(ua(bad)), `bot: ${bad}`);
  for (const good of [SAFARI, INSTAGRAM, TIKTOK, CHROME]) assert.equal(tracking.botReason(ua(good)), null, good.slice(0, 40));
  assert.equal(tracking.botReason({ ...ua(SAFARI), 'sec-purpose': 'prefetch;prerender' }), 'prefetch');
  assert.equal(tracking.botReason({ ...ua(SAFARI), purpose: 'prefetch' }), 'prefetch');
});

test('slugs: shape, reserved words and the double hyphen rule (L8)', () => {
  for (const bad of ['ab', 'a'.repeat(31), 'Has Space', '-lead', 'trail-', 'dou--ble', 'admin', 'api', 'c', 'www', 'x_y']) assert.ok(links.slugProblem(bad), bad);
  for (const ok of ['maya', 'maya-123', 'a1b', 'a'.repeat(30)]) assert.equal(links.slugProblem(ok), null, ok);
});

test('affiliate links with a database', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'test_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
      if (server) await new Promise(resolve => server.close(resolve));
      if (pool) await pool.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      if (dir) {
        try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch { /* never started */ }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-aff-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool); await migrate(pool);
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'aff-key-'.repeat(4), ADMIN_PASSWORD: 'test-password',
    STRIPE_WEBHOOK_SECRET: 'whsec_test', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat', PUBLIC_URL: 'http://localhost' };
  const p = privacy(env), store = new Store(pool, p, env);
  server = await createServer({ pool, env, log: () => {} });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); await server.system?.initial;
  const base = `http://127.0.0.1:${server.address().port}`;
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const all = async (sql, v) => (await pool.query(sql, v)).rows;
  const count = async (sql, v) => Number((await row(sql, v)).n);
  let n = 0;
  const makeCreator = async (first = 'Pat') => {
    const i = ++n, a = await store.apply(cleanApplication({ first_name: first, last_name: 'Creator', email: `aff-${i}@example.test`, phone: '0400123456', consent: true,
      platforms: [{ name: 'Instagram', link: `https://instagram.com/aff${i}`, audience: '1k to 10k' }] }), 'ip');
    const creator = (await store.approve(a.id)).creator;
    return { creator, slug: await links.liveSlug(pool, creator.id), email: `aff-${i}@example.test` };
  };
  const A = await makeCreator('Alice'), B = await makeCreator('Bruno'), C = await makeCreator('Carla');
  const cid = () => crypto.randomBytes(32).toString('base64url');
  const ipOf = () => 'ip-' + crypto.randomBytes(6).toString('hex');

  // A real Stripe webhook through the real handler. gross 699,700 and fee 11,925 are the spec fixtures.
  const REF = Date.parse('2026-12-14T00:00:00Z');
  const charge = async (email, { gross = 699700, fee = 11925, refunded = 0, at = REF, id = `ch_${++n}` } = {}) => {
    await handleStripe(pool, { id: `evt_${id}_${refunded}`, type: refunded ? 'charge.refunded' : 'charge.succeeded', data: { object: { id, amount: gross, amount_refunded: refunded,
      created: Math.floor(at / 1000), currency: 'aud', receipt_email: email, metadata: { product_id: 'prod_seat' }, balance_transaction: { id: `txn_${id}`, fee, net: gross - fee, currency: 'aud' } } } }, env, p, () => {});
    return row('SELECT p.id AS pid,p.ts AS pts,c.* FROM payments p LEFT JOIN commissions c ON c.payment_id=p.id AND c.status<>\'clawback_owed\' WHERE p.stripe_charge_id=$1', [id]);
  };
  const touch = (c, email, at) => require('./signed-up')(pool, p, c.creator.id, email, new Date(at));
  const buyer = () => `buyer-${++n}@example.test`;

  await t.test('M1, M7: seat 699,700 less fee 11,925 pays 34,389 at 5%, payable exactly 14 days after the payment', async () => {
    const e = buyer(); await touch(A, e, REF - 10 * DAY);
    const k = await charge(e);
    assert.equal(Number(k.creator_id), Number(A.creator.id)); assert.equal(Number(k.amount), 34389); assert.equal(k.rate_bp, 500);
    assert.equal(new Date(k.payable_at).toISOString(), '2026-12-28T00:00:00.000Z');
    const ch = (await row('SELECT stripe_charge_id AS ch FROM payments WHERE id=$1', [k.pid])).ch, at28 = Date.parse('2026-12-28T00:00:00Z');
    const state = at => payouts.commissionState({ ...k, payment_status: 'seat', payment_ts: k.pts, fee_pending: false }, at);
    assert.equal(state(at28), 'pending', 'held: the date alone never makes it payable');
    await require('./approve-sale')(pool, ch); k.review_status = (await row('SELECT review_status FROM commissions WHERE id=$1', [k.id])).review_status;
    assert.equal(state(Date.parse('2026-12-27T23:59:59Z')), 'pending'); assert.equal(state(Date.parse('2026-12-28T00:00:00Z')), 'available');
  });
  await t.test('M2, M3: a 1,000 bp override pays 68,778; an instalment of 200,000 less 3,430 pays 9,829', async () => {
    await pool.query('UPDATE creators SET commission_rate_bp=1000 WHERE id=$1', [B.creator.id]);
    await pool.query('INSERT INTO creator_rate_changes(creator_id,rate_bp,changed_at) VALUES($1,1000,$2)', [B.creator.id, new Date(REF - 10 * DAY)]);
    const e = buyer(); await touch(B, e, REF - DAY);
    assert.equal(Number((await charge(e)).amount), 68778);
    const e2 = buyer(); await touch(A, e2, REF - DAY);
    assert.equal(Number((await charge(e2, { gross: 200000, fee: 3430 })).amount), 9829);
  });
  await t.test('M4, M5: half refund reverses 17,195 and leaves 17,194; a full refund reverses 34,389 and the row is reversed', async () => {
    const e = buyer(); await touch(A, e, REF - DAY);
    const k = await charge(e, { id: 'ch_refund' });
    await charge(e, { id: 'ch_refund', refunded: 349850 });
    let r = await row('SELECT * FROM commissions WHERE id=$1', [k.id]);
    assert.equal(Number(r.reversed_amount), 17195); assert.equal(Number(r.amount) - Number(r.reversed_amount), 17194);
    await charge(e, { id: 'ch_refund', refunded: 699700 });
    r = await row('SELECT * FROM commissions WHERE id=$1', [k.id]);
    assert.equal(Number(r.reversed_amount), 34389); assert.equal(r.status, 'reversed');
  });
  await t.test('M6: a full refund after the commission was paid becomes a clawback line of -34,389', async () => {
    const e = buyer(); await touch(A, e, REF - DAY);
    const k = await charge(e, { id: 'ch_paid' });
    await pool.query("UPDATE commissions SET status='paid',paid_at=now() WHERE id=$1", [k.id]);
    await charge(e, { id: 'ch_paid', refunded: 699700 });
    const claw = await row("SELECT * FROM commissions WHERE payment_id=$1 AND status='clawback_owed'", [k.pid]);
    assert.equal(Number(claw.amount), -34389); assert.equal((await row('SELECT status,amount FROM commissions WHERE id=$1', [k.id])).status, 'paid');
  });
  await t.test('M8, M9: a held commission is not payable until approved; a voided one is fully reversed and never payable', async () => {
    const e = buyer(); await touch(A, e, REF - DAY);
    const k = await charge(e, { id: 'ch_held' });
    await pool.query("UPDATE commissions SET review_status='held',flags='{self_referral}' WHERE id=$1", [k.id]);
    const state = async () => payouts.commissionState({ ...(await row('SELECT * FROM commissions WHERE id=$1', [k.id])), payment_status: 'seat', payment_ts: k.pts, fee_pending: false }, REF + 30 * DAY);
    assert.equal(await state(), 'pending', 'the payable date passed and it is still not payable');
    await refuses(reviewCommission(pool, k.id, 'approve', '', 'owner'), /reason/);
    await reviewCommission(pool, k.id, 'approve', 'Checked the buyer', 'owner');
    assert.equal(await state(), 'available');
    const e2 = buyer(); await touch(A, e2, REF - DAY);
    const k2 = await charge(e2, { id: 'ch_void' });
    await pool.query("UPDATE commissions SET review_status='held' WHERE id=$1", [k2.id]);
    await reviewCommission(pool, k2.id, 'void', 'Own purchase', 'owner');
    const v = await row('SELECT * FROM commissions WHERE id=$1', [k2.id]);
    assert.equal(Number(v.reversed_amount), Number(v.amount)); assert.equal(v.status, 'reversed');
    assert.equal(payouts.commissionState({ ...v, payment_status: 'seat', payment_ts: k2.pts, fee_pending: false }, REF + 99 * DAY), 'reversed');
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='commission void' AND detail LIKE '%Own purchase%'"));
    await charge(e2, { id: 'ch_void', refunded: 0 });
    assert.equal(Number((await row('SELECT reversed_amount FROM commissions WHERE id=$1', [k2.id])).reversed_amount), Number(v.amount), 'a Stripe retry does not undo a void');
  });

  await t.test('A1-A4: the latest touch inside 90 days wins and the window includes its first instant', async () => {
    const D90 = REF - 90 * DAY;
    let e = buyer(); await touch(A, e, D90); await touch(B, e, D90 + DAY); await touch(C, e, Date.parse('2026-12-01T00:00:00Z'));
    assert.equal(Number((await charge(e)).creator_id), Number(C.creator.id), 'A1');
    e = buyer(); await touch(A, e, D90); await touch(B, e, D90 + DAY);
    assert.equal(Number((await charge(e)).creator_id), Number(B.creator.id), 'A2');
    e = buyer(); await touch(A, e, D90);
    assert.equal(Number((await charge(e)).creator_id), Number(A.creator.id), 'A3: exactly 90 days is inside');
    e = buyer(); await touch(A, e, D90 - 1);
    const k = await charge(e); assert.equal(k.id, null, 'A4: one millisecond earlier is outside'); assert.ok(k.pid);
  });
  const register = (email, creator, cookies = {}, extra = {}) => store.register(cleanRegistration({ first_name: 'Sam', last_name: 'Buyer', email, phone: '0400222333', consent: true, creator_code: creator?.code, ...extra }), cookies, ipOf());
  const clickFor = async (c, cookie, daysAgo = 0) => { await store.click(c.creator, cookie, ipOf(), 'UA', {}); await pool.query('UPDATE clicks SET ts=$2 WHERE cookie_id=$1', [cookie, new Date(Date.now() - daysAgo * DAY)]); };
  await t.test('A5: clicked on a phone, registered with email X, paid on a laptop with email X: credited by email', async () => {
    const e = buyer(), cookie = cid(); await clickFor(A, cookie, 10);
    const r = await register(e, A.creator, { ca_cid: cookie, ca_ref: A.creator.code });
    assert.equal(Number(r.creator.id), Number(A.creator.id));
    assert.equal((await row('SELECT attribution_method FROM registrations WHERE id=$1', [r.id])).attribution_method, 'cookie');
    await pool.query("UPDATE registrations SET ts=now()-interval '20 days',attributed_at=now()-interval '20 days' WHERE id=$1", [r.id]);
    const k = await charge(e, { at: Date.now() });
    assert.equal(Number(k.creator_id), Number(A.creator.id));
  });
  await t.test('A6: a typed code for B beats a cookie click for A, is flagged, and the commission is held', async () => {
    const e = buyer(), cookie = cid(); await clickFor(A, cookie, 10);
    const r = await register(e, null, { ca_cid: cookie, ca_ref: A.creator.code }, { referral_code: B.slug });
    assert.equal(Number(r.creator.id), Number(B.creator.id));
    const reg = await row('SELECT attribution_method,flags FROM registrations WHERE id=$1', [r.id]);
    assert.equal(reg.attribution_method, 'code'); assert.deepEqual(reg.flags, ['code_cookie_conflict']);
    await pool.query("UPDATE registrations SET ts=now()-interval '1 day',attributed_at=now()-interval '1 day' WHERE id=$1", [r.id]);
    const k = await charge(e, { at: Date.now() });
    assert.equal(Number(k.creator_id), Number(B.creator.id)); assert.equal(k.review_status, 'held');
  });
  await t.test('A7, A8: a typed code alone credits that creator, including a retired slug', async () => {
    const r = await register(buyer(), null, {}, { referral_code: C.slug });
    assert.equal(Number(r.creator.id), Number(C.creator.id));
    assert.equal((await row('SELECT attribution_method FROM registrations WHERE id=$1', [r.id])).attribution_method, 'code');
    const old = C.slug; await links.changeSlug(pool, { creatorId: C.creator.id, slug: 'carla-new', by: 'owner', actor: 'owner' });
    const r2 = await register(buyer(), null, {}, { referral_code: old });
    assert.equal(Number(r2.creator.id), Number(C.creator.id)); C.slug = 'carla-new';
  });

  const get = (route, { ip = ipOf(), ua = SAFARI, cookie = '', method = 'GET', headers = {} } = {}) => fetch(base + route, { method, redirect: 'manual', headers: { 'user-agent': ua, 'x-real-ip': ip, ...(cookie ? { Cookie: cookie } : {}), ...headers } });
  const jar = res => res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const tally = async c => ({ raw: await count('SELECT count(*) n FROM clicks WHERE creator_id=$1', [c.creator.id]), counted: await count('SELECT count(*) n FROM counted_clicks WHERE creator_id=$1', [c.creator.id]) });
  const fresh = async () => makeCreator('Fresh');

  await t.test('A9, C17: a form cid without a cookie credits by click param; the redirect carries creator, cid and UTM only', async () => {
    const F = await fresh(), res = await get(`/c/${F.slug}?utm_source=instagram&utm_campaign=bio&email=private@example.com&fbclid=zzz`);
    const to = new URL(res.headers.get('location'), base), id = to.searchParams.get('cid');
    assert.equal(res.status, 302); assert.equal(to.searchParams.get('creator'), F.slug); assert.match(id, /^[\w-]{43}$/);
    assert.deepEqual([...to.searchParams.keys()].sort(), ['cid', 'creator', 'utm_campaign', 'utm_source']);
    const reg = await fetch(base + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-real-ip': ipOf() }, body: JSON.stringify({ first_name: 'Kim', last_name: 'Form', email: buyer(), phone: '0400654321', consent: true, creator_code: F.slug, cid: id }) });
    assert.equal(reg.status, 200);
    assert.equal((await row('SELECT attribution_method,creator_id FROM registrations ORDER BY id DESC LIMIT 1')).attribution_method, 'click_param');
  });
  await t.test('C1-C4: one counted click per person, creator and hour; a different browser or creator is another', async () => {
    const F = await fresh(), ip = ipOf();
    for (let i = 0; i < 3; i++) await get(`/c/${F.slug}`, { ip });
    assert.deepEqual(await tally(F), { raw: 3, counted: 1 }, 'C1');
    assert.equal(await count("SELECT count(*) n FROM clicks WHERE creator_id=$1 AND filter_reason='repeat'", [F.creator.id]), 2);
    await pool.query("UPDATE clicks SET ts=ts-interval '61 minutes' WHERE creator_id=$1", [F.creator.id]);
    await get(`/c/${F.slug}`, { ip });
    assert.deepEqual(await tally(F), { raw: 4, counted: 2 }, 'C2');
    const G = await fresh(), ip2 = ipOf();
    await get(`/c/${G.slug}`, { ip: ip2 }); await get(`/c/${G.slug}`, { ip: ip2, ua: CHROME });
    assert.deepEqual(await tally(G), { raw: 2, counted: 2 }, 'C3');
    const H = await fresh(), ip3 = ipOf();
    await get(`/c/${H.slug}`, { ip: ip3 }); await get(`/c/${A.slug}`, { ip: ip3 });
    assert.equal(await count('SELECT count(*) n FROM counted_clicks WHERE ip_hmac=$1', [p.ip(ip3)]), 2, 'C4');
  });
  await t.test('R-13: two people on one mobile network and phone model each keep their own click and credit', async () => {
    const F = await fresh(), G = await fresh(), ip = ipOf(), other = ipOf();
    const signUp = async (cookie, email) => { const r = await fetch(base + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-real-ip': ipOf(), Cookie: cookie }, body: JSON.stringify({ first_name: 'Nat', last_name: 'Guest', email, phone: '0400654321', consent: true }) });
      assert.equal(r.status, 200); return row('SELECT creator_id,attribution_method,cookie_id FROM registrations ORDER BY id DESC LIMIT 1'); };
    // Y arrives first. X already has a visitor id, from G's link an hour earlier on another network.
    const x = jar(await get(`/c/${G.slug}`, { ip: other }));
    const y = jar(await get(`/c/${F.slug}`, { ip }));
    const x2 = jar(await get(`/c/${F.slug}`, { ip, cookie: x }));
    assert.deepEqual(await tally(F), { raw: 2, counted: 2 }, 'both people count');
    assert.equal(String((await signUp(x2, buyer())).creator_id), String(F.creator.id), 'X came through F last, so F is credited');
    const ry = await signUp(y, buyer()); assert.equal(String(ry.creator_id), String(F.creator.id));
    // A third person with no visitor id, after Y has signed up, is a new person with an id of their own.
    const z = jar(await get(`/c/${F.slug}`, { ip }));
    const rz = await signUp(z, buyer()); assert.equal(String(rz.creator_id), String(F.creator.id)); assert.notEqual(rz.cookie_id, ry.cookie_id);
    // The same browser refreshing is still one click, even when its network changes.
    await get(`/c/${F.slug}`, { ip: ipOf(), cookie: z });
    assert.deepEqual(await tally(F), { raw: 4, counted: 3 });
    // Made-up visitor ids from one address are not new people, and a sign-up from one still credits.
    const H = await fresh(), ip2 = ipOf(); let last;
    for (let i = 0; i < 5; i++) last = jar(await get(`/c/${H.slug}`, { ip: ip2, cookie: `ca_cid=${cid()}` }));
    assert.deepEqual(await tally(H), { raw: 5, counted: 1 });
    assert.equal(String((await signUp(last, buyer())).creator_id), String(H.creator.id));
  });
  await t.test('a typed code does not credit a creator the owner has not let links credit yet', async () => {
    const F = await fresh(), typed = async () => { const res = await fetch(base + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-real-ip': ipOf() }, body: JSON.stringify({ first_name: 'Ty', last_name: 'Ped', email: buyer(), phone: '0400654321', consent: true, referral_code: F.slug }) }); assert.equal(res.status, 200, await res.text());
      return (await row('SELECT creator_id FROM registrations ORDER BY id DESC LIMIT 1')).creator_id; };
    await pool.query("INSERT INTO platform_settings(key,value) VALUES('links_require_onboarding','on') ON CONFLICT(key) DO UPDATE SET value='on'"); links.forget(pool);
    try {
      assert.equal(await typed(), null);
      await pool.query('UPDATE creators SET quiz_passed_at=now() WHERE id=$1', [F.creator.id]);
      assert.equal(String(await typed()), String(F.creator.id));
    } finally { await pool.query("DELETE FROM platform_settings WHERE key='links_require_onboarding'"); links.forget(pool); }
  });
  await t.test('C5-C9: bots and prefetch are kept and not counted with no cookie; app browsers count; HEAD logs nothing', async () => {
    const F = await fresh(), reasons = async () => all('SELECT filter_reason r FROM clicks WHERE creator_id=$1 ORDER BY id', [F.creator.id]);
    const bot = await get(`/c/${F.slug}`, { ua: 'facebookexternalhit/1.1' });
    assert.equal(bot.status, 302); assert.equal(bot.headers.getSetCookie().length, 0); assert.deepEqual(await tally(F), { raw: 1, counted: 0 });
    await get(`/c/${F.slug}`, { ua: INSTAGRAM }); assert.deepEqual(await tally(F), { raw: 2, counted: 1 }, 'C6');
    await get(`/c/${F.slug}`, { ua: TIKTOK }); assert.deepEqual(await tally(F), { raw: 3, counted: 2 }, 'C7');
    await get(`/c/${F.slug}`, { headers: { 'sec-purpose': 'prefetch' } }); assert.deepEqual((await reasons()).map(r => r.r), ['bot', null, null, 'prefetch'], 'C8');
    const head = await get(`/c/${F.slug}`, { method: 'HEAD' }); assert.equal(head.status, 302); assert.deepEqual(await tally(F), { raw: 4, counted: 2 }, 'C9');
  });
  await t.test('C10-C13: own visit, archived link, expired link, paused creator: kept, not counted, never an error', async () => {
    const F = await fresh(), session = signSession({ role: 'creator', id: F.creator.id, binding: F.creator.dashboard_token_hash }, env.HMAC_KEY);
    await get(`/c/${F.slug}`, { cookie: `ca_creator=${session}` });
    assert.equal((await row('SELECT filter_reason r FROM clicks WHERE creator_id=$1 ORDER BY id DESC', [F.creator.id])).r, 'self', 'C10');
    const mine = await links.createLink(pool, F.creator.id, { label: 'Story', source: 'instagram' }), camp = (await row('SELECT campaign FROM creator_links WHERE creator_id=$1 AND NOT is_default', [F.creator.id])).campaign;
    await links.archiveLink(pool, F.creator.id, (await row('SELECT id FROM creator_links WHERE creator_id=$1 AND NOT is_default', [F.creator.id])).id);
    const arch = await get(`/c/${F.slug}/${camp}`);
    assert.equal((await row('SELECT filter_reason r FROM clicks WHERE creator_id=$1 ORDER BY id DESC', [F.creator.id])).r, 'link_archived', 'C11');
    assert.equal(arch.headers.get('location'), '/w', 'no slug, so nothing names the creator');
    void mine;
    const lk = await links.createLink(pool, F.creator.id, { label: 'Promo', source: 'tiktok' }), promo = await row("SELECT id,campaign FROM creator_links WHERE creator_id=$1 AND label='Promo'", [F.creator.id]);
    await consoleLinks.update(pool, 'owner', promo.id, { expires_at: new Date(Date.now() + 3600000).toISOString(), expired_url: 'https://example.com/ended' });
    await pool.query("UPDATE creator_links SET expires_at=now()-interval '1 minute' WHERE id=$1", [promo.id]); void lk;
    const exp = await get(`/c/${F.slug}/${promo.campaign}`);
    assert.equal((await row('SELECT filter_reason r FROM clicks WHERE creator_id=$1 ORDER BY id DESC', [F.creator.id])).r, 'link_expired', 'C12');
    assert.match(exp.headers.get('location'), /^https:\/\/example\.com\/ended/);
    const before = jar(await get(`/c/${F.slug}`, { ip: ipOf() })); void before;
    await consoleLinks.pauseCreator(pool, 'owner', F.creator.id, 'Under review');
    const ck = `ca_ref=${F.creator.code}; ca_cid=${cid()}`, paused = await get(`/c/${F.slug}`, { cookie: ck });
    assert.equal((await row('SELECT filter_reason r FROM clicks WHERE creator_id=$1 ORDER BY id DESC', [F.creator.id])).r, 'creator_paused', 'C13');
    assert.equal(paused.headers.getSetCookie().length, 0, 'an existing cookie is left alone');
    assert.equal(paused.headers.get('location'), '/w');
    const typedPaused = await register(buyer(), null, {}, { referral_code: F.slug });
    assert.ok(!typedPaused.creator, 'a paused creator earns nothing from a typed code');
    await consoleLinks.pauseCreator(pool, 'owner', F.creator.id, '', true);
  });
  await t.test('C14-C16: the old creator code and a retired slug still credit; an iOS device rule redirects and still counts', async () => {
    const F = await fresh();
    await get(`/c/${F.creator.code}?utm_source=instagram`);
    assert.equal(await count('SELECT count(*) n FROM counted_clicks WHERE creator_id=$1', [F.creator.id]), 1, 'C14');
    const old = F.slug; await links.changeSlug(pool, { creatorId: F.creator.id, slug: 'fresh-new', by: 'owner', actor: 'owner' });
    await get(`/c/${old}`); assert.equal(await count('SELECT count(*) n FROM counted_clicks WHERE creator_id=$1', [F.creator.id]), 2, 'C15');
    await pool.query("INSERT INTO link_rules(scope,match_device,target_url,position) VALUES('program','ios','https://apps.example.com/join',0)");
    const ios = await get('/c/fresh-new', { ua: SAFARI, ip: ipOf() });
    assert.match(ios.headers.get('location'), /^https:\/\/apps\.example\.com\/join\?.*creator=fresh-new/); assert.equal(await count('SELECT count(*) n FROM counted_clicks WHERE creator_id=$1', [F.creator.id]), 3, 'C16');
    await pool.query('DELETE FROM link_rules');
  });
  await t.test('A10: a click on a paused link earns the creator nothing', async () => {
    const F = await fresh(), e = buyer();
    await links.createLink(pool, F.creator.id, { label: 'Hold', source: 'other' });
    const l = await row("SELECT id,campaign FROM creator_links WHERE creator_id=$1 AND label='Hold'", [F.creator.id]);
    await consoleLinks.update(pool, 'owner', l.id, { status: 'paused', reason: 'Checking' });
    const cookie = cid(); await get(`/c/${F.slug}/${l.campaign}`, { cookie: `ca_cid=${cookie}` });
    await pool.query('UPDATE clicks SET email_hmac=$2 WHERE creator_id=$1', [F.creator.id, p.email(e)]);
    assert.equal((await charge(e, { at: Date.now() })).id, null);
  });

  await t.test('R1: the same email submitted twice from one browser is one sign-up', async () => {
    const e = buyer(), cookies = { ca_cid: cid() };
    const first = await register(e, null, cookies), again = await register(e, null, cookies);
    assert.equal(again.existing, true); assert.equal(String(first.id), String(again.id));
    assert.equal(await count('SELECT count(*) n FROM registrations WHERE email_hmac=$1', [p.email(e)]), 1);
  });
  await t.test('R3, R5: a creator signing up through their own link is flagged and left out of counts; their purchase is held then voided', async () => {
    const F = await fresh(), cookie = cid(); await clickFor(F, cookie, 1);
    const r = await register(F.email, F.creator, { ca_cid: cookie, ca_ref: F.creator.code });
    assert.deepEqual((await row('SELECT flags FROM registrations WHERE id=$1', [r.id])).flags, ['self_referral']);
    assert.equal(await count('SELECT count(*) n FROM counted_registrations WHERE creator_id=$1', [F.creator.id]), 0);
    const k = await charge(F.email, { at: Date.now() });
    assert.equal(Number(k.amount), 34389); assert.equal(k.review_status, 'held');
    await reviewCommission(pool, k.id, 'void', 'Own purchase', 'owner');
    assert.equal(Number((await row('SELECT reversed_amount FROM commissions WHERE id=$1', [k.id])).reversed_amount), 34389);
  });
  await t.test('R4: a disposable email domain is recorded, flagged and counted', async () => {
    const F = await fresh(), cookie = cid(); await clickFor(F, cookie, 1);
    const r = await register('someone@mailinator.com', F.creator, { ca_cid: cookie, ca_ref: F.creator.code });
    assert.deepEqual((await row('SELECT flags FROM registrations WHERE id=$1', [r.id])).flags, ['disposable_email']);
    assert.equal(await count('SELECT count(*) n FROM counted_registrations WHERE creator_id=$1', [F.creator.id]), 1);
  });

  await t.test('L6, L7, L8: creators cap at 20 links, change their slug once and cannot take a reserved or retired name', async () => {
    const F = await fresh();
    for (let i = 1; i <= 20; i++) await links.createLink(pool, F.creator.id, { label: `Link ${i}`, source: 'other' });
    await refuses(links.createLink(pool, F.creator.id, { label: 'One too many', source: 'other' }), /20 active links/);
    const first = await links.changeSlug(pool, { creatorId: F.creator.id, slug: 'first-pick', by: 'creator', actor: 'creator' }); assert.equal(first.slug, 'first-pick');
    await refuses(links.changeSlug(pool, { creatorId: F.creator.id, slug: 'second-pick', by: 'creator', actor: 'creator' }), /already changed/);
    await get(`/c/${F.slug}`); assert.equal(await count('SELECT count(*) n FROM counted_clicks WHERE creator_id=$1', [F.creator.id]), 1, 'the old slug still credits them');
    await refuses(links.changeSlug(pool, { creatorId: A.creator.id, slug: 'admin', by: 'owner', actor: 'owner' }), /not available/);
    await refuses(links.changeSlug(pool, { creatorId: A.creator.id, slug: F.slug, by: 'owner', actor: 'owner' }), /not available/);
    await refuses(links.changeSlug(pool, { creatorId: A.creator.id, slug: 'first-pick', by: 'owner', actor: 'owner' }), /not available/);
  });
  await t.test('L1, L2: bulk pause previews the count, applies once with one bulk row plus one per link, and can be undone', async () => {
    const T = await makeCreator('Bulk'), made = [];
    for (let i = 0; i < 5; i++) { await links.createLink(pool, T.creator.id, { label: `Bulk ${i}`, source: 'other' }); }
    made.push(...(await all("SELECT id FROM creator_links WHERE creator_id=$1 AND label LIKE 'Bulk %'", [T.creator.id])));
    const f = { creators: [String(T.creator.id)] }, body = { action: 'pause', reason: 'Audit' };
    const preview = await consoleLinks.bulkPreview(pool, f, body); assert.equal(preview.count, 6, '5 links and the main link');
    await refuses(consoleLinks.bulkApply(pool, 'owner', f, { ...body, expected: 5 }), /changed/);
    const done = await consoleLinks.bulkApply(pool, 'owner', f, { ...body, expected: 6 });
    assert.equal(done.count, 6); assert.equal(await count("SELECT count(*) n FROM creator_links WHERE creator_id=$1 AND status='paused'", [T.creator.id]), 6);
    assert.equal(await count("SELECT count(*) n FROM config_changes WHERE entity='link_bulk' AND id=$1", [done.id]), 1);
    assert.equal(await count("SELECT count(*) n FROM config_changes WHERE entity='creator_link' AND actor='owner' AND after->>'status'='paused' AND entity_id=ANY($1::bigint[])", [made.map(m => m.id)]), 5);
    // Review 14 Dec, finding 6: an edit made after the bulk, to a link the bulk did not touch, survives the bulk undo.
    const O = await makeCreator('Bystander'), by = await row('SELECT id FROM creator_links WHERE creator_id=$1 AND is_default', [O.creator.id]);
    await consoleLinks.update(pool, 'owner', by.id, { destination_url: 'https://example.com/kept' });
    const undone = await consoleLinks.bulkUndo(pool, 'owner', done.id);
    assert.equal(undone.restored, 6); assert.equal(await count("SELECT count(*) n FROM creator_links WHERE creator_id=$1 AND status='active'", [T.creator.id]), 6);
    assert.equal((await row('SELECT destination_url FROM creator_links WHERE id=$1', [by.id])).destination_url, 'https://example.com/kept', 'the later unrelated edit is kept');
    // A bulk whose own link was edited since is refused whole: nothing is undone, the edit stays.
    const again = await consoleLinks.bulkApply(pool, 'owner', f, { ...body, expected: 6 });
    await consoleLinks.update(pool, 'owner', made[0].id, { status: 'active' });
    await refuses(consoleLinks.bulkUndo(pool, 'owner', again.id), /changed after this bulk change, so nothing was undone/);
    assert.equal(await count("SELECT count(*) n FROM creator_links WHERE creator_id=$1 AND status='paused'", [T.creator.id]), 5, 'nothing undone');
    await pool.query("UPDATE creator_links SET status='active',status_reason=NULL WHERE creator_id=$1", [T.creator.id]);
    await pool.query('UPDATE creator_links SET destination_url=NULL WHERE id=$1', [by.id]);
    await refuses(consoleLinks.bulkPreview(pool, { creators: [] }, body), /Choose/);
    const dest = await consoleLinks.bulkApply(pool, 'owner', f, { action: 'destination', destination_url: 'https://example.com/promo', expected: 6 });
    assert.equal(await count("SELECT count(*) n FROM creator_links WHERE creator_id=$1 AND destination_url='https://example.com/promo'", [T.creator.id]), 6);
    await consoleLinks.bulkUndo(pool, 'owner', dest.id);
    assert.equal(await count('SELECT count(*) n FROM creator_links WHERE creator_id=$1 AND destination_url IS NOT NULL', [T.creator.id]), 0, 'L2: cleared, the links follow the template again');
  });
  await t.test('L3: a rotated link counts under the new name and the old name until it expires, then is archived', async () => {
    const F = await fresh();
    await links.createLink(pool, F.creator.id, { label: 'Rot', source: 'tiktok' });
    const l = await row("SELECT id,campaign FROM creator_links WHERE creator_id=$1 AND label='Rot'", [F.creator.id]), oldName = l.campaign;
    const rotated = await consoleLinks.rotate(pool, 'owner', l.id); assert.notEqual(rotated.campaign, oldName);
    const same = ipOf();
    await get(`/c/${F.slug}/${rotated.campaign}`, { ip: same }); await get(`/c/${F.slug}/${oldName}`, { ip: same });
    assert.equal(await count('SELECT count(*) n FROM counted_clicks WHERE link_id=$1', [l.id]), 1, 'same person inside the hour is one click');
    assert.equal(await count('SELECT count(*) n FROM clicks WHERE link_id=$1', [l.id]), 2, 'both names reach the same link');
    await pool.query("UPDATE creator_link_aliases SET expires_at=now()-interval '1 day' WHERE link_id=$1", [l.id]);
    await get(`/c/${F.slug}/${oldName}`, { ip: ipOf() });
    assert.equal((await row('SELECT filter_reason r FROM clicks WHERE link_id=$1 ORDER BY id DESC', [l.id])).r, 'link_archived');
    // workshops-links B3: undoing the rotation puts the old name back and drops the alias.
    const ch = await row("SELECT id FROM config_changes WHERE entity='creator_link' AND entity_id=$1 ORDER BY id DESC", [l.id]);
    assert.equal((await consoleLinks.undo(pool, 'owner', ch.id)).campaign, oldName);
    assert.equal(await count('SELECT count(*) n FROM creator_link_aliases WHERE link_id=$1 AND campaign=$2', [l.id, oldName]), 0);
  });
  await t.test('L4: a destination that fails twice marks every link using it failing and raises one owner alert', async () => {
    const F = await fresh();
    await links.createLink(pool, F.creator.id, { label: 'Dead', source: 'other' });
    const l = await row("SELECT id FROM creator_links WHERE creator_id=$1 AND label='Dead'", [F.creator.id]);
    await consoleLinks.update(pool, 'owner', l.id, { destination_url: 'https://gone.example.com/404' });
    const asked = [], fetcher = async url => { asked.push(url); return { status: 404, headers: { get: () => null } }; };
    const s = { pool, env, privacy: p, fetch: fetcher };
    await consoleLinks.healthRun(s); assert.equal((await row('SELECT health FROM creator_links WHERE id=$1', [l.id])).health, null, 'one failure is not enough');
    const clicks = await count('SELECT count(*) n FROM clicks');
    await consoleLinks.healthRun(s);
    assert.equal((await row('SELECT health FROM creator_links WHERE id=$1', [l.id])).health, 'failing');
    assert.equal(await count("SELECT count(*) n FROM owner_alerts WHERE idempotency_key LIKE $1", [`link-failing:${l.id}:%`]), 1);
    await consoleLinks.healthRun(s); assert.equal(await count("SELECT count(*) n FROM owner_alerts WHERE idempotency_key LIKE $1", [`link-failing:${l.id}:%`]), 1, 'still one alert');
    assert.equal(await count('SELECT count(*) n FROM clicks'), clicks, 'a health check never logs a click');
    assert.deepEqual([...new Set(asked)], ['https://gone.example.com/404']);
  });
  await t.test('undo refuses to overwrite a newer change', async () => {
    const F = await fresh();
    await links.createLink(pool, F.creator.id, { label: 'Undo test', source: 'other' });
    const l = await row("SELECT id FROM creator_links WHERE creator_id=$1 AND label='Undo test'", [F.creator.id]);
    await consoleLinks.update(pool, 'owner', l.id, { status: 'paused', reason: 'a' });
    const first = await row("SELECT id FROM config_changes WHERE entity='creator_link' AND entity_id=$1 ORDER BY id DESC", [l.id]);
    await consoleLinks.update(pool, 'owner', l.id, { status: 'archived', reason: 'b' });
    await refuses(consoleLinks.undo(pool, 'owner', first.id), /changed since/);
    await refuses(consoleLinks.update(pool, 'owner', l.id, { status: 'paused' }), /reason/);
    await refuses(consoleLinks.update(pool, 'owner', l.id, { destination_url: 'http://insecure.example' }), /https/);
    await refuses(consoleLinks.update(pool, 'owner', l.id, { expires_at: '2001-01-01T00:00:00Z' }), /future/);
  });

  await t.test('O1, O2: approval creates a link name, a main link and one link per "every creator" template, once; a backfill fills the gaps', async () => {
    const tpl = await row("INSERT INTO link_templates(name,slug,destination,destination_url,create_for_every_creator) VALUES('Spring push','spring-push','url','https://example.com/spring',true) RETURNING id").catch(async () => null);
    const F = await makeCreator('Approved');
    assert.match(F.slug, /^[a-z0-9-]{3,30}$/);
    const mine = await all('SELECT campaign,is_default,created_by FROM creator_links WHERE creator_id=$1 ORDER BY id', [F.creator.id]);
    assert.equal(mine.filter(l => l.is_default).length, 1, 'O1: one main link');
    if (tpl) assert.ok(mine.some(l => l.campaign === 'spring-push' && l.created_by === 'system'), 'O1: the template link');
    assert.equal((await store.approve(F.creator.application_id).catch(() => ({ creator: F.creator }))).creator.id, F.creator.id);
    await links.ensureLinks(pool, F.creator); await links.ensureLinks(pool, F.creator);
    assert.equal(await count('SELECT count(*) n FROM creator_links WHERE creator_id=$1', [F.creator.id]), mine.length, 'O2: running it again adds nothing');
    assert.equal(await count('SELECT count(*) n FROM creator_slugs WHERE creator_id=$1 AND retired_at IS NULL', [F.creator.id]), 1);
    await pool.query('DELETE FROM creator_links WHERE creator_id=$1 AND is_default', [F.creator.id]);
    assert.ok(await links.backfill(pool) >= 1, 'a creator missing a main link is found');
    assert.equal(await count('SELECT count(*) n FROM creator_links WHERE creator_id=$1 AND is_default', [F.creator.id]), 1);
    if (tpl) assert.equal(await links.applyTemplateToAll(pool, tpl.id), 0, 'the template is already on every active creator');
  });

  const { tokenHash } = require('../backend/lib/security');
  const mobile = async creator => {
    const value = crypto.randomBytes(32).toString('base64url');
    await pool.query('INSERT INTO mobile_sessions(creator_id,token_hash,binding,device_label) VALUES($1,$2,$3,\'test\')', [creator.id, tokenHash(value), creator.dashboard_token_hash]);
    return (route, { method = 'GET', body } = {}) => fetch(`${base}/api/m/v1${route}`, { method, headers: { authorization: `Bearer ${value}`, 'content-type': 'application/json', 'x-real-ip': ipOf() }, body: body ? JSON.stringify(body) : undefined });
  };
  await t.test('L5, L7: the app shows link name URLs and QR addresses, refuses destination edits with 403, and allows one slug change', async () => {
    const F = await makeCreator('Mobile');
    await pool.query("UPDATE creators SET quiz_passed_at=now() WHERE id=$1", [F.creator.id]);
    const api = await mobile((await row('SELECT * FROM creators WHERE id=$1', [F.creator.id])));
    const made = await api('/links', { method: 'POST', body: { label: 'App post', source: 'tiktok', sub_id: 'post-1' } });
    assert.equal(made.status, 404, 'the app cannot make a link'); assert.equal(await count('SELECT count(*) n FROM creator_links WHERE creator_id=$1', [F.creator.id]), 1);
    await links.createLink(pool, F.creator.id, { label: 'App post', source: 'tiktok', sub_id: 'post-1' });
    const listed = await (await api('/links')).json();
    assert.equal(listed.slug, F.slug); assert.equal(listed.limit, 20); assert.equal(listed.can_change_slug, true);
    assert.equal(listed.main.url, `http://localhost/c/${F.slug}`); assert.equal(listed.main.qr_url, `http://localhost/c/${F.slug}/qr.svg`);
    const item = listed.items.find(l => l.label === 'App post');
    assert.equal(item.url, `http://localhost/c/${F.slug}/app-post?sub=post-1`); assert.equal(item.sub_id, 'post-1'); assert.match(item.qr_url, /\/qr\.svg\?sub=post-1$/);
    assert.equal((await api(`/links/${item.id}`, { method: 'PATCH', body: { destination_url: 'https://evil.example' } })).status, 403, 'L5');
    assert.equal(await count('SELECT count(*) n FROM creator_links WHERE destination_url IS NOT NULL AND creator_id=$1', [F.creator.id]), 0);
    assert.equal((await api('/me/slug', { method: 'PATCH', body: { slug: 'mobile-pick' } })).status, 200);
    assert.equal((await api('/me/slug', { method: 'PATCH', body: { slug: 'mobile-two' } })).status, 403, 'L7: the second change is refused');
    assert.equal((await api('/me/slug', { method: 'PATCH', body: { slug: 'admin' } })).status, 400, 'a reserved name is refused');
    assert.equal((await (await api('/links')).json()).can_change_slug, false);
    assert.equal((await get(`/c/${F.slug}`)).status, 302, 'the old name still works');
    const qr = await get(`/c/mobile-pick/qr.svg`); assert.equal(qr.status, 200); assert.match(qr.headers.get('content-type'), /image\/svg/);
    assert.equal(await count('SELECT count(*) n FROM clicks WHERE creator_id=$1 AND ts>now()-interval \'1 minute\'', [F.creator.id]), 1, 'only the redirect was logged, not the QR image');
  });
  await t.test('portal Links page: link name URL, link name, QR, no way to make more, no banned words', async () => {
    const F = await makeCreator('Portal'); await pool.query('UPDATE creators SET quiz_passed_at=now() WHERE id=$1', [F.creator.id]);
    const { dashboard } = await store.reissue(F.creator.id, { signOut: true }), jarCookie = await creatorSession(pool, env, dashboard);
    const res = await fetch(`${base}/hub/links`, { headers: { Cookie: jarCookie } }), html = await res.text();
    assert.equal(res.status, 200);
    assert.ok(html.includes(`/c/${F.slug}`)); assert.ok(html.includes(`/c/${F.slug}/qr.svg`)); assert.match(html, new RegExp(`Your link name[\\s\\S]*value="${F.slug}"`)); assert.ok(html.includes(`/c/${F.slug}">Copy my link`), 'the top bar copies the link with the link name');
    assert.doesNotMatch(html, /action="\/me\/links"|name="funnel_id"/, 'one link, set up by the team: nothing to make or point elsewhere');
    const text = html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/g, ' ');
    assert.doesNotMatch(text, /6,997|\bseat\b/i); assert.doesNotMatch(text, /[–—]/);
  });

  await t.test('V1, V2, V3: views sit next to clicks per 1,000; no snapshot is "no data"; a flagged post is left out', async () => {
    const views = require('../backend/lib/views-report'), F = await makeCreator('Views');
    const win = { since: new Date(Date.now() - 30 * DAY), until: new Date(Date.now() + DAY) };
    assert.deepEqual(await views.summary(pool, F.creator.id, win), { views: null, no_data: false, flagged: 0, clicks: 0, clicks_per_1000: null }, 'no posts at all');
    const camp = await row("INSERT INTO content_campaigns(title,access,payout_type) VALUES('V','open','cpm') RETURNING id");
    const acct = await row("INSERT INTO content_accounts(creator_id,platform,handle_enc,handle_hmac) VALUES($1,'instagram','x',$2) RETURNING id", [F.creator.id, crypto.randomBytes(8).toString('hex')]);
    const post = async (key, flagged = false) => (await row(`INSERT INTO content_submissions(campaign_id,creator_id,account_id,platform,url,post_key,posted_at,status,payout_type,rate_cents,min_views,tracking_window_days,review_due_at,approved_at,flagged_at,flag_cause)
      VALUES($1,$2,$3,'instagram','https://instagram.com/p/x',$4,now(),'approved','cpm',200,1000,30,now(),now(),$5,$6) RETURNING id`, [camp.id, F.creator.id, acct.id, key, flagged ? new Date() : null, flagged ? 'view_jump' : null])).id;
    const snap = (id, n, minutesAgo) => pool.query("INSERT INTO content_view_snapshots(submission_id,source_kind,proof_url,reported_views,verified_views,status,observed_at,reviewed_at) VALUES($1,'owner','https://x.example/p',$2,$2,'verified',now()-$3*interval '1 minute',now())", [id, n, minutesAgo]);
    const p1 = await post('ig:v2'); assert.equal((await views.summary(pool, F.creator.id, win)).no_data, true, 'V2: a post with no reading is no data, not 0');
    assert.equal((await views.summary(pool, F.creator.id, win)).views, null);
    await snap(p1, 1000, 120); await snap(p1, 4000, 60);
    for (let i = 0; i < 20; i++) await pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm) VALUES($1,$2,$3,'ua','{}')", [F.creator.id, cid(), ipOf()]);
    assert.deepEqual(await views.summary(pool, F.creator.id, win), { views: 4000, no_data: false, flagged: 0, clicks: 20, clicks_per_1000: '5.0' }, 'V1');
    const p2 = await post('ig:v3', true); await snap(p2, 400000, 10);
    const after = await views.summary(pool, F.creator.id, win);
    assert.equal(after.flagged, 1); assert.equal(after.clicks_per_1000, '5.0', 'V3: the flagged post is not in the per-1,000 figure');
  });
  await t.test('V4, V5, V6: a campaign at 200 cents per 1,000 views with a 1,000 view minimum, 500 cent minimum payout and 50,000 cap', () => {
    const { cpmEarned } = require('../backend/lib/rules');
    assert.equal(cpmEarned(250000, 200, 1000, 500, 50000), 50000, 'V4: capped'); assert.equal(cpmEarned(123456, 200, 1000, 500, 50000), 24691, 'V5');
    assert.equal(cpmEarned(2400, 200, 1000, 500, 50000), 0, 'V6: below the minimum payout');
  });

  await t.test('end to end: approve, link, bot ignored, click, sign-up, attended, sale at 5% of net, hold, refund; identical numbers in the console, portal and app', async () => {
    const { groupedMetrics } = require('../backend/lib/store'), portal = require('../backend/lib/portal'), E = await makeCreator('Endtoend'), email = buyer();
    await pool.query('UPDATE creators SET quiz_passed_at=now() WHERE id=$1', [E.creator.id]);
    assert.equal(await count('SELECT count(*) n FROM creator_links WHERE creator_id=$1 AND is_default', [E.creator.id]), 1, 'approval made the main link');
    const api = await mobile(await row('SELECT * FROM creators WHERE id=$1', [E.creator.id]));
    const ip = ipOf();
    await get(`/c/${E.slug}?utm_source=instagram`, { ua: 'Slackbot-LinkExpanding 1.0', ip: ipOf() });
    assert.equal(await count('SELECT count(*) n FROM counted_clicks WHERE creator_id=$1', [E.creator.id]), 0, 'the bot click credits no one');
    assert.equal(await count('SELECT count(*) n FROM clicks WHERE creator_id=$1', [E.creator.id]), 1, 'and is still kept');
    const click = await get(`/c/${E.slug}?utm_source=instagram`, { ip }), cookie = jar(click);
    assert.match(cookie, /ca_cid=/);
    const reg = await fetch(`${base}/api/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, 'x-real-ip': ip }, body: JSON.stringify({ first_name: 'End', last_name: 'Buyer', email, phone: '0400999888', consent: true, creator_code: E.slug }) });
    assert.equal(reg.status, 200);
    await store.attend(email);
    await new Promise(resolve => setTimeout(resolve, 1100));
    const sale = await charge(email, { at: Date.now(), id: 'ch_e2e' });
    assert.equal(Number(sale.creator_id), Number(E.creator.id)); assert.equal(Number(sale.amount), 34389); assert.equal(sale.rate_bp, 500);
    assert.equal(+new Date(sale.payable_at), +new Date(sale.pts) + 14 * DAY, 'held for 14 days from the payment');
    assert.equal(payouts.commissionState({ ...sale, payment_status: 'seat', payment_ts: sale.pts, fee_pending: false }, Date.now()), 'pending');

    const win = require('../backend/lib/metrics').window(30), consoleSide = async () => { const m = (await groupedMetrics(pool, E.creator.id, win.since, win.until))[E.creator.id]; return { clicks: m.clicks, registrations: m.registrations, attended: m.attended, earned: m.money.aud?.earned || 0, pending: m.money.aud?.pending || 0 }; };
    const portalSide = async () => { const c = (await portal.report(pool, E.creator.id, new URLSearchParams({ range: '30' }))).current; return { clicks: c.clicks, registrations: c.registrations, attended: c.attended, earned: c.money.aud?.earned || 0, pending: c.money.aud?.pending || 0 }; };
    const appSide = async () => { const l = (await (await api('/links')).json()).main; return { clicks: l.clicks, registrations: l.registrations, attended: l.attended }; };
    const expected = { clicks: 1, registrations: 1, attended: 1, earned: 34389, pending: 34389 };
    assert.deepEqual(await consoleSide(), expected); assert.deepEqual(await portalSide(), expected);
    const both = ({ clicks, registrations, attended }) => ({ clicks, registrations, attended });
    assert.deepEqual(await appSide(), both(expected), 'the app shows the same counts');
    const linksPage = await require('../backend/lib/console-pages').linksPage({ pool, env, store, privacy: p }, '30', null);
    assert.equal(linksPage.links.filter(l => String(l.creatorId) === String(E.creator.id)).reduce((n, l) => n + l.clicks, 0), 1, 'the console links page counts the same click');

    await charge(email, { id: 'ch_e2e', refunded: 699700, at: Date.now() });
    const r = await row('SELECT * FROM commissions WHERE payment_id=$1 AND status<>\'clawback_owed\'', [sale.pid]);
    assert.equal(Number(r.reversed_amount), 34389); assert.equal(r.status, 'reversed');
    assert.deepEqual(await consoleSide(), { ...expected, earned: 0, pending: 0 }); assert.deepEqual(await portalSide(), { ...expected, earned: 0, pending: 0 });
  });

  await t.test('console: Links control pages, CSRF on every change, role check, history and undo over HTTP', async () => {
    const jarOf = res => res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    const login = await fetch(`${base}/admin`, { redirect: 'manual' }), loginCookie = jarOf(login), loginCsrf = /name="csrf" value="([a-f0-9]+)"/.exec(await login.text())[1];
    const signed = await fetch(`${base}/admin/login`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', Cookie: loginCookie }, body: JSON.stringify({ password: env.ADMIN_PASSWORD, csrf: loginCsrf }) });
    assert.equal(signed.status, 303); const cookie = jarOf(signed);
    const page = async route => fetch(base + route, { redirect: 'manual', headers: { Cookie: cookie } });
    const home = await (await page('/admin')).text(), csrf = /data-csrf="([a-f0-9]+)"/.exec(home)[1];
    const post = (route, body = {}, withCsrf = true) => fetch(base + route, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(withCsrf ? { csrf, ...body } : body) });
    assert.equal((await fetch(`${base}/admin/links/control`, { redirect: 'manual' })).status, 302, 'signed out is sent to sign in');
    const F = await makeCreator('Console'); await links.createLink(pool, F.creator.id, { label: 'Console link', source: 'other' });
    const l = await row("SELECT id FROM creator_links WHERE creator_id=$1 AND label='Console link'", [F.creator.id]);
    const list = await page('/admin/links/control?search=console'); assert.equal(list.status, 200); const listHtml = await list.text(); assert.match(listHtml, /console/i); assert.doesNotMatch(listHtml, /v2:/, 'names are shown decrypted');
    assert.equal((await page(`/admin/links/control/${l.id}`)).status, 200); assert.equal((await page('/admin/links/control/999999999')).status, 404);
    assert.equal((await page('/admin/links/control/settings')).status, 200);
    // Console styling: the control pages sit in the s-lc screen with pill selects and a selection bar, no underlined link names, and nothing inline (CSP).
    assert.match(listHtml, /id="s-lc"/); assert.match(listHtml, /class="v-selw"/); assert.match(listHtml, /id="lbar"/); assert.match(listHtml, /class="v-lkn"/); assert.doesNotMatch(listHtml, /class="lnk"|<select class="st-in"/);
    for (const route of ['/admin/links/control', `/admin/links/control/${l.id}`, '/admin/links/control/settings', '/admin/commissions']) assert.doesNotMatch(await (await page(route)).text(), /\sstyle="|onchange=|onclick=/, route + ' has no inline style or handler');
    // The standard: Settings rows carry a label only, sections have no explainer under the title, status is neutral text.
    for (const route of [`/admin/links/control/${l.id}`, '/admin/links/control/settings', '/admin/links/control']) assert.doesNotMatch(await (await page(route)).text(), /<div class="st-h"><h2>[^<]*<\/h2><p>|<label class="st-r"><span><b>[^<]*<\/b><small>|class="v-dot|Applies to every creator/, route + ' meets the standard');
    // Bulk change works on ticked links: preview names the count, apply needs it back, and another link is untouched.
    const other = await row("SELECT id FROM creator_links WHERE creator_id=$1 AND is_default", [F.creator.id]);
    assert.equal((await post('/admin/links/control/bulk/preview', { action: 'pause', reason: 'Bulk check', links: `${l.id},abc,0` })).status, 303);
    assert.match(await (await page(`/admin/links/control/preview?action=pause&reason=Bulk+check&links=${l.id}`)).text(), /1 link\b/);
    assert.equal((await post('/admin/links/control/bulk/apply', { action: 'pause', reason: 'Bulk check', links: String(l.id), expected: '2' })).status, 409, 'a count that does not match is refused');
    assert.equal((await post('/admin/links/control/bulk/apply', { action: 'pause', reason: 'Bulk check', links: String(l.id), expected: '1' })).status, 303);
    assert.equal((await row('SELECT status FROM creator_links WHERE id=$1', [l.id])).status, 'paused'); assert.equal((await row('SELECT status FROM creator_links WHERE id=$1', [other.id])).status, 'active');
    assert.equal((await post('/admin/links/control/bulk/apply', { action: 'resume', links: String(l.id), expected: '1' })).status, 303);
    assert.equal((await post(`/admin/links/control/${l.id}/status`, { status: 'paused', reason: 'Checking' }, false)).status, 403, 'no CSRF, no change');
    assert.equal((await row('SELECT status FROM creator_links WHERE id=$1', [l.id])).status, 'active');
    assert.equal((await post(`/admin/links/control/${l.id}/status`, { status: 'paused' })).status, 400, 'a reason is required');
    assert.equal((await post(`/admin/links/control/${l.id}/status`, { status: 'paused', reason: 'Checking' })).status, 303);
    assert.equal((await row('SELECT status,status_reason FROM creator_links WHERE id=$1', [l.id])).status_reason, 'Checking');
    assert.match(await (await page(`/admin/links/control/${l.id}`)).text(), /Undo/);
    const change = await row("SELECT id FROM config_changes WHERE entity='creator_link' AND entity_id=$1 AND before IS NOT NULL ORDER BY id DESC", [l.id]);
    assert.equal((await post(`/admin/links/control/${l.id}/undo`, { change: String(change.id) })).status, 303);
    assert.equal((await row('SELECT status FROM creator_links WHERE id=$1', [l.id])).status, 'active');
    assert.equal((await post(`/admin/links/control/${l.id}/destination`, { destination_url: 'http://insecure.example' })).status, 400);
    assert.equal((await post(`/admin/links/control/${l.id}/destination`, { destination_url: 'https://example.com/go' })).status, 303);
    assert.equal((await post(`/admin/creators/${F.creator.id}/pause`, { reason: 'Review' })).status, 303);
    assert.ok((await row('SELECT paused_at FROM creators WHERE id=$1', [F.creator.id])).paused_at);
    assert.equal((await post(`/admin/creators/${F.creator.id}/resume`)).status, 303);
    assert.equal((await post(`/admin/creators/${F.creator.id}/slug`, { slug: 'console-owner' })).status, 303); assert.equal(await links.liveSlug(pool, F.creator.id), 'console-owner');
    assert.equal((await post('/admin/links/control/settings', { max_active_links: '0' })).status, 400);
    const before = await count("SELECT count(*) n FROM config_changes WHERE entity='link_setting'");
    assert.equal((await post('/admin/links/control/settings', { max_active_links: '25', self_referral: 'block' })).status, 303);
    assert.equal((await links.settings(pool, 0)).max_active_links, 25); assert.equal(await count("SELECT count(*) n FROM config_changes WHERE entity='link_setting'"), before + 1);
    await post('/admin/links/control/settings', { max_active_links: '20', self_referral: 'hold' });
    const held = await row("SELECT c.id FROM commissions c WHERE c.review_status='held' AND c.status<>'clawback_owed' ORDER BY id DESC LIMIT 1");
    assert.equal((await page('/admin/commissions')).status, 200);
    if (held) {
      assert.equal((await post(`/admin/commissions/${held.id}/review`, { decision: 'approve', reason: '' })).status, 400);
      assert.equal((await post(`/admin/commissions/${held.id}/review`, { decision: 'approve', reason: 'Looked fine', seen: (await row("SELECT COALESCE(max(id),0)::text AS id FROM admin_audit WHERE target=$1 AND action LIKE 'sale order %'", [String(held.id)])).id })).status, 303);
      assert.equal((await row('SELECT review_status FROM commissions WHERE id=$1', [held.id])).review_status, 'approved');
    }
    // A read only role can look and never change anything.
    const team = require('../backend/lib/team'), readOnly = { perms: team.preset('read_only'), by: 'staff' };
    assert.doesNotThrow(() => team.authorize(readOnly, 'GET', '/admin/links/control'));
    for (const route of ['/admin/links/control/1/status', '/admin/links/control/settings', '/admin/creators/1/pause', '/admin/links/control/bulk/apply'])
      assert.throws(() => team.authorize(readOnly, 'POST', route), e => e.status === 403, route);
  });
});
