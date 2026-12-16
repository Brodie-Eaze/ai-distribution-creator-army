// A visitor whose connection drops half way through a form must not take the app offline. A lost database still must.
const test = require('node:test'), assert = require('node:assert/strict'), http = require('node:http');
const { Pool } = require('pg');
const { createServer } = require('../backend/server');

test('a dropped connection is not a lost database', { skip: !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL not set' }, async t => {
  const schema = 'dropped_' + process.pid, control = new Pool({ connectionString: process.env.TEST_DATABASE_URL }); await control.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` }), logs = [];
  const env = { DATABASE_URL: 'postgresql://unused/test', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), ADMIN_PASSWORD: 'test-password', PUBLIC_URL: 'http://localhost' };
  const server = await createServer({ pool, env, log: l => logs.push(String(l)) }); await server.system.initial; await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise(r => server.close(r)); await pool.end(); await control.query(`DROP SCHEMA ${schema} CASCADE`); await control.end(); });
  const port = server.address().port, login = async () => (await fetch(`http://127.0.0.1:${port}/login`)).status;
  assert.equal(await login(), 200);
  for (const p of ['/login', '/api/apply', '/api/apply/media', '/api/register', '/api/m/v1/auth/request', '/hooks/stripe', '/p/_e']) await t.test(p, async () => {
    const closed = new Promise(r => server.once('request', (req, res) => res.once('close', r)));
    const q = http.request({ port, host: '127.0.0.1', agent: false, method: 'POST', path: p, headers: { 'Content-Type': p.endsWith('media') ? 'multipart/form-data; boundary=x' : 'application/json', 'Content-Length': 5000 } });
    q.on('error', () => {}); q.write('{'); setTimeout(() => q.destroy(), 60); await closed; await new Promise(r => setTimeout(r, 50));
    assert.equal(server.system.ready, true); assert.equal(await login(), 200);
  });
  assert.ok(!logs.some(l => /DATABASE_URL/.test(l)), logs.join('\n'));
  await t.test('a lost database still takes it offline, and it comes back', async () => {
    const real = server.system.store.bySession; server.system.store.bySession = async () => { throw Object.assign(new Error('x'), { code: 'ECONNRESET' }); };
    const r = await fetch(`http://127.0.0.1:${port}/hub`, { redirect: 'manual' }); server.system.store.bySession = real;
    assert.equal(r.status, 503); assert.equal(server.system.ready, false); await server.system.refresh(); assert.equal(await login(), 200);
  });
});
