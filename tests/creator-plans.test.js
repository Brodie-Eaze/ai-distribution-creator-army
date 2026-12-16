const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto'), fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const { Pool } = require('pg');
const { createServer } = require('../backend/server');
const { Store } = require('../backend/lib/store');
const { cleanApplication } = require('../backend/lib/input');
const team = require('../backend/lib/team');
const plans = require('../backend/lib/plans');
const uploads = require('../backend/lib/uploads');
const push = require('../backend/lib/push');
const preview = require('../apps/creator-portal/backend/creator-preview');
const creatorSession = require('./creator-session');

// Plan, upload, approve or decline, post. Synthetic creators and tiny files; no email or push leaves the machine.
const clip = (seed, brand = 'isom') => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftyp' + brand, 'latin1'), Buffer.from(String(seed).padEnd(64, '.'))]);

test('creator plans: the whole loop', { skip: process.env.TEST_DATABASE_URL ? false : 'Set TEST_DATABASE_URL' }, async t => {
  const schema = 'plans_' + crypto.randomBytes(6).toString('hex'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plans-'));
  const control = new Pool({ connectionString: process.env.TEST_DATABASE_URL }); await control.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), ADMIN_PASSWORD: 'test-password', PUBLIC_URL: 'http://localhost', UPLOADS_DIR: dir };
  const server = await createServer({ pool, env, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); await server.system.initial;
  t.after(async () => { await new Promise(r => server.close(r)); await pool.end(); await control.query(`DROP SCHEMA ${schema} CASCADE`); await control.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  const system = server.system, port = server.address().port, base = `http://127.0.0.1:${port}`, store = new Store(pool, system.privacy);
  const one = async (sql, v) => (await pool.query(sql, v)).rows[0], n = async (sql, v) => Number((await one(sql, v)).n);
  const signed = cookie => decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1));
  const get = async (route, who, headers = {}) => { const r = await fetch(base + route, { redirect: 'manual', headers: { ...(who ? { Cookie: who.cookie } : {}), ...headers } }); return { status: r.status, headers: r.headers, html: await r.text() }; };
  const post = async (route, who, body = {}) => { const r = await fetch(base + route, { method: 'POST', redirect: 'manual', headers: { Cookie: who.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ csrf: who.key, ...body }) }); return { status: r.status, html: await r.text(), to: r.headers.get('location') }; };
  const upload = async (id, who, file, caption = 'My caption', key = who?.key) => {
    const f = new FormData(); if (key) f.set('csrf', key); f.set('caption', caption); if (file) f.set('media', new Blob([file]), 'clip.mp4');
    const r = await fetch(`${base}/hub/plan/${id}/draft`, { method: 'POST', redirect: 'manual', headers: { Accept: 'application/json', ...(who ? { Cookie: who.cookie } : {}) }, body: f });
    return { status: r.status, text: await r.text() };
  };
  const make = async name => {
    const r = await store.approve((await store.apply(cleanApplication({ first_name: name, last_name: 'Creator', email: `${name}@example.test`, phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: 'https://instagram.com/x', audience: '1k to 10k' }] }), 'test-ip')).id);
    await pool.query('UPDATE creators SET agreement_accepted_at=now(),quiz_passed_at=now() WHERE id=$1', [r.creator.id]);
    const cookie = await creatorSession(pool, env, r.dashboard); return { id: r.creator.id, cookie, key: system.privacy.csrf(signed(cookie)) };
  };
  const a = await make('alpha'), b = await make('bravo');
  const staff = async (email, role) => { const id = (await one("INSERT INTO staff(email_enc,email_hmac,role,perms,status) SELECT $1,$2,$3,$4,'active' RETURNING id", [system.privacy.encrypt(email, 'staff.email'), system.privacy.email(email), 'custom', JSON.stringify(role)])).id; const s = team.sessionCookie(system, id); return { cookie: 'ca_staff=' + encodeURIComponent(s), key: system.privacy.csrf(s) }; };
  const areas = (...on) => ({ areas: Object.fromEntries(team.AREAS.map(([k]) => [k, { v: on.includes(k), e: on.includes(k) }])), rec: false });
  const login = await fetch(base + '/admin'), lc = login.headers.getSetCookie()[0].split(';')[0];
  const inR = await fetch(base + '/admin/login', { method: 'POST', redirect: 'manual', headers: { Cookie: lc, 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-password', csrf: system.privacy.csrf(signed(lc)) }) });
  const ac = inR.headers.getSetCookie().find(c => c.startsWith('ca_admin=')).split(';')[0], owner = { cookie: ac, key: system.privacy.csrf(signed(ac)) };
  const add = async (who, body = {}) => { const r = await post(`/admin/creators/${who.id}/plan/add`, owner, { title: 'First reel', brief: 'Say hello <b>to camera</b>', platform: 'tiktok', due: '2027-01-15', ...body }); assert.equal(r.status, 303, r.html); return String((await one('SELECT max(id) id FROM plan_items')).id); };
  const draftOf = async id => one('SELECT * FROM plan_drafts WHERE plan_item_id=$1 ORDER BY version DESC LIMIT 1', [id]);
  const files = () => fs.existsSync(path.join(dir, 'drafts')) ? fs.readdirSync(path.join(dir, 'drafts')) : [];
  let id, first;

  await t.test('the team adds and sends; the creator sees sent items only and is told once', async () => {
    for (const bad of [{ title: '' }, { brief: '' }, { platform: 'linkedin' }, { due: '2027-02-31' }, { kit: '999999' }]) assert.equal((await post(`/admin/creators/${a.id}/plan/add`, owner, { title: 'T', brief: 'B', platform: 'tiktok', ...bad })).status, 400, JSON.stringify(bad));
    id = await add(a);
    assert.doesNotMatch((await get('/hub/plan', a)).html, /First reel/); assert.equal((await get('/hub/plan/' + id, a)).status, 404);
    assert.equal((await upload(id, a, clip(1))).status, 404, 'an unsent item takes no draft');
    assert.match((await get(`/admin/creators/${a.id}?tab=plan`, owner)).html, /Not sent[\s\S]*Edit/);
    const [x, y] = await Promise.all([post(`/admin/creators/${a.id}/plan/send`, owner), post(`/admin/creators/${a.id}/plan/send`, owner)]);
    assert.deepEqual([x.status, y.status].sort(), [303, 409], 'two clicks send once');
    const page = (await get('/hub/plan/' + id, a)).html;
    assert.match(page, /To make · TikTok · Due 15 Jan/); assert.match(page, /&lt;b&gt;to camera/); assert.match((await get('/hub', a)).html, /Make this next[\s\S]*First reel/);
    assert.equal(await n("SELECT count(*)::int n FROM messages WHERE idempotency_key LIKE 'creator.plan_ready:%' AND creator_id=$1", [a.id]), 1);
    assert.equal(await n("SELECT count(*)::int n FROM admin_audit WHERE action='creators/#/plan/add'"), 6, 'refused tries are logged too');
  });

  await t.test('one creator cannot see, send to or finish another creator\'s item', async () => {
    assert.equal((await get('/hub/plan/' + id, b)).status, 404); assert.doesNotMatch((await get('/hub/plan', b)).html, /First reel/);
    assert.equal((await upload(id, b, clip(1))).status, 404); assert.equal((await post(`/hub/plan/${id}/posted`, b, { url: 'https://www.tiktok.com/@x/video/7000000000000000001' })).status, 404);
    assert.equal((await post(`/admin/creators/${b.id}/plan/${id}/save`, owner, { title: 'X', brief: 'Y', platform: 'x' })).status, 404, 'the creator in the address must match');
    assert.deepEqual(files(), []);
  });

  await t.test('refused uploads: signed out, wrong type, too big, no caption, no form key, preview, setup not done', async () => {
    assert.equal((await upload(id, null, clip(1))).status, 401);
    const forged = { cookie: a.cookie.slice(0, -4) + 'AAAA', key: a.key }; assert.equal((await upload(id, forged, clip(1))).status, 401);
    for (const [file, why] of [[Buffer.from('%PDF-1.7 not a video'), 'pdf'], [clip(1, 'heic'), 'heic'], [Buffer.from('<svg onload=alert(1)>'), 'svg']]) { const r = await upload(id, a, file); assert.equal(r.status, 400, why); assert.match(JSON.parse(r.text).error, /MP4 or MOV/); }
    assert.equal((await upload(id, a, clip(1), '')).status, 400); assert.equal((await upload(id, a, null)).status, 400); assert.equal((await upload(id, a, clip(1), 'x', 'f'.repeat(64))).status, 403);
    // Refused on the stated size alone: the answer comes back with none of the body sent.
    const big = await new Promise((ok, no) => { const q = http.request({ port, host: '127.0.0.1', method: 'POST', path: `/hub/plan/${id}/draft`, headers: { Cookie: a.cookie, 'Content-Type': 'multipart/form-data; boundary=x', 'Content-Length': uploads.MEDIA_MAX + 300000 } }, r => { ok(r.statusCode); q.destroy(); }); q.on('error', no); q.flushHeaders(); });
    assert.equal(big, 413); await assert.rejects(uploads.saveMedia(env, Buffer.alloc(uploads.MEDIA_MAX + 1), 'drafts'), { status: 413 });
    const pv = { cookie: 'ca_preview=' + encodeURIComponent(preview.mint(a.id, env.HMAC_KEY)), key: a.key }; assert.equal((await upload(id, { ...pv, cookie: pv.cookie + '; ' + a.cookie }, clip(1))).status, 403);
    assert.equal((await get('/hub/plan/' + id, pv)).status, 200, 'preview can look');
    await pool.query('UPDATE creators SET quiz_passed_at=NULL WHERE id=$1', [a.id]);
    assert.equal((await upload(id, a, clip(1))).status, 409); assert.match((await get('/hub/plan/' + id, a)).html, /Finish setup to send a draft/);
    await pool.query('UPDATE creators SET quiz_passed_at=now() WHERE id=$1', [a.id]);
    assert.equal(await n('SELECT count(*)::int n FROM plan_drafts'), 0); assert.deepEqual(files(), [], 'nothing refused is kept');
  });

  await t.test('a draft goes in once, waits on Tasks, and cannot be posted yet', async () => {
    const both = await Promise.all([upload(id, a, clip('one')), upload(id, a, clip('two'))]);
    assert.deepEqual(both.map(r => r.status).sort(), [303, 409], 'one waiting draft per item');
    first = await draftOf(id); assert.equal(first.version, 1); assert.equal(first.media_kind, 'video'); assert.deepEqual(files(), [first.file], 'the refused file is removed');
    assert.match((await get('/admin/tasks', owner)).html, new RegExp(`Decide[\\s\\S]*sent a draft: First reel[\\s\\S]*/admin/drafts/${first.id}`));
    assert.match((await get('/admin/drafts', owner)).html, /First reel/);
    assert.equal((await post(`/hub/plan/${id}/posted`, a, { url: 'https://www.tiktok.com/@x/video/7000000000000000001' })).status, 409);
    assert.match((await get('/hub/plan/' + id, a)).html, /In review/);
  });

  await t.test('draft files open only for the creator and staff with Content', async () => {
    const f = '/drafts/' + first.file, content = await staff('content@example.test', areas('home', 'content')), people = await staff('people@example.test', areas('home', 'creators', 'tasks'));
    const seen = await get(f, a, { Range: 'bytes=0-9' }); assert.equal(seen.status, 206); assert.equal(seen.headers.get('content-type'), 'video/mp4'); assert.equal(seen.headers.get('cache-control'), 'private, no-store');
    for (const who of [owner, content]) assert.equal((await get(f, who)).status, 200);
    for (const who of [b, people, null]) assert.equal((await get(f, who)).status, 404);
    assert.equal((await get('/media/' + first.file, a)).status, 404, 'not in the public folder');
    assert.equal((await get('/admin/drafts/' + first.id, people)).status, 403); assert.equal((await post(`/admin/drafts/${first.id}/approve`, people)).status, 403);
    assert.equal((await post(`/admin/creators/${a.id}/plan/add`, content, { title: 'T', brief: 'B', platform: 'x' })).status, 403);
    assert.doesNotMatch((await get('/admin/tasks', people)).html, /href="\/admin\/drafts/, 'no link they cannot open');
    assert.match((await get('/admin/drafts/' + first.id, content)).html, /<video[^>]+src="\/drafts\/[\s\S]*Approve[\s\S]*Decline/);
    assert.match((await get('/admin/drafts/' + first.id, owner)).headers.get('content-security-policy'), /media-src 'self'/);
    assert.equal((await post(`/admin/drafts/${first.id}/approve`, { cookie: owner.cookie, key: 'bad' })).status, 403);
  });

  await t.test('a decline needs a reason, the creator sees it and sends version 2', async () => {
    assert.equal((await post(`/admin/drafts/${first.id}/decline`, owner, { reason: '  ' })).status, 400); assert.equal((await draftOf(id)).status, 'pending');
    assert.equal((await post(`/admin/drafts/${first.id}/decline`, owner, { reason: 'Show the {{link}} on screen' })).status, 303);
    const page = (await get('/hub/plan/' + id, a)).html; assert.match(page, /What needs to change[\s\S]*Show the \{\{link\}\} on screen[\s\S]*Send new version/);
    assert.match((await get('/hub', a)).html, /Send a new version/);
    assert.equal((await upload(id, a, clip('three'), 'Second go')).status, 303);
    const second = await draftOf(id); assert.equal(second.version, 2);
    assert.equal((await get('/drafts/' + first.file, owner)).status, 200, 'the old version stays'); assert.match((await get('/admin/drafts/' + second.id, owner)).html, /Version 2[\s\S]*Other versions[\s\S]*Version 1/);
  });

  await t.test('two people deciding at once: one decision, one email, one push', async () => {
    const d = await draftOf(id), r = await Promise.all([post(`/admin/drafts/${d.id}/approve`, owner), post(`/admin/drafts/${d.id}/decline`, owner, { reason: 'No' })]);
    assert.deepEqual(r.map(x => x.status).sort(), [303, 409]);
    const now = await draftOf(id); assert.equal(now.reviewed_by, 'owner');
    assert.equal(await n('SELECT count(*)::int n FROM messages WHERE idempotency_key = ANY($1)', [[`creator.draft_approved:${d.id}`, `creator.draft_declined:${d.id}`]]), 1);
    assert.equal(await n("SELECT count(*)::int n FROM jobs WHERE kind='push_creator' AND key = ANY($1)", [[`draft.approved:${d.id}`, `draft.declined:${d.id}`]]), 1);
    await pool.query("UPDATE plan_drafts SET status='approved',decline_reason=NULL WHERE id=$1", [d.id]); // whichever won, the rest of the loop is the approved path
  });

  await t.test('approved: caption with #ad, the tracked link, a live link is required and used once', async () => {
    const page = (await get('/hub/plan/' + id, a)).html;
    assert.match(page, /data-copy="#ad Second go\n\nhttp:\/\/localhost\/c\/[a-z0-9-]+\?utm_source=tiktok[^"]*utm_content=p\d+"/); assert.match((await get('/hub', a)).html, /Ready to post/);
    assert.doesNotMatch(page.split('<main')[1].split('</main>')[0], /\d%|commission/i);
    assert.equal((await upload(id, a, clip('four'))).status, 409); assert.equal((await post(`/admin/creators/${a.id}/plan/${id}/save`, owner, { title: 'X', brief: 'Y', platform: 'x' })).status, 409);
    for (const url of ['', 'https://vm.tiktok.com/abc', 'https://www.instagram.com/reel/ABCDEFG/', 'javascript:alert(1)']) { const r = await post(`/hub/plan/${id}/posted`, a, { url }); assert.equal(r.status, 400, url); assert.match(r.html, new RegExp(`href="/hub/plan/${id}"`), 'the error leads back to the piece'); }
    const url = 'https://www.tiktok.com/@alpha/video/7000000000000000001';
    assert.equal((await post(`/hub/plan/${id}/posted`, a, { url })).status, 303); assert.equal((await post(`/hub/plan/${id}/posted`, a, { url })).status, 409);
    assert.match((await get('/hub/plan/' + id, a)).html, /Posted[\s\S]*Open post/); assert.match((await get(`/admin/creators/${a.id}?tab=plan`, owner)).html, /Posted[\s\S]*Open post/);
    assert.equal(await n('SELECT count(*)::int n FROM creator_posts WHERE creator_id=$1', [a.id]), 1);
    assert.equal((await post(`/admin/creators/${a.id}/plan/${id}/remove`, owner)).status, 409);
    const other = await add(b, { title: 'Bravo reel' }); await post(`/admin/creators/${b.id}/plan/send`, owner);
    assert.equal((await upload(other, b, clip('three'))).status, 303, 'the same file from another creator is fine'); await plans.review(system, (await draftOf(other)).id, 'approved', '', 'owner');
    assert.equal((await post(`/hub/plan/${other}/posted`, b, { url })).status, 409, 'one post finishes one item'); assert.equal((await one('SELECT posted_at FROM plan_items WHERE id=$1', [other])).posted_at, null);
  });

  await t.test('a removed item leaves the portal, the queue and Tasks, and its draft cannot be decided', async () => {
    const x = await add(b, { title: 'Dropped piece' }); await post(`/admin/creators/${b.id}/plan/send`, owner); assert.equal((await upload(x, b, clip('five'))).status, 303);
    assert.equal((await post(`/admin/creators/${b.id}/plan/${x}/remove`, owner)).status, 303);
    assert.equal((await get('/hub/plan/' + x, b)).status, 404); for (const r of ['/admin/drafts', '/admin/tasks']) assert.doesNotMatch((await get(r, owner)).html, /Dropped piece/, r);
    assert.equal((await post(`/admin/drafts/${(await draftOf(x)).id}/approve`, owner)).status, 404);
  });

  await t.test('a draft file goes 90 days after the piece is finished with, and the record stays', async () => {
    const d = await draftOf(id), x = await add(b, { title: 'Old piece' }); await post(`/admin/creators/${b.id}/plan/send`, owner); assert.equal((await upload(x, b, clip('six'))).status, 303);
    const w = await draftOf(x), age = (days, waiting = days) => Promise.all([pool.query(`UPDATE plan_drafts SET reviewed_at=now()-interval '200 days' WHERE id=$1`, [d.id]), pool.query(`UPDATE plan_items SET posted_at=now()-make_interval(days=>$2) WHERE id=$1`, [id, days]), pool.query(`UPDATE plan_drafts SET created_at=now()-make_interval(days=>$2) WHERE id=$1`, [w.id, waiting])]);
    // Clip three was also sent by bravo and approved today, so the shared file has to wait for that one.
    await age(91); await system.expireDrafts(); assert.ok(files().includes(d.file), 'another draft still needs it');
    await pool.query("UPDATE plan_drafts SET reviewed_at=now()-interval '200 days' WHERE file=$1", [d.file]);
    await age(89, 200); await system.expireDrafts(); assert.ok(files().includes(d.file), '89 days after posting it is still there');
    await age(91, 200); await system.expireDrafts(); assert.ok(!files().includes(d.file)); assert.ok(files().includes(w.file), 'a waiting draft keeps its file');
    const now = await draftOf(id); assert.equal(now.file, null); assert.equal(now.caption, 'Second go'); assert.equal(now.status, 'approved');
    assert.equal((await get('/drafts/' + d.file, owner)).status, 404);
    const seen = (await get('/admin/drafts/' + d.id, owner)).html; assert.match(seen, /This video was deleted after 90 days/); assert.doesNotMatch(seen, /<video|\/drafts\/null/);
    const mine = await get('/hub/plan/' + id, a); assert.equal(mine.status, 200); assert.doesNotMatch(mine.html, /<video|\/drafts\/null/);
    await system.expireDrafts();
  });

  await t.test('erasing a creator deletes their drafts and only the files nobody else uses', async () => {
    // One file belongs to alpha alone, the other is also on a bravo draft.
    assert.equal((await upload(await add(a, { title: 'Last' }).then(async i => { await post(`/admin/creators/${a.id}/plan/send`, owner); return i; }), a, clip('only alpha'))).status, 303);
    await pool.query("UPDATE plan_drafts SET file=$1 WHERE id=(SELECT max(id) FROM plan_drafts WHERE creator_id=$2)", [first.file, b.id]);
    const mine = (await pool.query('SELECT file FROM plan_drafts WHERE file IS NOT NULL AND creator_id=$1', [a.id])).rows.map(r => r.file), shared = (await pool.query('SELECT file FROM plan_drafts WHERE creator_id=$1', [b.id])).rows.map(r => r.file);
    assert.ok(mine.some(f => shared.includes(f)) && mine.some(f => !shared.includes(f)), 'both cases are covered');
    await pool.query('INSERT INTO deletion_requests(creator_id) VALUES($1)', [a.id]);
    assert.equal((await post(`/admin/creators/${a.id}/erase`, owner, { confirm: 'on' })).status, 303);
    assert.equal(await n('SELECT count(*)::int n FROM plan_drafts WHERE creator_id=$1', [a.id]), 0);
    for (const f of mine) assert.equal(files().includes(f), shared.includes(f), f);
    assert.doesNotMatch(JSON.stringify((await pool.query('SELECT * FROM plan_items WHERE creator_id=$1', [a.id])).rows), /alpha|First reel|7000000000000000001/);
  });

  await t.test('the push says what happened and nothing private', async () => {
    const sent = [], handler = push.creatorHandler({ fetch: async (u, o) => { sent.push(...JSON.parse(o.body)); return { ok: true, status: 200, json: async () => ({ data: [] }) }; } });
    const fake = { ...system, env: {}, privacy: { decrypt: () => 'token' }, pool: { query: async sql => ({ rows: /FROM mobile_devices/.test(sql) ? [{ id: 1, token_enc: 'x' }] : [] }) } };
    for (const type of ['plan.ready', 'draft.approved', 'draft.declined']) await handler({ key: type, data: { creator_id: 1, type } }, fake);
    assert.deepEqual(sent.map(m => m.title), ['Your plan is ready', 'Draft approved', 'Your draft needs a change']);
  });
});
