// Creator onboarding (affiliate spec section 3). Eight steps, each ticking itself from a real record, so the portal, the app and the
// console always agree. Steps 1 to 4 are required: when all four are done the creator is "onboarded" (once), which fires the
// creator.onboarded event and the "You're all set" email. Nothing here is stored as progress: it is worked out from the records each time.
const { transaction } = require('./db');
const { first, rows, fail } = require('./store');
const platform = require('./platform');
const { quizRule } = require('./hub');

// [key, step number, title, one line of why, required]. The order is the order shown, required steps first (spec 3.2), and the numbers follow it.
const STEPS = [
  ['agreement', 1, 'Accept the creator agreement', 'Read it, type your name and tick each box. Your links switch on once it is accepted.', true],
  ['rules', 2, 'Pass the rules check', `Quick scenarios about what you can post. ${quizRule()}`, true],
  ['links', 3, 'Copy your link', 'Copy your default link, or make one for each platform.', true],
  ['payout', 4, 'Payout and tax details', 'We need these before your first payout. They never block your links.', true],
  ['password', 5, 'Set a password', 'Sign in with your email instead of a private link. Recommended.', false],
  ['profile', 6, 'Your profile', 'A photo, your display name and your niche. They show on the leaderboard.', false],
  ['social', 7, 'Connect a social account', 'So we can show view counts for your posts.', false],
  ['app', 8, 'Get the app', 'Install the app, sign in and switch on notifications.', false]
];
const REQUIRED = STEPS.filter(s => s[4]).map(s => s[0]);
const LABEL = Object.fromEntries(STEPS.map(s => [s[0], s[2]]));
// Short names for the console ("Stuck: agreement") and the reminder emails.
const SHORT = { agreement: 'agreement', rules: 'rules check', links: 'link', payout: 'payout details', password: 'password', profile: 'profile', social: 'social account', app: 'app' };

// One query for every creator in `where`, so the console list costs the same as one profile.
// created_by on creator_links arrives with the links work, so it is read through to_jsonb and a link the system or the team made never counts as "made by the creator".
const FLAGS = `WITH req AS (SELECT published_at FROM agreement_versions WHERE material AND effective_at <= now() ORDER BY published_at DESC, version DESC LIMIT 1)
SELECT c.id,c.created_at,c.status,c.quiz_passed_at,c.photo_url,c.niche,c.bio,c.checklist,c.onboarding_completed_at,c.tax_details_at,c.tax_residency,c.abn_last3,c.gst_registered,
  c.password_hash IS NOT NULL AS has_password, c.payout_details_enc IS NOT NULL AS has_payout,
  EXISTS(SELECT 1 FROM agreement_versions) AS agreement_published,
  COALESCE((SELECT value FROM platform_settings WHERE key='links_require_onboarding'),'off')='on' AS links_gated,
  EXISTS(SELECT 1 FROM agreement_acceptances a JOIN agreement_versions v ON v.version=a.version, req WHERE a.creator_id=c.id AND v.published_at >= req.published_at) AS agreement_ok,
  EXISTS(SELECT 1 FROM content_accounts a WHERE a.creator_id=c.id AND a.removed_at IS NULL) AS has_social,
  EXISTS(SELECT 1 FROM creator_links l WHERE l.creator_id=c.id AND l.archived_at IS NULL AND COALESCE(to_jsonb(l)->>'created_by','creator') = 'creator') AS made_link,
  EXISTS(SELECT 1 FROM mobile_devices d JOIN mobile_sessions s ON s.id=d.session_id WHERE s.creator_id=c.id) AS has_device,
  EXISTS(SELECT 1 FROM mobile_identities i WHERE i.creator_id=c.id) AS has_identity,
  EXISTS(SELECT 1 FROM messages m WHERE m.idempotency_key='onb:'||c.id||':3' AND m.status IN ('queued','sending','sent')) AS reminder3_sent
FROM creators c`;

