const crypto = require('node:crypto');
const { transaction } = require('./db');
// Upgrade existing ciphertext and matching hashes atomically, before enabling system routes.
async function upgradePrivacy(pool, p, env) {
  await transaction(pool, async db => {
    await db.query('SELECT pg_advisory_xact_lock(724196318)');
    if ((await db.query("SELECT name FROM schema_migrations WHERE name='privacy-v2'")).rows.length) return;
    const legacy = value => {
      const data = Buffer.from(value, 'base64'), cipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(env.DATA_KEY, 'hex'), data.subarray(0, 12));
      cipher.setAuthTag(data.subarray(12, 28));
      return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8');
    };
    const hashes = new Map();
    for (const table of ['applications', 'registrations']) {
      for (const row of (await db.query(`SELECT id,email_hmac,payload_enc FROM ${table}`)).rows) {
        const context = `${table}.payload_enc`, text = row.payload_enc.startsWith('v2:') ? p.decrypt(row.payload_enc, context) : legacy(row.payload_enc);
        const hash = p.email(JSON.parse(text).email); hashes.set(row.email_hmac, hash);
        await db.query(`UPDATE ${table} SET email_hmac=$1,payload_enc=$2 WHERE id=$3`, [hash, p.encrypt(text, context), row.id]);
      }
    }
    for (const [old, hash] of hashes) {
      await db.query('UPDATE clicks SET email_hmac=$1 WHERE email_hmac=$2', [hash, old]);
      await db.query('UPDATE payments SET email_hmac=$1 WHERE email_hmac=$2', [hash, old]);
    }
    for (const row of (await db.query('SELECT id,display_name FROM creators')).rows) {
      const context = 'creators.display_name', text = row.display_name.startsWith('v2:') ? p.decrypt(row.display_name, context) : legacy(row.display_name);
      await db.query('UPDATE creators SET display_name=$1 WHERE id=$2', [p.encrypt(text, context), row.id]);
    }
    await db.query("INSERT INTO schema_migrations(name) VALUES('privacy-v2')");
  });
}
module.exports = { upgradePrivacy };
