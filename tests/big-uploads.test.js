// Big creator uploads over real HTTP, with made-up creators: the limit, a dropped connection, a retry, places, a full disk and leftovers.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto');
const { Pool } = require('pg');
const { Readable } = require('node:stream');
const { createServer } = require('../backend/server'), uploads = require('../backend/lib/uploads'), plans = require('../backend/lib/plans');
const { Store } = require('../backend/lib/store'), { cleanApplication } = require('../backend/lib/input');
const creatorSession = require('./creator-session');
const MB = 1024 * 1024, HEAD = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom')]);
const video = (size, seed = 1) => { const b = Buffer.alloc(size, seed); HEAD.copy(b); return b; };
const body = (file, fields, b = 'XbX') => Buffer.concat([...Object.entries(fields).map(([k, v]) => Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)), Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="media"; filename="a.mp4"\r\n\r\n`), file, Buffer.from(`\r\n--${b}--\r\n`)]);

test('reading an upload to disk', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'up-')), env = { UPLOADS_DIR: dir }, left = () => fs.existsSync(dir + '/drafts') ? fs.readdirSync(dir + '/drafts') : [];
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const asReq = (buf, step, type = 'multipart/form-data; boundary=XbX') => { const r = Readable.from((function* () { for (let i = 0; i < buf.length; i += step) yield buf.subarray(i, i + step); })(), { objectMode: false }); r.headers = { 'content-type': type }; return r; };
  // The file holds near misses of the boundary, and the pieces cut it, the headers and a two byte letter in every place.
  const file = Buffer.concat([video(40), Buffer.from('\r\n--XbY\r\n--Xb\r\n\r\n--'), Buffer.from([0, 255, 13, 10])]), whole = body(file, { csrf: 'k', caption: 'Café\r\nline two', fixed_0: 'on' });
  for (const step of [1, 2, 3, 7, 64, whole.length]) {
    const r = await uploads.receive(asReq(whole, step), env, 'drafts'); await r.media.keep(); await r.drop();
    assert.deepEqual({ ...r.fields }, { csrf: 'k', caption: 'Café\r\nline two', fixed_0: 'on' }); assert.equal(r.media.kind, 'video');
    assert.equal(r.media.url, `/drafts/${crypto.createHash('sha256').update(file).digest('hex').slice(0, 40)}.mp4`); assert.ok(fs.readFileSync(dir + r.media.url).equals(file)); assert.equal(left().length, 1);
    fs.rmSync(dir + r.media.url);
  }
  const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => ['fixed_' + i, 'on'])); const r = await uploads.receive(asReq(body(file, many), 64), env, 'drafts'); assert.equal(Object.keys(r.fields).length, 60); await r.drop();
  const bad = async (buf, status, type) => assert.rejects(uploads.receive(asReq(buf, 50, type), env, 'drafts'), { status });
  await bad(whole.subarray(0, whole.length - 9), 400); await bad(body(Buffer.from('%PDF-1.7 not a video at all'), {}), 400); await bad(body(file, { caption: 'x'.repeat(400000) }), 413); await bad(whole, 400, 'multipart/form-data'); await bad(Buffer.from('nothing like a form, and long enough to look at twice over'), 400);
  await bad(Buffer.concat([body(file, {}).subarray(0, -7), Buffer.from('\r\n'), body(file, {})]), 400);
  await t.test('a full disk is refused before and during, and leaves nothing', async t2 => {
    t2.mock.method(fsp, 'statfs', async () => ({ bavail: 100, bsize: MB })); await bad(whole, 503); t2.mock.restoreAll();
    const open = fsp.open; t2.mock.method(fsp, 'open', async (...a) => { const h = await open(...a); h.writeFile = async () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); }; return h; }); await bad(whole, 503); t2.mock.restoreAll();
  });
  await t.test('a sender who goes quiet is let go', async () => {
    const r = new Readable({ read() {} }); r.headers = { 'content-type': 'multipart/form-data; boundary=XbX' }; r.push(whole.subarray(0, 200));
    await assert.rejects(uploads.receive(r, env, 'drafts', 50), { status: 400 }); assert.ok(r.destroyed);
  });
  assert.deepEqual(left(), [], 'nothing refused is left behind');
  // Half a file under the real name, from before, is put right by sending it again.
  const small = video(5000, 7), name = crypto.createHash('sha256').update(small).digest('hex').slice(0, 40) + '.mp4'; fs.mkdirSync(dir + '/media', { recursive: true }); fs.writeFileSync(`${dir}/media/${name}`, 'half');
  await uploads.saveMedia(env, small); assert.ok(fs.readFileSync(`${dir}/media/${name}`).equals(small)); assert.deepEqual(fs.readdirSync(dir + '/media'), [name]);
});

test('big creator uploads over HTTP', { skip: !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL not set' }, async t => {
  const schema = 'big_' + process.pid, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'big-')), control = new Pool({ connectionString: process.env.TEST_DATABASE_URL }); await control.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });
  const env = { DATABASE_URL: 'postgresql://unused/test', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), ADMIN_PASSWORD: 'test-password', PUBLIC_URL: 'http://localhost', UPLOADS_DIR: dir }, logs = [];
  const server = await createServer({ pool, env, log: l => logs.push(String(l)) }); await server.system.initial; await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); await pool.end(); await control.query(`DROP SCHEMA ${schema} CASCADE`); await control.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  const port = server.address().port, store = new Store(pool, server.system.privacy), n = async () => (await pool.query('SELECT count(*)::int n FROM plan_drafts')).rows[0].n;
  const files = () => fs.existsSync(dir + '/drafts') ? fs.readdirSync(dir + '/drafts') : [], until = async f => { for (let i = 0; i < 200 && !await f(); i++) await new Promise(r => setTimeout(r, 20)); assert.ok(await f()); };
  const make = async name => {
    const r = await store.approve((await store.apply(cleanApplication({ first_name: name, last_name: 'T', email: `${name}@example.test`, phone: '0400123456', consent: true, platforms: [{ name: 'TikTok', link: 'https://tiktok.com/@x', audience: '1k' }] }), 'ip')).id);
    await pool.query('UPDATE creators SET agreement_accepted_at=now(),quiz_passed_at=now() WHERE id=$1', [r.creator.id]); const cookie = await creatorSession(pool, env, r.dashboard);
    const items = []; for (let i = 0; i < 3; i++) items.push((await pool.query("INSERT INTO plan_items(creator_id,title,brief,platform,sent_at) VALUES($1,'t','b','tiktok',now()) RETURNING id", [r.creator.id])).rows[0].id);
    return { cookie, items, key: server.system.privacy.csrf(decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1))) };
  };
  const open = (who, item, length) => http.request({ port, host: '127.0.0.1', agent: false, method: 'POST', path: `/hub/plan/${item}/draft`, headers: { Cookie: who.cookie, Accept: 'application/json', 'Content-Type': 'multipart/form-data; boundary=XbX', ...(length ? { 'Content-Length': length } : {}) } });
  const send = (who, item, buf, stated = true) => new Promise((ok, no) => { const q = open(who, item, stated && buf.length); q.on('error', no); q.on('response', r => { let s = ''; r.on('data', c => s += c); r.on('end', () => ok({ status: r.statusCode, text: s })); }); q.end(buf); });
  const hold = async (who, item) => { const q = open(who, item, 50 * MB); q.on('error', () => {}); const was = files().length; q.write(body(video(MB), { csrf: who.key, caption: 'c' }).subarray(0, MB)); await until(() => files().length === was + 1); return q; };
  const [ana, ben, cal, dee] = [await make('ana'), await make('ben'), await make('cal'), await make('dee')], form = (who, size, seed) => body(video(size, seed), { csrf: who.key, caption: 'c' });

  await t.test('a dropped connection never takes the app offline, signed in or not', async () => {
    for (const p of ['/api/apply', '/api/apply/media', '/login', '/api/m/v1/auth/request', '/hooks/stripe']) {
      const q = http.request({ port, host: '127.0.0.1', agent: false, method: 'POST', path: p, headers: { 'Content-Type': p.endsWith('media') ? 'multipart/form-data; boundary=x' : 'application/json', 'Content-Length': 5000 } }); q.on('error', () => {});
      const seen = new Promise(r => server.once('request', (req, res) => res.once('close', r))); q.write('{'); setTimeout(() => q.destroy(), 60); await seen; await new Promise(r => setTimeout(r, 20));
      assert.equal(server.system.ready, true, p); assert.equal((await fetch(`http://127.0.0.1:${port}/login`)).status, 200, p);
    }
    const q = await hold(ana, ana.items[0]); q.destroy(); await until(() => !files().length);
    assert.equal(server.system.ready, true); assert.equal(await n(), 0); assert.ok(!logs.some(l => /DATABASE_URL/.test(l)), logs.join('\n'));
    assert.equal((await send(ana, ana.items[0], form(ana, MB))).status, 303, 'the retry goes in'); assert.equal(await n(), 1); assert.equal(files().length, 1);
  });
  await t.test('a lost database still does', async t2 => {
    t2.mock.method(server.system.store, 'bySession', async () => { throw Object.assign(new Error('x'), { code: 'ECONNRESET', database: true }); });
    assert.equal((await send(ben, ben.items[0], form(ben, 100))).status, 503); assert.equal(server.system.ready, false); t2.mock.restoreAll(); await server.system.refresh(); assert.equal(server.system.ready, true);
  });
  await t.test('exactly 100 MB goes in whole, one byte more does not', async () => {
    const was = files().length, r = await send(ben, ben.items[0], form(ben, 100 * MB, 2)); assert.equal(r.status, 303, r.text);
    const f = (await pool.query('SELECT file FROM plan_drafts ORDER BY id DESC LIMIT 1')).rows[0].file; assert.equal(fs.statSync(`${dir}/drafts/${f}`).size, 100 * MB); assert.equal(f.slice(0, 40), crypto.createHash('sha256').update(video(100 * MB, 2)).digest('hex').slice(0, 40));
    for (const stated of [true, false]) { const o = await send(ben, ben.items[1], form(ben, 100 * MB + 1, 3), stated); assert.equal(o.status, 413); assert.match(o.text, /up to 100 MB/); }
    assert.equal(files().length, was + 1); assert.equal(await n(), 2);
  });
  await t.test('one at a time each, three in all, and a place comes back', async () => {
    const held = [await hold(ana, ana.items[1])], twice = await send(ana, ana.items[2], form(ana, 100)); assert.equal(twice.status, 409); assert.match(twice.text, /still coming in/);
    held.push(await hold(ben, ben.items[1]), await hold(cal, cal.items[0])); const full = await send(dee, dee.items[0], form(dee, 100)); assert.equal(full.status, 503); assert.match(full.text, /Other uploads/); assert.equal(server.system.ready, true);
    for (const q of held) q.destroy(); await until(() => !files().some(f => f.endsWith('.part')));
    assert.equal((await send(dee, dee.items[0], form(dee, 100, 5))).status, 303);
  });
  await t.test('applicant files: the same limits with no sign in', async () => {
    const folio = () => fs.existsSync(dir + '/portfolio') ? fs.readdirSync(dir + '/portfolio') : [];
    const ask = (ip, length, type = 'multipart/form-data; boundary=XbX') => http.request({ port, host: '127.0.0.1', agent: false, method: 'POST', path: '/api/apply/media', headers: { 'X-Real-IP': ip, 'Content-Type': type, ...(length ? { 'Content-Length': length } : {}) } });
    const give = (ip, buf, stated = true, type) => new Promise((ok, no) => { const q = ask(ip, stated && buf.length, type); q.on('error', no); q.on('response', r => { let s = ''; r.on('data', c => s += c); r.on('end', () => ok({ status: r.statusCode, text: s })); }); q.end(buf); });
    const r = await give('10.0.0.1', body(video(100 * MB, 2), {})); assert.equal(r.status, 200); const { name, kind } = JSON.parse(r.text); assert.equal(kind, 'video'); assert.equal(fs.statSync(`${dir}/portfolio/${name}`).size, 100 * MB);
    for (const stated of [true, false]) assert.equal((await give('10.0.0.1', body(video(100 * MB + 1, 3), {}), stated)).status, 413);
    const big = await new Promise(ok => { const q = ask('10.0.0.1', 300 * MB); q.on('error', () => {}); q.on('response', x => { ok(x.statusCode); q.destroy(); }); q.write('--XbX'); }); assert.equal(big, 413, 'refused before it is read');
    assert.equal((await give('10.0.0.1', body(Buffer.from('%PDF-1.7 not a video at all'), {}))).status, 400); assert.equal((await give('10.0.0.1', body(Buffer.alloc(0), {}))).status, 400); assert.equal((await give('10.0.0.1', Buffer.from('{}'), true, 'application/json')).status, 400);
    const held = []; for (let i = 1; i <= 6; i++) { const q = ask('10.0.1.' + i, 50 * MB); q.on('error', () => {}); const was = folio().length; q.write(body(video(MB), {}).subarray(0, MB)); await until(() => folio().length === was + 1); held.push(q); if (i === 1) assert.equal((await give('10.0.1.1', body(video(100, 9), {}))).status, 503, 'one at a time each'); }
    assert.equal((await give('10.0.2.1', body(video(100, 9), {}))).status, 503, 'six in all'); assert.equal((await send(dee, dee.items[2], form(dee, 100, 11))).status, 303, 'creators have their own places'); assert.equal(server.system.ready, true);
    for (const q of held) q.destroy(); await until(() => folio().length === 1); assert.equal((await give('10.0.1.1', body(video(100, 9), {}))).status, 200);
    // The limit of 30 in ten minutes counts files that were let in, not the ones told to wait.
    const codes = []; for (let i = 0; i < 31; i++) codes.push((await give('10.0.3.1', body(video(100, 9), {}))).status); assert.deepEqual([codes.slice(0, 30).every(c => c === 200), codes[30]], [true, 429]);
    assert.deepEqual(folio().filter(f => f.endsWith('.part')), []);
  });
  await t.test('a draft is never saved without its file', async t2 => {
    const was = await n(), kept = files().length; t2.mock.method(fsp, 'rename', async () => { throw Object.assign(new Error('x'), { code: 'EIO' }); });
    assert.equal((await send(cal, cal.items[1], form(cal, 100, 6))).status, 500); t2.mock.restoreAll(); assert.equal(await n(), was); assert.equal(files().length, kept); assert.equal(server.system.ready, true);
    assert.equal((await send(cal, cal.items[1], form(cal, 100, 6))).status, 303);
    assert.equal((await send(dee, dee.items[1], body(video(100, 8), { csrf: 'f'.repeat(64), caption: 'c' }))).status, 403); assert.equal(files().length, kept + 1, 'a refused form leaves no file');
    await plans.expire(server.system); assert.equal(files().length, kept + 1);
  });
});
