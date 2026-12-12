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
  const expanded = balance(bt), fee = expanded ? bt.fee : 0, net = expanded ? bt.net : charge.amount;
  const refunded = charge.amount_refunded ?? 0;
  if (!Number.isSafeInteger(refunded) || refunded < 0 || refunded > charge.amount) fail(400);
  const email = [charge.billing_details?.email, charge.receipt_email, meta.email].find(v => typeof v === 'string' && validEmail(v.trim()));
  return { email: email ? p.email(email) : null, fee, net, refunded, feePending: !expanded, unverified: !found.length || !allowed.length };
}
async function syncCommission(db, payment) {
  let existing = await first(db, "SELECT * FROM commissions WHERE payment_id=$1 AND status<>'clawback_owed' FOR UPDATE", [payment.id]);
  if (payment.status !== 'seat' && existing?.status !== 'paid') return;
  if (existing?.status !== 'paid') {
    const touch = await first(db, `WITH payment AS (SELECT ts,email_hmac FROM payments WHERE id=$1)
      SELECT k.creator_id,k.ts,k.id FROM clicks k,payment p WHERE k.email_hmac=p.email_hmac
        AND ($2::bigint IS NULL OR k.creator_id=$2) AND k.ts BETWEEN p.ts-interval '90 days' AND p.ts
      UNION ALL SELECT r.creator_id,r.attributed_at AS ts,r.id FROM registrations r,payment p
        WHERE r.email_hmac=p.email_hmac AND r.creator_id IS NOT NULL AND ($2::bigint IS NULL OR r.creator_id=$2)
        AND r.attributed_at BETWEEN p.ts-interval '90 days' AND p.ts ORDER BY ts DESC,id DESC LIMIT 1`, [payment.id, existing?.creator_id || null]);
    if (existing && !touch) { await db.query("UPDATE payments SET status='needs_review' WHERE id=$1", [payment.id]); return false; }
    if (!existing && touch) existing = await first(db, 'INSERT INTO commissions(payment_id,creator_id,amount,ts) VALUES($1,$2,$3,$4) RETURNING *',
      [payment.id, touch.creator_id, commission(Number(payment.net)), payment.ts]);
  }
  if (!existing) return;
  if (existing.status === 'paid') {
    const reversed = refundReversal(Number(existing.amount), Number(payment.gross), Number(payment.refunded_amount));
    const clawback = reversed - Number(existing.reversed_amount);
    if (clawback > 0) await db.query(`INSERT INTO commissions(payment_id,creator_id,amount,status,ts) VALUES($1,$2,$3,'clawback_owed',now())
      ON CONFLICT(payment_id) WHERE status='clawback_owed' DO UPDATE SET amount=LEAST(commissions.amount,EXCLUDED.amount)`, [payment.id, existing.creator_id, -clawback]);
    return;
  }
  const amount = commission(Number(payment.net)), reversed = refundReversal(amount, Number(payment.gross), Number(payment.refunded_amount));
  await db.query("UPDATE commissions SET amount=$1,reversed_amount=$2,status=$3 WHERE id=$4", [amount, reversed,
    Number(payment.refunded_amount) === Number(payment.gross) && Number(payment.gross) > 0 ? 'reversed' : 'pending', existing.id]);
}
async function handleStripe(pool, event, env, privacy, log) {
  if (!event || typeof event.id !== 'string' || !event.id || typeof event.type !== 'string') fail(400);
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
    await syncCommission(db, payment);
    if (data.unverified) log('stripe: product needs review');
    if (!data.email) log('stripe: no matching email; payment saved without attribution');
  });
}
async function approvePayment(pool, paymentId) {
  await transaction(pool, async db => {
    const p = await first(db, "UPDATE payments SET status='seat',product_unverified=false WHERE id=$1 AND status='needs_review' RETURNING *", [paymentId]);
    if (!p) fail(409);
    if (await syncCommission(db, p) === false) fail(409);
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
    await transaction(pool, async db => {
      const payment = await first(db, `UPDATE payments SET fee=$1,net=$2,fee_pending=false,stripe_balance_transaction_id=$3
        WHERE id=$4 AND fee_pending RETURNING *`, [fee.fee, fee.net, bt, p.id]);
      if (payment) await syncCommission(db, payment);
    });
  } catch { log('stripe: fee reconciliation failed'); }
}
module.exports = { handleStripe, chargeData, approvePayment, reconcileFees };
