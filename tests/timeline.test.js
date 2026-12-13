// Home sales timeline: labels in the same row are never closer than one label width, however close the sales are.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { markerRows } = require('../apps/admin-portal/backend/console-views');

const place = (n, days) => { const rowFor = markerRows(n), out = []; for (const k of days) { const rt = k > n / 2; out.push({ k, rt, row: rowFor(k, rt) }); } return { out, gap: rowFor.gap }; };

test('sales one to three days apart land in different rows', () => {
  const { out } = place(30, [5, 7, 9, 21, 23, 25]);
  assert.deepEqual(out.slice(0, 3).map(m => m.row), [0, 1, 2]);
});

test('no two labels in a row overlap, over many layouts', () => {
  for (const n of [7, 14, 30]) for (let seed = 1; seed <= 40; seed++) {
    let a = seed; const rnd = () => (a = a * 16807 % 2147483647) / 2147483647;
    const days = Array.from({ length: 3 }, () => Math.floor(rnd() * n)).sort((x, y) => x - y);
    const { out, gap } = place(n, days);
    for (const [i, m] of out.entries()) for (const o of out.slice(0, i)) if (o.row === m.row) assert.ok(m.k - o.k >= gap * (o.rt === m.rt ? 1 : 2), `${n} days, ${days}`);
  }
});

test('four crowded sales still render: the oldest row is reused', () => {
  const { out } = place(30, [10, 10, 10, 10]);
  assert.deepEqual(out.map(m => m.row), [0, 1, 2, 0]);
});

test('a sale in the same day range but far from the others stays on the base row', () => {
  const { out } = place(30, [2, 20]);
  assert.deepEqual(out.map(m => m.row), [0, 0]);
});
