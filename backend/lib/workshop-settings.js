// Workshop dates the owner edits in the console. They override NEXT_WORKSHOP, which every page, link and the app already read from env.
// shortcut: values are copied into the env object of this process (refreshed on save and every minute), fine for one instance; move to a shared read if the service ever runs more than one.
const { rows, fail } = require('./store');

const original = new WeakMap();
async function load(pool) {
  const dates = await rows(pool, 'SELECT id,starts_at,title FROM workshop_dates WHERE starts_at > now() - interval \'1 day\' ORDER BY starts_at');
  return { dates };
}
async function apply(pool, env) {
  if (!original.has(env)) original.set(env, { next: env.NEXT_WORKSHOP });
  const base = original.get(env), { dates } = await load(pool), next = dates.find(d => +d.starts_at > Date.now());
  env.NEXT_WORKSHOP = next ? `${next.starts_at.toISOString()}|${next.title}` : base.next || '';
}
// Date and time are Brisbane time (UTC+10 all year, no daylight saving).
async function addDate(pool, env, b) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || '') || !/^\d{2}:\d{2}$/.test(b.time || '')) fail(400, 'Pick a date and a time.');
  const at = new Date(`${b.date}T${b.time}:00+10:00`);
  if (Number.isNaN(+at) || +at < Date.now()) fail(400, 'Pick a date and time in the future.');
  await pool.query('INSERT INTO workshop_dates(starts_at,title) VALUES($1,$2)', [at, String(b.title || '').trim().slice(0, 120)]);
  await apply(pool, env);
}
async function removeDate(pool, env, id) {
  await pool.query('DELETE FROM workshop_dates WHERE id=$1', [id]);
  await apply(pool, env);
}
module.exports = { load, apply, addDate, removeDate };
