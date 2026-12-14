// Workshop dates (spec 8): the workshops row is the one source of the date. Everything shown, mailed or downloaded is computed from it here,
// so a reschedule changes every creator's page, the calendar files and the computed values in one commit. Nothing here writes to GHL.
const { first, rows, fail } = require('./store');
const platform = require('./platform');

// Intl in en-AU prints US zones as GMT-8, so the labels people expect come from this map. Australian zones use Intl, which gets AEDT and AEST right.
const LABELS = { 'America/Los_Angeles': 'PT', 'America/Denver': 'MT', 'America/Chicago': 'CT', 'America/New_York': 'ET', 'Australia/Perth': 'AWST', 'UTC': 'UTC' };
const DEFAULT_ZONES = ['America/Los_Angeles', 'America/New_York', 'Australia/Sydney'];
const label = (tz, at) => LABELS[tz] || new Intl.DateTimeFormat('en-AU', { timeZone: tz, timeZoneName: 'short' }).formatToParts(at).find(p => p.type === 'timeZoneName')?.value || tz;
// Newer ICU puts a narrow no-break space before AM and PM; people and GHL expect a plain one.
const part = (at, tz, opt) => new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opt }).format(at).replace(/[\u202f\u00a0]/g, ' ');
const clock = (at, tz) => part(at, tz, { hour: 'numeric', minute: '2-digit', hour12: true }).replace(' AM', ' am').replace(' PM', ' pm');
const dayKey = (at, tz) => part(at, tz, { year: 'numeric', month: '2-digit', day: '2-digit' });
const long = (at, tz) => `${part(at, tz, { weekday: 'long' })} ${part(at, tz, { day: 'numeric' })} ${part(at, tz, { month: 'long' })}`;
const zonesOf = w => (w.display_zones?.length ? w.display_zones : DEFAULT_ZONES);
const utc = d => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const endOf = w => new Date(+new Date(w.starts_at) + (w.duration_minutes || 60) * 60000);
const ordinal = n => `${n}${[, 'st', 'nd', 'rd'][(n % 100 >> 3 ^ 1) && n % 10] || 'th'}`;

// "4:00 pm PT · 7:00 pm ET · Friday 11:00 am AEDT": the weekday appears only where the date differs from the first zone's.
function times(w) {
  const at = new Date(w.starts_at), zones = zonesOf(w), first0 = dayKey(at, zones[0]);
  return zones.map(z => `${dayKey(at, z) === first0 ? '' : part(at, z, { weekday: 'long' }) + ' '}${clock(at, z)} ${label(z, at)}`).join(' · ');
}
// Keys added to custom-values computed set (8.2). The date is read in the first display zone, which is the zone the session is named in.
function values(w, env = {}) {
  const at = new Date(w.starts_at), z0 = zonesOf(w)[0], end = endOf(w), host = env.PUBLIC_URL || '';
  const text = encodeURIComponent(w.title || 'Free live workshop');
  return {
    next_session_weekday: part(at, z0, { weekday: 'long' }),
    next_session_date_long: long(at, z0),
    next_session_times: times(w),
    next_session_google_calendar_url: `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${text}&dates=${utc(at)}/${utc(end)}`,
    next_session_outlook_url: `https://outlook.live.com/calendar/0/deeplink/compose?path=%2Fcalendar%2Faction%2Fcompose&rru=addevent&subject=${text}&startdt=${encodeURIComponent(at.toISOString())}&enddt=${encodeURIComponent(end.toISOString())}`,
    next_session_ics_url: `${host}/w/event/${w.id}.ics`,
    next_session_countdown_iso: at.toISOString().replace('.000Z', 'Z')
  };
}
const nextSession = db => first(db, "SELECT * FROM workshops WHERE status='scheduled' AND registration_open AND starts_at>now() ORDER BY starts_at LIMIT 1");

