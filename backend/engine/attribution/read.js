// The one read API (section 17, R-90 to R-95). Every creator or session number a screen shows comes from here once phase E
// moves the screens. range is { since, until } in UTC, built with metrics.window (Brisbane days, end exclusive).
// Creator-scope functions return counts only: no money, rate, email, name or person-level row (R-92).
const rows = async (db, sql, v) => (await db.query(sql, v)).rows;
const n = v => Number(v || 0);
// A sign-up counts for a creator when its lead is live, not page-only and not a self-referral (17.1, R-94).
const COUNTED = `l.state IN ('locked','provisional') AND NOT ('page_only'=ANY(l.hold_reasons)) AND NOT ('self_referral'=ANY(l.hold_reasons))`;
const PARTNER = `a.kind='sale' AND a.state<>'REVERSED'`;
const person = `COALESCE(a.contact_id::text,'payment:'||a.payment_id)`;

async function creatorSummary(db, creatorId, { since, until }) {
  const [c] = await rows(db, `SELECT count(*)::int clicks,count(DISTINCT cookie_id)::int visitors FROM clicks WHERE counted AND creator_id=$1 AND ts>=$2 AND ts<$3`, [creatorId, since, until]);
  const [s] = await rows(db, `SELECT count(DISTINCT (s.contact_id,s.session_key)) FILTER (WHERE s.signed_up_at>=$2 AND s.signed_up_at<$3)::int signups,
      count(*) FILTER (WHERE s.outcome='attended' AND s.outcome_at>=$2 AND s.outcome_at<$3)::int attended,
      count(*) FILTER (WHERE s.outcome='no_show' AND s.outcome_at>=$2 AND s.outcome_at<$3)::int no_show
    FROM attr_signups s JOIN attr_leads l ON l.id=s.lead_id WHERE l.creator_id=$1 AND ${COUNTED}`, [creatorId, since, until]);
  const [p] = await rows(db, `SELECT count(DISTINCT ${person})::int partners FROM attr_actions a WHERE a.creator_id=$1 AND ${PARTNER} AND a.event_at>=$2 AND a.event_at<$3`, [creatorId, since, until]);
  return { clicks: c.clicks, visitors: c.visitors, signups: s.signups, attended: s.attended, no_show: s.no_show, partners: p.partners };
}
// R-93: a partner belongs to the latest session they attended before the sale, else the session of the sign-up behind the lead.
const PARTNER_SESSION = `COALESCE((SELECT s2.session_key FROM attr_signups s2 WHERE s2.contact_id=a.contact_id AND s2.outcome='attended' AND s2.outcome_at<=a.event_at ORDER BY s2.outcome_at DESC LIMIT 1),
  (SELECT s3.session_key FROM attr_signups s3 WHERE s3.lead_id=a.lead_id ORDER BY s3.id LIMIT 1))`;
