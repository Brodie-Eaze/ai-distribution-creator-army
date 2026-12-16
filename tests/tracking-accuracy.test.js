// Tracking accuracy: every rule in docs/tracking/README.md with exact numbers, and one scenario whose figures must be identical on every screen.
// Standalone like tracking.test.js: own Postgres schema (TEST_DATABASE_URL or local initdb).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate } = require('../backend/lib/db');
const { privacy } = require('../backend/lib/security');
const { Store, groupedMetrics, emptyMetrics } = require('../backend/lib/store');
const { cleanApplication, cleanRegistration } = require('../backend/lib/input');
const { handleStripe } = require('../backend/lib/payments');
const { createServer } = require('../backend/server');
const metrics = require('../backend/lib/metrics');
const tracking = require('../backend/lib/tracking');
const portal = require('../backend/lib/portal');
const hub = require('../backend/lib/hub');
const consoleData = require('../backend/lib/console-data');
const consolePages = require('../backend/lib/console-pages');
const mobileData = require('../backend/lib/mobile-data');
const { reconcile } = require('../scripts/tracking-reconcile');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;
const DAY = 86400000, HOUR = 3600000;

test('Brisbane windows: whole days, UTC+10, end exclusive, 7 and 30 days exactly', () => {
  const justBefore = new Date('2026-12-13T13:59:59.999Z'), midnight = new Date('2026-12-13T14:00:00.000Z');
  assert.equal(metrics.dayKey(justBefore), '2026-12-13'); assert.equal(metrics.dayKey(midnight), '2026-12-14');
  const w = metrics.window(7, justBefore);
  assert.equal(w.since.toISOString(), '2026-12-06T14:00:00.000Z', '7 days = today plus the 6 before it, from Brisbane midnight');
  assert.equal(w.until.toISOString(), '2026-12-13T14:00:00.000Z');
  assert.equal(w.previous.toISOString(), '2026-11-29T14:00:00.000Z');
  assert.equal(metrics.window(7, midnight).until.toISOString(), '2026-12-14T14:00:00.000Z', 'the window moves at Brisbane midnight, not UTC midnight');
  assert.deepEqual(metrics.dayKeys(7, justBefore), ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
  assert.equal(metrics.dayKeys(30, justBefore).length, 30); assert.equal(metrics.dayKeys(30, justBefore)[0], '2026-11-14');
  assert.equal(+metrics.window(30, justBefore).until - +metrics.window(30, justBefore).since, 30 * DAY);
  assert.throws(() => metrics.window(0)); assert.throws(() => metrics.window(1.5));
  // A sale at 9am Brisbane is the previous day in UTC: it belongs to the Brisbane day.
  assert.equal(metrics.dayKey('2026-12-12T23:00:00Z'), '2026-12-13');
  assert.equal(portal.period('7', justBefore).range, '7'); assert.equal(portal.period('30', justBefore).since.toISOString(), '2026-11-13T14:00:00.000Z');
});

test('only a person on a browser is counted: unfurlers, crawlers, scripts and prefetch are not', () => {
  const ua = v => ({ 'user-agent': v });
  const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  assert.equal(tracking.human(ua(safari)), true);
  assert.equal(tracking.human(ua('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36')), true);
  for (const bad of ['Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'Slack-ImgProxy', 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'WhatsApp/2.23.20',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15 facebookexternalhit/1.1 Facebot Twitterbot/1.0',
    'Twitterbot/1.0', 'LinkedInBot/1.0', 'Discordbot/2.0', 'TelegramBot (like TwitterBot)', 'Googlebot/2.1 (+http://www.google.com/bot.html)', 'bingbot/2.0', 'curl/8.4.0', 'python-requests/2.31',
    'Go-http-client/2.0', 'Mozilla/5.0 HeadlessChrome/120.0', 'Apple-PubSub/65', '', '   ', undefined])
    assert.equal(tracking.human(ua(bad)), false, String(bad));
  assert.equal(tracking.human({}), false, 'no user agent');
  for (const h of [{ purpose: 'prefetch' }, { 'sec-purpose': 'prefetch;prerender' }, { 'x-moz': 'prefetch' }, { 'x-purpose': 'preview' }]) assert.equal(tracking.human({ ...ua(safari), ...h }), false, JSON.stringify(h));
});

test('tracking accuracy with a database', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'test_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
      if (server) await new Promise(resolve => server.close(resolve));
      if (pool) await pool.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      if (dir) {
        try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch { /* Startup may have failed. */ }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-acc-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool); await migrate(pool);
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), ADMIN_PASSWORD: 'test-password',
    STRIPE_WEBHOOK_SECRET: 'whsec_test', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat', PUBLIC_URL: 'http://localhost' };
  const p = privacy(env), store = new Store(pool, p, env), s = { pool, env, store, privacy: p, log: () => {} };
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const count = async (sql, v) => Number((await row(sql, v)).n);
  const makeCreator = async (handle, email) => (await store.approve((await store.apply(cleanApplication({ first_name: 'Pat', last_name: 'Creator', email,
    phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: `https://instagram.com/${handle}`, audience: '1k to 10k' }] }), 'ip')).id));
  const A = await makeCreator('accA', 'acc-a@example.test'), B = await makeCreator('accB', 'acc-b@example.test'), SELF = await makeCreator('accSelf', 'acc-self@example.test');
  await pool.query("INSERT INTO creator_links(creator_id,label,source,campaign) VALUES($1,'Bio','instagram','bio')", [A.creator.id]);
  const cid = () => crypto.randomBytes(32).toString('base64url');
  // One device per cookie: the same IP and browser inside an hour is a repeat, so tests give each visitor their own.
  const ipOf = cookie => 'ip-' + cookie.slice(0, 12);
  const at = (days, hours = 0) => new Date(Date.now() - days * DAY - hours * HOUR);
  // A click through the real Store.click, then moved to the time it happened.
  const click = async (c, cookie, utm = {}, when = new Date()) => {
    const k = await store.click(c.creator, cookie, ipOf(cookie), 'UA test', utm);
    if (!k.repeat) await pool.query('UPDATE clicks SET ts=$1 WHERE id=$2', [when, k.id]);
    return k;
  };
  const register = async (email, cookie, c, when = null) => {
    const a = cleanRegistration({ first_name: 'Sam', last_name: 'Buyer', email, phone: '0400222333', consent: true, creator_code: c?.creator.code });
    const r = await store.register(a, cookie ? { ca_cid: cookie, ca_ref: c?.creator.code } : {}, 'ip');
    if (when && !r.existing) await pool.query('UPDATE registrations SET ts=$1 WHERE id=$2', [when, r.id]);
    return r;
  };
  const attend = async (email, when) => { await store.attend(email); await pool.query('UPDATE registrations SET attended_at=$1 WHERE email_hmac=$2 AND attended_at IS NOT NULL', [when, p.email(email)]); };
  let n = 0;
  const charge = async (email, { fee = 2000, amount = 99700, refunded = 0, secs = -3600, id = `ch_acc${++n}`, event = `evt_${id}_${refunded}`, currency = 'aud', created } = {}) => {
    await handleStripe(pool, { id: event, type: refunded ? 'charge.refunded' : 'charge.succeeded', data: { object: { id, amount, amount_refunded: refunded,
      created: created ?? Math.floor(Date.now() / 1000) + secs, currency, receipt_email: email, metadata: { product_id: 'prod_seat' },
      balance_transaction: { id: `txn_${id}`, fee, net: amount - fee, currency } } } }, env, p, () => {});
    return row('SELECT p.*,c.amount AS commission,c.reversed_amount,c.status AS cstatus,c.creator_id AS credited FROM payments p LEFT JOIN commissions c ON c.payment_id=p.id AND c.status<>\'clawback_owed\' WHERE p.stripe_charge_id=$1', [id]);
  };
  const m = async (c, since, until = null) => (await groupedMetrics(pool, c.creator.id, since, until))[c.creator.id] || emptyMetrics();
  const win = days => metrics.window(days);

  await t.test('clicks: refresh, back button and concurrent requests are one counted click per person, creator and hour; every request is still kept', async () => {
    const v = cid(), counted = (cookie, c = A) => count('SELECT count(*) n FROM counted_clicks WHERE cookie_id=$1 AND creator_id=$2', [cookie, c.creator.id]);
    const first = await click(A, v, { utm_source: 'instagram', utm_campaign: 'bio' });
    assert.equal(first.repeat, false);
    for (let i = 0; i < 3; i++) assert.equal((await store.click(A.creator, v, ipOf(v), 'UA test', { utm_campaign: 'bio', utm_source: 'instagram' })).repeat, true, 'same visitor, same creator');
    assert.equal(await counted(v), 1);
    assert.equal(await count('SELECT count(*) n FROM clicks WHERE cookie_id=$1', [v]), 4, 'the raw rows are kept with the reason repeat');
    assert.equal(await count("SELECT count(*) n FROM clicks WHERE cookie_id=$1 AND filter_reason='repeat' AND NOT counted", [v]), 3);
    assert.equal((await store.click(A.creator, v, ipOf(v), 'UA test', { utm_source: 'instagram', utm_campaign: 'other' })).repeat, true, 'a different link from the same person inside the hour is a repeat');
    await click(B, v, { utm_source: 'instagram', utm_campaign: 'bio' });
    assert.equal(await counted(v, B), 1, 'a different creator is a new click');
    await pool.query("UPDATE clicks SET ts=ts-interval '59 minutes' WHERE cookie_id=$1", [v]);
    assert.equal((await store.click(A.creator, v, ipOf(v), 'UA test', {})).repeat, true, 'at 59 minutes it is still a repeat');
    await pool.query("UPDATE clicks SET ts=ts-interval '2 minutes' WHERE cookie_id=$1", [v]);
    assert.equal((await store.click(A.creator, v, ipOf(v), 'UA test', {})).repeat, false, 'after 60 minutes the same person counts again');
    assert.equal(await counted(v), 2);
    const w = cid();
    await Promise.all(Array.from({ length: 6 }, () => store.click(A.creator, w, ipOf(w), 'UA test', { utm_campaign: 'race' })));
    assert.equal(await counted(w), 1, 'six simultaneous requests (prefetch racing the visit) count once');
    await pool.query('DELETE FROM clicks WHERE cookie_id IN ($1,$2)', [v, w]);
  });

  await t.test('HTTP /c/<code>: HEAD, unfurlers, crawlers and prefetch redirect without a click or a cookie; a person is counted once per refresh', async () => {
    server = await createServer({ pool, env, log: () => {} });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); await server.system?.initial;
    const base = `http://127.0.0.1:${server.address().port}`, code = SELF.creator.code;
    const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    const get = (headers, method = 'GET', q = '?utm_source=instagram&utm_campaign=bio&utm_content=k7') => fetch(`${base}/c/${code}${q}`, { method, redirect: 'manual', headers });
    const clicks = () => count('SELECT count(*) n FROM counted_clicks WHERE creator_id=$1', [SELF.creator.id]);
    for (const h of [{ 'user-agent': 'Slackbot-LinkExpanding 1.0' }, { 'user-agent': 'facebookexternalhit/1.1' }, { 'user-agent': 'Googlebot/2.1' }, { 'user-agent': 'curl/8.0' }, { 'user-agent': '' },
      { 'user-agent': safari, purpose: 'prefetch' }, { 'user-agent': safari, 'sec-purpose': 'prefetch;prerender' }]) {
      const r = await get(h); assert.equal(r.status, 302); assert.equal(r.headers.get('set-cookie'), null, JSON.stringify(h));
    }
    assert.equal((await get({ 'user-agent': safari }, 'HEAD')).status, 302);
    assert.equal(await clicks(), 0);
    const first = await get({ 'user-agent': safari });
    assert.equal(first.status, 302); assert.match(first.headers.get('location'), /utm_content=k7/);
    const cookie = first.headers.get('set-cookie').split(/,(?=\s*ca_)/).map(c => c.split(';')[0].trim()).join('; ');
    assert.match(cookie, /ca_cid=[\w-]{43}/);
    assert.equal(await clicks(), 1);
    for (let i = 0; i < 2; i++) await get({ 'user-agent': safari, cookie });
    assert.equal(await clicks(), 1, 'refresh twice');
    await get({ 'user-agent': safari, cookie }, 'GET', '?utm_source=tiktok&utm_campaign=bio');
    assert.equal(await clicks(), 1, 'another link from the same person inside the hour is a repeat');
    assert.equal((await row('SELECT utm FROM counted_clicks WHERE creator_id=$1 ORDER BY id LIMIT 1', [SELF.creator.id])).utm.utm_content, 'k7', 'per-kit-item utm_content is stored');
    assert.equal(await count("SELECT count(*) n FROM clicks WHERE creator_id=$1 AND filter_reason IN ('bot','prefetch')", [SELF.creator.id]), 7, 'bots and prefetches are kept as filtered rows, with no cookie');
    await pool.query('DELETE FROM touches WHERE creator_id=$1', [SELF.creator.id]); await pool.query('DELETE FROM clicks WHERE creator_id=$1', [SELF.creator.id]);
  });

  await t.test('sign-ups: a double submit is one; a creator signing up through their own link earns nothing; no cookie or a wrong ref goes to review', async () => {
    const v = cid(); await click(A, v, { utm_campaign: 'bio' });
    const first = await register('dbl@example.test', v, A), again = await register('dbl@example.test', v, A);
    assert.equal(again.existing, true); assert.equal(String(again.id), String(first.id)); assert.equal(again.creator.code, A.creator.code);
    assert.equal(await count('SELECT count(*) n FROM registrations WHERE email_hmac=$1', [p.email('dbl@example.test')]), 1);
    const other = cid(); await click(A, other); await register('dbl@example.test', other, A);
    assert.equal(await count('SELECT count(*) n FROM registrations WHERE email_hmac=$1', [p.email('dbl@example.test')]), 2, 'another browser is another sign-up (existing behaviour, re-registration keeps working)');
    const own = cid(); await click(SELF, own);
    const mine = await register('acc-self@example.test', own, SELF);
    assert.equal(mine.creator.id, SELF.creator.id, 'a creator signing up on their own link is held, not discarded');
    assert.deepEqual(await row('SELECT creator_id,needs_review,flags FROM registrations WHERE id=$1', [mine.id]), { creator_id: SELF.creator.id, needs_review: false, flags: ['self_referral'] });
    assert.equal(await count('SELECT count(*) n FROM counted_registrations WHERE id=$1', [mine.id]), 0, 'and never shown in any creator total');
    const none = await register('nocookie@example.test', null, A);
    assert.deepEqual(await row('SELECT creator_id,suggested_creator_id,needs_review FROM registrations WHERE id=$1', [none.id]), { creator_id: null, suggested_creator_id: A.creator.id, needs_review: true });
    const wrong = cid(); await click(B, wrong);
    const mismatch = await register('wrongref@example.test', wrong, A);
    assert.equal(mismatch.creator, null, 'the recorded click was B, the page said A: not credited without review');
    assert.equal((await row('SELECT needs_review FROM registrations WHERE id=$1', [mismatch.id])).needs_review, true);
    await pool.query('DELETE FROM registrations WHERE email_hmac = ANY($1)', [['dbl@example.test', 'acc-self@example.test', 'nocookie@example.test', 'wrongref@example.test'].map(e => p.email(e))]);
    await pool.query('DELETE FROM clicks WHERE cookie_id = ANY($1)', [[v, other, own, wrong]]);
  });

  await t.test('attribution: last click wins, the 90 day window is inclusive of the boundary and not a second past it', async () => {
    const v = cid();
    await click(B, v, { utm_campaign: 'x' }, at(20)); await click(A, v, {}, at(5)); await click(B, v, {}, at(1));
    const r = await register('last@example.test', v, B);
    assert.equal(r.creator.code, B.creator.code, 'last click (B) before the sign-up');
    // Boundary: a click exactly 90 days before the sign-up still counts; one second older does not.
    const edge = cid(); await pool.query('INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,ts) VALUES($1,$2,\'ip\',\'ua\',\'{}\',now()-interval \'90 days\'+interval \'2 seconds\')', [A.creator.id, edge]);
    assert.equal((await register('edge-in@example.test', edge, A)).creator.code, A.creator.code);
    const late = cid(); await pool.query('INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,ts) VALUES($1,$2,\'ip\',\'ua\',\'{}\',now()-interval \'90 days\'-interval \'2 seconds\')', [A.creator.id, late]);
    assert.equal((await register('edge-out@example.test', late, A)).creator, null);
    await pool.query('DELETE FROM registrations WHERE email_hmac = ANY($1)', [['last@example.test', 'edge-in@example.test', 'edge-out@example.test'].map(e => p.email(e))]);
    await pool.query('DELETE FROM clicks WHERE cookie_id = ANY($1)', [[v, edge, late]]);
  });

  await t.test('sales: matched by buyer email across devices, last touch wins, outside 90 days or by the creator themselves earns nothing', async () => {
    // Cross-device: signed up on a phone, paid on a laptop with no cookie.
    const v = cid(); await click(A, v, {}, at(10)); await register('xdev@example.test', v, A, at(10));
    const sale = await charge('xdev@example.test');
    assert.equal(String(sale.credited), String(A.creator.id)); assert.equal(Number(sale.commission), 4885);
    // Two creators: sign up via A, then click B's link on the same browser, then buy. Was: B was paid. Who should get it is owner decision C1, still open,
    // and the click does not say who made it (R-41): the sale waits for the owner with the sign-up's creator named.
    const w = cid(); await click(A, w, {}, at(12)); await register('two@example.test', w, A, at(12)); await click(B, w, {}, at(2));
    const two = await charge('two@example.test');
    assert.equal(String(two.credited), String(A.creator.id)); assert.deepEqual((await pool.query('SELECT c.review_status,c.flags FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.email_hmac=$1', [p.email('two@example.test')])).rows, [{ review_status: 'held', flags: ['click_unclear', 'unclear_order'] }]);
    assert.equal(await count('SELECT count(*) n FROM registrations WHERE email_hmac=$1 AND creator_id=$2', [p.email('two@example.test'), A.creator.id]), 1);
    // Window boundary, to the second: the sign-up credit is at attributed_at; the sale at charge.created.
    const created = Math.floor(Date.now() / 1000) - 7200;
    for (const [email, offset, credited] of [['in90@example.test', 90 * 86400, true], ['out90@example.test', 90 * 86400 + 1, false]]) {
      const v2 = cid(); await click(A, v2, {}, at(1)); const r = await register(email, v2, A);
      await pool.query('UPDATE registrations SET attributed_at=$2 WHERE id=$1', [r.id, new Date((created - offset) * 1000)]);
      await pool.query('UPDATE clicks SET ts=$2 WHERE cookie_id=$1', [v2, new Date((created - offset) * 1000)]);
      const out = await charge(email, { created });
      assert.equal(out.credited != null, credited, email); if (!credited) assert.equal(out.cstatus, null);
    }
    // The creator buying through their own link is not a commission.
    const own = cid(); await click(SELF, own, {}, at(1));
    const self = await charge('acc-self@example.test');
    assert.equal(self.credited, null); assert.equal(await count('SELECT count(*) n FROM commissions WHERE payment_id=$1', [self.id]), 0);
    // Nobody referred them.
    assert.equal((await charge('stranger@example.test')).credited, null);
  });

  await t.test('commission money: 5% of net rounded half up; Stripe retries and out-of-order refunds change nothing; refund, dispute and clawback reverse exactly', async () => {
    const buyer = async (email, c) => { const v = cid(); await click(c, v, {}, at(3)); await register(email, v, c, at(3)); };
    for (const [email, fee, want] of [['r1@example.test', 1999, 4885], ['r2@example.test', 1990, 4886], ['r3@example.test', 1991, 4885], ['r4@example.test', 0, 4985]]) {
      await buyer(email, A); const pay = await charge(email, { fee });
      assert.equal(Number(pay.net), 99700 - fee); assert.equal(Number(pay.commission), want, `net ${99700 - fee} => ${want}`);
    }
    // The same Stripe event twice, and the same charge under a new event id: one payment, one commission.
    await buyer('retry@example.test', A);
    const a = await charge('retry@example.test', { id: 'ch_retry', event: 'evt_retry' }); await charge('retry@example.test', { id: 'ch_retry', event: 'evt_retry' }); await charge('retry@example.test', { id: 'ch_retry', event: 'evt_retry_2' });
    assert.equal(await count("SELECT count(*) n FROM payments WHERE stripe_charge_id='ch_retry'"), 1); assert.equal(await count('SELECT count(*) n FROM commissions WHERE payment_id=$1', [a.id]), 1);
    // Partial refund reverses proportionally (4885 * 49850 / 99700 = 2442.5, half up 2443); a later, smaller refund event arriving late never lowers it.
    await charge('retry@example.test', { id: 'ch_retry', refunded: 49850, event: 'evt_retry_half' });
    await charge('retry@example.test', { id: 'ch_retry', refunded: 10000, event: 'evt_retry_late' });
    let c = await row('SELECT p.refunded_amount,c.amount,c.reversed_amount,c.status FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.id=$1', [a.id]);
    assert.deepEqual([Number(c.refunded_amount), Number(c.amount), Number(c.reversed_amount), c.status], [49850, 4885, 2443, 'pending']);
    // Full refund: commission reversed, the person is no longer a partner.
    const before = (await m(A, new Date(0))).partners;
    await charge('retry@example.test', { id: 'ch_retry', refunded: 99700, event: 'evt_retry_full' });
    c = await row('SELECT c.amount,c.reversed_amount,c.status FROM commissions c WHERE payment_id=$1', [a.id]);
    assert.deepEqual([Number(c.amount), Number(c.reversed_amount), c.status], [4885, 4885, 'reversed']);
    assert.equal((await m(A, new Date(0))).partners, before - 1);
    // Dispute lost reverses like a refund; won gives it back.
    await buyer('dispute@example.test', A); const d = await charge('dispute@example.test', { id: 'ch_disp' });
    const dispute = (status, id) => handleStripe(pool, { id, type: 'charge.dispute.updated', data: { object: { id: 'dp_1', charge: 'ch_disp', amount: 99700, status } } }, env, p, () => {});
    await dispute('lost', 'evt_dp_lost');
    assert.equal(Number((await row('SELECT reversed_amount x FROM commissions WHERE payment_id=$1', [d.id])).x), 4885);
    await dispute('lost', 'evt_dp_lost');
    await dispute('won', 'evt_dp_won');
    assert.equal(Number((await row('SELECT reversed_amount x FROM commissions WHERE payment_id=$1', [d.id])).x), 0);
    // Paid out, then refunded: the creator owes it back as one open clawback row, however many times Stripe repeats.
    await buyer('paid@example.test', B); const paid = await charge('paid@example.test', { id: 'ch_paid' });
    await pool.query("UPDATE commissions SET status='paid',paid_at=now() WHERE payment_id=$1", [paid.id]);
    await charge('paid@example.test', { id: 'ch_paid', refunded: 99700, event: 'evt_paid_full' }); await charge('paid@example.test', { id: 'ch_paid', refunded: 99700, event: 'evt_paid_full_2' });
    assert.equal(await count("SELECT count(*) n FROM commissions WHERE payment_id=$1 AND status='clawback_owed'", [paid.id]), 1);
    assert.equal(Number((await row("SELECT amount x FROM commissions WHERE payment_id=$1 AND status='clawback_owed'", [paid.id])).x), -4885);
    assert.equal((await m(B, new Date(0))).money.aud.clawback_owed, 4885);
    // Currency is kept per currency, never added to AUD.
    await buyer('usd@example.test', B); await charge('usd@example.test', { currency: 'usd', id: 'ch_usd' });
    const money = (await m(B, new Date(0))).money;
    assert.equal(money.usd.earned, 4885); assert.ok(money.aud.earned !== money.usd.earned + money.aud.earned);
  });

  await t.test('attendance counts once, at the time they attended, and only for the creator who got the sign-up', async () => {
    const v = cid(); await click(B, v, {}, at(1)); await register('att@example.test', v, B, at(1));
    const b0 = (await m(B, win(7).since, win(7).until)).attended;
    await attend('att@example.test', at(0, 1)); await store.attend('att@example.test'); await store.attend('ATT@example.test');
    assert.equal((await m(B, win(7).since, win(7).until)).attended, b0 + 1, 'repeat attendance events are one');
    assert.equal(await count('SELECT count(*) n FROM registrations WHERE email_hmac=$1 AND attended_at IS NOT NULL', [p.email('att@example.test')]), 1);
    await store.attend('nobody-registered@example.test');
    assert.equal(await count('SELECT count(*) n FROM registrations WHERE email_hmac=$1', [p.email('nobody-registered@example.test')]), 0, 'attendance never creates a sign-up');
  });

  await t.test('window edges: Brisbane midnight in, the instant before the window out, today counted, daily rows add up to the headline', async () => {
    const w7 = win(7);
    const put = ts => pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,ts) VALUES($1,$2,'ip','ua','{\"utm_campaign\":\"edge\"}',$3)", [SELF.creator.id, cid(), ts]);
    await pool.query('DELETE FROM touches WHERE creator_id=$1', [SELF.creator.id]); await pool.query('DELETE FROM clicks WHERE creator_id=$1', [SELF.creator.id]);
    await put(new Date(+w7.since - 1)); await put(w7.since); await put(new Date(+w7.until - 1)); await put(w7.until);
    const got = await m(SELF, w7.since, w7.until);
    assert.equal(got.clicks, 2, 'since is in, one millisecond before is out, the last millisecond of today is in, tomorrow is out');
    const report = await portal.report(pool, SELF.creator.id, new URLSearchParams('range=7'));
    assert.equal(report.current.clicks, 2); assert.equal(report.daily.length, 7); assert.equal(report.daily.reduce((a, d) => a + d.clicks, 0), 2);
    assert.deepEqual(report.daily.map(d => d.day), metrics.dayKeys(7));
    assert.equal(report.daily[0].clicks, 1, 'the first Brisbane day of the window'); assert.equal(report.daily[6].clicks, 1, 'today');
    assert.equal((await portal.report(pool, SELF.creator.id, new URLSearchParams('range=30'))).daily.length, 30);
    assert.equal((await portal.report(pool, SELF.creator.id, new URLSearchParams('range=all'))).daily.length, 365);
    const admin = (await hub.daily(pool, 7)); assert.deepEqual(admin.map(d => d.day), metrics.dayKeys(7));
    assert.equal(consoleData.dayKeys(7).join(), metrics.dayKeys(7).join());
    // Previous period is the 7 days straight before, no overlap and no gap.
    await put(new Date(+w7.since - DAY)); await put(new Date(+w7.previous - 1));
    const prev = await m(SELF, w7.previous, w7.since); assert.equal(prev.clicks, 2, 'one at since-1ms and one at since-1day are in the previous period; the one at since-1ms of the 7 days before that is not');
    await pool.query('DELETE FROM clicks WHERE creator_id=$1', [SELF.creator.id]);
  });

  await t.test('one scenario, one answer: console, portal, mobile and the leaderboard show identical figures for the same creator and period', async () => {
    // Only the rows the tests above made. TRUNCATE ... CASCADE would also empty every table that points at them, whatever its ON DELETE says, creators included.
    // One statement, because contacts and touches point at each other and the links are checked when it ends.
    await pool.query(`WITH ${['events', 'commissions', 'registrations', 'payments', 'touches', 'contacts', 'clicks'].map(x => `d_${x} AS (DELETE FROM ${x})`).join(',')} SELECT 1`);
    for (const x of ['events', 'commissions', 'registrations', 'payments', 'touches', 'contacts', 'clicks']) assert.equal(await count(`SELECT count(*)::int n FROM ${x}`), 0, x);
    assert.equal(await count('SELECT count(*)::int n FROM creators'), 3, 'the creators stay');
    const person = async (email, c, { clickDays, utm = {}, regDays = clickDays, payDays = null, refunded = 0, attendedDays = null }) => {
      const v = cid(); await click(c, v, utm, at(clickDays)); await register(email, v, c, at(regDays));
      if (attendedDays != null) await attend(email, at(attendedDays));
      if (payDays != null) await charge(email, { secs: -payDays * 86400, ...(refunded ? { refunded, event: `evt_${email}_r` } : {}), id: `ch_${email}` });
      if (refunded && payDays != null) await charge(email, { secs: -payDays * 86400, refunded, id: `ch_${email}`, event: `evt_${email}_r2` });
    };
    const bio = { utm_source: 'instagram', utm_campaign: 'bio', utm_content: 'k3' };
    await person('s1@example.test', A, { clickDays: 3, utm: bio, attendedDays: 2, payDays: 1 });
    await click(A, cid(), bio, at(3));
    await person('s3@example.test', A, { clickDays: 10, payDays: 8, refunded: 49850 });
    await person('s4@example.test', A, { clickDays: 40, attendedDays: 35, payDays: 38, refunded: 99700 });
    await click(A, cid(), {}, at(100));
    await click(B, cid(), {}, at(1));
    const want = {
      7: { clicks: 2, registrations: 1, attended: 1, partners: 1, earned: 4885 },
      30: { clicks: 3, registrations: 2, attended: 1, partners: 2, earned: 7327 },
      90: { clicks: 4, registrations: 3, attended: 2, partners: 2, earned: 7327 },
      all: { clicks: 5, registrations: 3, attended: 2, partners: 2, earned: 7327 } };
    const counts30 = { clicks: 3, registrations: 2, attended: 1, partners: 2 };
    const show = x => ({ clicks: x.clicks, registrations: x.registrations, attended: x.attended, partners: x.partners });
    for (const [range, exp] of Object.entries(want)) {
      const { earned, ...counts } = exp, creator = A.creator, q = new URLSearchParams({ range }), days = range === 'all' ? null : Number(range);
      const w = days ? win(days) : { since: new Date(0), until: win(1).until };
      const core = await m(A, w.since, w.until), page = (await portal.report(pool, creator.id, q)).current;
      assert.deepEqual(show(core), counts, `groupedMetrics ${range}`); assert.equal(core.money.aud.earned, earned, `earned ${range}`);
      assert.deepEqual(show(page), counts, `portal Results ${range}`); assert.equal(page.money.aud.earned, earned);
      const mobile = await mobileData.results(s, creator, q); assert.deepEqual(mobile.current, counts, `mobile Results ${range}`);
      const board = (await hub.leaderboard(store, creator.id, range)).find(r => r.me);
      if (range === '30' || range === 'all') assert.deepEqual({ clicks: board.clicks, registrations: board.registrations, partners: board.partners }, { clicks: counts.clicks, registrations: counts.registrations, partners: counts.partners }, `leaderboard ${range}`);
      if (days && [7, 30].includes(days)) {
        const rep = await portal.report(pool, creator.id, q);
        for (const k of ['clicks', 'registrations', 'attended', 'partners']) { assert.equal(rep.links.reduce((a, l) => a + l[k], 0), counts[k], `links add up: ${k} ${range}`); assert.equal(rep.platforms.reduce((a, l) => a + l[k], 0), counts[k], `platforms add up: ${k} ${range}`); }
        assert.equal(rep.daily.reduce((a, d) => a + d.clicks, 0), counts.clicks, `daily chart adds up ${range}`);
      }
    }
    // Console: creators table (all time), profile, Links, Home (all creators), the admin overview and the partner API all read the same numbers.
    const table = (await store.creators()).find(c => String(c.id) === String(A.creator.id)).metrics; assert.deepEqual(show(table), { clicks: 5, registrations: 3, attended: 2, partners: 2 });
    const profile = await consolePages.creatorProfile(s, A.creator.id);
    assert.deepEqual(show(profile.report.current), counts30); assert.deepEqual([profile.life.registrations, profile.life.partners], [3, 2]);
    assert.equal(profile.series.clicks.reduce((a, b) => a + b, 0), want[30].clicks, 'profile sparkline adds up to the 30 day headline');
    assert.equal(profile.series.signups.reduce((a, b) => a + b, 0), want[30].registrations);
    const links = await consolePages.linksPage(s, '30', '');
    const mine = links.links.filter(l => l.creatorId === String(A.creator.id));
    assert.equal(mine.reduce((a, l) => a + l.clicks, 0), want[30].clicks); assert.equal(mine.reduce((a, l) => a + l.signups, 0), want[30].registrations);
    const home = await consoleData.home(s, 30);
    const both = { clicks: want[30].clicks + 1, signups: want[30].registrations, attended: want[30].attended, partners: want[30].partners };
    assert.deepEqual(home.funnel, both, 'Home totals = sum of the creator rows, partners counted as people not payments');
    const ov = await hub.overview(pool, 30); assert.deepEqual([ov.clicks, ov.registrations, ov.attended], [both.clicks, both.signups, both.attended]);
    const home7 = await consoleData.home(s, 7); assert.equal(home7.funnel.clicks, want[7].clicks + 1); assert.equal(home7.funnel.partners, want[7].partners);
    // Mobile Home month line.
    const mh = await mobileData.home(s, A.creator); assert.deepEqual({ clicks: mh.month.clicks, registrations: mh.month.registrations, attended: mh.month.attended, partners: mh.month.partners }, counts30);
    assert.match(mh.month.sentence, /^3 clicks and 2 sign-ups in the last 30 days\.$/);
    // Per creative (kit item 3): clicks, sign-ups and sales from the same events; the refunded buyer is not a sale.
    const creative = await row("SELECT count(*)::int n FROM clicks WHERE creator_id=$1 AND utm->>'utm_content'='k3'", [A.creator.id]); assert.equal(creative.n, 2);
  });

  await t.test('reconciliation script: the scenario above has no mismatches; a wrong commission or creator is caught; it writes nothing', async () => {
    const snapshot = async () => JSON.stringify(await Promise.all(['clicks', 'registrations', 'payments', 'commissions', 'admin_audit', 'touches'].map(tb => row(`SELECT count(*)::int n FROM ${tb}`))));
    const before = await snapshot();
    const clean = await reconcile(pool);
    assert.deepEqual(clean.mismatches, []); assert.ok(clean.commissionsChecked >= 3); assert.equal(clean.creators, 3);
    assert.equal(await snapshot(), before, 'read only');
    const pay = await row("SELECT p.id FROM payments p JOIN commissions c ON c.payment_id=p.id WHERE c.status='pending' AND p.refunded_amount=0 ORDER BY p.id LIMIT 1");
    await pool.query('UPDATE commissions SET amount=amount+1 WHERE payment_id=$1', [pay.id]);
    assert.ok((await reconcile(pool)).mismatches.some(x => x.field === 'commission.amount' && x.where === `payment ${pay.id}`));
    await pool.query('UPDATE commissions SET amount=amount-1 WHERE payment_id=$1', [pay.id]);
    await pool.query('UPDATE commissions SET creator_id=$2 WHERE payment_id=$1', [pay.id, SELF.creator.id]);
    assert.ok((await reconcile(pool)).mismatches.some(x => x.field === 'commission.creator'));
    await pool.query('UPDATE commissions SET creator_id=$2 WHERE payment_id=$1', [pay.id, A.creator.id]);
    assert.deepEqual((await reconcile(pool)).mismatches, []);
  });
});