// ---------- Calendar file ----------
// The same UID for the life of the workshop, SEQUENCE up by one on every move, so calendars update the entry instead of adding another.
// The personal Zoom join link is never in a public file.
function ics(w, env = {}) {
  let host = 'localhost'; try { host = new URL(env.PUBLIC_URL).host; } catch { /* default host */ }
  const esc = s => String(s || '').replace(/[\\;,]/g, m => '\\' + m).replace(/\r?\n/g, '\\n');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AI Distribution//Workshop//EN', 'CALSCALE:GREGORIAN', 'METHOD:REQUEST', 'BEGIN:VEVENT',
    `UID:workshop-${w.id}@${host}`, `SEQUENCE:${w.ics_sequence || 0}`, `DTSTAMP:${utc(w.updated_at || new Date())}`, `DTSTART:${utc(w.starts_at)}`, `DTEND:${utc(endOf(w))}`,
    `SUMMARY:${esc(w.title)}`, `DESCRIPTION:${esc(`Free live workshop on Zoom. Your link is in your confirmation email. ${times(w)}`)}`, 'STATUS:' + (w.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'),
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n') + '\r\n';
}

// ---------- GHL copy panel (8.5): read only, text for the owner to paste. Never sent anywhere. ----------
function ghl(w) {
  const at = new Date(w.starts_at), z0 = zonesOf(w)[0], zs = zonesOf(w).slice(0, 2), end = endOf(w);
  const p = o => part(at, z0, o), hour = (z, d) => part(d, z, { hour: 'numeric', minute: '2-digit', hour12: true }).replace(':00 ', ' ');
  const ny = 'America/New_York', stamp = d => { const q = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: ny, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d).map(x => [x.type, x.value])); return `${q.year}-${q.month}-${q.day} ${q.hour}:${q.minute}:${q.second}`; };
  return [
    ['masterclass_event_date__time', `${p({ month: '2-digit' })}-${p({ day: '2-digit' })}-${p({ year: 'numeric' })} ${part(at, z0, { hour: '2-digit', minute: '2-digit', hour12: true })}`],
    ['masterclass_event_date', `${p({ month: 'long' })} ${ordinal(+p({ day: 'numeric' }))}`],
    ['masterclass_event_time', zs.map(z => `${hour(z, at)} ${label(z, at)}`).join(' | ')],
    ['aifs_partner_workshop_date_month', String(+p({ month: 'numeric' }))],
    ['aifs_partner_workshop_date_day', String(+p({ day: 'numeric' }))],
    ['AddEvent link: start, end, timezone', `start=${stamp(at)}, end=${stamp(end)}, timezone=${ny}`]
  ].map(([key, value]) => ({ key, value }));
}

// ---------- Reschedule (8.3) ----------
// Called by workshops.save inside its transaction when the start moved, so every path that moves a session also tells people.
const NOTICE = {
  'registrant.time_changed': { name: 'Workshop time changed (registrants)', subject: 'New time for {{workshop_title}}',
    body: 'Hi {{first_name}}, the time for {{workshop_title}} has changed. It now starts {{workshop_start}}. Your link is the same: {{join_url}}. The calendar file attached to your confirmation email will update if you add it again.' },
  'creator.workshop_changed': { name: 'Workshop time changed (creators)', subject: 'The next workshop has moved',
    body: 'Hi {{first_name}}, the next workshop, {{workshop_title}}, now starts {{workshop_start}}. Your link does not change, so there is nothing to update.' }
};
async function noticeTemplate(db, key) {
  const found = await first(db, 'SELECT * FROM message_templates WHERE system_key=$1 AND deleted_at IS NULL', [key]);
  if (found) return found.enabled === false ? null : found;
  const t = NOTICE[key];
  return await first(db, "INSERT INTO message_templates(name,channel,subject,body,system_key,locked) VALUES($1,'email',$2,$3,$4,true) ON CONFLICT DO NOTHING RETURNING *", [t.name, t.subject, t.body, key])
    || first(db, 'SELECT * FROM message_templates WHERE system_key=$1 AND deleted_at IS NULL', [key]);
}
const creatorEmail = async (db, system, id) => {
  const c = await first(db, 'SELECT a.payload_enc FROM creators c JOIN applications a ON a.id=c.application_id WHERE c.id=$1', [id]);
  return c ? JSON.parse(system.privacy.decrypt(c.payload_enc, 'applications.payload_enc')).email || null : null;
};
// Who hears about it: everyone registered, and every onboarded creator with a counted click in the last 90 days. Keys make a replay send nothing.
async function moved(db, system, before, after, { registrants = true, creators = true, actor = 'owner' } = {}) {
  const epoch = Math.floor(+new Date(after.starts_at) / 1000), id = before.id;
  await db.query('UPDATE workshops SET ics_sequence=ics_sequence+1 WHERE id=$1', [id]);
  const next = await first(db, 'SELECT * FROM workshops WHERE id=$1', [id]), start = new Intl.DateTimeFormat('en-AU', { timeZone: next.timezone, dateStyle: 'full', timeStyle: 'short' }).format(new Date(next.starts_at));
  let told = 0, creatorsTold = 0;
  if (registrants) {
    const t = await noticeTemplate(db, 'registrant.time_changed'), workshops = require('./workshops');
    if (t) for (const g of await rows(db, "SELECT * FROM workshop_registrants WHERE workshop_id=$1 AND status IN ('pending','registered')", [id]))
      if (await workshops.message(db, system, next, g, t.id, `ws:${id}:moved:${epoch}:${g.id}`)) told++;
  }
  if (creators) {
    const t = await noticeTemplate(db, 'creator.workshop_changed');
    if (t) for (const c of await rows(db, `SELECT DISTINCT c.id,c.display_name FROM creators c JOIN counted_clicks k ON k.creator_id=c.id
      WHERE c.status='active' AND c.agreement_accepted_at IS NOT NULL AND c.paused_at IS NULL AND k.ts>now()-interval '90 days'`)) {
      const to = await creatorEmail(db, system, c.id); if (!to) continue;
      const name = system.privacy.decrypt(c.display_name, 'creators.display_name').split(' ')[0];
      if (await platform.outbox.queue(db, system, { channel: 'email', audience: 'creator', creatorId: Number(c.id), to, subject: t.subject, body: t.body,
        values: { first_name: name, workshop_title: next.title, workshop_start: start }, marketing: false, source: 'workshop', idempotencyKey: `ws:${id}:moved:${epoch}:c:${c.id}` })) creatorsTold++;
    }
  }
  await require('./links').logChange(db, { entity: 'workshop', id, ref: String(next.title).slice(0, 120), before: { starts_at: new Date(before.starts_at).toISOString(), timezone: before.timezone, ics_sequence: before.ics_sequence },
    after: { starts_at: new Date(next.starts_at).toISOString(), timezone: next.timezone, ics_sequence: next.ics_sequence, registrants_told: told, creators_told: creatorsTold }, affected: told + creatorsTold, actor });
  await require('./custom-values').notify(db, 'all'); // every replica drops its cached next session when this commits
  return { registrants: told, creators: creatorsTold };
}

