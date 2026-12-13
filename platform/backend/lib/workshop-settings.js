// Workshop link and dates the owner edits in the console. They override WORKSHOP_URL and NEXT_WORKSHOP, which every
// page, link and the app already read from env.
// shortcut: values are copied into the env object of this process (refreshed on save and every minute), fine for one instance; move to a shared read if the service ever runs more than one.
const { rows, first, fail } = require('./store');

const original = new WeakMap();
async function load(pool) {
  const url = (await first(pool, "SELECT value FROM platform_settings WHERE key='workshop_url'"))?.value || '';
  const dates = await rows(pool, 'SELECT id,starts_at,title FROM workshop_dates WHERE starts_at > now() - interval \'1 day\' ORDER BY starts_at');
  return { url, dates };
}
async function apply(pool, env) {
  if (!original.has(env)) original.set(env, { url: env.WORKSHOP_URL, next: env.NEXT_WORKSHOP });
  const base = original.get(env), { url, dates } = await load(pool), next = dates.find(d => +d.starts_at > Date.now());
  env.WORKSHOP_URL = url || base.url || '';
  env.NEXT_WORKSHOP = next ? `${next.starts_at.toISOString()}|${next.title}` : base.next || '';
}
async function saveUrl(pool, env, value) {
  const url = String(value || '').trim();
  if (url && !/^https:\/\/[^\s<>"]{4,490}$/.test(url)) fail(400, 'Use a full link starting with https://');
  if (url) await pool.query("INSERT INTO platform_settings(key,value) VALUES('workshop_url',$1) ON CONFLICT(key) DO UPDATE SET value=$1,updated_at=now()", [url]);
  else await pool.query("DELETE FROM platform_settings WHERE key='workshop_url'");
  await apply(pool, env);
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
module.exports = { load, apply, saveUrl, addDate, removeDate };
