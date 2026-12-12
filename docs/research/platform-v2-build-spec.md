# Platform v2 build spec (Creator Army): workshops, funnels, tracking, workflows, notifications, partner API

Build packets for `/Users/Brodie/ai-distribution-creator-army/creator-portal-build`. Written 12 Dec 2026 from:
- `research/ghl/zoom.md` (cited Zoom), `research/ghl/funnels.md` (Funnels), `research/ghl/tracking.md` (Tracking), `research/ghl/workflows.md` (GHL-WF), `research/ghl/amala-workflow.md` (AMALA), `research/ghl/events.md` (Events), `research/ghl/integrations.md` (Integrations)
- `WHOP-TEARDOWN.md` section 5 (Whop build map)
- `research/content-rewards-build-spec.md` (CR spec, for house patterns already agreed)
- the app as it stands: `server.js`, `lib/*.js`, `lib/connectors/*`, `db/migrations/001` to `010`, `test/*`

Brodie's ask: when a creator comes on, they get a link to post; people sign up to workshops through it; the link tracks how many register and who. Stripe sales notify the creator and calculate their pay. Zoom meetings and workshops are set up inside the platform. GHL's funnel and landing page building, UTM and tracking, and workflows (AMALA style) come into this platform.

Ask coverage (where each part lands):

| Ask | Covered by |
|---|---|
| Creator gets a link to post when they come on | Existing `store.approve` plus `GHL_APPROVED_HOOK`; packet 0 emits `creator.approved` and packet 5 seeds the `welcome_creator` system workflow (5.4) so the app itself emails the link |
| Link tracks how many register | Existing link report; packet 5 adds an in-app "registration" notification per sign up |
| Link tracks who registered | Owner: always, through `/admin/contacts?creator=<id>` and the workshop detail (packets 1, 3). Creator: first name and last initial only, off until D5 |
| Stripe sale notifies the creator and calculates pay | Existing commission and payout maths; packet 5 notifications carry the computed amount and available date |
| Zoom meetings and workshops set up inside the platform | Packet 1 (create, register, remind, attendance). Joining happens in Zoom, not embedded (D13) |
| GHL funnels and landing pages | Packet 2 builder. GHL page content cannot be exported through GHL's public API (Funnels 4), so the current GHL workshop page is rebuilt by hand in the block builder |
| UTM and tracking | Packet 3 |
| Workflows, AMALA style | Packet 4 |
| Integrations and third party plugins | Packet 0 integrations page, packet 4 inbound and outbound webhooks, packet 6 partner API and GHL sync. Scope of "plugins" is D14 |

---

## 0. Ground rules for the builder

1. No invented figures. Every business number (capacity, reminder timing, attendance threshold, send window, caps, prices, rates) is entered by the owner. Code has no default for any of them; blank means the feature that needs it stays off. Engineering constants (timeouts, retry backoff, page sizes, body limits) are allowed, live as named constants in one place per module, and are listed in this spec so they can be reviewed.
2. Money stays where it is. `lib/payments.js` (`syncCommission`), `lib/rules.js` (`commission`, `refundReversal`, `WINDOW`, `HOLD`) and `lib/payouts.js` are the only code that decides who is credited and how much. Nothing in these packets changes attribution for money, commission maths, the 90 day window or the 14 day hold. New code reads money, it never writes it. The system never moves money.
3. House patterns. Plain `http` routing in `server.js`, `lib/*` modules, `transaction()` from `lib/db.js`, `fail(status, message)` from `lib/store.js`, `admin_audit` rows written inside the same transaction as the change (`hub.audit`). Every owner POST is checked with `checkCsrf(b, c.ca_admin)`, every creator POST with `checkCsrf(b, c.ca_creator)`. Machine endpoints use bearer tokens through `connectors.authenticate` and return 401 with an empty body on any auth failure.
4. PII first. Names, emails, phones, join links and message bodies are encrypted with `privacy.encrypt(value, context)`; lookups use HMACs (`privacy.email`, new `privacy.phone`). Secrets for Zoom, email, SMS and GHL are entered by the owner in encrypted settings fields, never in env, chat or logs, and are never sent back to the browser. Log lines carry no PII and no secret.
5. Tenant scope. This deploy has one tenant (AI Distribution). Scoping boundaries are: a creator session only ever reads rows where `creator_id` equals the session creator; a partner token only ever reads rows for creators who approved that partner app (packet 6); the owner console reads everything and audits every decrypt of a person's record. If a second brand ever shares this database, add a `tenant_id` column then; it is not built now.
6. UI rules. No KPI cards, stat tiles or boxed metric grids: numbers go in sentences, tables, or one hero figure with a chart under it. No green anywhere (success uses ink or the existing blue). No icons or emoji. No em or en dashes in UI copy. Text never wraps early (no narrow max widths). CSP stays strict: no inline `<script>` bodies, no `style=""` attributes, no `<style>` blocks. Dynamic sizing in builder canvases is set through the CSSOM (`el.style.transform = ...`), which CSP allows.
7. shadcn look. Console and hub screens reuse the existing `hub.css` components (8px radius buttons, pills, tables, hairlines), which already follow the shadcn anatomy. Public funnel pages get a new `funnel.css` with shadcn's zinc tokens on a light background (section 3.4 of packet 2). Marketing pages have no boxed cards and use light headline weights (300 to 400), hairline separators and the standard lifted button.
8. Every packet ships tests in `test/` wired through `test/index.js`, against a real Postgres, through `request` on the server, like `test/p0.test.js`. Fixture numbers live in tests only.
9. Body limits. `readBody` stays at 20,000 bytes except the routes listed per packet (builder saves, Zoom webhook), which get a route-specific limit the same way `/hooks/stripe` does today.

---

## 1. What already exists (do not rebuild)

| Capability | Where it lives | Notes for v2 |
|---|---|---|
| Creator code per approved creator | `creators.code`, `store.approve` (`lib/store.js`) | Slug from first platform handle plus 3 random chars |
| Main link `/c/:code` and per-platform, per-campaign links | `creator_links(label, source, campaign)`, `portal.createLink`, `lib/hub-views.js:39`, `lib/portal-views.js:133` | Link URL is `/c/:code?utm_source=<platform>&utm_campaign=<slug>`. Max 50 active links |
| Click tracking | `/c/:code` in `server.js:384`, `store.click`, `clicks(creator_id, cookie_id, ip_hmac, ua, utm jsonb, email_hmac)` | Sets `ca_ref` and `ca_cid` (43 char) cookies for 90 days. Redirects to `WORKSHOP_URL` (GHL) when set, else `/w/:code` |
| Built-in workshop page | `/w/:code`, `views.workshop` (`lib/views.js:16`), posts to `/api/register` | Date from `NEXT_WORKSHOP` env, Brisbane time |
| Registration with attribution | `store.register`: last click by `ca_cid` inside `WINDOW` (90 days) and matching `ca_ref`; else `suggested_creator_id` plus `needs_review` | Payload (name, email, phone, consent text, utm) encrypted in `registrations.payload_enc` |
| GHL registration webhook with utm | `POST /hooks/ghl/registered` (`server.js:190`) | No secret by design: credit only with a real 43 char click id; otherwise review queue. Reads `creator`, `cid` and utm from `page_url` |
| Relay to GHL | `lib/relay.js`, `GHL_HOOK`, `GHL_WORKSHOP_HOOK`, `GHL_APPROVED_HOOK`; resend queue at `/admin/queues` | |
| Attendance flag | `POST /hooks/ghl/attended` with `x-ghl-secret`, `store.attend` sets `registrations.attended_at` on the latest registration for that email | |
| Stripe webhook commissions | `/hooks/stripe`, `verifyStripe`, `handleStripe`, `syncCommission` (`lib/payments.js`) | Last touch (click with email or attributed registration) inside 90 days, rate in force at sale time (`creator_rate_changes`), refunds and disputes reverse or claw back, `needs_review` for unverified products, fee reconciliation every 15 minutes |
| 14 day hold | `COMMISSION_HOLD_DAYS`, `HOLD` (`lib/rules.js`), `payouts.commissionState` | Pending until 14 days after the sale, then available |
| Notification bell | `hub.notifications` (`lib/hub.js:303`) | Derived union over submissions, commissions, payouts, payout detail changes, announcements. 30 days, max 8 rows, no read state |
| Payouts | `lib/payouts.js`: `requestPayout`, `markPaid`, `cancel`, `payAll`, `settleClawbacks`, encrypted payout details | Manual: the owner pays outside the app and records a reference |
| Creator reporting | `portal.report` (links table, per-platform, daily chart, event feed, ledger CSV) | Counts only. Creators never see who registered |
| Encrypted secret settings for integrations | `connectors` table, `config_enc`, `lib/connectors/index.js` (`config`, `gaps`, `save` with blank-keeps and clear-removes) | Pattern to reuse for Zoom, email, SMS, GHL |
| Bearer tokens with scopes | `connector_tokens` (hash only, scopes, rotate, revoke), `connectors.authenticate` | Extended in packet 6 |
| Owner MCP | `/mcp`, `lib/mcp.js` | Untouched |
| Audit log | `admin_audit`, `hub.audit`, every `/admin/*` POST audited in `server.js:214` | |
| Schedulers | `lib/runtime.js`: config retry 30 s, fee reconcile 15 min, connector sweep checked every 60 s | v2 adds one more 60 s tick |

What is missing, and what these packets add: workshop records and Zoom, an in-app funnel and page builder, a touch model with first and last attribution, a workflow engine, stored notifications with read state and email or SMS, a partner API with signed webhooks, and a read-only GHL sync.

---

## Packet 0: Foundations (build first, used by every later packet)

Small shared plumbing so packets 1 to 6 do not each invent their own.

### 0.1 Migration `db/migrations/011-foundations.sql`

```sql
-- Owner settings for v2. No row means not set: the feature it drives stays off.
CREATE TABLE IF NOT EXISTS platform_settings (
  key text PRIMARY KEY CHECK (key IN ('timezone','owner_notify_email','registration_host',
    'creator_sees_registrant_names','privacy_url','terms_url','business_name',
    'quiet_start_hour','quiet_end_hour')),
  value text NOT NULL CHECK (length(value) <= 500),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Self-serve integrations. Secrets only inside config_enc (context 'integrations.config:<id>').
CREATE TABLE IF NOT EXISTS integrations (
  id text PRIMARY KEY CHECK (id IN ('zoom','email','sms','ghl')),
  enabled boolean NOT NULL DEFAULT false,
  config_enc text,
  status text NOT NULL DEFAULT 'unconfigured' CHECK (status IN ('unconfigured','ok','error','disabled')),
  last_ok_at timestamptz,
  last_error text CHECK (length(last_error) <= 300),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO integrations(id) VALUES ('zoom'),('email'),('sms'),('ghl') ON CONFLICT DO NOTHING;

-- One row per person, keyed by email. profile_enc = {first_name,last_name,email,phone} from the latest form.
CREATE TABLE IF NOT EXISTS contacts (
  id bigserial PRIMARY KEY,
  email_hmac text NOT NULL UNIQUE,
  phone_hmac text,
  profile_enc text NOT NULL,
  email_consent_at timestamptz,
  sms_consent_at timestamptz,
  consent_text text CHECK (length(consent_text) <= 400),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS contact_id bigint REFERENCES contacts(id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS contact_id bigint REFERENCES contacts(id);
CREATE INDEX IF NOT EXISTS registrations_contact ON registrations(contact_id, ts DESC);
CREATE INDEX IF NOT EXISTS payments_contact ON payments(contact_id, ts DESC);

-- Domain events. Written in the same transaction as the change. data holds ids, amounts and
-- currency only: never a name, email, phone, join link or message body.
CREATE TABLE IF NOT EXISTS events (
  id bigserial PRIMARY KEY,
  type text NOT NULL CHECK (type IN ('creator.approved','link.clicked','registration.created','attendance.recorded',
    'attendance.no_show','sale.created','commission.created','commission.reversed',
    'commission.available','payout.requested','payout.paid','inbound.received')),
  dedupe_key text NOT NULL UNIQUE CHECK (length(dedupe_key) <= 200),
  creator_id bigint REFERENCES creators(id),
  contact_id bigint REFERENCES contacts(id),
  data jsonb NOT NULL DEFAULT '{}',
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  workflows_done_at timestamptz,
  hooks_done_at timestamptz
);
CREATE INDEX IF NOT EXISTS events_workflows_pending ON events(id) WHERE workflows_done_at IS NULL;
CREATE INDEX IF NOT EXISTS events_hooks_pending ON events(id) WHERE hooks_done_at IS NULL;
CREATE INDEX IF NOT EXISTS events_contact ON events(contact_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS events_creator ON events(creator_id, occurred_at DESC);

-- Owner-written message templates. Merge fields only from the list in 0.4.
CREATE TABLE IF NOT EXISTS message_templates (
  id bigserial PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  channel text NOT NULL CHECK (channel IN ('email','sms')),
  subject text CHECK (length(subject) <= 200),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 10000),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (channel = 'sms' OR subject IS NOT NULL)
);

-- Outbox. Nothing sends directly; everything is queued here with an idempotency key.
CREATE TABLE IF NOT EXISTS messages (
  id bigserial PRIMARY KEY,
  channel text NOT NULL CHECK (channel IN ('email','sms')),
  audience text NOT NULL CHECK (audience IN ('contact','creator','owner')),
  contact_id bigint REFERENCES contacts(id),
  creator_id bigint REFERENCES creators(id),
  to_hmac text NOT NULL,
  payload_enc text NOT NULL,              -- {to, subject, body}
  marketing boolean NOT NULL,
  idempotency_key text NOT NULL UNIQUE CHECK (length(idempotency_key) <= 200),
  source text NOT NULL CHECK (source IN ('workshop','workflow','notification','owner')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed','suppressed','cancelled')),
  send_after timestamptz NOT NULL DEFAULT now(),
  attempts int NOT NULL DEFAULT 0,
  provider_ref text CHECK (length(provider_ref) <= 200),
  last_error text CHECK (length(last_error) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  CHECK ((audience = 'contact') = (contact_id IS NOT NULL)),
  CHECK ((audience = 'creator') = (creator_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS messages_due ON messages(send_after) WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS messages_contact ON messages(contact_id, created_at DESC);

CREATE TABLE IF NOT EXISTS suppressions (
  channel text NOT NULL CHECK (channel IN ('email','sms')),
  to_hmac text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('unsubscribed','stop','bounced','owner')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel, to_hmac)
);

-- Delayed work. data holds ids only.
CREATE TABLE IF NOT EXISTS jobs (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('zoom_register','zoom_report','ghl_sync')),
  key text NOT NULL UNIQUE CHECK (length(key) <= 200),
  run_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')),
  attempts int NOT NULL DEFAULT 0,
  data jsonb NOT NULL DEFAULT '{}',
  locked_at timestamptz,
  last_error text CHECK (length(last_error) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jobs_due ON jobs(run_at) WHERE status = 'queued';
```

