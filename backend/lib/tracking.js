// Packet 3 tracking: every tracked visit is a touch; contacts, registrations and sales get a first and a last touch,
// with GHL's AttributionSource key names and GHL's session source rules (research/ghl/tracking.md 1.2, 1.3).
// Reporting only. Nothing here reads or writes commissions; credit still comes only from syncCommission.
// `system` is { pool, privacy, env: { PUBLIC_URL }, log } as in lib/platform.js. Functions taking `db` run inside the caller's transaction.
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const { token } = require('./security');
const { WINDOW } = require('./rules');
const platform = require('./platform');

const COOKIE = 'ca_cid', CID = /^[\w-]{43}$/;
// Query keys kept on a stored url (spec 3.3). Everything else is dropped, so an email or token in a query is never stored.
const PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_keyword', 'utm_matchtype', 'campaign_id', 'ad_group_id',
  'ad_id', 'fbclid', 'gclid', 'msclkid', 'dclid', 'wbraid', 'gbraid', 'ctwa_clid', 'creator', 'cid'];
// Touch columns and their length limits (migration 013).
const COLUMNS = { utm_source: 200, utm_medium: 200, utm_campaign: 200, utm_content: 200, utm_term: 200, utm_matchtype: 50, campaign_id: 100,
  ad_group_id: 100, ad_id: 100, fbclid: 500, gclid: 500, msclkid: 500, dclid: 500, wbraid: 500, gbraid: 500, ctwa_clid: 500 };
const SOURCES = ['Paid Search', 'Paid Social', 'Direct Traffic', 'Organic Search', 'Social Media', 'Referrals', 'Others', 'CRM UI', 'Third-Party'];
// Stored medium per touch kind. A capture (our form, a GHL form) carries GHL's asset type, 'form', so the Medium filter values match GHL
// (tracking.md 1.2, 2.6); a GHL touch keeps GHL's own value ('survey', 'calendar', ...). The touch kind stays in touches.kind.
const MEDIUM = { link: 'creator_link', funnel: 'funnel', form: 'form', ghl: 'form', manual: 'manual_credit', code: 'referral_code' };
const CREATOR_PLATFORMS = ['instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'x'];
const SOCIAL_HOSTS = ['facebook.com', 'fb.com', 'instagram.com', 'tiktok.com', 'youtube.com', 'youtu.be', 'linkedin.com', 'lnkd.in', 'x.com',
  'twitter.com', 't.co', 'reddit.com', 'pinterest.com', 'threads.net', 'snapchat.com'];
const SEARCH_HOSTS = ['yahoo.com', 'bing.com', 'duckduckgo.com'];
const under = (host, list) => list.some(d => host === d || host.endsWith('.' + d));
const isGoogle = host => /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host);
// GHL AttributionSource keys (spec 3.5, plus utmCampaign and clickId from GHL's merge fields, tracking.md 1.2 and 5.11, as platform.GHL_KEYS has).
// ip, userAgent, fbc, fbp and fbEventId are never produced. utm_term holds utmKeyword (utm_keyword wins when both are sent).
const GHL = { url: 'url', campaign: 'utm_campaign', utmSource: 'utm_source', utmMedium: 'utm_medium', utmContent: 'utm_content', utmKeyword: 'utm_term',
  utmMatchType: 'utm_matchtype', utmCampaign: 'utm_campaign', referrer: 'referrer', campaignId: 'campaign_id', adGroupId: 'ad_group_id', adId: 'ad_id',
  fbclid: 'fbclid', gclid: 'gclid', msclikid: 'msclkid', dclid: 'dclid', sessionSource: 'session_source', medium: 'medium', mediumId: 'medium_id',
  clickId: t => t.gclid || t.fbclid || t.msclkid || null };
// GHL needs a url on every attribution; a hand credit has none, so it carries a fixed label the way a GHL 'Trigger Link' entry does.
const MANUAL_URL = 'CRM UI';
// A non-URL GHL url value such as 'Trigger Link' (tracking.md 1.2). Words only, so an email or a script URL is never stored.
const LITERAL_URL = /^[\w .-]{1,100}$/;

