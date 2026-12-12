# Creator Army system

Node 22 HTTP server, PostgreSQL, and `pg` as the only direct dependency. The existing recruitment page and media symlinks are unchanged. The new workshop, admin, onboarding, and dashboard pages reuse its Inter, black, silver, and restrained purple visual language.

## Run

```sh
npm install
npm start
```

The HTTP listener starts immediately. The landing page and static files keep serving while the system connects and migrates in the background. Missing/invalid required configuration, an unreachable database or a failed migration disables `/c`, `/w`, `/admin`, `/start`, `/me`, `/api/register` and `/hooks/*` with 503 responses. Referral links at `/c/:code` always redirect, falling back to `/` while disabled. A single diagnostic names the affected configuration without its value. Connection and migrations retry every 30 seconds; successful recovery enables the system without restarting HTTP.

While disabled, `/api/apply` works as the original relay-only endpoint: a successful GHL response returns 200, a missing `GHL_HOOK` returns 503, and a failed relay returns 502. When enabled, application storage is best-effort and can never prevent the relay. Saved applications and registrations return success even if their GHL relay fails, and enter the resend queue.

Use Railway Postgres and set `DATABASE_URL` to its connection URL. The app does not create a database or disable TLS certificate verification. SQL files run in filename order, each once in its own transaction under a PostgreSQL advisory lock; `schema_migrations` records completed files. Failed files roll back and retry. Keep applied files unchanged and add a new migration for later schema changes.

## Configuration

| Variable | Value / purpose |
| --- | --- |
| `DATABASE_URL` | Required PostgreSQL connection URL. |
| `DATA_KEY` | Required 32-byte AES-256-GCM key as exactly 64 hexadecimal characters. Generate with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Back up securely: losing or replacing it makes existing personal data unreadable. |
| `HMAC_KEY` | Required separate random secret, at least 32 non-whitespace characters. Generates separate HMAC keys for session, CSRF, email and IP purposes. Changing it invalidates sessions and breaks existing email matching. |
| `ADMIN_PASSWORD` | Required strong password for `/admin`. Changing it invalidates admin sessions. |
| `GHL_HOOK` | Optional inbound webhook for creator applications. |
| `GHL_WORKSHOP_HOOK` | Optional inbound webhook for workshop registrations. |
| `GHL_APPROVED_HOOK` | Optional inbound webhook for approved creators and link reissues. |
| `GHL_INBOUND_SECRET` | Shared secret for GHL attendance requests. Missing means attendance requests are rejected. |
| `STRIPE_WEBHOOK_SECRET` | Stripe endpoint signing secret. Missing logs one line at boot and Stripe requests are rejected. |
| `STRIPE_SECRET_KEY` | Optional restricted read-only Stripe key. Allow reads of charges, balance transactions, PaymentIntents and Checkout Sessions/line items. Enables real fee/product lookups and the 15-minute fee reconciliation job. No Stripe write API is called. |
| `STRIPE_SEAT_PRODUCT_IDS` | Comma-separated allowed seat product IDs, for example `prod_your_seat`. Missing allowlist or undetermined products require admin review and earn no new commission. |
| `DISCORD_INVITE` | Optional HTTP(S) invite URL. The entire Discord step is hidden when unset. |
| `PUBLIC_URL` | Required HTTP(S) origin with no credentials, path, query or fragment, e.g. `https://your-host.example`. Normalized for issued links and secure cookies. POSTs have no Origin restriction, so Railway service domains also work. Admin/login/onboarding mutations require CSRF tokens; no `ALLOWED_ORIGINS` setting is needed. |
| `NEXT_WORKSHOP` | Optional `ISO datetime with offset \| label`, e.g. `2026-12-17T18:00:00+10:00 \| Live partner workshop` (the backslash in this table only escapes Markdown; do not include it in the value). Shown in Brisbane time; hidden when absent or invalid. |
| `PORT` | Optional listener port; defaults to `3000`. Railway supplies it. |
| `TEST_DATABASE_URL` | Optional test database URL. Tests isolate all tables in a temporary schema and drop only that schema. Use a disposable database with permission to create schemas. |

Never put secrets in browser code, Git, or the README. `.env` files are ignored, but are not automatically loaded; export variables or use Node 22's `--env-file` option. Personal application and registration payloads and creator display names are encrypted with random IVs and authenticated tags. AES-GCM authenticates the table and column name as associated data, preventing ciphertext from being moved between fields. Email matching uses lowercase trimmed email HMACs under a derived email key. IPs are stored only as HMACs under a separate derived IP key. The right-most `X-Forwarded-For` value supplied by the proxy is used, falling back to the socket address. Raw private access tokens are returned once; only SHA-256 hashes are stored. Keep public display names suitable for attribution on a public workshop page. Do not use database statement logging that captures bind values or proxy access logs that retain private `/me/` or `/start/` URLs.

