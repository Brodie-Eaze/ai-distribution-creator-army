// Sends the system emails (affiliate spec section 4). Nothing sends directly: every email is composed here, then queued in the
// existing outbox (platform.outbox.queue) under an idempotency key, so a retry, a double click or two servers racing send it once.
// Creator and applicant emails carry no more than a first name and the links the person needs. No amounts are ever in a log line.
const platform = require('./platform');
const T = require('./mail-templates');
const agreement = require('./agreement');
const demo = require('./demo');
const { first, rows, fail, dropInvite } = require('./store');
const { transaction } = require('./db');
const { tokenHash } = require('./security');

const cv = () => require('./custom-values');
const originOf = system => new URL(system.env.PUBLIC_URL).origin;
const dateAU = d => new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Brisbane' }).format(new Date(d));

// The footer identity comes from settings. Nothing is invented: an unset field is simply left out of the footer.
async function context(system, db = system.pool) {
  const s = await agreement.settingsOf(db);
  return { settings: s, origin: originOf(system), business: { name: s.business_name || s.legal_entity_name || '', abn: s.business_abn || '', address: s.business_address || '' } };
}
// The computed next session values (Part A extends these). A missing value just drops the sentence that would use it.
async function workshopValues(db) {
  const out = {};
  try {
    const ctx = await cv().build(db, {});
    for (const k of ['next_session_date', 'next_session_time', 'next_session_timezone']) { const r = cv().render(`{{custom_values.${k}}}`, ctx); if (!r.missing.length && r.out) out[k] = r.out; }
  } catch { /* no workshop type yet: no workshop sentence */ }
  return out;
}
async function applicant(system, db, id) {
  const a = await first(db, 'SELECT payload_enc FROM applications WHERE id=$1', [id]);
  return a ? JSON.parse(system.privacy.decrypt(a.payload_enc, 'applications.payload_enc')) : null;
}
async function creatorInfo(system, db, creatorId) {
  const c = await first(db, 'SELECT id,code,application_id,display_name FROM creators WHERE id=$1', [creatorId]);
  if (!c) fail(404);
  const a = await applicant(system, db, c.application_id);
  const L = require('./links');
  return { id: c.id, code: await L.publicSlug(db, c), link: await L.mainUrl(db, system.env, c), email: a.email, first_name: a.first_name };
}
const linkOf = (origin, code) => `${origin}/c/${code}`;
const baseVars = (ctx, c) => ({ first_name: c.first_name, link: c.link || linkOf(ctx.origin, c.code), code: c.code, app_url: `${ctx.origin}/get-app`, start_url: `${ctx.origin}/hub/start`, dashboard_url: `${ctx.origin}/hub`,
  content_url: `${ctx.origin}/hub/content`, results_url: `${ctx.origin}/hub/results`, earnings_url: `${ctx.origin}/hub/payouts`, payout_url: `${ctx.origin}/hub/start?step=payout`, agreement_url: `${ctx.origin}/hub/agreement`, admin_url: `${ctx.origin}/admin` });

// A new one-use link kills the older one, so an older email still waiting to send would carry a dead link.
const dropOld = (system, key, id) => system.pool.query("UPDATE messages SET status='cancelled',locked_at=NULL WHERE status='queued' AND creator_id=$1 AND idempotency_key LIKE $2", [id, `${key}:${id}:%`]);
// Compose and queue one email. Returns the outbox id, or null when this idempotency key was already used (so it was already sent or queued).
async function enqueue(system, db, { key, audience, to, creatorId = null, vars, idem, sendAfter = null, staleAt = null }) {
  const ctx = await context(system, db), out = T.compose(key, vars, { business: ctx.business, origin: ctx.origin });
  const id = await platform.outbox.queue(db, system, { channel: 'email', audience, creatorId, to, subject: out.subject, body: out.text, html: out.html,
    marketing: !out.locked && audience !== 'owner', idempotencyKey: idem, source: out.source, sendAfter, staleAt });
  system.log?.(`mail: template=${key} audience=${audience} ${id ? 'queued id=' + id : 'duplicate skipped'}`);
  return id;
}
// For other parts of the system (commissions, payouts, link pauses, workshop changes): one call, one email, safe to retry.
async function sendCreator(system, db, creatorId, key, extra, idem, staleAt = null) {
  const c = await creatorInfo(system, db, creatorId), ctx = await context(system, db);
  return enqueue(system, db, { key, audience: 'creator', to: c.email, creatorId: c.id, vars: { ...baseVars(ctx, c), cv: await workshopValues(db), ...extra }, idem, staleAt });
}

