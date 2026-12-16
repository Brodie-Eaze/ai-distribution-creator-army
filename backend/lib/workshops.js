// Workshop sessions (spec Packet 1.3 to 1.7): owner-made sessions on Zoom, one registration per person per session
// (first and last creator kept), personal join links, reschedule and cancel kept in step with Zoom, reminders at
// owner-set offsets, attendance seconds summed per registrant from the Zoom report, and the no-show state.
// Every business number (capacity, threshold, reminder offsets, replay expiry) is owner-entered with no default.
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const platform = require('./platform');
const zoom = require('./zoom');

// Engineering constants: spec 1.4 step 7 (8 s budget for the inline Zoom call), 1.6 step 5 (third failure flags the report).
const REGISTER_BUDGET_MS = 8000, REPORT_ERROR_AFTER = 3;
const JOIN_CTX = 'workshop_registrants.join_url', PROFILE_CTX = 'contacts.profile_enc';
const { audit } = zoom;

// ---------- Time ----------
const validZone = tz => { try { new Intl.DateTimeFormat('en-AU', { timeZone: tz }); return true; } catch { return false; } };
// Owner enters a local date and time in the workshop's timezone. Two passes settle DST; a time inside a DST gap is refused.
function localInstant(date, time, tz) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || ''), h = /^(\d{2}):(\d{2})$/.exec(time || '');
  if (!d || !h) fail(400, 'Enter the date as YYYY-MM-DD and the time as HH:MM.');
  const guess = Date.UTC(+d[1], +d[2] - 1, +d[3], +h[1], +h[2]);
  const off = t => { const [a, b] = zoom.localStart(new Date(t), tz).split('T'); const [y, m, dd] = a.split('-'), [hh, mm] = b.split(':'); return Date.UTC(+y, m - 1, +dd, +hh, +mm) - t; };
  let t = guess - off(guess); t = guess - off(t);
  if (!zoom.localStart(new Date(t), tz).startsWith(`${date}T${time}`)) fail(400, 'That time does not exist in that timezone.');
  return new Date(t);
}
const startText = w => new Intl.DateTimeFormat('en-AU', { timeZone: w.timezone, dateStyle: 'full', timeStyle: 'short' }).format(new Date(w.starts_at));
const replayFor = (w, now = new Date()) => w.replay_url && (!w.replay_expires_at || new Date(w.replay_expires_at) > now) ? w.replay_url : '';

// ---------- Owner fields ----------
const str = v => typeof v === 'string' ? v.trim() : '';
const intOrNull = (v, label, min, max) => {
  const s = str(String(v ?? ''));
  if (!s) return null;
  if (!/^\d{1,5}$/.test(s) || +s < min || +s > max) fail(400, `${label} must be a whole number from ${min} to ${max}.`);
  return +s;
};
// Only keys present in b are read. Date, time and timezone travel together.
function clean(b, current = {}) {
  const v = {};
  if ('title' in b) { v.title = str(b.title); if (!v.title || v.title.length > 200) fail(400, 'Title must be 1 to 200 characters.'); }
  if ('agenda' in b) { v.agenda = str(b.agenda); if (v.agenda.length > 2000) fail(400, 'Agenda must be 2,000 characters or fewer.'); }
  if ('zoom_kind' in b) { v.zoom_kind = str(b.zoom_kind); if (!['meeting', 'webinar'].includes(v.zoom_kind)) fail(400, 'Kind must be meeting or webinar.'); }
  if ('date' in b || 'time' in b || 'timezone' in b) {
    const tz = str(b.timezone ?? current.timezone);
    if (tz && !validZone(tz)) fail(400, 'Timezone is not valid.');
    v.timezone = tz || null;
    v.starts_at = str(b.date) || str(b.time) ? (tz ? localInstant(str(b.date), str(b.time), tz) : fail(400, 'Pick a timezone for the start time.')) : null;
  }
  if ('display_zones' in b) {
    const zones = (Array.isArray(b.display_zones) ? b.display_zones : String(b.display_zones || '').split(',')).map(z => str(z)).filter(Boolean);
    if (zones.length > 4 || zones.some(z => !validZone(z))) fail(400, 'Choose up to four valid time zones.');
    v.display_zones = zones;
  }
  if ('duration_minutes' in b) v.duration_minutes = intOrNull(b.duration_minutes, 'Duration in minutes', 1, 1440);
  if ('capacity' in b) v.capacity = intOrNull(b.capacity, 'Capacity', 1, 4999);
  if ('attended_min_minutes' in b) v.attended_min_minutes = intOrNull(b.attended_min_minutes, 'Attended threshold in minutes', 0, 1440);
  if ('zoom_sends_emails' in b) { const s = str(b.zoom_sends_emails); if (!['', 'yes', 'no'].includes(s)) fail(400, 'Zoom sends its own emails must be yes or no.'); v.zoom_sends_emails = s ? s === 'yes' : null; }
  if ('confirmation_template_id' in b) v.confirmation_template_id = intOrNull(b.confirmation_template_id, 'Confirmation template', 1, 99999);
  // Workshop funnel F4: the session's messages come from the Workshop journey workflow, and GHL and Zoom send nothing.
  if ('journey' in b) { const s = str(b.journey); if (!['yes', 'no'].includes(s)) fail(400, 'Journey must be yes or no.'); v.journey = s === 'yes'; }
  return v;
}
const REQUIRED = { starts_at: 'Start date and time', timezone: 'Timezone', duration_minutes: 'Duration', zoom_sends_emails: 'Zoom sends its own emails' };
const missing = w => Object.entries(REQUIRED).filter(([k]) => w[k] == null).map(([, label]) => label);
const COLS = ['title', 'agenda', 'zoom_kind', 'starts_at', 'timezone', 'display_zones', 'duration_minutes', 'capacity', 'attended_min_minutes', 'zoom_sends_emails', 'confirmation_template_id', 'journey'];
const zoomFail = (e, what) => { if (e?.status) throw e; fail(502, `Zoom did not ${what} (${e?.safe || 'request failed'}).`); };
const template = (db, id) => id ? first(db, 'SELECT * FROM message_templates WHERE id=$1 AND deleted_at IS NULL', [id]) : null;
// A journey session sends nothing itself (no Zoom emails, template confirmation, reminders or GHL relay), so switching
// it on needs a published workflow with settings.journey, or guests would get no message from anyone.
const needJourney = async (db, v) => { if (v.journey && !await require('./workflows').journeyReady(db)) fail(409, 'Publish the Workshop journey workflow first.'); };

