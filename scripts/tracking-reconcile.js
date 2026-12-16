// Read-only tracking reconciliation. Recomputes every creator's funnel and commissions straight from the raw event rows (clicks,
// registrations, payments, commissions) in plain JavaScript, then compares with what the app shows: groupedMetrics (console creator table,
// Home, leaderboard, mobile, partner API) and portal.report (creator portal Results, Earnings and the mobile Results screen).
// Exits 1 on any mismatch. Never writes: the session is set read-only and only SELECTs are issued.
// Usage: DATABASE_URL=postgres://... node scripts/tracking-reconcile.js [--detail]
//   (or PGHOST/PGDATABASE for a local socket). Default output is counts and totals only; --detail adds creator ids and the differing numbers, still no names, emails or row contents.
const { Pool } = require('pg');
const { groupedMetrics, emptyMetrics } = require('../backend/lib/store');
const portal = require('../backend/lib/portal');
const metrics = require('../backend/lib/metrics');
const { commission, refundReversal, WINDOW, CLICK_DEDUPE_MS } = require('../backend/lib/rules');

const RANGES = ['7', '30', '90', 'all'];
const week = r => (r === 'all' ? { since: new Date(0), until: null } : metrics.window(Number(r)));
const within = (t, w) => t != null && +new Date(t) >= +w.since && (w.until == null || +new Date(t) < +w.until);
const big = v => BigInt(Math.round(Number(v)));
const stand = p => big(p.gross) > big(p.refunded_amount) + big(p.disputed_amount);
const taken = p => { const g = big(p.gross), r = big(p.refunded_amount) + big(p.disputed_amount); return r > g ? g : r; };

// What the raw rows say for one creator and window.
function expected(raw, creatorId, w) {
  const m = emptyMetrics();
  const clicks = raw.clicks.filter(k => k.creator_id === creatorId && within(k.ts, w));
  m.clicks = clicks.length; m.visitors = new Set(clicks.map(k => k.cookie_id)).size;
  for (const r of raw.regs) if (r.creator_id === creatorId) { if (within(r.ts, w)) m.registrations++; if (within(r.attended_at, w)) m.attended++; }
  const first = new Map();
  for (const s of raw.sales) {
    if (s.creator_id !== creatorId || s.cstatus === 'clawback_owed') continue;
    if (s.pstatus === 'seat' && stand(s)) { const key = s.person, at = +new Date(s.ts); if (!first.has(key) || at < first.get(key)) first.set(key, at); }
  }
  for (const at of first.values()) if (within(at, w)) m.partners++;
  for (const s of raw.sales) {
    if (s.creator_id !== creatorId || !within(s.ts, w) || !(s.pstatus === 'seat' || ['paid', 'clawback_owed'].includes(s.cstatus))) continue;
    const b = m.money[s.currency] ||= { net: 0, earned: 0, pending: 0, reversed: 0, paid: 0, clawback_owed: 0, fee_pending: 0 };
    const amount = Number(s.amount), back = Number(s.reversed_amount);
    b.earned += amount - back;
    if (s.cstatus === 'pending') b.pending += amount - back;
    if (s.cstatus === 'paid') b.paid += amount - back;
    b.reversed += back;
    if (s.cstatus === 'clawback_owed') { b.reversed += -amount; if (!s.settled_at && amount < 0) b.clawback_owed += -amount; continue; }
    const g = big(s.gross), n = big(s.net);
    b.net += Number(n - (g ? (n * taken(s) * 2n + g) / (g * 2n) : 0n));
    if (s.fee_pending) b.fee_pending++;
  }
  return m;
}

// Fields compared between expected and shown. Money is compared per currency and key.
function diff(want, got, label, out) {
  for (const k of ['clicks', 'visitors', 'registrations', 'attended', 'partners']) if (want[k] !== got[k]) out.push({ where: label, field: k, raw: want[k], app: got[k] });
  for (const cur of new Set([...Object.keys(want.money), ...Object.keys(got.money)]))
    for (const k of ['net', 'earned', 'pending', 'reversed', 'paid', 'clawback_owed', 'fee_pending']) {
      const a = want.money[cur]?.[k] || 0, b = got.money?.[cur]?.[k] || 0;
      if (a !== b) out.push({ where: label, field: `${cur}.${k}`, raw: a, app: b });
    }
}

