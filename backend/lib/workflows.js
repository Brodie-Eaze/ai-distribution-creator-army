// Workflow engine (spec Packet 4): a port of AMALA lib/workflows.mjs onto Postgres and the events table.
// A workflow is one trigger plus a graph of steps. Publishing pins a version; runs stay on their version.
// Order inside a step is action then pointer, in one transaction with the run row locked, and every side effect
// carries the key wf:<run>:<step>, so a crash anywhere repeats nothing and drops nothing.
// `system` is { pool, privacy, env, log } as in lib/platform.js. `fx` is injected for what other packets own:
//   fx.workshop(db, {workshopId, contactId}) -> {title, starts_at, join_url?, replay_url?}   (packet 1)
//   fx.addToWorkshop(db, {contactId, workshop, key})                                          (packet 1)
//   fx.removeFromWorkshop(db, {workshopId, contactId, key, runId}) -> {status}                (packet 1)
//   fx.notifyInApp(db, {creatorId, topic, eventId, key})                                      (packet 5)
// Without them the steps that need them log skipped or failed; nothing is faked.
const crypto = require('node:crypto');
const dns = require('node:dns');
const net = require('node:net');
const https = require('node:https');
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const { token } = require('./security');
const platform = require('./platform');
const { CLAIM_BATCH, REAPER_MINUTES, BACKOFF_MINUTES, MAX_ATTEMPTS } = platform;

// Engineering constants. MAX_STEPS and the paused delay are AMALA's; the rest are spec 4.2, 4.5, 6.4.
const MAX_STEPS = 60, ENROL_BATCH = 200, PAUSED_MINUTES = 15, MAX_WAIT_DAYS = 3650, ENDPOINT_PAUSE_AFTER = 20,
  HTTP_TIMEOUT_MS = 10000, MAX_DEF_BYTES = 200000;
const DAY = 864e5, UNIT = { minutes: 60e3, hours: 3600e3, days: DAY };
const backoff = n => BACKOFF_MINUTES[Math.min(n, BACKOFF_MINUTES.length) - 1];
const safe = (msg, extra) => Object.assign(new Error(msg), { safe: msg }, extra);
const safeError = e => e?.safe ? String(e.safe).slice(0, 200) : e?.name === 'TimeoutError' ? 'The request timed out' : 'The step failed';
const audit = (db, action, target = '', detail = null) => db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)',
  [String(action).slice(0, 80), String(target).slice(0, 80), detail == null ? null : String(detail).slice(0, 500)]);
const plain = o => !!o && typeof o === 'object' && !Array.isArray(o);
const dict = o => Object.assign(Object.create(null), o);
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k) ? o[k] : undefined;

// ---------- Time zones (Intl, never a fixed offset) ----------
const localParts = (date, tz) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric',
  day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(date).filter(p => p.type !== 'literal').map(p => [p.type, +p.value]));
const offset = (date, tz) => { const p = localParts(date, tz); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date / 1000) * 1000; };
function zoned(y, mo, d, h, mi, tz) { // local wall time in tz -> Date
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let t = guess - offset(new Date(guess), tz);
  t = guess - offset(new Date(t), tz);
  return new Date(t);
}
const weekday = p => new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
const nextDay = (now, tz) => { const p = localParts(now, tz); return zoned(p.year, p.month, p.day + 1, 0, 0, tz); };
const dayStart = (now, tz) => { const p = localParts(now, tz); return zoned(p.year, p.month, p.day, 0, 0, tz); };
// Minute precision, as GHL's window start and end are 'HH:mm'.
const inWindow = (date, w, tz) => {
  const p = localParts(date, tz), s = +w.start_hour * 60 + +(w.start_minute || 0), e = +w.end_hour * 60 + +(w.end_minute || 0), m = p.hour * 60 + p.minute;
  return w.weekdays.includes(weekday(p)) && (s < e ? m >= s && m < e : m >= s || m < e);
};
// GHL window {start: 'HH:mm', end: 'HH:mm', days: [0..6]} (0 = Sunday) as our send_window shape. Null when it cannot be read.
function ghlWindow(w) {
  const hm = v => /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v ?? ''));
  const a = hm(w?.start), b = hm(w?.end);
  return a && b ? { start_hour: +a[1], start_minute: +a[2], end_hour: +b[1], end_minute: +b[2], weekdays: w.days } : null;
}
// null when now is inside the window, else the first quarter hour inside it (quarter hours cover every real zone offset).
function nextWindow(now, w, tz) {
  if (inWindow(now, w, tz)) return null;
  const q = 15 * 60e3;
  for (let t = Math.ceil(now / q) * q, i = 0; i < 8 * 96; i++, t += q) if (inWindow(new Date(t), w, tz)) return new Date(t);
  return null;
}

// ---------- Registries ----------
const Tr = (event, label, contact, creator, filters, workshop = false) => ({ event, label, contact, creator, filters, workshop });
// contact/creator: 'always', 'maybe' (skips at run time when absent) or 'never' (contact steps refused at publish).
const TRIGGERS = dict({
  creator_approved: Tr('creator.approved', 'Creator approved', 'never', 'always', []),
  link_clicked: Tr('link.clicked', 'Link clicked', 'never', 'always', ['creator', 'link_campaign', 'utm_source']),
  registered: Tr('registration.created', 'Registered for a workshop', 'always', 'maybe', ['workshop', 'creator', 'funnel', 'utm_source', 'first_only'], true),
  attended: Tr('attendance.recorded', 'Attended a workshop', 'always', 'maybe', ['workshop'], true),
  no_show: Tr('attendance.no_show', 'Did not attend', 'always', 'maybe', ['workshop'], true),
  sale_made: Tr('sale.created', 'Sale made', 'maybe', 'always', ['creator']),
  commission_available: Tr('commission.available', 'Commission available', 'never', 'always', ['creator']),
  payout_marked: Tr('payout.paid', 'Payout marked paid', 'never', 'always', ['creator']),
  // GHL inbound_webhook: an external system POSTs to a signed hook URL; runs with or without a contact (spec 4.2, 4.4).
  inbound_webhook: Tr('inbound.received', 'Inbound webhook', 'maybe', 'never', ['hook', 'label']),
  // GHL contact_tag: fires when a tag is applied or cleared.
  contact_tag: Tr('contact.tag_changed', 'Contact tag', 'always', 'maybe', ['tag', 'action'])
});
// GHL trigger keys stored as ours by cleanDef. 'appointment' carries a status filter: showed or noshow.
const TRIGGER_ALIAS = { trigger_link: 'link_clicked', form_submission: 'registered', payment_received: 'sale_made', order_submission: 'sale_made',
  affiliate_created: 'creator_approved' };
const APPOINTMENT_STATUS = { showed: 'attended', noshow: 'no_show' };
// A rescheduled session re-enrols the registered trigger as a new booking (GHL events.md W1 step 9).
const ALSO = { 'workshop.rescheduled': 'registered' };
const EVENT_TRIGGERS = [...new Set(Object.values(TRIGGERS).map(t => t.event))];
// A wait can also end on events no trigger starts from: zoom.connected (the join link exists, R-F30).
const WAIT_EVENTS = [...EVENT_TRIGGERS, 'zoom.connected'];
// GHL attendance outcome names (events.md 2.3): showed and noshow.
const OUTCOME = { attended: 'showed', no_show: 'noshow' };
const eq = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();
const FILTER = dict({
  creator: (v, e) => eq(e.creator_id, v),
  link_campaign: (v, e) => eq(e.data?.link_campaign, v),
  utm_source: (v, e) => eq(e.data?.utm_source, v),
  workshop: (v, e) => eq(e.data?.workshop_id, v),
  funnel: (v, e) => eq(e.data?.funnel_id, v),
  hook: (v, e) => eq(e.data?.hook_id, v),
  label: (v, e) => eq(e.data?.label, v),
  tag: (v, e) => eq(e.data?.tag, v),
  action: (v, e) => eq(e.data?.action, v),
  first_only: async (v, e, db) => v !== 'yes' || (!!e.contact_id &&
    !await first(db, "SELECT 1 AS x FROM events WHERE type='registration.created' AND contact_id=$1 AND id<$2", [e.contact_id, e.id]))
});
// A filter key the trigger does not list never matches: it must not read as "everyone" (AMALA FILTER).
// Filters are a {key: value} map (all must match) or GHL rows [{field, operator, value}] joined by trigger.match 'all' (AND) or 'any' (OR).
// Row operators: is / ==, is_not / !=, is-any-of, is-none-of (value a list).
const FILTER_OPS = ['is', '==', 'is_not', '!=', 'is-any-of', 'is-none-of'];
async function fits(trigger, e, db) {
  const allowed = TRIGGERS[trigger.type]?.filters || [];
  const one = async (k, v) => allowed.includes(k) && !!FILTER[k] && !!await FILTER[k](v, e, db);
  if (Array.isArray(trigger.filters)) {
    const results = [];
    for (const r of trigger.filters) {
      const op = r.operator || 'is', vals = Array.isArray(r.value) ? r.value : [r.value];
      if (!allowed.includes(r.field) || !FILTER_OPS.includes(op)) { results.push(false); continue; }
      const hits = [];
      for (const v of vals) hits.push(await one(r.field, v));
      results.push(['is', '=='].includes(op) ? hits[0] : ['is_not', '!='].includes(op) ? !hits[0] : op === 'is-any-of' ? hits.some(Boolean) : !hits.some(Boolean));
    }
    return !results.length || (trigger.match === 'any' ? results.some(Boolean) : results.every(Boolean));
  }
  for (const [k, v] of Object.entries(trigger.filters || {})) {
    if (v === '' || v == null) continue;
    if (!await one(k, v)) return false;
  }
  return true;
}

const STEPS = dict({
  if_else: { group: 'Logic', label: 'If or else', logic: true },
  wait: { group: 'Logic', label: 'Wait', logic: true },
  wait_event: { group: 'Logic', label: 'Wait for an event', logic: true },
  split: { group: 'Logic', label: 'Split', logic: true },
  goto: { group: 'Logic', label: 'Go to step', logic: true },
  add_workflow: { group: 'Logic', label: 'Add to workflow' },
  remove_workflow: { group: 'Logic', label: 'Remove from workflow' },
  drip: { group: 'Logic', label: 'Drip', logic: true },
  end: { group: 'Logic', label: 'End', logic: true },
  send_email: { group: 'Contact', label: 'Send email', contact: true, sends: 'email' },
  send_sms: { group: 'Contact', label: 'Send SMS', contact: true, sends: 'sms' },
  add_tag: { group: 'Contact', label: 'Add tag', contact: true },
  remove_tag: { group: 'Contact', label: 'Remove tag', contact: true },
  add_to_workshop: { group: 'Contact', label: 'Add to workshop', contact: true },
  remove_from_workshop: { group: 'Contact', label: 'Remove from workshop', contact: true },
  update_field: { group: 'Contact', label: 'Update contact field', contact: true },
  opt_out: { group: 'Contact', label: 'Stop messages to contact', contact: true },
  notify_creator: { group: 'Team', label: 'Notify creator' },
  notify_owner: { group: 'Team', label: 'Notify owner' },
  task: { group: 'Team', label: 'Create task' },
  note: { group: 'Team', label: 'Add note', contact: true },
  approval: { group: 'Team', label: 'Wait for approval', logic: true },
  team_email: { group: 'Team', label: 'Email the team' },
  webhook: { group: 'Connect', label: 'Send webhook' },
  slack: { group: 'Connect', label: 'Send to Slack' },
  update_custom_value: { group: 'Team', label: 'Update custom value' },
  workflow_goal: { group: 'Logic', label: 'Goal', logic: true },
  // Workshop funnel R-F45: emits handover.ready (ids only) and puts the guest in the console queue for sales.
  handover: { group: 'Team', label: 'Hand over to sales', contact: true }
});
// GHL action keys stored as ours by cleanDef. GHL has no separate wait-for-event action: its wait step in event mode is our wait_event.
const STEP_ALIAS = { email: 'send_email', sms: 'send_sms', add_contact_tag: 'add_tag', remove_contact_tag: 'remove_tag', internal_notification: 'notify_owner',
  workflow_split: 'split' };
// GHL removedReason values for why a run ended (workflows.md execution log).
const REASON = { end: 'end_of_workflow', goal: 'goal_action', deleted: 'deleted_workflow', past: 'wait_step_window_in_past', contact: 'contact_deleted',
  appointment: 'appointment-change', reply: 'contact_reply_stop_response' };
const TOPICS = ['welcome', 'sale', 'commission_reversed', 'commission_available', 'payout_paid', 'registration', 'attendance'];
const FACTS = ['event.has_replay', 'contact.tags', 'contact.registrations', 'contact.attended_any', 'contact.last_outcome', 'contact.bought', 'contact.sms_consent',
  'contact.first_source', 'contact.last_source', 'event.workshop_id', 'event.utm_source', 'event.creator_code', 'event.amount', 'creator.code', 'now.hour', 'now.weekday'];
const OPS = { is: 'is', is_not: 'is not', more_than: 'is more than', less_than: 'is less than', at_least: 'is at least', at_most: 'is at most', contains: 'contains',
  not_contains: 'does not contain', any_of: 'is any of', none_of: 'is none of', has_value: 'has a value', is_empty: 'is empty' };
// GHL operator keys (workflows.md conditions) read as ours.
const OP_ALIAS = { '==': 'is', '!=': 'is_not', '>': 'more_than', '<': 'less_than', '>=': 'at_least', '<=': 'at_most', notContain: 'not_contains',
  'is-any-of': 'any_of', 'is-none-of': 'none_of', has_no_value: 'is_empty' };

// ---------- Conditions (AMALA rule and matches, ops renamed to the spec) ----------
function rule(r, f) {
  const op = OP_ALIAS[r.op] || r.op;
  // contact.last_outcome reads GHL's showed / noshow; older definitions saying attended / no_show still match.
  const val = r.field === 'contact.last_outcome' && OUTCOME[r.value] ? OUTCOME[r.value] : r.value;
  const have = f[r.field], num = Array.isArray(have) ? NaN : +have, want = String(val ?? '').toLowerCase(),
    text = Array.isArray(have) ? have.join(' ').toLowerCase() : String(have ?? '').toLowerCase();
  r = { ...r, op, value: val };
  switch (op) {
    case 'is': return Array.isArray(have) ? have.map(x => String(x).toLowerCase()).includes(want) : typeof have === 'boolean' ? String(have) === want : text === want;
    case 'is_not': return !rule({ ...r, op: 'is' }, f);
    case 'more_than': return num > +r.value;
    case 'less_than': return num < +r.value;
    case 'at_least': return num >= +r.value;
    case 'at_most': return num <= +r.value;
    case 'contains': return text.includes(want);
    case 'not_contains': return !text.includes(want);
    case 'any_of': return (Array.isArray(r.value) ? r.value : [r.value]).some(v => rule({ ...r, op: 'is', value: v }, f));
    case 'none_of': return !rule({ ...r, op: 'any_of' }, f);
    case 'has_value': return Array.isArray(have) ? have.length > 0 : !!have;
    case 'is_empty': return !rule({ ...r, op: 'has_value' }, f);
  }
  return false;
}
const group = (when, f) => !!when?.rules?.length && (when.match === 'any' ? when.rules.some(r => rule(r, f)) : when.rules.every(r => rule(r, f)));
// GHL segments: several condition groups OR'd together; each group matches all or any of its rules.
const matches = (when, f) => Array.isArray(when?.segments) ? when.segments.some(g => group(g, f)) : group(when, f);
// Split: a stable per-run choice (spec 4.5), from a keyed hash so neighbouring run ids land in unrelated buckets
// and path is not tied to enrolment order (GHL random-split).
const SPLIT_KEY = 'ca-workflow-split';
const bucket = id => crypto.createHmac('sha256', SPLIT_KEY).update(String(id)).digest().readUInt32BE(0) % 100;
const pickPath = (s, id) => { let t = 0; const b = bucket(id); for (const p of s.paths) { t += +p.pct; if (b < t) return p; } return s.paths.at(-1); };

