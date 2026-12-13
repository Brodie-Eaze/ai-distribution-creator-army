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
  const env = { DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4) };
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
});