async function lock(db, id) { return await first(db, 'SELECT * FROM workshops WHERE id=$1 FOR UPDATE', [id]) || fail(404); }
const active = (db, id) => first(db, "SELECT count(*)::int AS n FROM workshop_registrants WHERE workshop_id=$1 AND status IN ('pending','registered')", [id]).then(r => r.n);
// Queued messages for one workshop all carry the key prefix ws:<id>: so cancel and reschedule can find them.
const cancelQueued = (db, id, kind = '') => db.query("UPDATE messages SET status='cancelled',locked_at=NULL WHERE status='queued' AND source='workshop' AND idempotency_key LIKE $1", [`ws:${id}:${kind}%`]);

// Workflow runs parked on an until_workshop wait for this workshop wake now; on waking they re-read the start time and
// park again, carry on, or end if it was cancelled (lib/workflows.js wait step).
const wakeWorkshopWaits = (db, id) => db.query(`UPDATE workflow_runs r SET wake_at=now(),updated_at=now() FROM events e, workflow_versions v
  WHERE r.status='waiting' AND e.id=r.event_id AND e.data->>'workshop_id'=$1::text AND v.workflow_id=r.workflow_id AND v.version=r.version
    AND v.def->'steps'->(r.waiting->>'step')->'config'->>'kind'='until_workshop'`, [String(id)]);

async function emitPerRegistrant(db, id, type, key) {
  for (const g of await rows(db, "SELECT id,contact_id,last_creator_id FROM workshop_registrants WHERE workshop_id=$1 AND status IN ('pending','registered')", [id]))
    await platform.events.emit(db, { type, dedupeKey: `${key}:${g.id}`, contactId: g.contact_id, creatorId: g.last_creator_id,
      data: { workshop_id: Number(id), registrant_id: Number(g.id) } });
}

// Create a draft (no id) or save an existing workshop. A scheduled workshop is updated in Zoom in the same step;
// moving its start with registrants needs confirm=on, cancels queued reminders, and the new time re-times them.
async function save(system, id, b = {}) {
  if (!id) {
    const v = clean(b);
    if (!v.title) fail(400, 'Title is required.');
    if (!v.zoom_kind) fail(400, 'Kind must be meeting or webinar.');
    return transaction(system.pool, async db => {
      if (v.confirmation_template_id && !await template(db, v.confirmation_template_id)) fail(400, 'Confirmation template not found.');
      // With the show-up emails on, a new session uses them unless told not to.
      if (!('journey' in v) && await require('./workflows').journeyReady(db)) v.journey = true;
      await needJourney(db, v);
      const cols = COLS.filter(k => k in v);
      const r = await first(db, `INSERT INTO workshops(${cols}) VALUES(${cols.map((_, i) => '$' + (i + 1))}) RETURNING id`, cols.map(k => v[k]));
      await audit(db, 'workshop created', String(r.id));
      return Number(r.id);
    });
  }
  return transaction(system.pool, async db => {
    const w = await lock(db, id);
    if (['ended', 'cancelled'].includes(w.status)) fail(409, 'This workshop can no longer be edited.');
    const v = clean(b, w), next = { ...w, ...v };
    if (w.status === 'scheduled') {
      if (v.zoom_kind && v.zoom_kind !== w.zoom_kind) fail(400, 'Kind cannot change once the workshop is on Zoom.');
      if (missing(next).length) fail(400, `Fill in ${missing(next).join(', ')} first.`);
    }
    if (v.confirmation_template_id && !await template(db, v.confirmation_template_id)) fail(400, 'Confirmation template not found.');
    if (!w.journey) await needJourney(db, v);
    const moved = w.status === 'scheduled' && 'starts_at' in v && +new Date(v.starts_at) !== +new Date(w.starts_at);
    if (moved && new Date(next.starts_at) <= new Date()) fail(400, 'The new start time must be in the future.');
    if (moved && await active(db, id) && b.confirm !== 'on') fail(400, 'Moving the start time needs confirm. Registrants hear about it from Zoom only when Zoom sends its own emails.');
    const cols = COLS.filter(k => k in v);
    if (cols.length) await db.query(`UPDATE workshops SET ${cols.map((k, i) => `${k}=$${i + 2}`)},updated_at=now() WHERE id=$1`, [id, ...cols.map(k => v[k])]);
    // reschedule() asks for Zoom only when the time really moved under the lock, so a double submit makes one PATCH.
    // Switching only who sends the messages matters to Zoom when Zoom was sending its own.
    const quiet = cols.every(k => k === 'journey') && !w.zoom_sends_emails;
    if (w.status === 'scheduled' && !quiet && !(b._notify && !moved) && !b._fromZoom) { try { await zoom.updateWorkshop(system, next); } catch (e) { zoomFail(e, 'accept the change'); } }
    if (moved) {
      // GHL Appointment Status 'rescheduled': one event per live booking, so workflows re-enrol on the new time.
      await emitPerRegistrant(db, id, 'workshop.rescheduled', `wsr:${id}:${+new Date(next.starts_at)}`);
      await cancelQueued(db, id, 'rem:');
      await wakeWorkshopWaits(db, id);
      await audit(db, 'workshop rescheduled', String(id), `${new Date(w.starts_at).toISOString()} to ${new Date(next.starts_at).toISOString()}`);
      await require('./workshop-dates').moved(db, system, w, next, b._notify);
    }
    await audit(db, 'workshop saved', String(id), cols.join(','));
    return Number(id);
  });
}