Existing encrypted records upgrade atomically before the system enables: payloads/names gain associated data, and recoverable email hashes in applications, registrations, clicks and payments are updated together. The upgrade is recorded once in `schema_migrations`. Old sessions expire immediately because the session signing key changes. Historical IP hashes and unmatched payment email hashes cannot be regenerated without their original inputs and remain unchanged. Historical financial rows are retained: unverified unpaid credits are withheld through payment review status, and old direct-code registrations enter attribution review.

## GHL workflows

Create three workflows with inbound webhook triggers. Map these exact payload keys to your GHL fields. The enabled system stores registrations before relaying and attempts to store applications before relaying. Missing hooks, non-2xx responses, network errors and timeouts log a generic line and still return success to the applicant or registrant. A failed relay is not a delivered email: check the GHL workflow history. Applications and registrations record `relayed_at` on successful delivery and a generic `relay_error` on failure. Admin lists all rows without confirmed delivery with a CSRF-protected **Resend** button. Resending uses the saved payload and current verified attribution, so configure GHL workflows to tolerate duplicate deliveries. Rows created while the database is unavailable cannot be recovered from this app; check GHL for those submissions. Creator welcome links can be reissued from admin. Hook calls time out after five seconds and do not follow redirects.

1. **Application** (`GHL_HOOK`): receives `first_name`, `last_name`, `email`, `phone`, `consent`, `consent_text`, `consent_at`, `utm`, `location`, `platforms` (array of `{name, link, audience}`), `platform_list`, `platform_links`, `niche`, `audience`, `post_frequency`, `on_camera`, `best_posts` (newline-separated URLs), `media_kit`, `brand_work`, `why`, `source`, `page`. Create/update the contact and notify the owner to review `/admin`.
2. **Workshop registration** (`GHL_WORKSHOP_HOOK`): receives `first_name`, `last_name`, `email`, `phone`, `consent`, `consent_text`, `consent_at`, `utm`, `creator_code`, `creator_name`. Create/update the contact, save the creator attribution fields, register the contact in the GHL workshop funnel, send the actual Zoom room link and reminders. This app does not create a Zoom meeting or send email/text itself.
3. **Approved creator welcome** (`GHL_APPROVED_HOOK`): receives `email`, `first_name`, `link`, `dashboard_url`, `onboarding_url`. Save these fields and email the creator their onboarding and dashboard links. Reissuing links triggers this same workflow; configure the workflow to allow re-entry. The previous private links and creator sessions immediately stop working; the public referral code stays the same. Approval/reissue also displays the new links once to the signed-in owner for manual recovery if GHL is unavailable.

Create an **attendance** workflow after Zoom/GHL attendance is confirmed. POST JSON `{"email":"the-attendee-email"}` to `PUBLIC_URL/hooks/ghl/attended` with `Content-Type: application/json` and `x-ghl-secret: <GHL_INBOUND_SECRET>`. It marks the most recent matching registration attended. Repeated calls preserve the original attendance timestamp. An unknown email returns success without creating a record.

## Stripe

Add the endpoint `PUBLIC_URL/hooks/stripe` in Stripe, subscribe to `charge.succeeded` and `charge.refunded`, and set its signing secret in `STRIPE_WEBHOOK_SECRET`. Verification uses the exact raw body, supports multiple `v1` signatures during key rotation, checks a five-minute timestamp tolerance, and compares in constant time. Event IDs and charge IDs are deduplicated in a transaction; partial/full refunds are cumulative and safe to replay. Refund-first delivery is supported. Other event types are acknowledged without processing.

Seat charges must have a product ID in `STRIPE_SEAT_PRODUCT_IDS`. Charge metadata accepts `product_ids` (comma-separated), `product_id`, `stripe_product_id`, `seat_product_id` or `product`. With `STRIPE_SECRET_KEY`, the app also retrieves the charge's PaymentIntent, finds its Checkout Session and reads its paginated line items; resolved line-item product IDs take precedence over metadata. PaymentIntent metadata can identify seats when there are no Checkout line items. Known non-seat products are ignored. Unknown products or a missing allowlist are saved with `status='needs_review'`, without creating a commission. **Approve as seat** in admin is a deliberate override after checking the charge. Mixed baskets are not allocated: use separate seat charges.