const audit = (db, action, target, detail = null) => db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', [action, String(target), detail]);
const host = v => { try { return new URL(v).hostname.toLowerCase(); } catch { return ''; } };
const http = v => { try { const u = new URL(String(v)); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u : null; } catch { return null; } };

// A person behind the request? Link-preview unfurlers (Slack, iMessage, WhatsApp, Facebook, X, LinkedIn, Discord, Telegram), crawlers, scripts and
// browser prefetch fetch a shared link with nobody there; they are redirected but never counted or given a cookie. iMessage previews present as
// facebookexternalhit/Twitterbot, so those names are covered. A missing user agent is not a browser.
const ROBOT = /bot(?=[\/\s;:)-]|$)|crawl|spider|slurp|preview|facebookexternalhit|facebot|meta-external|whatsapp|slack|discord|telegram|skype|embedly|pinterest|apple-?pubsub|headless|lighthouse|pingdom|uptime|monitor|python-requests|python-httpx|phantomjs|inspectiontool|facebookcatalog|curl\/|wget|go-http-client|okhttp|axios|node-fetch|java\/|libwww|httpclient/i;
// Why a request is not a person, or null. Prefetch is checked first (spec 7.2) so a prefetching browser is not called a bot.
const PREFETCH = /prefetch|prerender|preview/i;
const botReason = headers => {
  if (PREFETCH.test(`${headers.purpose || ''} ${headers['sec-purpose'] || ''} ${headers['x-purpose'] || ''} ${headers['x-moz'] || ''}`)) return 'prefetch';
  const ua = String(headers['user-agent'] || '');
  return !ua.trim() || ROBOT.test(ua) ? 'bot' : null;
};
const human = headers => !botReason(headers);

// Visitor id for every touch. A cookie of the wrong shape is ignored and a fresh id issued.
const visitor = value => CID.test(value || '') ? { id: value, fresh: false } : { id: token(), fresh: true };

// Keeps scheme, host, path and the tracked keys only. Returns null for anything that is not an http(s) URL.
function cleanUrl(value) {
  const u = http(value);
  if (!u) return null;
  const kept = new URLSearchParams(), params = {};
  for (const k of PARAMS) { const v = u.searchParams.get(k); if (v) { kept.set(k, v); params[k] = v; } }
  const q = kept.toString();
  return { url: (u.origin + u.pathname + (q ? '?' + q : '')).slice(0, 2000), params };
}
// Origin plus path; query and fragment dropped. Our own host is not a referrer.
function cleanReferrer(value, publicUrl) {
  const u = http(value);
  if (!u || u.host === http(publicUrl)?.host) return null;
  return (u.origin + u.pathname).slice(0, 500);
}

// GHL session source order, first match wins, case sensitive (Tracking 1.3), with our creator link rule first.
function sessionSource(t) {
  if (t.kind === 'manual') return 'CRM UI';
  if (t.kind === 'ghl' && SOURCES.includes(t.session_source)) return t.session_source;
  const src = t.utm_source || '', ref = t.referrer ? host(t.referrer) : '';
  if (t.kind === 'link') {
    if (CREATOR_PLATFORMS.includes(src)) return 'Social Media';
    if (src === 'email') return 'Others';
  }
  if (src.includes('adwords')) return 'Paid Search';
  if (t.gclid || t.wbraid || t.gbraid || t.msclkid) return 'Paid Search';
  if ((t.utm_source || t.utm_medium || t.utm_campaign) && isGoogle(ref)) return 'Paid Search';
  if (['fb_ad', 'linkedin_ad', 'twitter_ad', 'reddit_ad'].some(s => src.includes(s)) || t.ctwa_clid) return 'Paid Social';
  if (ref && under(ref, SOCIAL_HOSTS)) return 'Social Media';
  if (ref && (isGoogle(ref) || under(ref, SEARCH_HOSTS))) return 'Organic Search';
  if (ref) return 'Referrals';
  if (!PARAMS.some(k => t[k] || (k === 'utm_keyword' && t.utm_term))) return 'Direct Traffic';
  return 'Others';
}

