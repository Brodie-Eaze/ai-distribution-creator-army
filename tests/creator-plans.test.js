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
const { tokenHash } = require('../backend/lib/security');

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
  const upload = async (id, who, file, caption = 'My caption', key = who?.key, extra = {}) => {
    const f = new FormData(); for (const [k, v] of Object.entries(extra)) f.set(k, v); if (key) f.set('csrf', key); f.set('caption', caption); if (file) f.set('media', new Blob([file]), 'clip.mp4');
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
    // Setup finished: the finish screen opens the first piece. With nothing on the plan it opens Home.
    await pool.query("UPDATE creators SET onboarding_completed_at=now(),payout_details_enc='x',tax_details_at=now(),checklist='{\"link_copied\":true}' WHERE id=ANY($1)", [[a.id, b.id]]);
    await pool.query("INSERT INTO agreement_versions(version,body,body_sha256,material,effective_at,published_by) VALUES('2026-01-01','B',$1,true,now(),'owner')", ['a'.repeat(64)]);
    await pool.query("INSERT INTO agreement_acceptances(creator_id,version,body_sha256,typed_name_enc,ip_hmac,surface) SELECT unnest($1::bigint[]),'2026-01-01',$2,'x','x','portal'", [[a.id, b.id], 'a'.repeat(64)]);
    const done = (await get('/hub/start', a)).html, none = (await get('/hub/start', b)).html;
    assert.match(done, new RegExp(`all set[\\s\\S]*href="/hub/plan/${id}">Start your first piece`)); assert.match(none, /all set[\s\S]*Go to Home/); assert.doesNotMatch(none, /Start your first piece/);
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

  await t.test('asking for changes: one per line, the creator ticks each and sends version 2 with a note', async () => {
    assert.equal((await post(`/admin/drafts/${first.id}/changes`, owner, { reason: '  ' })).status, 400); assert.equal((await draftOf(id)).status, 'pending');
    assert.equal((await post(`/admin/drafts/${first.id}/changes`, owner, { reason: 'Show the {{link}} on screen\n\n<i>Cut</i> the intro' })).status, 303);
    const page = (await get('/hub/plan/' + id, a)).html; assert.match(page, /Changes needed · TikTok[\s\S]*name="fixed_0" required[\s\S]*Show the \{\{link\}\} on screen[\s\S]*name="fixed_1" required[\s\S]*&lt;i&gt;Cut[\s\S]*Send new version/); assert.doesNotMatch(page, /fixed_2/);
    assert.match((await get('/hub', a)).html, /Make these changes/); assert.ok(page.indexOf('What to change') < page.indexOf('<h2>Brief'), 'the changes come before the brief');
    // Sent straight to the server, past the browser's own required ticks: refused, and nothing stored moves.
    const stored = async () => JSON.stringify([(await pool.query('SELECT * FROM plan_drafts WHERE plan_item_id=$1 ORDER BY id', [id])).rows, (await pool.query('SELECT * FROM plan_items WHERE id=$1', [id])).rows, await n('SELECT count(*)::int n FROM messages'), await n('SELECT count(*)::int n FROM jobs'), files()]), was = await stored();
    const r = await upload(id, a, clip('three'), 'Second go', a.key, { fixed_0: 'on' }); assert.equal(r.status, 400, r.text); assert.match(r.text, /Tick each change/);
    // Straight to the rule, so the ten uploads an hour are left for the rest of the loop.
    const cr = await one('SELECT * FROM creators WHERE id=$1', [a.id]), file = { url: '/drafts/' + 'c'.repeat(40) + '.mp4', kind: 'video' };
    for (const f of [{}, { fixed_1: 'on' }, { fixed_0: 'on', fixed_1: 'off' }, { fixed_0: 'on', fixed_2: 'on' }, { fixed_0: 'on', fixed_1: 'on', note: 'n'.repeat(1001) }]) await assert.rejects(plans.submit(pool, cr, id, { caption: 'c', ...f }, file), { status: 400 });
    // A name we did not make is refused before anything is written down, even with every box ticked.
    const notes = () => n('SELECT count(*)::int n FROM draft_cleanup'), had = await notes();
    for (const bad of ['x', '', '../keep.mp4', '../portfolio/' + 'c'.repeat(40) + '.mp4', 'c'.repeat(40) + '.exe', 'C'.repeat(40) + '.mp4', 'c'.repeat(40) + '.mp4/..']) await assert.rejects(plans.submit(pool, cr, id, { caption: 'c', fixed_0: 'on', fixed_1: 'on' }, { url: '/drafts/' + bad, kind: 'video' }), { status: 400 }, bad);
    assert.equal(await notes(), had);
    assert.deepEqual(files(), [first.file], 'a refused version leaves no file'); assert.equal(await stored(), was); assert.equal((await draftOf(id)).status, 'changes');
    assert.equal((await upload(id, a, clip('three'), 'Second go', a.key, { fixed_0: 'on', fixed_1: 'on', note: 'Intro is <2s now' })).status, 303);
    const second = await draftOf(id); assert.deepEqual([second.version, second.status, second.note, second.caption, second.closed], [2, 'pending', 'Intro is <2s now', 'Second go', false]);
    const v1 = await one('SELECT * FROM plan_drafts WHERE id=$1', [first.id]); assert.deepEqual([v1.status, v1.decline_reason, v1.reviewed_by], ['changes', 'Show the {{link}} on screen\n\n<i>Cut</i> the intro', 'owner'], 'the first decision stays as made');
    assert.equal((await get('/drafts/' + first.file, owner)).status, 200, 'the old version stays'); assert.match((await get('/admin/drafts/' + second.id, owner)).html, /Version 2[\s\S]*Intro is &lt;2s now[\s\S]*Other versions[\s\S]*Version 1[\s\S]*Changes asked for[\s\S]*Cut/);
    assert.match((await one("SELECT idempotency_key k FROM messages WHERE idempotency_key LIKE 'creator.draft_%' ORDER BY id DESC LIMIT 1")).k, /^creator\.draft_declined:/);
  });

  await t.test('a decline is final: reason shown, no more versions, no edits, told once, off Home', async () => {
    const x = await add(b, { title: 'Closed piece' }); await post(`/admin/creators/${b.id}/plan/send`, owner); assert.equal((await upload(x, b, clip('closed'))).status, 303);
    const d = await draftOf(x); assert.equal((await post(`/admin/drafts/${d.id}/decline`, owner, { reason: '' })).status, 400);
    assert.equal((await post(`/admin/drafts/${d.id}/decline`, owner, { reason: 'We dropped this product' })).status, 303);
    const page = (await get('/hub/plan/' + x, b)).html; assert.match(page, /Why it was declined[\s\S]*We dropped this product/); assert.doesNotMatch(page, /data-draft|Send new version/);
    assert.equal((await upload(x, b, clip('again'))).status, 409); assert.equal((await post(`/admin/drafts/${d.id}/changes`, owner, { reason: 'x' })).status, 409);
    assert.equal((await post(`/admin/creators/${b.id}/plan/${x}/save`, owner, { title: 'X', brief: 'Y', platform: 'x' })).status, 409); const off = (await get('/hub', b)).html; assert.doesNotMatch(/<main[^>]*>([\s\S]*?)<\/main>/.exec(off)[1], /Closed piece/); assert.match(off, new RegExp(`class="v-fe" href="/hub/plan/${x}"[^]*?Closed piece was declined`), 'the bell says so and opens it');
    assert.equal(await n('SELECT count(*)::int n FROM messages WHERE idempotency_key=ANY($1)', [[`creator.draft_closed:${d.id}`, `creator.draft_declined:${d.id}`]]), 1);
    assert.equal((await post(`/admin/creators/${b.id}/plan/${x}/remove`, owner)).status, 303);
  });

  await t.test('Drafts by status: each piece once, under its latest draft, for staff with Content only', async () => {
    const mk = async (title, how) => { const x = await add(b, { title }); await post(`/admin/creators/${b.id}/plan/send`, owner); const cr = await one('SELECT * FROM creators WHERE id=$1', [b.id]); const d = await plans.submit(pool, cr, x, { caption: 'c' }, await uploads.saveMedia(env, clip(title), 'drafts')); if (how) await plans.review(system, d, how, 'Why', 'sam'); return x; };
    const ids = [await mk('Tab changes', 'changes'), await mk('Tab approved', 'approved'), await mk('Tab declined', 'declined'), await mk('Tab waiting')];
    const at = async v => (await get('/admin/drafts' + (v ? '?v=' + v : ''), owner)).html;
    for (const [v, mine] of [['', 'waiting'], ['changes', 'changes'], ['approved', 'approved'], ['declined', 'declined'], ['nope', 'waiting'], ['constructor', 'waiting']]) { const html = await at(v); for (const x of ['waiting', 'changes', 'approved', 'declined']) assert.equal(html.includes('Tab ' + x), x === mine, `${v} / ${x}`); }
    assert.doesNotMatch(await at('changes'), /First reel/, 'version 2 is waiting, so version 1 is not listed');
    const people = await staff('tabs@example.test', areas('home', 'creators')); assert.equal((await get('/admin/drafts?v=approved', people)).status, 403); assert.notEqual((await get('/admin/drafts?v=approved', a)).status, 200, 'a creator cannot open it');
    for (const x of ids) await post(`/admin/creators/${b.id}/plan/${x}/remove`, owner); assert.doesNotMatch(await at('approved'), /Tab approved/);
  });

  await t.test('a draft waiting over five days is marked overdue and never approves itself', async () => {
    const d = await draftOf(id), age = days => pool.query('UPDATE plan_drafts SET created_at=now()-make_interval(days=>$2) WHERE id=$1', [d.id, days]);
    await age(4); assert.doesNotMatch((await get('/admin/drafts', owner)).html, /Overdue/);
    await age(6); for (const r of ['/admin/drafts', '/admin/tasks']) assert.match((await get(r, owner)).html, /Overdue/, r);
    await system.expireDrafts(); assert.equal((await draftOf(id)).status, 'pending');
  });

  await t.test('two people deciding at once: one decision, one email, one push', async () => {
    const d = await draftOf(id), r = await Promise.all([post(`/admin/drafts/${d.id}/approve`, owner), post(`/admin/drafts/${d.id}/decline`, owner, { reason: 'No' })]);
    assert.deepEqual(r.map(x => x.status).sort(), [303, 409]);
    const now = await draftOf(id); assert.equal(now.reviewed_by, 'owner');
    assert.equal(await n('SELECT count(*)::int n FROM messages WHERE idempotency_key = ANY($1)', [[`creator.draft_approved:${d.id}`, `creator.draft_closed:${d.id}`]]), 1);
    assert.equal(await n("SELECT count(*)::int n FROM jobs WHERE kind='push_creator' AND key = ANY($1)", [[`draft.approved:${d.id}`, `draft.closed:${d.id}`]]), 1);
    await pool.query("UPDATE plan_drafts SET status='approved',decline_reason=NULL,closed=false WHERE id=$1", [d.id]); // whichever won, the rest of the loop is the approved path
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

  // ---- Several files in one draft: each goes up on its own, then one press sends them in order.
  const png = seed => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(String(seed).padEnd(40, '.'))]);
  const jpg = seed => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(String(seed).padEnd(40, '.'))]);
  const webp = seed => Buffer.concat([Buffer.from('RIFF....WEBP', 'latin1'), Buffer.from(String(seed).padEnd(40, '.'))]);
  const put = async (who, file, key = who?.key) => { const f = new FormData(); if (key) f.set('csrf', key); f.set('media', new Blob([file]), 'x'); const r = await fetch(base + '/hub/media', { method: 'POST', redirect: 'manual', headers: { Accept: 'application/json', ...(who ? { Cookie: who.cookie } : {}) }, body: f }); const text = await r.text(); return { status: r.status, retry: r.headers.get('retry-after'), text, name: r.status === 200 ? JSON.parse(text).name : '', kind: r.status === 200 ? JSON.parse(text).kind : '' }; };
  const sendAll = async (who, body) => { const r = await fetch(base + '/hub/send', { method: 'POST', redirect: 'manual', headers: { Accept: 'application/json', Cookie: who.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ csrf: who.key, caption: 'Four slides', ...body }) }); const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { /* a page */ } return { status: r.status, error: j.error, files: j.files, id: j.id }; };
  const heldBy = who => n('SELECT count(*) AS n FROM draft_cleanup WHERE creator_id=$1 AND held_until>now()', [who.id]);
  let deck, deckId;

  await t.test('several files: every type goes up on its own and stays private to its creator until it is sent', async () => {
    const c = await make('carol'), d = await make('dave'); deck = { c, d };
    const up = []; for (const f of [png('one'), clip('two', 'qt  '), jpg('three'), webp('four'), clip('five', 'mp42')]) up.push(await put(c, f));
    assert.deepEqual(up.map(x => [x.status, x.kind, x.name.split('.')[1]]), [[200, 'image', 'png'], [200, 'video', 'mov'], [200, 'image', 'jpg'], [200, 'image', 'webp'], [200, 'video', 'mp4']]);
    deck.names = up.map(x => x.name);
    for (const f of deck.names) {
      assert.equal((await get('/drafts/' + f, c)).status, 200, 'its creator');
      assert.equal((await get('/drafts/' + f, owner)).status, 404, 'the team sees nothing until it is sent');
      assert.equal((await get('/drafts/' + f, d)).status, 404, 'another creator'); assert.equal((await get('/drafts/' + f)).status, 404, 'signed out');
    }
    assert.equal(await heldBy(c), 5);
    assert.equal((await put(null, png('x'), 'k')).status, 401); assert.equal((await put(c, png('x'), 'wrong')).status, 403); assert.equal((await put(c, Buffer.from('GIF89a' + '.'.repeat(40)))).status, 400);
    assert.match((await put(c, clip('photo', 'heic'))).text, /Upload an MP4 or MOV video, or a PNG, JPEG or WebP image/);
    await pool.query('UPDATE creators SET quiz_passed_at=NULL WHERE id=$1', [d.id]); assert.equal((await put(d, png('x'))).status, 409, 'setup not finished'); await pool.query('UPDATE creators SET quiz_passed_at=now() WHERE id=$1', [d.id]);
    assert.equal(await heldBy(c), 5, 'a refused file is not kept');
  });

  await t.test('several files: what is refused, and nothing is half sent', async () => {
    const { c, d, names } = deck; deckId = await add(c, { title: 'Who does what', platform: 'instagram' }); assert.equal((await post(`/admin/creators/${c.id}/plan/send`, owner)).status, 303);
    const none = async (want, body, who = c) => { const r = await sendAll(who, { item: deckId, media: names, ...body }); assert.equal(r.status, want, JSON.stringify(r)); return r; };
    await none(400, { media: [] }); await none(400, { media: [names[0], names[0]] }); await none(400, { media: ['../../x.png'] }); await none(400, { caption: ' ' }); await none(400, { caption: 'x'.repeat(2201) }); await none(400, { note: 'x'.repeat(1001) });
    assert.match((await none(400, { media: Array.from({ length: 11 }, (_, i) => String(i).repeat(40).slice(0, 40).replace(/[^a-f0-9]/g, 'a') + '.png') })).error, /up to 10 files/);
    const ghost = 'f'.repeat(40) + '.png'; assert.deepEqual((await none(410, { media: [...names, ghost] })).files, [ghost], 'it names the one to add again');
    assert.equal((await sendAll(d, { item: '', platform: 'instagram', media: names })).status, 410, 'another creator cannot send these files');
    assert.equal((await none(404, {}, d)).status, 404, 'or use this piece'); await none(400, { item: '', platform: 'myspace' }); await none(403, { csrf: 'wrong' });
    assert.equal(await n('SELECT count(*) AS n FROM plan_drafts WHERE creator_id=ANY($1)', [[c.id, d.id]]), 0); assert.equal(await n("SELECT count(*) AS n FROM plan_items WHERE creator_id=ANY($1) AND brief='Own idea'", [[c.id, d.id]]), 0); assert.equal(await heldBy(c), 5, 'the files are still waiting');
  });

  await t.test('several files: one press sends them in order, a second press or a lost answer changes nothing', async () => {
    const { c, d, names } = deck, order = [names[3], names[0], names[1], names[2]];
    const r = await Promise.all([sendAll(c, { item: deckId, media: order }), sendAll(c, { item: deckId, media: order })]); assert.deepEqual(r.map(x => [x.status, x.id]), [[200, deckId], [200, deckId]]);
    assert.equal((await sendAll(c, { item: deckId, media: order })).status, 200, 'and again later'); assert.equal((await sendAll(c, { item: deckId, media: [names[4]], caption: 'Other' })).status, 409, 'something else while it is in review');
    const row = await draftOf(deckId); assert.deepEqual([row.file, ...row.extra], order); assert.equal(row.version, 1); assert.equal(row.media_kind, 'image'); assert.equal(await heldBy(c), 1, 'the fifth was not sent');
    for (const f of order) { assert.equal((await get('/drafts/' + f, owner)).status, 200); assert.equal((await get('/drafts/' + f, c)).status, 200); assert.equal((await get('/drafts/' + f, d)).status, 404); }
    const other = await staff('links@example.test', areas('links')); assert.equal((await get('/drafts/' + order[2], other)).status, 404, 'staff without Content');
    assert.equal((await get('/drafts/' + names[4], owner)).status, 404, 'the unsent one is still private');
    for (const [who, page] of [[owner, '/admin/drafts/' + row.id], [c, '/hub/plan/' + deckId]]) { const html = (await get(page, who)).html; assert.deepEqual([...html.matchAll(/class="dr-v" src="\/drafts\/([^"]+)"/g)].map(m => m[1]), order, page); assert.match(html, /1 of 4[\s\S]*4 of 4/); }
    assert.match((await get('/admin/drafts', owner)).html, /Who does what/);
  });

  await t.test('several files: changes asked for, one slide swapped, then approved, with both versions kept', async () => {
    const { c, names } = deck, v1 = await draftOf(deckId); assert.equal((await post(`/admin/drafts/${v1.id}/changes`, owner, { reason: 'Swap slide two' })).status, 303);
    const media = [v1.file, names[4], v1.extra[1], v1.extra[2]];
    assert.equal((await sendAll(c, { item: deckId, media, caption: 'New words' })).status, 400, 'the change is not ticked');
    assert.equal((await sendAll(c, { item: deckId, media, caption: 'New words', fixed_0: 'on' })).status, 200, 'files from the last version do not go up again');
    const v2 = await draftOf(deckId); assert.equal(v2.version, 2); assert.deepEqual([v2.file, ...v2.extra], media); const still = (await pool.query('SELECT file,extra,status,decline_reason FROM plan_drafts WHERE id=$1', [v1.id])).rows[0]; assert.deepEqual(still, { file: v1.file, extra: v1.extra, status: 'changes', decline_reason: 'Swap slide two' });
    assert.equal((await post(`/admin/drafts/${v2.id}/approve`, owner)).status, 303); assert.match((await get('/hub/plan/' + deckId, c)).html, /Approved/); assert.equal((await post(`/admin/drafts/${v2.id}/decline`, owner, { reason: 'Late' })).status, 409);
    assert.equal((await sendAll(c, { item: deckId, media, caption: 'After' })).status, 409);
  });

  await t.test('something not on the plan: the creator sends it, the team decides it like any other', async () => {
    const { c } = deck, up = await put(c, clip('own', 'mp42')), body = { item: '', platform: 'tiktok', media: [up.name], caption: 'My own take\nSecond line' };
    const r = await Promise.all([sendAll(c, body), sendAll(c, body)]); assert.equal(r[0].status, 200, JSON.stringify(r)); assert.equal(r[0].id, r[1].id, 'a double press makes one piece');
    const i = await one('SELECT * FROM plan_items WHERE id=$1', [r[0].id]); assert.deepEqual([i.title, i.brief, i.platform, i.creator_id === String(c.id) || i.creator_id == c.id], ['My own take', 'Own idea', 'tiktok', true]);
    const d = await draftOf(i.id); assert.equal((await post(`/admin/drafts/${d.id}/decline`, owner, { reason: 'Not this one' })).status, 303); assert.match((await get('/hub/plan/' + i.id, c)).html, /Why it was declined[\s\S]*Not this one/);
  });

  // The app and the portal take files in through the same code. The same creator, files and answers are checked on both.
  const phone = async who => { const key = crypto.randomBytes(32).toString('base64url'); await pool.query("INSERT INTO mobile_sessions(creator_id,token_hash,binding,device_label) SELECT id,$2,dashboard_token_hash,'Test phone' FROM creators WHERE id=$1", [who.id, tokenHash(key)]); return 'Bearer ' + key; };
  const app = async (auth, path, body, method = body === undefined ? 'GET' : 'POST') => { const form = body instanceof FormData, r = await fetch(base + '/api/m/v1' + path, { method, headers: { ...(auth ? { Authorization: auth } : {}), ...(form || body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: form ? body : body && JSON.stringify(body) }), raw = Buffer.from(await r.arrayBuffer()); let j = null; try { j = JSON.parse(raw.toString()); } catch { /* a file */ } return { status: r.status, headers: r.headers, raw, j, message: j?.error?.message }; };
  const give = (auth, file) => { const f = new FormData(); if (file) f.set('media', new Blob([file]), 'x'); return app(auth, '/plan/media', f); };

  await t.test('app uploads: the creator gets in, nobody else does, and bad files are refused as on the web', async () => {
    const e = await make('erin'), f = await make('finn'), E = await phone(e), F = await phone(f), up = await give(E, clip('app', 'mp42')); assert.equal(up.status, 200, up.message); assert.equal(up.j.kind, 'video');
    const name = up.j.name, file = '/drafts/' + name, mine = await app(E, file); assert.equal(mine.status, 200); assert.ok(mine.raw.equals(clip('app', 'mp42'))); assert.match(mine.headers.get('cache-control'), /private, no-store/);
    assert.equal((await get(file, e)).status, 200, 'the same creator on the web'); assert.equal((await app(F, file)).status, 404, 'another creator in the app'); assert.equal((await get(file, f)).status, 404, 'another creator on the web'); assert.equal((await get(file, owner)).status, 404, 'the team, before it is sent');
    for (const auth of [null, 'Bearer ' + 'A'.repeat(43), E.slice(0, -3) + 'AAA']) for (const r of [await app(auth, file), await give(auth, png('x')), await app(auth, '/plan'), await app(auth, '/plan/send', { platform: 'tiktok', media: [name], caption: 'c' })]) assert.equal(r.status, 401);
    const pv = 'Preview ' + preview.mint(e.id, env.HMAC_KEY); assert.equal((await give(pv, png('x'))).status, 403); assert.equal((await app(pv, file)).status, 404, 'a preview opens no private file');
    for (const bad of [Buffer.from('%PDF-1.7 not a video'), clip('x', 'heic'), Buffer.from('<svg onload=alert(1)>'), Buffer.from('GIF89a' + '.'.repeat(40))]) { const a1 = await give(E, bad), w = await put(e, bad); assert.equal(a1.status, 400); assert.equal(w.status, 400); assert.equal(a1.message, JSON.parse(w.text).error, 'the same words'); }
    assert.equal((await give(E, null)).status, 400); assert.equal((await app(E, '/plan/media', {})).status, 400);
    const big = (route, headers) => new Promise((ok, no) => { const q = http.request({ port, host: '127.0.0.1', agent: false, method: 'POST', path: route, headers: { ...headers, 'Content-Type': 'multipart/form-data; boundary=x', 'Content-Length': uploads.MEDIA_MAX + 300000 } }, r => { ok(r.statusCode); q.destroy(); }); q.on('error', no); q.flushHeaders(); });
    assert.deepEqual([await big('/api/m/v1/plan/media', { Authorization: E }), await big('/hub/media', { Cookie: e.cookie })], [413, 413]);
    assert.equal(await heldBy(e), 1, 'nothing refused is kept'); assert.equal((await app(F, '/plan/media/remove', { name })).status, 204); assert.equal((await app(E, file)).status, 200, 'another creator cannot remove it');
    await pool.query('UPDATE creators SET quiz_passed_at=NULL WHERE id=$1', [f.id]); assert.equal((await give(F, png('x'))).status, 409); assert.equal((await app(F, '/plan')).j.ready, false); await pool.query('UPDATE creators SET quiz_passed_at=now() WHERE id=$1', [f.id]);
    assert.equal((await app(E, '/plan/media/remove', { name })).status, 204); assert.equal((await app(E, file)).status, 404); assert.ok(!files().includes(name));
  });

  await t.test('app and web: a repeat makes no second draft or email, and both show the same state at every step', async () => {
    const g = await make('gina'), h = await make('hugo'), G = await phone(g), H = await phone(h), item = await add(g, { title: 'Both ways', brief: 'Say hello', platform: 'tiktok' }); await post(`/admin/creators/${g.id}/plan/send`, owner);
    const mails = () => n("SELECT count(*) AS n FROM messages WHERE creator_id=$1", [g.id]), pushes = () => n("SELECT count(*) AS n FROM jobs WHERE kind='push_creator' AND data->>'creator_id'=$1", [String(g.id)]), agree = async (state, label) => { const r = await app(G, '/plan/' + item); assert.deepEqual([r.status, r.j.state, r.j.label], [200, state, label]); assert.equal((await app(G, '/plan')).j.items.find(i => i.id === item).state, state); assert.ok((await get('/hub/plan/' + item, g)).html.includes(label), 'web: ' + label); return r.j; };
    await agree('make', 'To make'); assert.equal((await app(H, '/plan/' + item)).status, 404, 'another creator'); const before = [await mails(), await pushes()];
    const one1 = (await give(G, png('g1'))).j.name, two = await put(g, clip('g2', 'mp42')), again = await give(G, png('g1')); assert.equal(again.j.name, one1, 'the same file sent twice is one file'); assert.equal(await heldBy(g), 2);
    assert.equal((await app(H, '/plan/send', { item, media: [one1], caption: 'c' })).status, 404); assert.equal((await app(H, '/plan/send', { platform: 'tiktok', media: [one1], caption: 'c' })).status, 410, 'another creator cannot send the file');
    const gone = await app(G, '/plan/send', { item, media: [one1, 'f'.repeat(40) + '.png'], caption: 'c' }); assert.equal(gone.status, 410); assert.deepEqual(gone.j.error.files, ['f'.repeat(40) + '.png']);
    // Two presses in the app and one on the web, all at once, then once more after the answer was lost.
    const body = { item, media: [one1, two.name], caption: 'Hello there' }, r = await Promise.all([app(G, '/plan/send', body), app(G, '/plan/send', body), sendAll(g, body)]); assert.deepEqual(r.map(x => [x.status, x.j?.id ?? x.id]), [[200, item], [200, item], [200, item]]); assert.equal((await app(G, '/plan/send', body)).j.id, item);
    const own = { platform: 'instagram', media: [(await give(G, png('g3'))).j.name], caption: 'My idea' }, o = await Promise.all([app(G, '/plan/send', own), sendAll(g, own)]); assert.equal(o[0].j.id, o[1].id, 'an own idea is made once across both');
    assert.equal(await n('SELECT count(*) AS n FROM plan_drafts WHERE creator_id=$1', [g.id]), 2); assert.deepEqual([await mails(), await pushes()], before, 'sending one in emails nobody');
    const sent = await agree('review', 'In review'); assert.deepEqual(sent.files.map(x => x.name), [one1, two.name]); assert.equal(sent.copy_text, null, 'nothing to copy before it is approved'); assert.equal(sent.caption, 'Hello there');
    const d1 = await draftOf(item); assert.equal((await post(`/admin/drafts/${d1.id}/changes`, owner, { reason: 'Add a hook\nCut the end' })).status, 303); const ch = await agree('changes', 'Changes needed'); assert.deepEqual(ch.changes, ['Add a hook', 'Cut the end']);
    assert.equal((await app(G, '/plan/send', { ...body, caption: 'Better', fixed_0: 'on' })).status, 400, 'every change is ticked'); const v2 = { ...body, caption: 'Better', fixed_0: 'on', fixed_1: 'on' }; assert.deepEqual((await Promise.all([app(G, '/plan/send', v2), app(G, '/plan/send', v2)])).map(x => x.status), [200, 200]);
    const d2 = await draftOf(item); assert.equal(d2.version, 2); assert.equal((await agree('review', 'In review')).earlier[0].reason, 'Add a hook\nCut the end'); assert.equal((await app(G, '/plan/' + item + '/posted', { url: 'https://www.tiktok.com/@gina/video/7312345678901234599' })).status, 409, 'not approved yet');
    await Promise.all([post(`/admin/drafts/${d2.id}/approve`, owner), post(`/admin/drafts/${d2.id}/approve`, owner)]); const ok = await agree('approved', 'Approved'); assert.equal(ok.copy_text, `#ad Better\n\n${ok.link}`); assert.match(ok.link, new RegExp('utm_content=p' + item)); assert.ok((await get('/hub/plan/' + item, g)).html.includes('#ad Better'));
    assert.deepEqual([await mails(), await pushes()], [before[0] + 2, before[1] + 2], 'one email and one push for each of the two decisions');
    assert.equal((await app(G, '/plan/' + item + '/posted', { url: 'https://example.com/x' })).status, 400); const p = await Promise.all([1, 2].map(() => app(G, '/plan/' + item + '/posted', { url: 'https://www.tiktok.com/@gina/video/7312345678901234599' }))); assert.deepEqual(p.map(x => x.status).sort(), [200, 409]); await agree('posted', 'Posted'); assert.equal(await n('SELECT count(*) AS n FROM creator_posts WHERE creator_id=$1', [g.id]), 1);
  });

  await t.test('app and web share one upload limit, and both say when to try again', async () => {
    const k = await make('kira'), l = await make('liam'), K = await phone(k), L = await phone(l), bytes = png('same'); let ok = 0;
    for (let i = 0; i < 60; i++) if ((i % 2 ? await put(k, bytes) : await give(K, bytes)).status === 200) ok++;
    assert.equal(ok, 60, 'thirty from each side go in'); const a1 = await give(K, bytes), w = await put(k, bytes); assert.deepEqual([a1.status, w.status], [429, 429]); assert.equal(a1.message, JSON.parse(w.text).error);
    for (const wait of [a1.headers.get('retry-after'), w.retry]) assert.ok(Number(wait) > 3500 && Number(wait) <= 3600, 'about an hour: ' + wait);
    assert.equal(await heldBy(k), 1); const theirs = await give(L, bytes); assert.equal(theirs.status, 200, 'another creator is not held up'); assert.equal((await app(L, '/plan/media/remove', { name: theirs.j.name })).status, 204); assert.equal((await app(K, '/plan/send', { platform: 'tiktok', media: [a1.j.name || (await one('SELECT file FROM draft_cleanup WHERE creator_id=$1', [k.id])).file], caption: 'Still sends' })).status, 200, 'what is already up can still be sent');
  });

  await t.test('files that were never sent: taken out at once, gone after a day, and never while someone still needs them', async () => {
    const { c, d } = deck, shared = png('shared'), a1 = await put(c, shared), b1 = await put(d, shared); assert.equal(a1.name, b1.name); assert.equal((await post('/hub/media/remove', c, { name: a1.name })).status, 200);
    assert.ok(files().includes(a1.name), 'the other creator is still holding it'); assert.equal((await get('/drafts/' + a1.name, c)).status, 404); assert.equal((await get('/drafts/' + a1.name, d)).status, 200);
    assert.equal((await post('/hub/media/remove', c, { name: deck.names[0] })).status, 200); assert.ok(files().includes(deck.names[0]), 'a sent file cannot be taken out this way');
    await plans.expire(system); assert.ok(files().includes(b1.name), 'the hourly clean up leaves a held file');
    await pool.query("UPDATE draft_cleanup SET held_until=now()-interval '1 minute' WHERE creator_id=$1", [d.id]); assert.equal((await sendAll(d, { item: '', platform: 'tiktok', media: [b1.name] })).status, 410);
    await plans.expire(system); assert.ok(!files().includes(b1.name)); assert.equal(await n('SELECT count(*) AS n FROM draft_cleanup WHERE creator_id=$1', [d.id]), 0);
    for (let x = 0; x < 30; x++) await pool.query("INSERT INTO draft_cleanup(creator_id,file,held_until) VALUES($1,$2,now()+interval '1 hour')", [d.id, crypto.randomBytes(20).toString('hex') + '.png']);
    assert.equal((await put(d, png('more'))).status, 429, 'thirty waiting is the most'); await pool.query('DELETE FROM draft_cleanup WHERE creator_id=$1', [d.id]);
  });

  await t.test('90 days on every slide goes, and erasing a creator removes sent and unsent files', async () => {
    const { c } = deck, rowsOf = async () => (await pool.query('SELECT file,extra FROM plan_drafts WHERE plan_item_id=$1 ORDER BY version', [deckId])).rows, all = (await rowsOf()).flatMap(r => [r.file, ...r.extra]);
    await pool.query("UPDATE plan_drafts SET reviewed_at=now()-interval '91 days' WHERE plan_item_id=$1", [deckId]); await plans.expire(system);
    assert.deepEqual(await rowsOf(), [{ file: null, extra: [] }, { file: null, extra: [] }]); for (const f of all) assert.ok(!files().includes(f), f); assert.equal((await get('/hub/plan/' + deckId, c)).status, 200);
    const up = [await put(c, png('e1')), await put(c, png('e2'))].map(x => x.name), unsent = (await put(c, png('e3'))).name; assert.equal((await sendAll(c, { item: '', platform: 'x', media: up, caption: 'Bye' })).status, 200);
    await pool.query('INSERT INTO deletion_requests(creator_id) VALUES($1)', [c.id]); await system.store.erase(c.id); await plans.expire(system);
    for (const f of [...up, unsent]) assert.ok(!files().includes(f), f); assert.equal(await n('SELECT count(*) AS n FROM draft_cleanup WHERE creator_id=$1', [c.id]), 0);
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
    const last = await add(a, { title: 'Last' }); await post(`/admin/creators/${a.id}/plan/send`, owner);
    await plans.submit(pool, await one('SELECT * FROM creators WHERE id=$1', [a.id]), last, { caption: 'c' }, await uploads.saveMedia(env, clip('only alpha'), 'drafts'));
    await pool.query("UPDATE plan_drafts SET file=$1 WHERE id=(SELECT max(id) FROM plan_drafts WHERE creator_id=$2)", [first.file, b.id]);
    const mine = (await pool.query('SELECT file FROM plan_drafts WHERE file IS NOT NULL AND creator_id=$1', [a.id])).rows.map(r => r.file), shared = (await pool.query('SELECT file FROM plan_drafts WHERE creator_id=$1', [b.id])).rows.map(r => r.file);
    assert.ok(mine.some(f => shared.includes(f)) && mine.some(f => !shared.includes(f)), 'both cases are covered');
    await pool.query('INSERT INTO deletion_requests(creator_id) VALUES($1)', [a.id]);
    assert.equal((await post(`/admin/creators/${a.id}/erase`, owner, { confirm: 'on' })).status, 303);
    assert.equal(await n('SELECT count(*)::int n FROM plan_drafts WHERE creator_id=$1', [a.id]), 0);
    for (const f of mine) assert.equal(files().includes(f), shared.includes(f), f);
    assert.doesNotMatch(JSON.stringify((await pool.query('SELECT * FROM plan_items WHERE creator_id=$1', [a.id])).rows), /alpha|First reel|7000000000000000001/);
  });

  await t.test('erased drafts: a failed delete, a crash and an older release are all finished later, and nothing else is touched', async () => {
    const D = path.join(dir, 'drafts'), ask = (id, done = false) => pool.query(`INSERT INTO deletion_requests(creator_id,completed_at) VALUES($1,${done ? 'now()' : 'NULL'})`, [id]), left = () => n('SELECT count(*)::int n FROM draft_cleanup'), page = async c => (await get('/admin/creators/' + c.id, owner)).html;
    const give = async (who, seed) => { const i = await add(who); assert.equal((await post(`/admin/creators/${who.id}/plan/send`, owner)).status, 303); await plans.submit(pool, await one('SELECT * FROM creators WHERE id=$1', [who.id]), i, { caption: 'c' }, await uploads.saveMedia(env, clip(seed), 'drafts')); return (await draftOf(i)).file; };
    const [c, d, e, f, g] = [await make('charlie'), await make('delta'), await make('echo'), await make('foxtrot'), await make('golf')];
    const mine = await give(c, 'charlie'), both = await give(c, 'shared'); assert.equal(await give(d, 'shared'), both);
    // Drafts refused earlier in this file left notes behind. The hourly run clears them and takes no file in use.
    const kept = files(); await system.expireDrafts(); assert.equal(await left(), 0); assert.deepEqual(files(), kept);
    // The disk refuses the delete: the erase still holds, the app stays up, the owner is told, and the file is not forgotten.
    await ask(c.id); fs.chmodSync(D, 0o555); try { assert.equal((await post(`/admin/creators/${c.id}/erase`, owner, { confirm: 'on' })).status, 303); await system.expireDrafts(); } finally { fs.chmodSync(D, 0o755); }
    assert.equal(system.ready, true); assert.ok(files().includes(mine)); assert.equal(await n('SELECT count(*)::int n FROM plan_drafts WHERE creator_id=$1', [c.id]), 0); assert.equal(await left(), 1); assert.match(await page(c), /could not be deleted yet/); assert.equal((await get('/drafts/' + mine, owner)).status, 404, 'nobody can open it meanwhile');
    await system.expireDrafts(); assert.ok(!files().includes(mine)); assert.ok(files().includes(both), 'delta still uses it'); await ask(d.id); assert.equal((await post(`/admin/creators/${d.id}/erase`, owner, { confirm: 'on' })).status, 303); assert.ok(!files().includes(both), 'the last one to use it is gone too'); assert.equal(await left(), 0); assert.doesNotMatch(await page(c), /could not be deleted yet/);
    // The server dies between the erase and the delete.
    const crash = await give(e, 'echo'); await ask(e.id); await system.store.erase(e.id); assert.ok(files().includes(crash)); assert.equal(await left(), 1); await system.expireDrafts(); assert.ok(!files().includes(crash));
    // Erased by a release that does not know about drafts. Golf only asked: not erased yet, so nothing of theirs goes.
    const old = await give(f, 'foxtrot'), asked = await give(g, 'golf'); await ask(f.id, true); await ask(g.id); await system.expireDrafts(); await system.expireDrafts();
    assert.ok(!files().includes(old)); assert.equal(await n("SELECT count(*)::int n FROM plan_items WHERE creator_id=$1 AND title<>'Erased'", [f.id]), 0); assert.ok(files().includes(asked)); assert.equal((await one('SELECT title FROM plan_items WHERE creator_id=$1', [g.id])).title, 'First reel');
    // Only a name we make, and only inside the drafts folder.
    const P = path.join(dir, 'portfolio'); fs.mkdirSync(P, { recursive: true }); fs.writeFileSync(path.join(P, crash), 'x'); fs.writeFileSync(path.join(dir, 'keep.mp4'), 'x');
    for (const bad of ['../portfolio/' + crash, '../keep.mp4', crash]) await pool.query('INSERT INTO draft_cleanup(creator_id,file) VALUES($1,$2)', [c.id, bad]); await system.expireDrafts(); assert.ok(fs.existsSync(path.join(P, crash))); assert.ok(fs.existsSync(path.join(dir, 'keep.mp4'))); await pool.query('DELETE FROM draft_cleanup');
  });

  await t.test('saving a draft and deleting the same file take turns, whichever starts first', async t2 => {
    const D = path.join(dir, 'drafts'), gate = () => { let open; const p = new Promise(r => { open = r; }); return { p, open }; };
    // Someone is waiting on a lock in this test's own tables or on a file, so the order below is certain.
    const blocked = async p => { let over = false; p.then(() => { over = true; }, () => { over = true; }); for (let i = 0; i < 500; i++) { assert.equal(over, false, 'it had to wait'); if (await n("SELECT count(*)::int n FROM pg_locks WHERE NOT granted AND pid IN (SELECT pid FROM pg_stat_activity WHERE datname=current_database())")) return; await new Promise(r => setTimeout(r, 10)); } assert.fail('nobody waited'); };
    const piece = async who => { const i = await add(who); await post(`/admin/creators/${who.id}/plan/send`, owner); return i; }, slow = async (who, seed) => { const i = await piece(who), g = gate(), at = gate(), bytes = clip(seed), name = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 40) + '.mp4', row = await one('SELECT * FROM creators WHERE id=$1', [who.id]);
      const done = plans.submit(pool, row, i, { caption: 'c' }, { url: '/drafts/' + name, kind: 'video', keep: async () => { at.open(); await g.p; fs.writeFileSync(path.join(D, name), bytes); } }); await at.p; return { done, name, go: g.open, item: i }; };
    const [h, k] = [await make('hotel'), await make('kilo')];
    // An upload is being saved while its owner is erased: the erase waits, then takes that draft too.
    let s = await slow(h, 'hotel'); await pool.query('INSERT INTO deletion_requests(creator_id) VALUES($1)', [h.id]); let other = system.store.erase(h.id); await blocked(other); s.go(); await s.done; const out = await other;
    assert.deepEqual(out.drafts, [s.name]); assert.equal(await n('SELECT count(*)::int n FROM plan_drafts WHERE creator_id=$1', [h.id]), 0); await plans.dropFiles(pool, env, out.drafts); assert.ok(!files().includes(s.name));
    await assert.rejects(plans.submit(pool, await one('SELECT * FROM creators WHERE id=$1', [k.id]), s.item, { caption: 'c' }, { url: '/drafts/' + s.name, kind: 'video' }), { status: 404 });
    // The same content is being saved by someone else while the delete runs: the delete waits, sees it, and leaves it.
    s = await slow(k, 'same'); other = plans.dropFiles(pool, env, [s.name]); await blocked(other); s.go(); await s.done; await other; assert.ok(files().includes(s.name)); assert.equal((await draftOf(s.item)).file, s.name);
    // The same two over real uploads. Both wait in line behind this lock, with the video already on disk under its temporary name.
    for (const first of ['upload', 'delete']) {
      const i = await piece(k), bytes = clip('line ' + first), name = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 40) + '.mp4', holder = await pool.connect(), waiting = async c => { for (let j = 0; j < 500; j++) { if (await n("SELECT count(*)::int n FROM pg_locks WHERE NOT granted AND locktype='advisory'") >= c) return; await new Promise(r => setTimeout(r, 10)); } assert.fail('nobody waited'); };
      await holder.query('BEGIN'); await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1,3))', [name]); const start = { upload: () => upload(i, k, bytes), delete: () => plans.dropFiles(pool, env, [name]) };
      const one = start[first](); await waiting(1); const two = start[first === 'upload' ? 'delete' : 'upload'](); await waiting(2); assert.ok(files().some(f => f.endsWith('.part')) && !files().includes(name), 'not published before the lock'); await holder.query('COMMIT'); holder.release();
      const [x, y] = await Promise.all([one, two]); assert.equal((first === 'upload' ? x : y).status, 303); assert.ok(files().includes(name)); assert.equal((await draftOf(i)).file, name); assert.equal(await n('SELECT count(*)::int n FROM draft_cleanup WHERE file=$1', [name]), 0); assert.ok(!files().some(f => f.endsWith('.part')));
    }
    // One database connection is enough, so busy uploads can never wait on each other for a second one.
    const single = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}`, max: 1, connectionTimeoutMillis: 1000 }), solo = await piece(k);
    try { await plans.submit(single, await one('SELECT * FROM creators WHERE id=$1', [k.id]), solo, { caption: 'c' }, await uploads.saveMedia(env, clip('solo'), 'drafts')); } finally { await single.end(); } assert.ok((await draftOf(solo)).file);
    // The hourly clean up found a file due, then someone sends the same content again.
    await pool.query("UPDATE plan_drafts SET status='approved',reviewed_at=now()-interval '200 days' WHERE plan_item_id=$1", [s.item]); await pool.query("UPDATE plan_items SET removed_at=now()-interval '200 days' WHERE id=$1", [s.item]); const first = s.name; s = await slow(k, 'same'); assert.equal(s.name, first); other = system.expireDrafts(); await blocked(other); s.go(); await s.done; await other; assert.ok(files().includes(s.name)); assert.equal((await draftOf(s.item)).file, s.name);
    // The other way round: the delete is already under way, so the save waits and then puts the file back.
    await pool.query('DELETE FROM plan_drafts WHERE file=$1', [s.name]); const at = gate(), go = gate(), real = fs.promises.unlink; t2.mock.method(fs.promises, 'unlink', async (...a) => { at.open(); await go.p; return real(...a); }); other = plans.dropFiles(pool, env, [s.name]); await at.p;
    const i = await piece(k), save = plans.submit(pool, await one('SELECT * FROM creators WHERE id=$1', [k.id]), i, { caption: 'c' }, { url: '/drafts/' + s.name, kind: 'video', keep: async () => fs.writeFileSync(path.join(D, s.name), clip('same')) }); await blocked(save); go.open(); await other; await save; assert.ok(files().includes(s.name)); assert.equal((await draftOf(i)).file, s.name);
  });

  await t.test('the push says what happened and nothing private', async () => {
    const sent = [], handler = push.creatorHandler({ fetch: async (u, o) => { sent.push(...JSON.parse(o.body)); return { ok: true, status: 200, json: async () => ({ data: [] }) }; } });
    const fake = { ...system, env: {}, privacy: { decrypt: () => 'token' }, pool: { query: async sql => ({ rows: /FROM mobile_devices/.test(sql) ? [{ id: 1, token_enc: 'x' }] : /plan_item_id/.test(sql) ? [{ id: 42 }] : [] }) } };
    for (const type of ['plan.ready', 'draft.approved', 'draft.declined', 'draft.closed']) await handler({ key: type, data: { creator_id: 1, type, ref: '7' } }, fake);
    assert.deepEqual(sent.map(m => m.title), ['Your plan is ready', 'Draft approved', 'Your draft needs a change', 'Draft declined']);
    assert.deepEqual(sent.map(m => m.data.deep_link), ['creatorarmy://content/for-you', ...Array(3).fill('creatorarmy://plan/42')], 'it opens the piece it is about');
  });
});

test('078 to 079: every old state keeps its meaning, and both sides can still act', { skip: process.env.TEST_DATABASE_URL ? false : 'Set TEST_DATABASE_URL' }, async t => {
  const { migrate } = require('../backend/lib/db'), { privacy: makePrivacy } = require('../backend/lib/security'), src = path.join(__dirname, '../database/migrations');
  const schema = 'plans_up_' + crypto.randomBytes(6).toString('hex'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plans-up-')), old = path.join(dir, 'migrations'); fs.mkdirSync(old);
  for (const f of fs.readdirSync(src)) if (!/^0(79|80|83)/.test(f)) /* today's other tables, plans as they were */ fs.copyFileSync(path.join(src, f), path.join(old, f));
  const control = new Pool({ connectionString: process.env.TEST_DATABASE_URL }); await control.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });
  t.after(async () => { await pool.end(); await control.query(`DROP SCHEMA ${schema} CASCADE`); await control.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), ADMIN_PASSWORD: 'test-password', PUBLIC_URL: 'http://localhost', UPLOADS_DIR: dir };
  await migrate(pool, old);
  const privacy = makePrivacy(env), r = await new Store(pool, privacy).approve((await new Store(pool, privacy).apply(cleanApplication({ first_name: 'Old', last_name: 'Creator', email: 'old@example.test', phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: 'https://instagram.com/x', audience: '1k to 10k' }] }), 'ip')).id);
  const cr = (await pool.query('UPDATE creators SET agreement_accepted_at=now(),quiz_passed_at=now() WHERE id=$1 RETURNING *', [r.creator.id])).rows[0];
  const piece = async (title, drafts, posted) => {
    const id = (await pool.query("INSERT INTO plan_items(creator_id,title,brief,platform,sent_at,post_url,posted_at) VALUES($1,$2,'B','tiktok',now(),$3,$4) RETURNING id", [cr.id, title, posted ? 'https://x.test/1' : null, posted ? new Date() : null])).rows[0].id;
    for (const [i, [status, reason]] of drafts.entries()) await pool.query("INSERT INTO plan_drafts(plan_item_id,creator_id,file,media_kind,caption,version,status,decline_reason,reviewed_by,reviewed_at) VALUES($1,$2,'f','video','c',$3,$4,$5,$6,$7)", [id, cr.id, i + 1, status, reason || null, status === 'pending' ? null : 'sam', status === 'pending' ? null : new Date('2026-12-15')]);
    return id;
  };
  const p = { make: await piece('make', []), review: await piece('review', [['pending']]), declined: await piece('declined', [['declined', 'Too long\nNo logo']]), hard: await piece('hard', [['declined', 'Not for us, do not resend']]), again: await piece('again', [['declined', 'Fix it'], ['pending']]), approved: await piece('approved', [['declined', 'Fix'], ['approved']]), posted: await piece('posted', [['approved']], true) };
  const cols = 'id,plan_item_id,creator_id,file,media_kind,caption,version,status,decline_reason,reviewed_by,created_at,reviewed_at', snap = async () => (await pool.query(`SELECT ${cols} FROM plan_drafts ORDER BY id`)).rows, before = await snap();
  await migrate(pool); await migrate(pool);
  assert.deepEqual(await snap(), before, 'no decision, reason, reviewer or date is rewritten');
  assert.equal((await pool.query('SELECT count(*)::int n FROM plan_drafts WHERE closed OR note IS NOT NULL')).rows[0].n, 0);
  assert.equal((await pool.query("SELECT count(*)::int n FROM schema_migrations WHERE name IN ('078-creator-plans.sql','079-draft-decisions.sql')")).rows[0].n, 2);
  const by = Object.fromEntries((await plans.forCreator(pool, cr.id)).map(i => [i.title, i.state]));
  assert.deepEqual(by, { make: 'make', review: 'review', declined: 'declined', hard: 'declined', again: 'review', approved: 'approved', posted: 'posted' });
  const admin = require('../apps/admin-portal/backend/plan-views');
  // The creator still reads "Declined", the reason, and can send a new version, with no ticks they were never asked for.
  const up = (id, f = {}) => plans.submit(pool, cr, id, { caption: 'New', ...f }, { url: '/drafts/' + 'a'.repeat(40) + '.mp4', kind: 'video' });
  const v2 = await up(p.declined); assert.equal((await plans.item(pool, cr.id, p.declined)).version, 2);
  for (const id of [p.review, p.again, p.approved, p.posted]) await assert.rejects(up(id), { status: 409 });
  // The reviewer reads the old decision as it was made, and can decide the waiting ones any of the three ways.
  const seen = admin.review(await plans.draft(pool, before.find(d => d.plan_item_id === p.hard).id), { id: cr.id, display_name: 'Old' }, 'k', null, true); assert.match(seen, /Declined [^<]* by sam<[\s\S]*Not for us, do not resend/); assert.doesNotMatch(seen, /Changes asked for/);
  assert.deepEqual((await plans.byStatus(pool, 'declined')).map(d => d.title), ['hard'], 'an old decline is listed under Declined'); assert.deepEqual((await plans.byStatus(pool, 'changes')), []);
  const system = { pool, env, privacy }, wait = async id => (await pool.query("SELECT id FROM plan_drafts WHERE plan_item_id=$1 AND status='pending'", [id])).rows[0].id;
  await plans.review(system, v2, 'changes', 'One more thing', 'sam'); await plans.review(system, await wait(p.review), 'approved', '', 'sam'); await plans.review(system, await wait(p.again), 'declined', 'No', 'sam');
  await assert.rejects(up(p.declined), { status: 400 }); await up(p.declined, { fixed_0: 'on' }); await assert.rejects(up(p.again), { status: 409 });
  for (const [sql, why] of [["status='changes',decline_reason=NULL", 'changes needs a reason'], ["closed=true,status='approved',decline_reason=NULL", 'only a decline closes'], ["status='nope'", 'unknown status']]) await assert.rejects(pool.query(`UPDATE plan_drafts SET ${sql} WHERE id=$1`, [v2]), { code: '23514' }, why);
});

test('upgrade 080 to 082: applications and creators already there all survive, with no invitation yet, and a fresh install ends the same', { skip: process.env.TEST_DATABASE_URL ? false : 'Set TEST_DATABASE_URL' }, async t => {
  const { migrate } = require('../backend/lib/db'), src = path.join(__dirname, '../database/migrations'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plans-up2-')), old = path.join(dir, 'migrations'); fs.mkdirSync(old);
  for (const f of fs.readdirSync(src)) if (f < '081') fs.copyFileSync(path.join(src, f), path.join(old, f));
  const names = ['up', 'fresh'].map(x => `plans_${x}_` + crypto.randomBytes(6).toString('hex')), control = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const pools = names.map(n => new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${n}` })), [up, fresh] = pools;
  t.after(async () => { for (const p of pools) await p.end(); for (const n of names) await control.query(`DROP SCHEMA IF EXISTS ${n} CASCADE`); await control.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  for (const n of names) await control.query(`CREATE SCHEMA ${n}`);
  await migrate(up, old);
  await up.query("INSERT INTO applications(email_hmac,payload_enc,ip_hmac,status,interview_status) VALUES('a','a','a','approved',NULL),('b','b','b','pending','link_sent')");
  await up.query("INSERT INTO creators(application_id,code,display_name,dashboard_token_hash) SELECT id,'old-one','Old One','h' FROM applications WHERE email_hmac='a'");
  const was = (await up.query('SELECT id,payload_enc,status,interview_status FROM applications ORDER BY id')).rows;
  await migrate(up); await migrate(up); await migrate(fresh);
  assert.deepEqual((await up.query('SELECT id,payload_enc,status,interview_status FROM applications ORDER BY id')).rows, was);
  assert.equal((await up.query("SELECT code FROM creators")).rows[0].code, 'old-one');
  assert.deepEqual((await up.query('SELECT DISTINCT interview_sends s,interview_message_id m FROM applications')).rows, [{ s: 0, m: null }]);
  assert.equal((await up.query('SELECT count(*)::int n FROM creator_kits')).rows[0].n, 0, 'nobody is given a kit by the upgrade');
  const shape = async p => (await p.query(`SELECT conrelid::regclass::text t,conname,confdeltype FROM pg_constraint WHERE connamespace=current_schema()::regnamespace AND conrelid::regclass::text IN ('applications','creator_kits','creator_kit_items') ORDER BY 1,2`)).rows;
  assert.deepEqual(await shape(up), await shape(fresh)); assert.ok((await shape(up)).some(c => c.conname === 'applications_interview_message_id_fkey' && c.confdeltype === 'n'));
});

