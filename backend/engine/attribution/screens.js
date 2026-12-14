// Phase E read cutover (DESIGN section 21): every screen that shows creator or session numbers moves to read.js one at a time,
// each behind its own flag platform_settings.read_api_<key> ('on' or 'off', absent = off = today's numbers). The owner flips them
// on the parity page, which shows old and new side by side. This file only reads flags and reshapes read.js output; it computes nothing.
const read = require('./read');

const SCREENS = [
  ['home', 'Console home', 'admin'],
  ['creators', 'Creators list and profile', 'admin'],
  ['workshops', 'Workshops', 'admin'],
  ['links', 'Links', 'admin'],
  ['sales', 'Sales and payouts on hold', 'admin'],
  ['kit', 'Content kit stats', 'admin'],
  ['tasks', 'Tasks badge', 'admin'],
  ['portal_home', 'Creator home', 'creator'],
  ['portal_results', 'Creator results and links', 'creator'],
  ['portal_leaderboard', 'Creator leaderboard', 'creator'],
  ['mobile', 'Mobile app', 'creator'],
  ['partner', 'Partner API', 'partner'],
].map(([key, label, scope]) => ({ key, label, scope }));
const BY = new Map(SCREENS.map(x => [x.key, x]));
const FAR = new Date(8.64e15); // groupedMetrics takes until=null for "no end"; read.js wants a date

async function flags(db) {
  return new Set((await db.query("SELECT key FROM platform_settings WHERE key LIKE 'read\\_api\\_%' AND value='on'")).rows.map(r => r.key.slice(9)));
}
// force: a caller (the parity page, tests) asks for one side regardless of the flag.
async function on(db, key, force) {
  if (!BY.has(key)) throw new Error(`unknown screen ${key}`);
  return typeof force === 'boolean' ? force : (await flags(db)).has(key);
}
// Owner only. One admin_audit row per change, with who did it.
async function set(db, key, value, who) {
  if (!BY.has(key) || !['on', 'off'].includes(value)) { const e = new Error('Unknown screen or value.'); e.status = 400; e.publicMessage = e.message; throw e; }
  await db.query("INSERT INTO platform_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value", ['read_api_' + key, value]);
  await db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', ['attribution/read-api', 'read_api_' + key, `${value} by ${String(who || 'owner').slice(0, 60)}`]);
}

// groupedMetrics shape ({ [creatorId]: { clicks, visitors, registrations, attended, partners, money } }) from read.js.
// Creator surfaces get counts only (R-92); admin and partner surfaces get money mapped to the legacy keys.
const counts = r => ({ clicks: r.clicks || 0, visitors: r.visitors || 0, registrations: r.signups || 0, attended: r.attended || 0, partners: r.partners || 0, money: {} });
const money = m => Object.fromEntries(Object.entries(m).map(([cur, v]) => { const c = v.commission_cents;
  return [cur, { net: v.cash_net_cents, earned: c.earned, pending: c.pending, reversed: c.reversed_total, paid: c.paid, clawback_owed: -c.open_adjustments || 0, fee_pending: v.fee_pending }]; }));
async function grouped(db, key, creatorId, since, until, force) {
  if (!await on(db, key, force)) return require('../../lib/store').groupedMetrics(db, creatorId, since, until);
  const range = { since, until: until || FAR }, out = {};
  if (BY.get(key).scope === 'creator') {
    if (creatorId != null) out[creatorId] = counts(await read.creatorSummary(db, creatorId, range));
    else for (const r of await read.creatorBoard(db, range)) out[r.creator_id] = counts(r);
  } else for (const r of await read.adminCreators(db, range, creatorId)) out[r.creator_id] = { ...counts(r), money: money(r.money) };
  return out;
}
// Put grouped figures onto a store.creators() list in place of its lifetime metrics.
function apply(list, g) {
  const { emptyMetrics } = require('../../lib/store');
  for (const c of list) c.metrics = g[c.id] || emptyMetrics();
  return list;
}

module.exports = { SCREENS, flags, on, set, grouped, apply };
