# Creator Army workshop engine: an alternative design

Status: proposal for comparison. Independent of docs/attribution/DESIGN.md. Changes no code.
Date: 14 Dec 2026.

## Thesis

A creator does not get a funnel copy. A creator gets a credit claim on a person, and one shared workshop machine does everything else. The ideal system has one page template per workshop type, rendered at request time with the creator bound in from the URL, and one journey per workshop type, scheduled against the session start time rather than chained delays. Attribution is decided once, at the moment a person first registers through a creator, and frozen as a signed, versioned claim that a later payment inherits. Money is an append-only ledger of Impact-style actions with a terms version and a lock date, from which payout statements are computed and handed to a human. Everything runs inside the existing Postgres monolith on the queues and outbox it already has, because the volumes and the team size reward one database and punish new infrastructure. GoHighLevel stays a read-only oracle used only to reconcile during cutover, then is switched off.

## What exists today (so this is grounded)

The repo already has most of the primitives. The design below reuses them and changes their shape where needed.

| Area | Where | What it does now |
|---|---|---|
| Click redirect | backend/lib/link-click.js | `/c/<slug>[/<campaign>]`, bot and self filters, first-party `ca_cid` and `ca_ref` cookies, always redirects |
| Links | backend/lib/links.js | slugs, aliases, per-link campaign UTM, device targets, destination resolver |
| Pages | backend/lib/funnels.js, html-serve.js | funnels, steps, A/B variants, versioned HTML, merge fields, form hook, beacon |
| Workshops | backend/lib/workshops.js, zoom.js | sessions on Zoom, registrant per person per session, first and last creator kept, retry job, attendance import, reminders at owner offsets |
| Bus | backend/lib/platform.js | `events` table with PII key guard, dedupe keys, handlers, message outbox with quiet hours and opt-outs, `jobs` queue with backoff |
| Workflows | backend/lib/workflows.js | versioned graph workflows, step effects keyed `wf:<run>:<step>` |
| Money | backend/lib/payments.js, rules.js | Stripe charges, last touch over clicks and registrations within 90 days, commission at 500 bp, 14 day hold, refund and dispute clawbacks |
| GHL | backend/lib/ghl-sync.js | imports forms and opportunities from GHL |

Two things in the current shape I would change. First, payment attribution is last touch at payment time across clicks and registrations, which lets a late click steal a person another creator brought to the workshop. Second, reminders are a per-workshop list, not a per-workshop-type journey that the creator page inherits.

## System diagram

```
                       creators post links (IG, TikTok, YT, email)
                                        |
                                        v
  go.<brand-domain>/c/<slug>  ----------------------------------------+
  [Edge redirect, first party]                                        |
   - bot / self / paused filters                                      |
   - writes click fact (no PII)                                       |
   - sets ca_cid cookie AND appends signed ?k=<click token> to URL     |
                                        |                             |
                                        v                             |
  /w/<workshop-type>/<slug>   [Page renderer]                          |
   - one template per workshop type, version pinned                    |
   - creator name, photo, headline bound at render                     |
   - next N sessions read live from workshop schedule                  |
                                        |                             |
                         form POST (email, phone, consent boxes)       |
                                        v                             |
  [Registration service]  one transaction:                             |
   contact upsert (encrypted profile, email_hmac, phone_hmac)          |
   claim decision (who gets credit)  -----> claims (append only)       |
   registrant row (pending)                                            |
   events: registration.created            --> outbox / jobs           |
                                        |                             |
          +-----------------------------+--------------------+        |
          v                             v                    v        |
  [Zoom adapter]               [Journey scheduler]   [Projections]    |
   add registrant (8 s inline,  plan rows anchored    creator_daily   |
   then job retry)              to session starts_at  session_funnel  |
   join URL encrypted           recompute on          owner views     |
          |                     reschedule/cancel                     |
          v                             |                             |
  Zoom webhooks + report API            v                             |
   participant joined/left     [Outbox] email: Postmark (two streams) |
   attendance seconds           SMS: Twilio Messaging Service         |
          |                     quiet hours, consent, suppression     |
          v                                                           |
  attendance.recorded / no_show  --> journey branches (attended,       |
                                     no-show, replay) --> sales handover
                                                                      |
  Stripe (checkout created by us with client_reference_id = claim id) |
   webhooks --> payments --> [Ledger] actions: pending -> locked ->   |
                                       payable -> statement (export)  |
                                       reversals and clawbacks        |
                                                                      |
  GHL  <--- read only, reconciliation during cutover, then off -------+
  Meta / TikTok CAPI  <--- consented, hashed, event_id deduped (later phase)
```