// ---------- Definition shape and validation ----------
const stepId = id => typeof id === 'string' && /^[\w-]{1,40}$/.test(id) && !['__proto__', 'constructor', 'prototype'].includes(id);
const blankDef = () => ({ trigger: { type: '', filters: {} }, settings: {}, start: null, steps: {} });
// The shape every stored definition has; null when it cannot be read. Steps live in a null-prototype object (AMALA cleanDef).
// GHL keys are read here once: trigger and action keys, operator keys, settings names, wait options. Stored defs keep reading.
function ghlStep(s) {
  if (!plain(s)) return s;
  let type = STEP_ALIAS[s.type] || s.type, config = plain(s.config) ? { ...s.config } : s.config;
  if (type === 'wait' && config?.kind === 'event') { type = 'wait_event'; delete config.kind; }
  if (type === 'wait' && config) {
    if (['next', 'skip'].includes(config.if_past)) config.if_past = 'continue';
    if (config.if_past === 'exit') config.if_past = 'end';
    // GHL timing relative to the event: before, after or now.
    if (plain(config.timing) && config.kind === 'until_workshop') {
      const t = config.timing, sign = t.when === 'before' ? -1 : 1;
      config.offset_minutes = t.when === 'now' ? 0 : whole(t.amount, 0, MAX_WAIT_DAYS) && UNIT[t.unit] ? sign * +t.amount * UNIT[t.unit] / 60e3 : '';
      delete config.timing;
    }
  }
  return type === s.type && config === s.config ? s : { ...s, type, config };
}
function cleanDef(def) {
  if (!plain(def) || !plain(def.trigger) || !plain(def.steps) || (def.settings !== undefined && !plain(def.settings))) return null;
  const steps = Object.create(null);
  for (const [id, raw] of Object.entries(def.steps)) {
    const s = ghlStep(raw);
    if (!stepId(id) || !plain(s) || s.id !== id || typeof s.type !== 'string' || (s.config !== undefined && !plain(s.config))) return null;
    for (const k of ['branches', 'paths']) if (s[k] !== undefined && !(Array.isArray(s[k]) && s[k].every(plain))) return null;
    const okWhen = w => plain(w) && Array.isArray(w.rules) && w.rules.every(plain);
    if ((s.branches || []).some(b => b.when !== undefined && !(plain(b.when) && (Array.isArray(b.when.segments) ? b.when.segments.every(okWhen) : okWhen(b.when))))) return null;
    for (const n of [s.next, s.elseNext, s.timeoutNext, s.config?.target_step, s.config?.reject_step, ...(s.branches || []).map(b => b.next), ...(s.paths || []).map(p => p.next)])
      if (n != null && n !== '' && !stepId(n)) return null;
    steps[id] = s;
  }
  if (def.start != null && !stepId(def.start)) return null;
  let type = String(def.trigger.type || ''), filters = plain(def.trigger.filters) || Array.isArray(def.trigger.filters) ? def.trigger.filters : {};
  if (Array.isArray(filters) && !filters.every(plain)) return null;
  type = TRIGGER_ALIAS[type] || type;
  if (type === 'appointment' && plain(filters)) { type = APPOINTMENT_STATUS[filters.status] || type; const { status, ...rest } = filters; filters = rest; }
  const settings = { ...(def.settings || {}) };
  if (typeof settings.allowReEntry === 'boolean' && settings.reenter === undefined) settings.reenter = settings.allowReEntry;
  if (typeof settings.stopOnResponse === 'boolean' && settings.stop_on_response === undefined) settings.stop_on_response = settings.stopOnResponse;
  if (settings.window != null && settings.send_window == null) settings.send_window = ghlWindow(settings.window) || settings.window;
  delete settings.allowReEntry; delete settings.stopOnResponse; delete settings.window;
  const trigger = { type, filters };
  if (Array.isArray(filters)) trigger.match = def.trigger.match === 'any' ? 'any' : 'all';
  return { trigger, settings, start: def.start || null, steps };
}
const pathNexts = s => [s.next, s.elseNext, s.timeoutNext, ...(s.branches || []).map(b => b.next), ...(s.paths || []).map(p => p.next)].filter(Boolean);
const nextsOf = s => [...pathNexts(s), s.config?.target_step, s.config?.reject_step].filter(Boolean);
const laterSteps = (def, s) => {
  const seen = new Set(), walk = id => { if (!id || seen.has(id) || !own(def.steps, id)) return; seen.add(id); pathNexts(def.steps[id]).forEach(walk); };
  pathNexts(s).forEach(walk); seen.delete(s.id); return seen;
};
const whole = (v, min, max) => String(v ?? '').trim() !== '' && Number.isSafeInteger(+v) && +v >= min && +v <= max;
const hour = v => whole(v, 0, 23);
const JOIN_FIELDS = /\{\{\s*(join_url|replay_url)\s*\}\}/;
const sendsContacts = def => Object.values(def.steps).some(s => STEPS[s.type]?.sends);
// GHL caps the numeric value at 3650 whatever the unit; the total also stays within MAX_WAIT_DAYS.
const withinWait = (amount, unit) => whole(amount, 1, MAX_WAIT_DAYS) && UNIT[unit] && +amount * UNIT[unit] <= MAX_WAIT_DAYS * DAY;
const minute = v => v == null || whole(v, 0, 59);
const goodWindow = w => plain(w) && hour(w.start_hour) && hour(w.end_hour) && minute(w.start_minute) && minute(w.end_minute) &&
  +w.start_hour * 60 + +(w.start_minute || 0) !== +w.end_hour * 60 + +(w.end_minute || 0) && Array.isArray(w.weekdays) && w.weekdays.length > 0 &&
  w.weekdays.every(d => Number.isInteger(d) && d >= 0 && d <= 6);
const tagsOk = text => { try { platform.outbox.checkTemplate(text); return true; } catch { return false; } };
const SLACK_FIELDS = ['creator_name', 'workflow_name', 'workshop_title', 'workshop_start', 'replay_url'];
const slackTextOk = text => tagsOk(text) && [...String(text).matchAll(/\{\{\s*([^{}]*?)\s*\}\}/g)]
  .every(([raw, k]) => SLACK_FIELDS.includes(k.trim()) || require('./custom-values').parse(raw)[0]?.ns === 'custom_values');
const CONTACT_FIELDS = ['first_name', 'last_name']; // The remaining contact columns are identity, consent or attribution.
const EFFECT_STEPS = new Set(['add_workflow', 'remove_workflow', 'task', 'note', 'notify_owner', 'slack', 'team_email', 'update_field', 'opt_out', 'remove_from_workshop', 'handover']);
const claimEffect = async (db, run, s) => !!(await db.query('INSERT INTO workflow_step_effects(key,run_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [`wf:${run.id}:${s.id}`, run.id])).rowCount;

// ctx: { templates: {id: {channel, text}}, endpoints: {id: status}, timezone, confirm }. Returns [{step, msg}], empty when publishable.
function validate(raw, ctx = {}) {
  const def = cleanDef(raw);
  if (!def) return [{ step: null, msg: 'The workflow could not be read' }];
  const errors = [], err = (step, msg) => errors.push({ step, msg }), S = def.steps, T = TRIGGERS[def.trigger.type], st = def.settings;
  const templates = ctx.templates || {}, endpoints = ctx.endpoints || {};
  if (!T) err(null, 'Choose a trigger');
  if (!def.start || !S[def.start]) err(null, 'Add a first step');
  if (typeof st.reenter !== 'boolean') err(null, 'Choose whether someone can enter this workflow again');
  if (st.goal != null && !(plain(st.goal) && EVENT_TRIGGERS.includes(st.goal.event_type))) err(null, 'The goal needs an event');
  // The send window holds send steps only (waits and other actions are not held), unlike GHL's window which covers every action.
  if (st.send_window != null && !goodWindow(st.send_window)) err(null, 'The send window needs a start time, an end time and at least one weekday');
  if (st.stop_on_response != null && typeof st.stop_on_response !== 'boolean') err(null, 'Stop on response must be on or off');
  if (st.daily_cap != null && !whole(st.daily_cap, 1, Number.MAX_SAFE_INTEGER)) err(null, 'The daily cap must be a whole number above 0');
  if ((st.send_window != null || st.daily_cap != null || Object.values(S).some(s => s.type === 'wait' && s.config?.kind === 'until_date')) && !ctx.timezone)
    err(null, 'Set the timezone in settings first');
  for (const s of Object.values(S)) {
    const M = STEPS[s.type], c = s.config || {};
    if (!M) { err(s.id, 'Unknown step'); continue; }
    for (const n of nextsOf(s)) if (!S[n]) err(s.id, 'Points at a step that does not exist');
    if (M.contact && T?.contact === 'never') err(s.id, 'This trigger has no contact to act on');
    const template = (id, channel) => {
      // GHL sms {body} and email {subject, body}: an inline message instead of a saved template.
      if ((id == null || id === '') && typeof c.body === 'string' && c.body.trim()) {
        if (c.body.length > 5000 || (channel === 'email' && !(typeof c.subject === 'string' && c.subject.trim() && c.subject.length <= 200))) return err(s.id, 'Enter a subject and a message');
        if (!tagsOk(c.body) || (c.subject && !tagsOk(c.subject))) return err(s.id, 'A merge field in the message is not known');
        if (JOIN_FIELDS.test(`${c.subject || ''} ${c.body}`) && !T?.workshop) err(s.id, 'Join and replay links only work when the trigger has a workshop');
        return;
      }
      const t = own(templates, String(id ?? ''));
      if (!t) return err(s.id, s.type === 'notify_creator' ? `Choose an ${channel === 'sms' ? 'SMS' : 'email'} template` : 'Choose a template or write a message');
      if (t.channel !== channel) return err(s.id, `Choose an ${channel === 'sms' ? 'SMS' : 'email'} template`);
      if (JOIN_FIELDS.test(t.text) && !T?.workshop) err(s.id, 'Join and replay links only work when the trigger has a workshop');
    };
    switch (s.type) {
      case 'goto':
        if (!S[c.target_step] || !laterSteps(def, s).has(c.target_step)) err(s.id, 'Choose a later step to go to');
        break;
      case 'add_workflow': case 'remove_workflow': {
        const w = own(ctx.workflows || {}, String(c.workflow_id ?? ''));
        if (!(s.type === 'remove_workflow' && c.workflow_id === 'all') && (!w || String(ctx.workflowId) === String(c.workflow_id) || (s.type === 'add_workflow' && w.status !== 'published')))
          err(s.id, s.type === 'add_workflow' ? 'Choose another published workflow' : 'Choose another workflow or all other workflows');
        if (s.type === 'add_workflow' && w) {
          const target = TRIGGERS[w.trigger];
          if ((target?.contact === 'always' && T?.contact === 'never') || (target?.creator === 'always' && T?.creator === 'never')) err(s.id, 'The other workflow needs a different subject');
        }
        break;
      }
      case 'drip':
        if (!whole(c.batch, 1, 1000000) || !withinWait(c.amount, c.unit)) err(s.id, 'Enter a batch above 0 and a time between 1 minute and 3650 days');
        break;
      case 'task': case 'note': case 'approval': case 'slack': {
        const text = s.type === 'task' ? c.title : c.text, max = s.type === 'task' ? 200 : 2000;
        if (typeof text !== 'string' || !text.trim() || text.length > max || !tagsOk(text)) err(s.id, `Enter text with known merge fields, up to ${max} characters`);
        const days = s.type === 'task' ? c.due_days : c.timeout_days;
        if (['task','approval'].includes(s.type) && days != null && days !== '' && !whole(days, 1, MAX_WAIT_DAYS)) err(s.id, 'Enter days between 1 and 3650, or leave blank');
        if (s.type === 'approval' && c.reject_step && !laterSteps(def, s).has(c.reject_step)) err(s.id, 'Choose a later step for rejection');
        if (s.type === 'slack') {
          if (!ctx.slackSet) err(s.id, 'Set the Slack webhook URL in settings first');
          if (!slackTextOk(text)) err(s.id, 'Slack allows only creator name, workflow name, workshop details and custom values');
        }
        break;
      }
      case 'team_email':
        if (typeof c.to !== 'string' || !/^[^{}\s@]{1,100}@[^{}\s@]{1,150}\.[^{}\s@]{2,40}$/.test(c.to)) err(s.id, 'Enter a fixed team email address');
        if (typeof c.subject !== 'string' || !c.subject.trim() || c.subject.length > 200 || typeof c.body !== 'string' || !c.body.trim() || c.body.length > 5000 || !tagsOk(c.subject) || !tagsOk(c.body)) err(s.id, 'Enter a subject and message with known merge fields');
        break;
      case 'update_field':
        if (!CONTACT_FIELDS.includes(c.field)) err(s.id, 'Choose first name or last name');
        if (typeof c.value !== 'string' || c.value.length > 200 || !tagsOk(c.value)) err(s.id, 'Enter a value up to 200 characters with known merge fields');
        break;
      case 'opt_out':
        if (!Array.isArray(c.channels) || !c.channels.length || !c.channels.every(ch => ['email', 'sms'].includes(ch))) err(s.id, 'Choose email and/or SMS');
        break;
      case 'if_else':
        if (!s.branches?.length) err(s.id, 'Add at least one branch');
        for (const b of s.branches || []) {
          const groups = Array.isArray(b.when?.segments) ? b.when.segments : [b.when];
          if (!groups.length || !groups.every(g => g?.rules?.length && g.rules.every(r => FACTS.includes(r.field) && Object.hasOwn(OPS, OP_ALIAS[r.op] || r.op)))) err(s.id, 'Each branch needs a condition');
          if (b.label != null && (typeof b.label !== 'string' || !b.label.trim() || b.label.length > 50)) err(s.id, 'Branch names are 1 to 50 characters');
        }
        break;
      case 'split': {
        const p = s.paths || [];
        if (p.length < 2 || p.length > 10) err(s.id, 'A split needs 2 to 10 paths');
        if (!p.every(x => whole(x.pct, 1, 100)) || p.reduce((a, x) => a + +x.pct, 0) !== 100) err(s.id, 'Split must add up to 100');
        break;
      }
      case 'wait':
        if (c.kind === 'duration') { if (!withinWait(c.amount, c.unit)) err(s.id, `Wait between 1 minute and ${MAX_WAIT_DAYS} days`); }
        else if (c.kind === 'until_workshop') {
          if (!T?.workshop) err(s.id, 'This trigger has no workshop');
          if (!whole(c.offset_minutes, -MAX_WAIT_DAYS * 1440, MAX_WAIT_DAYS * 1440)) err(s.id, 'Enter minutes before or after the workshop start');
        } else if (c.kind === 'until_date') { if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(c.at || '')) || isNaN(Date.parse(c.at + 'Z'))) err(s.id, 'Enter a date and time'); }
        else err(s.id, 'Choose how to wait');
        if (['until_workshop', 'until_date'].includes(c.kind) && !['continue', 'end', 'specific_step'].includes(c.if_past)) err(s.id, 'Choose what happens when the time has passed');
        if (c.if_past === 'specific_step' && !S[c.target_step]) err(s.id, 'Choose the step to go to when the time has passed');
        if (c.window != null && !ghlWindow(c.window)) err(s.id, 'The wait window needs a start, an end and at least one day');
        break;
      case 'wait_event':
        if (!WAIT_EVENTS.includes(c.event_type) || (c.or_event_type != null && c.or_event_type !== '' && !WAIT_EVENTS.includes(c.or_event_type))) err(s.id, 'Choose the event to wait for');
        if (!withinWait(c.timeout_amount, c.timeout_unit)) err(s.id, `Time out between 1 minute and ${MAX_WAIT_DAYS} days`);
        break;
      case 'send_email': case 'send_sms':
        template(c.template_id, M.sends);
        // R-F43: transactional (join link, reminders) or marketing. Absent means marketing, as every older workflow is.
        if (c.class != null && !['transactional', 'marketing'].includes(c.class)) err(s.id, 'Choose transactional or marketing');
        if (c.stale_after_minutes != null && c.stale_after_minutes !== '' && !whole(c.stale_after_minutes, 1, 43200)) err(s.id, 'Enter stale after minutes between 1 and 43200, or leave blank');
        break;
      case 'add_tag': case 'remove_tag': if (!/^[a-z0-9][a-z0-9 _-]{0,39}$/.test(String(c.tag || ''))) err(s.id, 'Enter a tag in lower case, up to 40 characters'); break;
      case 'add_to_workshop': if (!(c.workshop === 'next_open' || /^[1-9]\d{0,17}$/.test(String(c.workshop || '')))) err(s.id, 'Choose a workshop'); break;
      case 'remove_from_workshop':
        if (c.workshop === 'trigger') { if (!T?.workshop) err(s.id, 'This trigger has no workshop'); }
        else if (!/^[1-9]\d{0,17}$/.test(String(c.workshop || ''))) err(s.id, 'Choose a workshop');
        break;
      case 'notify_creator':
        if (!TOPICS.includes(c.topic)) err(s.id, 'Choose a topic');
        if (!Array.isArray(c.channels) || !c.channels.length || !c.channels.every(x => ['in_app', 'email', 'sms'].includes(x))) err(s.id, 'Choose at least one channel');
        if (T?.creator === 'never') err(s.id, 'This trigger has no creator');
        // No built in creator message exists: each chosen message channel needs its template.
        for (const ch of ['email', 'sms']) if (c.channels?.includes(ch) || c.templates?.[ch]) template(c.templates?.[ch], ch);
        break;
      case 'notify_owner':
        if (typeof c.text !== 'string' || !c.text.trim() || c.text.length > 300) err(s.id, 'Enter the alert text, up to 300 characters');
        else if (!tagsOk(c.text)) err(s.id, 'A merge field in the alert text is not known');
        break;
      case 'webhook':
        if (own(endpoints, String(c.endpoint_id ?? '')) !== 'active') err(s.id, 'Choose an active webhook endpoint');
        if (!Array.isArray(c.fields) || !c.fields.every(f => typeof f === 'string' && /^\w{1,40}$/.test(f))) err(s.id, 'Choose the fields to send');
        // GHL customData: key and value pairs; values may hold {{custom_values.*}} tags (rendered in json mode).
        if (c.customData != null && !(Array.isArray(c.customData) && c.customData.length <= 30 &&
          c.customData.every(d => plain(d) && /^\w{1,40}$/.test(String(d.key)) && typeof d.value === 'string' && d.value.length <= 1000 && tagsOk(d.value)))) err(s.id, 'Custom data needs a key and a value on each row');
        break;
      case 'update_custom_value':
        if (!/^[1-9]\d{0,17}$/.test(String(c.custom_value_id ?? ''))) err(s.id, 'Choose a custom value');
        if (typeof c.value !== 'string' || c.value.length > 5000 || !tagsOk(c.value)) err(s.id, 'Enter the new value, up to 5000 characters');
        break;
      case 'workflow_goal':
        if (!Array.isArray(c.event_types) || !c.event_types.length || !c.event_types.every(t => EVENT_TRIGGERS.includes(t))) err(s.id, 'Choose the goal events');
        if (!['continue', 'wait', 'exit'].includes(c.fallback)) err(s.id, 'Choose what happens when the goal is not met');
        break;
    }
  }
  if (S[def.start]) {
    const seen = new Set(), walk = id => { if (!id || seen.has(id) || !S[id]) return; seen.add(id); nextsOf(S[id]).forEach(walk); };
    walk(def.start);
    for (const s of Object.values(S)) if (!seen.has(s.id)) err(s.id, 'Nothing leads to this step');
    const onPath = new Set(), checked = new Set(), loops = id => { if (!S[id] || checked.has(id)) return false; if (onPath.has(id)) return true; onPath.add(id); const r = nextsOf(S[id]).some(loops); onPath.delete(id); checked.add(id); return r; };
    if (loops(def.start)) err(null, 'Steps cannot loop back');
  }
  if (sendsContacts(def) && !ctx.confirm) err(null, 'This workflow sends messages to people. Tick confirm to publish.');
  return errors;
}

