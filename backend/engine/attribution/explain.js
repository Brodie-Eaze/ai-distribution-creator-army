// "Why did this creator get credit" (17.3). Reads the ledger and projections only; it never recomputes, so it shows what was decided then.
// ref: 'lead:<id>', 'signup:<id>' or 'payment:<id>'.
const rows = async (db, sql, v) => (await db.query(sql, v)).rows;
async function explain(db, ref) {
  const m = /^(lead|signup|payment):(\d{1,18})$/.exec(String(ref || ''));
  if (!m) return null;
  const [kind, id] = [m[1], m[2]];
  let leadIds = [];
  if (kind === 'lead') leadIds = [id];
  if (kind === 'signup') leadIds = (await rows(db, 'SELECT lead_id FROM attr_signups WHERE id=$1 AND lead_id IS NOT NULL', [id])).map(r => r.lead_id);
  if (kind === 'payment') leadIds = (await rows(db, "SELECT DISTINCT lead_id FROM attr_ledger WHERE payment_id=$1 AND lead_id IS NOT NULL", [id])).map(r => r.lead_id);
  const leads = leadIds.length ? await rows(db, `SELECT l.*,t.commission_bp,t.click_window_days,t.sale_window_days,t.hold_days,t.credit_policy,k.link_id,k.utm->>'utm_campaign' campaign
    FROM attr_leads l JOIN attr_terms t ON t.version=l.terms_version LEFT JOIN clicks k ON k.id=l.click_id WHERE l.id=ANY($1::bigint[])`, [leadIds]) : [];
  // The sign-up's own ledger key ties the lead row to its contenders, which were written under the same key prefix.
  const keys = (await rows(db, "SELECT idempotency_key FROM attr_ledger WHERE kind='lead.credited' AND lead_id=ANY($1::bigint[])", [leadIds])).map(r => r.idempotency_key.replace(/:lead$/, ''));
  const ledger = await rows(db, `SELECT id::text,kind,occurred_at,actor,reason_code,creator_id::text,click_id::text,lead_id::text,action_id::text,payment_id::text,data FROM attr_ledger
    WHERE lead_id=ANY($1::bigint[]) OR ($2::bigint IS NOT NULL AND payment_id=$2) OR idempotency_key LIKE ANY($3::text[]) ORDER BY id`,
  [leadIds, kind === 'payment' ? id : null, keys.map(k => k.replace(/[\\%_]/g, '\\$&') + ':%')]);
  const changes = kind === 'payment' ? await rows(db, `SELECT c.action_id::text,c.field,c.old,c.new,c.reason_code,c.actor,c.ledger_id::text,c.at FROM attr_action_changes c
    JOIN attr_actions a ON a.id=c.action_id WHERE a.payment_id=$1 ORDER BY c.id`, [id]) : [];
  return {
    winner: leads.map(l => ({ lead_id: String(l.id), match_type: l.match_type, state: l.state, creator_id: String(l.creator_id), click_id: l.click_id && String(l.click_id), click_at: l.click_at,
      link_id: l.link_id && String(l.link_id), campaign: l.campaign, credited_at: l.credited_at, expires_at: l.expires_at })),
    contenders: ledger.filter(e => e.kind === 'lead.contender').map(e => ({ creator_id: e.creator_id, match_type: e.data.match_type, reason: e.reason_code, ledger_id: e.id })),
    terms: leads.map(l => ({ version: l.terms_version, commission_bp: l.commission_bp, click_window_days: l.click_window_days, sale_window_days: l.sale_window_days, hold_days: l.hold_days, credit_policy: l.credit_policy })),
    holds: leads.map(l => ({ lead_id: String(l.id), holds: l.hold_reasons, flags: l.flags })),
    reviews: ledger.filter(e => ['lead.confirmed', 'lead.voided', 'action.reviewed'].includes(e.kind)),
    sale: ledger.filter(e => e.kind.startsWith('sale.')),
    changes,
    ledger: ledger.map(e => e.id),
  };
}
module.exports = { explain };
