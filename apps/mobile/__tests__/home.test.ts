import { plan, shotAt, shots, tapTo } from '../src/lib/script';
import { keepTogether, untilLine, countdown, countdownShort, dayLabel, greeting, resultsLine, weekLine } from '../src/lib/format';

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

test('a script splits into shots, each with what to do and what to say', () => {
  expect(shots('Open on you. "Hello there." Cut to the laptop. "Link below." On screen: #ad.')).toEqual([
    { act: 'Open on you.', say: 'Hello there.' }, { act: 'Cut to the laptop.', say: 'Link below.' }, { act: 'On screen: #ad.', say: '' }]);
  // A quote inside a direction stays in it, so one instruction is never split over three lines.
  expect(shots('Type "how do I write an email" into a chat box. "Most people stop there." End. "Link in bio."')).toEqual([
    { act: 'Type "how do I write an email" into a chat box.', say: 'Most people stop there.' }, { act: 'End.', say: 'Link in bio.' }]);
  expect(shots('#ad Three things I learned.')).toEqual([{ act: '', say: '#ad Three things I learned.' }]);
  expect(shots('He said "wait and never closed it')).toEqual([{ act: '', say: 'He said "wait and never closed it' }]);
  expect(shots('Look up and say "hello there." Cut to "the laptop" "It works."')).toEqual([
    { act: 'Look up and say', say: 'hello there.' }, { act: 'Cut to', say: 'the laptop' }, { act: '', say: 'It works.' }]);
  expect(shots('Type "hello" into the box.')).toEqual([{ act: '', say: 'Type "hello" into the box.' }]);
});

test('no word of a script is ever dropped or moved', () => {
  const long = Array.from({ length: 40 }, (_, i) => `Shot ${i + 1}, walk and turn. "Line ${i + 1}: ${'one more thing to say. '.repeat(12)}"`).join(' ');
  const words = (s: string) => s.match(/[\p{L}\p{N}#$%'\u2019]+/gu);
  for (const body of [long, 'Open on you. "Hello." Type "how do I" into a box, then "go" and wait. "Done."\n\n#ad in the first line.', '\u201cCurly quotes.\u201d Cut. \u201cStill here.\u201d', 'No quotes at all.', 'One "open quote', '"" "Empty first."'])
    expect(words(shots(body).map((s) => `${s.act} ${s.say}`).join(' '))).toEqual(words(body));
  expect(shots(long)).toHaveLength(40);
});

test('how to mark the ad is read before the first shot, word for word', () => {
  for (const note of ['On screen at the start: #ad.', 'Paid partnership label on.', '#ad in the first line of the caption.', 'Disclose at the start.', 'Add the paid partnership label.', '(Say it is a paid partnership and add #ad.)']) {
    const p = plan(`Open on you. "First." Cut. "Last." ${note}`);
    expect(p.note).toBe(note);
    expect(p.list).toEqual([{ act: 'Open on you.', say: 'First.' }, { act: 'Cut.', say: 'Last.' }]);
  }
  // Anything else at the end is still something to film, and an ad line inside a shot stays with its shot.
  expect(plan('Frame 2: "Watch it run." Link sticker with your link.')).toEqual({ note: '', list: [{ act: 'Frame 2:', say: 'Watch it run.' }, { act: 'Link sticker with your link.', say: '' }] });
  expect(plan('Hold up the #ad card. "Hi." Cut. "Bye."')).toEqual({ note: '', list: [{ act: 'Hold up the #ad card.', say: 'Hi.' }, { act: 'Cut.', say: 'Bye.' }] });
  expect(plan('#ad Three things I learned.').note).toBe('');
});

test('one tap or swipe on a script moves one shot, wherever it lands', () => {
  // As laid out on a 402pt phone: the last card ends at 12, the one in view runs 20 to 358, the next starts at 366.
  const w = 402, step = 346, n = 4;
  const tap = (x: number, at: number) => tapTo(x, w, at, n);
  for (const x of [366, 387, 401]) expect([0, 1, 2, 3].map((at) => tap(x, at))).toEqual([1, 2, 3, 3]); // edge of the next card
  for (const x of [130, 250, 350]) expect([0, 1, 2, 3].map((at) => tap(x, at))).toEqual([1, 2, 3, 3]); // the card itself
  for (const x of [25, 60, 115]) expect([3, 2, 1, 0].map((at) => tap(x, at))).toEqual([2, 1, 0, 0]); // its left side
  for (const x of [0, 6, 12]) expect([3, 2, 1, 0].map((at) => tap(x, at))).toEqual([2, 1, 0, 0]); // edge of the last card
  expect([0, 1, 2, 3].map((i) => shotAt(i * step, step, n))).toEqual([0, 1, 2, 3]);
  expect([step * 0.4, step * 0.6, step * 1.4].map((o) => shotAt(o, step, n))).toEqual([0, 1, 1]); // short of halfway stays put, either way
  expect([-80, step * 3 + 80].map((o) => shotAt(o, step, n))).toEqual([0, 3]); // pulled past either end
  expect(tapTo(300, w, 0, 1)).toBe(0);
});

test('a full title never leaves one word alone on its last line', () => {
  expect(keepTogether('The skill from my day job I now use for myself')).toBe('The skill from my day job I now use for\u00a0myself');
  expect(keepTogether('First reel')).toBe('First reel');
});
