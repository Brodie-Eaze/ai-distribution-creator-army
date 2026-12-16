// Workflow engine (spec Packet 4). Standalone: own Postgres schema, same setup as platform.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate, transaction } = require('../backend/lib/db');
const { privacy, verifyStripe } = require('../backend/lib/security');
const { Store } = require('../backend/lib/store');
const { cleanApplication } = require('../backend/lib/input');
const platform = require('../backend/lib/platform');
const wf = require('../backend/lib/workflows');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;
const MIN = 60e3, HOUR = 3600e3, DAY = 864e5;

// ---------- Pure parts ----------
const step = (id, type, config = {}, extra = {}) => ({ id, type, config, ...extra });
// Chains steps in order unless a step already says where it goes.
function def(trigger, steps, settings = { reenter: false }, filters = {}) {
  const S = {};
  steps.forEach((s, i) => { S[s.id] = { ...s }; if (!('next' in s) && steps[i + 1] && !['end', 'if_else', 'split'].includes(s.type)) S[s.id].next = steps[i + 1].id; });
  return { trigger: { type: trigger, filters }, settings, start: steps[0]?.id || null, steps: S };
}
const msgs = (errors, step = null) => errors.filter(e => e.step === step).map(e => e.msg);

test('validate: every publish rule fails and passes', () => {
  const ctx = { templates: { 1: { channel: 'email', text: 'Hi {{first_name}}' }, 2: { channel: 'sms', text: 'Hi' }, 3: { channel: 'email', text: 'Join {{join_url}}' } },
    endpoints: { 5: 'active', 6: 'paused' }, timezone: 'Australia/Brisbane', confirm: true };
  const ok = def('registered', [step('a', 'add_tag', { tag: 'lead' })]);
  assert.deepEqual(wf.validate(ok, ctx), []);
  // 1. trigger, start, required config, re-entry choice
  assert.deepEqual(msgs(wf.validate({ ...ok, trigger: { type: 'nope' } }, ctx)), ['Choose a trigger']);
  assert.deepEqual(msgs(wf.validate({ ...ok, start: null }, ctx)), ['Add a first step']);
  assert.ok(msgs(wf.validate({ ...ok, settings: {} }, ctx)).includes('Choose whether someone can enter this workflow again'));
  assert.ok(msgs(wf.validate(def('registered', [step('a', 'add_tag', { tag: 'Bad Tag!' })]), ctx), 'a').length);
  // 2. pointers, reachability, loops
  assert.ok(msgs(wf.validate(def('registered', [step('a', 'add_tag', { tag: 'x' }, { next: 'ghost' })]), ctx), 'a').includes('Points at a step that does not exist'));
  const orphan = def('registered', [step('a', 'add_tag', { tag: 'x' }, { next: null }), step('b', 'add_tag', { tag: 'y' })]);
  assert.ok(msgs(wf.validate(orphan, ctx), 'b').includes('Nothing leads to this step'));
  const loop = def('registered', [step('a', 'add_tag', { tag: 'x' }, { next: 'b' }), step('b', 'add_tag', { tag: 'y' }, { next: 'a' })]);
  assert.ok(msgs(wf.validate(loop, ctx)).includes('Steps cannot loop back'));
  // 3. contact steps on triggers with no contact; allowed (skip at run time) on sale_made
  assert.ok(msgs(wf.validate(def('creator_approved', [step('a', 'add_tag', { tag: 'x' })]), ctx), 'a').includes('This trigger has no contact to act on'));
  assert.deepEqual(wf.validate(def('sale_made', [step('a', 'add_tag', { tag: 'x' })]), ctx), []);
  // 3a. split
  const split = paths => def('registered', [{ id: 's', type: 'split', config: {}, paths }, step('x', 'end')]);
  assert.ok(msgs(wf.validate(split([{ pct: 60, next: 'x' }, { pct: 30, next: 'x' }]), ctx), 's').includes('Split must add up to 100'));
  assert.ok(msgs(wf.validate(split([{ pct: 100, next: 'x' }]), ctx), 's').includes('A split needs 2 to 10 paths'));
  assert.deepEqual(wf.validate(split([{ pct: 60, next: 'x' }, { pct: 40, next: 'x' }]), ctx), []);
  // 4. template channel and join links only with a workshop trigger
  assert.ok(msgs(wf.validate(def('registered', [step('a', 'send_sms', { template_id: 1 })]), ctx), 'a').includes('Choose an SMS template'));
  assert.deepEqual(wf.validate(def('registered', [step('a', 'send_email', { template_id: 3 })]), ctx), []);
  assert.ok(msgs(wf.validate(def('sale_made', [step('a', 'send_email', { template_id: 3 })]), ctx), 'a').includes('Join and replay links only work when the trigger has a workshop'));
  // 5. webhook endpoint active
  assert.ok(msgs(wf.validate(def('sale_made', [step('a', 'webhook', { endpoint_id: 6, fields: ['amount'] })]), ctx), 'a').includes('Choose an active webhook endpoint'));
  assert.deepEqual(wf.validate(def('sale_made', [step('a', 'webhook', { endpoint_id: 5, fields: ['amount'] })]), ctx), []);
  // 6. notify_creator topic and channels
  assert.ok(msgs(wf.validate(def('sale_made', [step('a', 'notify_creator', { topic: 'x', channels: [] })]), ctx), 'a').length === 2);
  assert.deepEqual(wf.validate(def('sale_made', [step('a', 'notify_creator', { topic: 'sale', channels: ['in_app'] })]), ctx), []);
  // 7. waits inside limits, if_past chosen
  const wait = c => def('registered', [step('w', 'wait', c), step('a', 'add_tag', { tag: 'x' })]);
  assert.ok(msgs(wf.validate(wait({ kind: 'duration', amount: 3651, unit: 'days' }), ctx), 'w').length);
  assert.deepEqual(wf.validate(wait({ kind: 'duration', amount: 3650, unit: 'days' }), ctx), []);
  assert.ok(msgs(wf.validate(wait({ kind: 'until_workshop', offset_minutes: -60 }), ctx), 'w').includes('Choose what happens when the time has passed'));
  assert.deepEqual(wf.validate(wait({ kind: 'until_workshop', offset_minutes: -60, if_past: 'end' }), ctx), []);
  assert.ok(msgs(wf.validate(def('sale_made', [step('w', 'wait', { kind: 'until_workshop', offset_minutes: 0, if_past: 'end' })]), ctx), 'w').includes('This trigger has no workshop'));
  assert.ok(msgs(wf.validate(wait({ kind: 'until_date', at: '2027-01-01T09:00', if_past: 'continue' }), { ...ctx, timezone: undefined })).includes('Set the timezone in settings first'));
  assert.ok(msgs(wf.validate(def('registered', [step('w', 'wait_event', { event_type: 'sale.created' })]), ctx), 'w').length);
  // 8. confirm for workflows that message contacts
  assert.ok(msgs(wf.validate(def('registered', [step('a', 'send_email', { template_id: 1 })]), { ...ctx, confirm: false })).includes('This workflow sends messages to people. Tick confirm to publish.'));
  // malformed ids and __proto__
  assert.equal(wf.cleanDef(JSON.parse('{"trigger":{"type":"registered"},"start":"__proto__","steps":{"__proto__":{"id":"__proto__","type":"end"}}}')), null);
  assert.equal(wf.cleanDef({ trigger: { type: 'registered' }, start: 'a', steps: { 'a b': { id: 'a b', type: 'end' } } }), null);
  assert.equal(wf.cleanDef({ trigger: { type: 'registered' }, start: 'a', steps: { a: { id: 'a', type: 'end', next: 'constructor' } } }), null);
  assert.deepEqual(msgs(wf.validate('nonsense')), ['The workflow could not be read']);
});

