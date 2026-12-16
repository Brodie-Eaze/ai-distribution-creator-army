const str = (v, n = 300) => typeof v === 'string' ? v.trim().slice(0, n) : '';
function url(v) {
  const s = str(v, 500);
  try { const u = new URL(s); return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? s : ''; } catch { return ''; }
}
const email = v => typeof v === 'string' && v.trim().length <= 200 ? v.trim().toLowerCase() : '';
const validEmail = v => typeof v === 'string' && v.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const utm = b => Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].filter(k => str(b?.[k], 200)).map(k => [k, str(b[k], 200)]));
function cleanRegistration(b) {
  return { first_name: str(b.first_name, 80), last_name: str(b.last_name, 80), email: email(b.email), phone: str(b.phone, 40),
    consent: b.consent === true || b.consent === 'on', consent_text: 'I agree to AI Distribution contacting me about the workshop by email and text.',
    consent_at: new Date().toISOString(), creator_code: str(b.creator_code, 100), referral_code: str(b.referral_code, 60), utm: utm(b.utm) };
}
const validRegistration = a => !!(a.first_name && a.last_name && validEmail(a.email) && typeof a.phone === 'string' &&
  /^[+\d][\d ()+.-]{5,39}$/.test(a.phone) && a.phone.replace(/\D/g, '').length >= 6 && a.consent === true);
function cleanApplication(b) {
  const platforms = (Array.isArray(b.platforms) ? b.platforms : []).slice(0, 8)
    .filter(p => p && typeof p === 'object').map(p => ({ name: str(p.name, 40), link: url(p.link), audience: str(p.audience, 40) })).filter(p => p.name && p.link);
  return { first_name: str(b.first_name, 80), last_name: str(b.last_name, 80), email: str(b.email, 200), phone: str(b.phone, 40),
    consent: b.consent === true, consent_at: new Date().toISOString(),
    utm: Object.fromEntries(Object.entries(b.utm || {}).slice(0, 8).map(([k, v]) => [str(k, 30), str(v, 200)])),
    location: str(b.location, 120), platforms,
    platform_list: platforms.map(p => p.name).join(', '), platform_links: platforms.map(p => `${p.name}: ${p.link} (${p.audience})`).join('\n'),
    niche: str(b.niche), audience: str(b.audience), post_frequency: str(b.post_frequency, 60), on_camera: str(b.on_camera, 60),
    best_posts: [b.post1, b.post2, b.post3].map(url).filter(Boolean).join('\n'), media_kit: url(b.media_kit),
    portfolio: (Array.isArray(b.portfolio) ? b.portfolio : []).slice(0, 12).map(String).filter(n => /^[a-f0-9]{40}\.(png|jpg|webp|mp4|mov)$/.test(n)),
    brand_work: str(b.brand_work, 500), why: str(b.why, 1500), consent_text: str(b.consent_text, 400),
    source: 'Creator Army application', page: str(b.page, 300) };
}
const validApplication = a => !!(a.first_name && a.last_name && /^\S+@\S+\.\S+$/.test(a.email) && a.phone && a.platforms.length && a.consent === true);
// Default: 5 hits per 10 minutes, for forms. Machine endpoints pass their own budget.
function rateLimiter({ max = 5, window = 600000 } = {}) {
  const hits = new Map(); // shortcut: per-process limits reset at boot; use shared storage before adding replicas.
  const limited = (key, now = Date.now()) => {
    for (const [k, h] of hits) if (now - h.at(-1) >= window) hits.delete(k);
    const h = (hits.get(key) || []).filter(t => now - t < window);
    h.push(now); hits.set(key, h.slice(-max));
    if (hits.size > 10000) hits.delete(hits.keys().next().value);
    return h.length > max;
  };
  // over(key): already at the limit, without counting this call (for limits that count only failures).
  limited.over = (key, now = Date.now()) => (hits.get(key) || []).filter(t => now - t < window).length >= max;
  // Seconds until this key is let in again if it stops now. A refused try still counts, so pressing on moves this later.
  limited.retryAfter = (key, now = Date.now()) => { const h = (hits.get(key) || []).filter(t => now - t < window); return h.length < max ? 0 : Math.ceil((h[0] + window - now) / 1000); };
  return limited;
}
const submissionGuard = (b, ip, limited, now) => b.company ? 200 : limited(ip, now) ? 429 : 0;
// A sender who drops off raises ECONNRESET, the same code as a lost database. It is their problem only, so it must never take the app offline.
async function* bodyOf(req) {
  try { yield* req.iterator({ destroyOnReturn: false }); }
  catch { throw Object.assign(new Error('Request cut off'), { status: 400 }); }
}
async function readBody(req, max = 20000) {
  const chunks = []; let size = 0;
  for await (const chunk of bodyOf(req)) {
    size += chunk.length;
    if (size > max) { req.resume(); throw Object.assign(new Error('Request too large'), { status: 413 }); }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function parseBody(raw, type = '') {
  try {
    const b = type.startsWith('application/x-www-form-urlencoded') ? Object.fromEntries(new URLSearchParams(raw.toString())) : JSON.parse(raw);
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error();
    return b;
  } catch { throw Object.assign(new Error('Invalid request'), { status: 400 }); }
}
// Railway's edge sets x-real-ip to the visitor's address; fall back to the proxy-appended XFF entry.
const clientIp = req => String(req.headers['x-real-ip'] || '').trim() || String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim() || req.socket.remoteAddress || '';
module.exports = { clientIp, str, url, validEmail, utm, cleanApplication, cleanRegistration, validApplication, validRegistration, rateLimiter, submissionGuard, bodyOf, readBody, parseBody };
