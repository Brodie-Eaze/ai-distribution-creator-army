// The one definition of "last N days" and "day" for every number the app shows (console, creator portal, mobile API, partner API).
// Days are Brisbane calendar days. Brisbane is UTC+10 all year with no daylight saving, so a day is always exactly 24 hours.
// A window of N days is today plus the N-1 days before it, from Brisbane midnight to the next Brisbane midnight (end exclusive).
// Anchoring to midnight, not to "now", means two screens opened a minute apart cannot disagree about the same creator.
const TZ = 'Australia/Brisbane', DAY = 86400000, OFFSET = 10 * 3600000;
// SQL for the Brisbane date of a timestamptz column, as text 'YYYY-MM-DD'.
const dayOf = col => `(${col} AT TIME ZONE '${TZ}')::date::text`;
const startOfDay = (at = new Date()) => new Date(Math.floor((+new Date(at) + OFFSET) / DAY) * DAY - OFFSET);
const dayKey = at => new Date(+new Date(at) + OFFSET).toISOString().slice(0, 10);
// { since, until, previous }: since inclusive, until exclusive, previous is the same length straight before since.
function window(days, now = new Date()) {
  if (!Number.isInteger(days) || days < 1) throw new Error('Invalid window');
  const until = new Date(+startOfDay(now) + DAY), since = new Date(+until - days * DAY);
  return { since, until, previous: new Date(+since - days * DAY) };
}
// The N Brisbane days of a window, oldest first, as 'YYYY-MM-DD'.
const dayKeys = (days, now = new Date()) => { const { since } = window(days, now); return Array.from({ length: days }, (_, i) => dayKey(+since + i * DAY)); };
module.exports = { TZ, DAY, dayOf, startOfDay, dayKey, window, dayKeys };
