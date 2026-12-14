// Seat payments that no creator link matched, and sales recorded by hand. The owner credits them to a creator; nothing here moves money.
const crypto = require('node:crypto');
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const { validEmail } = require('./input');
const { commission, refundReversal } = require('./rules');
const { reportSale } = require('./payments');

const NOTE = 'payments.manual_note', REASON = 'payment_credits.reason';
const text = (v, max, message) => { const t = typeof v === 'string' ? v.trim() : ''; if (!t || t.length > max || /[\u0000-\u001f\u007f]/.test(t)) fail(400, message); return t; };
const date = (v, message) => { const d = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(v) : null; if (!d || isNaN(d)) fail(400, message); return d; };
// Seat sales are dated in Brisbane (no daylight saving, always +10:00). A bare touch date means that whole local day,
// so a touch on the sale's own day counts even when the sale was early in the morning.
const BRISBANE = '+10:00';
const touchAt = (v, saleTs) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return date(v, 'Enter the date the buyer came through this creator.');
  const end = new Date(`${v}T23:59:59.999${BRISBANE}`), saleDay = new Date(+new Date(saleTs) + 10 * 3600000).toISOString().slice(0, 10);
  if (isNaN(end)) fail(400, 'Enter the date the buyer came through this creator.');
  return v === saleDay ? new Date(saleTs) : end;
};
const id = (v, message) => { if (!/^\d{1,18}$/.test(String(v ?? ''))) fail(400, message); return String(v); };
const centsIn = (v, message) => { const n = typeof v === 'number' ? v : /^\d{1,15}$/.test(String(v ?? '')) ? Number(v) : NaN; if (!Number.isSafeInteger(n) || n < 0) fail(400, message); return n; };
const reversalInput = p => Math.min(Number(p.gross), Number(p.refunded_amount) + Number(p.disputed_amount || 0));

// Seat payments with no commission line. No buyer identity is selected; the owner's evidence note is decrypted for the owner view only.
async function queue(store) {
  const list = await rows(store.pool, `SELECT p.id,p.ts,p.gross,p.fee,p.net,p.currency,p.refunded_amount,p.disputed_amount,p.fee_pending,p.manual,p.recorded_at,p.manual_note_enc
    FROM payments p WHERE p.status='seat' AND NOT EXISTS (SELECT 1 FROM commissions c WHERE c.payment_id=p.id AND c.status<>'clawback_owed')
    ORDER BY p.ts DESC,p.id DESC LIMIT 200`);
  return list.map(({ manual_note_enc, ...r }) => ({ ...r, gross: Number(r.gross), fee: Number(r.fee), net: Number(r.net), refunded_amount: Number(r.refunded_amount),
    disputed_amount: Number(r.disputed_amount), note: manual_note_enc ? store.privacy.decrypt(manual_note_enc, NOTE) : '' }));
}

