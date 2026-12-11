const crypto = require('node:crypto');

const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const token = () => crypto.randomBytes(32).toString('base64url');
const tokenHash = value => digest(value);
function secretEqual(a, b) {
  return typeof a === 'string' && typeof b === 'string' && !!a && !!b &&
    crypto.timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
}
function privacy(env) {
  if (!/^[a-f\d]{64}$/i.test(env.DATA_KEY || '') || !env.HMAC_KEY) throw new Error('DATA_KEY (32-byte hex) and HMAC_KEY are required');
  const key = Buffer.from(env.DATA_KEY, 'hex');
  const hmac = value => crypto.createHmac('sha256', env.HMAC_KEY).update(value).digest('hex');
  return {
    hmac, email: value => hmac(value.trim().toLowerCase()), ip: value => hmac(`ip:${value}`),
    encrypt(value) {
      const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
    },
    decrypt(value) {
      const data = Buffer.from(value, 'base64');
      const cipher = crypto.createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
      cipher.setAuthTag(data.subarray(12, 28));
      return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8');
    }
  };
}
const mac = (value, key) => crypto.createHmac('sha256', key).update(value).digest('base64url');
function signSession(data, key, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ ...data, exp: now + 12 * 3600 * 1000 })).toString('base64url');
  return `${body}.${mac(body, key)}`;
}
function readSession(value, key, now = Date.now()) {
  if (typeof value !== 'string' || !key) return null;
  const [body, sig, extra] = value.split('.');
  if (extra || !body || !secretEqual(sig, mac(body, key))) return null;
  try { const data = JSON.parse(Buffer.from(body, 'base64url')); return data.exp > now ? data : null; } catch { return null; }
}
function verifyStripe(raw, header, key, now = Date.now()) {
  if (!key || typeof header !== 'string') return false;
  const parts = header.split(',').map(s => s.trim().split('='));
  const timestamps = parts.filter(([k]) => k === 't');
  if (timestamps.length !== 1 || !/^\d+$/.test(timestamps[0][1])) return false;
  const t = timestamps[0][1];
  if (Math.abs(now / 1000 - Number(t)) > 300) return false;
  const expected = crypto.createHmac('sha256', key).update(`${t}.`).update(raw).digest('hex');
  return parts.some(([k, v]) => k === 'v1' && secretEqual(v, expected));
}
module.exports = { privacy, token, tokenHash, secretEqual, signSession, readSession, verifyStripe };
