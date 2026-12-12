const { createPublicKey, verify } = require('node:crypto');
const { fail } = require('./store');
const { validEmail } = require('./input');

const providers = {
  apple: { issuers:['https://appleid.apple.com'],keys:'https://appleid.apple.com/auth/keys',setting:'APPLE_CLIENT_ID' },
  google: { issuers:['accounts.google.com','https://accounts.google.com'],keys:'https://www.googleapis.com/oauth2/v3/certs',setting:'GOOGLE_CLIENT_ID' }
};
const cached = new Map();
async function publicKeys(url) {
  const old = cached.get(url);
  if (old?.expires > Date.now()) return old.keys;
  try {
    const response = await fetch(url,{signal:AbortSignal.timeout(5000),redirect:'error'});
    if (!response.ok) throw new Error();
    const {keys} = await response.json();
    if (!Array.isArray(keys) || !keys.length) throw new Error();
    const ttl = Number(response.headers.get('cache-control')?.match(/max-age=(\d+)/i)?.[1] ?? 300);
    cached.set(url,{keys,expires:Date.now()+Math.min(ttl,3600)*1000});
    return keys;
  } catch { fail(503,'The sign-in provider is unavailable.'); }
}
async function identity(provider,token,env,loadKeys=publicKeys) {
  const invalid = () => fail(400,'That sign-in could not be verified.');
  if (typeof token !== 'string' || token.length>16000 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) invalid();
  const [header,body,signature] = token.split('.');
  let h,p;
  try { h=JSON.parse(Buffer.from(header,'base64url')); p=JSON.parse(Buffer.from(body,'base64url')); } catch { invalid(); }
  if (h?.alg !== 'RS256' || typeof h.kid !== 'string' || !h.kid || !p) invalid();
  const conf = providers[provider], audiences = (env[conf.setting] || '').split(',').map(x=>x.trim()).filter(Boolean);
  if (!audiences.length) fail(503,'This sign-in provider is unconfigured.');
  const now = Date.now()/1000;
  if (!conf.issuers.includes(p.iss) || !audiences.includes(p.aud) || !Number.isFinite(p.exp) || p.exp<=now ||
      (p.nbf !== undefined && (!Number.isFinite(p.nbf) || p.nbf>now)) || typeof p.sub !== 'string' || !p.sub || p.sub.length>255) invalid();
  const key = (await loadKeys(conf.keys)).find(k=>k.kid===h.kid && k.kty==='RSA' && (!k.use || k.use==='sig') && (!k.alg || k.alg==='RS256'));
  if (!key || !verify('RSA-SHA256',Buffer.from(header+'.'+body),createPublicKey({key,format:'jwk'}),Buffer.from(signature,'base64url'))) invalid();
  const email = typeof p.email === 'string' ? p.email.trim().toLowerCase() : '';
  // A Google account may retain a verified third-party address after it changes owners.
  const authoritative = provider==='apple' || email.endsWith('@gmail.com') || !!p.hd;
  return {sub:p.sub,email:authoritative && [true,'true'].includes(p.email_verified) && validEmail(email) ? email : null};
}
module.exports = {identity};
