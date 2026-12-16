import { firstKey, holdLine, notReadyReason, pendingSteps, phaseOf, requestFromLine, untilDate } from '../src/lib/earnings';

const m = (cents: number) => ({ cents, currency: 'aud', display: 'AUD ' + (cents / 100).toFixed(2) });
const fmt = (x: { cents: number }) => '$' + (x.cents / 100).toFixed(2);
const d = {
  seat_sales: [
    { id: 'b', date: '2026-12-13T12:00:00Z', available_on: '2026-12-27T12:00:00Z', amount: m(34459), state: 'Pending until 27 Dec 2026' },
    { id: 'a', date: '2026-12-12T12:00:00Z', available_on: '2026-12-26T12:00:00Z', amount: m(34459), state: 'Pending until 26 Dec 2026' },
    { id: 'c', date: '2026-11-01T12:00:00Z', amount: m(1000), state: 'Paid' },
  ],
  campaign_earnings: [],
};

test('untilDate reads the server state text', () => {
  const x = untilDate('Pending until 26 Dec 2026')!;
  expect([x.getFullYear(), x.getMonth(), x.getDate()]).toEqual([2026, 11, 26]);
  expect(untilDate('Available')).toBeNull();
});
test('pending steps are the commissions on hold, soonest first', () => {
  const s = pendingSteps(d);
  expect(s).toHaveLength(2);
  expect(s[0].on.getTime()).toBeLessThan(s[1].on.getTime());
  expect(holdLine(s, { ...d, pending: m(68918) })).toBe('2 commissions in their refund window.');
});
test('money on hold with no date says why, and never says nothing is on hold', () => {
  const held = { seat_sales: [{ id: 'h', date: '2026-12-13T12:00:00Z', amount: m(34371), state: 'On hold' }], campaign_earnings: [], pending: m(34371) };
  expect(holdLine(pendingSteps(held), held)).toBe('Being checked by the team.');
  expect(holdLine([], { seat_sales: [], campaign_earnings: [], pending: m(100) })).toBe('Waiting on the payment.');
  expect(holdLine([], { seat_sales: [], campaign_earnings: [], pending: m(0) })).toBe('Nothing on hold.');
});
test('payout-ready date text', () => {
  expect(requestFromLine(pendingSteps(d))).toBe('You can request this from Sat 26 Dec.');
  expect(requestFromLine([])).toBeNull();
});
test('reason when nothing is ready names the first amount and date', () => {
  const why = 'Add your payout details in Settings.';
  expect(notReadyReason({ available: m(0), why_not: why }, pendingSteps(d), fmt)).toBe('Nothing is ready yet. Your first $344.59 is ready Sat 26 Dec.');
  expect(notReadyReason({ available: m(0), why_not: why }, [], fmt)).toBe(why);
  expect(notReadyReason({ available: m(0), why_not: null }, [], fmt)).toBe('Nothing is ready to pay out yet.');
});
test('phase', () => {
  expect(phaseOf({ open_request: null, available: m(0) })).toBe('hold');
  expect(phaseOf({ open_request: null, available: m(5) })).toBe('ready');
  expect(phaseOf({ open_request: { id: '1' } as never, available: m(5) })).toBe('requested');
});
test('the oldest line is the first', () => {
  expect(firstKey([{ key: 'x', date: '2026-12-13' }, { key: 'y', date: '2026-12-12' }])).toBe('y');
  expect(firstKey([])).toBeNull();
});
