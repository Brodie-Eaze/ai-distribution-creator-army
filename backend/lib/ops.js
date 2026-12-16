// Operations: the /healthz answer and the alerts that watch the platform itself (failed jobs, failed webhooks, money that
// does not add up). Alerts go through the existing owner alert queue (platform.alerts.owner): 'page' also emails the owner
// when owner_notify_email is set. Texts carry counts and ids only, never a name, email or amount owed to a person.
const { transaction } = require('./db');
const { first, rows } = require('./store');
const platform = require('./platform');

const TICK_STALE_MS = 5 * 60000, OVERDUE_JOB_MINUTES = 15, PASS_EVERY_MS = 10 * 60000;

// db: one small query on jobs answers. scheduler: the engine tick finished inside 5 minutes (or the process is younger).
// Reported, not failing: queued jobs more than 15 minutes late and jobs failed in the last 24 hours.
// Cached per process for 10 s, so a flood of unauthenticated /healthz hits costs one query per 10 s, not one each.
const healthCache = new WeakMap();
async function health(system, now = Date.now()) {
  const c = healthCache.get(system);
  if (c && now - c.at < 10000 && now >= c.at) return c.value;
  // The pending promise is cached, so requests arriving during the query share it instead of each running their own.
  const value = healthNow(system, now);
  healthCache.set(system, { at: now, value });
  value.catch(() => healthCache.delete(system));
  return value;
}
async function healthNow(system, now) {
  const out = { ok: false, db: { ok: false }, scheduler: { ok: false }, jobs: null };
  const since = system.lastTickAt || system.startedAt || now;
  out.scheduler = { ok: now - since < TICK_STALE_MS, last_tick_age_s: system.lastTickAt ? Math.round((now - system.lastTickAt) / 1000) : null };
  if (system.ready && system.pool) {
    const t0 = Date.now();
    try {
      // The pool's query_timeout (5 s by default) bounds this.
      out.jobs = await first(system.pool, `SELECT count(*) FILTER (WHERE status='queued' AND run_at < now() - $1 * interval '1 minute')::int AS overdue,
        count(*) FILTER (WHERE status='failed' AND updated_at > now() - interval '24 hours')::int AS failed_24h FROM jobs`, [OVERDUE_JOB_MINUTES]);
      out.db = { ok: true, ms: Date.now() - t0 };
    } catch { out.db = { ok: false, ms: Date.now() - t0 }; }
  }
  out.ok = out.db.ok && out.scheduler.ok;
  return out;
}

// One pass at most every 10 minutes per process. Job and webhook alerts are keyed on the newest failure's id, so a new alert
// always means a new failure. The money alerts are keyed on the newest bad row (over net) or the day (fee pending).
const lastPass = new WeakMap();
async function alertsPass(system, now = new Date()) {
  if (+now - (lastPass.get(system) || 0) < PASS_EVERY_MS) return [];
  lastPass.set(system, +now);
  const db = system.pool, day = now.toISOString().slice(0, 10), raised = [];
  const alert = async a => { if (await transaction(db, t => platform.alerts.owner(t, system, a))) raised.push(a.key); };
  for (const j of await rows(db, `SELECT kind,count(*)::int AS n,max(id)::text AS last FROM jobs WHERE status='failed' AND updated_at > $1::timestamptz - interval '1 hour' GROUP BY kind ORDER BY kind`, [now]))
    await alert({ key: `ops-job-failed:${j.kind}:${j.last}`, text: `${j.n} background ${j.kind} job${j.n === 1 ? '' : 's'} failed in the last hour and will not retry. Open the change log for the error, fix the cause, then re-run from the session or workflow.` });
  const hooks = await first(db, `SELECT count(*)::int AS n,max(id)::text AS last FROM webhook_deliveries WHERE status='failed' AND created_at > $1::timestamptz - interval '2 days'`, [now]);
  if (hooks.n) await alert({ key: `ops-webhook-failed:${hooks.last}`, text: `${hooks.n} outgoing webhook deliver${hooks.n === 1 ? 'y' : 'ies'} failed after every retry in the last 2 days. Check Settings, Workflows, webhook endpoints.` });
  // Only lines that can still be paid: a paid or reversed line cannot be stopped, so it must not page every day.
  const over = await first(db, `SELECT count(*)::int AS n,max(c.id)::text AS last FROM commissions c JOIN payments p ON p.id=c.payment_id
    WHERE c.status='pending' AND c.paid_at IS NULL AND c.amount > p.net`);
  if (over.n) await alert({ key: `ops-money-over-net:${over.last}`, severity: 'page', subject: 'Needs you now: a commission is larger than its sale', text: `${over.n} commission${over.n === 1 ? ' is' : 's are'} larger than the sale it came from. Do not pay them. Run scripts/db-check-railway.sh and see docs/engineering/runbooks/wrong-payout.md.` });
  const fees = await first(db, `SELECT count(*)::int AS n FROM payments WHERE fee_pending AND ts < $1::timestamptz - interval '1 day'`, [now]);
  if (fees.n) await alert({ key: `ops-money-fee-pending:${day}`, text: `${fees.n} sale${fees.n === 1 ? '' : 's'} older than a day still wait for the Stripe fee, so their commission is an estimate. Check the Stripe key and the fee reconciliation log line.` });
  const late = await first(db, `SELECT count(DISTINCT q.email_hmac)::int AS n FROM sale_checks q WHERE q.created_at < $1::timestamptz - interval '1 hour' AND EXISTS (SELECT 1 FROM payments p WHERE p.email_hmac=q.email_hmac)`, [now]);
  if (late.n) await alert({ key: `ops-money-sale-recheck:${day}`, text: `${late.n} buyer${late.n === 1 ? '' : 's'} with new click records have waited over an hour for their sales to be looked at again. Until that runs, check Review sales by hand before paying. Look for the sale order recheck log line.` });
  return raised;
}

// A request with no Stripe signature header (a scanner) is not Stripe failing; only a signed request, or a missing secret, alerts.
const signatureAlert = (secret, header) => !secret || /(?:^|,)\s*t=/.test(String(header || ''));

// Stripe webhook problems, raised from the request path. One alert per kind per hour; the in-process flag stops a flood of
// bad requests from writing to the database more than once an hour.
const said = new Map();
async function stripeProblem(system, kind, now = new Date()) {
  const hour = now.toISOString().slice(0, 13), key = `ops-stripe-${kind}:${hour}`;
  if (said.get(kind) === hour || !system.ready || !system.privacy) return false;
  said.set(kind, hour);
  const text = kind === 'signature'
    ? 'A Stripe webhook arrived with a signature that does not match STRIPE_WEBHOOK_SECRET, or that variable is not set. Sales from Stripe are not being recorded until it matches. See docs/engineering/runbooks/stripe-webhooks-stopped.md.'
    : 'A Stripe webhook failed while it was being recorded. Stripe retries for up to 3 days. Check the app log for the error, then see docs/engineering/runbooks/stripe-webhooks-stopped.md.';
  return transaction(system.pool, t => platform.alerts.owner(t, system, { key, text })).catch(() => false);
}

module.exports = { health, alertsPass, stripeProblem, signatureAlert, TICK_STALE_MS };
