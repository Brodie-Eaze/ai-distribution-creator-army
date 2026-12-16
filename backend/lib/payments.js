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
// Every credited sign-up of this buyer, and every click by a browser they signed up on, newest first. None is left out for its time, because two clocks
// meet here and nothing we hold ties them together: payments.ts is Stripe's charge.created in whole seconds (or a date the owner typed), and a touch's ts
// is our database's clock at the start of its transaction. So the marks below are how the records read, not proof of order, whichever side a touch falls
// and however far. A visitor id in the charge's metadata is not proof either: it is unsigned, lives through many clicks and can be copied.
// basis, strongest last: 'old match' is a click tied to them only by an email older code wrote on it (R-16). That email was taken from whoever signed up on
// that browser before, or put on every click of a browser at once, so it proves neither the browser nor the person. 'possible' is a click by a browser whose cookies disagreed when this buyer signed up from it (click_unclear). 'same browser' is one
// by a browser they did sign up on: they may have made it, or someone else who uses that browser.
// 'sign-up' is the buyer's own. Only a sign-up names the creator of a sale (R-41). A click is shown, and can hold a sale, but never credits one.
// recorded: inside the credit window and at or before the sale's time. Today's rule suggests the newest sign-up of these.
// after: its transaction began after the one in which we first applied an event that only a successful charge can have, or after the owner typed the sale
// in. One clock, but a request held up on its way, or a clock set back, could still put an earlier click here, so it is shown and asked about too.
async function saleTouches(db, paymentId, { creatorId = null, windowMs, selfHold }) {
  // A creator's own purchase through their own link is credited and held for the owner to void (spec D6), unless the owner chose to block it outright.
  const own = a => selfHold ? '' : `AND NOT EXISTS (SELECT 1 FROM creators o WHERE o.id=${a}.creator_id AND o.email_hmac=p.email_hmac)`;
  return rows(db, `WITH payment AS (SELECT ts,email_hmac,COALESCE((SELECT min(v.created_at) FROM stripe_events v WHERE v.charge_id=stripe_charge_id),recorded_at) AS heard FROM payments WHERE id=$1),
    browsers AS (SELECT r.cookie_id,bool_or(r.own_visit) AS theirs FROM registrations r,payment p WHERE r.email_hmac=p.email_hmac AND r.cookie_id IS NOT NULL AND (r.own_visit OR 'click_unclear'=ANY(r.flags)) GROUP BY 1)
    SELECT x.creator_id,x.ts,x.id,x.basis,x.inside AND x.ts<=p.ts AS recorded,COALESCE(x.ts>p.heard,false) AS after,(SELECT code FROM creators c WHERE c.id=x.creator_id) AS code FROM payment p,LATERAL (
      SELECT k.creator_id,k.ts,k.id,k.ts>=p.ts-$3*interval '1 millisecond' AS inside,
        COALESCE((SELECT CASE WHEN theirs THEN 'same browser' ELSE 'possible' END FROM browsers b WHERE b.cookie_id=k.cookie_id),'old match') AS basis FROM credit_clicks k
        WHERE k.id IN (SELECT id FROM clicks WHERE cookie_id IN (SELECT cookie_id FROM browsers) UNION SELECT id FROM clicks WHERE email_hmac=p.email_hmac) AND ($2::bigint IS NULL OR k.creator_id=$2) ${own('k')}
      UNION ALL SELECT r.creator_id,r.attributed_at,r.id,
        -- Credit is locked at sign-up, so a sign-up keeps the sale window of the terms live when it was made (review 15 Dec, 7).
        p.ts <= r.attributed_at + (SELECT t.sale_window_days FROM attr_terms t WHERE t.effective_from<=r.attributed_at ORDER BY t.effective_from DESC LIMIT 1) * interval '1 day','sign-up'
        FROM registrations r WHERE r.email_hmac=p.email_hmac AND r.creator_id IS NOT NULL AND r.attributed_at IS NOT NULL AND ($2::bigint IS NULL OR r.creator_id=$2) ${own('r')}) x
    ORDER BY x.ts DESC,x.basis DESC,x.id DESC`, [paymentId, creatorId, windowMs]);
}
const clock = t => new Date(t).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 });
const BASIS = ['old match', 'possible', 'same browser', 'sign-up'], tie = x => ` (${x.basis})`;
// The records a sale is judged by, in words, each time with the clock it came from. key names this exact set, so an answer can say what it was given to.
async function saleEvidence(db, payment) {
  const { windowMs } = await require('../engine/attribution/terms').at(db, payment.ts);
  const told = await first(db, 'SELECT min(received_at) AS at FROM stripe_events WHERE charge_id=$1', [payment.stripe_charge_id]);
  const touches = (await saleTouches(db, payment.id, { windowMs, selfHold: true })).map(x => ({ ...x, words: `${x.code} ${clock(x.ts)}` }));
  const list = (title, of) => of.length ? ` ${title}: ${of.map(x => x.words + tie(x)).join(', ')}.` : '', old = x => !x.after && !x.recorded && +x.ts <= +new Date(payment.ts), tied = touches.filter(x => ['sign-up', 'same browser'].includes(x.basis));
  const text = `${payment.manual ? `Sale date entered by hand: ${clock(payment.ts)}` : `Charge made ${clock(payment.ts).replace(/\.000/, '')} (Stripe's clock, to the second)`}. ${
    told?.at ? `We heard of it ${clock(told.at)}` : payment.recorded_at ? `Typed in ${clock(payment.recorded_at)}` : 'When we heard of it was not kept'}.${
    list('Creator records, our clock', tied.filter(x => !x.after && !old(x))) || ' No creator record near the sale.'}${list('Outside the credit window', tied.filter(old))}${
    list('Saved after we heard', tied.filter(x => x.after))}${list('Not certain to be this buyer, their browser named two creators', touches.filter(x => x.basis === 'possible'))}${
    list('Not certain to be this buyer, or their browser, only an email an older version put on the click', touches.filter(x => x.basis === 'old match'))}`;
  return { touches, text, key: require('crypto').createHash('sha256').update(text).digest('base64url').slice(0, 22) };
}
// Writes the records down once per new one, and never changes an entry. Returns the touches no earlier entry has that do not already belong to this
// creator. One that went missing (a person asked to be forgotten) is not news.
// shortcut: each entry repeats the whole list, about 50 characters a record. Log only the new ones if one buyer's browser ever has thousands of clicks.
async function logEvidence(db, action, commissionId, creatorId, { text, touches }) {
  const told = (await rows(db, "SELECT detail FROM admin_audit WHERE action IN ('sale order unclear','sale order recorded') AND target=$1", [String(commissionId)])).map(r => r.detail);
  const seen = (d, x) => BASIS.slice(BASIS.indexOf(x.basis)).some(b => d.includes(x.words + tie({ basis: b }))); // one now known for surer is news
  const fresh = touches.filter(x => String(x.creator_id) !== String(creatorId) && !told.some(d => seen(d, x)));
  if (!told.length || fresh.length) await db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', [action, String(commissionId), text]);
  return told.length ? fresh : touches;
}
// The records of a sale can change after it was judged: a click whose transaction began earlier is saved later, a later sign-up puts the buyer's email
// on older clicks, a guest is credited by hand. Every such change leaves a sale_checks row (migration 075), and each pass looks again at that
// buyer's sales, however old, credited by Stripe or by hand. It only ever adds doubt: any new record of another creator holds money that is not paid
// yet, inside an open payout request too, whichever side of the payment it was saved. A paid or voided sale is left as it is and comes back to
// Review sales. A pass that finds nothing proves nothing about records still to come, and it never releases a hold. A sale with no commission is
// read live on Unattributed sales, so it needs no entry here. Runs each minute, and before every answer and payout for the sales they touch.
async function recheckOrder(pool, log = () => {}, { limit = 500, creatorId = null, commissionId = null } = {}) {
  const scoped = creatorId || commissionId;
  // Most rows name someone who never bought. A sale saved after this statement leaves its own row.
  if (!scoped) await pool.query('DELETE FROM sale_checks q WHERE NOT EXISTS (SELECT 1 FROM payments p WHERE p.email_hmac=q.email_hmac)');
  let found = 0, failed = 0;
  for (const { email_hmac: who, ids } of await rows(pool, `SELECT email_hmac,array_agg(id) AS ids FROM sale_checks
      WHERE $2::bigint IS NULL AND $3::bigint IS NULL OR email_hmac IN (SELECT p.email_hmac FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.creator_id=$2 AND c.status='pending' OR c.id=$3)
      GROUP BY email_hmac ORDER BY min(tries),min(id) LIMIT $1`, [scoped ? null : limit, creatorId, commissionId])) try {
    for (const { id: pid, stripe_charge_id: charge } of await rows(pool, 'SELECT id,stripe_charge_id FROM payments WHERE email_hmac=$1 ORDER BY id', [who])) await transaction(pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [charge]);
      const c = await first(db, "SELECT * FROM commissions WHERE payment_id=$1 AND status<>'clawback_owed' FOR UPDATE", [pid]), cid = c?.id;
      if (!c) return;
      const evidence = await saleEvidence(db, await first(db, 'SELECT * FROM payments WHERE id=$1', [pid]));
      const fresh = await logEvidence(db, 'sale order unclear', cid, c.review_status === 'voided' ? null : c.creator_id, evidence);
      if (!fresh.length) return;
      found++;
      // reversed too: a dispute that is won makes it pending again. paid stays as it is, and a clawback line is never read here.
      if (['pending', 'reversed'].includes(c.status) && c.review_status !== 'voided')
        await db.query("UPDATE commissions SET review_status='held',flags=array_append(array_remove(flags,'unclear_order'),'unclear_order') WHERE id=$1", [cid]);
    });
    await pool.query('DELETE FROM sale_checks WHERE id=ANY($1)', [ids]);
  } catch {
    failed++; await pool.query('UPDATE sale_checks SET tries=tries+1 WHERE id=ANY($1)', [ids]).catch(() => {}); // tried again next pass, after the others
  }
  if (failed) log(`stripe: sale order recheck failed for ${failed} buyer(s), will retry`);
  return found;
}
// True when every record of these commissions' buyers that is saved has been looked at and none waits for the owner. Call it in the transaction that decides,
// once the commission rows are locked. The lock waits for anyone saving a record of these buyers and holds the next one back until this commits, and each
// query here is its own statement, so under READ COMMITTED it reads what those waits let in. A record not started yet cannot be known: it comes back later.
// The payment rows are locked before the commission rows, the order every Stripe event uses: an event that is still naming the buyer is waited for.
// The lines are chosen by a later statement, so a commission can appear in between. Its payment is not in what this returns, and settled says no to it:
// locking it then would be the wrong way round. The next try locks it.
const lockSales = async (db, commissions, values) => (await rows(db, `SELECT id FROM payments WHERE id IN (SELECT payment_id FROM commissions WHERE ${commissions}) ORDER BY id FOR SHARE`, values)).map(r => r.id);
async function settled(db, ids, sales) {
  for (const { who } of await rows(db, "SELECT DISTINCT p.email_hmac AS who FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.id=ANY($1::bigint[]) AND c.status<>'clawback_owed' AND p.email_hmac IS NOT NULL ORDER BY 1", [ids]))
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,3))', [who]);
  return first(db, `SELECT COALESCE(bool_or(c.payment_id<>ALL($2::bigint[]) OR EXISTS(SELECT 1 FROM sale_checks q WHERE q.email_hmac=p.email_hmac)),false) AS unread,COALESCE(bool_or(c.review_status='held'),false) AS held
    FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.id=ANY($1::bigint[]) AND c.status<>'clawback_owed'`, [ids, sales]);
}
const EVIDENCE_ID = "(SELECT max(a.id) FROM admin_audit a WHERE a.action IN ('sale order unclear','sale order recorded') AND a.target=c.id::text)";
// Sales whose order evidence is newer than the owner's last answer.
const UNANSWERED = `(SELECT max(a.id) FROM admin_audit a WHERE a.action='sale order unclear' AND a.target=c.id::text) >
  COALESCE((SELECT max(a.id) FROM admin_audit a WHERE a.action IN ('commission approve','commission void','commission keep') AND a.target=c.id::text),0)`;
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
    const touches = await saleTouches(db, payment.id, { creatorId: existing?.creator_id, windowMs: t.windowMs, selfHold });
    // Today's rule: the last one recorded at or before the second Stripe stamped. One recorded after it earns nothing by itself (Unattributed sales shows it).
    const touch = touches.find(x => x.recorded && (existing || x.basis === 'sign-up')); // a commission older code credited from a click stays
    // A creator buying through their own link earns nothing (no touch is found), so the sale stays unattributed.
    if (existing && !touch) { await db.query("UPDATE payments SET status='needs_review' WHERE id=$1", [payment.id]); return false; }
    // The rate is the override in force when the sale happened, fixed on the row; the amount is set below from it.
    if (!existing && touch) {
      const flags = await reviewFlags(db, payment, touch.creator_id);
      // Nothing proves the click came before the payment, so by default the owner decides (setting unproven_order).
      // Someone used a browser of theirs to click another creator after that sign-up. Who, and who should get the sale (owner decision C1), is not settled here.
      if (!flags.includes('click_unclear') && touches.slice(0, touches.indexOf(touch)).some(x => x.basis !== 'sign-up' && String(x.creator_id) !== String(touch.creator_id))) flags.push('click_unclear');
      const hold = (await require('./links').settings(db)).unproven_order === 'hold';
      if (hold) flags.push('unclear_order');
      existing = await first(db, `INSERT INTO commissions(payment_id,creator_id,amount,ts,rate_bp,payable_at,review_status,flags)
        SELECT $1,id,0,$3,COALESCE((SELECT h.rate_bp FROM creator_rate_changes h WHERE h.creator_id=creators.id AND h.changed_at<=$3
          ORDER BY h.changed_at DESC,h.id DESC LIMIT 1),$4),$5,$6,$7 FROM creators WHERE id=$2 RETURNING *`,
      [payment.id, touch.creator_id, payment.ts, t.bp, new Date(+new Date(payment.ts) + t.holdMs), flags.length ? 'held' : 'clear', flags]);
      await logEvidence(db, hold ? 'sale order unclear' : 'sale order recorded', existing.id, existing.creator_id, await saleEvidence(db, payment));
    }
    created = !!existing;
  }
  if (!existing) return;
  if (existing.status === 'paid') {
    const reversed = refundReversal(Number(existing.amount), Number(payment.gross), reversalInput(payment));
    const settled = Number((await first(db, "SELECT COALESCE(-sum(amount),0) AS v FROM commissions WHERE payment_id=$1 AND status='clawback_owed' AND settled_at IS NOT NULL", [payment.id])).v);
    // The open line follows the reversal both ways: it grows with refunds and disputes, and goes when a dispute is won.
    // Won after the creator had already repaid it, the line turns positive and the next payout gives it back (DESIGN R-57).
    const owed = reversed - Number(existing.reversed_amount) - settled;
    if (owed) {
      const line = await first(db, `INSERT INTO commissions(payment_id,creator_id,amount,status,ts) VALUES($1,$2,$3,'clawback_owed',now())
      ON CONFLICT(payment_id) WHERE status='clawback_owed' AND settled_at IS NULL DO UPDATE SET amount=EXCLUDED.amount RETURNING xmax=0 AS added`, [payment.id, existing.creator_id, -owed]);
      if (owed < 0 && line.added) await db.query("INSERT INTO admin_audit(action,target,detail) VALUES('commission owed back to creator',$1,$2)", [String(existing.id), `${-owed} cents ${payment.currency}: the debt was settled, then the dispute was won`]);
    }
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
      estimated: !!payment.fee_pending, held: existing.review_status === 'held', available_on: new Date(existing.payable_at || +new Date(payment.ts) + t.holdMs).toISOString() };
    await emit(db, { type: 'sale.created', dedupeKey: `sale:${payment.id}`, creatorId: existing.creator_id, contactId, data, occurredAt: payment.ts });
    await emit(db, { type: 'commission.created', dedupeKey: `commission:${cid}`, creatorId: existing.creator_id, contactId, data, occurredAt: payment.ts });
  }
}
// Why a new commission waits for the owner (spec 7.5): the sign-up flags that apply to this buyer and creator, the creator buying for themselves, a paused creator.
// Any flag holds the commission; it is never payable until the owner approves or voids it.
async function reviewFlags(db, payment, creatorId) {
  const flags = new Set();
  const reg = payment.email_hmac && await first(db, 'SELECT flags FROM registrations WHERE email_hmac=$1 AND creator_id=$2 ORDER BY ts DESC,id DESC LIMIT 1', [payment.email_hmac, creatorId]);
  // shared_click is settled before this: such a sign-up has a creator only because the owner credited it, or another creator's code did.
  for (const f of reg?.flags || []) if (!['shared_click', 'click_unclear'].includes(f)) flags.add(f);
  // Nobody knew which click came last at their sign-up. Held whatever the setting, unless the owner gave that sign-up to this same creator.
  if (payment.email_hmac && await first(db, "SELECT 1 AS x FROM registrations WHERE email_hmac=$1 AND 'click_unclear'=ANY(flags) AND creator_id IS DISTINCT FROM $2 LIMIT 1", [payment.email_hmac, creatorId])) flags.add('click_unclear');
  const c = await first(db, 'SELECT email_hmac,paused_at FROM creators WHERE id=$1', [creatorId]);
  if (c.paused_at) flags.add('creator_paused');
  if (payment.email_hmac && c.email_hmac === payment.email_hmac) flags.add('self_referral');
  return [...flags];
}
// Owner decision on a held commission (M8, M9, R5). Approve makes it payable at once if its date has passed. Void reverses all of it, whatever its state.
// seen: the newest evidence entry on the owner's page. An answer given before a newer one arrived does not count for it.
const reviewCommission = async (pool, id, decision, reason, actor, seen) => {
  if (!['approve', 'void', 'keep'].includes(decision)) fail(400, 'Choose approve or void.');
  const why = typeof reason === 'string' ? reason.trim() : '';
  if (!why || why.length > 200) fail(400, 'Give a reason of up to 200 characters.');
  await recheckOrder(pool, undefined, { commissionId: id });
  return transaction(pool, async db => {
  // Locked first, read second: a query that waits for a lock still reads other tables as they were before the wait.
  const sales = await lockSales(db, 'id=$1', [id]);
  if (!await first(db, "SELECT id FROM commissions WHERE id=$1 AND status<>'clawback_owed' FOR UPDATE", [id])) fail(404);
  if ((await settled(db, [id], sales)).unread) fail(409, 'New records are being read for this sale. Try again in a minute.');
  const c = await first(db, `SELECT c.*,${UNANSWERED} AS unanswered,${EVIDENCE_ID} AS evidence_id FROM commissions c WHERE id=$1`, [id]);
  if (seen !== undefined && Number(c.evidence_id || 0) > Number(seen || 0)) fail(409, 'New records came in for this sale. Read them, then answer.');
  // keep: a click turned up after this sale was decided or paid, the owner has seen it, and nothing changes.
  if (decision === 'keep') {
    if (c.review_status === 'held' || !c.unanswered) fail(409, 'There is nothing new to answer on this commission.');
    return db.query("INSERT INTO admin_audit(action,target,detail) VALUES('commission keep',$1,$2)", [String(id), `${actor}: ${why}`.slice(0, 500)]);
  }
  if (c.review_status !== 'held') fail(409, 'Only a held commission can be reviewed.');
  if (c.status === 'paid') fail(409, 'This commission is already paid.');
  if (decision === 'void') await db.query("UPDATE commissions SET review_status='voided',review_reason=$2,reversed_amount=amount,status='reversed' WHERE id=$1", [id, why]);
  else await db.query("UPDATE commissions SET review_status='approved',review_reason=$2 WHERE id=$1", [id, why]);
  await db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', [`commission ${decision}`, String(id), `${actor}: ${why}`.slice(0, 500)]);
  await require('./links').logChange(db, { entity: 'commission_review', id, ref: `commission ${id}`, before: { review_status: 'held', flags: c.flags }, after: { review_status: decision === 'void' ? 'voided' : 'approved', reason: why }, actor });
  await require('./platform').events.emit(db, { type: 'commission.updated', dedupeKey: `commission:${id}:${decision}`, creatorId: c.creator_id, data: { commission_id: Number(id), review_status: decision === 'void' ? 'voided' : 'approved' } });
  await require('../engine/attribution/shadow').afterPayment(db, null, c.payment_id);
  });
};
async function reportSale(db, system, paymentId, opts) {
  await db.query('SAVEPOINT report_sale');
  try { await require('./tracking').attributeSale(db, system, paymentId, opts); await db.query('RELEASE SAVEPOINT report_sale'); }
  catch { await db.query('ROLLBACK TO SAVEPOINT report_sale'); system.log?.('stripe: sale attribution failed'); }
}
// Each event is applied once. Its times are kept exactly as Stripe sent them.
const at = s => Number.isSafeInteger(s) && s > 0 ? new Date(s * 1000) : null;
const newEvent = (db, event, received, chargeId, chargeCreated) => first(db, `INSERT INTO stripe_events(id,type,received_at,charge_id,event_created,charge_created) VALUES($1,$2,$3,$4,$5,$6)
  ON CONFLICT DO NOTHING RETURNING id`, [event.id, event.type, received, chargeId, at(event.created), at(chargeCreated)]);
// Now, on the clock that stamps clicks, before any lookup or lock can delay it. Text, because a JS date drops the microseconds.
const receipt = async pool => (await first(pool, 'SELECT clock_timestamp()::text AS at')).at;
async function handleStripe(pool, event, env, privacy, log) {
  if (!event || typeof event.id !== 'string' || !event.id || typeof event.type !== 'string') fail(400);
  if (event.type.startsWith('charge.dispute.')) return handleDispute(pool, event, log);
  if (!['charge.succeeded', 'charge.refunded', 'charge.captured'].includes(event.type)) return;
  // Only money that was taken is a sale: not a pending or failed charge, nor a card hold that was never captured (its charge.captured comes later).
  const o = event.data?.object;
  if (o?.captured === false || typeof o?.status === 'string' && o.status !== 'succeeded') return log('stripe: charge not paid, ignored');
  const received = await receipt(pool);
  // Validate signed event amounts before any external read.
  chargeData(event.data?.object, env, privacy);
  const charge = await enrichCharge(event.data.object, env, log), data = chargeData(charge, env, privacy);
  if (!data) return;
  await transaction(pool, async db => {
    if (!await newEvent(db, event, received, charge.id, charge.created)) return;
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [charge.id]);
    const saved = await first(db, `INSERT INTO payments(stripe_charge_id,stripe_payment_intent_id,stripe_balance_transaction_id,email_hmac,gross,fee,net,currency,ts,refunded_amount,fee_pending,product_unverified,status)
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
    const payment = await withDisputes(db, charge.id) || saved;
    // Reporting only (spec 3.4): first and last touch on the sale, before syncCommission so sale.created carries the contact.
    // It never reads or writes commissions; a savepoint keeps a reporting failure from losing the payment.
    await reportSale(db, { pool, privacy, env, log }, payment.id, { cookieId: charge.metadata?.ca_cid });
    await syncCommission(db, payment);
    if (data.unverified) log('stripe: product needs review');
    if (!data.email) log('stripe: no matching email; payment saved without attribution');
  });
}
// A dispute withdraws the disputed amount; it reverses the commission (or claws it back once paid) until the dispute is won.
// The newest event by Stripe's own time counts, whatever order they arrive in. In the same second a closed dispute stays closed, and lost beats won: no money moves on a guess.
const RETURNED = "(status='won' OR status LIKE 'warning\\_%')"; // inquiries (warning_*) move no money; a won dispute returns it
const withDisputes = (db, chargeId) => first(db, `UPDATE payments p SET disputed_amount=LEAST(p.gross,x.v)
  FROM (SELECT sum(CASE WHEN ${RETURNED} THEN 0 ELSE amount END) AS v FROM stripe_disputes WHERE charge_id=$1) x WHERE p.stripe_charge_id=$1 AND x.v IS NOT NULL RETURNING p.*`, [chargeId]);
