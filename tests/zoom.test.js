// Zoom connector and workshop sessions (spec Packet 1). Zoom is stubbed through system.fetch: no real calls.
// Standalone: own Postgres schema, same setup as system.test.js (TEST_DATABASE_URL or local initdb).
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
const platform = require('../backend/lib/platform');
const zoom = require('../backend/lib/zoom');
const workshops = require('../backend/lib/workshops');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

const SECRET = 'cs-SECRET-zoom-1', HOOK_SECRET = 'whs-SECRET-zoom-2', TZ = 'Australia/Brisbane';
// Fake Zoom: routes by method and path, records every call. Handlers may be swapped per test.
function fakeZoom() {
  const calls = [], meetings = new Map();
  let nextId = 81234567890, reg = 0;
  const z = {
    calls, meetings, tokenCalls: 0, failRegister: null, report: [], made: [], noWebinars: false, expiresIn: 3599, deny401: 0,
    fetch: async (url, opts) => {
      const u = new URL(url), method = opts.method, body = opts.body;
      calls.push({ url: String(url), method, headers: opts.headers, body, redirect: opts.redirect });
      const json = (status, data, headers = {}) => new Response(data == null ? null : JSON.stringify(data), { status, headers });
      if (u.host === 'zoom.us') { z.tokenCalls++; return json(200, { access_token: 'tok' + z.tokenCalls, expires_in: z.expiresIn, api_url: 'https://api.zoom.us' }); }
      if (z.deny401 > 0) { z.deny401--; return json(401, { code: 124 }); }
      const p = u.pathname.replace('/v2', '');
      let m;
      if (method === 'POST' && (m = /^\/users\/[^/]+\/(meetings|webinars)$/.exec(p))) {
        const id = nextId++; meetings.set(String(id), JSON.parse(body));
        return json(201, { id, uuid: 'uuid' + id + '==', start_url: 'https://zoom.us/s/' + id + '?zak=HOSTSECRET', join_url: 'https://zoom.us/j/' + id });
      }
      if (method === 'PATCH' && (m = /^\/(meetings|webinars)\/(\d+)$/.exec(p))) { meetings.set(m[2], { ...meetings.get(m[2]), ...JSON.parse(body) }); return json(204); }
      if (method === 'DELETE' && (m = /^\/(meetings|webinars)\/(\d+)$/.exec(p))) { meetings.delete(m[2]); return json(204); }
      if (method === 'GET' && (m = /^\/users\/[^/]+\/(meetings|webinars)$/.exec(p))) return z.noWebinars && m[1] === 'webinars' ? json(400, { code: 200 }) : json(200, { [m[1]]: z.made.filter(x => x.kind === m[1]) });
      if (method === 'GET' && (m = /^\/(meetings|webinars)\/(\d+)$/.exec(p)) && z.made.some(x => String(x.id) === m[2])) return json(200, { ...z.made.find(x => String(x.id) === m[2]), start_url: 'https://zoom.us/s/1?zak=HOSTSECRET' });
      if (method === 'GET' && (m = /^\/(meetings|webinars)\/(\d+)$/.exec(p))) return json(200, { id: +m[2], start_url: 'https://zoom.us/s/' + m[2] + '?zak=HOSTSECRET' });
      if (method === 'POST' && (m = /^\/(meetings|webinars)\/(\d+)\/registrants$/.exec(p))) {
        if (z.failRegister) { const f = z.failRegister; if (!f.sticky) z.failRegister = null; return json(f.status, f.code ? { code: f.code, message: 'x' } : null, f.headers); }
        reg++; return json(201, { id: +m[2], registrant_id: 'r' + reg, join_url: `https://zoom.us/w/${m[2]}?tk=PERSONAL${reg}` });
      }
      if (method === 'GET' && /^\/report\/(meetings|webinars)\/[^/]+\/participants$/.test(p)) {
        const page = u.searchParams.get('next_page_token') ? 1 : 0, half = Math.ceil(z.report.length / 2);
        return json(200, { participants: page ? z.report.slice(half) : z.report.slice(0, half), next_page_token: page ? '' : 'p2' });
      }
      if (method === 'GET' && /^\/users\/[^/]+$/.test(p)) return json(200, { id: 'host' });
      return json(404, { code: 1001 });
    }
  };
  return z;
}

