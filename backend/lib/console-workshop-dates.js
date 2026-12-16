// Admin routes for moving a workshop (spec 8.3).
const { first, fail } = require('./store');
const dates = require('./workshop-dates');
const V = require('../../apps/admin-portal/backend/workshop-dates-views');

const RE = /^\/admin\/workshops\/(\d{1,18})\/reschedule$/;
const load = async (pool, id) => first(pool, 'SELECT * FROM workshops WHERE id=$1', [id]) || fail(404);
const local = w => {
  const d = new Date(w.starts_at), q = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: w.timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
  return { date: `${q.year}-${q.month}-${q.day}`, time: `${q.hour}:${q.minute}` };
};

async function get(s, u, csrf, page) {
  const m = RE.exec(u.pathname); if (!m) return null;
  const w = await load(s.pool, m[1]), q = Object.fromEntries(u.searchParams);
  const at = (title, body) => page(s, csrf, 0, { title, active: 'workshops', crumbs: [['Workshops', '/admin/workshops'], [title]], body });
  const form = { ...local(w), timezone: w.timezone, ...Object.fromEntries(['date', 'time', 'timezone'].filter(k => q[k]).map(k => [k, q[k]])) };
  const preview = q.date && q.time ? await dates.preview(s, w.id, form) : null;
  return at('Reschedule', V.reschedulePage(w, form, preview, csrf, q.msg === 'same'));
}

async function post(s, u, b, who) {
  const m = RE.exec(u.pathname); if (!m) return null;
  const actor = String(who?.by || 'owner');
  const r = await dates.reschedule(s, m[1], b, actor);
  return r.changed ? { location: `/admin/workshops?session=${m[1]}`, line: 'Workshop moved. Creator links did not change.' } : { location: `/admin/workshops/${m[1]}/reschedule?msg=same` };
}

module.exports = { get, post };
