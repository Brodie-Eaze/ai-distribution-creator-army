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
const alreadyApplied = async (client, file) => (await client.query('SELECT name FROM schema_migrations WHERE name=$1', [file])).rows.length;
async function migrate(pool, folder = path.join(__dirname, '../../database/migrations')) {
  const files = (await fs.readdir(folder)).filter(f => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = await fs.readFile(path.join(folder, file), 'utf8');
    if (NO_TRANSACTION.test(sql.split('\n', 1)[0])) { await migrateOutside(pool, file, sql); continue; }
    await transaction(pool, async client => {
      await client.query('SELECT pg_advisory_xact_lock(724196318)');
      await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
      if (await alreadyApplied(client, file)) return;
      // DDL gives up after 10s of waiting for a lock instead of queueing behind traffic and blocking it. The boot loop retries.
      await client.query("SET LOCAL lock_timeout='10s'; SET LOCAL statement_timeout=0");
      await client.query({ text: sql, query_timeout: LONG });
      await client.query('INSERT INTO schema_migrations(name) VALUES($1)', [file]);
    });
  }
}
async function migrateOutside(pool, file, sql) {
  const client = await pool.connect();
  try {
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    if (await alreadyApplied(client, file)) return;
    // Session-level lock: a second booting instance waits here instead of racing the same index build.
    await client.query('SELECT pg_advisory_lock(724196318)');
    try {
      if (await alreadyApplied(client, file)) return;
      await client.query("SET lock_timeout='10s'; SET statement_timeout=0");
      // An interrupted CONCURRENTLY build leaves an INVALID index that IF NOT EXISTS would then skip forever.
      for (const [, name] of sql.matchAll(/CREATE\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\s+IF\s+NOT\s+EXISTS\s+(\w+)/gi))
        if ((await client.query("SELECT 1 FROM pg_index WHERE indexrelid=to_regclass($1) AND NOT indisvalid", [name])).rows.length)
          await client.query(`DROP INDEX CONCURRENTLY IF EXISTS ${name}`);
      for (const statement of sql.split(/;\s*(?:\n|$)/).map(s => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean))
        await client.query({ text: statement, query_timeout: LONG });
      await client.query('INSERT INTO schema_migrations(name) VALUES($1) ON CONFLICT DO NOTHING', [file]);
    } finally { await client.query("RESET lock_timeout; RESET statement_timeout; SELECT pg_advisory_unlock(724196318)").catch(() => {}); }
  } catch (error) { error.database = true; throw error; }
  finally { client.release(); }
}
module.exports = { transaction, migrate, poolConfig };
