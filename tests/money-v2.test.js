// Money v2: the hold on every payout path, and the unattributed sales queue. Own database, same setup as system.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate } = require('../backend/lib/db');
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const { HOLD, WINDOW } = require('../backend/lib/rules');
const payouts = require('../backend/lib/payouts');
const hub = require('../backend/lib/hub');
const unattributed = require('../backend/lib/unattributed');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

test('money v2', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool;
  const schema = 'test_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
      if (pool) await pool.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      if (dir) {
        try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch { /* not started */ }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-money-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool);
  await pool.query("INSERT INTO platform_settings(key,value) VALUES('payout_minimum_cents','0') ON CONFLICT (key) DO UPDATE SET value='0'"); // these money tests use amounts under the A$50 default minimum
  const env = { DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), PUBLIC_URL: 'http://localhost' };
  const p = privacy(env), store = new Store(pool, p), DAY = 86400000;
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const applicant = { first_name: 'Pat', last_name: 'Creator', phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: 'https://instagram.com/pat', audience: '1k to 10k' }] };
  const make = async email => (await store.approve((await store.apply(cleanApplication({ ...applicant, email }), 'test-ip')).id)).creator;
  let n = 0;
  const payment = async (daysAgo, extra = {}) => row(`INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,fee_pending,status)
    VALUES($1,$2,10000,300,9700,'aud',$3,$4,'seat') RETURNING *`, ['ch_m' + (++n), p.email(`buyer${n}@example.test`), new Date(Date.now() - daysAgo * DAY), !!extra.fee_pending]);
  const sale = async (creator, daysAgo, extra) => {
    const pay = await payment(daysAgo, extra);
    return row("INSERT INTO commissions(payment_id,creator_id,amount,ts,rate_bp) VALUES($1,$2,485,$3,500) RETURNING *", [pay.id, creator.id, pay.ts]);
  };
  const setDetails = c => pool.query("UPDATE creators SET payout_details_enc='v2:x',payout_method='bank',payout_last3='123' WHERE id=$1", [c.id]);

  await t.test('pay all skips lines still inside the hold', async () => {
    const c = await make('money-a@example.test'); await setDetails(c);
    const old = await sale(c, (HOLD / DAY) + 1), fresh = await sale(c, 2), fee = await sale(c, (HOLD / DAY) + 1, { fee_pending: true });
    await payouts.payAll(pool, c.id, 'TX-M1');
    const st = async x => (await row('SELECT status,payout_request_id FROM commissions WHERE id=$1', [x.id]));
    assert.equal((await st(old)).status, 'paid');
    assert.deepEqual(await st(fresh), { status: 'pending', payout_request_id: null });
    assert.deepEqual(await st(fee), { status: 'pending', payout_request_id: null });
    assert.equal(Number((await row("SELECT amount_cents FROM payout_requests WHERE reference='TX-M1'")).amount_cents), 485);
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='pay all recorded' AND target=$1", [String(c.id)]));
    // Nothing available: pay all records nothing.
    await payouts.payAll(pool, c.id, 'TX-M1b');
    assert.equal(await row("SELECT 1 FROM payout_requests WHERE reference='TX-M1b'"), undefined);
  });

  await t.test('console payable equals what pay all takes, and equals the creator side available', async () => {
    const c = await make('money-b@example.test'); await setDetails(c);
    await sale(c, (HOLD / DAY) + 3); await sale(c, (HOLD / DAY) + 1); await sale(c, 1); await sale(c, 5, { fee_pending: true });
    const now = Date.now();
    const line = (await hub.pendingPayouts(store, now)).find(r => String(r.creator_id) === String(c.id));
    assert.deepEqual([line.payable, line.held, line.waiting, line.owed, line.n], [970, 485, 485, 0, 4]);
    const creatorSide = (await payouts.earnings(pool, { ...c, payout_details_enc: 'v2:x' }, now)).totals;
    assert.equal(creatorSide.available, line.payable);
    await payouts.payAll(pool, c.id, 'TX-M2', now);
    assert.equal(Number((await row("SELECT amount_cents FROM payout_requests WHERE reference='TX-M2'")).amount_cents), line.payable);
    const after = (await hub.pendingPayouts(store, now)).find(r => String(r.creator_id) === String(c.id));
    assert.deepEqual([after.payable, after.held, after.waiting], [0, 485, 485]);
  });

  await t.test('record as paid pays exactly the amount the owner confirmed: a line clearing since page load is refused, not added', async () => {
    const c = await make('money-race@example.test'); await setDetails(c);
    await sale(c, (HOLD / DAY) + 3); const late = await sale(c, (HOLD / DAY) - 1);
    const shown = (await hub.pendingPayouts(store, Date.now())).find(r => String(r.creator_id) === String(c.id)).payable;
    assert.equal(shown, 485);
    const later = Date.now() + 2 * DAY; // the second line passes its hold between page load and Record
    await assert.rejects(payouts.payAll(pool, c.id, 'TX-RACE', later, { amount: shown, currency: 'aud' }),
      e => e.status === 409 && /amount changed to \$9\.70.*Reload Payouts/.test(e.publicMessage));
    assert.equal(await row("SELECT 1 FROM payout_requests WHERE reference='TX-RACE'"), undefined, 'nothing recorded');
    assert.equal((await row('SELECT status FROM commissions WHERE id=$1', [late.id])).status, 'pending');
    const fresh = (await hub.pendingPayouts(store, later)).find(r => String(r.creator_id) === String(c.id));
    assert.equal(fresh.lines, (await payouts.earnings(pool, { ...c, payout_details_enc: 'v2:x' }, later)).payKey, 'the creator profile and Payouts name the same lines');
    await payouts.payAll(pool, c.id, 'TX-RACE2', later, { amount: 970, currency: 'aud', lines: fresh.lines });
    assert.equal(Number((await row("SELECT amount_cents FROM payout_requests WHERE reference='TX-RACE2'")).amount_cents), 970);
  });

  await t.test('review 15 Dec: record as paid compares the exact lines confirmed, so two changes that cancel out are refused', async () => {
    const c = await make('money-lines@example.test'); await setDetails(c);
    await sale(c, (HOLD / DAY) + 3); await sale(c, (HOLD / DAY) - 1);
    const shown = (await hub.pendingPayouts(store, Date.now())).find(r => String(r.creator_id) === String(c.id));
    assert.equal(shown.payable, 485);
    // Since page load: the second line clears (+4.85) and a refund on an older sale opens a clawback (-4.85). Same total, different lines.
    const pay = await row('SELECT payment_id FROM commissions WHERE creator_id=$1 LIMIT 1', [c.id]);
    await pool.query("INSERT INTO commissions(payment_id,creator_id,amount,ts,rate_bp,status) VALUES($1,$2,-485,now(),500,'clawback_owed')", [pay.payment_id, c.id]);
    const later = Date.now() + 2 * DAY;
    assert.equal((await hub.pendingPayouts(store, later)).find(r => String(r.creator_id) === String(c.id)).payable, 485, 'the total did not change');
    await assert.rejects(payouts.payAll(pool, c.id, 'TX-SWAP', later, { amount: 485, currency: 'aud', lines: shown.lines }),
      e => e.status === 409 && /lines to pay changed/.test(e.publicMessage));
    assert.equal(await row("SELECT 1 FROM payout_requests WHERE reference='TX-SWAP'"), undefined, 'nothing recorded');
    await assert.rejects(payouts.payAll(pool, c.id, 'TX-NOLINES', later, { amount: 485, currency: 'aud' }), e => e.status === 409, 'a confirmation without its lines is refused');
  });

  await t.test('an unattributed sale is credited once only, inside the window', async () => {
    const c = await make('money-c@example.test'), pay = await payment(20);
    assert.ok((await unattributed.queue(store)).some(r => String(r.id) === String(pay.id)));
    await assert.rejects(unattributed.credit(store, pay.id, { creator_id: c.id, touched_on: '2026-01-01', reason: '' }), e => e.status === 400);
    const outside = new Date(+pay.ts - WINDOW - DAY).toISOString();
    await assert.rejects(unattributed.credit(store, pay.id, { creator_id: c.id, touched_on: outside, reason: 'Paid with work email' }), e => e.status === 409);
    const touched_on = new Date(+pay.ts - 3 * DAY).toISOString(), body = { creator_id: c.id, touched_on, reason: 'Paid with work email' };
    const results = await Promise.allSettled([unattributed.credit(store, pay.id, body), unattributed.credit(store, pay.id, body)]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(results.find(r => r.status === 'rejected').reason.status, 409);
    const com = await row("SELECT * FROM commissions WHERE payment_id=$1", [pay.id]);
    assert.deepEqual([com.status, Number(com.amount), String(com.creator_id), com.rate_bp], ['pending', 485, String(c.id), 500]);
    assert.ok(!(await unattributed.queue(store)).some(r => String(r.id) === String(pay.id)));
    // Credited commission follows the same hold: 20 days old, so it is available to the creator.
    assert.equal((await payouts.earnings(pool, c)).totals.available, 485);
  });

  await t.test('a credit is audited and its reason is encrypted', async () => {
    const c = await make('money-d@example.test'), pay = await payment(10);
    await unattributed.credit(store, pay.id, { creator_id: c.id, touched_on: new Date(+pay.ts - DAY).toISOString(), reason: 'Buyer named Pat on the call' });
    const audit = await row("SELECT * FROM admin_audit WHERE action='sale credited to creator' AND target=$1", [String(pay.id)]);
    assert.ok(audit); assert.match(audit.detail, new RegExp(`creator ${c.id}`)); assert.doesNotMatch(audit.detail, /Pat/);
    const credit = await row('SELECT * FROM payment_credits WHERE payment_id=$1', [pay.id]);
    assert.doesNotMatch(credit.reason_enc, /Pat/);
    assert.equal(unattributed.readReason(store, credit), 'Buyer named Pat on the call');
  });

  await t.test('a manual sale lands in the queue with an encrypted note and can be credited', async () => {
    const c = await make('money-e@example.test');
    await assert.rejects(unattributed.recordSale(store, { gross_cents: 699700, fee_cents: 0, sold_on: '2026-12-01', note: '' }), e => e.status === 400);
    await assert.rejects(unattributed.recordSale(store, { gross_cents: '12.50', sold_on: '2026-12-01', note: 'x' }), e => e.status === 400);
    const sold_on = new Date(Date.now() - 5 * DAY).toISOString().slice(0, 10);
    const s = await unattributed.recordSale(store, { gross_cents: 699700, fee_cents: 0, sold_on, note: 'Bank transfer ref ABC123', email: 'Buyer@Example.test' });
    const saved = await row('SELECT * FROM payments WHERE id=$1', [s.id]);
    assert.equal(saved.manual, true); assert.doesNotMatch(saved.manual_note_enc, /ABC123/); assert.equal(saved.email_hmac, p.email('buyer@example.test'));
    const q = (await unattributed.queue(store)).find(r => String(r.id) === String(s.id));
    assert.equal(q.note, 'Bank transfer ref ABC123'); assert.equal(q.net, 699700);
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='manual sale recorded' AND target=$1", [String(s.id)]));
    const com = await unattributed.credit(store, s.id, { creator_id: c.id, touched_on: sold_on, reason: 'Finance deal via creator' });
    assert.equal(Number(com.amount), 34985);
  });
  // docs/journeys/money.md B1, B2, B5, M1, M2, M3, M4, M5, M8, P2.
  await t.test('B1: a commission held for review is never paid by Pay all and never counted payable', async () => {
    const c = await make('money-held@example.test'); await setDetails(c);
    const h = await sale(c, (HOLD / DAY) + 1); await pool.query("UPDATE commissions SET review_status='held',flags='{self_referral}' WHERE id=$1", [h.id]);
    const g = (await hub.pendingPayouts(store)).find(r => String(r.creator_id) === String(c.id));
    assert.deepEqual([g.payable, g.review, g.held], [0, 485, 0], 'held for review, not payable');
    await payouts.payAll(pool, c.id, 'TX-HELD');
    assert.deepEqual(await row('SELECT status,review_status,payout_request_id FROM commissions WHERE id=$1', [h.id]), { status: 'pending', review_status: 'held', payout_request_id: null });
    // M4: the creator sees it as being checked, with no past "ready" date.
    const e = await payouts.earnings(pool, { ...c, payout_details_enc: 'v2:x' });
    const l = e.lines.find(x => x.kind === 'sale'); assert.equal(l.held, true); assert.equal(l.available_on, null);
    assert.deepEqual([e.totals.available, e.totals.pending, e.totals.review, e.totals.next], [0, 485, 485, null]);
    // B2: Home tasks and the Sales page both point at the review.
    const S = { pool, store, privacy: p, env }, cd = require('../backend/lib/console-data'), cp = require('../backend/lib/console-pages');
    assert.ok((await cd.tasks(S, { quiet: true })).some(x => x.id === 'review-held' && x.href === '/admin/commissions'));
    assert.equal((await cp.salesPage(S, false)).sales.find(x => x.creatorId === String(c.id)).state, 'review');
    const pp = await cp.payoutsPage(S, false);
    assert.ok(pp.hold.some(x => x.creatorId === String(c.id) && x.why === 'review')); assert.ok(!pp.pay.some(x => x.creatorId === String(c.id)));
    await pool.query("UPDATE commissions SET review_status='voided' WHERE id=$1", [h.id]);
  });

  await t.test('B4: a payment that needs review shows as a task and can be counted as a seat from the console route', async () => {
    const pay = await row(`INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,status) VALUES('ch_nr',$1,10000,300,9700,'aud',now(),'needs_review') RETURNING id`, [p.email('nr@example.test')]);
    const S = { pool, store, privacy: p, env };
    assert.ok((await require('../backend/lib/console-data').tasks(S, { quiet: true })).some(x => x.id === 'review-payments'));
    const r = await require('../backend/lib/console-links-routes').post(S, new URL('http://x/admin/commissions/payments/' + pay.id + '/approve'), {}, { by: 'owner' });
    assert.equal(r.location, '/admin/commissions');
    assert.equal((await row('SELECT status FROM payments WHERE id=$1', [pay.id])).status, 'seat');
    const team = require('../backend/lib/team');
    assert.throws(() => team.authorize({ perms: { areas: { payouts: { v: true, e: true } }, rec: false } }, 'POST', '/admin/commissions/payments/1/approve'), e => e.status === 403, 'needs Record payouts');
  });

  await t.test('M1, M2, M3, M5: money figures agree across Home, Payouts, the profile and the creator', async () => {
    const c = await make('money-agree@example.test'); await setDetails(c);
    await sale(c, (HOLD / DAY) + 2); await sale(c, (HOLD / DAY) + 1);
    const req = await payouts.requestPayout(pool, c.id);
    // M3: lines in the open request are "requested", not "ready to request".
    const e = await payouts.earnings(pool, { ...c, payout_details_enc: 'v2:x' });
    assert.deepEqual([e.totals.available, e.totals.requested], [0, 970]); assert.ok(e.lines.filter(x => x.kind === 'sale').every(x => x.state === 'requested'));
    const cc = { ...c, payout_details_enc: 'v2:x' }, x = await require('../apps/creator-portal/backend/portal-data').context({ pool, store, env }, cc, []);
    const html = require('../apps/creator-portal/backend/portal-pages').earnings(cc, e, x, 'x', {}, 'ready');
    assert.match(html, /<p class="v-k">Payout requested<\/p>/); assert.doesNotMatch(html, /Ready to request/);
    // M2: Home "ready" equals the Payouts "To pay" total, open requests included.
    const S = { pool, store, privacy: p, env }, cd = require('../backend/lib/console-data'), cp = require('../backend/lib/console-pages');
    const pp = await cp.payoutsPage(S, false), o = await cd.owed(S);
    assert.equal(o.ready, pp.pay.reduce((n, x) => n + x.amount, 0)); assert.ok(pp.pay.some(x => x.type === 'request' && x.id === String(req.id)));
    // B5: the request row offers Cancel, and cancelling frees the lines.
    const v = require('../apps/admin-portal/backend/console-views-more').payoutsPage(pp, 'tok', '', 'pay');
    assert.match(v, new RegExp(`action="/admin/payouts/${req.id}/cancel"`)); assert.match(v, new RegExp(`id="pay-request-${req.id}"`));
    await payouts.cancel(pool, req.id, 'Test');
    // M1, M5: a clawback lowers what is payable and shows as owed back once it exceeds it.
    const pay = await row("SELECT payment_id FROM commissions WHERE creator_id=$1 LIMIT 1", [c.id]);
    await pool.query("INSERT INTO commissions(payment_id,creator_id,amount,ts,rate_bp,status) VALUES($1,$2,-1500,now(),500,'clawback_owed')", [pay.payment_id, c.id]);
    const e2 = await payouts.earnings(pool, { ...c, payout_details_enc: 'v2:x' });
    assert.deepEqual([e2.totals.available, e2.totals.owed], [970, 1500]);
    const prof = require('../apps/admin-portal/backend/console-views');
    assert.equal(Math.max(0, e2.totals.available - e2.totals.owed), 0);
    const pp2 = await cp.payoutsPage(S, false);
    assert.deepEqual(pp2.owedBack.find(x => x.creatorId === String(c.id))?.amount, 530); assert.ok(!pp2.pay.some(x => x.creatorId === String(c.id)));
    assert.match(require('../apps/admin-portal/backend/console-views-more').payoutsPage(pp2, 'tok', '', 'hold'), new RegExp(`/admin/creators/${c.id}/clawbacks`));
    assert.equal((await cd.owed(S)).owedBack >= 530, true);
    assert.ok(prof);
  });

  await t.test('M8 and P2: fee-pending lines are on hold, and Pay all refuses a creator with no payout details', async () => {
    const c = await make('money-fee@example.test');
    await sale(c, (HOLD / DAY) + 1, { fee_pending: true }); await sale(c, (HOLD / DAY) + 1);
    const S = { pool, store, privacy: p, env }, pp = await require('../backend/lib/console-pages').payoutsPage(S, false);
    assert.ok(pp.hold.some(x => x.creatorId === String(c.id) && x.why === 'fees'));
    await assert.rejects(payouts.payAll(pool, c.id, 'TX-NODETAILS'), e => e.status === 409 && /no payout details/.test(e.publicMessage));
  });

  await t.test('owner notes 14 Dec: Settings, Commission publishes a terms version that new sales use from its start; past commissions keep theirs', async () => {
    const settings = require('../backend/lib/console-settings'), S = { pool, store, privacy: p, env }, owner = { role: 'owner' };
    const c = await make('money-terms@example.test');
    // A sale under version 1, made now: 5%, held 14 days.
    const buy = async (email, clickDaysAgo) => {
      const h = p.email(email);
      await pool.query("INSERT INTO clicks(creator_id,ts,ip_hmac,ua,utm,cookie_id,counted,email_hmac) VALUES($1,$2,'ip','ua','{}',$3,true,$4)", [c.id, new Date(Date.now() - clickDaysAgo * DAY), crypto.randomBytes(32).toString('base64url').slice(0, 43), h]);
      const pay = await row("INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,status) VALUES($1,$2,10000,300,9700,'aud',now(),'needs_review') RETURNING id", ['ch_terms_' + (++n), h]);
      await require('../backend/lib/payments').approvePayment(pool, pay.id).catch(() => {});
      return row('SELECT c.rate_bp,c.amount,round(extract(epoch FROM c.payable_at-p.ts)/86400)::int AS hold FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.payment_id=$1', [pay.id]);
    };
    const before = await buy('terms-1@example.test', 1);
    assert.deepEqual([before.rate_bp, Number(before.amount), before.hold], [500, 485, 14]);
    // Refused: not the owner, bad values, a day in the past, no reason.
    const ok = { rate: '8', window_days: '90', hold_days: '7', starts: new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' }), reason: 'Launch offer' };
    await assert.rejects(settings.commission(S, { role: 'admin' }, ok), e => e.status === 403);
    for (const bad of [{ rate: '91' }, { rate: 'x' }, { window_days: '0' }, { hold_days: '400' }, { starts: '2020-01-01' }, { reason: '' }]) await assert.rejects(settings.commission(S, owner, { ...ok, ...bad }), e => e.status === 400, JSON.stringify(bad));
    const later = await settings.commission(S, owner, { ...ok, starts: '2099-01-01', rate: '9' });
    assert.equal((await buy('terms-2@example.test', 1)).rate_bp, 500, 'a version that starts later changes nothing today');
    const v = await settings.commission(S, owner, ok);
    assert.ok(await row("SELECT 1 AS x FROM admin_audit WHERE action='attribution terms published' AND target=$1", ['v' + v.version]), 'audit logged');
    const after = await buy('terms-3@example.test', 1);
    assert.deepEqual([after.rate_bp, Number(after.amount), after.hold], [800, 776, 7], 'new sales take the new rate and hold');
    // Review 15 Dec 2: a corrected payment time moves an unpaid line by the hold in force (7 days), never a fixed 14. A paid line keeps its date.
    const holdOf = id => row('SELECT round(extract(epoch FROM c.payable_at-p.ts)/86400)::int AS hold,c.payable_at FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.id=$1', [id]);
    const moved = await buy('terms-move@example.test', 1), kept = await buy('terms-kept@example.test', 1);
    const [mv, kp] = await Promise.all(['terms-move@example.test', 'terms-kept@example.test'].map(e => row('SELECT c.id,c.payment_id FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.email_hmac=$1', [p.email(e)])));
    assert.deepEqual([moved.hold, kept.hold], [7, 7]);
    await pool.query("UPDATE commissions SET status='paid',paid_at=now() WHERE id=$1", [kp.id]);
    const keptAt = (await holdOf(kp.id)).payable_at;
    await pool.query("UPDATE payments SET ts=ts+interval '1 hour' WHERE id=ANY($1::bigint[])", [[mv.payment_id, kp.payment_id]]);
    assert.equal((await holdOf(mv.id)).hold, 7, 'the unpaid line follows the corrected time with its 7 day hold');
    assert.equal(+(await holdOf(kp.id)).payable_at, +keptAt, 'the paid line keeps its date');
    // Review 15 Dec, finding 3: the creator Earnings page, the bell and the classic profile state the terms in force, not the fixed 5%, 90 and 14.
    const cx = { ...c, payout_details_enc: 'v2:x' }, en = await payouts.earnings(pool, cx), px = await require('../apps/creator-portal/backend/portal-data').context({ pool, store, env }, cx, []);
    const earnHtml = require('../apps/creator-portal/backend/portal-pages').earnings(cx, en, px, 'x', {}, 'pending');
    assert.doesNotMatch(earnHtml.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/g, '').replace(/<[^>]*>/g, ' '), /\d\s?%|\bnet of\b|\bfees?\b/, 'the rate is never shown to creators'); assert.doesNotMatch(earnHtml, /How commission works|For 90 days|refund period ends/, 'Stripe Express: Earnings carries no explainer block (owner standard 14 Dec); the terms live in the agreement');
    const joined = px.bell.find(b => b.kind === 'joined');
    assert.equal(+joined.until, +new Date(+joined.ts + 7 * DAY), 'the bell dates the newest commission from its own hold');
    const classic = require('../apps/admin-portal/backend/admin-views').creator(cx, '', await require('../backend/lib/portal').report(pool, c.id, new URLSearchParams('range=30')), 'x', { PUBLIC_URL: 'https://x.test' }, undefined, { ...en, life: { registrations: 0, partners: 0, paid: 0 } }, new URLSearchParams('tab=settings'));
    assert.match(classic, /Standard 8%/); assert.doesNotMatch(classic, /Standard 5%/);
    assert.equal((await buy('terms-4@example.test', 100)), undefined, 'a click outside the 90 day window credits nothing');
    const again = await row('SELECT c.rate_bp,c.amount,round(extract(epoch FROM c.payable_at-p.ts)/86400)::int AS hold FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.rate_bp=500 AND c.creator_id=$1 ORDER BY c.id LIMIT 1', [c.id]);
    assert.deepEqual([again.rate_bp, Number(again.amount), again.hold], [500, 485, 14], 'the earlier commission is never rewritten');
    const shown = (await settings.load(S)).commission;
    assert.deepEqual(shown.map(x => [x.version, x.percent, x.windowDays, x.holdDays]), [[v.version, 8, 90, 7], [later.version, 9, 90, 7]], 'Settings shows the live version and the one scheduled');
    const ag = require('../backend/lib/agreement'), at = ag.terms(await ag.settingsOf(pool));
    assert.deepEqual([at.rate, at.hold_days], ['8%', '7'], 'the agreement states the terms in force');
    // Review 15 Dec, finding 4: once an agreement promising 30 days notice is published, a cut cannot start sooner. A raise can start today.
    await pool.query("INSERT INTO agreement_versions(version,body,body_sha256,material,effective_at,published_by) VALUES('2026-12-01','x',repeat('b',64),false,now(),'test') ON CONFLICT DO NOTHING");
    for (const cut of [{ rate: '3' }, { hold_days: '30' }, { window_days: '30' }])
      await assert.rejects(settings.commission(S, owner, { ...ok, ...cut }), e => e.status === 409 && /promised 30 days notice\. Choose a day from /.test(e.publicMessage), JSON.stringify(cut));
    const cutDay = new Date(Date.now() + 30 * DAY).toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' });
    await assert.rejects(settings.commission(S, owner, { ...ok, rate: '3', starts: new Date(Date.now() + 29 * DAY).toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' }) }), e => e.status === 409, 'a day short of the notice');
    const cut = await settings.commission(S, owner, { ...ok, rate: '3', starts: cutDay });
    assert.equal(cut.commission_bp, 300, 'a cut from the end of the notice is taken');
    const sheet = require('../apps/admin-portal/backend/console-team').settingsPage(await settings.load(S), { csrf: 'x' });
    assert.ok(sheet.includes(`starts ${new Date(cutDay + 'T00:00:00+10:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Brisbane' })} or later`), 'the sheet names the first day a cut can start');
    assert.match(sheet, /To undo one, publish the old values from a later day/);
    // Finding 6: a second version on a scheduled day is refused in words, not by the unique index.
    await assert.rejects(settings.commission(S, owner, { ...ok, rate: '4', starts: cutDay }), e => e.status === 409 && /^Terms already start on .+ Pick another day, or publish the old values from a later day to undo it\.$/.test(e.publicMessage));
    // Finding 12: a raise starts today; a double click on Save does not publish it twice.
    const raise = await settings.commission(S, owner, { ...ok, rate: '10' });
    assert.equal(raise.commission_bp, 1000);
    const count = (await row('SELECT count(*)::int n FROM attr_terms')).n;
    await assert.rejects(settings.commission(S, owner, { ...ok, rate: '10' }), { status: 409, publicMessage: /Nothing changed/ });
    assert.equal((await row('SELECT count(*)::int n FROM attr_terms')).n, count, 'no duplicate version');
    // Review 15 Dec 2, finding 1: 11% is scheduled in 10 days. A 12% raise today would make that version a cut with 10 days notice, not 30.
    const soon = new Date(Date.now() + 10 * DAY).toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' });
    await settings.commission(S, owner, { ...ok, rate: '11', starts: soon });
    await assert.rejects(settings.commission(S, owner, { ...ok, rate: '12' }), e => e.status === 409 && /^The terms from .+ would then be a cut with less than the 30 days notice creators were promised\. Choose a day after /.test(e.publicMessage));
    assert.equal((await row('SELECT count(*)::int n FROM attr_terms')).n, count + 1, 'the raise was not published');
  });

  await t.test('review 15 Dec, finding 7: a shorter window later never strips credit from a sign-up locked under the old one', async () => {
    const c = await make('money-lock@example.test'), h = p.email('locked-guest@example.test');
    // Signed up through the creator 10 days ago, under a 90 day window. A 30 day window starts in 35 days; the guest buys in 60.
    await pool.query("INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,cookie_id,attributed_at) VALUES($1,$2,'x','ip','lock-cookie',$3)", [c.id, h, new Date(Date.now() - 10 * DAY)]);
    await pool.query(`INSERT INTO attr_terms(version,commission_bp,click_window_days,sale_window_days,hold_days,notice_days,credit_policy,effective_from,reason,created_by)
      SELECT max(version)+1,500,30,30,14,0,'lock_at_signup',$1,'shorter window','test' FROM attr_terms`, [new Date(Date.now() + 35 * DAY)]);
    const pay = await row("INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,status) VALUES('ch_locked',$1,10000,300,9700,'aud',$2,'needs_review') RETURNING id", [h, new Date(Date.now() + 60 * DAY)]);
    await require('../backend/lib/payments').approvePayment(pool, pay.id).catch(() => {});
    assert.equal(String((await row('SELECT creator_id FROM commissions WHERE payment_id=$1', [pay.id]))?.creator_id), String(c.id), 'the sale keeps the creator credited at sign-up');
  });

  await t.test('review 15 Dec, finding 8: Sales, the credit chain and the workflow stats date a commission from its own hold, as Payouts does', async () => {
    const S = { pool, store, privacy: p, env }, cp = require('../backend/lib/console-pages'), wf = require('../apps/admin-portal/backend/console-workflows');
    const c = await make('money-due@example.test'); await setDetails(c);
    const cleared = (await wf.moneyRules(S)).find(r => r.id === 'hold').n;
    // Sold 8 days ago under a 7 day hold: payable since yesterday.
    const pay = await payment(8);
    await pool.query('INSERT INTO commissions(payment_id,creator_id,amount,ts,rate_bp,payable_at) VALUES($1,$2,485,$3,500,$4)', [pay.id, c.id, pay.ts, new Date(+pay.ts + 7 * DAY)]);
    const sale = (await cp.salesPage(S, false)).sales.find(x => x.id === String(pay.id));
    assert.deepEqual([sale.state, +sale.payableOn], ['payable', +pay.ts + 7 * DAY], 'Sales reads the commission payable date');
    assert.ok((await cp.payoutsPage(S, false)).pay.some(x => x.creatorId === String(c.id)), 'and Payouts agrees it is ready to pay');
    const chain = (await cp.linksPage(S, '30', `buyer${n}@example.test`, false)).chain;
    assert.equal(+chain.available, +pay.ts + 7 * DAY, 'the credit chain names the same day');
    assert.equal((await wf.moneyRules(S)).find(r => r.id === 'hold').n, cleared + 1, 'the hold-ends stat counts it');
  });

  await t.test('review 15 Dec, findings 9 and 11: the 24 hour chart holds no clicks from this hour yesterday; the 90 day range says 90d', async () => {
    const S = { pool, store, privacy: p, env }, cp = require('../backend/lib/console-pages'), c = await make('money-hours@example.test');
    // Just inside 24 hours ago and the same Brisbane hour as now, a day earlier. "Now" is pinned to half past the hour and handed
    // to linksPage, so the click cannot slip into the next hour when the test runs in the last second of one.
    const now = Math.floor(Date.now() / 3600000) * 3600000 + 1800000;
    await pool.query("INSERT INTO clicks(creator_id,ts,ip_hmac,ua,utm,cookie_id,counted) VALUES($1,$2,'ip','ua','{}',$3,true)", [c.id, new Date(now - DAY + 1000), crypto.randomBytes(32).toString('base64url').slice(0, 43)]);
    const d = await cp.linksPage(S, '1', null, false, now), mine = d.links.filter(l => l.creatorId === String(c.id));
    assert.equal(mine.reduce((n, l) => n + l.series.at(-1), 0), 0, 'This hour so far holds no click from yesterday');
    assert.equal(mine.reduce((n, l) => n + l.clicks, 0), 0, 'the click is outside the 24 hours shown');
    const html = require('../apps/admin-portal/backend/console-views-more').linksPage(d, 'x', { PUBLIC_URL: 'https://x.test' }, '', {});
    assert.match(html, />90d<\/a>/); assert.doesNotMatch(html, />All<\/a>/);
  });

  await t.test('the 24 hour chart at the last millisecond of an hour: window, buckets and totals agree', async () => {
    const S = { pool, store, privacy: p, env }, cp = require('../backend/lib/console-pages'), c = await make('money-hour-edge@example.test');
    const now = Math.floor(Date.now() / 3600000) * 3600000 - 1, ago = now - DAY + 1000; // 1 s inside 24 hours, so already in the next hour yesterday
    const add = (ts) => pool.query("INSERT INTO clicks(creator_id,ts,ip_hmac,ua,utm,cookie_id,counted) VALUES($1,$2,'ip','ua','{}',$3,true)", [c.id, new Date(ts), crypto.randomBytes(32).toString('base64url').slice(0, 43)]);
    await add(ago); await add(now - 1000); await add(now + 2000); // the oldest hour, this hour, and the next hour (after "now")
    const d = await cp.linksPage(S, '1', null, false, now), mine = d.links.filter(l => l.creatorId === String(c.id));
    const hourOf = ts => new Date(ts).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', hour: '2-digit', hourCycle: 'h23' });
    assert.equal(d.keys.at(-1), hourOf(now), 'the last bucket is the hour "now" is in');
    assert.equal(d.keys[0], hourOf(ago), 'the oldest bucket is the hour after this one, yesterday');
    assert.deepEqual([mine.reduce((n, l) => n + l.series[0], 0), mine.reduce((n, l) => n + l.series.at(-1), 0)], [1, 1], 'yesterday\'s click is in the oldest bucket, not this hour');
    assert.equal(mine.reduce((n, l) => n + l.clicks, 0), 2, 'the next hour\'s click is outside the window, so it cannot wrap into the oldest bucket');
  });
});

// Review 15 Dec 2, finding 5: the hold is versioned, so each commission has its own. No console line states a fixed 14 days.
test('review 15 Dec 2, finding 5: no console line states a fixed 14 day hold', () => {
  assert.doesNotMatch(require('../backend/lib/results').line('/admin/unattributed/5/credit'), /\d+ day/);
  const page = require('../apps/admin-portal/backend/admin-views').payouts([{ creator_id: 1, display_name: 'A', code: 'a', n: 1, payable: 100, currency: 'aud', lines: 'x'.repeat(22) }], 'x', [], new URLSearchParams('tab=pending'));
  assert.match(page, /Payable now/); assert.doesNotMatch(page, /14 day/);
  for (const f of ['../apps/admin-portal/backend/admin-views.js', '../apps/admin-portal/backend/links-control-views.js'])
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, f), 'utf8'), /14 day hold/, f);
});
