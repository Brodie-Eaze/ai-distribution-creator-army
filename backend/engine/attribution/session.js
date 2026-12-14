// Session assignment (R-33, R-34): fixed at sign-up, never recomputed.
// A sign-up through a Zoom session form belongs to that session; otherwise to the first session starting at or after it.
async function assign(db, t, workshopId, { dates = false } = {}) {
  if (workshopId) return { key: `w:${workshopId}`, rule: 'registered', workshopId: String(workshopId) };
  const w = (await db.query("SELECT id,starts_at FROM workshops WHERE starts_at>=$1 AND status IN ('scheduled','ended') ORDER BY starts_at,id LIMIT 1", [t])).rows[0];
  // Backfill only: dated sessions (workshop_dates) carry no Zoom session, so history uses them as d:<id>. A Zoom session within a minute wins, as on the console.
  const d = dates ? (await db.query('SELECT id,starts_at FROM workshop_dates WHERE starts_at>=$1 ORDER BY starts_at,id LIMIT 1', [t])).rows[0] : null;
  if (d && (!w || +d.starts_at < +w.starts_at - 60000)) return { key: `d:${d.id}`, rule: 'next_scheduled', workshopId: null };
  return w ? { key: `w:${w.id}`, rule: 'next_scheduled', workshopId: null } : { key: 'none', rule: 'none', workshopId: null };
}
module.exports = { assign };