async function applied(system, applicationId, data) {
  const s = await agreement.settingsOf(system.pool);
  return enqueue(system, system.pool, { key: 'creator.applied', audience: 'applicant', to: data.email, vars: { first_name: data.first_name, review_days: s.review_days || '' }, idem: `creator.applied:app:${applicationId}` });
}
async function approved(system, result) {
  const { creator, data, onboarding } = result, ctx = await context(system);
  const L = require('./links'), vars = { ...baseVars(ctx, { first_name: data.first_name, code: await L.publicSlug(system.pool, creator), link: await L.mainUrl(system.pool, system.env, creator) }), onboarding_url: `${ctx.origin}/start/${onboarding}` };
  await dropOld(system, 'creator.approved', creator.id);
  // A fresh onboarding link (a reissue) is a new email; the same link is never emailed twice.
  return enqueue(system, system.pool, { key: 'creator.approved', audience: 'creator', to: data.email, creatorId: creator.id, vars, idem: `creator.approved:${creator.id}:${tokenHash(onboarding).slice(0, 12)}`, staleAt: creator.onboarding_expires_at || null });
}
// The self-serve sign-in link (/login/link). A set-up creator lands on the hub; one still setting up lands on setup.
async function signin(system, result) {
  const { creator, data, signin } = result, ctx = await context(system);
  await dropOld(system, 'creator.signin', creator.id);
  return enqueue(system, system.pool, { key: 'creator.signin', audience: 'creator', to: data.email, creatorId: creator.id,
    vars: { first_name: data.first_name, signin_url: `${ctx.origin}/start/${signin}?next=hub` }, idem: `creator.signin:${creator.id}:${tokenHash(signin).slice(0, 12)}`, staleAt: creator.signin_expires_at });
}
async function declined(system, applicationId, reason = '') {
  const data = await applicant(system, system.pool, applicationId);
  if (!data) return null;
  return enqueue(system, system.pool, { key: 'creator.declined', audience: 'applicant', to: data.email, vars: { first_name: data.first_name, decline_reason: reason }, idem: `creator.declined:app:${applicationId}` });
}
// The team emails an applicant the interview booking link. `sends` is how many had gone out when their page was drawn, so a double click,
// or two people pressing Send, is one email. The stage moves in the same transaction that queues the email, then it is sent straight away.
async function interview(system, id, b) {
  const sender = await inviteSender(system);
  if (!sender) fail(409, 'Email is not connected, so nothing was sent.');
  const messageId = await transaction(system.pool, async db => {
    const a = await first(db, 'SELECT status,interview_status,interview_sends,payload_enc FROM applications WHERE id=$1 FOR UPDATE', [id]);
    if (!a) fail(404);
    if (a.status !== 'pending') fail(409, 'This application is already decided, so nothing was sent.');
    if (String(b.sends) !== String(a.interview_sends)) return null;
    if (['booked', 'done'].includes(a.interview_status)) fail(409, 'This interview is already booked, so nothing was sent.');
    const url = (await first(db, "SELECT value FROM platform_settings WHERE key='interview_url'"))?.value;
    if (!url) fail(400, 'Add the interview booking link first.');
    const data = JSON.parse(system.privacy.decrypt(a.payload_enc, 'applications.payload_enc'));
    await dropInvite(db, id);
    const mid = await enqueue(system, db, { key: 'creator.interview', audience: 'applicant', to: data.email, vars: { first_name: data.first_name, interview_url: url }, idem: `creator.interview:app:${id}:${a.interview_sends + 1}` });
    await db.query("UPDATE applications SET interview_status='link_sent',interview_sends=interview_sends+1,interview_message_id=$2,interview_updated_at=now() WHERE id=$1", [id, mid]);
    return mid;
  });
  if (!messageId) return 'That invitation was already sent, so it was not sent again.';
  // Only this message goes now. If that fails here it stays queued, and the minute pass sends it.
  await platform.outbox.drain(system, { email: sender }, new Date(), messageId).catch(() => system.log?.('mail: interview email left for the next pass'));
  const m = await first(system.pool, 'SELECT status,last_error,provider_status FROM messages WHERE id=$1', [messageId]);
  return m.status === 'sent' ? 'Interview invitation sent. Next: mark it booked once they pick a time.' : m.provider_status === 'unsure' ? 'The email provider did not answer, so they may already have the invitation. It is tried again on its own and could arrive twice.' : ['queued', 'sending'].includes(m.status) ? 'The invitation has not gone out yet. It is tried again on its own.' : `The invitation did not send. ${m.last_error || 'The request failed'}.`;
}
// The connected email sender, or null when nothing would really go out (no provider, or the demo).
const inviteSender = async system => demo.on(system.env) ? null : (await senders(system)).email || null;

