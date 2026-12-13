export type Pt = [number, number];

/** Monotone cubic path (Fritsch-Carlson). Never overshoots the data, so no dips below a zero day. */
export function smoothPath(p: Pt[]) {
  const n = p.length;
  if (!n) return '';
  const f = (v: number) => v.toFixed(1);
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  if (n < 3) return n === 2 ? d + ` L${f(p[1][0])} ${f(p[1][1])}` : d;
  const dx: number[] = [], sl: number[] = [];
  for (let i = 0; i < n - 1; i++) { dx.push(p[i + 1][0] - p[i][0]); sl.push((p[i + 1][1] - p[i][1]) / dx[i]); }
  const m = [sl[0]];
  for (let i = 1; i < n - 1; i++) m.push(sl[i - 1] * sl[i] <= 0 ? 0 : (sl[i - 1] + sl[i]) / 2);
  m.push(sl[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (sl[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / sl[i], b = m[i + 1] / sl[i], r = a * a + b * b;
    if (r > 9) { const t = 3 / Math.sqrt(r); m[i] = t * a * sl[i]; m[i + 1] = t * b * sl[i]; }
  }
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${f(p[i][0] + h)} ${f(p[i][1] + m[i] * h)} ${f(p[i + 1][0] - h)} ${f(p[i + 1][1] - m[i + 1] * h)} ${f(p[i + 1][0])} ${f(p[i + 1][1])}`;
  }
  return d;
}

/** Trailing 3-day average for display. Readouts still use the real numbers. */
export const movingAvg = (v: number[]) => v.map((_, i) => { const w = v.slice(Math.max(0, i - 2), i + 1); return w.reduce((a, b) => a + b, 0) / w.length; });

/** Index of the day nearest a touch at x within a chart of width w and n days. */
export const snapIndex = (x: number, w: number, n: number) => (n < 2 || w <= 0 ? 0 : Math.max(0, Math.min(n - 1, Math.round((x / w) * (n - 1)))));

/** Points for a series, flat zero stays on the baseline. Peak is at least 1 so an empty chart does not divide by zero. */
export function toPoints(values: number[], w: number, h: number): Pt[] {
  const peak = Math.max(1, ...values);
  return values.map((v, i) => [(i * w) / Math.max(1, values.length - 1), h - 10 - ((h - 34) * v) / peak]);
}
