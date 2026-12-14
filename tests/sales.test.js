// Sales page: every sale shows who it is credited to and where the commission stands; the CSV carries no buyer names.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { salesPage } = require('../apps/admin-portal/backend/console-views-more');
const { salesCsv, payoutsCsv } = require('../backend/lib/console-pages');

const people = new Map([['7', { id: '7', display_name: 'Maya Reid', photo_url: '' }]]);
const at = new Date('2026-12-10T02:00:00Z'), on = new Date('2026-12-24T02:00:00Z');
const sales = [
  { id: '1', at, amount: 699700, currency: 'aud', buyer: 'Hannah Lowe', creatorId: '7', commission: 34459, state: 'hold', payableOn: on, workshopAt: at },
  { id: '2', at, amount: 699700, currency: 'aud', buyer: 'Chris Moore', creatorId: '', commission: 0, state: 'none', payableOn: on, workshopAt: null },
  { id: '3', at, amount: 699700, currency: 'aud', buyer: '=cmd()', creatorId: '7', commission: 34459, state: 'paid', payableOn: on, workshopAt: null },
];

test('the page lists every sale, flags the one with no creator and offers to assign it', () => {
  const html = salesPage({ sales, people }, '');
  assert.match(html, /3 new partners, \$20,991\.00 in sales\./);
  assert.match(html, /1 sale with no creator/);
  assert.equal((html.match(/class="v-row v-sl[ "]/g) || []).length, 4);
  assert.match(html, /No creator/);
  assert.match(html, /href="\/admin\/unattributed">Assign creator/);
  assert.match(html, /on hold until/);
  assert.match(html, /href="\/admin\/creators\/7"/);
});

test('names are escaped in the page', () => {
  const html = salesPage({ sales: [{ ...sales[0], buyer: '<b>x</b>' }], people }, '');
  assert.ok(!html.includes('<b>x</b>'));
});

test('the CSV has one row per sale and no buyer names', () => {
  const csv = salesCsv({ sales, people });
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 4);
  assert.equal(lines[0], 'sale_id,date,creator,commission_cents,commission_status,amount_cents,currency');
  assert.equal(lines[1], '1,2026-12-10,Maya Reid,34459,On hold,699700,aud');
  assert.equal(lines[2], '2,2026-12-10,,,No creator,699700,aud');
  assert.ok(!/Hannah|Chris|cmd/.test(csv));
});

test('CSV dates are the Brisbane business day: 7:00 on 15 Dec in Brisbane is not written as 14 Dec', () => {
  const at = '2026-12-14T21:00:00.000Z';
  assert.match(salesCsv({ sales: [{ ...sales[0], at }], people }).split('\n')[1], /^1,2026-12-15,/);
  const csv = payoutsCsv({ paid: [{ id: 9, name: 'Maya Reid', paidAt: at, reference: 'TX', amount: 100, currency: 'aud' }], hold: [] }, 'paid');
  assert.equal(csv.split('\n')[1], '9,Maya Reid,2026-12-15,TX,100,aud');
  const hold = payoutsCsv({ paid: [], hold: [{ name: 'Maya Reid', soldAt: at, on: '2026-12-28T20:30:00.000Z', why: 'date', amount: 5 }] }, 'hold');
  assert.equal(hold.split('\n')[1], 'Maya Reid,2026-12-15,2026-12-29,On hold,5');
});
