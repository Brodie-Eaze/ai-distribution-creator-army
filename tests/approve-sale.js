// The owner's answer to a sale held only because nothing proves the click came before the payment. It asserts the hold first, so a money test
// that uses it walks held, approved, payable, and it refuses to wave through a sale held for any other reason.
const assert = require('node:assert/strict');
const { reviewCommission } = require('../backend/lib/payments');
module.exports = async function approveSale(pool, chargeId) {
  const c = (await pool.query("SELECT c.id,c.review_status,c.flags FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id=$1 AND c.status<>'clawback_owed'", [chargeId])).rows[0];
  assert.deepEqual([c?.review_status, c?.flags], ['held', ['unclear_order']], `${chargeId} waits for the owner`);
  await reviewCommission(pool, c.id, 'approve', 'Asked the buyer', 'owner');
};
