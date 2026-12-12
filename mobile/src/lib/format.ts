// Display helpers for the server's own words and numbers. None of them computes a figure.

export const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-AU')} ${n === 1 ? one : many}`;

export const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });

/** "Pending until 23 Dec 2026" -> "Ready on 23 Dec". "Available" -> "Ready now". */
export const readyLine = (state: string) => {
  if (/^available/i.test(state)) return 'Ready now';
  const m = state.match(/until\s+(.+)$/i);
  return m ? `Ready on ${m[1].replace(/\s+\d{4}$/, '')}` : 'On the way';
};

export const bareLink = (url: string) => url.replace(/^https?:\/\//, '');

/** "$2.00 per 1,000 views, up to $60.00 per post" -> ["$2.00", "per 1,000 views"]. */
export function splitRate(line: string): [string, string] {
  const m = line.match(/^(\S+)\s+(.+?)(?:,\s|$)/);
  return m ? [m[1], m[2]] : [line, ''];
}

/** "12m", "2h", "2d" for the Inbox. */
export function ago(iso: string, now = Date.now()) {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}
