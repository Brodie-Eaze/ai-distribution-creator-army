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
// Each count is its own event in the window: a sign-up today counts even when its click came before the window
// (owner notes 14 Dec, Links), so the rows add up to creatorSummary for the same window.
async function creatorLinks(db, creatorId, { since, until }) {
  return rows(db, `WITH k AS (SELECT link_id,count(*)::int n FROM clicks WHERE counted AND creator_id=$1 AND ts>=$2 AND ts<$3 GROUP BY 1),
      s AS (SELECT c.link_id,count(DISTINCT (s.contact_id,s.session_key))::int n FROM attr_signups s JOIN attr_leads l ON l.id=s.lead_id JOIN clicks c ON c.id=l.click_id
        WHERE l.creator_id=$1 AND ${COUNTED} AND s.signed_up_at>=$2 AND s.signed_up_at<$3 GROUP BY 1),
      t AS (SELECT c.link_id,count(*)::int n FROM attr_signups s JOIN attr_leads l ON l.id=s.lead_id JOIN clicks c ON c.id=l.click_id
        WHERE l.creator_id=$1 AND ${COUNTED} AND s.outcome='attended' AND s.outcome_at>=$2 AND s.outcome_at<$3 GROUP BY 1),
      p AS (SELECT c.link_id,count(DISTINCT ${person})::int n FROM attr_actions a JOIN attr_leads l ON l.id=a.lead_id JOIN clicks c ON c.id=l.click_id
        WHERE a.creator_id=$1 AND ${PARTNER} AND a.event_at>=$2 AND a.event_at<$3 GROUP BY 1)
    SELECT i.link_id::text link_id,COALESCE(k.n,0) clicks,COALESCE(s.n,0) signups,COALESCE(t.n,0) attended,COALESCE(p.n,0) partners
    FROM (SELECT link_id FROM k UNION SELECT link_id FROM s UNION SELECT link_id FROM t UNION SELECT link_id FROM p) i
    LEFT JOIN k ON k.link_id IS NOT DISTINCT FROM i.link_id LEFT JOIN s ON s.link_id IS NOT DISTINCT FROM i.link_id
    LEFT JOIN t ON t.link_id IS NOT DISTINCT FROM i.link_id LEFT JOIN p ON p.link_id IS NOT DISTINCT FROM i.link_id ORDER BY 2 DESC,3 DESC`, [creatorId, since, until]);
}
// Each creative's link carries utm_content=k<id>; a sign-up belongs to the creative of the click that won its lead. As in creatorLinks,
// each count is its own event in the window, so a sign-up today from an older kit click still counts today.
const TAG = `c.utm->>'utm_content' ~ '^k[0-9]+$'`;
function creatives(scope) {
  return `WITH k AS (SELECT utm->>'utm_content' tag,count(*)::int n FROM clicks c WHERE counted AND ${scope.clicks} AND ${TAG} AND ts>=$1 AND ts<$2 GROUP BY 1),
      s AS (SELECT c.utm->>'utm_content' tag,count(DISTINCT (s.contact_id,s.session_key))::int n FROM attr_signups s JOIN attr_leads l ON l.id=s.lead_id JOIN clicks c ON c.id=l.click_id
        WHERE ${scope.leads} AND ${COUNTED} AND ${TAG} AND s.signed_up_at>=$1 AND s.signed_up_at<$2 GROUP BY 1),
      p AS (SELECT c.utm->>'utm_content' tag,count(DISTINCT ${person})::int n FROM attr_actions a JOIN attr_leads l ON l.id=a.lead_id JOIN clicks c ON c.id=l.click_id
        WHERE ${scope.actions} AND ${PARTNER} AND ${TAG} AND a.event_at>=$1 AND a.event_at<$2 GROUP BY 1)
    SELECT substring(i.tag FROM 2) item_id,COALESCE(k.n,0) clicks,COALESCE(s.n,0) signups,COALESCE(p.n,0) partners
    FROM (SELECT tag FROM k UNION SELECT tag FROM s UNION SELECT tag FROM p) i LEFT JOIN k USING (tag) LEFT JOIN s USING (tag) LEFT JOIN p USING (tag) ORDER BY 2 DESC,3 DESC`;
}
const creatorCreatives = (db, creatorId, { since, until }) => rows(db, creatives({ clicks: 'c.creator_id=$3', leads: 'l.creator_id=$3', actions: 'a.creator_id=$3' }), [since, until, creatorId]);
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
// Commission per state in cents, plus the legacy-shaped totals the console shows (earned, paid, reversed, clawback owed).
const MONEY = `SELECT a.creator_id,a.currency,sum(CASE WHEN a.kind='sale' AND a.state<>'REVERSED' THEN p.net-COALESCE(round(p.net::numeric*LEAST(p.gross,p.refunded_amount+p.disputed_amount)/NULLIF(p.gross,0)),0) ELSE 0 END) cash_net_cents,
    sum(a.current_amount_cents) FILTER (WHERE a.state='PENDING') pending,sum(a.current_amount_cents) FILTER (WHERE a.state='APPROVED') approved,
    sum(a.current_amount_cents) FILTER (WHERE a.state='REVERSED') reversed,sum(a.current_amount_cents) FILTER (WHERE a.kind='adjustment' AND a.cleared_at IS NULL) open_adjustments,
    -sum(a.current_amount_cents) FILTER (WHERE a.kind='adjustment' AND a.cleared_at IS NULL AND a.current_amount_cents<0) owed_back,
    sum(a.current_amount_cents) FILTER (WHERE a.kind='sale') earned,sum(a.current_amount_cents) FILTER (WHERE a.kind='sale' AND a.cleared_at IS NOT NULL) paid,
    sum(CASE WHEN a.kind='sale' THEN a.intended_amount_cents-a.current_amount_cents ELSE -a.current_amount_cents END) reversed_total,
    count(*) FILTER (WHERE a.kind='sale' AND p.fee_pending)::int fee_pending
  FROM attr_actions a JOIN payments p ON p.id=a.payment_id`;
