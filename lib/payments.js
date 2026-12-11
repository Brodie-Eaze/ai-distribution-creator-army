const { transaction } = require('./db');
const { first, rows } = require('./store');
const { validEmail } = require('./input');
const { commission, refundReversal, lastTouch, WINDOW } = require('./rules');
function chargeData(charge, env, p) {
  if (!charge || typeof charge.id !== 'string' || !charge.id.startsWith('ch_') || !Number.isSafeInteger(charge.amount) || charge.amount < 0 ||
    !Number.isSafeInteger(charge.created) || charge.created < 0 || !/^[a-z]{3}$/.test(charge.currency || '')) throw Object.assign(new Error('Invalid charge'), { status: 400 });
  const meta = charge.metadata || {}, products = String(meta.product_ids || meta.product_id || meta.stripe_product_id || meta.seat_product_id || meta.product || '').split(',').map(s => s.trim()).filter(Boolean);
  const allowed = (env.STRIPE_SEAT_PRODUCT_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (products.length && allowed.length && !products.some(id => allowed.includes(id))) return null;
  const bt = charge.balance_transaction, expanded = bt && typeof bt === 'object' && Number.isSafeInteger(bt.fee) && Number.isSafeInteger(bt.net);
  const fee = expanded ? bt.fee : 0, net = expanded ? bt.net : charge.amount;
  const refunded = charge.amount_refunded ?? 0;
  if (fee < 0 || net < 0 || !Number.isSafeInteger(refunded) || refunded < 0 || refunded > charge.amount) throw Object.assign(new Error('Invalid charge amounts'), { status: 400 });
  const email = [charge.billing_details?.email, charge.receipt_email, meta.email].find(v => typeof v === 'string' && validEmail(v.trim()));
  return { email: email ? p.email(email) : null, fee, net, refunded, feePending: !expanded, unverified: !products.length || !allowed.length };
}
async function handleStripe(pool, event, env, privacy, log) {
  if (!event || typeof event.id !== 'string' || !event.id || typeof event.type !== 'string') throw Object.assign(new Error('Invalid event'), { status: 400 });
  if (!['charge.succeeded', 'charge.refunded'].includes(event.type)) return;
  const charge = event.data?.object, data = chargeData(charge, env, privacy);
  if (!data) return;
  await transaction(pool, async db => {
    if (!await first(db, 'INSERT INTO stripe_events(id,type) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id', [event.id, event.type])) return;
    // Serialize all deliveries for a charge, including a refund arriving before success.
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [charge.id]);
    const payment = await first(db, `INSERT INTO payments(stripe_charge_id,stripe_payment_intent_id,email_hmac,gross,fee,net,currency,ts,refunded_amount,fee_pending,product_unverified)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      ON CONFLICT(stripe_charge_id) DO UPDATE SET refunded_amount=GREATEST(payments.refunded_amount,EXCLUDED.refunded_amount),
      fee=CASE WHEN EXCLUDED.fee_pending THEN payments.fee ELSE EXCLUDED.fee END,
      net=CASE WHEN EXCLUDED.fee_pending THEN payments.net ELSE EXCLUDED.net END,
      fee_pending=payments.fee_pending AND EXCLUDED.fee_pending, email_hmac=COALESCE(payments.email_hmac,EXCLUDED.email_hmac)
      RETURNING *`, [charge.id, typeof charge.payment_intent === 'string' ? charge.payment_intent : null, data.email, charge.amount,
      data.fee, data.net, charge.currency, new Date(charge.created * 1000), data.refunded, data.feePending, data.unverified]);
    let existing = await first(db, 'SELECT * FROM commissions WHERE payment_id=$1', [payment.id]);
    if (!existing && payment.email_hmac) {
      const touches = await rows(db, `SELECT creator_id,ts,id FROM clicks WHERE email_hmac=$1 AND ts BETWEEN $2 AND $3
        UNION ALL SELECT creator_id,attributed_at AS ts,id FROM registrations
        WHERE email_hmac=$1 AND creator_id IS NOT NULL AND attributed_at BETWEEN $2 AND $3
        ORDER BY ts DESC,id DESC LIMIT 1`,
      [payment.email_hmac, new Date(+payment.ts - WINDOW), payment.ts]);
      const touch = lastTouch(touches, +payment.ts);
      if (touch) existing = await first(db, 'INSERT INTO commissions(payment_id,creator_id,amount,ts) VALUES($1,$2,$3,$4) RETURNING *',
        [payment.id, touch.creator_id, commission(Number(payment.net)), payment.ts]);
    }
    if (existing) {
      const amount = commission(Number(payment.net)), reversed = refundReversal(amount, Number(payment.gross), Number(payment.refunded_amount));
      await db.query(`UPDATE commissions SET amount=$1,reversed_amount=$2,
        status=CASE WHEN $3 THEN 'reversed' WHEN status='paid' THEN 'paid' ELSE 'pending' END WHERE id=$4`,
      [amount, reversed, Number(payment.refunded_amount) === Number(payment.gross) && Number(payment.gross) > 0, existing.id]);
    }
    if (data.unverified) log('stripe: product metadata or allowlist missing; counted');
    if (!data.email) log('stripe: no matching email; payment saved without attribution');
  });
}
module.exports = { handleStripe, chargeData };
