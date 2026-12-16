// Platform v2 foundations (spec Packet 0): owner settings, encrypted integration keys, contacts with GHL-named
// attribution, domain events and an event bus, a message outbox with quiet hours and opt-outs, and a job queue.
// `system` everywhere is { pool, privacy, env, log }: privacy from lib/security, env needs HMAC_KEY and PUBLIC_URL.
// Every queue claims with FOR UPDATE SKIP LOCKED, so any number of servers can run pass() at once.
const crypto = require('node:crypto');
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const { deriveKey, secretEqual } = require('./security');

// Engineering constants from spec 0.2. Business timings and limits are owner settings with no default.
const TICK_MS = 60000, CLAIM_BATCH = 50, REAPER_MINUTES = 5, BACKOFF_MINUTES = [1, 5, 15, 60, 240], MAX_ATTEMPTS = 6;

const audit = (db, action, target = '', detail = null) => db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)',
  [String(action).slice(0, 80), String(target).slice(0, 80), detail == null ? null : String(detail).slice(0, 500)]);
const safeError = e => e?.safe ? String(e.safe).slice(0, 200) : e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'The request timed out' : 'The request failed';
const backoff = attempts => BACKOFF_MINUTES[Math.min(attempts, BACKOFF_MINUTES.length) - 1];
const phoneHmac = (env, value) => {
  const digits = String(value || '').replace(/\D/g, '');
  return digits ? crypto.createHmac('sha256', deriveKey(env.HMAC_KEY, 'phone')).update(digits).digest('hex') : null;
};
const EMAIL = /^[^\s@]{1,100}@[^\s@]{1,150}\.[^\s@]{2,40}$/;
const https = v => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };
const slackUrl = v => { try { const u = new URL(v); return v.startsWith('https://hooks.slack.com/') && u.origin === 'https://hooks.slack.com' && !u.username && !u.password && !u.hash && v.length <= 250; } catch { return false; } };

// Queue claims (spec 0.2). A batch is claimed at once and worked one row at a time, so each row's lock is refreshed just
// before it is worked and every settle matches that exact lock: a row the reaper handed to another server is skipped, never
// settled or sent twice. The reaper fails a row that has used its attempts (a crash loop) instead of queueing it again.
async function reap(pool, table, busy) {
  const gone = await rows(pool, `UPDATE ${table} SET status=CASE WHEN attempts>=$2 THEN 'failed' ELSE 'queued' END,
    last_error=CASE WHEN attempts>=$2 THEN 'Stopped while ${busy} too many times' ELSE last_error END,locked_at=NULL${table === 'messages' ? ",provider_status='unsure'" : ''}
    WHERE status='${busy}' AND locked_at < now() - $1 * interval '1 minute' RETURNING id,status`, [REAPER_MINUTES, MAX_ATTEMPTS]);
  for (const r of gone.filter(r => r.status === 'failed')) await audit(pool, `${table === 'jobs' ? 'job' : 'message'} failed`, String(r.id), 'Stopped while running too many times');
}
const relock = async (pool, table, busy, row) => {
  const r = await first(pool, `UPDATE ${table} SET locked_at=clock_timestamp() WHERE id=$1 AND status='${busy}' AND locked_at=$2::timestamptz RETURNING locked_at::text AS lock`, [row.id, row.lock]);
  return r ? (row.lock = r.lock, true) : false;
};

// ---------- Settings ----------
const SETTINGS = {
  timezone: v => { try { new Intl.DateTimeFormat('en-AU', { timeZone: v }); return true; } catch { return false; } },
  owner_notify_email: v => EMAIL.test(v),
  registration_host: v => ['ghl', 'app'].includes(v),
  creator_sees_registrant_names: v => ['yes', 'no'].includes(v),
  privacy_url: https, terms_url: https,
  business_name: v => v.length <= 200,
  quiet_start_hour: v => /^\d{1,2}$/.test(v) && +v <= 23,
  quiet_end_hour: v => /^\d{1,2}$/.test(v) && +v <= 23,
  // Workshop funnel (docs/attribution/WORKSHOP-FUNNEL.md). Engineering defaults apply when blank; none is a business figure.
  funnel_cutoff_minutes: v => /^\d{1,4}$/.test(v) && +v <= 1440,
  funnel_alert_window_minutes: v => /^\d{1,4}$/.test(v) && +v >= 5 && +v <= 1440,
  funnel_sms_help: v => v.length <= 300,
  funnel_postal_address: v => v.length <= 300,
  funnel_probe_creator: v => /^[a-z0-9-]{1,100}$/.test(v),
  funnel_ghl_relays: v => ['on', 'off'].includes(v),
  ghl_registered_auth: v => ['require', 'open'].includes(v)
};
const SETTING_LABELS = { timezone: 'Timezone', owner_notify_email: 'Owner notify email', registration_host: 'Registration host',
  creator_sees_registrant_names: 'Creator sees registrant names', privacy_url: 'Privacy URL', terms_url: 'Terms URL',
  business_name: 'Business name', quiet_start_hour: 'Quiet start hour', quiet_end_hour: 'Quiet end hour',
  funnel_cutoff_minutes: 'Registration cutoff minutes', funnel_alert_window_minutes: 'Alert window minutes', funnel_sms_help: 'SMS help reply',
  funnel_postal_address: 'Postal address', funnel_probe_creator: 'Probe creator slug', funnel_ghl_relays: 'GoHighLevel relays', ghl_registered_auth: 'GoHighLevel sign-up hook' };
// R-F44: sending is allowed from the quiet end hour to the quiet start hour, and that must sit inside 8am to 9pm recipient time (US TCPA).
const quietOk = (start, end) => !start || !end || (+end >= 8 && +start <= 21 && +end < +start);

async function getSettings(db) {
  const out = {};
  for (const r of await rows(db, 'SELECT key,value FROM platform_settings')) out[r.key] = r.key === 'slack_webhook_url' ? 'set' : r.value;
  return out;
}
async function saveSlack(system, b) {
  const url = typeof b.slack_webhook_url === 'string' ? b.slack_webhook_url.trim() : '';
  if (!url && b.clear_slack !== 'on') return;
  if (url && !slackUrl(url)) fail(400, 'Slack webhook URL must start with https://hooks.slack.com/');
  await transaction(system.pool, async db => {
    if (url) await db.query(`INSERT INTO platform_settings(key,value) VALUES('slack_webhook_url',$1)
      ON CONFLICT(key) DO UPDATE SET value=$1,updated_at=now()`, [system.privacy.encrypt(url, 'platform_settings.slack_webhook_url')]);
    else await db.query("DELETE FROM platform_settings WHERE key='slack_webhook_url'");
    await audit(db, 'Slack webhook setting saved');
  });
}
async function readSlack(system, db = system.pool) {
  const r = await first(db, "SELECT value FROM platform_settings WHERE key='slack_webhook_url'");
  return r ? system.privacy.decrypt(r.value, 'platform_settings.slack_webhook_url') : null;
}
// Only keys present in b are touched. Blank removes the setting, which turns its feature off.
async function saveSettings(pool, b) {
  const changes = [];
  for (const key of Object.keys(SETTINGS)) {
    if (!(key in b)) continue;
    const v = typeof b[key] === 'string' ? b[key].trim() : '';
    if (v && !SETTINGS[key](v)) fail(400, `${SETTING_LABELS[key]} is not valid.`);
    changes.push([key, v]);
  }
  if (changes.some(([k]) => k.startsWith('quiet_'))) {
    const cur = await getSettings(pool), next = { ...cur, ...Object.fromEntries(changes) };
    if (!quietOk(next.quiet_start_hour, next.quiet_end_hour)) fail(400, 'Quiet hours must leave sending inside 8am to 9pm.');
  }
  await transaction(pool, async db => {
    for (const [key, v] of changes) {
      if (v) await db.query('INSERT INTO platform_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=$2,updated_at=now()', [key, v]);
      else await db.query('DELETE FROM platform_settings WHERE key=$1', [key]);
    }
    await audit(db, 'platform settings saved', '', changes.map(c => c[0]).join(','));
  });
  return getSettings(pool);
}