// ---------- Facts for conditions (4.6), re-read every step ----------
async function facts(db, run, ev, now, tz) {
  const c = run.contact_id ? await first(db, `SELECT c.sms_consent_at, c.attribution_source->>'utmSource' AS first_source,
      c.last_attribution_source->>'utmSource' AS last_source,
      (SELECT coalesce(array_agg(tag ORDER BY tag), '{}') FROM contact_tags WHERE contact_id=c.id) AS tags,
      (SELECT count(*)::int FROM registrations WHERE contact_id=c.id) AS registrations,
      EXISTS (SELECT 1 FROM registrations WHERE contact_id=c.id AND attended_at IS NOT NULL) AS attended_any,
      (SELECT CASE type WHEN 'attendance.recorded' THEN 'showed' ELSE 'noshow' END FROM events
        WHERE contact_id=c.id AND type IN ('attendance.recorded','attendance.no_show') ORDER BY occurred_at DESC, id DESC LIMIT 1) AS last_outcome,
      EXISTS (SELECT 1 FROM payments WHERE contact_id=c.id AND refunded_amount < gross) AS bought
    FROM contacts c WHERE c.id=$1`, [run.contact_id]) : null;
  const code = async id => id ? (await first(db, 'SELECT code FROM creators WHERE id=$1', [id]))?.code || '' : '';
  const p = localParts(now, tz);
  const w = /^\d{1,18}$/.test(String(ev.data?.workshop_id ?? '')) ? await first(db, 'SELECT replay_url,replay_expires_at FROM workshops WHERE id=$1', [ev.data.workshop_id]) : null;
  return {
    'contact.tags': c?.tags || [], 'contact.registrations': c?.registrations || 0, 'contact.attended_any': !!c?.attended_any,
    'contact.last_outcome': c?.last_outcome || '', 'contact.bought': !!c?.bought, 'contact.sms_consent': !!c?.sms_consent_at,
    'contact.first_source': c?.first_source || '', 'contact.last_source': c?.last_source || '',
    'event.workshop_id': ev.data?.workshop_id ?? '', 'event.utm_source': ev.data?.utm_source ?? '', 'event.creator_code': await code(ev.creator_id),
    'event.amount': Number.isSafeInteger(ev.data?.amount) ? ev.data.amount : '', 'creator.code': await code(run.creator_id),
    'now.hour': p.hour, 'now.weekday': String(weekday(p)),
    'event.has_replay': !!w?.replay_url && (!w.replay_expires_at || new Date(w.replay_expires_at) > now)
  };
}

// ---------- Effects ----------
const PROFILE_CTX = 'contacts.profile_enc';
async function contactRow(db, system, id) {
  const c = await first(db, 'SELECT * FROM contacts WHERE id=$1', [id]);
  if (!c || c.forgotten_at) return null;
  return { ...c, ...JSON.parse(system.privacy.decrypt(c.profile_enc, PROFILE_CTX)) };
}
const toHmac = (system, channel, to) => channel === 'email' ? system.privacy.email(to) : platform.phoneHmac(system.env, to);
const template = async (db, id, channel) => await first(db, 'SELECT * FROM message_templates WHERE id=$1 AND channel=$2 AND deleted_at IS NULL',
  [/^\d{1,18}$/.test(String(id)) ? id : 0, channel]) || (() => { throw safe('The template is missing'); })();
const money = (cents, currency) => new Intl.NumberFormat('en-AU', { style: 'currency', currency: String(currency || 'aud').toUpperCase() }).format(cents / 100);
async function mergeValues(db, system, run, ev, fx, tz) {
  const origin = new URL(system.env.PUBLIC_URL).origin, v = { hub_url: `${origin}/hub` }, fmt = o => new Intl.DateTimeFormat('en-AU', { timeZone: tz, ...o });
  if (run.contact_id) { const c = await contactRow(db, system, run.contact_id); if (c?.first_name) v.first_name = c.first_name; }
  if (run.creator_id) {
    const c = await first(db, 'SELECT code, display_name FROM creators WHERE id=$1', [run.creator_id]);
    if (c) { v.creator_name = system.privacy.decrypt(c.display_name, 'creators.display_name'); v.creator_link = await require('./links').mainUrl(db, system.env, { id: run.creator_id, code: c.code }); }
  }
  if (Number.isSafeInteger(ev.data?.amount)) v.commission_amount = money(ev.data.amount, ev.data.currency);
  if (ev.data?.available_on && !isNaN(Date.parse(ev.data.available_on))) v.available_on = fmt({ dateStyle: 'long' }).format(new Date(ev.data.available_on));
  if (ev.data?.workshop_id != null && fx.workshop) {
    const w = await fx.workshop(db, { workshopId: ev.data.workshop_id, contactId: run.contact_id });
    if (w?.title) v.workshop_title = w.title;
    if (w?.starts_at) v.workshop_start = fmt({ dateStyle: 'full', timeStyle: 'short' }).format(new Date(w.starts_at));
    if (w?.join_url) v.join_url = w.join_url;
    if (w?.replay_url) v.replay_url = w.replay_url;
  }
  return v;
}
async function creatorContact(db, system, creatorId, channel) {
  const c = await first(db, `SELECT a.payload_enc, to_jsonb(c)->>'sms_phone_enc' AS phone_enc, to_jsonb(c)->>'sms_opt_in_at' AS opt
    FROM creators c JOIN applications a ON a.id=c.application_id WHERE c.id=$1`, [creatorId]);
  if (!c) return null;
  if (channel === 'email') return JSON.parse(system.privacy.decrypt(c.payload_enc, 'applications.payload_enc')).email || null;
  // sms_phone_enc and sms_opt_in_at arrive with packet 5 (spec 5.2); context assumed to follow the table.column house rule.
  return c.opt && c.phone_enc ? system.privacy.decrypt(c.phone_enc, 'creators.sms_phone_enc') : null;
}

