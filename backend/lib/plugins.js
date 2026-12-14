// Packet 6: partner apps with scoped API keys, the events catalogue, and signed outbound webhooks with retries and a
// delivery log. `system` is { pool, privacy, env: {HMAC_KEY, PUBLIC_URL}, log } as in lib/platform.js.
// Routes (server.js) call these; nothing here renders HTML. Secrets and keys are shown once and stored hashed or encrypted.
const crypto = require('node:crypto');
const dns = require('node:dns');
const net = require('node:net');
const https = require('node:https');
const { transaction } = require('./db');
const { rows, first, fail, emptyMetrics } = require('./store');
const metrics = require('./metrics');
const { token, tokenHash, secretEqual, verifyStripe } = require('./security');
const { rateLimiter } = require('./input');
const platform = require('./platform');
const links = require('./links');

// Engineering constants from spec 6.4 and 6.5.
const PAUSE_AFTER = 20, TIMEOUT_MS = 10000, RESPONSE_BYTES = 1024, API_VERSION = 1;
const SCOPES = ['creators:read', 'events:read', 'registrations:read', 'attendance:read', 'commissions:read', 'payouts:read', 'webhooks:write'];
// Events catalogue (spec 6.3): type -> scope and the data keys a receiver may see. Anything else in events.data is dropped.
const CATALOGUE = {
  'link.clicked': { scope: 'events:read', keys: ['link_campaign', 'utm_source'] },
  'registration.created': { scope: 'registrations:read', keys: ['workshop_id', 'workshop_starts_at', 'link_campaign'], contact: true, pii: true },
  'attendance.recorded': { scope: 'attendance:read', keys: ['workshop_id', 'attended_minutes'], contact: true, pii: true },
  'attendance.no_show': { scope: 'attendance:read', keys: ['workshop_id'], contact: true, pii: true },
  'sale.created': { scope: 'commissions:read', keys: ['commission_amount', 'currency', 'estimated', 'available_on'], contact: true },
  'commission.created': { scope: 'commissions:read', keys: ['commission_id', 'amount', 'currency', 'available_on'] },
  'commission.reversed': { scope: 'commissions:read', keys: ['commission_id', 'amount', 'currency', 'available_on'] },
  'commission.available': { scope: 'commissions:read', keys: ['commission_id', 'amount', 'currency', 'available_on'] },
  'link.created': { scope: 'creators:read', keys: ['link_id', 'campaign', 'is_default'] },
  'link.updated': { scope: 'creators:read', keys: ['link_id', 'status'] },
  'commission.updated': { scope: 'commissions:read', keys: ['commission_id', 'review_status'] },
  'payout.requested': { scope: 'payouts:read', keys: ['payout_id', 'amount', 'currency', 'paid_at'] },
  'payout.paid': { scope: 'payouts:read', keys: ['payout_id', 'amount', 'currency', 'paid_at'] }
};
const EVENT_TYPES = Object.keys(CATALOGUE);

const audit = (db, action, target = '', detail = null) => db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)',
  [String(action).slice(0, 80), String(target).slice(0, 80), detail == null ? null : String(detail).slice(0, 500)]);
const safeError = e => e?.safe ? String(e.safe).slice(0, 200) : e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'The request timed out' : 'The request failed';
const name80 = v => { const s = typeof v === 'string' ? v.trim() : ''; if (!s || s.length > 80) fail(400, 'Give a name of up to 80 characters.'); return s; };
const id = v => /^\d{1,18}$/.test(String(v)) ? String(v) : fail(404);

// ---------- Partner apps ----------
const REF_CTX = 'partner_apps.ref_key', SECRET_CTX = 'webhook_endpoints.secret', BODY_CTX = 'webhook_deliveries.body';
async function createApp(system, b) {
  const n = name80(b?.name);
  return transaction(system.pool, async db => {
    const r = await first(db, 'INSERT INTO partner_apps(name,ref_key_enc) VALUES($1,$2) RETURNING id', [n, system.privacy.encrypt(token(), REF_CTX)]);
    await audit(db, 'partner app create', String(r.id));
    return { id: Number(r.id) };
  });
}
const listApps = pool => rows(pool, `SELECT a.id,a.name,a.status,a.created_at,
  (SELECT count(*)::int FROM partner_app_creators l WHERE l.partner_app_id=a.id AND l.status='approved') AS approved_creators,
  (SELECT count(*)::int FROM connector_tokens t WHERE t.partner_app_id=a.id AND t.revoked_at IS NULL) AS active_keys,
  (SELECT count(*)::int FROM webhook_endpoints e WHERE e.partner_app_id=a.id AND e.status<>'deleted') AS endpoints,
  (SELECT max(d.delivered_at) FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id=d.endpoint_id WHERE e.partner_app_id=a.id) AS last_delivery
  FROM partner_apps a ORDER BY a.id`);