// ---------- Integrations (encrypted keys) ----------
const INTEGRATIONS = {
  zoom: { label: 'Zoom', fields: [
    { key: 'account_id', label: 'Account ID', required: true }, { key: 'client_id', label: 'Client ID', required: true },
    { key: 'client_secret', label: 'Client Secret', secret: true, required: true }, { key: 'webhook_secret', label: 'Webhook Secret Token', secret: true, required: true },
    { key: 'host_user', label: 'Host user', required: true }] },
  // Email provider is decision D2. The webhook adapter fields come first; provider fields are optional until D2.
  email: { label: 'Email', fields: [
    { key: 'url', label: 'Webhook URL', required: true, https: true }, { key: 'signing_secret', label: 'Signing secret', secret: true, required: true },
    { key: 'api_key', label: 'Provider API key', secret: true }, { key: 'from_address', label: 'From address' }, { key: 'from_name', label: 'From name' }] },
  sms: { label: 'SMS (Twilio)', oneOf: ['messaging_service_sid', 'from_number'], fields: [
    { key: 'account_sid', label: 'Account SID', required: true }, { key: 'auth_token', label: 'Auth token', secret: true, required: true },
    { key: 'messaging_service_sid', label: 'Messaging service SID' }, { key: 'from_number', label: 'From number' }] },
  // Email provider (OWNER-DECISIONS M1, recommended). Enabled, it replaces the webhook adapter above. Separate streams keep
  // marketing complaints away from join-link mail; the webhook token guards the delivery, bounce and complaint webhook.
  postmark: { label: 'Email (Postmark)', fields: [
    { key: 'server_token', label: 'Server API token', secret: true, required: true }, { key: 'from_address', label: 'From address', required: true },
    { key: 'from_name', label: 'From name' }, { key: 'transactional_stream', label: 'Transactional stream' }, { key: 'marketing_stream', label: 'Marketing stream', required: true },
    { key: 'webhook_token', label: 'Webhook password', secret: true, required: true }] },
  ghl: { label: 'GoHighLevel', fields: [
    { key: 'token', label: 'Private Integration Token', secret: true, required: true }, { key: 'location_id', label: 'Location ID', required: true },
    { key: 'form_ids', label: 'Form IDs to import' }, { key: 'pipeline_id', label: 'Pipeline ID' }, { key: 'sync_minutes', label: 'Sync interval in minutes', integer: true }] },
  // Staff sign-in. GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the environment take priority over this.
  google: { label: 'Google sign-in', fields: [{ key: 'client_id', label: 'Client ID', required: true }, { key: 'client_secret', label: 'Client secret', secret: true, required: true }] }
};
const ICTX = id => `integrations.config:${id}`;
const integration = id => INTEGRATIONS[id] || fail(404);
const decodeConfig = (privacy, row) => row?.config_enc ? JSON.parse(privacy.decrypt(row.config_enc, ICTX(row.id))) : {};
function gaps(id, cfg) {
  const m = INTEGRATIONS[id], out = m.fields.filter(f => f.required && !cfg[f.key]).map(f => f.label);
  if (m.oneOf && !m.oneOf.some(k => cfg[k])) out.push(m.oneOf.map(k => m.fields.find(f => f.key === k).label).join(' or '));
  return out;
}
const integrationStatus = (id, cfg, enabled, last) => gaps(id, cfg).length ? 'unconfigured' : !enabled ? 'disabled' : last === 'error' ? 'error' : 'ok';

// Console list. Secret fields come back only as set or not set, never their value.
async function listIntegrations(system) {
  const all = await rows(system.pool, 'SELECT * FROM integrations');
  return Object.entries(INTEGRATIONS).map(([id, m]) => {
    const row = all.find(r => r.id === id) || { id, enabled: false, status: 'unconfigured' }, cfg = decodeConfig(system.privacy, row);
    return { id, label: m.label, enabled: row.enabled, status: row.status, last_ok_at: row.last_ok_at || null, last_error: row.last_error || null,
      missing: gaps(id, cfg), fields: m.fields.map(f => ({ key: f.key, label: f.label, secret: !!f.secret, required: !!f.required, set: !!cfg[f.key], value: f.secret ? undefined : cfg[f.key] || '' })) };
  });
}
// Server-side only, for adapters. Never render or log the result.
async function integrationConfig(system, id) {
  integration(id);
  const row = await first(system.pool, 'SELECT * FROM integrations WHERE id=$1', [id]);
  return { enabled: !!row?.enabled, status: row?.status || 'unconfigured', config: decodeConfig(system.privacy, row) };
}
// Blank secret keeps the stored value; clear_<key>=on removes it. Blank plain field removes it.
async function saveIntegration(system, id, b) {
  const m = integration(id);
  await transaction(system.pool, async db => {
    const row = await first(db, 'SELECT * FROM integrations WHERE id=$1 FOR UPDATE', [id]) || fail(404);
    const cfg = decodeConfig(system.privacy, row);
    for (const f of m.fields) {
      const v = typeof b[f.key] === 'string' ? b[f.key].trim() : '';
      if (v.length > 500) fail(400, `${f.label} is too long.`);
      if (v && f.https && !https(v)) fail(400, `${f.label} must start with https://`);
      if (v && f.integer && !/^[1-9]\d{0,5}$/.test(v)) fail(400, `${f.label} must be a whole number.`);
      if (f.secret) { if (b['clear_' + f.key] === 'on' || b['clear_' + f.key] === true) delete cfg[f.key]; else if (v) cfg[f.key] = v; }
      else if (v) cfg[f.key] = v; else delete cfg[f.key];
    }
    await db.query('UPDATE integrations SET config_enc=$2,status=$3,updated_at=now() WHERE id=$1',
      [id, Object.keys(cfg).length ? system.privacy.encrypt(JSON.stringify(cfg), ICTX(id)) : null, integrationStatus(id, cfg, row.enabled, row.status)]);
    await audit(db, 'integration save', id);
  });
}
async function toggleIntegration(system, id, on) {
  integration(id);
  await transaction(system.pool, async db => {
    const row = await first(db, 'SELECT * FROM integrations WHERE id=$1 FOR UPDATE', [id]) || fail(404), cfg = decodeConfig(system.privacy, row);
    if (on && gaps(id, cfg).length) fail(400, `Fill in ${gaps(id, cfg).join(', ')} first.`);
    await db.query('UPDATE integrations SET enabled=$2,status=$3,updated_at=now() WHERE id=$1', [id, !!on, integrationStatus(id, cfg, !!on, row.status)]);
    await audit(db, on ? 'integration enable' : 'integration disable', id);
  });
}
// Removes every saved key and turns the integration off. Repeating it changes nothing.
async function disconnectIntegration(system, id) {
  integration(id);
  await transaction(system.pool, async db => {
    await first(db, "UPDATE integrations SET config_enc=NULL,enabled=false,status='unconfigured',last_error=NULL,updated_at=now() WHERE id=$1 RETURNING id", [id]) || fail(404);
    await audit(db, 'integration disconnect', id);
  });
}
// Result of a test or a live call. error must already be safe (no secret, no PII, no response body).
async function markIntegration(system, id, ok, error = null) {
  integration(id);
  await transaction(system.pool, async db => {
    await db.query(`UPDATE integrations SET last_ok_at=CASE WHEN $2 THEN now() ELSE last_ok_at END,last_error=$3,
      status=CASE WHEN status IN ('unconfigured','disabled') THEN status WHEN $2 THEN 'ok' ELSE 'error' END,updated_at=now() WHERE id=$1`,
    [id, ok, ok ? null : String(error || 'The request failed').slice(0, 300)]);
    await audit(db, ok ? 'integration ok' : 'integration error', id);
  });
  // At most one alert an hour per connection; an alert that cannot be queued never hides the failure it reports.
  if (!ok) await require('./team').notify(system, 'connections', `${id}:${Math.floor(Date.now() / 3600000)}`).catch(() => {});
}

