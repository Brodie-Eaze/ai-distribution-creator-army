# Engineering pack: AI Distribution · Creator Army

Start here. Repository `Brodie-Eaze/ai-distribution-creator-army`, branch `wire-engines`. One Node 22 service with Postgres 18 on Railway: `creator-army` (live) and `creator-army-demo` (sample data). iPhone app in `apps/mobile`.

Status as of 14 Dec 2026. "Done" means built and checked, with the evidence linked. "Partly" means built and checked, with a named gap only the owner can close.

| # | Item | Status | Evidence | Page |
| --- | --- | --- | --- | --- |
| 1 | CI on every push and PR: backend suite on Postgres 18, mobile tsc and jest | Partly. Runs and passes. GitHub cannot block merges on this private repo without a paid plan | runs [49222057516](https://github.com/Brodie-Eaze/ai-distribution-creator-army/actions/runs/49222057516), [49222788903](https://github.com/Brodie-Eaze/ai-distribution-creator-army/actions/runs/49222788903): 606 pass, 2 skipped; mobile 101 tests | [ci.md](ci.md) |
| 2 | Deploy gate and smoke check | Done. Demo tested; `--live` not run | [evidence/deploy-rollback-2026-12-14.txt](evidence/deploy-rollback-2026-12-14.txt) | [deploy.md](deploy.md) |
| 3 | Backups, restore drill, RPO and RTO | Partly. Drill passed on demo in 21 s. No scheduled backup exists for live or demo | [evidence/restore-drill-2026-12-14.txt](evidence/restore-drill-2026-12-14.txt) | [backups.md](backups.md) |
| 4 | Health endpoint, structured logs, alerts | Partly. `/healthz`, JSON logs and six new alerts live on demo. No outside uptime monitor or error tracker (need accounts) | `tests/ops.test.js`; demo `/healthz` | [monitoring.md](monitoring.md) |
| 5 | Runbooks | Done | eight pages | [runbooks/](runbooks/) |
| 6 | Rollback, code and migrations | Done on demo: back to `2fc6fdb5` and forward again, smoke passed both ways. Migrations are forward-fix only | [evidence/deploy-rollback-2026-12-14.txt](evidence/deploy-rollback-2026-12-14.txt) | [runbooks/rollback.md](runbooks/rollback.md) |
| 7 | Security: access, secrets, PII, npm audit, threat model | Done as an inventory. Found: live has no Stripe variables; `DATA_KEY` and `HMAC_KEY` cannot be rotated | `npm audit`: 0 high, 0 critical | [security.md](security.md) |
| 8 | Architecture page with diagrams | Done | | [architecture.md](architecture.md) |
| 9 | Onboarding: run, test, deploy | Done. Followed from a clean clone | [evidence/onboarding-clean-clone-2026-12-14.txt](evidence/onboarding-clean-clone-2026-12-14.txt) | [onboarding.md](onboarding.md) |
| 10 | SLOs | Partly. Eight promises with their measurement; the report query runs. No live baseline: live has no Stripe sales and no uptime monitor | `scripts/slo-report.sql` | [slos.md](slos.md) |

Runbooks: [failed deploy](runbooks/failed-deploy.md), [Stripe webhooks stopped](runbooks/stripe-webhooks-stopped.md), [wrong payout](runbooks/wrong-payout.md), [GHL down](runbooks/ghl-down.md), [Zoom down](runbooks/zoom-down.md), [email or SMS provider down](runbooks/messaging-provider-down.md), [database restore](runbooks/database-restore.md), [rollback](runbooks/rollback.md). Database detail: [docs/database/README.md](../database/README.md).

Code that can only go after the attribution cutover, and classic console pages still kept: [debt.md](debt.md).

## What changed in the product

Only operations code, no feature: `GET /healthz`; JSON log lines from the server entry; `backend/lib/ops.js` alerts for failed jobs, failed outgoing webhooks, a commission above its sale, Stripe fees pending over a day, and Stripe webhook signature or processing failures, all through the existing owner alert queue. The scheduler records when its tick last finished. Deployed to demo, not to live.

## Owner items, most urgent first

1. Backups. Turn on Railway Daily and Weekly backups for `Postgres-GMSw` and `creator-army-volume`. Today live has no automatic backup at all. ([backups.md](backups.md))
2. Stripe on live. Set `STRIPE_WEBHOOK_SECRET`, a restricted read-only `STRIPE_SECRET_KEY` and `STRIPE_SEAT_PRODUCT_IDS` on `creator-army`, and point the Stripe endpoint at `/hooks/stripe`. Until then live records no sales and pays no commission. ([runbooks/stripe-webhooks-stopped.md](runbooks/stripe-webhooks-stopped.md))
3. Outside uptime check on `https://creator-army-production.up.railway.app/healthz` with SMS (UptimeRobot or Better Stack free tier; needs an account). ([monitoring.md](monitoring.md))
4. Owner notify email in console Settings, so page alerts reach you.
5. Railway healthcheck path `/healthz` on both services.
6. First live deploy with `scripts/deploy.sh --live`, when you choose.
7. Merge blocking: GitHub Team or Pro, then a ruleset requiring the `backend` and `mobile` checks.
8. Access review: Railway workspace members and 2FA. Store `DATA_KEY`, `HMAC_KEY`, `ADMIN_PASSWORD` in the password manager.
9. Error tracking (Sentry or similar): needs an account and a DSN.
10. Daily backup run and off-site copy: a machine or Railway cron for `scripts/db-backup.sh`, and a bucket for `BACKUP_S3_URI`.
11. PostgreSQL 18 client on the operator machine for local restore drills.
12. Fund or defer: `DATA_KEY` and `HMAC_KEY` rotation, a second factor on the owner console.