async function setAppStatus(system, appId, suspended) {
  await transaction(system.pool, async db => {
    (await first(db, 'UPDATE partner_apps SET status=$2 WHERE id=$1 RETURNING id', [id(appId), suspended ? 'suspended' : 'active'])) || fail(404);
    await audit(db, suspended ? 'partner app suspend' : 'partner app resume', String(appId));
  });
}

// ---------- Keys ----------
// Token shown once; only its sha256 is stored (same table and hashing as connector tokens).
async function issueKey(system, appId, scopes, label = '', db0 = null) {
  const s = [...new Set(Array.isArray(scopes) ? scopes : [scopes].filter(Boolean))];
  if (!s.length || s.some(x => !SCOPES.includes(x))) fail(400, 'Pick at least one valid scope.');
  const l = typeof label === 'string' ? label.trim().slice(0, 80) : '';
  const work = async db => {
    (await first(db, 'SELECT id FROM partner_apps WHERE id=$1', [id(appId)])) || fail(404);
    const value = `cak_partner_${token()}`;
    const r = await first(db, "INSERT INTO connector_tokens(purpose,partner_app_id,label,token_hash,scopes) VALUES('partner',$1,$2,$3,$4) RETURNING id",
      [appId, l, tokenHash(value), s]);
    await audit(db, 'partner key issue', `${appId}:${r.id}`, s.join(','));
    return { id: Number(r.id), token: value };
  };
  return db0 ? work(db0) : transaction(system.pool, work);
}
const listKeys = (pool, appId) => rows(pool, `SELECT id,label,scopes,created_at,last_used_at,revoked_at FROM connector_tokens
  WHERE partner_app_id=$1 ORDER BY revoked_at IS NOT NULL,id DESC`, [id(appId)]);
async function revokeKey(system, appId, keyId) {
  await transaction(system.pool, async db => {
    (await first(db, "UPDATE connector_tokens SET revoked_at=now() WHERE id=$1 AND partner_app_id=$2 AND revoked_at IS NULL RETURNING id", [id(keyId), id(appId)])) || fail(404);
    await audit(db, 'partner key revoke', `${appId}:${keyId}`);
  });
}
// New key with the same scopes and label; the old one stops at once.
async function rotateKey(system, appId, keyId) {
  return transaction(system.pool, async db => {
    const old = await first(db, "UPDATE connector_tokens SET revoked_at=now() WHERE id=$1 AND partner_app_id=$2 AND revoked_at IS NULL RETURNING scopes,label", [id(keyId), id(appId)]) || fail(404);
    await audit(db, 'partner key revoke', `${appId}:${keyId}`, 'rotated');
    return issueKey(system, appId, old.scopes, old.label, db);
  });
}
// Bearer partner token -> { id, partner_app_id, scopes } or null. Revoked keys and suspended apps are refused.
async function authenticate(pool, header) {
  const m = /^Bearer (cak_partner_[\w-]{43})$/.exec(String(header || ''));
  if (!m) return null;
  const h = tokenHash(m[1]);
  const t = await first(pool, `SELECT t.id,t.partner_app_id,t.scopes,t.token_hash FROM connector_tokens t JOIN partner_apps a ON a.id=t.partner_app_id
    WHERE t.token_hash=$1 AND t.purpose='partner' AND t.revoked_at IS NULL AND a.status='active'`, [h]);
  if (!t || !secretEqual(t.token_hash, h)) return null;
  await pool.query('UPDATE connector_tokens SET last_used_at=now() WHERE id=$1', [t.id]);
  return { id: Number(t.id), partner_app_id: Number(t.partner_app_id), scopes: t.scopes };
}
// Route helper: 403 with no data when a scope is missing.
const need = (tok, ...scopes) => { if (!tok || scopes.some(s => !tok.scopes.includes(s))) fail(403); };
// 120 calls per 60 s per token (spec 6.5, engineering constant). Call as rateLimit(tok.id) -> true when over.
const rateLimit = rateLimiter({ max: 120, window: 60000 });

