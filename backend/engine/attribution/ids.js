// Signed identifiers (R-10 to R-12, R-40). Each purpose has its own derived key, so one kind of id can never verify as another.
const crypto = require('node:crypto');
const { deriveKey, secretEqual, token } = require('../../lib/security');
const mac = (env, purpose, value, len = 22) => crypto.createHmac('sha256', deriveKey(env.HMAC_KEY, purpose)).update(value).digest('base64url').slice(0, len);
const VID = /^[A-Za-z0-9_-]{43}$/;

// ca_vid=<vid>.<mac>. The vid is server-issued and proves itself; a forged or tampered cookie is ignored (R-11).
const signVid = (env, vid) => `${vid}.${mac(env, 'visitor', vid)}`;
const issueVid = env => { const vid = token(); return { vid, cookie: signVid(env, vid) }; };
function verifyVid(env, cookie) {
  const [vid, sig, extra] = String(cookie || '').split('.');
  return !extra && VID.test(vid || '') && secretEqual(sig, mac(env, 'visitor', vid)) ? vid : null;
}
// k=<base64url(clickId.expires)>.<mac>: a click id only, never a visitor id, so a copied URL cannot join two browsers (R-12).
function signClickRef(env, clickId, expiresAt) {
  const body = Buffer.from(`${clickId}.${Math.floor(+new Date(expiresAt))}`).toString('base64url');
  return `${body}.${mac(env, 'clickref', body)}`;
}
function verifyClickRef(env, ref, now = Date.now()) {
  const [body, sig, extra] = String(ref || '').split('.');
  if (extra || !body || !secretEqual(sig, mac(env, 'clickref', body))) return null;
  const [id, exp] = Buffer.from(body, 'base64url').toString().split('.');
  return /^\d{1,18}$/.test(id) && /^\d{1,15}$/.test(exp) && Number(exp) > +now ? id : null;
}
// l-<leadId>-<mac> for a Checkout Session's client_reference_id (R-40 order 1, phase G).
const signLeadRef = (env, leadId) => `l-${leadId}-${mac(env, 'leadref', String(leadId))}`;
function verifyLeadRef(env, ref) {
  const m = /^l-(\d{1,18})-([A-Za-z0-9_-]{22})$/.exec(String(ref || ''));
  return m && secretEqual(m[2], mac(env, 'leadref', m[1])) ? m[1] : null;
}
module.exports = { VID, signVid, issueVid, verifyVid, signClickRef, verifyClickRef, signLeadRef, verifyLeadRef };
