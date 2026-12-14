// Settings page data and save: business details, the apply form questions and the alert switches.
// Everything lives in platform_settings and application_questions, so the classic pages and the apply form read the same values.
const { rows, first, fail } = require('./store');
const { transaction } = require('./db');
const rules = require('./rules');
const terms = require('../engine/attribution/terms');
const team = require('./team');
const hub = require('./hub');

const MAX_QUESTIONS = 30, EMAIL = /^\S+@\S+\.\S+$/;
const STRINGS = { business_name: 200, program_name: 80 };
const NOTIFY = ['applications', 'payouts', 'connections'];

// The notice the published creator agreement promises before terms change against them (its change_notice_days). None before one is published.
async function promisedDays(db) {
  const agreement = require('./agreement');
  return await agreement.latest(db) ? Number(agreement.terms(await agreement.settingsOf(db)).notice_days) : 0;
}

async function load(s) {
  const set = Object.fromEntries((await rows(s.pool, 'SELECT key,value FROM platform_settings')).map(r => [r.key, r.value]));
  return {
    business_name: set.business_name || '', program_name: set.program_name || '', timezone: set.timezone || 'Australia/Brisbane', interview_url: set.interview_url || '',
    owner_notify_email: set.owner_notify_email || '', notify: Object.fromEntries(NOTIFY.map(k => [k, set['notify_' + k] !== 'off'])),
    questions: (await hub.questions(s.pool)).map(q => ({ id: String(q.id), label: q.label, required: q.required })),
    // GoHighLevel is read only for us: relays post to it only when switched on; the sign-up hook needs the shared secret unless set to open.
    ghl: { relays: set.funnel_ghl_relays !== 'off', hookAuth: set.ghl_registered_auth === 'open' ? 'open' : 'require', secretSet: !!s.env?.GHL_INBOUND_SECRET },
    commission: (await terms.schedule(s.pool)).map(t => ({ version: t.version, percent: t.commission_bp / 100, windowDays: t.click_window_days, holdDays: t.hold_days, from: t.effective_from, reason: t.reason })), seatPriceCents: rules.SEAT_PRICE_CENTS,
    cutFrom: terms.dayLabel(terms.earliestCut(await promisedDays(s.pool)) + 'T00:00:00+10:00')
  };
}

const put = (db, key, value) => value
  ? db.query('INSERT INTO platform_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=$2,updated_at=now()', [key, value])
  : db.query('DELETE FROM platform_settings WHERE key=$1', [key]);

// Questions arrive as the whole ordered list. Known ids are updated in place, new ones inserted, and any left out are removed (old answers are kept).
async function saveQuestions(db, list) {
  if (!Array.isArray(list) || list.length > MAX_QUESTIONS) fail(400, `The apply form can have up to ${MAX_QUESTIONS} questions.`);
  const keep = new Set(), live = await rows(db, 'SELECT id,label FROM application_questions WHERE deleted_at IS NULL FOR UPDATE');
  const have = new Set(live.map(q => String(q.id)));
  let position = 0;
  for (const q of list) {
    const label = String(q?.label ?? '').trim();
    if (!label || label.length > 200) fail(400, 'Write each question in up to 200 characters.');
    const required = q.required === true || q.required === 'on';
    position++;
    if (q.id) {
      if (!have.has(String(q.id))) fail(409, 'The apply form changed. Reload the page and try again.');
      await db.query('UPDATE application_questions SET label=$2,required=$3,position=$4 WHERE id=$1', [q.id, label, required, position]); keep.add(String(q.id));
    } else {
      // A retry of the same save must not add the question twice.
      const dup = live.find(x => x.label === label && !keep.has(String(x.id)));
      if (dup) { await db.query('UPDATE application_questions SET required=$2,position=$3 WHERE id=$1', [dup.id, required, position]); keep.add(String(dup.id)); }
      else keep.add(String((await first(db, 'INSERT INTO application_questions(label,required,position) VALUES($1,$2,$3) RETURNING id', [label, required, position])).id));
    }
  }
  const gone = [...have].filter(id => !keep.has(id));
  if (gone.length) await db.query('UPDATE application_questions SET deleted_at=now() WHERE id=ANY($1::bigint[]) AND deleted_at IS NULL', [gone]);
}

