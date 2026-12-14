// Payouts "Coming up": a rolling next-14-days view built from each commission's payable date (sale plus the 14 day hold).
// Owner notes 14 Dec: prove it all year, Brisbane dates, Dec to Jan, no daylight saving drift, empty days, many creators on one day.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { comingUp, payoutsPage } = require('../apps/admin-portal/backend/console-views-more');
const { HOLD } = require('../backend/lib/rules');

const DAY = 864e5;
const keys = days => days.map(d => d.key);
const one = (creatorId, on, amount = 34371) => ({ creatorId, name: 'Creator ' + creatorId, amount, on: new Date(on), soldAt: new Date(on - 14 * DAY), why: 'date' });

test('today and the next 14 days are Brisbane dates, so 1:30 am Tuesday in Brisbane is Tuesday, not UTC Monday', () => {
  const days = comingUp([], new Date('2026-12-14T15:30:00Z')); // 15 Dec 01:30 in Brisbane
  assert.equal(days.length, 15); assert.equal(days[0].key, '2026-12-15'); assert.equal(days[14].key, '2026-12-29');
  const d = comingUp([one('1', '2026-12-15T13:59:00Z'), one('2', '2026-12-15T14:00:00Z')], new Date('2026-12-14T15:30:00Z'));
  assert.deepEqual(d[0].due.map(x => x.creatorId), ['1'], '11:59 pm Brisbane stays on the 15th');
  assert.deepEqual(d[1].due.map(x => x.creatorId), ['2'], 'midnight Brisbane is the 16th');
});

test('December rolls into January and the year changes without a gap or a repeat', () => {
  const days = comingUp([one('1', '2027-01-08T00:00:00Z')], new Date('2026-12-25T02:00:00Z'));
  assert.deepEqual(keys(days).slice(5, 9), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.equal(days[14].key, '2027-01-08'); assert.equal(days[14].due.length, 1);
});

test('every day of the year: 15 consecutive Brisbane days, and a sale made now always lands on day 14, never past it', () => {
  for (let t = Date.parse('2027-01-01T00:00:00Z'); t < Date.parse('2028-01-01T00:00:00Z'); t += DAY + 3 * 3600e3 + 17 * 60e3) {
    const days = comingUp([one('1', t + HOLD)], new Date(t)), k = keys(days);
    assert.equal(new Set(k).size, 15, new Date(t).toISOString());
    for (let i = 1; i < 15; i++) assert.equal(Date.parse(k[i]) - Date.parse(k[i - 1]), DAY, `${k[i - 1]} to ${k[i]}`);
    assert.equal(days.findIndex(x => x.due.length), 14, 'sale plus the hold is the last day shown');
  }
});

test('daylight saving in the southern states changes nothing: Brisbane days stay 24 hours across early October and early April', () => {
  for (const at of ['2026-10-03T20:00:00Z', '2027-04-03T20:00:00Z']) {
    const k = keys(comingUp([], new Date(at)));
    for (let i = 1; i < 15; i++) assert.equal(Date.parse(k[i]) - Date.parse(k[i - 1]), DAY, at);
  }
});

test('empty days stay empty, and a commission paid out or past day 14 is not drawn', () => {
  const now = new Date('2026-12-14T02:00:00Z');
  assert.ok(comingUp([], now).every(x => x.due.length === 0));
  const d = comingUp([one('1', +now + 20 * DAY), one('2', +now - DAY), { ...one('3', +now), on: null }], now);
  assert.ok(d.every(x => x.due.length === 0));
});

test('many creators on one day: one entry each, the same creator added up, and the page shows a total and a count', () => {
  const now = new Date('2026-12-14T02:00:00Z'), on = +now + 5 * DAY;
  const hold = [...Array.from({ length: 12 }, (_, i) => one(String(i + 1), on, 1000)), one('1', on + 3600e3, 500)];
  const day = comingUp(hold, now)[5];
  assert.equal(day.due.length, 12); assert.equal(day.due.find(x => x.creatorId === '1').amount, 1500);
  const html = payoutsPage({ pay: [], hold, paid: [], owedBack: [], people: new Map() }, 'x', '', 'hold', now);
  const cell = html.slice(html.indexOf(`data-day="${day.key}"`)); 
  assert.match(cell.slice(0, 2000), /\$125\.00<\/b><span>12 creators<\/span>/);
});

test('To pay rows: no faces in the hero, real sale text, a plain Cancel link, and no bank details means it cannot be selected', () => {
  const people = new Map([['7', { id: '7', display_name: 'Maya Reid', photo_url: '/x.jpg' }], ['8', { id: '8', display_name: 'Dana Whitfield', photo_url: '/y.jpg' }]]);
  const sale = { buyer: 'Imogen Oyelaran Featherstonehaugh', on: new Date('2026-11-26T02:00:00Z') };
  const pay = [{ type: 'request', id: '3', creatorId: '7', name: 'Maya Reid', amount: 34371, currency: 'aud', at: new Date('2026-12-12T02:00:00Z'), sale, bank: true },
    { type: 'payable', id: '8', creatorId: '8', name: 'Dana Whitfield', amount: 68742, currency: 'aud', at: null, sale: { ...sale, more: 1 }, bank: false }];
  const html = payoutsPage({ pay, hold: [], paid: [], owedBack: [], people }, 'x', '', 'pay', new Date('2026-12-14T02:00:00Z'));
  const fig = html.slice(html.indexOf('id="pFig"'), html.indexOf('</div>', html.indexOf('id="pFig"')));
  assert.doesNotMatch(fig, /v-av|<img/, 'no faces next to the amount');
  assert.match(fig, /\$1,031\.13/); assert.match(fig, /\$343\.71<\/b> requested/); assert.match(fig, /\$687\.42<\/b> waiting on bank details/);
  assert.match(html, /Imogen Oyelaran Featherstonehaugh, [^<]*and 1 more sale/, 'a payable row names its sale');
  assert.doesNotMatch(html, /Payable commission|Payable now/, 'no filler text');
  assert.match(html, /<button class="v-cp" type="button" data-open="cx-3">Cancel<\/button>/);
  const dana = html.slice(html.indexOf('id="pay-payable-8"'), html.indexOf('</label>', html.indexOf('id="pay-payable-8"')));
  assert.match(dana, / disabled>/); assert.match(dana, /Needs bank details/); assert.doesNotMatch(dana, /Ready to pay/);
  const css = require('node:fs').readFileSync(require.resolve('../shared/frontend/console.css'), 'utf8');
  assert.match(css, /(^|\})\.v-cp\{background:none;border:0;padding:0/m, 'Cancel is styled as a text link everywhere, not a grey button');
});
