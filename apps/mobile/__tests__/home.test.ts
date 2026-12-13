import { streakRing, untilLine, countdown, countdownShort, dayLabel, greeting, resultsLine, streakLine, weekLine, type Posting } from '../src/lib/format';

const p = (o: Partial<Posting> = {}): Posting => ({ streak: 0, week: 0, last_posted_on: null, posted_today: false, ...o });

test('streak line: posted today', () => {
  expect(streakLine(p({ streak: 1, posted_today: true }))).toBe('1 day in a row. Back tomorrow for the next pick.');
  expect(streakLine(p({ streak: 4, posted_today: true }))).toBe('4 days in a row. Back tomorrow for the next pick.');
});
test('streak line: alive from yesterday, not posted yet today', () => {
  expect(streakLine(p({ streak: 3, last_posted_on: '2026-12-12' }))).toBe('3 days in a row. Post today to keep it going.');
});
test('streak line: broken or never started', () => {
  expect(streakLine(p({ last_posted_on: '2026-12-10' }))).toBe('Last posted Thu 10 Dec. Start a streak today.');
  expect(streakLine(p())).toBe('No posts yet. Start a streak today.');
  expect(streakLine(undefined)).toBeNull();
});
test('week and results sentences use the counts as given', () => {
  const c = { clicks: 19, registrations: 2, partners: 1 };
  expect(weekLine(c)).toBe('This week your link got 19 clicks, 2 workshop sign\u2011ups and 1 new partner.');
  expect(resultsLine({ clicks: 1, registrations: 1, partners: 0 })).toBe('1 click · 1 sign-up · 0 new partners');
  expect(weekLine(c)).not.toMatch(/sale|bought/i);
});
test('countdown', () => {
  const now = Date.parse('2026-12-13T00:00:00Z');
  const at = '2026-12-19T21:15:30Z';
  expect(countdown(at, now)).toEqual({ d: 6, h: 21, m: 15, s: 30, over: false });
  expect(countdownShort(at, now)).toBe('6d 21h 15m');
  expect(countdownShort('2026-12-13T03:05:00Z', now)).toBe('3h 5m');
  expect(countdownShort('2026-12-13T00:00:20Z', now)).toBe('1m');
  expect(countdownShort('2026-12-12T00:00:00Z', now)).toBe('Live now');
  expect(countdown('2026-12-12T00:00:00Z', now).over).toBe(true);
});
test('greeting by hour', () => {
  expect(greeting('Maya', 7)).toBe('Morning, Maya');
  expect(greeting('Maya', 14)).toBe('Afternoon, Maya');
  expect(greeting('', 20)).toBe('Evening');
});
test('dayLabel has no comma', () => expect(dayLabel('2026-12-26T12:00:00')).toBe('Sat 26 Dec'));

test('untilLine words the wait in whole units', () => {
  const now = Date.UTC(2026, 11, 13, 0, 0, 0);
  const at = (ms: number) => now + ms;
  const H = 3600e3;
  expect(untilLine(at(3 * 24 * H + 5 * H), now)).toBe('in 3 days');
  expect(untilLine(at(30 * H), now)).toBe('tomorrow');
  expect(untilLine(at(5 * H + 20 * 60e3), now)).toBe('in 5h 20m');
  expect(untilLine(at(12 * 60e3), now)).toBe('in 12m');
  expect(untilLine(at(-1), now)).toBe('Live now');
});

test('streak ring fills over a week and restarts', () => {
  expect(streakRing(undefined)).toBe(0);
  expect(streakRing(p())).toBe(0);
  expect(streakRing(p({ streak: 1 }))).toBeCloseTo(1 / 7);
  expect(streakRing(p({ streak: 7 }))).toBe(1);
  expect(streakRing(p({ streak: 8 }))).toBeCloseTo(1 / 7);
});