// GHL-shaped object for a touch row: every key in GHL's list, null where we hold nothing.
const ghl = touch => {
  if (!touch) return null;
  const o = Object.fromEntries(Object.entries(GHL).map(([k, col]) => [k, (typeof col === 'function' ? col(touch) : touch[col]) ?? null]));
  if (o.url == null && touch.kind === 'manual') o.url = MANUAL_URL;
  return o;
};

// Writes one touch. Returns the row, or null when the visit carries nothing to track (spec 3.3).
// input: { kind, cookieId, contactId, url, referrer, creatorId, clickId, linkTemplateId, funnelViewId, paymentId, medium, mediumId, ip, ua, at, extra }
// medium: GHL's own medium string, kept for kind 'ghl' only. A form touch may have no url (the page that sent it is unknown).
// `extra` holds parameter values that did not come from the url (GHL attributionSource); url values win.
async function record(db, system, input) {
  const kind = input.kind;
  if (!MEDIUM[kind]) fail(400, 'Unknown touch kind.');
  const cookieId = CID.test(input.cookieId || '') ? input.cookieId : null;
  let contactId = input.contactId || null;
  if (!cookieId && !contactId && !['ghl', 'manual'].includes(kind)) return null;
  let cleaned = cleanUrl(input.url);
  if (!cleaned && input.url == null && ['manual', 'form'].includes(kind)) cleaned = { url: null, params: {} };
  if (!cleaned && kind === 'ghl' && LITERAL_URL.test(String(input.url ?? '').trim())) cleaned = { url: String(input.url).trim(), params: {} };
  if (!cleaned) return null;
  const referrer = cleanReferrer(input.referrer, system.env.PUBLIC_URL);
  const p = { ...(input.extra || {}), ...cleaned.params };
  if (p.utm_keyword) p.utm_term = p.utm_keyword; // GHL reads utm_keyword into utmKeyword (tracking.md 1.4)
  // Internal step-to-step funnel views are not touches.
  if (kind === 'funnel' && !referrer && !PARAMS.some(k => p[k])) return null;
  const t = { kind, referrer, session_source: input.extra?.session_source };
  for (const [col, max] of Object.entries(COLUMNS)) t[col] = typeof p[col] === 'string' && p[col].trim() ? p[col].trim().slice(0, max) : null;
  if (!contactId && cookieId) contactId = (await first(db, 'SELECT contact_id FROM touches WHERE cookie_id=$1 AND contact_id IS NOT NULL ORDER BY ts DESC,id DESC LIMIT 1', [cookieId]))?.contact_id || null;
  const creatorId = input.creatorId || null;
  const linkId = input.linkId || kind === 'link' && creatorId && t.utm_campaign
    ? (await first(db, 'SELECT id FROM creator_links WHERE creator_id=$1 AND campaign=$2 AND archived_at IS NULL', [creatorId, t.utm_campaign]))?.id || null : null;
  const templateId = /^\d{1,18}$/.test(String(input.linkTemplateId ?? '')) ? String(input.linkTemplateId) : null;
  const medium = kind === 'ghl' && typeof input.medium === 'string' && input.medium.trim() ? input.medium.trim().slice(0, 100) : MEDIUM[kind];
  const cols = ['cookie_id', 'contact_id', 'kind', 'creator_id', 'link_id', 'sub_id', 'link_template_id', 'click_id', 'funnel_view_id', 'payment_id', 'medium', 'medium_id', 'url', 'referrer',
    ...Object.keys(COLUMNS), 'session_source', 'ip_hmac', 'ua', 'ts'];
  const values = [cookieId, contactId, kind, creatorId, linkId, input.subId || null, templateId, input.clickId || null, input.funnelViewId || null, input.paymentId || null, medium,
    input.mediumId ? String(input.mediumId).slice(0, 100) : null, cleaned.url, referrer, ...Object.keys(COLUMNS).map(c => t[c]), sessionSource(t),
    typeof input.ip === 'string' && input.ip ? system.privacy.ip(input.ip) : null, typeof input.ua === 'string' ? input.ua.slice(0, 500) : null, input.at ? new Date(input.at) : new Date()];
  // A click or a manual credit is written once; a replay returns the stored touch.
  const touch = await first(db, `INSERT INTO touches(${cols.join(',')}) VALUES(${cols.map((_, i) => '$' + (i + 1)).join(',')})
    ON CONFLICT DO NOTHING RETURNING *`, values)
    || await first(db, input.clickId ? 'SELECT * FROM touches WHERE click_id=$1' : "SELECT * FROM touches WHERE payment_id=$1 AND kind='manual'", [input.clickId || input.paymentId]);
  if (kind === 'link' && input.clickId) await platform.events.emit(db, { type: 'link.clicked', dedupeKey: `click:${input.clickId}`, creatorId, contactId,
    data: { link_id: linkId && Number(linkId), link_template_id: templateId && Number(templateId), utm_source: t.utm_source, utm_campaign: t.utm_campaign }, occurredAt: touch.ts });
  return touch;
}