Contacts backfill runs in JS at boot (it needs decrypt), as `upgradeContacts(pool, privacy)` in `lib/upgrade.js`, idempotent and under the existing advisory lock: for each registration with `contact_id IS NULL`, decrypt the payload, upsert the contact by `email_hmac` (latest registration wins for `profile_enc`), set `email_consent_at` and `sms_consent_at` to the registration time when `consent` is true (the stored consent text in `input.js` says "by email and text"), store `consent_text`. Then `UPDATE payments p SET contact_id=c.id FROM contacts c WHERE p.email_hmac=c.email_hmac AND p.contact_id IS NULL`. Record completion in `schema_migrations` as `contacts-v1`, the way `upgradePrivacy` records `privacy-v2`.

### 0.2 Code

| File | What |
|---|---|
| `lib/secret-config.js` | Lift `config()`, `gaps()` and the save loop out of `lib/connectors/index.js` into functions that take a table name from a fixed allowlist (`connectors`, `integrations`) and a field list. `lib/connectors/index.js` calls it; behaviour unchanged; existing connector tests must still pass. |
| `lib/integrations.js` | Registry of `zoom`, `email`, `sms`, `ghl` with their fields (packet sections give them), `list`, `save`, `toggle`, `test(id)`. Status rules copied from `statusFor`. |
| `lib/settings.js` | `get(pool)`, `save(pool, b)` for `platform_settings`, each key validated (timezone must be a valid `Intl` zone, hours 0 to 23, URLs https). |
| `lib/contacts.js` | `upsert(db, privacy, reg)` called inside `store.register`; `profile(store, id)` decrypt for the owner. |
| `lib/store.js` | Every registration path goes through `store.register` (`/api/register`, `/hooks/ghl/registered`, funnels, GHL sync), so the event lives there: inside its transaction, after `contacts.upsert`, emit `registration.created` (dedupe `reg:<registration_id>`, creator, contact, `{registration_id, workshop_id (null until packet 1 passes one), link_campaign, utm_source}`). `store.attend` (used by `/hooks/ghl/attended`) emits `attendance.recorded` (dedupe `att:ghl:<registration_id>`, `{registration_id}`) when it sets `attended_at` for the first time, so workshops run in GHL still drive workflows and notifications. `store.approve` emits `creator.approved` (dedupe `approved:<creator_id>`, creator, `{}`). None of these touch money. |
| `lib/events.js` | `emit(db, {type, dedupeKey, creatorId, contactId, data, occurredAt})`: `INSERT ... ON CONFLICT (dedupe_key) DO NOTHING`. Must be called with the transaction client of the change it describes. A `data` validator rejects keys named `email`, `phone`, `name`, `first_name`, `last_name`, `join_url`, `body`. |
| `lib/outbox.js` | `queue(db, {...})` (renders template, encrypts payload, `ON CONFLICT (idempotency_key) DO NOTHING`), `drain(system)` (claims due rows, checks suppressions, applies quiet hours to `marketing` rows, sends through the adapter, records result). |
| `lib/senders/email-webhook.js`, `lib/senders/email-<provider>.js`, `lib/senders/sms-twilio.js` | Adapter interface `send({to, subject, body}) -> {ref}`; throws `{retryable: true}` on 429 or 5xx and on network errors. |
| `lib/scheduler.js` | One `setInterval` of 60 s registered in `lib/runtime.js` (same pattern and `unref()` as the sweep timer). Each pass runs, each with its own in-flight guard: `jobs.run`, `outbox.drain`, and later `workflows.pass` (packet 4), `hooks.deliver` (packet 6), `commissionAvailableScan` (packet 5). |
| `lib/security.js` | Add `privacy.phone(v)` = HMAC purpose `phone` over the digits only. |
| `server.js` | `/admin/integrations`, `/admin/settings`, `/admin/templates`, `/u/:token`. Add `f` to the `system.ready` 503 regex (packet 2) now. |

Claiming, for every queue (`jobs`, `messages`, later `workflow_runs`, `webhook_deliveries`), so two Railway replicas never double run:

```sql
UPDATE jobs SET status='running', locked_at=now(), attempts=attempts+1, updated_at=now()
WHERE id IN (SELECT id FROM jobs WHERE status='queued' AND run_at<=now()
             ORDER BY run_at LIMIT 50 FOR UPDATE SKIP LOCKED)
RETURNING *;
```
A reaper in the same pass returns rows stuck in `running` or `sending` for more than 5 minutes to `queued`.

Engineering constants (in `lib/scheduler.js`): tick 60 s; claim batch 50; reaper 5 min; retry backoff 1, 5, 15, 60, 240 minutes; max attempts 6, then `failed` and an owner notification (packet 5) or an admin queue row before packet 5 ships. Outbound HTTP timeout 10 s, `redirect: 'error'`.

### 0.3 Email and SMS adapters

- `email-webhook`: posts `{channel:'email', to, subject, body, idempotency_key}` as JSON to an owner-set https URL, with `X-CA-Signature` (same scheme as packet 6). Lets the owner point sending at a new GHL inbound webhook workflow or any relay while D2 is open. Fields: `url` (required), `signing_secret` (secret, required).
- `email-<provider>`: the provider Brodie picks in D2. Fields: API key (secret), from address, from name. Plain text body only.
- `sms-twilio`: AMALA's SMS provider (AMALA section "What to reuse"). `POST https://api.twilio.com/2010-04-01/Accounts/{AccountSid}/Messages.json`, Basic auth `AccountSid:AuthToken`, form fields `To`, `Body`, and `MessagingServiceSid` or `From`. Fields: account SID, auth token (secret), messaging service SID or from number. Twilio error 21610 (recipient replied STOP) writes a `stop` suppression and marks the message `suppressed`.

Rules in `outbox.drain`: a suppressed `to_hmac` is never sent. SMS to a contact needs `contacts.sms_consent_at`; SMS to a creator needs `creators.sms_opt_in_at` (packet 5). Marketing emails get `{{unsubscribe_url}}` appended when the template does not include it. `GET /u/:token` shows a confirm page (link scanners must not unsubscribe anyone); `POST /u/:token` writes the suppression. The token is `signSession({role:'unsub', channel, to_hmac})` with the existing HMAC key.

Quiet hours: if both `quiet_start_hour` and `quiet_end_hour` are set, `marketing` messages due inside them move to the end hour in `timezone`. If either is blank there is no window.

### 0.4 Merge fields

`{{first_name}}`, `{{workshop_title}}`, `{{workshop_start}}` (formatted in `timezone`), `{{join_url}}`, `{{replay_url}}` (packet 1), `{{creator_name}}`, `{{creator_link}}` (`PUBLIC_URL/c/<code>`, public), `{{hub_url}}` (`PUBLIC_URL/hub`, the login page, never a bearer dashboard or onboarding token), `{{commission_amount}}`, `{{available_on}}`, `{{unsubscribe_url}}`. One regex fill, as AMALA's `fill` (AMALA "Trigger registry"). An unknown field fails template save with a 400 naming it. `{{join_url}}` and `{{replay_url}}` are only allowed in templates used for contacts registered to a workshop. A merge field with no value at send time (for example `{{replay_url}}` before the owner pastes one) fails that message as `failed` with `last_error` naming the field instead of sending a broken sentence.

### 0.5 Screens

- `/admin/integrations`: one table, one row per integration (name, status pill, last ok, last error) with the settings form expanding under the row, like `/admin/connectors`. Secret fields show "Set" or "Not set" with a "Clear" box. Buttons: "Save" (primary), "Test" (ghost). Zoom also shows the webhook URL to paste (`PUBLIC_URL/hooks/zoom`) and the event and scope list from packet 1.
- `/admin/settings`: one form, sections separated by hairlines: Program (timezone, business name, privacy URL, terms URL, owner notify email), Messages (quiet start hour, quiet end hour), Registration (host: `ghl` or `app`; creator sees registrant names).
- `/admin/templates`: table (name, channel, updated) and an edit form with the merge field list beside it as plain text.

### 0.6 Tests (`test/foundations.test.js`)

1. Integration secrets: saving stores ciphertext only; the page HTML never contains the secret; blank keeps; clear removes; `connectors` behaviour unchanged after the `secret-config.js` refactor (existing `test/connectors.test.js` passes untouched).
2. `events.emit` is idempotent on `dedupe_key`, and rejects PII keys in `data`.
3. Outbox: a duplicate idempotency key queues once; a suppressed recipient is never passed to the adapter; SMS without consent is refused; quiet hours move marketing rows and leave non-marketing rows alone; a retryable error backs off and a sixth failure marks `failed`.
4. Two scheduler passes in parallel (separate pool clients) never send one message twice.
5. `GET /u/:token` does not suppress; `POST` does; a tampered token gives 404.
6. Contacts backfill: idempotent, latest registration wins the profile, payments get `contact_id`.
7. Admin routes without the admin cookie redirect or 401; POSTs without CSRF give 403.
8. `registration.created` is emitted exactly once per registration on `/api/register` and `/hooks/ghl/registered`; `/hooks/ghl/attended` emits one `attendance.recorded` and none on a repeat call; `store.approve` emits one `creator.approved`; none of these change `commissions` (fixture compare).

### 0.7 Owner settings

Timezone, business name, privacy URL, terms URL, owner notify email, quiet hours (optional), registration host, creator sees registrant names (D5), email provider (D2) and its key, Twilio keys (optional).

---

## Packet 1: Workshops and Zoom

### 1.1 What it does

The owner creates a workshop in the console. The app creates the Zoom meeting or webinar through the owner's Server-to-Server OAuth app. People who arrive by a creator link pick a session on the registration page and register. Each registrant gets a personal Zoom join link (per-registrant `join_url`, Zoom 3.2). Zoom webhooks record joins; after the session the participant report is imported as the attendance record (Zoom 3.5: "Live webhooks give a fast first pass. The report is the record."). Owner-written reminders go out at owner-set offsets.

### 1.2 Zoom connector (integration `zoom`)

Fields, all entered by the owner on `/admin/integrations` (Zoom 1, "What goes into our self-serve encrypted fields"): Account ID, Client ID, Client Secret (secret), Webhook Secret Token (secret), Host user (email or user id used as `{userId}`).

Owner setup steps shown on the page, from Zoom 1: create a Server-to-Server OAuth app; copy Account ID, Client ID, Client Secret; on Feature turn on Event Subscriptions with endpoint `PUBLIC_URL/hooks/zoom`, subscribe to `meeting.started`, `meeting.ended`, `meeting.participant_joined`, `meeting.participant_left`, and the four `webinar.*` equivalents when webinars are used; copy the Secret Token; add scopes:

| Need | Scope |
|---|---|
| Create, read meeting | `meeting:write:meeting:admin`, `meeting:read:meeting:admin` |
| Add registrant | `meeting:write:registrant:admin` |
| Participant report | `report:read:list_meeting_participants:admin` |
| Participant events | `meeting:read:participant:admin` |
| Webinars (only if used) | `webinar:write:webinar:admin`, `webinar:write:registrant:admin`, `report:read:list_webinar_participants:admin`, `webinar:read:webinar:admin`, `webinar:read:participant:admin` |

`lib/zoom.js`:
- `token(system)`: `POST https://zoom.us/oauth/token` with Basic `base64(client_id:client_secret)`, body `grant_type=account_credentials&account_id=<id>`. Cache in memory until 60 s before `expires_in` (Zoom: one hour, no refresh token, new tokens do not invalidate old ones). Base URL from the response `api_url` plus `/v2`, else `https://api.zoom.us/v2`.
- `api(system, method, path, body)`: bearer token, 10 s timeout, `redirect: 'error'`. 429 throws `{retryable: true}` and reads a retry header only if one is present (Zoom does not document its name). 401 once clears the cached token and retries once.
- `createWorkshop(w)`: `POST /users/{userId}/meetings` with `type: 2` or `POST /users/{userId}/webinars` with `type: 5`; `topic`, `start_time` local `yyyy-MM-ddTHH:mm:ss` plus `timezone`, `duration`, `agenda`, `settings: { approval_type: 0, registrants_confirmation_email: w.zoom_sends_emails, registrants_email_notification: w.zoom_sends_emails }`. Store `id` as text (int64), `uuid`. Do not store `start_url`.
- `updateWorkshop(w)`: `PATCH /meetings/{id}` or `/webinars/{id}` with the same fields.
- `cancelWorkshop(w)`: `DELETE /meetings/{id}` or `/webinars/{id}`.
- `addRegistrant(w, {email, first_name, last_name})`: `POST /meetings/{id}/registrants` or `/webinars/{id}/registrants` with `auto_approve: true`. Keep `registrant_id` and `join_url`.
- `participants(w)`: `GET /report/meetings/{id}/participants?include_fields=registrant_id&page_size=<max>&next_page_token=` (or `/report/webinars/...`), follow `next_page_token` until empty. Encode a UUID that starts with `/` or contains `//` twice (Zoom 3.5).
- `startUrl(w)`: `GET /meetings/{id}` (or webinar), return `start_url` for a single redirect. Never stored or logged (Zoom 3.1: host-only, expires).
- Test button: token, then `GET /users/{hostUser}`; reports ok or the Zoom error code only.
- Webhook liveness: every verified `/hooks/zoom` request sets the `zoom` integration's `last_ok_at`. Zoom re-sends the validation challenge every 72 hours and disables the subscription after 6 failed revalidations (Zoom 4), so `/admin/integrations` shows "Last Zoom webhook" and the owner attention list flags Zoom when a workshop has `ended` with no `*.ended` webhook received (status set by the report job instead).

