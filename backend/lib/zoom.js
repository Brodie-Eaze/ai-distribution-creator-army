// Zoom connector (spec Packet 1.2, 1.5): Server-to-Server OAuth with the owner's keys from the encrypted `zoom`
// integration, meetings and webinars, registrants, participant reports, and the signed webhook.
// `system` is { pool, privacy, env, log, fetch? }; fetch is injectable so tests never reach Zoom.
// Errors carry `safe` (a Zoom code only, never a body or secret), `zoomCode`, `httpStatus` and `retryable`.
const crypto = require('node:crypto');
const { transaction } = require('./db');
const { first } = require('./store');
const { secretEqual } = require('./security');
const platform = require('./platform');

// Engineering constants (spec 0.2, 1.2, 1.5). Report delays copy Zoom's own webhook retry cadence (Zoom 4).
const OAUTH_URL = 'https://zoom.us/oauth/token', DEFAULT_API = 'https://api.zoom.us/v2';
const TIMEOUT_MS = 10000, TOKEN_EARLY_MS = 60000, SIGNATURE_WINDOW_MS = 300000, REPORT_PAGE_SIZE = 300, REPORT_DELAYS_MINUTES = [5, 20, 60];
const FULL_CODES = { meeting: [3043], webinar: [3043, 3038, 3000] };
const PLAIN_TOKEN = /^[A-Za-z0-9_-]{1,128}$/;

// Same row shape as platform.js audit (not exported there).
const audit = (db, action, target = '', detail = null) => db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)',
  [String(action).slice(0, 80), String(target).slice(0, 80), detail == null ? null : String(detail).slice(0, 500)]);
const zoomError = (safe, extra = {}) => Object.assign(new Error('Zoom request failed'), { safe, ...extra });
const fetcher = system => system.fetch || globalThis.fetch;

async function settings(system) {
  const { enabled, config } = await platform.integrations.config(system, 'zoom');
  if (!enabled || !config.account_id || !config.client_id || !config.client_secret || !config.host_user) throw zoomError('Zoom is not set up');
  return config;
}

// One cached token per credential set. Zoom tokens last an hour, have no refresh token, and a new one does not
// invalidate the old, so a process-local cache is enough.
const tokens = new Map();
const cacheKey = c => crypto.createHash('sha256').update(`${c.account_id}\0${c.client_id}\0${c.client_secret}`).digest('hex');
async function token(system, cfg) {
  cfg ||= await settings(system);
  const key = cacheKey(cfg), hit = tokens.get(key);
  if (hit && hit.until > Date.now()) return hit;
  let res;
  try {
    res = await fetcher(system)(OAUTH_URL, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { authorization: 'Basic ' + Buffer.from(`${cfg.client_id}:${cfg.client_secret}`).toString('base64'), 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'account_credentials', account_id: cfg.account_id }).toString() });
  } catch (e) { throw zoomError(e?.name === 'TimeoutError' ? 'Zoom token request timed out' : 'Zoom token request failed', { retryable: true }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || typeof data.access_token !== 'string') throw zoomError(`Zoom token error ${res.status}`, { httpStatus: res.status, retryable: res.status === 429 || res.status >= 500 });
  let base = DEFAULT_API;
  try { const u = new URL(data.api_url); if (u.protocol === 'https:' && /(^|\.)zoom\.us$/.test(u.hostname)) base = u.origin + '/v2'; } catch { /* Keep the documented default. */ }
  const out = { access_token: data.access_token, base, until: Date.now() + Math.max(0, Number(data.expires_in || 0) * 1000 - TOKEN_EARLY_MS) };
  tokens.set(key, out);
  return out;
}