// GHL sync (packet 6): a touch from one GHL AttributionSource object and the submission page url. medium and mediumId are GHL's.
async function fromGhl(db, system, { contactId, source = {}, pageUrl, at }) {
  const extra = {};
  for (const [k, col] of Object.entries(GHL))
    if (typeof col === 'string' && !['url', 'referrer', 'medium', 'medium_id'].includes(col) && typeof source[k] === 'string' && source[k].trim()) extra[col] ??= source[k];
  // GHL's own session url wins; the submission page stands in when GHL sent none.
  return record(db, system, { kind: 'ghl', contactId, url: source.url || pageUrl, referrer: source.referrer, extra, at,
    medium: source.medium, mediumId: source.mediumId });
}
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// A GHL contact's attributionSource and lastAttributionSource become ghl touches (spec 3.3 item 4) and set the contact's first and last
// touch with the same rules as a registration: first once, last moves. Returns { first, last } touch ids.
async function attachGhl(db, system, { contactId, attributionSource, lastAttributionSource, pageUrl, at }) {
  const src = attributionSource && typeof attributionSource === 'object' ? attributionSource : null;
  const firstTouch = src || pageUrl ? await fromGhl(db, system, { contactId, source: src || {}, pageUrl, at }) : null;
  const lastSrc = lastAttributionSource && typeof lastAttributionSource === 'object' && !same(lastAttributionSource, src) ? lastAttributionSource : null;
  const lastTouch = lastSrc ? await fromGhl(db, system, { contactId, source: lastSrc, pageUrl, at }) || firstTouch : firstTouch;
  if (!firstTouch && !lastTouch) return { first: null, last: null };
  const c = await first(db, 'SELECT first_touch_id FROM contacts WHERE id=$1 FOR UPDATE', [contactId]) || fail(404);
  const f = c.first_touch_id ? null : firstTouch || lastTouch;
  await db.query(`UPDATE contacts SET first_touch_id=COALESCE(first_touch_id,$2),attribution_source=CASE WHEN $2::bigint IS NOT NULL THEN $3::jsonb ELSE attribution_source END,
    last_touch_id=COALESCE($4,last_touch_id),last_attribution_source=COALESCE($5::jsonb,last_attribution_source),updated_at=now() WHERE id=$1`,
  [contactId, f?.id || null, f && JSON.stringify(ghl(f)), lastTouch?.id || null, lastTouch && JSON.stringify(ghl(lastTouch))]);
  await audit(db, 'contact attribution', contactId, 'ghl');
  return { first: Number(c.first_touch_id || f.id), last: lastTouch && Number(lastTouch.id) };
}

const touchRow = (db, id) => id ? first(db, 'SELECT * FROM touches WHERE id=$1', [id]) : null;
const SOURCE_MAX = 200;
// GHL's ?source= sets the plain Contact Source string, separate from attribution (tracking.md 1.4, 3.1 step 8).
const contactSource = pageUrl => { const v = http(pageUrl)?.searchParams.get('source')?.trim(); return v ? v.slice(0, SOURCE_MAX) : null; };