Known limits shown in the console help text (Zoom 3, 5, 6): registration needs a Licensed host; webinars need Pro plus the Webinar add-on; 100 creates or updates per host per UTC day; 4,999 registrants per meeting; 3 registration requests per day for the same registrant in the same session; reports need Pro or higher.

### 1.3 Migration `db/migrations/012-workshops.sql`

```sql
CREATE TABLE IF NOT EXISTS workshops (
  id bigserial PRIMARY KEY,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  agenda text NOT NULL DEFAULT '' CHECK (length(agenda) <= 2000),
  zoom_kind text NOT NULL CHECK (zoom_kind IN ('meeting','webinar')),
  starts_at timestamptz NOT NULL,
  timezone text NOT NULL CHECK (length(timezone) BETWEEN 1 AND 64),
  duration_minutes int NOT NULL CHECK (duration_minutes BETWEEN 1 AND 1440),
  capacity int CHECK (capacity BETWEEN 1 AND 4999),
  attended_min_minutes int CHECK (attended_min_minutes >= 0),
  zoom_sends_emails boolean NOT NULL,
  confirmation_template_id bigint REFERENCES message_templates(id),
  replay_url text CHECK (replay_url ~ '^https://' AND length(replay_url) <= 500),  -- owner pastes after the session; recordings are not pulled from Zoom
  registration_open boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','ended','cancelled')),
  zoom_id text CHECK (zoom_id ~ '^\d{1,20}$'),
  zoom_uuid text CHECK (length(zoom_uuid) <= 100),
  zoom_error text CHECK (length(zoom_error) <= 300),
  started_at timestamptz,
  ended_at timestamptz,
  report_imported_at timestamptz,
  report_error text CHECK (length(report_error) <= 300),
  unmatched_participants int CHECK (unmatched_participants >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status IN ('draft','cancelled') OR zoom_id IS NOT NULL),
  CHECK (NOT registration_open OR status = 'scheduled')
);
CREATE UNIQUE INDEX IF NOT EXISTS workshops_zoom ON workshops(zoom_kind, zoom_id) WHERE zoom_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS workshops_upcoming ON workshops(starts_at) WHERE status = 'scheduled';

CREATE TABLE IF NOT EXISTS workshop_registrants (
  id bigserial PRIMARY KEY,
  workshop_id bigint NOT NULL REFERENCES workshops(id),
  registration_id bigint NOT NULL REFERENCES registrations(id),
  contact_id bigint NOT NULL REFERENCES contacts(id),
  creator_id bigint REFERENCES creators(id),       -- copied from the registration
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','registered','failed','cancelled')),
  zoom_registrant_id text CHECK (length(zoom_registrant_id) <= 100),
  join_url_enc text,
  zoom_error text CHECK (length(zoom_error) <= 300),
  first_joined_at timestamptz,
  attended_seconds int CHECK (attended_seconds >= 0),
  outcome text CHECK (outcome IN ('attended','no_show')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workshop_id, contact_id),
  CHECK ((status = 'registered') = (zoom_registrant_id IS NOT NULL AND join_url_enc IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS workshop_registrants_zoom ON workshop_registrants(workshop_id, zoom_registrant_id) WHERE zoom_registrant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS workshop_registrants_creator ON workshop_registrants(creator_id, created_at DESC);

CREATE TABLE IF NOT EXISTS workshop_reminders (
  id bigserial PRIMARY KEY,
  workshop_id bigint NOT NULL REFERENCES workshops(id),
  channel text NOT NULL CHECK (channel IN ('email','sms')),
  template_id bigint NOT NULL REFERENCES message_templates(id),
  minutes_before int NOT NULL CHECK (minutes_before >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workshop_id, channel, minutes_before)
);

-- Webhook replay guard: sha256 of the raw body.
CREATE TABLE IF NOT EXISTS zoom_events (
  id text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{64}$'),
  event text NOT NULL CHECK (length(event) <= 80),
  received_at timestamptz NOT NULL DEFAULT now()
);
```

`join_url_enc` uses context `workshop_registrants.join_url`. A per-registrant join link is a bearer link and is treated as PII.

### 1.4 Registration flow

