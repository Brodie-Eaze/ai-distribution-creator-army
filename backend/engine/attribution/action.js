// Action arithmetic (R-50, R-51, R-54). Pure functions over a payment and a lead, so shadow can compute the engine's
// would-be action in memory without storing it, and phase F can store the same result.
const { commission, refundReversal } = require('../../lib/rules');
const DAY = 86400000;
const reversalInput = p => Math.min(Number(p.gross), Number(p.refunded_amount) + Number(p.disputed_amount || 0));

// Rate in force at the sale: the creator's override, else the terms (R-50).
async function rateAt(db, creatorId, at, terms) {
  const r = (await db.query('SELECT rate_bp FROM creator_rate_changes WHERE creator_id=$1 AND changed_at<=$2 ORDER BY changed_at DESC,id DESC LIMIT 1', [creatorId, at])).rows[0];
  return r?.rate_bp ?? terms.commission_bp;
}
// R-54: refunds and disputes change the current amount in place; a full reversal reverses the action.
function amounts(payment, rateBp) {
  const intended = commission(Number(payment.net), rateBp), taken = reversalInput(payment);
  const current = intended - refundReversal(intended, Number(payment.gross), taken);
  return { intended, current, fullyReversed: Number(payment.gross) > 0 && taken === Number(payment.gross) };
}
// R-52 evaluated at `now`: the state a sale action would be in if the lock job had run.
function stateAt({ fullyReversed, voided, holds, approved, lockAt, feePending, seat }, now) {
  if (fullyReversed || voided) return 'REVERSED';
  return +lockAt <= +now && (!holds.length || approved) && !feePending && seat ? 'APPROVED' : 'PENDING';
}
const lockAt = (eventAt, terms) => new Date(+new Date(eventAt) + Number(terms.hold_days) * DAY);
module.exports = { rateAt, amounts, stateAt, lockAt, reversalInput };
