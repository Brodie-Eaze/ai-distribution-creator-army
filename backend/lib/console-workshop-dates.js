// Admin routes for moving a workshop and for the read-only "values to paste into GHL" panel (spec 8.3, 8.5). Nothing here calls GHL.
const { first, rows, fail } = require('./store');
const dates = require('./workshop-dates');
const links = require('./links');
const V = require('../../apps/admin-portal/backend/workshop-dates-views');

const RE = /^\/admin\/workshops\/(\d{1,18})\/(reschedule|ghl-values)$/;
const load = async (pool, id) => first(pool, 'SELECT * FROM workshops WHERE id=$1', [id]) || fail(404);
const local = w => {
  const d = new Date(w.starts_at), q = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: w.timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
  return { date: `${q.year}-${q.month}-${q.day}`, time: `${q.hour}:${q.minute}` };
};

async function get(s, u, csrf, page) {
  const m = RE.exec(u.pathname); if (!m) return null;
  const w = await load(s.pool, m[1]), q = Object.fromEntries(u.searchParams);
  const at = (title, body) => page(s, csrf, 0, { title, active: 'workshops', crumbs: [['Workshops', '/admin/workshops'], [title]], body });
  if (m[2] === 'ghl-values') {
    const ticks = new Set((await rows(s.pool, "SELECT ref FROM config_changes WHERE entity='ghl_checklist' AND entity_id=$1 AND (after->>'ticked')='true'", [w.id])).map(r => r.ref));
    return at('Values to paste into GHL', V.ghlPage(w, dates.ghl(w), ticks, csrf, q.moved === '1'));
  }
  const form = { ...local(w), timezone: w.timezone, ...Object.fromEntries(['date', 'time', 'timezone'].filter(k => q[k]).map(k => [k, q[k]])) };
  const preview = q.date && q.time ? await dates.preview(s, w.id, form) : null;
  return at('Reschedule', V.reschedulePage(w, form, preview, csrf, q.msg === 'same'));
}

async function post(s, u, b, who) {
  const m = RE.exec(u.pathname); if (!m) return null;
  const actor = String(who?.by || 'owner');
  if (m[2] === 'reschedule') {
    const r = await dates.reschedule(s, m[1], b, actor);
    return { location: r.changed ? `/admin/workshops/${m[1]}/ghl-values?moved=1` : `/admin/workshops/${m[1]}/reschedule?msg=same` };
  }
  // A tick is a new history row, because the log is append only.
  const key = String(b.key || '').slice(0, 80), known = dates.ghl(await load(s.pool, m[1])).some(x => x.key === key);
  if (!known) fail(400, 'Unknown value.');
  await s.pool.query("INSERT INTO config_changes(entity,entity_id,ref,after,actor) VALUES('ghl_checklist',$1,$2,$3,$4)", [m[1], key, JSON.stringify({ ticked: b.ticked === 'on' }), actor.slice(0, 80)]);
  await links.audit(s.pool, 'ghl checklist', m[1], key);
  return { location: `/admin/workshops/${m[1]}/ghl-values` };
}

module.exports = { get, post };
