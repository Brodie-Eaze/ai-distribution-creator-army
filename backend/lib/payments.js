const { transaction } = require('./db');
const { first, rows, fail } = require('./store');
const { validEmail } = require('./input');
const { commission, refundReversal } = require('./rules');
const { stripeGet, enrichCharge, products, balance, id } = require('./stripe');
function chargeData(charge, env, p) {
  if (!charge || typeof charge.id !== 'string' || !charge.id.startsWith('ch_') || !Number.isSafeInteger(charge.amount) || charge.amount < 0 ||
    !Number.isSafeInteger(charge.created) || charge.created < 0 || !/^[a-z]{3}$/.test(charge.currency || '')) fail(400);
  const meta = charge.metadata || {}, found = products(meta), allowed = (env.STRIPE_SEAT_PRODUCT_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (found.length && allowed.length && !found.some(product => allowed.includes(product))) return null;
  const bt = charge.balance_transaction;
  if (bt && typeof bt === 'object' && ((typeof bt.fee === 'number' && (!Number.isSafeInteger(bt.fee) || bt.fee < 0)) || (typeof bt.net === 'number' && (!Number.isSafeInteger(bt.net) || bt.net < 0)))) fail(400);
  // Fee and net are in the settlement currency; if that is not the charge currency, keep the gross and send it to review.
  const mismatch = balance(bt) && typeof bt.currency === 'string' && bt.currency !== charge.currency;
  const expanded = balance(bt) && !mismatch, fee = expanded ? bt.fee : 0, net = expanded ? bt.net : charge.amount;
  const refunded = charge.amount_refunded ?? 0;
  if (!Number.isSafeInteger(refunded) || refunded < 0 || refunded > charge.amount) fail(400);
  const email = [charge.billing_details?.email, charge.receipt_email, meta.email].find(v => typeof v === 'string' && validEmail(v.trim()));
  return { email: email ? p.email(email) : null, fee, net, refunded, feePending: !expanded, unverified: mismatch || !found.length || !allowed.length };
}
// Refunds plus any open dispute, capped at the charge.
const reversalInput = p => Math.min(Number(p.gross), Number(p.refunded_amount) + Number(p.disputed_amount || 0));
// Legacy credit, then the attribution shadow (phase D): a no-op unless attribution_mode is 'shadow', and it can never change this write.
async function syncCommission(db, payment) {
  const out = await legacySyncCommission(db, payment);
  await require('../engine/attribution/shadow').afterPayment(db, null, payment.id);
  return out;
}
async function legacySyncCommission(db, payment) {
  let existing = await first(db, "SELECT * FROM commissions WHERE payment_id=$1 AND status<>'clawback_owed' FOR UPDATE", [payment.id]);
  if (payment.status !== 'seat' && existing?.status !== 'paid') return;
  // A hand credit (payment_credits) is the attribution touch for its creator, so refunds and disputes recompute it like any other sale.
  const credited = existing && existing.status !== 'paid' && await first(db, 'SELECT 1 AS x FROM payment_credits WHERE payment_id=$1 AND creator_id=$2', [payment.id, existing.creator_id]);
  let created = false;
  const selfHold = (await require('./links').settings(db)).self_referral === 'hold';
  // The terms version live at the sale: its click window finds the touch, its rate and hold go on the new commission.
  const t = await require('../engine/attribution/terms').at(db, payment.ts);
  if (existing?.status !== 'paid' && !credited) {
    // A creator's own purchase through their own link is credited and held for the owner to void (spec D6), unless the owner chose to block it outright.
    const own = a => selfHold ? '' : `AND NOT EXISTS (SELECT 1 FROM creators o WHERE o.id=${a}.creator_id AND o.email_hmac=p.email_hmac)`;
    const touch = await first(db, `WITH payment AS (SELECT ts,email_hmac FROM payments WHERE id=$1)
      SELECT k.creator_id,k.ts,k.id FROM counted_clicks k,payment p WHERE k.email_hmac=p.email_hmac
        AND ($2::bigint IS NULL OR k.creator_id=$2) AND k.ts BETWEEN p.ts-$3*interval '1 millisecond' AND p.ts
        ${own('k')}
      UNION ALL SELECT r.creator_id,r.attributed_at AS ts,r.id FROM registrations r,payment p
        WHERE r.email_hmac=p.email_hmac AND r.creator_id IS NOT NULL AND ($2::bigint IS NULL OR r.creator_id=$2)
        -- Credit is locked at sign-up, so a sign-up keeps the sale window of the terms live when it was made (review 15 Dec, 7).
        AND r.attributed_at <= p.ts AND p.ts <= r.attributed_at + (SELECT t.sale_window_days FROM attr_terms t WHERE t.effective_from<=r.attributed_at ORDER BY t.effective_from DESC LIMIT 1) * interval '1 day'
        ${own('r')} ORDER BY ts DESC,id DESC LIMIT 1`, [payment.id, existing?.creator_id || null, t.windowMs]);
    // A creator buying through their own link earns nothing (no touch is found), so the sale stays unattributed.
    if (existing && !touch) { await db.query("UPDATE payments SET status='needs_review' WHERE id=$1", [payment.id]); return false; }
    // The rate is the override in force when the sale happened, fixed on the row; the amount is set below from it.
    if (!existing && touch) {
      const flags = await reviewFlags(db, payment, touch.creator_id);
      existing = await first(db, `INSERT INTO commissions(payment_id,creator_id,amount,ts,rate_bp,payable_at,review_status,flags)
        SELECT $1,id,0,$3,COALESCE((SELECT h.rate_bp FROM creator_rate_changes h WHERE h.creator_id=creators.id AND h.changed_at<=$3
          ORDER BY h.changed_at DESC,h.id DESC LIMIT 1),$4),$5,$6,$7 FROM creators WHERE id=$2 RETURNING *`,
      [payment.id, touch.creator_id, payment.ts, t.bp, new Date(+new Date(payment.ts) + t.holdMs), flags.length ? 'held' : 'clear', flags]);
    }
    created = !!existing;
  }
  if (!existing) return;
  if (existing.status === 'paid') {
    const reversed = refundReversal(Number(existing.amount), Number(payment.gross), reversalInput(payment));
    const settled = Number((await first(db, "SELECT COALESCE(-sum(amount),0) AS v FROM commissions WHERE payment_id=$1 AND status='clawback_owed' AND settled_at IS NOT NULL", [payment.id])).v);
    // The open clawback follows the reversal both ways: it grows with refunds and disputes, and goes when a dispute is won.
    const owed = reversed - Number(existing.reversed_amount) - settled;
    if (owed > 0) await db.query(`INSERT INTO commissions(payment_id,creator_id,amount,status,ts) VALUES($1,$2,$3,'clawback_owed',now())
      ON CONFLICT(payment_id) WHERE status='clawback_owed' AND settled_at IS NULL DO UPDATE SET amount=EXCLUDED.amount`, [payment.id, existing.creator_id, -owed]);
    else await db.query("DELETE FROM commissions WHERE payment_id=$1 AND status='clawback_owed' AND settled_at IS NULL", [payment.id]);
    return;
  }
  const amount = commission(Number(payment.net), existing.rate_bp), voided = existing.review_status === 'voided';
  const reversed = voided ? amount : refundReversal(amount, Number(payment.gross), reversalInput(payment));
  await db.query("UPDATE commissions SET amount=$1,reversed_amount=$2,status=$3 WHERE id=$4", [amount, reversed,
    voided || reversalInput(payment) === Number(payment.gross) && Number(payment.gross) > 0 ? 'reversed' : 'pending', existing.id]);
  // Spec 5 #1: a new base commission on a seat payment is a sale. Unverified sales notify only once the owner approves them.
  if (created && payment.status === 'seat') {
    const { emit } = require('./platform').events, cid = Number(existing.id);
    const contactId = (await first(db, 'SELECT contact_id FROM payments WHERE id=$1', [payment.id]))?.contact_id || null;
    const data = { payment_id: Number(payment.id), commission_id: cid, amount: amount - reversed, commission_amount: amount - reversed, currency: payment.currency,
      estimated: !!payment.fee_pending, available_on: new Date(existing.payable_at || +new Date(payment.ts) + t.holdMs).toISOString() };
    await emit(db, { type: 'sale.created', dedupeKey: `sale:${payment.id}`, creatorId: existing.creator_id, contactId, data, occurredAt: payment.ts });
    await emit(db, { type: 'commission.created', dedupeKey: `commission:${cid}`, creatorId: existing.creator_id, contactId, data, occurredAt: payment.ts });
  }
}
// Why a new commission waits for the owner (spec 7.5): the sign-up flags that apply to this buyer and creator, the creator buying for themselves, a paused creator.
// Any flag holds the commission; it is never payable until the owner approves or voids it.
async function reviewFlags(db, payment, creatorId) {
  const flags = new Set();
  const reg = payment.email_hmac && await first(db, 'SELECT flags FROM registrations WHERE email_hmac=$1 AND creator_id=$2 ORDER BY ts DESC,id DESC LIMIT 1', [payment.email_hmac, creatorId]);
  for (const f of reg?.flags || []) flags.add(f);
  const c = await first(db, 'SELECT email_hmac,paused_at FROM creators WHERE id=$1', [creatorId]);
  if (c.paused_at) flags.add('creator_paused');
  if (payment.email_hmac && c.email_hmac === payment.email_hmac) flags.add('self_referral');
  return [...flags];
}
// Owner decision on a held commission (M8, M9, R5). Approve makes it payable at once if its date has passed. Void reverses all of it, whatever its state.
async function reviewCommission(db, id, decision, reason, actor) {
  if (!['approve', 'void'].includes(decision)) fail(400, 'Choose approve or void.');
  const why = typeof reason === 'string' ? reason.trim() : '';
  if (!why || why.length > 200) fail(400, 'Give a reason of up to 200 characters.');
  const c = await first(db, "SELECT * FROM commissions WHERE id=$1 AND status<>'clawback_owed' FOR UPDATE", [id]) || fail(404);
  if (c.review_status !== 'held') fail(409, 'Only a held commission can be reviewed.');
  if (c.status === 'paid') fail(409, 'This commission is already paid.');
  if (decision === 'void') await db.query("UPDATE commissions SET review_status='voided',review_reason=$2,reversed_amount=amount,status='reversed' WHERE id=$1", [id, why]);
  else await db.query("UPDATE commissions SET review_status='approved',review_reason=$2 WHERE id=$1", [id, why]);
  await db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', [`commission ${decision}`, String(id), `${actor}: ${why}`.slice(0, 500)]);
  await require('./links').logChange(db, { entity: 'commission_review', id, ref: `commission ${id}`, before: { review_status: 'held', flags: c.flags }, after: { review_status: decision === 'void' ? 'voided' : 'approved', reason: why }, actor });
  await require('./platform').events.emit(db, { type: 'commission.updated', dedupeKey: `commission:${id}:${decision}`, creatorId: c.creator_id, data: { commission_id: Number(id), review_status: decision === 'void' ? 'voided' : 'approved' } });
  await require('../engine/attribution/shadow').afterPayment(db, null, c.payment_id);
}
async function reportSale(db, system, paymentId, opts) {
  await db.query('SAVEPOINT report_sale');
  try { await require('./tracking').attributeSale(db, system, paymentId, opts); await db.query('RELEASE SAVEPOINT report_sale'); }
  catch { await db.query('ROLLBACK TO SAVEPOINT report_sale'); system.log?.('stripe: sale attribution failed'); }
}
async function handleStripe(pool, event, env, privacy, log) {
  if (!event || typeof event.id !== 'string' || !event.id || typeof event.type !== 'string') fail(400);
  if (event.type.startsWith('charge.dispute.')) return handleDispute(pool, event, log);
  if (!['charge.succeeded', 'charge.refunded'].includes(event.type)) return;
  // Validate signed event amounts before any external read.
  chargeData(event.data?.object, env, privacy);
  const charge = await enrichCharge(event.data.object, env, log), data = chargeData(charge, env, privacy);
  if (!data) return;
  await transaction(pool, async db => {
    if (!await first(db, 'INSERT INTO stripe_events(id,type) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id', [event.id, event.type])) return;
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [charge.id]);
    const payment = await first(db, `INSERT INTO payments(stripe_charge_id,stripe_payment_intent_id,stripe_balance_transaction_id,email_hmac,gross,fee,net,currency,ts,refunded_amount,fee_pending,product_unverified,status)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      ON CONFLICT(stripe_charge_id) DO UPDATE SET refunded_amount=GREATEST(payments.refunded_amount,EXCLUDED.refunded_amount),
      fee=CASE WHEN EXCLUDED.fee_pending THEN payments.fee ELSE EXCLUDED.fee END,
      net=CASE WHEN EXCLUDED.fee_pending THEN payments.net ELSE EXCLUDED.net END,
      fee_pending=payments.fee_pending AND EXCLUDED.fee_pending, email_hmac=COALESCE(payments.email_hmac,EXCLUDED.email_hmac),
      stripe_balance_transaction_id=COALESCE(EXCLUDED.stripe_balance_transaction_id,payments.stripe_balance_transaction_id),
      status=CASE WHEN EXCLUDED.status='seat' THEN 'seat' ELSE payments.status END,
      product_unverified=payments.product_unverified AND EXCLUDED.product_unverified RETURNING *`,
    [charge.id, id(charge.payment_intent) || null, id(charge.balance_transaction) || null, data.email, charge.amount, data.fee, data.net, charge.currency,
      new Date(charge.created * 1000), data.refunded, data.feePending, data.unverified, data.unverified ? 'needs_review' : 'seat']);
    // Reporting only (spec 3.4): first and last touch on the sale, before syncCommission so sale.created carries the contact.
    // It never reads or writes commissions; a savepoint keeps a reporting failure from losing the payment.
    await reportSale(db, { pool, privacy, env, log }, payment.id, { cookieId: charge.metadata?.ca_cid });
    await syncCommission(db, payment);
    if (data.unverified) log('stripe: product needs review');
    if (!data.email) log('stripe: no matching email; payment saved without attribution');
  });
}
// A dispute withdraws the disputed amount; it reverses the commission (or claws it back once paid) until the dispute is won.
// shortcut: events are applied in arrival order; if Stripe delivers an older dispute status after a newer one, the older one wins until the next event.
async function handleDispute(pool, event, log) {
  const d = event.data?.object, chargeId = id(d?.charge);
  if (!d || typeof d.id !== 'string' || !d.id.startsWith('dp_') || !Number.isSafeInteger(d.amount) || d.amount < 0 || typeof d.status !== 'string' ||
    typeof chargeId !== 'string' || !chargeId.startsWith('ch_')) fail(400);
  // Inquiries (warning_*) move no money; a won dispute returns it.
  const disputed = d.status === 'won' || d.status.startsWith('warning_') ? 0 : d.amount;
  await transaction(pool, async db => {
    if (!await first(db, 'INSERT INTO stripe_events(id,type) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id', [event.id, event.type])) return;
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [chargeId]);
    const payment = await first(db, 'UPDATE payments SET disputed_amount=LEAST(gross,$2) WHERE stripe_charge_id=$1 RETURNING *', [chargeId, disputed]);
    if (!payment) return log('stripe: dispute for an unknown charge');
    await syncCommission(db, payment);
  });
}
async function approvePayment(pool, paymentId) {
  await transaction(pool, async db => {
    const p = await first(db, "UPDATE payments SET status='seat',product_unverified=false WHERE id=$1 AND status='needs_review' RETURNING *", [paymentId]);
    if (!p) fail(409);
    if (await syncCommission(db, p) === false) fail(409);
    await db.query("INSERT INTO admin_audit(action,target) VALUES('payment approved',$1)", [String(paymentId)]);
  });
}
async function reconcileFees(pool, env, log) {
  if (!env.STRIPE_SECRET_KEY) return;
  for (const p of await rows(pool, 'SELECT * FROM payments WHERE fee_pending ORDER BY id')) try {
    let bt = p.stripe_balance_transaction_id;
    if (!bt) bt = id((await stripeGet(env, `charges/${encodeURIComponent(p.stripe_charge_id)}`)).balance_transaction);
    if (!bt) continue;
    const fee = await stripeGet(env, `balance_transactions/${encodeURIComponent(bt)}`);
    if (!balance(fee)) throw new Error('Invalid balance transaction');
    if (typeof fee.currency === 'string' && fee.currency !== p.currency) throw new Error('Settlement currency differs from charge currency');
    await transaction(pool, async db => {
      const payment = await first(db, `UPDATE payments SET fee=$1,net=$2,fee_pending=false,stripe_balance_transaction_id=$3
        WHERE id=$4 AND fee_pending RETURNING *`, [fee.fee, fee.net, bt, p.id]);
      if (payment) await syncCommission(db, payment);
    });
  } catch { log('stripe: fee reconciliation failed'); }
}
module.exports = { handleStripe, chargeData, approvePayment, reconcileFees, reportSale, reviewCommission };
