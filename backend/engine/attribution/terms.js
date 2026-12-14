// Versioned terms (R-70 to R-73). The live version for an instant is the one with the latest effective_from at or before it.
const ledger = require('./ledger');
const DAY = 86400000;
const live = async (db, at) => (await db.query('SELECT * FROM attr_terms WHERE effective_from<=$1 ORDER BY effective_from DESC LIMIT 1', [at])).rows[0];
const get = async (db, version) => (await db.query('SELECT * FROM attr_terms WHERE version=$1', [version])).rows[0];
const days = n => Number(n) * DAY;
const fail = (status, publicMessage) => { throw Object.assign(new Error('Request could not be completed'), { status, publicMessage }); };
const bneDate = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' });
const dayLabel = d => new Date(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Brisbane' });
const VALUES = ['commission_bp', 'click_window_days', 'sale_window_days', 'hold_days'];
// Worse for creators: a lower rate, a longer hold, or a shorter window.
const worse = (next, prev) => next.commission_bp < prev.commission_bp || next.hold_days > prev.hold_days || next.click_window_days < prev.click_window_days || next.sale_window_days < prev.sale_window_days;
// The first Brisbane day a change that is worse for creators may start, given the notice they were promised.
const earliestCut = (promisedDays, now = new Date()) => bneDate(+now + days(promisedDays));

// Owner only, reason required, never effective sooner than the live version's notice period. Writes the ledger, config_changes and admin_audit.
// promisedDays: the notice the published creator agreement promises; a change worse for creators cannot start sooner.
async function publish(db, t, { role, actor = 'owner', now = new Date(), promisedDays = 0 } = {}) {
  if (role !== 'owner') fail(403, 'Only the owner can change creator terms.');
  const reason = typeof t.reason === 'string' ? t.reason.trim() : '';
  if (!reason || reason.length > 300) fail(400, 'Give a reason of up to 300 characters.');
  const from = new Date(t.effective_from);
  if (isNaN(from)) fail(400, 'Choose when the new terms start.');
  await db.query('LOCK TABLE attr_terms IN SHARE ROW EXCLUSIVE MODE');
  const current = await live(db, now);
  if (+from < +now + days(current.notice_days)) fail(409, `New terms need ${current.notice_days} days notice.`);
  const v = { ...current, ...t, reason }, before = await live(db, from);
  // Nothing would change (a double click on Save, or the same values again): no new version (review 15 Dec, 12).
  if (VALUES.every(k => Number(v[k]) === Number(before[k]))) fail(409, 'Those terms are already in force from that day. Nothing changed.');
  // effective_from is unique: say so instead of failing on the index (review 15 Dec, 6).
  if (+new Date(before.effective_from) === +from) fail(409, `Terms already start on ${dayLabel(from)}. Pick another day, or publish the old values from a later day to undo it.`);
  // A cut needs the notice the agreement promised, counted in Brisbane days (review 15 Dec, 4). A raise can start at once.
  if (worse(v, before) && bneDate(from) < earliestCut(promisedDays, now)) fail(409, `Creators were promised ${promisedDays} days notice. Choose a day from ${dayLabel(earliestCut(promisedDays, now) + 'T00:00:00+10:00')}.`);
  // The version scheduled after this one is then measured against it: a raise published ahead of it must not turn it into a cut without notice (review 15 Dec 2, 1).
  const next = (await db.query('SELECT * FROM attr_terms WHERE effective_from>$1 ORDER BY effective_from LIMIT 1', [from])).rows[0];
  if (next && worse(next, v) && bneDate(next.effective_from) < earliestCut(promisedDays, now)) fail(409, `The terms from ${dayLabel(next.effective_from)} would then be a cut with less than the ${promisedDays} days notice creators were promised. Choose a day after ${dayLabel(next.effective_from)}.`);
  const row = (await db.query(`INSERT INTO attr_terms(version,commission_bp,click_window_days,sale_window_days,hold_days,notice_days,credit_policy,effective_from,reason,created_by)
    SELECT max(version)+1,$1,$2,$3,$4,$5,$6,$7,$8,$9 FROM attr_terms RETURNING *`,
  [v.commission_bp, v.click_window_days, v.sale_window_days, v.hold_days, v.notice_days, v.credit_policy, from, reason, actor])).rows[0];
  const values = { commission_bp: row.commission_bp, click_window_days: row.click_window_days, sale_window_days: row.sale_window_days, hold_days: row.hold_days,
    notice_days: row.notice_days, credit_policy: row.credit_policy, effective_from: row.effective_from.toISOString() };
  await ledger.append(db, { key: `terms:${row.version}`, kind: 'terms.published', mode: 'live', at: now, actor: 'owner', terms: row.version, data: values });
  await db.query("INSERT INTO config_changes(entity,entity_id,ref,before,after,actor) VALUES('attr_terms',$1,$2,$3,$4,$5)",
    [row.version, `terms v${row.version}`, JSON.stringify({ version: current.version }), JSON.stringify(values), actor]);
  await db.query("INSERT INTO admin_audit(action,target,detail) VALUES('attribution terms published',$1,$2)", [`v${row.version}`, reason.slice(0, 500)]);
  return row;
}
// What a sale or sign-up at this instant is under: the live version's rate, hold and click window. The legacy writers
// (payments, store.credit, unattributed, funnels) read this too, so a published version changes new sales only, from its start.
async function at(db, when = new Date()) {
  const t = await live(db, when);
  return { version: t.version, bp: t.commission_bp, holdMs: days(t.hold_days), windowMs: days(t.click_window_days) };
}
// The live version now and any that start later, oldest first (Settings, Commission).
const schedule = async (db, now = new Date()) => (await db.query('SELECT * FROM attr_terms WHERE effective_from>(SELECT max(effective_from) FROM attr_terms WHERE effective_from<=$1) OR version=(SELECT version FROM attr_terms WHERE effective_from<=$1 ORDER BY effective_from DESC LIMIT 1) ORDER BY effective_from', [now])).rows;
module.exports = { DAY, days, live, get, publish, at, schedule, earliestCut, dayLabel };