test('zoom and workshops', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-zoom-'));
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
  const z = fakeZoom(), logs = [];
  const p = privacy(env), system = { pool, privacy: p, env, log: l => logs.push(l), fetch: z.fetch }, system2 = { ...system, pool: pool2 };
  const store = new Store(pool, p);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const count = async (sql, v) => Number((await row(sql, v)).n);
  const lastAudit = async () => row('SELECT * FROM admin_audit ORDER BY id DESC LIMIT 1');
  const mkCreator = async (n) => (await store.approve((await store.apply(cleanApplication({ first_name: 'Pat' + n, last_name: 'Creator', email: `zc${n}@example.test`,
    phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: `https://instagram.com/zc${n}`, audience: '1k to 10k' }] }), 'ip')).id)).creator;
  const creatorA = await mkCreator(1), creatorB = await mkCreator(2);
  const local = ms => { const [date, time] = zoom.localStart(new Date(Date.now() + ms), TZ).split('T'); return { date, time: time.slice(0, 5), timezone: TZ }; };
  const tpl = async (channel, body, subject = 'Your workshop') => Number((await row('INSERT INTO message_templates(name,channel,subject,body) VALUES($1,$2,$3,$4) RETURNING id',
    ['t', channel, channel === 'email' ? subject : null, body])).id);
  const confirmTpl = await tpl('email', 'Hi {{first_name}}, {{workshop_title}} starts {{workshop_start}}. Join: {{join_url}}');
  const newWorkshop = async (extra = {}) => {
    const id = await workshops.save(system, null, { title: 'Creator workshop', zoom_kind: 'meeting', ...local(2 * 86400000), duration_minutes: '60',
      zoom_sends_emails: 'no', confirmation_template_id: String(confirmTpl), ...extra });
    await workshops.schedule(system, id); await workshops.setOpen(system, id, true);
    return id;
  };
  const person = (n, extra = {}) => ({ email: `person${n}@example.test`, first_name: 'Sam' + n, last_name: 'Lee', phone: '0400000' + String(n).padStart(3, '0'), consent: true, ...extra });

  await t.test('zoom integration: setup, Basic auth token with account id, cached, no secret anywhere', async () => {
    await assert.rejects(zoom.token(system), e => e.safe === 'Zoom is not set up');
    await platform.integrations.save(system, 'zoom', { account_id: 'acc123', client_id: 'cid123', client_secret: SECRET, webhook_secret: HOOK_SECRET, host_user: 'host@example.test' });
    await platform.integrations.toggle(system, 'zoom', true);
    const res = await zoom.test(system);
    assert.deepEqual(res, { ok: true });
    const tok = z.calls.find(c => c.url.startsWith('https://zoom.us/oauth/token'));
    assert.equal(tok.headers.authorization, 'Basic ' + Buffer.from('cid123:' + SECRET).toString('base64'));
    assert.equal(tok.body, 'grant_type=account_credentials&account_id=acc123');
    assert.equal(tok.redirect, 'error');
    await zoom.api(system, 'GET', '/users/me');
    assert.equal(z.tokenCalls, 1, 'token is cached');
    z.deny401 = 1;
    await zoom.api(system, 'GET', '/users/me');
    assert.equal(z.tokenCalls, 2, '401 clears the cache and retries once');
    z.deny401 = 2;
    await assert.rejects(zoom.api(system, 'GET', '/users/me'), e => e.httpStatus === 401 && !e.retryable);
    assert.doesNotMatch(JSON.stringify(await platform.integrations.list(system)), new RegExp(`${SECRET}|${HOOK_SECRET}`));
    assert.doesNotMatch(JSON.stringify(await pool.query("SELECT * FROM integrations WHERE id='zoom'").then(r => r.rows)), new RegExp(SECRET));
  });

  await t.test('zoom 429 and 5xx are retryable and carry only a code; network errors too', async () => {
    z.failRegister = { status: 429, headers: { 'retry-after': '7' } };
    await assert.rejects(zoom.addRegistrant(system, { zoom_kind: 'meeting', zoom_id: '1' }, person(0)), e => e.retryable && e.retryAfterSeconds === 7 && e.safe === 'Zoom error 429');
    z.failRegister = { status: 503 };
    await assert.rejects(zoom.addRegistrant(system, { zoom_kind: 'meeting', zoom_id: '1' }, person(0)), e => e.retryable);
    const broken = { ...system, fetch: async (u) => { if (String(u).includes('oauth')) return z.fetch(u, { method: 'POST', headers: {} }); throw new TypeError('fetch failed'); } };
    zoom._clearTokens();
    await assert.rejects(zoom.api(broken, 'GET', '/users/me'), e => e.retryable && e.safe === 'Zoom request failed');
    assert.ok(logs.every(l => !l.includes(SECRET) && !l.includes('tok')));
  });

  let wid;
  await t.test('workshop: draft needs nothing, schedule lists missing fields, creates Zoom with local time, start_url never stored', async () => {
    const draft = await workshops.save(system, null, { title: 'Draft only', zoom_kind: 'meeting' });
    await assert.rejects(workshops.schedule(system, draft), e => e.status === 400 && /Start date and time, Timezone, Duration, Zoom sends its own emails/.test(e.publicMessage));
    await assert.rejects(workshops.save(system, null, { title: 'x', zoom_kind: 'meeting', date: '2027-01-20', time: '09:00', timezone: 'Mars/Base' }), e => e.status === 400);
    await assert.rejects(workshops.save(system, null, { title: 'x', zoom_kind: 'meeting', capacity: '0' }), e => e.status === 400);
    wid = await newWorkshop({ capacity: '3', attended_min_minutes: '10' });
    const w = await row('SELECT * FROM workshops WHERE id=$1', [wid]);
    assert.equal(w.status, 'scheduled'); assert.match(w.zoom_id, /^\d+$/);
    const sent = z.meetings.get(w.zoom_id);
    assert.equal(sent.type, 2); assert.equal(sent.timezone, TZ); assert.equal(sent.start_time, zoom.localStart(w.starts_at, TZ));
    assert.equal(sent.settings.approval_type, 0); assert.equal(sent.settings.registrants_confirmation_email, false);
    assert.doesNotMatch(JSON.stringify(await pool.query('SELECT * FROM workshops').then(r => r.rows)), /HOSTSECRET|zak=/);
    const start = await zoom.startUrl(system, w);
    assert.match(start, /HOSTSECRET/);
    assert.ok(await count("SELECT count(*) AS n FROM admin_audit WHERE action='workshop scheduled' AND target=$1", [String(wid)]));
  });

  await t.test('registration: one per person per session, first and last creator kept, join link encrypted, already never shows a link', async () => {
    const r1 = await workshops.register(system, { workshopId: wid, ...person(1), creatorId: creatorA.id });
    assert.equal(r1.status, 'registered'); assert.match(r1.join_url, /PERSONAL/);
    const g = await row('SELECT * FROM workshop_registrants WHERE id=$1', [r1.registrant_id]);
    assert.doesNotMatch(JSON.stringify(g), /PERSONAL|zoom\.us/);
    assert.equal(p.decrypt(g.join_url_enc, workshops.JOIN_CTX), r1.join_url);
    assert.equal(await count("SELECT count(*) AS n FROM messages WHERE idempotency_key=$1", [`ws:${wid}:confirm:${r1.registrant_id}`]), 1);
    const r2 = await workshops.register(system, { workshopId: wid, ...person(1, { email: 'PERSON1@example.test' }), creatorId: creatorB.id });
    assert.deepEqual(r2, { status: 'already', registrant_id: r1.registrant_id });
    await workshops.register(system, { workshopId: wid, ...person(1), creatorId: creatorB.id });
    const after = await row('SELECT * FROM workshop_registrants WHERE id=$1', [r1.registrant_id]);
    assert.equal(after.first_creator_id, creatorA.id); assert.equal(after.last_creator_id, creatorB.id);
    assert.equal(await count("SELECT count(*) AS n FROM messages WHERE idempotency_key LIKE $1", [`ws:${wid}:resend:${r1.registrant_id}:%`]), 1, 'at most one resend a day');
    assert.equal(await count('SELECT count(*) AS n FROM workshop_registrants WHERE workshop_id=$1', [wid]), 1);
  });

  await t.test('capacity: parallel registrations past capacity give exactly capacity rows', async () => {
    const results = await Promise.allSettled([2, 3, 4, 5, 6].map((n, i) => workshops.register(i % 2 ? system2 : system, { workshopId: wid, ...person(n) })));
    const ok = results.filter(r => r.status === 'fulfilled'), full = results.filter(r => r.status === 'rejected');
    assert.equal(ok.length, 2);
    assert.ok(full.every(r => r.reason.status === 409 && r.reason.publicMessage === 'That session is full. Pick another one.'));
    assert.equal(await count("SELECT count(*) AS n FROM workshop_registrants WHERE workshop_id=$1 AND status IN ('pending','registered')", [wid]), 3);
    assert.equal((await workshops.open(system)).some(s => s.id === String(wid)), false, 'full session is not offered');
  });

  await t.test('Zoom failure leaves pending plus a job; the job succeeds later and confirms once; 3043 marks full', async () => {
    const id = await newWorkshop();
    z.failRegister = { status: 500 };
    const r = await workshops.register(system, { workshopId: id, ...person(10) });
    assert.equal(r.status, 'pending'); assert.equal(r.join_url, undefined);
    assert.equal(await count("SELECT count(*) AS n FROM jobs WHERE key=$1 AND kind='zoom_register'", [`zr:${r.registrant_id}`]), 1);
    await Promise.all([platform.jobs.run(system, workshops.jobHandlers), platform.jobs.run(system2, workshops.jobHandlers)]);
    assert.equal((await row('SELECT status FROM workshop_registrants WHERE id=$1', [r.registrant_id])).status, 'registered');
    await platform.jobs.run(system, workshops.jobHandlers);
    assert.equal(await count("SELECT count(*) AS n FROM messages WHERE idempotency_key=$1", [`ws:${id}:confirm:${r.registrant_id}`]), 1);
    z.failRegister = { status: 400, code: 3043 };
    await assert.rejects(workshops.register(system, { workshopId: id, ...person(11) }), e => e.status === 409 && /full/.test(e.publicMessage));
    const f = await row("SELECT * FROM workshop_registrants WHERE workshop_id=$1 AND status='failed'", [id]);
    assert.equal(f.zoom_error, 'Zoom error 3043');
    assert.equal((await row('SELECT registration_open FROM workshops WHERE id=$1', [id])).registration_open, false);
    await workshops.retryRegistrant(system, f.id);
    await platform.jobs.run(system, workshops.jobHandlers);
    assert.equal((await row('SELECT status FROM workshop_registrants WHERE id=$1', [f.id])).status, 'registered');
  });

  await t.test('reminders: once per registrant across parallel passes, late registrant skips, reschedule re-times, nothing after start, cancel stops all', async () => {
    const id = await newWorkshop({ ...local(30 * 60000) });
    const remTpl = await tpl('email', 'Starting soon {{first_name}}: {{join_url}}', 'Reminder');
    await assert.rejects(workshops.saveReminder(system, id, { channel: 'sms', template_id: String(remTpl), minutes_before: '60' }), e => e.status === 400);
    await assert.rejects(workshops.saveReminder(system, id, { channel: 'email', template_id: String(remTpl), minutes_before: '' }), e => e.status === 400);
    await workshops.saveReminder(system, id, { channel: 'email', template_id: String(remTpl), minutes_before: '60' });
    const early = await workshops.register(system, { workshopId: id, ...person(20) });
    await pool.query("UPDATE workshop_registrants SET created_at=now() - interval '2 hours' WHERE id=$1", [early.registrant_id]);
    const late = await workshops.register(system, { workshopId: id, ...person(21) });
    const [a, b] = await Promise.all([workshops.reminders(system), workshops.reminders(system2)]);
    assert.equal(a.queued + b.queued, 1);
    assert.equal(await count("SELECT count(*) AS n FROM messages WHERE idempotency_key LIKE $1", [`ws:${id}:rem:%:${early.registrant_id}:%`]), 1);
    assert.equal(await count("SELECT count(*) AS n FROM messages WHERE idempotency_key LIKE $1", [`ws:${id}:rem:%:${late.registrant_id}:%`]), 0);
    // Reschedule: needs confirm, PATCHes Zoom, cancels the queued reminder; the new time queues a fresh one when due.
    const moved = local(40 * 60000);
    await assert.rejects(workshops.save(system, id, moved), e => e.status === 400 && /confirm/.test(e.publicMessage));
    await workshops.save(system, id, { ...moved, confirm: 'on' });
    const w = await row('SELECT * FROM workshops WHERE id=$1', [id]);
    assert.equal(z.meetings.get(w.zoom_id).start_time, zoom.localStart(w.starts_at, TZ));
    assert.equal(await count("SELECT count(*) AS n FROM messages WHERE idempotency_key LIKE $1 AND status='cancelled'", [`ws:${id}:rem:%`]), 1);
    assert.equal((await lastAudit()).action, 'workshop saved');
    assert.ok(await count("SELECT count(*) AS n FROM admin_audit WHERE action='workshop rescheduled' AND target=$1", [String(id)]));
    assert.equal((await workshops.reminders(system)).queued, 1);
    // Started: nothing more queues.
    await pool.query("UPDATE workshop_registrants SET created_at=now() - interval '2 hours' WHERE id=$1", [late.registrant_id]);
    await pool.query('UPDATE workshops SET started_at=now() WHERE id=$1', [id]);
    assert.equal((await workshops.reminders(system)).queued, 0);
    await pool.query('UPDATE workshops SET started_at=NULL WHERE id=$1', [id]);
    // Cancel: needs confirm, deletes in Zoom, cancels registrants and every queued message for the workshop.
    await assert.rejects(workshops.cancel(system, id), e => e.status === 400);
    await workshops.cancel(system, id, { confirm: 'on' });
    assert.equal(z.meetings.has(w.zoom_id), false);
    assert.equal(await count("SELECT count(*) AS n FROM messages WHERE idempotency_key LIKE $1 AND status='queued'", [`ws:${id}:%`]), 0);
    assert.equal(await count("SELECT count(*) AS n FROM workshop_registrants WHERE workshop_id=$1 AND (status<>'cancelled' OR join_url_enc IS NOT NULL)", [id]), 0);
    assert.equal((await workshops.reminders(system)).queued, 0);
    await assert.rejects(workshops.register(system, { workshopId: id, ...person(22) }), e => e.status === 409);
  });

  // Signed webhook helper.
  const sign = (body, ts = Math.floor(Date.now() / 1000), secret = HOOK_SECRET) => ({
    'x-zm-request-timestamp': String(ts), 'x-zm-signature': 'v0=' + crypto.createHmac('sha256', secret).update(`v0:${ts}:${body}`).digest('hex') });
  const hook = (obj, headers) => { const raw = Buffer.from(JSON.stringify(obj)); return zoom.webhook(system, { headers: headers ? headers(raw.toString()) : sign(raw.toString()), raw }); };

  await t.test('webhook security: bad, missing or stale signature is 401 and stores nothing; challenge rules; replay is a no-op; liveness recorded', async () => {
    const ev = { event: 'meeting.started', payload: { object: { id: '1' } } };
    for (const h of [() => ({}), b => ({ ...sign(b), 'x-zm-signature': 'v0=' + 'a'.repeat(64) }), b => sign(b, Math.floor(Date.now() / 1000) - 301), b => sign(b, undefined, 'wrong')])
      assert.deepEqual(await hook(ev, h), { status: 401, body: '' });
    assert.equal(await count('SELECT count(*) AS n FROM zoom_events'), 0);
    const ch = { event: 'endpoint.url_validation', payload: { plainToken: 'abc_DEF-123' } };
    const expected = crypto.createHmac('sha256', HOOK_SECRET).update('abc_DEF-123').digest('hex');
    assert.deepEqual(await hook(ch), { status: 200, body: { plainToken: 'abc_DEF-123', encryptedToken: expected } });
    assert.deepEqual(await hook(ch, () => ({})), { status: 200, body: { plainToken: 'abc_DEF-123', encryptedToken: expected } });
    assert.equal((await hook(ch, b => ({ ...sign(b), 'x-zm-signature': 'v0=bad' }))).status, 401);
    for (const plainToken of ['a:b', 'x'.repeat(129)]) assert.equal((await hook({ event: 'endpoint.url_validation', payload: { plainToken } }, () => ({}))).status, 401);
    await pool.query("UPDATE integrations SET last_ok_at=NULL WHERE id='zoom'");
    const raw = JSON.stringify({ event: 'meeting.participant_joined', payload: { object: { id: '999' } } });
    assert.equal((await zoom.webhook(system, { headers: sign(raw), raw: Buffer.from(raw) })).status, 200);
    assert.equal((await zoom.webhook(system, { headers: sign(raw), raw: Buffer.from(raw) })).status, 200);
    assert.equal(await count('SELECT count(*) AS n FROM zoom_events'), 1, 'replay stored once');
    assert.ok((await row("SELECT last_ok_at FROM integrations WHERE id='zoom'")).last_ok_at);
  });

  await t.test('attendance: joins recorded, ended queues report jobs, report sums rejoins, zero duration retries, threshold, events once, reimport flips', async () => {
    const id = await newWorkshop({ attended_min_minutes: '10' });
    const reg = await store.register(cleanRegistration({ ...person(30), utm: {} }), {}, 'ip');
    const a = await workshops.register(system, { workshopId: id, ...person(30), registrationId: reg.id, creatorId: creatorA.id });
    const b = await workshops.register(system, { workshopId: id, ...person(31), creatorId: creatorB.id });
    const c = await workshops.register(system, { workshopId: id, ...person(32) });
    const ra = (await row('SELECT zoom_registrant_id FROM workshop_registrants WHERE id=$1', [a.registrant_id])).zoom_registrant_id;
    const rb = (await row('SELECT zoom_registrant_id FROM workshop_registrants WHERE id=$1', [b.registrant_id])).zoom_registrant_id;
    const w = await row('SELECT * FROM workshops WHERE id=$1', [id]);
    await hook({ event: 'meeting.started', payload: { object: { id: w.zoom_id, start_time: new Date().toISOString() } } });
    await hook({ event: 'meeting.participant_joined', payload: { object: { id: w.zoom_id, participant: { registrant_id: ra, join_time: new Date().toISOString(), email: 'x@y.z' } } } });
    await hook({ event: 'meeting.participant_joined', payload: { object: { id: w.zoom_id, participant: { user_id: '77', join_time: new Date().toISOString() } } } });
    assert.ok((await row('SELECT first_joined_at FROM workshop_registrants WHERE id=$1', [a.registrant_id])).first_joined_at);
    await hook({ event: 'meeting.ended', payload: { object: { id: w.zoom_id, uuid: '/abc//def==', end_time: new Date().toISOString() } } });
    const ended = await row('SELECT * FROM workshops WHERE id=$1', [id]);
    assert.equal(ended.status, 'ended'); assert.equal(ended.registration_open, false);
    assert.equal(await count("SELECT count(*) AS n FROM jobs WHERE kind='zoom_report' AND key LIKE $1", [`zrep:${id}:%`]), 3);
    await pool.query("UPDATE jobs SET run_at=now() - interval '1 second' WHERE key=$1", [`zrep:${id}:1`]);
    z.report = [{ registrant_id: ra, user_id: '1', duration: 0 }];
    let res = await platform.jobs.run(system, workshops.jobHandlers);
    assert.equal(res.retried, 1, 'zero duration retries');
    assert.ok(z.calls.some(call => call.url.includes('%252Fabc%252F%252Fdef')), 'odd UUID double encoded');
    z.report = [{ registrant_id: ra, user_id: '1', duration: 400 }, { registrant_id: ra, user_id: '2', duration: 300 }, { registrant_id: rb, user_id: '3', duration: 120 },
      { registrant_id: '', user_id: '77', duration: 3000 }, { registrant_id: '', user_id: '77', duration: 10 }];
    await pool.query("UPDATE jobs SET run_at=now() - interval '1 second' WHERE key LIKE $1", [`zrep:${id}:%`]);
    res = await platform.jobs.run(system, workshops.jobHandlers);
    assert.equal(res.failed, 0);
    const g = async rid => row('SELECT * FROM workshop_registrants WHERE id=$1', [rid]);
    assert.equal((await g(a.registrant_id)).attended_seconds, 700); assert.equal((await g(a.registrant_id)).outcome, 'attended');
    assert.equal((await g(b.registrant_id)).outcome, 'no_show', '2 minutes is under the 10 minute threshold');
    assert.equal((await g(c.registrant_id)).outcome, 'no_show');
    assert.equal((await row('SELECT unmatched_participants FROM workshops WHERE id=$1', [id])).unmatched_participants, 1);
    assert.ok((await row('SELECT attended_at FROM registrations WHERE id=$1', [reg.id])).attended_at);
    assert.equal(await count("SELECT count(*) AS n FROM events WHERE dedupe_key=$1 AND type='attendance.recorded' AND creator_id=$2", [`att:attended:${a.registrant_id}`, creatorA.id]), 1);
    assert.equal(await count("SELECT count(*) AS n FROM events WHERE dedupe_key=$1", [`att:no_show:${b.registrant_id}`]), 1);
    assert.doesNotMatch(JSON.stringify(await pool.query('SELECT data FROM events').then(r => r.rows)), /@|zoom\.us/);
    // Blank threshold: any time counts. Re-import flips b to attended and emits once.
    await pool.query('UPDATE workshops SET attended_min_minutes=NULL WHERE id=$1', [id]);
    await workshops.importAttendance(system, id); await workshops.importAttendance(system, id);
    await platform.jobs.run(system, workshops.jobHandlers);
    assert.equal((await g(b.registrant_id)).outcome, 'attended');
    assert.equal(await count("SELECT count(*) AS n FROM events WHERE dedupe_key=$1", [`att:attended:${b.registrant_id}`]), 1);
    assert.ok(await count("SELECT count(*) AS n FROM admin_audit WHERE action='workshop attendance reimported'"));
    // Owner registrant list: owner only, audited, no join links.
    await assert.rejects(workshops.registrants(system, id, { role: 'creator', id: creatorA.id }), e => e.status === 404);
    const list = await workshops.registrants(system, id, { role: 'owner' });
    assert.equal((await lastAudit()).action, 'workshop registrants view');
    assert.equal(list.find(r => r.id === a.registrant_id).attended_minutes, 11);
    assert.doesNotMatch(JSON.stringify(list), /PERSONAL/);
  });

  await t.test('report failure after the third attempt sets report_error', async () => {
    const id = await newWorkshop();
    await pool.query("UPDATE workshops SET status='ended',registration_open=false WHERE id=$1", [id]);
    await pool.query("INSERT INTO jobs(kind,key,run_at,data,attempts) VALUES('zoom_report',$1,now(),$2,2)", [`zrep:${id}:x`, JSON.stringify({ workshop_id: id })]);
    z.report = [{ registrant_id: 'r', user_id: '1', duration: 0 }];
    await platform.jobs.run(system, workshops.jobHandlers);
    assert.equal((await row('SELECT report_error FROM workshops WHERE id=$1', [id])).report_error, 'Zoom report not ready yet');
  });

  await t.test('import: lists what is in Zoom, takes one in open for sign-ups, changes nothing there, refuses the rest', async () => {
    const at = h => new Date(Math.floor(Date.now() / 1000) * 1000 + h * 3600e3).toISOString().replace('.000', '');
    const on = { approval_type: 0, registrants_confirmation_email: true };
    z.made = [
      { kind: 'meetings', id: 71, uuid: 'u71', type: 2, topic: 'Made in Zoom', agenda: 'Hi', start_time: at(48), timezone: 'Australia/Sydney', duration: 75, settings: on },
      { kind: 'meetings', id: 72, type: 8, topic: 'Every week', start_time: at(24), timezone: TZ, duration: 60, settings: on },
      { kind: 'meetings', id: 73, type: 2, topic: 'No registration', start_time: at(30), timezone: TZ, duration: 60, settings: { approval_type: 2 } },
      { kind: 'meetings', id: 74, type: 2, topic: 'Started', start_time: at(-1), timezone: TZ, duration: 60, settings: on },
      { kind: 'meetings', id: 75, type: 2, topic: 'By hand', start_time: at(31), timezone: TZ, duration: 60, settings: { approval_type: 1 } }];
    z.noWebinars = true;
    const from = z.calls.length, list = await zoom.upcoming(system);
    assert.deepEqual(list.map(m => [m.id, m.one_off]), [['72', false], ['73', true], ['75', true], ['71', true]], 'soonest first, started ones left out, no webinar plan is fine');
    const id = await workshops.importZoom(system, { zoom_kind: 'meeting', zoom_id: '71' }), w = await row('SELECT * FROM workshops WHERE id=$1', [id]);
    assert.deepEqual([w.title, w.agenda, w.timezone, w.duration_minutes, w.zoom_id, w.zoom_uuid, w.status, w.registration_open, w.zoom_sends_emails, w.journey],
      ['Made in Zoom', 'Hi', 'Australia/Sydney', 75, '71', 'u71', 'scheduled', true, true, false]);
    assert.equal(+w.starts_at, +new Date(z.made[0].start_time));
    assert.ok((await workshops.open(system)).some(o => Number(o.id) === id), 'guests can pick it');
    await assert.rejects(workshops.importZoom(system, { zoom_kind: 'meeting', zoom_id: '71' }), e => e.status === 409);
    for (const [zoom_id, why] of [['72', /repeats/], ['73', /registration/], ['74', /already started/], ['75', /automatic approval/], ['../1', /from the list/]])
      await assert.rejects(workshops.importZoom(system, { zoom_kind: 'meeting', zoom_id }), e => e.status === 400 && why.test(e.publicMessage));
    assert.equal(await count("SELECT count(*) n FROM workshops WHERE zoom_id IN ('72','73','74','75')"), 0);
    assert.ok(z.calls.slice(from).every(c => c.method === 'GET' || c.url.includes('/oauth/token')), 'Zoom is only read');
    assert.doesNotMatch(JSON.stringify(w), /HOSTSECRET/);
  });

  await t.test('money: workshop registration leaves attribution and commissions untouched', async () => {
    const before = await row('SELECT (SELECT count(*) FROM commissions) AS c,(SELECT count(*) FROM payments) AS p');
    const reg = await store.register(cleanRegistration({ ...person(40), utm: {} }), {}, 'ip');
    const id = await newWorkshop();
    await workshops.register(system, { workshopId: id, ...person(40), registrationId: reg.id, creatorId: creatorA.id });
    assert.equal((await row('SELECT creator_id FROM registrations WHERE id=$1', [reg.id])).creator_id, null, 'workshop creator never rewrites money attribution');
    assert.deepEqual(await row('SELECT (SELECT count(*) FROM commissions) AS c,(SELECT count(*) FROM payments) AS p'), before);
    await assert.rejects(workshops.register(system, { workshopId: id, ...person(41), registrationId: reg.id }), e => e.status === 400, 'registration must belong to the same email');
  });
});
