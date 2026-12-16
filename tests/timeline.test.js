// Home sales timeline: no label overlaps another or goes missing, however narrow the chart or close together the sales.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '../shared/frontend/console.js'), 'utf8');
// The browser's own placement code, not a copy of it.
const from = src.indexOf('const seats = '), seats = new Function(`${src.slice(from, src.indexOf('const stl = ', from))} return seats;`)();
const span = (x, w, s, half) => s.rt ? [x + half - w, x + half] : [x - half, x - half + w];

test('no two labels overlap and every sale gets a place, from phone to desktop, up to 60 sales', () => {
  for (const width of [311, 503, 760, 1100]) for (const n of [7, 30]) for (const count of [1, 4, 12, 60]) for (let seed = 1; seed <= 25; seed++) {
    let a = seed; const rnd = () => (a = a * 16807 % 2147483647) / 2147483647, half = count > 12 ? 14 : 22;
    const xs = Array.from({ length: count }, () => (Math.floor(rnd() * n) + 0.5) * width / n), ws = xs.map(() => 130 + rnd() * 45);
    const out = seats(xs, ws, width, half), at = out.map((s, i) => span(xs[i], ws[i], s, half));
    assert.equal(out.length, count);
    for (let i = 0; i < count; i++) {
      assert.ok(at[i][0] >= -half && at[i][1] <= width + half, `inside the chart: ${width}px, day at ${xs[i]}, label ${ws[i]}`);
      for (let j = 0; j < i; j++) if (out[i].row === out[j].row) assert.ok(at[i][0] >= at[j][1] + 14 || at[j][0] >= at[i][1] + 14, `${width}px, ${count} sales`);
    }
  }
});

test('sales with room all sit on the base row; four on one day stack in four', () => {
  assert.deepEqual(seats([60, 700], [160, 160], 1100, 22).map(s => s.row), [0, 0]);
  assert.deepEqual(seats([300, 300, 300, 300], [160, 160, 160, 160], 1100, 22).map(s => s.row), [0, 1, 2, 3]);
});