## Key decisions

### D1. Bind the creator at render time. Never clone pages per creator.

One page template per workshop type. The creator's URL carries the slug; the renderer merges name, photo and an optional short headline, and reads date, day and time from the live session schedule. "One click provisioning" therefore writes a few rows and copies no HTML.

Why: GHL's model is clone a funnel per affiliate, which means N copies drift, a copy fix needs N edits, and a stale date on one page is invisible until a guest turns up to a dead session. Here a template change reaches every creator at once, behind the existing version pinning and A/B variants in funnels.js.

Date, day and time are never custom fields a person types. They are computed from `workshops.starts_at` in the visitor's timezone with the session's own timezone shown. That removes the most common failure of the GHL setup: pages advertising a session that already happened.

Rejected: per-creator page copies with custom values (GHL style). Rejected: a headless CMS plus static rebuild per creator. Both multiply state for no gain.

Failure modes: template bug hits every creator at once. Mitigation is the existing versioning plus a canary (render the new version for one internal slug, then a percentage, then all) and one-click restore of the previous version.

Scale at 100x: rendering is a cached template plus two indexed lookups (creator by slug, next sessions by type). Cache the rendered shell per template version and fill creator fields per request; nothing here grows with creator count except the slug table.

### D2. A sign-up is credited by a frozen claim made at first qualifying registration.

When a person registers through a creator link, the system writes a claim: this contact (by email HMAC) is credited to this creator, under terms version T, valid until claim time plus the window. The claim is the unit of credit. A later payment looks up the live claim for that contact and inherits it.

Precedence, in order:
1. A live claim from an earlier registration wins over everything later. A second creator's click or registration within the window records a touch for analytics but does not move credit.
2. If no live claim exists, the most recent counted click within the window that led to the registration makes the claim (cookie or signed click token).
3. A manual credit by the owner, with a reason code, overrides and is audited.
4. Nothing else credits anyone. No claim means house.

Why this differs from the current last-touch code: the creator's work is getting a stranger to give an email and show up to a live session. The workshop then does the selling. Last touch at payment rewards whoever posted a link last, which invites creators to drop their link in comment threads under other creators' posts to harvest people already in the pipeline. First qualifying registration is harder to game and matches what the owner said, "a sign-up is credited to one creator".

This is a policy choice for the owner. It ships as a setting on the terms version (`claim_policy = first_registration | last_touch`), so it can be flipped for future claims without touching past ones.

Rejected: multi-touch or fractional credit. Creators cannot reason about it, it makes payouts disputed, and the volume does not support a model. Rejected: first click. Clicks are cheap and easily stuffed; a registration needs a real email and consent.

### D3. Identity backbone is the email HMAC. Cookies are only the bridge from click to form.

The realistic path is a tap in the Instagram or TikTok in-app browser, a form submit in that same webview, then days later a checkout opened from an email in Safari or on a laptop. Cookies do not survive that trip. So:

- The redirect sets `ca_cid` and also appends a short signed click token (`?k=`) to the landing URL. The page form posts it back. This survives webviews that drop or partition cookies, and it is HMAC signed so it cannot be forged or replayed for another creator.
- At registration the claim is keyed on `email_hmac` (and `phone_hmac`). From here on, identity is the person, not the browser.
- At payment, match in this order: Stripe `client_reference_id` or metadata carrying the claim id (when our system generated the checkout), then email HMAC of the Stripe customer, then the phone HMAC, then the unattributed queue (backend/lib/unattributed.js) for the owner to resolve with a reason code.

Rejected: a third-party tracking domain or pixel network. Safari ITP and in-app browsers kill those first. Rejected: fingerprinting. Unreliable, and a privacy liability under the Australian Privacy Act and US state laws.

### D4. Journeys are data, anchored to the session clock.

A journey is a versioned definition attached to a workshop type: a list of steps, each with an anchor (`registered`, `starts_at`, `ends_at`, `attended`, `no_show`, `replay_opened`), an offset, a channel, a template and a condition. When a person registers, the scheduler writes one `journey_plan` row per future step with an absolute `due_at`. When the session is rescheduled, the plan rows for that registrant are recomputed in one transaction. When a session is cancelled, they are voided and a cancellation step is planned.

