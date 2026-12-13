// Google sign-in for staff: OAuth 2.0 authorization code flow with PKCE, a state value and a nonce.
// Credentials come from GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or from the Google sign-in connection (stored encrypted like the other integration keys).
// Without either, sign-in is off and the join page says so. Nothing here pretends to work.
const crypto = require('node:crypto');
const platform = require('./platform');
const { token, secretEqual } = require('./security');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth', TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'], MAX_AGE_MS = 10 * 60 * 1000;
const b64 = b => Buffer.from(b).toString('base64url');

// null when sign-in is not set up. Environment variables win; the connection must be turned on to count.
async function credentials(s) {
  const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret } = s.env;
  if (id && secret) return { clientId: id, clientSecret: secret, from: 'env' };
  const { enabled, config } = await platform.integrations.config(s, 'google');
  return enabled && config.client_id && config.client_secret ? { clientId: config.client_id, clientSecret: config.client_secret, from: 'connection' } : null;
}
const redirectUri = s => `${s.env.PUBLIC_URL}/auth/google/callback`;

// The cookie value the callback checks: state, nonce and the PKCE verifier live only here and at Google, never in the URL we send out.
function begin(s, creds, { domain, invite = '' }) {
  const state = token(), nonce = token(), verifier = token(), challenge = b64(crypto.createHash('sha256').update(verifier).digest());
  const url = new URL(AUTH_URL);
  for (const [k, v] of Object.entries({ client_id: creds.clientId, redirect_uri: redirectUri(s), response_type: 'code', scope: 'openid email profile', state, nonce,
    code_challenge: challenge, code_challenge_method: 'S256', hd: domain, prompt: 'select_account' })) url.searchParams.set(k, v);
  return { url: url.toString(), session: { role: 'oauth', state, nonce, verifier, invite, at: Date.now() } };
}

// Code for tokens. Replaceable in tests through system.googleExchange so no test calls Google.
async function exchange(s, creds, code, verifier) {
  const r = await fetch(TOKEN_URL, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: creds.clientId, client_secret: creds.clientSecret, redirect_uri: redirectUri(s), grant_type: 'authorization_code', code_verifier: verifier }) });
  if (!r.ok) throw Object.assign(new Error('Google refused the code'), { status: 400, publicMessage: 'Google would not sign you in. Start again from your invite link.' });
  return r.json();
}

// Claims check for an ID token that came straight from Google's token endpoint over TLS, where OIDC Core 3.1.3.7 allows skipping the signature.
// Replaceable in tests through system.googleVerify. Returns the claims or throws a 403 that says nothing about which check failed.
function verifyIdToken(idToken, { clientId, nonce, domain, now = Date.now() }) {
  const deny = () => { throw Object.assign(new Error('ID token rejected'), { status: 403, publicMessage: 'That Google account cannot sign in here.' }); };
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) deny();
  let c; try { c = JSON.parse(Buffer.from(parts[1], 'base64url').toString()); } catch { deny(); }
  const email = String(c.email || '').toLowerCase();
  if (!ISSUERS.includes(c.iss) || !(c.aud === clientId || (Array.isArray(c.aud) && c.aud.includes(clientId))) || !(c.exp * 1000 > now) || c.email_verified !== true) deny();
  if (!secretEqual(String(c.nonce || ''), nonce)) deny();
  if (!domain || c.hd !== domain || !email.endsWith('@' + domain)) deny();
  return { email, sub: String(c.sub || ''), name: String(c.name || '') };
}

// Reads and checks the callback against the cookie. Returns the claims; throws on any mismatch.
async function complete(s, sess, query, domain) {
  const bad = (m = 'That sign-in expired. Start again from your invite link.') => { throw Object.assign(new Error('OAuth callback rejected'), { status: 400, publicMessage: m }); };
  if (sess?.role !== 'oauth' || Date.now() - sess.at > MAX_AGE_MS) bad();
  if (!secretEqual(query.get('state') || '', sess.state)) bad();
  if (query.get('error') || !query.get('code')) bad('Google sign-in was cancelled.');
  const creds = await credentials(s) || bad('Google sign-in is not set up yet.');
  const tokens = await (s.googleExchange || exchange)(s, creds, query.get('code'), sess.verifier);
  return (s.googleVerify || verifyIdToken)(tokens.id_token, { clientId: creds.clientId, nonce: sess.nonce, domain });
}

module.exports = { credentials, begin, complete, verifyIdToken, redirectUri };