// Performs one action step inside the step transaction. Returns { outcome: 'ok'|'skipped', detail, sent? }.
async function perform(db, system, { run, s, ev, fx, tz, wfName, now, def }) {
  const c = s.config || {}, key = `wf:${run.id}:${s.id}`, skip = detail => ({ outcome: 'skipped', detail });
  if (STEPS[s.type].contact && !run.contact_id) return skip('No contact');
  const values = async () => ({ ...await mergeValues(db, system, run, ev, fx, tz), workflow_name: wfName });
  // Namespaced tags ({{custom_values.*}}) resolve with the event's workshop type, when it has one.
  const workshopTypeId = /^\d{1,18}$/.test(String(ev.data?.workshop_id ?? '')) && await first(db, "SELECT to_regclass('workshops') AS t").then(r => r?.t)
    ? (await first(db, 'SELECT workshop_type_id FROM workshops WHERE id=$1', [ev.data.workshop_id]))?.workshop_type_id ?? null : null;
  const render = async (text, max) => {
    const ctx = await platform.outbox.mergeContext(db, system, { contactId: run.contact_id, workshopTypeId }, [text]);
    let out;
    const v = await values(), allowed = s.type === 'slack' ? Object.fromEntries(SLACK_FIELDS.map(k => [k, v[k]])) : v;
    try { out = platform.outbox.render(text, allowed, ctx); } catch { throw safe('A merge field has no value'); }
    if (out.length > max) throw safe('The merged text is too long');
    return out;
  };
  if (EFFECT_STEPS.has(s.type) && STEPS[s.type].contact && !await contactRow(db, system, run.contact_id)) return skip('Contact was forgotten');
  if (EFFECT_STEPS.has(s.type) && !await claimEffect(db, run, s)) return skip('Step already completed');
  switch (s.type) {
    case 'add_workflow': {
      const w = await first(db, `SELECT w.id,w.version,v.def FROM workflows w JOIN workflow_versions v ON v.workflow_id=w.id AND v.version=w.version
        WHERE w.id=$1 AND w.status='published' FOR SHARE OF w`, [c.workflow_id]);
      if (!w || String(w.id) === String(run.workflow_id)) throw safe('The other workflow is not published');
      const t = TRIGGERS[w.def.trigger.type];
      if (!run.contact_id && !run.creator_id) throw safe('No subject to enrol');
      if ((t?.contact === 'always' && !run.contact_id) || (t?.creator === 'always' && !run.creator_id)) throw safe('The other workflow needs a different subject');
      const added = await enrol(db, system, w, { ...ev, contact_id: run.contact_id, creator_id: run.creator_id }, now, false, key);
      return { outcome: 'ok', detail: added ? 'Enrolled in the other workflow' : 'Already enrolled or re-entry is off' };
    }
    case 'remove_workflow': {
      if (!run.contact_id && !run.creator_id) return skip('No subject');
      if (String(c.workflow_id) === String(run.workflow_id)) throw safe('Choose another workflow');
      const active = await rows(db, `SELECT id FROM workflow_runs WHERE status IN ('waiting','running') AND workflow_id<>$1
        AND ($2::bigint IS NULL OR workflow_id=$2) AND CASE WHEN $3::bigint IS NOT NULL THEN contact_id=$3 ELSE contact_id IS NULL AND creator_id=$4 END
        ORDER BY id FOR UPDATE`, [run.workflow_id, c.workflow_id === 'all' ? null : c.workflow_id, run.contact_id, run.creator_id]);
      for (const r of active) await stopRunIn(db, system, r.id, 'Removed by a workflow', now);
      return { outcome: 'ok', detail: `Stopped ${active.length} other runs` };
    }
    case 'task': case 'approval': {
      const approval = s.type === 'approval', days = approval ? c.timeout_days : c.due_days;
      await db.query(`INSERT INTO owner_tasks(run_id,step,idempotency_key,kind,title_enc,contact_id,creator_id,due_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(idempotency_key) DO NOTHING`,
      [run.id, s.id, key, approval ? 'approval' : 'task', system.privacy.encrypt(await render(approval ? c.text : c.title, approval ? 2000 : 200), 'owner_tasks.title'),
        run.contact_id, run.creator_id, days ? new Date(+now + +days * DAY) : null]);
      return { outcome: 'ok', detail: 'Owner task created' };
    }
    case 'note':
      await db.query(`INSERT INTO contact_notes(contact_id,run_id,idempotency_key,body_enc) VALUES($1,$2,$3,$4) ON CONFLICT(idempotency_key) DO NOTHING`,
        [run.contact_id, run.id, key, system.privacy.encrypt(await render(c.text, 2000), 'contact_notes.body')]);
      return { outcome: 'ok', detail: 'Contact note saved' };
    case 'update_field': {
      if (!CONTACT_FIELDS.includes(c.field)) throw safe('That contact field cannot be changed');
      const p = await first(db, 'SELECT profile_enc FROM contacts WHERE id=$1 FOR UPDATE', [run.contact_id]);
      const profile = JSON.parse(system.privacy.decrypt(p.profile_enc, PROFILE_CTX));
      profile[c.field] = await render(c.value, 200);
      await db.query('UPDATE contacts SET profile_enc=$2,updated_at=now() WHERE id=$1', [run.contact_id, system.privacy.encrypt(JSON.stringify(profile), PROFILE_CTX)]);
      return { outcome: 'ok', detail: 'Contact name updated' };
    }
    case 'opt_out': {
      const p = await first(db, 'SELECT email_hmac,phone_hmac FROM contacts WHERE id=$1', [run.contact_id]);
      for (const ch of new Set(c.channels)) {
        const h = ch === 'email' ? p.email_hmac : ch === 'sms' ? p.phone_hmac : null;
        if (h) await platform.outbox.optOut({ ...system, pool: db }, { channel: ch, toHmac: h, reason: 'owner' });
      }
      return { outcome: 'ok', detail: 'Contact message preferences updated' };
    }
    case 'team_email':
      await platform.outbox.queue(db, system, { channel: 'email', audience: 'owner', to: c.to,
        subject: c.subject, body: c.body, values: await values(), mergeContactId: run.contact_id, workshopTypeId, marketing: false, idempotencyKey: key, source: 'workflow' });
      return { outcome: 'ok', detail: 'Team email queued' };
    case 'slack': {
      if (!slackTextOk(c.text)) throw safe('This message contains fields Slack cannot receive');
      const url = await platform.settings.readSlack(system, db);
      if (!url || !platform.settings.slackUrl(url)) throw safe('Set a Slack webhook URL first');
      await db.query(`INSERT INTO workflow_slack_deliveries(run_id,idempotency_key,url_enc,body_enc,next_attempt_at)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT(idempotency_key) DO NOTHING`, [run.id, key,
        system.privacy.encrypt(url, 'workflow_slack_deliveries.url'),
        system.privacy.encrypt(JSON.stringify({ text: await render(c.text, 2000) }), 'workflow_slack_deliveries.body'), now]);
      return { outcome: 'ok', detail: 'Slack message queued' };
    }
    case 'send_email': case 'send_sms': {
      const channel = STEPS[s.type].sends, p = await contactRow(db, system, run.contact_id);
      const t = (c.template_id == null || c.template_id === '') && c.body ? { subject: c.subject, body: c.body } : await template(db, c.template_id, channel);
      if (!p) return skip('Contact was forgotten');
      // R-F43: transactional email needs only a deliverable address; SMS always needs the SMS box ticked and no STOP.
      const transactional = c.class === 'transactional';
      if (channel === 'sms' && !p.sms_consent_at) return skip('No SMS consent');
      if (channel === 'sms' && p.sms_opted_out_at) return skip('Recipient replied STOP');
      if (channel === 'email' && !transactional && !p.email_consent_at) return skip('No email consent');
      const to = channel === 'email' ? p.email : p.phone;
      if (!to) return skip('No phone number');
      const supp = await platform.outbox.suppressionOf(db, channel, toHmac(system, channel, to));
      if (supp && !(transactional && supp === 'unsubscribed')) return skip('Recipient opted out');
      // R-F41: past its stale time the step is not sent; the drain also drops it if it waits too long in the queue.
      const staleAt = c.stale_after_minutes && run.due_at ? new Date(+new Date(run.due_at) + +c.stale_after_minutes * 60e3) : null;
      // Marketing: consent, quiet hours and the unsubscribe link all apply. Links are tracked through /mt/ (R-F48).
      const id = await platform.outbox.queue(db, system, { channel, audience: 'contact', contactId: run.contact_id, to, subject: t.subject, body: t.body,
        values: await values(), workshopTypeId, marketing: !transactional, transactional, staleAt, trackLinks: !!def?.settings?.journey, idempotencyKey: key, source: 'workflow' });
      return { outcome: 'ok', detail: id ? `Message ${id} queued` : 'Message already queued', sent: true };
    }
    // A real change emits contact.tag_changed, so contact_tag workflows can react (GHL contact_tag trigger).
    case 'add_tag': case 'remove_tag': {
      const added = s.type === 'add_tag', changed = added
        ? (await db.query('INSERT INTO contact_tags(contact_id,tag,run_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [run.contact_id, c.tag, run.id])).rowCount
        : (await db.query('DELETE FROM contact_tags WHERE contact_id=$1 AND tag=$2', [run.contact_id, c.tag])).rowCount;
      if (changed) await platform.events.emit(db, { type: 'contact.tag_changed', dedupeKey: `tag:${key}`, contactId: run.contact_id, creatorId: run.creator_id,
        occurredAt: now, data: { tag: c.tag, action: added ? 'added' : 'removed', run_id: Number(run.id) } });
      return { outcome: 'ok', detail: added ? `Tag ${c.tag}` : `Tag ${c.tag} removed` };
    }
    case 'update_custom_value': {
      const cv = require('./custom-values');
      const cur = await first(db, 'SELECT * FROM custom_values WHERE id=$1', [c.custom_value_id]);
      if (!cur) throw safe('The custom value is missing');
      if (c.only_if_current != null && c.only_if_current !== cur.value) return skip('The value had changed, left as it was');
      const r = cv.render(c.value, await cv.build(db, { workshopTypeId }), 'text');
      if (r.missing.length) throw safe(`Merge field ${r.missing[0]} has no value`);
      await cv.saveIn(db, { id: cur.id, name: cur.name, value: r.out }, { actor: `workflow:${run.id}`, viaWorkflow: true });
      return { outcome: 'ok', detail: `Custom value ${cur.key} updated` };
    }
    case 'add_to_workshop': {
      const p = await contactRow(db, system, run.contact_id);
      if (!p) return skip('Contact was forgotten');
      if (!p.email_consent_at) return skip('No email consent');
      if (!fx.addToWorkshop) throw safe('Workshops are not set up yet');
      await fx.addToWorkshop(db, { contactId: run.contact_id, workshop: c.workshop, key });
      return { outcome: 'ok', detail: `Added to workshop ${c.workshop}` };
    }
    case 'remove_from_workshop': {
      const workshopId = c.workshop === 'trigger' ? ev.data?.workshop_id : c.workshop;
      if (workshopId == null || workshopId === '') return skip('No workshop on this event');
      if (!fx.removeFromWorkshop) throw safe('Workshops are not set up yet');
      const r = await fx.removeFromWorkshop(db, { workshopId, contactId: run.contact_id, key, runId: run.id });
      if (r?.status === 'cancelled') return { outcome: 'ok', detail: `Removed from workshop ${workshopId}` };
      return skip(r?.status === 'closed' ? `Workshop ${workshopId} has started or closed` : `Not registered for workshop ${workshopId}`);
    }
    case 'notify_creator': {
      if (!run.creator_id) return skip('No creator');
      const done = [];
      let any = false;
      for (const ch of c.channels || []) {
        if (ch === 'in_app') {
          if (!fx.notifyInApp) { done.push('in app skipped'); continue; }
          await fx.notifyInApp(db, { creatorId: run.creator_id, topic: c.topic, eventId: ev.id, key: `${key}:in_app` });
          done.push('in app'); any = true; continue;
        }
        if (!c.templates?.[ch]) { done.push(`${ch} skipped, no template`); continue; }
        const t = await template(db, c.templates[ch], ch), to = await creatorContact(db, system, run.creator_id, ch);
        if (!to) { done.push(`${ch} skipped, no ${ch === 'sms' ? 'opted in phone' : 'address'}`); continue; }
        await platform.outbox.queue(db, system, { channel: ch, audience: 'creator', creatorId: run.creator_id, to, subject: t.subject, body: t.body,
          values: await values(), workshopTypeId, marketing: false, idempotencyKey: `${key}:${ch}`, source: 'workflow' });
        done.push(ch); any = true;
      }
      return { outcome: any ? 'ok' : 'skipped', detail: done.join(', ') };
    }
    case 'notify_owner': {
      const text = await render(c.text, 2000);
      await db.query(`INSERT INTO owner_alerts(run_id,idempotency_key,body_enc,contact_id,creator_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(idempotency_key) DO NOTHING`,
        [run.id, key, system.privacy.encrypt(text, 'owner_alerts.body'), run.contact_id, run.creator_id]);
      const to = c.email && (await platform.settings.get(db)).owner_notify_email;
      if (to) await platform.outbox.queue(db, system, { channel: 'email', audience: 'owner', to, subject: 'Workflow: {{workflow_name}}', body: c.text,
        values: await values(), mergeContactId: run.contact_id, workshopTypeId, marketing: false, idempotencyKey: key, source: 'workflow' });
      return { outcome: 'ok', detail: to ? 'Owner alerted and emailed' : 'Owner alerted in the console' };
    }
    case 'handover': {
      const sessionKey = ev.data?.workshop_id != null ? `w:${ev.data.workshop_id}` : 'none';
      await platform.events.emit(db, { type: 'handover.ready', dedupeKey: `handover:${run.contact_id}:${sessionKey}`, contactId: run.contact_id, creatorId: run.creator_id,
        occurredAt: now, data: { session_key: sessionKey, run_id: Number(run.id) } });
      await db.query(`INSERT INTO owner_tasks(run_id,step,idempotency_key,kind,title_enc,contact_id,creator_id) VALUES($1,$2,$3,'task',$4,$5,$6) ON CONFLICT(idempotency_key) DO NOTHING`,
        [run.id, s.id, key, system.privacy.encrypt('Ready for sales: a workshop guest attended. Open the contact and follow up.', 'owner_tasks.title'), run.contact_id, run.creator_id]);
      await require('./team').notify(system, 'handover', `${run.contact_id}:${sessionKey}`).catch(() => system.log?.('notify: handover alert not queued'));
      return { outcome: 'ok', detail: 'Handed over to sales' };
    }
    case 'webhook': {
      const e = await first(db, 'SELECT id,status FROM webhook_endpoints WHERE id=$1 AND partner_app_id IS NULL', [/^\d{1,18}$/.test(String(c.endpoint_id)) ? c.endpoint_id : 0]);
      if (e?.status !== 'active') return skip('Endpoint is not active');
      const data = {};
      for (const f of c.fields || []) if (ev.data && Object.hasOwn(ev.data, f)) data[f] = ev.data[f];
      // GHL customData pairs; values render custom value tags (the JSON encoding is done once, here).
      let custom;
      if (Array.isArray(c.customData) && c.customData.length) {
        const cv = require('./custom-values'), ctx = await cv.build(db, { workshopTypeId });
        custom = Object.fromEntries(c.customData.map(d => [d.key, cv.render(d.value, ctx, 'text').out]));
      }
      const body = JSON.stringify({ id: `evt_${ev.id}`, type: ev.type, api_version: 1, occurred_at: new Date(ev.occurred_at).toISOString(), data,
        ...(custom ? { custom_data: custom } : {}), workflow_run: Number(run.id) });
      await db.query(`INSERT INTO webhook_deliveries(endpoint_id,event_id,run_id,idempotency_key,body_enc,next_attempt_at) VALUES($1,$2,$3,$4,$5,$6)
        ON CONFLICT (idempotency_key) DO NOTHING`, [e.id, ev.id, run.id, key, system.privacy.encrypt(body, 'webhook_deliveries.body'), now]);
      return { outcome: 'ok', detail: `Webhook queued to endpoint ${e.id}` };
    }
  }
  throw safe('Unknown step');
}

// ---------- Runner ----------
const readCtx = (system, run) => run.ctx_enc ? JSON.parse(system.privacy.decrypt(run.ctx_enc, 'workflow_runs.ctx')) : {};
const sealCtx = (system, ctx) => system.privacy.encrypt(JSON.stringify(ctx), 'workflow_runs.ctx');
const log = (db, system, runId, s, outcome, { attempt = 1, detail = null, sent = false, now = new Date() } = {}) => db.query(
  'INSERT INTO workflow_log(run_id,ts,step,step_type,outcome,attempt,sent,detail_enc) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
  [runId, now, s?.id || null, s?.type || null, outcome, attempt, sent, detail == null ? null : system.privacy.encrypt(String(detail).slice(0, 2000), 'workflow_log.detail')]);
const end = async (db, runId, status, why) => {
  await db.query(`UPDATE workflow_runs SET status=$2,why=$3,ended_at=now(),wake_at=NULL,waiting=NULL,locked_at=NULL,updated_at=now()
    WHERE id=$1`, [runId, status, String(why).slice(0, 300)]);
  await db.query("UPDATE owner_tasks SET status='cancelled',resolved_at=now() WHERE run_id=$1 AND kind='approval' AND status='open'", [runId]);
};
// A run that carried on past a failed step ends failed, never done (AMALA finish).
async function finish(db, system, run, why, now) {
  const ctx = readCtx(system, run);
  await end(db, run.id, ctx.failed ? 'failed' : 'done', ctx.failed ? `A step failed: ${ctx.failed}` : why);
  await log(db, system, run.id, null, 'finished', { detail: ctx.failed ? 'Ended failed' : why, now });
}
const loadRun = (db, id) => first(db, `SELECT r.*, v.def, w.name AS wf_name FROM workflow_runs r
  JOIN workflow_versions v ON v.workflow_id=r.workflow_id AND v.version=r.version JOIN workflows w ON w.id=r.workflow_id WHERE r.id=$1 FOR UPDATE OF r`, [id]);

const CANCELLED = Symbol('cancelled');
async function waitUntil(db, c, ev, now, tz, fx) {
  if (c.kind === 'duration') return new Date(+now + +c.amount * UNIT[c.unit]);
  if (c.kind === 'until_date') { const [y, mo, d, h, mi] = c.at.split(/[-T:]/).map(Number); return zoned(y, mo, d, h, mi, tz); }
  if (c.kind === 'until_workshop') {
    const w = ev.data?.workshop_id != null && fx.workshop ? await fx.workshop(db, { workshopId: ev.data.workshop_id, contactId: ev.contact_id }) : null;
    if (w?.status === 'cancelled') return CANCELLED;
    if (!w?.starts_at) throw safe('The workshop start time is not known');
    return new Date(+new Date(w.starts_at) + +c.offset_minutes * 60e3);
  }
  throw safe('Unknown wait');
}

// True when one of the goal's events has happened for this run's subject since it entered.
const goalMet = async (db, run, types) => !!await first(db, `SELECT 1 AS x FROM events WHERE type = ANY($1) AND id > $2
  AND (CASE WHEN $3::bigint IS NOT NULL THEN contact_id=$3 ELSE contact_id IS NULL AND creator_id=$4 END) LIMIT 1`, [types, run.event_id, run.contact_id, run.creator_id]);
const reachable = (def, from, to) => { const seen = new Set(), walk = id => { if (!id || seen.has(id) || !own(def.steps, id)) return false; if (id === to) return true; seen.add(id); return nextsOf(def.steps[id]).some(walk); }; return walk(from); };

// One step per transaction, up to MAX_STEPS. Returns when the run parks, ends or is taken by someone else.
async function advance(system, runId, now, fx = {}) {
  const { pool } = system, tz = (await platform.settings.get(pool)).timezone || 'UTC';
  for (let i = 0; i < MAX_STEPS; i++) {
    let current = null, more;
    try {
      more = await transaction(pool, async db => {
        const run = await loadRun(db, runId);
        if (!run || run.status !== 'running') return false; // stopped meanwhile: theirs wins
        const def = run.def, s = own(def.steps, run.step);
        if (!s) { await finish(db, system, run, REASON.end, now); return false; }
        // GHL removes a deleted contact from the workflow (removedReason contact_deleted).
        if (run.contact_id && (await first(db, 'SELECT forgotten_at FROM contacts WHERE id=$1', [run.contact_id]))?.forgotten_at) {
          await log(db, system, run.id, s, 'stopped', { detail: 'Contact was forgotten', now });
          await end(db, run.id, 'stopped', REASON.contact);
          return false;
        }
        current = { run, s };
        const ev = await first(db, 'SELECT * FROM events WHERE id=$1', [run.event_id]), c = s.config || {}, attempt = run.attempts + 1;
        const go = async (to, outcome, detail, dueAt) => {
          await log(db, system, run.id, s, outcome, { attempt, detail, now });
          await db.query('UPDATE workflow_runs SET step=$2,waiting=NULL,attempts=0,due_at=COALESCE($3,due_at),updated_at=now() WHERE id=$1', [run.id, to || null, dueAt || null]);
          return true;
        };
        const park = async (at, waiting, detail) => {
          await log(db, system, run.id, s, 'waiting', { attempt, detail, now });
          await db.query("UPDATE workflow_runs SET status='waiting',wake_at=$2,waiting=$3,locked_at=NULL,updated_at=now() WHERE id=$1",
            [run.id, at, waiting && JSON.stringify(waiting)]);
          return false;
        };
        switch (s.type) {
          case 'goto': return go(c.target_step, 'ok', 'Went to the chosen step');
          case 'drip': {
            if (await first(db, 'SELECT 1 FROM workflow_step_effects WHERE key=$1', [`wf:${run.id}:${s.id}`])) return go(s.next, 'ok', 'Batch place already used');
            const slot = await first(db, `INSERT INTO workflow_drip_windows(workflow_id,step,ends_at,used) VALUES($1,$2,$3,1)
              ON CONFLICT(workflow_id,step) DO UPDATE SET
                ends_at=CASE WHEN workflow_drip_windows.ends_at<=$4 THEN $3 ELSE workflow_drip_windows.ends_at END,
                used=CASE WHEN workflow_drip_windows.ends_at<=$4 THEN 1 ELSE workflow_drip_windows.used+1 END
              WHERE workflow_drip_windows.ends_at<=$4 OR workflow_drip_windows.used<$5 RETURNING ends_at`,
            [run.workflow_id, s.id, new Date(+now + +c.amount * UNIT[c.unit]), now, c.batch]);
            if (!slot) {
              const w = await first(db, 'SELECT ends_at FROM workflow_drip_windows WHERE workflow_id=$1 AND step=$2', [run.workflow_id, s.id]);
              return park(w.ends_at, { step: s.id, drip: true }, 'Waiting for the next batch');
            }
            await claimEffect(db, run, s);
            return go(s.next, 'ok', 'Released in this batch');
          }
          case 'approval': {
            let item = await first(db, 'SELECT * FROM owner_tasks WHERE idempotency_key=$1 FOR UPDATE', [`wf:${run.id}:${s.id}`]);
            if (!item) {
              await perform(db, system, { run, s, ev, fx, tz, wfName: run.wf_name, now });
              item = await first(db, 'SELECT * FROM owner_tasks WHERE idempotency_key=$1 FOR UPDATE', [`wf:${run.id}:${s.id}`]);
            }
            if (item.status !== 'open') return go(item.status === 'approved' ? s.next : c.reject_step, 'woke', 'Approval already decided');
            if (item.due_at && new Date(item.due_at) <= now) {
              await decideApproval(db, system, run, s, item, 'timed_out', now); return false;
            }
            return park(item.due_at, { step: s.id, approval: item.id }, 'Waiting for owner approval');
          }
          case 'if_else': {
            const f = await facts(db, run, ev, now, tz), b = (s.branches || []).find(x => matches(x.when, f));
            return go(b ? b.next : s.elseNext, 'ok', b ? `Branch ${b.label || 'matched'}` : 'Else');
          }
          case 'split': { const p = pickPath(s, String(run.id)); return go(p.next, 'ok', `Path ${p.label || p.pct + '%'}`); }
          case 'end': await log(db, system, run.id, s, 'ok', { detail: 'End', now }); await finish(db, system, run, REASON.end, now); return false;
          case 'workflow_goal': {
            if (run.waiting?.step === s.id) return go(s.next, 'woke', 'Goal met');
            const met = await goalMet(db, run, c.event_types);
            if (met || c.fallback === 'continue') return go(s.next, 'ok', met ? 'Goal met' : 'Goal not met, carried on');
            if (c.fallback === 'wait') return park(null, { step: s.id, goal: c.event_types }, 'Waiting for the goal');
            await log(db, system, run.id, s, 'ok', { detail: 'Goal not met, ended', now });
            await finish(db, system, run, REASON.end, now);
            return false;
          }
          case 'wait': {
            const woke = run.waiting?.step === s.id;
            if (woke && (c.kind !== 'until_workshop' || run.waiting.skip)) return go(s.next, 'woke', 'Wait over', run.waiting.at && new Date(run.waiting.at));
            // until_workshop re-reads the workshop on waking: a reschedule parks it again, a cancel ends the run.
            let at = await waitUntil(db, c, ev, now, tz, fx);
            // Optional GHL wait window: the wait ends at the first moment inside it.
            const ww = c.window && ghlWindow(c.window);
            if (ww && at !== CANCELLED) at = nextWindow(at, ww, tz) || at;
            if (at === CANCELLED) {
              await log(db, system, run.id, s, 'ok', { detail: 'The workshop was cancelled, ended', now });
              await finish(db, system, run, 'Workshop cancelled', now);
              return false;
            }
            if (at > now) return park(at, { step: s.id, at: at.toISOString() }, `Waiting until ${at.toISOString()}`);
            if (woke && (!run.waiting.at || +at === +new Date(run.waiting.at))) return go(s.next, 'woke', 'Wait over', at);
            if (c.if_past === 'specific_step') return go(c.target_step, 'ok', 'Time had passed, went to the chosen step', at);
            if (c.if_past !== 'end') return go(s.next, 'ok', 'Time had passed, carried on', at);
            await log(db, system, run.id, s, 'ok', { detail: 'Time had passed, ended', now });
            await finish(db, system, run, REASON.past, now);
            return false;
          }
          case 'wait_event': {
            if (run.waiting?.step === s.id) return go(s.timeoutNext, 'woke', 'Timed out');
            const types = [c.event_type, c.or_event_type].filter(Boolean);
            // The event may have happened before the run got here (a Zoom link made inline at sign-up): look first.
            const seen = run.contact_id && await first(db, `SELECT 1 AS x FROM events WHERE type=ANY($1) AND contact_id=$2 AND id>$3
              AND ($4::text IS NULL OR data->>'workshop_id'=$4) LIMIT 1`, [types, run.contact_id, run.event_id, ev.data?.workshop_id == null ? null : String(ev.data.workshop_id)]);
            if (seen) return go(s.next, 'ok', 'Event had already happened');
            return park(new Date(+now + +c.timeout_amount * UNIT[c.timeout_unit]), { step: s.id, event_type: c.event_type, or_event_type: c.or_event_type || null, next: s.next || null }, `Waiting for ${types.join(' or ')}`);
          }
        }
        const st = def.settings || {};
        // R-F41: a send step reached after its due time plus stale_after is logged skipped_stale and not sent.
        if (STEPS[s.type].sends && c.stale_after_minutes && run.due_at && +now > +new Date(run.due_at) + +c.stale_after_minutes * 60e3) {
          await log(db, system, run.id, s, 'skipped_stale', { attempt, detail: 'Too late to send', now });
          await db.query('UPDATE workflow_runs SET step=$2,attempts=0,updated_at=now() WHERE id=$1', [run.id, s.next || null]);
          return true;
        }
        // R-F43: the send window and daily cap hold marketing steps only, so a reminder is never held past its session.
        if (STEPS[s.type].sends && run.contact_id && c.class !== 'transactional') {
          const at = st.send_window && nextWindow(now, st.send_window, tz);
          if (at) return park(at, null, 'Held for the send window');
          if (st.daily_cap && Number((await first(db, `SELECT count(*) AS n FROM workflow_log l JOIN workflow_runs r ON r.id=l.run_id
              WHERE r.contact_id=$1 AND l.sent AND l.ts >= $2`, [run.contact_id, dayStart(now, tz)])).n) >= +st.daily_cap)
            return park(nextDay(now, tz), null, 'Held for the daily cap');
        }
        const res = await perform(db, system, { run, s, ev, fx, tz, wfName: run.wf_name, now, def });
        await fx.afterAction?.(s); // test hook: a crash between action and pointer
        await log(db, system, run.id, s, res.outcome, { attempt, detail: res.detail, sent: !!res.sent && res.outcome === 'ok', now });
        await db.query('UPDATE workflow_runs SET step=$2,attempts=0,updated_at=now() WHERE id=$1', [run.id, s.next || null]);
        return true;
      });
    } catch (e) {
      if (!current) throw e;
      more = await stepFailed(system, current, e, now);
    }
    if (!more) return;
  }
  await transaction(pool, db => end(db, runId, 'failed', 'Too many steps in one go'));
}

// The step's transaction rolled back. Safe errors that are not retryable fail at once; anything else backs off.
// After the last attempt an action step logs failed and the path carries on; a logic step ends the run failed.
async function stepFailed(system, { run, s }, e, now) {
  return transaction(system.pool, async db => {
    const cur = await first(db, 'SELECT * FROM workflow_runs WHERE id=$1 FOR UPDATE', [run.id]);
    if (!cur || cur.status !== 'running' || cur.step !== s.id) return false;
    const n = cur.attempts + 1, detail = e.status ? String(e.publicMessage || 'The step was refused').slice(0, 200) : safeError(e);
    if (!e.status && (!e.safe || e.retryable) && n < MAX_ATTEMPTS) {
      await log(db, system, run.id, s, 'retry', { attempt: n, detail, now });
      await db.query("UPDATE workflow_runs SET status='waiting',attempts=$2,wake_at=$3,locked_at=NULL,updated_at=now() WHERE id=$1",
        [run.id, n, new Date(+now + backoff(n) * 60e3)]);
      return false;
    }
    await log(db, system, run.id, s, 'failed', { attempt: n, detail, now });
    await audit(db, 'workflow step failed', `run:${run.id}`, `${s.type}: ${detail}`);
    if (STEPS[s.type]?.logic) { await end(db, run.id, 'failed', `${STEPS[s.type].label} failed: ${detail}`); return false; }
    const ctx = { ...readCtx(system, cur), failed: `${STEPS[s.type]?.label || s.type}, ${detail}`.slice(0, 200) };
    await db.query('UPDATE workflow_runs SET step=$2,attempts=0,ctx_enc=$3,updated_at=now() WHERE id=$1', [run.id, s.next || null, sealCtx(system, ctx)]);
    return true;
  });
}

// The event path and explicit enrolment share re-entry and dedupe. Explicit enrolment bypasses trigger filters.
async function enrol(db, system, w, e, now, again = false, key = null) {
  const def = w.def;
  const subject = e.contact_id ? `contact:${e.contact_id}` : e.creator_id ? `creator:${e.creator_id}` : null;
  if (!def.settings?.reenter && subject && !again) {
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`wf:${w.id}:${subject}`]);
    const seen = e.contact_id
      ? await first(db, 'SELECT 1 AS x FROM workflow_runs WHERE workflow_id=$1 AND contact_id=$2 LIMIT 1', [w.id, e.contact_id])
      : await first(db, 'SELECT 1 AS x FROM workflow_runs WHERE workflow_id=$1 AND contact_id IS NULL AND creator_id=$2 LIMIT 1', [w.id, e.creator_id]);
    if (seen) return 0;
  }
  const r = await first(db, `INSERT INTO workflow_runs(workflow_id,version,event_id,contact_id,creator_id,status,step,wake_at,ctx_enc)
    VALUES($1,$2,$3,$4,$5,'waiting',$6,$7,$8) ON CONFLICT (workflow_id,event_id) DO NOTHING RETURNING id`,
  [w.id, w.version, e.id, e.contact_id, e.creator_id, def.start, now, sealCtx(system, {})]);
  if (r) await log(db, system, r.id, null, 'entered', { detail: key ? `Entered by ${key}` : `Entered on ${e.type}`, now });
  return r ? 1 : 0;
}