// ---------- Creator approval ----------
// Always resolves the same way whether the code exists or not, so codes cannot be probed (route returns 202).
// code: the creator's link name as their link shows it, a retired name, or the older creator code.
async function requestLink(system, tok, code) {
  need(tok, 'creators:read');
  if (typeof code !== 'string' || code.length > 100) return;
  await transaction(system.pool, async db => {
    const c = (await links.resolveCreator(db, code))?.creator;
    if (c?.status !== 'active') return;
    const r = await first(db, `INSERT INTO partner_app_creators(partner_app_id,creator_id,status) VALUES($1,$2,'requested')
      ON CONFLICT (partner_app_id,creator_id) DO NOTHING RETURNING creator_id`, [tok.partner_app_id, c.id]);
    if (r) await audit(db, 'partner link request', `${tok.partner_app_id}:${c.id}`);
  });
}
const creatorApps = (pool, creatorId) => rows(pool, `SELECT a.id,a.name,l.status,l.requested_at,l.decided_at FROM partner_app_creators l
  JOIN partner_apps a ON a.id=l.partner_app_id WHERE l.creator_id=$1 ORDER BY l.requested_at DESC`, [creatorId]);
// Creator's own decision (hub, CSRF checked by the route). Revoke takes effect on the next read or delivery.
async function decideLink(system, creatorId, appId, decision) {
  if (!['approved', 'revoked'].includes(decision)) fail(400);
  await transaction(system.pool, async db => {
    (await first(db, 'UPDATE partner_app_creators SET status=$3,decided_at=now() WHERE partner_app_id=$1 AND creator_id=$2 RETURNING creator_id',
      [id(appId), creatorId, decision])) || fail(404);
    await audit(db, `partner link ${decision === 'approved' ? 'approve' : 'revoke'}`, `${appId}:${creatorId}`);
  });
}
// The creator behind a link name (live or retired) or older code, if this app is approved for them. slug: the name their link shows.
async function approvedCreator(db, appId, code) {
  const found = await links.resolveCreator(db, code);
  const c = found && await first(db, `SELECT c.id,c.code,c.display_name FROM creators c JOIN partner_app_creators l
    ON l.creator_id=c.id AND l.partner_app_id=$1 AND l.status='approved' WHERE c.id=$2 AND c.status='active'`, [appId, found.creator.id]);
  return c || fail(404);
}

// ---------- Envelope ----------
const contactRef = (refKey, contactId) => crypto.createHmac('sha256', refKey).update(`contact:${contactId}`).digest('hex').slice(0, 32);
const appRefKey = async (system, db, appId) => system.privacy.decrypt((await first(db, 'SELECT ref_key_enc FROM partner_apps WHERE id=$1', [appId])).ref_key_enc, REF_CTX);
// Owner endpoints have no app; their refs use a key derived from HMAC_KEY so they still never carry the raw contact id.
const ownerRefKey = env => crypto.createHmac('sha256', env.HMAC_KEY).update('partner-owner-ref').digest('hex');
// e: an events row joined with the creator's link name (creator_code, follows renames; creator_id does not change) and contact attribution. pii: owner endpoint with include_pii only.
// owner: true only for owner endpoints. Partners get the campaign fields of an attribution and a has_click_id flag, never the
// per-browser identifiers (fbp, fbc, fbclid, gclid and the like), which are personal data.
const PARTNER_ATTRIBUTION = ['campaign', 'utmSource', 'utmMedium', 'utmContent', 'utmKeyword', 'utmMatchType', 'utmCampaign'];
const CLICK_IDS = ['fbclid', 'gclid', 'msclikid', 'dclid', 'fbc', 'fbp', 'fbEventId', 'clickId'];
const partnerAttribution = a => {
  if (!a) return null;
  const out = Object.fromEntries(PARTNER_ATTRIBUTION.filter(k => a[k] != null).map(k => [k, a[k]]));
  if (CLICK_IDS.some(k => a[k])) out.has_click_id = true;
  return out;
};
function envelope(e, refKey, pii = null, owner = false) {
  const cat = CATALOGUE[e.type], src = e.data || {}, data = { creator_id: e.creator_id == null ? null : String(e.creator_id), creator_code: e.creator_code || null };
  for (const k of cat.keys) if (src[k] !== undefined) data[k] = src[k];
  if (cat.contact) data.contact_ref = e.contact_id ? contactRef(refKey, e.contact_id) : null;
  if (e.type === 'registration.created') {
    const shape = owner ? a => a || null : partnerAttribution;
    data.attribution_source = shape(e.attribution_source); data.last_attribution_source = shape(e.last_attribution_source);
  }
  if (pii && cat.pii) Object.assign(data, { first_name: pii.first_name || '', last_name: pii.last_name || '', email: pii.email || '', phone: pii.phone || '' });
  return { id: `evt_${e.id}`, type: e.type, api_version: API_VERSION, occurred_at: new Date(e.occurred_at).toISOString(), data };
}
const EVENT_SELECT = `SELECT e.*,COALESCE((SELECT slug FROM creator_slugs g WHERE g.creator_id=c.id AND g.retired_at IS NULL),c.code) AS creator_code,k.attribution_source,k.last_attribution_source,k.profile_enc,k.forgotten_at
  FROM events e LEFT JOIN creators c ON c.id=e.creator_id LEFT JOIN contacts k ON k.id=e.contact_id`;
