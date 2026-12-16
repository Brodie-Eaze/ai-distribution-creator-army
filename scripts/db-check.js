#!/usr/bin/env node
// Read-only integrity check. Prints counts of violations only, never row contents.
// Usage: DATABASE_URL=... node scripts/db-check.js [--json] [--migrations database/migrations] [--skip check_name,...]
// Exit 0: no FAIL. Exit 1: at least one FAIL. WARN means "look at it", not "broken".
// It runs inside BEGIN READ ONLY, so it cannot change data even by mistake. Safe against the live database.
const fs = require('node:fs');
const path = require('node:path');

const HOLD_DAYS = 14; // keep equal to COMMISSION_HOLD_DAYS in backend/lib/rules.js
// [name, level, sql returning one number]. Level FAIL = an invariant the code promises; WARN = legacy data or policy change.
const CHECKS = [
  ['commission_without_payment', 'FAIL', 'SELECT count(*) FROM commissions c WHERE NOT EXISTS (SELECT 1 FROM payments p WHERE p.id=c.payment_id)'],
  ['commission_without_creator', 'FAIL', 'SELECT count(*) FROM commissions c WHERE NOT EXISTS (SELECT 1 FROM creators x WHERE x.id=c.creator_id)'],
  ['payment_with_two_base_commissions', 'FAIL', "SELECT count(*) FROM (SELECT payment_id FROM commissions WHERE status<>'clawback_owed' GROUP BY 1 HAVING count(*)>1) t"],
  ['payment_with_two_open_clawbacks', 'FAIL', "SELECT count(*) FROM (SELECT payment_id FROM commissions WHERE status='clawback_owed' AND settled_at IS NULL GROUP BY 1 HAVING count(*)>1) t"],
  ['duplicate_stripe_charge_ids', 'FAIL', 'SELECT count(*) FROM (SELECT stripe_charge_id FROM payments GROUP BY 1 HAVING count(*)>1) t'],
  ['duplicate_stripe_event_ids', 'FAIL', 'SELECT count(*) FROM (SELECT id FROM stripe_events GROUP BY 1 HAVING count(*)>1) t'],
  ['commission_exceeds_net', 'FAIL', "SELECT count(*) FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.status<>'clawback_owed' AND c.amount>p.net"],
  ['commission_creator_differs_from_credit', 'FAIL', 'SELECT count(*) FROM payment_credits k JOIN commissions c ON c.id=k.commission_id WHERE c.creator_id<>k.creator_id OR c.payment_id<>k.payment_id'],
  ['paid_commission_without_paid_at', 'FAIL', "SELECT count(*) FROM commissions WHERE status='paid' AND paid_at IS NULL"],
  ['paid_at_on_unpaid_commission', 'FAIL', "SELECT count(*) FROM commissions WHERE status<>'paid' AND paid_at IS NOT NULL"],
  ['settled_at_on_non_clawback', 'FAIL', "SELECT count(*) FROM commissions WHERE status<>'clawback_owed' AND settled_at IS NOT NULL"],
  ['paid_commission_without_paid_payout', 'FAIL', "SELECT count(*) FROM commissions c WHERE c.status='paid' AND c.payout_request_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM payout_requests r WHERE r.id=c.payout_request_id AND r.status='paid')"],
  ['cancelled_payout_still_linked', 'FAIL', "SELECT (SELECT count(*) FROM commissions c JOIN payout_requests r ON r.id=c.payout_request_id WHERE r.status='cancelled') + (SELECT count(*) FROM content_earnings c JOIN payout_requests r ON r.id=c.payout_request_id WHERE r.status='cancelled')"],
  // Payouts sum to their lines: sale commissions and content earnings, net of reversals, clawbacks counted negative.
  ['open_payout_not_equal_to_lines', 'FAIL', `SELECT count(*) FROM payout_requests r WHERE r.status='requested' AND r.amount_cents <>
    COALESCE((SELECT sum(amount-reversed_amount) FROM commissions WHERE payout_request_id=r.id),0) + COALESCE((SELECT sum(amount-reversed_amount) FROM content_earnings WHERE payout_request_id=r.id),0)`],
  // A paid line never changes: refunds and disputes go on lines beside it. A mismatch means a line was damaged, and payouts to that creator are refused (payouts.paidOnce).
  ['paid_payout_not_equal_to_lines', 'FAIL', `SELECT count(*) FROM payout_requests r WHERE r.status='paid' AND r.amount_cents <>
    COALESCE((SELECT sum(amount-reversed_amount) FROM commissions WHERE payout_request_id=r.id AND (status='paid' OR settled_at IS NOT NULL)),0) + COALESCE((SELECT sum(amount-reversed_amount) FROM content_earnings WHERE payout_request_id=r.id AND (status='paid' OR settled_at IS NOT NULL)),0)`],
  // The audit entry names the lines a payout covered: a swapped, missing or garbled one, or a payout record that is gone, differs from the rows.
  ['paid_payout_lines_differ_from_audit', 'FAIL', `SELECT count(*) FROM (SELECT CASE WHEN action='pay all recorded' THEN substring(detail FROM '^payout ([0-9]+):') ELSE target END AS id,substring(detail FROM 'lines (.*)$') AS said FROM admin_audit
    WHERE action IN ('pay all recorded','payout request marked paid','payout lines confirmed') AND detail LIKE CASE action WHEN 'payout lines confirmed' THEN 'evidence %: lines %' ELSE '%lines %' END) a
    LEFT JOIN (SELECT l.q,string_agg(l.k,' ' ORDER BY l.k COLLATE "C") AS have FROM (SELECT payout_request_id::text AS q,'c'||id AS k FROM commissions WHERE payout_request_id IS NOT NULL AND (status='paid' OR settled_at IS NOT NULL)
      UNION ALL SELECT payout_request_id::text,'e'||id FROM content_earnings WHERE payout_request_id IS NOT NULL AND (status='paid' OR settled_at IS NOT NULL)) l GROUP BY l.q) n ON n.q=a.id
    LEFT JOIN payout_requests r ON r.id::text=a.id WHERE (n.have=a.said AND r.status='paid') IS NOT TRUE`],
  // Paid with no payout on the line: only its own status says so. If that is lost nothing else shows it was paid.
  ['paid_line_without_payout', 'WARN', "SELECT (SELECT count(*) FROM commissions WHERE status='paid' AND payout_request_id IS NULL) + (SELECT count(*) FROM content_earnings WHERE status='paid' AND payout_request_id IS NULL)"],
  // Older records: no audit entry says which lines the payout covered, so only its total can be checked.
  ['paid_payout_lines_not_on_record', 'WARN', `SELECT count(*) FROM payout_requests r WHERE r.status='paid' AND NOT EXISTS (SELECT 1 FROM admin_audit a WHERE a.detail LIKE CASE a.action WHEN 'payout lines confirmed' THEN 'evidence %: lines %' ELSE '%lines %' END
    AND (a.action IN ('payout request marked paid','payout lines confirmed') AND a.target=r.id::text OR a.action='pay all recorded' AND a.detail LIKE 'payout '||r.id||':%'))`],
  ['paid_line_waiting_again', 'FAIL', "SELECT (SELECT count(*) FROM commissions WHERE status='pending' AND paid_at IS NOT NULL) + (SELECT count(*) FROM content_earnings WHERE status='pending' AND paid_at IS NOT NULL)"],
  ['commission_amount_off_formula', 'WARN', "SELECT count(*) FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.status<>'clawback_owed' AND NOT p.fee_pending AND c.amount <> round(p.net::numeric*c.rate_bp/10000)"],
  ['reversal_off_refund_ratio', 'WARN', "SELECT count(*) FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.status<>'clawback_owed' AND p.gross>0 AND c.reversed_amount < round(c.amount::numeric*p.refunded_amount/p.gross) - 1 AND c.status<>'paid'"],
  // Hold: commission is payable 14 days after the sale. The rule was set on 12 Dec 2026, so older paid rows are reported, not failed.
  ['paid_inside_hold_window', 'WARN', `SELECT count(*) FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.status='paid' AND c.paid_at < p.ts + interval '${HOLD_DAYS} days'`],
  ['commission_dated_before_sale', 'WARN', "SELECT count(*) FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.status<>'clawback_owed' AND c.ts < p.ts - interval '1 minute'"],
  ['payout_paid_without_reference', 'FAIL', "SELECT count(*) FROM payout_requests WHERE status='paid' AND (reference IS NULL OR paid_at IS NULL)"],
  ['two_open_payouts_for_one_creator', 'FAIL', "SELECT count(*) FROM (SELECT creator_id FROM payout_requests WHERE status='requested' GROUP BY 1 HAVING count(*)>1) t"],
  ['refund_exceeds_gross', 'FAIL', 'SELECT count(*) FROM payments WHERE refunded_amount>gross OR refunded_amount<0 OR gross<0 OR net<0 OR fee<0'],
  ['registration_in_review_with_creator', 'FAIL', 'SELECT count(*) FROM registrations WHERE needs_review AND creator_id IS NOT NULL'],
  ['registration_review_without_suggestion', 'FAIL', 'SELECT count(*) FROM registrations WHERE needs_review AND suggested_creator_id IS NULL'],
  ['attendance_before_registration', 'WARN', 'SELECT count(*) FROM registrations WHERE attended_at IS NOT NULL AND attended_at < ts'],
  ['attributed_registration_without_attributed_at', 'WARN', 'SELECT count(*) FROM registrations WHERE creator_id IS NOT NULL AND attributed_at IS NULL'],
  ['click_without_creator', 'FAIL', 'SELECT count(*) FROM clicks k WHERE NOT EXISTS (SELECT 1 FROM creators c WHERE c.id=k.creator_id)'],
  ['future_dated_events', 'WARN', "SELECT (SELECT count(*) FROM clicks WHERE ts > now()+interval '1 day') + (SELECT count(*) FROM registrations WHERE ts > now()+interval '1 day') + (SELECT count(*) FROM payments WHERE ts > now()+interval '1 day')"],
  ['duplicate_creator_email', 'FAIL', 'SELECT count(*) FROM (SELECT email_hmac FROM creators WHERE email_hmac IS NOT NULL GROUP BY 1 HAVING count(*)>1) t'],
  ['active_creator_with_deletion_request', 'FAIL', "SELECT count(*) FROM creators c WHERE c.status='active' AND EXISTS (SELECT 1 FROM deletion_requests d WHERE d.creator_id=c.id)"],
  ['approved_application_without_creator', 'FAIL', "SELECT count(*) FROM applications a WHERE a.status='approved' AND NOT EXISTS (SELECT 1 FROM creators c WHERE c.application_id=a.id)"],
  ['unvalidated_constraints', 'WARN', "SELECT count(*) FROM pg_constraint WHERE NOT convalidated AND connamespace='public'::regnamespace"],
  ['invalid_indexes', 'FAIL', "SELECT count(*) FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE NOT i.indisvalid AND c.relnamespace='public'::regnamespace"]
];

