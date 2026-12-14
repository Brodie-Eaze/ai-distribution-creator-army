# Runbook: email or SMS provider is down

Email goes through Postmark, SMS through Twilio, both configured in Settings, Apps (keys encrypted in `integrations`). Every message is a row in `messages` (the outbox); the scheduler drains it every minute.

## What the app does by itself

- A 429, 5xx or network error is retryable: the message goes back to `queued` with backoff (1, 5, 15, 60, 240 minutes, 6 attempts).
- Three retryable failures in a row on one channel raise one alert per hour: "Email sending failed three times in a row" (or SMS). It is a page, emailed to the owner, when a guest of a session starting inside the alert window is waiting on that channel.
- A transactional message past its stale time is dropped as `failed` with "Stale, not sent", so a late "starting in 10 minutes" reminder is never sent an hour late.
- Hard bounces, complaints and STOP replies suppress the address (`suppressions`), through `/hooks/email/events` and `/hooks/sms/inbound`.

Note: page alerts are themselves emailed. If Postmark is the thing that is down, the page reaches the console only. That is why an outside uptime check with SMS is an owner item in [../monitoring.md](../monitoring.md).

## Do

1. Confirm on the provider's status page and in Settings, Apps (last error per integration).
2. Credentials problem (401 or 403): rotate the key in the provider, paste it in Settings, Apps. See [../security.md](../security.md).
3. A session starting soon: send the join details by hand from your own email or phone to the guests on the session page.
4. When the provider is back, nothing to do: queued messages drain on the next tick. Stale ones stay failed by design.
5. Account suspended or sending paused by the provider: only their support can lift it. Meanwhile, step 3 for anything urgent.