async function save(s, who, b) {
  const changes = [];
  await transaction(s.pool, async db => {
    for (const [k, max] of Object.entries(STRINGS)) if (k in b) {
      const v = String(b[k]).trim();
      if (v.length > max) fail(400, `Keep it to ${max} characters.`);
      await put(db, k, v); changes.push(k);
    }
    if ('timezone' in b) {
      if (!team.ZONES.some(([z]) => z === b.timezone)) fail(400, 'Choose a time zone from the list.');
      await put(db, 'timezone', b.timezone); changes.push('timezone');
    }
    if ('interview_url' in b) {
      const v = String(b.interview_url).trim();
      if (v && !/^https:\/\/[^\s<>"]{4,490}$/.test(v)) fail(400, 'Use a full link starting with https://');
      await put(db, 'interview_url', v); changes.push('interview_url');
    }
    if ('owner_notify_email' in b) {
      const v = String(b.owner_notify_email).trim();
      if (v && (!EMAIL.test(v) || v.length > 200)) fail(400, 'That email address is not valid.');
      await put(db, 'owner_notify_email', v); changes.push('owner_notify_email');
    }
    if ('ghl_relays' in b) { await put(db, 'funnel_ghl_relays', ['on', 'true', '1'].includes(String(b.ghl_relays)) ? 'on' : 'off'); changes.push('funnel_ghl_relays'); }
    if ('ghl_registered_auth' in b) {
      if (!['require', 'open'].includes(b.ghl_registered_auth)) fail(400, 'Choose how the GoHighLevel sign-up hook is checked.');
      await put(db, 'ghl_registered_auth', b.ghl_registered_auth); changes.push('ghl_registered_auth');
    }
    for (const k of NOTIFY) if ('notify_' + k in b) { await put(db, 'notify_' + k, ['on', 'true', '1'].includes(String(b['notify_' + k])) ? 'on' : 'off'); changes.push('notify_' + k); }
    if ('questions' in b) {
      let list = b.questions; if (typeof list === 'string') try { list = JSON.parse(list); } catch { fail(400, 'The questions could not be read.'); }
      await saveQuestions(db, list); changes.push('questions');
    }
    await team.audit(db, who, 'settings saved', '', changes.join(','));
  });
  return load(s);
}

// Settings, Commission: owner only. A change is a new terms version from a start date (Brisbane midnight, or now when it is today);
// commissions already made keep their rate and hold, and new sales take the version live when they happen. terms.publish audits it.
async function commission(s, who, b) {
  const pct = String(b.rate ?? '').trim(), win = String(b.window_days ?? '').trim(), hold = String(b.hold_days ?? '').trim(), date = String(b.starts ?? '').trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(pct) || Number(pct) > 90) fail(400, 'Give a rate from 0 to 90 percent, up to two decimals.');
  if (!/^\d{1,3}$/.test(win) || +win < 1 || +win > 365) fail(400, 'Give a credit window from 1 to 365 days.');
  if (!/^\d{1,3}$/.test(hold) || +hold > 365) fail(400, 'Give a hold from 0 to 365 days.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date + 'T00:00:00+10:00'))) fail(400, 'Choose the day the new terms start.');
  const now = new Date(), today = now.toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' });
  if (date < today) fail(400, 'The start day cannot be in the past.');
  const from = date === today ? now : new Date(date + 'T00:00:00+10:00');
  return transaction(s.pool, async db => terms.publish(db, { commission_bp: Math.round(Number(pct) * 100), click_window_days: +win, sale_window_days: +win, hold_days: +hold, effective_from: from, reason: b.reason },
    { role: who?.role, actor: who?.staffId ? 'staff ' + who.staffId : 'owner', now, promisedDays: await promisedDays(db) }));
}

module.exports = { commission, load, save, NOTIFY };
