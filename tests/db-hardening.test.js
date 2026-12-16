const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { migrate, poolConfig } = require('../backend/lib/db');
const check = require('../scripts/db-check');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

test('pool config: safe defaults, bounded overrides, bad values ignored', () => {
  const d = poolConfig({ DATABASE_URL: 'postgres://x' });
  assert.equal(d.max, 10); assert.equal(d.query_timeout, 5000); assert.equal(d.statement_timeout, 10000);
  assert.equal(d.idle_in_transaction_session_timeout, 30000); assert.equal(d.connectionTimeoutMillis, 5000);
  const o = poolConfig({ DB_POOL_MAX: '20', DB_QUERY_TIMEOUT_MS: '15000' });
  assert.equal(o.max, 20); assert.equal(o.statement_timeout, 20000, 'server cancels after the client has given up');
  const bad = poolConfig({ DB_POOL_MAX: '9999', DB_QUERY_TIMEOUT_MS: 'abc' });
  assert.equal(bad.max, 10); assert.equal(bad.query_timeout, 5000);
});

test('migrations, no-transaction runner, append-only audit and integrity check on a real database', { skip: !hasPostgres && 'initdb not installed' }, async t => {
  let dir, control, pool;
  t.after(async () => {
    await pool?.end(); await control?.end();
    if (dir) { try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch { /* not started */ } fs.rmSync(dir, { recursive: true, force: true }); }
  });
  let config;
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-db-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query('DROP DATABASE IF EXISTS db_hardening_test');
  await control.query('CREATE DATABASE db_hardening_test');
  pool = new Pool(process.env.TEST_DATABASE_URL ? { connectionString: process.env.TEST_DATABASE_URL.replace(/\/[^/?]*(\?|$)/, '/db_hardening_test$1') } : { ...config, database: 'db_hardening_test' });

  await migrate(pool); await migrate(pool);
  const files = fs.readdirSync(path.join(__dirname, '../database/migrations')).filter(f => f.endsWith('.sql'));
  const applied = (await pool.query("SELECT name FROM schema_migrations WHERE name LIKE '%.sql'")).rows.map(r => r.name);
  assert.deepEqual(applied.sort(), files.sort(), 'every file applied exactly once, rerun is a no-op');
  for (const index of ['clicks_creator_ts', 'registrations_creator_ts', 'registrations_review', 'payments_ts'])
    assert.equal((await pool.query('SELECT indisvalid FROM pg_index WHERE indexrelid=to_regclass($1)', [index])).rows[0]?.indisvalid, true, index);

  // no-transaction file: runs statement by statement, comments ignored, an INVALID leftover index is rebuilt.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-mig-'));
  fs.writeFileSync(path.join(folder, '900-concurrent.sql'), '-- no-transaction\n-- a comment; with a semicolon\nCREATE TABLE IF NOT EXISTS probe (id int);\nCREATE INDEX CONCURRENTLY IF NOT EXISTS probe_id ON probe (id);\n');
  await migrate(pool, folder); await migrate(pool, folder);
  assert.equal((await pool.query("SELECT count(*)::int n FROM schema_migrations WHERE name='900-concurrent.sql'")).rows[0].n, 1);
  assert.equal((await pool.query("SELECT indisvalid FROM pg_index WHERE indexrelid=to_regclass('probe_id')")).rows[0].indisvalid, true);
  fs.rmSync(folder, { recursive: true, force: true });
  await pool.query("DELETE FROM schema_migrations WHERE name='900-concurrent.sql'");

  // Two instances migrating at once (two schemas here, a rolling deploy in production): the one waiting for the migration lock must
  // not hold a snapshot, or the other's CREATE INDEX CONCURRENTLY waits on it while it waits on the lock (40P01, seen in the boot test).
  const race = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-race-'));
  fs.writeFileSync(path.join(race, '001-slow.sql'), 'CREATE TABLE IF NOT EXISTS slow (id int);\nSELECT pg_sleep(0.3);\n');
  fs.writeFileSync(path.join(race, '002-concurrent.sql'), '-- no-transaction\nCREATE TABLE IF NOT EXISTS fast (id int);\nCREATE INDEX CONCURRENTLY IF NOT EXISTS fast_id ON fast (id);\n');
  const schemaPools = [];
  for (const sc of ['race_a', 'race_b']) { await pool.query(`CREATE SCHEMA ${sc}`); schemaPools.push(new Pool({ ...pool.options, options: `-c search_path=${sc}` })); }
  try {
    const a = migrate(schemaPools[0], race); await new Promise(r => setTimeout(r, 50));
    await Promise.all([a, migrate(schemaPools[1], race)]);
    for (const sc of ['race_a', 'race_b']) assert.equal((await pool.query(`SELECT count(*)::int n FROM ${sc}.schema_migrations`)).rows[0].n, 2, sc);
  } finally { await Promise.all(schemaPools.map(p => p.end())); fs.rmSync(race, { recursive: true, force: true }); }

  // Review 15 Dec 2, finding 3: a failed run never pools its connection (it could still hold the lock), and a long wait for the lock is logged once.
  const extra = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-lock-'));
  const one = new Pool({ ...pool.options, max: 1 });
  try {
    fs.writeFileSync(path.join(extra, '901-bad.sql'), 'SELECT 1/0;\n');
    await assert.rejects(migrate(one, extra), /division by zero/);
    assert.equal(one.totalCount, 0, 'the failed connection was destroyed, not returned to the pool');
    assert.equal((await pool.query('SELECT pg_try_advisory_lock(724196318) AS ok')).rows[0].ok, true, 'the lock is free');
    await pool.query('SELECT pg_advisory_unlock_all()');
    fs.rmSync(path.join(extra, '901-bad.sql'));
    fs.writeFileSync(path.join(extra, '902-ok.sql'), 'SELECT 1;\n');
    const holder = await pool.connect(), said = [];
    await holder.query('SELECT pg_advisory_lock(724196318)');
    const waiting = migrate(one, extra, { log: m => said.push(m), waitLogMs: 200 });
    await new Promise(r => setTimeout(r, 700));
    await holder.query('SELECT pg_advisory_unlock(724196318)'); holder.release();
    await waiting;
    assert.equal(said.length, 1, 'said once, not every 100ms'); assert.match(said[0], /waited over \d+s for the migration lock/);
    await pool.query("DELETE FROM schema_migrations WHERE name='902-ok.sql'");
  } finally { await one.end(); fs.rmSync(extra, { recursive: true, force: true }); }

  // audit tables refuse update, delete and truncate; insert still works
  await pool.query("INSERT INTO admin_audit(action,target) VALUES('probe','1')");
  await assert.rejects(pool.query("UPDATE admin_audit SET action='x'"), /append-only/);
  await assert.rejects(pool.query('DELETE FROM admin_audit'), /append-only/);
  await assert.rejects(pool.query('TRUNCATE admin_audit'), /append-only/);

  // integrity check: clean database passes, then planted problems are counted
  let r = await check.run(pool);
  assert.deepEqual(r.results.filter(x => x.status === 'SKIP').map(x => x.name), [], 'on a full schema no check is quietly left out');
  assert.deepEqual(r.results.filter(x => x.status === 'FAIL'), []);
  assert.ok(r.results.length >= 35);
  await pool.query("INSERT INTO applications(email_hmac,payload_enc,ip_hmac) VALUES('e','plaintext pii','i')");
  await pool.query("SELECT setval('applications_id_seq', 1, false)");
  r = await check.run(pool);
  const by = Object.fromEntries(r.results.map(x => [x.name, x]));
  assert.equal(by.plaintext_in_encrypted_columns.status, 'FAIL'); assert.equal(by.plaintext_in_encrypted_columns.count, 1);
  assert.equal(by.sequence_behind_table.status, 'FAIL');
  assert.equal(by.migration_drift.status, 'PASS');
  assert.ok(!JSON.stringify(r).includes('plaintext pii'), 'never returns row contents');
  const readOnly = await pool.connect();
  try { await readOnly.query('BEGIN READ ONLY'); await assert.rejects(readOnly.query("INSERT INTO admin_audit(action) VALUES('x')"), /read-only/); } finally { await readOnly.query('ROLLBACK'); readOnly.release(); }
});
