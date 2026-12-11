const WINDOW = 90 * 24 * 3600 * 1000;
function cents(n) {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('Invalid cents');
  return BigInt(n);
}
const roundRatio = (n, d) => Number((n * 2n + d) / (d * 2n));
const commission = net => roundRatio(cents(net), 20n);
function refundReversal(amount, gross, refunded) {
  const a = cents(amount), g = cents(gross), r = cents(refunded);
  if (r > g) throw new Error('Refund exceeds charge');
  return g ? roundRatio(a * r, g) : 0;
}
const remainingNet = (net, gross, refunded) => net - refundReversal(net, gross, refunded);
function lastTouch(touches, now = Date.now()) {
  const end = Number(now);
  return touches.filter(t => Number(new Date(t.ts)) <= end && Number(new Date(t.ts)) >= end - WINDOW)
    .sort((a, b) => Number(new Date(b.ts)) - Number(new Date(a.ts)))[0] || null;
}
module.exports = { WINDOW, commission, refundReversal, remainingNet, lastTouch };
