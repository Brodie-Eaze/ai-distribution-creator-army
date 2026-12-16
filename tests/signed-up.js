// A credited sign-up at an exact time: the only record that names the creator of a sale (R-41). Money tests used a click with the buyer's email on it,
// which is something only older versions wrote and no longer decides who is paid.
const crypto = require('node:crypto');
module.exports = (pool, p, creatorId, email, at) => pool.query("INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,cookie_id,attributed_at,attribution_method,ts) VALUES($1,$2,$3,'ip',$4,$5,'cookie',$5)",
  [creatorId, p.email(email), p.encrypt(JSON.stringify({ first_name: 'Sam', last_name: 'Buyer', email, phone: '0400222333' }), 'registrations.payload_enc'), crypto.randomBytes(32).toString('base64url'), at]);