// People who signed up before the journey was switched on for their session. They start at the wait for
// the day before message, which skips on to whatever is still to come. A sign-up the next pass will enrol itself is left to it, confirmation and all. Safe to run twice: one run per sign-up.
async function joinJourney(system, id, workshopId, now = new Date()) {
  return transaction(system.pool, async db => {
    const w = await first(db, "SELECT w.id,w.version,w.first_published_at,v.def FROM workflows w JOIN workflow_versions v ON v.workflow_id=w.id AND v.version=w.version WHERE w.id=$1 AND w.status='published'", [id]);
    if (!w) return 0;
    let n = 0;
    for (const e of await rows(db, `SELECT DISTINCT ON (e.contact_id) e.* FROM events e JOIN workshop_registrants g ON g.workshop_id=$1 AND g.contact_id=e.contact_id AND g.status IN ('pending','registered')
      WHERE e.type='registration.created' AND e.data->>'workshop_id'=$1::text AND (e.workflows_done_at IS NOT NULL OR e.occurred_at<$3) AND NOT EXISTS (SELECT 1 FROM workflow_runs r JOIN events o ON o.id=r.event_id WHERE r.workflow_id=$2 AND r.contact_id=e.contact_id AND o.data->>'workshop_id'=$1::text)
      ORDER BY e.contact_id,e.id DESC`, [String(workshopId), id, w.first_published_at])) {
      if (!await enrol(db, system, w, e, now)) continue;
      if (w.def.steps.day_wait) await db.query("UPDATE workflow_runs SET step='day_wait' WHERE workflow_id=$1 AND event_id=$2", [id, e.id]);
      n++;
    }
    return n;
  });
}

// Enrolment for one locked event: goals stop runs, wait_event runs wake, matching published workflows enrol.
async function onEvent(db, system, e, published, now) {
  const subj = e.contact_id ? ['r.contact_id=$2', e.contact_id] : e.creator_id ? ['r.contact_id IS NULL AND r.creator_id=$2', e.creator_id] : null;
  if (subj) {
    for (const r of await rows(db, `WITH t AS (SELECT r.id, r.step FROM workflow_runs r JOIN workflow_versions v ON v.workflow_id=r.workflow_id AND v.version=r.version
        WHERE r.status IN ('waiting','running') AND v.def->'settings'->'goal'->>'event_type'=$1 AND ${subj[0]} AND r.event_id<$3 FOR UPDATE OF r)
      UPDATE workflow_runs r SET status='done',why=$4,ended_at=now(),wake_at=NULL,waiting=NULL,locked_at=NULL,updated_at=now()
      FROM t WHERE r.id=t.id RETURNING r.id, t.step`, [e.type, subj[1], e.id, REASON.goal]))
      await log(db, system, r.id, { id: r.step, type: 'goal' }, 'stopped', { detail: 'Goal reached', now });
    // Goal steps: a matching event moves a run that has not passed the goal straight to the step after it (AMALA checkGoal).
    for (const r of await rows(db, `SELECT r.id, r.step, v.def FROM workflow_runs r JOIN workflow_versions v ON v.workflow_id=r.workflow_id AND v.version=r.version
        WHERE r.status IN ('waiting','running') AND ${subj[0]} AND r.event_id<$3
          AND jsonb_path_exists(v.def, '$.steps.* ? (@.type == "workflow_goal" && @.config.event_types[*] == $t)', jsonb_build_object('t', $1::text))
        FOR UPDATE OF r`, [e.type, subj[1], e.id])) {
      const g = Object.values(r.def.steps).find(x => x.type === 'workflow_goal' && x.config?.event_types?.includes(e.type) && reachable(r.def, r.step, x.id));
      if (!g) continue;
      await db.query("UPDATE workflow_runs SET status='waiting',step=$2,waiting=NULL,wake_at=$3,attempts=0,updated_at=now() WHERE id=$1", [r.id, g.next || null, now]);
      await log(db, system, r.id, g, 'ok', { detail: `Goal met by ${e.type}, ${REASON.goal}`, now });
    }
    // stopOnResponse: a reply ends the runs that messaged this contact.
    if (e.type === 'message.replied' && e.contact_id) for (const r of await rows(db, `UPDATE workflow_runs r SET status='stopped',why=$2,ended_at=now(),wake_at=NULL,waiting=NULL,locked_at=NULL,updated_at=now()
        FROM workflow_versions v WHERE v.workflow_id=r.workflow_id AND v.version=r.version AND (v.def->'settings'->>'stop_on_response')::boolean
          AND r.status IN ('waiting','running') AND r.contact_id=$1 AND EXISTS (SELECT 1 FROM workflow_log l WHERE l.run_id=r.id AND l.sent) RETURNING r.id`, [e.contact_id, REASON.reply]))
      await log(db, system, r.id, null, 'stopped', { detail: 'Contact replied', now });
    // A rescheduled session is a new booking: runs started by the old booking end with appointment-change and the trigger enrols again below.
    // A journey run (settings.journey) is not stopped: its until_workshop wait re-reads the new time (WORKSHOP-FUNNEL R-F33).
    if (e.type === 'workshop.rescheduled' && e.contact_id) for (const r of await rows(db, `UPDATE workflow_runs r SET status='stopped',why=$3,ended_at=now(),wake_at=NULL,waiting=NULL,locked_at=NULL,updated_at=now()
        FROM events o, workflow_versions v WHERE o.id=r.event_id AND v.workflow_id=r.workflow_id AND v.version=r.version AND NOT COALESCE((v.def->'settings'->>'journey')::boolean, false)
          AND r.contact_id=$1 AND r.status IN ('waiting','running') AND o.type IN ('registration.created','workshop.rescheduled')
          AND o.data->>'workshop_id'=$2 AND r.event_id<$4 RETURNING r.id`, [e.contact_id, String(e.data?.workshop_id ?? ''), REASON.appointment, e.id]))
      await log(db, system, r.id, null, 'stopped', { detail: 'The session moved', now });
    // A cancelled registration ends the runs its booking started, except the run that cancelled it.
    if (e.type === 'registration.cancelled' && e.contact_id) for (const r of await rows(db, `UPDATE workflow_runs r SET status='stopped',why=$3,ended_at=now(),wake_at=NULL,waiting=NULL,locked_at=NULL,updated_at=now()
        FROM events o WHERE o.id=r.event_id AND r.contact_id=$1 AND r.status IN ('waiting','running') AND o.type IN ('registration.created','workshop.rescheduled')
          AND o.data->>'workshop_id'=$2 AND r.event_id<$4 AND r.id IS DISTINCT FROM $5::bigint RETURNING r.id`,
      [e.contact_id, String(e.data?.workshop_id ?? ''), REASON.appointment, e.id, e.data?.run_id ?? null]))
      await log(db, system, r.id, null, 'stopped', { detail: 'The registration was cancelled', now });
    for (const r of await rows(db, `WITH t AS (SELECT r.id, r.waiting FROM workflow_runs r
        WHERE r.status='waiting' AND (r.waiting->>'event_type'=$1 OR r.waiting->>'or_event_type'=$1) AND ${subj[0]} AND r.event_id<$3 FOR UPDATE OF r)
      UPDATE workflow_runs r SET step=t.waiting->>'next',waiting=NULL,wake_at=$4,attempts=0,updated_at=now() FROM t WHERE r.id=t.id RETURNING r.id, t.waiting`,
    [e.type, subj[1], e.id, now]))
      await log(db, system, r.id, { id: r.waiting.step, type: 'wait_event' }, 'woke', { detail: 'Event happened', now });
  }
  let n = 0;
  for (const w of published) {
    const def = w.def, T = TRIGGERS[def.trigger?.type];
    const again = ALSO[e.type] === def.trigger?.type;
    if (!T || (T.event !== e.type && !again) || new Date(e.occurred_at) < new Date(w.first_published_at) || !await fits(def.trigger, e, db)) continue;
    // The workshop journey runs only for sessions it is switched on for (F4), and a reschedule does not start it twice.
    if (def.settings?.journey && (again || !/^\d{1,18}$/.test(String(e.data?.workshop_id ?? ''))
      || !(await first(db, 'SELECT journey FROM workshops WHERE id=$1', [e.data.workshop_id]))?.journey)) continue;
    n += await enrol(db, system, w, e, now, again);
  }
  return n;
}
async function enrolPass(system, now) {
  const { pool } = system, skipped = [];
  const published = await rows(pool, `SELECT w.id, w.version, w.first_published_at, v.def FROM workflows w
    JOIN workflow_versions v ON v.workflow_id=w.id AND v.version=w.version WHERE w.status='published'`);
  let events = 0, enrolled = 0;
  for (let i = 0; i < ENROL_BATCH; i++) {
    let current = null;
    try {
      const n = await transaction(pool, async db => {
        current = await first(db, 'SELECT * FROM events WHERE workflows_done_at IS NULL AND NOT (id = ANY($1)) ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED', [skipped]);
        if (!current) return null;
        const k = await onEvent(db, system, current, published, now);
        await db.query('UPDATE events SET workflows_done_at=now() WHERE id=$1', [current.id]);
        return k;
      });
      if (n == null) break;
      events++; enrolled += n;
    } catch (error) {
      // shortcut: a failing event is retried every pass with no cap; add an attempts column if one ever sticks.
      if (!current) throw error;
      skipped.push(current.id);
      system.log?.(`workflows: enrol failed for event ${current.id}`);
    }
  }
  return { events, enrolled };
}
async function advancePass(system, now, fx) {
  const { pool } = system;
  await pool.query(`UPDATE workflow_runs SET status='waiting',wake_at=$2,locked_at=NULL,updated_at=now()
    WHERE status='running' AND locked_at < $2::timestamptz - $1 * interval '1 minute'`, [REAPER_MINUTES, now]);
  const claimed = await rows(pool, `UPDATE workflow_runs r SET status='running',locked_at=$2,updated_at=now() FROM workflows w
    WHERE w.id=r.workflow_id AND r.id IN (SELECT id FROM workflow_runs WHERE status='waiting' AND wake_at<=$2 ORDER BY wake_at,id LIMIT $1 FOR UPDATE SKIP LOCKED)
    RETURNING r.id, w.status AS wf_status`, [CLAIM_BATCH, now]);
  let advanced = 0;
  for (const r of claimed) {
    if (r.wf_status === 'paused') {
      await pool.query("UPDATE workflow_runs SET status='waiting',wake_at=$2,locked_at=NULL WHERE id=$1", [r.id, new Date(+now + PAUSED_MINUTES * 60e3)]);
      continue;
    }
    if (r.wf_status === 'archived') {
      await transaction(pool, async db => { await end(db, r.id, 'stopped', REASON.deleted); await log(db, system, r.id, null, 'stopped', { detail: 'Workflow archived', now }); });
      continue;
    }
    try { await advance(system, r.id, now, fx); advanced++; } catch { system.log?.(`workflows: run ${r.id} failed to advance`); }
  }
  return { claimed: claimed.length, advanced };
}

