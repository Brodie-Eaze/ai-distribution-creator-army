// Landing pages end to end over HTTP: upload, values, a session pulled in from Zoom, and every kind of creator link through to a sign-up.
// Synthetic people and a fake Zoom. Nothing leaves this machine.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { createServer } = require('../backend/server');
const { signSession, adminBinding } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const links = require('../backend/lib/links');
const cv = require('../backend/lib/custom-values');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;
const team = require('../backend/lib/team');
const platform = require('../backend/lib/platform');
const lt = require('../backend/lib/link-templates');
const zlib = require('node:zlib');
const DAY = 86400000;
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

test('landing pages', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'lps_' + crypto.randomBytes(8).toString('hex');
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-lp-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'journey-key-'.repeat(4), ADMIN_PASSWORD: 'owner-' + crypto.randomBytes(6).toString('hex'),
    STRIPE_WEBHOOK_SECRET: 'whsec_test', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat', PUBLIC_URL: 'http://localhost' };
  server = await createServer({ pool, env, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); await server.system?.initial;
  const base = `http://127.0.0.1:${server.address().port}`, s = server.system, p = s.privacy;
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0], n = async (sql, v) => Number((await row(sql, v)).n);
  // Zoom is a fake behind system.fetch. meetings is what the owner made there.
  let meetings = [], zoomN = 0; const calls = [];
  s.fetch = async (url, o = {}) => { const u = new URL(url), m = o.method || 'GET', json = (st, d) => new Response(d == null ? null : JSON.stringify(d), { status: st });
    if (u.host === 'zoom.us') return json(200, { access_token: 'tok', expires_in: 3599, api_url: 'https://api.zoom.us' });
    if (u.host !== 'api.zoom.us') throw new Error('outside call to ' + u.host);
    calls.push(m + ' ' + u.pathname); const id = /\/meetings\/(\d+)/.exec(u.pathname)?.[1];
    if (m === 'POST' && u.pathname.endsWith('/registrants')) { zoomN++; return json(201, { registrant_id: 'r' + zoomN, join_url: `https://zoom.us/w/${id}?tk=PERSONAL${zoomN}` }); }
    if (m === 'GET' && id) { const x = meetings.find(x => String(x.id) === id); return x ? json(200, x) : json(404, { code: 3001 }); }
    if (m === 'GET' && u.pathname.endsWith('/meetings')) return json(200, { meetings });
    if (m === 'GET' && u.pathname.endsWith('/webinars')) return json(400, { code: 200 });
    throw new Error('unexpected ' + m + ' ' + u.pathname); };
  await platform.integrations.save(s, 'zoom', { account_id: 'acc', client_id: 'cid', client_secret: 'zs', webhook_secret: 'zw', host_user: 'host@example.test' }); await platform.integrations.toggle(s, 'zoom', true);
  const ann = (await s.store.approve((await s.store.apply(cleanApplication({ first_name: 'Ann', last_name: 'Creator', email: 'ann@example.test', phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: 'https://instagram.com/ann', audience: '1k to 10k' }] }), 'ip')).id)).creator, slug = await links.liveSlug(pool, ann.id);
  const admin = signSession({ role: 'admin', binding: adminBinding(env) }, env.HMAC_KEY), owner = { Cookie: 'ca_admin=' + encodeURIComponent(admin) };
  const staff = async role => { const id = (await row("INSERT INTO staff(email_hmac,email_enc,role,status) VALUES($1,$2,$3,'active') RETURNING id", [p.email(role + '@example.test'), p.encrypt(role + '@example.test', 'staff.email'), role])).id;
    const v = signSession({ role: 'staff', id: String(id) }, env.HMAC_KEY); return { v, Cookie: 'ca_staff=' + encodeURIComponent(v) }; };

  const BASE = '/admin/workshops/page', bo = (await s.store.approve((await s.store.apply(cleanApplication({ first_name: 'Bo', last_name: 'Maker', email: 'bo@example.test', phone: '0400123457', consent: true,
    platforms: [{ name: 'Instagram', link: 'https://instagram.com/bo', audience: '1k to 10k' }] }), 'ip')).id)).creator, boSlug = await links.liveSlug(pool, bo.id);
  const post = (url, b = {}, who = owner, key = admin) => fetch(base + url, { method: 'POST', redirect: 'manual', headers: { ...who, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf: p.csrf(key), ...b }) });
  const said = r => decodeURIComponent(/ca_said=([^;]*)/.exec(r.headers.getSetCookie().join())?.[1] || '');
  const did = async (url, b) => { const r = await post(url, b); assert.equal(r.status, 303, `${url} answered ${r.status}: ${r.status === 303 ? '' : (await r.text()).slice(-500)}`); return said(r); };
  const upload = async (fields, file, name = 'page.html', who = owner, key = admin) => { const f = new FormData(); f.set('csrf', p.csrf(key)); for (const [k, v] of Object.entries(fields)) f.set(k, v); if (file != null) f.set('file', new Blob([file]), name);
    const r = await fetch(base + BASE + '/upload', { method: 'POST', redirect: 'manual', headers: who, body: f }); return { status: r.status, to: r.headers.get('location'), line: said(r), text: r.status === 303 ? '' : await r.text() }; };
  const screen = async (path = '') => (await fetch(base + BASE + path, { headers: owner })).text();
  const pageId = async name => String((await row("SELECT id FROM funnels WHERE name=$1 AND status='published'", [name])).id);
  const ws = async zid => String((await row('SELECT id FROM workshops WHERE zoom_id=$1', [String(zid)])).id);
  let ipN = 0;
  const open = async (url, jar = {}) => { const from = '10.7.0.' + ++ipN; let at = new URL(url, base), r;
    for (let i = 0; i < 8; i++) { r = await fetch(at, { redirect: 'manual', headers: { 'user-agent': CHROME, 'x-real-ip': from, Cookie: Object.entries(jar).map(x => x.join('=')).join('; ') } });
      for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'), k = kv.indexOf('='); jar[kv.slice(0, k)] = kv.slice(k + 1); } if (![302, 303].includes(r.status)) break;
      const to = new URL(r.headers.get('location'), at); at = new URL(to.pathname + to.search, base); }
    return { at, status: r.status, html: await r.text(), jar, from }; };
  // Fills in the form the visitor was shown, hidden fields included, and sends it where that form posts.
  const join = async (email, v) => { const form = (/<form[^>]*(?:data-register|id="registration")[\s\S]*?<\/form>/.exec(v.html) || [])[0]; assert.ok(form, 'a sign-up form is on the page');
    const hid = Object.fromEntries([...form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)].map(m => [/name="([^"]*)"/.exec(m[0])[1], /value="([^"]*)"/.exec(m[0])?.[1] || '']));
    const ref = /name="referral_code"[^>]*value="([^"]*)"/.exec(form)?.[1];
    const r = await fetch(new URL(/action="([^"]+)"/.exec(form)[1], base), { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'user-agent': CHROME, 'x-real-ip': v.from, Cookie: Object.entries(v.jar).map(x => x.join('=')).join('; ') },
      body: new URLSearchParams({ ...hid, ...(ref ? { referral_code: ref } : {}), first_name: 'Kim', last_name: 'Guest', email, phone: '0400654321', consent: 'on' }) });
    const reg = await row(`SELECT r.creator_id,g.workshop_id,g.join_url_enc IS NOT NULL AS link FROM registrations r LEFT JOIN workshop_registrants g ON g.contact_id=r.contact_id AND g.status IN ('registered','pending') WHERE r.email_hmac=$1 ORDER BY r.id DESC LIMIT 1`, [p.email(email)]);
    return { status: r.status, to: r.headers.get('location'), text: await r.text(), creator: reg && reg.creator_id && String(reg.creator_id), session: reg && reg.workshop_id && String(reg.workshop_id), link: reg?.link }; };
  const meet = (id, start, tz, topic = 'Made in Zoom') => ({ id, uuid: 'u' + id, type: 2, topic, agenda: '', start_time: start, timezone: tz, duration: 60, settings: { approval_type: 0, registrants_confirmation_email: true } });
  const year = new Date().getUTCFullYear() + 1;
  const HTML = `<!doctype html><html><head><style>h1{color:#b05}</style></head><body><h1>She Distributes</h1><p id="o">{{custom_values.offer_line | "Coming soon"}}</p><p id="d">{{custom_values.next_session_weekday | "soon"}}|{{custom_values.next_session_date_long | "soon"}}|{{custom_values.next_session_times | "soon"}}|{{custom_values.next_session_timezone | ""}}</p><a href="#register">Save my spot</a></body></html>`;
  const facts = html => /id="d">([^<]*)</.exec(html)?.[1];
  let she, first;
  const ro = await staff('read_only');

  await t.test('nothing set: the built-in page is the default, the screen shows it as a picture, and with no session people can still sign up', async () => {
    const html = await screen(); assert.match(html, /Are you our next AI millionaire\?<\/h2><span>Default<\/span>/); assert.match(html, /<iframe src="\/admin\/workshops\/page\/preview"[^>]*sandbox="allow-scripts"/); assert.match(html, /No session is taking sign-ups/);
    assert.doesNotMatch(html, /\/admin\/funnels|\/admin\/html-pages/);
    const pv = await fetch(base + BASE + '/preview', { headers: owner }); assert.equal(pv.status, 200); assert.match(pv.headers.get('content-security-policy'), /frame-ancestors 'self'/);
    assert.equal((await fetch(base + BASE + '/preview', { redirect: 'manual' })).status === 200 && /Are you our next/.test(await (await fetch(base + BASE + '/preview')).text()), false, 'signed-out people get nothing');
    const v = await open(`/c/${slug}`); assert.match(v.html, /Are you our next/); assert.match(v.html, /We email you when the next session is set/);
    const j = await join('early@example.test', v); assert.equal(j.status, 200); assert.equal(j.creator, String(ann.id)); assert.equal(j.session, null); assert.match(j.text, /We email you when the next session is set/);
  });

  await t.test('upload: one file is a live page with the sign-up form added, and the values it asks for are ready to fill in', async () => {
    const r = await upload({ name: 'She Distributes' }, HTML); assert.equal(r.status, 303, r.text.slice(-400)); she = await pageId('She Distributes'); assert.equal(r.to, `${BASE}/${she}`); assert.match(r.line, /Page added\. Fill in the new value below/);
    const v = await open('/p/she-distributes'); assert.equal(v.status, 200); assert.match(v.html, /id="o">Coming soon</); assert.equal(facts(v.html), 'soon|soon|soon|'); assert.match(v.html, /id="register"/);
    const vals = await screen('/' + she), id = /name="v_(\d+)"/.exec(vals)[1], rev = /name="r_\d+" value="(\d+)"/.exec(vals)[1]; assert.match(vals, /Offer line/);
    await did(BASE + '/values', { id: she, ['v_' + id]: 'Own your <mornings>', ['r_' + id]: rev });
    assert.match((await open('/p/she-distributes')).html, /id="o">Own your &lt;mornings&gt;</, 'the live page shows the new value, as text');
    assert.equal((await post(BASE + '/values', { id: she, ['v_' + id]: 'Late', ['r_' + id]: rev })).status, 409, 'a stale screen cannot undo a newer change');
    assert.match(await screen(), /She Distributes<\/h2>/);
  });

  await t.test('upload: what cannot work is refused and leaves nothing behind', async () => {
    const was = await n('SELECT count(*) n FROM funnels');
    const no = async (fields, file, why, name) => { const r = await upload(fields, file, name); assert.ok([400, 413].includes(r.status), `${why}: ${r.status}`); assert.match(r.text, why); };
    await no({ name: 'A' }, null, /Choose an HTML file or a ZIP/); await no({ name: 'A' }, '', /Choose an HTML file or a ZIP/); await no({ name: '' }, HTML, /Name must be/); await no({ name: 'A' }, Buffer.from([0xff, 0xfe, 0x41]), /UTF-8/);
    await no({ name: 'A' }, '<p>{{custom_values.next_session_dat}}</p>', /Check the spelling/); await no({ name: 'A' }, '<p>{{contact.email}}</p>', /cannot be used here/); await no({ name: 'A' }, '<p>{{custom_values.gone.title}}</p>', /Unknown merge field/);
    await no({ name: 'A' }, Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.alloc(40)]), /not a zip/, 'a.zip'); await no({ name: 'A' }, 'x'.repeat((5 << 20) + 1), /limit/);
    assert.equal(await n('SELECT count(*) n FROM funnels'), was); assert.equal(await n("SELECT count(*) n FROM custom_values WHERE key LIKE 'next_session%'"), 0);
    assert.equal((await upload({ name: 'A' }, HTML, 'a.html', ro, ro.v)).status, 403); assert.equal((await upload({ name: 'A' }, HTML, 'a.html', {}, 'x')).status === 303 && await n('SELECT count(*) n FROM funnels') > was, false);
    assert.equal((await upload({ id: '999999' }, HTML)).status, 404);
  });

  await t.test('Zoom: a session made there comes in, and the day, date and time on both pages are its own, in its own time zone', async () => {
    meetings = [meet(501, `${year}-01-15T23:30:00Z`, 'Australia/Sydney', 'AI night'), meet(502, `${year}-07-10T01:00:00Z`, 'America/New_York', 'She night')];
    assert.match(await (await fetch(base + '/admin/workshops?view=classic&zoom=1', { headers: owner })).text(), /AI night[\s\S]*She night/);
    for (const id of ['501', '502']) await did('/admin/workshops/zoom-import', { zoom_kind: 'meeting', zoom_id: id });
    first = await ws(501); const second = await ws(502);
    await did(BASE + '/session', { id: she, workshop_id: second }); await did(BASE + '/session', { id: '', workshop_id: first });
    const day = (iso, tz, o) => new Intl.DateTimeFormat('en-US', { timeZone: tz, ...o }).format(new Date(iso)), a = `${year}-01-15T23:30:00Z`, b = `${year}-07-10T01:00:00Z`, LA = 'America/Los_Angeles';
    const f = facts((await open('/p/she-distributes')).html).split('|'); assert.equal(f[0], day(b, LA, { weekday: 'long' })); assert.equal(f[1], `${f[0]} ${day(b, LA, { day: 'numeric' })} July`); assert.match(f[2], /6:00 pm PT · 9:00 pm ET · [A-Z][a-z]+ 11:00 am AEST/); assert.equal(f[3], 'America/New_York');
    const w = (await open('/w')).html; assert.ok(w.includes(`${day(a, LA, { weekday: 'long' })} 15 January`)); assert.match(w, /3:30 pm PT · 6:30 pm ET · [A-Z][a-z]+ 10:30 am AEDT/, 'summer time in Sydney'); assert.match(w, /AI night/);
    assert.match(await screen(), new RegExp(`<option value="${second}" selected>`));
    assert.equal((await post(BASE + '/session', { id: she, workshop_id: '999999' })).status, 409);
  });

  // Links handed out once, before anything below changes.
  const type = await cv.workshopTypes.save(pool, { name: 'Intro', slug: 'intro' });
  await lt.save(pool, { name: 'Workshop link', slug: 'workshop', workshop_type_id: type.id, destination: 'app', params: [{ key: 'utm_source', value: 'partner' }, { key: 'utm_content', value: '{{partner.code}}' }] });
  const handed = { main: `/c/${slug}`, template: `/w/workshop/${slug}`, bo: `/c/${boSlug}`, boTemplate: `/w/workshop/${boSlug}` };
  const mk = async (creator, page = '') => { const r = await post('/admin/links/new', { creator_id: String(creator.id), page, json: '1' }); assert.equal(r.status, 200, await r.clone().text()); return new URL((await r.json()).url).pathname; };
  handed.campaign = await mk(ann); handed.pinned = await mk(bo, she); assert.notEqual(await mk(ann, she), handed.campaign, 'picking a page never hands back a link for another page');
  const before = await (async () => (await pool.query('SELECT id,creator_id,campaign,label FROM creator_links ORDER BY id')).rows)();
  let g = 0;
  // Every handed-out link: which page opens, which session its form books, and who is credited.
  const everyLink = async (page, session, label) => { for (const [k, url] of Object.entries(handed)) {
    const v = await open(url), want = k === 'pinned' ? 'she' : page, who = /^(bo|pinned)/.test(k) ? bo : ann; assert.equal(v.status, 200, `${label} ${k}`);
    assert.equal(/<h1>She Distributes/.test(v.html), want === 'she', `${label} ${k} opens the right page`); assert.doesNotMatch(v.html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' '), /Shared by|\bAnn\b|\bBo\b/i, `${label} ${k} names nobody`);
    const j = await join(`g${++g}@example.test`, v); assert.equal(j.creator, String(who.id), `${label} ${k} credits its creator`); assert.equal(j.session, k === 'pinned' ? await ws(502) : session, `${label} ${k} books the page's session`); assert.ok(j.link, 'with a personal Zoom link');
    const click = await row('SELECT creator_id,link_id,link_template_id,utm FROM clicks WHERE cookie_id=$1 ORDER BY id DESC LIMIT 1', [decodeURIComponent(v.jar.ca_cid).split('.')[0]]); assert.equal(String(click.creator_id), String(who.id), `${label} ${k} visit`);
    if (/emplate/.test(k)) { assert.equal(click.utm.utm_source, 'partner'); assert.equal(click.utm.utm_content, who.code, `${label} ${k} carries the creator's code`); assert.ok(click.link_template_id); }
    if (k === 'campaign' || k === 'pinned') assert.equal(click.utm.utm_campaign, (await row('SELECT campaign FROM creator_links WHERE id=$1', [click.link_id])).campaign, `${label} ${k} keeps its own link`); } };

  await t.test('every creator link opens the default page, books its session and credits its own creator', async () => { await everyLink('ai', first, 'default'); });
  await t.test('the date changes in Zoom: one press brings it in, and the same links show and book it', async () => {
    const start = `${year}-03-04T09:00:00Z`; meetings[0].start_time = start; meetings[0].timezone = 'Europe/London';
    const html = await (await fetch(base + '/admin/workshops?view=classic&zoom=1', { headers: owner })).text(); assert.match(html, /Moved in Zoom/); const from = calls.length;
    assert.match(await did(`/admin/workshops/${first}/zoom-time`, {}), /Moved to the time in Zoom/); assert.ok(calls.slice(from).every(c => c.startsWith('GET')), 'Zoom is only read');
    const v = await open(handed.main); assert.match(v.html, /4 March/); assert.doesNotMatch(v.html, /15 January/); assert.equal(+(await row('SELECT starts_at FROM workshops WHERE id=$1', [first])).starts_at, +new Date(start)); await everyLink('ai', first, 'moved');
  });
  await t.test('the default page changes: the same links open the new page, with the same creators', async () => {
    const early = await open(handed.main); await did(BASE + '/default', { id: she });
    assert.equal((await join('mid@example.test', early)).creator, String(ann.id), 'someone already on the old page is still credited');
    await everyLink('she', await ws(502), 'new default');
    await did(BASE + '/session', { id: she, workshop_id: first }); const v = await open(handed.template); assert.match(facts(v.html), /4 March/); assert.equal(v.jar.ca_ref, ann.code);
    const j = await join('swap@example.test', v); assert.equal(j.session, first); assert.equal(j.creator, String(ann.id)); await did(BASE + '/session', { id: she, workshop_id: await ws(502) });
  });
  await t.test('a new version of the page goes live on every link at once; a refused one leaves the old page up', async () => {
    assert.equal((await upload({ id: she }, '<p>{{contact.email}}</p>')).status, 400); assert.match((await open(handed.main)).html, /Own your/);
    const r = await upload({ id: she }, HTML.replace('Save my spot', 'Version two')); assert.equal(r.status, 303); assert.match(r.line, /New version is live/);
    for (const k of ['main', 'campaign', 'template', 'bo', 'pinned']) assert.match((await open(handed[k])).html, /Version two/, k);
  });
  await t.test('a replacement with files missing does not go live on its own: links keep the old page until the owner decides', async () => {
    const hole = HTML.replace('Save my spot', 'Version three').replace('<h1>', '<a href="/partner">Join</a><script>var i = "/img/bot-" + 1;</script><img src="pics/one.png"><h1>');
    const same = async (want, label) => { for (const [k, url] of Object.entries(handed)) { const who = /^(bo|pinned)/.test(k) ? bo : ann, v = await open(url); assert.match(v.html, want, `${label} ${k}`); assert.equal((await join(`h${++g}@example.test`, v)).creator, String(who.id), `${label} ${k} credit`); } };
    const r = await upload({ id: she }, hole); assert.equal(r.to, `${BASE}/${she}`); assert.match(r.line, /Not live yet/); await same(/Version two/, 'waiting');
    let html = await screen('/' + she); assert.match(html, /Your new page is not live yet/); for (const p of ['/img/', '/partner', 'pics/one.png']) assert.ok(html.includes(`<span>${p}</span>`), p);
    const version = /name="version" value="(\d+)"/.exec(html)[1]; assert.equal((await post(BASE + '/use', { id: she, version }, ro, ro.v)).status, 403);
    assert.equal((await post(BASE + '/use', { id: she, version: '1' })).status, 409, 'only the version on the screen'); await same(/Version two/, 'still waiting');
    await did(BASE + '/use', { id: she, version }); assert.equal((await post(BASE + '/use', { id: she, version })).status, 409, 'once'); await same(/Version three/, 'used anyway');
    await upload({ id: she }, hole.replace('three', 'four')); await upload({ id: she }, HTML.replace('Save my spot', 'Version two')); assert.doesNotMatch(await screen('/' + she), /not live|Missing from/); await same(/Version two/, 'complete upload');
    await upload({ name: 'Holes' }, hole); const id = await pageId('Holes'); assert.match(await did(BASE + '/default', { id }), /Not the default yet/); await same(/Version two/, 'default refused');
    await did(BASE + '/default', { id, anyway: 'on' }); assert.match((await open(handed.main)).html, /Version three/); await did(BASE + '/default', { id: she }); await same(/Version two/, 'back');
  });
  await t.test('a ZIP brings its pictures, and a form of its own is used as it is', async () => {
    const own = `<!doctype html><body><img src="img/a.png" style="width:10px"><script>document.body.dataset.x='<img src="/img/' + 'a' + '.png">'</script><form data-register><input name="first_name"><input name="last_name"><input name="email"><input name="phone"><label><input type="checkbox" name="consent">I agree to AI Distribution contacting me about the workshop by email and text.</label></form></body>`;
    const files = [['index.html', Buffer.from(own)], ['img/a.png', Buffer.from('89504e470d0a1a0a', 'hex')]], parts = [], dirs = []; let at = 0;
    for (const [name, data] of files) { const nm = Buffer.from(name), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(zlib.crc32(data), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nm.length, 26);
      const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); h.copy(c, 16, 14, 28); c.writeUInt32LE(at, 42); parts.push(h, nm, data); dirs.push(c, nm); at += 30 + nm.length + data.length; }
    const cd = Buffer.concat(dirs), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(2, 8); end.writeUInt16LE(2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
    const r = await upload({ name: 'She Distributes' }, Buffer.concat([...parts, cd, end]), 'page.zip'); assert.equal(r.status, 303, r.text.slice(-400));
    const v = await open('/p/she-distributes-2'); assert.equal(v.status, 200); assert.equal(v.html.match(/data-register/g).filter(Boolean).length >= 1 && /ca-su/.test(v.html), false, 'no second form'); assert.equal((await fetch(base + /src="(\/p\/_a\/[^"]+)"/.exec(v.html)[1])).status, 200); assert.match(v.html, /<img src="\/p\/_a\/[^"/]+\/img\/' \+ 'a'/, 'pictures a script asks for come from the ZIP too');
    const lone = await upload({ name: 'No pictures' }, own); assert.match(lone.line, /Something is missing/); assert.match(await screen('/' + await pageId('No pictures')), /Missing from this page[\s\S]*img\/a\.png|Missing from this page[\s\S]*\/img\//); const bare = await upload({ name: 'Script pictures' }, own.replace('<img src="img/a.png" style="width:10px">', '')); assert.match(bare.line, /Something is missing/);
  });
  await t.test('a session that closes: an open page cannot book it, and the page moves to the next one', async () => {
    const v = await open(handed.main); await did(`/admin/workshops/${await ws(502)}/close`, {}); const j = await join('closed@example.test', v); assert.equal(j.status, 303); assert.match(j.to, /ca_error=closed/); assert.equal(j.creator, undefined);
    const again = await open(handed.main); assert.match(facts(again.html), /4 March/); assert.equal((await join('closed@example.test', again)).session, first);
    await did(`/admin/workshops/${first}/close`, {}); const none = await open(handed.main); assert.equal(facts(none.html), 'soon|soon|soon|'); const k = await join('none@example.test', none); assert.equal(k.creator, String(ann.id)); assert.equal(k.session, null); assert.match(k.text, /We email you when the next session is set/);
    for (const id of [first, await ws(502)]) await did(`/admin/workshops/${id}/open`, {});
  });
  // A workshop page as a designer hands it over: the date typed in, no tags, pictures, other buttons, and a form of its own.
  await t.test('an untagged workshop page: its typed-in day, date and time become the session\'s by hand, and nothing else on it moves', async () => {
    const CONSENT = 'I agree to AI Distribution contacting me about the workshop by email and text.';
    const raw = `<!doctype html><html><head><title>Free workshop Thursday</title><style>.d{color:#b05}</style></head><body><nav><a class="x" href="/partner">Partner with us</a><a href="https://example.test/shop">Shop</a></nav>
<h1 class="d">Join us <em>Thursday 24 December</em></h1><p id="when">Thursday 24 December at 6pm, with Kim &amp; Jo&rsquo;s team</p><script>var when='Thursday 24 December';</script><p id="may">You may learn a lot.</p><button type="button">Buy the book</button>
<form data-register class="own"><input name="first_name"><input name="last_name"><input name="email"><input name="phone"><label><input type="checkbox" name="consent">${CONSENT}</label><button>Save my seat</button></form></body></html>`;
    const up = await upload({ name: 'Typed date', workshop_id: first, opens: 'some' }, raw); assert.equal(up.status, 303, up.text.slice(-300)); const id = await pageId('Typed date'); assert.equal(up.to, `${BASE}/${id}`);
    const stored = async () => row('SELECT h.id,h.html,h.consent_text FROM funnel_steps s JOIN funnel_variants v ON v.step_id=s.id JOIN funnel_versions fv ON fv.id=v.published_version_id JOIN html_versions h ON h.id=(fv.content->>\'html_version_id\')::bigint WHERE s.funnel_id=$1', [id]);
    const was = await stored(); assert.equal(was.html, raw, 'uploading converts nothing by itself'); const url = '/p/typed-date?ref=' + ann.code;
    let html = await screen('/' + id); const box = text => { const m = [...html.matchAll(/name="(t_\d+)"[^>]*>([^<]*)</g)].find(m => m[2] === text); assert.ok(m, text); return m[1]; }, shown = () => /name="shown" value="(\d+)"/.exec(html)[1];
    const timed = html.slice(html.indexOf('Dates and times on the page'), html.indexOf('Change the wording')); for (const t of ['Free workshop Thursday', 'Thursday 24 December', 'Thursday 24 December at 6pm, with Kim &amp; Jo’s team']) assert.ok(timed.includes('>' + t + '<'), t);
    assert.doesNotMatch(timed, /You may learn|Buy the book/); assert.ok(html.includes('>Buy the book<')); const read = await (await fetch(base + BASE + '/' + id, { headers: ro })).text(); assert.doesNotMatch(read, /data-ins=/); assert.match(read, /name="t_0"[^>]* disabled/);
    const all = () => Object.fromEntries([...html.matchAll(/name="(t_\d+)"[^>]*>([^<]*)</g)].map(m => [m[1], m[2].replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')]));
    await did(BASE + '/values', { id, name: 'Typed date', workshop_id: first, opens: 'some', shown: shown(), ...all() }); assert.equal(String((await stored()).id), String(was.id), 'saving with nothing changed makes no new version');
    const edit = { id, shown: shown(), [box('Free workshop Thursday')]: 'Free workshop [Session day]', [box('Thursday 24 December')]: '[session date]', [box('Thursday 24 December at 6pm, with Kim &amp; Jo’s team')]: '[Session time], with Kim & <Jo>' };
    assert.equal((await post(BASE + '/values', edit, ro, ro.v)).status, 403); const line = await did(BASE + '/values', edit); assert.match(line, /Saved/);
    const now = await stored(), gone = s => s.replace(/<title>[\s\S]*?<\/title>|<em>[\s\S]*?<\/em>|<p id="when">[\s\S]*?<\/p>/g, '#'); assert.equal(gone(now.html), gone(raw), 'every tag, link, script, style, picture, button and form is as uploaded');
    const v = await open(url); assert.match(v.html, /<em>[A-Z][a-z]+day 4 March<\/em>/); assert.match(v.html, /<title>Free workshop [A-Z][a-z]+day<\/title>/); assert.match(v.html, /id="when">[^<]*\d:00 [ap]m PT[^<]*, with Kim &amp; &lt;Jo&gt;</); assert.match(v.html, /var when='Thursday 24 December'/); assert.match(v.html, /class="x" href="\/partner">Partner with us/); assert.match(v.html, /href="https:\/\/example\.test\/shop"/);
    await did(BASE + '/session', { id, workshop_id: await ws(502) }); assert.match((await open(url)).html, /<em>[A-Z][a-z]+day \d+ July<\/em>/, 'another session shows its own date'); await did(BASE + '/session', { id, workshop_id: first });
    assert.equal((await post(BASE + '/values', edit)).status, 409, 'an old screen cannot undo newer words');
    html = await screen('/' + id); assert.match(html, />Free workshop \[Session day\]</, 'the boxes read in plain words'); const keep = await post(BASE + '/values', { id, shown: shown(), [box(CONSENT)]: 'Sure' }); assert.equal(keep.status, 400); assert.match(await keep.text(), /consent wording/);
    const bad = await post(BASE + '/values', { id, shown: shown(), [box('Save my seat')]: '{{contact.email}}' }); assert.equal(bad.status, 400); assert.equal((await stored()).html, now.html, 'a refused edit changes nothing');
    const pinned = await mk(bo, id), w = await open(pinned), j = await join('typed@example.test', w); assert.equal(j.creator, String(bo.id)); assert.equal(j.session, first); assert.match(w.html, /class="own"/); assert.equal((await stored()).consent_text, CONSENT);
  });
  await t.test('words edited on a page that waits for files stay waiting, and a page with files keeps them', async () => {
    const id = await pageId('Typed date'), hole = `<!doctype html><body><p>Monday 5 May</p><img src="pics/one.png">`; assert.match((await upload({ id }, hole)).line, /Not live yet/);
    const html = await screen('/' + id), n1 = /name="(t_\d+)"[^>]*>Monday 5 May</.exec(html)[1]; await did(BASE + '/values', { id, shown: /name="shown" value="(\d+)"/.exec(html)[1], [n1]: '[Session day]' });
    assert.match(await screen('/' + id), /not live yet/); assert.match((await open('/p/typed-date')).html, /class="own"/, 'links keep the page they had');
    const zip = String((await row("SELECT id FROM funnels WHERE slug='she-distributes-2'")).id), html2 = await screen('/' + zip), [, k, t0] = /name="(t_\d+)"[^>]*>([^<]+)</.exec(html2); await did(BASE + '/values', { id: zip, shown: /name="shown" value="(\d+)"/.exec(html2)[1], [k]: t0 + ' now' });
    const v = await open('/p/she-distributes-2'); assert.ok(v.html.includes(t0 + ' now')); assert.equal((await fetch(base + /src="(\/p\/_a\/[^"]+)"/.exec(v.html)[1])).status, 200, 'the picture still loads from the new version');
  });
  await t.test('choosing the links that open a page: ticks are kept, other links stay put, and no address or creator changes', async () => {
    const ids = {}, made = async (c, label) => { const l = await links.createLink(pool, c.id, { label, source: 'instagram' }); ids[label] = String(l.id); return `/c/${await links.liveSlug(pool, c.id)}/${l.campaign}`; };
    const old = await made(ann, 'Old reel'), other = await made(bo, 'Elsewhere'), own = await made(bo, 'Own address'), elsewhere = await pageId('Typed date');
    await pool.query('UPDATE creator_links SET funnel_id=$2 WHERE id=$1', [ids.Elsewhere, elsewhere]); await pool.query("UPDATE creator_links SET destination_url='https://example.test/own' WHERE id=$1", [ids['Own address']]);
    const facts0 = async () => (await pool.query('SELECT id,creator_id,campaign,label,is_default,destination_url FROM creator_links ORDER BY id')).rows, kept = await facts0();
    const PAGE = '<!doctype html><body><h1>Chosen page</h1></body>', opensChosen = async url => /<h1>Chosen page/.test((await open(url)).html);
    // The upload window asks too: the link ticked there opens the new page at once.
    assert.match(await screen(), new RegExp(`name="l_${ids['Old reel']}"`)); await upload({ name: 'Chosen', opens: 'some', links_on: '', ['l_' + ids['Old reel']]: 'on' }, PAGE); const id = await pageId('Chosen');
    const line = async link => new RegExp(`<label class="lp-lk"><input type="checkbox" name="l_${link}"([^>]*)><span><b>([^<]*)</b><small>([^<]*)</small></span><em>([^<]*)<`).exec(await screen('/' + id)).slice(1);
    const on = async () => /name="links_on" value="([^"]*)"/.exec(await screen('/' + id))[1], save = async (list, extra = {}) => did(BASE + '/values', { id, opens: 'some', links_on: await on(), ...Object.fromEntries(list.map(i => ['l_' + i, 'on'])), ...extra });
    assert.deepEqual(await line(ids['Old reel']), [' checked', 'Ann Creator', `Old reel · ${old}`, '']); assert.ok(await opensChosen(old));
    assert.deepEqual(await line(ids.Elsewhere), ['', 'Bo Maker', `Elsewhere · ${other}`, 'Opens Typed date']); assert.deepEqual((await line(ids['Own address']))[0], ' disabled');
    assert.equal(await opensChosen(`/c/${slug}`), false, 'a link nobody ticked opens what it did'); assert.match((await open(other)).html, /class="own"/);
    // Swap: the first comes off, a link made just now and Bo's main link go on. Same addresses, and each sign-up is still its own creator's.
    const fresh = await made(ann, 'Made later'), main = String((await row('SELECT id FROM creator_links WHERE creator_id=$1 AND is_default', [bo.id])).id); await save([ids['Made later'], main]);
    assert.deepEqual((await on()).split(',').sort(), [ids['Made later'], main].sort());
    assert.equal(await opensChosen(old), false); assert.match((await open(old)).html, /She Distributes/, 'a link taken off opens the default page');
    for (const [url, c, mail] of [[fresh, ann, 'pick1'], [`/c/${boSlug}`, bo, 'pick2']]) { const v = await open(url); assert.match(v.html, /<h1>Chosen page/); assert.equal((await join(mail + '@example.test', v)).creator, String(c.id)); }
    assert.equal((await join('pick3@example.test', await open(old))).creator, String(ann.id), 'the link that came off still credits its creator');
    // A link moved by somebody else meanwhile is not dragged back, and saving with nothing changed changes nothing.
    const stale = await on(); await pool.query('UPDATE creator_links SET funnel_id=$2 WHERE id=$1', [main, elsewhere]); await did(BASE + '/values', { id, opens: 'some', links_on: stale }); assert.equal(String((await row('SELECT funnel_id FROM creator_links WHERE id=$1', [main])).funnel_id), elsewhere);
    await pool.query('UPDATE creator_links SET funnel_id=NULL WHERE id=$1', [main]); assert.equal(await on(), '');
    // A link with its own web address and a missing link are refused. A person who may not change links is refused before anything is saved.
    for (const bad of [ids['Own address'], '999999']) assert.equal((await post(BASE + '/values', { id, opens: 'some', links_on: '', ['l_' + bad]: 'on' })).status, 409);
    const limited = await staff('member'), grid = team.preset('member'); grid.areas.links = { v: true, e: false }; await pool.query("UPDATE staff SET perms=$2 WHERE email_hmac=$1", [p.email('member@example.test'), grid]);
    const tried = await post(BASE + '/values', { id, name: 'Sneaky', opens: 'some', links_on: '', ['l_' + ids['Old reel']]: 'on' }, limited, limited.v); assert.equal(tried.status, 403); assert.equal((await row('SELECT name FROM funnels WHERE id=$1', [id])).name, 'Chosen');
    const see = async () => (await fetch(base + BASE + '/' + id, { headers: limited })).text(); assert.match(await see(), new RegExp(`name="l_${ids['Old reel']}" disabled`)); assert.equal((await post(BASE + '/values', { id, opens: 'some', name: 'Chosen' }, limited, limited.v)).status, 303, 'the rest of the page is still theirs to edit');
    grid.areas.links = { v: false, e: false }; await pool.query('UPDATE staff SET perms=$2 WHERE email_hmac=$1', [p.email('member@example.test'), grid]); assert.doesNotMatch(await see(), /lp-lk"|Old reel/, 'no Links access, no list of links');
    assert.equal((await post(BASE + '/values', { id, opens: 'some', links_on: '', ['l_' + ids['Old reel']]: 'on' }, ro, ro.v)).status, 403);
    const after = (await facts0()).filter(l => kept.some(k => k.id === l.id)); assert.deepEqual(after, kept, 'no address, name or creator changed'); await did(BASE + '/remove', { id });
  });
  await t.test('the upload questions: name, session and who opens it are all carried out', async () => {
    const r = await upload({ name: 'For everyone', workshop_id: first, opens: 'all' }, HTML); assert.match(r.line, /Every partner link opens it now/); const id = await pageId('For everyone'); assert.match((await open(handed.main)).html, /<h1>She Distributes/); assert.equal((await join('every@example.test', await open(handed.main))).creator, String(ann.id));
    await did(BASE + '/values', { id, name: 'Everyone now', workshop_id: '', opens: 'some' }); assert.match((await open(handed.main)).html, /Are you our next/, 'handed back to the built-in page'); assert.equal((await row('SELECT name,workshop_id FROM funnels WHERE id=$1', [id])).name, 'Everyone now'); assert.equal((await row('SELECT workshop_id FROM funnels WHERE id=$1', [id])).workshop_id, null);
    const held = await upload({ name: 'Everyone gap', opens: 'all' }, HTML.replace('<h1>', '<img src="no.png"><h1>')); assert.match(held.line, /Not the default yet/); assert.match((await open(handed.main)).html, /Are you our next/); await did(BASE + '/default', { id: she });
  });
  await t.test('a removed page: links made for it open the default page, and the default itself cannot be removed', async () => {
    assert.equal((await post(BASE + '/remove', { id: she })).status, 409); await did(BASE + '/default', { id: '' }); await did(BASE + '/remove', { id: she });
    const v = await open(handed.pinned); assert.match(v.html, /Are you our next/); const j = await join('after@example.test', v); assert.equal(j.creator, String(bo.id)); assert.equal(j.session, first);
    assert.equal((await open('/p/she-distributes')).status, 404);
  });
  await t.test('She Distributes comes with the app: whole, not the default, added once and left alone after that', async () => {
    const lp = require('../backend/lib/landing-pages'); assert.equal(await lp.seed(s), false, 'a page at that address is never touched'); await pool.query("UPDATE funnels SET slug='she-old' WHERE slug='she-distributes'");
    assert.deepEqual((await Promise.all([lp.seed(s), lp.seed(s)])).sort(), [false, true], 'two servers starting together add one'); const { id } = await row("SELECT id FROM funnels WHERE slug='she-distributes'");
    const html = await screen('/' + id); assert.doesNotMatch(html, /Missing from|not live/); assert.match(await screen(), /AI millionaire\?<\/h2><span>Default/);
    const v = await open('/p/she-distributes'); assert.match(v.html, /Build a business/); assert.doesNotMatch(v.html, /"\/partner"/); assert.match(facts(v.html) || v.html, /4 March/); const pic = /\/p\/_a\/[^"'/]+\/img\/bot-/.exec(v.html)[0]; assert.equal((await fetch(base + pic + 'executive.webp')).status, 200);
    await did(BASE + '/session', { id, workshop_id: await ws(502) }); await did(BASE + '/default', { id }); const c = await open(handed.main), j = await join('seeded@example.test', c); assert.match(c.html, /Build a business/); assert.equal(j.session, await ws(502)); assert.equal(j.creator, String(ann.id)); await did(BASE + '/default', { id: '' });
  });
  await t.test('through all of it, no handed-out link was remade or moved to anyone else', async () => {
    const now = (await pool.query('SELECT id,creator_id,campaign,label FROM creator_links WHERE id=ANY($1) ORDER BY id', [before.map(x => x.id)])).rows; assert.deepEqual(now, before);
    assert.equal(await links.liveSlug(pool, ann.id), slug); assert.equal(await links.liveSlug(pool, bo.id), boSlug);
    assert.equal(await n("SELECT count(*) n FROM messages WHERE status='sent'"), 0, 'no message was sent');
  });

  await t.test('snapshot: the picture of an uploaded page cannot run scripts, send forms, load trackers or count anyone, and other pages keep their own rules', async () => {
    const r = await upload({ name: 'Busy page' }, `<!doctype html><html><head></head><body><h1>Busy page</h1><script>fetch('/w',{method:'POST'})</script><noscript><img src="https://tracker.example/p.gif"><img src="/c/${slug}"></noscript><iframe src="/w"></iframe></body></html>`);
    assert.equal(r.status, 303, r.text.slice(-300)); const busy = await pageId('Busy page'), funnels = require('../backend/lib/funnels'), was = await funnels.master(pool); await funnels.setDefault(pool, busy, 'owner');
    const seen = async () => JSON.stringify([await n('SELECT count(*) n FROM registrations'), await n('SELECT count(*) n FROM clicks'), await n('SELECT count(*) n FROM funnel_views')]), before = await seen();
    try {
      const shot = await fetch(base + '/w/_snapshot', { redirect: 'manual' }), csp = shot.headers.get('content-security-policy'); assert.equal(shot.status, 200); assert.match(await shot.text(), /<h1>Busy page<\/h1>/);
      const host = new URL(base).host, rules = Object.fromEntries(csp.split('; ').map(x => [x.split(' ')[0], x.split(' ').slice(1).join(' ')]));
      assert.deepEqual(rules, { 'default-src': "'none'", 'style-src': "'self' 'unsafe-inline' https://fonts.googleapis.com", 'font-src': 'https://fonts.gstatic.com', 'img-src': `data: ${host}/p/_a/ ${host}/img/`, 'form-action': "'none'", 'base-uri': "'none'", 'frame-ancestors': "'self'", sandbox: '' });
      assert.equal(shot.headers.getSetCookie().length, 0); assert.equal(await seen(), before);
      assert.equal(require('../backend/lib/landing-pages').snapshotHeaders("x; script-src *")['Content-Security-Policy'].includes('script-src'), false, 'a made-up host cannot add a rule');
      // The live page and the editor's preview are untouched: they still run their own scripts in their own sandbox.
      for (const url of ['/p/busy-page']) assert.match((await fetch(base + url, { headers: { 'user-agent': CHROME } })).headers.get('content-security-policy'), /^sandbox allow-scripts allow-forms allow-popups; script-src 'nonce-/);
    } finally { await funnels.setDefault(pool, was?.id || null, 'owner'); }
    for (const url of ['/w', '/login', '/admin']) assert.match((await fetch(base + url)).headers.get('content-security-policy'), /frame-ancestors 'none'/, url);
    assert.doesNotMatch((await fetch(base + '/login')).headers.get('content-security-policy'), /frame-src/);
  });

  await t.test('the team picks the one page a new creator\'s link opens, and can change it later; the link never changes', async () => {
    const funnels = require('../backend/lib/funnels'), was = await funnels.master(pool); await funnels.setDefault(pool, null, 'owner');
    try {
      const she = String((await row("SELECT id FROM funnels WHERE slug='she-distributes'")).id), application = async () => String((await s.store.apply({ first_name: 'Remy', last_name: 'Page', email: 'remy@example.test', phone: '0400123459', platforms: [{ name: 'TikTok', link: 'https://tiktok.com/@remy', audience: '' }] }, 'test')).id);
      const id = await application(), go = page => post(`/admin/applications/${id}/approve`, page === undefined ? {} : { page }), people = () => n('SELECT count(*) n FROM creators WHERE email_hmac=$1', [p.email('remy@example.test')]);
      const form = await (await fetch(`${base}/admin/applications/${id}`, { headers: owner })).text();
      assert.match(form, /name="page" value="default" required>/); assert.ok(form.includes(`name="page" value="${she}" required>`)); assert.doesNotMatch(form, /name="page"[^>]*checked/, 'nothing is picked for the team');
      for (const bad of [undefined, '', '999999', 'x']) { assert.equal((await go(bad)).status, 400, String(bad)); assert.equal(await people(), 0, 'refused, so nobody was approved'); }
      const ok = await go(she); assert.equal(ok.status, 200); assert.match(await ok.text(), /Their link, opens She Distributes/);
      const c = await row('SELECT * FROM creators WHERE email_hmac=$1', [p.email('remy@example.test')]), mine = (await pool.query('SELECT * FROM creator_links WHERE creator_id=$1', [c.id])).rows, at = '/c/' + await links.liveSlug(pool, c.id);
      assert.equal(mine.length, 1, 'one link'); assert.equal(String(mine[0].funnel_id), she);
      for (const url of [at, at + '/any-old-name', at + '?utm_content=k5']) assert.match((await open(url)).html, /Build a business/, url);
      const move = page => post('/admin/links/page', { creator_id: String(c.id), page });
      assert.equal((await move('nope')).status, 400); assert.equal((await move('default')).status, 303);
      assert.match((await open(at)).html, /Are you our next/); assert.equal((await row('SELECT count(*)::int n FROM creator_links WHERE creator_id=$1', [c.id])).n, 1);
      assert.match(await (await fetch(`${base}/admin/creators/${c.id}`, { headers: owner })).text(), /<dt>Opens<\/dt><dd>Are you our next AI millionaire\?/);
      assert.equal(await n("SELECT count(*) n FROM config_changes WHERE entity='creator_link' AND entity_id=$1 AND after->>'funnel_id' IS DISTINCT FROM before->>'funnel_id'", [String(mine[0].id)]), 2, 'both choices are in the change log');
    } finally { await funnels.setDefault(pool, was?.id || null, 'owner'); }
  });

  // The owner's whole journey: someone applies on the form, the team presses Approve, and from then on one date change reaches every place that creator's link is open.
  await t.test('a new creator, from application to their own link, then the date and time moved again and again: every page, portal and the app follow at once', async () => {
    s.mailSenders = { email: { send: async () => { throw new Error('nothing may be sent from this test'); } } };
    const was = s.fetch, sent = []; s.fetch = async (url, o = {}) => { if (o.method === 'PATCH' && new URL(url).host === 'api.zoom.us') { sent.push(JSON.parse(o.body)); return new Response(null, { status: 204 }); } return was(url, o); };
    const get = async (url, cookie) => { const r = await fetch(base + url, { headers: { 'user-agent': CHROME, ...cookie } }); assert.equal(r.status, 200, url); return r.text(); };
    // Applies on the public form. Nothing exists for them until the team approves.
    const applied = await fetch(base + '/api/apply', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-real-ip': '10.9.0.1' }, body: JSON.stringify({ first_name: 'Cleo', last_name: 'Starter', email: 'cleo@example.test', phone: '0400123458', consent: true, platforms: [{ name: 'TikTok', link: 'https://tiktok.com/@cleo', audience: '1k to 10k' }] }) });
    assert.equal(applied.status, 200, await applied.text()); const app = await row('SELECT id,status FROM applications WHERE email_hmac=$1', [p.email('cleo@example.test')]); assert.equal(app.status, 'pending');
    const cleo = () => row('SELECT * FROM creators WHERE email_hmac=$1', [p.email('cleo@example.test')]); assert.equal(await cleo(), undefined, 'no account before approval');
    assert.match(await get('/admin/applications/' + app.id, owner), new RegExp(`action="/admin/applications/${app.id}/approve"`));
    const approved = await post(`/admin/applications/${app.id}/approve`, { page: 'default' }), shown = await approved.text(); assert.equal(approved.status, 200); assert.match(shown, /Creator approved/);
    const c = await cleo(), copies = [...shown.matchAll(/data-copy="([^"]+)"/g)].map(m => new URL(m[1])), invite = copies.find(u => u.pathname.startsWith('/start/')), link = copies.find(u => u.pathname.startsWith('/c/'));
    assert.equal(link.pathname, '/c/' + await links.liveSlug(pool, c.id), 'the link on the approval screen is the one that belongs to them'); for (const x of [slug, boSlug]) assert.notEqual(link.pathname, '/c/' + x);
    assert.equal((await post(`/admin/applications/${app.id}/approve`)).status, 409); assert.equal(await n('SELECT count(*) n FROM creators WHERE email_hmac=$1', [p.email('cleo@example.test')]), 1, 'pressing Approve twice makes one creator');
    // The invite signs them in, and their own portal hands them that same link.
    const me = await open(invite.pathname); assert.equal(me.status, 200); const hub = { Cookie: 'ca_creator=' + me.jar.ca_creator }; await pool.query('UPDATE creators SET quiz_passed_at=now() WHERE id=$1', [c.id]);
    assert.ok((await get('/hub/links', hub)).includes(link.pathname), 'their links page shows it');
    const named = await links.createLink(pool, c.id, { label: 'First reel', source: 'tiktok' }), reel = `${link.pathname}/${named.campaign}`;
    const key = crypto.randomBytes(32).toString('base64url'); await pool.query("INSERT INTO mobile_sessions(creator_id,token_hash,binding,device_label) SELECT id,$2,dashboard_token_hash,'test' FROM creators WHERE id=$1", [c.id, require('../backend/lib/security').tokenHash(key)]);
    const phone = async () => JSON.parse(await get('/api/m/v1/home', { Authorization: 'Bearer ' + key }));
    const told = () => n('SELECT count(*) n FROM messages WHERE idempotency_key LIKE $1', [`ws:${first}:moved:%`]), toldBefore = await told();
    // Both real pages for two creators: the AI Millionaire page is what a new creator's link opens, and one press on Links gives each their own She Distributes link.
    await did(BASE + '/default', { id: '' }); const sheReal = String((await row("SELECT id FROM funnels WHERE slug='she-distributes'")).id), MILL = /Are you our next/, SHE = /Build a business/, own = {};
    for (const [who, x, main] of [['Cleo', c, link.pathname], ['Bo', bo, `/c/${boSlug}`]]) {
      const url = own[who] = await mk(x, sheReal); assert.ok(url.startsWith(main + '/she-distributes'), `${who}'s address says whose it is and which page: ${url}`);
      for (const [label, at, right, wrong] of [['AI Millionaire', main, MILL, SHE], ['She Distributes', url, SHE, MILL]]) { const v = await open(at); assert.match(v.html, right, `${who}, ${label}`); assert.doesNotMatch(v.html, wrong, `${who}, ${label}`);
        const j = await join(`${who}-${label.split(' ')[0]}@example.test`.toLowerCase(), v); assert.equal(j.creator, String(x.id), `a sign-up on ${who}'s ${label} link is credited to ${who}`); } }
    const mineList = await get('/hub/links', hub); assert.ok(mineList.includes(own.Cleo) && /She Distributes/.test(mineList), 'their portal lists both links by name'); assert.ok(!mineList.includes(own.Bo), 'and nobody else\'s');
    // One session, on the default page. The other sessions are closed so this one is next.
    await pool.query('UPDATE workshops SET registration_open=(id=$1)', [first]); const start = (await row('SELECT starts_at,timezone FROM workshops WHERE id=$1', [first]));
    const dn = (m, d) => new Date(Date.UTC(year, m - 1, d)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    // [Brisbane date, time, the instant, what the page must say]. Written out by hand, so a wrong time zone or daylight saving rule fails here.
    const MOVES = [
      ['07-10', '09:30', '07-09T23:30', [dn(7, 9), `${dn(7, 9)} 9 July`, `4:30 pm PT · 7:30 pm ET · ${dn(7, 10).slice(0, 3)} 9:30 am AEST`], /10 Jul/, /9:30/],
      ['07-10', '18:05', '07-10T08:05', [dn(7, 10), `${dn(7, 10)} 10 July`, '1:05 am PT · 4:05 am ET · 6:05 pm AEST'], /10 Jul/, /6:05/],
      ['01-20', '10:00', '01-20T00:00', [dn(1, 19), `${dn(1, 19)} 19 January`, `4:00 pm PT · 7:00 pm ET · ${dn(1, 20).slice(0, 3)} 11:00 am AEDT`], /20 Jan/, /10:00/],
      ['01-20', '14:45', '01-20T04:45', [dn(1, 19), `${dn(1, 19)} 19 January`, `8:45 pm PT · 11:45 pm ET · ${dn(1, 20).slice(0, 3)} 3:45 pm AEDT`], /20 Jan/, /2:45/],
      ['07-10', '09:30', '07-09T23:30', [dn(7, 9), `${dn(7, 9)} 9 July`, `4:30 pm PT · 7:30 pm ET · ${dn(7, 10).slice(0, 3)} 9:30 am AEST`], /10 Jul/, /9:30/]];
    await did(BASE + '/session', { id: sheReal, workshop_id: first }); let g = 0; const keep = JSON.stringify((await pool.query('SELECT id,creator_id,campaign,label,destination_url,funnel_id FROM creator_links ORDER BY id')).rows);
    // Every place the session shows. No waiting and no retry: the first load after the change has to be right.
    const everywhere = async (iso, want, day, time, label, words) => {
      for (const [who, url] of [['their link', link.pathname], ['their named link', reel], ["another creator's link", `/c/${boSlug}`], ['the plain page', '/w'], ['their She Distributes link', own.Cleo], ["another creator's She Distributes link", own.Bo]]) { const v = await open(url); for (const x of want) assert.ok(v.html.includes(x), `${label}: ${who} says ${x}`); if (words && !/She/.test(who)) assert.match(v.html, words, who); if (/She/.test(who)) assert.match(v.html, SHE, who); }
      for (const [who, url] of [['thumbnail in the portals', '/w/_snapshot'], ['Landing pages', BASE]]) { let html = await get(url, owner); if (url === BASE) { const pic = /<iframe src="([^"]+)"/.exec(html)[1].replace(/&amp;/g, '&'); html = await get(pic, owner); } for (const x of want) assert.ok(html.includes(x), `${label}: ${who} says ${x}`); if (words) assert.match(html, words, who); }
      for (const [who, url, cookie] of [['admin Home', '/admin', owner], ['admin Workshops', '/admin/workshops', owner], ['creator Home', '/hub', hub], ['creator Workshops', '/hub/workshops', hub]]) {
        const html = await get(url, cookie); if (url !== '/hub/workshops') assert.ok(html.includes(`data-at="${iso}"`), `${label}: ${who} counts down to ${iso}`); assert.match(html, day, `${label}: ${who}`); assert.match(html, time, `${label}: ${who}`); assert.match(html, /src="\/w\/_snapshot"/, `${who} shows the page`); }
      const next = (await phone()).next_workshop; assert.equal(next.starts_at, iso, `${label}: the app`); assert.match(next.display, time);
      assert.ok((await get(`/w/event/${first}.ics`)).includes('DTSTART:' + iso.replace(/[-:]|\.000/g, '')), `${label}: calendar file`);
      const v = await open(reel), j = await join(`cleo${++g}@example.test`, v); assert.equal(j.creator, String(c.id), `${label}: a sign-up is still credited to them`); assert.equal(j.session, first);
    };
    const move = async (date, time, label) => { const url = `/admin/workshops/${first}/reschedule`, ask = await get(`${url}?date=${date}&time=${encodeURIComponent(time)}&timezone=Australia%2FBrisbane`, owner); assert.match(ask, /Move the workshop/, label);
      await did(url, { date, time, timezone: 'Australia/Brisbane', tell_form: '1' }); const back = await get(`/admin/workshops?session=${first}`, owner); assert.match(back, /Move this session/, 'a move lands back on the workshop'); };
    assert.equal((await upload({ name: 'Cleo page' }, HTML)).status, 303); const mine = await pageId('Cleo page');
    for (const [page, id] of [['She Distributes as the main page', sheReal], ['a page with the date in its text', mine], ['AI Millionaire as the main page', '']]) {
      await did(BASE + '/default', { id }); await did(BASE + '/session', { id, workshop_id: first });
      for (const [i, [d, time, at, want, day, clock]] of (id === sheReal ? MOVES : MOVES.slice(1)).entries()) { const z = sent.length; await move(`${year}-${d}`, time, page); const iso = `${year}-${at}:00.000Z`; assert.equal(sent.length, z + 1, 'Zoom is moved once'); await everywhere(iso, want, day, clock, `${page}, change ${i + 1}`); }
    }
    // GoHighLevel is not connected here, so no screen asks anyone to do anything in it.
    for (const p of [`/admin/workshops?session=${first}`, '/admin', '/admin/settings', '/admin/connectors/integrations', '/admin/connectors/integrations?view=classic', '/admin/queues', '/admin/tasks']) assert.doesNotMatch((await get(p, owner)).replace(/<style[\s\S]*?<\/style>/g, ''), /GHL|GoHighLevel/, p);
    // The page's own words, the custom value the owner fills in: changed, checked everywhere, changed back.
    await did(BASE + '/default', { id: mine }); await did(BASE + '/session', { id: mine, workshop_id: first });
    const [d, time, at, want, day, clock] = MOVES.at(-1), word = async text => { const html = await screen('/' + mine), id = /name="v_(\d+)"/.exec(html)[1]; await did(BASE + '/values', { id: mine, ['v_' + id]: text, ['r_' + id]: new RegExp(`name="r_${id}" value="(\\d+)"`).exec(html)[1] }); };
    const old = /id="o">([^<]*)</.exec((await open(link.pathname)).html)[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    for (const text of ['New offer one', 'New offer two', old]) { await word(text); await everywhere(`${year}-${at}:00.000Z`, want, day, clock, 'words ' + text, new RegExp(`id="o">${text.replace(/</g, '&lt;').replace(/>/g, '&gt;')}<`)); }
    // Put back, the address never moved, and nobody was emailed because the boxes were not ticked.
    const back = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Brisbane', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(start.starts_at).reduce((o, x) => ({ ...o, [x.type]: x.value }), {});
    await move(`${back.year}-${back.month}-${back.day}`, `${back.hour}:${back.minute}`, 'back'); assert.equal((await phone()).next_workshop.starts_at, start.starts_at.toISOString());
    assert.equal(JSON.stringify((await pool.query('SELECT id,creator_id,campaign,label,destination_url,funnel_id FROM creator_links ORDER BY id')).rows), keep, 'no link was remade or moved');
    assert.equal(await told(), toldBefore, 'nobody is written to unless the boxes are ticked');
    s.fetch = was;
  });
});
