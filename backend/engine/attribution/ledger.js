// The ledger: one append-only row per credit or money fact, one idempotency key per row (R-62 to R-66).
// append() returns the new row id, or null when the key already exists (the work was done; the caller returns what it produced).
const crypto = require('node:crypto');

const KINDS = ['identity.linked', 'signup.received', 'signup.duplicate', 'session.assigned', 'lead.credited', 'lead.contender', 'lead.superseded', 'lead.expired',
  'lead.confirmed', 'lead.rejected', 'lead.voided', 'attendance.recorded', 'attendance.no_show', 'sale.received', 'sale.matched', 'sale.unmatched', 'action.created',
  'action.modified', 'action.held', 'action.reviewed', 'action.locked', 'action.reversed', 'action.cleared', 'adjustment.opened', 'adjustment.modified',
  'adjustment.settled', 'terms.published', 'forget.applied'];
const REASONS = ['ORDER_UPDATE', 'ITEM_RETURNED', 'CONS_FRAUD', 'DISPUTE_WON', 'CONS_ERROR', 'ORDER_ERROR', 'CREATOR_DISPUTE', 'NOT_COMPLIANCE_TERMS',
  'CREATOR_NOT_ACTIVE', 'TEST_ACTION', 'SELF_REFERRAL', 'LOST_PRECEDENCE', 'LEAD_LOCKED', 'SUPERSEDED_BY_CLICK', 'WINDOW_ENDED', 'OUTSIDE_WINDOW', 'NO_LEAD',
  'NO_SESSION', 'REVIEW_APPROVED', 'REVIEW_VOIDED', 'LEGACY_IMPORT', 'RESET', 'OTHER'];
// Same rule as platform.checkData (no PII keys, money as integer cents), plus no value that looks like an email address.
const PII_KEYS = new Set(['email', 'phone', 'name', 'first_name', 'last_name', 'join_url', 'body']);
function checkData(data, path = '') {
  for (const [k, v] of Object.entries(data || {})) {
    if (PII_KEYS.has(k)) throw new Error(`Personal data key not allowed: ${path}${k}`);
    if (/amount|cents/.test(k) && v != null && !Number.isSafeInteger(v)) throw new Error(`Money must be integer cents: ${path}${k}`);
    if (typeof v === 'string' && /@[^@\s]+\.[a-z]{2,}/i.test(v)) throw new Error(`Personal data value not allowed: ${path}${k}`);
    if (v && typeof v === 'object') checkData(v, `${path}${k}.`);
  }
}
const sha = v => crypto.createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex');
const COLS = ['creator_id', 'contact_id', 'click_id', 'lead_id', 'signup_id', 'action_id', 'payment_id', 'workshop_id'];
const camel = c => c.replace(/_(\w)/g, (_, x) => x.toUpperCase());

// e: { key, kind, mode, at, actor, reason, terms, creatorId, contactId, clickId, leadId, signupId, actionId, paymentId, workshopId, data }
async function append(db, e) {
  if (!KINDS.includes(e.kind)) throw new Error(`Unknown ledger kind: ${e.kind}`);
  if (e.reason && !REASONS.includes(e.reason)) throw new Error(`Unknown reason code: ${e.reason}`);
  checkData(e.data);
  const r = await db.query(`INSERT INTO attr_ledger(idempotency_key,kind,mode,occurred_at,actor,reason_code,terms_version,${COLS.join(',')},data)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
  [e.key, e.kind, e.mode, e.at || new Date(), e.actor || 'system', e.reason || null, e.terms || null, ...COLS.map(c => e[camel(c)] ?? null), JSON.stringify(e.data || {})]);
  return r.rows[0] ? Number(r.rows[0].id) : null;
}
const find = async (db, key) => (await db.query('SELECT * FROM attr_ledger WHERE idempotency_key=$1', [key])).rows[0] || null;

// R-63: the same key with a different payload. Logged (never the payload) and raised to the owner when an encrypter is at hand.
async function keyReuse(db, privacy, { source, key, hash }) {
  await db.query("INSERT INTO attr_ingest_log(source,status,reason,body_sha256,idempotency_key) VALUES($1,409,'key_reuse',$2,$3)", [source, hash || null, key]);
  if (privacy) await db.query('INSERT INTO owner_alerts(idempotency_key,body_enc) VALUES($1,$2) ON CONFLICT(idempotency_key) DO NOTHING',
    [`attr-key-reuse:${sha(key).slice(0, 40)}`, privacy.encrypt(`Attribution: one request key was reused with different content (${source}). Nothing was changed. Check the attribution parity page.`, 'owner_alerts.body')]);
}
module.exports = { KINDS, REASONS, append, find, keyReuse, checkData, sha };