// Inside the registration transaction, after contacts.upsert.
// Contact: GHL records attribution at the submit, so the converting visit (the page that carried the form, its UTMs and referrer)
// is always a 'form' touch. It becomes First Attribution when the contact has none and is always Latest Attribution (tracking.md 3.1 steps 3 to 6).
// Registration: keeps our click model for creator reports: first is the earliest touch in WINDOW, last the latest visit before the form.
// pageUrl and utm fall back to the stored registration payload (page_url, utm). A GHL-synced registration writes no form touch:
// the GHL touches from attachGhl already are that submit.
// clickId: the click that credited it, part of this registration's path even when the page moved to another browser (whose history stays its own).
async function attachRegistration(db, system, { registrationId, contactId, cookieId, clickId = null, pageUrl, referrer, ip, ua, at, utm, mediumId }) {
  const now = at ? new Date(at) : new Date(), cid = CID.test(cookieId || '') ? cookieId : null, since = new Date(+now - WINDOW);
  if (cid) await db.query('UPDATE touches SET contact_id=$1 WHERE cookie_id=$2 AND contact_id IS NULL', [contactId, cid]);
  let payload = {};
  if (registrationId && (pageUrl == null || utm == null)) {
    const r = await first(db, 'SELECT payload_enc FROM registrations WHERE id=$1', [registrationId]);
    if (r) payload = JSON.parse(system.privacy.decrypt(r.payload_enc, 'registrations.payload_enc'));
    pageUrl ??= typeof payload.page_url === 'string' ? payload.page_url : null; utm ??= payload.utm;
  }
  const extra = utm && typeof utm === 'object' ? Object.fromEntries(Object.entries(utm).filter(([k, v]) => PARAMS.includes(k) && typeof v === 'string')) : {};
  const form = payload.source === 'ghl_sync' ? null
    : await record(db, system, { kind: 'form', cookieId: cid, contactId, url: pageUrl ?? null, referrer, ip, ua, at: now, extra, mediumId });
  const c = await first(db, 'SELECT first_touch_id,last_touch_id FROM contacts WHERE id=$1 FOR UPDATE', [contactId]) || fail(404);
  const scope = 'contact_id=$1 OR ($2::text IS NOT NULL AND cookie_id=$2) OR ($3::bigint IS NOT NULL AND click_id=$3)';
  const regFirst = (await first(db, `SELECT id FROM touches WHERE (${scope}) AND ts BETWEEN $4 AND $5 ORDER BY ts,id LIMIT 1`, [contactId, cid, clickId, since, now]))?.id || form?.id || null;
  const regLast = (await first(db, `SELECT id FROM touches WHERE (${scope}) AND ts<=$4 AND kind<>'form' ORDER BY ts DESC,id DESC LIMIT 1`, [contactId, cid, clickId, now]))?.id || form?.id || null;
  if (registrationId) await db.query(`UPDATE registrations SET contact_id=COALESCE(contact_id,$1),first_touch_id=COALESCE(first_touch_id,$2),
    last_touch_id=COALESCE(last_touch_id,$3) WHERE id=$4`, [contactId, regFirst, regLast, registrationId]);
  if (form) {
    const g = JSON.stringify(ghl(form));
    // First time tracking runs for this contact, the touch object replaces the provisional UTM-only value contacts.upsert wrote.
    await db.query(`UPDATE contacts SET first_touch_id=COALESCE(first_touch_id,$2),attribution_source=CASE WHEN first_touch_id IS NULL THEN $3::jsonb ELSE attribution_source END,
      last_touch_id=$2,last_attribution_source=$3::jsonb,source=COALESCE($4,source),updated_at=now() WHERE id=$1`, [contactId, form.id, g, contactSource(pageUrl)]);
  }
  await audit(db, 'contact attribution', contactId, registrationId ? `registration ${registrationId}` : null);
  const firstId = c.first_touch_id || form?.id || null, lastId = form?.id || c.last_touch_id || null;
  return { first: firstId && Number(firstId), last: lastId && Number(lastId), registrationFirst: regFirst && Number(regFirst), registrationLast: regLast && Number(regLast) };
}

