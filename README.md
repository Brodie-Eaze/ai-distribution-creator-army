# Creator Army system

Node 22 HTTP server, PostgreSQL, and `pg` as the only direct dependency. The existing recruitment page and media symlinks are unchanged. The new workshop, admin, onboarding, and dashboard pages reuse its Inter, black, silver, and restrained purple visual language.

## Run

```sh
npm install
npm start
```

Set the required environment variables first. The server runs the idempotent `db/migrations/*.sql` files in filename order, in one transaction under a PostgreSQL advisory lock, before listening. It fails closed if the database, encryption keys, admin password, or public origin are unavailable. It does not create a database. Use Railway Postgres and set `DATABASE_URL` to its connection URL. Configure TLS through the connection URL as appropriate for your database; certificate verification is not disabled by the app.

## Configuration

| Variable | Value / purpose |
| --- | --- |
| `DATABASE_URL` | Required PostgreSQL connection URL. |
| `DATA_KEY` | Required 32-byte AES-256-GCM key as exactly 64 hexadecimal characters. Generate with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Back up securely: losing or replacing it makes existing personal data unreadable. |
| `HMAC_KEY` | Required strong random secret for normalized email/IP HMACs and signed sessions. Generate a separate random secret. Changing it breaks existing matching and sessions. |
| `ADMIN_PASSWORD` | Required strong password for `/admin`. Changing it invalidates admin sessions. |
| `GHL_HOOK` | Optional inbound webhook for creator applications. |
| `GHL_WORKSHOP_HOOK` | Optional inbound webhook for workshop registrations. |
| `GHL_APPROVED_HOOK` | Optional inbound webhook for approved creators and link reissues. |
| `GHL_INBOUND_SECRET` | Shared secret for GHL attendance requests. Missing means attendance requests are rejected. |
| `STRIPE_WEBHOOK_SECRET` | Stripe endpoint signing secret. Missing means Stripe requests are rejected. |
| `STRIPE_SEAT_PRODUCT_IDS` | Comma-separated seat product IDs, for example `prod_your_seat`. |
| `DISCORD_INVITE` | Optional HTTP(S) invite URL. The entire Discord step is hidden when unset. |
| `PUBLIC_URL` | Required canonical origin, including scheme, with no path/query, e.g. `https://your-host.example`. Used for issued links, secure cookie settings and POST origin checks. Use the exact browser origin locally, including its port. |
| `NEXT_WORKSHOP` | Optional `ISO datetime with offset \| label`, e.g. `2026-12-17T18:00:00+10:00 \| Live partner workshop` (the backslash in this table only escapes Markdown; do not include it in the value). Shown in Brisbane time; hidden when absent or invalid. |
| `PORT` | Optional listener port; defaults to `3000`. Railway supplies it. |
| `TEST_DATABASE_URL` | Optional test database URL. Tests isolate all tables in a temporary schema and drop only that schema. Use a disposable database with permission to create schemas. |

Never put secrets in browser code, Git, or the README. `.env` files are ignored, but are not automatically loaded; export variables or use Node 22's `--env-file` option. Personal application and registration payloads and creator display names are encrypted with random IVs and authenticated tags. Email matching uses lowercase trimmed email HMACs. IPs are stored only as HMACs. Raw private access tokens are returned once; only SHA-256 hashes are stored. Keep public display names suitable for attribution on a public workshop page. Do not use database statement logging that captures bind values or proxy access logs that retain private `/me/` or `/start/` URLs.

## GHL workflows

Create three workflows with inbound webhook triggers. Map these exact payload keys to your GHL fields. The app persists data before it relays. Missing hooks, non-2xx responses, network errors and timeouts log a generic line and still return success to the applicant or registrant. A failed relay is not a delivered email: check the GHL workflow history. There is no automatic relay retry queue; recover applications/registrations from the database, or reissue creator links from admin. Hook calls time out after five seconds and do not follow redirects.

