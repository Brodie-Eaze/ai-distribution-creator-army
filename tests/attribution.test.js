// Attribution engine phases B to D (docs/attribution/TEST-PLAN.md): schema constraints, ledger append-only and idempotency,
// the credit rule, sessions, shadow mode never touching legacy, diff tagging for known problems, backfill resumability,
// reconcile and Brisbane day edges. Own database, same setup as money-v2.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate, transaction } = require('../backend/lib/db');
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const payments = require('../backend/lib/payments');
const A = require('../backend/engine/attribution');
const { parityPage } = require('../apps/admin-portal/backend/attribution-views');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

test('attribution engine', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-attr-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool);
  await migrate(pool); // idempotent
  const logs = [];
  const env = { DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), PUBLIC_URL: 'https://example.test', log: line => logs.push(line) };
  const p = privacy(env), store = new Store(pool, p, env), DAY = 86400000;
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const all = async (sql, v) => (await pool.query(sql, v)).rows;
  const setMode = m => pool.query("INSERT INTO platform_settings(key,value) VALUES('attribution_mode',$1) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value", [m]);
  const applicant = { first_name: 'Pat', last_name: 'Creator', phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: 'https://instagram.com/pat', audience: '1k to 10k' }] };
  let nc = 0;
  const make = async () => (await store.approve((await store.apply(cleanApplication({ ...applicant, email: `creator${++nc}@example.test` }), 'test-ip')).id)).creator;
  const cookie = () => crypto.randomBytes(32).toString('base64url').slice(0, 43);
  let nk = 0;
  const click = (creator, cid, ts, extra = {}) => row(`INSERT INTO clicks(creator_id,ts,ip_hmac,ua,utm,cookie_id,counted,email_hmac) VALUES($1,$2,'ip','ua','{}',$3,true,$4) RETURNING *`,
    [creator.id, ts, cid, extra.email_hmac || null]);
  const person = n => ({ first_name: 'Guest', last_name: String(n), email: `guest${n}@example.test`, phone: '0400000000', consent: 'on', utm: {} });
  const reg = (n, cookies = {}, opts = {}, extra = {}) => store.register({ ...person(n), ...extra }, cookies, 'ip-hmac', opts);
  const workshop = (startsAt, status = 'scheduled', extra = {}) => row(`INSERT INTO workshops(title,zoom_kind,status,starts_at,started_at,zoom_id,timezone,duration_minutes,zoom_sends_emails) VALUES('Live','meeting',$1,$2,$3,$4,'Australia/Brisbane',60,false) RETURNING *`,
    [status, startsAt, extra.started_at || null, String(1000 + ++nk)]);
  const payment = async (email, ts, extra = {}) => row(`INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,status,contact_id) VALUES($1,$2,100000,3000,97000,'aud',$3,$4,
    (SELECT id FROM contacts WHERE email_hmac=$2)) RETURNING *`, ['ch_a' + (++nk), p.email(email), ts, extra.status || 'needs_review']);

  await t.test('schema: migrations seed terms v1, mode legacy, fraud rules with no thresholds', async () => {
    assert.deepEqual(await row('SELECT version,commission_bp,click_window_days,sale_window_days,hold_days,credit_policy FROM attr_terms'),
      { version: 1, commission_bp: 500, click_window_days: 90, sale_window_days: 90, hold_days: 14, credit_policy: 'lock_at_signup' });
    assert.equal(await row("SELECT value FROM platform_settings WHERE key='attribution_mode'"), undefined);
    assert.equal(await A.shadow.modeOf(pool), 'legacy');
    assert.equal((await row('SELECT count(*)::int n FROM attr_fraud_rules WHERE threshold IS NOT NULL')).n, 0);
    await assert.rejects(pool.query("INSERT INTO platform_settings(key,value) VALUES('attribution_mode','live')"), /attribution_mode/);
  });

  await t.test('schema: ledger, terms and action changes are append-only; closed lists hold (T-J1)', async () => {
    const id = await A.ledger.append(pool, { key: 'test:append', kind: 'terms.published', mode: 'live', actor: 'owner', terms: 1 });
    assert.ok(id);
    await assert.rejects(pool.query('UPDATE attr_ledger SET actor=$1 WHERE id=$2', ['system', id]), /append-only/);
    await assert.rejects(pool.query('DELETE FROM attr_ledger WHERE id=$1', [id]), /append-only/);
    await assert.rejects(pool.query('UPDATE attr_terms SET commission_bp=600'), /append-only/);
    await assert.rejects(pool.query("INSERT INTO attr_ledger(idempotency_key,kind,mode,occurred_at,actor) VALUES('x','sale.paid','live',now(),'system')"), /check/i);
    await assert.rejects(pool.query("INSERT INTO attr_ledger(idempotency_key,kind,mode,occurred_at,actor) VALUES('y','sale.received','live',now(),'staff:abc')"), /check/i);
    await assert.rejects(pool.query("INSERT INTO attr_ledger(idempotency_key,kind,mode,occurred_at,actor,reason_code) VALUES('z','sale.received','live',now(),'system','BECAUSE')"), /check/i);
    await assert.rejects(A.ledger.append(pool, { key: 'test:pii', kind: 'sale.received', mode: 'live', data: { email: 'a@b.co' } }), /Personal data/);
    await assert.rejects(A.ledger.append(pool, { key: 'test:pii2', kind: 'sale.received', mode: 'live', data: { note: 'mail a@b.com' } }), /Personal data/);
    await assert.rejects(A.ledger.append(pool, { key: 'test:money', kind: 'sale.received', mode: 'live', data: { amount_cents: 1.5 } }), /integer cents/);
    await assert.rejects(pool.query("INSERT INTO attr_signups(contact_id,session_key,session_rule,source,signed_up_at) VALUES(1,'w:1','next_scheduled','app',now())"), /check|foreign/i);
  });

  await t.test('idempotency: one key, one row; a replay returns null and writes nothing (T-I1)', async () => {
    const n0 = (await row('SELECT count(*)::int n FROM attr_ledger')).n;
    const e = { key: 'test:once', kind: 'terms.published', mode: 'live', actor: 'owner', terms: 1 };
    const [a, b] = await Promise.all([A.ledger.append(pool, e), A.ledger.append(pool, e)]);
    assert.equal([a, b].filter(Boolean).length, 1);
    assert.equal((await row('SELECT count(*)::int n FROM attr_ledger')).n, n0 + 1);
  });

  // Engine-level credit rule tests run in their own transaction, as the hooks do.
  const engine = work => transaction(pool, db => work({ db, mode: 'live', actor: 'system', now: new Date() }));
  const contactFor = async email => (await row("INSERT INTO contacts(email_hmac,profile_enc) VALUES($1,'v2:x') ON CONFLICT DO NOTHING RETURNING id", [p.email(email)]))?.id
    || (await row('SELECT id FROM contacts WHERE email_hmac=$1', [p.email(email)])).id;

  await t.test('credit rule: CLICK beats CODE and PAGE; contenders are recorded (T-C1)', async () => {
    const a = await make(), b = await make(), cid = cookie(), now = new Date();
    await click(a, cid, new Date(+now - DAY));
    const P = await contactFor('rule1@example.test');
    const out = await engine(ctx => A.signup.record(ctx, { key: 'test:s1', contactId: P, emailHmac: p.email('rule1@example.test'), t: now, vid: cid, vidQuality: 'legacy_cookie', code: b.code, page: b.code, source: 'app' }));
    assert.equal(String(out.creatorId), String(a.id));
    assert.equal(out.lead.state, 'locked');
    assert.deepEqual(out.lead.hold_reasons, ['code_click_conflict']);
    const contenders = await all("SELECT reason_code,data->>'match_type' t FROM attr_ledger WHERE idempotency_key LIKE 'test:s1:contender:%' ORDER BY 2");
    assert.deepEqual(contenders.map(c => [c.t, c.reason_code]), [['CODE', 'LOST_PRECEDENCE'], ['PAGE', 'LOST_PRECEDENCE']]);
    // Replay with the same inputs: same answer, nothing new.
    const n = (await row('SELECT count(*)::int n FROM attr_ledger')).n;
    const again = await engine(ctx => A.signup.record(ctx, { key: 'test:s1', contactId: P, emailHmac: p.email('rule1@example.test'), t: now, vid: cid, vidQuality: 'legacy_cookie', code: b.code, page: b.code, source: 'app' }));
    assert.equal(again.replay, true); assert.equal(String(again.creatorId), String(a.id));
    assert.equal((await row('SELECT count(*)::int n FROM attr_ledger')).n, n);
  });

  await t.test('idempotency: the same key with different inputs is a key reuse, logged and alerted, nothing changed (T-I2)', async () => {
    const P = await contactFor('rule1@example.test');
    const out = await engine(ctx => A.signup.record({ ...ctx, privacy: p }, { key: 'test:s1', contactId: P, emailHmac: p.email('rule1@example.test'), t: new Date(), code: 'other', source: 'app' }));
    assert.equal(out.replay, true);
    assert.ok(await row("SELECT 1 FROM attr_ingest_log WHERE reason='key_reuse' AND idempotency_key='test:s1' AND status=409"));
    assert.ok(await row("SELECT 1 FROM owner_alerts WHERE idempotency_key LIKE 'attr-key-reuse:%'"));
  });

  await t.test('credit rule: a CODE lead is provisional and a later click from another creator supersedes it; a locked lead is not (T-C4, T-C5)', async () => {
    const a = await make(), b = await make(), c = await make(), now = Date.now();
    const P = await contactFor('rule2@example.test'), e = p.email('rule2@example.test');
    const first = await engine(ctx => A.signup.record(ctx, { key: 'test:s2a', contactId: P, emailHmac: e, t: new Date(now - 2 * DAY), code: b.code, source: 'app' }));
    assert.equal(first.lead.state, 'provisional'); assert.deepEqual(first.lead.hold_reasons, ['unverified_code']);
    const cid = cookie(); await click(a, cid, new Date(now - DAY));
    const second = await engine(ctx => A.signup.record(ctx, { key: 'test:s2b', contactId: P, emailHmac: e, t: new Date(now - DAY + 1000), vid: cid, vidQuality: 'cookie', source: 'app' }));
    assert.equal(String(second.creatorId), String(a.id)); assert.equal(second.lead.state, 'locked');
    assert.equal((await row('SELECT state,superseded_by FROM attr_leads WHERE id=$1', [first.leadId])).state, 'superseded');
    const cid2 = cookie(); await click(c, cid2, new Date(now - 1000));
    const third = await engine(ctx => A.signup.record(ctx, { key: 'test:s2c', contactId: P, emailHmac: e, t: new Date(now), vid: cid2, vidQuality: 'cookie', source: 'app' }));
    assert.equal(String(third.creatorId), String(a.id));
    assert.equal((await row("SELECT reason_code FROM attr_ledger WHERE idempotency_key='test:s2c:contender:CLICK'")).reason_code, 'LEAD_LOCKED');
    assert.equal((await row("SELECT count(*)::int n FROM attr_leads WHERE contact_id=$1 AND state IN ('provisional','locked')", [P])).n, 1);
  });

  await t.test('credit rule: a paused creator is never a candidate; a self-referral is held (T-C8, T-C9)', async () => {
    const a = await make(), now = new Date();
    await pool.query('UPDATE creators SET paused_at=now() WHERE id=$1', [a.id]);
    const P = await contactFor('rule3@example.test');
    const out = await engine(ctx => A.signup.record(ctx, { key: 'test:s3', contactId: P, emailHmac: p.email('rule3@example.test'), t: now, code: a.code, source: 'app' }));
    assert.equal(out.leadId, null);
    const b = await make(), own = await row('SELECT email_hmac FROM creators WHERE id=$1', [b.id]);
    const Q = (await row("INSERT INTO contacts(email_hmac,profile_enc) VALUES($1,'v2:x') RETURNING id", [own.email_hmac])).id;
    const self = await engine(ctx => A.signup.record(ctx, { key: 'test:s3b', contactId: Q, emailHmac: own.email_hmac, t: now, code: b.code, source: 'app' }));
    assert.ok(self.lead.hold_reasons.includes('self_referral'));
  });

  await t.test('sessions: a sign-up exactly at starts_at belongs to that session; one sign-up per person and session (T-D1, T-D2)', async () => {
    const t0 = new Date('2027-01-05T09:00:00Z'), w = await workshop(t0), w2 = await workshop(new Date(+t0 + 7 * DAY));
    const s = await A.session.assign(pool, t0, null);
    assert.deepEqual(s, { key: `w:${w.id}`, rule: 'next_scheduled', workshopId: null });
    assert.equal((await A.session.assign(pool, new Date(+t0 + 1), null)).key, `w:${w2.id}`);
    assert.deepEqual(await A.session.assign(pool, t0, w2.id), { key: `w:${w2.id}`, rule: 'registered', workshopId: String(w2.id) });
    const P = await contactFor('sess@example.test'), e = p.email('sess@example.test');
    const one = await engine(ctx => A.signup.record(ctx, { key: 'test:d1', contactId: P, emailHmac: e, t: new Date(+t0 - DAY), source: 'app' }));
    const two = await engine(ctx => A.signup.record(ctx, { key: 'test:d2', contactId: P, emailHmac: e, t: new Date(+t0 - 1000), source: 'ghl_hook' }));
    assert.equal(two.duplicate, true); assert.equal(String(two.signupId), String(one.signupId));
  });

  await t.test('time: Brisbane day edges for ledger checkpoints (T-H1)', async () => {
    const base = await row("SELECT count(*)::int n FROM attr_ledger WHERE recorded_at>='2026-06-30T14:00:00Z' AND recorded_at<'2026-07-02T14:00:00Z'");
    assert.equal(base.n, 0);
    // recorded_at is set by the database; a day is midnight to midnight Brisbane (UTC+10).
    const day = await A.reconcile.digestDay(pool, '2026-07-01');
    assert.equal(day, null);
    assert.equal(A.reconcile.canonical({ id: 1, idempotency_key: 'k', kind: 'sale.received', mode: 'live', occurred_at: '2026-07-01T13:59:59Z', recorded_at: '2026-07-01T14:00:00Z', actor: 'system', data: {} }),
      '["1","k","sale.received","live","2026-07-01T13:59:59.000Z","2026-07-01T14:00:00.000Z","system",null,null,null,null,null,null,null,null,null,null,{}]');
    const { dayKey } = require('../backend/lib/metrics');
    assert.equal(dayKey('2026-07-01T13:59:59.999Z'), '2026-07-01');
    assert.equal(dayKey('2026-07-01T14:00:00.000Z'), '2026-07-02');
  });

  // ---- Shadow mode against the real legacy call sites.
  const snapshot = async regId => {
    const r = await row('SELECT creator_id,suggested_creator_id,needs_review,attribution_method,flags,referral_code,contact_id IS NOT NULL has_contact FROM registrations WHERE id=$1', [regId]);
    return r;
  };

  await t.test('shadow: in legacy mode no attr_ row is written at any call site (T-M1)', async () => {
    const before = await row("SELECT (SELECT count(*) FROM attr_signups)+(SELECT count(*) FROM attr_actions)+(SELECT count(*) FROM attr_shadow_diffs)+(SELECT count(*) FROM attr_ledger WHERE idempotency_key NOT LIKE 'test:%') n");
    const a = await make(), cid = cookie(); await click(a, cid, new Date(Date.now() - 1000));
    await reg(101, { ca_cid: cid, ca_ref: a.code });
    const pay = await payment('guest101@example.test', new Date());
    await payments.approvePayment(pool, pay.id);
    assert.ok(await row('SELECT 1 FROM commissions WHERE payment_id=$1', [pay.id]));
    const after = await row("SELECT (SELECT count(*) FROM attr_signups)+(SELECT count(*) FROM attr_actions)+(SELECT count(*) FROM attr_shadow_diffs)+(SELECT count(*) FROM attr_ledger WHERE idempotency_key NOT LIKE 'test:%') n");
    assert.equal(after.n, before.n);
  });

  await t.test('shadow: legacy writes are identical with the engine on, and the engine records its own view (T-M2)', async () => {
    const a = await make(), cid1 = cookie(), cid2 = cookie(); await click(a, cid1, new Date(Date.now() - 1000)); await click(a, cid2, new Date(Date.now() - 1000));
    const off = await reg(102, { ca_cid: cid1, ca_ref: a.code });
    await setMode('shadow');
    const on = await reg(103, { ca_cid: cid2, ca_ref: a.code });
    assert.deepEqual(await snapshot(on.id), await snapshot(off.id));
    const s = await row('SELECT s.*,l.creator_id,l.match_type FROM attr_signups s JOIN attr_leads l ON l.id=s.lead_id WHERE s.registration_id=$1', [on.id]);
    assert.equal(String(s.creator_id), String(a.id)); assert.equal(s.match_type, 'CLICK');
    assert.equal(await row("SELECT 1 FROM attr_shadow_diffs WHERE entity='registration' AND entity_ref=$1 AND resolved_at IS NULL", [String(on.id)]), undefined);
    // A sale: legacy commission is mirrored as a LEGACY action with its exact amounts; the would-be action agrees, so no diff.
    const pay = await payment('guest103@example.test', new Date());
    await payments.approvePayment(pool, pay.id);
    const com = await row("SELECT * FROM commissions WHERE payment_id=$1 AND status<>'clawback_owed'", [pay.id]);
    const act = await row("SELECT * FROM attr_actions WHERE payment_id=$1 AND kind='sale'", [pay.id]);
    assert.deepEqual([act.match_type, Number(act.intended_amount_cents), Number(act.current_amount_cents), act.state, String(act.commission_id)],
      ['LEGACY', Number(com.amount), Number(com.amount) - Number(com.reversed_amount), 'PENDING', String(com.id)]);
    assert.ok(await row("SELECT 1 FROM attr_ledger WHERE idempotency_key=$1 AND kind='sale.matched' AND mode='shadow'", [`shadow:sale:${pay.id}:matched`]));
    assert.equal(await row("SELECT * FROM attr_shadow_diffs WHERE entity='payment' AND entity_ref=$1 AND resolved_at IS NULL", [String(pay.id)]), undefined);
  });

  await t.test('shadow: an engine failure never breaks the legacy write (T-M3)', async () => {
    const real = A.signup.record;
    A.signup.record = async () => { throw new Error('boom'); };
    try {
      const out = await reg(104);
      assert.ok(await row('SELECT 1 FROM registrations WHERE id=$1', [out.id]));
      assert.equal(await row('SELECT 1 FROM attr_signups WHERE registration_id=$1', [out.id]), undefined);
      assert.ok(logs.some(l => /attr\.shadow\.error site=register boom/.test(l)));
    } finally { A.signup.record = real; }
  });

  await t.test('shadow diff: a typed code beating another creator\'s counted click is tagged problem 1', async () => {
    const a = await make(), b = await make(), cid = cookie(); await click(a, cid, new Date(Date.now() - 1000));
    const r = await reg(105, { ca_cid: cid, ca_ref: a.code }, {}, { referral_code: b.code });
    assert.equal(String((await row('SELECT creator_id FROM registrations WHERE id=$1', [r.id])).creator_id), String(b.id));
    const d = await row("SELECT * FROM attr_shadow_diffs WHERE entity='registration' AND entity_ref=$1 AND diff_kind='creator'", [String(r.id)]);
    assert.equal(d.known_problem, 1); assert.equal(d.engine.creator_id, String(a.id)); assert.equal(d.legacy.creator_id, String(b.id));
  });

  await t.test('shadow diff: an app sign-up then a GHL post for the same person is tagged problem 10', async () => {
    const a = await make(), cid = cookie(); await click(a, cid, new Date(Date.now() - 1000));
    await reg(106, { ca_cid: cid, ca_ref: a.code });
    const second = await store.register({ ...person(106), creator_code: a.code }, {}, 'ip-hmac', { source: 'ghl_hook' });
    assert.ok(!second.existing);
    const d = await row("SELECT * FROM attr_shadow_diffs WHERE entity='registration' AND entity_ref=$1 AND diff_kind='duplicate'", [String(second.id)]);
    assert.equal(d.known_problem, 10);
  });

  await t.test('shadow diff: GHL attendance on the latest registration instead of the started session is tagged problem 9', async () => {
    const started = await workshop(new Date(Date.now() - 3600000), 'scheduled', { started_at: new Date(Date.now() - 3600000) }), later = await workshop(new Date(Date.now() + 7 * DAY));
    const r1 = await reg(107, {}, { workshopId: started.id }), r2 = await reg(107, {}, { workshopId: later.id });
    assert.notEqual(String(r1.id), String(r2.id));
    await store.attend('guest107@example.test');
    assert.ok((await row('SELECT attended_at FROM registrations WHERE id=$1', [r2.id])).attended_at);
    const d = await row("SELECT * FROM attr_shadow_diffs WHERE entity='registration' AND entity_ref=$1 AND diff_kind='attendance'", [String(r2.id)]);
    assert.equal(d.known_problem, 9); assert.equal(d.engine.registration_id, String(r1.id));
    assert.equal((await row("SELECT outcome FROM attr_signups WHERE registration_id=$1", [r1.id])).outcome, 'attended');
  });

  await t.test('shadow diff: a sale matched through another creator\'s back-filled click email is tagged problem 6', async () => {
    const a = await make(), b = await make(), cid = cookie(), e = p.email('guest108@example.test');
    await click(b, cid, new Date(Date.now() - 2 * DAY));
    await reg(108, { ca_cid: cid, ca_ref: b.code });
    // Was: a later click on the same browser for creator A inherited the email and the sale credited A. It no longer does (R-16, R-41): B, whose sign-up it was, is named.
    const now = await payment('guest108@example.test', new Date()); await click(a, cid, new Date(Date.now() - DAY)); await payments.approvePayment(pool, now.id);
    assert.equal(String((await row('SELECT creator_id FROM commissions WHERE payment_id=$1', [now.id])).creator_id), String(b.id));
    assert.equal(await row("SELECT 1 FROM attr_shadow_diffs WHERE entity='payment' AND entity_ref=$1 AND diff_kind='creator'", [String(now.id)]), undefined, 'both engines agree');
    // A commission older code already credited to A that way stays A's, and is still tagged.
    await click(a, cid, new Date(Date.now() - DAY), { email_hmac: e });
    const pay = await payment('guest108@example.test', new Date(), { status: 'seat' });
    await pool.query("INSERT INTO commissions(payment_id,creator_id,amount,ts,rate_bp,review_status) VALUES($1,$2,4850,now(),500,'approved')", [pay.id, a.id]); await transaction(pool, db => A.shadow.afterPayment(db, null, pay.id));
    assert.equal(String((await row("SELECT creator_id FROM commissions WHERE payment_id=$1", [pay.id])).creator_id), String(a.id));
    const d = await row("SELECT * FROM attr_shadow_diffs WHERE entity='payment' AND entity_ref=$1 AND diff_kind='creator'", [String(pay.id)]);
    assert.equal(d.known_problem, 6); assert.equal(d.engine.creator_id, String(b.id));
  });

  await t.test('shadow: a commission paid out moves the mirror to APPROVED and cleared, with a change row (T-M5)', async () => {
    const pay = await row("SELECT p.id,c.id cid FROM payments p JOIN commissions c ON c.payment_id=p.id JOIN attr_actions a ON a.commission_id=c.id WHERE c.status='pending' ORDER BY p.id LIMIT 1");
    await transaction(pool, async db => {
      await db.query("UPDATE commissions SET status='paid',paid_at=now() WHERE id=$1", [pay.cid]);
      await A.shadow.afterPayment(db, null, pay.id);
    });
    const act = await row('SELECT * FROM attr_actions WHERE commission_id=$1', [pay.cid]);
    assert.equal(act.state, 'APPROVED'); assert.ok(act.cleared_at); assert.ok(act.locked_at);
    assert.ok(await row("SELECT 1 FROM attr_action_changes WHERE action_id=$1 AND field='state' AND reason_code='LEGACY_IMPORT'", [act.id]));
    assert.ok(await row("SELECT 1 FROM attr_ledger WHERE action_id=$1 AND kind='action.cleared'", [act.id]));
  });

  await t.test('read API: creator scope returns counts only (T-K3)', async () => {
    const c = await row('SELECT creator_id FROM attr_leads ORDER BY id DESC LIMIT 1');
    const range = require('../backend/lib/metrics').window(30);
    const out = [await A.read.creatorSummary(pool, c.creator_id, range), await A.read.creatorWorkshops(pool, c.creator_id, range), await A.read.creatorLinks(pool, c.creator_id, range),
      await A.read.creatorCreatives(pool, c.creator_id, range), await A.read.creatorCredits(pool, c.creator_id)];
    const keys = JSON.stringify(out).match(/"([^"]+)":/g) || [];
    for (const k of keys) assert.doesNotMatch(k, /amount|cents|net|gross|rate|fee|price|email|name|phone/, k);
    assert.equal(out[4], null);
    assert.ok(out[0].signups >= 1);
  });

  await t.test('backfill: resumable, batched, never rewrites money, LEGACY actions equal commissions (T-M8)', async () => {
    // Fresh schema state: history written in legacy mode, then backfill in two runs.
    await setMode('legacy');
    const a = await make(), cid = cookie(); await click(a, cid, new Date(Date.now() - 3 * DAY));
    await reg(201, { ca_cid: cid, ca_ref: a.code });
    const pay = await payment('guest201@example.test', new Date(Date.now() - DAY)); await payments.approvePayment(pool, pay.id);
    await reg(202, {}, {}, { creator_code: a.code });
    const money = await all('SELECT * FROM commissions ORDER BY id');
    const first = await A.backfill.run(pool, { size: 3, limit: 3 });
    assert.equal(first.done, false);
    assert.equal((await row("SELECT value FROM platform_settings WHERE key='attribution_mode'")).value, 'shadow');
    const rest = await A.backfill.run(pool, { size: 4 });
    assert.equal(rest.done, true);
    assert.deepEqual(await all('SELECT * FROM commissions ORDER BY id'), money);
    // Every registration before T0 is replayed exactly once (the rows written earlier by shadow keep their shadow keys).
    const regs = (await row("SELECT count(*)::int n FROM registrations WHERE contact_id IS NOT NULL AND ts<(SELECT value::timestamptz FROM platform_settings WHERE key='attribution_t0')")).n;
    const replayed = (await row("SELECT count(*)::int n FROM attr_ledger WHERE idempotency_key ~ '^backfill:registrations:[0-9]+$'")).n;
    assert.equal(replayed, regs);
    for (const c of await all("SELECT c.*,a.current_amount_cents cur,a.match_type FROM commissions c JOIN attr_actions a ON a.commission_id=c.id WHERE c.status<>'clawback_owed'"))
      assert.deepEqual([c.match_type, Number(c.cur)], ['LEGACY', Number(c.amount) - Number(c.reversed_amount)]);
    assert.deepEqual(await all("SELECT c.id,c.status,c.payment_id,p.ts,p.status ps FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE NOT EXISTS (SELECT 1 FROM attr_actions a WHERE a.commission_id=c.id)"), []);
    // A third run finds nothing to do.
    const n = (await row('SELECT count(*)::int n FROM attr_ledger')).n;
    const again = await A.backfill.run(pool, {});
    assert.equal(again.done, true);
    assert.equal((await row('SELECT count(*)::int n FROM attr_ledger')).n, n);
    assert.ok(await row("SELECT 1 FROM attr_ledger WHERE idempotency_key=$1 AND mode='backfill' AND reason_code='LEGACY_IMPORT'", [`backfill:commissions:${money.find(m => String(m.payment_id) === String(pay.id)).id}`])
      || await row("SELECT 1 FROM attr_ledger WHERE idempotency_key LIKE 'shadow:legacy:commission:%'"));
  });

  await t.test('reconcile: checks run, checkpoints are written, a bad checkpoint fails check 7 (T-N1, T-J4)', async () => {
    const tomorrow = new Date(Date.now() + DAY);
    const run = await A.reconcile.run({ pool, privacy: p, log: l => logs.push(l) }, { now: tomorrow });
    for (const n of [2, 3, 4, 5, 6]) assert.equal(run.checks[n].ok, true, `check ${n}: ${JSON.stringify(run.checks[n])}`);
    assert.equal(run.checks[8].skipped, 'no Stripe client in this run');
    const cp = await row('SELECT * FROM attr_ledger_checkpoints ORDER BY day DESC LIMIT 1');
    assert.ok(cp); assert.match(cp.digest, /^[0-9a-f]{64}$/);
    await pool.query("UPDATE attr_ledger_checkpoints SET digest=$1 WHERE day=$2", ['0'.repeat(64), cp.day]);
    const bad = await A.reconcile.run({ pool, privacy: p }, { now: tomorrow });
    assert.equal(bad.checks[7].ok, false);
    assert.ok(await row("SELECT 1 FROM owner_alerts WHERE idempotency_key LIKE 'attr-reconcile:%'"));
    // maybeRun: once per Brisbane day after 03:00, nothing in legacy mode.
    await setMode('legacy');
    assert.equal(await A.reconcile.maybeRun({ pool }), null);
    await setMode('shadow');
  });

  await t.test('parity page: counts by known problem, no money, no dashes, no inline style', async () => {
    const html = parityPage(await A.reconcile.parity(pool));
    assert.match(html, /Attribution parity/);
    assert.match(html, /One person, several sign-ups/);
    assert.doesNotMatch(html, /[–—]|style=|\$\d/);
  });
});
