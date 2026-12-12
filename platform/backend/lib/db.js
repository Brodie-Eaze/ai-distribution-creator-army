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
async function migrate(pool, folder = path.join(__dirname, '../../database/migrations')) {
  const files = (await fs.readdir(folder)).filter(f => f.endsWith('.sql')).sort();
  for (const file of files) await transaction(pool, async client => {
    await client.query('SELECT pg_advisory_xact_lock(724196318)');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    if ((await client.query('SELECT name FROM schema_migrations WHERE name=$1', [file])).rows.length) return;
    await client.query(await fs.readFile(path.join(folder, file), 'utf8'));
    await client.query('INSERT INTO schema_migrations(name) VALUES($1)', [file]);
  });
}
module.exports = { transaction, migrate };
