// A hub session cookie for a test creator, bound like a real sign-in. /me/<token> no longer signs anyone in.
const { signSession, tokenHash } = require('../backend/lib/security');
module.exports = async (pool, env, dashboard) => {
  const { id } = (await pool.query('SELECT id FROM creators WHERE dashboard_token_hash=$1', [tokenHash(dashboard)])).rows[0];
  return 'ca_creator=' + signSession({ role: 'creator', id, binding: tokenHash(dashboard) }, env.HMAC_KEY);
};