test('rule, matches, split (AMALA cases)', () => {
  const f = { 'contact.tags': ['vip', 'lead'], 'contact.registrations': 2, 'contact.sms_consent': true, 'event.utm_source': 'Instagram', 'contact.last_source': '' };
  assert.equal(wf.rule({ field: 'contact.tags', op: 'is', value: 'VIP' }, f), true);
  assert.equal(wf.rule({ field: 'contact.tags', op: 'is_not', value: 'vip' }, f), false);
  assert.equal(wf.rule({ field: 'contact.registrations', op: 'more_than', value: 1 }, f), true);
  assert.equal(wf.rule({ field: 'contact.registrations', op: 'less_than', value: 2 }, f), false);
  assert.equal(wf.rule({ field: 'contact.sms_consent', op: 'is', value: 'true' }, f), true);
  assert.equal(wf.rule({ field: 'event.utm_source', op: 'contains', value: 'gram' }, f), true);
  assert.equal(wf.rule({ field: 'contact.last_source', op: 'has_value' }, f), false);
  assert.equal(wf.rule({ field: 'contact.last_source', op: 'is_empty' }, f), true);
  assert.equal(wf.rule({ field: 'contact.tags', op: 'nope' }, f), false);
  assert.equal(wf.matches({ match: 'any', rules: [{ field: 'contact.tags', op: 'is', value: 'x' }, { field: 'contact.registrations', op: 'is', value: '2' }] }, f), true);
  assert.equal(wf.matches({ match: 'all', rules: [{ field: 'contact.tags', op: 'is', value: 'x' }, { field: 'contact.registrations', op: 'is', value: '2' }] }, f), false);
  assert.equal(wf.matches({ rules: [] }, f), false);
  const s = { paths: [{ label: 'A', pct: 30 }, { label: 'B', pct: 70 }] };
  assert.equal(wf.pickPath(s, '12345').label, wf.pickPath(s, '12345').label);
  const counts = { A: 0, B: 0 };
  for (let i = 1; i <= 10000; i++) counts[wf.pickPath(s, String(i)).label]++;
  assert.ok(Math.abs(counts.A - 3000) < 300, `A got ${counts.A}`);
});

