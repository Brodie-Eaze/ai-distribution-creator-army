// Commission lifecycle, payout requests and payout details. The system records payouts; it never moves money.
const crypto = require('node:crypto');
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const { HOLD } = require('./rules');
const { checkPassword } = require('./hub');

// pending: inside the hold window or fees unconfirmed. available: window passed, not yet paid. paid. reversed: refund or chargeback.
function commissionState(r, now = Date.now()) {
  if (r.status === 'clawback_owed' || r.status === 'reversed') return 'reversed';
  if (r.status === 'paid') return 'paid';
  if (r.review_status === 'voided') return 'reversed';
  // Inside an open payout request: already asked for, so it is not available to ask for again.
  if (r.payout_request_id) return 'requested';
  // Payable needs a clear review as well as the date: a held commission never becomes payable on its own (spec 1.6).
  return !r.fee_pending && r.payment_status === 'seat' && r.review_status !== 'held' && +availableOn(r) <= +now ? 'available' : 'pending';
}
// The exact lines a payout covers, as a short key ('c' commission, 'e' content earning). Pay forms carry it so Record as paid
// refuses when any line changed since the page loaded, even if the total did not (two changes that cancel out).
const lineKey = ids => crypto.createHash('sha256').update(ids.map(String).sort().join(',')).digest('base64url').slice(0, 22);
const lineId = (r, content = r.content) => (content ? 'e' : 'c') + r.id;
// The lines a payout covered, for its audit entry: how a line damaged later is identified (docs/engineering/runbooks/wrong-payout.md).
const covers = list => 'lines ' + list.map(r => lineId(r)).sort().join(' ');
const availableOn = r => new Date(r.payable_at || +new Date(r.payment_ts) + HOLD);
const commissionRows = (db, creatorId) => rows(db, `SELECT c.id,c.status,c.amount,c.reversed_amount,c.reversed_at,c.ts,c.paid_at,c.settled_at,c.payout_request_id,c.rate_bp,c.review_status,c.payable_at,c.flags,
  p.id AS payment_id,p.gross,p.fee,p.net,p.refunded_amount,p.currency,p.fee_pending,p.status AS payment_status,p.ts AS payment_ts,r.reference
  FROM commissions c JOIN payments p ON p.id=c.payment_id LEFT JOIN payout_requests r ON r.id=c.payout_request_id AND r.status='paid'
  WHERE c.creator_id=$1 AND (p.status='seat' OR c.status IN ('paid','clawback_owed')) ORDER BY c.ts DESC,c.id DESC`, [creatorId]);

// Content rewards lines: payable 14 days after they were added (HOLD), only while the post is approved and not flagged.
function contentState(r, now = Date.now()) {
  if (r.status === 'clawback_owed' || r.status === 'reversed') return 'reversed';
  if (r.status === 'paid') return 'paid';
  if (r.payout_request_id) return 'requested';
  return r.sub_status === 'approved' && !r.flagged_at && +new Date(r.ts) + HOLD <= +now ? 'available' : 'pending';
}
const contentRows = (db, creatorId) => rows(db, `SELECT e.id,e.submission_id,e.campaign_id,e.status,e.amount,e.reversed_amount,e.capped,e.currency,e.ts,e.paid_at,e.settled_at,e.payout_request_id,
  s.flagged_at,s.status AS sub_status,k.title AS campaign,r.reference
  FROM content_earnings e JOIN content_submissions s ON s.id=e.submission_id JOIN content_campaigns k ON k.id=e.campaign_id
  LEFT JOIN payout_requests r ON r.id=e.payout_request_id AND r.status='paid' WHERE e.creator_id=$1 ORDER BY e.ts DESC,e.id DESC`, [creatorId]);

