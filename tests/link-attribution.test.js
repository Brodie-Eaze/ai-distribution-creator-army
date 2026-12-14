// Proof 14 Dec: clicks and sign-ups land on the link that was clicked (clicks.link_id) on every screen, template clicks keep
// the template's own values and name, every redirect names the creator by link name, and the sub-ID pattern compiles under
// the browser's v flag. Own Postgres schema (TEST_DATABASE_URL or local initdb), same setup as attribution-read-cutover.test.js.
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
const { Store } = require('../backend/lib/store');
const { privacy, tokenHash } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const links = require('../backend/lib/links');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

test('every pattern attribute compiles under the v flag and the sub-ID one matches the server rule', () => {
  const files = ['backend/lib', 'apps/creator-portal/backend', 'apps/admin-portal/backend'].flatMap(d => fs.readdirSync(path.join(__dirname, '..', d)).filter(f => f.endsWith('.js')).map(f => path.join(__dirname, '..', d, f)));
  // Source text is inside JS strings, so \\ there is one backslash in the page.
  const patterns = files.flatMap(f => [...fs.readFileSync(f, 'utf8').matchAll(/pattern="([^"]*)"/g)].map(m => [path.basename(f), m[1].replace(/\\\\/g, '\\')]));
  assert.ok(patterns.length >= 5);
  for (const [file, p] of patterns) assert.doesNotThrow(() => new RegExp(`^(?:${p})$`, 'v'), `${file}: ${p}`);
  const sub = new RegExp(`^(?:${patterns.find(([, p]) => p.startsWith('[A-Za-z0-9_'))[1]})$`, 'v');
  for (const ok of ['reel-1', 'a_b', 'XMAS']) { assert.ok(sub.test(ok), ok); assert.ok(links.SUB_RE.test(ok), ok); }
  for (const bad of ['a b', 'a/b', 'é']) { assert.ok(!sub.test(bad), bad); assert.ok(!links.SUB_RE.test(bad), bad); }
});

test('per-link attribution, template clicks and link names', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'lat_' + crypto.randomBytes(8).toString('hex');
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-lat-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'linkattr-key-'.repeat(4), ADMIN_PASSWORD: 'linkattr-password',
    STRIPE_WEBHOOK_SECRET: 'whsec_test', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat', PUBLIC_URL: 'http://localhost' };
  server = await createServer({ pool, env, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); await server.system?.initial;
  const base = `http://127.0.0.1:${server.address().port}`, s = server.system;
  const p = privacy(env), store = new Store(pool, p, env);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const ipOf = () => 'ip-' + crypto.randomBytes(6).toString('hex');
  const visit = route => fetch(base + route, { redirect: 'manual', headers: { 'user-agent': SAFARI, 'x-real-ip': ipOf() } });
  const cookieOf = res => res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const get = (route, cookie = '') => fetch(base + route, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
  const signUp = (email, cid) => fetch(base + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-real-ip': ipOf() },
    body: JSON.stringify({ first_name: 'Kim', last_name: 'Visitor', email, phone: '0400654321', consent: true, creator_code: slug, cid }) });

  const approved = await store.approve((await store.apply(cleanApplication({ first_name: 'Dee', last_name: 'Reel', email: 'dee@example.test', phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: 'https://instagram.com/dee', audience: '1k to 10k' }] }), 'ip')).id);
  const c = approved.creator, slug = await links.publicSlug(pool, c);
  await pool.query('UPDATE creators SET quiz_passed_at=now(),agreement_accepted_at=now() WHERE id=$1', [c.id]);
  const reel = await links.createLink(pool, c.id, { label: 'Dec Reel - money myths', source: 'instagram' });
  // Same campaign name as the template below: a template click must never land on it.
  const push = await links.createLink(pool, c.id, { label: 'Dec push', source: 'tiktok', campaign: 'dec-push' });
  assert.notEqual(slug, c.code, 'the link name differs from the internal code, so creator= can tell them apart');

  await t.test('a click on a named link with a foreign utm_campaign and its sign-up count on that link, on every screen', async () => {
    const res = await visit(`/c/${slug}/${reel.campaign}?utm_campaign=money-myths`), to = new URL(res.headers.get('location'), base);
    assert.equal(res.status, 302); assert.equal(to.searchParams.get('creator'), slug, '/c names the creator by link name');
    assert.equal(Number((await row('SELECT link_id FROM clicks ORDER BY id DESC LIMIT 1')).link_id), Number(reel.id));
    assert.equal((await signUp('visitor1@example.test', to.searchParams.get('cid'))).status, 200);
    assert.equal(Number((await row('SELECT creator_id FROM registrations ORDER BY id DESC LIMIT 1')).creator_id), Number(c.id));

    const want = { [reel.label]: [1, 1], 'Main link': [0, 0], [push.label]: [0, 0] };
    // Web Results: the tracking links table.
    const web = await (await get('/hub/results', await creatorSession(pool, env, approved.dashboard))).text();
    const webRows = Object.fromEntries([...web.matchAll(/<div class="v-row v-lkc"><span><b class="fw5">([^<]*)<\/b><\/span><span class="m">[^<]*<\/span><span class="r">(\d+)<\/span><span class="r">(\d+)<\/span>/g)].map(m => [m[1], [+m[2], +m[3]]]));
    // App: /results by_link and /links.
    const token = crypto.randomBytes(32).toString('base64url'), cr = await row('SELECT * FROM creators WHERE id=$1', [c.id]);
    await pool.query("INSERT INTO mobile_sessions(creator_id,token_hash,binding,device_label) VALUES($1,$2,$3,'test')", [c.id, tokenHash(token), cr.dashboard_token_hash]);
    const api = async route => { const r = await fetch(`${base}/api/m/v1${route}`, { headers: { authorization: `Bearer ${token}`, 'x-real-ip': ipOf() } }); assert.equal(r.status, 200, route); return r.json(); };
    const results = await api('/results'), appLinks = await api('/links');
    const byLink = Object.fromEntries(results.by_link.map(l => [l.label, [l.clicks, l.registrations]]));
    const linksTab = Object.fromEntries([appLinks.main, ...appLinks.items].map(l => [l.label, [l.clicks, l.registrations]]));
    // Admin creator page: the Links tab rows and the Best link figure.
    const first = await get('/admin'), csrf = /name="csrf" value="([a-f0-9]+)"/.exec(await first.text())[1];
    const admin = cookieOf(await fetch(base + '/admin/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', Cookie: cookieOf(first) }, body: JSON.stringify({ password: env.ADMIN_PASSWORD, csrf }) }));
    const page = await (await get(`/admin/creators/${c.id}`, admin)).text(), words = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const adminRows = Object.fromEntries([...page.matchAll(/<div class="v-row v-kv"><span>([^<]*)<\/span><span class="m">(\d+) clicks?, (\d+) sign-ups?<\/span>/g)].map(m => [m[1].replace(/&amp;/g, '&'), [+m[2], +m[3]]]));
    for (const [screen, got] of Object.entries({ web: webRows, results: byLink, links: linksTab, admin: adminRows }))
      for (const [label, n] of Object.entries(want)) assert.deepEqual(got[label], n, `${screen}: ${label}`);
    assert.match(page, new RegExp(`<span>Best link</span><a href="/admin/links">${reel.label}</a><span class="m r">1 click, ${words(1, 'sign-up')}</span>`));
  });

  const cv = require('../backend/lib/custom-values'), lt = require('../backend/lib/link-templates');
  const type = await cv.workshopTypes.save(pool, { name: 'Money Workshop', slug: 'money' });
  await cv.save(pool, { name: 'Promo', value: 'XMAS' });
  const tpl = await lt.save(pool, { name: 'December promo', slug: 'dec-promo', workshop_type_id: type.id, destination: 'app',
    params: [{ key: 'utm_source', value: 'partner' }, { key: 'utm_campaign', value: 'dec-push' }, { key: 'promo', value: '{{custom_values.promo}}' }] });

  await t.test('a template click keeps the template values, names the creator by link name, and counts as the template, not a creator link', async () => {
    const res = await visit(`/w/${tpl.slug}/${slug}?utm_content=reel`), to = new URL(res.headers.get('location'), base);
    assert.equal(res.status, 302);
    assert.equal(to.searchParams.get('creator'), slug, 'the same link name /c sends, not the internal code');
    const k = await row('SELECT * FROM clicks ORDER BY id DESC LIMIT 1');
    assert.equal(Number(k.link_template_id), Number(tpl.id)); assert.equal(k.link_id, null);
    const { utm_source, utm_campaign, promo, utm_content } = k.utm;
    assert.deepEqual({ utm_source, utm_campaign, promo, utm_content }, { utm_source: 'partner', utm_campaign: 'dec-push', promo: 'XMAS', utm_content: 'reel' });
    assert.equal(k.utm.creator, undefined); assert.equal(k.utm.cid, undefined);
    // The template's utm_campaign matches the creator's "Dec push" link: the click still belongs to the template, so it is the main link on creator screens.
    const L = await links.creatorLinks(pool, c, env, { read: false });
    assert.deepEqual(L.links.filter(l => l.id === String(push.id)).map(l => l.clicks), [0]);
    assert.deepEqual(L.links.filter(l => l.is_default).map(l => l.clicks), [1]);
    const r = await require('../backend/lib/portal').report(pool, c.id, new URLSearchParams(), { read: false });
    assert.deepEqual(r.links.map(l => [l.label, l.clicks, l.registrations]), [['Main link', 1, 0], [push.label, 0, 0], [reel.label, 1, 1]]);
  });

  await t.test('admin Links names each row: the creator link label, the template name, never a raw utm_campaign address', async () => {
    const pg = require('../backend/lib/console-pages'), V = require('../apps/admin-portal/backend/console-views-more');
    const d = await pg.linksPage(s, '30', null, false), mine = d.links.filter(l => l.creatorId === String(c.id));
    assert.deepEqual(mine.map(l => [l.title, l.path, l.clicks, l.signups]).sort(), [
      [reel.label, `/c/${slug}/${reel.campaign}`, 1, 1], ['December promo', `/w/${tpl.slug}/${slug}`, 1, 0]].sort());
    const html = V.linksPage(d, 'x', env, '', { cr: String(c.id) });
    for (const name of [reel.label, 'December promo']) assert.match(html, new RegExp(`<b class="fw5">${name}</b>`));
    assert.doesNotMatch(html, /utm_campaign=/);
  });
});
