const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { createServer } = require('../backend/server');
const { privacy, signSession, adminBinding, deriveKey } = require('../backend/lib/security');
const { clientIp } = require('../backend/lib/input');
const good = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-secret-'.repeat(4), ADMIN_PASSWORD: 'test-password', PUBLIC_URL: 'http://localhost' };
const applicant = { first_name: 'Pat', last_name: 'Creator', email: 'Creator@EXAMPLE.COM', phone: 'contact via profile', utm: { ad_id: 'example-ad', utm_source: 'social' }, consent: true,
  platforms: [{ name: 'Instagram', link: 'https://instagram.com/pat', audience: '1k' }] };
async function listen(t, server) {
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}
test('review 15 Dec, finding 5: password sign-in runs scrypt for an unknown email as for a creator', async t => {
  const hub = require('../backend/lib/hub');
  const stored = hub.hashPassword('right-password-1');
  const storeWith = found => ({ pool: { query: async () => ({ rows: found ? [{ id: 1, password_hash: stored }] : [] }) }, privacy: { email: e => 'h:' + e }, decode: c => c });
  const calls = t.mock.method(crypto, 'scryptSync');
  assert.equal(await hub.login(storeWith(true), 'pat@example.com', 'wrong-password'), null);
  const creator = calls.mock.callCount();
  assert.equal(await hub.login(storeWith(false), 'nobody@example.com', 'wrong-password'), null);
  assert.equal(calls.mock.callCount() - creator, creator, 'a stranger costs the same one scrypt as a creator');
  assert.equal(creator, 1);
});
test('IP uses the proxy-appended right-most entry with a socket fallback', () => {
  assert.equal(clientIp({ headers: { 'x-forwarded-for': 'spoof, 192.0.2.8' }, socket: { remoteAddress: '127.0.0.1' } }), '192.0.2.8');
  assert.equal(clientIp({ headers: {}, socket: { remoteAddress: '127.0.0.1' } }), '127.0.0.1');
});
test('session, csrf, email and ip use separate derived keys; admin binding is keyed', () => {
  const hmac = (key, value, encoding = 'hex') => crypto.createHmac('sha256', key).update(value).digest(encoding);
  assert.equal(adminBinding(good), hmac(good.HMAC_KEY, 'admin:' + good.ADMIN_PASSWORD));
  const p = privacy(good);
  for (const purpose of ['email', 'ip', 'csrf']) assert.equal(p[purpose]('same'), hmac(deriveKey(good.HMAC_KEY, purpose), 'same'));
  const signed = signSession({ role: 'admin' }, good.HMAC_KEY, 1000), body = signed.split('.')[0];
  assert.equal(signed.split('.')[1], hmac(deriveKey(good.HMAC_KEY, 'session'), body, 'base64url'));
  assert.equal(new Set(['email', 'ip', 'csrf', 'session'].map(purpose => deriveKey(good.HMAC_KEY, purpose).toString('hex'))).size, 4);
});
test('AES-GCM authenticates the table and column as associated data', () => {
  const p = privacy(good), enc = p.encrypt('private', 'applications.payload_enc');
  assert.equal(p.decrypt(enc, 'applications.payload_enc'), 'private');
  assert.throws(() => p.decrypt(enc, 'registrations.payload_enc'));
  assert.throws(() => p.encrypt('private'));
});
test('missing or invalid configuration preserves the landing page; apply never relays to GHL without the relay setting read as on', async t => {
  let hookStatus = 200; const payloads = [];
  const hook = http.createServer(async (req, res) => { const chunks = []; for await (const c of req) chunks.push(c); payloads.push(JSON.parse(Buffer.concat(chunks))); res.writeHead(hookStatus).end(); });
  const hookBase = await listen(t, hook);
  for (const key of ['DATABASE_URL', 'DATA_KEY', 'HMAC_KEY', 'ADMIN_PASSWORD', 'PUBLIC_URL']) {
    for (const value of ['', key === 'DATABASE_URL' || key === 'PUBLIC_URL' ? 'invalid-url' : key === 'DATA_KEY' ? 'invalid-key' : ' ']) {
      const logs = [], env = { ...good, [key]: value, GHL_HOOK: hookBase };
      const server = await createServer({ env, log: line => logs.push(line) }), base = await listen(t, server);
      await server.system?.initial;
      assert.equal((await fetch(base)).status, 200);
      for (const path of ['/c', '/w/', '/admin', '/start/x', '/me/x', '/api/register', '/hooks/stripe']) assert.equal((await fetch(base + path, { redirect: 'manual' })).status, 503, `${key}: ${path}`);
      assert.equal((await fetch(base + '/c/example', { redirect: 'manual' })).headers.get('location'), '/');
      const apply = () => fetch(base + '/api/apply', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://alternate.up.railway.app' }, body: JSON.stringify(applicant) });
      // The relay setting cannot be read without the database, so nothing goes to GHL and the form says to try again.
      assert.equal((await apply()).status, 503);
      env.GHL_HOOK = ''; assert.equal((await apply()).status, 503);
      assert.ok(logs.some(line => line.includes(key)), logs.join('\n'));
      assert.equal(logs.filter(line => line === 'stripe: STRIPE_WEBHOOK_SECRET not set').length, 1);
      assert.ok(!logs.join('\n').includes(good.DATA_KEY));
    }
  }
  assert.equal(payloads.length, 0, 'nothing was posted to GHL');
});
// What pg answers on an empty database that this stand-in needs: the lock question gets a row, a query with no rows gets none.
const answer = sql => /AS ok$/.test(sql) ? { rows: [{ ok: true }], rowCount: 1 } : { rows: [], rowCount: 0 };
test('DB and migration failure do not delay listening; background retry enables routes', async t => {
  let failed = true, connections = 0;
  const pool = { async query(sql) { return (await this.connect()).query(sql); }, async connect() { connections++; if (failed) throw Object.assign(new Error('sensitive details'), { code: 'ECONNREFUSED' }); return { on() {}, async query(sql) { return answer(String(sql.text || sql)); }, release() {} }; } };
  const logs = [], server = await createServer({ pool, env: good, log: line => logs.push(line) }), base = await listen(t, server);
  await server.system?.initial;
  assert.equal((await fetch(base)).status, 200);
  assert.equal((await fetch(base + '/admin')).status, 503);
  assert.equal(server.system.retryInterval, 30000);
  failed = false; await server.system.refresh();
  assert.equal(server.system.ready, true); assert.ok(connections >= 2);
  assert.match(await (await fetch(base + '/admin')).text(), /Admin sign in/);
  assert.ok(!logs.join('\n').includes('sensitive'));
});
test('migration errors keep HTTP available and retries use the 30-second timer', async t => {
  const { runtime } = require('../backend/lib/runtime');
  const logs = []; let attempts = 0, migrationFails = true;
  const pool = { async query(sql) { return (await this.connect()).query(sql); }, async connect() { attempts++; return { on() {}, async query(sql) {
    if (migrationFails && sql.startsWith('CREATE TABLE')) throw Object.assign(new Error('secret migration SQL'), { code: '42703' });
    return answer(String(sql.text || sql));
  }, release() {} }; } };
  const timers = [];
  t.mock.method(global, 'setInterval', (callback, ms) => { timers.push({ callback, ms }); return { unref() {} }; });
  t.mock.method(global, 'clearInterval', () => {});
  const env = { ...good, PUBLIC_URL: 'HTTP://localhost/' };
  const state = runtime(pool, env, line => logs.push(line)); t.after(() => state.close());
  await state.initial; assert.equal(state.ready, false);
  const first = attempts; migrationFails = false;
  await timers.find(timer => timer.ms === 30000).callback(); assert.equal(state.ready, true); assert.ok(attempts > first);
  assert.ok(timers.some(timer => timer.ms === 900000)); assert.equal(env.PUBLIC_URL, 'http://localhost');
  assert.equal(logs.length, 1); assert.ok(logs[0].includes('DATABASE_URL')); assert.ok(!logs[0].includes('secret'));
});
test('HTTP starts while a DB connection is still pending', async t => {
  let reject; const pool = { connect: () => new Promise((_, no) => { reject = no; }) };
  const server = await createServer({ pool, env: good, log: () => {} }), base = await listen(t, server);
  assert.equal((await fetch(base)).status, 200);
  assert.equal((await fetch(base + '/api/register', { method: 'POST', body: '{}' })).status, 503);
  reject(new Error('database unavailable')); await server.system.initial;
});
const { spawnSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const localPostgres = spawnSync('initdb', ['--version']).status === 0;
test('Postgres startup failure still stops the cluster and removes its temporary directory', { skip: !localPostgres || !!process.env.TEST_DATABASE_URL }, t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-cleanup-check-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const ctl = spawnSync('which', ['pg_ctl'], { encoding: 'utf8' }).stdout.trim();
  fs.writeFileSync(path.join(folder, 'pg_ctl'), `#!${process.execPath}\nconst { spawnSync } = require('node:child_process');\nconst args = process.argv.slice(2);\nconst result = spawnSync(${JSON.stringify(ctl)}, args, { stdio: 'inherit' });\nprocess.exit(args.includes('start') && result.status === 0 ? 7 : result.status ?? 1);\n`, { mode: 0o700 });
  const childEnv = { ...process.env, TMPDIR: folder, PATH: folder + path.delimiter + process.env.PATH }; delete childEnv.NODE_TEST_CONTEXT;
  const child = spawnSync(process.execPath, ['--test', path.join(__dirname, 'system.test.js')], { env: childEnv, encoding: 'utf8', timeout: 20000 });
  assert.equal(child.status, 1, child.stdout + child.stderr); assert.match(child.stdout, /Command failed.*pg_ctl/);
  assert.deepEqual(fs.readdirSync(folder), ['pg_ctl']);
});
