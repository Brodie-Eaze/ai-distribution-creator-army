// Workshop dates, Zoom and computed values. Zoom is stubbed through system.fetch: no real calls.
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
const { cleanApplication } = require('../backend/lib/input');
const platform = require('../backend/lib/platform');
const zoom = require('../backend/lib/zoom');
const workshops = require('../backend/lib/workshops');
const dates = require('../backend/lib/workshop-dates');
const links = require('../backend/lib/links');
const cv = require('../backend/lib/custom-values');
const { createServer } = require('../backend/server');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;
const DAY = 86400000, HOOK = 'whs-SECRET-wd', TZ = 'America/Los_Angeles';

// The spec fixture: 2026-12-18 00:00 UTC, session zone Los Angeles, shown in LA, New York and Sydney.
const FIXTURE = { id: 7, title: 'Free live workshop', starts_at: '2026-12-18T00:00:00Z', timezone: TZ, duration_minutes: 90, ics_sequence: 0,
  display_zones: ['America/Los_Angeles', 'America/New_York', 'Australia/Sydney'], updated_at: '2026-12-01T00:00:00Z', status: 'scheduled' };

test('W1: the page text for the fixture session', () => {
  const v = dates.values(FIXTURE, { PUBLIC_URL: 'https://creators.example.com' });
  assert.equal(v.next_session_weekday, 'Thursday');
  assert.equal(v.next_session_date_long, 'Thursday 17 December');
  assert.equal(v.next_session_times, '4:00 pm PT · 7:00 pm ET · Friday 11:00 am AEDT');
  assert.equal(v.next_session_countdown_iso, '2026-12-18T00:00:00Z');
  assert.equal(v.next_session_ics_url, 'https://creators.example.com/w/event/7.ics');
  assert.match(v.next_session_google_calendar_url, /dates=20261218T000000Z\/20261218T013000Z/);
  assert.match(v.next_session_outlook_url, /startdt=2026-12-18T00%3A00%3A00.000Z/);
  assert.doesNotMatch(JSON.stringify(v), /[–—]/, 'no dashes in anything creators or registrants read');
});
test('zone labels: Sydney is AEST in winter, Brisbane never AEDT, Perth AWST', () => {
  const winter = new Date('2026-07-01T00:00:00Z'), summer = new Date('2026-12-18T00:00:00Z');
  assert.equal(dates.label('Australia/Sydney', winter), 'AEST'); assert.equal(dates.label('Australia/Sydney', summer), 'AEDT');
  assert.equal(dates.label('Australia/Brisbane', summer), 'AEST'); assert.equal(dates.label('Australia/Perth', summer), 'AWST');
  assert.equal(dates.label('America/Los_Angeles', summer), 'PT');
});
test('W10: the GHL copy panel for the fixture session', () => {
  const g = Object.fromEntries(dates.ghl(FIXTURE).map(x => [x.key, x.value]));
  assert.equal(g.masterclass_event_date__time, '12-17-2026 04:00 PM'); assert.equal(g.masterclass_event_date, 'December 17th');
  assert.equal(g.masterclass_event_time, '4 PM PT | 7 PM ET'); assert.equal(g.aifs_partner_workshop_date_month, '12'); assert.equal(g.aifs_partner_workshop_date_day, '17');
  assert.match(g['AddEvent link: start, end, timezone'], /start=2026-12-17 19:00:00, end=2026-12-17 20:30:00, timezone=America\/New_York/);
});
test('W8: the calendar file keeps its UID, raises SEQUENCE and never carries a join link', () => {
  const file = dates.ics({ ...FIXTURE, ics_sequence: 1, start: 0, starts_at: '2026-12-19T00:00:00Z' }, { PUBLIC_URL: 'https://creators.example.com' });
  assert.match(file, /UID:workshop-7@creators\.example\.com\r\n/); assert.match(file, /SEQUENCE:1\r\n/); assert.match(file, /METHOD:REQUEST/);
  assert.match(file, /DTSTART:20261219T000000Z/); assert.doesNotMatch(file, /zoom\.us|join_url|PERSONAL/);
});