const zoneOk = tz => { try { new Intl.DateTimeFormat('en-AU', { timeZone: tz }); return true; } catch { return false; } };
// The owner's preview: old and new time in every display zone and how many people will hear. Changes nothing.
async function preview(system, id, b) {
  const w = await first(system.pool, 'SELECT * FROM workshops WHERE id=$1', [id]) || fail(404);
  if (!zoneOk(b.timezone || w.timezone)) fail(400, 'Timezone is not valid.');
  const workshops = require('./workshops'), at = workshops.localInstant(b.date, b.time, b.timezone || w.timezone);
  const next = { ...w, starts_at: at, timezone: b.timezone || w.timezone };
  const people = Number((await first(system.pool, "SELECT count(*) AS n FROM workshop_registrants WHERE workshop_id=$1 AND status IN ('pending','registered')", [id])).n);
  const creators = Number((await first(system.pool, "SELECT count(DISTINCT c.id) AS n FROM creators c JOIN counted_clicks k ON k.creator_id=c.id WHERE c.status='active' AND c.agreement_accepted_at IS NOT NULL AND c.paused_at IS NULL AND k.ts>now()-interval '90 days'")).n);
  return { changed: +at !== +new Date(w.starts_at), old: times(w), new: times(next), registrants: people, creators, zoom_note: 'Zoom may send its own update email to registrants. That cannot be switched off.' };
}
// The console form sends tell_form, so an unticked box (which browsers leave out) means do not tell. Other callers tell unless they say 'off'.
const tell = (b, k) => b.tell_form ? b[k] === 'on' : b[k] !== 'off';
// One step. An unchanged time does nothing (no Zoom call, no email); a second identical submit is the same. Delegates to workshops.save so Zoom, reminders and history stay in one place.
async function reschedule(system, id, b, actor = 'owner') {
  const w = await first(system.pool, 'SELECT * FROM workshops WHERE id=$1', [id]) || fail(404);
  if (!zoneOk(b.timezone || w.timezone)) fail(400, 'Timezone is not valid.');
  const workshops = require('./workshops'), at = workshops.localInstant(b.date, b.time, b.timezone || w.timezone);
  if (+at === +new Date(w.starts_at) && (b.timezone || w.timezone) === w.timezone) return { changed: false };
  await workshops.save(system, id, { date: b.date, time: b.time, timezone: b.timezone || w.timezone, confirm: 'on', _notify: { registrants: tell(b, 'tell_registrants'), creators: tell(b, 'tell_creators'), actor } });
  require('./custom-values').invalidate(system.pool, 'all');
  return { changed: true };
}

module.exports = { LABELS, DEFAULT_ZONES, label, times, values, nextSession, ics, ghl, moved, preview, reschedule, NOTICE };
