// Applicant files: what an application names is always here, nobody can tell who applied before, and nothing is ever deleted. Made-up files only.
const test = require('node:test'), assert = require('node:assert/strict'), { fork, spawnSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const { Pool } = require('pg');
const plans = require('../backend/lib/plans');
const settings = dir => ({ DATABASE_URL: 'postgresql://unused/test', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), ADMIN_PASSWORD: 'test-password', PUBLIC_URL: 'http://localhost', UPLOADS_DIR: dir });
const poolFor = schema => new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });

// Run as a child: one more server process on the same folder and database.
if (process.argv[2] === 'serve') (async () => {
  const s = await require('../backend/server').createServer({ pool: poolFor(process.argv[4]), env: settings(process.argv[3]), log: () => {} }); await s.system.initial;
  process.on('message', async () => { await plans.expire(s.system); process.send('done'); }); s.listen(0, '127.0.0.1', () => process.send({ port: s.address().port }));
})();
else test('the application and its files', { skip: !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL not set' }, async t => {
  const schema = 'folio_' + process.pid, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-')), control = new Pool({ connectionString: process.env.TEST_DATABASE_URL }); await control.query(`CREATE SCHEMA ${schema}`);
  const pool = poolFor(schema), env = settings(dir), server = await require('../backend/server').createServer({ pool, env, log: () => {} }); await server.system.initial; await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); await pool.end(); await control.query(`DROP SCHEMA ${schema} CASCADE`); await control.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`, K = dir + '/portfolio', never = 'a'.repeat(40) + '.mp4'; let ip = 0;
  const video = n => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.from(`made up file ${n}`), Buffer.alloc(300000, n)]);
  const send = async n => { const f = new FormData(); f.set('media', new Blob([video(n)]), 'a.mp4'); const r = await fetch(base + '/api/apply/media', { method: 'POST', body: f, headers: { 'X-Real-IP': '10.1.0.' + ++ip } }); assert.equal(r.status, 200); return (await r.json()).name; };
  const apply = async (who, portfolio) => { const r = await fetch(base + '/api/apply', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Real-IP': '10.2.0.' + ++ip }, body: JSON.stringify({ first_name: 'T', last_name: 'T', email: `${who}@example.test`, phone: '0400123456', consent: true, platforms: [{ name: 'TikTok', link: 'https://tiktok.com/@x', audience: '1k' }], portfolio }) }); const headers = Object.fromEntries(r.headers); delete headers.date; return { status: r.status, headers, body: await r.text() }; };
  const saved = async who => (await server.system.store.applications()).filter(a => a.data.email === `${who}@example.test`).map(a => a.data.portfolio), whole = (name, n) => assert.ok(fs.readFileSync(`${K}/${name}`).equals(video(n)));

  const [a, b, left] = [await send(1), await send(2), await send(3)]; assert.equal(await send(2), b, 'sent twice, kept once');
  // Live keeps them in portfolio and looks nowhere else, so this folder must not change: a roll back would lose sight of them.
  assert.deepEqual(fs.readdirSync(dir), ['portfolio']); assert.deepEqual(fs.readdirSync(K).sort(), [a, b, left].sort());
  assert.equal((await apply('ana', [a, b])).status, 200); assert.deepEqual(await saved('ana'), [[a, b]]); whole(a, 1); whole(b, 2);
  const no = await apply('ben', [a, never]); assert.equal(no.status, 410); assert.deepEqual(JSON.parse(no.body), { error: 'files', missing: [never] }); assert.deepEqual(await saved('ben'), [], 'nothing is saved without its files');
  assert.equal((await apply('ana', [a, b])).status, 200, 'the answer was lost and the form is sent again'); assert.deepEqual(await saved('ana'), [[a, b]]);

  await t.test('nobody can tell from the answer who has applied before', async () => {
    const count = async () => (await pool.query('SELECT count(*)::int n FROM applications')).rows[0].n, was = await count(); let n = 10;
    for (const files of [() => [], async () => [await send(++n)], () => [a], () => [never], async () => [await send(++n), never]]) {
      const fresh = await apply('new' + ++n, await files()), again = await apply('ana', await files()); assert.deepEqual(again, fresh); assert.ok([200, 410].includes(fresh.status));
    }
    assert.equal(await count(), was + 3, 'three new people got in, the repeats and the missing files saved nothing'); assert.deepEqual(await saved('ana'), [[a, b]], 'the first application is untouched');
  });
  await t.test('a disk problem is not reported as missing files', async () => { fs.renameSync(K, K + '-away'); fs.writeFileSync(K, ''); const r = await apply('cat', [a]); fs.rmSync(K); fs.renameSync(K + '-away', K); assert.equal(r.status, 500); assert.deepEqual(await saved('cat'), []); });
  await t.test('a half written file left by a crash of an older release is made whole when sent again', async () => { const name = await send(40); fs.truncateSync(`${K}/${name}`, 1000); assert.equal(await send(40), name); whole(name, 40); });

  await t.test('an upload still arriving is never touched by another process, and a crash leaves its file alone', async () => {
    const start = () => new Promise(r => { const c = fork(__filename, ['serve', dir, schema]); c.once('message', m => r({ c, port: m.port })); }), hourly = p => new Promise(r => { p.c.once('message', r); p.c.send('now'); }), parts = () => fs.readdirSync(K).filter(f => f.endsWith('.part'));
    const until = async f => { for (let i = 0; i < 300 && !f(); i++) await new Promise(r => setTimeout(r, 20)); assert.ok(f()); }, age = f => fs.utimesSync(`${K}/${f}`, 1, 1);
    const begin = (port, n, who) => { const body = Buffer.concat([Buffer.from('--XbX\r\nContent-Disposition: form-data; name="media"; filename="a.mp4"\r\n\r\n'), video(n), Buffer.from('\r\n--XbX--\r\n')]), q = http.request({ port, host: '127.0.0.1', agent: false, method: 'POST', path: '/api/apply/media', headers: { 'X-Real-IP': who, 'Content-Type': 'multipart/form-data; boundary=XbX', 'Content-Length': body.length } }); const answer = new Promise(r => { q.on('error', () => r(null)); q.on('response', x => { let s = ''; x.on('data', c => s += c); x.on('end', () => r(JSON.parse(s))); }); }); q.write(body.subarray(0, 150000)); return { answer, finish: () => q.end(body.subarray(150000)) }; };
    const one = await start(), two = await start(); t.after(() => { one.c.kill('SIGKILL'); two.c.kill('SIGKILL'); });
    const up = begin(one.port, 7, '10.3.0.1'); await until(() => parts().length === 1); age(parts()[0]); one.c.kill('SIGSTOP'); await hourly(two); assert.equal(parts().length, 1); one.c.kill('SIGCONT');
    up.finish(); const { name } = await up.answer; whole(name, 7); assert.deepEqual(parts(), []); assert.equal((await apply('fay', [name])).status, 200); assert.deepEqual(await saved('fay'), [[name]]);
    const dead = begin(one.port, 8, '10.3.0.2'); await until(() => parts().length === 1); one.c.kill('SIGKILL'); assert.equal(await dead.answer, null); const stray = parts()[0]; age(stray); await hourly(two); assert.deepEqual(parts(), [stray], 'left for a person to decide');
    const again = begin(two.port, 8, '10.3.0.2'); again.finish(); whole((await again.answer).name, 8); assert.deepEqual(parts(), [stray]);
  });

  await t.test('the storage count gives totals only and changes nothing', async () => {
    const url = new URL(process.env.TEST_DATABASE_URL), run = () => spawnSync(process.execPath, [path.join(__dirname, '../scripts/portfolio-storage.js')], { encoding: 'utf8', env: { PATH: process.env.PATH, NODE_PATH: process.env.NODE_PATH, ...env, DATABASE_URL: url.href } });
    await control.query(`ALTER ROLE ${url.username} IN DATABASE ${url.pathname.slice(1)} SET search_path=${schema}`);
    try {
      const look = () => fs.readdirSync(K).sort().map(f => f + fs.statSync(`${K}/${f}`).mtimeMs).join(), before = look(), used = new Set((await server.system.store.applications()).flatMap(x => x.data.portfolio)), all = fs.readdirSync(K).filter(f => !f.endsWith('.part'));
      const r = run(); assert.equal(r.status, 0, r.stderr); const n = [...r.stdout.matchAll(/^(Named by a saved application|Not named by a saved application|Unfinished): (\d+) files, \d+\.\d MB$/gm)].map(m => +m[2]);
      assert.deepEqual(n, [all.filter(f => used.has(f)).length, all.filter(f => !used.has(f)).length, 1]); assert.ok(n[1] > 0); assert.equal(r.stdout.trim().split('\n').length, 3); assert.doesNotMatch(r.stdout, /[a-f0-9]{40}|@/); assert.equal(look(), before);
      await pool.query("UPDATE applications SET payload_enc='broken' WHERE id=(SELECT max(id) FROM applications)"); const bad = run(); assert.equal(bad.status, 1); assert.equal(bad.stdout, '');
    } finally { await control.query(`ALTER ROLE ${url.username} IN DATABASE ${url.pathname.slice(1)} RESET search_path`); }
  });
});
