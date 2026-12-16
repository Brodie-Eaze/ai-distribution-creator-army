// GET /c/<slug>[/<campaign>] and its QR code.
// Every request is answered with a redirect and recorded; `counted` and `filter_reason` say whether it credits anyone. A visitor is never shown an error.
const { token, readSession } = require('./security');
const { str, utm: cleanUtm } = require('./input');
const { verifyVid } = require('../engine/attribution/ids');
const tracking = require('./tracking');
const links = require('./links');
const views = require('./views');
const preview = require('../../apps/creator-portal/backend/creator-preview');

const CID = /^[\w-]{43}$/, YEAR = 7776000;
const PATH = /^\/c\/([^/]+)(?:\/([^/]+))?$/;
const QR = /\/qr\.svg$/;

// Why this request earns no credit, or null. First match wins (spec 7.2 step 3). `repeat` is decided later, under the click lock.
function filterReason({ headers, creator, link, set, session, previewing, now, agreementOk = false }) {
  const bot = tracking.botReason(headers);
  if (bot) return bot;
  if (creator.paused_at || creator.status !== 'active') return 'creator_paused';
  if (set.require_onboarding === 'on' && !(agreementOk && creator.quiz_passed_at)) return 'agreement_missing';
  if (link) {
    if (link.status === 'archived' || link.archived_at || link.alias_ended) return 'link_archived';
    if (link.status === 'paused') return 'link_paused';
    if (link.expires_at && new Date(link.expires_at) <= now) return 'link_expired';
  }
  if (previewing || (session?.role === 'creator' && String(session.id) === String(creator.id))) return 'self';
  return null;
}
// Agreement accepted at the version in force (or a newer one), the same check the onboarding page uses (creator-lifecycle.md 3).
// With no agreement published yet nobody can accept, so the gate waits on the rules check alone.
const agreementOk = async (pool, creatorId) => { const st = await require('./agreement').standing(pool, creatorId); return !st.published || st.ok; };

// The utm saved with the click: what the visitor brought, plus the link's own campaign and platform when the URL did not carry them.
const utmFor = (incoming, link, qr) => ({ ...links.campaignUtm(link), ...cleanUtm(incoming), ...(qr ? { utm_medium: 'qr' } : {}) });

async function handle(system, req, res, u, c, ip, { redirect, send, cookie }) {
  const qr = QR.test(u.pathname), m = PATH.exec(u.pathname.replace(QR, ''));
  if (!m) return false;
  const ref = m[1].toLowerCase(), campaign = m[2]?.toLowerCase(), { pool, env, store } = system;
  let found;
  try { found = await links.resolveCreator(pool, ref); } catch { system.disable(); redirect(res, '/', 302); return true; }
  if (!found || found.creator.status !== 'active') { redirect(res, qr ? '/' : '/w/', 302); return true; }
  const { creator, slug } = found, set = await links.settings(pool);
  const link = await links.findLink(pool, creator.id, campaign, u.searchParams.get('utm_campaign'));
  if (qr) {
    if (!link && campaign) { redirect(res, '/', 302); return true; }
    const svg = preview.qrSvg(links.urlFor(env, set, slug, link, { sub: validSub(u.searchParams.get('sub')), qr: true }));
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400', 'X-Robots-Tag': 'noindex' }); res.end(svg);
    return true;
  }
  if (req.method === 'HEAD') { redirect(res, `/w/${slug}`, 302); return true; }
  const headers = req.headers, ua = str(headers['user-agent'], 500), now = new Date();
  const reason = filterReason({ headers, creator, link, set, session: readSession(c.ca_creator, env.HMAC_KEY), previewing: c.ca_preview !== undefined, now,
    agreementOk: set.require_onboarding === 'on' && await agreementOk(system.pool, creator.id) });
  const { fresh, cid } = visitor(c);
  const subId = validSub(u.searchParams.get('sub')), utm = utmFor(Object.fromEntries(u.searchParams), link, false), device = links.deviceOf(ua);
  const extra = { filter: reason, linkId: link?.id || null, subId, slug: slug.slice(0, 30), device, cookieFresh: fresh };
  let click;
  try {
    click = await store.click(store.decode(creator), cid, ip, ua, utm, reason ? null : { url: env.PUBLIC_URL + u.pathname + u.search, referrer: headers.referer }, extra);
  } catch { system.disable(); redirect(res, '/', 302); return true; }
  const counted = click.counted, repeat = click.reason === 'repeat', outcome = click.reason || reason;
  // A counted click sets the cookies; a repeat only keeps them alive (it already has a touch); anything else leaves the browser as it was.
  if (counted || repeat) res.setHeader('Set-Cookie', [cookie('ca_ref', creator.code, YEAR), cookie('ca_cid', click.cookie_id, YEAR)]);
  const to = await links.destination(system, { creator, slug, link, reason: outcome, utm, cid: click.cookie_id, device });
  redirect(res, to, 302);
  return true;
}
// The browser's visitor id, or a new one. fresh goes to store.click as cookieFresh. /c and /w/<template>/<creator> both use it.
const visitor = cookies => { const fresh = !CID.test(cookies.ca_cid || ''); return { fresh, cid: fresh ? token() : cookies.ca_cid }; };
// Two kinds of visitor id reach a request. ca_cid: the signed cookie, which names this browser. form_cid: an id from a page address or form
// (also an old unsigned cookie). Anyone who was sent the address holds that one, so it can credit the click's creator but never names a
// person or a browser. A cookie whose signature is wrong is dropped.
function visitorCookies(env, c) {
  const raw = c.ca_cid, vid = verifyVid(env, raw);
  delete c.ca_cid; delete c.form_cid; delete c.form_ref;
  return vid ? Object.assign(c, { ca_cid: vid }) : withPageClick(c, raw, c.ca_ref);
}
const withPageClick = (c, cid, ref) => CID.test(cid || '') && typeof ref === 'string' && ref ? { ...c, form_cid: cid, form_ref: ref } : c;
const validSub = v => v && links.SUB_RE.test(v) ? v : null;

module.exports = { handle, visitorCookies, withPageClick, filterReason, agreementOk, visitor, PATH };
