const assert = require('node:assert/strict');
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const payouts = require('../backend/lib/payouts');
const { HOLD } = require('../backend/lib/rules');
const hub = require('../backend/lib/hub');

module.exports = async function p0Tests(t, { pool, env, request, cookies, csrf, applicant, adminLogin, stripe, charge }) {
  const p = privacy(env), store = new Store(pool, p), DAY = 86400000;
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const make = async email => store.approve((await store.apply(cleanApplication({ ...applicant, email }), 'test-ip')).id);
  const session = async c => { const cookie = cookies(await request(`/me/${c.dashboard}`)); return { cookie, key: csrf(await (await request('/hub', undefined, { Cookie: cookie })).text()) }; };
  const page = async (route, cookie) => (await request(route, undefined, { Cookie: cookie })).text();
  const bell = html => /<details class="bell">[\s\S]*?<\/details>/.exec(html)?.[0] || '';
  const a = await make('p0-a@example.test'), b = await make('p0-b@example.test');
  const as = await session(a), bs = await session(b);
  const post = (s, route, body = {}) => request(route, { csrf: s.key, ...body }, { Cookie: s.cookie });
  // A seat sale credited to a creator through a recorded click with the buyer's email.
  const sale = async (c, id, email, daysAgo, extra = {}) => {
    await pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,email_hmac,ts) VALUES($1,$2,'ip','','{}',$3,$4)", [c.creator.id, 'p0-' + id, p.email(email), new Date(Date.now() - (daysAgo + 1) * DAY)]);
    const r = await stripe('evt_' + id, 'charge.succeeded', { ...charge, id, created: Math.floor((Date.now() - daysAgo * DAY) / 1000), billing_details: { email }, ...extra });
    assert.equal(r.status, 200);
    return row('SELECT c.* FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id=$1 AND c.status<>$2', [id, 'clawback_owed']);
  };

  await t.test('commission states derive pending, available, paid and reversed, with reversals as their own negative line', () => {
    const now = Date.now(), old = new Date(now - HOLD - DAY), fresh = new Date(now - DAY);
    const base = { currency: 'aud', gross: 10000, fee: 300, net: 9700, refunded_amount: 0, fee_pending: false, payment_status: 'seat', reversed_amount: 0, amount: 485, ts: old };
    const list = [
      { ...base, id: 1, payment_id: 1, status: 'pending', payment_ts: fresh },
      { ...base, id: 2, payment_id: 2, status: 'pending', payment_ts: old, refunded_amount: 2000, reversed_amount: 97 },
      { ...base, id: 3, payment_id: 3, status: 'paid', payment_ts: old, paid_at: fresh, reference: 'TX-9' },
      { ...base, id: 4, payment_id: 4, status: 'reversed', payment_ts: old, refunded_amount: 10000, reversed_amount: 485 },
      { ...base, id: 5, payment_id: 3, status: 'clawback_owed', amount: -100, payment_ts: old },
      { ...base, id: 6, payment_id: 6, status: 'pending', payment_ts: old, fee_pending: true },
      { ...base, id: 7, payment_id: 4, status: 'clawback_owed', amount: -50, payment_ts: old, settled_at: fresh }
    ];
    assert.deepEqual(list.map(r => payouts.commissionState(r, now)), ['pending', 'available', 'paid', 'reversed', 'reversed', 'pending', 'reversed']);
    const lines = payouts.lines(list, now);
    assert.deepEqual(lines.map(l => [l.kind, l.state, l.amount]), [['sale', 'pending', 485], ['sale', 'available', 485], ['reversal', 'reversed', -97],
      ['sale', 'paid', 485], ['sale', 'reversed', 485], ['reversal', 'reversed', -485], ['reversal', 'reversed', -100], ['sale', 'pending', 485], ['reversal', 'reversed', -50]]);
    assert.equal(lines[3].reference, 'TX-9'); assert.equal(lines[6].owed, true); assert.equal(lines[8].owed, false);
    const totals = payouts.totals(list, now);
    // A settled clawback was netted from a payout, so it lowers paid and is no longer owed.
    assert.deepEqual([totals.pending, totals.available, totals.paid, totals.owed], [970, 388, 435, 100]);
    assert.equal(+totals.next, +fresh + HOLD);
  });

  let requestId, c;
  await t.test('payout details are validated, encrypted at rest and visible in full only to the owner', async () => {
    assert.equal((await request('/hub/payout-details', { account_name: 'A', bsb: '062000', account_number: '12345678' }, { Cookie: as.cookie })).status, 403);
    for (const bad of [{ account_name: 'Alex Able', bsb: '06200', account_number: '12345678' }, { account_name: 'Alex Able', bsb: '062000', account_number: '12345' }, { account_name: '', bsb: '062000', account_number: '12345678' }])
      assert.equal((await post(as, '/hub/payout-details', bad)).status, 400);
    assert.equal((await post(as, '/hub/payout-details', { account_name: 'Alex Able', bsb: '062-000', account_number: '98765432' })).status, 303);
    const saved = await row('SELECT payout_details_enc,payout_method,payout_last3 FROM creators WHERE id=$1', [a.creator.id]);
    assert.match(saved.payout_details_enc, /^v2:/); assert.doesNotMatch(saved.payout_details_enc, /98765432|Alex Able|062000/);
    assert.equal(saved.payout_method, 'bank'); assert.equal(saved.payout_last3, '432');
    assert.throws(() => p.decrypt(saved.payout_details_enc, 'creators.owner_note'));
    const own = await page('/hub/settings', as.cookie); assert.match(own, /ending 432/); assert.doesNotMatch(own, /98765432|062000/);
    assert.doesNotMatch(await page('/hub/settings', bs.cookie), /ending 432|98765432/);
    const { cookie, key } = await adminLogin();
    assert.doesNotMatch(await page(`/admin/creators/${a.creator.id}`, cookie), /98765432/);
    assert.equal((await request(`/admin/creators/${a.creator.id}/payout-details`, {}, { Cookie: cookie })).status, 403);
    assert.equal((await request(`/admin/creators/${a.creator.id}/payout-details`, {}, { Cookie: as.cookie })).status, 401);
    const shown = await request(`/admin/creators/${a.creator.id}/payout-details`, { csrf: key }, { Cookie: cookie });
    assert.equal(shown.status, 200); const html = await shown.text(); assert.match(html, /98765432/); assert.match(html, /062000/);
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='creators/#/payout-details' AND target=$1", [String(a.creator.id)]));
    assert.ok(!(await pool.query('SELECT action,target FROM admin_audit')).rows.some(r => /98765432|Alex/.test(r.action + r.target)));
    assert.equal((await post(bs, '/hub/payout-details', { other: 'PayID to my mobile' })).status, 303);
    assert.equal((await row('SELECT payout_method,payout_last3 FROM creators WHERE id=$1', [b.creator.id])).payout_method, 'other');
    // Every change is audited without values and shows in the creator's own bell.
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='payout details changed' AND target=$1", [String(a.creator.id)]));
    assert.match(bell(await page('/hub', as.cookie)), /Payout details changed/);
    // The ciphertext is bound to its creator row: copied into another row it does not decrypt.
    assert.equal(payouts.readDetails(store, { id: a.creator.id, payout_details_enc: saved.payout_details_enc }).account_number, '98765432');
    assert.throws(() => payouts.readDetails(store, { id: b.creator.id, payout_details_enc: saved.payout_details_enc }));
    // With a password set, changing where money goes needs it.
    const e = await make('p0-e@example.test'), es = await session(e);
    await pool.query('UPDATE creators SET password_hash=$1 WHERE id=$2', [hub.hashPassword('correct horse battery'), e.creator.id]);
    assert.match(await page('/hub/settings', es.cookie), /name="current" type="password"/);
    const bank = { account_name: 'Eve Example', bsb: '062000', account_number: '11112222' };
    assert.equal((await post(es, '/hub/payout-details', bank)).status, 400);
    assert.equal((await post(es, '/hub/payout-details', { ...bank, current: 'wrong password!' })).status, 400);
    assert.equal((await row('SELECT payout_details_enc FROM creators WHERE id=$1', [e.creator.id])).payout_details_enc, null);
    assert.equal((await post(es, '/hub/payout-details', { ...bank, current: 'correct horse battery' })).status, 303);
    assert.equal((await row('SELECT payout_last3 FROM creators WHERE id=$1', [e.creator.id])).payout_last3, '222');
  });

  await t.test('creator seat sales show amounts and states but never the buyer', async () => {
    assert.match(await page('/hub', as.cookie), /Level 0<span class="sr"> of 8/);
    await sale(a, 'ch_p0_old', 'buyer-one@example.test', 20);
    await sale(a, 'ch_p0_new', 'buyer-two@example.test', 2);
    const html = await page('/hub/payouts', as.cookie);
    assert.match(html, /Seat sales/); assert.match(html, /Available/); assert.match(html, /Pending/); assert.match(html, /\$4\.85/); assert.doesNotMatch(html, /\$97\.00|\$100\.00|\$3\.00/);
    assert.doesNotMatch(html, /buyer-one|buyer-two|@example|ch_p0/);
    const home = await page('/hub', as.cookie); assert.match(home, /Earnings/); assert.match(home, /Request payout<\/button>/); assert.doesNotMatch(home, /Request payout<\/button>[^<]*disabled/);
    // Two clicks and two paying buyers complete First click and First partner.
    assert.match(home, /Level 2<span class="sr"> of 8/); assert.match(bell(home), /Commission earned/);
    assert.doesNotMatch(bell(await page('/hub', bs.cookie)), /Commission earned/);
    // No availability date is promised while the refund period is not set by the agreement.
    assert.doesNotMatch(home + html, /refund window|available \d/); assert.match(html, /until the refund period ends/);
    assert.match(html, /href="\/me\/ledger\.csv"/);
    const results = await page('/hub/results?range=30&type=commission', as.cookie); assert.match(results, /Commission earned/); assert.doesNotMatch(results, /Click from/);
    const { cookie } = await adminLogin(); const consoleHtml = await page(`/admin/creators/${a.creator.id}?tab=payouts`, cookie);
    assert.match(consoleHtml, /Seat sales/); assert.doesNotMatch(consoleHtml, /buyer-one|buyer-two/);
    // The admin's read-only view has no link to a ledger that would use the browser's own creator session.
    const view = await page(`/admin/creators/${a.creator.id}/view/hub/payouts`, cookie);
    assert.match(view, /Seat sales/); assert.doesNotMatch(view, /ledger\.csv/);
  });

  await t.test('a creator can hold one open payout request, for available AUD only', async () => {
    assert.equal((await request('/hub/payouts/request', {}, { Cookie: as.cookie })).status, 403);
    c = await make('p0-c@example.test'); const cs = await session(c);
    assert.equal((await post(cs, '/hub/payout-details', { account_name: 'Cee', bsb: '062000', account_number: '33334444' })).status, 303);
    // Aged but not payable in AUD: a USD sale, a sale with fees unconfirmed, and one settled in another currency.
    await sale(c, 'ch_p0_c_usd', 'buyer-c1@example.test', 20, { currency: 'usd' });
    await sale(c, 'ch_p0_c_fee', 'buyer-c2@example.test', 20, { balance_transaction: 'txn_p0_c_fee' });
    await sale(c, 'ch_p0_c_fx', 'buyer-c3@example.test', 20, { balance_transaction: { fee: 300, net: 6400, currency: 'usd' } });
    assert.equal((await row("SELECT status FROM payments WHERE stripe_charge_id='ch_p0_c_fx'")).status, 'needs_review');
    const none = await post(cs, '/hub/payouts/request');
    assert.equal(none.status, 409); assert.match(await none.text(), /Nothing is available/);
    await sale(c, 'ch_p0_c', 'buyer-three@example.test', 20);
    assert.equal((await post(cs, '/hub/payouts/request')).status, 303);
    const cReq = await row("SELECT * FROM payout_requests WHERE creator_id=$1 AND status='requested'", [c.creator.id]);
    assert.equal(Number(cReq.amount_cents), 485); assert.equal(cReq.payout_last3, '444');
    await payouts.cancel(pool, cReq.id, 'test reset');
    assert.equal((await post(as, '/hub/payouts/request')).status, 303);
    assert.equal((await post(as, '/hub/payouts/request')).status, 409);
    const open = (await pool.query("SELECT * FROM payout_requests WHERE creator_id=$1 AND status='requested'", [a.creator.id])).rows;
    assert.equal(open.length, 1); assert.equal(Number(open[0].amount_cents), 485); requestId = open[0].id;
    await assert.rejects(pool.query("INSERT INTO payout_requests(creator_id,amount_cents) VALUES($1,1)", [a.creator.id]));
    const covered = (await pool.query('SELECT c.* FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.payout_request_id=$1', [requestId])).rows;
    assert.equal(covered.length, 1);
    assert.match(await page('/hub', as.cookie), /You asked for \$4\.85/);
    // Details cannot change while a request is open, and the request records where it goes.
    const swap = await post(as, '/hub/payout-details', { account_name: 'Mallory', bsb: '062000', account_number: '55556666' });
    assert.equal(swap.status, 409); assert.equal((await row('SELECT payout_last3 FROM creators WHERE id=$1', [a.creator.id])).payout_last3, '432');
    assert.equal(open[0].payout_last3, '432'); assert.ok(open[0].details_hash);
    const { cookie } = await adminLogin(); assert.match(await page('/admin/payouts', cookie), /To Bank account ending 432/);
  });

  await t.test('mark paid needs CSRF and a reference, then closes the request and its commissions together', async () => {
    const { cookie, key } = await adminLogin();
    assert.match(await page('/admin/payouts', cookie), /Requests waiting<span class="count">1<\/span>/);
    assert.equal((await request(`/admin/payouts/${requestId}/paid`, { reference: 'TX-100' }, { Cookie: cookie })).status, 403);
    assert.equal((await request(`/admin/payouts/${requestId}/paid`, { csrf: key }, { Cookie: cookie })).status, 400);
    assert.equal((await request(`/admin/payouts/${requestId}/paid`, { csrf: key, reference: '   ' }, { Cookie: cookie })).status, 400);
    assert.equal((await row('SELECT status FROM payout_requests WHERE id=$1', [requestId])).status, 'requested');
    assert.equal((await request(`/admin/payouts/${requestId}/paid`, { csrf: key, reference: 'TX-100' }, { Cookie: cookie })).status, 303);
    const r = await row('SELECT * FROM payout_requests WHERE id=$1', [requestId]);
    assert.equal(r.status, 'paid'); assert.equal(r.reference, 'TX-100'); assert.equal(r.paid_by, 'owner'); assert.ok(r.paid_at);
    const cs = (await pool.query('SELECT status,paid_at FROM commissions WHERE payout_request_id=$1', [requestId])).rows;
    assert.ok(cs.length && cs.every(c => c.status === 'paid' && c.paid_at));
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='payout request marked paid' AND target=$1", [String(requestId)]));
    assert.equal((await request(`/admin/payouts/${requestId}/paid`, { csrf: key, reference: 'TX-101' }, { Cookie: cookie })).status, 409);
    assert.match(await page('/hub/payouts', as.cookie), /Ref TX-100/);
    // If a refund changes the covered amount, nothing is marked paid.
    const c2 = await make('p0-d@example.test'), s2 = await session(c2);
    await post(s2, '/hub/payout-details', { account_name: 'Dee', bsb: '062000', account_number: '1234567' });
    const com = await sale(c2, 'ch_p0_d', 'buyer-four@example.test', 20);
    assert.equal((await post(s2, '/hub/payouts/request')).status, 303);
    const req = await row("SELECT id FROM payout_requests WHERE creator_id=$1 AND status='requested'", [c2.creator.id]);
    await pool.query('UPDATE commissions SET reversed_amount=100 WHERE id=$1', [com.id]);
    assert.equal((await request(`/admin/payouts/${req.id}/paid`, { csrf: key, reference: 'TX-200' }, { Cookie: cookie })).status, 409);
    assert.equal((await row('SELECT status FROM payout_requests WHERE id=$1', [req.id])).status, 'requested');
    assert.equal((await row('SELECT status FROM commissions WHERE id=$1', [com.id])).status, 'pending');
    assert.equal((await request(`/admin/payouts/${req.id}/cancel`, { csrf: key }, { Cookie: cookie })).status, 400);
    assert.equal((await request(`/admin/payouts/${req.id}/cancel`, { csrf: key, reason: 'Refund came in' }, { Cookie: cookie })).status, 303);
    assert.equal((await row('SELECT payout_request_id FROM commissions WHERE id=$1', [com.id])).payout_request_id, null);
    assert.equal((await post(s2, '/hub/payouts/request')).status, 303);
    // Details swapped behind the request (here straight in the database) block mark paid.
    const req2 = await row("SELECT id FROM payout_requests WHERE creator_id=$1 AND status='requested'", [c2.creator.id]);
    await pool.query('UPDATE creators SET payout_details_enc=(SELECT payout_details_enc FROM creators WHERE id=$1) WHERE id=$2', [a.creator.id, c2.creator.id]);
    const blocked = await request(`/admin/payouts/${req2.id}/paid`, { csrf: key, reference: 'TX-201' }, { Cookie: cookie });
    assert.equal(blocked.status, 409); assert.match(await blocked.text(), /payout details changed/);
    assert.equal((await row('SELECT status FROM payout_requests WHERE id=$1', [req2.id])).status, 'requested');
  });

  await t.test('payout actions are owner-only and one creator never sees another creator\'s payouts', async () => {
    for (const route of [`/admin/payouts/${requestId}/paid`, `/admin/payouts/${requestId}/cancel`, `/admin/creators/${a.creator.id}/rate`,
      `/admin/creators/${a.creator.id}/pay`, `/admin/creators/${a.creator.id}/clawbacks`, `/admin/creators/${a.creator.id}/payout-details`])
      assert.equal((await request(route, { csrf: as.key, reference: 'TX-X', reason: 'x', rate: '50' }, { Cookie: as.cookie })).status, 401, route);
    assert.notEqual((await request(`/admin/creators/${a.creator.id}/view/hub/payouts`, undefined, { Cookie: as.cookie })).status, 200);
    assert.equal((await row('SELECT reference FROM payout_requests WHERE id=$1', [requestId])).reference, 'TX-100');
    const theirs = await page('/hub/payouts', bs.cookie);
    assert.doesNotMatch(theirs, /TX-100|\$4\.85|\$97\.00/);
    assert.match(bell(await page('/hub', as.cookie)), /Payout marked paid/);
    assert.doesNotMatch(bell(await page('/hub', bs.cookie)), /Payout marked paid/);
  });

  await t.test('a refund after payout is owed back, netted from the next request, and settled when that is paid', async () => {
    await stripe('evt_p0_old_refund', 'charge.refunded', { ...charge, id: 'ch_p0_old', created: Math.floor((Date.now() - 20 * DAY) / 1000), billing_details: { email: 'buyer-one@example.test' }, amount_refunded: 10000 });
    const claw = await row("SELECT c.* FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id='ch_p0_old' AND c.status='clawback_owed'");
    assert.equal(Number(claw.amount), -485); assert.equal(claw.settled_at, null);
    const ledger = await page('/hub/payouts', as.cookie);
    assert.match(ledger, /Refund after payout, owed back<\/td><td class="num">-\$4\.85/); assert.match(ledger, /owed back/i);
    await sale(a, 'ch_p0_a3', 'buyer-seven@example.test', 20);
    const short = await post(as, '/hub/payouts/request');
    assert.equal(short.status, 409); assert.match(await short.text(), /owe back/);
    await sale(a, 'ch_p0_a4', 'buyer-eight@example.test', 20);
    assert.equal((await post(as, '/hub/payouts/request')).status, 303);
    const req = await row("SELECT * FROM payout_requests WHERE creator_id=$1 AND status='requested'", [a.creator.id]);
    assert.equal(Number(req.amount_cents), 485);
    assert.equal((await row('SELECT payout_request_id FROM commissions WHERE id=$1', [claw.id])).payout_request_id, req.id);
    const { cookie, key } = await adminLogin();
    assert.equal((await request(`/admin/payouts/${req.id}/paid`, { csrf: key, reference: 'TX-300' }, { Cookie: cookie })).status, 303);
    assert.ok((await row('SELECT settled_at FROM commissions WHERE id=$1', [claw.id])).settled_at);
    const t2 = (await payouts.earnings(pool, a.creator)).totals;
    assert.equal(t2.owed, 0); assert.equal(t2.paid, 485 + 970 - 485);
    assert.doesNotMatch(await page('/hub', as.cookie), /owed back/);
  });

  await t.test('a rate override applies to new commissions only', async () => {
    const before = await sale(b, 'ch_p0_rate_old', 'buyer-five@example.test', 3);
    assert.equal(Number(before.amount), 485); assert.equal(before.rate_bp, 500);
    const { cookie, key } = await adminLogin();
    for (const bad of ['91', '-1', 'abc', '5.555']) assert.equal((await request(`/admin/creators/${b.creator.id}/rate`, { csrf: key, rate: bad }, { Cookie: cookie })).status, 400);
    assert.equal((await request(`/admin/creators/${b.creator.id}/rate`, { csrf: key, rate: '10' }, { Cookie: cookie })).status, 303);
    assert.equal((await row('SELECT commission_rate_bp FROM creators WHERE id=$1', [b.creator.id])).commission_rate_bp, 1000);
    // A sale from before the change keeps the old rate even if it arrives or is approved later.
    const late = await sale(b, 'ch_p0_rate_late', 'buyer-late@example.test', 2);
    assert.equal(Number(late.amount), 485); assert.equal(late.rate_bp, 500);
    const after = await sale(b, 'ch_p0_rate_new', 'buyer-six@example.test', -1 / 1440);
    assert.equal(Number(after.amount), 970); assert.equal(after.rate_bp, 1000);
    // A later refund recomputes the old commission at its own rate, not the new one.
    await stripe('evt_p0_rate_refund', 'charge.refunded', { ...charge, id: 'ch_p0_rate_old', created: Math.floor((Date.now() - 3 * DAY) / 1000), billing_details: { email: 'buyer-five@example.test' }, amount_refunded: 5000 });
    const old = await row('SELECT * FROM commissions WHERE id=$1', [before.id]);
    assert.equal(Number(old.amount), 485); assert.equal(Number(old.reversed_amount), 243);
    // The reversal shows as its own negative line beside the original sale.
    const ledger = await page('/hub/payouts', bs.cookie);
    assert.match(ledger, /\$4\.85/); assert.match(ledger, /Refund reversal<\/td><td class="num">-\$2\.43/);
    assert.equal((await request(`/admin/creators/${b.creator.id}/rate`, { csrf: key, rate: '' }, { Cookie: cookie })).status, 303);
    assert.equal((await row('SELECT commission_rate_bp FROM creators WHERE id=$1', [b.creator.id])).commission_rate_bp, null);
  });

  await t.test('a chargeback reverses the commission, a won dispute restores it, and after payout it is owed back', async () => {
    const f = await make('p0-f@example.test');
    const com = await sale(f, 'ch_p0_f', 'buyer-nine@example.test', 20);
    const dispute = (id, type, status) => stripe(id, 'charge.dispute.' + type, { id: 'dp_p0_f', object: 'dispute', charge: 'ch_p0_f', amount: 10000, currency: 'aud', status });
    const state = async () => row('SELECT status,amount,reversed_amount FROM commissions WHERE id=$1', [com.id]);
    assert.equal((await dispute('evt_p0_dp1', 'created', 'needs_response')).status, 200);
    assert.deepEqual(await state(), { status: 'reversed', amount: '485', reversed_amount: '485' });
    assert.equal((await payouts.earnings(pool, f.creator)).totals.available, 0);
    assert.equal((await dispute('evt_p0_dp2', 'closed', 'won')).status, 200);
    assert.deepEqual(await state(), { status: 'pending', amount: '485', reversed_amount: '0' });
    const { cookie, key } = await adminLogin();
    assert.equal((await request(`/admin/creators/${f.creator.id}/pay`, { csrf: key, reference: 'TX-F1', confirm: 'on' }, { Cookie: cookie })).status, 303);
    assert.equal((await state()).status, 'paid');
    assert.equal((await dispute('evt_p0_dp3', 'funds_withdrawn', 'lost')).status, 200);
    const claw = await row("SELECT * FROM commissions WHERE payment_id=$1 AND status='clawback_owed'", [com.payment_id]);
    assert.equal(Number(claw.amount), -485);
    assert.match(await page('/admin/payouts?tab=pending', cookie), /Mark owed back recovered/);
    assert.equal((await request(`/admin/creators/${f.creator.id}/clawbacks`, { csrf: key, confirm: 'on' }, { Cookie: cookie })).status, 303);
    assert.ok((await row('SELECT settled_at FROM commissions WHERE id=$1', [claw.id])).settled_at);
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='clawbacks marked recovered' AND target=$1", [String(f.creator.id)]));
    assert.equal((await payouts.earnings(pool, f.creator)).totals.owed, 0);
    assert.equal((await stripe('evt_p0_dp4', 'charge.dispute.created', { id: 'dp_x', charge: 'ch_unknown', amount: 1, status: 'needs_response' })).status, 200);
    assert.equal((await stripe('evt_p0_dp5', 'charge.dispute.created', { id: 'dp_x', charge: 'ch_p0_f', amount: -1, status: 'lost' })).status, 400);
  });

  await t.test('the admin payable amount is what Mark all pending paid records, with fee-pending amounts shown apart', async () => {
    const { cookie, key } = await adminLogin();
    const list = (await hub.pendingPayouts(store)).filter(r => r.creator_id === c.creator.id);
    const aud = list.find(r => r.currency === 'aud');
    assert.deepEqual([aud.payable, aud.waiting, aud.owed], [485, 500, 0]);
    assert.match(await page('/admin/payouts?tab=pending', cookie), /plus \$5\.00 waiting on fees/);
    assert.match(await page('/admin/payouts.csv', cookie), /"Payable now","Waiting on fees","Owed back"/);
    assert.equal((await request(`/admin/creators/${c.creator.id}/pay`, { csrf: key, reference: 'TX-C1', confirm: 'on' }, { Cookie: cookie })).status, 303);
    const paid = await row("SELECT amount_cents,payout_last3 FROM payout_requests WHERE creator_id=$1 AND currency='aud' AND status='paid'", [c.creator.id]);
    assert.equal(Number(paid.amount_cents), aud.payable); assert.equal(paid.payout_last3, '444');
    assert.equal((await row("SELECT c.status FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id='ch_p0_c_fee'")).status, 'pending');
  });

  await t.test('a payout request racing Mark all pending paid never leaves an open request on paid commissions', async () => {
    const g = await make('p0-g@example.test');
    await payouts.saveDetails(store, g.creator, { account_name: 'Gee', bsb: '062000', account_number: '77778888' });
    const wait = () => new Promise(r => setTimeout(r, 300));
    const open = () => row("SELECT id FROM payout_requests WHERE creator_id=$1 AND status='requested'", [g.creator.id]);
    // 1. Pay all is mid-transaction on the commission rows when the creator requests: the request must fail, not relink paid rows.
    const one = await sale(g, 'ch_p0_g1', 'buyer-g1@example.test', 20);
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const paid = (await db.query("INSERT INTO payout_requests(creator_id,amount_cents,status,paid_at,reference,paid_by) VALUES($1,485,'paid',now(),'TX-G1','owner') RETURNING id", [g.creator.id])).rows[0];
      await db.query("UPDATE commissions SET status='paid',paid_at=now(),payout_request_id=$1 WHERE id=$2", [paid.id, one.id]);
      const asked = payouts.requestPayout(pool, g.creator.id).then(() => 'ok', e => e.status);
      await wait(); await db.query('COMMIT');
      assert.equal(await asked, 409);
      assert.equal(await open(), undefined);
      assert.equal((await row('SELECT payout_request_id FROM commissions WHERE id=$1', [one.id])).payout_request_id, paid.id);
      // 2. A request holds the creator row when the owner pays all: pay all waits, then sees the open request and stops.
      const two = await sale(g, 'ch_p0_g2', 'buyer-g2@example.test', 20);
      await db.query('BEGIN');
      await db.query('SELECT id FROM creators WHERE id=$1 FOR UPDATE', [g.creator.id]);
      const pay = payouts.payAll(pool, g.creator.id, 'TX-G2').then(() => 'ok', e => e.status);
      await wait();
      const req = (await db.query("INSERT INTO payout_requests(creator_id,amount_cents) VALUES($1,485) RETURNING id", [g.creator.id])).rows[0];
      await db.query('UPDATE commissions SET payout_request_id=$1 WHERE id=$2', [req.id, two.id]);
      await db.query('COMMIT');
      assert.equal(await pay, 409);
      assert.equal((await row('SELECT status FROM commissions WHERE id=$1', [two.id])).status, 'pending');
    } finally { await db.query('ROLLBACK').catch(() => {}); db.release(); }
  });

  await t.test('post review rejects only with a valid reason code, shows it in plain English and audits every decision', async () => {
    assert.equal((await post(as, '/hub/review', { url: 'https://instagram.com/p/p0post', platform: 'instagram' })).status, 303);
    const sub = await row('SELECT id FROM submissions WHERE creator_id=$1 ORDER BY id DESC', [a.creator.id]);
    const { cookie, key } = await adminLogin();
    assert.match(await page('/admin/review', cookie), /p0post/);
    const reject = body => request(`/admin/submissions/${sub.id}/reject`, { csrf: key, ...body }, { Cookie: cookie });
    assert.equal((await request(`/admin/submissions/${sub.id}/reject`, { code: 'other', details: 'x' }, { Cookie: cookie })).status, 403);
    assert.equal((await reject({})).status, 400);
    assert.equal((await reject({ code: 'looks_bad' })).status, 400);
    assert.equal((await reject({ code: '__proto__' })).status, 400);
    assert.equal((await reject({ code: 'other' })).status, 400);
    assert.equal((await row('SELECT status FROM submissions WHERE id=$1', [sub.id])).status, 'pending');
    assert.equal((await reject({ code: 'missing_or_unclear_proof', details: 'The post is private.' })).status, 303);
    const saved = await row('SELECT status,reason_code,reason FROM submissions WHERE id=$1', [sub.id]);
    assert.deepEqual(saved, { status: 'rejected', reason_code: 'missing_or_unclear_proof', reason: 'The post is private.' });
    const html = await page('/hub/review', as.cookie);
    assert.match(html, /Not approved/); assert.match(html, /we could not see the post/); assert.match(html, /The post is private\./);
    assert.match(await page('/hub', as.cookie), /Post not approved/);
    assert.equal((await request(`/admin/submissions/${sub.id}/approve`, { csrf: key }, { Cookie: cookie })).status, 303);
    const audit = (await pool.query('SELECT action FROM admin_audit WHERE target=$1', [String(sub.id)])).rows.map(r => r.action);
    assert.ok(audit.includes('post review rejected missing_or_unclear_proof')); assert.ok(audit.includes('post review approved'));
  });

  await t.test('custom application questions render, are required when set, and are stored encrypted with the application', async () => {
    const { cookie, key } = await adminLogin();
    assert.equal((await request('/admin/questions/save', { csrf: key, label: 'Which city do you post from?', required: 'on' }, { Cookie: cookie })).status, 303);
    const qs = await (await request('/api/questions')).json();
    assert.equal(qs.length, 1); assert.deepEqual(Object.keys(qs[0]).sort(), ['id', 'label', 'required']);
    const apply = { ...applicant, email: 'p0-q@example.test' };
    assert.equal((await request('/api/apply', apply, { 'x-forwarded-for': '192.0.2.77' })).status, 400);
    assert.equal((await request('/api/apply', { ...apply, answers: { [qs[0].id]: 'Brisbane secret answer' } }, { 'x-forwarded-for': '192.0.2.77' })).status, 200);
    const app = await row('SELECT * FROM applications WHERE email_hmac=$1', [p.email(apply.email)]);
    assert.doesNotMatch(app.payload_enc, /Brisbane/);
    assert.deepEqual(JSON.parse(p.decrypt(app.payload_enc, 'applications.payload_enc')).answers, [{ question: 'Which city do you post from?', answer: 'Brisbane secret answer' }]);
    assert.match(await page('/admin/applications', cookie), /Brisbane secret answer/);
    assert.equal((await request(`/admin/questions/${qs[0].id}/delete`, { csrf: key }, { Cookie: cookie })).status, 303);
    assert.deepEqual(await (await request('/api/questions')).json(), []);
  });
};
