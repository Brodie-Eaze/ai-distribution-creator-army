// The creator agreement: owner-edited draft, published versions, and recorded acceptances (affiliate spec section 5).
// The template is content/agreement.md with {{business.*}} and {{terms.*}} placeholders. Publishing fills them from admin settings and freezes
// the result as the version's text, so the hash a creator accepted is the hash of exactly what they saw. Business identity is never invented:
// a placeholder with no setting blocks publishing.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { transaction } = require('./db');
const { first, rows, fail } = require('./store');
const { RATE_BP, COMMISSION_HOLD_DAYS, WINDOW } = require('./rules');

const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');
const escape = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PLACEHOLDER = /\{\{\s*((?:business|terms)\.[a-z_]+)\s*\}\}/g;
// What each business identity setting is called to the owner. Used for the admin form and for "missing" messages.
const BUSINESS = [['legal_entity_name', 'Legal entity name', 'business.legal_name'], ['business_abn', 'ABN', 'business.abn'],
  ['business_address', 'Business address', 'business.address'], ['business_contact_email', 'Contact email', 'business.contact_email']];
// The consent ticks, each separate and each off until the creator ticks it. Order is the order shown.
const CONSENTS = [['read', 'I have read the whole agreement, including the summary at the top.'],
  ['age', 'I am 18 or over.'],
  ['disclosure', 'I will start every post that carries my link or code with #ad or the platform\'s paid partnership label.'],
  ['claims', 'I will not make income claims, show earnings, or promise results for anyone.']];