1. Visitor clicks `/c/:code` (existing click record and cookies).
2. Where they land depends on `registration_host`: `ghl` with `WORKSHOP_URL` set keeps today's redirect; `app` sends them to `/w/:code` (or to the link's funnel once packet 2 ships). If the setting is blank, today's behaviour stays: `WORKSHOP_URL` set means GHL.
3. `/w/:code` lists workshops with `registration_open` and `starts_at > now()` and room left, as radio rows: title, local date and time in the workshop's timezone, kind. No open workshop: the page says "No sessions are open right now. Check back soon." and shows no form. `NEXT_WORKSHOP` env stays as the fallback text only when packet 1 has no scheduled workshop.
4. The form posts to `/api/register` with the existing fields plus `workshop_id`. `submissionGuard`, honeypot and `validRegistration` unchanged.
5. One transaction: lock the workshop row `FOR UPDATE`; refuse if not open, started, or full (count of `pending` plus `registered` against `capacity`; blank capacity means only Zoom's cap applies); `store.register(..., {workshopId})` (existing attribution unchanged; it upserts the contact and emits `registration.created` with `workshop_id` set, Packet 0.2); insert `workshop_registrants` (`pending`).
6. If the contact is already on this workshop (`UNIQUE (workshop_id, contact_id)`), do not show any join link in the response. Queue a resend of their confirmation (idempotency key `resend:<registrant_id>:<utc date>`, so at most one a day) and show "You are already registered. We have emailed your join link again." Showing a stored join link to whoever types an email would leak it.
7. After commit, call `zoom.addRegistrant` with an 8 s budget. Success: status `registered`, store id and encrypted join link, queue the confirmation (template on the workshop, key `confirm:<registrant_id>`) unless the workshop has no confirmation template. Failure: leave `pending`, insert job `zoom_register` key `zr:<registrant_id>`. Zoom 3043 (meeting full), 3038 (webinar over) or, for webinars only, 3000 (Zoom uses 3000 for "attendee limit reached" on webinars and for "cannot access meeting info" on meetings, Zoom 3.2 and 3.4): status `failed` with the code, show the visitor "That session is full. Pick another one." and keep the registration.
8. The thanks page shows the join link when step 7 succeeded in this request, else "Your join link is on its way by email."

GHL path: `/hooks/ghl/registered` registers into Zoom only when the request carries `x-ghl-secret` equal to `GHL_INBOUND_SECRET` and a numeric `workshop_id`. Without the secret it behaves exactly as today and never touches Zoom, because an unauthenticated hook must not be able to spend the host's Zoom registration limits. GHL has no way to know our workshop ids, so the owner workshop detail page shows the workshop id and the exact webhook body and header to paste into the GHL workflow's Custom Webhook action (field names only, no values filled in).

### 1.5 Zoom webhooks `POST /hooks/zoom`

1. Route-specific body limit 65,536 bytes. Raw bytes kept.
2. Verify every request: `x-zm-request-timestamp` must be digits within 300 s of now (our choice, the same window as Stripe and ingest; Zoom does not state one), and `x-zm-signature` must equal `'v0=' + HMAC_SHA256(secret, 'v0:' + ts + ':' + rawBody)` compared with `secretEqual`. Failure: 401, empty body. The one exception is the validation challenge, because the research does not confirm Zoom signs it: an `endpoint.url_validation` request without signature headers is answered only when `plainToken` matches `^[A-Za-z0-9_-]{1,128}$`. Every signed message starts with `v0:` and contains colons, so an HMAC of a colon-free token can never be replayed as a signature. A challenge that carries signature headers must verify like any other event.
3. `endpoint.url_validation`: reply 200 `{plainToken, encryptedToken: HMAC_SHA256(secret, plainToken) hex}`.
4. Replay guard: insert `sha256(rawBody)` into `zoom_events`; a duplicate returns 200 and does nothing.
5. Find the workshop by `(zoom_kind, payload.object.id)`. Unknown: 200, nothing stored.
6. `*.started`: set `started_at`. `*.participant_joined`: if `participant.registrant_id` matches a registrant, set `first_joined_at = COALESCE(first_joined_at, join_time)`. Store nothing for unmatched joins. Waiting room and breakout events are separate event names and are not subscribed (Zoom 4).
7. `*.ended`: set `ended_at`, `status='ended'`, `registration_open=false`; insert `zoom_report` jobs at end plus 5, 20 and 60 minutes (keys `zrep:<workshop>:1..3`). These delays copy Zoom's own webhook retry cadence (Zoom 4, "Retries").
8. Reply 200 within Zoom's 3 s limit: the handler only writes small rows; the report pull happens in jobs.

### 1.6 Attendance import (`zoom_report` job)

1. Skip if `report_imported_at` is set and the job is not a manual re-import.
2. Pull all report rows. If any row has `duration` 0, throw retryable (Zoom 3.5: zero means called too early).
3. Sum `duration` seconds per `registrant_id`. Count distinct `user_id` values on rows without a matching registrant into `unmatched_participants`. The host (and webinar panelists) have no registrant id and land here, so the console labels the figure "joined without registering, host included". Keep no names or emails from the report.
4. One transaction: for each `registered` registrant, `attended_seconds = sum`, `outcome = 'attended'` when the sum is above zero and at least `attended_min_minutes * 60` (blank threshold means any time counts), else `'no_show'`. For attended rows also set `registrations.attended_at = COALESCE(attended_at, first_joined_at, workshops.ended_at)` so existing metrics, leaderboard and creator reports count them with no other change. Emit `attendance.recorded` (dedupe `att:attended:<registrant_id>`) or `attendance.no_show` (dedupe `att:no_show:<registrant_id>`). Set `report_imported_at`.
5. After the third failed attempt set `report_error` and show the workshop in the owner attention list with "Import attendance" (manual re-import, audited).
6. Re-import recomputes outcomes. A change from no-show to attended emits `attendance.recorded` (its dedupe key differs); `attended_at` is never cleared.

`/hooks/ghl/attended` stays as it is for workshops run outside the app.

### 1.7 Reminders

Each scheduler pass, for each reminder of a `scheduled` workshop whose due time (`starts_at - minutes_before`) has passed and whose workshop has not started, queue one message per `registered` registrant whose `created_at` is at or before the due time, key `rem:<reminder_id>:<registrant_id>`. Registrants who join after a reminder's due time do not get that reminder. Editing the start time or reminders needs no requeue because nothing is queued early. Cancelling a workshop sets queued `workshop` messages to `cancelled`. Reminders are `marketing = false` (the person asked for the session) and still respect suppressions.

### 1.8 Routes

| Method and path | Who | What |
|---|---|---|
| GET `/admin/workshops` | owner | Table: title, starts (workshop timezone), kind, status, registered, attended, no-show, unmatched |
| GET `/admin/workshops/new`, `/admin/workshops/:id` | owner | Form and detail |
| POST `/admin/workshops/save`, `/admin/workshops/:id/save` | owner | Draft save; on a `scheduled` workshop also `zoom.updateWorkshop`. Changing `starts_at` when registrants exist needs `confirm=on`; the page says registrants are told by Zoom only when "Zoom sends its own emails" is yes, otherwise the owner tells them. `replay_url` can be set at any status |
| POST `/admin/workshops/:id/schedule` | owner | Validates, creates the Zoom meeting or webinar, sets `scheduled` |
| POST `/admin/workshops/:id/open`, `/close` | owner | Toggle `registration_open` |
| POST `/admin/workshops/:id/cancel` | owner | Needs `confirm=on`; `zoom.cancelWorkshop`; `cancelled`; cancels queued messages |
| POST `/admin/workshops/:id/start` | owner | Fetches a fresh `start_url` and 303-redirects to it. Audited. Never rendered into HTML |
| POST `/admin/workshops/:id/import` | owner | Manual attendance import job |
| POST `/admin/workshops/:id/reminders/save`, `/reminders/:rid/delete` | owner | Reminder rows |
| POST `/admin/workshop-registrants/:id/retry` | owner | Re-queue `zoom_register` for a `pending` or `failed` row |
| GET `/w/:code`, `/w` | public | Session picker and form |
| POST `/api/register` | public | Adds `workshop_id` |
| POST `/hooks/zoom` | Zoom | 1.5 |
| GET `/hub/links` | creator | Adds "People on your link" (1.9) when the owner allows it |

### 1.9 Screens

- Owner workshop form: one page, hairline sections Details (title, agenda, kind), Time (date, time, timezone select, duration), Registration (capacity, attended threshold in minutes, Zoom sends its own emails yes or no, confirmation template), Reminders (rows: channel, template, minutes before; "Add reminder" ghost button). Every number field starts empty and shows its unit. Primary action "Save draft", then "Schedule on Zoom" as the confirm step with missing fields listed in plain text.
- Owner workshop detail: workshop id and the GHL webhook body (1.4), a "Replay link" field, summary sentence ("42 registered, 30 attended, 9 no-shows, 3 joined without registering, host included." built from real counts), registrants table (name and email decrypted for the owner, creator, status, joined, minutes attended, outcome), the attention line when Zoom or the report failed. Opening the page writes an audit row `workshop registrants view`.
- Creator "People on your link" (only when `creator_sees_registrant_names` is `on`): table of first name plus last initial, workshop date, outcome. Never email or phone. Filtered by `workshop_registrants.creator_id = session creator`. When the setting is off the section shows counts only, as today.

### 1.10 Tests (`test/workshops.test.js`, Zoom stubbed through an injected `fetch`)

Security
1. Webhook: a missing, wrong or stale (over 300 s) signature gives 401 and stores nothing. A signed challenge gets the correct `encryptedToken`; a challenge with wrong signature headers gives 401; an unsigned challenge whose `plainToken` contains `:` or is over 128 chars gives 401. A replayed body is a no-op. A verified request updates the Zoom `last_ok_at`.
1a. `/hooks/ghl/attended` emits one `attendance.recorded` per registration; every registration path (`/api/register`, GHL hook, funnel, sync) emits exactly one `registration.created`.
2. The Zoom token request sends Basic auth and the account id in the body; no secret appears in any log line, error text, or the integrations page.
3. `start_url` never appears in any rendered HTML or database row; the start route needs the admin cookie and CSRF.
4. `/hooks/ghl/registered` without the secret never calls Zoom.

IDOR and privacy
5. Creator B's "People on your link" never lists A's registrants; with the setting off no names render at all; email and phone never render to a creator.
6. Typing an already-registered email never shows a join link in the response.
7. Join links are stored encrypted; the plaintext does not appear in `workshop_registrants`.

Flow
8. Capacity: parallel registrations past capacity give exactly `capacity` rows; the rest are told the session is full.
9. Zoom failure leaves `pending` plus a job; the job succeeds later and the confirmation is queued once.
10. Reminders: queued once per registrant even across parallel passes; a late registrant skips past-due reminders; nothing queues after start; a cancel cancels queued ones.
11. Report import: rows summed per registrant across rejoins; zero-duration rows retry; threshold applied; blank threshold means any time counts; `registrations.attended_at` set; events emitted once; re-import flips no-show to attended and emits once.

Money
12. A registration made through a workshop then a Stripe sale credits the same creator with the same commission as before packet 1 (regression against `test/p0.test.js` fixtures).

### 1.11 Owner settings

Zoom fields (1.2) and event subscriptions; per workshop: title, kind, start, timezone, duration, capacity (optional), attended threshold (optional), Zoom emails yes or no, confirmation template, reminders; registration host; creator sees registrant names (D5); message templates.

---

## Packet 2: Funnels and landing page builder

### 2.1 What it does

The owner builds funnels in the console: a funnel has ordered steps, each step has one or more variants (split test), each variant is a list of blocks chosen from a fixed library. Publishing renders server-side HTML at `/f/:slug` and `/f/:slug/:step`. Creator links can point at a funnel, so each creator gets a tracked version of the same page. Page analytics are tables.

This copies GHL's model (Funnels 1.1: Funnel, Step, Page, control and variation pages under one step) without GHL's free-form canvas. A fixed block library keeps CSP strict and pages consistent.

No import from GHL: GHL's public API has no endpoint that reads page content, creates funnels or publishes (Funnels 4). The current GHL workshop page (`WORKSHOP_URL`) is rebuilt by hand in this builder; until then `registration_host = ghl` keeps sending people to it.

### 2.2 Migration `db/migrations/013-funnels.sql`

```sql
CREATE TABLE IF NOT EXISTS funnels (
  id bigserial PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  creators_can_link boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS funnel_steps (
  id bigserial PRIMARY KEY,
  funnel_id bigint NOT NULL REFERENCES funnels(id),
  position int NOT NULL CHECK (position >= 0),
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$'),
  kind text NOT NULL CHECK (kind IN ('page','thank_you')),
  deleted_at timestamptz,
  UNIQUE (funnel_id, slug),
  UNIQUE (funnel_id, position)
);
CREATE TABLE IF NOT EXISTS funnel_variants (
  id bigserial PRIMARY KEY,
  step_id bigint NOT NULL REFERENCES funnel_steps(id),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  weight int NOT NULL DEFAULT 0 CHECK (weight BETWEEN 0 AND 100),
  draft jsonb NOT NULL DEFAULT '{"blocks":[]}',
  published_version_id bigint,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS funnel_versions (
  id bigserial PRIMARY KEY,
  variant_id bigint NOT NULL REFERENCES funnel_variants(id),
  content jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE funnel_variants ADD CONSTRAINT funnel_variants_published FOREIGN KEY (published_version_id) REFERENCES funnel_versions(id);

CREATE TABLE IF NOT EXISTS funnel_views (
  id bigserial PRIMARY KEY,
  funnel_id bigint NOT NULL REFERENCES funnels(id),
  step_id bigint NOT NULL REFERENCES funnel_steps(id),
  variant_id bigint NOT NULL REFERENCES funnel_variants(id),
  cookie_id text NOT NULL CHECK (cookie_id ~ '^[\w-]{43}$'),
  creator_id bigint REFERENCES creators(id),
  link_id bigint REFERENCES creator_links(id),
  ts timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS funnel_views_variant ON funnel_views(variant_id, ts);
CREATE INDEX IF NOT EXISTS funnel_views_cookie ON funnel_views(cookie_id, ts DESC);

ALTER TABLE registrations ADD COLUMN IF NOT EXISTS funnel_variant_id bigint REFERENCES funnel_variants(id);
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS funnel_id bigint REFERENCES funnels(id);

ALTER TABLE platform_settings DROP CONSTRAINT platform_settings_key_check;
ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_key_check CHECK (key IN ('timezone','owner_notify_email',
  'registration_host','creator_sees_registrant_names','privacy_url','terms_url','business_name',
  'quiet_start_hour','quiet_end_hour','default_funnel_id'));
```

Every published version is kept (no cap). Drafts autosave over `funnel_variants.draft`.

### 2.3 Block library (fixed)

Content shape: `{ "seo": { "title", "description", "share_image" }, "blocks": [ { "id": "<[\w-]{1,40}>", "type": "<type>", "tone": "plain"|"muted", "align": "left"|"center", ...fields } ] }`. At most 40 blocks per variant (engineering limit). Unknown types or fields fail validation with the block id and field named.

Page meta (`seo`): `title` (required to publish, 70), `description` (optional, 200), `share_image` (optional https URL, 500). Rendered as `<title>`, `<meta name="description">`, and `og:title`, `og:description`, `og:image`. A step without a title cannot be published, so no page goes live untitled. Thank-you steps also render `<meta name="robots" content="noindex">`.

| Type | Fields (limits) | Renders as |
|---|---|---|
| `hero` | `eyebrow` (60, plain text, no pill), `heading` (120), `subheading` (300), `button_label` (40), `button_target` `form` or `next_step`, `media` `none`, `image` or `video` with the image or video fields | Light weight headline (300 to 400), lifted primary button |
| `text` | `heading` (120, optional), `body` (4,000, plain paragraphs split on blank lines) | Paragraphs, full container width |
| `list` | `heading` (120), `items` (1 to 12, each 200) | Numbered lines, hairline between rows. No dot bullets |
| `video` | `provider` `youtube`, `loom` or `vimeo`; `video_id` validated per provider (`^[\w-]{6,20}$` YouTube, `^[a-f0-9]{32}$` Loom, `^\d{1,12}$` Vimeo) | Iframe to `youtube-nocookie.com`, `loom.com/embed` or `player.vimeo.com` only (already in `frame-src`) |
| `image` | `src` (https URL, 500), `alt` (required, 200), `width` and `height` (required integers 1 to 4000, the image's pixel size) | `<img>` with those width and height attributes (prevents layout shift without inline styles) |
| `faq` | `items` (1 to 20, `q` 200, `a` 1,000) | `<details>` rows separated by hairlines |
| `quote` | `text` (500), `source` (required, 80) | Plain quote with the source line. The source is required so no quote renders unattributed |
| `countdown` | `to` `next_workshop` | Static date text; `funnel.js` updates it to a countdown. Hidden when no workshop is open |
| `form` | `button_label` (40), `show_sessions` bool, `success` `next_step` | The existing registration fields (first name, last name, email, phone, consent with the fixed consent text from `input.js`), the session picker from packet 1 when `show_sessions`, honeypot `company` |
| `join_link` | `heading` (120) | Only allowed on `thank_you` steps. Shows the visitor's own join link (2.6) or "Your join link is on its way by email." |
| `footer` | none | Business name, privacy and terms links from settings |

Merge field `{{creator_name}}` is allowed in `hero.heading`, `hero.subheading` and `text.body`. It renders the creator's display name only when the visitor arrived through that creator's link (verified `ca_ref` plus a click inside the window, the same check `store.register` uses), else the whole sentence containing it is dropped. Everything is HTML-escaped; class names come from a fixed map; no owner string ever reaches an attribute other than `href` for validated https URLs, `src` for validated image URLs, and `alt`.

### 2.4 Look (`funnel.css`, static, served from `PUBLIC`)

shadcn zinc tokens on light: background `#ffffff`, foreground `#09090b`, muted `#f4f4f5`, muted foreground `#71717a`, border `#e4e4e7`, primary the existing `--blue` `#185beb`, radius 0.5rem, Inter. Headlines 300 to 400 weight. Sections separated by 1px hairlines, never boxed cards. Buttons use the standard lifted look (silver face, soft shadow, hover lift and glow, pressed state on active). Inputs follow shadcn input anatomy (1px border, ring on focus). No green: valid states use ink, errors the existing danger red. One column, container width set by the layout, no narrow `ch` max widths.

`funnel.js` (static): countdown, client-side form validation mirroring `validRegistration`, nothing else. No third-party scripts. CSP for `/f/*`: the existing `send()` header plus `img-src 'self' data: https:` and the existing frame allowlist.

### 2.5 Serving and split tests

1. `GET /f/:slug` serves step position 0; `GET /f/:slug/:step` a named step. Only `published` funnels with a published version; anything else 404. `HEAD` supported. `Cache-Control: no-store`.
2. Visitor cookie: reuse `ca_cid` (same 43 char format, 90 days). Set it on the first funnel view when absent.
3. Variant choice: active variants (not archived, with a published version, weight above zero). One variant: serve it. Several: `bucket = parseInt(sha256(cookie_id + ':' + step_id).slice(0, 8), 16) % 100`, walk the variants ordered by id, pick the first whose running weight exceeds the bucket. Same visitor, same variant while weights stay the same. No redirect: the variant is served at the step URL (GHL redirects to a variant path, which Funnels 3.4 notes can trip ad review).
4. Write a `funnel_views` row per view with variant, creator and link when the visitor's `ca_ref` and click verify.
5. Publish validates that active weights total 100 when there are two or more variants.
6. "Declare winner" sets the winner to 100 and archives the others. Nothing is automatic and the console makes no significance claim.

### 2.6 Forms and the thank-you step

1. `POST /f/:slug/:step/register`: same guard and validation as `/api/register`, plus `workshop_id` when the form shows sessions, plus `funnel_variant_id` written to the registration. Uses the packet 1 registration function, so attribution, contacts, events, Zoom and reminders are identical. A `form` block with `show_sessions` false registers without a workshop (as `/api/register` does today when no workshop is open), so a funnel can collect sign ups before sessions are scheduled.
2. On success, set cookie `ca_join` (signed with `signSession`, role `join`, registrant id, 30 minute expiry, HttpOnly, SameSite Lax, Path `/f`) and 303 to the next step.
3. The `join_link` block decrypts and shows the join link only when `ca_join` verifies and names a registrant created in this browser's session. The link never goes in a URL.

### 2.7 Per-creator tracked versions

- `creator_links.funnel_id`: when a creator creates a link in `/hub/links` they may pick a destination from funnels that are `published` and `creators_can_link`. Blank means the default (`default_funnel_id` setting, else today's behaviour).
- `/c/:code` keeps logging the click exactly as today, then redirects to `/f/<slug>?<utm params>` when the link (matched by `utm_campaign`) or the default points at a funnel. Every registration still needs the click for credit, so no funnel URL can be used to claim credit without a click.
- The owner can preview a funnel as a creator: `/admin/funnels/:id/preview?creator=<id>` renders `{{creator_name}}` for that creator, behind the admin cookie.

### 2.8 Analytics

`/admin/funnels/:id` shows one table per step, one row per variant, over a period selector (7, 30, 90 days, all, matching `portal.period`): views, unique visitors (distinct `cookie_id`), registrations (rows with that `funnel_variant_id`), registration rate (registrations over unique visitors, as GHL defines opt-in rate in Funnels 2.7), attended, seats (payments with `status='seat'` whose contact's latest registration before the payment came from that variant). A second table groups the same columns by creator. No tiles.

### 2.9 Builder

- `/admin/funnels`: table (name, slug, status, steps, views 30 days, registrations 30 days, updated). Primary "New funnel".
- `/admin/funnels/:id`: steps table with reorder (up, down), add step (slug, kind), variants per step (add, duplicate, weight, archive), "Publish", settings (name, slug, creators can link).
- `/admin/funnels/:id/variants/:vid/edit`: two columns. Left: the block list with move up, move down, duplicate, remove, and "Add block" (a select of the library). Right: the form for the selected block, generated from the block schema in `lib/funnel-blocks.js` (served to the page as JSON at `/admin/funnels/blocks.json`). Saves are debounced and sent as JSON with the CSRF token to `POST /admin/funnels/:id/variants/:vid/draft` (route body limit 200,000 bytes). Validation errors come back per block and show beside the block. "Preview" opens `/admin/funnels/:id/variants/:vid/preview` in a new tab (the page cannot be framed: `frame-ancestors 'none'`). "Publish" creates a version. "Versions" lists published versions with "Restore to draft".
- Code: `lib/funnels.js` (CRUD, publish, analytics), `lib/funnel-blocks.js` (schema and `validate`), `lib/funnel-render.js` (pure `render(content, ctx) -> html`), `builder.js` and `funnel.js` static files.

### 2.10 Tests (`test/funnels.test.js`)

Security
1. Every text field of every block, given `<script>`, `"><img onerror>`, `javascript:` URLs and `{{` injection, renders escaped; image `src` and video ids outside the validators are refused at save.
2. Rendered pages contain no `style=` attribute, no `<style>`, and no `<script>` without `src`; the CSP header is present on `/f/*`.
3. Draft and archived funnels, unpublished variants and deleted steps return 404.
4. Builder routes need the admin cookie and CSRF; a JSON save over the route limit gives 413; over 40 blocks gives 400.
5. `ca_join` forged, expired or naming another registrant shows no join link.

IDOR
6. A creator cannot set `funnel_id` to a funnel that is unpublished or not `creators_can_link` (400), and cannot edit another creator's link (404, existing rule).
7. `{{creator_name}}` never renders a creator name from a bare `ca_ref` cookie without a verified click.

Split and analytics
8. Bucketing is deterministic per cookie and step; over a fixed set of synthetic cookies the split follows the weights; publish refuses weights that do not total 100.
9. Analytics counts match hand-counted fixture rows per variant and per creator.

Money
10. A registration through a funnel then a Stripe sale credits the same creator and commission as the `/w` path; `funnel_variant_id` changes nothing in `payments` or `commissions`.

### 2.11 Owner settings

Default funnel, business name, privacy and terms URLs (footer), per funnel: name, slug, creators can link, steps, variants and weights, block content.

---

## Packet 3: Tracking and attribution

### 3.1 What it does

Every visit that carries tracking information becomes a touch. Every contact, registration and sale gets a first touch and a last touch. The owner sees a per-contact timeline. Field names match GHL's `attributionSource` so data moves between the two without mapping.

Money rule unchanged: commission credit still comes only from `syncCommission` (last click or registration by the same creator inside 90 days). Touches are for reporting and workflows. A test proves commissions are identical with touches present or absent.

### 3.2 Migration `db/migrations/014-tracking.sql`

```sql
CREATE TABLE IF NOT EXISTS touches (
  id bigserial PRIMARY KEY,
  cookie_id text CHECK (cookie_id ~ '^[\w-]{43}$'),
  contact_id bigint REFERENCES contacts(id),
  kind text NOT NULL CHECK (kind IN ('link','funnel','form','ghl')),
  creator_id bigint REFERENCES creators(id),
  link_id bigint REFERENCES creator_links(id),
  click_id bigint REFERENCES clicks(id),
  funnel_view_id bigint REFERENCES funnel_views(id),
  medium text NOT NULL CHECK (medium IN ('creator_link','funnel','workshop_page','ghl_form')),
  medium_id text CHECK (length(medium_id) <= 100),
  url text NOT NULL CHECK (length(url) <= 2000),
  referrer text CHECK (length(referrer) <= 500),
  utm_source text CHECK (length(utm_source) <= 200),
  utm_medium text CHECK (length(utm_medium) <= 200),
  utm_campaign text CHECK (length(utm_campaign) <= 200),
  utm_content text CHECK (length(utm_content) <= 200),
  utm_term text CHECK (length(utm_term) <= 200),
  utm_matchtype text CHECK (length(utm_matchtype) <= 50),
  campaign_id text CHECK (length(campaign_id) <= 100),
  ad_group_id text CHECK (length(ad_group_id) <= 100),
  ad_id text CHECK (length(ad_id) <= 100),
  fbclid text CHECK (length(fbclid) <= 500),
  gclid text CHECK (length(gclid) <= 500),
  msclkid text CHECK (length(msclkid) <= 500),
  dclid text CHECK (length(dclid) <= 500),
  wbraid text CHECK (length(wbraid) <= 500),
  gbraid text CHECK (length(gbraid) <= 500),
  ctwa_clid text CHECK (length(ctwa_clid) <= 500),
  session_source text NOT NULL CHECK (session_source IN ('Paid Search','Paid Social','Direct Traffic',
    'Organic Search','Social Media','Referrals','Others','CRM UI','Third-Party')),
  ip_hmac text,
  ua text CHECK (length(ua) <= 500),
  ts timestamptz NOT NULL DEFAULT now(),
  CHECK (kind = 'ghl' OR cookie_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS touches_cookie ON touches(cookie_id, ts DESC);
CREATE INDEX IF NOT EXISTS touches_contact ON touches(contact_id, ts);

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS first_touch_id bigint REFERENCES touches(id);
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS last_touch_id bigint REFERENCES touches(id);
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS first_touch_id bigint REFERENCES touches(id);
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS last_touch_id bigint REFERENCES touches(id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS first_touch_id bigint REFERENCES touches(id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS last_touch_id bigint REFERENCES touches(id);
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS utm_content text CHECK (length(utm_content) <= 60);
```

### 3.3 Capture

Server side (authoritative):
1. `/c/:code`: after `store.click`, write a `link` touch in the same transaction (`click_id`, `creator_id`, `link_id` by `utm_campaign`). Emit `link.clicked` (dedupe `click:<click_id>`, creator, `{link_id, utm_source, utm_campaign}`).
2. `/f/*` and `/w/*` landing: write a `funnel` touch when the request carries any tracked query parameter or an external `Referer` (host not `PUBLIC_URL`). Internal step-to-step views do not create touches.
3. Registration with no touch for its cookie inside `WINDOW`: write a `form` touch from the form's page URL so every contact has a first touch.
4. GHL sync (packet 6): `ghl` touches from the submission's page URL and the contact's `attributionSource`.

Cookie side: `ca_cid` is the visitor id for all touches. `funnel.js` adds nothing to tracking: the server already has the URL, the referrer header and the cookie, and carries parameters forward through the cookie, which avoids GHL's "UTMs are lost if the visitor changes page before submitting" gap (Tracking 5.3).

Sanitising:
- `url`: keep scheme, host, path and only these query keys: `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `utm_keyword`, `utm_matchtype`, `campaign_id`, `ad_group_id`, `ad_id`, `fbclid`, `gclid`, `msclkid`, `dclid`, `wbraid`, `gbraid`, `ctwa_clid`, `creator`, `cid`. Everything else is dropped, so an email or token in a query string is never stored.
- `referrer`: origin plus path, query and fragment dropped.
- `utm_keyword` maps to `utm_term` when `utm_term` is absent.

Session source, first match wins (Tracking 1.3, GHL's order), with one rule of ours first:
0. Ours: a `link` touch whose `utm_source` is one of the creator platforms (`instagram`, `tiktok`, `youtube`, `facebook`, `linkedin`, `x`) is `Social Media`; `email` is `Others`; `other` falls through to the GHL rules.
1. `utm_source` contains `adwords`: Paid Search.
2. `gclid`, `wbraid`, `gbraid` or `msclkid` present: Paid Search.
3. Any of `utm_source`, `utm_medium`, `utm_campaign` present and the referrer host is a Google host: Paid Search.
4. `utm_source` contains `fb_ad`, `linkedin_ad`, `twitter_ad` or `reddit_ad`, or `ctwa_clid` present: Paid Social.
5. Referrer host is a social site: Social Media.
6. Referrer host is Google, Yahoo, Bing or DuckDuckGo: Organic Search.
7. Any other external referrer: Referrals.
8. No referrer and no tracking parameters: Direct Traffic.
9. `ghl` touches copy `sessionSource` from GHL when present, else run the same rules.
Matching is case sensitive like GHL. Host lists live as constants in `lib/attribution.js`.

### 3.4 Attribution writes

- On registration (inside the registration transaction): link this cookie's touches with `contact_id IS NULL` to the contact; registration `first_touch_id` = contact's existing first touch, else the earliest touch for this cookie inside `WINDOW`; `last_touch_id` = the latest touch for this cookie at or before now. Contact: `first_touch_id = COALESCE(first_touch_id, <first>)`, `last_touch_id = <latest>`. First touch never changes once set (Tracking 5.1).
- On a sale (inside `handleStripe`'s transaction, after the payment upsert, read only): if `payments.contact_id` is null, set it by `email_hmac`; then `first_touch_id` = contact's first touch, `last_touch_id` = the contact's latest touch at or before `payments.ts`. Only set when null, so a later event cannot move them.
- These writes never read or change `commissions`.

### 3.5 GHL-compatible output

`lib/attribution.js` `ghl(touch)` returns an object with GHL's exact keys (Tracking 1.2): `url`, `campaign`, `utmSource`, `utmMedium`, `utmContent`, `utmKeyword` (from `utm_term`), `utmMatchType`, `referrer`, `campaignId`, `adGroupId`, `adId`, `fbclid`, `gclid`, `msclikid` (GHL's spelling, from `msclkid`), `dclid`, `sessionSource`, `medium`, `mediumId`. `userAgent` and `ip` are never sent (we hold an HMAC, not the IP). `fbc`, `fbp` and `fbEventId` are not captured (no Meta pixel runs here) and are omitted.

Used by: the GHL relay payload (`GHL_WORKSHOP_HOOK` gains `attribution_source` and `last_attribution_source` objects alongside today's fields, so the owner can map them in GHL), outbound webhooks (packet 6), and the contact JSON view.

### 3.6 Console

- `/admin/contacts`: search by exact email (HMAC lookup) or by creator; table of created, first touch source and creator, last touch source and creator, registered, attended, bought. Names are decrypted for the table; the page view writes an audit row.
- `/admin/contacts/:id` timeline, newest first, one list: touches (source, medium, url, utm, creator), registrations (workshop, funnel variant), workshop outcomes, messages (channel, template name, status; body never shown), payments (amount, status), commissions (creator, amount, state), events. Packet 4 adds workflow runs. A side definition list shows First attribution and Latest attribution with GHL key names. Each open writes `contact view` to `admin_audit`.
- Creators get no contact timeline. Their link report gains a "Source" column from session source of the registration's last touch.
- `/hub/links` link form gains an optional "Content tag" (`utm_content`, 60 chars) appended to the link URL.

### 3.7 Tests (`test/tracking.test.js`)

1. Session source: one test per rule including ours, plus precedence cases (gclid with a Facebook referrer is Paid Search).
2. Query sanitising: `?email=a@b.c&utm_source=x` stores only `utm_source`; referrer query dropped.
3. First touch never changes across later clicks and registrations; last touch moves.
4. Payment first and last touch come from the contact at payment time and are not moved by later touches.
5. Money regression: run the full click, register, Stripe charge, refund fixture with touches enabled and with the touch writer stubbed out; `commissions` rows are identical.
6. IDOR: no `/admin/contacts*` route answers a creator session; a creator report shows source labels only for its own registrations.
7. Audit: opening a contact writes one audit row.
8. `ghl(touch)` key names match the list exactly and never include `ip` or `userAgent`.
9. A forged `ca_cid` of the wrong format is ignored and a fresh one is issued.

### 3.8 Owner settings

None new. Optional: creators' content tags are creator-entered.

---

## Packet 4: Workflow builder and runner

### 4.1 What it does

A port of AMALA's engine (`~/amala-platform/lib/workflows.mjs`, read only; AMALA "What to reuse") onto Postgres and the events table. A workflow is a trigger plus a graph of steps. Published versions are pinned to runs. The runner is idempotent, retries failed actions, and logs every step.

### 4.2 Migration `db/migrations/015-workflows.sql`

```sql
CREATE TABLE IF NOT EXISTS workflows (
  id bigserial PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  folder text NOT NULL DEFAULT '' CHECK (length(folder) <= 60),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','paused','archived')),
  draft jsonb NOT NULL,
  version int NOT NULL DEFAULT 0,
  first_published_at timestamptz,
  sys text UNIQUE CHECK (sys ~ '^[a-z_]{1,40}$'),
  sys_taken_over boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS workflow_versions (
  workflow_id bigint NOT NULL REFERENCES workflows(id),
  version int NOT NULL,
  def jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workflow_id, version)
);
CREATE TABLE IF NOT EXISTS workflow_runs (
  id bigserial PRIMARY KEY,
  workflow_id bigint NOT NULL,
  version int NOT NULL,
  event_id bigint NOT NULL REFERENCES events(id),
  contact_id bigint REFERENCES contacts(id),
  creator_id bigint REFERENCES creators(id),
  status text NOT NULL CHECK (status IN ('waiting','running','done','stopped','failed')),
  step text CHECK (step ~ '^[\w-]{1,40}$'),
  wake_at timestamptz,
  waiting jsonb,                   -- {event_type, timeout_at} for wait_event
  ctx_enc text,                    -- sealed run state (context 'workflow_runs.ctx')
  attempts int NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  why text CHECK (length(why) <= 300),
  locked_at timestamptz,
  UNIQUE (workflow_id, event_id),
  FOREIGN KEY (workflow_id, version) REFERENCES workflow_versions(workflow_id, version)
);
CREATE INDEX IF NOT EXISTS workflow_runs_due ON workflow_runs(wake_at) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS workflow_runs_contact ON workflow_runs(contact_id, status);
CREATE INDEX IF NOT EXISTS workflow_runs_waiting_event ON workflow_runs((waiting->>'event_type'), contact_id) WHERE status = 'waiting' AND waiting IS NOT NULL;

CREATE TABLE IF NOT EXISTS workflow_log (
  id bigserial PRIMARY KEY,
  run_id bigint NOT NULL REFERENCES workflow_runs(id),
  ts timestamptz NOT NULL DEFAULT now(),
  step text,
  step_type text CHECK (length(step_type) <= 40),
  outcome text NOT NULL CHECK (outcome IN ('entered','ok','skipped','retry','failed','waiting','woke','finished','stopped')),
  attempt int NOT NULL DEFAULT 1,
  detail_enc text                  -- context 'workflow_log.detail'
);
CREATE INDEX IF NOT EXISTS workflow_log_run ON workflow_log(run_id, ts);

CREATE TABLE IF NOT EXISTS contact_tags (
  contact_id bigint NOT NULL REFERENCES contacts(id),
  tag text NOT NULL CHECK (tag ~ '^[a-z0-9][a-z0-9 _-]{0,39}$'),
  added_at timestamptz NOT NULL DEFAULT now(),
  run_id bigint REFERENCES workflow_runs(id),
  PRIMARY KEY (contact_id, tag)
);

-- Outbound webhooks, owner-managed here; packet 6 adds partner endpoints and event fan-out.
CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id bigserial PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  url text NOT NULL CHECK (url ~ '^https://' AND length(url) <= 500),
  secret_enc text NOT NULL,        -- context 'webhook_endpoints.secret'
  include_pii boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','deleted')),
  consecutive_failures int NOT NULL DEFAULT 0,
  last_ok_at timestamptz,
  last_error text CHECK (length(last_error) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id bigserial PRIMARY KEY,
  endpoint_id bigint NOT NULL REFERENCES webhook_endpoints(id),
  event_id bigint REFERENCES events(id),
  run_id bigint REFERENCES workflow_runs(id),
  idempotency_key text NOT NULL UNIQUE CHECK (length(idempotency_key) <= 200),
  body_enc text NOT NULL,          -- context 'webhook_deliveries.body'
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','delivered','failed')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  response_code int,
  last_error text CHECK (length(last_error) <= 300),
  locked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz
);
CREATE INDEX IF NOT EXISTS webhook_deliveries_due ON webhook_deliveries(next_attempt_at) WHERE status = 'queued';

-- Inbound webhooks (AMALA "Signed inbound webhook": port). Lets GHL workflows, Zapier or any tool start a workflow here.
CREATE TABLE IF NOT EXISTS inbound_hooks (
  id bigserial PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  key text NOT NULL UNIQUE CHECK (key ~ '^[\w-]{24,64}$'),   -- path segment, not a secret
  secret_enc text NOT NULL,                                 -- context 'inbound_hooks.secret'
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','deleted')),
  last_ok_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS inbound_hook_seen (
  signature text PRIMARY KEY CHECK (signature ~ '^[a-f0-9]{64}$'),   -- one use per signature
  received_at timestamptz NOT NULL DEFAULT now()
);
```

Inbound route `POST /hooks/inbound/:key`: body limit 20,000 bytes; `X-CA-Signature` verified with the hook's secret using the same scheme and 300 s window as outbound (6.4); a signature seen before returns 200 and does nothing; failure is 401 with an empty body. Accepted JSON fields: `email` (optional) and `label` (optional, `^[\w -]{1,40}$`). The email is only used to find an existing contact by `privacy.email` HMAC; it never creates a contact and is never stored. Emits `inbound.received` (dedupe `in:<signature>`, contact or null, `{hook_id, label}`). Rows in `inbound_hook_seen` older than 1 day are deleted by the scheduler (engineering constant). Owner screen: `/admin/webhooks` gains an "Inbound" table (name, URL to paste, status, last received) with create, rotate secret (shown once), pause, delete.

### 4.3 Definition shape (from AMALA `model.ts`, as JSDoc)

```
Def     = { trigger: { type, filters: Record<string, any> }, settings: Settings, start: string|null, steps: Record<string, Step> }
Step    = { id, type, name?, config, next?, elseNext?, timeoutNext?, branches?: Branch[] }
Branch  = { id, label, when: When, next? }
When    = { match: 'all'|'any', rules: { field, op, value? }[] }
Settings= { reenter: boolean, goal?: { event_type }, send_window?: { start_hour, end_hour, weekdays[] }, daily_cap?: number }
```
One trigger per workflow (copy the workflow for a second trigger). Step ids match `^[\w-]{1,40}$` and are not `__proto__`; registries use `Object.create(null)` (AMALA `cleanDef`).

### 4.4 Trigger registry

| Trigger | Event | Subject | Filters |
|---|---|---|---|
| `creator_approved` | `creator.approved` | creator | none |
| `link_clicked` | `link.clicked` | creator (contact if the cookie already maps to one) | creator, link campaign, utm source |
| `registered` | `registration.created` | contact and creator | workshop, creator, funnel, utm source, first registration only |
| `attended` | `attendance.recorded` | contact and creator | workshop |
| `no_show` | `attendance.no_show` | contact and creator | workshop |
| `sale_made` | `sale.created` | contact (when the payment has an email) and creator | creator |
| `commission_reversed` | `commission.reversed` | creator | creator |
| `payout_marked` | `payout.paid` | creator | creator |
| `inbound_webhook` | `inbound.received` | contact when the email matched one, else none | inbound hook, label |

Time-based triggers (schedule, no activity for N days) are not in this registry; see section 9.

A filter key the registry does not know never matches (AMALA `FILTER`). Enrolment only takes events with `occurred_at >= first_published_at`, so publishing a new workflow never replays history.

### 4.5 Step registry

| Group | Step | Config | Notes |
|---|---|---|---|
| Logic | `if_else` | branches with `When`, else | Facts in 4.6, ops `is`, `is_not`, `more_than`, `less_than`, `contains`, `has_value`, `is_empty` (AMALA `OPS`, ported verbatim) |
| Logic | `wait` | `kind`: `duration` (amount, unit minutes, hours or days, at most 3,650 days as GHL-WF 8), `until_workshop` (minutes before or after the event's workshop start), `until_date`; `if_past`: `continue` or `end` | Required choice, no default |
| Logic | `wait_event` | `event_type` (one of the trigger events), `timeout` amount and unit | `next` on event, `timeoutNext` on timeout |
| Logic | `split` | `paths`: 2 to 10, each `{label, pct}`, pcts total 100 | Stable hash of the run id, AMALA `bucket()` and `pickPath()` copied verbatim. GHL caps paths at 10 (GHL-WF 4.4). No automatic winner |
| Logic | `end` | none | |
| Contact | `send_email` | `template_id` (email) | Needs a contact; respects suppression, quiet hours, send window, daily cap |
| Contact | `send_sms` | `template_id` (sms) | Needs a contact with `sms_consent_at` at run time, else `skipped` |
| Contact | `add_tag`, `remove_tag` | `tag` | |
| Contact | `add_to_workshop` | `workshop`: a workshop id or `next_open` | Uses the packet 1 registration function with the contact's stored profile; refuses without email consent |
| Team | `notify_creator` | `topic`, `channels` (`in_app`, `email`, `sms`), template ids per channel (each optional) | Packet 5 defines topics and preferences. Before packet 5, `in_app` only. A channel with no template set is logged `skipped`, not failed. When the event has no creator (an unattributed registration in review), the step logs `skipped` |
| Team | `notify_owner` | `text` (300), `email` bool | Owner bell (packet 5) and `owner_notify_email`. Before packet 5 ships, email only |
| Connect | `webhook` | `endpoint_id`, `fields` (subset of the event's data keys) | Signed delivery via `webhook_deliveries` |

### 4.6 Facts for conditions

`contact.tags`, `contact.registrations`, `contact.attended_any`, `contact.last_outcome`, `contact.bought`, `contact.sms_consent`, `contact.first_source`, `contact.last_source`, `event.workshop_id`, `event.utm_source`, `event.creator_code`, `event.amount` (sale commission in cents), `creator.code`, `now.hour`, `now.weekday` (both in `timezone`). Built by `facts(db, run, now)` per step, re-read every step.

### 4.7 Validation before publish (port of AMALA `validate`)

Blocks publish and returns `[{step, msg}]`:
1. A trigger and a start step exist; required config is filled.
2. Every pointer leads to a real step; every step is reachable from start. There is no `goto`, so there are no loops.
3. Contact steps are refused when the trigger's subject can lack a contact (`creator_approved`, `link_clicked`, `commission_reversed`, `payout_marked`); for `sale_made` and `inbound_webhook` they are allowed and skip at run time when there is no contact.
3a. `split` paths total 100 and number 2 to 10.
4. Template channel matches the step; `{{join_url}}` only in workflows whose trigger carries a workshop.
5. `webhook` endpoint exists and is active.
6. `notify_creator` needs a trigger with a creator subject.
7. Wait amounts inside limits; `if_past` chosen.
8. Publishing a workflow that messages contacts needs `confirm=on` ("This workflow sends messages to people.").

### 4.8 Runner (`lib/workflows.js`)

Each scheduler pass:
1. Enrol: claim up to 200 events `WHERE workflows_done_at IS NULL ORDER BY id FOR UPDATE SKIP LOCKED`. For each, wake runs waiting on that event type for the same contact (or creator), stop runs whose `goal.event_type` matches, and enrol into each `published` workflow whose trigger and filters match: `INSERT INTO workflow_runs ... ON CONFLICT (workflow_id, event_id) DO NOTHING`. When `reenter` is false, skip if the contact (or, for creator-only triggers, the creator) has any earlier run of that workflow, checked under `pg_advisory_xact_lock(hashtextextended('wf:'||workflow_id||':'||subject,0))`. Set `workflows_done_at`.
2. Advance: claim due runs (`status='waiting' AND wake_at<=now()`) with `FOR UPDATE SKIP LOCKED`, set `running`, then `advance(run, now, fx)` for up to 60 steps (AMALA's cap).
3. Order inside a step: perform the action through `fx`, then move the pointer. Every side effect carries the key `wf:<run_id>:<step_id>` (messages, webhook deliveries, notifications, workshop registration through its unique constraint, tags through their primary key), so a crash between action and pointer repeats the action harmlessly. This replaces AMALA's pointer-first order, which could drop a step.
4. After the action, re-read the run; if someone stopped it meanwhile, theirs wins (AMALA).
5. Retryable failure (adapter `retryable`, Zoom 429): log `retry`, `status='waiting'`, `wake_at` by the backoff in Packet 0, `attempts+1`. After the last attempt log `failed`, continue to the next step, and end the run as `failed` instead of `done` (AMALA).
6. Paused workflow: its runs move 15 minutes out each pass (AMALA). Archived: runs stop with `why='archived'`.
7. Reaper: runs `running` for over 5 minutes go back to `waiting`.
8. `fx` is injected. `simulate(def, contactId)` runs the real definition with a recording `fx` against a real contact and touches nothing (AMALA `simulate`); the Test tab uses it.

Send window and daily cap (both optional per workflow, owner-set, blank means none): a send step outside the window parks until the window opens in `timezone`; a contact over the cap parks until the next day.

System workflows (`sys` key) are seeded by `seedSystem` on boot and rewritten from the seed until the owner saves them (then `sys_taken_over`). Packet 5 adds the seeds.

### 4.9 Routes

| Method and path | What |
|---|---|
| GET `/admin/workflows` | List: name, folder, status, trigger, enrolled total, active runs, updated. Search and status filter. Primary "New workflow" |
| GET `/admin/workflows/catalogue.json` | Triggers, steps, facts, ops, templates, workshops, endpoints for the builder |
| POST `/admin/workflows/new` | Create (blank or copy of id) |
| GET `/admin/workflows/:id` | Builder page (tabs Build, Settings, Test, Runs, Versions) |
| POST `/admin/workflows/:id/draft` | JSON save, route body limit 200,000 bytes, returns validation errors |
| POST `/admin/workflows/:id/(publish|pause|resume|archive)` | Status changes, audited |
| POST `/admin/workflows/:id/test` | `simulate` against a contact id, returns the path |
| GET `/admin/workflow-runs/:id` | Run detail with decrypted log, audited |
| POST `/admin/workflow-runs/:id/(stop|skip-wait)` | Owner actions |
| GET `/admin/webhooks`, POST `/admin/webhooks/save`, `/admin/webhooks/:id/(rotate|delete)` | Owner endpoints; secret shown once in a copy box |
| POST `/admin/webhooks/inbound/save`, `/admin/webhooks/inbound/:id/(rotate|pause|resume|delete)` | Owner inbound hooks; secret shown once |
| POST `/hooks/inbound/:key` | Signed inbound call (4.2) |

### 4.10 Screens

- Builder canvas: port AMALA `model.ts` (graph edits: insert, remove, move, duplicate, lanes) by stripping types into `workflow-model.js`; rewrite the recursive `Chain`, `After`, `Lanes`, `Node` render as DOM functions in `workflow-builder.js`. A plus on every connector opens the step picker (grouped list, text only). Branching steps draw lanes side by side. Each node shows its one-line summary and "here" and "passed" counts. Zoom by CSS scale set through the CSSOM and a fit button. Undo and redo keep whole definitions. Saves debounce and show errors on nodes. Narrow screens are read only. The side panel is a form built from the registry metadata.
- Settings tab: re-entry, goal, send window (start hour, end hour, weekdays), daily cap. All blank by default except re-entry, which is a required choice.
- Runs tab: table (started, contact or creator, status, current step, why) and run detail as a dated vertical list.
- Versions tab: published versions with "Copy to draft".
- Contact timeline (packet 3) gains workflow runs.

### 4.11 Tests (`test/workflows.test.js`)

1. `validate`: each rule in 4.7 with a failing and a passing case; malformed ids and `__proto__` refused.
2. `rule`, `matches`, `OPS` and `fill` ported cases (copy AMALA's unit cases).
3. Enrolment idempotent: the same event processed twice (parallel passes) gives one run; `reenter=false` holds under parallel events for one contact; events older than `first_published_at` never enrol.
4. Crash safety: kill `advance` between action and pointer (stub throws after `fx`), rerun: one message, one delivery, one tag.
5. Retry then fail: retryable errors back off; the final failure logs `failed`, the run continues and ends `failed`.
6. Waits: duration, `until_workshop` before and after, `if_past` both ways, `wait_event` wake and timeout; goal stops runs.
7. Pinning: editing and publishing a new version leaves running runs on their version.
8. `simulate` performs no writes (row counts unchanged across all tables).
9. Security: builder routes need the admin cookie and CSRF; run detail and test write audit rows; `ctx_enc` and `detail_enc` are ciphertext.
10. Contact safety: `send_sms` without consent skips; suppressed contacts get nothing; `add_to_workshop` without email consent is refused.
11. Money: no step type can write `payments`, `commissions` or `payout_requests` (assert by running every step type with a recording pool that fails on any write to those tables).
12. Inbound hooks: unsigned, wrongly signed, stale and replayed requests do nothing; an unknown email enrols with no contact and creates no contact; the email is not stored anywhere (grep the decrypted event and run rows); a paused hook returns 401.
13. Split: the same run always takes the same path; over a fixed set of synthetic run ids the split follows the pcts.

### 4.12 Owner settings

Workflows themselves, templates, webhook endpoints, optional send windows and daily caps per workflow.

---

## Packet 5: Sale notifications to creators

### 5.1 What it does

When a sale is credited to a creator, the creator is told in the app, by email, and by SMS if they opted in, with the commission amount and the date it becomes available. The same path covers reversals and payouts. Delivery runs through the workflow engine as editable system workflows.

### 5.2 Migration `db/migrations/016-notifications.sql`

```sql
CREATE TABLE IF NOT EXISTS creator_notifications (
  id bigserial PRIMARY KEY,
  creator_id bigint NOT NULL REFERENCES creators(id),
  topic text NOT NULL CHECK (topic IN ('welcome','sale','commission_reversed','commission_available','payout_paid','registration','attendance')),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 500),
  href text NOT NULL CHECK (href ~ '^/hub(/|$)'),
  event_id bigint REFERENCES events(id),
  idempotency_key text NOT NULL UNIQUE CHECK (length(idempotency_key) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  seen_at timestamptz
);
CREATE INDEX IF NOT EXISTS creator_notifications_feed ON creator_notifications(creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS creator_notifications_unseen ON creator_notifications(creator_id) WHERE seen_at IS NULL;

CREATE TABLE IF NOT EXISTS creator_notification_prefs (
  creator_id bigint NOT NULL REFERENCES creators(id),
  topic text NOT NULL CHECK (topic IN ('welcome','sale','commission_reversed','commission_available','payout_paid','registration','attendance')),
  in_app boolean NOT NULL,
  email boolean NOT NULL,
  sms boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (creator_id, topic)
);

ALTER TABLE creators ADD COLUMN IF NOT EXISTS sms_opt_in_at timestamptz;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS sms_opt_in_text text CHECK (length(sms_opt_in_text) <= 400);
ALTER TABLE creators ADD COLUMN IF NOT EXISTS sms_phone_enc text;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS sms_phone_hmac text;

CREATE TABLE IF NOT EXISTS owner_notifications (
  id bigserial PRIMARY KEY,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 500),
  href text NOT NULL CHECK (href ~ '^/admin(/|$)'),
  idempotency_key text NOT NULL UNIQUE CHECK (length(idempotency_key) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  seen_at timestamptz
);
```

### 5.3 Event emission (the only edits to money files, and they only add an insert)

In `lib/payments.js` `syncCommission`, inside the existing transaction:
1. In the branch that inserts a new base commission (`if (!existing && touch) existing = await first(db, 'INSERT INTO commissions ...')`), after the amount update at the end of the function, when `payment.status === 'seat'`: emit `sale.created` (dedupe `sale:<payment_id>`) and `commission.created` (dedupe `commission:<commission_id>`) with `{payment_id, commission_id, amount: amount - reversed, currency, estimated: payment.fee_pending, available_on: payment.ts + HOLD}`. Because a `needs_review` payment never gets a commission until `approvePayment`, unverified sales notify only after the owner approves them.
2. When `reversed_amount` grows, or a `clawback_owed` row is created or grows: emit `commission.reversed` (dedupe `rev:<commission_id>:<new reversed total>` or `claw:<payment_id>:<owed>`).
3. `lib/payouts.js`: `requestPayout` emits `payout.requested` (dedupe `payreq:<request_id>`); `markPaid` emits `payout.paid` (dedupe `paid:<request_id>`); `payAll` emits `payout.paid` (dedupe `payall:<creator_id>:<sha256(reference)>`).
4. Scheduler scan `commissionAvailableScan`: base commissions with `status='pending'`, payment `seat`, not `fee_pending`, and `payment.ts + HOLD <= now()` emit `commission.available` (dedupe `avail:<commission_id>`). Shortcut: scans all pending commissions each pass with a `NOT EXISTS` on the dedupe key; add a watermark column if pending commissions ever number in the tens of thousands.

Amounts in events come from the commission row after `syncCommission` has computed them, never recomputed elsewhere.

### 5.4 System workflows (seeded, owner-editable)

| `sys` key | Trigger | Steps |
|---|---|---|
| `notify_sale` | `sale_made` | `notify_creator` topic `sale` |
| `notify_reversal` | `commission_reversed` | `notify_creator` topic `commission_reversed` |
| `notify_available` | `commission.available` via trigger `commission_available` (added to the registry here, subject creator) | `notify_creator` topic `commission_available` |
| `notify_payout` | `payout_marked` | `notify_creator` topic `payout_paid` |
| `owner_sale` | `sale_made` | `notify_owner` |
| `notify_registration` | `registered` | `notify_creator` topic `registration` |
| `notify_attendance` | `attended` | `notify_creator` topic `attendance` |
| `welcome_creator` | `creator_approved` | `notify_creator` topic `welcome` (email carries `{{creator_link}}` and `{{hub_url}}`) |

Seeds are published on first boot with `first_published_at = now()`, so no historic sale notifies anyone. Exception: `welcome_creator` is seeded as a draft, because `GHL_APPROVED_HOOK` may already send the welcome from GHL and publishing both would email the creator twice. The owner publishes it when the welcome moves off GHL. Seeded `notify_creator` steps carry no template ids (templates are owner-written), so their email and SMS channels log `skipped` until the owner picks templates; in-app works at once.

`notify_creator` does, per creator preferences (5.5):
- in app: insert `creator_notifications` with key `wf:<run>:<step>:in_app`;
- email: queue to the creator's email, decrypted from their application (`applications.payload_enc`, field `email`), key `wf:<run>:<step>:email`, `marketing=false`;
- SMS: only with `sms_opt_in_at` and a stored phone, key `wf:<run>:<step>:sms`, `marketing=false`.

Text for the in-app row is built in code from the event (the email and SMS use the owner's templates with the merge fields from 0.4):
- sale: title "Sale credited to your link". Body "Commission {amount}. Available on {date}." When `estimated`: "Commission about {amount}. The final amount is set once Stripe fees settle. Available on {date}."
- reversal: "A refund or dispute reduced your commission by {amount}."
- available: "{amount} is now available to request."
- payout: "Your payout of {amount} was marked paid."
- registration: "Someone registered through your link for {workshop date}." (no workshop: "Someone registered through your link.") A name is added only under D5, as first name and last initial.
- attendance: "Someone from your link attended the {workshop date} session." Same D5 rule.
- welcome: "Your link is ready: {creator_link}."

No buyer name, email or amount paid by the buyer appears in any creator notification, email or SMS.

### 5.5 Preferences and opt-in

- No row means: in app on for every topic; email on for `welcome`, `sale` and `payout_paid`; SMS off. These are the proposed D6 defaults, in one constant, and change when Brodie answers D6.
- `/hub/settings` gains "Notifications": a table of topics with three checkboxes each, and an SMS section: phone field, the opt-in sentence from D7 shown verbatim, and a checkbox. Saving stores `sms_opt_in_at`, `sms_opt_in_text`, encrypted phone and its HMAC. Removing the phone clears the opt-in.
- The SMS channel checkbox is disabled until opted in.

### 5.6 Bell

`hub.notifications` becomes: stored `creator_notifications` (30 days, newest first) plus the existing derived rows, except the derived "Commission earned" row is limited to commissions created before the packet 5 migration time so nothing shows twice. The bell shows the unseen count. `POST /hub/notifications/seen` marks the creator's own rows seen (`WHERE creator_id = session creator`); `POST /hub/notifications/:id/seen` the same with the id. The owner console gets the same bell over `owner_notifications`.

Seats sold through a GHL order form: GHL charges through its own Stripe connection, and the research does not say whether those charges reach this app's `/hooks/stripe` with the buyer's email (Integrations 1.4, 2.1). Before relying on sale notifications for GHL checkouts, the owner runs one Stripe test mode purchase through the GHL order form and checks `/admin` shows the payment. If it does not arrive, sales stay on the app's own Stripe path; no GHL payment sync is built (section 9).

### 5.7 Tests (`test/notifications.test.js`)

Money
1. A Stripe charge for an attributed creator gives exactly one `sale.created`, one in-app row, one email; the amount equals `commissions.amount - reversed_amount`; replaying the Stripe event adds nothing.
2. A `needs_review` payment notifies nobody until `approvePayment`, then once.
3. `fee_pending` uses the estimated wording; after reconciliation no second sale notification is sent.
4. Partial refund emits one reversal with the reversal delta; a refund after payout emits one clawback reversal; a won dispute emits nothing new.
5. `commission.available` fires once per commission after the hold and not for `fee_pending` rows.
6. `payAll` and `markPaid` each emit one `payout.paid`.
7. Historic sales before the seed publish time never notify.

Privacy and IDOR
8. No buyer email, name or phone appears in `creator_notifications`, creator `messages` payloads (decrypted in the test), or events.
9. Creator B cannot mark A's notification seen (404) and never sees A's rows; seen routes need CSRF.
10. SMS is never queued without opt-in; removing the phone stops future SMS.

Engine
11. The owner editing `notify_sale` (for example removing email) takes effect for new sales only; the seed no longer overwrites it.
12. A seeded step with no template logs email `skipped` and still writes the in-app row; `welcome_creator` is a draft after boot and sends nothing until published; once published, an approval queues one welcome email whose body contains the creator link and no dashboard or onboarding token.
13. An unattributed registration (no creator) runs `notify_registration` to `skipped` and notifies no one.

### 5.8 Owner settings

Email provider (packet 0), Twilio (optional), the email and SMS templates for each topic, the owner notify email, D6 defaults, D7 opt-in text.

---

## Packet 6: Integrations, partner API and GHL sync

### 6.1 What it does

Third-party creator platforms connect through a partner app: an API key with scopes, signed outbound webhooks, and read endpoints. A partner only sees creators who approved it. The GHL connector reads registrations and opportunities from GHL into the app and never writes to GHL.

### 6.2 Migration `db/migrations/017-partners.sql`

```sql
CREATE TABLE IF NOT EXISTS partner_apps (
  id bigserial PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  ref_key_enc text NOT NULL,       -- per-app key for opaque contact refs, context 'partner_apps.ref_key'
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS partner_app_creators (
  partner_app_id bigint NOT NULL REFERENCES partner_apps(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  status text NOT NULL CHECK (status IN ('requested','approved','revoked')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  PRIMARY KEY (partner_app_id, creator_id)
);

ALTER TABLE connector_tokens ADD COLUMN IF NOT EXISTS partner_app_id bigint REFERENCES partner_apps(id);
ALTER TABLE connector_tokens DROP CONSTRAINT connector_tokens_purpose_check;
ALTER TABLE connector_tokens ADD CONSTRAINT connector_tokens_purpose_check CHECK (purpose IN ('ingest','mcp','partner'));
ALTER TABLE connector_tokens DROP CONSTRAINT connector_tokens_scopes_check;
ALTER TABLE connector_tokens ADD CONSTRAINT connector_tokens_scopes_check CHECK (cardinality(scopes) > 0 AND scopes <@ ARRAY[
  'views:write','campaigns:read','submissions:read','submissions:review','accounts:read','accounts:write',
  'creators:read','events:read','registrations:read','attendance:read','commissions:read','payouts:read','webhooks:write']::text[]);
ALTER TABLE connector_tokens ADD CONSTRAINT connector_tokens_partner_shape CHECK (
  (purpose = 'partner') = (partner_app_id IS NOT NULL)
  AND (purpose <> 'partner' OR (connector_id IS NULL AND scopes <@ ARRAY['creators:read','events:read','registrations:read',
    'attendance:read','commissions:read','payouts:read','webhooks:write']::text[]))
  AND (purpose = 'partner' OR NOT (scopes && ARRAY['creators:read','events:read','registrations:read',
    'attendance:read','commissions:read','payouts:read','webhooks:write']::text[])));

ALTER TABLE webhook_endpoints ADD COLUMN IF NOT EXISTS partner_app_id bigint REFERENCES partner_apps(id);
ALTER TABLE webhook_endpoints ADD COLUMN IF NOT EXISTS event_types text[] NOT NULL DEFAULT '{}';
ALTER TABLE webhook_endpoints ADD CONSTRAINT webhook_endpoints_partner_no_pii CHECK (partner_app_id IS NULL OR NOT include_pii);

-- GHL mirrors (read only from GHL).
CREATE TABLE IF NOT EXISTS ghl_submissions (
  id text PRIMARY KEY CHECK (length(id) <= 100),
  form_id text NOT NULL CHECK (length(form_id) <= 100),
  contact_id bigint REFERENCES contacts(id),
  registration_id bigint REFERENCES registrations(id),
  touch_id bigint REFERENCES touches(id),
  submitted_at timestamptz NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ghl_opportunities (
  id text PRIMARY KEY CHECK (length(id) <= 100),
  contact_id bigint REFERENCES contacts(id),
  pipeline_id text CHECK (length(pipeline_id) <= 100),
  stage_id text CHECK (length(stage_id) <= 100),
  status text CHECK (length(status) <= 40),
  monetary_value numeric,
  ghl_updated_at timestamptz,
  imported_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'app' CHECK (source IN ('app','ghl_hook','ghl_sync'));
```

Note: the existing `connector_tokens` CHECKs that test `purpose <> 'ingest'` and `purpose <> 'mcp'` still hold for `partner` rows. `connectors.authenticate(pool, header, 'partner')` already filters by purpose; it must also return `partner_app_id` and refuse suspended apps.

### 6.3 Events catalogue (what partners can receive and read)

Envelope (every webhook body and every `/api/v1/events` item):
```json
{ "id": "evt_<events.id>", "type": "sale.created", "api_version": 1, "occurred_at": "<ISO>", "data": { } }
```

| Type | Scope | `data` |
|---|---|---|
| `link.clicked` | `events:read` | `creator_code`, `link_campaign`, `utm_source` |
| `registration.created` | `registrations:read` | `creator_code`, `contact_ref`, `workshop_id`, `workshop_starts_at`, `link_campaign`, `attribution_source`, `last_attribution_source` (GHL keys, packet 3) |
| `attendance.recorded`, `attendance.no_show` | `attendance:read` | `creator_code`, `contact_ref`, `workshop_id`, `attended_minutes` (recorded only) |
| `sale.created` | `commissions:read` | `creator_code`, `contact_ref`, `commission_amount`, `currency`, `estimated`, `available_on` |
| `commission.created`, `commission.reversed`, `commission.available` | `commissions:read` | `creator_code`, `commission_id`, `amount`, `currency`, `available_on` |
| `payout.requested`, `payout.paid` | `payouts:read` | `creator_code`, `payout_id`, `amount`, `currency`, `paid_at` |

- `contact_ref` = `HMAC(partner app ref key, contact id)`, so two partner apps cannot correlate people.
- Partners never receive names, emails, phones, join links, IP or user agent, and never the buyer's gross payment. Owner endpoints (no `partner_app_id`) may set `include_pii`, which adds `first_name`, `last_name`, `email`, `phone` to registration and attendance events only.

### 6.4 Signed webhooks

- Fan-out: each scheduler pass claims events `WHERE hooks_done_at IS NULL` (`FOR UPDATE SKIP LOCKED`), and for each active endpoint whose `event_types` include the type, whose `created_at` is before the event, and (for partner endpoints) whose app has an `approved` link to the event's creator, inserts a delivery with key `evt:<event_id>:<endpoint_id>`. Then sets `hooks_done_at`.
- Signature headers: `X-CA-Signature: t=<unix seconds>,v1=<hex HMAC_SHA256(secret, t + '.' + rawBody)>`, `X-CA-Event-Id`, `Idempotency-Key` (the delivery key). Receivers verify like `verifyStripe` and reject a `t` more than 300 s old. The docs page shows a 10 line verify sample.
- Sending (`lib/hooks.js`): `https.request` with a custom `lookup` that resolves the host and refuses loopback, private (10/8, 172.16/12, 192.168/16), link-local (169.254/16, including the cloud metadata address), CGNAT (100.64/10), unique local and loopback IPv6, and unspecified addresses, then connects to the vetted address (pins it, so DNS rebinding cannot swap it). No redirects. Timeout 10 s. Response body read up to 1,024 bytes and discarded. 2xx is delivered.
- Retries: the Packet 0 backoff and max attempts. After 20 consecutive failed deliveries (engineering constant) the endpoint becomes `paused` and the owner gets a notification; "Resume" re-queues nothing automatically, the owner chooses "Retry failed" per delivery or in bulk.
- Secrets: generated by the app (`token()`), shown once, stored encrypted. Rotation shows the new secret once; the old one stops at once.

### 6.5 Partner API (`/api/v1/*`)

Machine route: bearer partner token, no cookies, no CSRF, 401 empty body on any auth failure, 403 empty body on a missing scope, 404 for any creator not approved for this app. Rate limit: `rateLimiter` gains parameters (`max`, `windowMs`); partner calls use 120 per 60 s per token (engineering constant, D10). JSON only. Request body limit 20,000 bytes.

| Method and path | Scope | Returns |
|---|---|---|
| GET `/api/v1/creators` | `creators:read` | Approved creators: `code`, `display_name`, `links[]` (`label`, `source`, `campaign`, `url`) |
| POST `/api/v1/creators/link-requests` `{code}` | `creators:read` | Creates a `requested` link; the creator approves in the hub. Unknown code and known code both return 202 so codes cannot be probed |
| GET `/api/v1/creators/:code/stats?range=7|30|90|all` | `registrations:read` plus `commissions:read` for money fields | `clicks`, `registrations`, `attended`, `partners`, and per currency `earned`, `pending`, `paid`, `reversed`, `clawback_owed`, straight from `groupedMetrics` |
| GET `/api/v1/events?after=<id>&limit=<1..100>` | `events:read` plus the type's scope | Events for approved creators, filtered by scopes, ascending id |
| GET, POST `/api/v1/webhooks`, DELETE `/api/v1/webhooks/:id` | `webhooks:write` | The app's own endpoints only; POST returns the secret once |

Developer docs: `GET /developers` (public, static, no data): auth header, scopes, the events catalogue in 6.3, the API table above, rate limit, the signature verify sample from 6.4, and the inbound hook format from 4.2. It is the page a third-party platform reads to build against us.

Creator side: `/hub/apps` lists partner apps with requests, approved and revoked; "Approve" and "Revoke" (CSRF). Revoking stops future events and API reads for that creator immediately; already delivered events are not recalled.

Owner side: `/admin/partners`: table of apps (name, status, approved creators, active keys, endpoints, last delivery). Create app, issue key (scopes as checkboxes, shown once), rotate, revoke, suspend. Delivery log per endpoint (status, code, attempts; body decrypted on request, audited).

### 6.6 GHL sync connector (integration `ghl`, read only)

Fields: Private Integration Token (secret), location id, form ids to import (comma list), pipeline id (optional), sync interval in minutes (optional; blank means "Sync now" only). Recommended token scopes, read only (Integrations 4.1): `contacts.readonly`, `forms.readonly`, `opportunities.readonly`.

`lib/ghl.js`:
- Base `https://services.leadconnectorhq.com`, headers `Authorization: Bearer <token>`, `Version: 2021-07-28` (Funnels 4).
- The client exposes one function, `get(path, query)`. It has no method parameter and always sends `GET`. There is no code path that can create, update or delete anything in GHL. Paths come from a fixed allowlist: `/forms/submissions`, `/contacts/{id}`, `/opportunities/search`.
- Rate: GHL allows 100 requests per 10 s and 200,000 per day per app per location (Integrations 5); the client spaces requests and stops a run on 429.
- Before coding the opportunities call, confirm its query parameter names with the GHL MCP `describe_operation` for `search-opportunity` (Tracking 4 lists the operation; parameter names were not captured). Do the same for `get-forms-submissions`: the research confirms `locationId`, `formId`, `startAt` and `limit` (max 100, default 20, `startAt` defaults to one month back), not the paging or end-date parameter names. Do not guess them.

Sync job (`ghl_sync`, one at a time):
1. Forms: `GET /forms/submissions?locationId=&formId=&startAt=&limit=100` plus the confirmed paging parameter, for each listed form since the last sync (first run: the owner picks a start date in the form; no default). For each submission not in `ghl_submissions`:
   - upsert the contact by email HMAC (profile from the submission's name and email; phone if present);
   - read the contact's `attributionSource` and `lastAttributionSource` with `GET /contacts/{id}`; write a `ghl` touch from `others.eventData.page.url` and those fields (Tracking 1.5);
   - if the contact has no registration at all, create one with `source='ghl_sync'`, no creator credit unless the page URL carries a `cid` that matches a recorded click and its `creator` (the same rule as `/hooks/ghl/registered`), otherwise `suggested_creator_id` plus `needs_review`; emit `registration.created`;
   - if the contact already has a registration, link it and create nothing new (a person registering through both GHL and the app is counted once);
   - insert the `ghl_submissions` row.
2. Opportunities: page through the pipeline, upsert `ghl_opportunities`, link to contacts by email when GHL returns one. Opportunities are shown on the contact timeline only. A won opportunity never creates a payment, a commission or an event: Stripe is the only money source.
3. Record `last_ok_at` or `last_error` (no secret, no PII in the text).

Owner screens: the GHL row on `/admin/integrations` (fields, "Test" = `GET /forms/submissions` with `limit=1`, "Sync now", last run line), and a "From GHL" filter on `/admin/contacts`.

### 6.7 Tests (`test/partners.test.js`, `test/ghl.test.js`)

Auth and scope
1. No token, wrong token, revoked token, suspended app, an `mcp` or `ingest` token on `/api/v1` give 401 with an empty body; a partner token on `/mcp` and on `/api/connectors/*` gives 401.
2. A token without the scope gets 403 and no data. Scope CHECKs: inserting a partner token with `views:write`, or an mcp token with `events:read`, fails at the database.
3. Rate limit returns 429 past the limit for one token and not for another.

IDOR and tenant scope
4. A partner reading a creator that has not approved it gets 404 from every endpoint; link-request returns 202 for real and fake codes alike.
5. After revoke, `/events` and webhooks stop for that creator at once.
6. A partner lists, rotates or deletes only its own webhooks; another app's id gives 404.
7. `contact_ref` differs between two apps for the same contact.

Privacy
8. No delivered partner body (decrypted in the test) contains the fixture's email, name, phone, join link, IP or gross amount; a partner endpoint cannot be saved with `include_pii` (database CHECK).

Webhooks
9. Signature verifies with the shown secret and fails after rotation with the old one.
10. SSRF: `http://`, `https://127.0.0.1`, `https://[::1]`, `https://169.254.169.254`, a hostname resolving to `10.0.0.5` (stubbed lookup), and a 302 are all refused and never connected.
11. The same event to the same endpoint is delivered once across parallel passes; retries back off; 20 failures pause the endpoint and notify the owner; endpoints created after an event never receive it.

Money
12. `/stats` money fields equal `groupedMetrics` for the same range; `sale.created` amounts equal the commission row.

GHL
13. The client has no way to send a non-GET request (assert the stubbed `fetch` only ever sees `GET`, and the module exports only `get`); a path outside the allowlist throws.
14. Re-running a sync imports nothing twice; a contact with an existing registration gets no new registration; a submission without a matching click is not credited and lands in review.
15. A won opportunity creates no payment, commission or event.
16. The token never appears in logs, errors or the page.

### 6.8 Owner settings

Partner apps, their keys and scopes, owner webhook endpoints, GHL token, location, forms, pipeline, sync interval, first sync start date.

---

## 7. Build order and delegation

| Order | Packet | Migration | Depends on |
|---|---|---|---|
| 0 | Foundations | `011-foundations.sql` | nothing |
| 1 | Workshops and Zoom | `012-workshops.sql` | 0 |
| 2 | Funnels | `013-funnels.sql` | 0, 1 (form and session picker) |
| 3 | Tracking | `014-tracking.sql` | 0, 2 (`funnel_views`) |
| 4 | Workflows | `015-workflows.sql` | 0, 1, 3 |
| 5 | Notifications | `016-notifications.sql` | 4 |
| 6 | Partners and GHL sync | `017-partners.sql` | 3, 4, 5 (endpoint pause notifies the owner through `owner_notifications`) |

Each packet is self-contained and spec-complete for one Codex packet through `goldrun`, on a feature branch, never `main`. Packets 5 and 6 touch money files and security boundaries, so their shadow gate runs on the session model. No Codex prompt contains customer data or secrets. Each packet's done condition: `node --test test/` green, `node --check` on every changed file, README updated with the new routes and owner settings, and a Claude review pass.

---

## 8. Decisions for Brodie

None has a default in code except D6, whose proposed defaults ship in one constant (5.5) until Brodie confirms or changes them. Packets build without the rest; the features they drive stay off until set.

1. D1 Zoom plan and product. Meeting or webinar for workshops (Zoom 6: interactive workshops suit meetings; webinars need Pro plus the Webinar add-on). Registration needs a Licensed host either way. Which Zoom user hosts.
2. D2 Email provider for the direct adapter. Until then the webhook adapter can relay through a new GHL workflow you create.
3. D3 SMS. Whether to send SMS at all, through Twilio, and to whom. Registrants consented to "email and text" in today's form; check with your adviser what that covers for workshop reminders and sale notices in the markets you sell to.
4. D4 Quiet hours for marketing messages (start and end hour), or none.
5. D5 "And who": whether creators see the people who registered on their link. The spec supports first name plus last initial, date and outcome, never contact details, and it is off until you turn it on. Registrants agreed to AI Distribution contacting them, not to a creator seeing their name, so check the privacy policy wording first.
6. D6 Default notification channels for creators (spec: in app for all topics; email for sales and payouts; SMS off).
7. D7 SMS opt-in sentence for creators, shown verbatim and stored with the opt-in.
8. D8 Attendance threshold: any time in the session, or a minimum number of minutes, per workshop.
9. D9 Default funnel for creator links, and whether creators may choose between funnels.
10. D10 Partner API rate limit (spec placeholder 120 requests per minute per key) and which partner platforms you expect.
11. D11 GHL: which forms and pipeline to read, and the first sync start date. The token must be read only.
12. D12 Meta Conversions API and pixels. Not in these packets (no pixel scripts under this CSP). Decide whether to add a server-side CAPI action to the workflow engine later.
13. D13 Zoom inside the platform. The spec creates, registers, reminds and records attendance in the app; people join in the Zoom app through their own link. Embedding the Zoom client in our pages (Zoom Meeting SDK) was not researched and would need a new Zoom app type, new CSP sources and its own spec. Confirm the in-app setup is what you meant.
14. D14 "Third party plugins". The spec reads this as: other platforms connect through the partner API and signed webhooks (packet 6), and tools like GHL workflows or Zapier trigger our workflows through signed inbound hooks (packet 4). Not built: a GHL Marketplace app, a listed Zapier app, embeddable forms or widgets on other sites (our pages send `frame-ancestors 'none'`). Say if you meant one of those.
15. D15 Replay link. Whether to send a replay after each workshop. The owner pastes the link per workshop; nothing pulls recordings from Zoom (no recording scopes in the research).

---

## 9. Not built here

- Custom domains per funnel and DNS management (the app serves funnels on its own domain).
- Free-form drag canvas, custom code blocks, tracking scripts and pixels on funnel pages (CSP).
- Order forms, upsells and checkout inside funnels. Sales stay on Stripe as today.
- Automatic split test winners or significance claims.
- Webinar-style on-demand video tracking (Events W6).
- Writing anything to GHL: no contact, tag, opportunity, workflow or form changes. The existing relays (`GHL_HOOK`, `GHL_WORKSHOP_HOOK`, `GHL_APPROVED_HOOK`) stay as they are.
- Any automatic money movement. Payouts stay manual.
- Multi-tenant (multi-brand) data separation inside one database.
- Importing GHL funnels or page content (no public API for it, Funnels 4). Pages are rebuilt in the block builder.
- Time-based workflow triggers (schedule, no activity for N days), `goto` loops and approval steps. AMALA has them; nothing in the ask needs them yet.
- Embedding Zoom in our pages (D13), pulling Zoom recordings (D15), recurring Zoom series (each session is its own workshop).
- Reading GHL orders or transactions. Stripe stays the only money source (GHL order form note at the end of 5.6).
- Embeddable registration forms on third-party sites, a GHL Marketplace app, a listed Zapier app (D14).