// ---------- Contacts ----------
// GHL AttributionSource key names (research/ghl/tracking.md 1.2). ip and userAgent are deliberately not kept.
const GHL_KEYS = ['url', 'campaign', 'utmSource', 'utmMedium', 'utmContent', 'utmKeyword', 'utmMatchType', 'utmCampaign', 'referrer',
  'campaignId', 'adGroupId', 'adId', 'fbclid', 'gclid', 'msclikid', 'dclid', 'fbc', 'fbp', 'fbEventId', 'medium', 'mediumId', 'sessionSource', 'clickId'];
const FROM_PARAMS = { utm_source: 'utmSource', utm_medium: 'utmMedium', utm_campaign: 'campaign', utm_content: 'utmContent', utm_keyword: 'utmKeyword',
  utm_term: 'utmKeyword', utm_matchtype: 'utmMatchType', campaign_id: 'campaignId', ad_group_id: 'adGroupId', ad_id: 'adId', msclkid: 'msclikid' };
const bare = v => { try { const u = new URL(v); return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin + u.pathname : null; } catch { return null; } };
const TO_PARAMS = { utmSource: 'utm_source', utmMedium: 'utm_medium', campaign: 'utm_campaign', utmCampaign: 'utm_campaign', utmKeyword: 'utm_term', fbclid: 'fbclid', gclid: 'gclid', msclikid: 'msclkid' };
// Accepts GHL keys or raw URL parameter names. url keeps only the tracked query keys (tracking.cleanUrl) and referrer loses its query,
// either of which can carry an email. utm_keyword wins over utm_term for utmKeyword, as GHL reads it. sessionSource is filled with
// GHL's rules when absent, so even a provisional object is a whole GHL session.
function attribution(input) {
  if (!input || typeof input !== 'object') return null;
  const out = {};
  for (const [k, raw] of Object.entries(input)) {
    const key = GHL_KEYS.includes(k) ? k : FROM_PARAMS[k] || (['fbclid', 'gclid', 'dclid'].includes(k) ? k : null);
    if (!key || typeof raw !== 'string' || !raw.trim()) continue;
    if (k === 'utm_term' && (input.utm_keyword || input.utmKeyword)) continue;
    const tracking = require('./tracking'); // late require: tracking.js requires this file
    const v = key === 'url' ? tracking.cleanUrl(raw.trim())?.url : key === 'referrer' ? bare(raw.trim()) : raw.trim().slice(0, 500);
    if (v) out[key] = v;
  }
  if (!Object.keys(out).length) return null;
  if (!out.sessionSource) out.sessionSource = require('./tracking').sessionSource({ kind: 'form', referrer: out.referrer,
    ...Object.fromEntries(Object.entries(TO_PARAMS).filter(([k]) => out[k]).map(([k, col]) => [col, out[k]])) });
  return out;
}
const PROFILE_CTX = 'contacts.profile_enc';
// Call inside the registration transaction. First attribution is set once; last moves on every call that carries one.
async function upsertContact(db, system, reg) {
  const email = String(reg.email || '').trim();
  if (!EMAIL.test(email)) fail(400, 'A valid email is required.');
  const emailHmac = system.privacy.email(email);
  // Same per-person lock store.register takes. A submission names the person by email only, which anyone can type, so it
  // fills empty profile fields and never replaces a stored name or phone (a forged sign-up must not redirect their SMS).
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [emailHmac]);
  const stored = await first(db, 'SELECT profile_enc FROM contacts WHERE email_hmac=$1', [emailHmac]);
  const old = stored ? JSON.parse(system.privacy.decrypt(stored.profile_enc, PROFILE_CTX)) : {};
  // replace: the boot backfill only, where every row is already stored and the latest registration wins (spec 0.1).
  const fill = k => reg.replace ? String(reg[k] || '') : old[k] || String(reg[k] || '');
  const profile = { first_name: fill('first_name'), last_name: fill('last_name'), email, phone: fill('phone') };
  const at = reg.at ? new Date(reg.at) : new Date(), consent = reg.consent === true ? at : null, a = attribution(reg.attribution);
  // The workshop funnel asks for SMS on its own box (R-F22); every older form has one box for both.
  const sms = reg.sms_consent === undefined ? consent : reg.sms_consent === true ? at : null;
  const r = await first(db, `INSERT INTO contacts(email_hmac,phone_hmac,profile_enc,email_consent_at,sms_consent_at,consent_text,attribution_source,last_attribution_source)
    VALUES($1,$2,$3,$4,$7,$5,$6,$6)
    ON CONFLICT (email_hmac) DO UPDATE SET phone_hmac=EXCLUDED.phone_hmac,profile_enc=EXCLUDED.profile_enc,
      email_consent_at=COALESCE(contacts.email_consent_at,EXCLUDED.email_consent_at),sms_consent_at=COALESCE(contacts.sms_consent_at,EXCLUDED.sms_consent_at),
      consent_text=COALESCE(EXCLUDED.consent_text,contacts.consent_text),attribution_source=COALESCE(contacts.attribution_source,EXCLUDED.attribution_source),
      last_attribution_source=COALESCE(EXCLUDED.last_attribution_source,contacts.last_attribution_source),forgotten_at=NULL,updated_at=now()
    RETURNING id,(xmax=0) AS created`,
  [emailHmac, phoneHmac(system.env, profile.phone), system.privacy.encrypt(JSON.stringify(profile), PROFILE_CTX), consent,
    reg.consent_text ? String(reg.consent_text).slice(0, 400) : null, a && JSON.stringify(a), sms]);
  await audit(db, r.created ? 'contact created' : 'contact updated', String(r.id));
  return { id: Number(r.id), created: r.created };
}
const findContact = async (db, system, email) => (await first(db, 'SELECT id FROM contacts WHERE email_hmac=$1', [system.privacy.email(String(email || ''))]))?.id || null;
// Owner only. Every decrypt writes a 'contact view' audit row. Creators never read a person's record here.
async function contactProfile(system, id, viewer) {
  if (viewer?.role !== 'owner') fail(404);
  return transaction(system.pool, async db => {
    const c = await first(db, 'SELECT * FROM contacts WHERE id=$1', [id]) || fail(404);
    await audit(db, 'contact view', String(c.id));
    const p = JSON.parse(system.privacy.decrypt(c.profile_enc, PROFILE_CTX));
    return { id: Number(c.id), ...p, email_consent_at: c.email_consent_at, sms_consent_at: c.sms_consent_at, consent_text: c.consent_text,
      attribution_source: c.attribution_source, last_attribution_source: c.last_attribution_source, forgotten_at: c.forgotten_at, created_at: c.created_at };
  });
}
// Right to be forgotten: wipes profile, phone lookup and attribution, cancels queued messages. email_hmac stays so a
// suppression and dedupe still hold; it is a keyed hash, not the address.
const forgetContact = (system, id) => transaction(system.pool, db => forgetContactIn(db, system, id));
async function forgetContactIn(db, system, id) {
  const c = await first(db, `UPDATE contacts SET profile_enc=$2,phone_hmac=NULL,attribution_source=NULL,last_attribution_source=NULL,
    email_consent_at=NULL,sms_consent_at=NULL,custom_fields_enc=NULL,forgotten_at=now(),updated_at=now() WHERE id=$1 RETURNING id`, [id, system.privacy.encrypt('{}', PROFILE_CTX)]) || fail(404);
  await db.query("UPDATE messages SET status='cancelled',locked_at=NULL WHERE contact_id=$1 AND status='queued'", [c.id]);
  await db.query('UPDATE registrations SET custom_fields_enc=NULL WHERE contact_id=$1', [c.id]);
  await db.query('DELETE FROM contact_notes WHERE contact_id=$1', [c.id]);
  await db.query('DELETE FROM owner_tasks WHERE contact_id=$1', [c.id]);
  await db.query('DELETE FROM owner_alerts WHERE contact_id=$1', [c.id]);
  await audit(db, 'contact forgotten', String(c.id));
  await require('../engine/attribution/shadow').afterForget(db, system.log, c.id);
}
// Boot backfill (spec 0.1), idempotent, recorded as contacts-v1. Wire it next to upgradePrivacy in runtime when ready.
async function backfillContacts(system) {
  await transaction(system.pool, async db => {
    await db.query('SELECT pg_advisory_xact_lock(724196318)');
    if ((await db.query("SELECT 1 FROM schema_migrations WHERE name='contacts-v1'")).rows.length) return;
    for (const r of await rows(db, 'SELECT id,payload_enc,ts FROM registrations WHERE contact_id IS NULL ORDER BY ts,id')) {
      const a = JSON.parse(system.privacy.decrypt(r.payload_enc, 'registrations.payload_enc'));
      if (!EMAIL.test(String(a.email || '').trim())) continue;
      const c = await upsertContact(db, system, { ...a, at: r.ts, attribution: a.utm, replace: true });
      await db.query('UPDATE registrations SET contact_id=$1 WHERE id=$2', [c.id, r.id]);
    }
    await db.query('UPDATE payments p SET contact_id=c.id FROM contacts c WHERE p.email_hmac=c.email_hmac AND p.contact_id IS NULL');
    await db.query("INSERT INTO schema_migrations(name) VALUES('contacts-v1')");
    await audit(db, 'contacts backfill');
  });
}