The fee lookup uses Stripe's [balance transaction API](https://docs.stripe.com/api/balance_transactions/retrieve); product lookup uses [PaymentIntents](https://docs.stripe.com/api/payment_intents/retrieve), [Checkout Sessions filtered by PaymentIntent](https://docs.stripe.com/api/checkout/sessions/list), and [session line items](https://docs.stripe.com/api/checkout/sessions/line_items). All requests use Node's built-in `fetch`, a five-second timeout and no redirects. Lookup failures log generic diagnostics and retain provisional fees or product review status.

Email comes from `billing_details.email`, then `receipt_email`, then metadata `email`. Missing email leaves the payment recorded without attribution. Matching requires the same normalized email as a registration or identified browser click; different checkout emails cannot be linked automatically. Raw Stripe event bodies are not persisted or logged.

Expanded event `balance_transaction` objects with integer `fee` and `net` are supported. With `STRIPE_SECRET_KEY`, the app fetches the balance transaction by ID for real fee/net amounts. Without available fee data it stores fee zero, net equal to gross and `fee_pending=true`; dashboards label the amounts provisional. Every 15 minutes, the background admin job retries `fee_pending` payments and recalculates their unpaid commissions, including cumulative refund reversals. Paid commission rows are never recalculated. If a transaction ID was unavailable, the job retrieves the charge to find it. Replayed event IDs remain no-ops.

## Attribution and accounting assumptions

- A seat costs **AUD 6,997**. Commission is **5% of cash collected after payment fees**, on every collected payment including instalments. All stored monetary amounts are integer minor units (AUD cents); half cents round up. No money is moved by this system.
- **Last click wins** inside 90 days, as assumed in the spec. The cutoff is inclusive and future touches are excluded. Cookies are first-party, HttpOnly, SameSite=Lax, last 90 days, and Secure when `PUBLIC_URL` is HTTPS. Only the five standard `utm_*` parameters are kept on referral redirects and click rows. Applications retain the original relay format, including up to eight bounded UTM fields and the original non-empty mobile-field validation.
- Registration checks the actual stored browser click associated with `ca_cid` and `ca_ref`; an arbitrary referral cookie alone is not proof of a click. Without a valid click, a workshop-page code is only a suggestion: `creator_id` stays null, `suggested_creator_id` holds the active creator and `needs_review=true`. The admin **Unverified registrations** list has an **Attribute** button that explicitly assigns the suggested creator; its attribution time is the original registration time. No code or forged cookie auto-credits a creator. A valid recorded click retains its original timestamp; registering does not extend it.
- Only a verified click cookie allows registration to identify recorded clicks with its email HMAC. A later click by that browser inherits its latest registered email HMAC. This is browser-based identity, not cross-device tracking; a shared browser can associate activity with its latest registrant. There is no IP-based identity matching.
- Payment attribution chooses the most recent identified click or attributed registration timestamp within 90 days before the charge. Each instalment is independently subject to that window. Once recorded, a commission retains its creator for refunds and fee correction. Unidentified visits alone cannot match an email at checkout.
- Partners started count distinct normalized emails per creator, not charges or instalments, excluding fully refunded payments. In the last 30 days, a partner counts only if their first attributed payment that still has unrefunded cash falls in the period. Attendance counts by attendance time. Financial figures in the 30-day view use the charge collection date, with current cumulative refund adjustments; this is a collection cohort view, not a refund activity ledger.
- Refunds reverse the matching commission in proportion to cumulative gross refunded. Rounding the cumulative reversal avoids penny drift over multiple partial refunds; a full refund reverses all commission. Cash collected net shows the same proportional reduction of original net. Real Stripe fee-retention/refund-fee differences are not inferred.
- Totals remain separated by currency; no foreign-exchange conversion or addition across currencies. Monetary calculations assume two-decimal currencies such as AUD; configure seat checkout in AUD. Zero-decimal or three-decimal currencies require a currency-exponent implementation before use.
- The owner pays creators by hand, then records the payout with **Mark pending commissions paid**. This only updates ledger status and `paid_at`; it never moves money. Review withheld payments and unresolved fees before paying. Admin shows pending, paid and clawback owed amounts per creator and currency. Refunds after payout preserve the paid row and create a separate negative `clawback_owed` row; repeated partial refunds update that owed row cumulatively without duplicating the debt. Refunds on unpaid commissions continue to reverse them proportionally. The recruitment page's payout wording is unchanged.
- Admin and creator sessions are signed for 12 hours. Onboarding links can open the dashboard through a signed creator session, so plaintext dashboard tokens never need to be stored. Admin (including login) and onboarding mutations use session-bound CSRF tokens signed with a separate derived key; public application/registration POSTs accept alternate origins. The admin session binding is `HMAC(HMAC_KEY, 'admin:' + ADMIN_PASSWORD)`. Rate limiting is per process: five attempts per endpoint/IP HMAC in ten minutes, including failed attempts, reset on restart. Use a shared limiter before adding replicas. Railway's trusted proxy must set `x-forwarded-for` correctly; do not expose the server directly behind an untrusted forwarding proxy.

