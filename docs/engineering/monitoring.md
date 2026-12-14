# Monitoring and alerts

Everything here uses what the platform already has: the owner alert queue (`owner_alerts`, shown in the console, `page` severity also emailed to the owner) and Railway's log viewer. No new account was created.

## /healthz

`GET /healthz` (code: `backend/lib/ops.js` `health`, route in `backend/server.js`). No sign-in, no cookies, `Cache-Control: no-store`.

```json
{"ok":true,"db":{"ok":true,"ms":2},"scheduler":{"ok":true,"last_tick_age_s":43},"jobs":{"overdue":0,"failed_24h":0}}
```

| Field | Meaning | Fails health |
| --- | --- | --- |
| `db.ok` | the system is ready and a query on `jobs` answered (bounded by the pool's 5 s query timeout) | yes |
| `scheduler.ok` | the minute tick finished inside the last 5 minutes (or the process is younger than 5 minutes) | yes |
| `jobs.overdue` | queued jobs more than 15 minutes past their run time | no, reported |
| `jobs.failed_24h` | jobs that gave up in the last 24 hours | no, reported |

Answers 200 when `ok`, else 503. It carries counts only: no hostnames, keys or personal data (tested in `tests/ops.test.js`). Live on demo since 14 Dec 2026; live gets it with the next `--live` deploy.

## Logs

`backend/server.js` `main()` writes one JSON object per line to stderr: `{"ts","level","msg","service"}`. Search in Railway: service, Logs, filter `"level":"error"`. Unhandled promise rejections are logged. Request bodies are not logged. Most error lines carry only the error name and code (`errorLabel`); the engine lines (`attr.reconcile.error`, `funnel.alerts.error`, `ops.alerts.error`) add the first 200 characters of the error message. The level is inferred from the words in the line (`shortcut` noted in the code) because the callers pass plain strings.

## Alerts

New in this pack (`backend/lib/ops.js`, run from the scheduler at most every 10 minutes, tested in `tests/ops.test.js`):

| Alert key | Fires when | Severity | Repeats |
| --- | --- | --- | --- |
| `ops-job-failed:<kind>:<hour>` | a Zoom, GHL, push or funnel job gave up in the last hour | business | once per kind per hour |
| `ops-webhook-failed:<day>` | an outgoing webhook delivery failed after every retry in the last 2 days | business | once per day |
| `ops-money-over-net:<day>` | any commission (not a clawback) is larger than its sale's net | page | once per day |
| `ops-money-fee-pending:<day>` | a sale older than a day still has no Stripe fee, so its commission is an estimate | business | once per day |
| `ops-stripe-signature:<hour>` | a request to `/hooks/stripe` fails signature checking (wrong or missing `STRIPE_WEBHOOK_SECRET`) | business | once per hour |
| `ops-stripe-failed:<hour>` | a signed Stripe webhook threw while being recorded (Stripe retries for up to 3 days) | business | once per hour |

Already in the platform before this pack:

| Source | Fires when |
| --- | --- |
| `platform.providerDown` | email or SMS sending failed 3 times in a row (page if a session starting soon is waiting) |
| `engine/funnel alertsPass` | guests of a session starting soon have no Zoom join link (page); reminders overdue (page); a workshop type has no bookable session; Zoom attendance never imported; the synthetic page probe failed twice (page) |
| `console-links.healthRun` | a creator link destination stopped answering (twice in a row) |
| `zoom.js` | a meeting's time was changed in Zoom, outside Creator Army |
| `engine/attribution/reconcile` | the nightly reconcile's money checks failed |
| `engine/attribution/ledger` | an attribution request key was reused with different content |

A `page` alert emails the address in Settings, `owner_notify_email`. If that setting is empty, pages wait in the console like business alerts.

## Owner items

1. Set `owner_notify_email` in the console Settings and send a test, so page alerts reach a phone.
2. An outside uptime check: nothing watches `/healthz` from outside Railway today, so a full outage raises no alert (the alerts above run inside the app). A free UptimeRobot or Better Stack monitor on `https://creator-army-production.up.railway.app/healthz` every minute, alerting by SMS, closes this. It needs an account.
3. Error tracking with stack traces and grouping (Sentry or similar) needs an account and a DSN variable. Until then, Railway log search on `"level":"error"` is the tool.
4. Railway healthcheck path `/healthz` on both services (see [deploy.md](deploy.md)).