const profile = (system, e) => !e.profile_enc || e.forgotten_at ? {} : JSON.parse(system.privacy.decrypt(e.profile_enc, 'contacts.profile_enc'));

// ---------- Partner API reads ----------
// code: the link name the creator's own links show (it follows a rename); creator_id: the creator's id, which never changes;
// url: the same address the creator copies from their Links page.
async function apiCreators(system, tok) {
  need(tok, 'creators:read');
  const list = await rows(system.pool, `SELECT c.id,c.code,c.display_name,(SELECT slug FROM creator_slugs g WHERE g.creator_id=c.id AND g.retired_at IS NULL) AS slug
    FROM creators c JOIN partner_app_creators l ON l.creator_id=c.id AND l.partner_app_id=$1 AND l.status='approved' WHERE c.status='active' ORDER BY c.id`, [tok.partner_app_id]);
  const all = list.length ? await rows(system.pool, 'SELECT creator_id,label,source,campaign,is_default,sub_id FROM creator_links WHERE creator_id=ANY($1) AND archived_at IS NULL ORDER BY is_default DESC,id', [list.map(c => c.id)]) : [];
  const s = await links.settings(system.pool);
  return Promise.all(list.map(async c => {
    const slug = await links.publicSlug(system.pool, c);
    return { creator_id: String(c.id), code: slug, display_name: system.privacy.decrypt(c.display_name, 'creators.display_name'),
      links: all.filter(l => l.creator_id === c.id).map(l => ({ label: l.label, source: l.source, campaign: l.campaign, url: links.urlFor(system.env, s, slug, l, { sub: l.sub_id }) })) };
  }));
}
const RANGES = { 7: 7, 30: 30, 90: 90, all: null };
// Straight from groupedMetrics, or read.js when read_api_partner is on. Money fields only with commissions:read; amounts are integer cents per currency.
async function apiStats(system, tok, code, range, now = new Date()) {
  need(tok, 'registrations:read');
  if (!(String(range) in RANGES)) fail(400, 'range must be 7, 30, 90 or all.');
  const c = await approvedCreator(system.pool, tok.partner_app_id, code), days = RANGES[String(range)];
  const win = days ? metrics.window(days, now) : { since: new Date(0), until: null };
  const m = (await require('../engine/attribution/screens').grouped(system.pool, 'partner', c.id, win.since, win.until))[c.id] || emptyMetrics();
  const out = { creator_id: String(c.id), code: await links.publicSlug(system.pool, c), range: String(range), clicks: m.clicks, registrations: m.registrations, attended: m.attended, partners: m.partners };
  if (tok.scopes.includes('commissions:read')) out.money = Object.fromEntries(Object.entries(m.money).map(([cur, v]) =>
    [cur, { earned: Number(v.earned), pending: Number(v.pending), paid: Number(v.paid), reversed: Number(v.reversed), clawback_owed: Number(v.clawback_owed) }]));
  return out;
}
// Events for approved creators only, filtered by the key's scopes, ascending id.
async function apiEvents(system, tok, { after = 0, limit = 50 } = {}) {
  need(tok, 'events:read');
  const a = /^\d{1,18}$/.test(String(after)) ? String(after) : fail(400, 'after must be an event id.');
  const n = Number(limit);
  if (!Number.isInteger(n) || n < 1 || n > 100) fail(400, 'limit must be 1 to 100.');
  const types = EVENT_TYPES.filter(t => tok.scopes.includes(CATALOGUE[t].scope));
  const list = await rows(system.pool, `${EVENT_SELECT} JOIN partner_app_creators l ON l.creator_id=e.creator_id AND l.partner_app_id=$1 AND l.status='approved'
    WHERE e.id>$2 AND e.type=ANY($3) ORDER BY e.id LIMIT $4`, [tok.partner_app_id, a, types, n]);
  const key = list.length ? await appRefKey(system, system.pool, tok.partner_app_id) : null;
  return list.map(e => envelope(e, key));
}