async function load(db) {
  const q = async sql => (await db.query(sql)).rows;
  return {
    clicks: await q('SELECT creator_id::text,cookie_id,ts FROM counted_clicks'),
    regs: await q('SELECT creator_id::text,ts,attended_at FROM registrations WHERE creator_id IS NOT NULL'),
    sales: await q(`SELECT c.creator_id::text,c.status AS cstatus,c.amount,c.reversed_amount,c.settled_at,c.paid_at,c.payout_request_id::text AS payout,c.id::text AS line,c.rate_bp,c.flags,c.review_status,p.id,p.ts,p.gross,p.net,p.currency,p.refunded_amount,p.disputed_amount,
      p.status AS pstatus,p.fee_pending,COALESCE(p.email_hmac,'payment:'||p.id) AS person,p.email_hmac,
      EXISTS (SELECT 1 FROM payment_credits pc WHERE pc.payment_id=p.id) AS credited FROM commissions c JOIN payments p ON p.id=c.payment_id`),
    creators: await q('SELECT id::text,email_hmac,status FROM creators'),
    payouts: await q("SELECT id::text,amount_cents FROM payout_requests WHERE status='paid'"),
    covered: await q("SELECT CASE WHEN action='pay all recorded' THEN substring(detail FROM '^payout ([0-9]+):') ELSE target END AS id,substring(detail FROM 'lines (.*)$') AS lines FROM admin_audit WHERE action IN ('pay all recorded','payout request marked paid','payout lines confirmed') AND detail LIKE CASE action WHEN 'payout lines confirmed' THEN 'evidence %: lines %' ELSE '%lines %' END"),
    content: await q('SELECT id::text,status AS cstatus,amount,reversed_amount,settled_at,paid_at,payout_request_id::text AS payout FROM content_earnings'),
    // Sign-ups name the creator of a sale, a click never does (R-41). old: clicks older code wrote an email on, which it did credit sales from.
    touches: await q(`SELECT creator_id::text,email_hmac,ts,true AS old FROM counted_clicks WHERE email_hmac IS NOT NULL
      UNION ALL SELECT creator_id::text,email_hmac,attributed_at,false FROM registrations WHERE creator_id IS NOT NULL AND attributed_at IS NOT NULL ORDER BY ts DESC`) // a JS date drops the microseconds, so the order is fixed here and the sort below keeps it
  };
}

// Commission rows against the rules: amount is the rate on the net, reversal follows refunds and disputes, status follows the reversal,
// and the creator is the last credited touch inside the window before the sale.
function checkCommissions(raw, out) {
  const own = new Map(raw.creators.map(c => [c.id, c.email_hmac])), linesOf = Map.groupBy(raw.sales, x => x.id), touchesOf = Map.groupBy(raw.touches, t => t.email_hmac);
  let checked = 0;
  for (const s of raw.sales) {
    if (s.cstatus === 'clawback_owed' || s.fee_pending || s.pstatus !== 'seat' && s.cstatus !== 'paid') continue;
    checked++;
    const voided = s.review_status === 'voided'; // the owner took all of it back, refund or not
    const amount = commission(Number(s.net), s.rate_bp), back = voided ? amount : refundReversal(amount, Number(s.gross), Number(taken(s)));
    if (Number(s.amount) !== amount) out.push({ where: `payment ${s.id}`, field: 'commission.amount', raw: amount, app: Number(s.amount) });
    // A paid line is never rewritten: what came back later is in the lines beside it, and together they must equal the refunds and disputes.
    if (s.cstatus === 'paid') {
      const beside = linesOf.get(s.id).filter(x => x.cstatus === 'clawback_owed'), sum = beside.reduce((n, x) => n + Number(x.amount), 0);
      if (Number(s.reversed_amount) - sum !== back) out.push({ where: `payment ${s.id}`, field: 'commission.owed', raw: Number(s.reversed_amount) - back, app: sum });
      if (beside.some(x => x.creator_id !== s.creator_id)) out.push({ where: `payment ${s.id}`, field: 'commission.creator', raw: s.creator_id, app: 'another creator on a line beside it' });
      continue;
    }
    if (Number(s.reversed_amount) !== back) out.push({ where: `payment ${s.id}`, field: 'commission.reversed', raw: back, app: Number(s.reversed_amount) });
    const full = voided || Number(s.gross) > 0 && taken(s) === big(s.gross);
    if ((s.cstatus === 'reversed') !== full) out.push({ where: `payment ${s.id}`, field: 'commission.status', raw: full ? 'reversed' : 'pending', app: s.cstatus });
  }
  let attributed = 0, laterSignUp = 0, creditedFromOldClick = 0;
  for (const s of raw.sales) {
    if (s.cstatus === 'clawback_owed' || s.credited || !s.email_hmac) continue;
    attributed++;
    const at = +new Date(s.ts), mine = (touchesOf.get(s.email_hmac) || []).filter(t => +new Date(t.ts) <= at && +new Date(t.ts) >= at - WINDOW && own.get(t.creator_id) !== s.email_hmac)
      .sort((a, b) => +new Date(b.ts) - +new Date(a.ts)), found = mine.find(t => !t.old);
    if (found?.creator_id === s.creator_id) continue;
    // Two ways a right credit differs from today's newest sign-up. Both are counted in the notes, never dropped, and anything else is a mismatch:
    // - a sign-up saved after the sale was judged is now the newest. The sale keeps its creator, held or answered by the owner, and that creator has a sign-up in the window too.
    // - older code credited the newest of sign-ups and clicks with an email on them. Only that very creator passes, and only where such a click is the reason.
    if (s.flags?.includes('unclear_order') && mine.some(t => !t.old && t.creator_id === s.creator_id)) laterSignUp++;
    else if (mine[0]?.old && mine[0].creator_id === s.creator_id) creditedFromOldClick++;
    else out.push({ where: `payment ${s.id}`, field: 'commission.creator', raw: found?.creator_id ?? 'none', app: s.creator_id });
  }
  return { checked, attributed, laterSignUp, creditedFromOldClick };
}