1. **Application** (`GHL_HOOK`): receives `first_name`, `last_name`, `email`, `phone`, `consent`, `consent_text`, `consent_at`, `creator_code` (empty for applications), `utm`, `location`, `platforms` (array of `{name, link, audience}`), `platform_list`, `platform_links`, `niche`, `audience`, `post_frequency`, `on_camera`, `best_posts` (newline-separated URLs), `media_kit`, `brand_work`, `why`, `source`, `page`. Create/update the contact and notify the owner to review `/admin`.
2. **Workshop registration** (`GHL_WORKSHOP_HOOK`): receives `first_name`, `last_name`, `email`, `phone`, `consent`, `consent_text`, `consent_at`, `utm`, `creator_code`, `creator_name`. Create/update the contact, save the creator attribution fields, register the contact in the GHL workshop funnel, send the actual Zoom room link and reminders. This app does not create a Zoom meeting or send email/text itself.
3. **Approved creator welcome** (`GHL_APPROVED_HOOK`): receives `email`, `first_name`, `link`, `dashboard_url`, `onboarding_url`. Save these fields and email the creator their onboarding and dashboard links. Reissuing links triggers this same workflow; configure the workflow to allow re-entry. The previous private links and creator sessions immediately stop working; the public referral code stays the same. Approval/reissue also displays the new links once to the signed-in owner for manual recovery if GHL is unavailable.

Create an **attendance** workflow after Zoom/GHL attendance is confirmed. POST JSON `{"email":"the-attendee-email"}` to `PUBLIC_URL/hooks/ghl/attended` with `Content-Type: application/json` and `x-ghl-secret: <GHL_INBOUND_SECRET>`. It marks the most recent matching registration attended. Repeated calls preserve the original attendance timestamp. An unknown email returns success without creating a record.

## Stripe

Add the endpoint `PUBLIC_URL/hooks/stripe` in Stripe, subscribe to `charge.succeeded` and `charge.refunded`, and set its signing secret in `STRIPE_WEBHOOK_SECRET`. Verification uses the exact raw body, supports multiple `v1` signatures during key rotation, checks a five-minute timestamp tolerance, and compares in constant time. Event IDs and charge IDs are deduplicated in a transaction; partial/full refunds are cumulative and safe to replay. Refund-first delivery is supported. Other event types are acknowledged without processing.

Put the seat product ID on the **charge** metadata, e.g. `product_id=prod_your_seat`. Accepted keys are `product_ids` (comma-separated), `product_id`, `stripe_product_id`, `seat_product_id`, `product`. Checkout or PaymentIntent metadata does not automatically guarantee charge metadata is present; verify your actual charge events. When both a configured allowlist and product metadata are available, non-matching charges are excluded. **As required by the spec, if product metadata or the allowlist is missing, all charges count and are flagged `product_unverified`.** Mixed baskets are not split: only use this endpoint with separate seat charges or add reliable line-item allocation before using mixed baskets.

Email comes from `billing_details.email`, then `receipt_email`, then metadata `email`. Missing email leaves the payment recorded without attribution. Matching requires the same normalized email as a registration or identified browser click; different checkout emails cannot be linked automatically. Raw Stripe event bodies are not persisted or logged.

If the event includes an expanded `balance_transaction` with integer `fee` and `net`, these values are used. Otherwise fee is zero, net equals the charge amount and `fee_pending=true`; the dashboard clearly marks provisional totals. There is no Stripe API fetch or background fee reconciliation in this v1. Deliver a new signed charge event with expanded fee data, or reconcile through a controlled database update before paying commissions. Replaying the same event ID is deliberately a no-op.

## Attribution and accounting assumptions