async function onboarded(system, db, creatorId) {
  const c = await creatorInfo(system, db, creatorId), ctx = await context(system, db);
  // Setup is done, so a welcome or a reminder still waiting to send would be wrong.
  await db.query("UPDATE messages SET status='cancelled',locked_at=NULL WHERE status='queued' AND creator_id=$1 AND (idempotency_key LIKE 'onb:'||$1||':_' OR idempotency_key LIKE 'creator.approved:'||$1||':%')", [c.id]);
  return enqueue(system, db, { key: 'creator.onboarded', audience: 'creator', to: c.email, creatorId: c.id, vars: { ...baseVars(ctx, c), cv: await workshopValues(db) }, idem: `onb:${c.id}:done` });
}
async function agreementUpdated(system, version) {
  const v = await agreement.bySha(system.pool, version);
  const ids = await rows(system.pool, "SELECT id FROM creators WHERE status='active' ORDER BY id");
  let n = 0;
  for (const { id } of ids) {
    const extra = { change_summary: v.change_summary, material: v.material, effective_date: dateAU(v.effective_at) };
    if (await sendCreator(system, system.pool, id, 'creator.agreement_updated', extra, `creator.agreement_updated:${version}:${id}`)) n++;
  }
  system.log?.(`mail: agreement ${version} announced to ${n} creators`);
  return n;
}
// The first published version: creators still waiting on step 1 were told they would hear the moment it is ready. One email each, ever.
async function agreementReady(system) {
  const ids = await rows(system.pool, "SELECT id FROM creators c WHERE status='active' AND NOT EXISTS(SELECT 1 FROM agreement_acceptances a WHERE a.creator_id=c.id) ORDER BY id");
  let n = 0;
  for (const { id } of ids) if (await sendCreator(system, system.pool, id, 'creator.agreement_ready', {}, `creator.agreement_ready:${id}`)) n++;
  system.log?.(`mail: agreement ready sent to ${n} creators`);
  return n;
}
async function ownerAlert(system, key, extra, idem, db = system.pool) {
  const ctx = await context(system, db), to = ctx.settings.owner_notify_email;
  if (!to) { system.log?.(`mail: owner alert ${key} not sent, no owner email set`); return null; }
  return enqueue(system, db, { key, audience: 'owner', to, vars: { ...baseVars(ctx, { first_name: '', code: '' }), ...extra }, idem });
}