// Pure: the steps for one flags row. A required step that depends on another is locked until that one is done, but only when the owner
// switched "credit only onboarded creators" on: otherwise links work from day one and nothing is locked. Step 1 cannot be done before an
// agreement is published, so it is "unavailable" (not "required") and is never offered as the next step.
const BADGE = { done: 'Done', unavailable: 'Not available yet', locked: 'Locked', required: 'Required', recommended: '' };
function evaluate(r) {
  const gated = !!r.links_gated, published = r.agreement_published !== false;
  const done = {
    agreement: !!r.agreement_ok, rules: !!r.quiz_passed_at,
    links: (!gated || (!!r.agreement_ok && !!r.quiz_passed_at)) && (r.checklist?.link_copied === true || !!r.made_link),
    payout: !!r.has_payout && !!r.tax_details_at,
    password: !!r.has_password || !!r.has_identity, profile: !!r.photo_url && !!r.niche, social: !!r.has_social, app: !!r.has_device
  };
  const locked = { links: gated && (!done.agreement || !done.rules) ? 'Finish steps 1 and 2 to switch on your links.' : '' };
  const items = STEPS.map(([key, n, title, why, required]) => {
    const available = key !== 'agreement' || published || done.agreement, lock = locked[key] || '';
    const status = done[key] ? 'done' : !available ? 'unavailable' : lock ? 'locked' : required ? 'required' : 'recommended';
    return { key, n, title, why, required, done: done[key], available, locked: lock, status, badge: BADGE[status] };
  });
  const open = items.filter(i => !i.done);
  const requiredOpen = open.filter(i => i.required).map(i => i.key);
  return { items, done_count: items.length - open.length, total: items.length, required_open: requiredOpen, open_keys: open.map(i => i.key),
    actionable_required: open.filter(i => i.required && i.available).map(i => i.key),
    next: open.find(i => !i.locked && i.available) || null, complete: requiredOpen.length === 0 };
}
// What the console shows in the Onboarding column.
function label(r, e = evaluate(r)) {
  if (r.onboarding_completed_at || e.complete) return 'Done';
  const gate = ['agreement', 'rules', 'links'].find(k => e.actionable_required.includes(k));
  return r.reminder3_sent && gate ? `Stuck: ${SHORT[gate]}` : `${e.done_count} of ${e.total}`;
}

// The one thing the strip above Home asks for, or null. Money waiting with no payout details comes first. Otherwise the next step the creator
// can act on: never an agreement that is not published yet, never a step still locked. Earnings (home=false) only ever shows the payout line.
function nudge(s, hasCommission, home = true) {
  if (hasCommission && !s.items.find(i => i.key === 'payout').done) return { key: 'payout', text: 'You have a commission. Add your payout and tax details so we can pay you.', cta: 'Add details' };
  return home && !s.complete && s.next ? { key: s.next.key, text: 'Next: ' + s.next.title, cta: 'Continue' } : null;
}

async function state(system, creatorId, db = system.pool) {
  const r = await first(db, `${FLAGS} WHERE c.id=$1`, [creatorId]);
  if (!r) fail(404);
  return { row: r, ...evaluate(r), label: label(r) };
}
// The creator's main link, or null while it is still locked. Every screen and caption a creator can open asks here, so the owner's
// "credit only onboarded creators" switch holds everywhere at once.
async function mainLink(system, c) {
  const open = !(await state(system, c.id)).items.some(i => i.key === 'links' && i.locked), L = require('./links');
  return open ? L.mainUrl(system.pool, system.env, c) : null;
}
async function board(db, where = "c.status='active'") {
  return (await rows(db, `${FLAGS} WHERE ${where}`)).map(r => ({ id: String(r.id), ...evaluate(r), label: label(r), reminder3_sent: r.reminder3_sent, created_at: r.created_at, onboarding_completed_at: r.onboarding_completed_at }));
}

// Marks the creator onboarded the first time the four required steps are done. Safe to call at any time and from any number of
// places (page views, the app, the scheduler): the UPDATE only matches once, so the event and the email go out once.
async function refresh(system, creatorId) {
  const s = await state(system, creatorId);
  if (!s.complete || s.row.onboarding_completed_at) {
    if (s.row.onboarding_completed_at === null) await cancelStale(system, creatorId, s);
    return s;
  }
  const first_time = await transaction(system.pool, async db => {
    const r = await first(db, 'UPDATE creators SET onboarding_completed_at=now(),onboarding_token_hash=NULL,onboarding_expires_at=NULL WHERE id=$1 AND onboarding_completed_at IS NULL AND status=\'active\' RETURNING id', [creatorId]);
    if (!r) return false;
    await platform.events.emit(db, { type: 'creator.onboarded', dedupeKey: `onboarded:${creatorId}`, creatorId, data: {} });
    await db.query("UPDATE messages SET status='cancelled',locked_at=NULL WHERE creator_id=$1 AND status='queued' AND idempotency_key LIKE 'onb:%' AND idempotency_key <> 'onb:' || $1 || ':done'", [creatorId]);
    await db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', ['creator onboarded', String(creatorId), 'steps 1 to 4 done']);
    await require('./mail').onboarded(system, db, creatorId);
    return true;
  });
  if (first_time) system.log?.(`onboarding: complete creator=${creatorId}`);
  return { ...(await state(system, creatorId)) };
}
// A queued reminder whose condition no longer holds is cancelled, so a creator who finishes before the send time is not nagged.
async function cancelStale(system, creatorId, s) {
  const open = k => s.open_keys.includes(k);
  const stale = [!(open('agreement') || open('rules')) ? 1 : null, !(open('agreement') || open('rules') || open('links')) ? 2 : null, !(open('agreement') || open('rules') || open('links')) ? 3 : null].filter(Boolean);
  if (stale.length) await system.pool.query("UPDATE messages SET status='cancelled',locked_at=NULL WHERE creator_id=$1 AND status='queued' AND idempotency_key = ANY($2)", [creatorId, stale.map(n => `onb:${creatorId}:${n}`)]);
}