// ---------- Webhook endpoints ----------
function cleanEndpoint(b, partner) {
  const url = typeof b?.url === 'string' ? b.url.trim() : '';
  let u; try { u = new URL(url); } catch { fail(400, 'Enter a full https:// URL.'); }
  if (u.protocol !== 'https:' || u.username || u.password || url.length > 500) fail(400, 'Enter a full https:// URL.');
  if (net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && blocked(u.hostname.replace(/^\[|\]$/g, ''))) fail(400, 'That address is not allowed.');
  const types = [...new Set(Array.isArray(b.event_types) ? b.event_types : [b.event_types].filter(Boolean))];
  if (!types.length || types.some(t => !EVENT_TYPES.includes(t))) fail(400, 'Pick at least one event.');
  const pii = b.include_pii === true || b.include_pii === 'on';
  if (partner && pii) fail(400, 'Partner endpoints never receive personal data.');
  return { name: name80(b.name), url, types, pii };
}
// partnerAppId null = owner endpoint. A partner endpoint also needs every event's scope on the key (route passes tok).
async function createEndpoint(system, b, tok = null) {
  if (tok) need(tok, 'webhooks:write');
  const e = cleanEndpoint(b, !!tok);
  if (tok) for (const t of e.types) need(tok, CATALOGUE[t].scope);
  const secret = `whsec_${token()}`;
  return transaction(system.pool, async db => {
    const r = await first(db, `INSERT INTO webhook_endpoints(name,url,secret_enc,include_pii,partner_app_id,event_types) VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
      [e.name, e.url, system.privacy.encrypt(secret, SECRET_CTX), e.pii, tok?.partner_app_id || null, e.types]);
    await audit(db, 'webhook endpoint create', String(r.id), tok ? `partner ${tok.partner_app_id}` : 'owner');
    return { id: Number(r.id), secret };
  });
}
// Owner sees all (appId undefined) or one app's; a partner passes its own app id and sees only those.
const listEndpoints = (pool, appId) => rows(pool, `SELECT id,name,url,include_pii,status,consecutive_failures,last_ok_at,last_error,partner_app_id,event_types,created_at
  FROM webhook_endpoints WHERE status<>'deleted' AND ($1::bigint IS NULL OR partner_app_id=$1) ORDER BY id`, [appId ?? null]);
const apiListEndpoints = (system, tok) => { need(tok, 'webhooks:write'); return listEndpoints(system.pool, tok.partner_app_id); };
// scope: { owner: true } or a partner token. Another app's endpoint is 404.
async function ownEndpoint(db, endpointId, who) {
  const e = await first(db, "SELECT * FROM webhook_endpoints WHERE id=$1 AND status<>'deleted' FOR UPDATE", [id(endpointId)]);
  if (!e || (!who?.owner && String(e.partner_app_id) !== String(who?.partner_app_id))) fail(404);
  return e;
}
async function rotateEndpoint(system, endpointId, who) {
  if (!who?.owner) need(who, 'webhooks:write');
  const secret = `whsec_${token()}`;
  await transaction(system.pool, async db => {
    await ownEndpoint(db, endpointId, who);
    await db.query('UPDATE webhook_endpoints SET secret_enc=$2 WHERE id=$1', [endpointId, system.privacy.encrypt(secret, SECRET_CTX)]);
    await audit(db, 'webhook endpoint rotate', String(endpointId));
  });
  return { secret };
}
async function deleteEndpoint(system, endpointId, who) {
  if (!who?.owner) need(who, 'webhooks:write');
  await transaction(system.pool, async db => {
    await ownEndpoint(db, endpointId, who);
    await db.query("UPDATE webhook_endpoints SET status='deleted' WHERE id=$1", [endpointId]);
    await db.query("UPDATE webhook_deliveries SET status='failed',last_error='Endpoint deleted',locked_at=NULL WHERE endpoint_id=$1 AND status='queued'", [endpointId]);
    await audit(db, 'webhook endpoint delete', String(endpointId));
  });
}
// Owner only. Resume re-queues nothing; failed deliveries go again only through retryFailed.
async function setEndpointPaused(system, endpointId, paused) {
  await transaction(system.pool, async db => {
    await ownEndpoint(db, endpointId, { owner: true });
    await db.query(`UPDATE webhook_endpoints SET status=$2,consecutive_failures=CASE WHEN $2='active' THEN 0 ELSE consecutive_failures END WHERE id=$1`,
      [endpointId, paused ? 'paused' : 'active']);
    await audit(db, paused ? 'webhook endpoint pause' : 'webhook endpoint resume', String(endpointId));
  });
}

// ---------- Delivery log ----------
const listDeliveries = (pool, endpointId, limit = 100) => rows(pool, `SELECT id,event_id,run_id,idempotency_key,status,attempts,next_attempt_at,response_code,last_error,created_at,delivered_at
  FROM webhook_deliveries WHERE endpoint_id=$1 ORDER BY id DESC LIMIT $2`, [id(endpointId), Math.min(Math.max(Number(limit) || 100, 1), 500)]);
// Owner only, on request; every decrypt is audited.
async function deliveryBody(system, deliveryId) {
  return transaction(system.pool, async db => {
    const d = await first(db, 'SELECT id,body_enc FROM webhook_deliveries WHERE id=$1', [id(deliveryId)]) || fail(404);
    await audit(db, 'webhook delivery view', String(d.id));
    return JSON.parse(system.privacy.decrypt(d.body_enc, BODY_CTX));
  });
}
// Owner "Retry failed": one delivery or every failed one on an endpoint. Returns how many were queued again.
async function retryFailed(system, { endpointId, deliveryId } = {}) {
  if (!endpointId && !deliveryId) fail(400);
  return transaction(system.pool, async db => {
    const r = await db.query(`UPDATE webhook_deliveries d SET status='queued',attempts=0,next_attempt_at=now(),last_error=NULL,locked_at=NULL
      FROM webhook_endpoints e WHERE e.id=d.endpoint_id AND e.status<>'deleted' AND d.status='failed' AND ($1::bigint IS NULL OR d.endpoint_id=$1) AND ($2::bigint IS NULL OR d.id=$2)`,
    [endpointId ? id(endpointId) : null, deliveryId ? id(deliveryId) : null]);
    await audit(db, 'webhook delivery retry', String(endpointId || deliveryId), String(r.rowCount));
    return r.rowCount;
  });
}

// ---------- Fan-out ----------
// Claims events not yet fanned out and writes one delivery per matching active endpoint, key evt:<event>:<endpoint>.
// Partner endpoints only get events for creators who approved the app. Endpoints created after the event never get it.
async function fanout(system) {
  let made = 0, events = 0;
  for (;;) {
    const n = await transaction(system.pool, async db => {
      const list = await rows(db, `${EVENT_SELECT} WHERE e.hooks_done_at IS NULL ORDER BY e.id LIMIT $1 FOR UPDATE OF e SKIP LOCKED`, [platform.CLAIM_BATCH]);
      for (const e of list) {
        if (CATALOGUE[e.type]) {
          const eps = await rows(db, `SELECT w.id,w.partner_app_id,w.include_pii FROM webhook_endpoints w
            LEFT JOIN partner_apps a ON a.id=w.partner_app_id
            WHERE w.status='active' AND $1=ANY(w.event_types) AND w.created_at < (SELECT created_at FROM events WHERE id=$2)
              AND (w.partner_app_id IS NULL OR (a.status='active' AND EXISTS (SELECT 1 FROM partner_app_creators l
                WHERE l.partner_app_id=w.partner_app_id AND l.creator_id=$3 AND l.status='approved')))`, [e.type, e.id, e.creator_id]);
          for (const w of eps) {
            const key = w.partner_app_id ? await appRefKey(system, db, w.partner_app_id) : ownerRefKey(system.env);
            const body = JSON.stringify(envelope(e, key, !w.partner_app_id && w.include_pii ? profile(system, e) : null, !w.partner_app_id));
            const r = await db.query(`INSERT INTO webhook_deliveries(endpoint_id,event_id,idempotency_key,body_enc) VALUES($1,$2,$3,$4)
              ON CONFLICT (idempotency_key) DO NOTHING`, [w.id, e.id, `evt:${e.id}:${w.id}`, system.privacy.encrypt(body, BODY_CTX)]);
            made += r.rowCount;
          }
        }
        await db.query('UPDATE events SET hooks_done_at=now() WHERE id=$1', [e.id]);
      }
      return list.length;
    });
    events += n;
    if (n < platform.CLAIM_BATCH) break;
  }
  return { events, deliveries: made };
}

// ---------- Signing ----------
// X-CA-Signature: t=<unix seconds>,v1=<hex HMAC_SHA256(secret, t + '.' + rawBody)>. Same scheme as Stripe, so verify reuses verifyStripe.
const sign = (secret, raw, now = Date.now()) => {
  const t = Math.floor(now / 1000);
  return `t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.`).update(raw).digest('hex')}`;
};
const verify = (raw, header, secret, now = Date.now()) => verifyStripe(raw, header, secret, now);

// ---------- SSRF-safe sender ----------
const blockList = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blockList.addSubnet(a, p, 'ipv4');
// NAT64 (64:ff9b::/96, 64:ff9b:1::/48) and 6to4 (2002::/16) embed an IPv4 address, so they could reach metadata or private hosts.
for (const [a, p] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2002::', 16], ['fc00::', 7], ['fe80::', 10],
  ['fec0::', 10], ['ff00::', 8]]) blockList.addSubnet(a, p, 'ipv6');
function blocked(address) {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (v4) return blockList.check(v4, 'ipv4');
  const fam = net.isIP(address);
  return !fam || blockList.check(address, fam === 4 ? 'ipv4' : 'ipv6');
}
// Resolves, refuses if any address is private, then hands back the vetted address so the socket connects to it (pinned).
const guardedLookup = (resolve = dns.lookup) => (hostname, options, cb) => {
  resolve(hostname, { all: true }, (err, list) => {
    if (err) return cb(err);
    if (!list?.length || list.some(a => blocked(a.address))) return cb(Object.assign(new Error('Address not allowed'), { code: 'EBLOCKED', safe: 'That address is not allowed' }));
    const a = list[0];
    return options?.all ? cb(null, [a]) : cb(null, a.address, a.family);
  });
};
// One POST. No redirects (https.request never follows them), 10 s timeout, response body capped and discarded.
function send({ url, headers, body }, { lookup } = {}) {
  return new Promise((resolve, reject) => {
    let u; try { u = new URL(url); } catch { return reject(Object.assign(new Error('bad url'), { safe: 'Bad URL' })); }
    if (u.protocol !== 'https:') return reject(Object.assign(new Error('not https'), { safe: 'Only https is allowed' }));
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && blocked(host)) return reject(Object.assign(new Error('blocked'), { safe: 'That address is not allowed' }));
    const req = https.request(u, { method: 'POST', headers: { ...headers, 'Content-Length': Buffer.byteLength(body) }, lookup: guardedLookup(lookup), timeout: TIMEOUT_MS }, res => {
      let got = 0;
      res.on('data', c => { got += c.length; if (got > RESPONSE_BYTES) res.destroy(); });
      res.on('close', () => resolve({ status: res.statusCode }));
      res.on('error', () => resolve({ status: res.statusCode }));
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { name: 'TimeoutError' })));
    req.on('error', reject);
    req.end(body);
  });
}