Why: chained "wait 1 day then wait 2 hours" workflows break on reschedule, which is the exact situation GHL operators fight. Anchoring to `starts_at` makes reschedule a pure recompute. It also makes the whole future of every registrant queryable ("how many reminders go out in the next hour"), which is what an operator needs at 3am.

The existing workflows.js graph engine stays for owner-built ad hoc automations. Workshop journeys use this simpler, time-anchored planner, and both execute through the same outbox and job queue with the same `idempotency key = journey:<registrant>:<step>:<plan version>` rule.

Rejected: Temporal or Inngest. Durable execution is the right idea, but for a solo-operated monolith with modest volume it adds a second state store, a second deploy target and a vendor to page about. Postgres `FOR UPDATE SKIP LOCKED` on `jobs` and `journey_plan` gives the same guarantees here. Revisit if workflows ever need long-running external sagas. Rejected: pg-boss or graphile-worker. Both are good; the repo already has an equivalent queue with backoff and a reaper, and swapping it buys nothing.

### D5. Zoom Meetings with registration, with Zoom's own emails turned off.

Use Meetings with registration (already in zoom.js), one meeting per session, one registrant per person, personal join URL stored encrypted. Turn off Zoom's confirmation and reminder emails in the meeting settings so the guest gets one voice, ours, with the creator's name in it.

Attendance: subscribe to participant joined and left webhooks for live state, then pull the past-meeting participants report after the session ends as the source of truth, summing seconds per registrant (already done). Attended means at least the owner-set minimum seconds; no-show means registered and below it. The report wins over webhooks when they disagree.

When to switch to Webinars: if a session needs more seats than the Meetings licence allows, panelists, or practice sessions. The adapter interface stays the same (create, add registrant, cancel, report), so it is a configuration per workshop type.

Rejected: one recurring meeting with a single shared link. It loses per-person attendance, which breaks no-show follow-ups and per-creator attendance counts.

Failure mode that pages: Zoom add-registrant failing for a session that starts within the next day. The guest has no join link. Inline attempt within the existing 8 second budget, then retries with backoff, then a page if still failing inside the danger window.

### D6. Messaging on two separated email streams plus one SMS service, with consent as data.

Email: Postmark, with a transactional stream (confirmation, join link, reminders, replay link the person asked for) and a separate broadcast stream for anything promotional (sales follow-ups after the session). Separate streams protect join-link deliverability from complaint rates on promotional mail. SPF, DKIM and DMARC on a dedicated sending subdomain. Rejected: SES (cheaper, more deliverability work for a solo team). Rejected: sending from the GHL mail domain (must stay separate).

SMS: Twilio Messaging Service, with per-country senders. Australian sender ID rules are changing with the ACMA SMS sender ID register, so the sender setup needs checking with the provider before launch. US numbers need A2P 10DLC registration.

Consent is a stored fact, not a checkbox state. Each registration stores which consent text version was shown, which boxes were ticked, the channel, timestamp and IP. Every template is classed `transactional` or `promotional`. The outbox refuses a promotional send without a matching consent record. This matches the AU Spam Act (consent, sender identification, functional unsubscribe), CAN-SPAM, and the TCPA, which for marketing texts to US numbers needs prior express written consent. Quiet hours use the recipient's local time (outbox already supports quiet hours). STOP and unsubscribe write suppressions that every send checks.

Legal classification of each template, especially no-show and sales follow-ups, needs a lawyer's eye. This design makes the classification explicit and enforced; it does not decide it.

### D7. Money is an append-only action ledger with terms versions and lock dates.

Mirror impact.com's Action model (docs/attribution/research/impact.md section 3). Each sale creates an action: `pending` at creation, with `amount`, `intended_amount`, `payout`, `intended_payout`, the `terms_version_id` in force on the event date, `lock_at = paid_at + hold`, and a claim id. Every change is a new ledger entry with a reason code (`ORDER_UPDATE`, `REFUND`, `DISPUTE`, `SELF_REFERRAL`, `FRAUD`, `MANUAL`), never an update in place. A nightly job moves pending past its lock date to `payable`. Refunds after lock create a negative entry that nets against the creator's next statement.

