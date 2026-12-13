export type Pt = [number, number];

/** Smooth cubic path through the points (Catmull-Rom turned into Beziers). The data is drawn as given. */
export function smoothPath(p: Pt[]) {
  if (!p.length) return '';
  let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] ?? p[i], b = p[i], c = p[i + 1], e = p[i + 2] ?? c;
    d += ` C${(b[0] + (c[0] - a[0]) / 6).toFixed(1)} ${(b[1] + (c[1] - a[1]) / 6).toFixed(1)} ${(c[0] - (e[0] - b[0]) / 6).toFixed(1)} ${(c[1] - (e[1] - b[1]) / 6).toFixed(1)} ${c[0].toFixed(1)} ${c[1].toFixed(1)}`;
  }
  return d;
}

/** Index of the day nearest a touch at x within a chart of width w and n days. */
export const snapIndex = (x: number, w: number, n: number) => (n < 2 || w <= 0 ? 0 : Math.max(0, Math.min(n - 1, Math.round((x / w) * (n - 1)))));

/** Points for a series, flat zero stays on the baseline. Peak is at least 1 so an empty chart does not divide by zero. */
export function toPoints(values: number[], w: number, h: number): Pt[] {
  const peak = Math.max(1, ...values);
  return values.map((v, i) => [(i * w) / Math.max(1, values.length - 1), h - 10 - ((h - 34) * v) / peak]);
}
