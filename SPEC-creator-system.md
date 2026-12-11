# Creator Army system, v1 build spec

Extend the existing site in this folder (zero-dependency `server.js`, static `index.html`, `base.css`, `base.js`, `apps.css`, `apps.js`, `img/`, `vid/`). It is live on Railway (service `creator-army`). Do not change the look or copy of `index.html` except where stated.

## Business rules (confirmed by the owner, do not change)
- A partner seat costs $6,997 AUD. A creator earns 5% of cash collected, net of payment fees, from each person they referred who starts as a partner. Every payment counts when it is collected (instalments included). Refunds reverse the matching commission.
- Credit window: 90 days from the creator link click. If someone clicked several creators' links, the most recent click inside the window wins (assumption, flag it in README).
- Workshops: registration is a GHL funnel, the live room is Zoom. Our page registers people and passes them to GHL, and GHL sends the Zoom link and reminders.
- Payouts are made by the owner by hand. Nothing in this system moves money.

## Stack
- Node 22, keep `server.js` zero-framework. One allowed dependency: `pg`. Add `DATABASE_URL` (Railway Postgres). Run idempotent SQL migrations at boot from `db/migrations/*.sql`.
- Env vars (document all in README, never hard-code): `DATABASE_URL`, `DATA_KEY` (32-byte hex for AES-256-GCM), `HMAC_KEY`, `ADMIN_PASSWORD`, `GHL_HOOK` (applications), `GHL_WORKSHOP_HOOK` (registrations), `GHL_APPROVED_HOOK` (approved creators), `GHL_INBOUND_SECRET` (shared secret for GHL calling us), `STRIPE_WEBHOOK_SECRET`, `STRIPE_SEAT_PRODUCT_IDS` (comma list), `DISCORD_INVITE`, `PUBLIC_URL`, `NEXT_WORKSHOP` (ISO datetime + label, optional).
- Every external relay must fail soft: if its env var is missing, store the row and return success to the user, log one line without personal data.

## Data and privacy
- Encrypt email, phone and names at rest with AES-256-GCM (`DATA_KEY`). Store `email_hmac` (HMAC-SHA256, lowercase trimmed email, `HMAC_KEY`) for lookups and matching.
- Store IP only as HMAC. Never log request bodies or personal fields.
- Tables (suggested): `applications`, `creators` (id, code unique, display_name, status, dashboard_token_hash, onboarding_token_hash, agreement_accepted_at, agreement_version, agreement_ip_hmac, checklist jsonb, created_at), `clicks` (creator_id, ts, ip_hmac, ua, utm jsonb, cookie_id), `registrations` (creator_id nullable, email_hmac, enc fields, ts, attended_at), `payments` (stripe ids unique, email_hmac, gross, fee, net, currency, ts, refunded_amount), `commissions` (payment_id, creator_id, amount, status pending|reversed|paid, ts).
- Tokens: 32 random bytes, base64url, only the SHA-256 hash is stored.

## Routes
1. `POST /api/apply` (exists): also store the application in `applications` before relaying.
2. `GET /c/:code`: log a click, set first-party cookie `ca_ref` = code (HttpOnly, SameSite=Lax, 90 days, last click wins), plus `ca_cid` random id. Redirect 302 to `/w/:code` keeping UTM params. Unknown or inactive code: redirect to `/w/`.
3. `GET /w/:code` and `/w/`: workshop landing page. Same visual language as `index.html` (black #0a0a0b, Inter, light headline weights, silver pill `.btn`, purple accent `#b49bff` used sparingly, no icons, no emoji, no eyebrow labels, no fake numbers, no income claims, no em or en dashes in copy). Content: headline about the free live workshop, "Shared by <creator display name>" when a creator is known, next workshop time from `NEXT_WORKSHOP` (hide if unset), short what-you-will-learn list written plainly and only from facts already on index.html, registration form (first name, last name, email, mobile, consent tick: "I agree to AI Distribution contacting me about the workshop by email and text."), honeypot field. Mobile first: 375px wide must look designed, tap targets 44px, inputs 16px+.
4. `POST /api/register`: validate, rate limit like `/api/apply`, attribute to creator from `ca_ref` cookie if the click is inside 90 days, else from the `:code` in the page, store, relay to `GHL_WORKSHOP_HOOK` with `creator_code` and `creator_name`, then show a thank-you state ("Check your email for the Zoom link.").
5. `POST /hooks/ghl/attended`: header `x-ghl-secret` must equal `GHL_INBOUND_SECRET` (constant-time compare). Body has email. Mark the latest matching registration attended.
6. `POST /hooks/stripe`: verify the `Stripe-Signature` header with `STRIPE_WEBHOOK_SECRET` (HMAC-SHA256 over `t.payload`, 5 minute tolerance, constant-time). Handle `charge.succeeded` (use `balance_transaction` fee and net when present in the event, else fee 0 and mark `fee_pending`), `charge.refunded`. Only count charges whose product is in `STRIPE_SEAT_PRODUCT_IDS` when metadata allows, else count all and flag in README. Idempotent on Stripe ids. Match by email HMAC to the most recent attributed click or registration inside 90 days before the payment; create a commission of 5% of net, rounded to cents. Refund: reverse proportionally.
7. `GET /admin` (password login, signed session cookie, 12h): list applications newest first with platform links; buttons Approve and Decline. Approve creates the creator with a code (lowercase handle-like slug plus 3 random chars), creates dashboard and onboarding tokens, relays to `GHL_APPROVED_HOOK` with email, first name, `link` (`PUBLIC_URL/c/<code>`), `dashboard_url`, `onboarding_url` so GHL sends the welcome email. Also a creators table (code, name, status, clicks, registrations, partners, commission pending). Button to reissue a creator's links.
8. `GET /start/:token`: onboarding, one page with steps that tick as done: (a) your link with copy button, (b) creator agreement from `content/agreement.md` with an accept tick (records time, version hash, IP HMAC). Put clear placeholder text marked "DRAFT, needs legal review" in that file, do not invent legal terms, (c) disclosure rules from `content/disclosure.md`: disclose every paid post with the platform's paid partnership label or #ad, no income or results claims, no fake urgency. Plain language, (d) join the Discord (`DISCORD_INVITE`, hidden if unset), (e) first-post checklist (stored per creator). Then a link to the dashboard.
9. `GET /me/:token`: creator dashboard. Real numbers only, for all time and last 30 days: link clicks, workshop registrations, attended, partners started, cash collected net, commission earned (pending, reversed). Their link with copy button. Empty state when zero: a plain sentence, never sample data. Same visual language, mobile first.

## Quality bar
- `node --test` suite in `test/`: commission math (5% of net, cents rounding, refund reversal), 90-day window and last-click rule, Stripe signature verify (good, bad, stale), token hashing and lookup, GHL secret check, honeypot and rate limit.
- `node --check` clean. No new dependency except `pg`.
- README: env vars, the three GHL workflows to create (application, workshop registration, approved creator welcome email) and the field names each receives, the GHL attended workflow that calls us, the Stripe webhook to add and its events, deploy command `railway up --service creator-army --ci`.
- Keep `server.js` readable. Split into `lib/*.js` modules if it passes ~300 lines.
