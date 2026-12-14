// Fraud and quality signals (R-80 to R-82). Hold, never drop: a signal adds a flag (and a hold on the sale when its rule is in
// 'hold'), never deletes a row or skips a ledger entry. Thresholds stay NULL until the owner sets them (OWNER-DECISIONS C7).
const rules = async db => Object.fromEntries((await db.query('SELECT rule,mode,threshold FROM attr_fraud_rules')).rows.map(r => [r.rule, r]));
const on = (set, rule) => set[rule] && set[rule].mode !== 'off';

// Lead flags and raw observations for one credited sign-up. obs is recorded in the ledger whatever the mode (T-L3).
async function signup(db, set, { contactId, creatorId, click, t, ipHmac, disposable }) {
  const flags = [], obs = {};
  if (disposable && on(set, 'disposable_email')) flags.push('disposable_email');
  if (ipHmac && on(set, 'same_ip_as_creator') && (await db.query(`SELECT 1 FROM creators WHERE id=$1 AND agreement_ip_hmac=$2
    UNION ALL SELECT 1 FROM clicks WHERE creator_id=$1 AND ip_hmac=$2 AND filter_reason='self' AND ts>$3 LIMIT 1`, [creatorId, ipHmac, new Date(+t - 30 * 86400000)])).rows.length) flags.push('same_ip_as_creator');
  if (click) {
    // R-82: one click crediting a second person is always flagged, whatever the rule's mode.
    if ((await db.query('SELECT 1 FROM attr_leads WHERE click_id=$1 AND contact_id<>$2 LIMIT 1', [click.id, contactId])).rows.length) flags.push('multi_signup_same_click');
    const seconds = Math.max(0, Math.round((+t - +new Date(click.ts)) / 1000));
    obs.click_to_signup_seconds = seconds;
    const f = set.fast_click_to_signup;
    if (f && f.mode !== 'off' && f.threshold != null && seconds < Number(f.threshold)) flags.push('fast_click_to_signup');
  }
  return { flags, obs };
}
// Lead flags whose rule holds the sale action (R-51).
const saleHolds = (set, flags) => (flags || []).filter(f => set[f]?.mode === 'hold');
module.exports = { rules, signup, saleHolds };