// creatorId narrows to one creator (admin profile, partner API). Rows carry the creatorSummary counts plus money per currency.
async function adminCreators(db, range, creatorId = null) {
  const ids = creatorId != null ? [String(creatorId)] : await boardIds(db, range);
  const money = await rows(db, `${MONEY} WHERE a.event_at>=$1 AND a.event_at<$2 AND ($3::bigint IS NULL OR a.creator_id=$3) GROUP BY 1,2`, [range.since, range.until, creatorId]);
  const out = [];
  for (const id of ids) {
    const m = {};
    for (const r of money.filter(r => String(r.creator_id) === id))
      m[r.currency] = { cash_net_cents: n(r.cash_net_cents), fee_pending: n(r.fee_pending), commission_cents: { pending: n(r.pending), approved: n(r.approved), reversed: n(r.reversed), open_adjustments: n(r.open_adjustments), owed_back: n(r.owed_back),
        earned: n(r.earned), paid: n(r.paid), reversed_total: n(r.reversed_total) } };
    out.push({ creator_id: id, ...await creatorSummary(db, id, range), money: m });
  }
  return out;
}
const boardIds = async (db, range) => (await rows(db, `SELECT creator_id::text id FROM clicks WHERE counted AND creator_id IS NOT NULL AND ts>=$1 AND ts<$2 UNION SELECT l.creator_id::text FROM attr_signups s JOIN attr_leads l ON l.id=s.lead_id
    WHERE l.creator_id IS NOT NULL AND ((s.signed_up_at>=$1 AND s.signed_up_at<$2) OR (s.outcome_at>=$1 AND s.outcome_at<$2)) UNION SELECT creator_id::text FROM attr_actions WHERE creator_id IS NOT NULL AND event_at>=$1 AND event_at<$2`, [range.since, range.until])).map(r => r.id);
