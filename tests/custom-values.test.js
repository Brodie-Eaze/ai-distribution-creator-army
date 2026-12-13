// Custom values, custom fields and workshop types (research/custom-values-spec.md section 10, tests 1 to 25 that live
// in lib/custom-values.js). Route-level tests (20, 24) belong with the server.js wiring. Same Postgres setup as platform.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate } = require('../backend/lib/db');
const { privacy } = require('../backend/lib/security');
const { Store } = require('../backend/lib/store');
const { cleanApplication, cleanRegistration } = require('../backend/lib/input');
const cv = require('../backend/lib/custom-values');
const lt = require('../backend/lib/link-templates');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

test('custom values', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-cv-'));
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
  const p = privacy(env), store = new Store(pool, p);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const count = async (sql, v) => Number((await row(sql, v)).n);
  const lastAudit = async () => row('SELECT * FROM admin_audit ORDER BY id DESC LIMIT 1');
  const rejects = (promise, status, re) => assert.rejects(promise, e => e.status === status && (!re || re.test(e.publicMessage || '')));
  let zoomSeq = 1000;
  // Sessions get their type through cv.workshopTypes.assignSession, the production path, never by raw SQL.
  const session = async (typeId, startsAt, extra = {}) => {
    const w = await row(`INSERT INTO workshops(title,zoom_kind,starts_at,timezone,duration_minutes,zoom_sends_emails,status,zoom_id)
      VALUES($1,'meeting',$2,$3,60,false,$4,$5) RETURNING *`, [extra.title || 'Session', startsAt, extra.timezone || 'Australia/Brisbane', extra.status || 'scheduled', String(zoomSeq++)]);
    await cv.workshopTypes.assignSession(pool, w.id, typeId);
    return w;
  };

  const typeA = await cv.workshopTypes.save(pool, { name: 'Partner Workshop', slug: 'partner' });
  const typeB = await cv.workshopTypes.save(pool, { name: 'Clinic Workshop', slug: 'clinic', display_locale: 'en-AU' });

  await t.test('1 keyFrom', () => {
    assert.equal(cv.keyFrom('Next Session Date'), 'next_session_date');
    assert.equal(cv.keyFrom('Who referred you?'), 'who_referred_you');
    assert.throws(() => cv.keyFrom('?!*'), e => e.status === 400);
    assert.equal(cv.keyFrom('x'.repeat(80)).length, 60);
  });

  await t.test('workshop type create seeds only the title value, audited', async () => {
    const vals = await cv.list(pool, { workshopTypeId: typeA.id });
    assert.deepEqual(vals.map(v => [v.key, v.value]), [['title', 'Partner Workshop']]);
    assert.equal(await count("SELECT count(*) AS n FROM custom_values WHERE scope='global'"), 0);
    assert.equal(await count("SELECT count(*) AS n FROM config_changes WHERE entity='workshop_type'"), 2);
    await rejects(cv.workshopTypes.save(pool, { name: 'X', slug: 'bad', display_locale: 'zz-NOT-A-LOCALE-123' }), 400);
  });

  await t.test('2 rename keeps key, duplicate key refused per scope, same key across scopes allowed', async () => {
    const v = await cv.save(pool, { name: 'Host Name', value: 'Sam' });
    assert.equal(v.key, 'host_name');
    const rev = (await cv.list(pool, { q: 'host' }))[0].rev;
    const renamed = await cv.save(pool, { id: v.id, name: 'Presenter', value: 'Sam' }, { rev });
    assert.equal(renamed.key, 'host_name'); assert.equal(renamed.name, 'Presenter');
    await rejects(cv.save(pool, { name: 'host name', value: 'x' }), 400, /host_name/);
    const typed = await cv.save(pool, { name: 'Host name', value: 'Alex', workshop_type_id: typeA.id });
    assert.equal(typed.key, 'host_name'); assert.equal(typed.scope, 'workshop_type');
  });

  await t.test('3 parse forms, case sensitive namespace', () => {
    const tags = cv.parse('{{custom_values.k}} {{ custom_values.k }} {{custom_values.k | "x"}} {{ custom_values.partner.k | "TBC" }} {{Custom_Values.k}}');
    assert.equal(tags.length, 4);
    assert.deepEqual(tags[2], { ns: 'custom_values', type: null, key: 'k', fallback: 'x', raw: '{{custom_values.k | "x"}}' });
    assert.equal(tags[3].type, 'partner');
    assert.equal(cv.render('{{Custom_Values.k}}', { global: { k: 'v' } }).out, '{{Custom_Values.k}}');
  });

  await t.test('4 and 5 resolution order, empty is missing, type-qualified tags', async () => {
    const ctx = { global: { a: 'G', b: 'G', c: 'G', e: '' }, typeSlug: 't', types: { t: { id: '1', owner: { a: 'T', b: 'T', e: '' }, computed: { a: 'C' } }, u: { id: '2', owner: { a: 'U' }, computed: {} } } };
    assert.equal(cv.render('{{custom_values.a}}|{{custom_values.b}}|{{custom_values.c}}|{{custom_values.d | "F"}}|{{custom_values.e | "E"}}', ctx).out, 'C|T|G|F|E');
    assert.equal(cv.render('{{custom_values.u.a}}', { ...ctx, typeSlug: null }).out, 'U');
    assert.equal(cv.render('{{custom_values.a}}', { ...ctx, typeSlug: null }).out, 'G');
    const live = await cv.context(pool);
    assert.equal(cv.render('{{custom_values.partner.title}} and {{custom_values.clinic.title}}', live).out, 'Partner Workshop and Clinic Workshop');
  });

  await t.test('6 and 7 computed next session, ISO when no locale, Intl when set', async () => {
    const far = Date.now() + 30 * 864e5;
    await session(typeA.id, new Date(far - 864e5), { status: 'draft' });
    await session(typeA.id, new Date(Date.now() - 864e5), { title: 'Past' });
    await session(typeA.id, new Date(far + 864e5), { title: 'Later' });
    const s = await session(typeA.id, new Date(Math.floor(far / 6e4) * 6e4), { title: 'Next' });
    await session(typeB.id, new Date(far - 2 * 864e5), { title: 'Other type' });
    const cancelled = await session(typeA.id, new Date(far - 3 * 864e5), { title: 'Cancelled' });
    await pool.query("UPDATE workshops SET status='cancelled' WHERE id=$1", [cancelled.id]);
    cv.invalidate(pool);
    const ctx = await cv.context(pool, { workshopTypeId: typeA.id });
    const c = ctx.types.partner.computed;
    assert.equal(c.next_session_id, String(s.id)); assert.equal(c.next_session_title, 'Next');
    assert.match(c.next_session_date, /^\d{4}-\d{2}-\d{2}$/); assert.match(c.next_session_time, /^\d{2}:\d{2}$/);
    assert.match(c.next_session_starts_at, /T\d{2}:\d{2}:00\+10:00$/);
    assert.equal(new Date(c.next_session_starts_at).getTime(), new Date(s.starts_at).getTime());
    assert.equal(ctx.types.clinic.computed.next_session_date, new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Brisbane', dateStyle: 'long' }).format(new Date(far - 2 * 864e5)));
    assert.equal(cv.render('{{custom_values.next_session_title}}', ctx).out, 'Next');
  });

  await t.test('8 missing key reported, fallback or empty', () => {
    const r = cv.render('Hi {{custom_values.none}}{{contact.company | "team"}}{{registration.x}}', { global: {} });
    assert.equal(r.out, 'Hi team'); assert.deepEqual(r.missing, ['custom_values.none', 'registration.x']);
  });

  await t.test('9 to 12 escaping modes and single pass', () => {
    const ctx = { global: { x: `<script>alert(1)</script>"'&`, crlf: 'Line\r\nTwo', inj: 'a&b=c d', loop: '{{custom_values.x}} {{contact.email}}' }, contact: { email: 'p@x.test' } };
    assert.equal(cv.render('{{custom_values.x}}', ctx, 'html').out, '&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;&amp;');
    assert.equal(cv.render('{{custom_values.x}}', ctx, { escape: 'html' }).out, cv.render('{{custom_values.x}}', ctx, 'html').out);
    assert.equal(cv.render('S: {{custom_values.crlf}}', ctx, 'subject').out, 'S: LineTwo');
    assert.equal(cv.render('{{custom_values.inj}}', ctx, { escape: 'url' }).out, 'a%26b%3Dc%20d');
    const u = new URL('https://x.test/'); u.searchParams.set('p', cv.render('{{custom_values.inj}}', ctx, 'query').out);
    assert.deepEqual([...new URL(u.href).searchParams], [['p', 'a&b=c d']]);
    assert.equal(cv.render('{{custom_values.loop}}', ctx, 'text').out, '{{custom_values.x}} {{contact.email}}');
    assert.equal(cv.render('"{{custom_values.crlf}}"', ctx, 'json').out, '""Line\\r\\nTwo""');
  });

  await t.test('13 save time reference check', async () => {
    await rejects(cv.checkRefs(pool, '{{custom_values.nope}}'), 400, /custom_values\.nope/);
    await rejects(cv.checkRefs(pool, 'Hi {{contact.company}}'), 400, /contact/);
    await rejects(cv.checkRefs(pool, '{{custom_values.next_session_date}}'), 400); // no type context, no computed values
    await cv.checkRefs(pool, '{{custom_values.next_session_date}} {{custom_values.title}}', { workshopTypeId: typeA.id });
    await cv.checkRefs(pool, '{{custom_values.clinic.title}} {{custom_values.host_name | "x"}}');
    await rejects(cv.checkRefs(pool, '{{custom_values.nosuch.title}}'), 400);
  });

  await t.test('secrets refused in values and names', async () => {
    await rejects(cv.save(pool, { name: 'Stripe', value: 'sk_live_abcdefghijklmnop' }), 400, /Secrets/);
    await rejects(cv.save(pool, { name: 'Zoom API key', value: 'harmless' }), 400);
    await rejects(cv.save(pool, { name: 'Login', value: 'https://user:hunter2@x.test/' }), 400);
    await cv.save(pool, { name: 'Zoom link', value: 'https://zoom.us/j/123456789?pwd=abc', workshop_type_id: typeB.id });
  });

  await t.test('14 and 15 same process sees a save at once; another replica after the notify, or after the TTL', async () => {
    const v = await cv.save(pool, { name: 'Venue', value: 'Online' });
    assert.equal((await cv.context(pool)).global.venue, 'Online');
    const now = Date.now();
    assert.equal((await cv.context(pool2, { now })).global.venue, 'Online');
    const l = cv.listen(pool2); await l.ready;
    let rev = (await cv.list(pool, { q: 'venue' }))[0].rev;
    await cv.save(pool, { id: v.id, name: 'Venue', value: 'Brisbane' }, { rev });
    assert.equal((await cv.context(pool)).global.venue, 'Brisbane');
    let seen;
    for (let i = 0; i < 50 && seen !== 'Brisbane'; i++) { seen = (await cv.context(pool2, { now })).global.venue; if (seen !== 'Brisbane') await new Promise(r => setTimeout(r, 40)); }
    assert.equal(seen, 'Brisbane');
    await l.stop();
    rev = (await cv.list(pool, { q: 'venue' }))[0].rev;
    const t0 = Date.now();
    await cv.context(pool2, { now: t0 });
    await cv.save(pool, { id: v.id, name: 'Venue', value: 'Sydney' }, { rev });
    assert.equal((await cv.context(pool2, { now: t0 })).global.venue, 'Brisbane');
    assert.equal((await cv.context(pool2, { now: t0 + cv.CACHE_TTL_MS + 1 })).global.venue, 'Sydney');
  });

  await t.test('16 next session rolls over at its start without a write', async () => {
    const type = await cv.workshopTypes.save(pool, { name: 'Rollover', slug: 'rollover' });
    const t1 = Date.now() + 3600e3, t2 = t1 + 864e5;
    const s1 = await session(type.id, new Date(t1)), s2 = await session(type.id, new Date(t2));
    const now = Date.now();
    assert.equal((await cv.context(pool, { now })).types.rollover.computed.next_session_id, String(s1.id));
    assert.equal((await cv.context(pool, { now: t1 + 1 })).types.rollover.computed.next_session_id, String(s2.id));
    assert.equal((await cv.context(pool, { now: t2 + 1 })).types.rollover.computed.next_session_id, undefined);
  });

  await t.test('17 and 18 change log and audit in the same transaction, stale rev writes nothing', async () => {
    const before = await count('SELECT count(*) AS n FROM config_changes'), auditBefore = await count('SELECT count(*) AS n FROM admin_audit');
    const v = await cv.save(pool, { name: 'Price copy', value: 'one' });
    assert.equal(await count('SELECT count(*) AS n FROM config_changes'), before + 1);
    const ch = await row('SELECT * FROM config_changes ORDER BY id DESC LIMIT 1');
    assert.equal(ch.entity, 'custom_value'); assert.equal(ch.ref, 'price_copy'); assert.equal(ch.after.value, 'one'); assert.equal(ch.before, null); assert.equal(ch.affected_links, 0);
    assert.equal((await lastAudit()).action, 'custom value create');
    const rev = (await cv.list(pool, { q: 'price' }))[0].rev;
    await cv.save(pool, { id: v.id, name: 'Price copy', value: 'two' }, { rev });
    const ch2 = await row('SELECT * FROM config_changes ORDER BY id DESC LIMIT 1');
    assert.equal(ch2.before.value, 'one'); assert.equal(ch2.after.value, 'two');
    const n = await count('SELECT count(*) AS n FROM config_changes'), a = await count('SELECT count(*) AS n FROM admin_audit');
    await rejects(cv.save(pool, { id: v.id, name: 'Price copy', value: 'three' }, { rev }), 409);
    await rejects(cv.save(pool, { id: v.id, name: 'Price copy', value: 'x'.repeat(5001) }, { rev }), 400);
    await rejects(cv.save(pool, { id: v.id, name: 'Price copy', value: 'three' }), 409);
    assert.equal(await count('SELECT count(*) AS n FROM config_changes'), n);
    assert.equal(await count('SELECT count(*) AS n FROM admin_audit'), a);
    assert.equal((await row('SELECT value FROM custom_values WHERE id=$1', [v.id])).value, 'two');
    assert.ok(auditBefore < a);
  });

  await t.test('19 delete refused while used, allowed once free', async () => {
    const v = await cv.save(pool, { name: 'Used Key', value: 'x' });
    await pool.query("INSERT INTO message_templates(name,channel,body) VALUES('Reminder','sms','Join {{ custom_values.used_key | \"soon\" }}')");
    await rejects(cv.remove(pool, v.id), 409, /message template "Reminder"/);
    const free = await cv.save(pool, { name: 'Used Key Two', value: 'x' }); // prefix of nothing used: must not match used_key
    await cv.remove(pool, free.id);
    assert.equal((await lastAudit()).action, 'custom value delete');
  });

  await t.test('folders: one level, position steps of 50, delete refused when not empty, scope checked', async () => {
    const f1 = await cv.folders.create(pool, { kind: 'custom_values', name: 'Dates' });
    const f2 = await cv.folders.create(pool, { kind: 'custom_values', name: 'Copy' });
    assert.equal(f2.position - f1.position, cv.FOLDER_STEP);
    const v = await cv.save(pool, { name: 'Folder item', value: 'x', folder_id: f1.id });
    await rejects(cv.folders.remove(pool, f1.id), 409);
    const typedFolder = await cv.folders.create(pool, { kind: 'custom_values', name: 'Typed', workshop_type_id: typeA.id });
    await rejects(cv.move(pool, [v.id], typedFolder.id), 400);
    await cv.move(pool, [v.id], f2.id);
    await cv.folders.remove(pool, f1.id);
    await cv.folders.rename(pool, f2.id, 'Copy blocks');
    assert.equal((await row('SELECT name FROM folders WHERE id=$1', [f2.id])).name, 'Copy blocks');
  });

  await t.test('21 field types validate', () => {
    const f = (data_type, options = []) => ({ name: 'F', data_type, options });
    const ok = [['TEXT', 'hi'], ['LARGE_TEXT', 'x'.repeat(5000)], ['NUMERICAL', '42'], ['FLOAT', '-1.5'], ['MONETORY', '19.99'], ['PHONE', '+61 400 123 456'],
      ['EMAIL', 'a@b.co'], ['DATE', '2027-02-28'], ['DATE_TIME', '2027-02-28T09:00:00+10:00'], ['URL', 'https://x.test/a']];
    const bad = [['TEXT', 'x'.repeat(201)], ['NUMERICAL', '4.2'], ['FLOAT', 'abc'], ['MONETORY', '1.999'], ['PHONE', '12'], ['EMAIL', 'nope'],
      ['DATE', '2027-02-30'], ['DATE_TIME', '2027-02-28T09:00:00'], ['URL', 'http://x.test']];
    for (const [type, v] of ok) assert.doesNotThrow(() => cv.fields.validate(f(type), v), type);
    for (const [type, v] of bad) assert.throws(() => cv.fields.validate(f(type), v), e => e.status === 400, type);
    assert.equal(cv.fields.validate(f('NUMERICAL'), '42'), 42);
    assert.equal(cv.fields.validate(f('RADIO', ['A', 'B']), 'A'), 'A');
    assert.throws(() => cv.fields.validate(f('SINGLE_OPTIONS', ['A']), 'C'), e => e.status === 400);
    assert.deepEqual(cv.fields.validate(f('CHECKBOX', ['A', 'B']), ['A', 'B', 'A']), ['A', 'B']);
    assert.throws(() => cv.fields.validate(f('MULTIPLE_OPTIONS', ['A']), ['A', 'Z']), e => e.status === 400);
  });

  await t.test('22, 23, 25 fields: prefill, hidden drop, encrypted write, option holders, query key lock', async () => {
    const src = await cv.fields.save(pool, { name: 'Lead Source', model: 'registration', data_type: 'SINGLE_OPTIONS', options: ['tiktok', 'ig'], query_key: 'Src', capture: 'on' });
    const company = await cv.fields.save(pool, { name: 'Company', model: 'contact', data_type: 'TEXT' });
    assert.equal(src.key, 'lead_source'); assert.equal(src.position, 0); assert.equal(company.query_key, 'company');
    await rejects(cv.fields.save(pool, { name: 'lead source', model: 'registration', data_type: 'TEXT' }), 400);
    const defs = [...await cv.fields.list(pool, 'registration'), ...await cv.fields.list(pool, 'contact')];
    const block = { fields: [{ field_key: 'registration.lead_source', hidden: true }, { field_key: 'contact.company', default: '{{custom_values.venue | "none"}}' }] };
    const pre = cv.fields.formFields(defs, block, { src: 'ig', company: 'Acme' }, { global: {} });
    assert.equal(pre[0].value, '', 'query key is case sensitive'); assert.equal(pre[1].value, 'Acme');
    assert.equal(cv.fields.formFields(defs, block, { Src: 'ig' }, { global: { venue: 'Online' } })[1].value, 'Online');
    assert.deepEqual(cv.fields.accept(defs, block, { Src: 'evil', company: 'Acme' }), { 'contact.company': 'Acme' });
    assert.throws(() => cv.fields.accept(defs, block, { Src: 'ig', company: 'x'.repeat(300) }), e => e.status === 400);

    const reg = await store.register(cleanRegistration({ first_name: 'Rae', last_name: 'Lee', email: 'cf@example.test', phone: '0400999888', consent: true }), {}, 'ip');
    const regId = reg.id || (await row('SELECT id FROM registrations ORDER BY id DESC LIMIT 1')).id;
    const contactId = (await row("INSERT INTO contacts(email_hmac,profile_enc) VALUES('cf-hmac','x') RETURNING id")).id;
    await cv.fields.write(pool, p, { contactId, registrationId: regId }, { 'registration.lead_source': 'ig', 'contact.company': 'SecretCo Pty' });
    const raw = JSON.stringify([await row('SELECT * FROM registrations WHERE id=$1', [regId]), await row('SELECT * FROM contacts WHERE id=$1', [contactId])]);
    assert.doesNotMatch(raw, /SecretCo|"ig"/);
    assert.deepEqual(await cv.fields.read(pool, p, 'registration', regId), { lead_source: 'ig' });
    assert.deepEqual(await cv.fields.read(pool, p, 'contact', contactId), { company: 'SecretCo Pty' });
    assert.equal(await cv.fields.optionHolders(pool, p, src.id, 'ig'), 1);
    const cur = (await cv.fields.list(pool, 'registration'))[0];
    await rejects(cv.fields.save(pool, { id: src.id, name: 'Lead Source', query_key: 'source', options: ['tiktok'] }, { rev: cur.rev }), 400, /locked/);
    await cv.fields.save(pool, { id: src.id, name: 'Lead Source', options: ['tiktok'] }, { rev: cur.rev });
    assert.deepEqual(await cv.fields.read(pool, p, 'registration', regId), { lead_source: 'ig' }, 'removing an option keeps old values');
    await pool.query("INSERT INTO message_templates(name,channel,subject,body) VALUES('Welcome','email','Hi','From {{contact.company}}')");
    await rejects(cv.fields.remove(pool, company.id), 409);
  });

  await t.test('value save counts affected partner links', async () => {
    const creator = (await store.approve((await store.apply(cleanApplication({ first_name: 'Cy', last_name: 'Link', email: 'cv-link@example.test', phone: '0400123400',
      consent: true, platforms: [{ name: 'Instagram', link: 'https://instagram.com/cylink', audience: '1k to 10k' }] }), 'ip')).id)).creator;
    assert.ok(creator.code);
    const v = await cv.save(pool, { name: 'Campaign', value: 'jan' });
    await lt.save(pool, { name: 'Main', slug: 'main', workshop_type_id: typeA.id, destination: 'app', params: [{ key: 'utm_campaign', value: '{{custom_values.campaign}}' }] });
    const rev = (await cv.list(pool, { q: 'campaign' }))[0].rev;
    const saved = await cv.save(pool, { id: v.id, name: 'Campaign', value: 'feb' }, { rev });
    assert.equal(saved.affected_links, 1);
    assert.match((await lastAudit()).detail, /^1 partner links affected/);
  });
  await t.test('prototype names are never keys or lookups', async () => {
    const r = cv.render('[{{custom_values.constructor}}][{{custom_values.__proto__}}][{{contact.constructor}}][{{custom_values.constructor.title}}]', { global: {}, types: {}, contact: {} }, 'query');
    assert.equal(r.out, '[][][][]');
    assert.deepEqual(r.missing, ['custom_values.constructor', 'custom_values.__proto__', 'contact.constructor', 'custom_values.constructor.title']);
    await rejects(cv.checkRefs(pool, '{{custom_values.constructor}}'), 400, /constructor/);
    await rejects(cv.checkRefs(pool, '{{custom_values.constructor.title}}'), 400);
    assert.throws(() => cv.keyFrom('Constructor'), e => e.status === 400);
    await rejects(cv.fields.save(pool, { name: 'Constructor', model: 'contact', data_type: 'TEXT' }), 400);
    await rejects(cv.fields.save(pool, { name: 'Ctor', model: 'contact', data_type: 'TEXT', query_key: 'constructor' }), 400);
    const def = { model: 'contact', key: 'k', name: 'K', data_type: 'TEXT', query_key: 'toString', options: [] }, block = { fields: [{ field_key: 'contact.k' }] };
    assert.deepEqual(cv.fields.accept([def], block, {}), {}, 'a missing visible value is not Object.prototype.toString');
    assert.equal(cv.fields.formFields([def], block, {}, { global: {} })[0].value, '');
  });

  await t.test('query keys are unique across contact and registration; a deleted field frees its key', async () => {
    await rejects(cv.fields.save(pool, { name: 'Company', model: 'registration', data_type: 'TEXT' }), 400, /company is taken/);
    const ok = await cv.fields.save(pool, { name: 'Company', model: 'registration', data_type: 'TEXT', query_key: 'reg_company' });
    assert.equal(ok.key, 'company');
    const nick = await cv.fields.save(pool, { name: 'Nickname', model: 'contact', data_type: 'TEXT' });
    await cv.fields.remove(pool, nick.id);
    const again = await cv.fields.save(pool, { name: 'Nickname', model: 'contact', data_type: 'LARGE_TEXT' });
    assert.notEqual(again.id, nick.id); assert.equal(again.query_key, 'nickname');
    assert.deepEqual((await cv.fields.list(pool, 'contact')).filter(f => f.key === 'nickname').map(f => f.data_type), ['LARGE_TEXT']);
  });

  await t.test('delete checks typed tags that fall back to a global value, and only same-type untyped tags for a type value', async () => {
    const g = await cv.save(pool, { name: 'Host Room', value: 'Room 1' }); // typeA (partner) has no own host_room
    await pool.query("INSERT INTO message_templates(name,channel,body) VALUES('Room note','sms','Go to {{custom_values.partner.host_room}}')");
    await rejects(cv.remove(pool, g.id), 409, /Room note/);
    // Type A's own seat_map is not used by a clinic template that says {{custom_values.seat_map}}: that resolves to clinic or global.
    const gSeat = await cv.save(pool, { name: 'Seat Map', value: 'global' });
    const aSeat = await cv.save(pool, { name: 'Seat Map', value: 'A', workshop_type_id: typeA.id });
    await lt.save(pool, { name: 'Clinic seats', slug: 'clinic-seats', workshop_type_id: typeB.id, destination: 'app', params: [{ key: 'seat', value: '{{custom_values.seat_map}}' }] });
    await cv.remove(pool, aSeat.id);
    const ch = await row("SELECT * FROM config_changes WHERE entity='custom_value' ORDER BY id DESC LIMIT 1");
    assert.equal(ch.ref, 'partner.seat_map'); assert.equal(ch.affected_links, 0);
    await rejects(cv.remove(pool, gSeat.id), 409, /Clinic seats/);
  });

  await t.test('workshop type names are checked for secrets; move logs the scoped ref', async () => {
    await rejects(cv.workshopTypes.save(pool, { name: 'sk_live_abcdefghijklmnop', slug: 'leaky' }), 400, /Secrets/);
    const title = (await cv.list(pool, { workshopTypeId: typeA.id })).find(v => v.key === 'title');
    const f = await cv.folders.create(pool, { kind: 'custom_values', name: 'Typed move', workshop_type_id: typeA.id });
    await cv.move(pool, [title.id], f.id);
    assert.equal((await row("SELECT ref FROM config_changes WHERE entity='custom_value' ORDER BY id DESC LIMIT 1")).ref, 'partner.title');
  });

  await t.test('assigning a session to a type notifies other replicas and only active types are allowed', async () => {
    const type = await cv.workshopTypes.save(pool, { name: 'Notify', slug: 'notify' });
    cv.invalidate(pool2);
    const l = cv.listen(pool2); await l.ready;
    const now = Date.now();
    let s, seen;
    try {
      assert.equal((await cv.context(pool2, { now })).types.notify.computed.next_session_id, undefined);
      s = await session(type.id, new Date(now + 864e5));
      for (let i = 0; i < 50 && !seen; i++) { seen = (await cv.context(pool2, { now })).types.notify.computed.next_session_id; if (!seen) await new Promise(r => setTimeout(r, 40)); }
    } finally { await l.stop(); }
    assert.equal(seen, String(s.id));
    assert.equal((await lastAudit()).action, 'workshop session assign');
    const archived = await cv.workshopTypes.save(pool, { name: 'Shut', slug: 'shut' });
    await cv.workshopTypes.archive(pool, archived.id, { rev: (await row(`SELECT ${cv.REV} FROM workshop_types WHERE id=$1`, [archived.id])).rev });
    await rejects(cv.workshopTypes.assignSession(pool, s.id, archived.id), 400);
    await rejects(cv.workshopTypes.archive(pool, type.id), 409, /Changed since preview/);
  });
});

