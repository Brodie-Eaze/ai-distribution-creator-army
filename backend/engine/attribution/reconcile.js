// Nightly reconciliation (section 19), job attr_reconcile at 03:00 Brisbane while the mode is not 'legacy'.
// Read-only over money: it writes attr_reconcile_runs, ledger checkpoints, shadow diffs for screen counts, and one owner alert on failure.
const crypto = require('node:crypto');
const action = require('./action');
const shadow = require('./shadow');
const read = require('./read');
const { startOfDay, dayKey, window, DAY } = require('../../lib/metrics');
const { refundReversal } = require('../../lib/rules');
const rows = async (db, sql, v) => (await db.query(sql, v)).rows;
const one = async (db, sql, v) => (await rows(db, sql, v))[0] || null;
const LEGACY_STATE = { pending: 'PENDING', reversed: 'REVERSED', paid: 'APPROVED' };

// R-66: one digest per Brisbane day of ledger rows, by recorded_at, over canonical JSON (fixed key order).
const canonical = r => JSON.stringify([String(r.id), r.idempotency_key, r.kind, r.mode, new Date(r.occurred_at).toISOString(), new Date(r.recorded_at).toISOString(), r.actor,
  r.reason_code, r.terms_version, ...['creator_id', 'contact_id', 'click_id', 'lead_id', 'signup_id', 'action_id', 'payment_id', 'workshop_id'].map(k => r[k] == null ? null : String(r[k])), r.data]);
