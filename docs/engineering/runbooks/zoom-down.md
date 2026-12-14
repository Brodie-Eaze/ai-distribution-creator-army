# Runbook: Zoom is down

Zoom is used through the Server-to-Server OAuth app stored in Settings, Apps, Zoom (encrypted in `integrations`): create meetings, register each guest (`zoom_register` jobs), import attendance (`zoom_report` jobs), cancel registrants, and receive `/hooks/zoom` events.

## Signals

- Page alert `nolink:<workshop>:<hour>`: guests of a session starting soon have no join link.
- `ops-job-failed:zoom_register:<hour>` or `zoom_report`: a job gave up after its retries.
- Alert `report:<workshop>`: attendance never imported a day after a session.
- `/healthz` `jobs.overdue` above 0.
- Zoom status page.

## What the app does by itself

Zoom calls that fail with 429, 5xx or a network error are retried with backoff 1, 5, 15, 60, 240 minutes (6 attempts), then the job fails.

## Do

1. Session in the next few hours and guests without links: open the session in the console and use Retry on the affected guests once Zoom answers. If Zoom stays down, send the meeting's room link by hand from Zoom to those guests (the alert text says the same).
2. Zoom credentials expired or revoked (`401` in the job error): Settings, Apps, Zoom, paste new credentials. Then Retry.
3. Attendance missing after the outage: re-run the import from the session (the job retries "report not ready" by itself for a while).
4. A meeting time changed in Zoom during the outage raises a separate alert; use Reschedule on the workshop to accept it.
5. Afterwards check `/healthz` shows `jobs.overdue: 0`.