test('webhook address guard', async () => {
  for (const a of ['10.1.2.3', '127.0.0.1', '169.254.169.254', '172.16.5.5', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:192.168.1.1'])
    assert.equal(wf.blocked(a), true, a);
  for (const a of ['8.8.8.8', '2606:4700::1111']) assert.equal(wf.blocked(a), false, a);
  await assert.rejects(wf.httpsPost('https://127.0.0.1/hook', '{}', {}), e => e.safe === 'That address is not allowed');
  await assert.rejects(wf.httpsPost('http://example.com/hook', '{}', {}), e => e.safe === 'Only https is allowed');
});

// ---------- GHL parity (pure) ----------
test('GHL parity: trigger, action, operator and settings keys read as ours', () => {
  const d = wf.cleanDef({ trigger: { type: 'appointment', filters: { status: 'noshow' } }, settings: { allowReEntry: true, stopOnResponse: true, window: { start: '09:30', end: '17:15', days: [1, 2] } },
    start: 'a', steps: { a: step('a', 'add_contact_tag', { tag: 'x' }, { next: 'b' }), b: step('b', 'wait', { kind: 'event', event_type: 'sale.created', timeout_amount: 1, timeout_unit: 'days' }, { next: 'c' }),
      c: step('c', 'internal_notification', { text: 'Hi' }) } });
  assert.equal(d.trigger.type, 'no_show');
  assert.deepEqual(d.trigger.filters, {});
  assert.equal(d.settings.reenter, true); assert.equal(d.settings.stop_on_response, true);
  assert.deepEqual(d.settings.send_window, { start_hour: 9, start_minute: 30, end_hour: 17, end_minute: 15, weekdays: [1, 2] });
  assert.equal(d.steps.a.type, 'add_tag'); assert.equal(d.steps.b.type, 'wait_event'); assert.equal(d.steps.b.config.kind, undefined); assert.equal(d.steps.c.type, 'notify_owner');
  for (const [g, ours] of [['trigger_link', 'link_clicked'], ['form_submission', 'registered'], ['payment_received', 'sale_made'], ['order_submission', 'sale_made'], ['affiliate_created', 'creator_approved']])
    assert.equal(wf.cleanDef({ trigger: { type: g }, steps: {} }).trigger.type, ours, g);
  assert.equal(wf.cleanDef({ trigger: { type: 'appointment', filters: { status: 'showed' } }, steps: {} }).trigger.type, 'attended');
  // operators
  const f = { 'contact.tags': ['a', 'b'], 'contact.last_outcome': 'noshow', 'sale.amount': 500 };
  const r = (field, op, value) => wf.rule({ field, op, value }, f);
  assert.ok(r('sale.amount', '>=', 500) && r('sale.amount', '<=', 500) && r('sale.amount', '>', 499) && !r('sale.amount', '<', 500));
  assert.ok(r('sale.amount', '==', '500') && r('sale.amount', '!=', '1'));
  assert.ok(r('contact.tags', 'notContain', 'z') && !r('contact.tags', 'notContain', 'a'));
  assert.ok(r('contact.tags', 'is-any-of', ['z', 'b']) && r('contact.tags', 'is-none-of', ['z', 'y']) && !r('contact.tags', 'is-none-of', ['a']));
  assert.ok(r('contact.last_outcome', 'is', 'noshow') && r('contact.last_outcome', 'is', 'no_show'), 'GHL showed/noshow, old names still match');
  assert.ok(wf.rule({ field: 'contact.email_domain', op: 'has_no_value' }, {}));
  // segments: OR of groups
  assert.ok(wf.matches({ segments: [{ match: 'all', rules: [{ field: 'sale.amount', op: '>', value: 900 }] }, { match: 'all', rules: [{ field: 'contact.tags', op: 'is', value: 'a' }] }] }, f));
  assert.ok(!wf.matches({ segments: [{ match: 'all', rules: [{ field: 'sale.amount', op: '>', value: 900 }] }] }, f));
});

test('GHL parity: split bucket is a keyed hash, stable per run and spread', () => {
  assert.equal(wf.bucket('123'), wf.bucket('123'));
  const expected = require('node:crypto').createHmac('sha256', 'ca-workflow-split').update('123').digest().readUInt32BE(0) % 100;
  assert.equal(wf.bucket('123'), expected);
  const runs = Array.from({ length: 2000 }, (_, i) => wf.bucket(String(i + 1)));
  const low = runs.filter(b => b < 50).length;
  assert.ok(low > 900 && low < 1100, String(low));
  // neighbouring ids do not walk the buckets in order (the old multiplicative hash did)
  assert.ok(runs.slice(0, 20).some((b, i) => i && Math.abs(b - runs[i - 1]) > 10));
});

test('GHL parity: validate covers goal, update value, inline body, branch label, wait cap and window', () => {
  const ctx = { templates: {}, endpoints: {}, confirm: true };
  const v = steps => wf.validate(def('registered', steps), ctx);
  assert.deepEqual(msgs(v([step('g', 'workflow_goal', { event_types: ['sale.created'], fallback: 'wait' })]), 'g'), []);
  assert.ok(msgs(v([step('g', 'workflow_goal', { event_types: ['nope'], fallback: 'later' })]), 'g').length === 2);
  assert.deepEqual(msgs(v([step('u', 'update_custom_value', { custom_value_id: '4', value: 'Hello' })]), 'u'), []);
  assert.ok(msgs(v([step('u', 'update_custom_value', { custom_value_id: 'x', value: 5 })]), 'u').length === 2);
  assert.deepEqual(msgs(v([step('m', 'send_email', { subject: 'Hi', body: 'Hi {{first_name}}' })]), 'm'), []);
  assert.deepEqual(msgs(v([step('m', 'send_email', { body: 'Hi' })]), 'm'), ['Enter a subject and a message']);
  assert.deepEqual(msgs(v([step('m', 'send_sms', { body: 'Hi {{nonsense_tag}}' })]), 'm'), ['A merge field in the message is not known']);
  assert.deepEqual(msgs(v([step('o', 'notify_owner', { text: 'Sale {{bogus}}' })]), 'o'), ['A merge field in the alert text is not known']);
  const branch = label => [{ id: 'i', type: 'if_else', config: {}, branches: [{ label, when: { match: 'all', rules: [{ field: 'event.amount', op: '>=', value: 1 }] }, next: 'e' }], elseNext: 'e' }, step('e', 'end')];
  assert.deepEqual(msgs(v(branch('Big')), 'i'), []);
  assert.deepEqual(msgs(v(branch('x'.repeat(51))), 'i'), ['Branch names are 1 to 50 characters']);
  assert.ok(msgs(v([step('w', 'wait', { kind: 'duration', amount: 3651, unit: 'minutes' })]), 'w').length, 'GHL caps the number at 3650');
  assert.deepEqual(msgs(v([step('w', 'wait', { kind: 'duration', amount: 3650, unit: 'minutes' })]), 'w'), []);
  const past = wf.cleanDef(def('registered', [step('w', 'wait', { kind: 'until_workshop', timing: { when: 'before', amount: 2, unit: 'hours' }, if_past: 'next' }), step('e', 'end')]));
  assert.equal(past.steps.w.config.offset_minutes, -120); assert.equal(past.steps.w.config.if_past, 'continue');
  assert.deepEqual(msgs(wf.validate(def('registered', [step('w', 'wait', { kind: 'until_workshop', offset_minutes: 0, if_past: 'specific_step', target_step: 'e' }), step('x', 'add_tag', { tag: 't' }), step('e', 'end')]), ctx), 'w'), []);
  assert.deepEqual(msgs(wf.validate({ ...def('registered', [step('e', 'end')]), settings: { reenter: false, send_window: { start_hour: 9, start_minute: 30, end_hour: 9, end_minute: 45, weekdays: [1] } } }, { ...ctx, timezone: 'Australia/Brisbane' }), null), []);
});

// ---------- Against Postgres ----------
test('workflow engine', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-wf-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  pool2 = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool); await migrate(pool);
  await pool.query("INSERT INTO platform_settings(key,value) VALUES('payout_minimum_cents','0') ON CONFLICT (key) DO UPDATE SET value='0'"); // these money tests use amounts under the A$50 default minimum
  const env = { DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), PUBLIC_URL: 'http://localhost' };
  const p = privacy(env), system = { pool, privacy: p, env, log: () => {} }, system2 = { ...system, pool: pool2 };
  const store = new Store(pool, p);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const count = async (sql, v) => Number((await row(sql, v)).n);
  const creator = (await store.approve((await store.apply(cleanApplication({ first_name: 'Wren', last_name: 'Creator', email: 'wf-creator@example.test',
    phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: 'https://instagram.com/wfwren', audience: '1k to 10k' }] }), 'ip')).id)).creator;
  let n = 0;
  const contact = (opts = {}) => transaction(pool, db => platform.contacts.upsert(db, system, { first_name: 'Ana', last_name: 'Person', email: `person${++n}@example.test`,
    phone: `04001${String(n).padStart(5, '0')}`, consent: true, ...opts })).then(c => c.id);
  const emit = (type, { contactId = null, creatorId = null, data = {} } = {}) => transaction(pool, db => platform.events.emit(db,
    { type, dedupeKey: crypto.randomBytes(8).toString('hex'), contactId, creatorId, data }));
  const template = async (channel, body, subject = channel === 'email' ? 'Hello' : null) =>
    Number((await row('INSERT INTO message_templates(name,channel,subject,body) VALUES($1,$2,$3,$4) RETURNING id', ['t', channel, subject, body])).id);
  // Only the workflow under test is live: everything earlier is archived and its runs end.
  const live = async (d, name = 'Test', keep = []) => {
    await pool.query("UPDATE workflows SET status='archived' WHERE status<>'archived' AND NOT(id=ANY($1))", [keep]);
    await pool.query("UPDATE workflow_runs SET status='stopped' WHERE status IN ('waiting','running')");
    await pool.query('UPDATE events SET workflows_done_at=now() WHERE workflows_done_at IS NULL');
    const id = await wf.create(pool, { name });
    const saved = await wf.saveDraft(pool, id, { def: d });
    const r = await wf.publish(pool, id, { confirm: 'on' });
    assert.deepEqual(r.errors, [], JSON.stringify(saved.errors));
    return id;
  };
  const runOf = (wid, contactId) => row('SELECT * FROM workflow_runs WHERE workflow_id=$1 AND contact_id=$2 ORDER BY id DESC LIMIT 1', [wid, contactId]);
  const tags = async c => (await pool.query('SELECT tag FROM contact_tags WHERE contact_id=$1 ORDER BY tag', [c])).rows.map(r => r.tag);
  const outcomes = async runId => (await pool.query('SELECT outcome FROM workflow_log WHERE run_id=$1 ORDER BY id', [runId])).rows.map(r => r.outcome);
  const at = ms => new Date(Date.now() + ms);
  const drive = async (fx, until, stepMs = 10 * MIN, max = 40) => { let now = Date.now(); for (let i = 0; i < max; i++) { now += stepMs; await wf.pass(system, { fx, now: new Date(now) }); if (await until()) return; } };

  await t.test('seeds are drafts, rewritten until the owner saves', async () => {
    await wf.seedSystem(pool); await wf.seedSystem(pool);
    const seeded = (await pool.query("SELECT sys,status,version FROM workflows WHERE sys IS NOT NULL ORDER BY sys")).rows;
    assert.deepEqual(seeded.map(s => s.sys), wf.SEEDS.map(s => s.sys).sort());
    assert.ok(seeded.every(s => s.status === 'draft' && s.version === 0));
    assert.equal(await count('SELECT count(*) AS n FROM workflow_versions'), 0);
    for (const s of wf.SEEDS) assert.deepEqual(wf.validate(s.def, { confirm: true }), [], `${s.name} can be published as it stands`);
    const w = await row("SELECT * FROM workflows WHERE sys='welcome_creator'");
    await pool.query("UPDATE workflows SET draft=jsonb_set(draft,'{start}','\"x\"') WHERE id=$1", [w.id]);
    await wf.seedSystem(pool);
    assert.equal((await row('SELECT draft FROM workflows WHERE id=$1', [w.id])).draft.start, 'welcome', 'untouched seed is rewritten');
    const d = (await row('SELECT draft FROM workflows WHERE id=$1', [w.id])).draft;
    d.settings.reenter = false;
    await wf.saveDraft(pool, w.id, { def: d });
    await wf.seedSystem(pool);
    const after = await row('SELECT draft,sys_taken_over FROM workflows WHERE id=$1', [w.id]);
    assert.equal(after.sys_taken_over, true); assert.equal(after.draft.settings.reenter, false);
    assert.ok(await count("SELECT count(*) AS n FROM admin_audit WHERE action='workflow seeded'") === wf.SEEDS.length);
  });

  await t.test('enrolment: idempotent under parallel passes, re-entry off holds, history never enrols', async () => {
    const c0 = await contact();
    const old = await emit('registration.created', { contactId: c0 });
    const wid = await live(def('registered', [step('w', 'wait', { kind: 'duration', amount: 1, unit: 'days' }), step('a', 'add_tag', { tag: 'x' })]));
    await pool.query('UPDATE events SET workflows_done_at=NULL WHERE id=$1', [old]); // published after this event happened
    const c1 = await contact(), c2 = await contact();
    const e1 = await emit('registration.created', { contactId: c1 });
    await emit('registration.created', { contactId: c2 }); await emit('registration.created', { contactId: c2 });
    await Promise.all([wf.pass(system), wf.pass(system2), wf.pass(system), wf.pass(system2)]);
    assert.equal(await count('SELECT count(*) AS n FROM workflow_runs WHERE event_id=$1', [old]), 0);
    assert.equal(await count('SELECT count(*) AS n FROM workflow_runs WHERE event_id=$1', [e1]), 1);
    assert.equal(await count('SELECT count(*) AS n FROM workflow_runs WHERE workflow_id=$1 AND contact_id=$2', [wid, c2]), 1);
    assert.equal(await count('SELECT count(*) AS n FROM events WHERE workflows_done_at IS NULL'), 0);
    // a second pass over the same events changes nothing
    await pool.query('UPDATE events SET workflows_done_at=NULL WHERE id=$1', [e1]);
    await wf.pass(system);
    assert.equal(await count('SELECT count(*) AS n FROM workflow_runs WHERE event_id=$1', [e1]), 1);
    // filters: a key the trigger does not list never matches
    const wid2 = await live(def('registered', [step('a', 'add_tag', { tag: 'filtered' })], { reenter: true }, { utm_source: 'instagram', nonsense: '1' }));
    const c3 = await contact();
    await emit('registration.created', { contactId: c3, data: { utm_source: 'Instagram' } });
    await wf.pass(system);
    assert.equal(await count('SELECT count(*) AS n FROM workflow_runs WHERE workflow_id=$1', [wid2]), 0);
  });

  await t.test('crash between action and pointer repeats nothing: one message, one delivery, one tag', async () => {
    const tpl = await template('email', 'Hi {{first_name}}');
    const ep = await wf.endpoints.create(system, { name: 'Ops', url: 'https://hooks.example.test/in' });
    const wid = await live(def('registered', [step('t', 'add_tag', { tag: 'lead' }), step('h', 'webhook', { endpoint_id: ep.id, fields: ['registration_id'] }),
      step('m', 'send_email', { template_id: tpl })]));
    const c = await contact();
    await emit('registration.created', { contactId: c, data: { registration_id: 77 } });
    const crashed = new Set();
    const fx = { afterAction: s => { if (!crashed.has(s.id)) { crashed.add(s.id); throw new Error('process died'); } } };
    await drive(fx, async () => (await runOf(wid, c))?.status === 'done');
    const run = await runOf(wid, c);
    assert.equal(run.status, 'done');
    assert.deepEqual([...crashed].sort(), ['h', 'm', 't']);
    assert.equal(await count("SELECT count(*) AS n FROM messages WHERE idempotency_key=$1", [`wf:${run.id}:m`]), 1);
    assert.equal(await count('SELECT count(*) AS n FROM messages WHERE contact_id=$1', [c]), 1);
    assert.equal(await count('SELECT count(*) AS n FROM webhook_deliveries WHERE run_id=$1', [run.id]), 1);
    assert.deepEqual(await tags(c), ['lead']);
    const m = await row('SELECT * FROM messages WHERE contact_id=$1', [c]);
    assert.equal(m.marketing, true); assert.equal(m.source, 'workflow');
    assert.equal(JSON.parse(p.decrypt(m.payload_enc, 'messages.payload_enc')).body, 'Hi Ana');
  });

  await t.test('retry then fail: backs off, the last failure logs failed, the path carries on, the run ends failed', async () => {
    const wid = await live(def('registered', [step('z', 'add_to_workshop', { workshop: 'next_open' }), step('a', 'add_tag', { tag: 'after' })]));
    const c = await contact();
    await emit('registration.created', { contactId: c });
    let calls = 0;
    const fx = { addToWorkshop: async () => { calls++; throw Object.assign(new Error('429'), { retryable: true, safe: 'Zoom asked us to slow down' }); } };
    await wf.pass(system, { fx });
    const first = await runOf(wid, c);
    assert.equal(first.status, 'waiting'); assert.equal(first.attempts, 1);
    assert.ok(Math.abs(new Date(first.wake_at) - Date.now() - platform.BACKOFF_MINUTES[0] * MIN) < 30e3);
    await drive(fx, async () => ['done', 'failed'].includes((await runOf(wid, c)).status), 300 * MIN);
    const run = await runOf(wid, c);
    assert.equal(run.status, 'failed'); assert.match(run.why, /Add to workshop, Zoom asked us to slow down/);
    assert.equal(calls, platform.MAX_ATTEMPTS);
    const o = await outcomes(run.id);
    assert.equal(o.filter(x => x === 'retry').length, platform.MAX_ATTEMPTS - 1);
    assert.equal(o.filter(x => x === 'failed').length, 1);
    assert.deepEqual(await tags(c), ['after']);
    assert.ok(await row("SELECT 1 AS x FROM admin_audit WHERE action='workflow step failed' AND target=$1", [`run:${run.id}`]));
    // a safe error that is not retryable fails at once
    const wid2 = await live(def('registered', [step('z', 'add_to_workshop', { workshop: 'next_open' })]));
    const c2 = await contact();
    await emit('registration.created', { contactId: c2 });
    await wf.pass(system); // no fx.addToWorkshop: workshops are not set up
    const r2 = await runOf(wid2, c2);
    assert.equal(r2.status, 'failed'); assert.deepEqual(await outcomes(r2.id), ['entered', 'failed', 'finished']);
  });

  await t.test('waits: duration, until workshop before and after, if past both ways, wait for event and its time out, goal', async () => {
    // duration
    let wid = await live(def('registered', [step('w', 'wait', { kind: 'duration', amount: 2, unit: 'hours' }), step('a', 'add_tag', { tag: 'waited' })]));
    let c = await contact();
    await emit('registration.created', { contactId: c });
    await wf.pass(system);
    let r = await runOf(wid, c);
    assert.equal(r.status, 'waiting'); assert.ok(Math.abs(new Date(r.wake_at) - Date.now() - 2 * HOUR) < 30e3);
    await wf.pass(system, { now: at(HOUR) });
    assert.deepEqual(await tags(c), []);
    await wf.pass(system, { now: at(3 * HOUR) });
    assert.deepEqual(await tags(c), ['waited']); assert.equal((await runOf(wid, c)).status, 'done');
    // until workshop: 60 minutes before a start tomorrow
    const start = at(DAY), fx = { workshop: async (db, { workshopId }) => ({ title: 'Live', starts_at: workshopId === 1 ? start : at(-HOUR) }) };
    const untilDef = ifPast => def('registered', [step('w', 'wait', { kind: 'until_workshop', offset_minutes: -60, if_past: ifPast }), step('a', 'add_tag', { tag: 'reminded' })]);
    wid = await live(untilDef('end'));
    c = await contact();
    await emit('registration.created', { contactId: c, data: { workshop_id: 1 } });
    await wf.pass(system, { fx });
    r = await runOf(wid, c);
    assert.equal(new Date(r.wake_at).getTime(), start.getTime() - HOUR);
    await wf.pass(system, { fx, now: at(DAY) });
    assert.deepEqual(await tags(c), ['reminded']);
    // the workshop started an hour ago, so 60 minutes before it has passed
    const past = await contact();
    await emit('registration.created', { contactId: past, data: { workshop_id: 2 } });
    await wf.pass(system, { fx });
    r = await runOf(wid, past);
    assert.equal(r.status, 'done'); assert.equal(r.why, 'wait_step_window_in_past', 'GHL removedReason'); assert.deepEqual(await tags(past), []);
    wid = await live(untilDef('continue'));
    c = await contact();
    await emit('registration.created', { contactId: c, data: { workshop_id: 2 } });
    await wf.pass(system, { fx });
    assert.deepEqual(await tags(c), ['reminded']);
    // after start with a positive offset still ahead
    wid = await live(def('registered', [step('w', 'wait', { kind: 'until_workshop', offset_minutes: 120, if_past: 'end' }), step('a', 'add_tag', { tag: 'followed' })]));
    c = await contact();
    await emit('registration.created', { contactId: c, data: { workshop_id: 2 } });
    await wf.pass(system, { fx });
    r = await runOf(wid, c);
    assert.equal(r.status, 'waiting'); assert.ok(Math.abs(new Date(r.wake_at) - Date.now() - HOUR) < 30e3);
    // wait for an event: wake, and time out
    wid = await live(def('registered', [{ id: 'w', type: 'wait_event', config: { event_type: 'attendance.recorded', timeout_amount: 1, timeout_unit: 'days' }, next: 'came', timeoutNext: 'gone' },
      step('came', 'add_tag', { tag: 'came' }, { next: null }), step('gone', 'add_tag', { tag: 'gone' })]));
    const a = await contact(), b = await contact();
    await emit('registration.created', { contactId: a }); await emit('registration.created', { contactId: b });
    await wf.pass(system);
    await emit('attendance.recorded', { contactId: a });
    await wf.pass(system);
    assert.deepEqual(await tags(a), ['came']); assert.deepEqual(await tags(b), []);
    await wf.pass(system, { now: at(2 * DAY) });
    assert.deepEqual(await tags(b), ['gone']);
    assert.ok((await outcomes((await runOf(wid, a)).id)).includes('woke'));
    // goal: a sale stops the run
    wid = await live(def('no_show', [step('w', 'wait', { kind: 'duration', amount: 1, unit: 'days' }), step('a', 'add_tag', { tag: 'chased' })], { reenter: false, goal: { event_type: 'sale.created' } }));
    c = await contact();
    await emit('attendance.no_show', { contactId: c });
    await wf.pass(system);
    await emit('sale.created', { contactId: c, creatorId: creator.id, data: { amount: 1000, currency: 'aud' } });
    await wf.pass(system);
    r = await runOf(wid, c);
    assert.equal(r.status, 'done'); assert.equal(r.why, 'goal_action', 'GHL removedReason');
    await wf.pass(system, { now: at(2 * DAY) });
    assert.deepEqual(await tags(c), []);
  });

  await t.test('pinning: a new version leaves running runs on theirs', async () => {
    const d = tag => def('registered', [step('w', 'wait', { kind: 'duration', amount: 1, unit: 'days' }), step('a', 'add_tag', { tag })]);
    const wid = await live(d('v1'));
    const c1 = await contact();
    await emit('registration.created', { contactId: c1 });
    await wf.pass(system);
    await wf.saveDraft(pool, wid, { def: d('v2') });
    assert.equal((await wf.publish(pool, wid, { confirm: 'on' })).version, 2);
    const c2 = await contact();
    await emit('registration.created', { contactId: c2 });
    await wf.pass(system, { now: at(2 * DAY) });
    await wf.pass(system, { now: at(4 * DAY) });
    assert.deepEqual(await tags(c1), ['v1']); assert.deepEqual(await tags(c2), ['v2']);
    assert.deepEqual((await wf.versions(pool, wid)).map(v => v.version), [2, 1]);
    await wf.copyVersionToDraft(pool, wid, 1);
    assert.equal((await wf.get(pool, wid)).draft.steps.a.config.tag, 'v1');
  });

  await t.test('pause, resume, archive, owner stop and skip wait', async () => {
    const wid = await live(def('registered', [step('w', 'wait', { kind: 'duration', amount: 1, unit: 'hours' }), step('a', 'add_tag', { tag: 'p' })]));
    const c = await contact();
    await emit('registration.created', { contactId: c });
    await wf.pass(system);
    await wf.setStatus(pool, wid, 'pause');
    await wf.pass(system, { now: at(2 * HOUR) });
    let r = await runOf(wid, c);
    assert.equal(r.status, 'waiting'); assert.ok(new Date(r.wake_at) > at(2 * HOUR));
    await assert.rejects(wf.setStatus(pool, wid, 'pause'), e => e.status === 409);
    await wf.setStatus(pool, wid, 'resume');
    await wf.pass(system, { now: at(3 * HOUR) });
    assert.deepEqual(await tags(c), ['p']);
    const c2 = await contact();
    await emit('registration.created', { contactId: c2 });
    await wf.pass(system);
    r = await runOf(wid, c2);
    await wf.skipWait(pool, r.id);
    await wf.stopRun(system, r.id);
    await wf.pass(system);
    assert.equal((await runOf(wid, c2)).status, 'stopped'); assert.deepEqual(await tags(c2), []);
    await assert.rejects(wf.stopRun(system, r.id), e => e.status === 404);
    const c3 = await contact();
    await emit('registration.created', { contactId: c3 });
    await wf.pass(system);
    await wf.setStatus(pool, wid, 'archive');
    await wf.pass(system, { now: at(2 * HOUR) });
    assert.equal((await runOf(wid, c3)).why, 'deleted_workflow', 'GHL removedReason');
    assert.ok(await count("SELECT count(*) AS n FROM admin_audit WHERE action IN ('workflow pause','workflow resume','workflow archive','workflow run stopped','workflow wait skipped')") >= 5);
  });

  await t.test('simulate writes nothing', async () => {
    const tpl = await template('sms', 'Hi');
    const d = def('registered', [{ id: 'i', type: 'if_else', config: {}, branches: [{ label: 'Tagged', when: { match: 'all', rules: [{ field: 'contact.tags', op: 'is', value: 'lead' }] }, next: 's' }], elseNext: 'e' },
      step('s', 'send_sms', { template_id: tpl }, { next: null }), step('e', 'end')]);
    const c = await contact();
    await pool.query("INSERT INTO contact_tags(contact_id,tag) VALUES($1,'lead')", [c]);
    const tables = (await pool.query(`SELECT table_name FROM information_schema.tables WHERE table_schema=$1 AND table_type='BASE TABLE'`, [schema])).rows.map(r => r.table_name);
    const snap = async () => Object.fromEntries(await Promise.all(tables.map(async tb => [tb, await count(`SELECT count(*) AS n FROM "${tb}"`)])));
    const before = await snap();
    const r = await wf.simulate(system, d, c);
    assert.deepEqual(r.trail.map(x => x.step), ['i', 's']);
    assert.equal(r.trail[1].say, 'Would queue an SMS');
    assert.deepEqual(await snap(), before);
    await assert.rejects(wf.simulate(system, d, 999999), e => e.status === 404);
  });

  await t.test('security: run state and log are ciphertext, run detail is audited', async () => {
    const wid = await live(def('registered', [step('z', 'add_to_workshop', { workshop: 'next_open' })]));
    const c = await contact();
    await emit('registration.created', { contactId: c });
    await wf.pass(system);
    const r = await runOf(wid, c);
    assert.match(r.ctx_enc, /^v2:/);
    const logs = (await pool.query('SELECT detail_enc FROM workflow_log WHERE run_id=$1 AND detail_enc IS NOT NULL', [r.id])).rows;
    assert.ok(logs.length && logs.every(l => /^v2:/.test(l.detail_enc) && !/Workshops/.test(l.detail_enc)));
    assert.throws(() => p.decrypt(r.ctx_enc, 'workflow_log.detail'));
    const detail = await wf.runDetail(system, r.id);
    assert.ok(detail.log.some(l => l.detail === 'Workshops are not set up yet'));
    assert.equal((await row('SELECT action,target FROM admin_audit ORDER BY id DESC LIMIT 1')).action, 'workflow run view');
    await assert.rejects(wf.runDetail(system, 999999), e => e.status === 404);
    assert.ok(await count("SELECT count(*) AS n FROM admin_audit WHERE action IN ('workflow created','workflow draft saved','workflow published')") >= 3);
  });

  await t.test('contact safety: SMS without consent skips, opted out gets nothing, add to workshop needs email consent', async () => {
    const sms = await template('sms', 'Hi {{first_name}}'), email = await template('email', 'Hi');
    const wid = await live(def('registered', [step('s', 'send_sms', { template_id: sms }), step('m', 'send_email', { template_id: email }),
      step('z', 'add_to_workshop', { workshop: 'next_open' })], { reenter: true }));
    const added = [];
    const fx = { addToWorkshop: async (db, a) => { added.push(a.contactId); } };
    const noConsent = await contact({ consent: false });
    await emit('registration.created', { contactId: noConsent });
    const optedOut = await contact();
    const prof = await platform.contacts.profile(system, optedOut, { role: 'owner' });
    await platform.outbox.optOut(system, { channel: 'email', to: prof.email, reason: 'unsubscribed' });
    await platform.outbox.optOut(system, { channel: 'sms', to: prof.phone, reason: 'stop' });
    await emit('registration.created', { contactId: optedOut });
    await wf.pass(system, { fx });
    assert.equal(await count('SELECT count(*) AS n FROM messages WHERE contact_id = ANY($1)', [[noConsent, optedOut]]), 0);
    const d1 = (await wf.runDetail(system, (await runOf(wid, noConsent)).id)).log.map(l => l.detail);
    assert.ok(d1.includes('No SMS consent') && d1.includes('No email consent'));
    assert.ok((await wf.runDetail(system, (await runOf(wid, optedOut)).id)).log.some(l => l.detail === 'Recipient opted out'));
    assert.deepEqual(added.map(String), [String(optedOut)], 'no email consent, no workshop');
    // sale_made with no contact: contact steps skip
    const wid2 = await live(def('sale_made', [step('t', 'add_tag', { tag: 'buyer' })]));
    await emit('sale.created', { creatorId: creator.id, data: { amount: 500, currency: 'aud' } });
    await wf.pass(system);
    const r = await row('SELECT * FROM workflow_runs WHERE workflow_id=$1', [wid2]);
    assert.equal(r.status, 'done'); assert.deepEqual(await outcomes(r.id), ['entered', 'skipped', 'finished']);
  });

  await t.test('send window and daily cap park messages', async () => {
    await platform.settings.save(pool, { timezone: 'Australia/Brisbane' });
    const email = await template('email', 'Hi');
    const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Australia/Brisbane', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
    const win = { start_hour: (h + 2) % 24, end_hour: (h + 3) % 24, weekdays: [0, 1, 2, 3, 4, 5, 6] };
    let wid = await live(def('registered', [step('m', 'send_email', { template_id: email })], { reenter: true, send_window: win }));
    let c = await contact();
    await emit('registration.created', { contactId: c });
    await wf.pass(system);
    let r = await runOf(wid, c);
    assert.equal(r.status, 'waiting'); assert.ok(new Date(r.wake_at) > at(HOUR) && new Date(r.wake_at) <= at(2 * HOUR + MIN));
    assert.equal(await count('SELECT count(*) AS n FROM messages WHERE contact_id=$1', [c]), 0);
    await wf.pass(system, { now: new Date(r.wake_at) });
    assert.equal(await count('SELECT count(*) AS n FROM messages WHERE contact_id=$1', [c]), 1);
    wid = await live(def('registered', [step('m', 'send_email', { template_id: email })], { reenter: true, daily_cap: 1 }));
    c = await contact();
    await emit('registration.created', { contactId: c }); await emit('registration.created', { contactId: c });
    await wf.pass(system);
    assert.equal(await count('SELECT count(*) AS n FROM messages WHERE contact_id=$1', [c]), 1);
    assert.ok((await pool.query('SELECT 1 FROM workflow_runs WHERE workflow_id=$1 AND status=$2', [wid, 'waiting'])).rows.length === 1);
    await platform.settings.save(pool, { timezone: '' });
  });

  await t.test('notify creator and owner through the outbox', async () => {
    await platform.settings.save(pool, { owner_notify_email: 'owner@example.test' });
    const email = await template('email', 'Your link {{creator_link}} and the hub {{hub_url}}. Commission {{commission_amount}}.');
    const wid = await live(def('sale_made', [step('n', 'notify_creator', { topic: 'sale', channels: ['in_app', 'email'], templates: { email } }),
      step('o', 'notify_owner', { text: 'A sale came in', email: true })], { reenter: true }));
    await emit('sale.created', { creatorId: creator.id, data: { amount: 12345, currency: 'aud' } });
    await wf.pass(system);
    const r = await row('SELECT * FROM workflow_runs WHERE workflow_id=$1', [wid]);
    assert.equal(r.status, 'done');
    const m = await row("SELECT * FROM messages WHERE audience='creator' AND idempotency_key=$1", [`wf:${r.id}:n:email`]);
    const body = JSON.parse(p.decrypt(m.payload_enc, 'messages.payload_enc'));
    assert.equal(body.to, 'wf-creator@example.test'); assert.equal(m.marketing, false);
    assert.equal(body.body, `Your link http://localhost/c/${await require('../backend/lib/links').publicSlug(pool, creator)} and the hub http://localhost/hub. Commission $123.45.`);
    const detail = (await wf.runDetail(system, r.id)).log.map(l => l.detail);
    assert.ok(detail.includes('in app, email'));
    // no built in creator message: a chosen channel without its template does not publish
    assert.deepEqual(msgs(wf.validate(def('sale_made', [step('n', 'notify_creator', { topic: 'sale', channels: ['in_app', 'sms'], templates: {} })]), { confirm: true }), 'n'), ['Choose an SMS template']);
    assert.equal((await row('SELECT key FROM mobile_notifications WHERE creator_id=$1 AND source=$2',[creator.id,`wf:${r.id}:n:in_app`])).key,'sale');
    assert.ok(await row("SELECT 1 AS x FROM messages WHERE audience='owner' AND idempotency_key=$1", [`wf:${r.id}:o`]));
    // a registration with no creator: notify_creator skips
    const wid2 = await live(def('registered', [step('n', 'notify_creator', { topic: 'registration', channels: ['in_app'] })]));
    const c = await contact();
    await emit('registration.created', { contactId: c });
    await wf.pass(system, { fx: { notifyInApp: async () => assert.fail('no creator') } });
    assert.deepEqual(await outcomes((await runOf(wid2, c)).id), ['entered', 'skipped', 'finished']);
  });

  await t.test('webhook delivery: signed, retried with backoff, endpoint pauses after repeated failures', async () => {
    const ep = await wf.endpoints.create(system, { name: 'Partner', url: 'https://hooks.example.test/a' });
    assert.ok(!(await wf.endpoints.list(pool)).some(e => 'secret_enc' in e));
    await assert.rejects(wf.endpoints.create(system, { name: 'Bad', url: 'http://x.test' }), e => e.status === 400);
    const raw = await row('SELECT secret_enc FROM webhook_endpoints WHERE id=$1', [ep.id]);
    assert.doesNotMatch(raw.secret_enc, new RegExp(ep.secret));
    await live(def('sale_made', [step('h', 'webhook', { endpoint_id: ep.id, fields: ['amount', 'currency', 'missing'] })], { reenter: true }));
    await emit('sale.created', { creatorId: creator.id, data: { amount: 900, currency: 'aud', payment_id: 4 } });
    const sent = [];
    await wf.pass(system, { send: async (url, body, headers) => { sent.push({ url, body, headers }); return 200; } });
    assert.equal(sent.length, 1);
    const b = JSON.parse(sent[0].body);
    assert.deepEqual(b.data, { amount: 900, currency: 'aud' }); assert.equal(b.type, 'sale.created');
    assert.ok(verifyStripe(sent[0].body, sent[0].headers['x-ca-signature'], ep.secret));
    assert.equal(sent[0].headers['idempotency-key'], `wf:${b.workflow_run}:h`);
    const d = await row('SELECT * FROM webhook_deliveries WHERE run_id=$1', [b.workflow_run]);
    assert.equal(d.status, 'delivered'); assert.match(d.body_enc, /^v2:/);
    // failure backs off; rotation changes the secret
    const { secret } = await wf.endpoints.rotate(system, ep.id);
    assert.notEqual(secret, ep.secret);
    await emit('sale.created', { creatorId: creator.id, data: { amount: 100, currency: 'aud' } });
    await wf.pass(system, { send: async () => 500 });
    const f = await row("SELECT * FROM webhook_deliveries WHERE status<>'delivered' ORDER BY id DESC LIMIT 1");
    assert.equal(f.status, 'queued'); assert.equal(f.attempts, 1); assert.equal(f.last_error, 'The endpoint answered 500');
    assert.ok(new Date(f.next_attempt_at) > new Date());
    await pool.query('UPDATE webhook_endpoints SET consecutive_failures=$2 WHERE id=$1', [ep.id, wf.ENDPOINT_PAUSE_AFTER - 1]);
    await wf.deliver(system, { send: async () => { throw new Error('boom'); }, now: at(2 * MIN) });
    assert.equal((await row('SELECT status FROM webhook_endpoints WHERE id=$1', [ep.id])).status, 'paused');
    assert.ok(await row("SELECT 1 AS x FROM admin_audit WHERE action='webhook endpoint paused' AND target=$1", [String(ep.id)]));
  });

  await t.test('money: no step type writes payments, commissions or payout requests', async () => {
    await pool.query(`CREATE FUNCTION no_money() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'money write'; END $$`);
    for (const tb of ['payments', 'commissions', 'payout_requests']) await pool.query(`CREATE TRIGGER no_money_${tb} BEFORE INSERT OR UPDATE OR DELETE ON ${tb} FOR EACH STATEMENT EXECUTE FUNCTION no_money()`);
    try {
      const email = await template('email', 'Hi'), sms = await template('sms', 'Hi');
      const ep = await wf.endpoints.create(system, { name: 'Money check', url: 'https://hooks.example.test/m' });
      const money = await require('../backend/lib/custom-values').save(pool, { name: 'Money check value', value: 'before' });
      await platform.settings.save(pool, { owner_notify_email: 'owner@example.test' });
      await platform.settings.saveSlack(system, { slack_webhook_url: 'https://hooks.slack.com/services/test/money' });
      const target = await wf.create(pool, { name: 'Enrol target' });
      await wf.saveDraft(pool, target, { def: def('registered', [step('end', 'end')], { reenter: true }) });
      assert.deepEqual((await wf.publish(pool, target, { confirm: true })).errors, []);
      const steps = [
        { id: 'i', type: 'if_else', config: {}, branches: [{ label: 'Bought', when: { match: 'all', rules: [{ field: 'contact.bought', op: 'is', value: 'false' }] }, next: 'sp' }], elseNext: 'sp' },
        { id: 'sp', type: 'split', config: {}, paths: [{ pct: 50, next: 'w' }, { pct: 50, next: 'w' }] },
        step('w', 'wait', { kind: 'duration', amount: 1, unit: 'minutes' }), { id: 'we', type: 'wait_event', config: { event_type: 'payout.paid', timeout_amount: 1, timeout_unit: 'minutes' }, next: 'm', timeoutNext: 'm' },
        step('m', 'send_email', { template_id: email }), step('s', 'send_sms', { template_id: sms }), step('t', 'add_tag', { tag: 'm' }), step('r', 'remove_tag', { tag: 'm' }),
        step('z', 'add_to_workshop', { workshop: 'next_open' }), step('zr', 'remove_from_workshop', { workshop: '1' }), step('n', 'notify_creator', { topic: 'sale', channels: ['in_app', 'email'], templates: { email } }),
        step('o', 'notify_owner', { text: 'Sale', email: true }), step('h', 'webhook', { endpoint_id: ep.id, fields: ['amount'] }),
        step('u', 'update_custom_value', { custom_value_id: String(money.id), value: 'after sale' }),
        step('g', 'workflow_goal', { event_types: ['payout.paid'], fallback: 'continue' }),
        step('aw', 'add_workflow', { workflow_id: String(target) }), step('rw', 'remove_workflow', { workflow_id: String(target) }),
        step('d', 'drip', { batch: 1, amount: 1, unit: 'minutes' }), step('ta', 'task', { title: 'Review' }),
        step('no', 'note', { text: 'Reviewed' }), step('te', 'team_email', { to: 'team@example.test', subject: 'Sale', body: 'Review' }),
        step('sl', 'slack', { text: '{{workflow_name}}' }), step('up', 'update_field', { field: 'last_name', value: 'Updated' }),
        step('oo', 'opt_out', { channels: ['email','sms'] }), step('ap', 'approval', { text: 'Continue?' }),
        step('ho', 'handover', {}), step('go', 'goto', { target_step: 'e' }), step('e', 'end')];
      assert.deepEqual(Object.keys(wf.STEPS).filter(k => !steps.some(s => s.type === k)), []);
      const wid = await live(def('sale_made', steps, { reenter: true }), 'Test', [target]);
      const c = await contact();
      await emit('sale.created', { contactId: c, creatorId: creator.id, data: { amount: 2500, currency: 'aud' } });
      const fx = { addToWorkshop: async () => {}, removeFromWorkshop: async () => ({ status: 'none' }), notifyInApp: async () => {}, workshop: async () => null };
      await drive(fx, async () => {
        const run = await runOf(wid, c);
        const approval = run && await row("SELECT id FROM owner_tasks WHERE run_id=$1 AND kind='approval' AND status='open'", [run.id]);
        if (approval) await wf.taskAction(system, approval.id, 'approve');
        return run?.status === 'done';
      }, 2 * MIN, 10);
      const r = await runOf(wid, c);
      assert.equal(r.status, 'done', r.why);
      const o = await outcomes(r.id);
      assert.ok(!o.includes('retry') && !o.includes('failed'), o.join(','));
    } finally {
      for (const tb of ['payments', 'commissions', 'payout_requests']) await pool.query(`DROP TRIGGER no_money_${tb} ON ${tb}`);
    }
  });

  await t.test('GHL parity: inbound webhook, tag trigger, goal step, update value, forgotten contact, reschedule', async () => {
    // inbound webhook: signed, replay-safe, finds the contact by email only
    const hook = await wf.inbound.create(system, { name: 'Zapier' });
    const c = await contact();
    const email = `person${n}@example.test`;
    const wid = await live(def('inbound_webhook', [step('a', 'add_tag', { tag: 'hooked' })], { reenter: true }, { hook: String(hook.id) }));
    const body = JSON.stringify({ email, label: 'new-lead' }), ts = Math.floor(Date.now() / 1000);
    const sig = `t=${ts},v1=${crypto.createHmac('sha256', hook.secret).update(`${ts}.`).update(body).digest('hex')}`;
    assert.equal((await wf.inbound.receive(system, hook.key, body, 't=1,v1=' + 'a'.repeat(64))).status, 401);
    assert.equal((await wf.inbound.receive(system, 'x'.repeat(30), body, sig)).status, 401);
    const got = await wf.inbound.receive(system, hook.key, body, sig);
    assert.equal(got.status, 200);
    assert.equal((await wf.inbound.receive(system, hook.key, body, sig)).event, undefined, 'a replayed signature does nothing');
    await wf.pass(system);
    assert.deepEqual(await tags(c), ['hooked']);
    assert.equal((await runOf(wid, c)).why, 'end_of_workflow');
    const rot = await wf.inbound.rotate(system, hook.id);
    assert.notEqual(rot.secret, hook.secret);
    await wf.inbound.setStatus(pool, hook.id, 'paused');
    assert.equal((await wf.inbound.receive(system, hook.key, body, sig)).status, 401);
    await wf.inbound.purgeSeen(pool, new Date(Date.now() + 2 * DAY));
    assert.equal(await count('SELECT count(*) AS n FROM inbound_hook_seen'), 0);

    // contact_tag: a tag added by one workflow starts another
    await pool.query("UPDATE workflows SET status='archived' WHERE status<>'archived'");
    const tagged = await contact();
    const tagWid = await live(def('contact_tag', [step('a', 'add_tag', { tag: 'second' })], { reenter: true }, { tag: 'first', action: 'added' }), 'Tag trigger');
    await transaction(pool, async db => {
      await db.query('INSERT INTO contact_tags(contact_id,tag) VALUES($1,$2)', [tagged, 'first']);
      await platform.events.emit(db, { type: 'contact.tag_changed', dedupeKey: `t:${tagged}`, contactId: tagged, data: { tag: 'first', action: 'added' } });
    });
    await wf.pass(system);
    assert.deepEqual(await tags(tagged), ['first', 'second']);
    assert.ok(await runOf(tagWid, tagged));
    assert.ok(await count("SELECT count(*) AS n FROM events WHERE type='contact.tag_changed' AND contact_id=$1 AND data->>'tag'='second'", [tagged]) === 1, 'add_tag emits the tag event');

    // workflow_goal: a matching event jumps a waiting run to the goal and on
    const g = await contact();
    const goalWid = await live(def('registered', [step('w', 'wait', { kind: 'duration', amount: 5, unit: 'days' }), step('x', 'add_tag', { tag: 'skipped' }),
      step('goal', 'workflow_goal', { event_types: ['sale.created'], fallback: 'exit' }), step('y', 'add_tag', { tag: 'bought' })]), 'Goal');
    await emit('registration.created', { contactId: g });
    await wf.pass(system);
    await emit('sale.created', { contactId: g, creatorId: creator.id, data: { amount: 100, currency: 'aud' } });
    await wf.pass(system); await wf.pass(system);
    assert.deepEqual(await tags(g), ['bought']);
    assert.equal((await runOf(goalWid, g)).why, 'end_of_workflow');

    // update_custom_value writes through the custom values engine, with the run as actor
    const cv = require('../backend/lib/custom-values');
    const val = await cv.save(pool, { name: 'Parity offer', value: 'old' });
    const u = await contact();
    await live(def('registered', [step('u', 'update_custom_value', { custom_value_id: String(val.id), value: 'new offer' })]), 'Update value');
    await emit('registration.created', { contactId: u });
    await wf.pass(system);
    assert.equal((await row('SELECT value FROM custom_values WHERE id=$1', [val.id])).value, 'new offer');
    assert.match((await row("SELECT actor FROM config_changes WHERE entity='custom_value' AND entity_id=$1 ORDER BY id DESC LIMIT 1", [val.id])).actor, /^workflow:\d+$/);

    // a forgotten contact ends with contact_deleted
    const f = await contact();
    const fw = await live(def('registered', [step('w', 'wait', { kind: 'duration', amount: 1, unit: 'minutes' }), step('a', 'add_tag', { tag: 'late' })]), 'Forget');
    await emit('registration.created', { contactId: f });
    await wf.pass(system);
    await pool.query('UPDATE contacts SET forgotten_at=now() WHERE id=$1', [f]);
    await wf.pass(system, { now: at(5 * MIN) });
    const fr = await runOf(fw, f);
    assert.equal(fr.status, 'stopped'); assert.equal(fr.why, 'contact_deleted'); assert.deepEqual(await tags(f), []);

    // reschedule: the old run ends with appointment-change and the registered trigger enrols again
    const rs = await contact();
    const rw = await live(def('registered', [step('w', 'wait', { kind: 'duration', amount: 1, unit: 'days' }), step('a', 'add_tag', { tag: 'r' })]), 'Reschedule');
    await emit('registration.created', { contactId: rs, data: { workshop_id: 77 } });
    await wf.pass(system);
    const firstRun = await runOf(rw, rs);
    await emit('workshop.rescheduled', { contactId: rs, data: { workshop_id: 77 } });
    await wf.pass(system);
    assert.equal((await row('SELECT why FROM workflow_runs WHERE id=$1', [firstRun.id])).why, 'appointment-change');
    assert.notEqual((await runOf(rw, rs)).id, firstRun.id);

    // stop on response: a reply ends runs that messaged the contact
    const sms = await template('sms', 'Hi');
    const sr = await contact();
    const sw = await live(def('registered', [step('m', 'send_sms', { template_id: sms }), step('w', 'wait', { kind: 'duration', amount: 1, unit: 'days' }), step('a', 'add_tag', { tag: 'x' })],
      { reenter: false, stop_on_response: true }), 'Stop on reply');
    await emit('registration.created', { contactId: sr });
    await wf.pass(system);
    await emit('message.replied', { contactId: sr });
    await wf.pass(system);
    assert.equal((await runOf(sw, sr)).why, 'contact_reply_stop_response');
  });

  await t.test('catalogue lists the builder registries', () => {
    const c = wf.catalogue();
    assert.deepEqual(c.triggers.map(x => x.type), ['creator_approved', 'link_clicked', 'registered', 'attended', 'no_show', 'sale_made', 'commission_available', 'payout_marked',
      'inbound_webhook', 'contact_tag']);
    assert.ok(c.steps.length === 28 && c.facts.includes('now.weekday'));
    assert.doesNotMatch(JSON.stringify(c), /[–—]/);
  });
});
