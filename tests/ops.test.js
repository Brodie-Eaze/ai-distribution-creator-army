// Operations: /healthz and the ops alerts (failed jobs, failed webhooks, money anomalies, Stripe webhook problems).
// Own database, same setup as money-v2.test.js. No outbound calls.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate } = require('../backend/lib/db');
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const ops = require('../backend/lib/ops');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

test('ops: health and alerts', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool;
  const schema = 'ops_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-ops-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool);
  const env = { DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'ops-test-key-'.repeat(3), PUBLIC_URL: 'http://localhost' };
  const p = privacy(env), store = new Store(pool, p);
  const system = { pool, privacy: p, env, ready: true, startedAt: Date.now(), lastTickAt: null, log: () => {} };
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const alerts = async () => (await pool.query('SELECT idempotency_key,severity,body_enc FROM owner_alerts ORDER BY id')).rows;

  await t.test('health: ok with a fresh scheduler, 503 shape when the tick is stale or the database is not ready', async () => {
    const h = await ops.health(system);
    assert.equal(h.ok, true); assert.equal(h.db.ok, true); assert.deepEqual(h.jobs, { overdue: 0, failed_24h: 0 });
    await pool.query("INSERT INTO jobs(kind,key,run_at) VALUES('ghl_sync','late-1',now() - interval '1 hour')");
    assert.equal((await ops.health(system)).jobs.overdue, 1, 'a late job is reported');
    assert.equal((await ops.health(system)).ok, true, 'a late job alone does not fail health');
    assert.equal((await ops.health({ ...system, lastTickAt: Date.now() - ops.TICK_STALE_MS - 1000 })).ok, false, 'a stale tick fails health');
    const down = await ops.health({ ...system, ready: false });
    assert.equal(down.ok, false); assert.equal(down.db.ok, false);
    assert.doesNotMatch(JSON.stringify(h), /postgres|@|key/i, 'no connection details in the answer');
  });

  await t.test('alerts: failed job, failed webhook, commission above its sale, stale fee; once per period; no personal data', async () => {
    const c = (await store.approve((await store.apply(cleanApplication({ first_name: 'Ops', last_name: 'Creator', phone: '0400123456', consent: true, email: 'ops@example.test',
      platforms: [{ name: 'Instagram', link: 'https://instagram.com/ops', audience: '1k to 10k' }] }), 'ip')).id)).creator;
    const pay = await row(`INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,fee_pending,status) VALUES('ch_ops',$1,10000,300,9700,'aud',now() - interval '3 days',true,'seat') RETURNING id`, [p.email('buyer@example.test')]);
    await pool.query('INSERT INTO commissions(payment_id,creator_id,amount,ts,rate_bp) VALUES($1,$2,9800,now(),500)', [pay.id, c.id]);
    await pool.query("INSERT INTO jobs(kind,key,run_at,status,updated_at) VALUES('zoom_register','failed-1',now(),'failed',now())");
    const ep = await row("INSERT INTO webhook_endpoints(name,url,secret_enc) VALUES('ops','https://example.test/hook',$1) RETURNING id", [p.encrypt('s', 'webhook_endpoints.secret')]);
    await pool.query("INSERT INTO webhook_deliveries(endpoint_id,idempotency_key,body_enc,status) VALUES($1,'ops-d1','v2:x','failed')", [ep.id]);
    const now = new Date();
    const raised = await ops.alertsPass(system, now);
    assert.ok(raised.some(k => k.startsWith('ops-job-failed:zoom_register:')), raised.join());
    assert.ok(raised.some(k => k.startsWith('ops-money-over-net:')));
    assert.ok(raised.some(k => k.startsWith('ops-money-fee-pending:')));
    assert.ok(raised.some(k => k.startsWith('ops-webhook-failed:')));
    assert.equal((await alerts()).find(a => a.idempotency_key.startsWith('ops-money-over-net')).severity, 'page', 'money over the sale pages the owner');
    assert.deepEqual(await ops.alertsPass(system, new Date(+now + 60000)), [], 'skipped inside 10 minutes');
    assert.deepEqual(await ops.alertsPass(system, new Date(+now + 11 * 60000)).then(r => r.filter(k => k.startsWith('ops-money'))), [], 'same day: no repeat');
    for (const a of await alerts()) assert.doesNotMatch(p.decrypt(a.body_enc, 'owner_alerts.body'), /@|Ops Creator/);
  });

  await t.test('stripe problems: one alert per kind per hour, nothing when the system is not ready', async () => {
    const at = new Date('2026-12-14T03:10:00Z');
    assert.equal(await ops.stripeProblem({ ...system, ready: false }, 'failed', at), false);
    assert.equal(await ops.stripeProblem(system, 'signature', at), true);
    assert.equal(await ops.stripeProblem(system, 'signature', new Date(+at + 60000)), false, 'same hour');
    assert.equal(await ops.stripeProblem(system, 'failed', at), true);
    const keys = (await alerts()).map(a => a.idempotency_key).filter(k => k.startsWith('ops-stripe'));
    assert.deepEqual(keys.sort(), ['ops-stripe-failed:2026-12-14T03', 'ops-stripe-signature:2026-12-14T03']);
  });
});