// Every foreign key, generically: child rows whose parent is missing. The constraint should make this impossible; this proves it.
async function orphans(db) {
  const fks = (await db.query(`SELECT conrelid::regclass::text AS child, confrelid::regclass::text AS parent,
    (SELECT array_agg(quote_ident(attname) ORDER BY k.ord) FROM unnest(conkey) WITH ORDINALITY k(n,ord) JOIN pg_attribute a ON a.attrelid=conrelid AND a.attnum=k.n) AS cc,
    (SELECT array_agg(quote_ident(attname) ORDER BY k.ord) FROM unnest(confkey) WITH ORDINALITY k(n,ord) JOIN pg_attribute a ON a.attrelid=confrelid AND a.attnum=k.n) AS pc
    FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace`)).rows;
  let bad = 0, broken = [];
  for (const f of fks) {
    const n = Number((await db.query(`SELECT count(*) FROM ${f.child} c WHERE ${f.cc.map(x => `c.${x} IS NOT NULL`).join(' AND ')}
      AND NOT EXISTS (SELECT 1 FROM ${f.parent} p WHERE ${f.cc.map((x, i) => `p.${f.pc[i]}=c.${x}`).join(' AND ')})`)).rows[0].count);
    if (n) { bad += n; broken.push(f.child); }
  }
  return { count: bad, note: `${fks.length} foreign keys checked${broken.length ? '; tables: ' + [...new Set(broken)].join(',') : ''}` };
}
// Ciphertext columns must hold the v2: envelope. A plaintext value here means PII is stored unprotected.
async function encryption(db) {
  const cols = (await db.query(`SELECT table_name t, column_name c FROM information_schema.columns WHERE table_schema='public' AND data_type='text'
    AND table_name NOT LIKE 'pg_%' AND (column_name LIKE '%\\_enc' ESCAPE '\\' OR (table_name,column_name) IN (('creators','display_name'),('applications','decline_reason')))`)).rows;
  let bad = 0, broken = [];
  for (const { t, c } of cols) {
    const n = Number((await db.query(`SELECT count(*) FROM "${t}" WHERE "${c}" IS NOT NULL AND "${c}" NOT LIKE 'v2:%'`)).rows[0].count);
    if (n) { bad += n; broken.push(`${t}.${c}`); }
  }
  return { count: bad, note: `${cols.length} encrypted columns checked${broken.length ? '; not v2: ' + broken.join(',') : ''}` };
}
// After a restore a sequence behind its table makes the next INSERT collide. Compare each serial column's max with its sequence.
async function sequences(db) {
  const cols = (await db.query(`SELECT c.table_name t, c.column_name col, pg_get_serial_sequence(format('%I.%I',c.table_schema,c.table_name), c.column_name) s
    FROM information_schema.columns c WHERE c.table_schema='public' AND c.column_default LIKE 'nextval(%'`)).rows;
  let bad = 0;
  for (const { t, col, s } of cols) {
    if (!s) continue;
    const r = (await db.query(`SELECT (SELECT max("${col}") FROM "${t}") AS m, (SELECT CASE WHEN is_called THEN last_value ELSE last_value-1 END FROM ${s}) AS l`)).rows[0];
    if (r.m !== null && BigInt(r.m) > BigInt(r.l)) bad++;
  }
  return { count: bad, note: `${cols.length} sequences checked` };
}
async function migrations(db, dir) {
  const applied = new Set((await db.query('SELECT name FROM schema_migrations')).rows.map(r => r.name));
  if (!fs.existsSync(dir)) return { count: 0, note: `skipped, ${dir} not found; ${applied.size} applied` };
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql'));
  const missing = files.filter(f => !applied.has(f)), unknown = [...applied].filter(n => n.endsWith('.sql') && !files.includes(n));
  return { count: missing.length + unknown.length, note: `${files.length} files, ${applied.size} applied${missing.length ? '; not applied: ' + missing.join(',') : ''}${unknown.length ? '; unknown in db: ' + unknown.join(',') : ''}` };
}