// ---------- Webhook delivery (spec 6.4 signing; SSRF guarded, address pinned by the lookup) ----------
// One SSRF guard for every outbound webhook: plugins.blocked and plugins.guardedLookup.
const { blocked, guardedLookup } = require('./plugins');
const safeLookup = guardedLookup();
function httpsPost(url, body, headers) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), host = u.hostname.replace(/^\[|\]$/g, '');
    if (u.protocol !== 'https:') return reject(safe('Only https is allowed'));
    if (net.isIP(host) && blocked(host)) return reject(safe('That address is not allowed'));
    const req = https.request(u, { method: 'POST', headers: { ...headers, 'content-length': Buffer.byteLength(body) }, lookup: safeLookup, timeout: HTTP_TIMEOUT_MS }, res => {
      let n = 0;
      res.on('data', chunk => { n += chunk.length; if (n > 1024) res.destroy(); });
      res.on('close', () => resolve(res.statusCode));
      res.on('error', () => resolve(res.statusCode));
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { name: 'TimeoutError' })));
    req.on('error', reject);
    req.end(body);
  });
}
const sign = (secret, t, body) => crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
// send(url, body, headers) -> status code. Injected in tests; defaults to the guarded https POST.
async function deliver(system, { send = httpsPost, now = new Date() } = {}) {
  const { pool } = system, out = { delivered: 0, retried: 0, failed: 0 };
  // Each deliverer claims only its own rows: this one workflow rows (run_id set) to owner endpoints; plugins.deliver the fan-out
  // rows, with the partner revoke and suspend checks. Both reapers only touch rows past REAPER_MINUTES.
  await pool.query(`UPDATE webhook_deliveries SET status='queued',locked_at=NULL WHERE status='sending' AND run_id IS NOT NULL AND locked_at < $2::timestamptz - $1 * interval '1 minute'`, [REAPER_MINUTES, now]);
  const claimed = await rows(pool, `UPDATE webhook_deliveries SET status='sending',locked_at=$2,attempts=attempts+1
    WHERE id IN (SELECT d.id FROM webhook_deliveries d JOIN webhook_endpoints e ON e.id=d.endpoint_id
      WHERE d.status='queued' AND d.run_id IS NOT NULL AND e.partner_app_id IS NULL AND d.next_attempt_at<=$2 AND e.status='active'
      ORDER BY d.next_attempt_at,d.id LIMIT $1 FOR UPDATE OF d SKIP LOCKED) RETURNING *,locked_at::text AS lock`, [CLAIM_BATCH, now]);
  for (const d of claimed) {
    if (!await platform.relock(pool, 'webhook_deliveries', 'sending', d)) continue;
    const e = await first(pool, 'SELECT * FROM webhook_endpoints WHERE id=$1', [d.endpoint_id]);
    let code = null, error = null;
    try {
      const body = system.privacy.decrypt(d.body_enc, 'webhook_deliveries.body'), t = Math.floor(+now / 1000);
      code = await send(e.url, body, { 'content-type': 'application/json', 'x-ca-signature': `t=${t},v1=${sign(system.privacy.decrypt(e.secret_enc, 'webhook_endpoints.secret'), t, body)}`,
        'x-ca-event-id': `evt_${d.event_id}`, 'idempotency-key': d.idempotency_key });
      if (!(code >= 200 && code < 300)) error = `The endpoint answered ${Number(code) || 'nothing'}`;
    } catch (err) { error = err?.safe ? safeError(err) : err?.name === 'TimeoutError' ? 'The request timed out' : 'The request failed'; }
    await transaction(pool, async db => {
      if (!error) {
        if (!(await db.query("UPDATE webhook_deliveries SET status='delivered',response_code=$2,delivered_at=now(),last_error=NULL,locked_at=NULL WHERE id=$1 AND locked_at=$3::timestamptz", [d.id, code, d.lock])).rowCount) return;
        await db.query('UPDATE webhook_endpoints SET consecutive_failures=0,last_ok_at=now(),last_error=NULL WHERE id=$1', [e.id]);
        out.delivered++; return;
      }
      const retry = d.attempts < MAX_ATTEMPTS;
      if (!(await db.query(`UPDATE webhook_deliveries SET status=$2,response_code=$3,last_error=$4,next_attempt_at=$5,locked_at=NULL WHERE id=$1 AND locked_at=$6::timestamptz`,
        [d.id, retry ? 'queued' : 'failed', Number.isInteger(code) ? code : null, error, retry ? new Date(+now + backoff(d.attempts) * 60e3) : d.next_attempt_at, d.lock])).rowCount) return;
      if (!retry) await audit(db, 'webhook delivery failed', String(d.id), error);
      const ep = await first(db, `UPDATE webhook_endpoints SET consecutive_failures=consecutive_failures+1,last_error=$2,
        status=CASE WHEN consecutive_failures+1>=$3 AND status='active' THEN 'paused' ELSE status END WHERE id=$1 RETURNING status,consecutive_failures`, [e.id, error, ENDPOINT_PAUSE_AFTER]);
      if (ep.status === 'paused' && ep.consecutive_failures === ENDPOINT_PAUSE_AFTER) await audit(db, 'webhook endpoint paused', String(e.id), `${ENDPOINT_PAUSE_AFTER} failures in a row`);
      out[retry ? 'retried' : 'failed']++;
    });
  }
  return out;
}

async function deliverSlack(system, { send = httpsPost, now = new Date() } = {}) {
  const { pool } = system, out = { delivered: 0, retried: 0, failed: 0 };
  await pool.query(`UPDATE workflow_slack_deliveries SET status=CASE WHEN attempts>=$3 THEN 'failed' ELSE 'queued' END,locked_at=NULL
    WHERE status='sending' AND locked_at<$2::timestamptz-$1*interval '1 minute'`, [REAPER_MINUTES, now, MAX_ATTEMPTS]);
  const claimed = await rows(pool, `UPDATE workflow_slack_deliveries SET status='sending',locked_at=$2,attempts=attempts+1
    WHERE id IN (SELECT id FROM workflow_slack_deliveries WHERE status='queued' AND next_attempt_at<=$2
      ORDER BY next_attempt_at,id LIMIT $1 FOR UPDATE SKIP LOCKED) RETURNING *,locked_at::text AS lock`, [CLAIM_BATCH, now]);
  for (const d of claimed) {
    if (!await platform.relock(pool, 'workflow_slack_deliveries', 'sending', d)) continue;
    let code = null, error = null;
    try {
      const url = system.privacy.decrypt(d.url_enc, 'workflow_slack_deliveries.url');
      if (!platform.settings.slackUrl(url)) throw safe('The Slack URL is not allowed');
      // shortcut: Slack cannot dedupe an uncertain delivery, use an idempotent relay if exactly-once delivery is required.
      code = await send(url, system.privacy.decrypt(d.body_enc, 'workflow_slack_deliveries.body'), { 'content-type': 'application/json', 'idempotency-key': d.idempotency_key });
      if (!(code >= 200 && code < 300)) error = `Slack answered ${Number(code) || 'nothing'}`;
    } catch { error = 'The Slack request failed'; }
    await transaction(pool, async db => {
      const retry = !!error && d.attempts < MAX_ATTEMPTS, status = !error ? 'delivered' : retry ? 'queued' : 'failed';
      const changed = await db.query(`UPDATE workflow_slack_deliveries SET status=$2,response_code=$3,last_error=$4,next_attempt_at=$5,
        delivered_at=CASE WHEN $2='delivered' THEN $7::timestamptz ELSE NULL END,locked_at=NULL WHERE id=$1 AND locked_at=$6::timestamptz`,
      [d.id, status, Number.isInteger(code) ? code : null, error, retry ? new Date(+now + backoff(d.attempts) * 60e3) : d.next_attempt_at, d.lock, now]);
      if (!changed.rowCount) return;
      if (status === 'failed') await audit(db, 'Slack delivery failed', String(d.id), error);
      out[!error ? 'delivered' : retry ? 'retried' : 'failed']++;
    });
  }
  return out;
}

// Owner webhook endpoints. The secret is generated here and returned once; it is never readable again.
const endpoints = {
  // Workflows target owner endpoints only. Partner endpoints get events through plugins.fanout, which checks creator approval.
  list: pool => rows(pool, "SELECT id,name,url,status,consecutive_failures,last_ok_at,last_error,created_at FROM webhook_endpoints WHERE status<>'deleted' AND partner_app_id IS NULL ORDER BY id"),
  async create(system, { name, url } = {}) {
    name = String(name || '').trim(); url = String(url || '').trim();
    if (!name || name.length > 80) fail(400, 'Enter a name, up to 80 characters.');
    let ok = false;
    try { const u = new URL(url); ok = u.protocol === 'https:' && !u.username && !u.password && url.length <= 500; } catch { /* not a URL */ }
    if (!ok) fail(400, 'The URL must start with https://');
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && blocked(host)) fail(400, 'That address is not allowed.');
    const secret = token();
    return transaction(system.pool, async db => {
      const r = await first(db, 'INSERT INTO webhook_endpoints(name,url,secret_enc) VALUES($1,$2,$3) RETURNING id', [name, url, system.privacy.encrypt(secret, 'webhook_endpoints.secret')]);
      await audit(db, 'webhook endpoint created', String(r.id));
      return { id: Number(r.id), secret };
    });
  },
  async rotate(system, id) {
    const secret = token();
    await transaction(system.pool, async db => {
      await first(db, "UPDATE webhook_endpoints SET secret_enc=$2 WHERE id=$1 AND status<>'deleted' AND partner_app_id IS NULL RETURNING id", [id, system.privacy.encrypt(secret, 'webhook_endpoints.secret')]) || fail(404);
      await audit(db, 'webhook endpoint secret rotated', String(id));
    });
    return { secret };
  },
  // 'active' (resume, resets the failure count), 'paused' or 'deleted'. Resuming re-queues nothing.
  async setStatus(pool, id, status) {
    if (!['active', 'paused', 'deleted'].includes(status)) fail(400);
    await transaction(pool, async db => {
      await first(db, "UPDATE webhook_endpoints SET status=$2,consecutive_failures=CASE WHEN $2='active' THEN 0 ELSE consecutive_failures END WHERE id=$1 AND status<>'deleted' AND partner_app_id IS NULL RETURNING id", [id, status]) || fail(404);
      await audit(db, `webhook endpoint ${status}`, String(id));
    });
  }
};

// ---------- Inbound webhooks (spec 4.2; GHL inbound_webhook trigger) ----------
// The route POST /hooks/inbound/:key calls inbound.receive with the raw body and the X-CA-Signature header. The email only
// finds an existing contact by HMAC; it never creates one and is never stored. Seen signatures older than a day are purged.
const INBOUND_MAX_BYTES = 20000, INBOUND_SEEN_DAYS = 1, LABEL = /^[\w -]{1,40}$/;
const inbound = {
  list: pool => rows(pool, "SELECT id,name,key,status,last_ok_at,created_at FROM inbound_hooks WHERE status<>'deleted' ORDER BY id"),
  async create(system, { name } = {}) {
    name = String(name || '').trim();
    if (!name || name.length > 80) fail(400, 'Enter a name, up to 80 characters.');
    const key = token(), secret = token();
    return transaction(system.pool, async db => {
      const r = await first(db, 'INSERT INTO inbound_hooks(name,key,secret_enc) VALUES($1,$2,$3) RETURNING id', [name, key, system.privacy.encrypt(secret, 'inbound_hooks.secret')]);
      await audit(db, 'inbound hook created', String(r.id));
      return { id: Number(r.id), key, secret };
    });
  },
  async rotate(system, id) {
    const secret = token();
    await transaction(system.pool, async db => {
      await first(db, "UPDATE inbound_hooks SET secret_enc=$2 WHERE id=$1 AND status<>'deleted' RETURNING id", [id, system.privacy.encrypt(secret, 'inbound_hooks.secret')]) || fail(404);
      await audit(db, 'inbound hook secret rotated', String(id));
    });
    return { secret };
  },
  async setStatus(pool, id, status) {
    if (!['active', 'paused', 'deleted'].includes(status)) fail(400);
    await transaction(pool, async db => {
      await first(db, "UPDATE inbound_hooks SET status=$2 WHERE id=$1 AND status<>'deleted' RETURNING id", [id, status]) || fail(404);
      await audit(db, `inbound hook ${status}`, String(id));
    });
  },
  // Returns { status: 200|401|400|413, event? }. 401 for an unknown or paused key and for any bad signature, with no detail.
  async receive(system, key, raw, header, now = Date.now()) {
    const body = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw ?? ''));
    if (body.length > INBOUND_MAX_BYTES) return { status: 413 };
    if (!/^[\w-]{24,64}$/.test(String(key || ''))) return { status: 401 };
    const hook = await first(system.pool, "SELECT * FROM inbound_hooks WHERE key=$1 AND status='active'", [key]);
    if (!hook) return { status: 401 };
    const { verifyStripe } = require('./security');
    if (!verifyStripe(body, header, system.privacy.decrypt(hook.secret_enc, 'inbound_hooks.secret'), now)) return { status: 401 };
    const sig = /(?:^|,)\s*v1=([a-f0-9]{64})/.exec(String(header))?.[1];
    let b; try { b = JSON.parse(body.toString('utf8') || '{}'); } catch { return { status: 400 }; }
    if (!plain(b) || (b.label != null && !LABEL.test(String(b.label))) || (b.email != null && typeof b.email !== 'string')) return { status: 400 };
    return transaction(system.pool, async db => {
      if (!(await db.query('INSERT INTO inbound_hook_seen(signature) VALUES($1) ON CONFLICT DO NOTHING', [sig])).rowCount) return { status: 200 };
      const contactId = b.email ? (await first(db, 'SELECT id FROM contacts WHERE email_hmac=$1 AND forgotten_at IS NULL', [system.privacy.email(b.email.trim())]))?.id || null : null;
      const event = await platform.events.emit(db, { type: 'inbound.received', dedupeKey: `in:${sig}`, contactId, occurredAt: new Date(now),
        data: { hook_id: Number(hook.id), label: b.label ?? null } });
      await db.query('UPDATE inbound_hooks SET last_ok_at=now() WHERE id=$1', [hook.id]);
      return { status: 200, event };
    });
  },
  purgeSeen: (pool, now = new Date()) => pool.query(`DELETE FROM inbound_hook_seen WHERE received_at < $1::timestamptz - $2 * interval '1 day'`, [now, INBOUND_SEEN_DAYS])
};