// Creates the Zoom meeting or webinar and moves the draft to scheduled. start_url is never kept.
async function schedule(system, id) {
  try {
    return await transaction(system.pool, async db => {
      const w = await lock(db, id);
      if (w.status !== 'draft') fail(409, 'Only a draft can be scheduled.');
      if (missing(w).length) fail(400, `Fill in ${missing(w).join(', ')} first.`);
      if (new Date(w.starts_at) <= new Date()) fail(400, 'The start time must be in the future.');
      const z = await zoom.createWorkshop(system, w);
      await db.query("UPDATE workshops SET status='scheduled',zoom_id=$2,zoom_uuid=$3,zoom_error=NULL,updated_at=now() WHERE id=$1", [id, z.id, z.uuid]);
      await audit(db, 'workshop scheduled', String(id));
      return z.id;
    });
  } catch (e) {
    if (e?.status) throw e;
    await transaction(system.pool, async db => {
      await db.query('UPDATE workshops SET zoom_error=$2,updated_at=now() WHERE id=$1', [id, String(e?.safe || 'Zoom request failed').slice(0, 300)]);
      await audit(db, 'workshop zoom error', String(id), e?.safe || 'Zoom request failed');
    });
    zoomFail(e, 'create the session');
  }
}

// Takes in a session the owner made in Zoom and opens it for sign-ups. Reads Zoom only: nothing there is changed.
async function importZoom(system, b) {
  const kind = str(b.zoom_kind), zid = str(b.zoom_id);
  if (!['meeting', 'webinar'].includes(kind) || !/^\d{1,20}$/.test(zid)) fail(400, 'Pick a workshop from the list.');
  let m;
  try { m = await zoom.session(system, kind, zid); } catch (e) { zoomFail(e, 'share that workshop'); }
  if (!m.one_off) fail(400, 'That one repeats. Give each workshop its own meeting in Zoom.');
  if (!(m.starts_at > new Date())) fail(400, 'That workshop has already started.');
  // Without registration Zoom gives no personal join link, so nobody could be matched to their creator.
  if (m.approval !== 0) fail(400, 'In Zoom, turn on registration with automatic approval for this workshop. Then try again.');
  const v = clean({ title: m.title, agenda: m.agenda.slice(0, 2000), zoom_kind: kind, duration_minutes: String(m.duration_minutes) });
  return transaction(system.pool, async db => {
    // Guests get one set of emails: Zoom's when the owner left them on there, otherwise ours.
    const journey = !m.sends_emails && !!await require('./workflows').journeyReady(db);
    const r = await first(db, `INSERT INTO workshops(title,agenda,zoom_kind,starts_at,timezone,duration_minutes,zoom_sends_emails,journey,status,zoom_id,zoom_uuid,registration_open)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,'scheduled',$9,$10,true) ON CONFLICT (zoom_kind,zoom_id) WHERE zoom_id IS NOT NULL DO NOTHING RETURNING id`,
      [v.title, v.agenda, kind, m.starts_at, validZone(m.timezone) && m.timezone ? m.timezone : 'Australia/Brisbane', v.duration_minutes, m.sends_emails, journey, zid, m.uuid]);
    if (!r) fail(409, 'That workshop is already here.');
    await audit(db, 'workshop imported', String(r.id), `zoom ${kind}`);
    return Number(r.id);
  });
}

// The owner moved the session in Zoom: take its new time here. Everyone registered hears, the same as a move made here.
async function takeZoomTime(system, id) {
  const w = await first(system.pool, "SELECT * FROM workshops WHERE id=$1 AND status='scheduled' AND zoom_id IS NOT NULL", [id]) || fail(404);
  let m;
  try { m = await zoom.session(system, w.zoom_kind, w.zoom_id); } catch (e) { zoomFail(e, 'share that workshop'); }
  if (!(m.starts_at > new Date())) fail(400, 'That workshop has already started.');
  const timezone = validZone(m.timezone) && m.timezone ? m.timezone : w.timezone, [date, time] = zoom.localStart(m.starts_at, timezone).split('T');
  return save(system, id, { date, time: time.slice(0, 5), timezone, confirm: 'on', _fromZoom: true });
}

async function setOpen(system, id, open) {
  await transaction(system.pool, async db => {
    const w = await lock(db, id);
    if (open && w.status !== 'scheduled') fail(409, 'Only a scheduled workshop can take registrations.');
    await db.query('UPDATE workshops SET registration_open=$2,updated_at=now() WHERE id=$1', [id, !!open]);
    await audit(db, open ? 'workshop opened' : 'workshop closed', String(id));
  });
}

