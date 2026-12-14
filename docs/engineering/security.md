# Security

Inventory by name only. No value appears in this repository or in this page.

## Who can reach production

| Path | Who | What it gives | Control |
| --- | --- | --- | --- |
| Railway project `Brodie` | members of the Railway workspace `brodie-eaze's Projects` (the project API lists no project-level members, so access is workspace-wide) | everything: variables (all secrets), `railway ssh` into the app and Postgres containers, deploys, volumes, deletion | Railway account sign-in. Owner item: confirm the member list and that 2FA is on for each. |
| Operator machine with the Railway CLI logged in | whoever uses that machine | the same as above, from a terminal | machine login; the CLI token lives in `~/.railway/config.json` |
| GitHub `Brodie-Eaze/ai-distribution-creator-army` | collaborator `Brodie-Eaze` (admin), the only one. No deploy keys, no Actions secrets | source code. Not deploy: Railway is fed by `railway up`, not by GitHub | GitHub sign-in |
| Owner console `/admin` with `ADMIN_PASSWORD` | anyone with the password | the whole console: approve creators, see payout details, record payouts, change settings and integration keys | password; session cookie is an HMAC bound to the password, so changing the password signs everyone out; CSRF on every form |
| Staff sign-in `/admin` | invited staff (`staff` table), by Google sign-in or invite link | what their role and permissions allow (`team.js`) | owner invites and deactivates them in Settings, Team |
| MCP and ingest tokens (`connector_tokens`) | machines the owner issued a token to | scoped: `views:write`, `campaigns:read`, `submissions:read`, `submissions:review`, `kit:write` | stored as a hash; revoke in the console; per-token rate limits |
| Creator portal, iPhone app | creators | their own data only | password or magic link; tenant checks per request |
| Database network | only services inside the Railway project | full database | no public TCP proxy on either Postgres (private network only) |

## Secrets inventory

Railway variables on `creator-army` (live), names read 14 Dec 2026: `ADMIN_PASSWORD`, `DATABASE_URL`, `DATA_KEY`, `HMAC_KEY`, `GHL_HOOK`, `GHL_APPROVED_HOOK`, `GHL_INBOUND_SECRET`, `PUBLIC_URL`, `UPLOADS_DIR`, `WORKSHOP_URL`, plus Railway's own `RAILWAY_*`.
On `creator-army-demo`: `ADMIN_PASSWORD`, `DATABASE_URL`, `DATA_KEY`, `HMAC_KEY`, `DEMO_CREATOR_PASSWORD`, `DEMO_MODE`, `NEXT_WORKSHOP`, `PUBLIC_URL`, `UPLOADS_DIR`.

Not set on live although the code reads them: `STRIPE_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_SEAT_PRODUCT_IDS`, `GHL_WORKSHOP_HOOK`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `EXPO_ACCESS_TOKEN`, `MOBILE_AUTH_EMAIL_HOOK`. The Stripe three mean live records no sales (see [runbooks/stripe-webhooks-stopped.md](runbooks/stripe-webhooks-stopped.md)).

Stored encrypted in the database (`integrations.config_enc`, AES-256-GCM under `DATA_KEY`), entered in Settings, Apps: Zoom (client secret, webhook secret token), Postmark (server token, webhook password), Twilio (auth token), email webhook (signing secret), GoHighLevel (private integration token), Google sign-in (client secret). Also encrypted: outgoing webhook secrets, Slack URLs, social OAuth tokens, device tokens.

| Secret | Rotate | Effect and care |
| --- | --- | --- |
| `ADMIN_PASSWORD` | set a new value on the service; Railway redeploys | every owner session ends at once (sessions are bound to it) |
| `STRIPE_WEBHOOK_SECRET` | Stripe, Webhooks, endpoint, Roll secret (Stripe can keep the old one valid for a while); set the new value | events signed with the old secret fail with 400 after the switch; resend them |
| `STRIPE_SECRET_KEY` | create a restricted key with read access to charges and balance transactions only; set it; revoke the old one | the app only reads Stripe (`stripe.js` uses GET) |
| `GHL_INBOUND_SECRET` | new random value; update the `X-GHL-Secret` header in the GHL workflows | posts with the old header are refused (401) |
| `GHL_HOOK`, `GHL_APPROVED_HOOK`, `GHL_WORKSHOP_HOOK` | new inbound webhook trigger in GHL; set the new URL | the URL is the credential |
| Integration keys (Zoom, Postmark, Twilio, GHL token, Google) | roll in the provider; paste in Settings, Apps | takes effect on the next call; no redeploy |
| MCP and ingest tokens | revoke and reissue in the console | the old token stops at once |
| `DATABASE_URL` password | not exercised. Change the role password inside the Postgres container (`ALTER USER`) and the Postgres service's password variable together, then redeploy the app. Practise on demo first | a mismatch takes the app offline (503) until fixed |
| `DATA_KEY` | cannot be rotated today. Every `*_enc` column and the integration keys are encrypted with it and there is no key version or re-encrypt job | a leaked `DATA_KEY` plus a database copy exposes the encrypted PII. Building rotation (key id prefix, re-encrypt in batches) is an engineering item |
| `HMAC_KEY` | cannot be rotated today. Email, phone, IP and handle lookups, session signatures and message link tokens all use it | rotating it breaks sign-in lookups and dedupe until every `*_hmac` column is recomputed, which needs the plaintext. Engineering item |

## Personal data

Full column map: [docs/database/README.md](../database/README.md), "PII and how it is protected". Summary:

