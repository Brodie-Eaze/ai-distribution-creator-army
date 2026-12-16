const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Pool } = require('pg');
const { createServer } = require('../backend/server');
const { Store } = require('../backend/lib/store');
const { cleanApplication } = require('../backend/lib/input');
const kits = require('../backend/lib/kits'), team = require('../backend/lib/team'), hub = require('../backend/lib/hub');
const { token, tokenHash } = require('../backend/lib/security');
const creatorSession = require('./creator-session');

// The team's kit for one creator: suggested, edited, shared, changed later, and gone on erasure. Synthetic people only.
test('a suggested kit fits the person and makes no money or results claims', () => {
  const shy = kits.draft(kits.profile({ niche: 'Fitness', audience: 'Busy parents', on_camera: 'No, voiceover only', platforms: [{ name: 'TikTok' }] }));
  assert.ok(shy.items.some(i => i.kind === 'idea') && shy.items.every(i => i.format !== 'Talking to camera'), 'nobody off camera is asked to talk to camera');
  assert.ok(shy.items.filter(i => i.kind === 'idea').every(i => i.platform === 'tiktok'));
  const bold = kits.draft(kits.profile({ niche: 'Fitness', audience: 'Busy parents', on_camera: 'Yes', platforms: [] }));
  assert.ok(bold.items.some(i => i.format === 'Talking to camera'));
  assert.ok(bold.items.some(i => /busy parents/.test(i.body)) && /fitness/.test(bold.intro));
  const blank = kits.draft(kits.profile());
  for (const d of [shy, bold, blank]) for (const t of [d.persona, d.intro, ...d.items.flatMap(i => [i.title, i.body])]) {
    assert.ok(t && t.length <= 4000 && !/undefined|null/.test(t), t);
    assert.doesNotMatch(t, /\$|%|\bseats?\b|\bsales?\b|commission|guarantee|passive|\bincome\b|[–—]/i, t);
  }
  const long = kits.draft(kits.profile({ niche: 'n'.repeat(900), audience: 'p'.repeat(900) }));
  assert.ok(long.persona.length <= 80 && long.intro.length <= 600 && long.items.every(i => i.title.length <= 140 && i.body.length <= 4000));
});

test('posting frequency: every choice on the apply form has its own spacing, and anything else is weekly', () => {
  const html = fs.readFileSync(path.join(__dirname, '../apps/landing/index.html'), 'utf8');
  const choices = [.../<select id="fq"[^>]*>([\s\S]*?)<\/select>/.exec(html)[1].matchAll(/<option>([^<]+)<\/option>/g)].map(m => m[1]);
  assert.deepEqual(choices, ['Daily', 'A few times a week', 'Weekly', 'A few times a month']);
  assert.deepEqual(choices.map(kits.gapDays), [2, 3, 7, 10]);
  assert.deepEqual(Object.keys(kits.GAPS), choices.map(c => c.toLowerCase()), 'a choice added to the form needs its own line in GAPS');
  assert.equal(kits.gapDays('  a FEW  times a Month '), 10, 'case and spaces do not matter');
  for (const v of [undefined, null, '', ' ', 0, 7, {}, ['Daily'], 'Monthly', 'Twice daily', 'Not daily', 'Every few days', 'A few times a year', '3 to 5 times a week', 'constructor', '__proto__'])
    assert.equal(kits.gapDays(v), kits.GAP_DEFAULT, 'fallback for ' + JSON.stringify(v));
  assert.equal(kits.GAP_DEFAULT, 7); assert.equal(kits.profile({ post_frequency: 'A few times a month' }).gap, 10);
});