// Needs confirm=on. Deletes the Zoom session, cancels registrants (their links die with it) and every queued message.
async function cancel(system, id, b = {}) {
  if (b.confirm !== 'on') fail(400, 'Cancelling needs confirm.');
  await transaction(system.pool, async db => {
    const w = await lock(db, id);
    if (['ended', 'cancelled'].includes(w.status)) fail(409, 'This workshop can no longer be cancelled.');
    if (w.status === 'scheduled') { try { await zoom.cancelWorkshop(system, w); } catch (e) { zoomFail(e, 'cancel the session'); } }
    await emitPerRegistrant(db, id, 'workshop.cancelled', `wsc:${id}`);
    const guests = w.journey ? await rows(db, "SELECT id,contact_id FROM workshop_registrants WHERE workshop_id=$1 AND status IN ('pending','registered')", [id]) : [];
    await db.query("UPDATE workshops SET status='cancelled',registration_open=false,updated_at=now() WHERE id=$1", [id]);
    await db.query("UPDATE workshop_registrants SET status='cancelled',join_url_enc=NULL,updated_at=now() WHERE workshop_id=$1 AND status IN ('pending','registered')", [id]);
    await cancelQueued(db, id);
    for (const g of guests) await notice(db, system, w, g, `ws:${id}:cancel:${g.id}`, 'Cancelled: {{workshop_title}}',
      'Hi {{first_name}}, {{workshop_title}} on {{workshop_start}} has been cancelled. We will let you know when the next session is on.');
    await wakeWorkshopWaits(db, id);
    await audit(db, 'workshop cancelled', String(id));
  });
}

