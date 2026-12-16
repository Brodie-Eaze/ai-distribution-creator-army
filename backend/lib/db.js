const fs = require('node:fs/promises');
const path = require('node:path');
const activeClients = new WeakSet();
async function transaction(pool, work) {
  if (activeClients.has(pool)) return work(pool);
  let client;
  try { client = await pool.connect(); } catch (error) { error.database = true; throw error; }
  try { await client.query('BEGIN'); activeClients.add(client); const result = await work(client); await client.query('COMMIT'); return result; }
  catch (error) {
    if (!error.status) error.database = true;
    try { await client.query('ROLLBACK'); } catch { /* Preserve the original failure if the connection has closed. */ }
    throw error;
  }
  finally { activeClients.delete(client); client.release(); }
}
// Pool settings. Railway Postgres allows 100 connections and a deploy briefly runs two app instances, so the default of 10 each is safe.
// statement_timeout sits above the client query_timeout so the server cancels any query the client has already given up on.
function poolConfig(env = process.env) {
  const int = (key, fallback, min, max) => { const n = Number(env[key]); return Number.isInteger(n) && n >= min && n <= max ? n : fallback; };
  const queryTimeout = int('DB_QUERY_TIMEOUT_MS', 5000, 1000, 120000);
  return {
    connectionString: env.DATABASE_URL, max: int('DB_POOL_MAX', 10, 1, 40), connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000,
    query_timeout: queryTimeout, statement_timeout: queryTimeout + 5000, idle_in_transaction_session_timeout: 30000,
    keepAlive: true, application_name: env.DB_APPLICATION_NAME || 'creator-army'
  };
}
// A migration file whose first line is "-- no-transaction" runs one statement at a time outside a transaction, so it can use
// CREATE INDEX CONCURRENTLY. Such files must be idempotent (IF NOT EXISTS) because a failure halfway is retried from the top.
const NO_TRANSACTION = /^--\s*no-transaction\s*$/m;
const LONG = 600000;
// One instance migrates at a time. The lock is taken with pg_try_advisory_lock in a loop, never by blocking inside a statement:
// a session blocked in pg_advisory_lock holds a snapshot, and the holder's CREATE INDEX CONCURRENTLY waits for every snapshot,
// so two instances booting together deadlocked (40P01) and the second stayed disabled until its next retry.
const LOCK = 724196318;
// Only an explicit true is the lock. Anything that is not an answer stops the work instead of being read as one.
async function tryLock(q, fn, key) {
  const ok = (await q.query(`SELECT ${fn}($1) AS ok`, [key])).rows?.[0]?.ok;
  if (typeof ok !== 'boolean') throw Object.assign(new Error('no answer about the boot lock'), { code: 'BOOT_LOCK', database: true });
  return ok;
}
async function migrate(pool, folder = path.join(__dirname, '../../database/migrations'), { log = console.warn, waitLogMs = 60000 } = {}) {
  const files = (await fs.readdir(folder)).filter(f => f.endsWith('.sql')).sort();
  const applied = async q => (await q.query("SELECT to_regclass('schema_migrations') IS NOT NULL AS ok")).rows[0]?.ok
    ? new Set((await q.query('SELECT name FROM schema_migrations')).rows.map(r => r.name)) : new Set();
  let client, failed = false;
  try { client = await pool.connect(); } catch (error) { error.database = true; throw error; }
  try {
    // An up-to-date instance (the 30 second refresh) takes no lock at all.
    const ready = await applied(client);
    if (files.every(f => ready.has(f))) return;
    // A wait over a minute is said once, so a deploy stuck behind a lock that is never released shows why it stays at 503.
    const start = Date.now(); let told = false;
    while (!await tryLock(client, 'pg_try_advisory_lock', LOCK)) {
      if (!told && Date.now() - start > waitLogMs) { told = true; log(`migrate: waited over ${Math.round(waitLogMs / 1000)}s for the migration lock, another session holds it (pg_locks, objid ${LOCK})`); }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    try {
      await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
      const done = await applied(client);
      for (const file of files) {
        if (done.has(file)) continue;
        const sql = await fs.readFile(path.join(folder, file), 'utf8');
        if (NO_TRANSACTION.test(sql.split('\n', 1)[0])) { await migrateOutside(client, file, sql); continue; }
        try {
          await client.query('BEGIN');
          // DDL gives up after 10s of waiting for a lock instead of queueing behind traffic and blocking it. The boot loop retries.
          await client.query("SET LOCAL lock_timeout='10s'; SET LOCAL statement_timeout=0");
          await client.query({ text: sql, query_timeout: LONG });
          await client.query('INSERT INTO schema_migrations(name) VALUES($1)', [file]);
          await client.query('COMMIT');
        } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
      }
    } finally { await client.query('SELECT pg_advisory_unlock($1)', [LOCK]).catch(() => { failed = true; }); }
  } catch (error) { failed = true; if (!error.status) error.database = true; throw error; }
  // A failed run may still hold the session lock (an unlock queued behind a timed-out statement): destroy the connection, never pool it.
  finally { client.release(failed); }
}
// A one-time data step at boot, recorded by name. Running servers come past here every 30 seconds, so a finished step takes no lock, and an unfinished one
// asks for it again and again instead of blocking on it, for the reason given at LOCK. Each try is its own transaction: one left open between tries
// keeps a snapshot, the holder's CREATE INDEX CONCURRENTLY waits for that, and the two hang with nothing for Postgres to detect.
// After waitMs it gives up with an error, the server stays at 503 and its 30 second refresh tries again.
async function once(pool, name, lock, work, waitMs = 60000) {
  const done = async q => !!(await q.query('SELECT 1 FROM schema_migrations WHERE name=$1', [name])).rows.length;
  if (await done(pool)) return;
  const start = Date.now();
  while (!await transaction(pool, async db => {
    if (!await tryLock(db, 'pg_try_advisory_xact_lock', lock)) return false;
    // The marker commits with the work, so a failure leaves neither, frees the lock, and the next try starts over.
    if (!await done(db)) { await work(db); await db.query('INSERT INTO schema_migrations(name) VALUES($1)', [name]); }
    return true;
  })) {
    if (Date.now() - start > waitMs) throw Object.assign(new Error(`waited over ${waitMs} ms for the boot lock`), { code: 'BOOT_LOCK', database: true });
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}
// Runs on the migrating client, which holds the lock, one statement at a time outside a transaction.
async function migrateOutside(client, file, sql) {
  try {
    await client.query("SET lock_timeout='10s'; SET statement_timeout=0");
    // An interrupted CONCURRENTLY build leaves an INVALID index that IF NOT EXISTS would then skip forever.
    for (const [, name] of sql.matchAll(/CREATE\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\s+IF\s+NOT\s+EXISTS\s+(\w+)/gi))
      if ((await client.query("SELECT 1 FROM pg_index WHERE indexrelid=to_regclass($1) AND NOT indisvalid", [name])).rows.length)
        await client.query(`DROP INDEX CONCURRENTLY IF EXISTS ${name}`);
    for (const statement of sql.split(/;\s*(?:\n|$)/).map(s => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean))
      await client.query({ text: statement, query_timeout: LONG });
    await client.query('INSERT INTO schema_migrations(name) VALUES($1) ON CONFLICT DO NOTHING', [file]);
  } finally { await client.query('RESET lock_timeout; RESET statement_timeout').catch(() => {}); }
}
module.exports = { transaction, migrate, poolConfig, once, LOCK };
