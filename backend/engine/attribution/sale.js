// Sales (R-40 to R-44). A match selects a person; the creator always comes from the lead live at the sale.
// STRIPE_REF and CUSTOMER are inert until phase G (no Checkout Session we create carries a reference yet), so EMAIL is the only live key.
const ledger = require('./ledger');
const terms = require('./terms');
const action = require('./action');
const one = async (db, sql, v) => (await db.query(sql, v)).rows[0] || null;

// The person behind a payment: its contact, else the contact with the same email HMAC.
async function person(db, payment) {
  if (payment.contact_id) return String(payment.contact_id);
  if (!payment.email_hmac) return null;
  return (await one(db, 'SELECT id FROM contacts WHERE email_hmac=$1 ORDER BY id LIMIT 1', [payment.email_hmac]))?.id || null;
}
// R-31, R-41: the lead live at the sale is the latest one credited at or before it (a supersede always makes a newer one).
async function leadAt(db, contactId, at) {
  const lead = await one(db, "SELECT * FROM attr_leads WHERE contact_id=$1 AND credited_at<=$2 AND state NOT IN ('rejected','void') ORDER BY credited_at DESC,id DESC LIMIT 1", [contactId, at]);
  if (!lead) return { lead: null, reason: 'NO_LEAD' };
  return +new Date(at) <= +lead.expires_at ? { lead, reason: null } : { lead: null, reason: 'OUTSIDE_WINDOW' };
}
// R-51: holds from the lead, the sale's own checks, and fraud rules in hold mode (already folded into the lead's flags).
async function holdsFor(db, payment, creatorId, lead) {
  const holds = new Set(lead?.hold_reasons || []);
  const set = Object.fromEntries((await db.query('SELECT rule,mode FROM attr_fraud_rules')).rows.map(r => [r.rule, r.mode]));
  for (const f of lead?.flags || []) if (set[f] === 'hold') holds.add(f);
  const c = await one(db, 'SELECT status,paused_at,email_hmac FROM creators WHERE id=$1', [creatorId]);
  if (c.paused_at) holds.add('creator_paused');
  if (c.status !== 'active') holds.add('creator_inactive');
  if (payment.email_hmac && c.email_hmac === payment.email_hmac) holds.add('self_referral');
  return [...holds];
}
// The engine's would-be action for one payment, never stored (section 21). An owner hand credit is a MANUAL match with the same holds (R-51).
// review carries the owner's own decision on the legacy commission, which is a fact, not a rule the engine re-decides.
async function wouldBe(db, payment, { now = new Date(), review = null } = {}) {
  if (payment.status !== 'seat') return { action: null, reason: 'NOT_SEAT' };
  const tv = await terms.live(db, payment.ts);
  const manual = await one(db, 'SELECT creator_id FROM payment_credits WHERE payment_id=$1 ORDER BY id LIMIT 1', [payment.id]);
  let lead = null, creatorId, matchType;
  if (manual) { creatorId = manual.creator_id; matchType = 'MANUAL'; }
  else {
    const contactId = await person(db, payment);
    if (!contactId) return { action: null, reason: 'NO_LEAD' };
    const m = await leadAt(db, contactId, payment.ts);
    if (!m.lead) return { action: null, reason: m.reason };
    lead = m.lead; creatorId = lead.creator_id; matchType = 'EMAIL';
  }
  const rateBp = await action.rateAt(db, creatorId, payment.ts, tv), amt = action.amounts(payment, rateBp), holds = await holdsFor(db, payment, creatorId, lead);
  const lockAt = action.lockAt(payment.ts, tv), voided = review === 'voided';
  const state = action.stateAt({ ...amt, voided, holds, approved: review === 'approved', lockAt, feePending: payment.fee_pending, seat: true }, now);
  return { action: { creator_id: String(creatorId), lead_id: lead ? String(lead.id) : null, match_type: matchType, rate_bp: rateBp, intended_amount_cents: amt.intended,
    current_amount_cents: voided ? 0 : amt.current, state, lock_at: lockAt.toISOString(), hold_reasons: holds, terms_version: tv.version }, reason: null };
}
// Ledger facts for one payment: sale.received, then sale.matched or sale.unmatched (with its attr_unmatched row).
async function record(ctx, payment, keyBase) {
  const base = { mode: ctx.mode, actor: ctx.actor, at: payment.ts, paymentId: payment.id };
  await ledger.append(ctx.db, { ...base, key: `${keyBase}:received`, kind: 'sale.received', data: { currency: payment.currency, status: payment.status } });
  const w = await wouldBe(ctx.db, payment, { now: ctx.now });
  if (w.reason === 'NOT_SEAT') return w;
  if (w.action) await ledger.append(ctx.db, { ...base, key: `${keyBase}:matched`, kind: 'sale.matched', creatorId: w.action.creator_id, leadId: w.action.lead_id,
    terms: w.action.terms_version, data: { match_type: w.action.match_type, tried: ['STRIPE_REF', 'CUSTOMER', 'EMAIL'] } });
  else {
    const id = await ledger.append(ctx.db, { ...base, key: `${keyBase}:unmatched`, kind: 'sale.unmatched', reason: w.reason, data: { tried: ['STRIPE_REF', 'CUSTOMER', 'EMAIL'] } });
    if (id) await ctx.db.query("INSERT INTO attr_unmatched(kind,reason,ledger_id) VALUES('sale',$1,$2)", [w.reason, id]);
  }
  return w;
}
module.exports = { person, leadAt, holdsFor, wouldBe, record };
