// Attendance (R-35, R-36). Attendance never changes a lead's creator. A sign-up that cannot be placed waits in attr_unmatched.
const ledger = require('./ledger');
const one = async (db, sql, v) => (await db.query(sql, v)).rows[0] || null;

async function apply(ctx, signup, { outcome, at, key }) {
  const id = await ledger.append(ctx.db, { key, kind: outcome === 'attended' ? 'attendance.recorded' : 'attendance.no_show', mode: ctx.mode, at, actor: ctx.actor,
    contactId: signup.contact_id, signupId: signup.id, leadId: signup.lead_id, workshopId: signup.workshop_id, data: { session_key: signup.session_key, outcome } });
  // The latest import's value stands; a replay of the same key changes nothing.
  if (id) await ctx.db.query('UPDATE attr_signups SET outcome=$2,outcome_at=$3 WHERE id=$1', [signup.id, outcome, at]);
  return { signupId: signup.id, outcome, replay: !id };
}
// R-35: Zoom report outcome for one registrant. importRun separates a manual re-import from a replay.
async function fromZoom(ctx, { workshopId, contactId, outcome, at, importRun, key: given }) {
  const s = await one(ctx.db, 'SELECT * FROM attr_signups WHERE contact_id=$1 AND session_key=$2', [contactId, `w:${workshopId}`]);
  const key = given || `${ctx.prefix || ''}att:w:${workshopId}:${contactId}:${outcome}:${importRun}`;
  if (!s) return unmatched(ctx, { key, contactId, at, workshopId });
  return apply(ctx, s, { outcome, at, key });
}
// R-36: GHL hook, email only. The person's latest sign-up whose session has started by the time the hook arrived.
async function fromGhl(ctx, { contactId, at, key }) {
  const s = await one(ctx.db, `SELECT s.* FROM attr_signups s JOIN workshops w ON w.id=CASE WHEN s.session_key LIKE 'w:%' THEN substring(s.session_key FROM 3)::bigint END
    WHERE s.contact_id=$1 AND s.session_key LIKE 'w:%' AND COALESCE(w.started_at,w.starts_at)<=$2 ORDER BY COALESCE(w.started_at,w.starts_at) DESC,s.id DESC LIMIT 1`, [contactId, at]);
  if (!s) return unmatched(ctx, { key, contactId, at });
  return apply(ctx, s, { outcome: 'attended', at, key });
}
async function unmatched(ctx, { key, contactId, at, workshopId }) {
  // The ledger has no attendance kind without a sign-up, so the fact is kept as a no-session row the owner can place.
  const id = await ledger.append(ctx.db, { key, kind: 'attendance.recorded', mode: ctx.mode, at, actor: ctx.actor, reason: 'NO_SESSION', contactId, workshopId: workshopId || null, data: { unmatched: true } });
  if (id) await ctx.db.query("INSERT INTO attr_unmatched(kind,reason,ledger_id) VALUES('attendance','NO_SESSION',$1)", [id]);
  return { signupId: null, unmatched: true };
}
module.exports = { fromZoom, fromGhl };