// ---------- Delivery ----------
const backoff = attempts => platform.BACKOFF_MINUTES[Math.min(attempts, platform.BACKOFF_MINUTES.length) - 1];
// opts.send(request) -> { status } replaces the real sender in tests. Paused or deleted endpoints are not claimed.
async function deliver(system, { send: sendImpl = send } = {}) {
  const { pool } = system, out = { delivered: 0, retried: 0, failed: 0, paused: 0 };
  // Fan-out rows only (run_id IS NULL); workflows.deliver owns workflow rows. Settles match the row's lock (platform.relock).
  await pool.query(`UPDATE webhook_deliveries SET status='queued',locked_at=NULL WHERE status='sending' AND run_id IS NULL AND locked_at < now() - $1 * interval '1 minute'`, [platform.REAPER_MINUTES]);
  const claimed = await rows(pool, `UPDATE webhook_deliveries SET status='sending',locked_at=now(),attempts=attempts+1
    WHERE id IN (SELECT d.id FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id=d.endpoint_id AND e.status='active'
      WHERE d.status='queued' AND d.run_id IS NULL AND d.next_attempt_at<=now() ORDER BY d.next_attempt_at,d.id LIMIT $1 FOR UPDATE OF d SKIP LOCKED) RETURNING *,locked_at::text AS lock`, [platform.CLAIM_BATCH]);
  for (const d of claimed) {
    if (!await platform.relock(pool, 'webhook_deliveries', 'sending', d)) continue;
    const e = await first(pool, `SELECT w.*,a.status AS app_status FROM webhook_endpoints w LEFT JOIN partner_apps a ON a.id=w.partner_app_id WHERE w.id=$1`, [d.endpoint_id]);
    // Paused or deleted during this pass: put it back untouched.
    if (e.status !== 'active') { await pool.query("UPDATE webhook_deliveries SET status='queued',attempts=attempts-1,locked_at=NULL WHERE id=$1 AND status='sending' AND locked_at=$2::timestamptz", [d.id, d.lock]); continue; }
    // Revoke or suspend after fan-out still stops the send.
    if (e.partner_app_id && (e.app_status !== 'active' || (d.event_id && !(await first(pool, `SELECT 1 AS x FROM events ev JOIN partner_app_creators l
      ON l.creator_id=ev.creator_id AND l.partner_app_id=$2 AND l.status='approved' WHERE ev.id=$1`, [d.event_id, e.partner_app_id]))))) {
      await pool.query("UPDATE webhook_deliveries SET status='failed',last_error='Access revoked',locked_at=NULL WHERE id=$1 AND status='sending' AND locked_at=$2::timestamptz", [d.id, d.lock]);
      out.failed++; continue;
    }
    let status = null, error = null;
    try {
      const raw = system.privacy.decrypt(d.body_enc, BODY_CTX), secret = system.privacy.decrypt(e.secret_enc, SECRET_CTX);
      const r = await sendImpl({ url: e.url, body: raw, headers: { 'Content-Type': 'application/json', 'User-Agent': 'CreatorArmy-Webhooks/1',
        'X-CA-Signature': sign(secret, raw), 'X-CA-Event-Id': d.event_id ? `evt_${d.event_id}` : '', 'Idempotency-Key': d.idempotency_key } });
      status = Number(r?.status) || null;
      if (!(status >= 200 && status < 300)) error = status ? `Endpoint answered ${status}` : 'No response';
    } catch (err) { error = safeError(err); }
    if (!error) {
      await transaction(pool, async db => {
        await db.query("UPDATE webhook_deliveries SET status='delivered',response_code=$2,last_error=NULL,delivered_at=now(),locked_at=NULL WHERE id=$1 AND status='sending' AND locked_at=$3::timestamptz", [d.id, status, d.lock]);
        await db.query('UPDATE webhook_endpoints SET consecutive_failures=0,last_ok_at=now(),last_error=NULL WHERE id=$1', [e.id]);
      });
      out.delivered++; continue;
    }
    await transaction(pool, async db => {
      if (d.attempts < platform.MAX_ATTEMPTS) {
        await db.query(`UPDATE webhook_deliveries SET status='queued',next_attempt_at=now() + $2 * interval '1 minute',response_code=$3,last_error=$4,locked_at=NULL
          WHERE id=$1 AND status='sending' AND locked_at=$5::timestamptz`, [d.id, backoff(d.attempts), status, error, d.lock]);
        out.retried++;
      } else {
        await db.query("UPDATE webhook_deliveries SET status='failed',response_code=$2,last_error=$3,locked_at=NULL WHERE id=$1 AND status='sending' AND locked_at=$4::timestamptz", [d.id, status, error, d.lock]);
        await audit(db, 'webhook delivery failed', String(d.id), error);
        out.failed++;
      }
      const w = await first(db, `UPDATE webhook_endpoints SET consecutive_failures=consecutive_failures+1,last_error=$2,
        status=CASE WHEN status='active' AND consecutive_failures+1>=$3 THEN 'paused' ELSE status END WHERE id=$1 RETURNING status,name`, [e.id, error, PAUSE_AFTER]);
      if (w.status === 'paused' && e.status === 'active') {
        e.status = 'paused';
        out.paused++;
        await audit(db, 'webhook endpoint paused', String(e.id), `${PAUSE_AFTER} failed deliveries in a row`);
        await notifyOwner(db, system, e.id, w.name);
      }
    });
  }
  return out;
}
// Owner email through the outbox, only when the owner has set a notify address.
async function notifyOwner(db, system, endpointId, name) {
  const to = (await first(db, "SELECT value FROM platform_settings WHERE key='owner_notify_email'"))?.value;
  if (!to) return;
  await platform.outbox.queue(db, system, { channel: 'email', audience: 'owner', source: 'notification', marketing: false, to,
    idempotencyKey: `hook-paused:${endpointId}:${Date.now()}`, subject: 'A webhook endpoint was paused',
    body: `The webhook endpoint "${name}" failed ${PAUSE_AFTER} deliveries in a row and is paused. Open Webhooks in the console to resume it and retry failed deliveries.` });
}

