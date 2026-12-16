// Workshops > Landing page over HTTP: the wording, the form questions and the show-up emails, on the real page. Synthetic people, fake Zoom, fake mail, injected clock.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { createServer } = require('../backend/server');
const { signSession, adminBinding, tokenHash } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const links = require('../backend/lib/links');
const cv = require('../backend/lib/custom-values');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;
const team = require('../backend/lib/team');
const wp = require('../backend/lib/workshop-page');
const wf = require('../backend/lib/workflows');
const zoom = require('../backend/lib/zoom');
const workshops = require('../backend/lib/workshops');
const platform = require('../backend/lib/platform');
const jobs = require('../backend/engine/funnel');
const { transaction } = require('../backend/lib/db');
const DAY = 86400000, MIN = 60000;
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

test('landing page', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'lp_' + crypto.randomBytes(8).toString('hex');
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
  // Zoom is a fake behind system.fetch, and mail lands in an array. Nothing leaves this machine.
  const mail = []; let zoomN = 0;
  s.fetch = async (url, o = {}) => { const u = new URL(url), json = (st, d) => new Response(d == null ? null : JSON.stringify(d), { status: st });
    if (u.host === 'zoom.us') return json(200, { access_token: 'tok', expires_in: 3599, api_url: 'https://api.zoom.us' });
    if (u.host !== 'api.zoom.us') throw new Error('outside call to ' + u.host);
    if (o.method === 'POST' && u.pathname.endsWith('/meetings')) return json(201, { id: 9000 + ++zoomN, uuid: 'u==', join_url: 'https://zoom.us/j/1' });
    if (o.method === 'POST' && u.pathname.endsWith('/registrants')) { zoomN++; return json(201, { registrant_id: 'r' + zoomN, join_url: `https://zoom.us/w/1?tk=PERSONAL${zoomN}` }); }
    return json(204, null); };
  await platform.integrations.save(s, 'zoom', { account_id: 'acc', client_id: 'cid', client_secret: 'zs', webhook_secret: 'zw', host_user: 'host@example.test' }); await platform.integrations.toggle(s, 'zoom', true);
  const local = ms => { const [date, time] = zoom.localStart(new Date(Date.now() + ms), 'Australia/Brisbane').split('T'); return { date, time: time.slice(0, 5), timezone: 'Australia/Brisbane' }; };
  const session = async ms => { const id = await workshops.save(s, null, { title: 'AI intro', zoom_kind: 'meeting', ...local(ms), duration_minutes: '60', zoom_sends_emails: 'no' }); await workshops.schedule(s, id); await workshops.setOpen(s, id, true); return id; };
  const ann = (await s.store.approve((await s.store.apply(cleanApplication({ first_name: 'Ann', last_name: 'Creator', email: 'ann@example.test', phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: 'https://instagram.com/ann', audience: '1k to 10k' }] }), 'ip')).id)).creator, slug = await links.liveSlug(pool, ann.id);
  const admin = signSession({ role: 'admin', binding: adminBinding(env) }, env.HMAC_KEY), owner = { Cookie: 'ca_admin=' + encodeURIComponent(admin) };
  const staff = async role => { const id = (await row("INSERT INTO staff(email_hmac,email_enc,role,status) VALUES($1,$2,$3,'active') RETURNING id", [p.email(role + '@example.test'), p.encrypt(role + '@example.test', 'staff.email'), role])).id;
    const v = signSession({ role: 'staff', id: String(id) }, env.HMAC_KEY); return { v, Cookie: 'ca_staff=' + encodeURIComponent(v) }; };
  const BASE = '/admin/workshops/page';
  const post = (act, b = {}, who = owner, key = admin) => fetch(base + BASE + '/' + act, { method: 'POST', redirect: 'manual', headers: { ...who, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf: p.csrf(key), ...b }) });
  const did = async (act, b) => { const r = await post(act, b); assert.equal(r.status, 303, `${act} answered ${r.status}: ${r.status === 303 ? '' : (await r.text()).slice(-600)}`); };
  const console_ = async () => (await fetch(base + BASE + '/edit', { headers: owner })).text(), rev = async () => (await wp.load(s)).rev;
  let ipN = 0;
  const open = async url => { const jar = {}, from = '10.9.0.' + ++ipN; let at = new URL(url, base), r;
    for (let i = 0; i < 6; i++) { r = await fetch(at, { redirect: 'manual', headers: { 'user-agent': CHROME, 'x-real-ip': from, Cookie: Object.entries(jar).map(x => x.join('=')).join('; ') } });
      for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'), i2 = kv.indexOf('='); jar[kv.slice(0, i2)] = kv.slice(i2 + 1); } if (r.status !== 302) break;
      const to = new URL(r.headers.get('location'), at); at = new URL(to.pathname + to.search, base); }
    return { at, html: await r.text(), jar, from }; };
  const join = async (email, more = {}, v) => { v ||= await open('/w'); const form = /<form[^>]*id="registration"[\s\S]*?<\/form>/.exec(v.html)[0];
    const hid = Object.fromEntries([...form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)].map(m => [/name="([^"]*)"/.exec(m[0])[1], /value="([^"]*)"/.exec(m[0])?.[1] || '']));
    const r = await fetch(base + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'user-agent': CHROME, 'x-real-ip': v.from, Cookie: Object.entries(v.jar).map(x => x.join('=')).join('; ') },
      body: JSON.stringify({ ...hid, first_name: 'Kim', last_name: 'Guest', email, phone: '0400654321', consent: true, ...more }) });
    return { status: r.status, body: await r.json().catch(() => ({})) }; };
  const regs = () => n('SELECT count(*) n FROM registrations');
  // Runs the sequence as if it were `at`, and returns what went out. The outbox keeps the real time: what it sends was queued just now.
  const tick = async (at = new Date()) => { const from = mail.length; for (let i = 0; i < 4; i++) { await jobs.pass?.(s).catch(() => {}); await wf.pass(s, { now: at }); }
    await platform.outbox.drain(s, { email: { send: async m => { mail.push(m); return { ref: 'fake' }; } } }); return mail.slice(from); };
  // Join links go out wrapped in a signed tracked address: /mt/<{ m, u }>.<signature>.
  const joinUrl = m => JSON.parse(Buffer.from(/\/mt\/([\w-]+)\./.exec(m.body)[1], 'base64url')).u;
  const to = (list, who) => list.filter(m => JSON.stringify(m).includes(who));

  await t.test('wording: one save changes the landing page a creator link opens, marks work, and nothing can inject markup', async () => {
    const before = (await open('/w')).html; assert.match(before, /Are you our next<br>AI <span class="mill">millionaire\?<\/span>/);
    await did('copy', { rev: await rev(), hero_title: 'Build with *AI*\n<script>alert(1)</script>', main_button: 'Grab my spot', work_list: 'One job\n\nTwo & three' });
    const v = await open(`/c/${slug}?utm_source=ig`); assert.match(v.at.pathname, /^\/w/);
    assert.match(v.html, /Build with <span class="mill">AI<\/span><br>&lt;script&gt;alert\(1\)&lt;\/script&gt;/); assert.doesNotMatch(v.html, /<script>alert/);
    assert.equal(v.html.split('Grab my spot').length, 4, 'every main button'); assert.match(v.html, /<li>One job<\/li><li>Two &amp; three<\/li>/);
    assert.doesNotMatch(v.html, /Shared by|Ann Creator/, 'the page does not name the creator');
    assert.match(await console_(), /3 changed|2 changed/);
    for (const g of ['Top of the page', 'Alone or with a team']) await did('reset', { rev: await rev(), group: g });
    const strip = x => x.replace(/\?v=[0-9a-f]+/g, ''); assert.equal(strip((await open('/w')).html), strip(before), 'the original words come back exactly');
  });

  await t.test('wording: refused when stale, empty, too long, not allowed or unsigned, and nothing is saved', async () => {
    const old = await rev(), vals = () => n("SELECT count(*) n FROM custom_values WHERE value='Nope'"); await did('copy', { rev: old, offer_title: 'Fresh' });
    assert.equal((await post('copy', { rev: old, offer_title: 'Nope' })).status, 409);
    assert.equal((await post('copy', { rev: await rev(), hero_title: ' ', offer_text: 'Nope' })).status, 400);
    assert.equal((await post('copy', { rev: await rev(), offer_text: 'x'.repeat(1001) })).status, 400);
    const ro = await staff('read_only'); assert.equal((await post('copy', { rev: await rev(), offer_title: 'Nope' }, ro, ro.v)).status, 403);
    assert.equal((await post('copy', { csrf: 'bad', rev: await rev(), offer_title: 'Nope' })).status, 403);
    assert.equal(await vals(), 0); assert.match((await open('/w')).html, /Fresh/);
  });

  let sess, q1, q2;
  await t.test('questions: added, required, checked on the server, saved encrypted, and removed without losing answers', async () => {
    sess = await session(3 * DAY);
    await did('question', { name: 'What do you do now?', data_type: 'TEXT', required: 'on' }); await did('question', { name: 'Best time?', data_type: 'RADIO', options: 'Morning\nEvening' });
    [q1, q2] = (await wp.load(s)).questions; const h = (await open('/w')).html; assert.ok(h.indexOf('What do you do now?') < h.indexOf('Best time?'));
    const was = await regs(), none = await join('no@example.test'); assert.equal(none.status, 400); assert.equal(none.body.error, 'Please answer: What do you do now?');
    assert.equal((await join('no@example.test', { ['q_' + q1.id]: 'Nurse', ['q_' + q2.id]: 'Midnight' })).status, 400, 'a choice that is not on the list');
    assert.equal(await regs(), was, 'a refused form saves nobody');
    assert.equal((await join('early@example.test', { ['q_' + q1.id]: 'Nurse', ['q_' + q2.id]: 'Evening' })).status, 200);
    const r = await row('SELECT * FROM registrations WHERE email_hmac=$1', [p.email('early@example.test')]); assert.ok(!JSON.stringify(r).includes('Nurse'));
    const kept = await cv.fields.read(pool, p, 'registration', r.id); assert.match(JSON.stringify(kept), /Nurse/); assert.match(JSON.stringify(kept), /Evening/);
    assert.match(await (await fetch(base + '/admin/workshops?session=' + sess, { headers: owner })).text(), /What do you do now\? <span>Nurse<\/span>/, 'the owner sees the answers beside the guest');
    await did('question/up', { id: q2.id }); assert.equal((await wp.load(s)).questions[0].id, q2.id);
    await did('question/remove', { id: q2.id }); assert.doesNotMatch((await open('/w')).html, /Best time\?/); assert.match(JSON.stringify(await cv.fields.read(pool, p, 'registration', r.id)), /Evening/);
    await did('question', { name: 'Best time?', data_type: 'RADIO', options: 'Morning\nEvening' }); assert.equal((await wp.load(s)).questions[1].id, q2.id, 'added again, it is the same question'); await did('question/remove', { id: q2.id });
    await did('question', { id: q1.id, name: 'What is your work?' }); assert.equal((await join('optional@example.test')).status, 200, 'no longer required');
  });

  await t.test('answers: they come back exactly as typed, show as text, and only staff with Workshops can see them', async () => {
    await did('question', { name: 'Tell us <b>more</b>', data_type: 'LARGE_TEXT' }); await did('question', { name: 'Interests', data_type: 'CHECKBOX', options: 'Sales & ads\n"AI" tools\nOther' });
    const [, q3, q4] = (await wp.load(s)).questions, typed = 'Zo\u00eb said "hi" & <img src=x onerror=alert(1)>\n{{join_url}} \u2019 \u65e5\u672c \ud83d\ude80 SECRETWORD';
    assert.equal((await join('typed@example.test', { ['q_' + q3.id]: typed, ['q_' + q4.id]: ['Sales & ads', '"AI" tools'] })).status, 200);
    const r = await row('SELECT id,contact_id,payload_enc,custom_fields_enc FROM registrations WHERE email_hmac=$1', [p.email('typed@example.test')]), kept = async () => cv.fields.read(pool, p, 'registration', r.id);
    assert.deepEqual(await kept(), { [q3.key]: typed, [q4.key]: ['Sales & ads', '"AI" tools'] }); assert.doesNotMatch(r.custom_fields_enc, /SECRETWORD/);
    const url = '/admin/workshops?session=' + sess, see = async (headers, u = url) => { const x = await fetch(base + u, { headers, redirect: 'manual' }); return { status: x.status, text: await x.text() }; };
    const mine = await see(owner); assert.equal(mine.status, 200); assert.ok(mine.text.includes('Zo\u00eb said &quot;hi&quot; &amp; &lt;img src=x onerror=alert(1)&gt;\n{{join_url}}'), 'escaped, word for word');
    assert.ok(mine.text.includes('Sales &amp; ads, &quot;AI&quot; tools')); assert.ok(mine.text.includes('Tell us &lt;b&gt;more&lt;/b&gt;')); assert.doesNotMatch(mine.text, /<img src=x/); assert.doesNotMatch((await open('/w')).html, /<b>more<\/b>|SECRETWORD/);
    for (const role of ['admin', 'member']) assert.match((await see(await staff(role))).text, /SECRETWORD/, role + ' has Workshops');
    assert.match((await see({ Cookie: 'ca_staff=' + encodeURIComponent(signSession({ role: 'staff', id: String((await row("SELECT id FROM staff WHERE role='read_only'")).id) }, env.HMAC_KEY)) })).text, /SECRETWORD/, 'read only sees Workshops');
    const none = await staff('custom'), perms = team.preset('member'); perms.areas.workshops = { v: false, e: false }; await pool.query("UPDATE staff SET perms=$1 WHERE role='custom'", [JSON.stringify(perms)]);
    const no = await see(none); assert.equal(no.status, 403, 'staff without Workshops'); assert.doesNotMatch(no.text, /SECRETWORD/); assert.equal((await see(none, BASE)).status, 403);
    const anon = await see({}); assert.doesNotMatch(anon.text, /SECRETWORD|typed@/); assert.doesNotMatch((await see({}, BASE)).text, /Form questions/);
    // Creators, the one whose link it was included: not the console, not their portal, not the app.
    await pool.query('UPDATE creators SET quiz_passed_at=now() WHERE id=$1', [ann.id]);
    const cr = await row('SELECT * FROM creators WHERE id=$1', [ann.id]), creator = { Cookie: 'ca_creator=' + encodeURIComponent(signSession({ role: 'creator', id: ann.id, binding: cr.dashboard_token_hash }, env.HMAC_KEY)) };
    const t0 = await open(`/c/${slug}`); assert.equal((await join('hers@example.test', { ['q_' + q3.id]: 'SECRETWORD two' }, t0)).status, 200);
    assert.equal(String((await row('SELECT creator_id FROM registrations WHERE email_hmac=$1', [p.email('hers@example.test')])).creator_id), String(ann.id));
    assert.doesNotMatch((await see(creator)).text, /SECRETWORD/); let pages = 0;
    for (const u of ['/hub', '/hub/results', '/hub/links', '/hub/leaderboard', '/hub/settings']) { const x = await see(creator, u); assert.doesNotMatch(x.text, /SECRETWORD|hers@/, u); if (x.status === 200) pages++; } assert.ok(pages >= 3, 'the portal really opened: ' + pages);
    const bearer = crypto.randomBytes(32).toString('base64url'); await pool.query("INSERT INTO mobile_sessions(creator_id,token_hash,binding,device_label) VALUES($1,$2,$3,'test')", [ann.id, tokenHash(bearer), cr.dashboard_token_hash]);
    for (const u of ['/results', '/links', '/home', '/leaderboard']) { const x = await see({ authorization: 'Bearer ' + bearer, 'x-real-ip': '10.8.0.1' }, '/api/m/v1' + u); assert.equal(x.status, 200, u); assert.doesNotMatch(x.text, /SECRETWORD|hers@/, u); }
    await pool.query("UPDATE custom_fields SET capture=true,query_key='more' WHERE id=$1", [q3.id]); const v = await open(`/c/${slug}`);
    // Stored as a link made from a link template stores it (store.click), the one kind that carries field values.
    const enc = p.encrypt(JSON.stringify({ more: 'FROMLINK' }), 'clicks.captured_fields'), cid = decodeURIComponent(v.jar.ca_cid).split('.')[0];
    assert.equal((await pool.query('UPDATE clicks SET captured_fields_enc=$2 WHERE cookie_id=$1', [cid, enc])).rowCount, 1);
    assert.equal((await join('both@example.test', { ['q_' + q3.id]: 'TYPED' }, v)).status, 200); assert.equal((await cv.fields.read(pool, p, 'registration', (await row('SELECT id FROM registrations WHERE email_hmac=$1', [p.email('both@example.test')])).id))[q3.key], 'TYPED', 'typed beats the link');
    const v2 = await open(`/c/${slug}`); await pool.query('UPDATE clicks SET captured_fields_enc=$2 WHERE cookie_id=$1', [decodeURIComponent(v2.jar.ca_cid).split('.')[0], enc]); assert.equal((await join('linkonly@example.test', {}, v2)).status, 200);
    assert.equal((await cv.fields.read(pool, p, 'registration', (await row('SELECT id FROM registrations WHERE email_hmac=$1', [p.email('linkonly@example.test')])).id))[q3.key], 'FROMLINK', 'left blank, the link value is kept');
    for (const q of [q3, q4]) await did('question/remove', { id: q.id }); assert.deepEqual((await kept())[q3.key], typed, 'removing a question keeps what was said');
    // This step's own guests leave, so the timing checks below count only their own people.
    for (const who of ['typed@example.test', 'hers@example.test', 'both@example.test', 'linkonly@example.test']) { const c = await row('SELECT id FROM contacts WHERE email_hmac=$1', [p.email(who)]); await transaction(pool, db => workshops.cancelRegistration(db, { workshopId: sess, contactId: c.id, key: 'done' + c.id })); }
  });

  await t.test('emails: a message is edited on this page, must keep its join link, and goes live with the switch', async () => {
    assert.equal((await post('message', { step: 'confirm', subject: 'Hi', body: 'No link here' })).status, 400); assert.equal((await post('message', { step: 'linked', body: 'x' })).status, 404);
    await did('message', { step: 'confirm', subject: 'You are in', body: 'See you soon {{first_name}}. {{join_url}}' });
    assert.match(await console_(), /Show-up emails<\/span><span>Off\. No email service is connected/); assert.doesNotMatch(await console_(), /page\/emails\/on"/, 'no switch to press'); await tick(); const none = await post('emails/on'); assert.equal(none.status, 409, 'no email service, so it stays off'); assert.match(await none.text(), /Connect an email service first/); assert.equal((await row('SELECT journey FROM workshops WHERE id=$1', [sess])).journey, false);
    s.mailSenders = { email: { send: async () => { throw new Error('only tick() sends in this test'); } } };
    await did('emails/on'); assert.match(await console_(), /Show-up emails<\/span><span>On/); assert.match(await console_(), /Not sent\. No text service is connected/);
    assert.equal((await row('SELECT journey FROM workshops WHERE id=$1', [sess])).journey, true);
    assert.equal((await row('SELECT journey FROM workshops WHERE id=$1', [await session(40 * DAY)])).journey, true, 'a new session uses them by itself');
  });

  await t.test('emails: a new guest gets all four at the right times; a guest from before the switch gets the ones still to come; once each', async () => {
    assert.equal((await join('new@example.test')).status, 200); assert.equal((await join('new@example.test')).status, 200, 'the same person sends the form twice');
    assert.equal((await join('early@example.test')).status, 200, 'so does a guest from before the switch');
    const at = +(await row('SELECT starts_at FROM workshops WHERE id=$1', [sess])).starts_at, seen = [];
    const step = async ms => { const out = await tick(new Date(ms)); seen.push(...out); return out; };
    const c = await step(Date.now() + 1000); assert.equal(to(c, 'new@example.test').length, 1); { const [m] = to(c, 'new@example.test'); assert.equal(m.subject, 'You are in'); assert.match(m.body, /^See you soon Kim\./); assert.match(joinUrl(m), /PERSONAL\d/); } assert.equal(to(c, 'early@example.test').length, 0, 'no second confirmation');
    assert.equal((await step(at - DAY - 5 * MIN)).length, 0, 'nothing early');
    for (const [ms, word] of [[at - DAY + MIN, /Tomorrow/], [at - 60 * MIN + MIN, /Starting in an hour/], [at + MIN, /Starting now/]]) {
      const out = await step(ms); for (const g of ['new@example.test', 'early@example.test', 'optional@example.test']) { const m = to(out, g); assert.equal(m.length, 1, `${g} ${word}`); assert.match(JSON.stringify(m[0]), word); assert.match(joinUrl(m[0]), /PERSONAL\d/); }
      assert.equal((await step(ms + 1000)).length, 0, 'never twice');
    }
    assert.equal(to(seen, 'new@example.test').length, 4); assert.equal(to(seen, 'early@example.test').length, 3);
  });

  await t.test('emails: only guests of that session with a live booking; cancelled guests, creators and people from another session get nothing', async () => {
    const s2 = await session(6 * DAY), at = +(await row('SELECT starts_at FROM workshops WHERE id=$1', [s2])).starts_at;
    for (const who of ['stays@example.test', 'leaves@example.test']) assert.equal((await join(who, { workshop_id: String(s2) })).status, 200);
    const c = await tick(new Date(Date.now() + 2000)); assert.deepEqual([to(c, 'stays@example.test').length, to(c, 'leaves@example.test').length], [1, 1]);
    const links_ = c.map(joinUrl); assert.equal(new Set(links_).size, links_.length, 'each guest has their own join link');
    const k = await row('SELECT id FROM contacts WHERE email_hmac=$1', [p.email('leaves@example.test')]);
    assert.equal((await transaction(pool, db => workshops.cancelRegistration(db, { workshopId: s2, contactId: k.id, key: 'test' }))).status, 'cancelled'); await wf.pass(s);
    const day = await tick(new Date(at - DAY + MIN)); assert.equal(to(day, 'stays@example.test').length, 1); assert.equal(to(day, 'leaves@example.test').length, 0, 'a cancelled guest');
    assert.equal(to(mail, 'ann@example.test').length, 0, 'the creator is never sent a guest message'); assert.equal(day.length, 1, 'and nobody from the other session');
  });

  await t.test('emails: an address that bounced or complained is skipped; a failed send is tried again and arrives once', async () => {
    const s3 = await session(8 * DAY), at = +(await row('SELECT starts_at FROM workshops WHERE id=$1', [s3])).starts_at;
    for (const who of ['bounced@example.test', 'late-bounce@example.test', 'retry@example.test']) assert.equal((await join(who, { workshop_id: String(s3) })).status, 200);
    await tick(new Date(Date.now() + 3000)); await pool.query("INSERT INTO suppressions(channel,to_hmac,reason) VALUES('email',$1,'bounced')", [p.email('bounced@example.test')]);
    const t1 = new Date(at - DAY + MIN), got = []; let down = true;
    for (let i = 0; i < 3; i++) await wf.pass(s, { now: t1 });
    await pool.query("INSERT INTO suppressions(channel,to_hmac,reason) VALUES('email',$1,'bounced')", [p.email('late-bounce@example.test')]); // after the message was queued
    const go = () => platform.outbox.drain(s, { email: { send: async m => { if (down) throw Object.assign(new Error('down'), { retryable: true }); got.push(m); return { ref: 'x' }; } } });
    await go(); assert.equal(got.length, 0); down = false; await go(); assert.equal(got.length, 0, 'it waits before trying again');
    for (let i = 0; i < 3; i++) { await pool.query("UPDATE messages SET send_after=now() WHERE status='queued' AND channel='email'"); await go(); }
    assert.equal(to(got, 'retry@example.test').length, 1); assert.equal(to(got, 'bounced@example.test').length, 0); assert.equal(to(got, 'late-bounce@example.test').length, 0, 'checked again as it is sent');
  });

  await t.test('credit: a guest who came through the link is credited to that creator and link with no name on the page; a direct guest is not', async () => {
    const v = await open(`/c/${slug}?utm_source=newsletter&utm_content=hero`); assert.doesNotMatch(v.html, /Ann|Shared by/);
    assert.equal((await join('credited@example.test', {}, v)).status, 200); assert.equal((await join('direct@example.test')).status, 200);
    const get = e => row('SELECT r.creator_id,r.needs_review,' + links.regLinkSql('r') + ' AS link FROM registrations r WHERE email_hmac=$1', [p.email(e)]);
    const a = await get('credited@example.test'), d = await get('direct@example.test'); assert.equal(String(a.creator_id), String(ann.id)); assert.equal(a.needs_review, false); assert.ok(a.link);
    const k = await row('SELECT utm,counted FROM clicks WHERE creator_id=$1 ORDER BY id DESC LIMIT 1', [ann.id]); assert.equal(k.utm.utm_source, 'newsletter'); assert.equal(k.utm.utm_content, 'hero');
    assert.equal(d.creator_id, null);
  });

  await t.test('emails: someone who signs up as the switch is pressed still gets their confirmation, once', async () => {
    await tick(); await did('emails/off'); assert.equal((await join('racer@example.test')).status, 200); const from = mail.length; await did('emails/on');
    await tick(new Date(Date.now() + 4000)); await tick(new Date(Date.now() + 5000)); assert.equal(to(mail.slice(from), 'racer@example.test').length, 1);
  });

  await t.test('emails: switching off stops them, switching on again starts nobody twice', async () => {
    const runs = () => n('SELECT count(*) n FROM workflow_runs'); const was = await runs(); await did('emails/off'); assert.match(await console_(), /Show-up emails<\/span><span>Off/);
    assert.equal(await n("SELECT count(*) n FROM workshops WHERE journey AND status='scheduled'"), 0); await did('emails/on'); assert.equal(await runs(), was); await did('emails/on'); assert.equal(await runs(), was);
  });

  await t.test('emails: through a real provider set up in the console, on a fake network: nothing connected is refused, connected turns on and sends once, text service drops the note', async () => {
    const { adapters } = require('../backend/engine/messaging/adapters'), was = s.mailSenders, wasFetch = s.fetch, calls = []; await tick(); await did('emails/off'); delete s.mailSenders;
    s.fetch = async (url, o) => { const h = new URL(url).host; if (!/postmarkapp|twilio/.test(h)) return wasFetch(url, o); calls.push({ h, o });
      return new Response(JSON.stringify(h.includes('twilio') ? { sid: 'SM1' } : { MessageID: 'pm-' + calls.length }), { status: 200 }); };
    try {
      assert.equal((await post('emails/on')).status, 409); let html = await console_(); assert.match(html, /Off\. No email service is connected/); assert.match(html, /Not sent\. No text service is connected/); assert.equal((await adapters(s)).email, undefined);
      await platform.integrations.save(s, 'postmark', { server_token: 'fake-token', from_address: 'hello@example.test', from_name: 'Team', transactional_stream: 'outbound', marketing_stream: 'broadcast', webhook_token: 'fake-pass-1234567' });
      assert.equal((await post('emails/on')).status, 409, 'saved but not switched on is not connected');
      await platform.integrations.toggle(s, 'postmark', true); await did('emails/on'); html = await console_(); assert.match(html, /Show-up emails<\/span><span>On/);
      const guest = 'real@example.test'; assert.equal((await join(guest)).status, 200); const go = async at => { for (let i = 0; i < 4; i++) { await jobs.pass?.(s).catch(() => {}); await wf.pass(s, { now: at }); } await platform.outbox.drain(s, await adapters(s), at); };
      await go(new Date(Date.now() + 8000)); await go(new Date(Date.now() + 9000));
      const sent = calls.filter(c => c.h === 'api.postmarkapp.com' && JSON.parse(c.o.body).To === guest); assert.equal(sent.length, 1, 'one confirmation, to the guest'); const b = JSON.parse(sent[0].o.body); assert.equal(b.Subject, 'You are in'); assert.equal(b.From, 'Team <hello@example.test>');
      assert.match(await console_(), /Not sent\. No text service is connected/); await platform.integrations.save(s, 'sms', { account_sid: 'AC' + '0'.repeat(32), auth_token: 'fake-auth', from_number: '+61400000000' }); await platform.integrations.toggle(s, 'sms', true);
      assert.doesNotMatch(await console_(), /No text service is connected/);
    } finally { s.mailSenders = was; s.fetch = wasFetch; await platform.integrations.toggle(s, 'postmark', false).catch(() => {}); await platform.integrations.toggle(s, 'sms', false).catch(() => {}); }
  });

  await t.test('forgetting a guest wipes their answers too', async () => {
    const r = await row('SELECT id,contact_id FROM registrations WHERE email_hmac=$1', [p.email('early@example.test')]); await platform.contacts.forget(s, r.contact_id);
    assert.equal((await row('SELECT custom_fields_enc x FROM registrations WHERE id=$1', [r.id])).x, null); assert.equal((await row('SELECT custom_fields_enc x FROM contacts WHERE id=$1', [r.contact_id])).x, null);
  });
});
