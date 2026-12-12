import { ago, readyLine, splitRate } from '../src/lib/format';

test('readyLine', () => {
  expect(readyLine('Available')).toBe('Ready now');
  expect(readyLine('Pending until 26 Dec 2026')).toBe('Ready on 26 Dec');
  expect(readyLine('Pending')).toBe('On the way');
});
test('splitRate', () => {
  expect(splitRate('$2.00 per 1,000 views, up to $60.00 per post')).toEqual(['$2.00', 'per 1,000 views']);
  expect(splitRate('$25.00 per approved post')).toEqual(['$25.00', 'per approved post']);
});
test('ago', () => {
  const now = Date.parse('2026-12-12T12:00:00Z');
  expect(ago('2026-12-12T11:48:00Z', now)).toBe('12m');
  expect(ago('2026-12-12T10:00:00Z', now)).toBe('2h');
  expect(ago('2026-12-10T12:00:00Z', now)).toBe('2d');
});