// ---------- Events and bus ----------
const EVENT_TYPES = ['creator.approved', 'link.clicked', 'registration.created', 'attendance.recorded', 'attendance.no_show', 'sale.created',
  'commission.created', 'commission.reversed', 'commission.available', 'payout.requested', 'payout.paid', 'inbound.received',
  'workshop.rescheduled', 'workshop.cancelled', 'contact.tag_changed', 'message.replied', 'app.installed', 'app.uninstalled', 'registration.cancelled', 'link.created', 'link.updated', 'commission.updated', 'creator.onboarded',
  'zoom.connected', 'handover.ready'];
const PII_KEYS = new Set(['email', 'phone', 'name', 'first_name', 'last_name', 'join_url', 'body']);
// Rejects PII keys at any depth; money keys must be integer cents.
function checkData(data, path = '') {
  if (data == null) return;
  if (typeof data !== 'object') fail(400, 'Event data must be an object.');
  for (const [k, v] of Object.entries(data)) {
    if (PII_KEYS.has(k)) throw new Error(`Personal data key not allowed: ${path}${k}`);
    if (/amount|cents/.test(k) && v != null && !Number.isSafeInteger(v)) throw new Error(`Money must be integer cents: ${path}${k}`);
    if (v && typeof v === 'object') checkData(v, `${path}${k}.`);
  }
}
// Call with the transaction client of the change it describes. Returns the new id, or null for a duplicate.
async function emit(db, { type, dedupeKey, creatorId = null, contactId = null, data = {}, occurredAt = new Date() }) {
  if (!EVENT_TYPES.includes(type)) throw new Error(`Unknown event type: ${type}`);
  if (typeof dedupeKey !== 'string' || !dedupeKey || dedupeKey.length > 200) throw new Error('dedupeKey is required');
  checkData(data);
  const r = await first(db, `INSERT INTO events(type,dedupe_key,creator_id,contact_id,data,occurred_at) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT (dedupe_key) DO NOTHING RETURNING id`, [type, dedupeKey, creatorId, contactId, JSON.stringify(data || {}), occurredAt]);
  return r ? Number(r.id) : null;
}
const handlers = new Map();
// Handlers run at least once per event, inside the transaction that marks it done: (event, db) => Promise.
function on(type, fn) {
  if (!EVENT_TYPES.includes(type)) throw new Error(`Unknown event type: ${type}`);
  if (!handlers.has(type)) handlers.set(type, new Set());
  handlers.get(type).add(fn);
  return () => handlers.get(type).delete(fn);
}
async function dispatch(system) {
  const failed = [];
  let done = 0;
  for (let i = 0; i < CLAIM_BATCH; i++) {
    let current = null;
    try {
      const e = await transaction(system.pool, async db => {
        current = await first(db, 'SELECT * FROM events WHERE bus_done_at IS NULL AND NOT (id = ANY($1)) ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED', [failed]);
        if (!current) return null;
        for (const fn of handlers.get(current.type) || []) await fn(current, db);
        await db.query('UPDATE events SET bus_done_at=now() WHERE id=$1', [current.id]);
        return current;
      });
      if (!e) break;
      done++;
    } catch (error) {
      if (!current) throw error;
      failed.push(current.id);
      system.log?.(`events: handler failed ${current.type}`);
      await system.pool.query('UPDATE events SET bus_attempts=bus_attempts+1,bus_done_at=CASE WHEN bus_attempts+1>=$2 THEN now() END WHERE id=$1', [current.id, MAX_ATTEMPTS]);
    }
  }
  return { done, failed: failed.length };
}