// ---------- Owner actions: create, drafts, versions, status ----------
async function publishContext(db) {
  const templates = {}, eps = {}, workflows = {};
  for (const t of await rows(db, 'SELECT id,channel,subject,body FROM message_templates WHERE deleted_at IS NULL')) templates[t.id] = { channel: t.channel, text: `${t.subject || ''} ${t.body}` };
  for (const e of await rows(db, 'SELECT id,status FROM webhook_endpoints WHERE partner_app_id IS NULL')) eps[e.id] = e.status;
  for (const w of await rows(db, `SELECT w.id,w.status,coalesce(v.def,w.draft)->'trigger'->>'type' AS trigger FROM workflows w
    LEFT JOIN workflow_versions v ON v.workflow_id=w.id AND v.version=w.version WHERE w.status<>'archived'`)) workflows[w.id] = w;
  const settings = await platform.settings.get(db);
  return { templates, endpoints: eps, workflows, timezone: settings.timezone, slackSet: settings.slack_webhook_url === 'set' };
}
async function checkStepRefs(db, def) {
  for (const s of Object.values(def.steps)) if (EFFECT_STEPS.has(s.type) || s.type === 'approval') {
    for (const text of [s.config?.text, s.config?.title, s.config?.subject, s.config?.body, s.config?.value])
      if (typeof text === 'string') await platform.outbox.checkTemplateRefs(db, text);
  }
}
const checkName = (name, folder) => {
  name = String(name ?? '').trim(); folder = String(folder ?? '').trim();
  if (!name || name.length > 120) fail(400, 'Enter a name, up to 120 characters.');
  if (folder.length > 60) fail(400, 'The folder name is too long.');
  return [name, folder];
};
async function create(pool, { name, folder = '', copyOf } = {}) {
  const [n, f] = checkName(name, folder);
  return transaction(pool, async db => {
    const def = copyOf ? (await first(db, 'SELECT draft FROM workflows WHERE id=$1', [copyOf]) || fail(404)).draft : blankDef();
    const r = await first(db, 'INSERT INTO workflows(name,folder,draft) VALUES($1,$2,$3) RETURNING id', [n, f, JSON.stringify(def)]);
    await audit(db, 'workflow created', String(r.id), copyOf ? `copy of ${copyOf}` : null);
    return Number(r.id);
  });
}
// Saves whatever shape is readable and returns the publish errors so the builder can mark nodes.
async function saveDraft(pool, id, { name, folder, def } = {}) {
  if (JSON.stringify(def ?? null).length > MAX_DEF_BYTES) fail(400, 'The workflow is too large.');
  const clean = cleanDef(def) || fail(400, 'The workflow could not be read.');
  return transaction(pool, async db => {
    const w = await first(db, "SELECT * FROM workflows WHERE id=$1 AND status<>'archived' FOR UPDATE", [id]) || fail(404);
    const [n, f] = checkName(name ?? w.name, folder ?? w.folder);
    await db.query('UPDATE workflows SET name=$2,folder=$3,draft=$4,sys_taken_over=sys_taken_over OR sys IS NOT NULL,updated_at=now() WHERE id=$1', [id, n, f, JSON.stringify(clean)]);
    await audit(db, 'workflow draft saved', String(id));
    return { errors: validate(clean, { ...await publishContext(db), workflowId: id, confirm: true }) };
  });
}
// A journey session sends nothing itself (WORKSHOP-FUNNEL F4), so it needs a published workflow with settings.journey.
const journeyReady = db => first(db, `SELECT 1 AS x FROM workflows w JOIN workflow_versions v ON v.workflow_id=w.id AND v.version=w.version
  WHERE w.status='published' AND COALESCE((v.def->'settings'->>'journey')::boolean, false) LIMIT 1`);
// Run after any change to which version is live (publish, pause, archive): refuses the change if a session still to run would go silent.
async function keepJourney(db) {
  if (!await journeyReady(db) && await first(db, "SELECT 1 AS x FROM workshops WHERE journey AND status IN ('draft','scheduled') LIMIT 1"))
    fail(409, 'A workshop session still uses the Workshop journey. Switch its journey off first.');
}
async function publish(pool, id, { confirm } = {}) {
  return transaction(pool, async db => {
    const w = await first(db, "SELECT * FROM workflows WHERE id=$1 AND status<>'archived' FOR UPDATE", [id]) || fail(404);
    const errors = validate(w.draft, { ...await publishContext(db), workflowId: id, confirm: confirm === 'on' || confirm === true });
    if (errors.length) return { errors };
    try { await checkStepRefs(db, w.draft); } catch (e) { if (e.status === 400) return { errors: [{ step: null, msg: 'A merge field is unknown or no longer exists' }] }; throw e; }
    const version = w.version + 1;
    await db.query('INSERT INTO workflow_versions(workflow_id,version,def) VALUES($1,$2,$3)', [id, version, JSON.stringify(cleanDef(w.draft))]);
    await db.query("UPDATE workflows SET status='published',version=$2,first_published_at=COALESCE(first_published_at,now()),updated_at=now() WHERE id=$1", [id, version]);
    // Republishing the journey with settings.journey off would leave its sessions' guests unmessaged.
    await keepJourney(db);
    await audit(db, 'workflow published', String(id), `version ${version}`);
    return { errors: [], version };
  });
}
const MOVES = { pause: ['published', 'paused'], resume: ['paused', 'published'], archive: [null, 'archived'] };
async function setStatus(pool, id, action) {
  const m = MOVES[action] || fail(400);
  await transaction(pool, async db => {
    await first(db, `UPDATE workflows SET status=$2,updated_at=now() WHERE id=$1 AND status<>'archived' AND ($3::text IS NULL OR status=$3) RETURNING id`, [id, m[1], m[0]]) || fail(409, 'The workflow cannot do that now.');
    await keepJourney(db);
    await audit(db, `workflow ${action}`, String(id));
  });
}
async function copyVersionToDraft(pool, id, version) {
  await transaction(pool, async db => {
    const v = await first(db, 'SELECT def FROM workflow_versions WHERE workflow_id=$1 AND version=$2', [id, version]) || fail(404);
    await first(db, "UPDATE workflows SET draft=$2,sys_taken_over=sys_taken_over OR sys IS NOT NULL,updated_at=now() WHERE id=$1 AND status<>'archived' RETURNING id", [id, JSON.stringify(v.def)]) || fail(404);
    await audit(db, 'workflow version copied to draft', String(id), `version ${version}`);
  });
}
const list = pool => rows(pool, `SELECT w.id,w.name,w.folder,w.status,w.version,w.sys,w.updated_at,w.draft->'trigger'->>'type' AS trigger,
  (SELECT count(*)::int FROM workflow_runs r WHERE r.workflow_id=w.id) AS enrolled,
  (SELECT count(*)::int FROM workflow_runs r WHERE r.workflow_id=w.id AND r.status IN ('waiting','running')) AS active,
  (SELECT count(*)::int FROM workflow_runs r WHERE r.workflow_id=w.id AND r.status='done') AS finished
  FROM workflows w ORDER BY w.updated_at DESC, w.id DESC`);
const get = async (pool, id) => await first(pool, 'SELECT * FROM workflows WHERE id=$1', [id]) || fail(404);
const versions = (pool, id) => rows(pool, 'SELECT version,published_at FROM workflow_versions WHERE workflow_id=$1 ORDER BY version DESC', [id]);
const runs = (pool, id, limit = 100) => rows(pool, `SELECT id,version,contact_id,creator_id,status,step,wake_at,started_at,ended_at,why FROM workflow_runs
  WHERE workflow_id=$1 ORDER BY started_at DESC, id DESC LIMIT $2`, [id, Math.min(+limit || 100, 500)]);
// Owner only (the route checks the admin cookie). Decrypts the log, so it writes an audit row.
async function runDetail(system, runId) {
  return transaction(system.pool, async db => {
    const run = await first(db, `SELECT r.id,r.workflow_id,r.version,r.event_id,r.contact_id,r.creator_id,r.status,r.step,r.wake_at,r.attempts,r.started_at,r.ended_at,r.why,
      coalesce(v.def->'steps'->r.step->>'type','') NOT IN ('approval','drip') AS can_skip
      FROM workflow_runs r JOIN workflow_versions v ON v.workflow_id=r.workflow_id AND v.version=r.version WHERE r.id=$1`, [runId]) || fail(404);
    await audit(db, 'workflow run view', String(run.id));
    const log = (await rows(db, 'SELECT ts,step,step_type,outcome,attempt,detail_enc FROM workflow_log WHERE run_id=$1 ORDER BY ts,id', [runId]))
      .map(({ detail_enc, ...l }) => ({ ...l, detail: detail_enc ? system.privacy.decrypt(detail_enc, 'workflow_log.detail') : '' }));
    const notes = run.contact_id ? (await rows(db, 'SELECT id,created_at,body_enc FROM contact_notes WHERE contact_id=$1 ORDER BY id', [run.contact_id]))
      .map(({ body_enc, ...n }) => ({ ...n, text: system.privacy.decrypt(body_enc, 'contact_notes.body') })) : [];
    return { run, log, notes };
  });
}
async function stopRunIn(db, system, runId, why, now = new Date()) {
  const r = await first(db, "SELECT id FROM workflow_runs WHERE id=$1 AND status IN ('waiting','running') FOR UPDATE", [runId]);
  if (!r) return false;
  await end(db, runId, 'stopped', why);
  await log(db, system, runId, null, 'stopped', { detail: why, now });
  await audit(db, 'workflow run stopped', String(runId));
  return true;
}
async function stopRun(system, runId) {
  await transaction(system.pool, async db => {
    if (!await stopRunIn(db, system, runId, 'Stopped by the owner')) fail(404);
  });
}
async function skipWait(pool, runId) {
  await transaction(pool, async db => {
    const run = await loadRun(db, runId) || fail(404);
    if (['approval','drip'].includes(run.def.steps[run.step]?.type)) fail(409, 'Use the task decision or wait for the next batch.');
    await first(db, "UPDATE workflow_runs SET wake_at=now(),waiting=CASE WHEN waiting IS NULL THEN NULL ELSE waiting || jsonb_build_object('skip',true) END,updated_at=now() WHERE id=$1 AND status='waiting' RETURNING id", [runId]) || fail(404);
    await audit(db, 'workflow wait skipped', String(runId));
  });
}

// Approval actions and the timeout use the same transition, with the run locked before its task.
async function decideApproval(db, system, run, s, item, status, now) {
  if (item.status !== 'open') return;
  await db.query('UPDATE owner_tasks SET status=$2,resolved_at=$3 WHERE id=$1', [item.id, status, now]);
  const to = status === 'approved' ? s.next : s.config?.reject_step;
  await log(db, system, run.id, s, 'woke', { detail: status === 'approved' ? 'Owner approved' : status === 'timed_out' ? 'Approval timed out' : 'Owner rejected', now });
  if (!to) return finish(db, system, run, REASON.end, now);
  await db.query("UPDATE workflow_runs SET status='waiting',step=$2,waiting=NULL,wake_at=$3,locked_at=NULL,attempts=0,updated_at=now() WHERE id=$1", [run.id, to, now]);
}
const OPEN_TASKS = "t.status='open' AND (t.kind='task' OR (r.status IN ('waiting','running') AND r.step=t.step))";
async function taskList(system, { quiet = false } = {}) {
  return transaction(system.pool, async db => {
    if (!quiet) await audit(db, 'owner tasks view');
    return (await rows(db, `SELECT t.*,r.workflow_id,w.name AS workflow_name FROM owner_tasks t JOIN workflow_runs r ON r.id=t.run_id
      JOIN workflows w ON w.id=r.workflow_id WHERE ${OPEN_TASKS} ORDER BY t.due_at NULLS LAST,t.id`))
      .map(({ title_enc, ...t }) => ({ ...t, title: system.privacy.decrypt(title_enc, 'owner_tasks.title') }));
  });
}
async function taskAction(system, id, action, now = new Date()) {
  if (!['done','approve','reject'].includes(action)) fail(400);
  return transaction(system.pool, async db => {
    const ref = await first(db, 'SELECT run_id FROM owner_tasks WHERE id=$1', [id]) || fail(404);
    const run = await loadRun(db, ref.run_id) || fail(404);
    const item = await first(db, 'SELECT * FROM owner_tasks WHERE id=$1 FOR UPDATE', [id]) || fail(404);
    if (item.status !== 'open') return;
    if (item.kind === 'task') {
      if (action !== 'done') fail(400);
      await db.query("UPDATE owner_tasks SET status='done',resolved_at=$2 WHERE id=$1", [id, now]);
    } else {
      if (action === 'done' || !['waiting','running'].includes(run.status) || run.step !== item.step || run.def.steps[item.step]?.type !== 'approval') fail(409, 'This run is no longer waiting for approval.');
      await decideApproval(db, system, run, run.def.steps[item.step], item,
        item.due_at && new Date(item.due_at) <= now ? 'timed_out' : action === 'approve' ? 'approved' : 'rejected', now);
    }
    await audit(db, 'owner task resolved', String(id), action);
  });
}
async function attentionCount(pool) {
  return Number((await first(pool, `SELECT (SELECT count(*) FROM owner_alerts WHERE read_at IS NULL) +
    (SELECT count(*) FROM owner_tasks t JOIN workflow_runs r ON r.id=t.run_id WHERE ${OPEN_TASKS}) AS n`)).n);
}
async function ownerAttention(system, { quiet = false } = {}) {
  return transaction(system.pool, async db => {
    if (!quiet) await audit(db, 'owner alerts view');
    const alerts = (await rows(db, 'SELECT id,run_id,body_enc,created_at FROM owner_alerts WHERE read_at IS NULL ORDER BY id DESC'))
      .map(({ body_enc, ...a }) => ({ ...a, text: system.privacy.decrypt(body_enc, 'owner_alerts.body') }));
    const tasks = Number((await first(db, `SELECT count(*) AS n FROM owner_tasks t JOIN workflow_runs r ON r.id=t.run_id WHERE ${OPEN_TASKS}`)).n);
    return { alerts, tasks };
  });
}
async function readAlert(pool, id) {
  await transaction(pool, async db => {
    await db.query('UPDATE owner_alerts SET read_at=coalesce(read_at,now()) WHERE id=$1', [id]);
    await audit(db, 'owner alert read', String(id));
  });
}