// One scheduler pass: fan-out then delivery. Register next to platform.pass with its own in-flight guard.
let running = null;
async function pass(system, opts) {
  if (running) return null;
  running = (async () => ({ fanout: await fanout(system), deliver: await deliver(system, opts) }))().finally(() => { running = null; });
  return running;
}

module.exports = {
  PAUSE_AFTER, TIMEOUT_MS, API_VERSION, SCOPES, CATALOGUE, EVENT_TYPES,
  apps: { create: createApp, list: listApps, setSuspended: setAppStatus },
  keys: { issue: issueKey, list: listKeys, revoke: revokeKey, rotate: rotateKey },
  authenticate, need, rateLimit,
  links: { request: requestLink, forCreator: creatorApps, decide: decideLink },
  api: { creators: apiCreators, stats: apiStats, events: apiEvents, webhooks: { list: apiListEndpoints, create: createEndpoint, rotate: rotateEndpoint, remove: deleteEndpoint } },
  endpoints: { create: createEndpoint, list: listEndpoints, rotate: rotateEndpoint, remove: deleteEndpoint, setPaused: setEndpointPaused },
  deliveries: { list: listDeliveries, body: deliveryBody, retry: retryFailed },
  envelope, contactRef, sign, verify, blocked, guardedLookup, send, fanout, deliver, pass
};