Commission base is cash collected net of Stripe fees, read from the expanded balance transaction (already in payments.js, including the currency mismatch guard). The rate and window live only in the terms version, never in code constants, so a rate change cannot rewrite history.

The system produces a payout statement per creator per period and an export for the owner. It has no bank, Stripe Connect or payout API credentials, so it cannot move money even if a bug tried to.

Rejected: full double-entry with accounts. No money moves through this system, so a single signed-amount ledger per action is enough and easier to audit. Rejected: mutable commission rows with status flags. That is the current shape and it makes "what did we owe on 1 March" hard to answer.

### D8. Events stay the integration seam; projections serve every dashboard.

Keep the `events` table as the outbox of domain facts (it already rejects PII keys). Every dashboard reads a projection table updated by an event handler, never live joins across clicks, registrants and payments. Projections are disposable: drop and rebuild from facts.

Rejected: full event sourcing of all state. Config, templates and creator profiles are plain CRUD with audit rows. Event sourcing them adds replay and versioning cost for no question anyone asks.

### D9. GoHighLevel is a read-only oracle, then gone.

No code path can write to GHL. Enforce it in three places: the GHL token is created with read scopes only, the GHL client in ghl-sync.js allows only GET (a test asserts any other method throws), and outbound host allowlisting for the GHL API rejects non-GET. During cutover, a nightly reconciliation compares our registrations and attendance against what GHL saw for the same sessions and reports differences. Once two clean weeks pass for a workshop type, GHL is removed from that type.

### D10. Server-side conversions to Meta and TikTok, later and consent gated.

After launch, send `Lead` at registration and `Purchase` at payment through the Meta Conversions API and TikTok Events API from the server, with hashed email and phone, `event_id` equal to our event id for dedupe with any browser pixel, and only when the person consented to marketing measurement. This helps the owner's own ads; it is not used for creator credit. Creator credit never depends on an ad platform.

## Data model sketch

New or reshaped tables only. Existing `contacts`, `creators`, `workshops`, `workshop_registrants`, `events`, `jobs`, `messages`, `suppressions`, `payments` stay.

```
workshop_types            (exists) + journey_id, page_template_id, zoom_mode ('meeting'|'webinar'),
                          attended_min_seconds, replay_ttl_hours, status
page_templates            id, workshop_type_id, version, html_version_id, status, published_at
creator_pages             creator_id, workshop_type_id, slug, headline, photo_asset_id,
                          status ('live'|'paused'|'retired'), provisioned_at, provisioned_by
                          UNIQUE(creator_id, workshop_type_id)

click_facts               id, creator_id, link_id, cookie_id, click_token_hash, ts, filter_reason,
                          device, utm jsonb, ip_hash, ua_hash             (no raw IP after 30 days)
claims                    id, contact_id, email_hmac, creator_id, terms_version_id, source
                          ('click'|'token'|'manual'), source_click_id, registrant_id,
                          claimed_at, expires_at, voided_at, void_reason
                          UNIQUE live claim per email_hmac (partial index WHERE voided_at IS NULL)
touches                   contact_id, creator_id, kind ('click'|'registration'), ts   (analytics only)

consents                  id, contact_id, channel, purpose ('transactional'|'promotional'|'measurement'),
                          text_version, granted bool, ts, ip_hash, source
journeys                  id, workshop_type_id, version, definition jsonb, published_at
journey_plan              id, registrant_id, journey_version, step_key, anchor, due_at, status
                          ('planned'|'sent'|'skipped'|'voided'), message_id
                          UNIQUE(registrant_id, journey_version, step_key)

terms_versions            id, effective_from, rate_bp, window_days, hold_days, claim_policy,
                          self_referral_policy, notice_days, body_hash
actions                   id, payment_id, claim_id, creator_id, terms_version_id, event_ts,
                          lock_at, state ('pending'|'payable'|'reversed'), currency
action_entries            id, action_id, kind, amount_cents, payout_cents, reason_code, actor, ts
                          (append only; current = sum of entries)
statements                id, creator_id, period_start, period_end, total_cents, generated_at,
                          exported_at, export_hash

creator_session_stats     creator_id, workshop_id, clicks, registrations, attended, no_shows,
                          replay_views, partners_joined, updated_at     (projection)
owner_funnel_daily        date, workshop_type_id, creator_id, ... plus cash and payout columns
```

