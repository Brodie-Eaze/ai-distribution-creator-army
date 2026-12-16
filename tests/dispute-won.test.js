// A dispute takes the commission back, and gives it back when it is won, also after the creator has repaid it (DESIGN R-57).
// Real webhook handler, review and payout functions on a throwaway schema. Synthetic data, no provider.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const url = process.env.TEST_DATABASE_URL;

test('disputes and what the creator is owed', { skip: !url && 'needs TEST_DATABASE_URL' }, async t => {
  const schema = 'dsp_' + crypto.randomBytes(6).toString('hex'), root = new Pool({ connectionString: url }); await root.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` });
  t.after(async () => { await pool.end(); await root.query(`DROP SCHEMA ${schema} CASCADE`); await root.end(); });
  const fs = require('node:fs'), path = require('node:path');
  const { migrate } = require('../backend/lib/db'), { privacy } = require('../backend/lib/security'), { Store, groupedMetrics } = require('../backend/lib/store'), { cleanApplication } = require('../backend/lib/input');
  const { handleStripe, reviewCommission } = require('../backend/lib/payments'), payouts = require('../backend/lib/payouts'), hub = require('../backend/lib/hub'), { reconcile } = require('../scripts/tracking-reconcile');
  await migrate(pool);
  const env = { DATABASE_URL: 'x', DATA_KEY: 'ef'.repeat(32), HMAC_KEY: 'k'.repeat(48), ADMIN_PASSWORD: 'x'.repeat(12), PUBLIC_URL: 'http://localhost', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat' };
  const p = privacy(env), store = new Store(pool, p, env); const row = async (q, v) => (await pool.query(q, v)).rows[0], all = async (q, v) => (await pool.query(q, v)).rows;
  await require('../backend/lib/upgrade').upgradePrivacy(pool, p, env); await require('../backend/lib/upgrade').upgradeReviewFixes(pool, p);
  await pool.query("INSERT INTO platform_settings(key,value) VALUES('payout_minimum_cents','0')");
  let n = 0; const T0 = Math.floor(Date.now() / 1000) - 3600, quiet = e => { if (!e.status) throw e; };
  const creator = async () => { const k = `cr${++n}`, c = (await store.approve((await store.apply(cleanApplication({ first_name: k, last_name: 'Creator', email: `${k}@example.test`, phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: `https://instagram.com/${k}`, audience: '1k to 10k' }] }), 'ip')).id)).creator;
    await payouts.saveDetails(store, c, { account_name: 'Test Name', bsb: '062000', account_number: '12345678' }); return c; };
  // Stripe's shapes. created is the event's own time in whole seconds; a later number is a later event.
  const send = e => handleStripe(pool, e, env, p, () => {});
  const charge = (s, refunded = 0, at = 0, tag = 'c') => ({ id: `evt_${s.ch}_${tag}${refunded}`, type: refunded ? 'charge.refunded' : 'charge.succeeded', created: T0 + at, data: { object: { id: s.ch, amount: 99700, amount_refunded: refunded, created: T0, currency: 'aud', receipt_email: s.who,
    metadata: { product_id: 'prod_seat' }, balance_transaction: { id: 't' + s.ch, fee: 2000, net: 97700, currency: 'aud' } } } });
  const dispute = (s, status, at, { dp = 'a', amount = 99700, type = ['won', 'lost', 'warning_closed'].includes(status) ? 'closed' : 'updated' } = {}) => ({ id: `evt_${s.ch}_${dp}_${status}_${at}`, type: `charge.dispute.${type}`, created: T0 + at,
    data: { object: { id: `dp_${s.ch}_${dp}`, object: 'dispute', charge: s.ch, amount, currency: 'aud', status } } });
  const buyer = async c => { const s = { c, ch: `ch_dsp_${++n}`, who: `buyer${n}@example.test`, cid: crypto.randomBytes(32).toString('base64url') };
    await store.click(c, s.cid, 'ip' + n, 'Mozilla/5.0 (Windows NT 10.0) Chrome/130', {}); await store.register({ first_name: 'Sam', last_name: 'Guest', email: s.who, phone: '0400222333', consent: true }, { ca_cid: s.cid, ca_ref: c.code }, 'ip' + n);
    await pool.query("UPDATE clicks SET ts=ts-interval '1 day' WHERE cookie_id=$1", [s.cid]); await pool.query("UPDATE registrations SET ts=ts-interval '1 day',attributed_at=attributed_at-interval '1 day' WHERE email_hmac=$1", [p.email(s.who)]); return s; };
  const ready = async s => { const k = await row("SELECT c.id,c.review_status AS r FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id=$1 AND c.status<>'clawback_owed'", [s.ch]);
    if (k.r === 'held') await reviewCommission(pool, k.id, 'approve', 'Asked the buyer', 'owner'); await pool.query("UPDATE commissions SET payable_at=now()-interval '1 day' WHERE id=$1", [k.id]); return k.id; };
  const sold = async c => { const s = await buyer(c); await send(charge(s)); s.id = await ready(s); return s; };
  const pay = c => payouts.payAll(pool, c.id, 'TX').catch(quiet);
  // What left the bank, what is still to move either way, and the rows behind it.
  const got = async c => Number((await row("SELECT COALESCE(sum(amount_cents),0) v FROM payout_requests WHERE creator_id=$1 AND status='paid'", [c.id])).v);
  const open = async c => Number((await row("SELECT COALESCE(sum(amount),0) v FROM commissions WHERE creator_id=$1 AND status='clawback_owed' AND settled_at IS NULL", [c.id])).v);
  const lines = s => all(`SELECT c.status,c.amount::int AS amount,c.reversed_amount::int AS back,c.settled_at IS NOT NULL AS settled FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id=$1 ORDER BY c.id`, [s.ch]);
  const PAID = { status: 'paid', amount: 4885, back: 0, settled: false }, line = (amount, settled) => ({ status: 'clawback_owed', amount, back: 0, settled });
  const kept = async (c, what) => { for (const r of await all("SELECT payment_id,amount,reversed_amount,status,paid_at,settled_at,payout_request_id FROM commissions WHERE creator_id=$1 AND (status='paid' OR settled_at IS NOT NULL) ORDER BY id", [c.id])) what.set(JSON.stringify(r), true); return what; };
  const still = async (c, before) => { const now = await kept(c, new Map()); for (const k of before.keys()) assert.ok(now.has(k), `HISTORY CHANGED: ${k}`); };

  // One sale paid, lost, and the debt taken from the payout of a second: 4885 sent once for two sales, one of them given back.
  const repaid = async (how = 'payout') => { const c = await creator(), one = await sold(c); await pay(c); assert.equal(await got(c), 4885); await send(dispute(one, 'needs_response', 10)); await send(dispute(one, 'lost', 20));
    assert.equal(await open(c), -4885); if (how === 'payout') { await sold(c); await sold(c); await pay(c); assert.equal(await got(c), 9770); } else await payouts.settleClawbacks(pool, c.id);
    assert.equal(await open(c), 0); assert.deepEqual(await lines(one), [PAID, line(-4885, true)]); return { c, one, was: await kept(c, new Map()) }; };

  for (const how of ['payout', 'outside the app']) await t.test(`lost, the debt settled by ${how}, then won: the creator is owed it back, once, and the next payout pays it`, async () => {
    const { c, one, was } = await repaid(how), base = await got(c), won = dispute(one, 'won', 30);
    await send(won); assert.equal(await open(c), 4885, 'SHORT: won, and nothing is owed back to the creator'); await send(won); await Promise.all([send(won), send({ ...won, id: won.id + 'b', type: 'charge.dispute.funds_reinstated' }), send(won)]); assert.equal(await open(c), 4885);
    assert.deepEqual(await lines(one), [PAID, line(-4885, true), line(4885, false)]); await still(c, was);
    // The creator and the owner both see money to receive, not a debt.
    const e = await payouts.earnings(pool, await row('SELECT * FROM creators WHERE id=$1', [c.id])); assert.deepEqual([e.totals.owed, e.totals.available], [0, 4885]); assert.equal(e.canRequest, true);
    const q = (await hub.pendingPayouts(store)).find(g => String(g.creator_id) === String(c.id)); assert.deepEqual([q.payable, q.owed, q.lines], [4885, 0, e.payKey]);
    assert.equal((await groupedMetrics(pool, c.id, new Date(0), null))[c.id].money.aud.clawback_owed, 0);
    assert.equal((await all("SELECT 1 FROM admin_audit WHERE action='commission owed back to creator' AND target=$1", [String(one.id)])).length, 1);
    await assert.rejects(payouts.settleClawbacks(pool, c.id), x => x.status === 409, 'marking debts recovered must not write off money owed to them'); assert.equal(await open(c), 4885);
    await pay(c); assert.equal(await got(c), base + 4885); await pay(c); await send(won); assert.equal(await got(c), base + 4885); assert.equal(await open(c), 0);
    assert.deepEqual(await lines(one), [PAID, line(-4885, true), line(4885, true)]); await still(c, was);
    // Lost again after that, for good: a new debt, and the earlier lines stay as they are.
    await send(dispute(one, 'lost', 40)); assert.equal(await open(c), -4885); await still(c, was); await send(dispute(one, 'won', 50)); assert.equal(await open(c), 0);
  });
  await t.test('the same through a payout request: an answer that lands while it is open stops it, nothing is paid twice', async () => {
    const { c, one, was } = await repaid(), base = await got(c); await send(dispute(one, 'won', 30));
    const r1 = await payouts.requestPayout(pool, c.id); assert.equal(Number(r1.amount_cents), 4885);
    await send(dispute(one, 'lost', 40)); await assert.rejects(payouts.markPaid(pool, r1.id, 'TX'), x => x.status === 409); assert.equal(await got(c), base); await payouts.cancel(pool, r1.id, 'Changed'); assert.equal(await open(c), 0);
    await send(dispute(one, 'won', 50)); const r2 = await payouts.requestPayout(pool, c.id); await payouts.markPaid(pool, r2.id, 'TX'); assert.equal(await got(c), base + 4885); assert.equal(await open(c), 0); await still(c, was);
  });
  await t.test('a payout and the win at the same moment: paid then or owed for the next one, never lost or doubled', async () => {
    for (let i = 0; i < 6; i++) { const { c, one } = await repaid(), base = await got(c); await Promise.all([send(dispute(one, 'won', 30)), pay(c)]); assert.equal(await got(c) + await open(c), base + 4885); await pay(c); assert.equal(await got(c), base + 4885); }
  });
  await t.test('the order events arrive in does not matter: the newest by Stripe\'s time counts, and a closed dispute is not reopened by an older event', async () => {
    const story = s => [dispute(s, 'needs_response', 10, { type: 'created' }), dispute(s, 'under_review', 20), dispute(s, 'won', 30), dispute(s, 'won', 30, { type: 'funds_reinstated' })].map((e, i) => ({ ...e, id: `evt_${s.ch}_${i}` }));
    const orders = [[0, 1, 2, 3], [2, 0, 1, 3], [3, 2, 1, 0], [2, 1, 0, 3, 2, 0]];
    for (const paid of [true, false]) for (const order of orders) { const c = await creator(), s = await sold(c); if (paid) await pay(c); const e = story(s); for (const i of order) await send(e[i]);
      assert.deepEqual(await lines(s), [paid ? PAID : { ...PAID, status: 'pending' }], `WRONG ORDER: ${paid ? 'paid' : 'unpaid'} ${order}`); await pay(c); assert.equal(await got(c), 4885); }
    // The same second: closed beats open, and of two opposite endings no money moves on the kinder one.
    for (const [a, b, owes] of [['won', 'needs_response', 0], ['needs_response', 'won', 0], ['won', 'lost', -4885], ['lost', 'won', -4885]]) { const c = await creator(), s = await sold(c); await pay(c); await send(dispute(s, a, 30)); await send(dispute(s, b, 30)); assert.equal(await open(c), owes, `same second: ${a}, ${b}`); }
    for (let i = 0; i < 4; i++) { const c = await creator(), s = await sold(c); await pay(c); await Promise.all([...story(s), ...story(s)].map(send)); assert.equal(await open(c), 0, 'at once'); }
  });
  await t.test('a dispute that arrives before its charge counts when the charge does', async () => {
    const c = await creator(), s = await buyer(c); await send(dispute(s, 'needs_response', 10)); await send(dispute(s, 'needs_response', 10)); await send(charge(s)); await send(charge(s));
    assert.deepEqual((await lines(s)).map(x => [x.status, x.back]), [['reversed', 4885]], 'PAYABLE WHILE DISPUTED'); await ready(s); await pay(c); assert.equal(await got(c), 0); await send(dispute(s, 'won', 30)); await pay(c); assert.equal(await got(c), 4885);
    const late = await buyer(c); await send(dispute(late, 'won', 30)); await send(charge(late)); await send(dispute(late, 'needs_response', 10)); assert.deepEqual((await lines(late)).map(x => [x.status, x.back]), [['pending', 0]]);
    for (let i = 0; i < 4; i++) { const x = await buyer(c); await Promise.all([send(charge(x)), send(dispute(x, 'lost', 20))]); assert.deepEqual((await lines(x)).map(l => l.back), [4885], 'at once'); }
  });
  await t.test('two disputes on one charge add up, a won one gives back only its own part, and refunds count beside them', async () => {
    const { c, one } = { c: await creator() }, s = one || await sold(c); await pay(c); const half = { amount: 49850 };
    await send(dispute(s, 'lost', 20, { ...half, dp: 'a' })); await send(dispute(s, 'lost', 21, { ...half, dp: 'b' })); assert.equal(await open(c), -4885, 'both'); await payouts.settleClawbacks(pool, c.id);
    await send(dispute(s, 'won', 30, { ...half, dp: 'b' })); assert.equal(await open(c), 2442, 'one of two, rounded as every reversal is');
    await send(charge(s, 19940, 31)); await send(charge(s, 19940, 31)); assert.equal(await open(c), 1465, 'a 20 per cent refund comes off it'); await pay(c); assert.equal(await got(c), 4885 + 1465);
    await send(dispute(s, 'won', 40, { ...half, dp: 'a' })); assert.equal(await open(c), 2443); await pay(c);
    const net = Number((await row("SELECT sum(amount) v FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id=$1", [s.ch])).v); assert.equal(net, 4885 - 977, 'in the end: everything but the refunded part');
  });
  await t.test('a failed write leaves nothing behind, and the retry applies it once', async () => {
    const { c, one, was } = await repaid(), won = dispute(one, 'won', 30); await pool.query("ALTER TABLE commissions ADD CONSTRAINT stop CHECK (NOT (status='clawback_owed' AND amount>0)) NOT VALID");
    await assert.rejects(send(won)); assert.equal((await all('SELECT 1 FROM stripe_events WHERE id=$1', [won.id])).length, 0); await pool.query('ALTER TABLE commissions DROP CONSTRAINT stop'); await send(won); await send(won); assert.equal(await open(c), 4885); await still(c, was);
  });
  await t.test('upgrade: a creator already left short gets the line once, with an audit row; nothing settled or paid is touched', async () => {
    const { c, one, was } = await repaid(), q = await repaid(); await pool.query('UPDATE payments SET disputed_amount=0 WHERE stripe_charge_id=$1', [one.ch]); // as older code left it after the win
    await pool.query('DELETE FROM stripe_disputes'); const sql = fs.readFileSync(path.join(__dirname, '../database/migrations/076-dispute-adjustments.sql'), 'utf8');
    await pool.query(sql); await pool.query(sql); assert.equal(await open(c), 4885); assert.equal(await open(q.c), 0, 'still lost'); await still(c, was); await still(q.c, q.was);
    assert.equal((await all("SELECT 1 FROM admin_audit WHERE action='commission owed back to creator' AND target=$1", [String(one.id)])).length, 1); await send(dispute(q.one, 'won', 60)); assert.equal(await open(q.c), 4885, 'a dispute from before the upgrade');
  });
  await t.test('the reconcile script agrees with every row above, and catches a wrong paid line or a missing one', async () => {
    assert.deepEqual((await reconcile(pool)).mismatches, []);
    const { one, c } = await repaid(); await send(dispute(one, 'won', 30)); assert.deepEqual((await reconcile(pool)).mismatches, []);
    const is = async (sql, undo, field) => { await pool.query(sql, [c.id]); const m = (await reconcile(pool)).mismatches.map(x => x.field); await pool.query(undo, [c.id]); assert.ok(m.includes(field), `HIDDEN: ${field}`); };
    await is("UPDATE commissions SET amount=amount+1 WHERE creator_id=$1 AND status='clawback_owed' AND amount>0", "UPDATE commissions SET amount=amount-1 WHERE creator_id=$1 AND status='clawback_owed' AND amount>0", 'commission.owed');
    await is(`UPDATE commissions SET amount=amount+1 WHERE id=${one.id} AND creator_id=$1`, `UPDATE commissions SET amount=amount-1 WHERE id=${one.id} AND creator_id=$1`, 'commission.amount');
    await pool.query("DELETE FROM commissions WHERE creator_id=$1 AND status='clawback_owed' AND amount>0", [c.id]); assert.ok((await reconcile(pool)).mismatches.some(x => x.field === 'commission.owed' && x.raw === 0 && x.app === -4885));
  });
});
