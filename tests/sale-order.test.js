// A sale is suggested to the last creator link recorded before it (OWNER-DECISIONS C1, today's rule). Stripe stamps the charge on its own clock, in whole
// seconds, and nothing ties that clock to ours, so no click is ever proven to come first. These tests pin that nothing is awarded on that alone, that
// the records are kept and shown, and that only the owner, or the owner's setting, releases a hold.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate } = require('../backend/lib/db');
const { privacy, signSession, adminBinding } = require('../backend/lib/security');
const { Store } = require('../backend/lib/store');
const { cleanApplication } = require('../backend/lib/input');
const { handleStripe, recheckOrder, reviewCommission } = require('../backend/lib/payments');
const links = require('../backend/lib/links');
const payouts = require('../backend/lib/payouts'), { commissionState } = payouts;
const unattributed = require('../backend/lib/unattributed');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

test('which click a sale belongs to', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'ord_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
      if (server) await new Promise(r => server.close(r));
      if (pool) await pool.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      if (dir) {
        try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch { /* Startup may have failed. */ }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-ord-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool);

  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ef'.repeat(32), HMAC_KEY: 'master-page-key-'.repeat(3), ADMIN_PASSWORD: 'owner-' + crypto.randomBytes(6).toString('hex'), PUBLIC_URL: 'http://localhost', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat' };
  const p = privacy(env), store = new Store(pool, p, env);
  // The one-time upgrades a server runs on an empty database, before anyone signs up.
  const upgrade = require('../backend/lib/upgrade'); await upgrade.upgradePrivacy(pool, p, env); await upgrade.upgradeReviewFixes(pool, p);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const approve = async (first, email) => (await store.approve((await store.apply(cleanApplication({ first_name: first, last_name: 'Creator', email, phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: `https://instagram.com/${email.split('@')[0]}`, audience: '1k to 10k' }] }), 'ip')).id)).creator;
  const ann = String((await approve('Ann', 'ann@example.test')).id), bo = String((await approve('Bo', 'bo@example.test')).id);
  const S = Math.floor(Date.now() / 1000) - 3600, at = ms => new Date(S * 1000 + ms), DAY = 86400000; // the charge is stamped S, an hour ago
  let n = 0, ev = 0;
  const person = () => { const e = `buyer${++n}@example.test`; return { e, h: p.email(e), ch: `ch_ord_${n}`, cid: crypto.randomBytes(32).toString('base64url') }; };
  // A creator's link followed by a sign-up from it: the sign-up is what names the creator of a sale (R-41), and its time is the click's.
  const CAME = "INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,attributed_at,ts) VALUES($1,$2,$3,'ip',$4,$4)";
  const click = (who, creator, ms, db = pool) => db.query(CAME, [creator, who.h, p.encrypt(JSON.stringify({ first_name: 'Sam', last_name: 'Buyer', email: who.e, phone: '0400000000' }), 'registrations.payload_enc'), at(ms)]);
  const signUp = (who, creator, ms) => pool.query("INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,attributed_at,ts) VALUES($1,$2,$3,'ip',$4,$4)", [creator, who.h, p.encrypt(JSON.stringify({ first_name: 'Sam', last_name: 'Buyer', email: who.e, phone: '0400000000' }), 'registrations.payload_enc'), at(ms)]);
  const event = (who, type = 'charge.succeeded', o = {}) => ({ id: o.id || `evt_ord_${++ev}`, type, ...'eventCreated' in o ? o.eventCreated && { created: o.eventCreated } : { created: S + 1 }, data: { object: { id: who.ch, amount: 99700, amount_refunded: o.refunded || 0, created: S, currency: 'aud',
    receipt_email: who.e, metadata: { product_id: 'prod_seat', ...o.meta }, balance_transaction: { id: 'txn_' + who.ch, fee: 2000, net: 97700, currency: 'aud' }, ...o.charge } } });
  const send = e => handleStripe(pool, e, env, p, () => {});
  const sale = who => row(`SELECT c.id::text,c.creator_id::text AS creator,c.review_status AS review,c.flags,c.status,c.payout_request_id,c.payable_at,p.id::text AS payment,p.fee_pending,p.status AS payment_status,p.ts AS payment_ts
    FROM payments p LEFT JOIN commissions c ON c.payment_id=p.id AND c.status<>'clawback_owed' WHERE p.stripe_charge_id=$1`, [who.ch]);
  const brief = async who => { const s = await sale(who); return s && s.creator ? `${s.creator === ann ? 'Ann' : 'Bo'} ${s.review}` : 'nobody'; };
  const audits = async (who, like = '%') => (await pool.query("SELECT action,detail FROM admin_audit WHERE target=$1 AND action LIKE $2 ORDER BY id", [(await sale(who)).id, like])).rows;
  const setting = async v => { await pool.query("INSERT INTO platform_settings(key,value) VALUES('links_unproven_order',$1) ON CONFLICT(key) DO UPDATE SET value=$1", [v]); links.forget(); };

  // [what, Ann's click, Bo's click, result]. Times in ms from the start of the charge's second, as our clock recorded them.
  const cases = [['only one creator, a day before', -DAY, null, 'Ann'], ['only one creator, 1 ms before', -1, null, 'Ann'], ['exactly on the second', 0, null, 'Ann'],
    ['two creators, seconds apart', -5000, -1000, 'Bo'], ['two creators, far more than any clock drift apart', -60 * DAY, -10 * DAY, 'Bo'],
    ['a rival recorded inside the charge\'s second', -DAY, 600, 'Ann'], ['a rival recorded ten minutes after the second, before we heard', -DAY, 600000, 'Ann'],
    ['only one creator, recorded just after the second', 1, null, null], ['only one creator, recorded ten minutes after', 600000, null, null],
    ['at the edge of the 90 days', -90 * DAY, null, 'Ann'], ['a millisecond outside the 90 days', -90 * DAY - 1, null, null]];
  for (const [what, a, b, who] of cases) await t.test(`${what}: ${who ? `${who} is suggested and held` : 'nobody is credited, and the owner sees the sale'}`, async () => {
    const w = person(); await click(w, ann, a); if (b !== null) await click(w, bo, b);
    await send(event(w)); assert.equal(await brief(w), who ? `${who} held` : 'nobody');
    if (who) {
      const s = await sale(w); assert.deepEqual(s.flags, ['unclear_order']); assert.equal(commissionState({ ...s, review_status: s.review }, Date.now() + 400 * DAY), 'pending', 'no date ever makes it payable');
      const [e] = await audits(w); assert.equal(e.action, 'sale order unclear'); assert.match(e.detail, /Stripe's clock, to the second/); assert.match(e.detail, /Creator records, our clock/); assert.match(e.detail, /ann-/);
      if (b !== null) assert.match(e.detail, /bo-/, 'the competing click is in the evidence, whichever side of the second it falls');
    } else assert.ok((await unattributed.queue(store)).find(x => String(x.id) === String(n) || x.records.includes('Charge made')), 'in Unattributed sales with its records');
  });
  await t.test('a sale nobody is credited for shows the late click to the owner', async () => {
    const w = person(); await click(w, ann, 600); await send(event(w)); const { payment } = await sale(w);
    assert.match((await unattributed.queue(store)).find(x => String(x.id) === payment).records, /ann-/);
  });
  await t.test('a buyer with many records: the sale is saved, every record is kept, a later one is read, and the owner can answer', async () => {
    const w = person(); for (let i = 40; i; i--) await click(w, i % 2 ? ann : bo, -i * 60000);
    await send(event(w)); assert.equal(await brief(w), 'Ann held'); const kept = async () => (await audits(w, 'sale order%')).map(e => e.detail.match(/(ann|bo)-/g).length); assert.deepEqual(await kept(), [40]);
    await click(w, bo, 700); const told = []; await recheckOrder(pool, m => told.push(m)); assert.deepEqual(told, []); assert.deepEqual(await kept(), [40, 41]);
    await reviewCommission(pool, (await sale(w)).id, 'approve', 'Asked the buyer', 'owner'); assert.equal(await brief(w), 'Ann approved');
    const none = person(); for (let i = 40; i; i--) await click(none, ann, i); await send(event(none)); assert.equal(await brief(none), 'nobody');
    await unattributed.credit(store, (await sale(none)).payment, { creator_id: ann, touched_on: new Date(+at(0) + 10 * 3600000).toISOString().slice(0, 10), reason: 'Asked the buyer' }); assert.equal(await brief(none), 'Ann clear');
  });
  await t.test('the owner can choose to credit by recorded time, which keeps the same evidence', async () => {
    await setting('accept');
    try { const w = person(); await click(w, ann, -DAY); await click(w, bo, -1000); await send(event(w)); assert.equal(await brief(w), 'Bo clear');
      const [e] = await audits(w); assert.equal(e.action, 'sale order recorded'); assert.match(e.detail, /ann-.*bo-|bo-.*ann-/);
      const late = person(); await click(late, ann, 1); await send(event(late)); assert.equal(await brief(late), 'nobody', 'recorded after the second is still not before it');
    } finally { await setting('hold'); }
  });
  await t.test('a visitor id in the charge\'s metadata never releases a hold or picks a creator: reused, forwarded, tampered or replayed', async () => {
    const own = person(); await click(own, ann, -DAY); await click(own, bo, 600); await send(event(own, 'charge.succeeded', { meta: { ca_cid: own.cid } })); assert.equal(await brief(own), 'Ann held', 'the same id clicked both, so it says nothing about order');
    const other = person(); await send(event(other, 'charge.succeeded', { meta: { ca_cid: own.cid } })); assert.equal(await brief(other), 'nobody', 'someone else\'s id on this charge credits nobody');
    const bad = person(); await click(bad, ann, -DAY); await send(event(bad, 'charge.succeeded', { meta: { ca_cid: own.cid.slice(0, -1) + '_' } })); assert.equal(await brief(bad), 'Ann held');
    await send(event(bad, 'charge.refunded', { refunded: 100, meta: { ca_cid: bad.cid } })); assert.equal(await brief(bad), 'Ann held', 'metadata changed later releases nothing');
  });
  await t.test('only money taken is a sale: a pending charge and an uncaptured card hold are not, and their capture is', async () => {
    const w = person(); await click(w, ann, -DAY);
    await send(event(w, 'charge.succeeded', { charge: { status: 'pending' } })); await send(event(w, 'charge.succeeded', { charge: { status: 'succeeded', captured: false } })); assert.equal(await sale(w), undefined);
    await send(event(w, 'charge.captured', { charge: { status: 'succeeded', captured: true } })); assert.equal(await brief(w), 'Ann held');
  });
  await t.test('the same event twice at once, again later, and a second event for the same charge: one sale, one record', async () => {
    const w = person(); await click(w, ann, -DAY); const e = event(w);
    await Promise.all([send(e), send(e)]); await send(e); await send(event(w));
    assert.equal(Number((await row('SELECT count(*) n FROM commissions WHERE payment_id=$1', [(await sale(w)).payment])).n), 1); assert.equal((await audits(w)).length, 1);
  });
  await t.test('refund before success or after: the same creator, hold and money', async () => {
    const out = [];
    for (const flip of [false, true]) {
      const w = person(); await click(w, ann, -DAY); const list = [event(w), event(w, 'charge.refunded', { refunded: 49850 })];
      for (const e of flip ? list.reverse() : list) await send(e);
      out.push(await row('SELECT c.creator_id::text,c.review_status,c.amount::text,c.reversed_amount::text,c.status FROM commissions c WHERE payment_id=$1', [(await sale(w)).payment]));
    }
    assert.equal(out[0].review_status, 'held'); assert.deepEqual(out[0], out[1]);
  });
  await t.test('every time is kept as sent, the first receipt is never replaced, and missing ones are said to be missing', async () => {
    const w = person(); await click(w, ann, -DAY); await send(event(w, 'charge.succeeded', { eventCreated: S + 2 * 86400 - 90000 })); await send(event(w, 'charge.refunded', { refunded: 100 }));
    const v = (await pool.query('SELECT charge_created,event_created,received_at,created_at FROM stripe_events WHERE charge_id=$1 ORDER BY created_at', [w.ch])).rows;
    assert.equal(v.length, 2); assert.equal(+v[0].charge_created, S * 1000); assert.equal(+v[0].event_created, (S + 2 * 86400 - 90000) * 1000); assert.ok(+v[0].received_at <= +v[0].created_at && +v[0].received_at < +v[1].received_at);
    const bare = person(); await click(bare, ann, -DAY); await send(event(bare, 'charge.succeeded', { eventCreated: null })); assert.equal((await row('SELECT event_created FROM stripe_events WHERE charge_id=$1', [bare.ch])).event_created, null);
    // A sale from before these times were kept: its event names no charge.
    const old = person(); await click(old, ann, -DAY); await pool.query("INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,status) VALUES($1,$2,99700,2000,97700,'aud',$3,'seat')", [old.ch, old.h, at(0)]);
    await pool.query("INSERT INTO stripe_events(id,type) VALUES($1,'charge.succeeded')", ['evt_old_' + old.ch]);
    await send(event(old, 'charge.refunded', { refunded: 100 })); assert.equal(await brief(old), 'Ann held');
  });
  await t.test('a delivery that fails halfway leaves nothing, and its retry is judged afresh', async () => {
    const w = person(); await click(w, ann, -DAY); const e = event(w);
    await pool.query("ALTER TABLE payments ADD CONSTRAINT stop_test CHECK (stripe_charge_id<>'" + w.ch + "') NOT VALID");
    await assert.rejects(send(e)); await pool.query('ALTER TABLE payments DROP CONSTRAINT stop_test');
    assert.equal(Number((await row('SELECT count(*) n FROM stripe_events WHERE charge_id=$1', [w.ch])).n), 0);
    await send(e); assert.equal(await brief(w), 'Ann held');
  });
  await t.test('a click that began before the sale and was saved after it is found by a later pass; nothing is ever released by one', async () => {
    const w = person(); await signUp(w, ann, -DAY); const slow = await pool.connect();
    try {
      await slow.query('BEGIN'); await slow.query('SELECT now()'); // its time is fixed here
      await send(event(w)); assert.equal((await audits(w)).length, 1);
      await slow.query(CAME.replaceAll('$4', 'now()'), [bo, w.h, p.encrypt(JSON.stringify({ email: w.e }), 'registrations.payload_enc')]); await recheckOrder(pool); assert.equal((await audits(w)).length, 1, 'not saved yet, so this pass cannot see it');
      await slow.query('COMMIT');
    } finally { slow.release(); }
    assert.equal(await recheckOrder(pool), 1); const list = await audits(w); assert.equal(list.length, 2); assert.doesNotMatch(list[0].detail, /bo-/); assert.match(list[1].detail, /bo-/); assert.equal(await brief(w), 'Ann held');
    assert.equal(await recheckOrder(pool), 0, 'the same facts are recorded once'); assert.equal(await brief(w), 'Ann held', 'a quiet pass releases nothing');
    await setting('accept'); try { await recheckOrder(pool); assert.equal(await brief(w), 'Ann held', 'nor does changing the setting'); } finally { await setting('hold'); }
  });
  await t.test('a new record after an approval holds the money again; after a void or a payment it changes no money; each comes back to the owner once', async () => {
    const yes = s => reviewCommission(pool, s.id, 'approve', 'Asked the buyer', 'owner');
    for (const [what, prepare] of [['approved', yes], ['voided', s => reviewCommission(pool, s.id, 'void', 'Not theirs', 'owner')],
      ['paid', async s => { await yes(s); await pool.query("UPDATE commissions SET status='paid',paid_at=now() WHERE id=$1", [s.id]); }]]) for (const side of [-2000, 4000000]) {
      // 4000000 ms is after we heard of the payment: our clock reads later, which is not proof the buyer clicked later.
      const w = person(); await click(w, ann, -DAY); await send(event(w)); await prepare(await sale(w)); const before = await row('SELECT * FROM commissions WHERE payment_id=$1', [(await sale(w)).payment]);
      await recheckOrder(pool); await click(w, bo, side); await recheckOrder(pool); const after = await row('SELECT * FROM commissions WHERE payment_id=$1', [before.payment_id]);
      if (what === 'approved') { assert.equal(after.review_status, 'held', 'approved on records that no longer are all of them'); assert.equal(after.amount, before.amount); await yes(before); }
      else { assert.deepEqual(after, before, `${what}: unchanged`); await reviewCommission(pool, before.id, 'keep', 'Seen it', 'owner'); await assert.rejects(reviewCommission(pool, before.id, 'keep', 'Again', 'owner')); }
      assert.deepEqual((await audits(w)).map(x => x.action).slice(-2), ['sale order unclear', what === 'approved' ? 'commission approve' : 'commission keep'], what);
      assert.equal(await recheckOrder(pool), 0, 'once');
    }
    await setting('accept'); const w = person(); await click(w, ann, -DAY); await send(event(w)); await setting('hold'); assert.equal(await brief(w), 'Ann clear');
    await click(w, bo, -2000); await recheckOrder(pool); assert.equal(await brief(w), 'Ann held', 'nobody had decided this one, so it now waits');
  });
  await t.test('a person forgotten later, or a click already seen, is not news to the owner', async () => {
    const w = person(); await click(w, ann, -DAY); await click(w, bo, -2000); await send(event(w)); await reviewCommission(pool, (await sale(w)).id, 'approve', 'Asked the buyer', 'owner');
    await pool.query('UPDATE clicks SET email_hmac=NULL WHERE email_hmac=$1 AND creator_id=$2', [w.h, bo]); await recheckOrder(pool);
    assert.deepEqual((await audits(w)).map(x => x.action), ['sale order unclear', 'commission approve']);
  });
  await t.test('two people answering at once: one answer counts, one is refused, one audit entry', async () => {
    const w = person(); await click(w, ann, -DAY); await send(event(w)); const { id } = await sale(w);
    const r = await Promise.allSettled([reviewCommission(pool, id, 'approve', 'Yes', 'one'), reviewCommission(pool, id, 'void', 'No', 'two')]);
    assert.deepEqual(r.map(x => x.status).sort(), ['fulfilled', 'rejected']); assert.equal((await audits(w, 'commission %')).length, 1);
    assert.equal((await sale(w)).review, r[0].status === 'fulfilled' ? 'approved' : 'voided');
  });
  // Payouts against records being saved at the same moment, on separate connections under READ COMMITTED.
  // What must hold: a record saved before the money decision is read by it; one saved after it comes back to the owner. Never neither.
  await pool.query("INSERT INTO platform_settings(key,value) VALUES('payout_minimum_cents','0') ON CONFLICT(key) DO UPDATE SET value='0'");
  let made = 0; const cy = String((await approve('Cy', 'cy@example.test')).id), { UNANSWERED } = require('../backend/lib/payments');
  // Is it on the owner's page as a question, and the newest record that page shows.
  const asks = async x => (await row(`SELECT COALESCE(${UNANSWERED},false) AS u FROM commissions c WHERE id=$1`, [x.id])).u, newest = async x => Number((await row("SELECT max(id) AS id FROM admin_audit WHERE target=$1 AND action LIKE 'sale order %'", [x.id])).id);
  // unnamed: the payment came with no email and the owner credited it by hand, so nobody knows the buyer until a later Stripe event says who it is.
  const payable = async ({ asked = false, approved = true, unnamed = false, paid = false } = {}) => {
    const me = String((await approve(`Pay${++made}`, `pay${made}@example.test`)).id), w = person(); await click(w, me, -DAY); const silent = e => { delete e.data.object.receipt_email; return e; };
    if (unnamed) { await send(silent(event(w))); await unattributed.credit(store, (await sale(w)).payment, { creator_id: me, touched_on: at(-1000).toISOString(), reason: 'Told us' }); await recheckOrder(pool);
      if (!approved) await pool.query("UPDATE commissions SET review_status='held',flags='{self_referral}' WHERE id=$1", [(await sale(w)).id]); } else await send(event(w));
    const s = await sale(w);
    await payouts.saveDetails(store, { id: me }, { account_name: 'Test Name', bsb: '062000', account_number: '12345678' }); await pool.query("UPDATE commissions SET payable_at=now()-interval '1 day' WHERE id=$1", [s.id]);
    if (approved && !unnamed) await reviewCommission(pool, s.id, 'approve', 'Asked the buyer', 'owner');
    const x = { me, w, id: s.id, payment: s.payment };
    if (paid) { await payouts.payAll(pool, me, 'TX'); if (!unnamed) { await click(w, cy, 5000); assert.equal(await recheckOrder(pool), 1); x.seen = await newest(x); assert.equal(await asks(x), true); } }
    return { ...x, req: asked ? (await payouts.requestPayout(pool, me)).id : null };
  };
  const state = async x => { const c = await row(`SELECT c.status,replace(c.review_status,'clear','approved') AS review,c.payout_request_id IS NOT NULL AS linked,(SELECT count(*)::int FROM payout_requests WHERE creator_id=$2 AND status='paid') AS payouts FROM commissions c WHERE id=$1`, [x.id, x.me]); return `${c.status} ${c.review}${c.linked ? ' linked' : ''} ${c.payouts}`; };
  const PATHS = { approve: { opts: { approved: false }, go: (db, x) => reviewCommission(db, x.id, 'approve', 'Asked the buyer', 'owner'), stopped: 'pending held 0', done: 'pending approved 0', after: 'pending held 0' },
    request: { opts: {}, go: (db, x) => payouts.requestPayout(db, x.me), stopped: 'pending held 0', done: 'pending approved linked 0', after: 'pending held linked 0' },
    'pay all': { opts: {}, go: (db, x) => payouts.payAll(db, x.me, 'TX-RACE'), stopped: 'pending held 0', done: 'paid approved linked 1', after: 'paid approved linked 1' },
    // An answer on a paid sale: money is never touched, and the question must survive an answer that did not see everything.
    'keep a paid sale': { opts: { paid: true }, go: (db, x) => reviewCommission(db, x.id, 'keep', 'Seen it', 'owner', x.seen), stopped: 'paid approved linked 1', done: 'paid approved linked 1', after: 'paid approved linked 1' },
    'mark paid': { opts: { asked: true }, go: (db, x) => payouts.markPaid(db, x.req, 'TX-RACE'), stopped: 'pending held linked 0', done: 'paid approved linked 1', after: 'paid approved linked 1' } };
  const SIGN = "INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,attributed_at,ts) VALUES($1,$2,$4,'ip',$3,$3)";
  // A pool that stops one transaction at a chosen point until told to go on: before COMMIT, or after a query. finish('ROLLBACK') fails it there, so the
  // product's own rollback runs. arm: wait for this query first, so an earlier transaction of the same call is let through.
  const gate = ({ before = /^COMMIT$/, after = null, arm = null } = {}) => { let hit, go, pid = null, used = false; const g = { reached: new Promise(r => { hit = r; }), finish: (end = 'COMMIT') => go(end), pid: () => pid }, told = new Promise(r => { go = r; });
    const stop = async () => { used = true; g.stopped = true; hit(); if (await told === 'ROLLBACK') throw new Error('stopped by the test'); };
    g.pool = { query: (...a) => pool.query(...a), connect: async () => { const c = await pool.connect(); pid = c.processID; let armed = !arm;
      return { query: async (q, v) => { if (arm?.test(q)) armed = true; const here = armed && !used; if (here && !after && before.test(q)) await stop(); const r = await c.query(q, v); if (here && after?.test(q)) { g.got = r; await stop(); } return r; }, release: () => c.release() }; } };
    return g; };
  const LOCKED = /FROM payments .*FOR SHARE/, deciding = () => gate({ arm: LOCKED });
  const ran = promise => { const o = { done: false }; o.result = promise.then(() => 'ok', e => e.status || e.message).then(r => { o.done = true; o.said = r; return r; }); return o; };
  // Returns once the database says this connection is waiting for a lock. If the work finishes or reaches its stop instead, there was no wait, and it says so at once.
  const waits = async (g, work, why) => { for (;;) { if (work.done || g.stopped) assert.fail(`NO WAIT: ${why} (${work.done ? `ended: ${work.said}` : 'reached its stop'})`); if (g.pid() && (await row('SELECT count(*)::int n FROM pg_locks WHERE pid=$1 AND NOT granted', [g.pid()])).n) return; await new Promise(r => setImmediate(r)); } };
  // Everything in the product that can change whose click a sale is judged by, through its own function. before: what is saved when the race starts.
  const codeOf = async id => (await row('SELECT code FROM creators WHERE id=$1', [id])).code, on = db => new Store(db, p, env);
  const guest = w => ({ first_name: 'Sam', last_name: 'Buyer', email: w.e, phone: '0400000000', consent: true }), visit = (db, w, creator) => on(db).click({ id: creator }, w.cid, 'ip' + w.cid, CHROME, {});
  const join = async (db, w, creator) => on(db).register(guest(w), { ca_cid: w.cid, ca_ref: await codeOf(creator) }, 'ip' + w.cid);
  const WRITES = { 'a click by a visitor we know': { before: async (w, me) => { await visit(pool, w, me); await join(pool, w, me); }, write: (db, w) => visit(db, w, bo) },
    'a sign-up, which names the older click too': { before: w => visit(pool, w, bo), write: (db, w) => join(db, w, bo) },
    'a held sign-up given to its creator': { before: async w => { w.reg = (await row("INSERT INTO registrations(suggested_creator_id,needs_review,email_hmac,payload_enc,ip_hmac) VALUES($1,true,$2,$3,'ip') RETURNING id", [bo, w.h, p.encrypt(JSON.stringify(guest(w)), 'registrations.payload_enc')])).id; }, write: (db, w) => on(db).attribute(w.reg) },
    // Signed up once from a browser whose cookies disagreed: whatever that browser clicks next may be theirs, and is asked about.
    'a possible click, by a browser that may be theirs': { before: async (w, me) => { await visit(pool, w, me); await join(pool, w, ann); assert.deepEqual((await row('SELECT flags FROM registrations WHERE email_hmac=$1 ORDER BY id DESC LIMIT 1', [w.h])).flags, ['click_unclear']); }, write: (db, w) => visit(db, w, bo) },
    'a Stripe event that names the buyer': { unnamed: true, before: w => click(w, bo, -9000), write: (db, w) => handleStripe(db, event(w, 'charge.refunded', { refunded: 0 }), env, p, () => {}) } };
  for (const [path_, P] of Object.entries(PATHS)) await t.test(`race: ${path_}, and a record of another creator`, async t => {
    // With no buyer named there is nothing to answer on a paid sale yet: that one has its own test below.
    for (const [kind, W] of Object.entries(WRITES)) if (!(P.opts.paid && W.unnamed)) for (const end of ['COMMIT', 'ROLLBACK']) {
      const start = async () => { const x = await payable({ ...P.opts, unnamed: W.unnamed }); await W.before?.(x.w, x.me); await recheckOrder(pool); return x; };
      await t.test(`${kind} being saved first, then ${end}: the decision waits and ${end === 'COMMIT' ? 'refuses' : 'goes ahead'}`, async () => {
        const x = await start(), entries = (await audits(x.w)).length, w = gate(), d = deciding(); d.finish();
        const writing = ran(W.write(w.pool, x.w)); await w.reached; const out = ran(P.go(d.pool, x));
        try { await waits(d, out, `${path_} decided while ${kind} was being saved`); } finally { w.finish(end); }
        assert.equal(await writing.result, end === 'COMMIT' ? 'ok' : 'stopped by the test'); assert.equal(await out.result, end === 'COMMIT' ? 409 : 'ok');
        if (end === 'ROLLBACK') { assert.equal(await state(x), P.done); await recheckOrder(pool); assert.equal(await state(x), P.done, 'a write that was undone holds nothing'); assert.equal((await audits(x.w, 'sale order %')).length, P.opts.paid ? 2 : 1); if (P.opts.paid) assert.equal(await asks(x), false); return; }
        assert.equal((await audits(x.w)).length, entries, 'a refusal leaves no half answer');
        // The worker late: a retry reads the record itself. Review shows it before it takes an answer; a payout finds the money held.
        if (path_ === 'approve' || P.opts.paid) { const old = await newest(x);
          await assert.rejects(reviewCommission(pool, x.id, P.opts.paid ? 'keep' : 'approve', 'On the old page', 'owner', old), e => e.status === 409); x.seen = await newest(x); assert.ok(x.seen > old); if (P.opts.paid) assert.equal(await asks(x), true, 'still asked'); }
        else await P.go(pool, x).then(() => assert.equal(path_, 'pay all', 'only pay all ends quietly, with nothing due'), e => assert.equal(e.status, 409));
        assert.equal(await state(x), P.stopped, 'read, held, no money'); assert.match((await audits(x.w, 'sale order unclear')).at(-1).detail, /bo-/);
        if (path_ !== 'approve' && !P.opts.paid) await reviewCommission(pool, x.id, 'approve', 'Read both', 'owner');
        await P.go(pool, x); assert.equal(await state(x), P.done, 'the owner answers on the full records, then it goes through'); if (P.opts.paid) assert.equal(await asks(x), false);
      });
      await t.test(`the decision first, ${kind} right after, then ${end}: the write waits, ${end === 'COMMIT' ? 'then comes back to the owner' : 'and leaves nothing'}`, async () => {
        const x = await start(), w = gate(), d = deciding(), out = ran(P.go(d.pool, x)); await Promise.race([d.reached, out.result.then(r => assert.fail(`the decision ended early: ${r}`))]);
        const writing = ran(W.write(w.pool, x.w));
        try { await waits(w, writing, `${kind} was saved while ${path_} was deciding`); } finally { d.finish(); w.finish(end); }
        assert.equal(await out.result, 'ok'); assert.equal(await writing.result, end === 'COMMIT' ? 'ok' : 'stopped by the test');
        assert.equal(await state(x), P.done); assert.equal(await recheckOrder(pool), end === 'COMMIT' ? 1 : 0); if (end === 'ROLLBACK') { assert.equal(await state(x), P.done); return; }
        assert.equal(await state(x), P.after); assert.match((await audits(x.w)).at(-1).detail, /bo-/); assert.equal(await recheckOrder(pool), 0, 'once');
        if (P.after.startsWith('paid')) { assert.equal(await asks(x), true); await reviewCommission(pool, x.id, 'keep', 'Seen it', 'owner'); assert.equal((await audits(x.w)).at(-1).action, 'commission keep'); assert.equal(await state(x), P.after, 'what was paid stays as paid'); }
        else if (path_ === 'request') await assert.rejects(payouts.markPaid(pool, (await row('SELECT id FROM payout_requests WHERE creator_id=$1', [x.me])).id, 'TX-R'), e => e.status === 409 && /Review sales/.test(e.publicMessage));
        else { await payouts.payAll(pool, x.me, 'TX-R'); assert.equal(await state(x), P.after, 'approved a moment too soon, and still not paid'); }
      });
    }
    await t.test('saved, and the background pass has not run or keeps failing: no money until it is read', async () => {
      const x = await payable(P.opts); await click(x.w, bo, 4000000);
      await pool.query(`ALTER TABLE admin_audit ADD CONSTRAINT stop_test CHECK (target<>'${x.id}' OR action NOT LIKE 'sale order%') NOT VALID`);
      try {
        await assert.rejects(P.go(pool, x), e => e.status === 409); await assert.rejects(P.go(pool, x), e => e.status === 409, 'a retry is refused too'); await recheckOrder(pool); if (!P.opts.paid) assert.notEqual(await state(x), P.done); else assert.equal(await asks(x), true, 'the earlier question is still open');
        assert.equal((await row('SELECT min(tries)::int n FROM sale_checks WHERE email_hmac=$1', [x.w.h])).n, 3, 'still queued, with its tries counted');
        // Past an hour the owner is told.
        await pool.query("UPDATE sale_checks SET created_at=now()-interval '2 hours' WHERE email_hmac=$1", [x.w.h]);
      } finally { await pool.query('ALTER TABLE admin_audit DROP CONSTRAINT stop_test'); }
      assert.equal(await recheckOrder(pool), 1); assert.equal((await row('SELECT count(*)::int n FROM sale_checks WHERE email_hmac=$1', [x.w.h])).n, 0);
      assert.equal(await state(x), P.stopped);
    });
  });
  await t.test('a request cancelled after a new record stays held, and two payouts at once pay once', async () => {
    const x = await payable({ asked: true }); await click(x.w, bo, 4000000); await assert.rejects(payouts.markPaid(pool, x.req, 'TX'), e => e.status === 409);
    await payouts.cancel(pool, x.req, 'New records'); assert.equal(await state(x), 'pending held 0'); await assert.rejects(payouts.requestPayout(pool, x.me), e => e.status === 409);
    const y = await payable(), r = await Promise.allSettled([payouts.payAll(pool, y.me, 'A'), payouts.payAll(pool, y.me, 'B')]); assert.ok(r.some(z => z.status === 'fulfilled')); assert.equal(await state(y), 'paid approved linked 1');
  });
  // Between the statement that locks the payments and the one that picks the lines, under READ COMMITTED, the real functions can save something new.
  const oldSale = async (x, named) => { const w = person(); await click(w, bo, -9000); const e = event(w, 'charge.succeeded', { charge: { created: S - 20 * 86400 } }); if (!named) delete e.data.object.receipt_email; else await pool.query('DELETE FROM clicks WHERE cookie_id=$1', [w.cid]); await send(e);
    return { w, payment: (await sale(w)).payment, give: db => unattributed.credit(on(db), w.payment, { creator_id: x.me, touched_on: at(-21 * DAY).toISOString(), reason: 'Told us' }), get paid() { return row('SELECT status,review_status AS r FROM commissions WHERE payment_id=$1', [w.payment]); } }; };
  for (const path_ of ['request', 'pay all']) {
    const go = PATHS[path_].go, between = () => gate({ after: LOCKED });
    await t.test(`${path_}: a sale credited after the payments were locked, while Stripe is naming its buyer, is not paid`, async () => {
      const x = await payable(), o = await oldSale(x, false); o.w.payment = o.payment; const d = between(), out = ran(go(d.pool, x)); await d.reached; await o.give(pool);
      // The event has written the buyer on the payment and not reached the commission yet: no row both sides touch makes the payout wait here.
      const naming = gate({ after: /INSERT INTO payments/ }), hook = ran(handleStripe(naming.pool, event(o.w, 'charge.refunded', { refunded: 0, charge: { created: S - 20 * 86400 } }), env, p, () => {})); await naming.reached;
      d.finish(); const answer = await out.result; naming.finish(); assert.equal(await hook.result, 'ok');
      assert.equal(answer, 409, 'UNLOCKED LINE: money moved on a sale whose payment this payout never locked'); assert.equal((await o.paid).status, 'pending'); assert.equal(await state(x), 'pending approved 0', 'and nothing else moved');
      await go(pool, x); assert.deepEqual(await o.paid, { status: 'pending', r: 'held' }, 'asked again: its buyer is known now, and has another creator\'s click'); assert.equal(await state(x), PATHS[path_].done, 'the sale that is clear goes through alone');
    });
    for (const end of ['COMMIT', 'ROLLBACK']) await t.test(`${path_}: a sale credited in between, then ${end}; and credited after the decision`, async () => {
      const x = await payable(), o = await oldSale(x, true); o.w.payment = o.payment; const d = between(), c = gate(), out = ran(go(d.pool, x)); await d.reached; const giving = ran(o.give(c.pool)); c.finish(end); await giving.result; d.finish();
      assert.equal(await out.result, end === 'COMMIT' ? 409 : 'ok'); if (end === 'COMMIT') { await go(pool, x); assert.equal((await o.paid).status, path_ === 'request' ? 'pending' : 'paid'); } else assert.equal(await o.paid, undefined);
      assert.equal(await state(x), PATHS[path_].done);
      const y = await payable(), q = await oldSale(y, true); q.w.payment = q.payment; const e = deciding(), later = ran(go(e.pool, y)); await e.reached; await q.give(pool); e.finish(); assert.equal(await later.result, 'ok');
      assert.equal((await q.paid).status, 'pending', 'credited after the lines were picked: not in this payout'); assert.equal((await row('SELECT payout_request_id AS r FROM commissions WHERE payment_id=$1', [q.payment])).r, null);
    });
    await t.test(`${path_}: another sale to the same buyer saved in between stops it once, and a retry goes through without the held one`, async () => {
      const x = await payable(), d = between(), out = ran(go(d.pool, x)); await d.reached; const again = { ...x.w, ch: 'ch_again_' + x.id }; await send(event(again)); d.finish();
      assert.equal(await out.result, 409); await go(pool, x); assert.equal(await brief(again), 'Bo held'.replace('Bo held', await brief(again))); assert.equal((await sale(again)).review, 'held'); assert.equal((await sale(again)).payout_request_id, null); assert.equal(await state(x), PATHS[path_].done);
    });
  }
  await t.test('a paid sale whose buyer is being named: an answer waits for the name, is refused, and the owner is asked; two answers at once make one', async () => {
    const naming = (x, db) => ran(WRITES['a Stripe event that names the buyer'].write(db, x.w));
    for (const end of ['COMMIT', 'ROLLBACK']) {
      const x = await payable({ paid: true, unnamed: true }); await click(x.w, bo, -9000); const w = gate(), hook = naming(x, w.pool); await w.reached; const d = deciding(); d.finish(); const out = ran(reviewCommission(d.pool, x.id, 'keep', 'Fine', 'owner')); await waits(d, out, 'the buyer was being named'); w.finish(end);
      assert.equal(await hook.result, end === 'COMMIT' ? 'ok' : 'stopped by the test'); assert.equal(await out.result, 409); assert.equal(await state(x), 'paid approved linked 1'); if (end === 'ROLLBACK') { assert.equal(await asks(x), false); await naming(x, pool).result; }
      assert.equal(await recheckOrder(pool), 1); assert.equal(await asks(x), true); x.seen = await newest(x); const two = await Promise.all(['one', 'two'].map(who => ran(reviewCommission(pool, x.id, 'keep', 'Seen', who, x.seen)).result));
      assert.deepEqual(two.sort(), [409, 'ok']); assert.equal((await audits(x.w, 'commission keep')).length, 1); assert.equal(await asks(x), false); assert.equal(await state(x), 'paid approved linked 1');
    }
  });
  await t.test('mark paid and cancel at once, and an answer given while the sale moves to another creator: one of them counts', async () => {
    for (const first_ of ['paid', 'cancel']) { const x = await payable({ asked: true }), d = first_ === 'paid' ? gate({ after: LOCKED }) : gate(), a = () => payouts.markPaid(first_ === 'paid' ? d.pool : pool, x.req, 'TX'), b = () => payouts.cancel(first_ === 'paid' ? pool : d.pool, x.req, 'Wrong');
      const one = ran(first_ === 'paid' ? a() : b()); await d.reached; const two = ran(first_ === 'paid' ? b() : a()); d.finish(); assert.deepEqual([await one.result, await two.result], ['ok', 409]); assert.equal(await state(x), first_ === 'paid' ? 'paid approved linked 1' : 'pending approved 0'); }
    const x = await payable({ approved: false }); await reviewCommission(pool, x.id, 'void', 'Not theirs', 'owner'); const d = gate({ after: LOCKED }), out = ran(reviewCommission(d.pool, x.id, 'approve', 'Yes', 'owner')); await d.reached;
    const g = gate(), move = ran(unattributed.credit(on(g.pool), x.payment, { creator_id: bo, touched_on: at(-1000).toISOString(), reason: 'Bo' })); g.finish(); await waits({ pid: g.pid }, move, 'the sale was being answered'); d.finish(); assert.equal(await out.result, 409); assert.equal(await move.result, 'ok'); assert.equal((await sale(x.w)).creator, bo);
  });
  await t.test('a refund, through the real webhook, in either order with a payout: never a deadlock, and never the wrong sum', async () => {
    const full = w => db => handleStripe(db, event(w, 'charge.refunded', { refunded: 99700 }), env, p, () => {}), owed = async x => (await row("SELECT amount::text a FROM commissions WHERE payment_id=$1 AND status='clawback_owed'", [x.payment]))?.a;
    for (const end of ['COMMIT', 'ROLLBACK']) { const x = await payable(), r = gate(), refund = ran(full(x.w)(r.pool)); await r.reached; const d = deciding(); d.finish(); const out = ran(payouts.payAll(d.pool, x.me, 'TX')); await waits(d, out, 'a refund was being saved'); r.finish(end); await refund.result; assert.equal(await out.result, 'ok');
      assert.equal(await state(x), end === 'COMMIT' ? 'reversed approved 0' : 'paid approved linked 1'); assert.equal(await owed(x), undefined); if (end === 'ROLLBACK') { await send(event(x.w, 'charge.refunded', { refunded: 99700 })); assert.equal(await owed(x), '-4885', 'Stripe sends it again'); } }
    const x = await payable(), d = deciding(), out = ran(payouts.payAll(d.pool, x.me, 'TX')); await d.reached; await click(person(), x.me, -1000); // this creator's other visitors never wait for a payout
    const r = gate(), refund = ran(full(x.w)(r.pool)); r.finish(); await waits({ pid: r.pid }, refund, 'the payout was deciding'); d.finish(); assert.equal(await out.result, 'ok'); assert.equal(await refund.result, 'ok'); assert.equal(await state(x), 'paid approved linked 1'); assert.equal(await owed(x), '-4885');
  });
  // Who a sign-up is credited to, when the clocks disagree and when the click and the sign-up overlap. The rule is unchanged: the last click recorded.
  const credited = async w => (await row('SELECT creator_id::text AS c FROM registrations WHERE email_hmac=$1 ORDER BY id DESC LIMIT 1', [w.h]))?.c;
  await t.test('sign-up credit does not depend on this server\'s clock: 5 seconds behind, right, or ahead', async t => {
    for (const off of [-5000, 0, 5000]) { t.mock.timers.enable({ apis: ['Date'], now: Date.now() + off });
      try { const w = person(); await visit(pool, w, bo); await join(pool, w, bo); assert.equal(await credited(w), bo, `SERVER CLOCK ${off} ms: a click just made is credited`);
        for (const [edge, want] of [["interval '90 days'-interval '2 seconds'", bo], ["interval '90 days'+interval '2 seconds'", null]]) { const z = person(); await visit(pool, z, bo); await pool.query(`UPDATE clicks SET ts=now()-(${edge}) WHERE cookie_id=$1`, [z.cid]); await join(pool, z, bo); assert.equal(await credited(z) || null, want, `SERVER CLOCK ${off} ms: ${edge}`); }
      } finally { t.mock.timers.reset(); } }
  });
  await t.test('the cutoff is exact: a click a microsecond before it, or on it, counts, and one a microsecond after does not, at both ends of the window', async () => {
    for (const [by, want] of [["-interval '1 microsecond'", bo], ['', bo], ["+interval '1 microsecond'", null], ["+interval '999 microseconds'", null], ["-interval '90 days'", bo], ["-interval '90 days'-interval '1 microsecond'", null]]) {
      // The click is moved while the real sign-up stands right after reading its cutoff, and before it looks for clicks.
      const w = person(); await visit(pool, w, bo); const g = gate({ after: /clock_timestamp\(\) t/ }), out = ran(join(g.pool, w, bo)); await g.reached; const { cutoff } = g.got.rows[0]; assert.match(cutoff, /:\d\d\.\d{4,6}/, 'kept to the microsecond');
      await pool.query(`UPDATE clicks SET ts=$2::timestamptz${by} WHERE cookie_id=$1`, [w.cid, cutoff]); g.finish(); assert.equal(await out.result, 'ok'); assert.equal(await credited(w) || null, want, `cutoff ${by || 'exactly'}`);
    }
  });
  await t.test('a rival click by the same visitor overlapping their sign-up: either the sign-up reads it, or it is saved with their email and the sale shows it', async () => {
    for (const end of ['COMMIT', 'ROLLBACK']) {
      const a = person(); await visit(pool, a, ann); const k = gate(), clicking = ran(visit(k.pool, a, bo)); await k.reached; const j = gate(), joining = ran(join(j.pool, a, ann)); j.finish(); await waits({ pid: j.pid }, joining, 'the click was being saved'); k.finish(end); await clicking.result; assert.equal(await joining.result, 'ok');
      // The browser never got the second click's cookie, so it still names Ann.
      const held = await row('SELECT creator_id::text AS c,suggested_creator_id::text AS s,needs_review AS q FROM registrations WHERE email_hmac=$1', [a.h]); assert.deepEqual(held, end === 'COMMIT' ? { c: null, s: bo, q: true } : { c: ann, s: null, q: false }, 'order unknown: the owner is asked, nobody is credited'); await join(pool, a, ann); assert.equal(Number((await row('SELECT count(*) n FROM registrations WHERE email_hmac=$1', [a.h])).n), 1, 'sent again: the same sign-up, the same credit');
      const b = person(); await visit(pool, b, ann); const j2 = gate(), join2 = ran(join(j2.pool, b, ann)); await j2.reached; const k2 = gate(), click2 = ran(visit(k2.pool, b, bo)); k2.finish(); await waits({ pid: k2.pid }, click2, 'the sign-up was being saved'); j2.finish(end); await join2.result; assert.equal(await click2.result, 'ok');
      assert.equal((await row('SELECT email_hmac AS e FROM clicks WHERE cookie_id=$1 AND creator_id=$2', [b.cid, bo])).e, null, 'no click says who made it (R-16)');
      if (end === 'ROLLBACK') { // The failed sign-up is sent again with the cookie it had, still naming Ann.
        await join(pool, b, ann); assert.deepEqual(await row('SELECT creator_id AS c,suggested_creator_id::text AS s,needs_review AS q,flags FROM registrations WHERE email_hmac=$1', [b.h]), { c: null, s: bo, q: true, flags: ['click_unclear'] }); assert.equal((await row('SELECT email_hmac AS e FROM clicks WHERE cookie_id=$1 AND creator_id=$2', [b.cid, bo])).e, null, 'a possible click is not marked as theirs'); }
      // The sign-up that was saved keeps its own creator. The later click is only its browser's.
      if (end === 'COMMIT') assert.equal(await credited(b), ann);
      await send(event(b)); if (await sale(b).then(s => s.creator)) assert.match((await audits(b)).at(-1).detail, /bo-/); else assert.match((await (async () => { for (let i = 0; ; i++) { const q = await unattributed.queue(store, i), h = q.find(z => z.records.includes('bo-')); if (h || !q.more) return h; } })()).records, end === 'COMMIT' ? /Creator records, our clock: bo-\S+ [^(]+\(same browser\), ann-\S+ [^(]+\((same browser|sign-up)\)/ : /No creator record near.*their browser named two creators: bo-\S+ [^(]+\(possible\), ann-/);
    }
  });
  await t.test('two clicks saved in the other order than they began: the rule takes the later start, and the sale is held showing both', async () => {
    const w = person(), slow = await pool.connect(); try { await slow.query('BEGIN'); await slow.query('SELECT now()'); await visit(pool, w, ann);
      await slow.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm) VALUES($1,$2,'ip','','{}')", [bo, w.cid]); await slow.query('COMMIT'); } finally { slow.release(); }
    await join(pool, w, ann); assert.equal(await credited(w), ann); await send(event(w, 'charge.succeeded', { charge: { created: Math.floor(Date.now() / 1000) + 2 } })); const s = await sale(w); assert.equal(s.review, 'held'); assert.match((await audits(w))[0].detail, /ann-/); assert.match((await audits(w))[0].detail, /bo-/);
  });
  await t.test('a buyer who asks to be forgotten, and the one-time change of email keys, lose no record and raise no false one', async () => {
    const { contacts } = require('../backend/lib/platform'), x = await payable(); await visit(pool, x.w, bo); await join(pool, x.w, bo); await contacts.forget({ pool, privacy: p, env, log: () => {} }, (await row('SELECT id FROM contacts WHERE email_hmac=$1', [x.w.h])).id);
    await payouts.payAll(pool, x.me, 'TX'); assert.equal(await state(x), 'pending held 0', 'the unread record still counts after the person is erased');
    const y = await payable(), old = 'oldkey' + y.id; await pool.query('UPDATE payments SET email_hmac=$2 WHERE id=$1', [y.payment, old]); await pool.query('UPDATE clicks SET email_hmac=$2 WHERE email_hmac=$1', [y.w.h, old]); await recheckOrder(pool); assert.equal(await state(y), 'pending approved 0');
    const rekey = db => { return pool.query("DELETE FROM schema_migrations WHERE name='privacy-v2'").then(() => require('../backend/lib/upgrade').upgradePrivacy(db, p, env)); };
    const join2 = (who, key) => pool.query("INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,attributed_at,ts) VALUES($1,$2,$3,'ip',$4,$4)", [who, key, p.encrypt(JSON.stringify(guest(y.w)), 'registrations.payload_enc'), at(-5000)]);
    await join2(y.me, old); await recheckOrder(pool); const u = gate(), moving = ran(rekey(u.pool)); await u.reached; const d = deciding(); d.finish(); const out = ran(payouts.payAll(d.pool, y.me, 'TX')); await waits(d, out, 'the keys were being changed'); u.finish();
    assert.equal(await moving.result, 'ok'); assert.equal(await out.result, 409, 'asked again, under the new key'); assert.equal(await state(y), 'pending approved 0');
    // Unread under the old key, then the keys change: read under the new one.
    await pool.query('UPDATE payments SET email_hmac=$2 WHERE id=$1', [y.payment, old]); await pool.query('UPDATE clicks SET email_hmac=$2 WHERE email_hmac=$1', [y.w.h, old]); await pool.query('UPDATE registrations SET email_hmac=$2 WHERE email_hmac=$1', [y.w.h, old]); await recheckOrder(pool); await join2(bo, old);
    await rekey(pool); await payouts.payAll(pool, y.me, 'TX'); assert.equal(await state(y), 'pending held 0'); await reviewCommission(pool, y.id, 'approve', 'Read it', 'owner');
    const n = (await audits(y.w)).length; await rekey(pool); assert.equal(await recheckOrder(pool), 0); assert.equal((await audits(y.w)).length, n, 'the same records under a new key are not news');
  });
  await t.test('a sale with no commission: a candidate saved later shows up for the owner, however old the sale, past the first page', async () => {
    const w = person(); await pool.query("INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,status) VALUES($1,$2,99700,2000,97700,'aud',now()-interval '3 years','seat')", [w.ch, w.h]);
    await pool.query("INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,status) SELECT 'ch_many_'||g,'many'||g,99700,2000,97700,'aud',now()-g*interval '1 minute','seat' FROM generate_series(1,250) g");
    const { payment } = await sale(w), find = async () => { for (let i = 0, q; ; i++) { q = await unattributed.queue(store, i); const hit = q.find(z => String(z.id) === payment); if (hit) return { ...hit, page: i }; if (!q.more) return null; } };
    assert.match((await find()).records, /No creator record/); await click(w, bo, 600); await recheckOrder(pool); const hit = await find(); assert.ok(hit.page >= 2); assert.match(hit.records, /bo-/);
    const give = { creator_id: bo, touched_on: at(600).toISOString(), reason: 'Buyer confirmed', seen: hit.seen };
    await assert.rejects(unattributed.credit(store, payment, give), e => e.status === 409 && /tick Credit outside/.test(e.publicMessage), 'the date is outside the window as recorded, so the owner is asked');
    await unattributed.credit(store, payment, { ...give, outside: 'on' }); assert.equal(await find(), null); assert.match((await row("SELECT detail FROM admin_audit WHERE action='sale credited to creator' AND target=$1", [payment])).detail, /confirmed by the owner/);
    const c = (await sale(w)).id; await recheckOrder(pool); assert.equal(await brief(w), 'Bo clear'); await click(w, ann, 4000000); await recheckOrder(pool); assert.equal(await brief(w), 'Ann held'.replace('Ann', 'Bo'), 'a hand credit is asked about again when a new record comes');
    assert.match((await audits(w)).at(-1).detail, /ann-/); assert.ok(c); await pool.query("DELETE FROM payments WHERE stripe_charge_id LIKE 'ch_many_%'");
  });
  await t.test('held, approved, paid, then a chargeback and its reversal, each delivered twice: the money moves once', async () => {
    const w = person(); await click(w, ann, -DAY); await send(event(w)); const s = await sale(w);
    await pool.query("UPDATE payments SET ts=ts-interval '20 days' WHERE id=$1", [s.payment]); await pool.query("UPDATE commissions SET payable_at=now()-interval '1 day' WHERE id=$1", [s.id]);
    const avail = async () => (await payouts.earnings(pool, { id: ann })).totals; const base = await avail(); assert.equal(base.review > 0, true);
    await reviewCommission(pool, s.id, 'approve', 'Asked the buyer', 'owner'); assert.equal((await avail()).available, base.available + 4885);
    await pool.query("UPDATE commissions SET status='paid',paid_at=now() WHERE id=$1", [s.id]);
    const dispute = (id, status) => ({ id, type: 'charge.dispute.closed', data: { object: { id: 'dp_' + w.ch, object: 'dispute', charge: w.ch, amount: 99700, currency: 'aud', status } } });
    const owed = async () => (await pool.query("SELECT amount::text FROM commissions WHERE payment_id=$1 AND status='clawback_owed'", [s.payment])).rows.map(r => r.amount);
    await send(dispute('evt_ord_dp1', 'lost')); await send(dispute('evt_ord_dp1', 'lost')); assert.deepEqual(await owed(), ['-4885']);
    await send(dispute('evt_ord_dp2', 'won')); await send(dispute('evt_ord_dp2', 'won')); assert.deepEqual(await owed(), []);
    assert.equal((await row('SELECT status FROM commissions WHERE id=$1', [s.id])).status, 'paid');
  });
  await t.test('holding is what you get with no setting saved, new or upgraded; only someone who may record payouts can change it, and the change is logged', async () => {
    await pool.query("DELETE FROM platform_settings WHERE key='links_unproven_order'"); links.forget(); assert.equal((await links.settings(pool, 0)).unproven_order, 'hold');
    const route = require('../backend/lib/console-links-routes'), team = require('../backend/lib/team'), at = new URL('http://x/admin/links/control/settings');
    const save = (role, v) => route.post({ pool }, at, { unproven_order: v }, { perms: team.preset(role), by: role });
    await assert.rejects(save('member', 'accept'), e => e.status === 403); await save('member', 'hold'); assert.equal((await links.settings(pool, 0)).unproven_order, 'hold');
    await assert.rejects(save('owner', 'sometimes'), e => e.status === 400);
    await save('admin', 'accept'); const log = await row("SELECT before->>'unproven_order' AS b,after->>'unproven_order' AS a,actor FROM config_changes WHERE entity='link_setting' ORDER BY id DESC LIMIT 1");
    assert.deepEqual(log, { b: 'hold', a: 'accept', actor: 'admin' }); await save('owner', 'hold');
  });
  await t.test('the owner finds a held sale, reads the records, voids it and gives it to the other creator, all logged', async () => {
    const logs = [], { createServer } = require('../backend/server'); server = await createServer({ pool, env, log: l => logs.push(l) });
    await new Promise(r => server.listen(0, '127.0.0.1', r)); await server.system?.initial;
    const base = `http://127.0.0.1:${server.address().port}`, admin = signSession({ role: 'admin', binding: adminBinding(env) }, env.HMAC_KEY), Cookie = 'ca_admin=' + encodeURIComponent(admin);
    const page = async u => (await fetch(base + u, { headers: { Cookie } })).text();
    const post = async (u, b, csrf = p.csrf(admin)) => (await fetch(base + u, { method: 'POST', redirect: 'manual', headers: { Cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf, ...b }).toString() })).status;
    const w = person(); await click(w, ann, -5000); await click(w, bo, 600); await send(event(w)); const s = await sale(w), review = `/admin/commissions/${s.id}/review`;
    const html = await page('/admin/commissions'); assert.doesNotMatch(html, /Please try again/, logs.join(' | ')); assert.match(html, /cannot prove the click came before the payment/); assert.match(html, new RegExp(review)); assert.match(html, /Stripe&#39;s clock|Stripe's clock/); assert.match(html, /bo-/);
    const seenOn = (h, u) => h.match(new RegExp(`${u}[\\s\\S]*?name="seen" value="([^"]+)"`))[1]; let seen = seenOn(html, review);
    assert.equal(await post(review, { decision: 'void', reason: 'x' }, 'wrong'), 403); assert.equal(await post(review, { decision: 'void', reason: ' ', seen }), 400); assert.equal(await brief(w), 'Ann held');
    assert.equal(await post(review, { decision: 'approve', reason: 'x' }), 409, 'an answer that does not say which records it read');
    await click(w, bo, 700); assert.equal(await post(review, { decision: 'approve', reason: 'x', seen }), 409, 'a record saved after the page was opened'); assert.equal(await brief(w), 'Ann held');
    seen = seenOn(await page('/admin/commissions'), review); assert.equal(await post(review, { decision: 'void', reason: 'Buyer says they came through Bo', seen }), 303); assert.equal(await brief(w), 'Ann voided'); assert.equal(await post(review, { decision: 'approve', reason: 'x', seen }), 409, 'one decision');
    assert.match(await page('/admin/unattributed'), new RegExp(`/admin/unattributed/${s.payment}/credit`)); const day = new Date(+at(0) + 10 * 3600000).toISOString().slice(0, 10);
    const give = `/admin/unattributed/${s.payment}/credit`, key = seenOn(await page('/admin/unattributed'), give), hand = { creator_id: bo, touched_on: day, reason: 'Buyer confirmed Bo' };
    assert.equal(await post(give, hand), 409, 'no word of which records were read'); await click(w, ann, 800); assert.equal(await post(give, { ...hand, seen: key }), 409, 'a record saved since');
    assert.equal(await post(give, { ...hand, seen: seenOn(await page('/admin/unattributed'), give) }), 303); assert.equal(await brief(w), 'Bo clear');
    assert.equal(await post(`/admin/unattributed/${s.payment}/credit`, { creator_id: ann, touched_on: day, reason: 'again' }), 409);
    // The console also logs each attempt, refused ones too, under its own name.
    const log = (await audits(w)).map(x => x.action); assert.deepEqual(log.filter(x => /^(sale order|commission) /.test(x)), ['sale order unclear', 'sale order unclear', 'commission void', 'sale order recorded']); assert.equal(log.filter(x => x === 'commissions/#/review').length, 5);
    assert.equal(Number((await row("SELECT count(*) n FROM admin_audit WHERE action='sale credited to creator' AND target=$1", [s.payment])).n), 1);
    assert.deepEqual((await row("SELECT before->>'creator_id' AS a,after->>'creator_id' AS b FROM config_changes WHERE entity='commission_review' AND entity_id=$1 ORDER BY id DESC LIMIT 1", [s.id])), { a: ann, b: bo });
    await recheckOrder(pool); assert.equal(await brief(w), 'Bo clear', 'the owner\'s own credit is not questioned by a pass');
    assert.match(await page('/admin/links/control/settings'), /cannot be proven to come first/);
    // A held sign-up: either answer, once, logged with who gave it.
    for (const [verb, want] of [['attribute', ann], ['dismiss', null]]) {
      const r = await row("INSERT INTO registrations(suggested_creator_id,needs_review,email_hmac,payload_enc,ip_hmac,flags) VALUES($1,true,$2,$3,'ip','{shared_click}') RETURNING id", [ann, p.email(`${verb}@example.test`), p.encrypt(JSON.stringify({ first_name: 'Sam', last_name: 'Guest', email: `${verb}@example.test`, phone: '0400000000' }), 'registrations.payload_enc')]);
      assert.match(await page('/admin/queues'), new RegExp(`already signed someone else up[\\s\\S]*/admin/registrations/${r.id}/${verb}`));
      assert.equal(await post(`/admin/registrations/${r.id}/${verb}`, {}), 303); assert.equal(await post(`/admin/registrations/${r.id}/${verb}`, {}), 409);
      assert.deepEqual(await row('SELECT creator_id::text AS c,needs_review AS q FROM registrations WHERE id=$1', [r.id]), { c: want, q: false });
      assert.match((await row("SELECT detail FROM admin_audit WHERE target=$1 AND action LIKE 'sign-up%'", [String(r.id)])).detail, /suggested creator .*shared_click/);
    }
  });
});