// ---------- Outbox ----------
const MERGE_FIELDS = ['first_name', 'workshop_title', 'workshop_start', 'join_url', 'replay_url', 'creator_name', 'creator_link', 'hub_url',
  'commission_amount', 'available_on', 'unsubscribe_url', 'workflow_name'];
const FIELD = /\{\{\s*(\w+)\s*\}\}/g;
// GHL namespaced tags ({{custom_values.key}}, {{contact.key}}, ...) are filled by lib/custom-values.js.
const NAMESPACED = /\{\{\s*(custom_values|contact|registration|partner)\./;
const cv = () => require('./custom-values'); // late require: custom-values requires store, which requires this file indirectly
// For template save: an unknown flat field is a 400 naming it, and a mistyped tag that would go out as literal text is refused.
function checkTemplate(text) {
  const t = String(text || '');
  for (const [, name] of t.matchAll(FIELD)) if (!MERGE_FIELDS.includes(name)) fail(400, `Unknown merge field {{${name}}}.`);
  if (cv().strayTags(t.replace(FIELD, ''))) fail(400, 'A merge tag is not written correctly. Use {{custom_values.key}} or {{contact.key}}.');
}
// Save time check with the database: flat fields, stray tags, then every custom value and contact field must exist.
async function checkTemplateRefs(db, text) {
  checkTemplate(text);
  await cv().checkRefs(db, text, { allow: ['custom_values', 'contact', 'registration', 'partner'] });
}
// Namespaced tags first (ctx from mergeContext), then the V2 flat fields in one regex fill, so a value a person typed
// (a first name) is never read as a tag. unsubscribe_url is filled at send time. A field with no value throws { field }.
function render(text, values = {}, ctx = null, mode = 'text') {
  checkTemplate(text);
  let t = String(text);
  if (ctx && NAMESPACED.test(t)) {
    const r = cv().render(t, ctx, mode);
    if (r.missing.length) throw Object.assign(new Error('Missing merge field'), { field: r.missing[0] });
    t = r.out;
  }
  return t.replace(FIELD, (all, name) => {
    if (name === 'unsubscribe_url') return all;
    const v = values[name];
    if (v == null || v === '') throw Object.assign(new Error('Missing merge field'), { field: name });
    return String(v);
  });
}
// GHL standard contact fields, resolved from the contact record next to its custom fields.
const CONTACT_BUILTINS = ['first_name', 'last_name', 'name', 'full_name', 'email', 'phone', 'phone_raw'];
// Context for namespaced tags: custom values for the message's workshop type, the contact's built in and custom fields,
// and the partner code. Only read when the text holds a namespaced tag.
async function mergeContext(db, system, m, texts) {
  if (!texts.some(t => NAMESPACED.test(t || ''))) return null;
  const ctx = await cv().build(db, { workshopTypeId: m.workshopTypeId ?? null });
  const contactId = m.mergeContactId || m.contactId;
  if (contactId && texts.some(t => /\{\{\s*contact\./.test(t || ''))) {
    const c = await first(db, 'SELECT profile_enc,forgotten_at FROM contacts WHERE id=$1', [contactId]);
    const p = c && !c.forgotten_at ? JSON.parse(system.privacy.decrypt(c.profile_enc, PROFILE_CTX)) : {};
    const name = [p.first_name, p.last_name].filter(Boolean).join(' ');
    ctx.contact = { ...await cv().fields.read(db, system.privacy, 'contact', contactId).catch(() => ({})),
      first_name: p.first_name, last_name: p.last_name, name, full_name: name, email: p.email, phone: p.phone, phone_raw: p.phone ? String(p.phone).replace(/[^\d+]/g, '') : '' };
  }
  if (m.partnerCode) ctx.partner = { code: m.partnerCode };
  return ctx;
}
const toHmac = (system, channel, to) => channel === 'email' ? system.privacy.email(to) : phoneHmac(system.env, to);
// Queue inside the transaction of the change that causes it. Returns the id, or null when the idempotency key already exists.
async function queue(db, system, m) {
  if (!['email', 'sms'].includes(m.channel)) fail(400, 'Unknown channel.');
  if (!['contact', 'creator', 'owner', 'applicant'].includes(m.audience)) fail(400, 'Unknown audience.');
  if (!['workshop', 'workflow', 'notification', 'owner'].includes(m.source)) fail(400, 'Unknown source.');
  if (typeof m.marketing !== 'boolean') fail(400, 'marketing must be true or false.');
  if (typeof m.idempotencyKey !== 'string' || !m.idempotencyKey || m.idempotencyKey.length > 200) fail(400, 'An idempotency key is required.');
  if ((m.audience === 'contact') !== !!m.contactId || (m.audience === 'creator') !== !!m.creatorId) fail(400, 'Audience does not match recipient.');
  const to = String(m.to || '').trim();
  if (m.channel === 'email' ? !EMAIL.test(to) : to.replace(/\D/g, '').length < 6) fail(400, 'Recipient is not valid.');
  if (m.channel === 'email' && !m.subject) fail(400, 'Email needs a subject.');
  let subject = m.channel === 'email' ? String(m.subject) : null, body = String(m.body || ''), error = null;
  if (!body) fail(400, 'Message body is empty.');
  const ctx = await mergeContext(db, system, m, [subject, body]);
  try { if (subject) subject = render(subject, m.values, ctx, 'subject'); body = render(body, m.values, ctx, 'text'); }
  catch (e) { if (!e.field) throw e; error = `Merge field {{${e.field}}} has no value`; }
  const r = await first(db, `INSERT INTO messages(channel,audience,contact_id,creator_id,to_hmac,payload_enc,marketing,idempotency_key,source,status,send_after,last_error,transactional,stale_at,track_links)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,COALESCE($11,now()),$12,$13,$14,$15) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
  [m.channel, m.audience, m.contactId || null, m.creatorId || null, toHmac(system, m.channel, to),
    system.privacy.encrypt(JSON.stringify({ to, subject, body, html: typeof m.html === 'string' ? m.html : undefined }), 'messages.payload_enc'), m.marketing, m.idempotencyKey, m.source,
    error ? 'failed' : 'queued', m.sendAfter || null, error, !m.marketing && !!m.transactional, m.staleAt || null, !!m.trackLinks]);
  if (r && error) await audit(db, 'message failed', String(r.id), error);
  return r ? Number(r.id) : null;
}

// Quiet hours: both hours and a timezone set, else no window. Returns when a marketing message may go, or null if now is fine.
const localParts = (date, tz) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric',
  day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(date).filter(p => p.type !== 'literal').map(p => [p.type, +p.value]));
const offset = (date, tz) => { const p = localParts(date, tz); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date / 1000) * 1000; };
function quietUntil(now, s) {
  if (!s?.timezone || !s.quiet_start_hour || !s.quiet_end_hour) return null;
  const start = +s.quiet_start_hour, end = +s.quiet_end_hour;
  if (start === end) return null;
  const p = localParts(now, s.timezone), h = p.hour;
  if (!(start < end ? h >= start && h < end : h >= start || h < end)) return null;
  const guess = Date.UTC(p.year, p.month - 1, p.day + (h < end ? 0 : 1), end);
  let t = guess - offset(new Date(guess), s.timezone);
  t = guess - offset(new Date(t), s.timezone);
  return new Date(t);
}

// Opt-out token: keyed MAC over channel and recipient hash, no expiry (an unsubscribe link must keep working).
const unsubMac = (env, body) => crypto.createHmac('sha256', deriveKey(env.HMAC_KEY, 'unsubscribe')).update(body).digest('base64url');
function unsubscribeToken(env, channel, hmac) {
  const body = Buffer.from(JSON.stringify({ c: channel, h: hmac })).toString('base64url');
  return `${body}.${unsubMac(env, body)}`;
}
function readUnsubscribe(env, value) {
  const [body, mac, extra] = String(value || '').split('.');
  if (!body || !mac || extra !== undefined || !secretEqual(mac, unsubMac(env, body))) return null;
  try { const d = JSON.parse(Buffer.from(body, 'base64url').toString()); return ['email', 'sms'].includes(d.c) && /^[a-f\d]{64}$/.test(d.h) ? { channel: d.c, toHmac: d.h } : null; }
  catch { return null; }
}
const unsubscribeUrl = (env, channel, hmac) => `${new URL(env.PUBLIC_URL).origin}/u/${unsubscribeToken(env, channel, hmac)}`;
// Writes the suppression and stops anything still queued to that recipient. Give to (plain) or toHmac.
async function optOut(system, { channel, to, toHmac: hmac, reason }) {
  if (!['email', 'sms'].includes(channel) || !SUPPRESS_REASONS.includes(reason)) fail(400);
  const h = hmac || (to && toHmac(system, channel, to)) || fail(400);
  await transaction(system.pool, async db => optOutIn(db, channel, h, reason));
}
async function optOutIn(db, channel, h, reason) {
  // A marketing unsubscribe on file is upgraded by a bounce, complaint or STOP, which also stop transactional mail.
  await db.query(`INSERT INTO suppressions(channel,to_hmac,reason) VALUES($1,$2,$3) ON CONFLICT (channel,to_hmac) DO UPDATE SET reason=EXCLUDED.reason
    WHERE suppressions.reason='unsubscribed' AND EXCLUDED.reason<>'unsubscribed'`, [channel, h, reason]);
  // A marketing unsubscribe leaves funnel transactional mail (join links, reminders) queued; anything else stops all of it.
  await db.query("UPDATE messages SET status='suppressed',locked_at=NULL WHERE channel=$1 AND to_hmac=$2 AND status='queued' AND NOT ($3 AND transactional)", [channel, h, reason === 'unsubscribed']);
  await audit(db, 'opt out', channel, reason);
}
const SUPPRESS_REASONS = ['unsubscribed', 'stop', 'bounced', 'owner', 'complained', 'invalid'];
const suppressionOf = async (db, channel, h) => (await first(db, 'SELECT reason FROM suppressions WHERE channel=$1 AND to_hmac=$2', [channel, h]))?.reason || null;

// ---------- Owner alerts (ADR-0017) ----------
// 'page' is for harm to a guest in the next few hours: it also emails the owner now. 'business' waits in the console queue.
// Returns true when the alert is new. The text says what happened and what to do, never a name or address.
async function ownerAlert(db, system, { key, text, severity = 'business', contactId = null, creatorId = null, subject = 'Needs you now: workshop guests affected' }) {
  const r = await first(db, `INSERT INTO owner_alerts(idempotency_key,body_enc,severity,contact_id,creator_id) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT(idempotency_key) DO NOTHING RETURNING id`, [String(key).slice(0, 200), system.privacy.encrypt(text, 'owner_alerts.body'), severity, contactId, creatorId]);
  if (!r) return false;
  const to = severity === 'page' && (await first(db, "SELECT value FROM platform_settings WHERE key='owner_notify_email'"))?.value;
  if (to) await queue(db, system, { channel: 'email', audience: 'owner', source: 'notification', marketing: false, to, subject,
    body: text, idempotencyKey: `page:${String(key).slice(0, 190)}` });
  return true;
}

// ---------- Recipient zone and message links ----------
// R-F44: the visitor zone from sign-up, else the phone's country, else Brisbane.
// shortcut: +1 numbers without a visitor zone use New York; area-code zones are not modelled.
const PHONE_ZONES = { 1: 'America/New_York', 44: 'Europe/London', 64: 'Pacific/Auckland' };
const validZone = z => { try { return !!z && !!new Intl.DateTimeFormat('en-AU', { timeZone: z }); } catch { return false; } };
function recipientZone(visitorTz, phone) {
  if (validZone(visitorTz)) return visitorTz;
  const m = /^\s*\+(1|44|64)/.exec(String(phone || ''));
  return m ? PHONE_ZONES[m[1]] : 'Australia/Brisbane';
}
// R-F48: /mt/<token> records a click on the message and redirects. The token is a keyed MAC over the message id and the link.
const linkMac = (env, body) => crypto.createHmac('sha256', deriveKey(env.HMAC_KEY, 'message-link')).update(body).digest('base64url').slice(0, 22);
function linkToken(env, messageId, url) { const body = Buffer.from(JSON.stringify({ m: String(messageId), u: url })).toString('base64url'); return `${body}.${linkMac(env, body)}`; }
function readLink(env, value) {
  const [body, mac, extra] = String(value || '').split('.');
  if (!body || !mac || extra !== undefined || !secretEqual(mac, linkMac(env, body))) return null;
  try { const d = JSON.parse(Buffer.from(body, 'base64url').toString()); return /^\d{1,18}$/.test(d.m) && (https(d.u) || /^http:\/\/localhost[:/]/.test(d.u)) ? { messageId: d.m, url: d.u } : null; }
  catch { return null; }
}
const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"']+/g;
function trackLinks(env, m, p) {
  const origin = new URL(env.PUBLIC_URL).origin, wrap = u => u.startsWith(origin + '/u/') || u.startsWith(origin + '/mt/') ? u : `${origin}/mt/${linkToken(env, m.id, u)}`;
  // A sentence that ends with a link keeps its full stop outside the link ("Join here: https://zoom.us/j/123.").
  p.body = p.body.replace(URL_IN_TEXT, u => { const tail = /[.,;:!?)]+$/.exec(u)?.[0] || ''; return wrap(u.slice(0, u.length - tail.length)) + tail; });
  if (p.html) p.html = p.html.replace(/href="(https?:\/\/[^"]+)"/g, (_, u) => `href="${wrap(u.replace(/&amp;/g, '&'))}"`);
}

// R-F55: consecutive retryable failures per channel, per process. Three in a row raise one alert; a page when a guest of a
// session starting inside the alert window is waiting on a transactional message on that channel.
const failStreak = new WeakMap();
async function providerDown(system, channel, now) {
  const streak = failStreak.get(system) || {}; failStreak.set(system, streak);
  streak[channel] = (streak[channel] || 0) + 1;
  if (streak[channel] !== 3) return;
  const s = await getSettings(system.pool), window = +(s.funnel_alert_window_minutes || 120);
  const urgent = await first(system.pool, `SELECT 1 AS x FROM messages m JOIN workshop_registrants g ON g.contact_id=m.contact_id JOIN workshops w ON w.id=g.workshop_id
    WHERE m.channel=$1 AND m.transactional AND m.status IN ('queued','sending') AND w.status='scheduled' AND w.starts_at BETWEEN $2 AND $3 LIMIT 1`,
  [channel, now, new Date(+now + window * 60000)]);
  await transaction(system.pool, db => ownerAlert(db, system, { key: `provider-down:${channel}:${now.toISOString().slice(0, 13)}`, severity: urgent ? 'page' : 'business',
    text: `${channel === 'sms' ? 'SMS' : 'Email'} sending failed three times in a row. ${urgent ? 'Reminders for a session starting soon are waiting. ' : ''}Check the provider status. Messages keep retrying.` }));
}

// senders: { email?: { send({to,subject,body,idempotencyKey,marketing}) -> {ref} }, sms?: {...} }. Only channels with a sender are claimed.
// An adapter throws { retryable: true } for 429, 5xx and network errors, { suppress: 'stop'|'bounced' } for Twilio 21610 or a hard bounce,
// and { reason: 'invalid_address' } for an address the provider will never accept (R-F50).
// With no email provider on, the log adapter marks a message sent and nobody gets it. An account email to a creator or applicant must not be lost
// like that, so it waits in the queue until a provider is on. Workshop, workflow and team messages keep the log: sent late, they would be wrong.
const WAITS = "channel='email' AND audience IN ('creator','applicant') AND source='notification'";
async function drain(system, senders = {}, now = new Date(), onlyId = null) {
  const channels = ['email', 'sms'].filter(c => senders[c]?.send);
  const out = { sent: 0, retried: 0, failed: 0, suppressed: 0, deferred: 0 };
  if (!channels.length) return out;
  const { pool } = system;
  await reap(pool, 'messages', 'sending');
  const claimed = await rows(pool, `UPDATE messages SET status='sending',locked_at=now(),attempts=attempts+1
    WHERE id IN (SELECT id FROM messages WHERE status='queued' AND send_after<=now() AND channel=ANY($1) AND ($3::bigint IS NULL OR id=$3)${senders.email?.log ? ` AND NOT (${WAITS})` : ''} ORDER BY send_after,id LIMIT $2 FOR UPDATE SKIP LOCKED)
    RETURNING *,locked_at::text AS lock`, [channels, CLAIM_BATCH, onlyId]);
  if (!claimed.length) return out;
  const settings = await getSettings(pool);
  const settle = (m, status, error = null, ref = null) => transaction(pool, async db => {
    await db.query(`UPDATE messages SET status=$2,last_error=$3,provider_ref=$4,sent_at=CASE WHEN $2='sent' THEN now() END,locked_at=NULL
      WHERE id=$1 AND status='sending' AND locked_at=$5::timestamptz`, [m.id, status, error, ref, m.lock]);
    if (status !== 'sent') await audit(db, `message ${status}`, String(m.id), error);
    out[status]++;
  });
  for (const m of claimed) {
    if (!await relock(pool, 'messages', 'sending', m)) continue;
    // R-F41: a reminder past its stale time is never sent late.
    if (m.stale_at && +now > +new Date(m.stale_at)) { await settle(m, 'failed', 'Stale, not sent'); continue; }
    // An account email to a creator (not marketing) still goes to someone who unsubscribed from reminders (spec O9).
    // A funnel transactional message ignores a marketing unsubscribe only (R-F43).
    const supp = await suppressionOf(pool, m.channel, m.to_hmac);
    if (supp && !(m.audience === 'creator' && !m.marketing) && !(m.transactional && supp === 'unsubscribed')) { await settle(m, 'suppressed', 'Recipient opted out'); continue; }
    let contact = null;
    if (m.audience === 'contact') {
      const c = contact = await first(pool, 'SELECT email_consent_at,sms_consent_at,sms_opted_out_at,forgotten_at,visitor_tz,profile_enc FROM contacts WHERE id=$1', [m.contact_id]);
      if (!c || c.forgotten_at) { await settle(m, 'failed', 'Contact was forgotten'); continue; }
      if (m.channel === 'sms' && c.sms_opted_out_at) { await settle(m, 'suppressed', 'Recipient replied STOP'); continue; }
      if (m.channel === 'sms' && !c.sms_consent_at) { await settle(m, 'failed', 'No SMS consent'); continue; }
      if (m.channel === 'email' && m.marketing && !c.email_consent_at) { await settle(m, 'failed', 'No email consent'); continue; }
    }
    // sms_opt_in_at arrives with packet 5; reading through to_jsonb keeps this query valid before then.
    if (m.audience === 'creator' && m.channel === 'sms' && !(await first(pool, "SELECT to_jsonb(c)->>'sms_opt_in_at' AS opt FROM creators c WHERE id=$1", [m.creator_id]))?.opt) {
      await settle(m, 'failed', 'Creator has not opted in to SMS'); continue;
    }
    let p;
    try { p = JSON.parse(system.privacy.decrypt(m.payload_enc, 'messages.payload_enc')); }
    catch { await settle(m, 'failed', 'Message could not be prepared'); continue; }
    // Quiet hours apply to marketing only, in the recipient's zone (R-F44); other audiences keep the platform zone.
    let zone = settings.timezone;
    if (m.marketing && contact) {
      let phone = m.channel === 'sms' ? p.to : null;
      if (!phone && !contact.visitor_tz) try { phone = JSON.parse(system.privacy.decrypt(contact.profile_enc, PROFILE_CTX)).phone; } catch { phone = null; }
      zone = recipientZone(contact.visitor_tz, phone);
    }
    const until = m.marketing ? quietUntil(now, { ...settings, timezone: zone }) : null;
    if (until) {
      await pool.query("UPDATE messages SET status='queued',send_after=$2,attempts=attempts-1,locked_at=NULL WHERE id=$1 AND status='sending' AND locked_at=$3::timestamptz", [m.id, until, m.lock]);
      out.deferred++; continue;
    }
    try {
      if (m.track_links) trackLinks(system.env, m, p);
      const unsub = /\{\{\s*unsubscribe_url\s*\}\}/g;
      // R-F47: marketing email carries the postal address and an unsubscribe link.
      if (m.marketing && m.channel === 'email' && settings.funnel_postal_address && !p.body.includes(settings.funnel_postal_address)) p.body += `\n\n${settings.funnel_postal_address}`;
      if (m.marketing && m.channel === 'email' && !p.body.match(unsub)) p.body += '\n\nUnsubscribe: {{unsubscribe_url}}';
      p.body = p.body.replace(unsub, () => unsubscribeUrl(system.env, m.channel, m.to_hmac));
      if (p.html) p.html = p.html.replace(unsub, () => unsubscribeUrl(system.env, m.channel, m.to_hmac));
    } catch { await settle(m, 'failed', 'Message could not be prepared'); continue; }
    try {
      const r = await senders[m.channel].send({ to: p.to, subject: p.subject, body: p.body, ...(p.html ? { html: p.html } : {}), idempotencyKey: m.idempotency_key, marketing: m.marketing });
      if (failStreak.get(system)) failStreak.get(system)[m.channel] = 0;
      await settle(m, 'sent', null, r?.ref ? String(r.ref).slice(0, 200) : null);
      if (r?.status) await pool.query('UPDATE messages SET provider_status=$2 WHERE id=$1', [m.id, String(r.status).slice(0, 40)]);
    } catch (e) {
      // The provider may have taken it and only the answer was lost. The doubt stays on the row, whatever the retry does.
      if (e?.unsure) await pool.query("UPDATE messages SET provider_status='unsure' WHERE id=$1 AND status='sending' AND locked_at=$2::timestamptz", [m.id, m.lock]);
      if (['stop', 'bounced'].includes(e?.suppress) || e?.reason === 'invalid_address') {
        await transaction(pool, db => optOutIn(db, m.channel, m.to_hmac, e.suppress || 'invalid'));
        await settle(m, 'suppressed', e.suppress === 'stop' ? 'Recipient replied STOP' : e.suppress === 'bounced' ? 'Address bounced' : 'Address is not valid');
      } else if (e?.retryable && (m.attempts < MAX_ATTEMPTS || (m.stale_at && +now < +new Date(m.stale_at)))) {
        // R-F55: a message with a stale time keeps retrying until it goes stale.
        await pool.query(`UPDATE messages SET status='queued',send_after=now() + $2 * interval '1 minute',last_error=$3,locked_at=NULL WHERE id=$1 AND status='sending' AND locked_at=$4::timestamptz`,
          [m.id, backoff(m.attempts), safeError(e), m.lock]);
        out.retried++;
        await providerDown(system, m.channel, now).catch(() => system.log?.('platform: provider alert failed'));
      } else await settle(m, 'failed', safeError(e));
    }
  }
  return out;
}

// ---------- Jobs ----------
const JOB_KINDS = ['zoom_register', 'zoom_report', 'ghl_sync', 'zoom_cancel_registrant', 'push_creative', 'push_creator', 'funnel_smoke'];
// runAt is required: the caller owns the timing. Returns the id, or null when the key already exists.
async function enqueue(db, { kind, key, runAt, data = {} }) {
  if (!JOB_KINDS.includes(kind)) throw new Error(`Unknown job kind: ${kind}`);
  if (typeof key !== 'string' || !key || key.length > 200) throw new Error('Job key is required');
  if (!(runAt instanceof Date) || isNaN(runAt)) throw new Error('runAt must be a Date');
  checkData(data);
  const r = await first(db, 'INSERT INTO jobs(kind,key,run_at,data) VALUES($1,$2,$3,$4) ON CONFLICT (key) DO NOTHING RETURNING id', [kind, key, runAt, JSON.stringify(data)]);
  return r ? Number(r.id) : null;
}
// jobHandlers: { kind: async (job, system) => void }. Throw { retryable: true } to back off; anything else fails the job.
async function runJobs(system, jobHandlers = {}) {
  const kinds = JOB_KINDS.filter(k => typeof jobHandlers[k] === 'function'), out = { done: 0, retried: 0, failed: 0 };
  if (!kinds.length) return out;
  const { pool } = system;
  await reap(pool, 'jobs', 'running');
  const claimed = await rows(pool, `UPDATE jobs SET status='running',locked_at=now(),attempts=attempts+1,updated_at=now()
    WHERE id IN (SELECT id FROM jobs WHERE status='queued' AND run_at<=now() AND kind=ANY($1) ORDER BY run_at,id LIMIT $2 FOR UPDATE SKIP LOCKED)
    RETURNING *,locked_at::text AS lock`, [kinds, CLAIM_BATCH]);
  for (const j of claimed) {
    if (!await relock(pool, 'jobs', 'running', j)) continue;
    try {
      await jobHandlers[j.kind](j, system);
      await pool.query("UPDATE jobs SET status='done',last_error=NULL,locked_at=NULL,updated_at=now() WHERE id=$1 AND status='running' AND locked_at=$2::timestamptz", [j.id, j.lock]);
      out.done++;
    } catch (e) {
      if (e?.retryable && j.attempts < MAX_ATTEMPTS) {
        await pool.query(`UPDATE jobs SET status='queued',run_at=now() + $2 * interval '1 minute',last_error=$3,locked_at=NULL,updated_at=now() WHERE id=$1 AND status='running' AND locked_at=$4::timestamptz`,
          [j.id, backoff(j.attempts), safeError(e), j.lock]);
        out.retried++;
      } else {
        await transaction(pool, async db => {
          await db.query("UPDATE jobs SET status='failed',last_error=$2,locked_at=NULL,updated_at=now() WHERE id=$1 AND status='running' AND locked_at=$3::timestamptz", [j.id, safeError(e), j.lock]);
          await audit(db, 'job failed', `${j.kind}:${j.id}`, safeError(e));
        });
        out.failed++;
      }
    }
  }
  return out;
}

// ---------- One scheduler pass ----------
// Each part has its own in-flight guard per system, so a slow part never stacks. Register with
// setInterval(() => platform.pass(system, opts), platform.TICK_MS).unref() in lib/runtime.js.
const inflight = new WeakMap();
async function pass(system, { senders, jobHandlers } = {}) {
  const busy = inflight.get(system) || {}; inflight.set(system, busy);
  const guard = async (name, fn) => {
    if (busy[name]) return null;
    busy[name] = true;
    try { return await fn(); } catch { system.log?.(`platform: ${name} failed`); return null; } finally { busy[name] = false; }
  };
  const [jobs, messages, events] = await Promise.all([guard('jobs', () => runJobs(system, jobHandlers)), guard('outbox', () => drain(system, senders)), guard('events', () => dispatch(system))]);
  return { jobs, messages, events };
}

module.exports = {
  TICK_MS, CLAIM_BATCH, REAPER_MINUTES, BACKOFF_MINUTES, MAX_ATTEMPTS,
  settings: { get: getSettings, save: saveSettings, saveSlack, readSlack, slackUrl },
  integrations: { IDS: Object.keys(INTEGRATIONS), list: listIntegrations, config: integrationConfig, save: saveIntegration, toggle: toggleIntegration, disconnect: disconnectIntegration, mark: markIntegration },
  contacts: { upsert: upsertContact, find: findContact, profile: contactProfile, forget: forgetContact, forgetIn: forgetContactIn, backfill: backfillContacts, attribution, GHL_KEYS },
  events: { TYPES: EVENT_TYPES, emit, on, dispatch },
  outbox: { MERGE_FIELDS, CONTACT_BUILTINS, checkTemplate, checkTemplateRefs, render, mergeContext, queue, drain, quietUntil, optOut, optOutIn, unsubscribeToken, readUnsubscribe,
    recipientZone, linkToken, readLink, suppressionOf, SUPPRESS_REASONS },
  alerts: { owner: ownerAlert },
  jobs: { KINDS: JOB_KINDS, enqueue, run: runJobs },
  phoneHmac, pass, reap, relock
};