// ---- Reminders (spec 3.3): 48 hours, 5 days and 10 days after approval, only for open required steps, never after the steps are done ----
const REMINDERS = [[1, 48, ['agreement', 'rules']], [2, 120, ['agreement', 'rules', 'links']], [3, 240, ['agreement', 'rules', 'links']]];
async function reminders(system, now = new Date()) {
  const onboarding = require('./onboarding'), sent = [];
  // Nothing goes out until the owner publishes an agreement: that is the launch switch, so creators are never nudged toward a step they cannot finish.
  if (!await require('./agreement').latest(system.pool)) return sent;
  // Only creators approved in the last 14 days: people approved before this flow existed never get a backlog of reminders.
  const due = await onboarding.board(system.pool, `c.status='active' AND c.onboarding_completed_at IS NULL AND c.created_at <= now() - interval '48 hours' AND c.created_at > now() - interval '14 days'`);
  for (const c of due) {
    const age = (now - new Date(c.created_at)) / 3600000;
    // Only the latest reminder that is due: a creator found after a long gap gets one email, not three.
    const [n, , watch] = [...REMINDERS].reverse().find(r => age >= r[1]);
    if (!watch.some(k => c.open_keys.includes(k))) continue;
    // Two days, shorter than the gap to the next reminder: while email is off they expire one by one, so connecting it never sends a pile.
    const id = await sendCreator(system, system.pool, c.id, `creator.onboarding_${n}`, { open_steps: c.required_open.map(k => onboarding.LABEL[k]) }, `onb:${c.id}:${n}`, new Date(+now + 48 * 3600000));
    if (!id) continue;
    sent.push([c.id, n]);
    await platform.jobs.enqueue(system.pool, { kind: 'push_creator', key: `onbp:${c.id}:${n}`, runAt: new Date(), data: { creator_id: Number(c.id), type: 'onboarding.reminder', ref: `onb:${c.id}:${n}` } });
    if (n === 3) await ownerAlert(system, 'owner.creator_stuck', { name: (await creatorInfo(system, system.pool, c.id)).first_name, open_steps: c.required_open.map(k => onboarding.LABEL[k]), admin_url: `${originOf(system)}/admin/creators/${c.id}` }, `stuck:${c.id}`);
  }
  // First payable commission and no payout details: one email, once (the template points to the payout step).
  const noPayout = await rows(system.pool, `SELECT c.id,sum(m.amount-m.reversed_amount)::bigint AS cents FROM commissions m JOIN creators c ON c.id=m.creator_id
    WHERE c.status='active' AND c.payout_details_enc IS NULL AND m.status='pending' AND m.payable_at <= now() GROUP BY c.id HAVING sum(m.amount-m.reversed_amount) > 0`);
  for (const r of noPayout) if (await sendCreator(system, system.pool, r.id, 'creator.commission_payable', { amount_cents: Number(r.cents), has_payout_details: false }, `onb:${r.id}:payout`)) sent.push([r.id, 'payout']);
  return sent;
}
// The scheduler calls this every minute: finish any creator whose steps are done (some steps are saved by older code that does not refresh), then reminders.
async function tick(system) {
  const onboarding = require('./onboarding');
  for (const c of await onboarding.board(system.pool, "c.status='active' AND c.onboarding_completed_at IS NULL")) if (c.complete) await onboarding.refresh(system, c.id);
  await reminders(system);
}

// ---- Owner preview and test send ----
const senders = async system => system.mailSenders || { email: await require('../engine/messaging/adapters').realEmail(system) || undefined };
// Sends one template, filled with sample values, to the signed in owner's own address and nowhere else. Does nothing in DEMO_MODE.
async function sendTest(system, ownerEmail, key) {
  if (!T.BY_KEY[key]) fail(404);
  if (demo.on(system.env)) return { status: 'demo', message: 'Test sends are switched off in the demo.' };
  if (!ownerEmail) fail(400, 'Your account has no email address to send the test to. Set the owner notify email in Settings.');
  const ctx = await context(system), t = T.BY_KEY[key], out = T.compose(key, T.sample(ctx.origin), { business: ctx.business, origin: ctx.origin });
  // One test per template per minute per address: a double click is one email.
  const idem = `test:${key}:${system.privacy.email(ownerEmail).slice(0, 12)}:${Math.floor(Date.now() / 60000)}`;
  const id = await platform.outbox.queue(system.pool, system, { channel: 'email', audience: 'owner', to: ownerEmail, subject: `[Test] ${out.subject}`, body: out.text, html: out.html, marketing: false, idempotencyKey: idem, source: 'owner' });
  await system.pool.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', ['email test sent', key, id ? 'to the signed in owner' : 'duplicate within a minute']);
  const sender = await senders(system);
  // Only this message is sent now, so a test never flushes anyone else's queued email early.
  if (id) await platform.outbox.drain(system, sender, new Date(), id);
  const row = id ? await first(system.pool, 'SELECT status,last_error FROM messages WHERE id=$1', [id]) : null;
  return { status: !id ? 'duplicate' : row.status, message: !id ? 'A test of this email was just sent.' : row.status === 'sent' ? `Sent to ${ownerEmail}.` : row.status === 'queued' ? 'Queued. The email connector is not set up yet, so it has not gone out.' : `Not sent: ${row.last_error || row.status}.`, name: t.name };
}
// The recent send log, by template: the first part of every idempotency key is the template key.
const history = (db, limit = 30) => rows(db, `SELECT id,split_part(idempotency_key,':',1) AS template,audience,channel,CASE WHEN provider_status IN ('logged','unsure','bounced') THEN provider_status ELSE status END AS status,created_at,sent_at,last_error FROM messages
  WHERE source IN ('notification','owner','workshop') ORDER BY id DESC LIMIT $1`, [limit]);

module.exports = { context, enqueue, sendCreator, applied, approved, signin, declined, interview, inviteSender, onboarded, agreementUpdated, agreementReady, ownerAlert, reminders, tick, sendTest, history, senders, workshopValues, REMINDERS };
