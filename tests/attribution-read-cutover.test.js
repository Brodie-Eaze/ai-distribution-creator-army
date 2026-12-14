// Phase E read cutover (docs/attribution/DESIGN.md sections 16, 21, 22): every screen reads read.js behind its own read_api_<screen> flag.
// Flag off gives today's numbers, flag on gives the engine's; the owner switches each one on the parity page, audit-logged;
// creator surfaces carry counts only (T-K3, T-K5, T-K8). Own database and server, same setup as journeys-admin.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { createServer } = require('../backend/server');
const creatorSession = require('./creator-session');
const { Store, groupedMetrics } = require('../backend/lib/store');
const { privacy, tokenHash } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const payments = require('../backend/lib/payments');
const metrics = require('../backend/lib/metrics');
const screens = require('../backend/engine/attribution/screens');
const read = require('../backend/engine/attribution/read');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

test('attribution read cutover', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'cut_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
      if (server) await new Promise(r => server.close(r));
      if (pool) await pool.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      if (dir) {
        try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch { /* not started */ }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-cut-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'cutover-key-'.repeat(4), ADMIN_PASSWORD: 'cutover-password',
    STRIPE_WEBHOOK_SECRET: 'whsec_test', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat', PUBLIC_URL: 'http://localhost' };
  server = await createServer({ pool, env, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); await server.system?.initial;
  const base = `http://127.0.0.1:${server.address().port}`, s = server.system;
  const p = privacy(env), store = new Store(pool, p, env), DAY = 86400000;
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const setMode = m => pool.query("INSERT INTO platform_settings(key,value) VALUES('attribution_mode',$1) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value", [m]);
  const cookieOf = res => res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const get = (route, cookie = '') => fetch(base + route, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
  const form = (route, body, cookie = '') => fetch(base + route, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
  let nc = 0;
  const make = async () => store.approve((await store.apply(cleanApplication({ first_name: 'Cut', last_name: 'Over', email: `cut${++nc}@example.test`, phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: 'https://instagram.com/cut' + nc, audience: '1k to 10k' }] }), 'ip')).id);
  const cid = () => crypto.randomBytes(32).toString('base64url').slice(0, 43);
  const guest = (n, cookies = {}, extra = {}) => store.register({ first_name: 'Guest', last_name: String(n), email: `guest${n}@example.test`, phone: '0400000000', consent: 'on', utm: {}, ...extra }, cookies, 'ip-hmac');

  // One creator. In shadow mode a click, a sign-up and a paid seat land in both legacy and the engine.
  // Then, in legacy mode, a second click and sign-up the engine never sees: legacy counts it, the read API does not.
  await setMode('shadow');
  const A = await make(), c = A.creator, k = cid();
  await pool.query("INSERT INTO clicks(creator_id,ts,ip_hmac,ua,utm,cookie_id,counted) VALUES($1,$2,'ip','ua','{}',$3,true)", [c.id, new Date(Date.now() - 2 * DAY), k]);
  await guest(1, { ca_cid: k, ca_ref: c.code });
  const pay = await row(`INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,status,contact_id) VALUES('ch_cut1',$1,699700,3000,696700,'aud',$2,'needs_review',
    (SELECT id FROM contacts WHERE email_hmac=$1)) RETURNING id`, [p.email('guest1@example.test'), new Date(Date.now() - DAY)]);
  await payments.approvePayment(pool, pay.id);
  await setMode('legacy');
  const k2 = cid(); await pool.query("INSERT INTO clicks(creator_id,ts,ip_hmac,ua,utm,cookie_id,counted) VALUES($1,$2,'ip2','ua','{}',$3,true)", [c.id, new Date(Date.now() - DAY), k2]);
  await guest(2, { ca_cid: k2, ca_ref: c.code });
  await setMode('shadow');
  const month = metrics.window(30);

  await t.test('flags: migration 053 accepts read_api_ keys with on or off only; all default off', async () => {
    assert.equal((await screens.flags(pool)).size, 0);
    await assert.rejects(pool.query("INSERT INTO platform_settings(key,value) VALUES('read_api_home','yes')"), /check/i);
    await assert.rejects(screens.set(pool, 'nope', 'on', 'owner'), e => e.status === 400);
    await assert.rejects(screens.set(pool, 'home', 'maybe', 'owner'), e => e.status === 400);
  });

  await t.test('flag off = legacy numbers, flag on = read.js, for every screen (creator, admin and partner scope)', async () => {
    const legacy = (await groupedMetrics(pool, c.id, month.since, month.until))[c.id];
    const engine = await read.creatorSummary(pool, c.id, month);
    assert.equal(legacy.registrations - engine.signups, 1, 'the legacy-only sign-up is the difference');
    for (const { key } of screens.SCREENS) {
      const off = (await screens.grouped(pool, key, c.id, month.since, month.until))[c.id];
      assert.equal(off.registrations, legacy.registrations, key + ' off');
      await screens.set(pool, key, 'on', 'test');
      const on = (await screens.grouped(pool, key, c.id, month.since, month.until))[c.id];
      assert.equal(on.registrations, engine.signups, key + ' on'); assert.equal(on.clicks, engine.clicks, key + ' on clicks');
      if (screens.SCREENS.find(x => x.key === key).scope === 'creator') assert.deepEqual(on.money, {}, key + ': no money in creator scope');
      await screens.set(pool, key, 'off', 'test');
    }
  });

  await t.test('screens side by side: each console screen function gives legacy with the flag off and the engine with it on', async () => {
    const pg = require('../backend/lib/console-pages'), d = require('../backend/lib/console-data');
    const both = async (key, f) => { const off = await f(); await screens.set(pool, key, 'on', 'test'); const on = await f(); await screens.set(pool, key, 'off', 'test'); return [off, on, await f(false), await f(true)]; };
    const same = ([off, on, legacy, engine], label) => { assert.deepEqual(off, legacy, label + ' off'); assert.deepEqual(on, engine, label + ' on'); };
    const signups = l => l.people.filter(x => x.kind === 'creator').reduce((n, x) => n + x.signups, 0);
    const cr = await both('creators', r => pg.creatorsPage(s, r).then(signups)); same(cr, 'creators'); assert.equal(cr[2] - cr[3], 1);
    same(await both('workshops', r => pg.workshopsPage(s, null, r).then(w => [w.total, w.guests.length])), 'workshops');
    same(await both('links', r => pg.linksPage(s, '30', null, r).then(l => l.total)), 'links');
    const sl = await both('sales', r => pg.salesPage(s, r).then(x => x.sales.map(y => [y.creatorId, y.commission, y.state])));
    same(sl, 'sales'); assert.deepEqual(sl[3], sl[2], 'the shadow mirror matches legacy for this sale');
    same(await both('kit', r => pg.kitPage(s, r).then(k => k.map(x => [x.clicks, x.signups]))), 'kit');
    same(await both('tasks', r => d.tasks(s, { quiet: true, read: r }).then(x => x.map(y => y.id))), 'tasks');
    const home = await both('home', r => d.home(s, 30, r).then(h => JSON.stringify(h.funnel)));
    same(home, 'home');
  });

  await t.test('owner notes 14 Dec, Links: each range counts the sign-ups made in it, the rows add up to the hero, legacy and read API agree', async () => {
    const pg = require('../backend/lib/console-pages'), V = require('../apps/admin-portal/backend/console-views-more');
    const B = (await make()).creator, kb = cid();
    // Clicked three days ago, signed up now: the sign-up belongs to the 24 hour range even though the click does not.
    await pool.query("INSERT INTO clicks(creator_id,ts,ip_hmac,ua,utm,cookie_id,counted) VALUES($1,$2,'ip','ua','{}',$3,true)", [B.id, new Date(Date.now() - 3 * DAY), kb]);
    await guest(301, { ca_cid: kb, ca_ref: B.code });
    const want = { 1: [0, 1], 7: [1, 1], 30: [1, 1], all: [1, 1] };
    for (const r of ['1', '7', '30', 'all']) for (const read of [false, true]) {
      const d = await pg.linksPage(s, r, null, read), mine = d.links.filter(l => l.creatorId === String(B.id));
      assert.deepEqual([mine.reduce((n, l) => n + l.clicks, 0), mine.reduce((n, l) => n + l.signups, 0)], want[r], `range ${r}, read ${read}`);
      const html = V.linksPage(d, 'x', { PUBLIC_URL: 'https://x.test' }, '', { cr: String(B.id) });
      const hero = /<div class="v-big">([\d,]+)<small>[^<]*<\/small><\/div><p>([\d,]+) workshop sign-ups?/.exec(html), tot = /v-tot"><span>Total[^<]*<\/span><span><\/span><span class="r">([\d,]+)<\/span><span class="r">([\d,]+)<\/span>/.exec(html);
      assert.ok(hero, 'hero figures'); if (mine.length) assert.deepEqual([hero[1], hero[2]], [tot[1], tot[2]], `hero equals the sum of the rows, range ${r}`);
      assert.deepEqual([+hero[1], +hero[2]], want[r], `hero for range ${r}, read ${read}`);
    }
  });

  await t.test('owner notes 14 Dec, Content: a kit link click (utm_content k<id>) and its sign-up count on the console tile, the creator view and the read API alike', async () => {
    const pg = require('../backend/lib/console-pages'), hub = require('../backend/lib/hub'), md = require('../backend/lib/mobile-data');
    const C = (await make()).creator, [one, two] = [{ id: await hub.saveItem(pool, 'content', { title: 'Kit one', body: 'x', platform: 'any', published: 'on' }) }, { id: await hub.saveItem(pool, 'content', { title: 'Kit two', body: 'x', platform: 'any', published: 'on' }) }];
    const tagged = async (item, daysAgo, n) => { const v = cid(); await pool.query("INSERT INTO clicks(creator_id,ts,ip_hmac,ua,utm,cookie_id,counted) VALUES($1,$2,'ip','ua',$3,$4,true)", [C.id, new Date(Date.now() - daysAgo * DAY), JSON.stringify({ utm_content: 'k' + item.id }), v]); await guest(n, { ca_cid: v, ca_ref: C.code }); };
    await tagged(one, 1, 401); await tagged(two, 10, 402);
    const tile = async (read, id) => (await pg.kitPage(s, read)).find(x => x.id === String(id));
    for (const [item] of [[one], [two]]) for (const read of [false, true]) {
      assert.deepEqual([(await tile(read, item.id)).clicks, (await tile(read, item.id)).signups], [1, 1], `console tile ${item.id} read ${read}`);
      const mine = (await md.creativeStats(pool, C.id, read))[String(item.id)];
      assert.deepEqual([mine.clicks, mine.signups], [1, 1], `creator view ${item.id} read ${read}`);
    }
    // Team sign-ups over 7 days count a sign-up made today from a click ten days ago.
    assert.equal((await md.teamStats(pool, true))[String(two.id)], 1); assert.equal((await md.teamStats(pool, false))[String(two.id)], 1);
  });

  // Owner session and CSRF token, as journeys-admin does.
  const first = await get('/admin'), loginCsrf = /name="csrf" value="([a-f0-9]+)"/.exec(await first.text())[1];
  const admin = cookieOf(await form('/admin/login', { password: 'cutover-password', csrf: loginCsrf }, cookieOf(first)));
  const key = /data-csrf="([a-f0-9]+)"/.exec(await (await get('/admin', admin)).text())[1];

  await t.test('parity page: Screens section lists every screen with legacy, read API and difference, no dashes or inline style', async () => {
    const res = await get('/admin/attribution/parity', admin); assert.equal(res.status, 200);
    const html = await res.text();
    for (const x of screens.SCREENS) assert.match(html, new RegExp(`id="read-${x.key}"`), x.key);
    assert.equal((html.match(/aria-checked="false"/g) || []).length, screens.SCREENS.length, 'every screen starts on legacy');
    assert.match(html, /Legacy<\/span><span class="r">API<\/span><span class="r">Difference/);
    assert.match(html, /<span class="r">-1<\/span>/, "the legacy-only sign-up shows as a difference of one");
    assert.doesNotMatch(html, /v-dot/, "differences and results are neutral text, no coloured dots");
    assert.doesNotMatch(html, /[–—]|style="/);
  });

  await t.test('owner toggle: POST flips the flag, writes an audit row, needs CSRF and the owner', async () => {
    assert.equal((await form('/admin/attribution/read-api', { screen: 'portal_results', value: 'on' }, admin)).status, 403, 'no CSRF');
    const res = await form('/admin/attribution/read-api', { csrf: key, screen: 'portal_results', value: 'on' }, admin);
    assert.equal(res.status, 303); assert.equal(res.headers.get('location'), '/admin/attribution/parity#read-portal_results');
    assert.ok((await screens.flags(pool)).has('portal_results'));
    const audit = await row("SELECT * FROM admin_audit WHERE action='attribution/read-api' ORDER BY id DESC LIMIT 1");
    assert.equal(audit.target, 'read_api_portal_results'); assert.equal(audit.detail, 'on by owner');
    assert.equal((await form('/admin/attribution/read-api', { csrf: key, screen: 'bogus', value: 'on' }, admin)).status, 400);
    await assert.rejects(require('../backend/lib/console-routes').post(s, new URL(base + '/admin/attribution/read-api'), { screen: 'home', value: 'on' }, {}, null), e => e.status === 403);
    await form('/admin/attribution/read-api', { csrf: key, screen: 'portal_results', value: 'off' }, admin);
    assert.equal((await screens.flags(pool)).size, 0);
    assert.equal((await row("SELECT count(*)::int n FROM admin_audit WHERE action='attribution/read-api'")).n >= 2, true);
  });

  await t.test('every flag on: each console screen and creator page renders', async () => {
    for (const x of screens.SCREENS) await screens.set(pool, x.key, 'on', 'test');
    for (const route of ['/admin', '/admin/creators', `/admin/creators/${c.id}`, '/admin/workshops', '/admin/links', '/admin/sales', '/admin/payouts', '/admin/content', '/admin/tasks', '/admin/attribution/parity',
      '/admin?view=classic', '/admin/creators?view=classic', `/admin/creators/${c.id}?view=classic`]) assert.equal((await get(route, admin)).status, 200, route);
  });

  // Creator surfaces with every flag on: counts only. T-K3 keys, T-K5 HTTP level, T-K8 no partner split by payment state.
  const MONEY_KEY = /"[^"]*(amount|cents|net|gross|rate|fee|price|email|name|phone|earned)[^"]*":/i;
  await t.test('creator portal: Home, Results and Leaderboard show counts only (T-K5)', async () => {
    await pool.query('UPDATE creators SET quiz_passed_at=now(),agreement_accepted_at=COALESCE(agreement_accepted_at,now()) WHERE id=$1', [c.id]);
    const portal = await creatorSession(pool, env, A.dashboard);
    const main = html => (/<main id="content"[^>]*>([\s\S]*?)<\/main>/.exec(html) || [])[1] || '';
    for (const route of ['/hub', '/hub/results', '/hub/leaderboard', '/hub/links']) {
      const res = await get(route, portal); assert.equal(res.status, 200, route);
      const body = main(await res.text()); assert.ok(body.length, route);
      if (route === '/hub/links') assert.match(body, /Sign-ups/, 'the link table renders');
      assert.doesNotMatch(body, /\$\s?\d|\bAUD\b|\bUSD\b|commission|earned/i, route);
      assert.doesNotMatch(body, /Guest 1|guest1@/, route + ': no guest identities');
    }
  });

  await t.test('mobile API: results, leaderboard, links, kit stats and home counts carry no money (T-K3, T-K5, T-K8)', async () => {
    const value = crypto.randomBytes(32).toString('base64url');
    const cr = await row('SELECT * FROM creators WHERE id=$1', [c.id]);
    await pool.query("INSERT INTO mobile_sessions(creator_id,token_hash,binding,device_label) VALUES($1,$2,$3,'test')", [c.id, tokenHash(value), cr.dashboard_token_hash]);
    const api = async route => { const r = await fetch(`${base}/api/m/v1${route}`, { headers: { authorization: `Bearer ${value}`, 'x-real-ip': 'ip-' + crypto.randomBytes(4).toString('hex') } }); assert.equal(r.status, 200, route); return r.json(); };
    const results = await api('/results');
    assert.doesNotMatch(JSON.stringify(results), MONEY_KEY);
    assert.equal(results.current.registrations, (await read.creatorSummary(pool, c.id, month)).signups);
    assert.ok(results.by_link.every(l => !('earned' in l)));
    const board = await api('/leaderboard');
    assert.doesNotMatch(JSON.stringify(board).replace(/"display_name":"[^"]*"|"name":"[^"]*"/g, ''), /"[^"]*(amount|cents|gross|fee|price|email|phone|earned)[^"]*":/i);
    const home = await api('/home'); delete home.earnings; // payouts surface, phase H (DESIGN section 22 item 12)
    assert.doesNotMatch(JSON.stringify(home), /"[^"]*(cents|gross|fee|price|earned)[^"]*":/i);
    const links = await api('/links');
    assert.doesNotMatch(JSON.stringify(links), /"[^"]*(amount|cents|gross|fee|price|earned)[^"]*":/i);
    assert.doesNotMatch(JSON.stringify([results, board, links]), /paid_partners|partners_pending|partners_paid|attended_daily|partners_daily/, 'T-K8');
  });

  await t.test('partner API counts follow read_api_partner', async () => {
    const plugins = require('../backend/lib/plugins');
    assert.equal(typeof plugins.api.stats, 'function');
    const on = (await screens.grouped(pool, 'partner', c.id, new Date(0), null))[c.id];
    assert.equal(on.registrations, (await read.creatorSummary(pool, c.id, { since: new Date(0), until: new Date(8.64e15) })).signups);
    for (const x of screens.SCREENS) await screens.set(pool, x.key, 'off', 'test');
  });
});