| Data | Tables | Protection |
| --- | --- | --- |
| Applicants and creators: name, email, phone, social links, answers | `applications`, `creators`, `contacts` | AES-256-GCM per column (`v2:` prefix, column name bound as AAD); email and phone also as HMAC for lookup |
| Workshop guests: name, email, phone, custom fields | `registrations`, `contacts`, `workshop_registrants` | same; Zoom join link encrypted |
| Payout details (bank or PayPal) | `creators.payout_details_enc`, `payout_requests` | encrypted, context bound to the creator row; only the last 3 digits in clear |
| Messages sent | `messages.payload_enc` | encrypted; recipient as HMAC |
| Staff | `staff` | email and profile encrypted |
| Visitors | `clicks`, `touches` | IP as HMAC; user agent in clear |
| Sessions and tokens | various `*_token_hash`, `password_hash` | hashed (scrypt for passwords) |
| Uploaded media and portfolios | volume `/data` | files on disk, not encrypted by the app; application portfolio files are served only to an admin session |

Free-text columns written by staff (`submissions.reason`, `payout_requests.cancel_reason` and similar) are plain text. Do not put personal details in them.

Retention: `mobile_requests` 24 h, `social_oauth_states` 1 h, `inbound_hook_seen` purged by age. Everything else is kept until erased. No automatic purge of clicks, events, jobs or messages.

Erasure: a creator's deletion request lands in the owner queue (`deletion_requests`); the owner runs "Erase their data" on the creator, which is refused while money is still owed. Workshop contacts are erased by `platform.contacts.forget`. Dumps taken before an erasure still hold the encrypted data until they age out (14 kept).

## Dependency audit (`npm audit`, 14 Dec 2026)

| Package tree | Dependencies | High | Critical | Moderate |
| --- | --- | --- | --- | --- |
| root (server) | 14 | 0 | 0 | 0 |
| `apps/mobile` | 1,429 | 0 | 0 | 25 |
| `apps/admin-portal/frontend/workflows` | 32 | 0 | 0 | 1 |

No high or critical findings, so nothing was changed. The moderates are build and test tooling (glob, minimatch and css-what under Expo, Jest and react-native-svg; esbuild's dev server). npm's only offered fixes are major downgrades (for example `expo@52`), which would break the app. None of them is in the server's runtime path; esbuild is only used to build `builder.js` and its dev server is never run in production.

## Threat model: money and webhook paths

| Path | Threat | Control in code | Gap |
| --- | --- | --- | --- |
| `POST /hooks/stripe` | forged sale or refund | HMAC-SHA256 signature with `STRIPE_WEBHOOK_SECRET`, 5 minute timestamp tolerance, constant-time compare; fails closed when the secret is unset | live has no secret, so no sales at all (fail closed, not open) |
| | replayed event | `stripe_events.id` primary key; `payments.stripe_charge_id` unique; advisory lock per charge | none found |
| | tampered amounts | amounts validated before any read; charge and fee re-read from Stripe when the key is set; seat product allowlist, unknown products held as `needs_review` | without `STRIPE_SECRET_KEY`, fees stay estimates (alert `ops-money-fee-pending`) |
| | large body | 1 MB limit on this route | none |
| Commission calculation | wrong rate or double commission | integer cents and basis points; one commission per sale (unique partial index); commission never above net (`db-check`, and the new page alert); refunds reverse in proportion | none found |
| | self-referral | creator's own purchase is flagged `self_referral` and held, or blocked, by owner setting | none found |
| `POST /hooks/ghl/registered` | forged sign-up to credit a creator | `X-GHL-Secret` header compared in constant time; unsigned posts are taken only for a fresh counted click and held for owner review, never credited; per-IP and per-click limits | GHL cannot always send the header (noted in code); held queue needs owner attention |
| `POST /hooks/ghl/attended` | forged attendance | secret header required | none found |
| `/hooks/zoom`, `/hooks/sms/*`, `/hooks/email/events` | forged provider events | Zoom signature and timestamp; Twilio `X-Twilio-Signature`; Postmark webhook password, all constant-time | none found |
| Payout details | redirecting a creator's money | change needs the creator's password when set, refused while a request is open, audited; a payout request stores a hash of the details and Mark paid refuses if they changed | owner sees details in the console; owner account compromise is the main risk |
| Mark paid / Pay all | double payment or wrong total | row locks; amount and the exact line set the owner saw must match; one open request per creator; paid needs a reference | records only; the bank transfer is manual |
| Audit trail | covering tracks | `admin_audit` and `config_changes` refuse UPDATE, DELETE, TRUNCATE (triggers) | a database superuser (anyone with Railway access) can drop the triggers |
| Owner console | stolen session, CSRF | HttpOnly, SameSite=Lax, Secure cookies; HMAC-signed sessions; CSRF token on every POST; rate limits on login and invites | single shared owner password, no 2FA on `/admin`. Engineering item |

## Owner items

1. Wire Stripe on live: `STRIPE_WEBHOOK_SECRET`, a restricted read-only `STRIPE_SECRET_KEY`, `STRIPE_SEAT_PRODUCT_IDS`; endpoint URL in Stripe.
2. Confirm Railway workspace members and 2FA; remove anyone who does not need production.
3. Store `DATA_KEY`, `HMAC_KEY`, `ADMIN_PASSWORD` in the password manager.
4. Decide whether to fund: `DATA_KEY` and `HMAC_KEY` rotation, and a second factor on the owner console.
