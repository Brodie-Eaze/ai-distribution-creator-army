// Money that was recorded as paid is never offered or recorded again, even if its commission row is damaged afterwards (a bad restore, a hand edit, a bug).
// The record of what was paid is payout_requests: each paid one must still add up to its lines. Real webhook, review and payout functions, synthetic data.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const url = process.env.TEST_DATABASE_URL;

test('a commission is paid once', { skip: !url && 'needs TEST_DATABASE_URL' }, async t => {
  const { migrate } = require('../backend/lib/db'), { privacy } = require('../backend/lib/security'), { Store } = require('../backend/lib/store'), { cleanApplication } = require('../backend/lib/input');
  const { handleStripe, reviewCommission } = require('../backend/lib/payments'), payouts = require('../backend/lib/payouts'), { reconcile } = require('../scripts/tracking-reconcile'), signedUp = require('./signed-up');
  const env = { DATABASE_URL: 'x', DATA_KEY: 'ef'.repeat(32), HMAC_KEY: 'k'.repeat(48), ADMIN_PASSWORD: 'x'.repeat(12), PUBLIC_URL: 'http://localhost', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat' };
  const p = privacy(env), cases = [], it = (name, run) => cases.push([name, run]); let pool, store; const row = async (q, v) => (await pool.query(q, v)).rows[0];
  let n = 0;
  // Every case has a schema of its own, so nothing one leaves behind (the audit log is append-only) is seen by another.
  const alone = run => async t => {
    const schema = 'once_' + crypto.randomBytes(6).toString('hex'), root = new Pool({ connectionString: url, max: 1 }); await root.query(`CREATE SCHEMA ${schema}`); pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` }); store = new Store(pool, p, env);
    try { await migrate(pool); await pool.query("INSERT INTO platform_settings(key,value) VALUES('payout_minimum_cents','0')"); await run(t); } finally { await pool.end(); await root.query(`DROP SCHEMA ${schema} CASCADE`); await root.end(); }
  };
  const creator = async () => { const k = `cr${++n}`, c = (await store.approve((await store.apply(cleanApplication({ first_name: k, last_name: 'Creator', email: `${k}@example.test`, phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: `https://instagram.com/${k}`, audience: '1k to 10k' }] }), 'ip')).id)).creator; await payouts.saveDetails(store, c, { account_name: 'Test Name', bsb: '062000', account_number: '12345678' }); return c; };
  const sold = async c => { const ch = `ch_once_${++n}`, who = `buyer${n}@example.test`; await signedUp(pool, p, c.id, who, new Date(Date.now() - 864e5));
    await handleStripe(pool, { id: 'evt_' + ch, type: 'charge.succeeded', created: Math.floor(Date.now() / 1000), data: { object: { id: ch, amount: 99700, amount_refunded: 0, created: Math.floor(Date.now() / 1000) - 3600, currency: 'aud', receipt_email: who,
      metadata: { product_id: 'prod_seat' }, balance_transaction: { id: 't' + ch, fee: 2000, net: 97700, currency: 'aud' } } } }, env, p, () => {});
    const k = await row('SELECT c.id FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id=$1', [ch]); await reviewCommission(pool, k.id, 'approve', 'Asked the buyer', 'owner'); await pool.query("UPDATE commissions SET payable_at=now()-interval '1 day' WHERE id=$1", [k.id]); return k.id; };
  const out = async c => Number((await row("SELECT COALESCE(sum(amount_cents),0) v FROM payout_requests WHERE creator_id=$1 AND status='paid'", [c.id])).v);
  const owner = c => payouts.payAll(pool, c.id, 'TX'), asks = async c => payouts.markPaid(pool, (await payouts.requestPayout(pool, c.id)).id, 'TX2');
  // Only the safeguard's own refusal counts. Anything else, a missing detail or a broken fixture included, fails the test.
  const SAFEGUARD = /^An earlier payout needs checking before anything more is paid\. Nothing was recorded\.$/, refused = f => f.then(() => assert.fail('it was recorded'), e => { assert.deepEqual([e.status, SAFEGUARD.test(e.publicMessage || e.message)], [409, true], `refused for another reason: ${e.status} ${e.publicMessage || e.stack}`); });
  const bad = async () => (await reconcile(pool)).mismatches.filter(m => m.where.startsWith('payout ') || /^(commission|payout)\./.test(m.field)), raw = (sql, v) => pool.query(sql, v);
  const PATHS = [['the owner records a payout', owner], ['the creator asks and the owner marks it paid', asks]];
  const damage = { 'status only': "status='pending'", 'status and the link to its payout': "status='pending',payout_request_id=NULL", 'status and date': "status='pending',paid_at=NULL", 'status, link and date': "status='pending',payout_request_id=NULL,paid_at=NULL" };
  for (const [path, pay] of PATHS) {
    it(`undamaged, ${path}: a second sale is paid, and each line is on one payout`, async () => {
      const c = await creator(); await sold(c); await pay(c); await sold(c); await pay(c); assert.equal(await out(c), 9770); assert.deepEqual(await bad(), []);
      const again = await pay(c).then(() => null, e => e); assert.ok(!again || again.status === 409 && !SAFEGUARD.test(again.publicMessage), again?.stack); assert.equal(await out(c), 9770, 'a retry records nothing');
    });
    for (const [what, set] of Object.entries(damage)) for (const also of [false, true]) it(`${what} damaged, ${path}${also ? ', with a new sale waiting' : ''}: refused by the safeguard, seen by the check, and payable again once put right`, async () => {
      const c = await creator(), id = await sold(c); await pay(c); assert.equal(await out(c), 4885); if (also) await sold(c); assert.deepEqual(await bad(), []);
      const before = await row('SELECT * FROM payout_requests WHERE creator_id=$1', [c.id]); await raw(`UPDATE commissions SET ${set} WHERE id=$1`, [id]);
      // Two tabs at once, a retry, then the other way to pay.
      await Promise.all([refused(pay(c)), refused(pay(c))]); await refused(pay(c)); await refused(payouts.requestPayout(pool, c.id)); await refused(owner(c));
      assert.equal(await out(c), 4885); assert.deepEqual(await row('SELECT * FROM payout_requests WHERE creator_id=$1', [c.id]), before);
      assert.deepEqual((await bad()).filter(m => m.where === `payout ${before.id}`), [{ where: `payout ${before.id}`, field: 'payout.lines', raw: 0, app: 4885 }, { where: `payout ${before.id}`, field: 'payout.covers', raw: 'c' + id, app: 'none' }]);
      // The row no longer says what it was. The audit log does, and the repair uses only that.
      const told = (await row("SELECT detail FROM admin_audit WHERE (action='payout request marked paid' AND target=$1) OR (action='pay all recorded' AND detail LIKE 'payout '||$1||':%')", [String(before.id)])).detail; assert.deepEqual(told.match(/lines (.*)$/)[1].split(' '), ['c' + id]);
      await raw("UPDATE commissions SET status='paid',payout_request_id=$2,paid_at=$3 WHERE id=$1", [told.match(/lines c(\d+)$/)[1], before.id, before.paid_at]);
      assert.deepEqual(await bad(), []); if (also) await pay(c); assert.equal(await out(c), also ? 9770 : 4885); assert.deepEqual(await bad(), []);
    });
  }
  for (const [path, pay] of PATHS) it(`a paid line swapped for another of the same amount, ${path}: the totals agree, the audit log does not`, async () => {
    const c = await creator(), a = await sold(c); await pay(c); const b = await sold(c), q = await row('SELECT * FROM payout_requests WHERE creator_id=$1', [c.id]);
    await raw("UPDATE commissions SET status='pending',payout_request_id=NULL,paid_at=NULL WHERE id=$1", [a]); await raw("UPDATE commissions SET status='paid',payout_request_id=$2,paid_at=$3 WHERE id=$1", [b, q.id, q.paid_at]);
    await Promise.all([refused(pay(c)), refused(pay(c))]); await refused(owner(c)); assert.equal(await out(c), 4885); assert.deepEqual(await bad(), [{ where: `payout ${q.id}`, field: 'payout.covers', raw: 'c' + a, app: 'c' + b }]);
    await raw("UPDATE commissions SET status='paid',payout_request_id=$2,paid_at=$3 WHERE id=$1", [a, q.id, q.paid_at]); await raw("UPDATE commissions SET status='pending',payout_request_id=NULL,paid_at=NULL WHERE id=$1", [b]); assert.deepEqual(await bad(), []); await pay(c); assert.equal(await out(c), 9770); assert.deepEqual(await bad(), []);
  });
  // Two sales on one payout, recorded by the app, then the audit log as an older version, or a fault, would have left it. The log is append-only, so entries can only be added.
  const two = async () => { const c = await creator(), ids = [await sold(c), await sold(c)]; await owner(c); return { c, ids, q: await row('SELECT * FROM payout_requests WHERE creator_id=$1', [c.id]) }; };
  const audit = (target, detail, action) => raw('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', [action || 'payout lines confirmed', String(target), action ? detail : 'evidence bank TX 1, backup 1.dump: ' + detail]);
  // The same payout as an older version recorded it: its own row, lines, and an entry that names none.
  const older = async (entry = true) => { const c = await creator(), a = await sold(c), q = await row("INSERT INTO payout_requests(creator_id,amount_cents,status,paid_at,reference,paid_by) VALUES($1,4885,'paid',now(),'OLD','owner') RETURNING *", [c.id]);
    await raw("UPDATE commissions SET status='paid',payout_request_id=$2,paid_at=$3 WHERE id=$1", [a, q.id, q.paid_at]); if (entry) await audit(c.id, `payout ${q.id}: 4885 cents aud`, 'pay all recorded'); return { c, a, q }; };
  const unverified = async () => (await reconcile(pool)).notes.payoutsUnverified, swap = async (q, from, to) => { await raw("UPDATE commissions SET status='pending',payout_request_id=NULL,paid_at=NULL WHERE id=$1", [from]); await raw("UPDATE commissions SET status='paid',payout_request_id=$2,paid_at=$3 WHERE id=$1", [to, q.id, q.paid_at]); };
  it('changes that cancel out: one line dropped and the other doubled is refused; a cent moved between two lines pays nothing twice, and the check names both', async () => {
    const x = await two(); await raw("UPDATE commissions SET status='pending',payout_request_id=NULL,paid_at=NULL WHERE id=$1", [x.ids[0]]); await raw('UPDATE commissions SET amount=9770 WHERE id=$1', [x.ids[1]]); await refused(owner(x.c)); assert.equal(await out(x.c), 9770);
    await raw("UPDATE commissions SET status='paid',payout_request_id=$2,paid_at=$3 WHERE id=$1", [x.ids[0], x.q.id, x.q.paid_at]); await raw('UPDATE commissions SET amount=4885 WHERE id=$1', [x.ids[1]]); assert.deepEqual(await bad(), []);
    const y = await two(); await raw('UPDATE commissions SET amount=amount+CASE WHEN id=$1 THEN 1 ELSE -1 END WHERE id=ANY($2)', [y.ids[0], y.ids]); await sold(y.c); await owner(y.c); assert.equal(await out(y.c), 14655, 'both lines stay paid, only the new sale is added');
    assert.deepEqual((await bad()).filter(m => m.field === 'commission.amount').map(m => m.app).sort(), [4884, 4886]); await raw('UPDATE commissions SET amount=4885 WHERE id=ANY($1)', [y.ids]); assert.deepEqual(await bad(), []);
  });
  // 1,200 lines: more than a year of sales for a busy creator. The audit entry must name every one, or the payout cannot be checked later.
  for (const [path, pay] of PATHS) it(`a payout of 1,200 lines, ${path}: recorded, and its audit entry names each line`, async () => {
    const c = await creator(); await raw("INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,status) SELECT 'ch_many'||g,'m'||g,99700,2000,97700,'aud',now()-interval '40 days','seat' FROM generate_series(1,1200) g");
    await raw("INSERT INTO commissions(payment_id,creator_id,amount,ts,payable_at,rate_bp) SELECT id,$1,4885,ts,ts,500 FROM payments", [c.id]); await raw("INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,attributed_at,ts) SELECT $1,email_hmac,'x','ip',ts-interval '1 day',ts-interval '1 day' FROM payments", [c.id]); await raw('DELETE FROM sale_checks');
    await pay(c); assert.equal(await out(c), 1200 * 4885); assert.deepEqual(await bad(), []); assert.equal(await unverified(), 0); const id = await sold(c); await pay(c); assert.equal(await out(c), 1201 * 4885);
    await raw("UPDATE commissions SET status='pending',payout_request_id=NULL,paid_at=NULL WHERE id=$1", [id]); await refused(pay(c));
  });
  it('damage while a request is open: the open request cannot be marked paid either', async () => {
    const c = await creator(), id = await sold(c); await owner(c); await sold(c); const req = await payouts.requestPayout(pool, c.id); await raw("UPDATE commissions SET status='pending',payout_request_id=NULL,paid_at=NULL WHERE id=$1", [id]);
    await refused(payouts.markPaid(pool, req.id, 'TX3')); assert.equal(await out(c), 4885); assert.equal((await row('SELECT status FROM payout_requests WHERE id=$1', [req.id])).status, 'requested');
    const q = await row("SELECT id,paid_at FROM payout_requests WHERE creator_id=$1 AND status='paid'", [c.id]); await raw("UPDATE commissions SET status='paid',payout_request_id=$2,paid_at=$3 WHERE id=$1", [id, q.id, q.paid_at]); await payouts.markPaid(pool, req.id, 'TX3'); assert.equal(await out(c), 9770);
  });
  // Paid before payouts were recorded, a cancelled request, a sale paid, lost and its debt settled, then won and given back.
  const history = async () => {
    const c = await creator(), old = await sold(c); await raw("UPDATE commissions SET status='paid',paid_at=now()-interval '90 days' WHERE id=$1", [old]); // no payout: paid before migration 007
    await sold(c); await payouts.cancel(pool, (await payouts.requestPayout(pool, c.id)).id, 'Changed my mind'); await owner(c); assert.equal(await out(c), 4885); assert.deepEqual(await bad(), []);
    const ch = (await row('SELECT p.stripe_charge_id ch FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.creator_id=$1 AND c.payout_request_id IS NOT NULL', [c.id])).ch;
    const dispute = (status, at) => handleStripe(pool, { id: `evt_${ch}_${status}`, type: 'charge.dispute.closed', created: Math.floor(Date.now() / 1000) + at, data: { object: { id: 'dp_' + ch, charge: ch, amount: 99700, currency: 'aud', status } } }, env, p, () => {});
    await dispute('lost', 1); await sold(c); await sold(c); await owner(c); assert.equal(await out(c), 9770, 'the debt came off'); await dispute('won', 2); await asks(c); assert.equal(await out(c), 14655, 'and was given back');
    assert.deepEqual((await raw("SELECT amount::int AS amount,payout_request_id IS NOT NULL AS on_payout FROM commissions WHERE creator_id=$1 AND status='clawback_owed' AND settled_at IS NOT NULL ORDER BY id", [c.id])).rows, [{ amount: -4885, on_payout: true }, { amount: 4885, on_payout: true }], 'both settled adjustments exist');
    assert.deepEqual(await bad(), []); return { c, old };
  };
  it('history that is right is never blocked: paid before payouts were recorded, cancelled requests, settled debts and money given back', async () => {
    const { c, old } = await history(); await sold(c); await owner(c); assert.equal(await out(c), 19540);
    // The oldest line damaged: its date still says it was paid.
    await raw("UPDATE commissions SET status='pending' WHERE id=$1", [old]); await refused(owner(c)); assert.ok((await bad()).some(m => m.field === 'commission.status' && m.raw === 'paid'));
  });
  it('the two read-only checks: right histories raise nothing, each kind of damage is named, and what has no evidence is listed beforehand, not called right', async () => {
    const { CHECKS } = require('../scripts/db-check'); const names = ['paid_payout_lines_differ_from_audit', 'paid_payout_not_equal_to_lines', 'paid_line_waiting_again', 'paid_line_without_payout', 'paid_payout_lines_not_on_record'];
    const look = async () => { const counts = []; for (const n of names) counts.push(Number((await pool.query({ text: CHECKS.find(c => c[0] === n)[2], rowMode: 'array' })).rows[0][0])); const r = await reconcile(pool); return [counts, // run() only looks at the public schema
       (await bad()).map(m => m.field).sort(), [r.notes.paidWithoutPayout, r.notes.payoutsUnverified]]; };
    const { old } = await history(), x = await two(), o = await older(); const clean = [[0, 0, 0, 1, 1], [], [1, 1]]; assert.deepEqual(await look(), clean, 'one line and one payout have no evidence; nothing is wrong');
    const oldPay = (await row('SELECT payment_id FROM commissions WHERE id=$1', [old])).payment_id; assert.deepEqual((await reconcile(pool)).noPayout, [`payment ${oldPay}`]); assert.deepEqual((await reconcile(pool)).unverified, [String(o.q.id)]);
    const put = () => raw("UPDATE commissions SET status='paid',payout_request_id=$2,paid_at=$3 WHERE id=$1", [x.ids[0], x.q.id, x.q.paid_at]);
    await raw("UPDATE commissions SET status='pending',payout_request_id=NULL,paid_at=NULL WHERE id=$1", [x.ids[0]]); assert.deepEqual(await look(), [[1, 1, 0, 1, 1], ['payout.covers', 'payout.lines'], [1, 1]], 'paid made pending, with an audit entry'); await put(); assert.deepEqual(await look(), clean);
    const extra = await sold(x.c); await swap(x.q, x.ids[0], extra); assert.deepEqual(await look(), [[1, 0, 0, 1, 1], ['payout.covers'], [1, 1]], 'swapped for an equal one'); await swap(x.q, extra, x.ids[0]); assert.deepEqual(await look(), clean);
    await audit(o.q.id, 'lines c' + o.a); const told = [[0, 0, 0, 1, 0], [], [1, 0]]; assert.deepEqual(await look(), told, 'confirmed with evidence'); await audit(o.q.id, 'lines c1x'); assert.deepEqual(await look(), [[1, 0, 0, 1, 0], ['payout.covers'], [1, 0]], 'two entries that disagree');
    await audit('999999', 'lines c5'); const gone = await look(); assert.deepEqual(gone[1], ['payout.covers', 'payout.covers', 'payout.record'], 'an entry for a payout that is not there'); assert.equal(gone[0][0], 2);
    await raw("UPDATE commissions SET status='pending',paid_at=NULL WHERE id=$1", [old]); const lost = await look(); assert.deepEqual(lost[1], gone[1], 'LIMIT: no payout, date or entry, so the damage itself is not seen'); assert.equal(lost[2][0], 0, 'only the count listed before it drops');
  });
  it('the safeguard reads every paid and settled line: the same as a plain query with no join or filter, for varied histories and one of 600 lines, under the creator lock', async t => {
    await history(); await history(); await two(); await older(); await older(false); { const c = await creator(); await sold(c); await asks(c); await sold(c); await payouts.requestPayout(pool, c.id); }
    const big = await creator(), q = (await row("INSERT INTO payout_requests(creator_id,amount_cents,status,paid_at,reference,paid_by) VALUES($1,600*4885,'paid',now(),'OLD','owner') RETURNING id", [big.id])).id; // an older payout: its audit entry named no lines
    await raw("INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,status) SELECT 'ch_big'||g,'b'||g,99700,2000,97700,'aud',now()-interval '40 days',CASE WHEN g%3=0 THEN 'needs_review' ELSE 'seat' END FROM generate_series(1,600) g");
    await raw("INSERT INTO commissions(payment_id,creator_id,amount,ts,rate_bp,status,paid_at,payout_request_id) SELECT id,$1,4885,ts,500,'paid',now(),$2 FROM payments WHERE stripe_charge_id LIKE 'ch_big%'", [big.id, q]);
    const { transaction } = require('../backend/lib/db'); let payoutsRead = 0, adjusted = 0;
    for (const { id } of (await raw('SELECT id FROM creators ORDER BY id')).rows) await transaction(pool, async db => {
      await db.query('SELECT 1 FROM creators WHERE id=$1 FOR NO KEY UPDATE', [id]); const plain = (await db.query(`SELECT l.q::text,sum(l.v)::text AS cents,count(*)::int AS n,count(*) FILTER (WHERE l.settled)::int AS settled FROM (
        SELECT payout_request_id q,amount-reversed_amount v,settled_at IS NOT NULL settled FROM commissions UNION ALL SELECT payout_request_id,amount-reversed_amount,settled_at IS NOT NULL FROM content_earnings) l JOIN payout_requests r ON r.id=l.q WHERE r.status='paid' AND r.creator_id=$1 GROUP BY 1 ORDER BY 1`, [id])).rows;
      const seen = {}; for (const l of [...await payouts.commissionRows(db, id), ...await payouts.contentRows(db, id)]) if (l.payout_request_id && (l.status === 'paid' || l.settled_at)) { const s = seen[l.payout_request_id] ||= { cents: 0, n: 0, settled: 0 }; s.cents += Number(l.amount) - Number(l.reversed_amount); s.n++; if (l.settled_at) s.settled++; }
      assert.deepEqual(plain.map(x => ({ cents: Number(x.cents), n: x.n, settled: x.settled })), plain.map(x => seen[x.q]), `creator ${id}`); assert.equal(Object.keys(seen).length, plain.length); payoutsRead += plain.length; adjusted += plain.reduce((n, x) => n + x.settled, 0);
    });
    assert.deepEqual([payoutsRead, adjusted], [11, 4], 'payouts and settled adjustments compared'); await sold(big); await owner(big); assert.equal(await out(big), 601 * 4885, 'and 600 right lines block nothing'); t.diagnostic(`${payoutsRead} payouts compared, ${adjusted} settled adjustments, largest 600 lines`);
  });
  for (const [what, detail] of [['garbled', 'lines c12x,??'], ['empty', 'lines '], ['naming another line', 'lines c999999']]) it(`an audit entry ${what} is refused, also beside a right one`, async () => { const x = await two(); await audit(x.q.id, detail); await sold(x.c); await refused(owner(x.c)); assert.equal(await out(x.c), 9770); assert.ok((await bad()).some(m => m.where === `payout ${x.q.id}` && m.field === 'payout.covers')); });
  it('LIMIT: a payout whose audit entry names no lines is counted as unverified, a swap of equal amounts is not noticed and can be paid again; confirming its lines closes that', async () => {
    const was = await unverified(), o = await older(), none = await older(false); assert.equal(await unverified(), was + 2, 'never reported as verified'); for (const x of [o, none]) { await sold(x.c); await owner(x.c); assert.equal(await out(x.c), 9770, 'a right older history is not blocked'); }
    const s = await older(), b = await sold(s.c); await swap(s.q, s.a, b); await owner(s.c); assert.equal(await out(s.c), 9770, 'the limit: one sale was paid twice and the other never'); assert.equal(await unverified(), was + 3);
    const k = await older(), d = await sold(k.c); await audit(k.q.id, 'lines c' + k.a, 'payout lines confirmed'); assert.equal(await unverified(), was + 4, 'an entry that names no evidence does not count'); await audit(k.q.id, 'lines c' + k.a); assert.equal(await unverified(), was + 3);
    assert.ok((await reconcile(pool)).unverified.includes(String(s.q.id)), 'the damaged one is listed for the owner'); await swap(k.q, k.a, d); await refused(owner(k.c)); assert.equal(await out(k.c), 4885);
  });
  // PAID_ONCE=reverse runs them backwards, PAID_ONCE=<n> runs one alone.
  const how = process.env.PAID_ONCE; if (how === 'reverse') cases.reverse();
  for (const [i, [name, run]] of cases.entries()) if (!/^\d+$/.test(how || '') || Number(how) === i) await t.test(name, alone(run));
});