// Leaderboard (creator surfaces): every creator's counts, no money.
async function creatorBoard(db, range) {
  const out = [];
  for (const id of await boardIds(db, range)) { const s = await creatorSummary(db, id, range); out.push({ creator_id: id, clicks: s.clicks, signups: s.signups, partners: s.partners }); }
  return out;
}
// Clicks and sign-ups per Brisbane day (R-95: both may be shown by day; attended and partners never are). creatorId null is every creator (admin chart).
const DAY_OF = col => `(${col} AT TIME ZONE 'Australia/Brisbane')::date::text`;
async function daily(db, creatorId, { since, until }) {
  const c = await rows(db, `SELECT ${DAY_OF('ts')} d,count(*)::int n FROM clicks WHERE counted AND creator_id IS NOT NULL AND ($1::bigint IS NULL OR creator_id=$1) AND ts>=$2 AND ts<$3 GROUP BY 1`, [creatorId, since, until]);
  const s = await rows(db, `SELECT ${DAY_OF('s.signed_up_at')} d,count(DISTINCT (s.contact_id,s.session_key))::int n FROM attr_signups s JOIN attr_leads l ON l.id=s.lead_id
    WHERE ${COUNTED} AND ($1::bigint IS NULL OR l.creator_id=$1) AND s.signed_up_at>=$2 AND s.signed_up_at<$3 GROUP BY 1`, [creatorId, since, until]);
  const out = {}; for (const [list, k] of [[c, 'clicks'], [s, 'signups']]) for (const r of list) (out[r.d] ||= { day: r.d, clicks: 0, signups: 0 })[k] = r.n;
  return Object.values(out).sort((a, b) => a.day < b.day ? -1 : 1);
}
const creatorDaily = (db, creatorId, range) => daily(db, creatorId, range);
// Admin home chart: every creator's clicks and sign-ups by day, and AUD commission by the sale's day.
async function adminDaily(db, range) {
  const out = await daily(db, null, range);
  for (const r of await rows(db, `SELECT ${DAY_OF('event_at')} d,sum(current_amount_cents)::bigint n FROM attr_actions WHERE kind='sale' AND currency='aud' AND event_at>=$1 AND event_at<$2 GROUP BY 1`, [range.since, range.until])) {
    const row = out.find(x => x.day === r.d); if (row) row.earned = n(r.n); else out.push({ day: r.d, clicks: 0, signups: 0, earned: n(r.n) });
  }
  return out.sort((a, b) => a.day < b.day ? -1 : 1);
}
// Every kit creative across creators: clicks, sign-ups, partners. A sign-up belongs to the creative of the click that won its lead.
const adminCreatives = (db, { since, until }) => rows(db, creatives({ clicks: 'c.creator_id IS NOT NULL', leads: 'true', actions: 'true' }), [since, until]);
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
// Sign-ups for one session (or every session when key is null), newest first. Admin only: contact ids for the owner's guest list, creator only when the sign-up counts for one.
async function adminSessionSignups(db, sessionKey, limit = 500) {
  return rows(db, `SELECT s.id::text,s.contact_id::text,s.session_key,s.signed_up_at,s.outcome,CASE WHEN ${COUNTED} THEN l.creator_id::text END creator_id,
      EXISTS(SELECT 1 FROM attr_actions a WHERE a.kind='sale' AND a.state<>'REVERSED' AND a.contact_id=s.contact_id) bought
    FROM attr_signups s LEFT JOIN attr_leads l ON l.id=s.lead_id WHERE ($1::text IS NULL OR s.session_key=$1) AND s.forgotten_at IS NULL ORDER BY s.signed_up_at DESC,s.id DESC LIMIT $2`, [sessionKey, limit]);
}
// Sign-ups per session key, every sign-up counted (creator or not): the console's session tiles.
async function adminSessionCounts(db, keys) {
  return Object.fromEntries((await rows(db, `SELECT session_key,count(DISTINCT contact_id)::int n FROM attr_signups WHERE session_key=ANY($1::text[]) GROUP BY 1`, [keys])).map(r => [r.session_key, r.n]));
}
// Seat sales with the action that decides their commission. lock_at, not payment time plus hold, says when a pending commission is payable.
async function adminSales(db, limit = 500) {
  return rows(db, `SELECT p.id::text payment_id,a.creator_id::text,a.state,a.current_amount_cents,a.lock_at,a.cleared_at,a.hold_reasons,a.review,
      (SELECT k.payout_request_id FROM commissions k WHERE k.id=a.commission_id)::text payout_request_id
    FROM payments p LEFT JOIN attr_actions a ON a.payment_id=p.id AND a.kind='sale' WHERE p.status='seat' ORDER BY p.ts DESC,p.id DESC LIMIT $1`, [limit]);
}
// Seat sales the engine has no live sale action for: the owner's "assign a creator" list.
async function adminUnplaced(db) {
  return rows(db, `SELECT p.id,p.ts,p.gross,p.currency,p.fee_pending FROM payments p WHERE p.status='seat'
    AND NOT EXISTS (SELECT 1 FROM attr_actions a WHERE a.payment_id=p.id AND a.kind='sale' AND a.state<>'REVERSED') ORDER BY p.ts DESC,p.id DESC LIMIT 200`);
}
// Commission pending now and paid in the range, per currency (classic home money line).
async function adminMoney(db, { since, until }) {
  return (await rows(db, `SELECT currency,COALESCE(sum(current_amount_cents) FILTER (WHERE state='PENDING'),0)::bigint pending,
      COALESCE(sum(current_amount_cents) FILTER (WHERE cleared_at>=$1 AND cleared_at<$2),0)::bigint paid FROM attr_actions WHERE kind='sale' GROUP BY 1`, [since, until])).map(r => ({ currency: r.currency, pending: n(r.pending), paid: n(r.paid) }));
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
// Analytics: the recorded clicks, sign-ups and sales in a range, each with the creator and the link it came through. Rows, not totals, so one
// set of events feeds every split. It reads what decides credit today (counted clicks, registrations, commissions); phase G swaps the source here.
// 't' + template, 'l' + creator link ('l' alone is a creator with no link row: their main address), as on the Links page.
const clickRow = k => `CASE WHEN ${k}.link_id IS NULL AND ${k}.link_template_id IS NOT NULL THEN 't'||${k}.link_template_id ELSE 'l'||COALESCE((${require('../../lib/links').clickLinkSql(k)})::text,'') END`;
const src = k => `COALESCE(NULLIF(lower(${k}.utm->>'utm_source'),''),'')`;
// The click a registration came through: the creator's latest counted click on that browser at or before it (regLinkSql's rule, without its main link fallback).
const regClick = r => `SELECT ${clickRow('k')} AS row,${src('k')} AS source FROM counted_clicks k WHERE k.creator_id=${r}.creator_id AND k.cookie_id=${r}.cookie_id AND k.ts<=${r}.ts ORDER BY k.ts DESC,k.id DESC LIMIT 1`;
async function adminEvents(db, { since, until }, now = new Date()) {
  const at = [since, until];
  const [clicks, visitors, signups, sales, filtered, sessions] = await Promise.all([
    rows(db, `SELECT k.creator_id,${clickRow('k')} AS row,${src('k')} AS source,${DAY_OF('k.ts')} AS day,count(*)::int n FROM counted_clicks k WHERE k.ts>=$1 AND k.ts<$2 GROUP BY 1,2,3,4`, at),
    rows(db, `SELECT creator_id,row,source,count(DISTINCT cookie_id)::int n FROM (SELECT k.creator_id,k.cookie_id,${clickRow('k')} AS row,${src('k')} AS source FROM counted_clicks k WHERE k.ts>=$1 AND k.ts<$2) x
      GROUP BY GROUPING SETS ((creator_id,row),(creator_id),(creator_id,source),(source),())`, at),
    rows(db, `SELECT r.id,r.creator_id,r.email_hmac,r.ts,r.attended_at,k.row,k.source,g.missed,g.ahead FROM counted_registrations r LEFT JOIN LATERAL (${regClick('r')}) k ON true
      LEFT JOIN LATERAL (SELECT bool_or(g.outcome='no_show') AS missed,bool_or(g.outcome IS NULL AND w.starts_at>$3) AS ahead FROM workshop_registrants g JOIN workshops w ON w.id=g.workshop_id WHERE g.registration_id=r.id) g ON true
      WHERE (r.ts>=$1 AND r.ts<$2) OR (r.attended_at>=$1 AND r.attended_at<$2)`, [...at, now]),
    // A sale's creator is the one on its commission. Its link is the touch that earned it (payments.legacySyncCommission): that creator's latest
    // click by the buyer, or registration and the click behind it. A sale the team credited by hand has no link.
    rows(db, `WITH sale AS (SELECT p.*,c.creator_id,p.gross>p.refunded_amount+p.disputed_amount AS standing FROM payments p LEFT JOIN commissions c ON c.payment_id=p.id AND c.status<>'clawback_owed' WHERE p.status='seat'),
      ranked AS (SELECT *,standing AND row_number() OVER (PARTITION BY creator_id,standing,COALESCE(email_hmac,'payment:'||id) ORDER BY ts,id)=1 AS newbuyer FROM sale)
      SELECT p.id,p.creator_id,p.ts,p.currency,p.gross,LEAST(p.gross,p.refunded_amount+p.disputed_amount) AS back,p.standing,p.newbuyer,t.row,t.source,h.id IS NOT NULL AS byhand
      FROM ranked p LEFT JOIN payment_credits h ON h.payment_id=p.id LEFT JOIN LATERAL (
        SELECT x.row,x.source FROM (
          SELECT k.ts AS touched,k.id,${clickRow('k')} AS row,${src('k')} AS source FROM counted_clicks k WHERE k.email_hmac=p.email_hmac AND k.creator_id=p.creator_id AND k.ts<=p.ts
          UNION ALL SELECT r.attributed_at,r.id,k.row,k.source FROM registrations r LEFT JOIN LATERAL (${regClick('r')}) k ON true WHERE r.email_hmac=p.email_hmac AND r.creator_id=p.creator_id AND r.attributed_at<=p.ts
        ) x ORDER BY x.touched DESC,x.id DESC LIMIT 1) t ON h.id IS NULL
      WHERE p.ts>=$1 AND p.ts<$2`, at),
    rows(db, 'SELECT creator_id,count(*)::int n FROM clicks WHERE NOT counted AND ts>=$1 AND ts<$2 GROUP BY 1', at),
    rows(db, `SELECT w.id,w.title,w.starts_at,r.creator_id,count(*)::int AS registrations,count(*) FILTER (WHERE g.outcome='attended')::int AS came,count(*) FILTER (WHERE g.outcome='no_show')::int AS missed
      FROM workshop_registrants g JOIN workshops w ON w.id=g.workshop_id JOIN counted_registrations r ON r.id=g.registration_id WHERE w.starts_at>=$1 AND w.starts_at<$2 GROUP BY 1,2,3,4 ORDER BY w.starts_at DESC`, [since, new Date(+until + 60 * 864e5)])]);
  return { clicks, visitors, signups, sales, filtered, sessions };
}
module.exports = { creatorSummary, creatorWorkshops, creatorLinks, creatorCreatives, creatorCredits, creatorDaily, creatorBoard, adminCreators, adminSession, adminSessions, adminActivity, adminOwed,
  adminDaily, adminCreatives, adminSessionSignups, adminSessionCounts, adminSales, adminUnplaced, adminMoney, adminEvents,
  explain: (...a) => require('./explain').explain(...a) };