// After the payment upsert. Order: link data (the buyer's visitor cookie, e.g. from checkout metadata), then email match,
// then the owner's manual credit. Set once; a later event never moves them. Never reads or writes commissions.
async function attributeSale(db, system, paymentId, { cookieId } = {}) {
  const p = await first(db, 'SELECT * FROM payments WHERE id=$1 FOR UPDATE', [paymentId]) || fail(404);
  if (p.touch_method) return { method: p.touch_method, first: p.first_touch_id && Number(p.first_touch_id), last: p.last_touch_id && Number(p.last_touch_id) };
  const since = new Date(+p.ts - WINDOW), cid = CID.test(cookieId || '') ? cookieId : null;
  let contactId = p.contact_id || (p.email_hmac && (await first(db, 'SELECT id FROM contacts WHERE email_hmac=$1', [p.email_hmac]))?.id) || null;
  let method = null, firstId = null, lastId = null;
  if (cid) {
    const last = await first(db, 'SELECT id,contact_id FROM touches WHERE cookie_id=$1 AND ts BETWEEN $2 AND $3 ORDER BY ts DESC,id DESC LIMIT 1', [cid, since, p.ts]);
    if (last) {
      method = 'link'; lastId = last.id;
      contactId ||= last.contact_id || (await first(db, 'SELECT contact_id FROM touches WHERE cookie_id=$1 AND contact_id IS NOT NULL LIMIT 1', [cid]))?.contact_id || null;
      firstId = (contactId && (await first(db, 'SELECT first_touch_id FROM contacts WHERE id=$1', [contactId]))?.first_touch_id)
        || (await first(db, 'SELECT id FROM touches WHERE cookie_id=$1 AND ts BETWEEN $2 AND $3 ORDER BY ts,id LIMIT 1', [cid, since, p.ts])).id;
    }
  }
  if (!method && contactId) {
    lastId = (await first(db, 'SELECT id FROM touches WHERE contact_id=$1 AND ts<=$2 ORDER BY ts DESC,id DESC LIMIT 1', [contactId, p.ts]))?.id || null;
    firstId = (await first(db, 'SELECT first_touch_id FROM contacts WHERE id=$1', [contactId]))?.first_touch_id || lastId;
    if (lastId) method = 'email';
  }
  if (!method) {
    const credit = await first(db, 'SELECT creator_id,touch_at FROM payment_credits WHERE payment_id=$1', [p.id]);
    if (credit) {
      const t = await record(db, system, { kind: 'manual', contactId, creatorId: credit.creator_id, paymentId: p.id, at: credit.touch_at });
      method = 'manual'; firstId = lastId = t.id;
    }
  }
  if (!method) return null;
  await db.query(`UPDATE payments SET contact_id=COALESCE(contact_id,$2),first_touch_id=COALESCE(first_touch_id,$3),last_touch_id=COALESCE(last_touch_id,$4),
    touch_method=COALESCE(touch_method,$5) WHERE id=$1`, [p.id, contactId, firstId, lastId, method]);
  // A sale is a recorded interaction (GHL order form): it moves the contact's Latest Attribution when its last touch is newer.
  if (contactId && lastId) await db.query(`UPDATE contacts c SET last_touch_id=t.id,last_attribution_source=$3::jsonb,updated_at=now() FROM touches t
    WHERE c.id=$1 AND t.id=$2 AND (c.last_touch_id IS NULL OR t.ts > (SELECT ts FROM touches WHERE id=c.last_touch_id))`,
  [contactId, lastId, JSON.stringify(ghl(await touchRow(db, lastId)))]);
  await audit(db, 'sale attribution', p.id, method);
  return { method, first: Number(firstId), last: Number(lastId) };
}