// One line per sale, and a separate negative line for each reversal. No buyer identity is selected.
// Content lines follow with kind 'content'; a content reversal is its own negative line marked content.
function lines(list, now = Date.now(), content = []) {
  const out = [];
  for (const r of list) {
    const sale = { commission_id: r.id, payment_id: r.payment_id, date: r.payment_ts, currency: r.currency, gross: Number(r.gross), fee: Number(r.fee), net: Number(r.net),
      refunded: Number(r.refunded_amount), fee_pending: r.fee_pending, rate_bp: r.rate_bp };
    // Above zero: repaid, then the dispute was won, so it is theirs again.
    if (r.status === 'clawback_owed' && r.amount > 0) { out.push({ ...sale, kind: 'returned', state: r.settled_at ? 'paid' : r.payout_request_id ? 'requested' : 'available', amount: Number(r.amount), date: r.ts, available_on: null }); continue; }
    if (r.status === 'clawback_owed') { out.push({ ...sale, kind: 'reversal', state: 'reversed', amount: Number(r.amount), date: r.ts, owed: !r.settled_at }); continue; }
    const state = commissionState(r, now);
    const held = state === 'pending' && r.review_status === 'held';
    out.push({ ...sale, kind: 'sale', state, amount: Number(r.amount), paid_at: r.paid_at, reference: r.reference, held, available_on: state === 'pending' && !held ? availableOn(r) : null });
    if (Number(r.reversed_amount)) out.push({ ...sale, kind: 'reversal', state: 'reversed', amount: -Number(r.reversed_amount), date: r.reversed_at || r.ts });
  }
  for (const r of content) {
    const base = { content: true, campaign: r.campaign, submission_id: r.submission_id, currency: r.currency, capped: r.capped };
    if (r.status === 'clawback_owed') { out.push({ ...base, kind: 'reversal', state: 'reversed', amount: Number(r.amount), date: r.ts, owed: !r.settled_at }); continue; }
    const state = contentState(r, now);
    out.push({ ...base, kind: 'content', state, amount: Number(r.amount), date: r.ts, paid_at: r.paid_at, reference: r.reference, held: !!r.flagged_at,
      available_on: state === 'pending' ? new Date(+new Date(r.ts) + HOLD) : null });
    if (Number(r.reversed_amount)) out.push({ ...base, kind: 'reversal', state: 'reversed', amount: -Number(r.reversed_amount), date: r.ts });
  }
  return out;
}
// AUD totals in cents. Seats are sold in AUD; other currencies stay in the ledger only.
function totals(list, now = Date.now(), content = []) {
  // requested: inside an open payout request. review: pending because the owner holds the sale for review (also counted in pending).
  const t = { pending: 0, available: 0, requested: 0, paid: 0, owed: 0, review: 0, next: null };
  for (const r of list) {
    if (r.currency !== 'aud') continue;
    // A settled clawback was netted from a payout or recovered, so it reduces what was paid.
    if (r.status === 'clawback_owed') { if (r.settled_at) t.paid += Number(r.amount); else if (r.amount > 0) t[r.payout_request_id ? 'requested' : 'available'] += Number(r.amount); else t.owed -= Number(r.amount); continue; }
    const s = commissionState(r, now), v = Number(r.amount) - Number(r.reversed_amount);
    if (s !== 'reversed') t[s] += v;
    if (s === 'pending' && r.review_status === 'held') t.review += v;
    // Fee-pending rows wait on Stripe, not the calendar, so they set no date.
    if (s === 'pending' && !r.fee_pending && r.payment_status === 'seat' && r.review_status !== 'held' && (!t.next || availableOn(r) < t.next)) t.next = availableOn(r);
  }
  for (const r of content) {
    if (r.status === 'clawback_owed') { if (r.settled_at) t.paid += Number(r.amount); else t.owed -= Number(r.amount); continue; }
    const s = contentState(r, now), v = Number(r.amount) - Number(r.reversed_amount), on = new Date(+new Date(r.ts) + HOLD);
    if (s !== 'reversed') t[s] += v;
    if (s === 'pending' && r.sub_status === 'approved' && !r.flagged_at && (!t.next || on < t.next)) t.next = on;
  }
  return t;
}
// The payout minimum (Settings, terms) and the one sentence every screen shows when the amount is under it.
const minimumCents = async db => require('./agreement').minimum((await first(db, "SELECT value FROM platform_settings WHERE key='payout_minimum_cents'"))?.value);
const aud = v => (v / 100).toLocaleString('en-AU', { style: 'currency', currency: 'AUD' });
// amount is net of what the creator owes back; owing says so, since it is then less than the ready figure shown elsewhere.
const belowMinimum = (amount, min, owing = false) => amount > 0 && amount < min ? `Payouts start at ${aud(min)}. You have ${aud(amount)} ready${owing ? ' after what you owe' : ''}.` : '';
async function earnings(pool, creator, now = Date.now()) {
  const [list, content] = await Promise.all([commissionRows(pool, creator.id), contentRows(pool, creator.id)]);
  const open = await first(pool, "SELECT * FROM payout_requests WHERE creator_id=$1 AND status='requested'", [creator.id]);
  const history = await rows(pool, "SELECT * FROM payout_requests WHERE creator_id=$1 AND status<>'requested' ORDER BY requested_at DESC,id DESC LIMIT 20", [creator.id]);
  const t = totals(list, now, content), details = !!creator.payout_details_enc;
  const unsettled = r => r.status === 'clawback_owed' && !r.settled_at && !r.payout_request_id;
  const payKey = lineKey([...list.filter(r => r.currency === 'aud' && (unsettled(r) || (r.status === 'pending' && commissionState(r, now) === 'available'))).map(r => lineId(r, false)),
    ...content.filter(r => unsettled(r) || (r.status === 'pending' && contentState(r, now) === 'available')).map(r => lineId(r, true))]);
  // The terms in force now (rate, click window, hold): every screen that explains commission reads them from here.
  const terms = await require('../engine/attribution/terms').at(pool, new Date(now));
  const minimum = await minimumCents(pool), short = belowMinimum(t.available - t.owed, minimum, t.owed > 0);
  return { totals: t, lines: lines(list, now, content), open, history, details, canRequest: t.available > t.owed && !short && details && !open, terms, payKey, minimum, short };
}