PII placement: names, emails, phones and join URLs live only in `contacts.profile_enc` and `workshop_registrants.join_url_enc`, encrypted with per-row data keys. Everything else carries `contact_id` or an HMAC. Right to be forgotten deletes the data key (crypto shredding) and keeps HMAC-only rows that the ledger needs for audit. Retention periods for profiles, IPs and message bodies are owner-set; the design stores the period and runs a nightly purge, it does not pick the numbers.

## One-click provisioning flow

Trigger: owner clicks Approve on an application.

One transaction, idempotent on `approve:<application_id>`:
1. Creator row moves to `approved`; slug claimed (existing `claimSlug`).
2. For each active workshop type marked `auto_provision`, insert a `creator_pages` row with status `live`, headline empty (template falls back to the type default), photo from the application if present.
3. Default tracked link per workshop type created (existing `ensureLinks`), pointing at `/w/<type>/<slug>`.
4. Emit `creator.approved`; handlers send the welcome message with their page link and QR, and push to the app.
5. Audit row with the owner's identity.

After commit, a smoke check job fetches the creator's page through the real redirect, confirms a 200, the creator's name in the HTML and at least one upcoming session. If no sessions are scheduled for that type, the page shows a "next dates coming soon" waitlist form (still claims credit) and the owner gets an alert, because a creator was just handed a page with nothing to register for.

Nothing is copied. Pausing a creator flips `creator_pages.status`, and their link then lands on the house page with no credit, as link-click.js already does for paused creators.

## Registration to Zoom to messaging flow

Every offset below is a configurable step in the workshop type's journey. The values are proposed starting points for the owner to confirm, not measured results. The current code leaves offsets owner-entered with no default, and that stays true: the journey is not published until the owner confirms each one.

| Step | Trigger / anchor | Proposed starting offset | Channel | Class |
|---|---|---|---|---|
| Register in Zoom | registration committed | inline, 8 s budget, then job retries | none | |
| Confirmation with join link and calendar file | Zoom registrant created | immediately | email + SMS | transactional |
| Reminder 1 | starts_at | minus 24 hours | email | transactional |
| Reminder 2 | starts_at | minus 1 hour | email + SMS | transactional |
| Starting now | starts_at | 0 | SMS | transactional |
| Attendance import | ends_at | plus report delay, retried | none | |
| Attended follow-up with replay | attendance.recorded | plus 1 hour | email | owner to classify |
| No-show follow-up with replay | attendance.no_show | plus 1 hour | email + SMS | owner to classify |
| Next session offer | attendance.no_show | plus 1 day, only if a future session exists | email | promotional |
| Sales handover | attended, or replay watched past owner threshold | immediately | internal task | |
| Replay expiry | replay sent | owner-set hours | none | |

Rules:
- A step whose `due_at` is already past at plan time is skipped, never sent late (a guest who registers 30 minutes before start gets no 24 hour reminder).
- Reschedule recomputes every planned step for every registrant of the session and sends one "new time" message. Cancel voids the plan and sends one cancellation with the next available session.
- Quiet hours defer promotional steps only. Transactional reminders tied to a session start are never deferred past the start.
- Every send carries `idempotency key = journey:<registrant>:<step>:<plan version>`, so a crash or retry repeats nothing.
- Calendar file (ICS) and add-to-calendar links in the confirmation, because the guest's own calendar is the most reliable reminder channel there is.

Sales handover: creates an owner task and a handover record visible in the admin console with the person's profile, the session, attendance seconds and the creator credited. It never writes to GHL. If the sales team works in GHL, they read the handover here, or the owner exports it.

Checkout: when sales sends a payment link, it should be generated here (Stripe Checkout Session or Payment Link with `client_reference_id = claim id` and metadata), so the sale binds to the claim without guesswork. Payments made through any other Stripe link still match by email HMAC.

## Attribution rules

