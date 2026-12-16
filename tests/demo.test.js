// Demo instance: the seed refuses without DEMO_MODE, is idempotent, tells a coherent story through the real code paths, and the
// "Sample data" marker exists only when DEMO_MODE=1. Own schema in a throwaway PostgreSQL, same setup as money-v2.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const demo = require('../backend/lib/demo');
const { seed } = require('../scripts/demo-seed');
const { createServer } = require('../backend/server');
const { signSession, adminBinding } = require('../backend/lib/security');
const { commission, HOLD, SEAT_PRICE_CENTS } = require('../backend/lib/rules');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;
const DAY = 86400000;

test('demo mode helpers', () => {
  assert.equal(demo.tag({}), '');
  assert.equal(demo.foot({}), '');
  assert.equal(demo.tag({ DEMO_MODE: '0' }), '', 'only the exact value 1 turns it on');
  assert.equal(demo.tag({ DEMO_MODE: 'true' }), '');
  assert.match(demo.tag({ DEMO_MODE: '1' }), /Sample data/);
  const env = { DEMO_MODE: '1', STRIPE_SECRET_KEY: 'x', STRIPE_WEBHOOK_SECRET: 'x', GHL_HOOK: 'x', GHL_APPROVED_HOOK: 'x', GHL_INBOUND_SECRET: 'x', WORKSHOP_URL: 'x', EXPO_ACCESS_TOKEN: 'x',
    MOBILE_AUTH_EMAIL_HOOK: 'x', GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'x', PORT: '3000', DATABASE_URL: 'postgres://x', NEXT_WORKSHOP: 'x' };
  demo.lock(env);
  assert.deepEqual(Object.keys(env).sort(), ['DATABASE_URL', 'DEMO_MODE', 'NEXT_WORKSHOP', 'PORT'], 'every outbound connector variable is removed, nothing else');
});

test('the seed refuses to run without DEMO_MODE=1', async () => {
  let queried = false;
  const system = { pool: { connect: async () => { queried = true; }, query: async () => { queried = true; } }, privacy: {}, env: {} };
  await assert.rejects(seed(system), /DEMO_MODE=1/);
  await assert.rejects(seed(system, { env: { DEMO_MODE: '0', DEMO_CREATOR_PASSWORD: 'x'.repeat(12) } }), /DEMO_MODE=1/);
  assert.equal(queried, false, 'nothing touches the database');
});