## Agreement and operation

`content/agreement.md` is deliberately marked **DRAFT, needs legal review**, with no invented legal terms. Replace it with the reviewed document before rollout. Acceptance records a SHA-256 hash of the exact file bytes, time and IP HMAC. Changing the file asks the creator to acknowledge the new version. The draft can be acknowledged for testing, but that is not a completed legal agreement. `content/disclosure.md` provides the requested paid-post disclosure and claim rules. Checklist progress saves when the creator presses **Save progress**; the copy button checks the saved-link step in the form but does not silently persist it.

Use `/admin` to approve/decline applications, inspect creators and reissue private links. Resolve **Unverified registrations** with **Attribute**, confirm unknown payments with **Approve as seat**, and recover failed GHL deliveries with **Resend**. These actions all require CSRF tokens. Historical withheld commissions require verified or manually attributed registration evidence before payment approval can release them; attribute first, then approve the payment. **Deactivate** / **Reactivate** controls public referrals and private creator access. Public codes use the last segment of the first public platform profile URL, normalized as a slug, plus three random lowercase letters/digits; they do not derive from the private legal name fields. The creator's public link is `/c/:code`, their workshop page `/w/:code`, onboarding `/start/:token`, dashboard `/me/:token`. `/w/` is the unattributed workshop. Deactivating a creator from admin (`status='inactive'`) prevents new referral clicks and private-link access; already-earned attribution is retained. Owner-only access and encrypted storage do not replace a retention policy or the reviewed creator agreement.

## Verification

```sh
LC_ALL=C node --test test/
find . -path ./node_modules -prune -o -type f -name '*.js' -exec node --check {} \;
```

`test/index.js` makes the exact directory command work on Node 22. Unit tests cover encryption, token hashing, secrets/sessions, Stripe signatures, integer commission/refund arithmetic, the 90-day cutoff, last click, validation, honeypots and rate limiting. Integration tests run the real server against PostgreSQL, including migration rollback/retry, legacy encrypted data upgrades, degraded startup, original relay-only status codes, CSRF, attribution review, relay resends, Stripe API reads, fee reconciliation, immutable paid commissions/clawbacks, grouped metrics, activation and token revocation. Test cleanup is registered before PostgreSQL starts and is checked with a simulated startup failure. Set `TEST_DATABASE_URL` to run against a temporary schema in your test database. When unset and `initdb`/`pg_ctl` are on PATH, the test creates and removes an isolated temporary PostgreSQL cluster with Unix-socket access and no TCP listener. PostgreSQL requires local shared-memory/socket permission. Without either option, only the database integration group is skipped explicitly; unit tests still run. No external GHL, Zoom or Stripe account is contacted by tests.

## Deploy

After configuring the database, required secrets, hooks and reviewed agreement:

```sh
railway up --service creator-army --ci
```

This implementation does not deploy or commit. Test the actual GHL messages, Zoom room delivery, Stripe product lookup and fee reconciliation in your configured environment before inviting creators.

## Creator console

`/me/:token` opens the console and sets the existing creator session. `/me/` uses that session and accepts `range=7|30|90|all` (default 30), `sort=label|clicks|registrations|attended|partners|earned|conversion`, `dir=asc|desc` and `status=pending|paid|reversed|clawback_owed`. `/me/ledger.csv` downloads the same period and status as CSV, without customer data. Reports keep currencies separate, compare equal rolling periods, count attendance by attendance time, and use payment collection dates for financial cohorts. Daily chart dates use UTC; all time shows up to 365 days on the chart.

Session-bound CSRF is required for `POST /me/links` (label and source), `/me/links/:id/archive`, `/me/links/:id/restore`, `/me/settings` (display_name) and `/me/signout`. Link creation and restore allow up to 50 active links. Archived campaigns keep their attribution and redirect. `/start/:token` and `/start/` keep their existing onboarding steps and now link to the console. Creator pages use `portal.css`; admin and public pages keep their existing styles.