async function sessionRows(db, where, values) {
  return rows(db, `WITH s AS (SELECT s.session_key,l.creator_id,s.contact_id,s.outcome FROM attr_signups s JOIN attr_leads l ON l.id=s.lead_id WHERE ${COUNTED} ${where.signups}),
    p AS (SELECT ${PARTNER_SESSION} session_key,a.creator_id,${person} who FROM attr_actions a WHERE ${PARTNER} ${where.actions})
    SELECT k.session_key,w.title,COALESCE(w.starts_at,d.starts_at) starts_at,
      (SELECT count(DISTINCT contact_id) FROM s WHERE s.session_key=k.session_key)::int signups,
      (SELECT count(*) FROM s WHERE s.session_key=k.session_key AND outcome='attended')::int attended,
      (SELECT count(*) FROM s WHERE s.session_key=k.session_key AND outcome='no_show')::int no_show,
      (SELECT count(DISTINCT who) FROM p WHERE p.session_key=k.session_key)::int partners
    FROM (SELECT session_key FROM s UNION SELECT session_key FROM p WHERE session_key IS NOT NULL) k
    LEFT JOIN workshops w ON w.id=CASE WHEN k.session_key LIKE 'w:%' THEN substring(k.session_key FROM 3)::bigint END
    LEFT JOIN workshop_dates d ON d.id=CASE WHEN k.session_key LIKE 'd:%' THEN substring(k.session_key FROM 3)::bigint END
    ORDER BY 3 DESC NULLS LAST,1`, values);
}
// 17.2: per session totals only, never a daily partner series (R-95).
const creatorWorkshops = (db, creatorId, { since, until }) => sessionRows(db, { signups: 'AND l.creator_id=$1 AND s.signed_up_at>=$2 AND s.signed_up_at<$3', actions: 'AND a.creator_id=$1 AND a.event_at>=$2 AND a.event_at<$3' }, [creatorId, since, until]);
async function creatorLinks(db, creatorId, { since, until }) {
  return rows(db, `SELECT k.link_id::text link_id,count(*)::int clicks,
      (SELECT count(DISTINCT (s.contact_id,s.session_key)) FROM attr_signups s JOIN attr_leads l ON l.id=s.lead_id JOIN clicks c ON c.id=l.click_id
        WHERE l.creator_id=$1 AND ${COUNTED} AND c.link_id IS NOT DISTINCT FROM k.link_id AND s.signed_up_at>=$2 AND s.signed_up_at<$3)::int signups,
      (SELECT count(*) FROM attr_signups s JOIN attr_leads l ON l.id=s.lead_id JOIN clicks c ON c.id=l.click_id
        WHERE l.creator_id=$1 AND ${COUNTED} AND c.link_id IS NOT DISTINCT FROM k.link_id AND s.outcome='attended' AND s.outcome_at>=$2 AND s.outcome_at<$3)::int attended,
      (SELECT count(DISTINCT ${person}) FROM attr_actions a JOIN attr_leads l ON l.id=a.lead_id JOIN clicks c ON c.id=l.click_id
        WHERE a.creator_id=$1 AND ${PARTNER} AND c.link_id IS NOT DISTINCT FROM k.link_id AND a.event_at>=$2 AND a.event_at<$3)::int partners
    FROM clicks k WHERE k.counted AND k.creator_id=$1 AND k.ts>=$2 AND k.ts<$3 GROUP BY k.link_id ORDER BY 2 DESC`, [creatorId, since, until]);
}
// Each creative's link carries utm_content=k<id>; a sign-up belongs to the creative of the click that won its lead.
async function creatorCreatives(db, creatorId, { since, until }) {
  return rows(db, `SELECT substring(k.tag FROM 2) item_id,count(*)::int clicks,
      (SELECT count(DISTINCT (s.contact_id,s.session_key)) FROM attr_signups s JOIN attr_leads l ON l.id=s.lead_id JOIN clicks c ON c.id=l.click_id
        WHERE l.creator_id=$1 AND ${COUNTED} AND c.utm->>'utm_content'=k.tag AND s.signed_up_at>=$2 AND s.signed_up_at<$3)::int signups,
      (SELECT count(DISTINCT ${person}) FROM attr_actions a JOIN attr_leads l ON l.id=a.lead_id JOIN clicks c ON c.id=l.click_id
        WHERE a.creator_id=$1 AND ${PARTNER} AND c.utm->>'utm_content'=k.tag AND a.event_at>=$2 AND a.event_at<$3)::int partners
    FROM (SELECT utm->>'utm_content' tag FROM clicks WHERE counted AND creator_id=$1 AND utm->>'utm_content' ~ '^k[0-9]+$' AND ts>=$2 AND ts<$3) k GROUP BY k.tag ORDER BY 2 DESC`, [creatorId, since, until]);
}
// R-95: off until the owner turns creator_credit_states on (OWNER-DECISIONS D1). Counts only.
async function creatorCredits(db, creatorId) {
  const on = (await rows(db, "SELECT value FROM platform_settings WHERE key='creator_credit_states'"))[0]?.value === 'on';
  if (!on) return null;
  const [r] = await rows(db, `SELECT count(DISTINCT ${person}) FILTER (WHERE a.state='PENDING')::int partners_pending,
      count(DISTINCT ${person}) FILTER (WHERE a.state='APPROVED' AND a.cleared_at IS NULL)::int partners_ready,
      count(DISTINCT ${person}) FILTER (WHERE a.cleared_at IS NOT NULL)::int partners_paid,
      count(DISTINCT ${person}) FILTER (WHERE a.state='REVERSED')::int partners_reversed FROM attr_actions a WHERE a.kind='sale' AND a.creator_id=$1`, [creatorId]);
  return r;
}

// ---- admin scope
const MONEY = `SELECT a.creator_id,a.currency,sum(CASE WHEN a.kind='sale' AND a.state<>'REVERSED' THEN p.net-COALESCE(round(p.net::numeric*LEAST(p.gross,p.refunded_amount+p.disputed_amount)/NULLIF(p.gross,0)),0) ELSE 0 END) cash_net_cents,
    sum(a.current_amount_cents) FILTER (WHERE a.state='PENDING') pending,sum(a.current_amount_cents) FILTER (WHERE a.state='APPROVED') approved,
    sum(a.current_amount_cents) FILTER (WHERE a.state='REVERSED') reversed,sum(a.current_amount_cents) FILTER (WHERE a.kind='adjustment' AND a.cleared_at IS NULL) open_adjustments
  FROM attr_actions a JOIN payments p ON p.id=a.payment_id`;
