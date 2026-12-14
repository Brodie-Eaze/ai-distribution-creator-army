# Runbook: Stripe webhooks stopped

Sales reach Creator Army only through Stripe webhooks to `POST /hooks/stripe`. If they stop, no payment is recorded and no commission is created. Nothing is lost on Stripe's side: Stripe keeps events and retries failed deliveries for up to 3 days, and events can be resent by hand after that.

As of 14 Dec 2026 the live service has no `STRIPE_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY` or `STRIPE_SEAT_PRODUCT_IDS` variable (checked by name). Live therefore refuses every Stripe webhook and records no sales. Wiring Stripe is an owner item in [../README.md](../README.md).

## Signals

- Owner alert `ops-stripe-signature:<hour>`: a webhook arrived with a bad or missing signature.
- Owner alert `ops-stripe-failed:<hour>`: a signed webhook threw while being recorded.
- Owner alert `ops-money-fee-pending:<day>`: sales without a confirmed fee (the Stripe key is missing or wrong).
- Stripe dashboard, Developers, Webhooks, the endpoint: failed deliveries and their HTTP status.
- Log line `stripe: STRIPE_WEBHOOK_SECRET not set` at boot.
- No new rows: Payouts and Sales in the console stop moving while Stripe shows payments.

## Diagnose by the status Stripe saw

| Stripe shows | Cause | Fix |
| --- | --- | --- |
| 400 | signature check failed: secret missing, or rotated in Stripe and not here | copy the endpoint's signing secret from Stripe into `STRIPE_WEBHOOK_SECRET` on `creator-army` (Railway, Variables). Railway redeploys. |
| 400 on every event of one type | the event body failed validation (`payments.js chargeData`) | read the app log at that time; fix forward |
| 503 | database down or app not ready | [../../database/README.md](../../database/README.md), "database is down" |
| 500 | recording threw; `ops-stripe-failed` alert | app log `"level":"error"` near the time; fix forward and redeploy |
| timeout or connection error | app down | `scripts/check-live.sh live`; [failed-deploy.md](failed-deploy.md) |
| no attempts at all | endpoint disabled or deleted in Stripe, or wrong URL | the URL must be `https://creator-army-production.up.railway.app/hooks/stripe` (or the custom domain), events `charge.succeeded`, `charge.refunded`, `charge.dispute.*` |

## Recover the gap

1. Fix the cause above. Confirm one new event gets a 200 in Stripe.
2. Stripe dashboard, Developers, Events: filter `charge.succeeded`, `charge.refunded`, `charge.dispute.*` from the time it stopped. Resend each to the endpoint (or use Stripe's "resend" on failed deliveries).
3. Replays are safe: `stripe_events.id` is the primary key (a repeat is ignored) and `payments.stripe_charge_id` is unique.
4. A sale whose product is not in `STRIPE_SEAT_PRODUCT_IDS` is saved as `needs_review` and waits for the owner in Payouts, Unattributed.
5. Run `scripts/db-check-railway.sh creator-army`. Zero FAIL.