test('workshop dates with a database', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'test_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
      if (server) await new Promise(resolve => server.close(resolve));
      if (pool) await pool.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      if (dir) {
        try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch { /* never started */ }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-wd-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool);
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'wd-key-'.repeat(5), ADMIN_PASSWORD: 'test-password', PUBLIC_URL: 'http://localhost' };
  const p = privacy(env), calls = [], meetings = new Map();
  const fetchZoom = async (url, opts) => {
    const u = new URL(url), json = (s, d) => new Response(d == null ? null : JSON.stringify(d), { status: s });
    calls.push({ method: opts.method, path: u.pathname });
    if (u.host === 'zoom.us') return json(200, { access_token: 'tok', expires_in: 3599 });
    const pth = u.pathname.replace('/v2', ''); let m;
    if (opts.method === 'POST' && /^\/users\/[^/]+\/meetings$/.test(pth)) { const id = 81000000000 + meetings.size; meetings.set(String(id), JSON.parse(opts.body)); return json(201, { id, uuid: 'u' + id, start_url: 'https://zoom.us/s/' + id, join_url: 'https://zoom.us/j/' + id }); }
    if (opts.method === 'PATCH' && (m = /^\/meetings\/(\d+)$/.exec(pth))) { meetings.set(m[1], { ...meetings.get(m[1]), ...JSON.parse(opts.body) }); return json(204); }
    if (opts.method === 'POST' && (m = /^\/meetings\/(\d+)\/registrants$/.exec(pth))) return json(201, { id: +m[1], registrant_id: 'r' + calls.length, join_url: `https://zoom.us/w/${m[1]}?tk=P${calls.length}` });
    return json(404, { code: 1001 });
  };
  const system = { pool, privacy: p, env, log: () => {}, fetch: fetchZoom };
  server = await createServer({ pool, env, log: () => {} });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); await server.system?.initial;
  server.system.fetch = fetchZoom;
  const base = `http://127.0.0.1:${server.address().port}`;
  const store = new Store(pool, p, env);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const count = async (sql, v) => Number((await row(sql, v)).n);
  const patches = () => calls.filter(c => c.method === 'PATCH').length;
  await platform.integrations.save(system, 'zoom', { account_id: 'acc', client_id: 'cid', client_secret: 'cs-secret', webhook_secret: HOOK, host_user: 'host@example.test' });
  await platform.integrations.toggle(system, 'zoom', true);
  const tpl = async (body, subject) => Number((await row('INSERT INTO message_templates(name,channel,subject,body) VALUES($1,$2,$3,$4) RETURNING id', ['t', 'email', subject, body])).id);
  const confirm = await tpl('Hi {{first_name}}, {{workshop_title}} starts {{workshop_start}}. {{join_url}}', 'Confirmed'), reminder = await tpl('Soon {{first_name}}', 'Reminder');
  const local = ms => { const [date, time] = zoom.localStart(new Date(Date.now() + ms), TZ).split('T'); return { date, time: time.slice(0, 5), timezone: TZ }; };

  // Three creators: one onboarded with a recent counted click, one never onboarded, one onboarded with no click.
  const mk = async n => (await store.approve((await store.apply(cleanApplication({ first_name: 'W' + n, last_name: 'Creator', email: `wd${n}@example.test`, phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: `https://instagram.com/wd${n}`, audience: '1k to 10k' }] }), 'ip')).id)).creator;
  const [onboarded, fresh, quiet] = [await mk(1), await mk(2), await mk(3)];
  await pool.query('UPDATE creators SET agreement_accepted_at=now() WHERE id=ANY($1)', [[onboarded.id, quiet.id]]);
  await pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,ts) VALUES($1,'c1','ip','ua','{}',now()-interval '3 days'),($2,'c2','ip','ua','{}',now()-interval '3 days')", [onboarded.id, fresh.id]);

  const slug = await links.liveSlug(pool, onboarded.id), linkBefore = links.urlFor(env, await links.settings(pool), slug);
  const id = await workshops.save(system, null, { title: 'Creator workshop', zoom_kind: 'meeting', ...local(3 * DAY), duration_minutes: '60', zoom_sends_emails: 'no', confirmation_template_id: String(confirm),
    display_zones: 'America/Los_Angeles,America/New_York,Australia/Sydney' });
  await workshops.schedule(system, id); await workshops.setOpen(system, id, true);
  await workshops.saveReminder(system, id, { channel: 'email', template_id: String(reminder), minutes_before: '60' });
  const regs = [];
  for (const n of [1, 2]) regs.push(await workshops.register(system, { workshopId: id, email: `wd-reg${n}@example.test`, first_name: 'Reg' + n, last_name: 'Person', phone: '0400000' + n + '00', consent: true }));
  await pool.query("UPDATE workshop_registrants SET created_at=now()-interval '5 days' WHERE workshop_id=$1", [id]);
  const original = await row('SELECT * FROM workshops WHERE id=$1', [id]);

  await t.test('W2, W4: a reschedule PATCHes Zoom once, bumps the sequence, cancels reminders, tells each registrant and each eligible creator once, and writes history', async () => {
    await workshops.reminders(system, new Date(+original.starts_at - 59 * 60000));
    assert.equal(await count("SELECT count(*) n FROM messages WHERE idempotency_key LIKE $1 AND status='queued'", [`ws:${id}:rem:%`]), 2);
    const before = patches(), when = local(4 * DAY), preview = await dates.preview(system, id, when);
    assert.equal(preview.changed, true); assert.equal(preview.registrants, 2); assert.equal(preview.creators, 1, 'only the onboarded creator with a click in 90 days');
    assert.match(preview.zoom_note, /Zoom may send its own update email/);
    const out = await dates.reschedule(system, id, when, 'owner');
    assert.equal(out.changed, true); assert.equal(patches() - before, 1, 'one Zoom PATCH');
    const w = await row('SELECT * FROM workshops WHERE id=$1', [id]);
    assert.equal(w.ics_sequence, 1); assert.notEqual(+w.starts_at, +original.starts_at);
    assert.equal(await count("SELECT count(*) n FROM messages WHERE idempotency_key LIKE $1 AND status='cancelled'", [`ws:${id}:rem:%`]), 2, 'queued reminders cancelled');
    assert.equal(await count("SELECT count(*) n FROM messages WHERE audience='contact' AND idempotency_key LIKE $1", [`ws:${id}:moved:%`]), 2, 'registrant.time_changed, one each');
    assert.equal(await count("SELECT count(*) n FROM messages WHERE audience='creator' AND idempotency_key LIKE $1", [`ws:${id}:moved:%:c:%`]), 1, 'creator.workshop_changed, onboarded and active only');
    assert.equal((await row("SELECT creator_id FROM messages WHERE idempotency_key LIKE $1", [`ws:${id}:moved:%:c:%`])).creator_id, onboarded.id);
    const hist = await row("SELECT * FROM config_changes WHERE entity='workshop' AND entity_id=$1 ORDER BY id DESC", [id]);
    assert.equal(hist.before.ics_sequence, 0); assert.equal(hist.after.ics_sequence, 1); assert.equal(hist.after.registrants_told, 2); assert.equal(hist.after.creators_told, 1);
    assert.equal(links.urlFor(env, await links.settings(pool), slug), linkBefore, 'W4: creator link URLs are the same');
    const redirect = await fetch(`${base}/c/${slug}`, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36', 'x-real-ip': '9.9.9.9' } });
    assert.match(redirect.headers.get('location'), new RegExp(`^/w/${slug}\\?`));
  });
  await t.test('W3, W8: the next request shows the new time with no restart, and the calendar file has the same UID and SEQUENCE 1', async () => {
    const w = await row('SELECT * FROM workshops WHERE id=$1', [id]), v = dates.values(w);
    const page = await (await fetch(`${base}/w/${slug}`)).text();
    assert.ok(page.includes(v.next_session_date_long) && page.includes(v.next_session_times), 'the public page carries the new date and times');
    // money.md B3 / workshops-links.md B7: the form books this session, so the guest becomes its registrant and gets the Zoom link.
    assert.match(page, new RegExp(`name="workshop_id" value="${id}"`)); assert.match(page, /We email you the Zoom link/);
    const file = await (await fetch(`${base}/w/event/${id}.ics`)).text();
    assert.match(file, /UID:workshop-\d+@localhost/); assert.match(file, /SEQUENCE:1/); assert.match(file, new RegExp(`DTSTART:${w.starts_at.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`));
    assert.equal((await fetch(`${base}/w/event/99999.ics`)).status, 404);
  });
  await t.test('W6, W7: the same time again does nothing; a double submit of a new time sends one set', async () => {
    const same = local(4 * DAY), w = await row('SELECT * FROM workshops WHERE id=$1', [id]);
    const [d, tm] = zoom.localStart(w.starts_at, TZ).split('T'), before = patches(), mail = await count('SELECT count(*) n FROM messages');
    assert.deepEqual(await dates.reschedule(system, id, { date: d, time: tm.slice(0, 5), timezone: TZ }), { changed: false });
    assert.equal(patches(), before, 'no Zoom call'); assert.equal(await count('SELECT count(*) n FROM messages'), mail, 'no email'); void same;
    const next = local(5 * DAY), [a, b] = await Promise.all([dates.reschedule(system, id, next), dates.reschedule(system, id, next)]);
    assert.equal([a, b].filter(x => x.changed).length >= 1, true);
    assert.equal(patches() - before, 1, 'one PATCH for two submits'); assert.equal((await row('SELECT ics_sequence FROM workshops WHERE id=$1', [id])).ics_sequence, 2);
    const keys = (await pool.query("SELECT idempotency_key FROM messages WHERE idempotency_key LIKE $1", [`ws:${id}:moved:%`])).rows.map(r => r.idempotency_key);
    assert.equal(new Set(keys).size, keys.length); assert.equal(keys.filter(k => !k.includes(':c:')).length, 4, 'two registrants, told for each of the two real moves');
    assert.equal(await count("SELECT count(*) n FROM config_changes WHERE entity='workshop' AND entity_id=$1", [id]), 2);
    // GAPS: the console form with both boxes unticked moves the session and tells no one.
    const quiet = local(7 * DAY), told = await count("SELECT count(*) n FROM messages WHERE idempotency_key LIKE $1", [`ws:${id}:moved:%`]);
    assert.equal((await dates.reschedule(system, id, { ...quiet, tell_form: '1' })).changed, true);
    assert.equal(await count("SELECT count(*) n FROM messages WHERE idempotency_key LIKE $1", [`ws:${id}:moved:%`]), told, 'unticked boxes send nothing');
  });
  await t.test('W11: the reminder is queued once at the new time and not at the old one', async () => {
    const w = await row('SELECT * FROM workshops WHERE id=$1', [id]);
    assert.equal((await workshops.reminders(system, new Date(+original.starts_at - 59 * 60000))).queued, 0, 'nothing at the old time');
    assert.equal((await workshops.reminders(system, new Date(+w.starts_at - 59 * 60000))).queued, 2);
    assert.equal((await workshops.reminders(system, new Date(+w.starts_at - 58 * 60000))).queued, 0, 'once');
  });
  await t.test('computed values: a reschedule changes every creator page and the custom values together', async () => {
    const type = await row("INSERT INTO workshop_types(slug,name) VALUES('wd-series','WD series') RETURNING id");
    await pool.query('UPDATE workshops SET workshop_type_id=$2 WHERE id=$1', [id, type.id]);
    cv.invalidate(pool, 'all');
    const read = async () => (await cv.context(pool, { workshopTypeId: type.id })).types['wd-series'].computed;
    const before = await read();
    await dates.reschedule(system, id, local(8 * DAY));
    const after = await read(), w = await row('SELECT * FROM workshops WHERE id=$1', [id]);
    assert.notDeepEqual(after, before);
    for (const [k, v] of Object.entries(dates.values(w))) assert.equal(after[k], v, k);
    const page = await (await fetch(`${base}/w/${slug}`)).text();
    assert.ok(page.includes(dates.values(w).next_session_times));
    const other = await links.liveSlug(pool, quiet.id), page2 = await (await fetch(`${base}/w/${other}`)).text();
    assert.ok(page2.includes(dates.values(w).next_session_times), 'every creator page shows the same time');
  });
  await t.test('W9: Zoom reporting a different start raises an owner alert and leaves our time alone; our own echo does not', async () => {
    const w = await row('SELECT * FROM workshops WHERE id=$1', [id]);
    const sign = body => { const ts = Math.floor(Date.now() / 1000); return { 'x-zm-request-timestamp': String(ts), 'x-zm-signature': 'v0=' + crypto.createHmac('sha256', HOOK).update(`v0:${ts}:${body}`).digest('hex') }; };
    const hook = start => { const raw = JSON.stringify({ event: 'meeting.updated', event_ts: Date.now() + Math.random(), payload: { object: { id: w.zoom_id, start_time: start } } }); return zoom.webhook(system, { headers: sign(raw), raw: Buffer.from(raw) }); };
    const alerts = () => count("SELECT count(*) n FROM owner_alerts WHERE idempotency_key LIKE $1", [`zoom-time:${id}:%`]);
    assert.equal((await hook(new Date(w.starts_at).toISOString())).status, 200); assert.equal(await alerts(), 0, 'matching time: no alert');
    assert.equal((await hook(new Date(+w.starts_at + 3600000).toISOString())).status, 200); assert.equal(await alerts(), 1);
    assert.equal(+(await row('SELECT starts_at FROM workshops WHERE id=$1', [id])).starts_at, +w.starts_at, 'our time is unchanged until the owner accepts');
  });
  await t.test('W5: after a Zoom PATCH the stored personal join link still opens the meeting', { skip: 'Needs the real Zoom sandbox. Launch blocker.' }, () => {});
  await t.test('bad input: an invalid zone, a past time and a missing date are refused', async () => {
    for (const bad of [{ date: '2020-01-01', time: '10:00', timezone: TZ }, { date: '2030-02-30', time: '10:00', timezone: TZ }, { date: '', time: '', timezone: TZ }, { date: '2030-01-01', time: '10:00', timezone: 'Mars/Base' }])
      await assert.rejects(dates.reschedule(system, id, bad), e => e.status === 400, JSON.stringify(bad));
  });
});