async function adminCreators(db, range) {
  const ids = (await rows(db, `SELECT creator_id::text id FROM clicks WHERE counted AND ts>=$1 AND ts<$2 UNION SELECT l.creator_id::text FROM attr_signups s JOIN attr_leads l ON l.id=s.lead_id
    WHERE s.signed_up_at>=$1 AND s.signed_up_at<$2 UNION SELECT creator_id::text FROM attr_actions WHERE event_at>=$1 AND event_at<$2`, [range.since, range.until])).map(r => r.id);
  const money = await rows(db, `${MONEY} WHERE a.event_at>=$1 AND a.event_at<$2 GROUP BY 1,2`, [range.since, range.until]);
  const out = [];
  for (const id of ids) {
    const m = {};
    for (const r of money.filter(r => String(r.creator_id) === id))
      m[r.currency] = { cash_net_cents: n(r.cash_net_cents), commission_cents: { pending: n(r.pending), approved: n(r.approved), reversed: n(r.reversed), open_adjustments: n(r.open_adjustments) } };
    out.push({ creator_id: id, ...await creatorSummary(db, id, range), money: m });
  }
  return out;
}
async function adminSession(db, sessionKey) {
  return rows(db, `WITH s AS (SELECT s.contact_id,s.outcome,CASE WHEN ${COUNTED} THEN l.creator_id END creator_id FROM attr_signups s LEFT JOIN attr_leads l ON l.id=s.lead_id WHERE s.session_key=$1)
    SELECT creator_id::text,count(DISTINCT contact_id)::int signups,count(*) FILTER (WHERE outcome='attended')::int attended,count(*) FILTER (WHERE outcome='no_show')::int no_show,
      (SELECT count(DISTINCT ${person}) FROM attr_actions a WHERE ${PARTNER} AND a.creator_id IS NOT DISTINCT FROM s.creator_id AND ${PARTNER_SESSION}=$1)::int partners
    FROM s GROUP BY creator_id ORDER BY 2 DESC`, [sessionKey]);
}
// Every session with sign-ups in the range, all sign-ups counted (creator or not): the console's session totals.
async function adminSessions(db, { since, until }) {
  return rows(db, `SELECT s.session_key,count(DISTINCT s.contact_id)::int signups,count(*) FILTER (WHERE s.outcome='attended')::int attended,count(*) FILTER (WHERE s.outcome='no_show')::int no_show
    FROM attr_signups s WHERE s.signed_up_at>=$1 AND s.signed_up_at<$2 GROUP BY 1 ORDER BY 1`, [since, until]);
}
// Recent sign-ups and sales from the ledger, self-referrals flagged. Ids and kinds only.
async function adminActivity(db, { since, until }, limit = 100) {
  return rows(db, `SELECT l.id::text,l.kind,l.occurred_at,l.creator_id::text,l.contact_id::text,l.payment_id::text,
      COALESCE('self_referral'=ANY(ld.hold_reasons),false) self_referral FROM attr_ledger l LEFT JOIN attr_leads ld ON ld.id=l.lead_id
    WHERE l.kind IN ('signup.received','sale.matched','sale.unmatched') AND l.occurred_at>=$1 AND l.occurred_at<$2 ORDER BY l.occurred_at DESC,l.id DESC LIMIT $3`, [since, until, limit]);
}
async function adminOwed(db, now = new Date()) {
  const [r] = await rows(db, `SELECT COALESCE(sum(a.current_amount_cents) FILTER (WHERE a.kind='sale' AND a.state='APPROVED' AND a.cleared_at IS NULL),0)::bigint payable,
      COALESCE(sum(a.current_amount_cents) FILTER (WHERE a.kind='sale' AND a.state='PENDING' AND (cardinality(a.hold_reasons)>0 AND a.review<>'approved')),0)::bigint held,
      COALESCE(sum(a.current_amount_cents) FILTER (WHERE a.kind='sale' AND a.state='PENDING' AND p.fee_pending),0)::bigint waiting_on_fees,
      COALESCE(sum(a.current_amount_cents) FILTER (WHERE a.kind='sale' AND a.state='PENDING' AND a.lock_at>$1),0)::bigint waiting_on_hold,
      COALESCE(sum(a.current_amount_cents) FILTER (WHERE a.kind='adjustment' AND a.cleared_at IS NULL),0)::bigint open_adjustments
    FROM attr_actions a JOIN payments p ON p.id=a.payment_id`, [now]);
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, n(v)]));
}
module.exports = { creatorSummary, creatorWorkshops, creatorLinks, creatorCreatives, creatorCredits, adminCreators, adminSession, adminSessions, adminActivity, adminOwed,
  explain: (...a) => require('./explain').explain(...a) };
