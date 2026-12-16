import { dayLabel, plural } from './format';
import type { EarningsFull, Money } from './types';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "Pending until 26 Dec 2026" -> a local-noon Date, or null. */
export function untilDate(state: string): Date | null {
  const m = state.match(/until\s+(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/i);
  const mo = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1;
  return m && mo >= 0 ? new Date(+m[3], mo, +m[1], 12) : null;
}

export type Step = { on: Date; amount: Money };
/** Commission still inside the refund window, soonest first. Dates are the server's own. */
export function pendingSteps(d: Pick<EarningsFull, 'seat_sales' | 'campaign_earnings'>): Step[] {
  return [
    ...d.seat_sales.filter((s) => /^pending/i.test(s.state)).map((s) => ({ on: s.available_on ? new Date(s.available_on) : untilDate(s.state), amount: s.amount })),
    ...d.campaign_earnings.filter((c) => /^pending/i.test(c.state) && !c.reversal).map((c) => ({ on: untilDate(c.state), amount: c.amount })),
  ]
    .filter((s): s is Step => !!s.on && !isNaN(s.on.getTime()))
    .sort((a, b) => a.on.getTime() - b.on.getTime());
}

/** Commission that can be requested now, by the day it became ready. */
export function readySteps(d: Pick<EarningsFull, 'seat_sales' | 'campaign_earnings'>): Step[] {
  return [
    ...d.seat_sales.filter((s) => /^(available|ready)/i.test(s.state)).map((s) => ({ on: new Date(s.available_on ?? s.date), amount: s.amount })),
    ...d.campaign_earnings.filter((c) => /^(available|ready)/i.test(c.state) && !c.reversal).map((c) => ({ on: new Date(c.date), amount: c.amount })),
  ].sort((a, b) => a.on.getTime() - b.on.getTime());
}

export type Phase = 'requested' | 'ready' | 'hold';
export const phaseOf = (d: Pick<EarningsFull, 'open_request' | 'available'>): Phase =>
  d.open_request ? 'requested' : d.available.cents > 0 ? 'ready' : 'hold';

/** "You can request this from Sat 26 Dec." Null when nothing on hold has a date. */
export function requestFromLine(steps: Step[]) {
  return steps.length ? `You can request this from ${dayLabel(steps[0].on)}.` : null;
}

/** What the money on hold is waiting for. A sale the team is still checking has no date. */
export function holdLine(steps: Step[], d: Pick<EarningsFull, 'seat_sales' | 'campaign_earnings' | 'pending'>) {
  if (steps.length) return `${plural(steps.length, 'commission', 'commissions')} in their refund window.`;
  if ([...d.seat_sales, ...d.campaign_earnings].some((l) => /^on hold/i.test(l.state))) return 'Being checked by the team.';
  return d.pending.cents > 0 ? 'Waiting on the payment.' : 'Nothing on hold.';
}

/** Why the payout button is off. The server's text is the fallback. */
export function notReadyReason(d: Pick<EarningsFull, 'why_not' | 'available'>, steps: Step[], fmt: (m: Money) => string) {
  if (steps.length && d.available.cents === 0) return `Nothing is ready yet. Your first ${fmt(steps[0].amount)} is ready ${dayLabel(steps[0].on)}.`;
  return d.why_not ?? 'Nothing is ready to pay out yet.';
}

/** The oldest commission line is the creator's first. Returns its key, or null with no lines. */
export function firstKey(lines: { key: string; date: string }[]) {
  return lines.length ? lines.reduce((a, b) => (b.date < a.date ? b : a)).key : null;
}