// A paid payout is what was sent. It must equal its own settled lines, and a line that was paid never waits to be paid again.
function checkPayouts(raw, out) {
  const all = [...raw.sales.map(s => ({ ...s, key: 'c' + s.line, where: `payment ${s.id}` })), ...raw.content.map(e => ({ ...e, key: 'e' + e.id, where: `content earning ${e.id}` }))], sum = new Map(), now = {};
  for (const l of all) {
    if (l.cstatus === 'pending' && l.paid_at) out.push({ where: l.where, field: 'commission.status', raw: 'paid', app: 'pending' });
    if (l.payout && (l.cstatus === 'paid' || l.settled_at)) { sum.set(l.payout, (sum.get(l.payout) || 0) + Number(l.amount) - Number(l.reversed_amount)); (now[l.payout] ||= []).push(l.key); }
  }
  for (const q of raw.payouts) if (Number(q.amount_cents) !== (sum.get(q.id) || 0)) out.push({ where: `payout ${q.id}`, field: 'payout.lines', raw: sum.get(q.id) || 0, app: Number(q.amount_cents) });
  // The audit log names the lines, so one swapped for another of the same amount shows too.
  const sent = new Set(raw.payouts.map(q => q.id));
  for (const c of raw.covered) { if (!sent.has(c.id)) out.push({ where: `payout ${c.id}`, field: 'payout.record', raw: 'paid', app: 'none' }); const is = (now[c.id] || []).sort().join(' '); if (is !== c.lines) out.push({ where: `payout ${c.id}`, field: 'payout.covers', raw: c.lines, app: is || 'none' }); }
}

// Data-quality counts that do not change what is shown but would inflate it. Informational: they never fail the run.
async function notes(db) {
  const q = async sql => Number((await db.query(sql)).rows[0].n);
  const repeatClicks = await q(`SELECT count(*) AS n FROM counted_clicks a WHERE EXISTS (SELECT 1 FROM counted_clicks b WHERE b.cookie_id=a.cookie_id AND b.creator_id=a.creator_id AND b.utm=a.utm
    AND b.id<a.id AND a.ts-b.ts < interval '${CLICK_DEDUPE_MS / 1000} seconds')`);
  const repeatSignups = await q(`SELECT count(*) AS n FROM registrations a WHERE a.cookie_id IS NOT NULL AND EXISTS (SELECT 1 FROM registrations b WHERE b.email_hmac=a.email_hmac AND b.cookie_id=a.cookie_id AND b.id<a.id AND a.ts-b.ts < interval '10 minutes')`);
  const selfSignups = await q('SELECT count(*) AS n FROM registrations r JOIN creators c ON c.id=r.creator_id WHERE c.email_hmac=r.email_hmac');
  const unattributedSales = await q("SELECT count(*) AS n FROM payments p WHERE p.status='seat' AND NOT EXISTS (SELECT 1 FROM commissions c WHERE c.payment_id=p.id)");
  const attendedNoRegistration = await q("SELECT count(*) AS n FROM workshop_registrants WHERE outcome='attended' AND registration_id IS NULL").catch(() => 0);
  const attendanceDisagrees = await q(`SELECT count(*) AS n FROM workshop_registrants g JOIN registrations r ON r.id=g.registration_id
    WHERE (g.outcome='attended' AND r.attended_at IS NULL) OR (g.outcome='no_show' AND r.attended_at IS NOT NULL)`).catch(() => 0);
  return { repeatClicks, repeatSignups, selfSignups, unattributedSales, attendedNoRegistration, attendanceDisagrees };
}