async function handleDispute(pool, event, log) {
  const d = event.data?.object, chargeId = id(d?.charge);
  if (!d || typeof d.id !== 'string' || !d.id.startsWith('dp_') || !Number.isSafeInteger(d.amount) || d.amount < 0 || typeof d.status !== 'string' ||
    typeof chargeId !== 'string' || !chargeId.startsWith('ch_')) fail(400);
  const received = await receipt(pool);
  await transaction(pool, async db => {
    if (!await newEvent(db, event, received, chargeId)) return;
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [chargeId]);
    await db.query(`INSERT INTO stripe_disputes AS d(id,charge_id,amount,status,event_created) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(id) DO UPDATE SET amount=EXCLUDED.amount,status=EXCLUDED.status,event_created=EXCLUDED.event_created
      WHERE d.event_created IS NULL OR EXCLUDED.event_created IS NULL OR EXCLUDED.event_created>d.event_created
        OR EXCLUDED.event_created=d.event_created AND (d.status NOT IN ('won','lost','warning_closed') OR EXCLUDED.status='lost')`, [d.id, chargeId, d.amount, d.status, at(event.created)]);
    const payment = await withDisputes(db, chargeId);
    if (!payment) return log('stripe: dispute for an unknown charge, kept until the charge arrives');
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
module.exports = { clock, handleStripe, chargeData, approvePayment, reconcileFees, reportSale, reviewCommission, recheckOrder, lockSales, settled, saleEvidence, logEvidence, UNANSWERED, EVIDENCE_ID };
