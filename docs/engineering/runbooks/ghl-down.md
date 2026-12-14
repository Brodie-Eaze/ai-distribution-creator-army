# Runbook: GoHighLevel is down

Creator Army uses GHL in four ways (`backend/server.js`, `backend/lib/relay.js`, `backend/lib/ghl-sync.js`):

| Use | Direction | When GHL is down |
| --- | --- | --- |
| Relays: new application (`GHL_HOOK`), approval (`GHL_APPROVED_HOOK`), workshop sign-up (`GHL_WORKSHOP_HOOK`) | out | the record is saved here with `relay_error`; nothing is lost. If the database is also down an application returns 502 or 503. |
| Sign-ups posted back by GHL's workflow to `/hooks/ghl/registered`, attendance to `/hooks/ghl/attended` | in | nothing arrives. Sign-ups made on GHL pages are not credited until GHL resends them. |
| GHL sync jobs (`ghl_sync`, reads with the Private Integration Token) | out | the job retries with backoff (1, 5, 15, 60, 240 minutes), then fails and raises `ops-job-failed:ghl_sync:<hour>` |
| Workshops on the Creator Army journey | none | unaffected: they never go to GHL |

The live service has `GHL_HOOK`, `GHL_APPROVED_HOOK` and `GHL_INBOUND_SECRET` set and no `GHL_WORKSHOP_HOOK` (names checked 14 Dec 2026).

## Do

1. Confirm: GHL status page, and the console Queues page (unrelayed rows piling up).
2. Nothing to stop: Creator Army keeps working and keeps its own records.
3. When GHL is back: console, Queues, Resend all (25 rows per press, press until empty). Each resend records the new result.
4. Failed `ghl_sync` jobs: re-run the sync from Settings, Apps, GoHighLevel once the token works.
5. Sign-ups taken on GHL pages during the outage: ask GHL support to replay the workflow webhook, or re-trigger the workflow for those contacts. Credit needs the click id (`cid`) the page captured.
6. To cut GHL out entirely: Settings, turn the GHL relays off (`funnel_ghl_relays`). Relays then return "GHL relays are off" and nothing is sent.