async function reconcile(pool, now = new Date()) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN READ ONLY');
    await db.query('SET LOCAL default_transaction_read_only = on');
    const raw = await load(db), out = [];
    const creatorIds = raw.creators.map(c => c.id), own = {}; // each creator's rows once, not a scan of everyone's for each creator and range
    for (const k of ['clicks', 'regs', 'sales']) own[k] = Map.groupBy(raw[k], x => x.creator_id);
    const rowsOf = id => Object.fromEntries(Object.entries(own).map(([k, m]) => [k, m.get(id) || []]));
    for (const r of RANGES) {
      const w = r === 'all' ? week(r) : metrics.window(Number(r), now);
      const shown = await groupedMetrics(db, null, w.since, w.until);
      for (const id of creatorIds) {
        const want = expected(rowsOf(id), id, w), got = shown[id] || emptyMetrics();
        diff(want, got, `creator ${id} range ${r} groupedMetrics`, out);
        diff(want, (await portal.report(db, id, new URLSearchParams({ range: r }))).current, `creator ${id} range ${r} portal`, out);
      }
    }
    // The report's link and platform tables must add back up to its own headline (links, platforms and totals share one window).
    for (const id of creatorIds) {
      const rep = await portal.report(db, id, new URLSearchParams({ range: '30' }));
      for (const k of ['clicks', 'registrations', 'attended', 'partners'])
        for (const [name, list] of [['links', rep.links], ['platforms', rep.platforms]]) {
          const sum = list.reduce((n, x) => n + x[k], 0);
          if (sum !== rep.current[k]) out.push({ where: `creator ${id} range 30 ${name}`, field: k, raw: rep.current[k], app: sum });
        }
    }
    const commissions = checkCommissions(raw, out);
    checkPayouts(raw, out);
    const named = new Set(raw.covered.map(c => c.id));
    const extra = { ...await notes(db), laterSignUp: commissions.laterSignUp, creditedFromOldClick: commissions.creditedFromOldClick, payoutsUnverified: raw.payouts.filter(q => !named.has(q.id)).length }, unverified = raw.payouts.filter(q => !named.has(q.id)).map(q => q.id);
    const noPayout = [...raw.sales.map(l => ['payment', l]), ...raw.content.map(l => ['content earning', l])].filter(([, l]) => l.cstatus === 'paid' && !l.payout).map(([k, l]) => `${k} ${l.id}`);
    extra.paidWithoutPayout = noPayout.length;
    await db.query('ROLLBACK');
    return { creators: creatorIds.length, ranges: RANGES, commissionsChecked: commissions.checked, attributionsChecked: commissions.attributed, mismatches: out, notes: extra, unverified, noPayout };
  } finally { db.release(); }
}

async function main() {
  const detail = process.argv.includes('--detail');
  const pool = new Pool(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL, options: '-c default_transaction_read_only=on' } : { options: '-c default_transaction_read_only=on' });
  try {
    const r = await reconcile(pool);
    console.log(`creators ${r.creators}, ranges ${r.ranges.join('/')}, commissions checked ${r.commissionsChecked}, attributions checked ${r.attributionsChecked}`);
    console.log(`notes (informational): ${Object.entries(r.notes).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    console.log(`mismatches: ${r.mismatches.length}`);
    if (r.unverified.length) console.log(`NOT PROTECTED: ${r.unverified.length} paid payout(s) with no line list on record. A swapped line of the same amount would not be noticed. See runbook wrong-payout.md.${detail ? ` Payouts ${r.unverified.join(', ')}` : ''}`);
    if (r.noPayout.length) console.log(`NOT PROTECTED: ${r.noPayout.length} line(s) marked paid with no payout on record. If that mark were lost, nothing would show they were paid.${detail ? ` ${r.noPayout.join(', ')}` : ''}`);
    if (detail) for (const m of r.mismatches.slice(0, 200)) console.log(`  ${m.where} ${m.field} raw=${m.raw} app=${m.app}`);
    process.exitCode = r.mismatches.length ? 1 : 0;
  } catch (e) { console.error('reconcile failed:', e.code || e.name); process.exitCode = 2; }
  finally { await pool.end(); }
}
if (require.main === module) main();
module.exports = { reconcile, expected, checkCommissions, checkPayouts };