- A seat costs **AUD 6,997**. Commission is **5% of cash collected after payment fees**, on every collected payment including instalments. All stored monetary amounts are integer minor units (AUD cents); half cents round up. No money is moved by this system.
- **Last click wins** inside 90 days, as assumed in the spec. The cutoff is inclusive and future touches are excluded. Cookies are first-party, HttpOnly, SameSite=Lax, last 90 days, and Secure when `PUBLIC_URL` is HTTPS. Only the five standard `utm_*` parameters are kept on referral redirects and click rows.
- Registration checks the actual stored browser click associated with `ca_cid` and `ca_ref`; an arbitrary referral cookie alone is not proof of a click. If none is valid, an active creator code submitted from the workshop page is treated as a direct referral at registration time. A valid recorded click retains its original timestamp; registering does not extend it.
- Identified clicks are matched to registration email HMACs through the same browser cookie. A later click by that browser inherits its latest registered email HMAC. This is browser-based identity, not cross-device tracking; a shared browser can associate activity with its latest registrant. There is no IP-based identity matching.
- Payment attribution chooses the most recent identified click or attributed registration timestamp within 90 days before the charge. Each instalment is independently subject to that window. Once recorded, a commission retains its creator for refunds and fee correction. Unidentified visits alone cannot match an email at checkout.
- Partners started count distinct normalized emails per creator, not charges or instalments. In the last 30 days, a partner counts only if their first attributed payment to that creator falls in the period. Attendance counts by attendance time. Financial figures in the 30-day view use the charge collection date, with current cumulative refund adjustments; this is a collection cohort view, not a refund activity ledger.
- Refunds reverse the matching commission in proportion to cumulative gross refunded. Rounding the cumulative reversal avoids penny drift over multiple partial refunds; a full refund reverses all commission. Cash collected net shows the same proportional reduction of original net. Real Stripe fee-retention/refund-fee differences are not inferred.
- Totals remain separated by currency; no foreign-exchange conversion or addition across currencies. Monetary calculations assume two-decimal currencies such as AUD; configure seat checkout in AUD. Zero-decimal or three-decimal currencies require a currency-exponent implementation before use.
- Commissions remain pending until the owner handles payment. The schema supports `paid`; no payout, bank account, automated payout schedule, or payout action is provided. The existing recruitment page's payout wording is unchanged as requested.
- Admin and creator sessions are signed for 12 hours. Onboarding links can open the dashboard through a signed creator session, so plaintext dashboard tokens never need to be stored. Form mutations use CSRF tokens and origin checks. Rate limiting is per process: five attempts per endpoint/IP HMAC in ten minutes, including failed attempts, reset on restart. Use a shared limiter before adding replicas. Railway's trusted proxy must set `x-forwarded-for` correctly; do not expose the server directly behind an untrusted forwarding proxy.

## Agreement and operation

`content/agreement.md` is deliberately marked **DRAFT, needs legal review**, with no invented legal terms. Replace it with the reviewed document before rollout. Acceptance records a SHA-256 hash of the exact file bytes, time and IP HMAC. Changing the file asks the creator to acknowledge the new version. The draft can be acknowledged for testing, but that is not a completed legal agreement. `content/disclosure.md` provides the requested paid-post disclosure and claim rules. Checklist progress saves when the creator presses **Save progress**; the copy button checks the saved-link step in the form but does not silently persist it.

Use `/admin` to approve/decline pending applications, inspect creators and reissue private links. Public codes use the last segment of the first public platform profile URL, normalized as a slug, plus three random lowercase letters/digits; they do not derive from the private legal name fields. The creator's public link is `/c/:code`, their workshop page `/w/:code`, onboarding `/start/:token`, dashboard `/me/:token`. `/w/` is the unattributed workshop. Deactivating a creator (`status='inactive'` in the database) prevents new referral clicks and private-link access; already-earned attribution is retained. Owner-only access and encrypted storage do not replace a retention policy or the reviewed creator agreement.

## Verification

```sh
node --test test/
find . -path ./node_modules -prune -o -type f -name '*.js' -exec node --check {} \;
```

`test/index.js` makes the exact directory command work on Node 22. Unit tests cover encryption, token hashing, secrets/sessions, Stripe signatures, integer commission/refund arithmetic, the 90-day cutoff, last click, validation, honeypots and rate limiting. Integration tests run the real server against PostgreSQL, including migrations, encrypted storage, approval, referral cookies, registration, attendance, payments/refunds, onboarding and token revocation. Set `TEST_DATABASE_URL` to run against a temporary schema in your test database. When unset and `initdb`/`pg_ctl` are on PATH, the test creates and removes an isolated temporary PostgreSQL cluster with Unix-socket access and no TCP listener. PostgreSQL requires local shared-memory/socket permission. Without either option, only the database integration group is skipped explicitly; unit tests still run. No external GHL, Zoom or Stripe account is contacted by tests.

## Deploy

After configuring the database, required secrets, hooks and reviewed agreement:

```sh
railway up --service creator-army --ci
```

This implementation does not deploy or commit. Test the actual GHL messages, Zoom room delivery, Stripe charge metadata and fee expansion in your configured environment before inviting creators.
