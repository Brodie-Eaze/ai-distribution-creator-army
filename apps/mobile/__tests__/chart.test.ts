import { movingAvg, smoothPath, snapIndex, toPoints } from '../src/lib/chart';

test('snapIndex picks the nearest day and clamps', () => {
  expect(snapIndex(0, 300, 30)).toBe(0);
  expect(snapIndex(300, 300, 30)).toBe(29);
  expect(snapIndex(-40, 300, 30)).toBe(0);
  expect(snapIndex(999, 300, 30)).toBe(29);
  expect(snapIndex(150, 300, 7)).toBe(3);
  expect(snapIndex(10, 0, 7)).toBe(0);
});
test('points span the width and the peak sits near the top', () => {
  const p = toPoints([0, 5, 10], 200, 170);
  expect(p.map((x) => x[0])).toEqual([0, 100, 200]);
  expect(p[2][1]).toBe(24);
  expect(p[0][1]).toBe(160);
  expect(toPoints([0, 0], 100, 100).every((x) => x[1] === 90)).toBe(true);
});
test('smoothPath starts at the first point and ends at the last', () => {
  const d = smoothPath([[0, 10], [50, 20], [100, 5]]);
  expect(d.startsWith('M0.0 10.0')).toBe(true);
  expect(d.trim().endsWith('100.0 5.0')).toBe(true);
  expect(d.match(/C/g)).toHaveLength(2);
  expect(smoothPath([])).toBe('');
});
test('smoothPath never overshoots a zero day (monotone)', () => {
  const ys = [[0, 100], [10, 20], [20, 100], [30, 20]] as [number, number][];
  const nums = smoothPath(ys).match(/-?\d+\.\d/g)!.map(Number);
  const yv = nums.filter((_, i) => i % 2 === 1);
  expect(Math.min(...yv)).toBeGreaterThanOrEqual(20);
  expect(Math.max(...yv)).toBeLessThanOrEqual(100);
});
test('movingAvg is a trailing 3 day average', () => {
  expect(movingAvg([0, 9, 0, 9])).toEqual([0, 4.5, 3, 6]);
});