test('demo seed', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server, uploads;
  const schema = 'test_' + crypto.randomBytes(8).toString('hex');
  const saved = process.env.DEMO_MODE;
  t.after(async () => {
    if (saved === undefined) delete process.env.DEMO_MODE; else process.env.DEMO_MODE = saved;
    try {
      if (server?.listening) await new Promise(r => server.close(r));
      if (pool) await pool.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      if (uploads) fs.rmSync(uploads, { recursive: true, force: true });
      if (dir) {
        try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch { /* not started */ }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-demo-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-demo-media-'));
  const mayaPassword = crypto.randomBytes(12).toString('base64url');
  // Stripe and GHL variables are set on purpose: the seed must not use them.
  const env = { DATABASE_URL: 'postgresql://unused/unused', DATA_KEY: 'cd'.repeat(32), HMAC_KEY: 'demo-test-key-'.repeat(4), ADMIN_PASSWORD: 'demo-owner-' + crypto.randomBytes(6).toString('hex'),
    PUBLIC_URL: 'http://127.0.0.1', UPLOADS_DIR: uploads, DEMO_MODE: '1', DEMO_CREATOR_PASSWORD: mayaPassword,
    STRIPE_SECRET_KEY: 'sk_test_must_not_be_used', GHL_HOOK: 'http://127.0.0.1:9/never', NEXT_WORKSHOP: '2026-12-18T19:00:00+10:00|Free live workshop: AI Distribution partners' };
  const fetched = [], realFetch = globalThis.fetch;
  globalThis.fetch = (...a) => { fetched.push(String(a[0])); return realFetch(...a); };
  t.after(() => { globalThis.fetch = realFetch; });
  server = await createServer({ pool, env, log: () => {} });
  await server.system.initial;
  const system = server.system, one = async (sql, v) => (await pool.query(sql, v)).rows[0], all = async (sql, v) => (await pool.query(sql, v)).rows;

  await t.test('seeds an empty database once', async () => {
    assert.equal(await seed(system, { log: () => {} }), true);
    const counts = await one(`SELECT (SELECT count(*) FROM creators)::int creators, (SELECT count(*) FROM applications WHERE status='pending')::int pending,
      (SELECT count(*) FROM workshops)::int workshops, (SELECT count(*) FROM staff)::int staff, (SELECT count(*) FROM payments)::int payments`);
    assert.deepEqual(counts, { creators: 8, pending: 2, workshops: 3, staff: 4, payments: 8 });
    assert.equal(await seed(system, { log: () => {} }), false, 'a second run finds data and stops');
    assert.equal((await one('SELECT count(*)::int n FROM creators')).n, 8);
    assert.equal((await one('SELECT count(*)::int n FROM payments')).n, 8);
  });

  await t.test('owner notes 14 Dec: kit pieces creators posted have clicks and sign-ups through their own links; unposted pieces have none', async () => {
    const tiles = await require('../backend/lib/console-pages').kitPage(system, false);
    const posted = tiles.filter(x => x.creators > 0), unposted = tiles.filter(x => !x.creators);
    assert.ok(posted.length && posted.every(x => x.clicks > 0), 'every posted piece has clicks');
    assert.ok(posted.reduce((n, x) => n + x.signups, 0) > 0, 'and some sign-ups');
    assert.ok(unposted.every(x => x.clicks === 0 && x.signups === 0));
  });

  await t.test('creators: stages, photos on creators only, fake identities', async () => {
    const list = await system.store.creators();
    assert.equal(list.length, 8);
    for (const c of list) assert.match(c.photo_url, /^\/media\/[a-f0-9]{40}\.(png|jpg|webp)$/, c.display_name);
    assert.deepEqual([...new Set(list.map(c => c.status))].sort(), ['active', 'inactive']);
    assert.equal(list.filter(c => !c.agreement_accepted_at).length, 2, 'two are still onboarding');
    for (const a of await system.store.applications()) {
      assert.match(a.data.email, /@example\.com$/);
      assert.match(a.data.phone, /^0400 000 \d{3}$/);
    }
    for (const file of (await all('SELECT photo_url FROM creators')).map(r => r.photo_url)) assert.ok(fs.existsSync(path.join(uploads, file)), file + ' was written under /media');
    assert.equal((await one("SELECT count(*)::int n FROM staff WHERE photo_url<>''")).n, 0, 'staff have no photos');
  });

  await t.test('sales: the real webhook path, 5% of net, hold and paid states', async () => {
    const pays = await all('SELECT p.*,c.amount AS commission,c.status AS cstatus,c.rate_bp FROM payments p JOIN commissions c ON c.payment_id=p.id ORDER BY p.ts');
    assert.equal(pays.length, 8);
    for (const p of pays) {
      assert.equal(Number(p.gross), SEAT_PRICE_CENTS); assert.equal(p.currency, 'aud'); assert.equal(p.status, 'seat');
      assert.equal(Number(p.commission), Number(commission(Number(p.net), p.rate_bp)), 'commission is 5% of net, from the engine');
      assert.ok(+new Date(p.ts) < Date.now());
    }
    const age = p => Date.now() - +new Date(p.ts);
    assert.ok(pays.some(p => p.cstatus === 'paid'), 'one payout recorded');
    assert.ok(pays.filter(p => p.cstatus === 'pending' && age(p) >= HOLD).length >= 2, 'some are ready');
    assert.ok(pays.filter(p => p.cstatus === 'pending' && age(p) < HOLD).length >= 2, 'some are on hold');
    assert.equal((await one("SELECT count(*)::int n FROM commissions WHERE review_status='held'")).n, 1, 'the newest waits for review');
    assert.equal((await one("SELECT count(*)::int n FROM payout_requests WHERE status='paid'")).n, 1);
    const events = await all("SELECT id FROM stripe_events WHERE id LIKE 'evt_demo_%'");
    assert.equal(events.length, 8, 'each sale arrived as a fake test event');
  });

  await t.test('workshops, guests and the kit', async () => {
    const ws = await all('SELECT * FROM workshops ORDER BY starts_at');
    assert.deepEqual(ws.map(w => w.status), ['ended', 'ended', 'scheduled']);
    assert.equal(new Date(ws[2].starts_at).toISOString(), '2026-12-18T09:00:00.000Z', 'Fri 18 Dec 2026, 7pm Brisbane');
    assert.ok((await all("SELECT 1 FROM workshop_registrants WHERE outcome='attended'")).length > 20);
    const kit = await all("SELECT * FROM hub_items WHERE kind='content' AND kit_position IS NOT NULL AND deleted_at IS NULL ORDER BY kit_position");
    assert.ok(kit.length >= 15); assert.equal(kit.filter(k => k.banner).length, 2); assert.ok(kit[0].banner && kit[1].banner, 'banners come first');
    for (const k of kit.filter(x => x.media_url)) assert.ok(fs.existsSync(path.join(uploads, k.media_url)), k.media_url);
    assert.ok((await one('SELECT count(*)::int n FROM clicks WHERE ts<now()-interval \'20 days\'')).n > 100, 'thirty days of clicks, not one burst');
  });

  await t.test('nothing went outbound', async () => {
    assert.deepEqual(fetched.filter(u => !u.startsWith('http://127.0.0.1')), []);
    assert.equal((await one("SELECT count(*)::int n FROM messages WHERE status<>'queued'")).n, 0);
    assert.equal((await one('SELECT count(*)::int n FROM webhook_deliveries')).n, 0);
  });

  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const admin = 'ca_admin=' + encodeURIComponent(signSession({ role: 'admin', binding: adminBinding(env) }, env.HMAC_KEY));
  const maya = async () => { const c = await one("SELECT id,dashboard_token_hash FROM creators WHERE status='active' ORDER BY id LIMIT 1"); return 'ca_creator=' + encodeURIComponent(signSession({ role: 'creator', id: c.id, binding: c.dashboard_token_hash }, env.HMAC_KEY)); };
  const get = async (p, cookie) => { const r = await fetch(base + p, { headers: { Cookie: cookie }, redirect: 'manual' }); return { status: r.status, text: await r.text() }; };

  await t.test('the Sample data marker is there with DEMO_MODE=1 and gone without it', async () => {
    const cookie = await maya();
    process.env.DEMO_MODE = '1';
    assert.match((await get('/admin', admin)).text, /demo-tag">Sample data/);
    assert.match((await get('/hub', cookie)).text, /demo-foot"><span class="demo-tag">Sample data/);
    for (const p of ['/hub/workshops', '/hub/links', '/hub/settings']) assert.match((await get(p, cookie)).text, /demo-foot/, p + ' carries the marker too');
    delete process.env.DEMO_MODE;
    for (const [p, c] of [['/admin', admin], ['/hub', cookie], ['/hub/links', cookie], ['/hub/workshops', cookie]]) {
      const page = await get(p, c);
      assert.equal(page.status, 200); assert.doesNotMatch(page.text, /Sample data|demo-tag|demo-foot/);
    }
  });

  await t.test('the creator portal never shows the new partner price, and Maya can sign in', async () => {
    const cookie = await maya();
    for (const p of ['/hub', '/hub/content', '/hub/results', '/hub/training', '/hub/leaderboard', '/hub/payouts']) {
      const page = await get(p, cookie);
      assert.equal(page.status, 200, p); assert.doesNotMatch(page.text, /6,997|699,?700/, p);
    }
    const hub = require('../backend/lib/hub');
    assert.ok(await hub.login(system.store, 'maya.reid@example.com', mayaPassword));
    assert.equal(await hub.login(system.store, 'maya.reid@example.com', 'wrong-password-123'), null);
  });

  await t.test('Links control: per-link clicks add up to the creator total, the number every other screen shows', async () => {
    const cl = require('../backend/lib/console-links'), { groupedMetrics } = require('../backend/lib/store'), win = require('../backend/lib/metrics').window(30);
    assert.equal((await one('SELECT count(*)::int n FROM clicks WHERE link_id IS NULL')).n, 0, 'the seed saves a link id with every click, as /c/ does');
    // A click saved before links existed has no link id. It still belongs to the main link, so the sum cannot drift.
    const maya = await one("SELECT id FROM creators WHERE status='active' ORDER BY id LIMIT 1");
    await pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,counted) VALUES($1,'legacy-cookie-0000000000000000000000000000000','legacy-ip','demo','{}',true)", [maya.id]);
    let seen = 0;
    for (const c of await all("SELECT id FROM creators WHERE status='active'")) {
      const total = (await groupedMetrics(pool, c.id, win.since, win.until))[c.id]?.clicks || 0, perLink = (await cl.list(pool, { creator: String(c.id) })).rows.reduce((n, r) => n + r.clicks_30d, 0);
      assert.equal(perLink, total, `creator ${c.id}: per-link ${perLink} vs total ${total}`);
      seen += total;
    }
    assert.ok(seen > 500, 'the demo really has clicks to count');
  });

  await t.test('the owner Home figure is the sum of the new partners', async () => {
    const home = (await get('/admin', admin)).text, total = (await one("SELECT sum(gross)::bigint v FROM payments WHERE status='seat'")).v;
    const dollars = (Number(total) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
    assert.ok(home.includes('$' + dollars), `Home shows $${dollars}`);
    assert.match(home, /8 new partners/);
  });
});
