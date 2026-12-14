// Legacy mirror (phases C and D). Every legacy commission becomes an attr_actions row with match_type LEGACY and its exact
// legacy amounts and state. Past money is never rewritten: this reads commissions and writes only attr_* tables.
const ledger = require('./ledger');
const terms = require('./terms');
const { HOLD } = require('../../lib/rules');
const one = async (db, sql, v) => (await db.query(sql, v)).rows[0] || null;
const STATE = { pending: 'PENDING', reversed: 'REVERSED', paid: 'APPROVED' };
const REVIEW = { clear: 'none', held: 'held', approved: 'approved', voided: 'voided' };

// What the action row should hold for one legacy commission (sale) or clawback (adjustment).
function target(c, payment, tv) {
  if (c.status === 'clawback_owed') {
    const settled = c.settled_at ? new Date(c.settled_at) : null;
    return { kind: 'adjustment', state: settled ? 'APPROVED' : 'PENDING', review: 'none', hold_reasons: [], intended_amount_cents: Number(c.amount), current_amount_cents: Number(c.amount),
      locked_at: settled, cleared_at: settled, lock_at: new Date(c.ts) };
  }
  const paid = c.status === 'paid' ? new Date(c.paid_at || c.ts) : null;
  return { kind: 'sale', state: STATE[c.status], review: REVIEW[c.review_status] || 'none', hold_reasons: c.flags || [], intended_amount_cents: Number(c.amount),
    current_amount_cents: Number(c.amount) - Number(c.reversed_amount), locked_at: paid, cleared_at: paid,
    lock_at: c.payable_at ? new Date(c.payable_at) : new Date(+new Date(payment.ts) + HOLD) };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const kindOf = (t, changed) => t.kind === 'adjustment' ? (changed.state && t.cleared_at ? 'adjustment.settled' : 'adjustment.modified')
  : changed.state && t.state === 'REVERSED' ? 'action.reversed' : changed.state && t.cleared_at ? 'action.cleared' : changed.review ? 'action.reviewed' : 'action.modified';

// Bring the mirror of one payment's commissions up to date. Idempotent: a second call with nothing changed writes nothing.
// keyBase: 'backfill:commissions' in backfill, 'shadow:legacy:commission' in shadow (R-62).
async function mirrorPayment(ctx, paymentId) {
  const { db } = ctx;
  const payment = await one(db, 'SELECT * FROM payments WHERE id=$1', [paymentId]);
  if (!payment) return;
  const tv = await terms.live(db, payment.ts);
  const coms = (await db.query("SELECT * FROM commissions WHERE payment_id=$1 ORDER BY (status='clawback_owed'),id", [paymentId])).rows;
  let parent = await one(db, "SELECT * FROM attr_actions WHERE payment_id=$1 AND kind='sale' FOR UPDATE", [paymentId]);
  for (const c of coms) {
    const t = target(c, payment, tv);
    if (t.kind === 'adjustment' && !parent) continue; // a clawback always follows a paid sale; nothing to hang it on otherwise
    let row = await one(db, 'SELECT * FROM attr_actions WHERE commission_id=$1 FOR UPDATE', [c.id]);
    // Legacy deletes and re-inserts an open clawback; the one open adjustment per sale is reused rather than duplicated.
    if (!row && t.kind === 'adjustment') row = await one(db, "SELECT * FROM attr_actions WHERE parent_action_id=$1 AND kind='adjustment' AND cleared_at IS NULL FOR UPDATE", [parent.id]);
    if (!row) row = await create(ctx, c, payment, tv, t, parent);
    else await update(ctx, row, c, t);
    if (t.kind === 'sale') parent = await one(db, 'SELECT * FROM attr_actions WHERE id=$1', [row.id]);
  }
  // An open adjustment whose clawback legacy deleted (a dispute won) goes to zero.
  if (parent) for (const a of (await db.query(`SELECT * FROM attr_actions WHERE parent_action_id=$1 AND kind='adjustment' AND cleared_at IS NULL
    AND (commission_id IS NULL OR NOT EXISTS (SELECT 1 FROM commissions k WHERE k.id=attr_actions.commission_id)) FOR UPDATE`, [parent.id])).rows)
    if (Number(a.current_amount_cents) !== 0) await update(ctx, a, null, { ...rowTarget(a), current_amount_cents: 0 });
}
const rowTarget = a => ({ kind: a.kind, state: a.state, review: a.review, hold_reasons: a.hold_reasons, current_amount_cents: Number(a.current_amount_cents), locked_at: a.locked_at, cleared_at: a.cleared_at });

async function create(ctx, c, payment, tv, t, parent) {
  const key = ctx.mode === 'backfill' ? `backfill:commissions:${c.id}` : `shadow:legacy:commission:${c.id}`;
  const row = await one(ctx.db, `INSERT INTO attr_actions(kind,payment_id,parent_action_id,creator_id,contact_id,match_type,state,review,hold_reasons,terms_version,rate_bp,currency,
    base_net_cents,intended_amount_cents,current_amount_cents,event_at,lock_at,locked_at,cleared_at,commission_id)
    VALUES($1,$2,$3,$4,$5,'LEGACY',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
  [t.kind, payment.id, t.kind === 'adjustment' ? parent.id : null, c.creator_id, payment.contact_id, t.state, t.review, t.hold_reasons, tv.version, c.rate_bp,
    String(payment.currency).toLowerCase(), payment.net, t.intended_amount_cents, t.current_amount_cents, t.kind === 'sale' ? payment.ts : c.ts, t.lock_at, t.locked_at, t.cleared_at, c.id]);
  await ledger.append(ctx.db, { key, kind: t.kind === 'sale' ? 'action.created' : 'adjustment.opened', mode: ctx.mode, at: t.kind === 'sale' ? payment.ts : c.ts, actor: ctx.actor,
    reason: 'LEGACY_IMPORT', terms: tv.version, creatorId: c.creator_id, contactId: payment.contact_id, actionId: row.id, paymentId: payment.id,
    data: { commission_id: Number(c.id), state: t.state, current_amount_cents: t.current_amount_cents, intended_amount_cents: t.intended_amount_cents } });
  return row;
}
async function update(ctx, row, c, t) {
  const before = rowTarget(row), changed = {};
  for (const f of ['current_amount_cents', 'state', 'review', 'hold_reasons']) if (!same(before[f], t[f])) changed[f] = true;
  const relink = c && String(row.commission_id) !== String(c.id);
  if (!Object.keys(changed).length && !relink && same(before.cleared_at && +before.cleared_at, t.cleared_at && +t.cleared_at)) return;
  await ctx.db.query('UPDATE attr_actions SET current_amount_cents=$2,state=$3,review=$4,hold_reasons=$5,locked_at=$6,cleared_at=$7,commission_id=COALESCE($8,commission_id) WHERE id=$1',
    [row.id, t.current_amount_cents, t.state, t.review, t.hold_reasons, t.locked_at, t.cleared_at, c ? c.id : null]);
  if (!Object.keys(changed).length) return;
  // The change number keeps the key unique when a value goes back to an earlier one.
  const seq = Number((await one(ctx.db, 'SELECT count(DISTINCT ledger_id)::int n FROM attr_action_changes WHERE action_id=$1', [row.id])).n) + 1;
  const key = `${ctx.mode === 'backfill' ? 'backfill' : 'shadow'}:legacy:action:${row.id}:${seq}`;
  const lid = await ledger.append(ctx.db, { key, kind: kindOf(t, changed), mode: ctx.mode, at: ctx.now || new Date(), actor: ctx.actor, reason: 'LEGACY_IMPORT',
    creatorId: row.creator_id, contactId: row.contact_id, actionId: row.id, paymentId: row.payment_id, data: { fields: Object.keys(changed), current_amount_cents: t.current_amount_cents, state: t.state } });
  if (!lid) return;
  for (const f of Object.keys(changed)) await ctx.db.query('INSERT INTO attr_action_changes(action_id,field,old,new,reason_code,actor,ledger_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [row.id, f, JSON.stringify(before[f]), JSON.stringify(t[f]), 'LEGACY_IMPORT', ctx.actor, lid]);
}
module.exports = { mirrorPayment, target };
