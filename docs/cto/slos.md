# Service level objectives

Each promise names where it is measured. The SQL ones run with `scripts/slo-report.sql` (read-only transaction):

```
railway ssh -s Postgres-GMSw -- 'psql -X -q -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -' < scripts/slo-report.sql
```

The report was run against the demo database on 14 Dec 2026 to prove the queries work. Demo holds sample data, so its numbers mean nothing; no live baseline exists yet.

| # | Promise | Target | Measured by | Status |
| --- | --- | --- | --- | --- |
| 1 | The app answers | `/healthz` returns 200 in at least 99.5% of one-minute checks per calendar month (about 3.6 hours of failures allowed) | an outside uptime monitor on `/healthz` | not measured: needs the monitor in [monitoring.md](monitoring.md), owner item 2 |
| 2 | A Stripe sale is recorded quickly | 95% of sales have `payments.recorded_at - payments.ts` under 60 s over 30 days (charge time at Stripe to row written here) | `slo-report.sql`, `sale_recording_latency_s_p95_last_30d` | not measurable on live: live records no Stripe sales until Stripe is wired |
| 3 | Commission is correct | zero FAIL from `scripts/db-check.js` (commission above net, off formula, reversal off refund ratio, payouts not equal to lines, and the rest), checked daily; zero `ops-money-over-net` alerts | `scripts/db-check-railway.sh creator-army`; the ops alert runs every 10 minutes in the app | alert live on demo; daily db-check run needs a schedule (owner) |
| 4 | Attribution reconciles | every nightly attribution reconcile run finishes with 0 failures | `attr_reconcile_runs` in `slo-report.sql`; alert `attr-reconcile:<day>` on failure | runs only while `attribution_mode` is not `legacy` |
| 5 | Guests get their Zoom link | 95% of workshop guests are `registered` with Zoom within 5 minutes of sign-up; no guest of a session starting within the alert window lacks a link | `slo-report.sql`, `zoom_registration_latency_s_p95_last_30d`; page alert `nolink:` | in place |
| 6 | Reminders go out on time | 99% of transactional messages are sent within 5 minutes of `send_after` | `slo-report.sql`, `transactional_message_lateness_s_p99_last_30d`; page alert `stalled:` | in place |
| 7 | Background work does not stall | no queued job more than 15 minutes late; scheduler tick under 5 minutes old | `/healthz` `jobs.overdue` and `scheduler.ok` | in place, live after the next live deploy |
| 8 | Data can be recovered | RPO 24 hours, restore drill passes monthly | Railway backup list; `scripts/restore-drill-railway.sh` output in `evidence/` | not met: no scheduled backups today, see [backups.md](backups.md) |

Error budget use: when 1, 2 or 6 is missed in a month, the next month's work starts with the cause before new features.