const text = (v, max, message) => { const t = typeof v === 'string' ? v.trim() : ''; if (!t || t.length > max || /[\u0000-\u001f\u007f]/.test(t)) fail(400, message); return t; };
const reference = v => text(v, 120, 'Enter the transfer reference.');

// Where the money goes, fixed on the payout record: method, last 3 digits and a hash of the ciphertext.
const destination = c => [c.payout_method, c.payout_last3, c.payout_details_enc ? crypto.createHash('sha256').update(c.payout_details_enc).digest('hex') : null];
// NO KEY: payouts still wait for each other, but this creator's clicks and sign-ups, which refer to the row, do not wait for a payout.
const lockCreator = (db, id) => first(db, 'SELECT id,payout_details_enc,payout_method,payout_last3 FROM creators WHERE id=$1 FOR NO KEY UPDATE', [id]);
// Open clawbacks not yet tied to a payout. They are netted against the next payout in the same currency.
const openClawbacks = (db, creatorId) => rows(db, `SELECT c.id,c.amount AS v,p.currency FROM commissions c JOIN payments p ON p.id=c.payment_id
  WHERE c.creator_id=$1 AND c.status='clawback_owed' AND c.settled_at IS NULL AND c.payout_request_id IS NULL FOR UPDATE OF c`, [creatorId]);
