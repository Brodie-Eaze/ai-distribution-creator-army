// Display helpers for the server's own words and numbers. None of them computes a figure.

export const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-AU')} ${n === 1 ? one : many}`;

export const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });

/** "Pending until 23 Dec 2026" -> "Ready on 23 Dec". "Available" -> "Ready now". */
export const readyLine = (state: string) => {
  if (/^paid/i.test(state)) return 'Paid';
  if (/^payout requested/i.test(state)) return 'Payout requested';
  if (/^available/i.test(state)) return 'Ready now';
  const m = state.match(/until\s+(.+)$/i);
  return m ? `Ready on ${m[1].replace(/\s+\d{4}$/, '')}` : 'On the way';
};

export const bareLink = (url: string) => url.replace(/^(?:https?:\/\/)?(?:www\.)?/i, '');

/** Host and path only, no query or fragment: the short form to show. Copy and share keep the full URL. */
export const shortLink = (url: string, max = 32) => {
  const s = bareLink(url).replace(/[?#].*$/, '').replace(/\/$/, '');
  return s.length > max ? s.slice(0, max - 1) + '\u2026' : s;
};

/** "Sat 26 Dec". Accepts an ISO string or a Date. */
export const dayLabel = (d: string | Date) =>
  new Date(d).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');

/** "6:30 pm". */
export const timeLabel = (d: string | Date) =>
  new Date(d).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s?([ap])m/i, (_, x: string) => ` ${x.toLowerCase()}m`);

export type Posting = { streak: number; week: number; last_posted_on: string | null; posted_today: boolean };

/** The streak sentence on Home. The server owns the count (Brisbane days). This only words it. */
export function streakLine(p: Posting | null | undefined) {
  if (!p) return null;
  const days = plural(p.streak, 'day', 'days');
  if (p.streak > 0) return `${days} in a row`;
  if (p.last_posted_on) return `Last posted ${dayLabel(p.last_posted_on + 'T12:00:00')}`;
  return null;
}

type Counts = { clicks: number; registrations: number; partners: number };
export const resultsLine = (c: Counts) =>
  `${plural(c.clicks, 'click', 'clicks')} · ${plural(c.registrations, 'sign-up', 'sign-ups')} · ${plural(c.partners, 'new partner', 'new partners')}`;
// Non-breaking hyphens so "sign-ups" never splits across two lines.
export const weekLine = (c: Counts) =>
  `This week your link got ${plural(c.clicks, 'click', 'clicks')}, ${plural(c.registrations, 'workshop sign\u2011up', 'workshop sign\u2011ups')} and ${plural(c.partners, 'new partner', 'new partners')}.`;

/** Whole days, hours, minutes and seconds left. All zero once it has started. */
export function countdown(startsAt: string | number | Date, now = Date.now()) {
  const left = Math.max(0, Math.floor((new Date(startsAt).getTime() - now) / 1000));
  return { d: Math.floor(left / 86400), h: Math.floor((left % 86400) / 3600), m: Math.floor((left % 3600) / 60), s: left % 60, over: left === 0 };
}
/** "6d 21h 15m", "3h 5m", "12m". */
export function countdownShort(startsAt: string | number | Date, now = Date.now()) {
  const c = countdown(startsAt, now);
  if (c.over) return 'Live now';
  return c.d ? `${c.d}d ${c.h}h ${c.m}m` : c.h ? `${c.h}h ${c.m}m` : `${Math.max(1, c.m)}m`;
}

/** "in 3 days", "tomorrow", "in 5h 20m", "in 12m", "Live now". Whole units, rounded down. */
export function untilLine(startsAt: string | number | Date, now = Date.now()) {
  const c = countdown(startsAt, now);
  if (c.over) return 'Live now';
  if (c.d >= 2) return `in ${c.d} days`;
  if (c.d === 1) return 'tomorrow';
  return c.h ? `in ${c.h}h ${c.m}m` : `in ${Math.max(1, c.m)}m`;
}

/** "Wed 7:30 pm \u00b7 in 3 days". */
export const workshopWhen = (startsAt: string | number | Date, now = Date.now()) =>
  `${new Date(startsAt).toLocaleDateString('en-AU', { weekday: 'short' })} ${timeLabel(new Date(startsAt))} \u00b7 ${untilLine(startsAt, now)}`;

/** "Morning, Maya" by local hour. */
export const greeting = (name: string, hour = new Date().getHours()) =>
  `${hour < 12 ? 'Morning' : hour < 18 ? 'Afternoon' : 'Evening'}${name ? ', ' + name : ''}`;

/** "12m", "2h", "2d" for the Inbox. */
export function ago(iso: string, now = Date.now()) {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

/** Ring fill for the streak, 0 to 1. Fills over a week and starts again after day 7. No streak, empty ring. */
export const streakRing = (p: Posting | null | undefined) => (p && p.streak > 0 ? ((p.streak - 1) % 7 + 1) / 7 : 0);

/** The three reminder times offered on a kit piece, always in the future. */
export function reminderTimes(now = new Date()): { label: string; at: Date }[] {
  const at = (days: number, h: number) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d; };
  const tonight = at(0, 19);
  return [
    { label: 'In 1 hour', at: new Date(now.getTime() + 3600_000) },
    tonight > now ? { label: 'Tonight at 7 pm', at: tonight } : { label: 'Tomorrow at 7 pm', at: at(1, 19) },
    { label: 'Tomorrow at 9 am', at: at(1, 9) },
  ];
}
