// Regression tests for the v2 review findings (money, security, correctness, wiring). Own Postgres schema, same setup as
// platform.test.js (TEST_DATABASE_URL or local initdb). Zoom and webhook receivers are fakes; nothing leaves the machine.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate, transaction } = require('../backend/lib/db');
const { privacy } = require('../backend/lib/security');
const { Store } = require('../backend/lib/store');
const { cleanApplication, cleanRegistration } = require('../backend/lib/input');
const platform = require('../backend/lib/platform');
const payments = require('../backend/lib/payments');
const payouts = require('../backend/lib/payouts');
const unattributed = require('../backend/lib/unattributed');
const tracking = require('../backend/lib/tracking');
const plugins = require('../backend/lib/plugins');
const wf = require('../backend/lib/workflows');
const workshops = require('../backend/lib/workshops');
const zoom = require('../backend/lib/zoom');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;
const MIN = 60e3, HOUR = 3600e3, DAY = 864e5, TZ = 'Australia/Brisbane';
const step = (id, type, config = {}, extra = {}) => ({ id, type, config, ...extra });
function def(trigger, steps) {
  const S = {};
  steps.forEach((s, i) => { S[s.id] = { ...s }; if (!('next' in s) && steps[i + 1]) S[s.id].next = steps[i + 1].id; });
  return { trigger: { type: trigger, filters: {} }, settings: { reenter: false }, start: steps[0].id, steps: S };
}
// Minimal fake Zoom: token, registrant add (can fail), meeting update.
function fakeZoom() {
  let reg = 0;
  const z = { fail: null, fetch: async (url, opts) => {
    const u = new URL(url), json = (s, d) => new Response(d == null ? null : JSON.stringify(d), { status: s });
    if (u.host === 'zoom.us') return json(200, { access_token: 'tok', expires_in: 3599, api_url: 'https://api.zoom.us' });
    const p = u.pathname.replace('/v2', '');
    if (opts.method === 'POST' && /^\/meetings\/\d+\/registrants$/.test(p)) {
      if (z.fail) return json(z.fail, null);
      reg++; return json(201, { registrant_id: 'r' + reg, join_url: `https://zoom.us/w/1?tk=PERSONAL${reg}` });
    }
    if (opts.method === 'PATCH') return json(204);
    return json(404, { code: 1001 });
  } };
  return z;
}