async function copiedLink(system, creator) {
  await system.pool.query("UPDATE creators SET checklist = checklist || '{\"link_copied\": true}'::jsonb WHERE id=$1", [creator.id]);
  return refresh(system, creator.id);
}

// ABN check digit (ATO): subtract 1 from the first digit, weight the 11 digits, the sum must divide by 89.
const WEIGHTS = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
function validAbn(value) {
  const d = String(value || '').replace(/\s/g, '');
  if (!/^\d{11}$/.test(d)) return false;
  const digits = [...d].map(Number); digits[0] -= 1;
  return digits.reduce((sum, n, i) => sum + n * WEIGHTS[i], 0) % 89 === 0;
}
// Tax details. ABN is encrypted (context creators.abn:<id>); the console only ever sees the last 3 digits.
async function saveTax(system, creator, b) {
  const residency = b.tax_residency;
  if (!['AU', 'other'].includes(residency)) fail(400, 'Say whether you are an Australian resident for tax.');
  let abn = null, gst = null;
  if (residency === 'AU') {
    const raw = String(b.abn || '').replace(/\s/g, '');
    if (raw) {
      if (!validAbn(raw)) fail(400, 'That ABN does not pass the check digit test. Check the 11 digits.');
      abn = raw;
      if (!['yes', 'no'].includes(b.gst_registered)) fail(400, 'Say whether you are registered for GST.');
      gst = b.gst_registered === 'yes';
    } else if (b.no_abn !== 'on') fail(400, 'Enter your ABN, or tick the box to say you do not have one.');
  }
  await transaction(system.pool, async db => {
    await db.query(`UPDATE creators SET tax_residency=$2,abn_enc=$3,abn_last3=$4,gst_registered=$5,tax_details_at=now() WHERE id=$1`,
      [creator.id, residency, abn ? system.privacy.encrypt(abn, `creators.abn:${creator.id}`) : null, abn ? abn.slice(-3) : null, gst]);
    await db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', ['tax details saved', String(creator.id), `residency ${residency}, abn ${abn ? 'given' : 'none'}`]);
  });
  return refresh(system, creator.id);
}

async function saveProfile(system, creator, b, photoUrl = null) {
  const name = String(b.display_name ?? '').trim(), niche = String(b.niche ?? '').trim(), bio = String(b.bio ?? '').trim();
  if (!name || name.length > 60 || /[\u0000-\u001f\u007f]/.test(name)) fail(400, 'Enter a display name with 1 to 60 characters.');
  if (!niche || niche.length > 60) fail(400, 'Say what you post about, in 60 characters or fewer.');
  if (bio.length > 280) fail(400, 'Keep your bio to 280 characters.');
  await system.pool.query(`UPDATE creators SET display_name=$2,niche=$3,bio=$4,photo_url=COALESCE($5,photo_url) WHERE id=$1`,
    [creator.id, system.privacy.encrypt(name, 'creators.display_name'), niche, bio, photoUrl]);
  return refresh(system, creator.id);
}

// Creators approved more than 10 days ago with step 1 or 2 open, and creators with a commission past its hold and no payout details.
async function needsAttention(db) {
  const list = await board(db), now = Date.now();
  const stuck = list.filter(c => !c.onboarding_completed_at && now - new Date(c.created_at) > 10 * 86400000 && (c.actionable_required.includes('agreement') || c.actionable_required.includes('rules')));
  const noPayout = await rows(db, `SELECT DISTINCT c.id::text AS id FROM commissions m JOIN creators c ON c.id=m.creator_id WHERE c.status='active' AND c.payout_details_enc IS NULL
    AND m.status='pending' AND m.payable_at <= now()`);
  return { stuck, no_payout: noPayout.map(r => r.id) };
}

module.exports = { mainLink, BADGE, nudge, STEPS, REQUIRED, LABEL, SHORT, evaluate, label, state, board, refresh, copiedLink, saveTax, saveProfile, validAbn, needsAttention };
