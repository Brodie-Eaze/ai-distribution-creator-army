// Workshop funnel (docs/attribution/WORKSHOP-FUNNEL.md, TEST-PLAN sections F, G, H, O): creator pages, registration,
// the journey, messaging adapters and webhooks, alerts. Zoom, Postmark and Twilio are fakes behind system.fetch and a
// patched global fetch: nothing leaves the process, and any call to a GoHighLevel host fails the test.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate, transaction } = require('../backend/lib/db');
const { privacy, signSession } = require('../backend/lib/security');
const { Store } = require('../backend/lib/store');
const { cleanApplication } = require('../backend/lib/input');
const platform = require('../backend/lib/platform');
const zoom = require('../backend/lib/zoom');
const workshops = require('../backend/lib/workshops');
const funnels = require('../backend/lib/funnels');
const links = require('../backend/lib/links');
const wf = require('../backend/lib/workflows');
const funnel = require('../backend/engine/funnel');
const adapters = require('../backend/engine/messaging/adapters');
const hooks = require('../backend/engine/messaging/webhooks');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

const TZ = 'Australia/Brisbane', MIN = 60000, DAY = 86400000;
const GHL = /(^|\.)(leadconnectorhq\.com|gohighlevel\.com|msgsndr\.com)$/;

test('workshop funnel', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'wsf_' + crypto.randomBytes(8).toString('hex'), realFetch = globalThis.fetch;
  t.after(async () => {
    globalThis.fetch = realFetch;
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-wsf-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool); await migrate(pool);

  // Every outbound request in this test lands here. GoHighLevel hosts fail loudly (T-G15).
  const calls = [], ghlCalls = [];
  let zoomReg = 0, zoomDown = 0, pm = null, tw = null;
  const fakeFetch = async (url, opts = {}) => {
    const u = new URL(url), json = (status, data) => new Response(data == null ? null : JSON.stringify(data), { status });
    if (GHL.test(u.hostname)) { ghlCalls.push(u.host); throw new Error('GoHighLevel call'); }
    calls.push({ host: u.host, path: u.pathname, opts });
    if (u.host === 'zoom.us') return json(200, { access_token: 'tok', expires_in: 3599, api_url: 'https://api.zoom.us' });
    if (u.host === 'api.zoom.us') {
      const p = u.pathname.replace('/v2', '');
      if (opts.method === 'POST' && /^\/users\/[^/]+\/meetings$/.test(p)) return json(201, { id: 9000 + calls.length, uuid: 'u==', join_url: 'https://zoom.us/j/1' });
      if (opts.method === 'POST' && /\/registrants$/.test(p)) {
        if (zoomDown) { zoomDown--; return json(503, null); }
        zoomReg++; return json(201, { registrant_id: 'r' + zoomReg, join_url: `https://zoom.us/w/1?tk=PERSONAL${zoomReg}` });
      }
      return json(204, null);
    }
    if (u.host === 'api.postmarkapp.com') return pm ? pm(opts) : json(200, { MessageID: 'pm-' + calls.length, ErrorCode: 0 });
    if (u.host === 'api.twilio.com') return tw ? tw(opts) : json(201, { sid: 'SM' + calls.length });
    return realFetch(url, opts);
  };
  globalThis.fetch = (url, opts) => new URL(url).hostname === '127.0.0.1' ? realFetch(url, opts) : fakeFetch(url, opts);

  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'funnel-key-'.repeat(4), ADMIN_PASSWORD: 'test-password', PUBLIC_URL: 'http://localhost',
    GHL_HOOK: 'https://services.leadconnectorhq.com/hooks/apply', GHL_WORKSHOP_HOOK: 'https://services.leadconnectorhq.com/hooks/register',
    GHL_APPROVED_HOOK: 'https://services.leadconnectorhq.com/hooks/approved', WORKSHOP_URL: 'https://workshop.gohighlevel.com/page' };
  const logs = [], p = privacy(env), system = { pool, privacy: p, env, log: l => logs.push(l), fetch: fakeFetch };
  const store = new Store(pool, p, env);
  system.store = store;
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const n = async (sql, v) => Number((await row(sql, v)).n);
  const approve = async (first, email) => (await store.approve((await store.apply(cleanApplication({ first_name: first, last_name: 'Creator', email, phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: `https://instagram.com/${email.split('@')[0]}`, audience: '1k to 10k' }] }), 'ip')).id)).creator;
  const local = ms => { const [date, time] = zoom.localStart(new Date(Date.now() + ms), TZ).split('T'); return { date, time: time.slice(0, 5), timezone: TZ }; };

  await platform.integrations.save(system, 'zoom', { account_id: 'acc', client_id: 'cid', client_secret: 'zs', webhook_secret: 'zw', host_user: 'host@example.test' });
  await platform.integrations.toggle(system, 'zoom', true);
  const typeId = Number((await row("INSERT INTO workshop_types(slug,name) VALUES('intro','AI intro') RETURNING id")).id);
  const session = async (ms, extra = {}) => {
    const id = await workshops.save(system, null, { title: 'AI intro', zoom_kind: 'meeting', ...local(ms), duration_minutes: '60', zoom_sends_emails: 'no', journey: 'yes', ...extra });
    await pool.query('UPDATE workshops SET workshop_type_id=$2 WHERE id=$1', [id, typeId]);
    await workshops.schedule(system, id); await workshops.setOpen(system, id, true);
    return id;
  };
  const early = await approve('<b>Ann</b>', 'ann@example.test');
  const page = blocks => ({ seo: { title: 'Free AI workshop', description: 'Free workshop' }, blocks });
  const hero = { id: 'h', type: 'hero', heading: '{{creator.display_name}} invites you', subheading: 'Next: {{session.next.day}} at {{session.next.time}}', button_label: 'Save my seat', button_target: 'form' };
  const form = { id: 'f', type: 'form', button_label: 'Save my seat', show_sessions: true, success: 'next_step' };
  const tmpl = await funnels.create(pool, { name: 'Intro page', slug: 'intro-page' });
  const tstep = await funnels.addStep(pool, tmpl.id, { slug: 'start', kind: 'page' });
  const tvar = (await funnels.get(pool, tmpl.id)).steps[0].variants[0];
  await funnels.update(pool, tmpl.id, { workshop_type_id: String(typeId) });

  await t.test('T-F15 currency lint: a type page with a price is refused unless the owner gives a reason', async () => {
    await funnels.saveDraft(pool, tmpl.id, tvar.id, page([{ ...hero, subheading: 'Seats are $6,997 AUD' }, form]));
    const e = await funnels.publish(pool, tmpl.id).catch(x => x);
    assert.ok(e.errors?.some(x => /no price/.test(x.message)));
    await funnels.saveDraft(pool, tmpl.id, tvar.id, page([hero, form]));
    assert.ok((await funnels.publish(pool, tmpl.id)).versions.length);
    assert.ok(tstep.id);
  });

  let sess, ann;
  await t.test('T-F01..F06 provisioning: one page per creator per type, idempotent, new type reaches earlier creators, smoke check queued', async () => {
    assert.equal(await n('SELECT count(*) AS n FROM creator_pages WHERE creator_id=$1', [early.id]), 1, 'publishing the type template gave the earlier creator a page');
    ann = await approve('Annie', 'annie@example.test');
    assert.equal(await n('SELECT count(*) AS n FROM creator_pages WHERE creator_id=$1 AND workshop_type_id=$2', [ann.id, typeId]), 1);
    assert.equal(await n("SELECT count(*) AS n FROM jobs WHERE kind='funnel_smoke' AND key=$1", [`smoke:${ann.id}`]), 1);
    assert.equal(await transaction(pool, db => funnel.provision(db, ann.id)), 0, 'a second run makes nothing');
    assert.equal(await transaction(pool, db => funnel.provisionAll(db)), 0);
    assert.equal(await n('SELECT count(*) AS n FROM creator_pages'), 2);
    // R-F02: the default tracked link points at the page.
    const slug = await links.liveSlug(pool, ann.id), link = await links.findLink(pool, ann.id, null);
    assert.match(await links.destination(system, { creator: ann, slug, link, utm: {}, cid: 'c'.repeat(43) }), new RegExp(`^/j/${slug}(\\?|$)`));
  });

  await t.test('T-F06 smoke: empty schedule still renders the notify form; a broken page raises a business alert', async () => {
    await funnel.smokeJob({ data: { creator_id: ann.id } }, system);
    assert.equal(await n("SELECT count(*) AS n FROM owner_alerts WHERE idempotency_key LIKE 'smoke:%'"), 0);
    await pool.query('UPDATE creator_pages SET enabled=false WHERE creator_id=$1', [early.id]);
    assert.equal((await funnel.render(system, { creatorRef: await links.liveSlug(pool, early.id), record: false })).status, 404);
    await pool.query('UPDATE creator_pages SET enabled=true WHERE creator_id=$1', [early.id]);
  });

  await t.test('review 11: a paused creator, or one not onboarded while onboarding is required, has no workshop page and takes no sign-ups', async () => {
    const slug = await links.liveSlug(pool, early.id), status = async () => (await funnel.render(system, { creatorRef: slug, record: false })).status;
    assert.equal(await status(), 200);
    await pool.query('UPDATE creators SET paused_at=now() WHERE id=$1', [early.id]);
    assert.equal(await status(), 404, 'paused from Links control');
    const quiz = (await row('SELECT quiz_passed_at FROM creators WHERE id=$1', [early.id])).quiz_passed_at;
    try {
      await assert.rejects(funnel.register(system, { creatorRef: slug, typeSlug: 'intro', ip: 'iphash', query: new URLSearchParams(), body: {} }), e => e.status === 404, 'no sign-ups either');
      await pool.query('UPDATE creators SET paused_at=NULL WHERE id=$1', [early.id]);
      await links.saveSettings(pool, 'owner', { require_onboarding: 'on' });
      await pool.query('UPDATE creators SET quiz_passed_at=NULL WHERE id=$1', [early.id]);
      assert.equal(await status(), 404, 'not onboarded while required');
      await pool.query('UPDATE creators SET quiz_passed_at=now() WHERE id=$1', [early.id]);
      assert.equal(await status(), 200, 'onboarded (no published agreement to sign here)');
    } finally {
      await pool.query('UPDATE creators SET paused_at=NULL,quiz_passed_at=$2 WHERE id=$1', [early.id, quiz]);
      await links.saveSettings(pool, 'owner', { require_onboarding: 'off' });
    }
  });

  let wfId;
  await t.test('F4 journey switch: refused until a published journey workflow exists; that workflow cannot be paused while a session uses it', async () => {
    const e = await workshops.save(system, null, { title: 'AI intro', zoom_kind: 'meeting', ...local(DAY), duration_minutes: '60', zoom_sends_emails: 'no', journey: 'yes' }).catch(x => x);
    assert.equal(e.status, 409); assert.match(e.publicMessage || e.message, /Publish the Workshop journey workflow first/);
    const plain = await workshops.save(system, null, { title: 'AI intro', zoom_kind: 'meeting', ...local(DAY), duration_minutes: '60', zoom_sends_emails: 'no' });
    assert.equal((await workshops.save(system, plain, { journey: 'yes' }).catch(x => x)).status, 409, 'switching an existing session on is refused too');
    await wf.seedSystem(pool);
    wfId = Number((await row("SELECT id FROM workflows WHERE sys='workshop_journey'")).id);
    assert.equal((await workshops.save(system, plain, { journey: 'yes' }).catch(x => x)).status, 409, 'a draft journey workflow is not enough');
    assert.deepEqual((await wf.publish(pool, wfId, { confirm: true })).errors, []);
    await workshops.save(system, plain, { journey: 'yes' });
    assert.equal((await wf.setStatus(pool, wfId, 'pause').catch(x => x)).status, 409, 'pausing would leave the session silent');
    // Review 15 Dec: republishing it with the journey setting off would leave the session silent too.
    const draft = (await row('SELECT draft FROM workflows WHERE id=$1', [wfId])).draft, live = (await row('SELECT version FROM workflows WHERE id=$1', [wfId])).version;
    await wf.saveDraft(pool, wfId, { def: { ...draft, settings: { ...draft.settings, journey: false } } });
    assert.equal((await wf.publish(pool, wfId, { confirm: true }).catch(x => x)).status, 409, 'a republish without the journey setting is refused');
    assert.equal((await row('SELECT version FROM workflows WHERE id=$1', [wfId])).version, live, 'the journey version stays live');
    await wf.saveDraft(pool, wfId, { def: draft });
    await pool.query("UPDATE workshops SET status='cancelled' WHERE id=$1", [plain]);
    await wf.setStatus(pool, wfId, 'pause'); await wf.setStatus(pool, wfId, 'resume');
  });

  await t.test('T-F10..F16 render: name and sessions from the schedule, escaped, session zone and datetime, notify form when empty', async () => {
    const slug = await links.liveSlug(pool, early.id);
    let out = await funnel.render(system, { creatorRef: slug, record: false });
    assert.equal(out.status, 200);
    assert.match(out.html, /name="session_id" value="none"/, 'no sessions: notify form');
    assert.ok(!out.html.includes('<b>Ann</b>') && out.html.includes('&lt;b&gt;Ann&lt;/b&gt; invites you'), 'creator name escaped');
    sess = await session(2 * DAY);
    const full = await session(3 * DAY, { capacity: '1' });
    await pool.query("INSERT INTO workshop_registrants(workshop_id,contact_id,status) VALUES($1,(SELECT id FROM contacts LIMIT 1),'registered')", [full]).catch(() => null);
    out = await funnel.render(system, { creatorRef: slug, record: false });
    const w = await row('SELECT * FROM workshops WHERE id=$1', [sess]);
    assert.ok(out.html.includes(`value="${sess}"`) && out.html.includes(`<time datetime="${w.starts_at.toISOString()}">`));
    assert.match(out.html, /AEST/, 'time in the session zone');
    assert.match(out.html, /src="\/funnel\.js"/);
    assert.ok(!/\{\{/.test(out.html), 'every tag resolved');
    // Retired slug still resolves; an unknown creator is a 404.
    assert.equal((await funnel.render(system, { creatorRef: 'nobody-here', record: false })).status, 404);
    assert.equal((await funnel.render(system, { creatorRef: early.code, record: false })).status, 200);
    // R-F12: past the owner cutoff the session drops off.
    await platform.settings.save(pool, { funnel_cutoff_minutes: '1440' });
    assert.ok(!(await funnel.render(system, { creatorRef: slug, record: false, now: new Date(+w.starts_at - 23 * 3600000) })).html.includes(`value="${sess}"`));
    await platform.settings.save(pool, { funnel_cutoff_minutes: '0' });
  });

  const tokenFor = async (creator, k) => {
    const html = (await funnel.render(system, { creatorRef: await links.liveSlug(pool, creator.id), record: false, query: new URLSearchParams(k ? { k } : {}) })).html;
    return /name="ca_v" value="([^"]+)"/.exec(html)[1];
  };
  const submit = async (creator, body) => funnel.register(system, { creatorRef: await links.liveSlug(pool, creator.id), typeSlug: 'intro', ip: 'iphash', query: new URLSearchParams(),
    body: { first_name: 'Kim', last_name: 'Lee', email: 'kim@example.test', mobile: '0400 111 222', session_id: String(sess), email_consent: 'on', visitor_tz: TZ, ca_v: await tokenFor(creator), ...body } });

  await t.test('T-F20..F26 registration validation: errors re-render with typed values, token, E.164, consent required', async () => {
    let out = await submit(ann, { email: 'not-an-email', first_name: 'Kimmy' });
    assert.equal(out.status, 400); assert.match(out.html, /Enter a valid email address/); assert.match(out.html, /value="Kimmy"/);
    out = await submit(ann, { email_consent: '' });
    assert.equal(out.status, 400); assert.match(out.html, /Tick the box/);
    out = await submit(ann, { ca_v: 'forged' });
    assert.equal(out.status, 400); assert.match(out.html, /expired/);
    const stale = signSession({ role: 'jv', c: String(ann.id), p: '1', t: String(typeId), v: '1', k: null, cid: 'x' }, env.HMAC_KEY, Date.now() - 13 * 3600000);
    assert.equal((await submit(ann, { ca_v: stale })).status, 400, 'a token over 12 hours old is refused');
    out = await submit(ann, { session_id: '999999' });
    assert.match(out.html, /Choose a session/);
    out = await submit(ann, { mobile: '12', sms_consent: 'on' });
    assert.match(out.html, /valid mobile/);
    assert.equal(funnel.e164('0400 123 456', TZ), '+61400123456');
    assert.equal(funnel.e164('(212) 555-0100', 'America/New_York'), '+12125550100');
    assert.equal(funnel.e164('+44 7700 900123', null), '+447700900123');
    assert.equal(funnel.e164('12', null), null);
    assert.equal(await n('SELECT count(*) AS n FROM registrations'), 0, 'nothing saved for a refused form');
  });

  let kimContact;
  await t.test('T-F20 T-F30 registration: Zoom registrant once, link encrypted, consent per channel, ledger source funnel, never GHL', async () => {
    const out = await submit(ann, {});
    assert.equal(out.status, 200); assert.match(out.html, /booked in/);
    const g = await row('SELECT * FROM workshop_registrants WHERE workshop_id=$1', [sess]);
    assert.equal(g.status, 'registered'); assert.ok(g.join_url_enc && !g.join_url_enc.includes('PERSONAL'));
    kimContact = Number(g.contact_id);
    assert.equal(await n("SELECT count(*) AS n FROM events WHERE type='zoom.connected' AND contact_id=$1", [kimContact]), 1);
    assert.deepEqual((await pool.query('SELECT channel,action,wording_version FROM consent_records WHERE contact_id=$1 ORDER BY id', [kimContact])).rows,
      [{ channel: 'email', action: 'granted', wording_version: 'email-v1' }], 'SMS box left unticked: no SMS consent');
    assert.equal((await row('SELECT sms_consent_at FROM contacts WHERE id=$1', [kimContact])).sms_consent_at, null);
    const reg = await row('SELECT * FROM registrations WHERE id=$1', [g.registration_id]);
    assert.ok(reg.funnel_version_id);
    const led = await row("SELECT data FROM attribution_ledger WHERE type='signup.received' ORDER BY id DESC LIMIT 1").catch(() => null);
    if (led) { assert.equal(led.data.source, 'funnel'); assert.equal(Number(led.data.template_version), Number(reg.funnel_version_id)); }
    // Dedupe: the same person and session again makes no second Zoom registrant.
    const before = zoomReg;
    assert.equal((await submit(ann, {})).status, 200);
    assert.equal(zoomReg, before); assert.equal(await n('SELECT count(*) AS n FROM workshop_registrants WHERE workshop_id=$1', [sess]), 1);
  });

  await t.test('T-F31 Zoom down: the row stays pending, the job retries, then confirms; giving up raises an alert', async () => {
    zoomDown = 1;
    const out = await submit(ann, { email: 'lee@example.test', sms_consent: 'on', mobile: '0400 222 333' });
    assert.equal(out.status, 200); assert.match(out.html, /shortly/);
    const g = await row("SELECT * FROM workshop_registrants WHERE workshop_id=$1 AND status='pending'", [sess]);
    assert.ok(g && g.zoom_error);
    assert.equal(await n("SELECT count(*) AS n FROM jobs WHERE kind='zoom_register' AND key=$1", [`zr:${g.id}`]), 1);
    await workshops.jobHandlers.zoom_register({ data: { registrant_id: g.id }, attempts: 1 }, system);
    assert.equal((await row('SELECT status FROM workshop_registrants WHERE id=$1', [g.id])).status, 'registered');
    assert.deepEqual((await pool.query("SELECT channel FROM consent_records WHERE contact_id=$1 AND action='granted' ORDER BY id", [g.contact_id])).rows.map(r => r.channel), ['email', 'sms']);
    // Exhausted retries: owner alert.
    zoomDown = 99;
    const x = await submit(ann, { email: 'max@example.test' });
    const gx = await row("SELECT id FROM workshop_registrants WHERE workshop_id=$1 AND status='pending'", [sess]);
    await workshops.jobHandlers.zoom_register({ data: { registrant_id: gx.id }, attempts: platform.MAX_ATTEMPTS }, system).catch(() => null);
    zoomDown = 0;
    assert.ok(x.status === 200);
    assert.equal(await n("SELECT count(*) AS n FROM owner_alerts WHERE idempotency_key=$1", [`zoom-gaveup:${gx.id}`]), 1);
    assert.equal(calls.filter(c => c.path.endsWith('/meetings')).every(c => { const b = JSON.parse(c.opts.body); return b.settings.registrants_confirmation_email === false && b.settings.registrants_email_notification === false; }), true, 'Zoom emails off for journey sessions');
  });

  const runOf = async contact => row(`SELECT r.* FROM workflow_runs r WHERE r.workflow_id=$1 AND r.contact_id=$2 ORDER BY id DESC LIMIT 1`, [wfId, contact]);
  const msgs = async (like) => (await pool.query('SELECT * FROM messages WHERE idempotency_key LIKE $1 ORDER BY id', [like])).rows;

  await t.test('T-G1..G6 journey: confirmation waits for the link, transactional, then parks for the day before', async () => {
    await wf.pass(system);
    const r = await runOf(kimContact);
    assert.equal(r.status, 'waiting');
    const confirm = await msgs(`wf:${r.id}:confirm`);
    assert.equal(confirm.length, 1);
    assert.equal(confirm[0].transactional, true); assert.equal(confirm[0].marketing, false); assert.equal(confirm[0].track_links, true);
    const body = JSON.parse(p.decrypt(confirm[0].payload_enc, 'messages.payload_enc')).body;
    assert.match(body, /PERSONAL\d/, 'the join link is in the confirmation');
    assert.equal(await n(`SELECT count(*) AS n FROM messages WHERE idempotency_key LIKE $1`, [`wf:${r.id}:confirm_sms%`]), 0, 'no SMS without SMS consent');
    assert.equal(r.waiting.step, 'day_wait');
    assert.equal(await n("SELECT count(*) AS n FROM messages WHERE idempotency_key LIKE $1", [`ws:${sess}:confirm:%`]), 0, 'no template confirmation on a journey session');
  });

  await t.test('T-G7 reschedule: one new-time message, the run keeps waiting on the new time', async () => {
    const r0 = await runOf(kimContact);
    const when = local(4 * DAY);
    await workshops.save(system, sess, { ...when, confirm: 'on' });
    await workshops.save(system, sess, { ...when, confirm: 'on' });
    const moved = await msgs(`ws:${sess}:moved:%`);
    assert.ok(moved.length, 'workshop-dates sends the new time from its notice template');
    assert.equal(moved.filter(m => m.channel === 'email' && m.contact_id === String(kimContact)).length, 1, JSON.stringify(moved.map(m => [m.idempotency_key, m.contact_id])));
    assert.ok(moved.every(m => m.transactional));
    await wf.pass(system);
    const r = await runOf(kimContact);
    assert.equal(r.id, r0.id); assert.equal(r.status, 'waiting');
    const w = await row('SELECT starts_at FROM workshops WHERE id=$1', [sess]);
    assert.equal(+new Date(r.waiting.at), +w.starts_at - DAY, 'parked for the day before the new time');
  });

  await t.test('T-G8 day before and hour before: due sends go; a late one is skipped as stale', async () => {
    const w = await row('SELECT starts_at FROM workshops WHERE id=$1', [sess]), r = await runOf(kimContact);
    await pool.query("UPDATE workflow_runs SET wake_at=now() WHERE id=$1", [r.id]);
    await wf.pass(system, { now: new Date(+w.starts_at - DAY + MIN) });
    assert.equal((await msgs(`wf:${r.id}:day_before`)).length, 1);
    // The run reaches the hour-before email 3 hours late: past its 120 minute stale time, skipped.
    await pool.query("UPDATE workflow_runs SET wake_at=now() WHERE id=$1", [r.id]);
    await wf.pass(system, { now: new Date(+w.starts_at - 60 * MIN + 180 * MIN) });
    assert.equal((await msgs(`wf:${r.id}:hour_email`)).length, 0);
    assert.equal(await n("SELECT count(*) AS n FROM workflow_log WHERE run_id=$1 AND outcome='skipped_stale'", [r.id]) >= 1, true);
  });

  await t.test('T-G9 handover: attended guests go to the sales queue, nothing to GHL', async () => {
    const r = await runOf(kimContact);
    await platform.events.emit(pool, { type: 'attendance.recorded', dedupeKey: `att:test:${kimContact}`, contactId: kimContact, data: { workshop_id: sess } });
    await pool.query("UPDATE workflow_runs SET wake_at=now() WHERE id=$1", [r.id]);
    await wf.pass(system, { now: new Date(Date.now() + 5 * DAY) });
    await wf.pass(system, { now: new Date(Date.now() + 5 * DAY) });
    assert.equal(await n("SELECT count(*) AS n FROM events WHERE type='handover.ready' AND contact_id=$1", [kimContact]), 1);
    assert.equal(await n("SELECT count(*) AS n FROM owner_tasks WHERE contact_id=$1", [kimContact]), 1);
  });

  await t.test('T-G10 cancel: guests get one cancellation, queued reminders stop', async () => {
    const other = await session(5 * DAY);
    const before = await n('SELECT count(*) AS n FROM workshop_registrants');
    await funnel.register(system, { creatorRef: await links.liveSlug(pool, ann.id), typeSlug: 'intro', ip: 'iphash', query: new URLSearchParams(),
      body: { first_name: 'Cy', email: 'cy@example.test', session_id: String(other), email_consent: 'on', ca_v: await tokenFor(ann) } });
    assert.equal(await n('SELECT count(*) AS n FROM workshop_registrants'), before + 1);
    await workshops.cancel(system, other, { confirm: 'on' });
    assert.equal((await msgs(`ws:${other}:cancel:%`)).length, 1);
  });

  // ---------- Messaging ----------
  const drain = async (now = new Date()) => platform.outbox.drain(system, await adapters.adapters(system), now);
  const contactWith = async (email, phone, extra = {}) => (await transaction(pool, db => platform.contacts.upsert(db, system, { first_name: 'Mo', email, phone, consent: true, sms_consent: !!phone, ...extra }))).id;
  const queue = (m) => transaction(pool, db => platform.outbox.queue(db, system, { audience: 'contact', source: 'workflow', ...m }));

  await t.test('T-H2 no provider: the message waits, is never marked sent, and goes out once when one is connected', async () => {
    await drain();
    const sent = calls.length, c = await contactWith('log@example.test', '+61400999000');
    const id = await queue({ channel: 'sms', contactId: c, to: '+61400999000', body: 'Hi', marketing: false, transactional: true, idempotencyKey: 'log1' });
    await drain();
    const at = () => row('SELECT status,sent_at,provider_ref,attempts,last_error FROM messages WHERE id=$1', [id]);
    let m = await at();
    assert.equal(m.status, 'queued'); assert.equal(m.sent_at, null); assert.equal(m.attempts, 0);
    assert.equal(calls.length, sent, 'no provider call');
    assert.ok(!logs.some(l => l.includes('+61400999000')));
    // One that has waited too long is closed, not sent, when a provider arrives; the fresh one goes out once.
    const old = await queue({ channel: 'sms', contactId: c, to: '+61400999000', body: 'Old', marketing: false, transactional: true, idempotencyKey: 'hold-old', sendAfter: new Date(Date.now() - 4 * 86400000) });
    const got = [], sms = { async send(x) { got.push(x.body); return { ref: 'SM-hold' }; } };
    await platform.outbox.drain(system, { sms }); await platform.outbox.drain(system, { sms });
    m = await at();
    assert.equal(m.status, 'sent'); assert.equal(m.provider_ref, 'SM-hold'); assert.equal(got.filter(b => b === 'Hi').length, 1);
    assert.ok(!got.includes('Old'));
    assert.match((await row('SELECT last_error FROM messages WHERE id=$1', [old])).last_error, /waited more than 3 days/);
    // An account email (you are approved) is never lost like that: however long email took to connect, it still goes.
    const welcome = await queue({ channel: 'email', audience: 'applicant', source: 'notification', to: 'new@example.test', subject: 'Hi', body: 'Welcome', marketing: false, transactional: true, idempotencyKey: 'hold-account', sendAfter: new Date(Date.now() - 30 * 86400000) });
    await drain(); assert.equal((await row('SELECT status FROM messages WHERE id=$1', [welcome])).status, 'queued');
    await platform.outbox.drain(system, { email: { async send(x) { got.push(x.body); return { ref: 'PM-hold' }; } } });
    assert.equal((await row('SELECT status FROM messages WHERE id=$1', [welcome])).status, 'sent'); assert.equal(got.filter(b => b === 'Welcome').length, 1);
  });

  await t.test('T-H3 Postmark and Twilio: streams split by class, errors classified', async () => {
    await platform.integrations.save(system, 'postmark', { server_token: 'pm-SECRET', from_address: 'hello@example.test', from_name: 'AI Distribution', transactional_stream: 'outbound', marketing_stream: 'broadcast', webhook_token: 'pm-hook' });
    await platform.integrations.toggle(system, 'postmark', true);
    await platform.integrations.save(system, 'sms', { account_sid: 'AC1', auth_token: 'tw-SECRET', from_number: '+61400000000' });
    await platform.integrations.toggle(system, 'sms', true);
    const c = await contactWith('pm@example.test', '+61400999111');
    const tx = await queue({ channel: 'email', contactId: c, to: 'pm@example.test', subject: 'Link', body: 'Link', marketing: false, transactional: true, idempotencyKey: 'pm-tx' });
    const mk = await queue({ channel: 'email', contactId: c, to: 'pm@example.test', subject: 'News', body: 'News', marketing: true, idempotencyKey: 'pm-mk' });
    const sm = await queue({ channel: 'sms', contactId: c, to: '+61400999111', body: 'Soon', marketing: false, transactional: true, idempotencyKey: 'tw-tx' });
    await pool.query("UPDATE messages SET status='cancelled' WHERE status='queued' AND id<>ALL($1)", [[tx, mk, sm]]); // waited for a provider in earlier tests
    const start = calls.length;
    await drain(new Date('2026-12-14T02:00:00Z'));
    const pmCalls = calls.slice(start).filter(x => x.host === 'api.postmarkapp.com').map(x => ({ h: x.opts.headers, b: JSON.parse(x.opts.body) }));
    assert.deepEqual(pmCalls.map(x => x.b.MessageStream).sort(), ['broadcast', 'outbound']);
    assert.ok(pmCalls.every(x => x.h['X-Postmark-Server-Token'] === 'pm-SECRET'));
    assert.match(pmCalls.find(x => x.b.MessageStream === 'broadcast').b.TextBody, /Unsubscribe: http:\/\/localhost\/u\//);
    assert.ok(calls.slice(start).some(x => x.host === 'api.twilio.com'));
    for (const id of [tx, mk, sm]) assert.equal((await row('SELECT status FROM messages WHERE id=$1', [id])).status, 'sent');
    // 406 inactive recipient: suppressed bounced; 300 invalid; 500 retryable.
    pm = async () => new Response(JSON.stringify({ ErrorCode: 406 }), { status: 422 });
    const b = await queue({ channel: 'email', contactId: c, to: 'pm@example.test', subject: 'S', body: 'B', marketing: false, transactional: true, idempotencyKey: 'pm-406' });
    await drain();
    assert.equal((await row('SELECT status FROM messages WHERE id=$1', [b])).status, 'suppressed');
    assert.equal(await platform.outbox.suppressionOf(pool, 'email', p.email('pm@example.test')), 'bounced');
    pm = async () => new Response('', { status: 503 });
    const c2 = await contactWith('pm2@example.test', null);
    const r = await queue({ channel: 'email', contactId: c2, to: 'pm2@example.test', subject: 'S', body: 'B', marketing: false, transactional: true, idempotencyKey: 'pm-503' });
    await drain();
    assert.equal((await row('SELECT status FROM messages WHERE id=$1', [r])).status, 'queued', 'retryable');
    pm = null;
    assert.ok(!logs.some(l => /pm-SECRET|tw-SECRET/.test(l)));
  });

  const twilioPost = async (pathname, fields) => {
    const params = new URLSearchParams(fields), sig = hooks.twilioSignature('tw-SECRET', 'http://localhost' + pathname, params);
    return { raw: params.toString(), headers: { 'x-twilio-signature': sig } };
  };
  await t.test('T-F53 STOP: signature checked, number opted out at once, idempotent, START restores, HELP replies', async () => {
    const c = await contactWith('stop@example.test', '+61400555444');
    assert.equal((await hooks.smsInbound(system, { raw: 'From=%2B61400555444&Body=STOP&MessageSid=SM1', headers: { 'x-twilio-signature': 'bad' } })).status, 403);
    const q = await queue({ channel: 'sms', contactId: c, to: '+61400555444', body: 'Reminder', marketing: false, transactional: true, idempotencyKey: 'stop-q' });
    let res = await hooks.smsInbound(system, await twilioPost('/hooks/sms/inbound', { From: '+61400555444', Body: ' stop ', MessageSid: 'SM1' }));
    assert.equal(res.status, 200); assert.match(res.body, /<Response\/>/);
    await hooks.smsInbound(system, await twilioPost('/hooks/sms/inbound', { From: '+61400555444', Body: 'STOP', MessageSid: 'SM1' }));
    assert.equal(await n("SELECT count(*) AS n FROM consent_records WHERE contact_id=$1 AND action='withdrawn'", [c]), 1, 'a repeat webhook changes nothing');
    assert.equal((await row('SELECT status FROM messages WHERE id=$1', [q])).status, 'suppressed', 'queued SMS stops, transactional too');
    const after = await queue({ channel: 'sms', contactId: c, to: '+61400555444', body: 'Later', marketing: false, transactional: true, idempotencyKey: 'stop-after' });
    await drain();
    assert.equal((await row('SELECT status FROM messages WHERE id=$1', [after])).status, 'suppressed');
    await hooks.smsInbound(system, await twilioPost('/hooks/sms/inbound', { From: '+61400555444', Body: 'START', MessageSid: 'SM2' }));
    assert.equal((await row('SELECT sms_opted_out_at FROM contacts WHERE id=$1', [c])).sms_opted_out_at, null);
    await platform.settings.save(pool, { funnel_sms_help: 'AI Distribution. Reply STOP to opt out.' });
    await hooks.smsInbound(system, await twilioPost('/hooks/sms/inbound', { From: '+61400555444', Body: 'help', MessageSid: 'SM3' }));
    assert.equal(await n("SELECT count(*) AS n FROM messages WHERE idempotency_key='smshelp:SM3'"), 1);
    await hooks.smsInbound(system, await twilioPost('/hooks/sms/inbound', { From: '+61400555444', Body: 'see you there', MessageSid: 'SM4' }));
    assert.equal(await n("SELECT count(*) AS n FROM events WHERE type='message.replied' AND contact_id=$1", [c]), 1);
  });

  await t.test('T-F53 email events: hard bounce and complaint suppress, delivery and click recorded, bad password refused', async () => {
    const c = await contactWith('ev@example.test', null);
    const id = await queue({ channel: 'email', contactId: c, to: 'ev@example.test', subject: 'S', body: 'Join here: http://localhost/j/x.', marketing: false, transactional: true, trackLinks: true, idempotencyKey: 'ev1' });
    await drain();
    const m = await row('SELECT * FROM messages WHERE id=$1', [id]);
    const auth = pass => ({ authorization: 'Basic ' + Buffer.from('postmark:' + pass).toString('base64') });
    const post = (pass, body) => hooks.emailEvents(system, { raw: JSON.stringify(body), headers: auth(pass) });
    assert.equal((await post('wrong', { RecordType: 'Delivery', MessageID: m.provider_ref })).status, 403);
    assert.equal((await post('pm-hook', { RecordType: 'Delivery', MessageID: m.provider_ref, DeliveredAt: 'x' })).status, 200);
    assert.ok((await row('SELECT delivered_at FROM messages WHERE id=$1', [id])).delivered_at);
    await post('pm-hook', { RecordType: 'SpamComplaint', MessageID: m.provider_ref, ID: 7 });
    await post('pm-hook', { RecordType: 'SpamComplaint', MessageID: m.provider_ref, ID: 7 });
    assert.equal(await platform.outbox.suppressionOf(pool, 'email', p.email('ev@example.test')), 'complained');
    assert.equal(await n("SELECT count(*) AS n FROM message_events WHERE kind='spamcomplaint'"), 1);
    // R-F48 /mt/: tracked link records the click, sets no cookie, and goes where the link said.
    const sentBody = calls.filter(x => x.host === 'api.postmarkapp.com').map(x => JSON.parse(x.opts.body)).find(b => b.Metadata.key === 'ev1').TextBody;
    const tok = /http:\/\/localhost\/mt\/(\S+)\.$/.exec(sentBody)[1];
    assert.equal(await hooks.click(system, tok), 'http://localhost/j/x', 'the full stop that ends the sentence stays out of the link');
    assert.ok((await row('SELECT clicked_at FROM messages WHERE id=$1', [id])).clicked_at);
    assert.equal(await hooks.click(system, tok.slice(0, -3) + 'abc'), null);
  });

  await t.test('T-F44 quiet hours: recipient zone, transactional ignores them, DST edge', async () => {
    assert.equal(platform.outbox.recipientZone(null, '+12125550100'), 'America/New_York');
    assert.equal(platform.outbox.recipientZone('Europe/London', '+61400000000'), 'Europe/London');
    assert.equal(platform.outbox.recipientZone(null, null), 'Australia/Brisbane');
    // New York springs forward at 2am on 14 Mar 2027: 01:30 EST is quiet until 08:00 EDT (12:00Z).
    const s = { timezone: 'America/New_York', quiet_start_hour: '21', quiet_end_hour: '8' };
    assert.equal(platform.outbox.quietUntil(new Date('2027-03-14T06:30:00Z'), s).toISOString(), '2027-03-14T12:00:00.000Z');
    assert.equal(platform.outbox.quietUntil(new Date('2027-11-07T05:30:00Z'), s).toISOString(), '2027-11-07T13:00:00.000Z', 'falls back: 08:00 EST');
    await platform.settings.save(pool, { quiet_start_hour: '21', quiet_end_hour: '8' });
    const c = await contactWith('quiet@example.test', '+61400777000');
    const at = new Date('2026-12-14T12:30:00Z'); // 22:30 in Brisbane
    const tx = await queue({ channel: 'sms', contactId: c, to: '+61400777000', body: 'Starting now', marketing: false, transactional: true, idempotencyKey: 'q-tx' });
    const mk = await queue({ channel: 'sms', contactId: c, to: '+61400777000', body: 'Replay', marketing: true, idempotencyKey: 'q-mk' });
    await drain(at);
    assert.equal((await row('SELECT status FROM messages WHERE id=$1', [tx])).status, 'sent');
    assert.equal((await row('SELECT status FROM messages WHERE id=$1', [mk])).status, 'queued');
    await platform.settings.save(pool, { quiet_start_hour: '', quiet_end_hour: '' });
    // R-F41: past its stale time the drain drops it.
    const st = await queue({ channel: 'sms', contactId: c, to: '+61400777000', body: 'Late', marketing: false, transactional: true, staleAt: new Date(Date.now() - MIN), idempotencyKey: 'q-stale' });
    await drain();
    assert.deepEqual(await row('SELECT status,last_error FROM messages WHERE id=$1', [st]), { status: 'failed', last_error: 'Stale, not sent' });
    // A marketing unsubscribe stops marketing but not the join link.
    await transaction(pool, db => platform.outbox.optOutIn(db, 'email', p.email('quiet@example.test'), 'unsubscribed'));
    const link = await queue({ channel: 'email', contactId: c, to: 'quiet@example.test', subject: 'Link', body: 'Link', marketing: false, transactional: true, idempotencyKey: 'q-link' });
    const news = await queue({ channel: 'email', contactId: c, to: 'quiet@example.test', subject: 'News', body: 'News', marketing: true, idempotencyKey: 'q-news' });
    await drain();
    assert.equal((await row('SELECT status FROM messages WHERE id=$1', [link])).status, 'sent');
    assert.equal((await row('SELECT status FROM messages WHERE id=$1', [news])).status, 'suppressed');
  });

  await t.test('T-O1..O4 alerts: missing join links page, empty session list is business, each fires once', async () => {
    await platform.settings.save(pool, { owner_notify_email: 'owner@example.test' });
    const soon = await session(60 * MIN);
    const c = await contactWith('nolink@example.test', null);
    await pool.query("INSERT INTO workshop_registrants(workshop_id,contact_id,status) VALUES($1,$2,'pending')", [soon, c]);
    const raised = await funnel.alertsPass(system);
    assert.ok(raised.some(k => k.startsWith(`nolink:${soon}:`)));
    assert.equal((await row("SELECT severity FROM owner_alerts WHERE idempotency_key LIKE $1", [`nolink:${soon}:%`])).severity, 'page');
    assert.equal(await n("SELECT count(*) AS n FROM messages WHERE idempotency_key LIKE 'page:nolink:%'"), 1, 'a page also emails the owner');
    assert.deepEqual((await funnel.alertsPass(system)).filter(k => k.startsWith('nolink')), [], 'once per hour');
    assert.ok(!p.decrypt((await row("SELECT body_enc FROM owner_alerts WHERE idempotency_key LIKE $1", [`nolink:${soon}:%`])).body_enc, 'owner_alerts.body').includes('@'));
    // Counts on creator surfaces only.
    const counts = await funnel.creatorCounts(pool, ann.id);
    assert.ok(counts.sessions.length && counts.sessions.every(s => Object.keys(s).every(k => ['workshop_id', 'starts_at', 'signups', 'confirmed', 'attended', 'no_show'].includes(k))));
  });

  await t.test('T-G15 nothing in the funnel calls GoHighLevel; the relay flag stops the old relays', async () => {
    const { createServer } = require('../backend/server');
    server = await createServer({ pool, env, log: l => logs.push(l) });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    await server.system?.initial;
    const base = `http://127.0.0.1:${server.address().port}`, slug = await links.liveSlug(pool, ann.id);
    let res = await realFetch(`${base}/j/${slug}`);
    assert.equal(res.status, 200); assert.equal(res.headers.get('cache-control'), 'no-store');
    const html = await res.text(), token = /name="ca_v" value="([^"]+)"/.exec(html)[1], pick = /name="session_id" value="(\w+)"/.exec(html)[1];
    assert.equal((await realFetch(`${base}/funnel.js`)).status, 200);
    res = await realFetch(`${base}/j/${slug}/intro/register`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ first_name: 'Hal', email: 'hal@example.test', session_id: pick, email_consent: 'on', ca_v: token }).toString() });
    assert.equal(res.status, 200);
    assert.equal((await realFetch(`${base}/j/${slug}/intro/register`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ company: 'bot', email: 'bot@example.test' }).toString() })).status, 200, 'honeypot answers 200 and saves nothing');
    assert.equal(await n("SELECT count(*) AS n FROM consent_records WHERE source LIKE '/j/%'") > 0, true);
    res = await realFetch(`${base}/api/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ first_name: 'Old', last_name: 'Path', email: 'old@example.test', phone: '0400123123', consent: true }) });
    assert.equal(res.status, 200);
    assert.equal((await realFetch(`${base}/w`, { redirect: 'manual' })).status, 200, 'no redirect to the GHL page');
    assert.deepEqual(ghlCalls, [], 'no request reached a GoHighLevel host');
  });
});