- Window: from the terms version (currently 90 days, set by the owner). Measured from claim time to payment time.
- Precedence: live claim, then counted click or signed click token at registration, then owner manual credit with reason. No claim means house.
- Counted click: top-level navigation only (`Sec-Fetch-Dest: document` when present), not a bot, creator active and onboarded, link active, not the creator themselves. Image, iframe and prefetch hits never count, which shuts down cookie stuffing.
- Self referral: a creator's own email or phone HMAC registering or buying through their link creates a held action for the owner to void, or is blocked, per the terms version (existing D6 behaviour).
- Repeat registration by the same person for another session keeps the original claim.
- Locking: actions lock at payment plus hold (currently 14 days). Before lock, refunds and disputes adjust the action. After lock, they create negative entries netted on the next statement. Lock dates never move, even if the owner approves early.
- Terms changes: a new terms version applies to claims made after its effective date. Existing claims keep their terms. Creators get notice before a change takes effect, with the notice period stored on the version.
- Fraud signals, scored per claim and per creator, shown to the owner only:
  - registration velocity per IP hash, device hash and creator
  - disposable email domains (existing list) and undeliverable addresses (hard bounce on confirmation)
  - claims with zero email opens and zero attendance at a rate far above the creator's peers
  - many registrations from one IP hash across different creators
  - brand-term paid search: creator link clicks carrying `gclid` or `msclkid`, if the terms ban bidding on the brand
  - payment from the creator's own card fingerprint (Stripe returns it on the charge)
  Signals hold an action for review. They never auto-void. A human decides, with a reason code.

## Analytics

Creator view (hub and iOS app), per session and per workshop type, counts only:
clicks, registrations, attended, no-shows, replay views, partners joined, and their own earnings total by status (pending, payable, paid by the owner). No guest names, emails, phones or initials. No sale prices, no rates, no per-sale amounts.

A real leak to flag: if a creator sees "partners joined: 1" and "pending: X", they can divide and learn the price or rate. Options for the owner: show earnings only as a period total across all sales, release the partners-joined count only once a period closes, or accept the inference. I would show period totals and partners joined, and accept that a creator with exactly one sale can do arithmetic. The owner should decide knowingly.

Small-count privacy: counts of 1 or 2 attendees on a tiny session can let a creator guess who came if they referred a friend. Counts are what the owner asked for, so show them, but never pair a count with any time finer than the session.

Owner view (admin console): the same funnel per creator, per session and per workshop type, plus cash collected, fees, net, payout owed by state, held actions with fraud signals, unattributed payments queue, journey health (planned, sent, failed, skipped by step), deliverability by stream, and consent coverage. Every figure links to the rows behind it.

All of it reads projections (`creator_session_stats`, `owner_funnel_daily`), rebuilt from facts on demand.

## Operations

Observability:
- Structured logs with request id, registrant id and job id, never PII.
- Freshness checks as SLOs, each a SQL query run every minute:
  - registrants still `pending` in Zoom for a session starting within 24 hours
  - journey steps with `due_at` in the past and status `planned` (scheduler lag)
  - outbox messages queued longer than the owner-set limit
  - Stripe webhook last received, and signature failures
  - Zoom webhook signature failures and report import errors
  - provider bounce and complaint rates per stream
- Synthetic probe every 15 minutes: follow a test creator link, render the page, confirm upcoming sessions render.

What pages at 3am (SMS and Slack to the owner), only things that hurt a guest in the next few hours:
1. A guest has no join link for a session starting within the danger window.
2. Due reminders not sent within 15 minutes of their `due_at` for a session starting within 2 hours.
3. Email or SMS provider rejecting sends (auth failure, account suspended).
4. The public page or redirect failing the synthetic probe twice in a row.

Everything else (Stripe webhook gaps, fraud holds, reconciliation diffs, attendance import retries) goes to a morning digest. Money problems can wait for daylight because nothing pays out automatically.

Runbooks, one page each, linked from the alert:
- Zoom registrant failures: check integration status, retry queue, manual add from console, resend join link.
- Stuck journey: inspect `journey_plan` for the session, run the scheduler once, resend by step with the same idempotency key.
- Provider outage: switch the integration to the backup provider (keep a second email provider configured but idle), sends resume with the same keys.
- Wrong session time published: reschedule in console, which recomputes plans and sends one correction.
- Stripe webhook gap: replay events from the Stripe dashboard; ingest is idempotent on event id.
- Right to be forgotten request: run the forget action, confirm data key destroyed, confirm journey plan voided.

Rollouts: every workshop type has an `engine` flag (`ghl`, `shadow`, `live`). In `shadow`, our pages and journeys run for internal test registrations only while GHL serves the public, and reconciliation compares. In `live`, creator links for that type point at our page. Template and journey changes go through the existing versioning, canary on internal slugs first.