// Owner only, else 404. One list, newest first, plus first and latest attribution with GHL keys. Writes 'contact view'.
// Message bodies are never read. Money is integer cents as stored.
async function timeline(system, contactId, viewer) {
  if (viewer?.role !== 'owner' || !/^\d{1,18}$/.test(String(contactId))) fail(404);
  return transaction(system.pool, async db => {
    const c = await first(db, 'SELECT id,email_hmac,first_touch_id,last_touch_id,forgotten_at,created_at FROM contacts WHERE id=$1', [contactId]) || fail(404);
    await audit(db, 'contact view', c.id);
    const items = [];
    for (const t of await rows(db, `SELECT t.*,cr.code AS creator_code FROM touches t LEFT JOIN creators cr ON cr.id=t.creator_id WHERE t.contact_id=$1`, [c.id]))
      items.push({ at: t.ts, type: 'touch', id: Number(t.id), kind: t.kind, session_source: t.session_source, medium: t.medium, url: t.url, referrer: t.referrer,
        utm_source: t.utm_source, utm_medium: t.utm_medium, utm_campaign: t.utm_campaign, utm_content: t.utm_content, utm_term: t.utm_term, creator_code: t.creator_code });
    for (const r of await rows(db, `SELECT r.id,r.ts,r.attended_at,r.needs_review,cr.code AS creator_code FROM registrations r LEFT JOIN creators cr ON cr.id=r.creator_id
      WHERE r.contact_id=$1 OR r.email_hmac=$2`, [c.id, c.email_hmac])) {
      items.push({ at: r.ts, type: 'registration', id: Number(r.id), creator_code: r.creator_code, needs_review: r.needs_review });
      if (r.attended_at) items.push({ at: r.attended_at, type: 'attended', id: Number(r.id) });
    }
    const payments = await rows(db, 'SELECT id,ts,gross,refunded_amount,currency,status,manual,touch_method FROM payments WHERE contact_id=$1 OR email_hmac=$2', [c.id, c.email_hmac]);
    for (const p of payments) items.push({ at: p.ts, type: 'payment', id: Number(p.id), gross: Number(p.gross), refunded_amount: Number(p.refunded_amount),
      currency: p.currency, status: p.status, manual: p.manual, touch_method: p.touch_method });
    if (payments.length) for (const k of await rows(db, `SELECT k.id,k.ts,k.amount,k.reversed_amount,k.status,k.payment_id,cr.code AS creator_code FROM commissions k
      JOIN creators cr ON cr.id=k.creator_id WHERE k.payment_id=ANY($1::bigint[])`, [payments.map(p => p.id)]))
      items.push({ at: k.ts, type: 'commission', id: Number(k.id), payment_id: Number(k.payment_id), creator_code: k.creator_code, amount: Number(k.amount),
        reversed_amount: Number(k.reversed_amount), status: k.status });
    for (const m of await rows(db, 'SELECT id,channel,source,status,created_at FROM messages WHERE contact_id=$1', [c.id]))
      items.push({ at: m.created_at, type: 'message', id: Number(m.id), channel: m.channel, source: m.source, status: m.status });
    for (const e of await rows(db, 'SELECT id,type,occurred_at FROM events WHERE contact_id=$1', [c.id]))
      items.push({ at: e.occurred_at, type: 'event', id: Number(e.id), event: e.type });
    items.sort((a, b) => b.at - a.at || b.id - a.id);
    return { contact: { id: Number(c.id), created_at: c.created_at, forgotten_at: c.forgotten_at },
      first_attribution: ghl(await touchRow(db, c.first_touch_id)), latest_attribution: ghl(await touchRow(db, c.last_touch_id)), items };
  });
}

// Creator link report "Source" column: session source of the last touch, only for this creator's own registrations.
async function creatorSources(db, creatorId) {
  return Object.fromEntries((await rows(db, `SELECT r.id,t.session_source FROM registrations r JOIN touches t ON t.id=r.last_touch_id
    WHERE r.creator_id=$1`, [creatorId])).map(r => [Number(r.id), r.session_source]));
}

// Right to be forgotten companion to contacts.forget: drops the device traces (ip hash, user agent) on the contact's touches.
async function forget(system, contactId) {
  await transaction(system.pool, async db => {
    await db.query('UPDATE touches SET ip_hmac=NULL,ua=NULL WHERE contact_id=$1', [contactId]);
    await audit(db, 'touches forgotten', contactId);
  });
}

module.exports = { human, botReason, ROBOT, COOKIE, PARAMS, SOURCES, CREATOR_PLATFORMS, GHL_KEYS: Object.keys(GHL), visitor, cleanUrl, cleanReferrer, sessionSource, ghl,
  record, fromGhl, attachGhl, attachRegistration, attributeSale, timeline, creatorSources, forget };