// A paid payout is the owner's record of a transfer they made (the app moves no money), and it still adds up to its settled lines. If a line was damaged since (a bad restore, a hand edit) it could
// look unpaid, so nothing more is paid to this creator until that is put right. Call it once the creator row is locked.
// Its audit entry also names the lines, so one swapped for another of the same amount is noticed, and an entry that is garbled or contradicts another is refused.
// Entries in the older format name none. Those payouts are checked by total only, which a swap passes: tracking-reconcile counts them as payoutsUnverified until
// someone adds a 'payout lines confirmed' entry that says what outside evidence it rests on (runbook wrong-payout.md). They are not protected against a swap.
async function paidOnce(db, creatorId) {
  const list = [...await commissionRows(db, creatorId), ...(await contentRows(db, creatorId)).map(r => ({ ...r, content: true }))];
  const sent = await rows(db, "SELECT id,amount_cents FROM payout_requests WHERE creator_id=$1 AND status='paid'", [creatorId]), told = {};
  for (const a of await rows(db, "SELECT action,target,detail FROM admin_audit WHERE (action='pay all recorded' AND target=$1 OR action IN ('payout request marked paid','payout lines confirmed') AND target=ANY($2)) AND detail LIKE CASE action WHEN 'payout lines confirmed' THEN 'evidence %: lines %' ELSE '%lines %' END", [String(creatorId), sent.map(q => String(q.id))]))
    (told[a.action === 'pay all recorded' ? a.detail.match(/^payout (\d+):/)?.[1] : a.target] ||= []).push(a.detail.slice(a.detail.indexOf('lines ')));
  const wrong = q => { const of = list.filter(l => String(l.payout_request_id) === String(q.id) && (l.status === 'paid' || l.settled_at));
    return of.reduce((n, l) => n + Number(l.amount) - Number(l.reversed_amount), 0) !== Number(q.amount_cents) || told[q.id]?.some(x => x !== covers(of)); };
  if (list.some(l => l.status === 'pending' && l.paid_at) || sent.some(wrong))
    fail(409, 'An earlier payout needs checking before anything more is paid. Nothing was recorded.');
}
// Links rows to a payout only if nobody else has taken them since they were read.
async function link(db, reqId, ids) {
  const r = await db.query(`UPDATE commissions SET payout_request_id=$1 WHERE id=ANY($2::bigint[]) AND payout_request_id IS NULL
    AND (status='pending' OR (status='clawback_owed' AND settled_at IS NULL))`, [reqId, ids]);
  if (r.rowCount !== ids.length) fail(409, 'The amounts changed. Try again.');
}
// Content lines: open clawbacks, and pending lines whose post is still approved and not flagged.
const openContentClawbacks = (db, creatorId) => rows(db, `SELECT id,amount AS v FROM content_earnings
  WHERE creator_id=$1 AND status='clawback_owed' AND settled_at IS NULL AND payout_request_id IS NULL FOR UPDATE`, [creatorId]);
async function linkContent(db, reqId, ids) {
  if (!ids.length) return;
  const r = await db.query(`UPDATE content_earnings e SET payout_request_id=$1 WHERE e.id=ANY($2::bigint[]) AND e.payout_request_id IS NULL
    AND ((e.status='pending' AND EXISTS(SELECT 1 FROM content_submissions s WHERE s.id=e.submission_id AND s.status='approved' AND s.flagged_at IS NULL))
      OR (e.status='clawback_owed' AND e.settled_at IS NULL))`, [reqId, ids]);
  if (r.rowCount !== ids.length) fail(409, 'The amounts changed. Try again.');
}
// A settled content clawback means the money came back, so the campaign's spend drops by it.
async function settleContent(db, where, values) {
  const done = await rows(db, `UPDATE content_earnings SET settled_at=now() WHERE status='clawback_owed' AND settled_at IS NULL AND ${where} RETURNING campaign_id,amount`, values);
  for (const r of done) await db.query('UPDATE content_campaigns SET spent_cents=spent_cents+$2,updated_at=now() WHERE id=$1', [r.campaign_id, Number(r.amount)]);
  return done.length;
}
// Campaign rows are locked before earning lines, the same order accrual and rejection use, so a payout and a reject cannot deadlock.
const lockContentCampaigns = (db, where, values) => db.query(`SELECT id FROM content_campaigns WHERE id IN (SELECT campaign_id FROM content_earnings WHERE ${where}) ORDER BY id FOR UPDATE`, values);
const payContent = (db, reqId) => db.query("UPDATE content_earnings SET status='paid',paid_at=now() WHERE payout_request_id=$1 AND status='pending'", [reqId]);

