// The reconcile script re-derives every commission from raw rows. What it lets through on purpose is counted, and a wrong row beside a right one is still caught.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkCommissions } = require('../scripts/tracking-reconcile');

const NOW = Date.now(), H = 3600000, ago = h => new Date(NOW - h * H);
// One sale of A$997 at 5 per cent of the A$977 net: 4885 cents.
const sale = o => ({ id: '1', creator_id: 'ann', cstatus: 'pending', review_status: 'held', amount: 4885, reversed_amount: 0, rate_bp: 500, flags: ['unclear_order'], ts: ago(0), gross: 99700, net: 97700, currency: 'aud',
  refunded_amount: 0, disputed_amount: 0, pstatus: 'seat', fee_pending: false, email_hmac: 'buyer', person: 'buyer', credited: false, ...o });
const signUp = (c, h) => ({ creator_id: c, email_hmac: 'buyer', ts: ago(h), old: false }), oldClick = (c, h) => ({ ...signUp(c, h), old: true });
const check = (s, touches) => { const out = [], r = checkCommissions({ creators: [{ id: 'ann' }, { id: 'bo' }, { id: 'cy' }], sales: [sale(s)], touches }, out); return { bad: out.map(x => x.field), notes: [r.laterSignUp, r.creditedFromOldClick] }; };
const ANN = [signUp('ann', 2)], fine = { bad: [], notes: [0, 0] };

test('a voided sale is right only when all of it is taken back and it reads as reversed', () => {
  const voided = { review_status: 'voided', cstatus: 'reversed', reversed_amount: 4885 };
  assert.deepEqual(check(voided, ANN), fine);
  assert.deepEqual(check({ ...voided, refunded_amount: 19940 }, ANN), fine, 'a refund after a void changes nothing');
  assert.deepEqual(check({ ...voided, reversed_amount: 0 }, ANN).bad, ['commission.reversed']);
  assert.deepEqual(check({ ...voided, reversed_amount: 4884 }, ANN).bad, ['commission.reversed'], 'one cent');
  assert.deepEqual(check({ ...voided, cstatus: 'pending' }, ANN).bad, ['commission.status']);
  assert.deepEqual(check({ ...voided, amount: 5000, reversed_amount: 5000 }, ANN).bad, ['commission.amount', 'commission.reversed']);
  assert.deepEqual(check({ ...voided, creator_id: 'cy' }, ANN).bad, ['commission.creator'], 'a void does not excuse a wrong creator');
});
test('not voided, it must follow refunds and disputes exactly', () => {
  assert.deepEqual(check({ refunded_amount: 19940, reversed_amount: 977 }, ANN), fine);
  assert.deepEqual(check({ refunded_amount: 99700, reversed_amount: 4885, cstatus: 'reversed' }, ANN), fine);
  assert.deepEqual(check({ reversed_amount: 4885, cstatus: 'reversed' }, ANN).bad, ['commission.reversed', 'commission.status'], 'reversed with no void, refund or dispute');
  assert.deepEqual(check({ refunded_amount: 19940 }, ANN).bad, ['commission.reversed']);
  assert.deepEqual(check({ disputed_amount: 99700, reversed_amount: 4885 }, ANN).bad, ['commission.status']);
});
test('an old click excuses only the creator older code would have credited, and is counted', () => {
  assert.deepEqual(check({ creator_id: 'bo' }, [...ANN, oldClick('bo', 1)]), { bad: [], notes: [0, 1] });
  assert.deepEqual(check({ creator_id: 'bo' }, [oldClick('bo', 1)]), { bad: [], notes: [0, 1] });
  assert.deepEqual(check({ creator_id: 'bo' }, [...ANN, oldClick('bo', 3)]).bad, ['commission.creator'], 'the sign-up was later, so older code would not have');
  assert.deepEqual(check({ creator_id: 'bo' }, [oldClick('cy', 1), oldClick('bo', 2)]).bad, ['commission.creator'], 'not the newest');
  assert.deepEqual(check({ creator_id: 'bo' }, [...ANN, oldClick('bo', 91 * 24)]).bad, ['commission.creator'], 'outside the window');
  assert.deepEqual(check({ creator_id: 'bo' }, [...ANN, oldClick('bo', -1)]).bad, ['commission.creator'], 'after the sale');
  assert.deepEqual(check({ creator_id: 'bo' }, [...ANN, { ...oldClick('bo', 1), email_hmac: 'someone else' }]).bad, ['commission.creator']);
});
test('an unresolved order excuses only a creator with a sign-up of their own in the window, and is counted', () => {
  assert.deepEqual(check({}, [signUp('bo', 1), ...ANN]), { bad: [], notes: [1, 0] });
  assert.deepEqual(check({ flags: [] }, [signUp('bo', 1), ...ANN]).bad, ['commission.creator'], 'never held, so nothing explains it');
  assert.deepEqual(check({ creator_id: 'cy' }, [signUp('bo', 1), ...ANN]).bad, ['commission.creator']);
  assert.deepEqual(check({ creator_id: 'cy' }, []).bad, ['commission.creator']);
  assert.deepEqual(check({}, [signUp('bo', 1), signUp('ann', 91 * 24)]).bad, ['commission.creator']);
});
