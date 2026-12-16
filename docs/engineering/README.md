# Engineering pack

One Node 22 service with Postgres 18 on Railway: `creator-army` (live) and `creator-army-demo` (sample data). The iPhone app is in `apps/mobile`.

| Page | What it covers |
| --- | --- |
| [onboarding.md](onboarding.md) | Set up, run, test and ship a first change |
| [architecture.md](architecture.md) | How the parts fit together, with diagrams |
| [ci.md](ci.md) | The tests GitHub runs on every push |
| [deploy.md](deploy.md) | Releasing to demo and live, and what the script refuses |
| [backups.md](backups.md) | What is backed up, and how to restore |
| [monitoring.md](monitoring.md) | `/healthz`, logs and alerts |
| [security.md](security.md) | Access, secrets, personal data and threats |
| [slos.md](slos.md) | Service promises and how each is measured |
| [debt.md](debt.md) | Code that waits on a decision before it can go |

Runbooks: [failed deploy](runbooks/failed-deploy.md), [Stripe webhooks stopped](runbooks/stripe-webhooks-stopped.md), [wrong payout](runbooks/wrong-payout.md), [Zoom down](runbooks/zoom-down.md), [email or SMS provider down](runbooks/messaging-provider-down.md), [database restore](runbooks/database-restore.md), [rollback](runbooks/rollback.md). Database detail is in [docs/database/README.md](../database/README.md).

## Waiting on the owner

1. Railway backups. Turn on Daily and Weekly for `Postgres-GMSw` and `creator-army-volume`. Until then live has only the dumps taken before each release. ([backups.md](backups.md))
2. Stripe on live. Set `STRIPE_WEBHOOK_SECRET`, a restricted read-only `STRIPE_SECRET_KEY` and `STRIPE_SEAT_PRODUCT_IDS`, and point the Stripe endpoint at `/hooks/stripe`. Until then live records no sales. ([runbooks/stripe-webhooks-stopped.md](runbooks/stripe-webhooks-stopped.md))
3. Email. Connect a provider in Settings, Connections. Until then account emails wait in the queue and other messages close after 3 days.
4. Zoom. Connect it, validate the webhook and run one real test workshop.
5. An outside uptime check on `/healthz`. ([monitoring.md](monitoring.md))
6. The Railway healthcheck path `/healthz` on both services.
7. `DATA_KEY`, `HMAC_KEY` and `ADMIN_PASSWORD` in the password manager.
8. Fund or defer: rotation for `DATA_KEY` and `HMAC_KEY`, and a second factor on the owner console.