// Money leaves only on records that were read. New ones for these buyers are read first, then each payout checks again under their lock.
const readRecords = (pool, creatorId) => require('./payments').recheckOrder(pool, undefined, { creatorId });
async function allRead(db, ids, sales) {
  const s = await require('./payments').settled(db, ids, sales);
  if (s.unread || s.held) fail(409, 'We are still checking one of these. Try again in a minute.');
}

async function requestPayout(pool, creatorId, now = Date.now()) {
  await readRecords(pool, creatorId);
  return transaction(pool, async db => {
    // The creator row lock serialises this with payAll and saveDetails.
    const c = await lockCreator(db, creatorId);
    if (!c) fail(404);
    await paidOnce(db, creatorId);
    const sales = await require('./payments').lockSales(db, "creator_id=$1 AND status='pending'", [creatorId]);
    if (!c.payout_details_enc) fail(409, 'Add your payout details in Settings first.');
    if (await first(db, "SELECT id FROM payout_requests WHERE creator_id=$1 AND status='requested'", [creatorId])) fail(409, 'You already have a payout request open.');
    const ready = (await commissionRows(db, creatorId)).filter(r => r.currency === 'aud' && !r.payout_request_id && commissionState(r, now) === 'available');
    const owed = (await openClawbacks(db, creatorId)).filter(r => r.currency === 'aud');
    const cReady = (await contentRows(db, creatorId)).filter(r => !r.payout_request_id && contentState(r, now) === 'available'), cOwed = await openContentClawbacks(db, creatorId);
    const amount = [...ready, ...cReady].reduce((n, r) => n + Number(r.amount) - Number(r.reversed_amount), 0) + [...owed, ...cOwed].reduce((n, r) => n + Number(r.v), 0);
    if (amount <= 0) fail(409, (owed.length || cOwed.length) && (ready.length || cReady.length) ? 'What you owe back is more than what is available.' : 'Nothing is available to pay out yet.');
    const short = belowMinimum(amount, await minimumCents(db), owed.length + cOwed.length > 0);
    if (short) fail(409, short);
    const req = await first(db, 'INSERT INTO payout_requests(creator_id,amount_cents,payout_method,payout_last3,details_hash) VALUES($1,$2,$3,$4,$5) RETURNING *', [creatorId, amount, ...destination(c)]);
    await link(db, req.id, [...ready, ...owed].map(r => r.id));
    await allRead(db, ready.map(r => r.id), sales);
    await linkContent(db, req.id, [...cReady, ...cOwed].map(r => r.id));
    return req;
  });
}
// Marks the request and every commission it covers paid in one transaction, with the audit row.
async function markPaid(pool, id, ref) {
  const value = reference(ref), of = await first(pool, 'SELECT creator_id FROM payout_requests WHERE id=$1', [id]);
  if (of) await readRecords(pool, of.creator_id);
  await transaction(pool, async db => {
    const req = await first(db, 'SELECT * FROM payout_requests WHERE id=$1 FOR UPDATE', [id]);
    if (!req) fail(404);
    if (req.status !== 'requested') fail(409, 'This request is already closed.');
    const c = await lockCreator(db, req.creator_id);
    await paidOnce(db, req.creator_id);
    const sales = await require('./payments').lockSales(db, "payout_request_id=$1 AND status='pending'", [id]);
    await lockContentCampaigns(db, 'payout_request_id=$1', [id]);
    if (destination(c)[2] !== req.details_hash) fail(409, 'The payout details changed after this request. Use Cancel on this request in Payouts so the creator can request again.');
    // A base line is live only while its payment is still a seat sale; a refund or dispute under review blocks the payout.
    const covered = [...await rows(db, `SELECT c.id,c.status,c.amount,c.reversed_amount,c.settled_at,(c.status<>'pending' OR p.status='seat') AS live
      FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.payout_request_id=$1 FOR UPDATE OF c`, [id]),
      ...await rows(db, `SELECT e.id,true AS content,e.status,e.amount,e.reversed_amount,e.settled_at,(s.status='approved' AND s.flagged_at IS NULL) AS live
        FROM content_earnings e JOIN content_submissions s ON s.id=e.submission_id WHERE e.payout_request_id=$1 FOR UPDATE OF e`, [id])];
    const sum = covered.reduce((n, c) => n + Number(c.amount) - Number(c.reversed_amount), 0);
    if (!covered.length || covered.some(c => !(c.status === 'pending' && c.live) && !(c.status === 'clawback_owed' && !c.settled_at)) || sum !== Number(req.amount_cents))
      fail(409, 'The amounts changed after this request. Use Cancel on this request in Payouts so the creator can request again.');
    const read = await require('./payments').settled(db, (await rows(db, "SELECT id FROM commissions WHERE payout_request_id=$1 AND status='pending'", [id])).map(r => r.id), sales);
    if (read.held) fail(409, 'New click records came in for a sale in this request. Answer it in Review sales first, or cancel this request.');
    if (read.unread) fail(409, 'We are still checking one of these. Try again in a minute.');
    await db.query("UPDATE commissions SET status='paid',paid_at=now() WHERE payout_request_id=$1 AND status='pending'", [id]);
    await db.query("UPDATE commissions SET settled_at=now() WHERE payout_request_id=$1 AND status='clawback_owed'", [id]);
    await payContent(db, id); await settleContent(db, 'payout_request_id=$1', [id]);
    await db.query("UPDATE payout_requests SET status='paid',paid_at=now(),reference=$2,paid_by='owner' WHERE id=$1", [id, value]);
    await require('../engine/attribution/shadow').afterPayments(db, null, (await rows(db, 'SELECT payment_id FROM commissions WHERE payout_request_id=$1', [id])).map(r => r.payment_id));
    await db.query("INSERT INTO admin_audit(action,target,detail) VALUES('payout request marked paid',$1,$2)", [String(id), covers(covered)]);
  });
}
async function cancel(pool, id, why) {
  const reason = text(why, 300, 'Give a reason for cancelling.');
  await transaction(pool, async db => {
    const req = await first(db, "UPDATE payout_requests SET status='cancelled',cancel_reason=$2,cancelled_at=now() WHERE id=$1 AND status='requested' RETURNING id", [id, reason]);
    if (!req) fail(409, 'This request is already closed.');
    await db.query("UPDATE commissions SET payout_request_id=NULL WHERE payout_request_id=$1 AND (status='pending' OR (status='clawback_owed' AND settled_at IS NULL))", [id]);
    await db.query("UPDATE content_earnings SET payout_request_id=NULL WHERE payout_request_id=$1 AND (status='pending' OR (status='clawback_owed' AND settled_at IS NULL))", [id]);
    await db.query("INSERT INTO admin_audit(action,target) VALUES('payout request cancelled',$1)", [String(id)]);
  });
}
// Owner-initiated payout of every available line (same commissionState/contentState rule as requestPayout, so the hold applies) net of open clawbacks, one record per currency.
// hub.pendingPayouts shows the same set as "payable now"; keep the two filters identical.
// expect { amount, currency } is what the owner saw and sent: only that currency is recorded, and a different total is refused.
async function payAll(pool, creatorId, ref, now = Date.now(), expect = null) {
  const value = reference(ref);
  await readRecords(pool, creatorId);
  await transaction(pool, async db => {
    const c = await lockCreator(db, creatorId);
    if (!c) fail(404);
    await paidOnce(db, creatorId);
    const sales = await require('./payments').lockSales(db, "creator_id=$1 AND status='pending'", [creatorId]);
    if (await first(db, "SELECT id FROM payout_requests WHERE creator_id=$1 AND status='requested'", [creatorId]))
      fail(409, 'This creator has a payout request open. Mark that request paid instead.');
    await lockContentCampaigns(db, "creator_id=$1 AND payout_request_id IS NULL AND (status='pending' OR (status='clawback_owed' AND settled_at IS NULL))", [creatorId]);
    // review_status and payable_at go to commissionState: without them a held commission reads as clear and the hold date as sale + 14 days.
    const due = [...(await rows(db, `SELECT c.id,c.amount-c.reversed_amount AS v,p.currency,c.status,c.review_status,c.payable_at,p.fee_pending,p.status AS payment_status,p.ts AS payment_ts
      FROM commissions c JOIN payments p ON p.id=c.payment_id
      WHERE p.status='seat' AND c.creator_id=$1 AND c.status='pending' AND c.payout_request_id IS NULL FOR UPDATE OF c`, [creatorId])).filter(r => commissionState(r, now) === 'available'),
      ...(await openClawbacks(db, creatorId)).map(r => ({ ...r, status: 'clawback_owed' })),
      ...(await rows(db, `SELECT e.id,e.amount-e.reversed_amount AS v,'aud' AS currency,e.status,e.ts,s.status AS sub_status,s.flagged_at,true AS content
        FROM content_earnings e JOIN content_submissions s ON s.id=e.submission_id
        WHERE e.creator_id=$1 AND e.status='pending' AND e.payout_request_id IS NULL FOR UPDATE OF e`, [creatorId])).filter(r => contentState(r, now) === 'available'),
      ...(await openContentClawbacks(db, creatorId)).map(r => ({ ...r, currency: 'aud', status: 'clawback_owed', content: true }))];
    await allRead(db, due.filter(r => !r.content && r.status === 'pending').map(r => r.id), sales);
    if (expect) {
      const mine = due.filter(r => r.currency === expect.currency), amount = mine.reduce((n, r) => n + Number(r.v), 0);
      if (amount !== Number(expect.amount)) fail(409, `The amount changed to ${(amount / 100).toLocaleString('en-AU', { style: 'currency', currency: String(expect.currency).toUpperCase() })}. Reload Payouts and check before you record.`);
      if (lineKey(mine.map(r => lineId(r))) !== expect.lines) fail(409, 'The lines to pay changed since the page loaded. Reload Payouts and check before you record.');
    }
    // The minimum is in A$, so it applies to AUD only. Without expect, a short group is skipped so the other currencies are still recorded.
    const min = await minimumCents(db), short = amount => fail(409, `This is ${aud(amount)}, under the ${aud(min)} payout minimum. Nothing was recorded.`);
    let recorded = 0, skipped = 0;
    for (const currency of new Set(due.map(r => r.currency))) {
      if (expect && currency !== expect.currency) continue;
      const mine = due.filter(r => r.currency === currency), amount = mine.reduce((n, r) => n + Number(r.v), 0);
      if (amount <= 0) continue;
      if (currency === 'aud' && amount < min) { if (expect) short(amount); skipped = amount; continue; }
      recorded++;
      if (!c.payout_details_enc) fail(409, 'This creator has no payout details on file. Ask them to add them before you record a payout.');
      const req = await first(db, `INSERT INTO payout_requests(creator_id,amount_cents,currency,status,paid_at,reference,paid_by,payout_method,payout_last3,details_hash)
        VALUES($1,$2,$3,'paid',now(),$4,'owner',$5,$6,$7) RETURNING id`, [creatorId, amount, currency, value, ...destination(c)]);
      await link(db, req.id, mine.filter(r => !r.content).map(r => r.id));
      await linkContent(db, req.id, mine.filter(r => r.content).map(r => r.id));
      await db.query("UPDATE commissions SET status='paid',paid_at=now() WHERE payout_request_id=$1 AND status='pending'", [req.id]);
      await db.query("UPDATE commissions SET settled_at=now() WHERE payout_request_id=$1 AND status='clawback_owed'", [req.id]);
      await payContent(db, req.id); await settleContent(db, 'payout_request_id=$1', [req.id]);
      await db.query("INSERT INTO admin_audit(action,target,detail) VALUES('pay all recorded',$1,$2)", [String(creatorId), `payout ${req.id}: ${amount} cents ${currency}, ${covers(mine)}`]);
      await require('../engine/attribution/shadow').afterPayments(db, null, (await rows(db, 'SELECT payment_id FROM commissions WHERE payout_request_id=$1', [req.id])).map(r => r.payment_id));
    }
    if (!recorded && skipped) short(skipped);
  });
}
// The owner recovered what a creator owed back outside the app.
async function settleClawbacks(pool, creatorId) {
  await transaction(pool, async db => {
    const r = await db.query("UPDATE commissions SET settled_at=now() WHERE creator_id=$1 AND status='clawback_owed' AND amount<0 AND settled_at IS NULL AND payout_request_id IS NULL RETURNING payment_id", [creatorId]);
    await require('../engine/attribution/shadow').afterPayments(db, null, r.rows.map(x => x.payment_id));
    const n = await settleContent(db, 'creator_id=$1 AND payout_request_id IS NULL', [creatorId]);
    if (!r.rowCount && !n) fail(409, 'Nothing is owed back.');
    await db.query("INSERT INTO admin_audit(action,target) VALUES('clawbacks marked recovered',$1)", [String(creatorId)]);
  });
}
const requests = async store => (await rows(store.pool, `SELECT r.*,c.code,c.display_name FROM payout_requests r JOIN creators c ON c.id=r.creator_id
  ORDER BY (r.status='requested') DESC,r.requested_at DESC,r.id DESC LIMIT 200`)).map(r => store.decode(r));