test('workshop views: the reschedule page has no section explainers, and the GHL values are a copy table with no explainer line', () => {
  const V = require('../apps/admin-portal/backend/workshop-dates-views');
  const w = { id: 7, title: 'Free live workshop' }, f = { date: '2030-01-02', time: '19:00', timezone: 'Australia/Brisbane' };
  const preview = { changed: true, old: 'Thu 1 Jan', new: 'Fri 2 Jan', registrants: 3, creators: 2, zoom_note: 'Zoom may send its own update email to registrants. That cannot be switched off.' };
  const page = V.reschedulePage(w, f, preview, 'c');
  assert.doesNotMatch(page, /Pick the new date and time|<div class="st-h"><h2>[^<]*<\/h2><p>|<b>[^<]*<\/b><small>/);
  assert.match(page, /<p class="v-ghln">Zoom may send its own update email/, 'the Zoom note is one plain line');
  const ghl = V.ghlPage(w, [{ key: 'masterclass_event_date', value: 'December 18th' }], new Set(), 'c', false);
  assert.doesNotMatch(ghl, /never writes to GHL|class="st-chk"/);
  assert.match(ghl, /<div class="v-row v-gv v-hd"><span>Field<\/span><span>Value<\/span>/);
  assert.match(ghl, /data-copy="December 18th">Copy<\/button><form[^>]*class="inl"/, 'Copy and Pasted sit on one line');
});