test('persona kit: build, edit, share, change, erase', { skip: process.env.TEST_DATABASE_URL ? false : 'Set TEST_DATABASE_URL' }, async t => {
  const schema = 'kit_' + crypto.randomBytes(6).toString('hex'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-'));
  const control = new Pool({ connectionString: process.env.TEST_DATABASE_URL }); await control.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), ADMIN_PASSWORD: 'test-password', PUBLIC_URL: 'http://localhost', UPLOADS_DIR: dir };
  const server = await createServer({ pool, env, log: (...x) => process.env.SHOWLOG && console.log(...x) });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); await server.system.initial;
  t.after(async () => { await new Promise(r => server.close(r)); await pool.end(); await control.query(`DROP SCHEMA ${schema} CASCADE`); await control.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  const system = server.system, base = `http://127.0.0.1:${server.address().port}`, store = new Store(pool, system.privacy);
  const one = async (sql, v) => (await pool.query(sql, v)).rows[0], n = async (sql, v) => Number((await one(sql, v)).n);
  const get = async (route, who, headers = {}) => { const r = await fetch(base + route, { redirect: 'manual', headers: { ...(who ? { Cookie: who.cookie } : {}), ...headers } }); return { status: r.status, html: await r.text() }; };
  const post = async (route, who, body = {}) => { const r = await fetch(base + route, { method: 'POST', redirect: 'manual', headers: { Cookie: who.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ csrf: who.key, ...body }) }); return { status: r.status, html: await r.text(), to: r.headers.get('location') }; };
  const signed = cookie => decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1));
  const lc = (await fetch(base + '/admin/login')).headers.get('set-cookie').split(';')[0];
  const inR = await fetch(base + '/admin/login', { method: 'POST', redirect: 'manual', headers: { Cookie: lc, 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-password', csrf: system.privacy.csrf(signed(lc)) }) });
  const ac = inR.headers.getSetCookie().find(c => c.startsWith('ca_admin=')).split(';')[0], owner = { cookie: ac, key: system.privacy.csrf(signed(ac)) };
  const make = async name => {
    const r = await store.approve((await store.apply(cleanApplication({ first_name: name, last_name: 'Test', email: `${name}@example.test`, phone: '0400123456', consent: true, niche: 'Fitness', audience: 'Busy parents', on_camera: 'Yes', post_frequency: 'Daily', platforms: [{ name: 'TikTok', link: 'https://www.tiktok.com/@x', audience: '1k to 10k' }] }), 'test-ip')).id);
    await pool.query('UPDATE creators SET agreement_accepted_at=now(),quiz_passed_at=now() WHERE id=$1', [r.creator.id]);
    return { id: String(r.creator.id), cookie: await creatorSession(pool, env, r.dashboard) };
  };
  const a = await make('alba'), b = await make('bruno'), A = a, B = b;
  const kitUrl = `/admin/creators/${a.id}/kit`;

  await t.test('nothing shows to the creator before the team shares', async () => {
    assert.match((await get(`/admin/creators/${a.id}?tab=kit`, owner)).html, /Build a first version[\s\S]*Start from blank/);
    assert.equal((await post(kitUrl + '/share', owner)).status, 409, 'no kit to share');
    assert.equal((await post(kitUrl + '/suggest', owner)).to, `/admin/creators/${a.id}?tab=kit`);
    const page = (await get(`/admin/creators/${a.id}?tab=kit`, owner)).html;
    assert.match(page, /Not shared/); assert.match(page, /Share kit/); assert.match(page, /Busy parents/);
    assert.equal(await n('SELECT count(*)::int n FROM plan_items WHERE creator_id=$1 AND sent_at IS NULL', [a.id]), 3);
    assert.deepEqual((await pool.query("SELECT due_on-(now() AT TIME ZONE 'Australia/Brisbane')::date AS d FROM plan_items WHERE creator_id=$1 ORDER BY id", [a.id])).rows.map(r => r.d), [7, 9, 11], 'they post daily');
    const portal = (await get('/hub', A)).html;
    assert.doesNotMatch(portal, /href="\/hub\/kit"/);
    const empty = await get('/hub/kit', A);
    assert.equal(empty.status, 200); assert.match(empty.html, /still putting this together/); assert.doesNotMatch(empty.html, /Find, close, deliver/);
    assert.equal(await n("SELECT count(*)::int n FROM messages WHERE idempotency_key LIKE 'creator.kit_ready:%'"), 0);
  });

  await t.test('suggesting twice adds nothing twice', async () => {
    const before = await n('SELECT count(*)::int n FROM creator_kit_items WHERE creator_id=$1', [a.id]);
    await post(kitUrl + '/suggest', owner);
    assert.equal(await n('SELECT count(*)::int n FROM creator_kit_items WHERE creator_id=$1', [a.id]), before);
    assert.equal(await n('SELECT count(*)::int n FROM plan_items WHERE creator_id=$1', [a.id]), 3);
  });

  const item = async title => (await one('SELECT * FROM creator_kit_items WHERE creator_id=$1 AND title=$2 AND removed_at IS NULL', [a.id, title]));
  await t.test('the team edits it, and one press shares it once', async () => {
    const i = await item('Find, close, deliver');
    assert.equal((await post(`${kitUrl}/${i.id}/save`, owner, { title: 'Find, close, deliver', body: 'Edited <b>by</b> the team', format: 'Cuts', platform: 'youtube' })).status, 303);
    assert.equal((await post(`${kitUrl}/${i.id}/save`, owner, { title: '', body: 'x', platform: 'youtube' })).status, 400);
    assert.equal((await post(`${kitUrl}/${i.id}/save`, owner, { title: 'x', body: 'x', platform: 'myspace' })).status, 400);
    assert.equal((await post(`/admin/creators/${b.id}/kit/${i.id}/save`, owner, { title: 'x', body: 'x', platform: 'youtube' })).status, 409, "another creator's kit");
    const two = await Promise.all([post(kitUrl + '/share', owner), post(kitUrl + '/share', owner)]);
    assert.deepEqual(two.map(r => r.status).sort(), [303, 409]);
    assert.equal(await n("SELECT count(*)::int n FROM messages WHERE idempotency_key='creator.kit_ready:'||$1", [a.id]), 1);
    assert.equal(await n('SELECT count(*)::int n FROM plan_items WHERE creator_id=$1 AND sent_at IS NULL', [a.id]), 0);
    const page = (await get('/hub/kit', A)).html;
    assert.match(page, /Edited &lt;b&gt;by&lt;\/b&gt; the team/); assert.match((await get('/hub', A)).html, /href="\/hub\/kit"/);
    assert.match((await get('/hub/kit', B)).html, /still putting this together/, 'only this creator sees it');
    const seen = await get(`/admin/creators/${a.id}/view/hub/kit`, owner);
    assert.equal(seen.status, 200); assert.match(seen.html, /Read only/); assert.match(seen.html, /Edited &lt;b&gt;by/);
  });

  await t.test('after sharing, edits show at once and new suggestions wait', async () => {
    await post(kitUrl + '/add', owner, { kind: 'message', title: 'New line', body: 'Added later' });
    assert.match((await get('/hub/kit', A)).html, /Added later/);
    await post(`${kitUrl}/${(await item('New line')).id}/remove`, owner);
    assert.doesNotMatch((await get('/hub/kit', A)).html, /Added later/);
    await post(`${kitUrl}/${(await item('The workshop')).id}/remove`, owner);
    await post(kitUrl + '/suggest', owner);
    assert.doesNotMatch((await get('/hub/kit', A)).html, /ask questions at the end\./);
    assert.match((await get(`/admin/creators/${a.id}?tab=kit`, owner)).html, /Share 1 new/);
    await post(kitUrl + '/share', owner);
    assert.match((await get('/hub/kit', A)).html, /ask questions at the end\./);
    assert.equal(await n("SELECT count(*)::int n FROM messages WHERE idempotency_key LIKE 'creator.kit_ready:%'"), 1, 'told once');
    assert.equal((await post(kitUrl + '/save', owner, { persona: 'Strong at home', intro: 'Hello', audience: 'No such niche' })).status, 400);
    assert.equal((await post(kitUrl + '/save', owner, { persona: 'Strong at home', intro: 'Hello', audience: 'Anyone' })).status, 303);
    assert.match((await get('/hub/kit', A)).html, /Strong at home/);
  });

  await t.test('a library piece from another niche opens for them, until the team hides or unpicks it', async () => {
    const add = async section => (await one(`INSERT INTO hub_items(kind,title,section,platform,item_type,body,published,media_url,media_kind) VALUES('content',$1,$2,'any','image','Words',true,$3,'image') RETURNING id`, ['Piece for ' + section, section, `/media/${'a'.repeat(40)}.png`])).id;
    const mine = await add('Parents'), other = await add('Closers');
    await post(kitUrl + '/save', owner, { persona: 'Strong at home', intro: '', audience: 'Parents' });
    assert.equal((await get('/hub/content/' + other, A)).status, 404);
    await post(kitUrl + '/pieces', owner, { ['piece_' + mine]: '1', ['piece_' + other]: '1' });
    assert.match((await get('/hub/kit', A)).html, /Piece for Closers/);
    assert.equal((await get('/hub/content/' + other, A)).status, 200);
    const p = await one('SELECT id FROM creator_kit_items WHERE hub_item_id=$1 AND removed_at IS NULL', [other]);
    await post(`${kitUrl}/${p.id}/save`, owner, { body: 'Open with your kitchen' });
    assert.match((await get('/hub/kit', A)).html, /Open with your kitchen/);
    await pool.query('UPDATE hub_items SET published=false WHERE id=$1', [other]);
    assert.doesNotMatch((await get('/hub/kit', A)).html, /Piece for Closers/);
    assert.equal((await post(kitUrl + '/pieces', owner, { ['piece_' + other]: '1' })).status, 400);
    await pool.query('UPDATE hub_items SET published=true WHERE id=$1', [other]);
    await post(kitUrl + '/pieces', owner, { ['piece_' + mine]: '1' });
    assert.equal((await get('/hub/content/' + other, A)).status, 404);
    assert.match((await get('/hub/kit', A)).html, /Piece for Parents/);
  });

  // A real app session: a sign-in link token exchanged over HTTP for a bearer token, as the phone does it.
  const phone = async who => {
    const link = token();
    await pool.query("INSERT INTO magic_links(creator_id,binding,token_hash,code_hash,expires_at) SELECT id,dashboard_token_hash,$2,'x',now()+interval '5 minutes' FROM creators WHERE id=$1", [who.id, tokenHash(link)]);
    const r = await fetch(base + '/api/m/v1/auth/exchange', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: link }) });
    const bearer = (await r.json()).session_token; assert.ok(bearer, 'signed in to the app');
    return async (route, body) => { const x = await fetch(base + '/api/m/v1' + route, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + bearer, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: x.status, text: await x.text() }; };
  };

  await t.test('with no email service the app is told another way, and no code is left waiting', async () => {
    const C = await phone(await make('nomail'));
    for (const [purpose, way] of [['payout_details', /on the website/], ['delete_account', /The team can do this/]]) {
      const r = await C('/auth/step-up', { purpose }), { error } = JSON.parse(r.text); assert.equal(r.status, 503); assert.equal(error.code, 'email_off'); assert.match(error.message, way);
    }
    assert.equal(Number((await one('SELECT count(*) n FROM mobile_step_up')).n), 0);
  });

  await t.test('an alert about a piece the team removed or hid leaves the app inbox and its count', async () => {
    const c = await make('inbox'), C = await phone(c), see = async () => JSON.parse((await C('/notifications')).text);
    const id = (await one("INSERT INTO hub_items(kind,title,platform,item_type,body,published,created_at) VALUES('content','Short lived piece','any','caption','Words',true,now()+interval '1 second') RETURNING id")).id;
    const before = await see(); assert.ok(before.items.some(i => i.title === 'Short lived piece'));
    for (const off of ['published=false', 'published=true,deleted_at=now()']) {
      await pool.query(`UPDATE hub_items SET ${off} WHERE id=$1`, [id]); const now = await see();
      assert.ok(!now.items.some(i => i.title === 'Short lived piece'), off); assert.equal(now.unread, before.unread - 1, off);
    }
  });

  await t.test('an unshared kit cannot be reached through the portal or the app API, by its creator or another', async () => {
    const c = await make('carla'), d = await make('dario'), cUrl = `/admin/creators/${c.id}/kit`, C = await phone(c), D = await phone(d), secret = 'SECRET-' + crypto.randomBytes(4).toString('hex');
    const piece = (await one(`INSERT INTO hub_items(kind,title,section,platform,item_type,body,published,media_url,media_kind) VALUES('content',$1,'Nightowls','any','image','Words',true,$2,'image') RETURNING id`, [secret + ' piece', `/media/${'b'.repeat(40)}.png`])).id;
    await post(cUrl + '/save', owner, { persona: secret + ' persona', intro: secret + ' intro', audience: 'Parents' });
    await pool.query("UPDATE creators SET audience='Parents' WHERE id=$1", [d.id]);
    for (const kind of ['idea', 'message', 'guideline']) assert.equal((await post(cUrl + '/add', owner, { kind, title: `${secret} ${kind}`, body: secret, platform: 'tiktok' })).status, 303);
    await post(cUrl + '/pieces', owner, { ['piece_' + piece]: '1' });
    await post(`/admin/creators/${c.id}/plan/add`, owner, { title: secret + ' plan', brief: secret, platform: 'tiktok' });
    const plan = (await one('SELECT id FROM plan_items WHERE creator_id=$1 AND title=$2', [c.id, secret + ' plan'])).id;
    const web = ['/hub', '/hub/kit', `/hub/kit/${c.id}`, `/hub/kit?creator=${c.id}`, '/hub/plan', `/hub/plan/${plan}`, '/hub/content', `/hub/content/${piece}`, `/admin/creators/${c.id}?tab=kit`, `/admin/creators/${c.id}/view/hub/kit`];
    const api = ['/content/mine', `/content/mine?creator_id=${c.id}`, `/content/mine/${c.id}`, '/content/kit', '/home', '/notifications'];
    const sweep = async (who, call, label) => {
      for (const u of web) { const r = await get(u, who); assert.ok(!r.html.includes(secret), `${label} portal ${u} ${r.status}`); }
      for (const u of api) { const r = await call(u); assert.ok(!r.text.includes(secret), `${label} app ${u} ${r.status}`); }
    };
    await sweep(c, C, 'own, unshared'); await sweep(d, D, 'another creator, unshared');
    assert.deepEqual(JSON.parse((await C('/content/mine')).text), { kit: null, plan: [] });
    for (const u of [`/hub/plan/${plan}`, `/hub/content/${piece}`]) assert.equal((await get(u, c)).status, 404, u);
    assert.equal((await C(`/content/kit/${piece}/posted`, { platform: 'tiktok' })).status, 404, 'cannot mark an unshared piece as posted');
    for (const u of ['/hub/kit', `/hub/plan/${plan}`]) assert.equal((await get(u)).status, 302, 'signed out ' + u);

    assert.equal((await post(cUrl + '/share', owner)).status, 303);
    const seen = JSON.parse((await C('/content/mine')).text), html = (await get('/hub/kit', c)).html;
    assert.equal(seen.kit.persona, secret + ' persona'); assert.equal(seen.kit.pieces[0].item.title, secret + ' piece'); assert.equal(seen.plan[0].title, secret + ' plan');
    for (const k of ['persona', 'intro', 'idea', 'message', 'guideline', 'piece']) assert.ok(html.includes(`${secret} ${k}`), 'shared to the portal: ' + k);
    await sweep(d, D, 'another creator, shared');
    for (const u of [`/hub/plan/${plan}`, `/hub/content/${piece}`]) assert.equal((await get(u, d)).status, 404, 'another creator ' + u);
    assert.equal((await D(`/content/kit/${piece}/posted`, { platform: 'tiktok' })).status, 404);

    const line = (await one("SELECT id FROM creator_kit_items WHERE creator_id=$1 AND kind='message'", [c.id])).id;
    await post(`${cUrl}/${line}/save`, owner, { title: 'Changed title', body: 'Changed by the team' });
    assert.equal(JSON.parse((await C('/content/mine')).text).kit.messages[0].body, 'Changed by the team'); assert.ok((await get('/hub/kit', c)).html.includes('Changed by the team'));
    await post(`${cUrl}/${line}/remove`, owner);
    assert.equal(JSON.parse((await C('/content/mine')).text).kit.messages.length, 0); assert.ok(!(await get('/hub/kit', c)).html.includes('Changed by the team'));
  });

  await t.test('the app gets the same kit and the plan, and only when signed in', async () => {
    const m = JSON.parse((await (await phone(a))('/content/mine')).text);
    assert.equal(m.kit.persona, 'Strong at home'); assert.ok(m.kit.ideas.length && m.kit.messages.length && m.kit.guidelines.length);
    assert.equal(m.kit.pieces[0].item.title, 'Piece for Parents'); assert.equal(m.plan.length, 3); assert.equal(m.plan[0].label, 'To make');
    assert.equal((await get('/api/m/v1/content/mine')).status, 401);
  });

  await t.test('view-only staff can look but not change it', async () => {
    const who = { role: 'read_only', perms: team.preset('read_only') };
    team.authorize(who, 'GET', `/admin/creators/${a.id}`);
    for (const p of ['suggest', 'share', 'save', 'pieces', 'add', '1/save', '1/remove']) assert.throws(() => team.authorize(who, 'POST', `/admin/creators/${a.id}/kit/${p}`), e => e.status === 403, p);
    assert.equal((await post(kitUrl + '/save', { ...owner, key: 'wrong' }, { persona: 'x' })).status, 403);
    assert.equal((await post(kitUrl + '/save', { cookie: '', key: '' }, { persona: 'x' })).status, 401, 'signed out');
    assert.equal((await post(kitUrl + '/save', { cookie: a.cookie, key: system.privacy.csrf(signed(a.cookie)) }, { persona: 'x' })).status, 401, 'a creator');
  });

  await t.test('a paused creator cannot be changed, and erasure removes the kit', async () => {
    await pool.query("UPDATE creators SET status='inactive' WHERE id=$1", [a.id]);
    assert.equal((await post(kitUrl + '/save', owner, { persona: 'x' })).status, 409);
    await pool.query("UPDATE creators SET status='active' WHERE id=$1", [a.id]);
    await pool.query('INSERT INTO deletion_requests(creator_id) VALUES($1)', [a.id]);
    await system.store.erase(a.id);
    assert.equal(await n('SELECT (SELECT count(*) FROM creator_kits WHERE creator_id=$1)+(SELECT count(*) FROM creator_kit_items WHERE creator_id=$1) AS n', [a.id]), 0);
  });
});