// Payout details: encrypted with a context bound to the creator row; only the last 3 account digits are kept in clear.
const DETAILS = 'creators.payout_details';
const context = id => `${DETAILS}:${id}`;
// Changing where money goes needs the password when one is set, is refused while a request is open, and is audited.
async function saveDetails(store, creator, b, {emailVerified = false} = {}) {
  if (!emailVerified && creator.password_hash && !checkPassword(b.current || '', creator.password_hash)) fail(400, 'Enter your current password to change payout details.');
  const other = typeof b.other === 'string' ? b.other.trim() : '';
  let data;
  if (other && !b.bsb && !b.account_number) {
    if (other.length > 300) fail(400, 'Keep the other method under 300 characters.');
    data = { method: 'other', other };
  } else {
    const name = text(b.account_name, 80, 'Enter the account name.'), bsb = String(b.bsb || '').replace(/[\s-]/g, ''), account = String(b.account_number || '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(bsb)) fail(400, 'A BSB has 6 digits.');
    if (!/^\d{6,10}$/.test(account)) fail(400, 'An account number has 6 to 10 digits.');
    data = { method: 'bank', account_name: name, bsb, account_number: account };
  }
  await transaction(store.pool, async db => {
    if (!await lockCreator(db, creator.id)) fail(404);
    if (await first(db, "SELECT id FROM payout_requests WHERE creator_id=$1 AND status='requested'", [creator.id]))
      fail(409, 'You have a payout request open. Payout details can change once it is paid or cancelled.');
    await db.query('UPDATE creators SET payout_details_enc=$1,payout_method=$2,payout_last3=$3,payout_details_changed_at=now() WHERE id=$4',
      [store.privacy.encrypt(JSON.stringify(data), context(creator.id)), data.method, data.method === 'bank' ? data.account_number.slice(-3) : null, creator.id]);
    await db.query("INSERT INTO admin_audit(action,target) VALUES('payout details changed',$1)", [String(creator.id)]);
  });
}
const readDetails = (store, c) => c.payout_details_enc ? JSON.parse(store.privacy.decrypt(c.payout_details_enc, context(c.id))) : null;
const detailsLabel = c => !c.payout_details_enc ? '' : c.payout_method === 'bank' ? `Bank account ending ${c.payout_last3}` : 'Other method';

module.exports = { belowMinimum, minimumCents, contentState, contentRows, commissionState, availableOn, lineKey, lineId, commissionRows, lines, totals, earnings, requestPayout, markPaid, cancel, payAll, settleClawbacks, requests, saveDetails, readDetails, detailsLabel };