const template = () => fs.readFileSync(path.join(__dirname, '../../content/agreement.md'), 'utf8');
const money = cents => `A$${(cents / 100).toFixed(2)}`;
// _terms: the commission terms version live now (Settings, Commission), so the agreement states the rate, hold and click window in force.
const settingsOf = async db => ({ ...Object.fromEntries((await rows(db, 'SELECT key,value FROM platform_settings')).map(r => [r.key, r.value])), _terms: await require('../engine/attribution/terms').at(db) });
// The commercial terms. Defaults are the spec's section 12 recommendations; each is an owner setting.
// The payout minimum in cents (owner setting, default A$50). payouts.js enforces it on every request and recorded payout.
const minimum = v => /^\d{1,9}$/.test(v || '') ? Number(v) : 5000;
function terms(s) {
  const min = minimum(s.payout_minimum_cents);
  const bp = s._terms?.bp ?? RATE_BP, hold = s._terms ? s._terms.holdMs / 86400000 : COMMISSION_HOLD_DAYS, win = (s._terms?.windowMs ?? WINDOW) / 86400000;
  return { rate: `${bp / 100}%`, hold_days: String(hold), window_days: String(win), payout_minimum: money(min), payout_minimum_cents: min,
    payout_schedule: s.payout_schedule || 'monthly, for everything that became payable by the end of the previous month',
    clawback_days: /^\d{1,4}$/.test(s.clawback_days || '') ? s.clawback_days : String(hold + 120),
    notice_days: /^\d{1,3}$/.test(s.change_notice_days || '') ? s.change_notice_days : '30',
    gst: s.gst_treatment === 'exclusive' ? 'exclusive of GST' : 'inclusive of GST, if GST applies' };
}
const abnText = v => /^\d{11}$/.test(String(v).replace(/\s/g, '')) ? String(v).replace(/\s/g, '').replace(/^(\d{2})(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3 $4') : String(v || '');
const business = s => ({ legal_name: s.legal_entity_name || '', abn: abnText(s.business_abn), address: s.business_address || '', contact_email: s.business_contact_email || '' });
const missingBusiness = s => BUSINESS.filter(([k]) => !String(s[k] || '').trim()).map(([, label]) => label);
// Fills the placeholders. unfilled lists any left, so the admin view can show them and publishing can refuse.
function fill(text, s) {
  const values = { ...Object.fromEntries(Object.entries(business(s)).map(([k, v]) => ['business.' + k, v])), ...Object.fromEntries(Object.entries(terms(s)).map(([k, v]) => ['terms.' + k, v])) };
  const unfilled = new Set();
  const out = text.replace(PLACEHOLDER, (all, key) => { if (values[key]) return values[key]; unfilled.add(key); return all; });
  return { text: out, unfilled: [...unfilled] };
}

async function latest(db) { return first(db, 'SELECT * FROM agreement_versions ORDER BY published_at DESC, version DESC LIMIT 1'); }
// The newest material version already in force. A creator must have accepted it, or anything newer, for their links to credit them.
const required = db => first(db, 'SELECT * FROM agreement_versions WHERE material AND effective_at <= now() ORDER BY published_at DESC, version DESC LIMIT 1');
async function standing(db, creatorId) {
  const [cur, need] = await Promise.all([latest(db), required(db)]);
  if (!cur) return { published: false, current: null, ok: false, accepted: null, pending: null };
  const accepted = await first(db, `SELECT a.version,a.accepted_at,a.body_sha256 FROM agreement_acceptances a JOIN agreement_versions v ON v.version=a.version
    WHERE a.creator_id=$1 ORDER BY v.published_at DESC LIMIT 1`, [creatorId]);
  const acceptedRow = accepted && await first(db, 'SELECT published_at FROM agreement_versions WHERE version=$1', [accepted.version]);
  const ok = !!need && !!acceptedRow && new Date(acceptedRow.published_at) >= new Date(need.published_at);
  const onCurrent = accepted?.version === cur.version;
  // A material version that is published but not yet in force: accepting is asked for, and links keep working until then.
  const pending = !onCurrent && cur.material && new Date(cur.effective_at) > new Date() ? cur : null;
  return { published: true, current: cur, ok, accepted, onCurrent, pending };
}

async function accept(system, creator, { version, typedName, consents = {}, ip, ua = '', surface }) {
  const { pool, privacy } = system;
  const name = String(typedName || '').trim().replace(/\s+/g, ' ');
  if (!/^[\p{L}][\p{L}\p{M}'.\- ]{1,98}$/u.test(name) || name.split(' ').length < 2) fail(400, 'Type your full name, first and last.');
  const missing = CONSENTS.filter(([k]) => !(consents[k] === true || consents[k] === 'on')).map(([, label]) => label);
  if (missing.length) fail(400, 'Tick every box to accept: ' + missing.join(' '));
  if (!['portal', 'app'].includes(surface)) fail(400);
  return transaction(pool, async db => {
    const cur = await latest(db);
    if (!cur) fail(409, 'The agreement has not been published yet.');
    if (version !== cur.version) fail(409, 'The agreement was updated. Reload to read the new version.');
    const given = Object.fromEntries(CONSENTS.map(([k]) => [k, true]));
    const r = await first(db, `INSERT INTO agreement_acceptances(creator_id,version,body_sha256,typed_name_enc,ip_hmac,ua,surface,consents)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (creator_id,version) DO NOTHING RETURNING accepted_at`,
    [creator.id, cur.version, cur.body_sha256, privacy.encrypt(name, 'agreement_acceptances.typed_name'), ip, String(ua).slice(0, 500), surface, given]);
    // Latest acceptance mirrored on the creator row so older code keeps working.
    if (r) await db.query('UPDATE creators SET agreement_accepted_at=$2,agreement_version=$3,agreement_ip_hmac=$4 WHERE id=$1', [creator.id, r.accepted_at, cur.version, ip]);
    if (r) await db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', ['agreement accepted', String(creator.id), `version ${cur.version} via ${surface}`]);
    return { version: cur.version, first: !!r };
  });
}

// ---- Admin: draft, publish ----
async function draft(db) {
  const saved = await first(db, 'SELECT body,updated_by,updated_at FROM agreement_drafts WHERE id=1');
  return saved ? { ...saved, saved: true } : { body: template(), updated_by: '', updated_at: null, saved: false };
}
async function saveDraft(db, body, by) {
  const text = String(body || '').replace(/\r\n/g, '\n').trim();
  if (text.length < 200 || text.length > 100000) fail(400, 'The agreement text is empty or too long.');
  if (/[–—]/.test(text)) fail(400, 'Use full stops or commas instead of dashes.');
  await db.query(`INSERT INTO agreement_drafts(id,body,updated_by) VALUES(1,$1,$2) ON CONFLICT (id) DO UPDATE SET body=$1,updated_by=$2,updated_at=now()`, [text, String(by).slice(0, 80)]);
  await db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', ['agreement draft saved', '', 'by ' + String(by).slice(0, 80)]);
}
async function publish(system, { by, summary, material, effectiveAt }) {
  const { pool } = system, note = String(summary || '').trim();
  if (note.length > 2000) fail(400, 'Keep the change summary under 2000 characters.');
  const result = await transaction(pool, async db => {
    await db.query('SELECT pg_advisory_xact_lock(724196319)');
    const s = await settingsOf(db), d = await draft(db), previous = await latest(db);
    const gaps = missingBusiness(s);
    if (gaps.length) fail(409, `Fill in ${gaps.join(', ')} in the business details before publishing.`);
    const f = fill(d.body, s);
    if (f.unfilled.length) fail(409, `Unknown placeholders in the text: ${f.unfilled.join(', ')}.`);
    if (previous && sha256(f.text) === previous.body_sha256) fail(409, 'The text is the same as the published version.');
    if (previous && !note) fail(400, 'Say what changed. Creators see this summary.');
    // The first version, or one marked material, must be accepted again. A material change takes effect after the notice period.
    const isMaterial = !previous || material === true || material === 'on';
    const days = Number(terms(s).notice_days);
    const effective = !previous ? new Date() : isMaterial ? (effectiveAt ? new Date(effectiveAt) : new Date(Date.now() + days * 86400000)) : new Date();
    if (isNaN(effective)) fail(400, 'That date is not valid.');
    if (previous && isMaterial && effective < new Date(Date.now() + days * 86400000 - 60000)) fail(400, `A material change needs at least ${days} days' notice.`);
    const day = new Date().toISOString().slice(0, 10);
    const same = await rows(db, "SELECT version FROM agreement_versions WHERE version=$1 OR version LIKE $1 || '.%'", [day]);
    if (same.length >= 99) fail(409, 'Too many versions published today.');
    const version = same.length ? `${day}.${same.length}` : day;
    await db.query(`INSERT INTO agreement_versions(version,body,body_sha256,change_summary,material,effective_at,published_by) VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [version, f.text, sha256(f.text), note, isMaterial, effective, String(by).slice(0, 80)]);
    await db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', ['agreement published', version, `material=${isMaterial} by ${String(by).slice(0, 60)}`]);
    return { version, material: isMaterial, effective, first: !previous };
  });
  // Every active creator hears about a new version. The very first one has nothing to re-accept: it tells the creators waiting on step 1 instead.
  // The version is already published: a mail failure is logged, never a 500. The messages are keyed once per creator, so running it again is safe.
  try {
    if (result.first) await require('./mail').agreementReady(system);
    else await require('./mail').agreementUpdated(system, result.version);
  } catch (e) { system.log?.(`mail: agreement ${result.version} emails not queued (${e.code || e.name})`); }
  return result;
}
const versions = db => rows(db, 'SELECT version,body_sha256,change_summary,material,effective_at,published_by,published_at FROM agreement_versions ORDER BY published_at DESC, version DESC');
const bySha = (db, version) => first(db, 'SELECT * FROM agreement_versions WHERE version=$1', [version]);
const acceptanceCount = async (db, version) => (await first(db, 'SELECT count(*)::int n FROM agreement_acceptances WHERE version=$1', [version])).n;

// ---- Text to HTML (the markdown subset the agreement uses: ## headings, - lists, paragraphs, **bold**) ----
const inline = t => escape(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
function toHtml(text) {
  const out = []; let list = false;
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (line.startsWith('- ')) { if (!list) out.push('<ul>'); list = true; out.push(`<li>${inline(line.slice(2))}</li>`); continue; }
    if (list) { out.push('</ul>'); list = false; }
    if (line.startsWith('# ')) out.push(`<h1>${inline(line.slice(2))}</h1>`);
    else if (line.startsWith('## ')) out.push(`<h2>${inline(line.slice(3))}</h2>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('\n');
}
// Splits the text into its title, the plain-English summary and the numbered clauses.
function parts(text) {
  const m = /^# (.+)\n+## In short\n([\s\S]*?)\n(?=## 1\.)/.exec(text.trim() + '\n');
  if (!m) return { title: 'Creator Agreement', summary: '', clauses: text };
  return { title: m[1].trim(), summary: m[2].trim(), clauses: text.slice(text.indexOf('## 1.')) };
}

module.exports = { minimum, sha256, CONSENTS, BUSINESS, template, terms, business, missingBusiness, fill, settingsOf, latest, required, standing, accept,
  draft, saveDraft, publish, versions, bySha, acceptanceCount, toHtml, parts, escape };