// Blank URL clears the replay and its expiry. Expiry is a local date and time in the workshop's timezone.
async function setReplay(system, id, b = {}) {
  await transaction(system.pool, async db => {
    const w = await lock(db, id), url = str(b.replay_url);
    if (url && (!/^https:\/\//.test(url) || url.length > 500)) fail(400, 'Replay link must start with https:// and be 500 characters or fewer.');
    let expires = null;
    if (url && (str(b.replay_expires_date) || str(b.replay_expires_time))) {
      if (!w.timezone) fail(400, 'Set the workshop timezone first.');
      expires = localInstant(str(b.replay_expires_date), str(b.replay_expires_time), w.timezone);
    }
    await db.query('UPDATE workshops SET replay_url=$2,replay_expires_at=$3,updated_at=now() WHERE id=$1', [id, url || null, expires]);
    await audit(db, 'workshop replay saved', String(id));
  });
}

async function saveReminder(system, workshopId, b = {}) {
  const channel = str(b.channel), minutes = intOrNull(b.minutes_before, 'Minutes before', 0, 99999), tid = intOrNull(b.template_id, 'Template', 1, 99999);
  if (!['email', 'sms'].includes(channel)) fail(400, 'Channel must be email or sms.');
  if (minutes == null) fail(400, 'Minutes before is required.');
  return transaction(system.pool, async db => {
    const w = await lock(db, workshopId);
    if (['ended', 'cancelled'].includes(w.status)) fail(409, 'This workshop can no longer be edited.');
    const t = await template(db, tid) || fail(400, 'Template not found.');
    if (t.channel !== channel) fail(400, 'Template channel does not match.');
    const r = await first(db, `INSERT INTO workshop_reminders(workshop_id,channel,template_id,minutes_before) VALUES($1,$2,$3,$4)
      ON CONFLICT (workshop_id,channel,minutes_before) DO UPDATE SET template_id=EXCLUDED.template_id RETURNING id`, [workshopId, channel, tid, minutes]);
    await audit(db, 'workshop reminder saved', String(workshopId), `${channel} ${minutes}`);
    return Number(r.id);
  });
}
async function deleteReminder(system, workshopId, reminderId) {
  await transaction(system.pool, async db => {
    await first(db, 'DELETE FROM workshop_reminders WHERE id=$1 AND workshop_id=$2 RETURNING id', [reminderId, workshopId]) || fail(404);
    await audit(db, 'workshop reminder deleted', String(workshopId), String(reminderId));
  });
}

// ---------- Messages ----------
// One message to a registrant from a template. Returns the id, null for a duplicate key, or null when there is nothing to send.
async function message(db, system, w, g, templateId, key, joinUrl) {
  const t = await template(db, templateId);
  if (!t) return null;
  const c = await first(db, 'SELECT profile_enc,forgotten_at FROM contacts WHERE id=$1', [g.contact_id]);
  if (!c || c.forgotten_at) return null;
  const p = JSON.parse(system.privacy.decrypt(c.profile_enc, PROFILE_CTX)), to = t.channel === 'email' ? p.email : p.phone;
  if (!to) return null;
  const join = joinUrl || (g.join_url_enc ? system.privacy.decrypt(g.join_url_enc, JOIN_CTX) : '');
  return platform.outbox.queue(db, system, { channel: t.channel, audience: 'contact', contactId: Number(g.contact_id), to, subject: t.subject, body: t.body,
    values: { first_name: p.first_name, workshop_title: w.title, workshop_start: startText(w), join_url: join, replay_url: replayFor(w) },
    workshopTypeId: w.workshop_type_id ?? null, // {{custom_values.*}} resolve with this session's workshop type
    // Confirmation, reminders and the new-time notice are transactional (OWNER-DECISIONS M3): a marketing unsubscribe does not stop them.
    marketing: false, transactional: true, source: 'workshop', idempotencyKey: key });
}

// Workshop funnel (journey sessions): one transactional notice by email, and by SMS when the guest ticked the SMS box and
// has not replied STOP (R-F43). key gets ':e' / ':s'. Returns the number queued.
async function notice(db, system, w, g, key, subject, text) {
  const c = await first(db, 'SELECT profile_enc,forgotten_at,sms_consent_at,sms_opted_out_at FROM contacts WHERE id=$1', [g.contact_id]);
  if (!c || c.forgotten_at) return 0;
  const p = JSON.parse(system.privacy.decrypt(c.profile_enc, PROFILE_CTX)), values = { first_name: p.first_name, workshop_title: w.title, workshop_start: startText(w) };
  const base = { audience: 'contact', contactId: Number(g.contact_id), values, workshopTypeId: w.workshop_type_id ?? null, marketing: false, transactional: true, source: 'workshop' };
  let n = 0;
  if (p.email && await platform.outbox.queue(db, system, { ...base, channel: 'email', to: p.email, subject, body: text, idempotencyKey: `${key}:e` })) n++;
  if (p.phone && c.sms_consent_at && !c.sms_opted_out_at && await platform.outbox.queue(db, system, { ...base, channel: 'sms', to: p.phone, body: text, idempotencyKey: `${key}:s` })) n++;
  return n;
}

// ---------- Registration ----------
// One row per person per session. Throws 409 when the session is closed, started or full. After commit, tries Zoom
// within REGISTER_BUDGET_MS; on a transient failure the row stays pending and a zoom_register job retries it.
// Result: { status: 'registered', registrant_id, join_url } | { status: 'pending' | 'already', registrant_id }.
// 'already' never carries a join link: it queues a resend (at most one a day) instead.
async function register(system, input = {}, saveReferral) {
  const r = await transaction(system.pool, async db => {
    const w = await lock(db, input.workshopId);
    if (w.status !== 'scheduled' || !w.registration_open || new Date(w.starts_at) <= new Date()) fail(409, 'That session is not open. Pick another one.');
    const contact = await platform.contacts.upsert(db, system, input);
    let reg = saveReferral ? await saveReferral(db) : null;
    if (input.registrationId) reg = await first(db, 'SELECT id,creator_id FROM registrations WHERE id=$1 AND email_hmac=$2', [input.registrationId, system.privacy.email(String(input.email).trim())]) || fail(400, 'Registration does not match.');
    const creatorId = input.creatorId !== undefined ? input.creatorId : reg?.creator_id ?? null;
    const old = await first(db, 'SELECT * FROM workshop_registrants WHERE workshop_id=$1 AND contact_id=$2 FOR UPDATE', [w.id, contact.id]);
    if (old) {
      await db.query(`UPDATE workshop_registrants SET last_creator_id=COALESCE($2,last_creator_id),first_creator_id=COALESCE(first_creator_id,$2),
        registration_id=COALESCE(registration_id,$3),updated_at=now() WHERE id=$1`, [old.id, creatorId, reg?.id || null]);
      // A row Zoom refused, one a workflow cancelled, or one left pending with no retry queued (retries ran out), gets a fresh
      // attempt instead of a dead end.
      const stuck = ['failed', 'cancelled'].includes(old.status) || (old.status === 'pending' && !await first(db, `SELECT 1 AS x FROM jobs WHERE kind='zoom_register'
        AND data->>'registrant_id'=$1 AND status IN ('queued','running')`, [String(old.id)]));
      if (stuck) {
        if (old.status !== 'pending' && w.capacity != null && await active(db, w.id) >= w.capacity) fail(409, 'That session is full. Pick another one.');
        await db.query("UPDATE workshop_registrants SET status='pending',zoom_error=NULL,updated_at=now() WHERE id=$1", [old.id]);
        await audit(db, 'workshop registrant retried on sign up', String(old.id));
        return { status: 'pending', registrant_id: Number(old.id), email: String(input.email).trim(), first_name: input.first_name, last_name: input.last_name };
      }
      if (old.status === 'registered') await message(db, system, w, old, w.confirmation_template_id, `ws:${w.id}:resend:${old.id}:${new Date().toISOString().slice(0, 10)}`);
      await audit(db, 'workshop registrant again', String(old.id));
      return { status: 'already', registrant_id: Number(old.id) };
    }
    if (w.capacity != null && await active(db, w.id) >= w.capacity) fail(409, 'That session is full. Pick another one.');
    const g = await first(db, `INSERT INTO workshop_registrants(workshop_id,registration_id,contact_id,first_creator_id,last_creator_id)
      VALUES($1,$2,$3,$4,$4) RETURNING id`, [w.id, reg?.id || null, contact.id, creatorId]);
    await audit(db, 'workshop registrant created', String(g.id));
    return { status: 'pending', registrant_id: Number(g.id), email: String(input.email).trim(), first_name: input.first_name, last_name: input.last_name };
  });
  if (r.status === 'already') return r;
  try {
    const done = await connect(system, r.registrant_id, r, REGISTER_BUDGET_MS);
    if (done.status === 'full') fail(409, 'That session is full. Pick another one.');
    return done;
  } catch (e) {
    if (e?.status) throw e;
    await transaction(system.pool, async db => {
      await db.query('UPDATE workshop_registrants SET zoom_error=$2,updated_at=now() WHERE id=$1', [r.registrant_id, String(e?.safe || 'Zoom request failed').slice(0, 300)]);
      await platform.jobs.enqueue(db, { kind: 'zoom_register', key: `zr:${r.registrant_id}`, runAt: new Date(), data: { registrant_id: r.registrant_id } });
      await audit(db, 'workshop registrant queued', String(r.registrant_id), e?.safe || 'Zoom request failed');
    });
    return { status: 'pending', registrant_id: r.registrant_id };
  }
}

// Registers one pending row in Zoom. person is passed inline right after sign up; jobs read it back from the contact.
async function connect(system, registrantId, person, timeoutMs) {
  const g = await first(system.pool, 'SELECT * FROM workshop_registrants WHERE id=$1', [registrantId]) || fail(404);
  const w = await first(system.pool, 'SELECT * FROM workshops WHERE id=$1', [g.workshop_id]);
  if (g.status !== 'pending' || w.status !== 'scheduled') return { status: g.status, registrant_id: Number(g.id) };
  if (!person) {
    const c = await first(system.pool, 'SELECT profile_enc,forgotten_at FROM contacts WHERE id=$1', [g.contact_id]);
    if (!c || c.forgotten_at) return { status: 'pending', registrant_id: Number(g.id) };
    person = JSON.parse(system.privacy.decrypt(c.profile_enc, PROFILE_CTX));
  }
  let z;
  try { z = await zoom.addRegistrant(system, w, person, { timeoutMs }); }
  catch (e) {
    if (!zoom.isFull(w, e)) throw e;
    await transaction(system.pool, async db => {
      await db.query("UPDATE workshop_registrants SET status='failed',zoom_error=$2,updated_at=now() WHERE id=$1 AND status='pending'", [g.id, e.safe]);
      await db.query('UPDATE workshops SET registration_open=false,updated_at=now() WHERE id=$1', [w.id]);
      await audit(db, 'workshop full', String(w.id), e.safe);
    });
    return { status: 'full', registrant_id: Number(g.id) };
  }
  return transaction(system.pool, async db => {
    const done = await first(db, `UPDATE workshop_registrants SET status='registered',zoom_registrant_id=$2,join_url_enc=$3,zoom_error=NULL,updated_at=now()
      WHERE id=$1 AND status='pending' RETURNING *`, [g.id, z.registrant_id, system.privacy.encrypt(z.join_url, JOIN_CTX)]);
    if (!done) return { status: 'pending', registrant_id: Number(g.id) };
    // R-F30: the journey's confirmation waits on this. Ids only; the link stays encrypted on the row.
    await platform.events.emit(db, { type: 'zoom.connected', dedupeKey: `zoom:reg:${w.id}:${g.contact_id}`, contactId: g.contact_id, creatorId: g.last_creator_id,
      data: { workshop_id: Number(w.id), registrant_id: Number(g.id) } });
    if (!w.journey) await message(db, system, w, done, w.confirmation_template_id, `ws:${w.id}:confirm:${g.id}`, z.join_url);
    // Past the journey's 30 minute wait the confirmation went without a link: the link follows on its own.
    else if (+new Date() - +new Date(g.created_at) > 30 * 60000) await notice(db, system, w, done, `ws:${w.id}:link:${g.id}`, 'Your join link: {{workshop_title}}',
      `Hi {{first_name}}, here is your link for {{workshop_title}} on {{workshop_start}}: ${z.join_url}`);
    await audit(db, 'workshop registrant registered', String(g.id));
    return { status: 'registered', registrant_id: Number(g.id), join_url: z.join_url };
  });
}

// One person leaves one session, inside the caller's transaction (the workflow step remove_from_workshop). The row is
// cancelled and its join link dropped, its queued confirmation, resend and reminder messages stop, a job cancels it in
// Zoom, and registration.cancelled lets workflows react. Counts and capacity read the status, so they drop at once.
// key makes it repeatable: the event and the Zoom job are deduped on it. Result: { status: 'cancelled' | 'none' | 'closed' }.
async function cancelRegistration(db, { workshopId, contactId, key, runId = null }) {
  if (!/^\d{1,18}$/.test(String(workshopId ?? ''))) return { status: 'none' };
  const w = await first(db, 'SELECT * FROM workshops WHERE id=$1 FOR UPDATE', [workshopId]);
  const g = w && await first(db, "SELECT * FROM workshop_registrants WHERE workshop_id=$1 AND contact_id=$2 AND status IN ('pending','registered') FOR UPDATE", [w.id, contactId]);
  if (!g) return { status: 'none' };
  if (w.status !== 'scheduled' || w.started_at || g.outcome) return { status: 'closed' }; // attendance is history: it stays
  await db.query("UPDATE workshop_registrants SET status='cancelled',join_url_enc=NULL,updated_at=now() WHERE id=$1", [g.id]);
  await db.query(`UPDATE messages SET status='cancelled',locked_at=NULL WHERE status='queued' AND source='workshop'
    AND (idempotency_key=$1 OR idempotency_key LIKE $2 OR idempotency_key LIKE $3)`, [`ws:${w.id}:confirm:${g.id}`, `ws:${w.id}:resend:${g.id}:%`, `ws:${w.id}:rem:%:${g.id}:%`]);
  if (g.zoom_registrant_id) await platform.jobs.enqueue(db, { kind: 'zoom_cancel_registrant', key: `zc:${key}`, runAt: new Date(), data: { registrant_id: Number(g.id) } });
  await platform.events.emit(db, { type: 'registration.cancelled', dedupeKey: `regx:${key}`, contactId, creatorId: g.last_creator_id,
    data: { workshop_id: Number(w.id), registrant_id: Number(g.id), run_id: runId == null ? null : Number(runId) } });
  await audit(db, 'workshop registrant cancelled', String(g.id), key);
  return { status: 'cancelled', registrant_id: Number(g.id) };
}
async function cancelRegistrantJob(job, system) {
  const g = await first(system.pool, "SELECT g.zoom_registrant_id,g.contact_id,w.* FROM workshop_registrants g JOIN workshops w ON w.id=g.workshop_id WHERE g.id=$1 AND g.status='cancelled'", [job.data?.registrant_id]);
  if (!g?.zoom_registrant_id || !g.zoom_id || g.status !== 'scheduled') return; // the whole session went, or it never reached Zoom
  const c = await first(system.pool, 'SELECT profile_enc,forgotten_at FROM contacts WHERE id=$1', [g.contact_id]);
  const email = c && !c.forgotten_at ? JSON.parse(system.privacy.decrypt(c.profile_enc, PROFILE_CTX)).email || '' : '';
  try { await zoom.cancelRegistrant(system, g, { id: g.zoom_registrant_id, email }); }
  catch (e) {
    if (e?.httpStatus === 404) return; // already gone in Zoom
    await transaction(system.pool, db => audit(db, 'workshop registrant zoom cancel error', String(job.data.registrant_id), e?.safe || 'Zoom request failed'));
    throw e;
  }
}

// Owner retry for a pending or failed row on a scheduled workshop.
async function retryRegistrant(system, registrantId) {
  await transaction(system.pool, async db => {
    const g = await first(db, `UPDATE workshop_registrants g SET status='pending',updated_at=now() FROM workshops w
      WHERE g.id=$1 AND w.id=g.workshop_id AND w.status='scheduled' AND g.status IN ('pending','failed') RETURNING g.id`, [registrantId]) || fail(409, 'This registrant cannot be retried.');
    await platform.jobs.enqueue(db, { kind: 'zoom_register', key: `zr:${g.id}:${Date.now()}`, runAt: new Date(), data: { registrant_id: Number(g.id) } });
    await audit(db, 'workshop registrant retry', String(g.id));
  });
}

// ---------- Reminders ----------
// Queues reminders that are due and not yet queued. Keys carry the start time, so a reschedule re-times them.
// Registrants who joined after a reminder's due time skip it; nothing queues once the session starts.
async function reminders(system, now = new Date()) {
  const due = await rows(system.pool, `SELECT r.template_id,g.id AS gid,w.id AS wid,
      'ws:'||w.id||':rem:'||r.id||':'||g.id||':'||extract(epoch FROM w.starts_at)::bigint AS key
    FROM workshop_reminders r JOIN workshops w ON w.id=r.workshop_id JOIN workshop_registrants g ON g.workshop_id=w.id AND g.status='registered'
      JOIN message_templates t ON t.id=r.template_id AND t.deleted_at IS NULL
      JOIN contacts c ON c.id=g.contact_id AND c.forgotten_at IS NULL AND (t.channel<>'sms' OR c.phone_hmac IS NOT NULL)
    WHERE w.status='scheduled' AND NOT w.journey AND w.started_at IS NULL AND w.starts_at > $1 AND w.starts_at - r.minutes_before * interval '1 minute' <= $1
      AND g.created_at <= w.starts_at - r.minutes_before * interval '1 minute'
      AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.idempotency_key='ws:'||w.id||':rem:'||r.id||':'||g.id||':'||extract(epoch FROM w.starts_at)::bigint)
    ORDER BY w.starts_at,g.id LIMIT $2`, [now, platform.CLAIM_BATCH * 10]);
  let queued = 0;
  for (const d of due) {
    await transaction(system.pool, async db => {
      const w = await first(db, "SELECT * FROM workshops WHERE id=$1 AND status='scheduled' AND started_at IS NULL", [d.wid]);
      const g = w && await first(db, "SELECT * FROM workshop_registrants WHERE id=$1 AND status='registered'", [d.gid]);
      if (g && await message(db, system, w, g, d.template_id, d.key)) queued++;
    });
  }
  return { queued };
}

// ---------- Attendance ----------
async function importReport(job, system) {
  const wid = job.data?.workshop_id, manual = !!job.data?.manual;
  const w = await first(system.pool, 'SELECT * FROM workshops WHERE id=$1', [wid]);
  if (!w || !w.zoom_id || w.status === 'cancelled' || (w.report_imported_at && !manual)) return;
  let report;
  try {
    report = await zoom.participants(system, w);
    // Zoom 3.5: a zero duration means the report was read too early.
    if (report.some(p => !(p.duration > 0))) throw Object.assign(new Error('Zoom report not ready'), { safe: 'Zoom report not ready yet', retryable: true });
  } catch (e) {
    if (job.attempts >= REPORT_ERROR_AFTER) await transaction(system.pool, async db => {
      await db.query('UPDATE workshops SET report_error=$2,updated_at=now() WHERE id=$1', [wid, String(e?.safe || 'Zoom request failed').slice(0, 300)]);
      await audit(db, 'workshop report error', String(wid), e?.safe || 'Zoom request failed');
    });
    throw e;
  }
  await transaction(system.pool, async db => {
    const ws = await lock(db, wid);
    const regs = await rows(db, "SELECT * FROM workshop_registrants WHERE workshop_id=$1 AND status='registered' FOR UPDATE", [wid]);
    const known = new Set(regs.map(g => g.zoom_registrant_id)), seconds = new Map(), unmatched = new Set();
    for (const p of report) {
      if (p.registrant_id && known.has(p.registrant_id)) seconds.set(p.registrant_id, (seconds.get(p.registrant_id) || 0) + Math.floor(p.duration));
      else unmatched.add(p.user_id);
    }
    const min = ws.attended_min_minutes, ended = ws.ended_at || new Date();
    let attended = 0;
    const outcomes = [];
    for (const g of regs) {
      const s = seconds.get(g.zoom_registrant_id) || 0, outcome = s > 0 && (min == null || s >= min * 60) ? 'attended' : 'no_show';
      await db.query('UPDATE workshop_registrants SET attended_seconds=$2,outcome=$3,updated_at=now() WHERE id=$1', [g.id, s, outcome]);
      outcomes.push({ contactId: g.contact_id, outcome, at: g.first_joined_at || ended });
      if (outcome === 'attended') {
        attended++;
        if (g.registration_id) await db.query('UPDATE registrations SET attended_at=COALESCE(attended_at,$2) WHERE id=$1', [g.registration_id, g.first_joined_at || ended]);
      }
      await platform.events.emit(db, { type: outcome === 'attended' ? 'attendance.recorded' : 'attendance.no_show', dedupeKey: `att:${outcome}:${g.id}`,
        creatorId: g.last_creator_id, contactId: g.contact_id, data: { registrant_id: Number(g.id), workshop_id: Number(wid), registration_id: g.registration_id && Number(g.registration_id),
          first_creator_id: g.first_creator_id && Number(g.first_creator_id), attended_seconds: s } });
    }
    await require('../engine/attribution/shadow').afterReport(db, system.log, { workshopId: wid, importRun: job.id ?? `${manual ? 'manual' : 'auto'}:${Date.now()}`, outcomes });
    await db.query(`UPDATE workshops SET report_imported_at=now(),report_error=NULL,unmatched_participants=$2,
      status=CASE WHEN status='scheduled' THEN 'ended' ELSE status END,registration_open=false,ended_at=COALESCE(ended_at,$3),updated_at=now() WHERE id=$1`, [wid, unmatched.size, ended]);
    await audit(db, manual ? 'workshop attendance reimported' : 'workshop attendance imported', String(wid), `${attended} attended, ${regs.length - attended} no-show, ${unmatched.size} unmatched`);
  });
}
async function importAttendance(system, id) {
  await transaction(system.pool, async db => {
    const w = await lock(db, id);
    if (!w.zoom_id || w.status === 'cancelled' || w.status === 'draft') fail(409, 'This workshop has no Zoom session to import.');
    await platform.jobs.enqueue(db, { kind: 'zoom_report', key: `zrep:${id}:manual:${Date.now()}`, runAt: new Date(), data: { workshop_id: Number(id), manual: true } });
    await audit(db, 'workshop attendance import requested', String(id));
  });
}

// zoom_register: transient errors back off through the job queue; a hard Zoom refusal marks the row failed.
async function registerJob(job, system) {
  try { await connect(system, job.data?.registrant_id); }
  catch (e) {
    if (e?.status === 404) return;
    // The last attempt fails the row too, so it leaves capacity and a new sign up can try again.
    const retry = !!e?.retryable && job.attempts < platform.MAX_ATTEMPTS;
    await transaction(system.pool, async db => {
      await db.query(`UPDATE workshop_registrants SET zoom_error=$2,status=CASE WHEN $3 THEN status ELSE 'failed' END,updated_at=now() WHERE id=$1 AND status='pending'`,
        [job.data.registrant_id, String(e?.safe || 'Zoom request failed').slice(0, 300), retry]);
      await audit(db, 'workshop registrant zoom error', String(job.data.registrant_id), e?.safe || 'Zoom request failed');
      if (!retry) await platform.alerts.owner(db, system, { key: `zoom-gaveup:${job.data.registrant_id}`, severity: 'business',
        text: 'Zoom refused a guest after every retry. Open the session and retry them, or send the room link by hand.' });
    });
    if (e?.retryable) throw e;
  }
}

// ---------- Reads ----------
const COUNTS = `count(*) FILTER (WHERE g.status IN ('pending','registered'))::int AS registered,
  count(*) FILTER (WHERE g.outcome='attended')::int AS attended, count(*) FILTER (WHERE g.outcome='no_show')::int AS no_show`;
const list = system => rows(system.pool, `SELECT w.*,${COUNTS} FROM workshops w LEFT JOIN workshop_registrants g ON g.workshop_id=w.id
  GROUP BY w.id ORDER BY w.starts_at DESC NULLS FIRST,w.id DESC`);
async function get(system, id) {
  const w = await first(system.pool, `SELECT w.*,${COUNTS} FROM workshops w LEFT JOIN workshop_registrants g ON g.workshop_id=w.id WHERE w.id=$1 GROUP BY w.id`, [id]) || fail(404);
  return { ...w, missing: missing(w), reminders: await rows(system.pool, 'SELECT * FROM workshop_reminders WHERE workshop_id=$1 ORDER BY minutes_before DESC,id', [id]) };
}
// Sessions a visitor can pick: open, in the future, with room left.
const open = (system, now = new Date()) => rows(system.pool, `SELECT w.id,w.title,w.starts_at,w.timezone,w.zoom_kind FROM workshops w
  WHERE w.status='scheduled' AND w.registration_open AND w.starts_at > $1
    AND (w.capacity IS NULL OR w.capacity > (SELECT count(*) FROM workshop_registrants g WHERE g.workshop_id=w.id AND g.status IN ('pending','registered')))
  ORDER BY w.starts_at,w.id`, [now]);
// Owner only, audited. Names and emails decrypted; join links never returned.
async function registrants(system, id, viewer) {
  if (viewer?.role !== 'owner') fail(404);
  return transaction(system.pool, async db => {
    await first(db, 'SELECT id FROM workshops WHERE id=$1', [id]) || fail(404);
    await audit(db, 'workshop registrants view', String(id));
    return (await rows(db, `SELECT g.*,c.profile_enc FROM workshop_registrants g JOIN contacts c ON c.id=g.contact_id WHERE g.workshop_id=$1 ORDER BY g.id`, [id])).map(g => {
      const p = JSON.parse(system.privacy.decrypt(g.profile_enc, PROFILE_CTX));
      return { id: Number(g.id), first_name: p.first_name || '', last_name: p.last_name || '', email: p.email || '', first_creator_id: g.first_creator_id, last_creator_id: g.last_creator_id,
        status: g.status, zoom_error: g.zoom_error, first_joined_at: g.first_joined_at, attended_seconds: g.attended_seconds,
        attended_minutes: g.attended_seconds == null ? null : Math.floor(g.attended_seconds / 60), outcome: g.outcome, created_at: g.created_at };
    });
  });
}

module.exports = {
  REGISTER_BUDGET_MS, REPORT_ERROR_AFTER, JOIN_CTX,
  save, schedule, importZoom, takeZoomTime, setOpen, cancel, setReplay, saveReminder, deleteReminder, register, cancelRegistration, retryRegistrant, reminders, importAttendance,
  list, get, open, registrants, missing, localInstant, replayFor, message,
  jobHandlers: { zoom_register: registerJob, zoom_report: importReport, zoom_cancel_registrant: cancelRegistrantJob }
};
