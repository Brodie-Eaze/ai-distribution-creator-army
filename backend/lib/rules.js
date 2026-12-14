const WINDOW = 90 * 24 * 3600 * 1000;
// Repeat visits that are one click (refresh, back button) and repeat submits that are one sign-up. See docs/tracking/README.md.
// The click window is the default of the links setting repeat_window_minutes (spec D14); the sign-up window is fixed.
const CLICK_DEDUPE_MS = 60 * 60 * 1000, REGISTRATION_DEDUPE_MS = 10 * 60 * 1000;
function cents(n) {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('Invalid cents');
  return BigInt(n);
}
const roundRatio = (n, d) => Number((n * 2n + d) / (d * 2n));
// Rate in basis points: 500 is the standard 5%. Overrides are fixed on the commission when it is created.
const RATE_BP = 500;
const commission = (net, bp = RATE_BP) => roundRatio(cents(net) * BigInt(bp), 10000n);
const COMMISSION_HOLD_DAYS = 14; // set by Brodie 12 Dec 2026: commission becomes payable 14 days after the sale
const HOLD = COMMISSION_HOLD_DAYS * 86400000;
const WELCOME_LINK_DAYS = 14; // a welcome (setup) link works this long, and only until setup is finished
// The new partner price in AUD cents, shown to the owner on Settings only. Set by Brodie; no payment path reads it.
const SEAT_PRICE_CENTS = 699700;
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
// Content rewards. VIEW_JUMP_MULTIPLE stays null (check off) until Brodie sets it; the console setting overrides it.
const VIEW_JUMP_MULTIPLE = null;
// Per 1,000 views, floor-rounded so the program never overpays a fraction of a cent. Zero below either minimum, capped at the max.
function cpmEarned(views, rateCents, minViews, minPayoutCents, maxPayoutCents) {
  const v = BigInt(views), raw = v * BigInt(rateCents) / 1000n;
  if (v < BigInt(minViews) || raw < BigInt(minPayoutCents)) return 0;
  return Number(raw > BigInt(maxPayoutCents) ? BigInt(maxPayoutCents) : raw);
}
module.exports = { CLICK_DEDUPE_MS, REGISTRATION_DEDUPE_MS, SEAT_PRICE_CENTS, VIEW_JUMP_MULTIPLE, cpmEarned, WINDOW, RATE_BP, COMMISSION_HOLD_DAYS, HOLD, WELCOME_LINK_DAYS, commission, refundReversal, remainingNet, lastTouch };