// Test tab: walks the definition against a real contact and writes nothing. The route writes its own audit row.
async function simulate(system, rawDef, contactId, now = new Date()) {
  const def = cleanDef(rawDef) || fail(400, 'The workflow could not be read.'), { pool } = system;
  const c = await first(pool, 'SELECT id,email_consent_at,sms_consent_at FROM contacts WHERE id=$1 AND forgotten_at IS NULL', [/^\d{1,18}$/.test(String(contactId)) ? contactId : 0]) || fail(404);
  const tz = (await platform.settings.get(pool)).timezone || 'UTC', T = TRIGGERS[def.trigger.type];
  const run = { id: 'test', contact_id: c.id, creator_id: null }, ev = { id: 0, type: T?.event, data: {}, contact_id: c.id, creator_id: null };
  const trail = [];
  let at = def.start;
  for (let i = 0; i < MAX_STEPS && at && own(def.steps, at); i++) {
    const s = def.steps[at], label = s.name || STEPS[s.type]?.label || s.type, cfg = s.config || {};
    let next = s.next, say;
    switch (s.type) {
      case 'goto': next = cfg.target_step; say = `Goes to ${def.steps[next]?.name || STEPS[def.steps[next]?.type]?.label || next}`; break;
      case 'add_workflow': say = `Would enrol this subject in workflow ${cfg.workflow_id}, respecting re-entry`; break;
      case 'remove_workflow': say = cfg.workflow_id === 'all' ? 'Would stop this subject in all other workflows' : `Would stop this subject in workflow ${cfg.workflow_id}`; break;
      case 'drip': say = `Releases at most ${cfg.batch} runs every ${cfg.amount} ${cfg.unit}. Live runs wait for an available batch place`; break;
      case 'task': say = `Would create an owner task${cfg.due_days ? ` due in ${cfg.due_days} days` : ''}`; break;
      case 'note': say = 'Would save an encrypted contact note'; break;
      case 'approval': say = `Waits for owner approval${cfg.timeout_days ? ` for up to ${cfg.timeout_days} days` : ''}. The test assumes approval`; break;
      case 'notify_owner': say = `Would create a console alert${cfg.email ? ' and optionally email the owner' : ''}`; break;
      case 'team_email': say = 'Would queue a team email'; break;
      case 'slack': say = 'Would queue a Slack message with delivery retries'; break;
      case 'update_field': say = `Would update contact ${cfg.field === 'last_name' ? 'last name' : 'first name'}`; break;
      case 'opt_out': say = `Would stop ${(cfg.channels || []).join(' and ')} messages to this contact`; break;
      case 'if_else': { const f = await facts(pool, run, ev, now, tz), b = (s.branches || []).find(x => matches(x.when, f)); next = b ? b.next : s.elseNext; say = b ? `Takes ${b.label || 'the matching branch'}` : 'Takes else'; break; }
      // Live runs pick a path per run, not per contact, so the test cannot say which one this person would get.
      case 'split': { const p = s.paths?.[0]; next = p?.next; say = `Live runs pick a path at random per run (${(s.paths || []).map(x => x.label || x.pct + '%').join(', ')}). The test follows ${p?.label || (p?.pct ?? '') + '%'}`; break; }
      case 'workflow_goal': say = `Goal: ${(cfg.event_types || []).join(', ')}; if not met, ${cfg.fallback || 'continue'}`; break;
      case 'wait': { const m = +cfg.offset_minutes || 0; say = cfg.kind === 'duration' ? `Waits ${cfg.amount} ${cfg.unit}` : cfg.kind === 'until_workshop'
        ? (m ? `Waits until ${Math.abs(m)} minutes ${m < 0 ? 'before' : 'after'} the workshop start` : 'Waits until the workshop start') : `Waits until ${String(cfg.at).replace('T', ' ')}`; break; }
      case 'wait_event': next = s.timeoutNext; say = `Assumes ${cfg.event_type} does not happen`; break;
      case 'end': next = null; say = 'Ends'; break;
      case 'send_email': say = c.email_consent_at ? 'Would queue an email' : 'Would skip, no email consent'; break;
      case 'send_sms': say = c.sms_consent_at ? 'Would queue an SMS' : 'Would skip, no SMS consent'; break;
      case 'add_to_workshop': say = c.email_consent_at ? `Would register for ${cfg.workshop === 'next_open' ? 'the next open session' : `workshop ${cfg.workshop}`}` : 'Would skip, no email consent'; break;
      case 'remove_from_workshop': say = cfg.workshop === 'trigger' ? 'Would cancel the registration for the trigger workshop' : `Would cancel the registration for workshop ${cfg.workshop}`; break;
      default: say = `Would ${label.toLowerCase()}`;
    }
    trail.push({ step: s.id, label, say });
    at = next;
  }
  return { trail, errors: validate(def, { ...await publishContext(pool), confirm: true }) };
}

const catalogue = () => ({
  triggers: Object.entries(TRIGGERS).map(([type, t]) => ({ type, label: t.label, event: t.event, filters: t.filters, contact: t.contact, creator: t.creator, workshop: t.workshop })),
  steps: Object.entries(STEPS).map(([type, s]) => ({ type, group: s.group, label: s.label })),
  facts: FACTS, ops: OPS, topics: TOPICS, units: Object.keys(UNIT)
});

// ---------- System seeds (drafts; the owner reviews, edits and publishes) ----------
// Each one is complete enough to publish as it stands. Nothing runs or sends until the owner publishes it.
const step = (id, type, config, extra = {}) => ({ id, type, config, ...extra });
// Workshop funnel §6. Runs only for sessions with the journey switched on. Timings are OWNER-DECISIONS M5 option 1 (day before,
// hour before, starting now); stale times are R-F41 defaults. Copy is a starting point for the owner and counsel to edit.
const tx = (id, type, body, next, extra = {}) => step(id, type, { template_id: '', class: 'transactional', body, ...(type === 'send_email' ? { subject: extra.subject } : {}),
  ...(extra.stale ? { stale_after_minutes: extra.stale } : {}) }, { next });
const mk = (id, type, subject, body, next) => step(id, type, { template_id: '', class: 'marketing', subject, body }, { next });
// Every reminder goes by email; a text is extra, for guests who agreed to one. The landing page's one consent box covers both, so a text in
// place of the email would leave its guests with nothing while no SMS service is connected. The text step itself skips anyone who did not agree.
const JOURNEY = { trigger: { type: 'registered', filters: {} }, settings: { reenter: true, journey: true }, start: 'linked', steps: {
  linked: step('linked', 'wait_event', { event_type: 'zoom.connected', timeout_amount: '30', timeout_unit: 'minutes' }, { next: 'confirm', timeoutNext: 'confirm_later' }),
  confirm: tx('confirm', 'send_email', 'Hi {{first_name}}, you are booked in for {{workshop_title}} on {{workshop_start}}.\n\nYour join link: {{join_url}}', 'confirm_sms', { subject: 'You are booked in: {{workshop_title}}' }),
  confirm_sms: tx('confirm_sms', 'send_sms', 'You are booked in for {{workshop_title}}, {{workshop_start}}. Join link: {{join_url}}', 'day_wait'),
  confirm_later: tx('confirm_later', 'send_email', 'Hi {{first_name}}, you are booked in for {{workshop_title}} on {{workshop_start}}. Your join link will follow in a separate email.', 'day_wait', { subject: 'You are booked in: {{workshop_title}}' }),
  day_wait: step('day_wait', 'wait', { kind: 'until_workshop', offset_minutes: '-1440', if_past: 'specific_step', target_step: 'hour_wait' }, { name: 'Wait until the day before', next: 'day_before' }),
  day_before: tx('day_before', 'send_email', 'Hi {{first_name}}, {{workshop_title}} is tomorrow, {{workshop_start}}.\n\nYour join link: {{join_url}}', 'hour_wait', { subject: 'Tomorrow: {{workshop_title}}', stale: '720' }),
  hour_wait: step('hour_wait', 'wait', { kind: 'until_workshop', offset_minutes: '-60', if_past: 'specific_step', target_step: 'now_wait' }, { name: 'Wait until an hour before', next: 'hour_email' }),
  hour_sms: tx('hour_sms', 'send_sms', '{{workshop_title}} starts in an hour. Join: {{join_url}}', 'now_wait', { stale: '120' }),
  hour_email: tx('hour_email', 'send_email', 'Hi {{first_name}}, {{workshop_title}} starts in an hour.\n\nYour join link: {{join_url}}', 'hour_sms', { subject: 'Starting in an hour', stale: '120' }),
  now_wait: step('now_wait', 'wait', { kind: 'until_workshop', offset_minutes: '0', if_past: 'continue' }, { name: 'Wait until it starts', next: 'now_email' }),
  now_sms: tx('now_sms', 'send_sms', '{{workshop_title}} is starting now. Join: {{join_url}}', 'outcome', { stale: '15' }),
  now_email: tx('now_email', 'send_email', '{{workshop_title}} is starting now.\n\nYour join link: {{join_url}}', 'now_sms', { subject: 'Starting now', stale: '15' }),
  outcome: step('outcome', 'wait_event', { event_type: 'attendance.recorded', or_event_type: 'attendance.no_show', timeout_amount: '2', timeout_unit: 'days' }, { next: 'which', timeoutNext: 'no_report' }),
  which: step('which', 'if_else', {}, { branches: [{ label: 'Attended', when: { match: 'all', rules: [{ field: 'contact.last_outcome', op: 'is', value: 'showed' }] }, next: 'replay_kept' }], elseNext: 'replay_missed' }),
  replay_kept: step('replay_kept', 'if_else', {}, { branches: [{ label: 'Replay ready', when: { match: 'all', rules: [{ field: 'event.has_replay', op: 'is', value: true }] }, next: 'thanks' }], elseNext: 'handover' }),
  thanks: mk('thanks', 'send_email', 'Thanks for coming to {{workshop_title}}', 'Hi {{first_name}}, thanks for joining {{workshop_title}}. Here is the replay: {{replay_url}}', 'handover'),
  handover: step('handover', 'handover', {}),
  replay_missed: step('replay_missed', 'if_else', {}, { branches: [{ label: 'Replay ready', when: { match: 'all', rules: [{ field: 'event.has_replay', op: 'is', value: true }] }, next: 'missed' }] }),
  missed: mk('missed', 'send_email', 'Sorry we missed you at {{workshop_title}}', 'Hi {{first_name}}, we missed you at {{workshop_title}}. You can watch the replay here: {{replay_url}}', null),
  no_report: step('no_report', 'notify_owner', { text: 'No attendance came back for {{workshop_title}} two days after it started. Re-run the attendance import from the session.' })
} };
const tell = (topic, channels = ['in_app']) => ({ topic, channels, templates: {} });
const after = (id, amount, unit, next) => step(id, 'wait', { kind: 'duration', amount, unit }, { next });
const seed = (sys, folder, name, type, steps, settings = {}) => ({ sys, name, folder, def: { trigger: { type, filters: {} }, settings: { reenter: true, ...settings }, start: steps[0].id,
  steps: Object.fromEntries(steps.map(s => [s.id, s])) } });
const SOLD = { goal: { event_type: 'sale.created' } }; // anyone who buys leaves the follow up at once
const SEEDS = [
  seed('welcome_creator', 'Creators', 'Welcome a new creator', 'creator_approved', [step('welcome', 'notify_creator', tell('welcome'))], { reenter: false }),
  seed('creator_check_in', 'Creators', 'Check in after the first week', 'creator_approved', [after('week', 7, 'days', 'check_in'),
    step('check_in', 'task', { title: 'Check in with {{creator_name}} after their first week', due_days: 2 })], { reenter: false }),
  seed('first_click', 'Creators', 'First click on a creator link', 'link_clicked', [step('alert', 'notify_owner', { text: 'The link for {{creator_name}} got its first click.' })], { reenter: false }),
  seed('notify_sale', 'Creators', 'Sale alert to creator', 'sale_made', [step('alert', 'notify_creator', tell('sale'))]),
  seed('commission_ready', 'Creators', 'Commission ready alert to creator', 'commission_available', [step('alert', 'notify_creator', tell('commission_available'))]),
  seed('payout_sent', 'Creators', 'Payout alert to creator', 'payout_marked', [step('alert', 'notify_creator', tell('payout_paid'))]),
  { sys: 'workshop_journey', name: 'Workshop journey', folder: 'Workshops', def: JOURNEY },
  seed('workshop_reminders', 'Workshops', 'Workshop reminders', 'registered', [
    step('wait', 'wait', { kind: 'until_workshop', offset_minutes: '-1440', if_past: 'end' }, { name: 'Wait until the day before', next: 'remind' }),
    tx('remind', 'send_email', 'Hi {{first_name}}, {{workshop_title}} is tomorrow, {{workshop_start}}.\n\nYour join link: {{join_url}}', null, { subject: 'Tomorrow: {{workshop_title}}', stale: '720' })]),
  seed('no_show_recovery', 'Workshops', 'No show recovery', 'no_show', [after('pause', 2, 'hours', 'replay'),
    step('replay', 'if_else', {}, { branches: [{ label: 'Replay ready', when: { match: 'all', rules: [{ field: 'event.has_replay', op: 'is', value: true }] }, next: 'missed' }], elseNext: 'rebook' }),
    mk('missed', 'send_email', 'Sorry we missed you at {{workshop_title}}', 'Hi {{first_name}}, we missed you at {{workshop_title}}. You can watch the replay here: {{replay_url}}', null),
    step('rebook', 'task', { title: 'Invite {{first_name}} to the next workshop', due_days: 1 })], SOLD),
  seed('attended_follow_up', 'Workshops', 'Attended but not bought', 'attended', [after('two_days', 2, 'days', 'bought'),
    step('bought', 'if_else', {}, { branches: [{ label: 'Bought', when: { match: 'all', rules: [{ field: 'contact.bought', op: 'is', value: true }] }, next: 'thank' }], elseNext: 'tag' }),
    step('thank', 'add_tag', { tag: 'customer' }), step('tag', 'add_tag', { tag: 'follow up' }, { next: 'call' }),
    step('call', 'task', { title: 'Call {{first_name}} about {{workshop_title}}', due_days: 1 })], SOLD),
  seed('sale_alert_owner', 'Sales', 'Alert me on a new sale', 'sale_made', [step('alert', 'notify_owner', { text: 'A new sale came in from {{creator_name}}.', email: true })]),
  seed('after_sale', 'Sales', 'After a sale', 'sale_made', [step('tag', 'add_tag', { tag: 'customer' }, { next: 'onboard' }),
    step('onboard', 'task', { title: 'Start onboarding for a new customer', due_days: 1 })])
];
// Boot: inserts missing seeds as drafts and rewrites untouched draft seeds. Never publishes; an owner save takes it over for good.
async function seedSystem(pool) {
  for (const s of SEEDS) await transaction(pool, async db => {
    const r = await first(db, "INSERT INTO workflows(name,folder,draft,sys) VALUES($1,$2,$3,$4) ON CONFLICT (sys) DO NOTHING RETURNING id", [s.name, s.folder, JSON.stringify(s.def), s.sys]);
    if (r) return audit(db, 'workflow seeded', String(r.id), s.sys);
    const u = await first(db, `UPDATE workflows SET name=$2,folder=$3,draft=$4,updated_at=now() WHERE sys=$1 AND NOT sys_taken_over AND status='draft'
      AND (draft IS DISTINCT FROM $4::jsonb OR name<>$2 OR folder<>$3) RETURNING id`, [s.sys, s.name, s.folder, JSON.stringify(s.def)]);
    if (u) await audit(db, 'workflow seed updated', String(u.id), s.sys);
  });
}

// ---------- One scheduler pass ----------
// Enrol first so a new run's first steps go in the same pass. Register next to platform.pass in lib/runtime.js.
const inflight = new WeakMap();
// fx defaults to the production hooks in lib/workflow-fx.js; tests pass their own.
async function pass(system, { fx, send, now = new Date() } = {}) {
  fx ||= require('./workflow-fx').defaultFx(system);
  if (inflight.get(system)) return null;
  inflight.set(system, true);
  try {
    const enrolled = await enrolPass(system, now).catch(() => { system.log?.('workflows: enrol failed'); return null; });
    const runs = await advancePass(system, now, fx).catch(() => { system.log?.('workflows: advance failed'); return null; });
    const webhooks = await deliver(system, { send, now }).catch(() => { system.log?.('workflows: webhooks failed'); return null; });
    const slack = await deliverSlack(system, { send, now }).catch(() => { system.log?.('workflows: Slack delivery failed'); return null; });
    return { enrolled, runs, webhooks, slack };
  } finally { inflight.delete(system); }
}

module.exports = {
  MAX_STEPS, ENROL_BATCH, PAUSED_MINUTES, MAX_WAIT_DAYS, ENDPOINT_PAUSE_AFTER, HTTP_TIMEOUT_MS,
  TRIGGERS, STEPS, FACTS, OPS, TOPICS, SEEDS, WAIT_EVENTS, JOURNEY,
  cleanDef, blankDef, validate, rule, matches, bucket, pickPath, facts, nextWindow, zoned, catalogue, laterSteps,
  publishContext, create, saveDraft, publish, setStatus, journeyReady, joinJourney, copyVersionToDraft, list, get, versions, runs, runDetail, stopRun, skipWait, simulate, seedSystem,
  taskList, taskAction, attentionCount, ownerAttention, readAlert,
  endpoints, inbound, deliver, deliverSlack, sign, blocked, httpsPost, advance, pass, REASON, TRIGGER_ALIAS, STEP_ALIAS, OP_ALIAS
};