async function run(pool, { dir = path.join(__dirname, '../database/migrations'), skip = [] } = {}) {
  const db = await pool.connect(), results = [];
  try {
    await db.query('BEGIN READ ONLY');
    await db.query("SET LOCAL statement_timeout='60s'");
    const tables = new Set((await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")).rows.map(r => r.tablename));
    for (const [name, level, sql] of CHECKS) {
      const needed = [...sql.matchAll(/(?:FROM|JOIN)\s+([a-z_]+)/g)].map(m => m[1]).filter(t => !t.startsWith('pg_') && t !== 'unnest');
      if (needed.some(t => !tables.has(t))) { results.push({ name, level, count: 0, status: 'SKIP', note: 'table missing' }); continue; }
      results.push({ name, level, count: Number((await db.query({ text: sql, rowMode: 'array' })).rows[0][0]) });
    }
    for (const [name, level, fn] of [['orphan_rows_all_foreign_keys', 'FAIL', orphans], ['plaintext_in_encrypted_columns', 'FAIL', encryption], ['sequence_behind_table', 'FAIL', sequences], ['migration_drift', 'FAIL', d => migrations(d, dir)]]) {
      const r = await fn(db); results.push({ name, level, ...r });
    }
    const counts = {};
    for (const t of tables) counts[t] = Number((await db.query(`SELECT count(*) FROM "${t}"`)).rows[0].count);
    for (const r of results) if (skip.includes(r.name)) r.status = 'SKIP';
    for (const r of results) r.status ||= r.count === 0 ? 'PASS' : r.level;
    return { results, tableCounts: counts };
  } finally { await db.query('ROLLBACK').catch(() => {}); db.release(); }
}

module.exports = { run, CHECKS };
if (require.main === module) {
  const { Pool } = require('pg');
  const args = process.argv.slice(2), json = args.includes('--json'), dirIndex = args.indexOf('--migrations');
  if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is not set'); process.exit(2); }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 10000, application_name: 'db-check' });
  run(pool, { ...(dirIndex > -1 && { dir: args[dirIndex + 1] }), skip: (args[args.indexOf('--skip') + 1] || '').split(',') }).then(({ results, tableCounts }) => {
    if (json) console.log(JSON.stringify({ results, tableCounts }, null, 1));
    else {
      for (const r of results) console.log(`${r.status.padEnd(4)} ${r.name} ${r.count}${r.note ? '  (' + r.note + ')' : ''}`);
      console.log(`tables ${Object.keys(tableCounts).length}, rows ${Object.values(tableCounts).reduce((a, b) => a + b, 0)}`);
      console.log(`summary: ${results.filter(r => r.status === 'FAIL').length} FAIL, ${results.filter(r => r.status === 'WARN').length} WARN, ${results.filter(r => r.status === 'PASS').length} PASS`);
    }
    return pool.end().then(() => process.exit(results.some(r => r.status === 'FAIL') ? 1 : 0));
  }).catch(e => { console.error('db-check failed:', e.code || e.name, process.env.DEBUG ? e.message : ''); pool.end().finally(() => process.exit(2)); });
}