test('v2 review fixes', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-v2fix-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool);
  await pool.query("INSERT INTO platform_settings(key,value) VALUES('payout_minimum_cents','0') ON CONFLICT (key) DO UPDATE SET value='0'"); // these money tests use amounts under the A$50 default minimum
  const env = { DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), PUBLIC_URL: 'http://localhost', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat' };
  const z = fakeZoom(), p = privacy(env), system = { pool, privacy: p, env, log: () => {}, fetch: z.fetch }, store = new Store(pool, p, env);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const count = async (sql, v) => Number((await row(sql, v)).n);
  let n = 0;
  const makeCreator = async () => { const i = ++n; return (await store.approve((await store.apply(cleanApplication({ first_name: 'Pat', last_name: 'Creator', email: `fixc${i}@example.test`,
    phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: `https://instagram.com/fixc${i}`, audience: '1k to 10k' }] }), 'ip')).id)).creator; };
  const details = c => pool.query("UPDATE creators SET payout_details_enc='v2:x',payout_method='bank',payout_last3='123' WHERE id=$1", [c.id]);
  const charge = async (email, { id, refunded = 0, created = Math.floor(Date.now() / 1000) - 60, metadata = {} } = {}) => {
    await payments.handleStripe(pool, { id: `evt_${id}_${refunded}_${crypto.randomBytes(3).toString('hex')}`, type: refunded ? 'charge.refunded' : 'charge.succeeded', data: { object: {
      id, amount: 99700, amount_refunded: refunded, created, currency: 'aud', receipt_email: email, metadata: { product_id: 'prod_seat', ...metadata },
      balance_transaction: { id: `txn_${id}`, fee: 2000, net: 97700, currency: 'aud' } } } }, env, p, () => {});
    return row('SELECT * FROM payments WHERE stripe_charge_id=$1', [id]);
  };
  const person = (email, extra = {}) => cleanRegistration({ first_name: 'Sam', last_name: 'Buyer', email, phone: '0400222333', consent: true, ...extra });
  const clickAs = async (c, cookie, at) => { await store.click(c, cookie, 'ip-' + cookie.slice(0, 12), 'UA', {}); await pool.query('UPDATE clicks SET ts=$1 WHERE cookie_id=$2', [at, cookie]); };
  const cid = () => crypto.randomBytes(32).toString('base64url');
  const daysAgo = d => Math.floor((Date.now() - d * DAY) / 1000);
  const local = ms => { const [date, time] = zoom.localStart(new Date(Date.now() + ms), TZ).split('T'); return { date, time: time.slice(0, 5), timezone: TZ }; };
  let zid = 100;
  const scheduled = async (startsIn, extra = '') => Number((await row(`INSERT INTO workshops(title,zoom_kind,starts_at,timezone,duration_minutes,zoom_sends_emails,status,registration_open,zoom_id${extra ? ',' + extra.split('=')[0] : ''})
    VALUES('Live','meeting',$1,$2,60,false,'scheduled',true,$3${extra ? ',' + extra.split('=')[1] : ''}) RETURNING id`, [new Date(Date.now() + startsIn), TZ, String(++zid)])).id);
  await platform.settings.save(pool, { timezone: TZ });
  await platform.integrations.save(system, 'zoom', { account_id: 'a', client_id: 'c', client_secret: 's', webhook_secret: 'w', host_user: 'me' });
  await platform.integrations.toggle(system, 'zoom', true);

  await t.test('money: a hand credit is its own touch, so a refund reverses it and an open request cannot pay it', async () => {
    const a = await makeCreator(); await details(a);
    const sale = await charge('hand@example.test', { id: 'ch_hand1', created: daysAgo(20) });
    assert.equal(await count('SELECT count(*) AS n FROM commissions WHERE payment_id=$1', [sale.id]), 0, 'no link matched');
    await unattributed.credit(store, sale.id, { creator_id: a.id, touched_on: new Date(Date.now() - 21 * DAY).toISOString().slice(0, 10), reason: 'Bank note' });
    const req = await payouts.requestPayout(pool, a.id);
    assert.equal(Number(req.amount_cents), 4885);
    await charge('hand@example.test', { id: 'ch_hand1', created: daysAgo(20), refunded: 99700 });
    assert.equal((await row('SELECT status FROM payments WHERE id=$1', [sale.id])).status, 'seat', 'never parked in review');
    const c = await row("SELECT * FROM commissions WHERE payment_id=$1 AND status<>'clawback_owed'", [sale.id]);
    assert.equal(c.status, 'reversed'); assert.equal(Number(c.reversed_amount), 4885);
    await assert.rejects(payouts.markPaid(pool, req.id, 'REF1'), e => e.status === 409);
    assert.equal((await row('SELECT status FROM commissions WHERE id=$1', [c.id])).status, 'reversed');
  });

  await t.test('money: a credited sale stuck in review approves again; markPaid refuses a line whose payment left seat', async () => {
    const b = await makeCreator(); await details(b);
    const sale = await charge('stuck@example.test', { id: 'ch_stuck1', created: daysAgo(20) });
    await unattributed.credit(store, sale.id, { creator_id: b.id, touched_on: new Date(Date.now() - 20 * DAY).toISOString().slice(0, 10), reason: 'Finance note' });
    // A partial refund recomputes the credited line and keeps the payment a seat.
    await charge('stuck@example.test', { id: 'ch_stuck1', created: daysAgo(20), refunded: 9970 });
    assert.equal((await row('SELECT status FROM payments WHERE id=$1', [sale.id])).status, 'seat');
    assert.equal(Number((await row("SELECT reversed_amount FROM commissions WHERE payment_id=$1", [sale.id])).reversed_amount), 489);
    // A row parked in review by the old code approves now (it used to 409 forever).
    await pool.query("UPDATE payments SET status='needs_review' WHERE id=$1", [sale.id]);
    await payments.approvePayment(pool, sale.id);
    assert.equal((await row('SELECT status FROM payments WHERE id=$1', [sale.id])).status, 'seat');
    // Backstop: the payment leaves seat after the request was made.
    const req = await payouts.requestPayout(pool, b.id);
    await pool.query("UPDATE payments SET status='needs_review' WHERE id=$1", [sale.id]);
    await assert.rejects(payouts.markPaid(pool, req.id, 'REF2'), e => e.status === 409);
    assert.equal((await row('SELECT status FROM payout_requests WHERE id=$1', [req.id])).status, 'requested');
  });

  await t.test('money: a sale early in the Brisbane morning can be credited with its own local date', async () => {
    const c = await makeCreator();
    // 08:30 on 12 Dec in Brisbane is 22:30 on 11 Dec UTC.
    const pay = await row(`INSERT INTO payments(stripe_charge_id,gross,fee,net,currency,ts,status) VALUES('ch_early',99700,2000,97700,'aud','2026-12-11T22:30:00Z','seat') RETURNING id`);
    await assert.rejects(unattributed.credit(store, pay.id, { creator_id: c.id, touched_on: '2026-12-13', reason: 'After the sale' }), e => e.status === 409);
    const k = await unattributed.credit(store, pay.id, { creator_id: c.id, touched_on: '2026-12-12', reason: 'Same day' });
    assert.equal(Number(k.creator_id), Number(c.id));
    assert.equal(+(await row('SELECT touch_at FROM payment_credits WHERE payment_id=$1', [pay.id])).touch_at, +new Date('2026-12-11T22:30:00Z'));
  });

  await t.test('money: an imported registration keeps its submission time, so crediting it from review uses that date', async () => {
    const c = await makeCreator(), at = new Date(Date.now() - 80 * DAY);
    const r = await store.register(person('imported@example.test', { creator_code: c.code }), {}, 'ip', { at });
    assert.equal(+(await row('SELECT ts FROM registrations WHERE id=$1', [r.id])).ts, +at);
    await store.attribute(r.id);
    assert.equal(+(await row('SELECT attributed_at FROM registrations WHERE id=$1', [r.id])).attributed_at, +at);
  });

  await t.test('money: sync and hook for one person add one registration (lock plus check)', async () => {
    const email = 'race@example.test';
    const res = await Promise.all([1, 2, 3, 4].map(() => store.register(person(email), {}, 'ip', { unlessExists: true })));
    assert.equal(await count('SELECT count(*) AS n FROM registrations WHERE email_hmac=$1', [p.email(email)]), 1);
    assert.equal(res.filter(r => r.existing).length, 3);
  });

  await t.test('security: contact upsert fills empty fields only; a forged sign up cannot move SMS to another phone', async () => {
    const up = reg => transaction(pool, db => platform.contacts.upsert(db, system, reg));
    const c = await up({ first_name: 'Vic', last_name: 'Tim', email: 'victim@example.test', phone: '0400111111', consent: true });
    await up({ first_name: 'Att', last_name: 'Acker', email: 'victim@example.test', phone: '0400999999', consent: true });
    await up({ first_name: '', email: 'victim@example.test', phone: '', consent: false });
    const k = await row('SELECT * FROM contacts WHERE id=$1', [c.id]), prof = JSON.parse(p.decrypt(k.profile_enc, 'contacts.profile_enc'));
    assert.equal(prof.first_name, 'Vic'); assert.equal(prof.phone, '0400111111');
    assert.equal(k.phone_hmac, platform.phoneHmac(env, '0400111111'));
    // A forgotten contact has nothing stored, so a new sign up fills it.
    await platform.contacts.forget(system, c.id);
    await up({ first_name: 'New', email: 'victim@example.test', phone: '0400222222', consent: true });
    assert.equal(JSON.parse(p.decrypt((await row('SELECT profile_enc FROM contacts WHERE id=$1', [c.id])).profile_enc, 'contacts.profile_enc')).phone, '0400222222');
  });

  await t.test('security: partner envelopes carry campaign fields only, never click ids', async () => {
    const e = { id: 1, type: 'registration.created', occurred_at: new Date(), data: {}, contact_id: 5, creator_code: 'x',
      attribution_source: { utmSource: 'ig', campaign: 'bio', fbclid: 'FB', fbp: 'FBP', fbc: 'FBC', gclid: 'G', fbEventId: 'E', url: 'https://x.test/a' }, last_attribution_source: null };
    const partner = plugins.envelope(e, 'k'), owner = plugins.envelope(e, 'k', null, true);
    assert.deepEqual(partner.data.attribution_source, { utmSource: 'ig', campaign: 'bio', has_click_id: true });
    assert.doesNotMatch(JSON.stringify(partner), /FB|FBP|FBC|"G"|"E"/);
    assert.equal(owner.data.attribution_source.fbclid, 'FB');
  });

  await t.test('security: one SSRF guard; NAT64, 6to4 and benchmark ranges are blocked; private literals refused on save', async () => {
    for (const a of ['64:ff9b::a9fe:a9fe', '64:ff9b:1::1', '2002:a9fe:a9fe::1', 'fec0::1', '100::1', '198.18.0.1', '192.0.0.8', '224.0.0.1', '169.254.169.254'])
      assert.equal(plugins.blocked(a), true, a);
    for (const a of ['8.8.8.8', '2606:4700::1111']) assert.equal(plugins.blocked(a), false, a);
    assert.equal(wf.blocked, plugins.blocked);
    await assert.rejects(wf.endpoints.create(system, { name: 'x', url: 'https://[64:ff9b::a9fe:a9fe]/hook' }), e => e.status === 400);
    await assert.rejects(wf.endpoints.create(system, { name: 'x', url: 'https://10.0.0.1/hook' }), e => e.status === 400);
  });

  await t.test('security: workflows target owner endpoints only; each deliverer claims only its own rows; revoke still holds', async () => {
    const app = await row("INSERT INTO partner_apps(name,ref_key_enc) VALUES('App',$1) RETURNING id", [p.encrypt('refkey', 'partner_apps.ref_key')]);
    const partnerEp = await row(`INSERT INTO webhook_endpoints(name,url,secret_enc,partner_app_id,event_types) VALUES('P','https://partner.example.com/h',$1,$2,'{registration.created}') RETURNING id`,
      [p.encrypt('whsec_x', 'webhook_endpoints.secret'), app.id]);
    const owner = await wf.endpoints.create(system, { name: 'Owner', url: 'https://owner.example.com/h' });
    assert.ok(!(await wf.endpoints.list(pool)).some(e => Number(e.id) === Number(partnerEp.id)));
    await assert.rejects(wf.endpoints.rotate(system, partnerEp.id), e => e.status === 404);
    await assert.rejects(wf.endpoints.setStatus(pool, partnerEp.id, 'paused'), e => e.status === 404);
    const id = await wf.create(pool, { name: 'To partner' });
    await wf.saveDraft(pool, id, { def: def('registered', [step('h', 'webhook', { endpoint_id: String(partnerEp.id), fields: [] })]) });
    assert.ok((await wf.publish(pool, id, { confirm: 'on' })).errors.length, 'a partner endpoint is not a workflow target');
    // Fan-out rows (no run) on both endpoints, and one workflow row on the owner endpoint.
    const ev = await row("INSERT INTO events(type,dedupe_key,data,occurred_at) VALUES('registration.created','fix:hook','{}',now()) RETURNING id");
    const body = p.encrypt('{}', 'webhook_deliveries.body');
    await pool.query("INSERT INTO webhook_deliveries(endpoint_id,event_id,idempotency_key,body_enc) VALUES($1,$2,'fan:p',$3),($4,$2,'fan:o',$3)", [partnerEp.id, ev.id, body, owner.id]);
    const okId = await wf.create(pool, { name: 'To owner' });
    await wf.saveDraft(pool, okId, { def: def('registered', [step('h', 'webhook', { endpoint_id: String(owner.id), fields: [] })]) });
    assert.deepEqual((await wf.publish(pool, okId, { confirm: 'on' })).errors, []);
    const sentByWf = [];
    await transaction(pool, db => platform.events.emit(db, { type: 'registration.created', dedupeKey: 'fix:wfhook', data: {} }));
    await wf.pass(system, { fx: {}, send: async url => { sentByWf.push(url); return 200; } });
    await pool.query("UPDATE workflows SET status='archived' WHERE id IN ($1,$2)", [id, okId]);
    assert.deepEqual(sentByWf, ['https://owner.example.com/h'], 'workflows.deliver sends only its own run row');
    assert.equal((await row("SELECT status FROM webhook_deliveries WHERE idempotency_key='fan:p'")).status, 'queued');
    await pool.query("UPDATE partner_apps SET status='suspended' WHERE id=$1", [app.id]);
    const sentByPlugins = [];
    await plugins.deliver(system, { send: async r => { sentByPlugins.push(r.url); return { status: 200 }; } });
    assert.deepEqual(sentByPlugins, ['https://owner.example.com/h']);
    assert.equal((await row("SELECT last_error FROM webhook_deliveries WHERE idempotency_key='fan:p'")).last_error, 'Access revoked');
  });

  // Workflow under test only: everything else archived.
  const live = async d => {
    await pool.query("UPDATE workflows SET status='archived' WHERE status<>'archived'");
    await pool.query('UPDATE events SET workflows_done_at=now() WHERE workflows_done_at IS NULL');
    const id = await wf.create(pool, { name: 'Under test' });
    await wf.saveDraft(pool, id, { def: d });
    assert.deepEqual((await wf.publish(pool, id, { confirm: 'on' })).errors, []);
    return id;
  };
  const contactFor = email => transaction(pool, db => platform.contacts.upsert(db, system, { first_name: 'Ana', last_name: 'Person', email, phone: '0400333444', consent: true })).then(c => c.id);
  const emitReg = (contactId, workshopId) => transaction(pool, db => platform.events.emit(db, { type: 'registration.created', dedupeKey: 'fix:' + crypto.randomBytes(6).toString('hex'), contactId, data: { workshop_id: workshopId } }));
  const send = async () => 200;

  await t.test('correctness: until_workshop waits follow a reschedule and end on cancel (production fx)', async () => {
    const w = await scheduled(2 * DAY);
    const wid = await live(def('registered', [step('w', 'wait', { kind: 'until_workshop', offset_minutes: -60, if_past: 'end' }), step('a', 'add_tag', { tag: 'reminded' })]));
    const c = await contactFor('waiter@example.test');
    await emitReg(c, w);
    await wf.pass(system, { send });
    const run = () => row('SELECT * FROM workflow_runs WHERE workflow_id=$1 AND contact_id=$2', [wid, c]);
    const start = (await row('SELECT starts_at FROM workshops WHERE id=$1', [w])).starts_at;
    assert.equal(+(await run()).wake_at, +start - HOUR);
    // Owner moves it two days later through save(), which wakes the parked run; the run parks again at the new time.
    const later = local(4 * DAY);
    await workshops.save(system, w, { ...later, confirm: 'on' });
    assert.ok(+(await run()).wake_at <= Date.now() + 1000, 'woken by the reschedule');
    await wf.pass(system, { send });
    const moved = (await row('SELECT starts_at FROM workshops WHERE id=$1', [w])).starts_at;
    assert.equal((await run()).status, 'waiting'); assert.equal(+(await run()).wake_at, +moved - HOUR);
    await wf.pass(system, { send, now: new Date(+start - HOUR + MIN) });
    assert.equal(await count('SELECT count(*) AS n FROM contact_tags WHERE contact_id=$1', [c]), 0, 'no reminder at the old time');
    // Cancel ends the run without the reminder.
    await workshops.cancel(system, w, { confirm: 'on' });
    await wf.pass(system, { send });
    assert.equal((await run()).status, 'done'); assert.equal((await run()).why, 'Workshop cancelled');
    assert.equal(await count('SELECT count(*) AS n FROM contact_tags WHERE contact_id=$1', [c]), 0);
  });

  await t.test('wiring: add_to_workshop and workshop merge fields work with no fx override', async () => {
    const w = await scheduled(2 * DAY);
    const tpl = await row("INSERT INTO message_templates(name,channel,subject,body) VALUES('t','email','Join','Join {{workshop_title}} at {{join_url}}') RETURNING id");
    await live(def('registered', [step('add', 'add_to_workshop', { workshop: String(w) }), step('mail', 'send_email', { template_id: String(tpl.id) })]));
    const c = await contactFor('adder@example.test');
    await emitReg(c, w);
    await wf.pass(system, { send });
    assert.equal((await row('SELECT status FROM workshop_registrants WHERE workshop_id=$1 AND contact_id=$2', [w, c])).status, 'registered');
    const m = await row("SELECT payload_enc FROM messages WHERE contact_id=$1 AND source='workflow'", [c]);
    assert.match(JSON.parse(p.decrypt(m.payload_enc, 'messages.payload_enc')).body, /Join Live at https:\/\/zoom\.us\/w\/1\?tk=PERSONAL\d+/);
  });

  await t.test('correctness: Zoom retries running out free the seat; signing up again tries again instead of a dead end', async () => {
    const w = await scheduled(2 * DAY, 'capacity=1');
    z.fail = 503;
    const first = await workshops.register(system, { workshopId: w, first_name: 'Zed', last_name: 'One', email: 'zed@example.test', phone: '0400555666' });
    assert.equal(first.status, 'pending');
    await workshops.jobHandlers.zoom_register({ attempts: platform.MAX_ATTEMPTS, data: { registrant_id: first.registrant_id } }, system).catch(() => {});
    assert.equal((await row('SELECT status FROM workshop_registrants WHERE id=$1', [first.registrant_id])).status, 'failed', 'out of capacity');
    await pool.query("UPDATE jobs SET status='failed' WHERE kind='zoom_register'");
    z.fail = null;
    const again = await workshops.register(system, { workshopId: w, first_name: 'Zed', last_name: 'One', email: 'zed@example.test' });
    assert.equal(again.status, 'registered'); assert.match(again.join_url, /PERSONAL/);
    assert.equal(again.registrant_id, first.registrant_id);
  });

  await t.test('correctness: reminders are not starved by registrants who cannot be sent to', async () => {
    const w = await scheduled(30 * MIN);
    const sms = await row("INSERT INTO message_templates(name,channel,body) VALUES('s','sms','Hi {{first_name}}') RETURNING id");
    await pool.query('INSERT INTO workshop_reminders(workshop_id,channel,template_id,minutes_before) VALUES($1,$2,$3,60)', [w, 'sms', sms.id]);
    const blank = p.encrypt(JSON.stringify({ first_name: 'No', email: 'n@example.test', phone: '' }), 'contacts.profile_enc'), join = p.encrypt('https://zoom.us/w/1?tk=x', workshops.JOIN_CTX);
    // 510 registrants with no phone come first (lowest ids); before the fix they filled the 500 row page every pass.
    await pool.query(`WITH c AS (INSERT INTO contacts(email_hmac,profile_enc) SELECT encode(sha256(('np'||i)::bytea),'hex'),$2 FROM generate_series(1,510) i RETURNING id)
      INSERT INTO workshop_registrants(workshop_id,contact_id,status,zoom_registrant_id,join_url_enc,created_at) SELECT $1,id,'registered','z'||id,$3,now()-interval '2 hours' FROM c`, [w, blank, join]);
    const ok = await contactFor('phone@example.test');
    await pool.query("INSERT INTO workshop_registrants(workshop_id,contact_id,status,zoom_registrant_id,join_url_enc,created_at) VALUES($1,$2,'registered','zok',$3,now()-interval '2 hours')", [w, ok, join]);
    assert.deepEqual(await workshops.reminders(system), { queued: 1 });
    assert.equal(await count("SELECT count(*) AS n FROM messages WHERE contact_id=$1 AND channel='sms'", [ok]), 1);
  });

  await t.test('correctness: a reaped row is never settled by its old claim; exhausted rows fail instead of looping', async () => {
    const j = await platform.jobs.enqueue(pool, { kind: 'ghl_sync', key: 'fix:reclaim', runAt: new Date(Date.now() - 1000) });
    // While this server works the job, another server reaps and reclaims it (new lock).
    await platform.jobs.run(system, { ghl_sync: async job => { await pool.query("UPDATE jobs SET locked_at=now()+interval '1 second' WHERE id=$1", [job.id]); } });
    assert.equal((await row('SELECT status FROM jobs WHERE id=$1', [j])).status, 'running', 'left to the server that holds it now');
    await pool.query("UPDATE jobs SET status='done' WHERE id=$1", [j]);
    const k = Number((await row(`INSERT INTO jobs(kind,key,run_at,status,attempts,locked_at) VALUES('ghl_sync','fix:crashy',now(),'running',$1,now()-interval '10 minutes') RETURNING id`, [platform.MAX_ATTEMPTS])).id);
    let ran = 0;
    await platform.jobs.run(system, { ghl_sync: async () => { ran++; } });
    assert.equal((await row('SELECT status FROM jobs WHERE id=$1', [k])).status, 'failed'); assert.equal(ran, 0);
    assert.ok(await row("SELECT 1 AS x FROM admin_audit WHERE action='job failed' AND target=$1", [String(k)]));
  });

  await t.test('wiring: real paths emit one event each, none on repeat, and commissions are unchanged', async () => {
    const before = await count('SELECT count(*) AS n FROM events');
    const c = await makeCreator();
    assert.equal(await count('SELECT count(*) AS n FROM events WHERE dedupe_key=$1', [`approved:${c.id}`]), 1);
    const cookie = cid();
    await clickAs(c, cookie, new Date(Date.now() - DAY));
    const r = await store.register(person('evbuyer@example.test', { creator_code: c.code }), { ca_cid: cookie, ca_ref: c.code }, 'ip');
    const ev = await row('SELECT * FROM events WHERE dedupe_key=$1', [`reg:${r.id}`]);
    assert.equal(Number(ev.creator_id), Number(c.id)); assert.ok(ev.contact_id);
    await store.attend('evbuyer@example.test'); await store.attend('evbuyer@example.test');
    assert.equal(await count('SELECT count(*) AS n FROM events WHERE dedupe_key=$1', [`att:ghl:${r.id}`]), 1);
    const pay = await charge('evbuyer@example.test', { id: 'ch_ev1' });
    await charge('evbuyer@example.test', { id: 'ch_ev1' });
    assert.equal(await count('SELECT count(*) AS n FROM events WHERE dedupe_key=$1', [`sale:${pay.id}`]), 1);
    const k = await row("SELECT * FROM commissions WHERE payment_id=$1", [pay.id]);
    assert.equal(Number(k.creator_id), Number(c.id)); assert.equal(Number(k.amount), 4885); assert.equal(k.rate_bp, 500);
    const sale = await row('SELECT data FROM events WHERE dedupe_key=$1', [`sale:${pay.id}`]);
    assert.equal(sale.data.amount, 4885); assert.equal(sale.data.commission_id, Number(k.id));
    assert.equal(await count('SELECT count(*) AS n FROM events WHERE dedupe_key=$1', [`commission:${k.id}`]), 1);
    assert.equal(await count('SELECT count(*) AS n FROM events') - before, 6, 'approved, link created, registration, attendance, sale, commission');
  });

  await t.test('wiring: register and Stripe write contact and touches; commissions match with the writers stubbed out', async () => {
    const c = await makeCreator();
    const flow = async email => {
      const cookie = cid(), at = new Date(Date.now() - DAY);
      await clickAs(c, cookie, at);
      await transaction(pool, db => tracking.record(db, system, { kind: 'link', cookieId: cookie, creatorId: c.id, url: `http://localhost/c/${c.code}?utm_source=instagram`, at }));
      const r = await store.register(person(email, { creator_code: c.code }), { ca_cid: cookie, ca_ref: c.code }, 'ip');
      const pay = await charge(email, { id: 'ch_' + crypto.randomBytes(4).toString('hex') });
      return { reg: await row('SELECT * FROM registrations WHERE id=$1', [r.id]), pay: await row('SELECT * FROM payments WHERE id=$1', [pay.id]),
        k: await row('SELECT creator_id,amount,reversed_amount,rate_bp,status FROM commissions WHERE payment_id=$1', [pay.id]) };
    };
    const real = await flow('tracked@example.test');
    assert.ok(real.reg.contact_id); assert.ok(real.reg.first_touch_id); assert.ok(real.reg.last_touch_id);
    assert.equal(String(real.pay.contact_id), String(real.reg.contact_id)); assert.equal(real.pay.touch_method, 'email');
    const saved = { a: tracking.attachRegistration, s: tracking.attributeSale };
    tracking.attachRegistration = async () => ({ first: null, last: null }); tracking.attributeSale = async () => null;
    try {
      const stub = await flow('untracked@example.test');
      assert.equal(stub.reg.first_touch_id, null); assert.equal(stub.pay.touch_method, null);
      assert.deepEqual(stub.k, real.k);
    } finally { tracking.attachRegistration = saved.a; tracking.attributeSale = saved.s; }
  });

  await t.test('money: a workshop registration with another creator does not change who the sale credits', async () => {
    const a = await makeCreator(), b = await makeCreator();
    const flow = async (email, withWorkshop) => {
      const cookie = cid();
      await clickAs(a, cookie, new Date(Date.now() - DAY));
      const r = await store.register(person(email, { creator_code: a.code }), { ca_cid: cookie, ca_ref: a.code }, 'ip');
      if (withWorkshop) {
        const w = await scheduled(2 * DAY);
        const g = await workshops.register(system, { workshopId: w, ...person(email), registrationId: r.id, creatorId: b.id });
        assert.equal(g.status, 'registered');
      }
      const pay = await charge(email, { id: 'ch_' + crypto.randomBytes(4).toString('hex') });
      return row('SELECT creator_id,amount,reversed_amount,rate_bp,status FROM commissions WHERE payment_id=$1', [pay.id]);
    };
    const plain = await flow('noworkshop@example.test', false), withW = await flow('workshop@example.test', true);
    assert.deepEqual(withW, plain); assert.equal(Number(withW.creator_id), Number(a.id));
  });
});