test('upgrade 082 to 083: every saved draft and decision reads the same, with one file each', { skip: process.env.TEST_DATABASE_URL ? false : 'Set TEST_DATABASE_URL' }, async t => {
  const { migrate } = require('../backend/lib/db'), src = path.join(__dirname, '../database/migrations'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plans-up3-')), old = path.join(dir, 'migrations'); fs.mkdirSync(old);
  for (const f of fs.readdirSync(src)) if (f < '083') fs.copyFileSync(path.join(src, f), path.join(old, f));
  const name = 'plans_up_' + crypto.randomBytes(6).toString('hex'), control = new Pool({ connectionString: process.env.TEST_DATABASE_URL }), up = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${name}` });
  t.after(async () => { await up.end(); await control.query(`DROP SCHEMA IF EXISTS ${name} CASCADE`); await control.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  await control.query(`CREATE SCHEMA ${name}`); await migrate(up, old);
  await up.query("INSERT INTO applications(email_hmac,payload_enc,ip_hmac,status) VALUES('a','a','a','approved')"); await up.query("INSERT INTO creators(application_id,code,display_name,dashboard_token_hash) SELECT id,'old-one','Old One','h' FROM applications");
  const f = c => c.repeat(40);
  await up.query("INSERT INTO plan_items(creator_id,title,brief,platform,sent_at) SELECT id,'Piece '||g,'b','tiktok',now() FROM creators,generate_series(1,3) g");
  await up.query(`INSERT INTO plan_drafts(plan_item_id,creator_id,file,media_kind,caption,version,status,decline_reason,reviewed_at,reviewed_by) SELECT i.id,i.creator_id,v.file,v.kind,'c',v.version,v.status,v.why,v.at,v.who FROM plan_items i JOIN (VALUES
    ('Piece 1','${f('a')}.mp4','video',1,'changes','Louder',now(),'Sam'),('Piece 1','${f('b')}.mov','video',2,'pending',NULL,NULL,NULL),('Piece 2','${f('c')}.png','image',1,'approved',NULL,now(),'Sam'),('Piece 3',NULL,'video',1,'declined','No',now()-interval '100 days','Sam')) v(title,file,kind,version,status,why,at,who) ON v.title=i.title`);
  await up.query("INSERT INTO draft_cleanup(creator_id,file) SELECT id,$1 FROM creators", [f('d') + '.mp4']);
  const cols = 'id,plan_item_id,creator_id,file,media_kind,caption,version,status,decline_reason,reviewed_by,created_at,reviewed_at,note,closed', was = (await up.query(`SELECT ${cols} FROM plan_drafts ORDER BY id`)).rows;
  await migrate(up); await migrate(up);
  assert.deepEqual((await up.query(`SELECT ${cols} FROM plan_drafts ORDER BY id`)).rows, was);
  assert.deepEqual((await up.query('SELECT DISTINCT extra FROM plan_drafts')).rows, [{ extra: [] }]); assert.deepEqual((await up.query('SELECT held_until h FROM draft_cleanup')).rows, [{ h: null }], 'an old note is still due for clean up');
  const id = (await up.query('SELECT id FROM creators')).rows[0].id, items = await plans.forTeam(up, id);
  assert.deepEqual(items.map(i => [i.title, i.state, i.files]), [['Piece 1', 'review', [{ name: f('b') + '.mov', kind: 'video' }]], ['Piece 2', 'approved', [{ name: f('c') + '.png', kind: 'image' }]], ['Piece 3', 'declined', []]]);
  assert.equal((await plans.draft(up, was.find(d => d.status === 'changes').id)).decline_reason, 'Louder');
});