// Bearer call. 429 and 5xx and network errors are retryable; a 401 clears the cached token and retries once.
async function api(system, method, path, body, { timeoutMs = TIMEOUT_MS, cfg } = {}) {
  cfg ||= await settings(system);
  for (let attempt = 0; ; attempt++) {
    const t = await token(system, cfg);
    let res;
    try {
      res = await fetcher(system)(t.base + path, { method, redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
        headers: { authorization: `Bearer ${t.access_token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    } catch (e) { throw zoomError(e?.name === 'TimeoutError' ? 'Zoom request timed out' : 'Zoom request failed', { retryable: true }); }
    if (res.status === 401 && attempt === 0) { tokens.delete(cacheKey(cfg)); continue; }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (res.ok) return data;
    const code = Number.isSafeInteger(data?.code) ? data.code : null;
    // Zoom does not document its retry header name (Zoom 5); read Retry-After only if it is there.
    const after = res.headers?.get?.('retry-after'), retryAfterSeconds = /^\d{1,6}$/.test(after || '') ? Number(after) : null;
    throw zoomError(`Zoom error ${code ?? res.status}`, { zoomCode: code, httpStatus: res.status, retryable: res.status === 429 || res.status >= 500, retryAfterSeconds });
  }
}

const localStart = (date, tz) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(date).filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
};
const product = w => w.zoom_kind === 'webinar' ? 'webinars' : 'meetings';
const body = w => ({ topic: w.title, start_time: localStart(new Date(w.starts_at), w.timezone), timezone: w.timezone, duration: w.duration_minutes,
  agenda: w.agenda || '', settings: { approval_type: 0, registrants_confirmation_email: !w.journey && !!w.zoom_sends_emails, registrants_email_notification: !w.journey && !!w.zoom_sends_emails } });

// start_url is never returned from here: only id and uuid are kept.
async function createWorkshop(system, w) {
  const cfg = await settings(system);
  const r = await api(system, 'POST', `/users/${encodeURIComponent(cfg.host_user)}/${product(w)}`, { type: w.zoom_kind === 'webinar' ? 5 : 2, ...body(w) }, { cfg });
  const id = String(r?.id ?? '');
  if (!/^\d{1,20}$/.test(id)) throw zoomError('Zoom returned no meeting id');
  return { id, uuid: typeof r.uuid === 'string' ? r.uuid.slice(0, 100) : null };
}
// Sessions made in Zoom. Type 2 is a one-off meeting and 5 a one-off webinar; the rest repeat and share one id across dates.
const ONE_OFF = { meeting: 2, webinar: 5 };
// shortcut: first 300 upcoming per kind, page on next_page_token if a host ever has more.
async function upcoming(system) {
  const cfg = await settings(system), out = [];
  for (const kind of ['meeting', 'webinar']) {
    let r;
    try { r = await api(system, 'GET', `/users/${encodeURIComponent(cfg.host_user)}/${kind}s?type=upcoming&page_size=300`, null, { cfg }); }
    catch (e) { if (kind === 'webinar' && !e.retryable) continue; throw e; } // No webinar plan: meetings still list.
    for (const m of r?.[kind + 's'] || []) if (new Date(m.start_time) > new Date())
      out.push({ kind, id: String(m.id), title: String(m.topic || ''), starts_at: new Date(m.start_time), one_off: m.type === ONE_OFF[kind] });
  }
  return out.sort((a, b) => a.starts_at - b.starts_at);
}
// One session with its settings. The host and join links in Zoom's answer are dropped here.
async function session(system, kind, id) {
  const r = await api(system, 'GET', `/${product({ zoom_kind: kind })}/${id}`), s = r?.settings || {};
  return { id: String(r?.id ?? ''), uuid: typeof r?.uuid === 'string' ? r.uuid.slice(0, 100) : null, title: String(r?.topic || ''), agenda: String(r?.agenda || ''),
    starts_at: new Date(r?.start_time), timezone: String(r?.timezone || ''), duration_minutes: Number(r?.duration), one_off: r?.type === ONE_OFF[kind],
    approval: s.approval_type, sends_emails: s.registrants_confirmation_email !== false };
}
const updateWorkshop = (system, w) => api(system, 'PATCH', `/${product(w)}/${w.zoom_id}`, body(w));
async function cancelWorkshop(system, w) {
  try { await api(system, 'DELETE', `/${product(w)}/${w.zoom_id}`); }
  catch (e) { if (e.httpStatus !== 404) throw e; } // Already gone in Zoom: the cancel still stands.
}
async function addRegistrant(system, w, person, { timeoutMs } = {}) {
  const r = await api(system, 'POST', `/${product(w)}/${w.zoom_id}/registrants`,
    { email: person.email, first_name: person.first_name || person.email.split('@')[0], last_name: person.last_name || '', auto_approve: true }, { timeoutMs });
  const registrantId = r?.registrant_id != null ? String(r.registrant_id).slice(0, 100) : '';
  if (!registrantId || typeof r.join_url !== 'string' || !/^https:\/\//.test(r.join_url)) throw zoomError('Zoom returned no join link');
  return { registrant_id: registrantId, join_url: r.join_url };
}
// Cancels one registrant (Zoom: PUT /{meetings|webinars}/{id}/registrants/status, action cancel). Email may be '' for a forgotten contact.
const cancelRegistrant = (system, w, r) => api(system, 'PUT', `/${product(w)}/${w.zoom_id}/registrants/status`,
  { action: 'cancel', registrants: [{ id: r.id, ...(r.email ? { email: r.email } : {}) }] });
const isFull = (w, e) => FULL_CODES[w.zoom_kind].includes(e?.zoomCode);

// Double-encode a UUID that starts with / or contains // (Zoom 3.5).
const instance = w => {
  const id = w.zoom_uuid || w.zoom_id;
  return id.startsWith('/') || id.includes('//') ? encodeURIComponent(encodeURIComponent(id)) : encodeURIComponent(id);
};
async function participants(system, w) {
  const out = [];
  let next = '';
  do {
    const q = new URLSearchParams({ include_fields: 'registrant_id', page_size: String(REPORT_PAGE_SIZE), next_page_token: next });
    const r = await api(system, 'GET', `/report/${product(w)}/${instance(w)}/participants?${q}`);
    for (const p of r?.participants || []) out.push({ registrant_id: p.registrant_id ? String(p.registrant_id) : '', user_id: String(p.user_id ?? p.id ?? ''), duration: Number(p.duration) });
    next = typeof r?.next_page_token === 'string' ? r.next_page_token : '';
  } while (next);
  return out;
}
// Fresh host link for a single redirect. Never store, render or log it.
async function startUrl(system, w) {
  const r = await api(system, 'GET', `/${product(w)}/${w.zoom_id}`);
  if (typeof r?.start_url !== 'string' || !/^https:\/\//.test(r.start_url)) throw zoomError('Zoom returned no start link');
  return r.start_url;
}
// Test button: token, then the host user. Records the result on the integration.
async function test(system) {
  try {
    const cfg = await settings(system);
    await api(system, 'GET', `/users/${encodeURIComponent(cfg.host_user)}`, null, { cfg });
    await platform.integrations.mark(system, 'zoom', true);
    return { ok: true };
  } catch (e) {
    const safe = e?.safe || 'Zoom request failed';
    await platform.integrations.mark(system, 'zoom', false, safe);
    return { ok: false, error: safe };
  }
}

// ---------- Webhook ----------
const hmacHex = (secret, value) => crypto.createHmac('sha256', secret).update(value).digest('hex');
const header = (headers, name) => { const v = headers?.[name]; return typeof v === 'string' ? v : Array.isArray(v) ? v[0] : undefined; };
// Pure check. Returns { ok, event, challenge? }. raw is the body exactly as received (Buffer or string).
function verify(secret, headers, raw, now = Date.now()) {
  const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw ?? '');
  let event;
  try { event = JSON.parse(text); } catch { return { ok: false }; }
  if (!event || typeof event !== 'object' || typeof event.event !== 'string') return { ok: false };
  const ts = header(headers, 'x-zm-request-timestamp'), sig = header(headers, 'x-zm-signature');
  const plain = event.payload?.plainToken;
  const challenge = () => ({ plainToken: plain, encryptedToken: hmacHex(secret, plain) });
  if (!secret) return { ok: false };
  if (ts === undefined && sig === undefined) {
    // An unsigned challenge is answered only for a colon-free token, which can never collide with a signed 'v0:...' message.
    if (event.event === 'endpoint.url_validation' && typeof plain === 'string' && PLAIN_TOKEN.test(plain)) return { ok: true, unsigned: true, event, challenge: challenge() };
    return { ok: false };
  }
  if (!/^\d{1,13}$/.test(ts || '') || typeof sig !== 'string') return { ok: false };
  const ms = ts.length > 11 ? Number(ts) : Number(ts) * 1000;
  if (Math.abs(now - ms) > SIGNATURE_WINDOW_MS) return { ok: false };
  if (!secretEqual(sig, 'v0=' + hmacHex(secret, `v0:${ts}:${text}`))) return { ok: false };
  if (event.event === 'endpoint.url_validation') return typeof plain === 'string' && PLAIN_TOKEN.test(plain) ? { ok: true, event, challenge: challenge() } : { ok: false };
  return { ok: true, event };
}

// POST /hooks/zoom. Returns { status, body } where body is an object to send as JSON, or '' for an empty reply.
// Writes only small rows so it answers inside Zoom's 3 s; attendance comes from the report jobs.
async function webhook(system, { headers, raw, now = Date.now() }) {
  const { config } = await platform.integrations.config(system, 'zoom');
  const v = verify(config.webhook_secret, headers, raw, now);
  if (!v.ok) return { status: 401, body: '' };
  if (v.challenge) {
    if (!v.unsigned) await platform.integrations.mark(system, 'zoom', true);
    return { status: 200, body: v.challenge };
  }
  await platform.integrations.mark(system, 'zoom', true);
  const e = v.event, [kind, action] = e.event.split('.'), obj = e.payload?.object || {};
  const digest = crypto.createHash('sha256').update(Buffer.isBuffer(raw) ? raw : String(raw)).digest('hex');
  await transaction(system.pool, async db => {
    if (!(await first(db, 'INSERT INTO zoom_events(id,event) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id', [digest, e.event.slice(0, 80)]))) return;
    if (!['meeting', 'webinar'].includes(kind) || !/^\d{1,20}$/.test(String(obj.id ?? ''))) return;
    const w = await first(db, 'SELECT * FROM workshops WHERE zoom_kind=$1 AND zoom_id=$2 FOR UPDATE', [kind, String(obj.id)]);
    if (!w) return;
    const at = t => { const d = new Date(t); return isNaN(d) ? new Date(now) : d; };
    if (action === 'started') {
      await db.query('UPDATE workshops SET started_at=COALESCE(started_at,$2),updated_at=now() WHERE id=$1', [w.id, at(obj.start_time)]);
      await audit(db, 'workshop started', String(w.id));
    } else if (action === 'participant_joined') {
      const p = obj.participant || {};
      if (!p.registrant_id) return; // Unmatched joins store nothing; the report counts them.
      const r = await first(db, `UPDATE workshop_registrants SET first_joined_at=COALESCE(first_joined_at,$3),updated_at=now()
        WHERE workshop_id=$1 AND zoom_registrant_id=$2 RETURNING id`, [w.id, String(p.registrant_id).slice(0, 100), at(p.join_time)]);
      if (r) await audit(db, 'workshop joined', String(r.id));
    } else if (action === 'updated') {
      // Zoom's time is never accepted silently: the owner decides through the same reschedule flow (spec 8.4). Our own PATCH echoes our own time, which matches.
      if (!obj.start_time || w.status !== 'scheduled' || Math.abs(new Date(obj.start_time) - new Date(w.starts_at)) < 60000) return;
      const theirs = new Date(obj.start_time);
      if (isNaN(theirs)) return;
      await db.query('INSERT INTO owner_alerts(creator_id,idempotency_key,body_enc) VALUES(NULL,$1,$2) ON CONFLICT(idempotency_key) DO NOTHING',
        [`zoom-time:${w.id}:${Math.floor(+theirs / 1000)}`, system.privacy.encrypt(`Zoom time changed outside Creator Army for "${w.title}". Zoom says ${theirs.toISOString()}, Creator Army says ${new Date(w.starts_at).toISOString()}. Nothing has changed here. Use Reschedule on the workshop to accept it.`, 'owner_alerts.body')]);
      await audit(db, 'workshop zoom time differs', String(w.id), theirs.toISOString());
    } else if (action === 'ended') {
      if (w.status === 'cancelled') return;
      await db.query(`UPDATE workshops SET ended_at=COALESCE(ended_at,$2),status='ended',registration_open=false,
        zoom_uuid=COALESCE($3,zoom_uuid),updated_at=now() WHERE id=$1`, [w.id, at(obj.end_time), typeof obj.uuid === 'string' && obj.uuid ? obj.uuid.slice(0, 100) : null]);
      for (const [i, m] of REPORT_DELAYS_MINUTES.entries())
        await platform.jobs.enqueue(db, { kind: 'zoom_report', key: `zrep:${w.id}:${i + 1}`, runAt: new Date(now + m * 60000), data: { workshop_id: Number(w.id) } });
      await audit(db, 'workshop ended', String(w.id));
    }
  });
  return { status: 200, body: '' };
}

module.exports = {
  TIMEOUT_MS, SIGNATURE_WINDOW_MS, REPORT_PAGE_SIZE, REPORT_DELAYS_MINUTES, FULL_CODES,
  audit, token, api, upcoming, session, createWorkshop, updateWorkshop, cancelWorkshop, addRegistrant, cancelRegistrant, isFull, participants, startUrl, test, verify, webhook, localStart,
  _clearTokens: () => tokens.clear()
};