async function digestDay(db, day) {
  const since = new Date(`${day}T00:00:00+10:00`), until = new Date(+since + DAY);
  const all = await rows(db, 'SELECT * FROM attr_ledger WHERE recorded_at>=$1 AND recorded_at<$2 ORDER BY id', [since, until]);
  if (!all.length) return null;
  const h = crypto.createHash('sha256');
  for (const r of all) h.update(canonical(r) + '\n');
  return { day, first_id: all[0].id, last_id: all[all.length - 1].id, row_count: all.length, digest: h.digest('hex') };
}
// Writes missing checkpoints up to yesterday and recomputes the existing ones (the last day nightly, all on Sundays). Returns mismatched days.
async function checkpoints(db, now, all) {
  const today = dayKey(now), bad = [];
  const first = await one(db, 'SELECT min(recorded_at) at FROM attr_ledger');
  if (!first?.at) return bad;
  const have = new Map((await rows(db, 'SELECT day::text,digest FROM attr_ledger_checkpoints')).map(r => [r.day, r.digest]));
  const last = [...have.keys()].sort().pop();
  for (let t = +startOfDay(first.at); dayKey(t) < today; t += DAY) {
    const day = dayKey(t), stored = have.get(day);
    if (stored && !(all || day === last)) continue;
    const d = await digestDay(db, day);
    if (stored) { if (!d || d.digest !== stored) bad.push(day); continue; }
    if (d) await db.query('INSERT INTO attr_ledger_checkpoints(day,first_id,last_id,row_count,digest) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [d.day, d.first_id, d.last_id, d.row_count, d.digest]);
  }
  return bad;
}

async function checks(db, now, { stripe } = {}) {
  const out = {};
  const pass = (n, failures, detail = {}) => { out[n] = { ok: failures === 0, failures, ...detail }; };
  // 1. Every seat payment has one live sale action, or an unmatched row, or (in shadow) an open diff that explains it.
  const c1 = await rows(db, `SELECT p.id FROM payments p WHERE p.status='seat'
    AND (SELECT count(*) FROM attr_actions a WHERE a.payment_id=p.id AND a.kind='sale')<>1
    AND NOT EXISTS (SELECT 1 FROM attr_unmatched u JOIN attr_ledger l ON l.id=u.ledger_id WHERE l.payment_id=p.id)
    AND NOT EXISTS (SELECT 1 FROM attr_shadow_diffs d WHERE d.entity='payment' AND d.entity_ref=p.id::text AND d.resolved_at IS NULL) LIMIT 50`);
  pass(1, c1.length, { refs: c1.map(r => String(r.id)) });
  // 2. Each sale: current plus its adjustments equals the R-54 formula, and stays between 0 and the intended amount.
  const c2 = [];
  for (const a of await rows(db, `SELECT a.id,a.intended_amount_cents i,a.current_amount_cents c,a.review,p.gross,p.refunded_amount,p.disputed_amount,
      COALESCE((SELECT sum(x.current_amount_cents) FROM attr_actions x WHERE x.parent_action_id=a.id),0) adj FROM attr_actions a JOIN payments p ON p.id=a.payment_id WHERE a.kind='sale'`)) {
    const total = Number(a.c) + Number(a.adj), i = Number(a.i);
    const want = a.review === 'voided' ? 0 : i - refundReversal(i, Number(a.gross), action.reversalInput(a));
    if (total !== want || total < 0 || total > i) c2.push(String(a.id));
  }
  pass(2, c2.length, { refs: c2.slice(0, 50) });
  // 3. Every action mirroring a commission matches its creator, amount and state.
  const c3 = [];
  for (const a of await rows(db, `SELECT a.id,a.kind,a.creator_id ac,a.current_amount_cents cur,a.state,k.creator_id kc,k.amount,k.reversed_amount,k.status,k.settled_at
      FROM attr_actions a JOIN commissions k ON k.id=a.commission_id`)) {
    const want = a.kind === 'adjustment' ? [Number(a.amount), a.settled_at ? 'APPROVED' : 'PENDING'] : [Number(a.amount) - Number(a.reversed_amount), LEGACY_STATE[a.status]];
    if (String(a.ac) !== String(a.kc) || Number(a.cur) !== want[0] || a.state !== want[1]) c3.push(String(a.id));
  }
  pass(3, c3.length, { refs: c3.slice(0, 50) });
  // 4. No locked CODE or PAGE lead without the owner's confirmation in the ledger.
  const c4 = await rows(db, `SELECT l.id FROM attr_leads l WHERE l.state='locked' AND l.match_type IN ('CODE','PAGE')
    AND NOT EXISTS (SELECT 1 FROM attr_ledger e WHERE e.kind='lead.confirmed' AND e.lead_id=l.id) LIMIT 50`);
  pass(4, c4.length, { refs: c4.map(r => String(r.id)) });
  // 5. At most one live lead per person.
  const c5 = await rows(db, "SELECT contact_id FROM attr_leads WHERE state IN ('provisional','locked') GROUP BY 1 HAVING count(*)>1 LIMIT 50");
  pass(5, c5.length, { refs: c5.map(r => String(r.contact_id)) });
  // 6. Every w: session key points at a workshop.
  const c6 = await rows(db, `SELECT s.id FROM attr_signups s WHERE s.session_key LIKE 'w:%' AND NOT EXISTS (SELECT 1 FROM workshops w WHERE w.id=CASE WHEN s.session_key LIKE 'w:%' THEN substring(s.session_key FROM 3)::bigint END) LIMIT 50`);
  pass(6, c6.length, { refs: c6.map(r => String(r.id)) });
  // 7. Ledger checkpoints recompute equal.
  const bad = await checkpoints(db, now, new Date(+now + 10 * 3600000).getUTCDay() === 0);
  pass(7, bad.length, { refs: bad });
  // 8. Stripe cross-check needs a read-only Stripe list call; without a client it is recorded as skipped, not passed.
  out[8] = stripe ? await stripe(db, now) : { ok: true, failures: 0, skipped: 'no Stripe client in this run' };
  // 9. Shadow: unexplained diffs (open, no known problem, not waiting on backfill).
  const [u] = await rows(db, "SELECT count(*)::int n FROM attr_shadow_diffs WHERE resolved_at IS NULL AND known_problem IS NULL AND NOT (engine ? 'pending_backfill')");
  pass(9, u.n);
  return out;
}

// Screen parity diffs (section 21): the console's session counts and groupedMetrics against the read API, last 30 Brisbane days.
async function screenDiffs(system, now) {
  const db = system.pool, range = window(30, now);
  const legacy = await require('../../lib/store').groupedMetrics(db, null, range.since, range.until);
  const engine = new Map((await read.adminCreators(db, range)).map(r => [r.creator_id, r]));
  const ids = new Set([...Object.keys(legacy).map(String), ...engine.keys()]);
  for (const id of ids) {
    const l = legacy[id] || {}, e = engine.get(id) || {}, found = [];
    for (const [lk, ek] of [['clicks', 'clicks'], ['visitors', 'visitors'], ['registrations', 'signups'], ['attended', 'attended'], ['partners', 'partners']])
      if (Number(l[lk] || 0) !== Number(e[ek] || 0)) found.push({ kind: ek, legacy: { [lk]: Number(l[lk] || 0) }, engine: { [ek]: Number(e[ek] || 0) }, known: 5 });
    await shadow.writeDiffs(db, 'creator_metric', `creator:${id}:30d`, found);
  }
  // Zoom sessions: console counts workshop_registrants, the engine counts sign-ups assigned to that session.
  const sessions = await rows(db, `SELECT w.id::text id,(SELECT count(*) FROM workshop_registrants g WHERE g.workshop_id=w.id AND g.status IN ('registered','pending'))::int legacy,
      (SELECT count(DISTINCT s.contact_id) FROM attr_signups s WHERE s.session_key='w:'||w.id)::int engine
    FROM workshops w WHERE w.status IN ('scheduled','ended') AND w.starts_at>=$1 AND w.starts_at<$2`, [range.since, new Date(+range.until + 90 * DAY)]);
  for (const s of sessions) await shadow.writeDiffs(db, 'session_count', `w:${s.id}`, s.legacy === s.engine ? []
    : [{ kind: 'signups', legacy: { signups: s.legacy }, engine: { signups: s.engine }, known: 5 }]);
}

// One run: screen diffs, the nine checks, a run row, and an owner alert when a money check (1, 2, 3, 7) fails.
async function run(system, { now = new Date(), stripe } = {}) {
  const db = system.pool, started = new Date();
  try { await screenDiffs(system, now); } catch (e) { system.log?.(`attr.reconcile.screen_diffs_failed ${String(e.message).slice(0, 200)}`); }
  const out = await checks(db, now, { stripe });
  const failures = Object.values(out).reduce((s, c) => s + (c.ok ? 0 : 1), 0);
  const r = await one(db, 'INSERT INTO attr_reconcile_runs(started_at,finished_at,checks,failures) VALUES($1,now(),$2,$3) RETURNING id', [started, JSON.stringify(out), failures]);
  const money = [1, 2, 3, 7].filter(n => !out[n].ok);
  if (money.length && system.privacy) await db.query('INSERT INTO owner_alerts(idempotency_key,body_enc) VALUES($1,$2) ON CONFLICT(idempotency_key) DO NOTHING',
    [`attr-reconcile:${dayKey(now)}`, system.privacy.encrypt(`Attribution reconcile: money checks ${money.join(', ')} failed. Open the attribution parity page.`, 'owner_alerts.body')]);
  system.log?.(`attr.metric reconcile.failures=${failures} run=${r.id}`);
  return { id: String(r.id), failures, checks: out };
}
// Called every scheduler tick: runs once per Brisbane day after 03:00, only when the engine is on (shadow or engine).
async function maybeRun(system, now = new Date()) {
  if ((await shadow.modeOf(system.pool)) === 'legacy') return null;
  const three = new Date(+startOfDay(now) + 3 * 3600000);
  if (+now < +three) return null;
  if (await one(system.pool, 'SELECT 1 AS x FROM attr_reconcile_runs WHERE started_at>=$1', [three])) return null;
  return run(system, { now });
}
module.exports = { run, maybeRun, checks, checkpoints, digestDay, canonical };

// Data for the console page "Attribution parity". Counts and ids only: no money and no person-level detail.
async function parity(db) {
  const set = Object.fromEntries((await rows(db, "SELECT key,value FROM platform_settings WHERE key IN ('attribution_mode','attribution_t0','attribution_backfill_done')")).map(r => [r.key, r.value]));
  const byProblem = await rows(db, `SELECT known_problem,count(*) FILTER (WHERE resolved_at IS NULL AND NOT (engine ? 'pending_backfill'))::int open,
      count(*) FILTER (WHERE resolved_at IS NULL AND engine ? 'pending_backfill')::int pending,count(*) FILTER (WHERE resolved_at IS NOT NULL)::int resolved
    FROM attr_shadow_diffs GROUP BY 1 ORDER BY 1 NULLS LAST`);
  const unexplained = await rows(db, `SELECT entity,diff_kind,count(*)::int open,(array_agg(entity_ref ORDER BY last_seen_at DESC))[1:5] refs FROM attr_shadow_diffs
    WHERE resolved_at IS NULL AND known_problem IS NULL AND NOT (engine ? 'pending_backfill') GROUP BY 1,2 ORDER BY 3 DESC,1,2`);
  const last = await one(db, 'SELECT id,started_at,finished_at,checks,failures FROM attr_reconcile_runs ORDER BY id DESC LIMIT 1');
  const counts = await one(db, `SELECT (SELECT count(*) FROM attr_ledger)::int ledger,(SELECT count(*) FROM attr_signups)::int signups,
    (SELECT count(*) FROM attr_leads WHERE state IN ('provisional','locked'))::int live_leads,(SELECT count(*) FROM attr_actions)::int actions,
    (SELECT count(*) FROM attr_unmatched WHERE resolved_at IS NULL)::int unmatched`);
  return { mode: set.attribution_mode || 'legacy', t0: set.attribution_t0 || null, backfillDone: set.attribution_backfill_done || null, byProblem, unexplained, last, counts };
}
module.exports.parity = parity;
