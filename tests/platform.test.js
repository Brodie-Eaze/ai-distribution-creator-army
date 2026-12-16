// Platform foundations (spec Packet 0): settings, encrypted integration keys, contacts, events and bus, outbox, jobs.
// Standalone: own Postgres schema, same setup as system.test.js (TEST_DATABASE_URL or local initdb).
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
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

test('platform foundations', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, pool2;
  const schema = 'test_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
      if (pool) await pool.end();
      if (pool2) await pool2.end();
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-plat-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  pool2 = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool); await migrate(pool);
  const env = { DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), PUBLIC_URL: 'http://localhost' };
  const p = privacy(env), system = { pool, privacy: p, env, log: () => {} }, system2 = { ...system, pool: pool2 };
  const store = new Store(pool, p);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const count = async (sql, v) => Number((await row(sql, v)).n);
  const lastAudit = async () => row('SELECT * FROM admin_audit ORDER BY id DESC LIMIT 1');
  const creator = (await store.approve((await store.apply(cleanApplication({ first_name: 'Pat', last_name: 'Creator', email: 'plat-creator@example.test',
    phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: 'https://instagram.com/platpat', audience: '1k to 10k' }] }), 'ip')).id)).creator;
  const queued = async id => pool.query("UPDATE messages SET send_after=now() - interval '1 second' WHERE id=$1", [id]);

  await t.test('settings: no defaults, validated, blank removes, audited', async () => {
    assert.deepEqual(await platform.settings.get(pool), {});
    await assert.rejects(platform.settings.save(pool, { timezone: 'Mars/Base' }), e => e.status === 400);
    await assert.rejects(platform.settings.save(pool, { quiet_start_hour: '24' }), e => e.status === 400);
    // R-F44: owner quiet hours must leave 8am to 9pm open.
    await assert.rejects(platform.settings.save(pool, { quiet_start_hour: '0', quiet_end_hour: '23' }), e => e.status === 400);
    await assert.rejects(platform.settings.save(pool, { privacy_url: 'http://x.test/p' }), e => e.status === 400);
    const s = await platform.settings.save(pool, { timezone: 'Australia/Brisbane', business_name: 'AI Distribution', privacy_url: 'https://x.test/p' });
    assert.deepEqual(s, { timezone: 'Australia/Brisbane', business_name: 'AI Distribution', privacy_url: 'https://x.test/p' });
    assert.equal((await lastAudit()).action, 'platform settings saved');
    await platform.settings.save(pool, { privacy_url: '' });
    assert.equal((await platform.settings.get(pool)).privacy_url, undefined);
  });

  await t.test('integrations: ciphertext only, list never returns secrets, blank keeps, clear removes, toggle needs required fields', async () => {
    await assert.rejects(platform.integrations.toggle(system, 'sms', true), e => e.status === 400);
    await platform.integrations.save(system, 'sms', { account_sid: 'AC123', auth_token: 'tok-SECRET-1' });
    let r = await row("SELECT * FROM integrations WHERE id='sms'");
    assert.match(r.config_enc, /^v2:/); assert.doesNotMatch(r.config_enc, /tok-SECRET-1|AC123/);
    assert.equal(r.status, 'unconfigured'); // needs messaging service SID or from number
    let list = await platform.integrations.list(system);
    assert.doesNotMatch(JSON.stringify(list), /tok-SECRET-1/);
    assert.deepEqual(list.find(i => i.id === 'sms').missing, ['Messaging service SID or From number']);
    await platform.integrations.save(system, 'sms', { account_sid: 'AC123', auth_token: '', from_number: '+61400000000' });
    assert.equal((await platform.integrations.config(system, 'sms')).config.auth_token, 'tok-SECRET-1');
    await platform.integrations.toggle(system, 'sms', true);
    assert.equal((await row("SELECT status FROM integrations WHERE id='sms'")).status, 'ok');
    await platform.integrations.mark(system, 'sms', false, 'Twilio error 20003');
    assert.equal((await row("SELECT status,last_error FROM integrations WHERE id='sms'")).status, 'error');
    await platform.integrations.save(system, 'sms', { account_sid: 'AC123', clear_auth_token: 'on', from_number: '+61400000000' });
    list = await platform.integrations.list(system);
    assert.equal(list.find(i => i.id === 'sms').fields.find(f => f.key === 'auth_token').set, false);
    await assert.rejects(platform.integrations.save(system, 'email', { url: 'http://insecure.test' }), e => e.status === 400);
    await assert.rejects(platform.integrations.save(system, 'nope', {}), e => e.status === 404);
    assert.ok(await count("SELECT count(*) AS n FROM admin_audit WHERE action LIKE 'integration %' AND target='sms'") >= 4);
  });

  let contactId;
  await t.test('contacts: encrypted profile, GHL attribution first fixed and last moves, owner only decrypt is audited', async () => {
    const c1 = await transaction(pool, db => platform.contacts.upsert(db, system, { first_name: 'Kim', last_name: 'Visitor', email: 'Kim@Example.com', phone: '0400 654 321',
      consent: true, consent_text: 'by email and text', attribution: { utm_source: 'ig', utm_campaign: 'launch', url: 'https://x.test/w/abc?email=kim@example.com', ip: '1.2.3.4', userAgent: 'UA' } }));
    assert.equal(c1.created, true); contactId = c1.id;
    const raw = await row('SELECT * FROM contacts WHERE id=$1', [c1.id]);
    assert.doesNotMatch(raw.profile_enc, /Kim|example/); assert.equal(raw.email_hmac, p.email('kim@example.com'));
    assert.equal(raw.phone_hmac, platform.phoneHmac(env, '0400654321'));
    // A whole GHL session: tracked keys only on the url (the email in its query is dropped) and sessionSource by GHL's rules.
    assert.deepEqual(raw.attribution_source, { utmSource: 'ig', campaign: 'launch', url: 'https://x.test/w/abc', sessionSource: 'Others' });
    const c2 = await transaction(pool, db => platform.contacts.upsert(db, system, { first_name: 'Kimberly', email: 'kim@example.com', consent: false, attribution: { utmSource: 'tiktok' } }));
    assert.equal(c2.id, c1.id); assert.equal(c2.created, false);
    const after = await row('SELECT * FROM contacts WHERE id=$1', [c1.id]);
    assert.deepEqual(after.attribution_source, raw.attribution_source); assert.deepEqual(after.last_attribution_source, { utmSource: 'tiktok', sessionSource: 'Others' });
    assert.equal(platform.contacts.attribution({ utm_term: 't', utm_keyword: 'k' }).utmKeyword, 'k', 'utm_keyword wins, as GHL reads it');
    assert.equal(platform.contacts.attribution({ utm_term: 't' }).utmKeyword, 't');
    assert.ok(after.sms_consent_at, 'consent is kept once given');
    await assert.rejects(platform.contacts.profile(system, c1.id, { role: 'creator', id: creator.id }), e => e.status === 404);
    const prof = await platform.contacts.profile(system, c1.id, { role: 'owner' });
    // A sign-up names the person by email only, so it fills empty fields and never replaces a stored name.
    assert.equal(prof.first_name, 'Kim'); assert.equal((await lastAudit()).action, 'contact view');
    assert.equal(await platform.contacts.find(pool, system, 'KIM@example.com'), String(c1.id));
  });

  await t.test('contacts backfill: idempotent, latest registration wins, payments linked', async () => {
    await store.register(cleanRegistration({ first_name: 'Old', last_name: 'Name', email: 'back@example.test', phone: '0400111222', consent: true, utm: { utm_source: 'first' } }), {}, 'ip');
    await new Promise(r => setTimeout(r, 5));
    await store.register(cleanRegistration({ first_name: 'New', last_name: 'Name', email: 'back@example.test', phone: '0400111222', consent: true, utm: { utm_source: 'second' } }), {}, 'ip');
    await pool.query("INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts) VALUES('ch_plat',$1,10000,300,9700,'aud',now())", [p.email('back@example.test')]);
    await platform.contacts.backfill(system); await platform.contacts.backfill(system);
    const c = await row('SELECT * FROM contacts WHERE email_hmac=$1', [p.email('back@example.test')]);
    assert.equal(JSON.parse(p.decrypt(c.profile_enc, 'contacts.profile_enc')).first_name, 'New');
    assert.equal(c.attribution_source.utmSource, 'first'); assert.equal(c.last_attribution_source.utmSource, 'second');
    assert.equal(await count('SELECT count(*) AS n FROM registrations WHERE contact_id=$1', [c.id]), 2);
    assert.equal((await row("SELECT contact_id FROM payments WHERE stripe_charge_id='ch_plat'")).contact_id, c.id);
    assert.equal(await count("SELECT count(*) AS n FROM schema_migrations WHERE name='contacts-v1'"), 1);
  });

  await t.test('events: idempotent on dedupe key, rejects PII and fractional money, bus runs handlers once across two servers', async () => {
    const e1 = await transaction(pool, db => platform.events.emit(db, { type: 'registration.created', dedupeKey: 'reg:plat1', creatorId: creator.id, contactId, data: { registration_id: 1, amount: 4850 } }));
    const e2 = await transaction(pool, db => platform.events.emit(db, { type: 'registration.created', dedupeKey: 'reg:plat1', data: {} }));
    assert.ok(e1); assert.equal(e2, null);
    for (const data of [{ email: 'a@b.c' }, { nested: { first_name: 'x' } }, { join_url: 'https://z' }])
      await assert.rejects(transaction(pool, db => platform.events.emit(db, { type: 'link.clicked', dedupeKey: 'x:' + Math.random(), data })), /Personal data/);
    await assert.rejects(transaction(pool, db => platform.events.emit(db, { type: 'sale.created', dedupeKey: 'x:m', data: { amount: 48.5 } })), /integer cents/);
    await assert.rejects(transaction(pool, db => platform.events.emit(db, { type: 'made.up', dedupeKey: 'x:t' })), /Unknown event type/);
    for (let i = 0; i < 20; i++) await transaction(pool, db => platform.events.emit(db, { type: 'link.clicked', dedupeKey: `clk:${i}`, creatorId: creator.id, data: { n: i } }));
    const seen = [];
    let flaky = true;
    const off = platform.events.on('link.clicked', async e => { seen.push(e.dedupe_key); });
    // Real sign-ups also emit registration.created now, so the failing handler targets this event only.
    const off2 = platform.events.on('registration.created', async e => { if (flaky && e.dedupe_key === 'reg:plat1') { flaky = false; throw new Error('boom'); } });
    await Promise.all([platform.events.dispatch(system), platform.events.dispatch(system2)]);
    assert.equal(seen.length, 20); assert.equal(new Set(seen).size, 20);
    assert.equal((await row('SELECT bus_attempts,bus_done_at FROM events WHERE id=$1', [e1])).bus_attempts, 1);
    await platform.events.dispatch(system);
    assert.ok((await row('SELECT bus_done_at FROM events WHERE id=$1', [e1])).bus_done_at);
    off(); off2();
  });

  await t.test('outbox: render, duplicate key queues once, missing merge field fails the message', async () => {
    assert.throws(() => platform.outbox.checkTemplate('Hi {{nope}}'), e => e.status === 400 && /nope/.test(e.publicMessage));
    const msg = (key, extra = {}) => transaction(pool, db => platform.outbox.queue(db, system, { channel: 'email', audience: 'contact', contactId, to: 'kim@example.com',
      subject: 'Hello {{first_name}}', body: 'Hi {{first_name}}', values: { first_name: 'Kim' }, marketing: false, idempotencyKey: key, source: 'owner', ...extra }));
    const a = await msg('k1'), b = await msg('k1');
    assert.ok(a); assert.equal(b, null);
    const stored = await row('SELECT * FROM messages WHERE id=$1', [a]);
    assert.doesNotMatch(stored.payload_enc, /Kim|example/);
    assert.equal(JSON.parse(p.decrypt(stored.payload_enc, 'messages.payload_enc')).body, 'Hi Kim');
    const f = await msg('k2', { body: 'Watch {{replay_url}}' });
    assert.deepEqual(Object.values(await row('SELECT status,last_error FROM messages WHERE id=$1', [f])), ['failed', 'Merge field {{replay_url}} has no value']);
    await assert.rejects(msg('k3', { marketing: undefined }), e => e.status === 400);
    await pool.query("UPDATE messages SET status='cancelled' WHERE status='queued'");
  });

  await t.test('outbox drain: suppression never reaches adapter, SMS needs consent, quiet hours move marketing only, retry backoff then failed', async () => {
    const sends = [];
    const senders = { email: { send: async m => { sends.push(m); return { ref: 'r' + sends.length }; } }, sms: { send: async m => { sends.push(m); return { ref: 's' } } } };
    const q = (key, extra) => transaction(pool, db => platform.outbox.queue(db, system, { channel: 'email', audience: 'contact', contactId, to: 'kim@example.com',
      subject: 'S', body: 'B', marketing: false, idempotencyKey: key, source: 'workflow', ...extra }));
    // Opt out first: queued row becomes suppressed and a later one is never sent.
    const before = await q('d1');
    await platform.outbox.optOut(system, { channel: 'email', to: 'kim@example.com', reason: 'unsubscribed' });
    assert.equal((await row('SELECT status FROM messages WHERE id=$1', [before])).status, 'suppressed');
    const later = await q('d2');
    await platform.outbox.drain(system, senders);
    assert.equal(sends.length, 0); assert.equal((await row('SELECT status FROM messages WHERE id=$1', [later])).status, 'suppressed');
    // SMS to a contact without consent is refused; with consent it sends.
    const noConsent = (await transaction(pool, db => platform.contacts.upsert(db, system, { first_name: 'No', email: 'nosms@example.test', phone: '0400999888', consent: false }))).id;
    const s1 = await transaction(pool, db => platform.outbox.queue(db, system, { channel: 'sms', audience: 'contact', contactId: noConsent, to: '0400999888', body: 'Hi', marketing: false, idempotencyKey: 'sms1', source: 'workflow' }));
    const s2 = await transaction(pool, db => platform.outbox.queue(db, system, { channel: 'sms', audience: 'creator', creatorId: creator.id, to: '0400123456', body: 'Hi', marketing: false, idempotencyKey: 'sms2', source: 'notification' }));
    await platform.outbox.drain(system, senders);
    assert.equal((await row('SELECT last_error FROM messages WHERE id=$1', [s1])).last_error, 'No SMS consent');
    assert.equal((await row('SELECT last_error FROM messages WHERE id=$1', [s2])).last_error, 'Creator has not opted in to SMS');
    assert.equal(sends.length, 0);
    // Quiet hours 9pm to 8am in Brisbane (owner hours must leave 8am to 9pm open); marketing at 10pm moves to 8am, transactional sends.
    const other = (await transaction(pool, db => platform.contacts.upsert(db, system, { first_name: 'Ok', email: 'ok@example.test', consent: true }))).id;
    await platform.settings.save(pool, { quiet_start_hour: '21', quiet_end_hour: '8' });
    const at = new Date('2026-12-12T12:00:00Z'); // 22:00 in Brisbane (UTC+10, no DST)
    const until = platform.outbox.quietUntil(at, await platform.settings.get(pool));
    assert.equal(until.toISOString(), '2026-12-12T22:00:00.000Z');
    assert.equal(platform.outbox.quietUntil(new Date('2026-12-12T22:30:00Z'), await platform.settings.get(pool)), null);
    assert.equal(platform.outbox.quietUntil(at, { timezone: 'Australia/Brisbane', quiet_start_hour: '0' }), null, 'one blank hour means no window');
    const mk = await transaction(pool, db => platform.outbox.queue(db, system, { channel: 'email', audience: 'contact', contactId: other, to: 'ok@example.test', subject: 'S', body: 'News', marketing: true, idempotencyKey: 'mk1', source: 'workflow' }));
    const tx = await transaction(pool, db => platform.outbox.queue(db, system, { channel: 'email', audience: 'contact', contactId: other, to: 'ok@example.test', subject: 'S', body: 'Receipt', marketing: false, idempotencyKey: 'tx1', source: 'workflow' }));
    await platform.outbox.drain(system, senders, at);
    const mkRow = await row('SELECT status,send_after,attempts FROM messages WHERE id=$1', [mk]);
    assert.equal(mkRow.status, 'queued'); assert.equal(mkRow.send_after.toISOString(), until.toISOString()); assert.equal(mkRow.attempts, 0);
    assert.equal((await row('SELECT status FROM messages WHERE id=$1', [tx])).status, 'sent');
    assert.equal(sends.length, 1); assert.equal(sends[0].body, 'Receipt');
    // Outside the window the marketing email goes with an unsubscribe link that round trips.
    await queued(mk);
    await platform.outbox.drain(system, senders, new Date('2026-12-12T22:30:00Z'));
    assert.equal(sends.length, 2);
    const link = /Unsubscribe: http:\/\/localhost\/u\/(\S+)$/.exec(sends[1].body)?.[1];
    assert.deepEqual(platform.outbox.readUnsubscribe(env, link), { channel: 'email', toHmac: p.email('ok@example.test') });
    assert.equal(platform.outbox.readUnsubscribe(env, link.slice(0, -2) + 'xx'), null);
    await platform.settings.save(pool, { quiet_start_hour: '', quiet_end_hour: '' });
    // Retryable errors back off; the sixth failure marks failed and is audited.
    let calls = 0;
    const flaky = { email: { send: async () => { calls++; throw Object.assign(new Error('503 from provider kim@example.com'), { retryable: true }); } } };
    const rt = await transaction(pool, db => platform.outbox.queue(db, system, { channel: 'email', audience: 'owner', to: 'owner@example.test', subject: 'S', body: 'B', marketing: false, idempotencyKey: 'rt1', source: 'notification' }));
    await platform.outbox.drain(system, flaky);
    const r1 = await row("SELECT status,attempts,last_error,EXTRACT(EPOCH FROM send_after - now())::float AS wait FROM messages WHERE id=$1", [rt]);
    assert.equal(r1.status, 'queued'); assert.equal(r1.attempts, 1); assert.equal(r1.last_error, 'The request failed');
    assert.ok(r1.wait > 50 && r1.wait <= 60, String(r1.wait));
    for (let i = 2; i <= 6; i++) { await queued(rt); await platform.outbox.drain(system, flaky); }
    const r6 = await row('SELECT status,attempts FROM messages WHERE id=$1', [rt]);
    assert.deepEqual([r6.status, r6.attempts, calls], ['failed', 6, 6]);
    assert.equal((await lastAudit()).action, 'message failed');
    // Twilio STOP suppresses the number and the message.
    const stop = { sms: { send: async () => { throw Object.assign(new Error('21610'), { suppress: 'stop' }); } } };
    const st = await transaction(pool, db => platform.outbox.queue(db, system, { channel: 'sms', audience: 'contact', contactId, to: '0400654321', body: 'Hi', marketing: false, idempotencyKey: 'st1', source: 'workflow' }));
    await platform.outbox.drain(system, stop);
    assert.equal((await row('SELECT status FROM messages WHERE id=$1', [st])).status, 'suppressed');
    assert.equal(await count("SELECT count(*) AS n FROM suppressions WHERE channel='sms' AND reason='stop'"), 1);
  });

  await t.test('outbox: two servers draining at once never send one message twice; stuck sending rows are reaped', async () => {
    const ids = [];
    for (let i = 0; i < 40; i++) ids.push(await transaction(pool, db => platform.outbox.queue(db, system, { channel: 'email', audience: 'owner', to: `o${i}@example.test`,
      subject: 'S', body: 'B', marketing: false, idempotencyKey: `par${i}`, source: 'notification' })));
    const sent = [];
    const slow = { email: { send: async m => { await new Promise(r => setTimeout(r, 2)); sent.push(m.idempotencyKey); return { ref: 'x' }; } } };
    await Promise.all([platform.outbox.drain(system, slow), platform.outbox.drain(system2, slow), platform.outbox.drain(system, slow)]);
    assert.equal(sent.length, 40); assert.equal(new Set(sent).size, 40);
    await pool.query("UPDATE messages SET status='sending',locked_at=now() - interval '6 minutes' WHERE id=$1", [ids[0]]);
    await platform.outbox.drain(system, slow);
    assert.equal(sent.length, 41); assert.equal((await row('SELECT status FROM messages WHERE id=$1', [ids[0]])).status, 'sent');
  });

  await t.test('jobs: unique key, required runAt, claimed once across servers, retry then failed and audited', async () => {
    await assert.rejects(transaction(pool, db => platform.jobs.enqueue(db, { kind: 'zoom_report', key: 'j0' })), /runAt/);
    await assert.rejects(transaction(pool, db => platform.jobs.enqueue(db, { kind: 'zoom_report', key: 'j0', runAt: new Date(), data: { email: 'x' } })), /Personal data/);
    const past = new Date(Date.now() - 1000);
    for (let i = 0; i < 30; i++) await transaction(pool, db => platform.jobs.enqueue(db, { kind: 'zoom_report', key: `zrep:${i}`, runAt: past, data: { workshop_id: i } }));
    assert.equal(await transaction(pool, db => platform.jobs.enqueue(db, { kind: 'zoom_report', key: 'zrep:0', runAt: past })), null);
    await transaction(pool, db => platform.jobs.enqueue(db, { kind: 'zoom_cancel_registrant', key: 'future', runAt: new Date(Date.now() + 3600000) }));
    const ran = [];
    const handlers = { zoom_report: async j => { await new Promise(r => setTimeout(r, 2)); ran.push(j.key); }, zoom_cancel_registrant: async j => ran.push(j.key) };
    await Promise.all([platform.jobs.run(system, handlers), platform.jobs.run(system2, handlers)]);
    assert.equal(ran.length, 30); assert.equal(new Set(ran).size, 30);
    await transaction(pool, db => platform.jobs.enqueue(db, { kind: 'zoom_register', key: 'zr:1', runAt: past, data: { registrant_id: 1 } }));
    const bad = { zoom_register: async () => { throw Object.assign(new Error('x'), { retryable: true, safe: 'Zoom 429' }); } };
    for (let i = 0; i < 6; i++) { await pool.query("UPDATE jobs SET run_at=now() - interval '1 second' WHERE key='zr:1'"); await platform.jobs.run(system, bad); }
    const j = await row("SELECT status,attempts,last_error FROM jobs WHERE key='zr:1'");
    assert.deepEqual([j.status, j.attempts, j.last_error], ['failed', 6, 'Zoom 429']);
    assert.equal((await lastAudit()).action, 'job failed');
  });

  await t.test('forget: profile wiped, queued messages cancelled, audited; pass runs every part', async () => {
    const id = await transaction(pool, db => platform.outbox.queue(db, system, { channel: 'email', audience: 'contact', contactId, to: 'kim@example.com', subject: 'S', body: 'B', marketing: false, idempotencyKey: 'fg1', source: 'owner', sendAfter: new Date(Date.now() + 3600000) }));
    await platform.contacts.forget(system, contactId);
    const c = await row('SELECT * FROM contacts WHERE id=$1', [contactId]);
    assert.equal(p.decrypt(c.profile_enc, 'contacts.profile_enc'), '{}'); assert.equal(c.phone_hmac, null); assert.equal(c.attribution_source, null);
    assert.equal((await row('SELECT status FROM messages WHERE id=$1', [id])).status, 'cancelled');
    assert.equal((await lastAudit()).action, 'contact forgotten');
    const r = await platform.pass(system, {});
    assert.ok(r.jobs && r.messages && r.events);
  });
});