// Owner credit: one creator per sale, touch date inside the attribution window before the sale, rate in force at the sale, reason required.
// syncCommission treats the payment_credits row as the touch, so a later refund or dispute reverses a hand credit like any other sale.
async function credit(store, paymentId, b = {}) {
  const pid = id(paymentId, 'Choose a sale.'), creatorId = id(b.creator_id, 'Choose a creator.');
  date(b.touched_on, 'Enter the date the buyer came through this creator.');
  const reason = text(b.reason, 300, 'Give a reason for this credit.');
  return transaction(store.pool, async db => {
    const key = await first(db, 'SELECT stripe_charge_id FROM payments WHERE id=$1', [pid]);
    if (!key) fail(404);
    // Same per-charge lock the Stripe webhook takes, so a credit and a refund for one charge never interleave.
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [key.stripe_charge_id]);
    const p = await first(db, 'SELECT * FROM payments WHERE id=$1 FOR UPDATE', [pid]);
    if (p.status !== 'seat') fail(409, 'This payment is waiting on review. Approve it first.');
    if (p.fee_pending) fail(409, 'The Stripe fee for this sale is not confirmed yet. Credit it once it is.');
    if (await first(db, "SELECT id FROM commissions WHERE payment_id=$1 AND status<>'clawback_owed'", [pid])) fail(409, 'This sale is already credited.');
    if (!await first(db, 'SELECT id FROM creators WHERE id=$1', [creatorId])) fail(404, 'That creator does not exist.');
    const touch = touchAt(b.touched_on, p.ts), t = await require('../engine/attribution/terms').at(db, p.ts);
    if (!(+touch <= +new Date(p.ts) && +touch >= +new Date(p.ts) - t.windowMs)) fail(409, `That date is not within the ${t.windowMs / 86400000} days before the sale.`);
    const rate = await first(db, `SELECT COALESCE((SELECT h.rate_bp FROM creator_rate_changes h WHERE h.creator_id=$1 AND h.changed_at<=$2
      ORDER BY h.changed_at DESC,h.id DESC LIMIT 1),$3) AS bp`, [creatorId, p.ts, t.bp]);
    const amount = commission(Number(p.net), rate.bp), input = reversalInput(p), reversed = refundReversal(amount, Number(p.gross), input);
    const status = input === Number(p.gross) && Number(p.gross) > 0 ? 'reversed' : 'pending';
    const c = await first(db, `INSERT INTO commissions(payment_id,creator_id,amount,reversed_amount,status,ts,rate_bp,payable_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [pid, creatorId, amount, reversed, status, p.ts, rate.bp, new Date(+new Date(p.ts) + t.holdMs)]);
    await db.query('INSERT INTO payment_credits(payment_id,creator_id,commission_id,touch_at,reason_enc) VALUES($1,$2,$3,$4,$5)',
      [pid, creatorId, c.id, touch, store.privacy.encrypt(reason, REASON)]);
    await db.query("INSERT INTO admin_audit(action,target,detail) VALUES('sale credited to creator',$1,$2)", [String(pid), `creator ${creatorId}, commission ${c.id}: ${amount} cents`]);
    // Records the manual touch on the sale when no link or email touch came first (reporting only).
    await reportSale(db, { pool: store.pool, privacy: store.privacy, env: store.env || {}, log: () => {} }, pid);
    await require('../engine/attribution/shadow').afterPayment(db, null, pid);
    return c;
  });
}
const readReason = (store, r) => store.privacy.decrypt(r.reason_enc, REASON);

// Manual sale entry: a bank transfer or finance seat sale, in AUD cents, with an evidence note. It joins the queue above until credited.
async function recordSale(store, b = {}) {
  const gross = centsIn(b.gross_cents, 'Enter the sale amount in cents.'), fee = centsIn(b.fee_cents ?? 0, 'Enter the fee in cents.');
  if (!gross) fail(400, 'Enter the sale amount in cents.');
  if (fee > gross) fail(400, 'The fee cannot be more than the sale.');
  const sold = date(b.sold_on, 'Enter the sale date.');
  if (sold > new Date()) fail(400, 'The sale date cannot be in the future.');
  const note = text(b.note, 1000, 'Add an evidence note, such as the transfer reference.');
  const email = typeof b.email === 'string' && b.email.trim() ? b.email.trim() : null;
  if (email && !validEmail(email)) fail(400, 'Enter a valid buyer email or leave it blank.');
  return transaction(store.pool, async db => {
    const p = await first(db, `INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,status,manual,manual_note_enc,recorded_at)
      VALUES($1,$2,$3,$4,$5,'aud',$6,'seat',true,$7,now()) RETURNING id,gross,fee,net,currency,ts,manual`,
    ['manual_' + crypto.randomBytes(12).toString('hex'), email ? store.privacy.email(email) : null, gross, fee, gross - fee, sold, store.privacy.encrypt(note, NOTE)]);
    await db.query("INSERT INTO admin_audit(action,target,detail) VALUES('manual sale recorded',$1,$2)", [String(p.id), `${gross} cents aud`]);
    return p;
  });
}
module.exports = { queue, credit, readReason, recordSale };
