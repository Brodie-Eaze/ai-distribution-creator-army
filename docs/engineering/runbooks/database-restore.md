# Runbook: restore the database

Full procedure, timings and the drill: [../backups.md](../backups.md). This page is the short version for an incident.

1. Decide: is data wrong or lost (restore needed), or is the database only down (wait, see "Runbook: database is down" in [../../database/README.md](../../database/README.md))?
2. Stop writes to live: Railway, `creator-army`, remove the public domain or scale to 0. Write down the time.
3. Pick the newest good backup: a Railway volume backup of `Postgres-GMSw` (none exist until the owner turns the schedule on) or the newest `~/creator-army-backups/Postgres-GMSw-*.dump` with a matching `.sha256`.
4. Restore into a new database on the same server (backups.md, procedure A) or a new Postgres service if the server is gone (procedure B). Never restore over `Postgres-GMSw`'s existing database.
5. Run `db-check` against the restored copy. Zero FAIL before you switch.
6. Point `DATABASE_URL` at the restored database. Railway redeploys. `scripts/check-live.sh live`.
7. Re-apply what happened after the backup:
   - Stripe: resend events from the backup time in the Stripe dashboard (Developers, Events). Replays are safe: `stripe_events.id` and `payments.stripe_charge_id` are unique.
   - Payouts recorded in the gap: re-record them from your bank statement with the same references.
   - GHL sign-ups in the gap: Queues, Resend all is for outbound relays; inbound sign-ups after the backup are lost unless GHL re-posts them.
8. Keep the old database a week. Write down what happened in `docs/engineering/evidence/`.

Keys: the restore needs the same `DATA_KEY` and `HMAC_KEY` the data was written with.
