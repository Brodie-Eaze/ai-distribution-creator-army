const fs = require('node:fs/promises');
const path = require('node:path');
async function transaction(pool, work) {
  const client = await pool.connect();
  try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
async function migrate(pool) {
  const folder = path.join(__dirname, '../db/migrations');
  const files = (await fs.readdir(folder)).filter(f => f.endsWith('.sql')).sort();
  await transaction(pool, async client => {
    await client.query('SELECT pg_advisory_xact_lock(724196318)');
    for (const file of files) await client.query(await fs.readFile(path.join(folder, file), 'utf8'));
  });
}
module.exports = { transaction, migrate };