Rollback: set the workshop type back to `ghl`. Creator links for that type redirect to the old GHL page (links resolve per type at request time, so no creator re-shares anything). Planned journey steps for future sessions are voided; sessions already booked keep their Zoom registrants and receive their remaining reminders from whichever side the owner chooses, decided per session.

## Phased build plan

Phase 0, guard rails (first, small):
GHL client GET-only with a test; terms_versions table seeded with current values (rate, window, hold set by the owner); consents table and consent capture on the existing form.

Phase 1, the creator page and claim (ships first to users):
`creator_pages`, render-time binding on one workshop type, live session list on the page, signed click token on redirect, `claims` written at registration with the first-registration policy, provisioning on approve, smoke check. Creator analytics for clicks and registrations from projections.
Exit: one real creator live in shadow, then live, with reconciliation against GHL clean.

Phase 2, the journey:
`journeys` and `journey_plan`, anchored scheduling, reschedule recompute, Postmark two streams, Twilio Messaging Service, ICS, quiet hours and consent enforcement, Zoom emails off, attendance branches, replay, sales handover task.
Exit: two consecutive weeks of sessions for one type run end to end with no GHL involvement and no 3am page.

Phase 3, money:
`actions` and `action_entries`, Stripe checkout generation with claim id, payment matching order, lock job, statements and export, held actions with fraud signals. Migrate existing commissions into actions with their original terms.
Exit: a parallel run where the old commission code and the new ledger agree on every sale for a full hold period.

Phase 4, scale and reach:
All workshop types moved; GHL off; Meta and TikTok server-side conversions with consent; second email provider on standby; creator analytics extended to attendance and partners joined.

## Risks

- Policy risk on D2. If the owner prefers last touch, the claim model still works with `claim_policy = last_touch`, but the anti-poaching benefit goes away.
- Message classification. Treating a no-show follow-up as transactional when a regulator would call it commercial is a Spam Act or TCPA exposure. Needs legal review before launch.
- AU SMS sender rules are in transition; launch could slip on sender registration.
- Email match misses. A person who registers with one email and pays with another lands in the unattributed queue. Checkout links generated here reduce this, payments made elsewhere do not.
- Earnings inference by creators (see Analytics). A product decision, not a bug.
- Single database. Postgres is the queue, the ledger and the page store. A database outage stops everything at once. Railway backups and a tested restore drill are the mitigation; read replicas are not needed at current scale.
- Migration of existing commissions into the action ledger must preserve every historical rate and hold. The parallel run in Phase 3 is the guard.

## Scale to 100x

Current volume was not measured for this proposal, so this section names where load concentrates rather than quoting numbers.
- Reminder bursts: every registrant of a session hits the same `due_at`. Spread sends across a short window inside the outbox claim and respect provider rate limits per stream.
- Zoom add-registrant has account-level rate limits. Registration already degrades to a queued retry; at 100x, pre-warm by batching retries and alert on queue depth.
- Redirect and page render are the only hot public paths. Both are cacheable and stateless apart from one insert per click; partition `click_facts` by month when it grows.
- Projections replace cross-table joins, so dashboards stay flat as rows grow.
- `jobs` and `journey_plan` claims use `SKIP LOCKED` and indexes on `(status, due_at)`; add workers before adding infrastructure.

## What would make this 10x better

1. A creator-recorded 20 second intro on their page, captured in the iOS app, stored as an asset. The page becomes theirs without a designer.
2. Per-registrant show-up prediction from signals the system already has (confirmation opened, calendar file downloaded, time between registration and session) to add one extra reminder only for people likely to miss, instead of messaging everyone more.
3. Signed creator statements: each statement hashed and the hash stored, so a creator can verify their statement was not edited later. Trust is the product for a creator program.
4. A live host view during the session showing which creator each attendee came through (owner and host only), so the host can thank creators by name on air.
5. Replay with watch-time tracking feeding the sales handover, so sales calls the people who watched the offer section first.
6. "Bring a friend" inside the confirmation, crediting the original creator for the friend's registration under the same claim, which turns each guest into a small extension of the creator.

---

Not checked for this proposal: current traffic and send volumes, Zoom plan limits on the owner's account, the exact status of the ACMA sender ID register, and how the sales team currently issues Stripe links. Each affects timings or limits above and should be confirmed before Phase 2.
