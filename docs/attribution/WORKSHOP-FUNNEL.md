# Workshop funnel: design

Status: proposed. Date: 14 Dec 2026. Branch: `wire-engines`.
This is the funnel that sits in front of the attribution engine in `DESIGN.md`. Rule ids here are `R-Fxx`. Decisions are in `adr/0011` to `adr/0018`. Tests are in `TEST-PLAN.md` sections F and G.
Revision 2, 14 Dec 2026: merged with `alt/PROPOSAL.md` and hardened after review (`REVIEW.md`). Owner choices are in `OWNER-DECISIONS.md`.

The goal: the owner approves a creator, and with no further step that creator has a live workshop page with their name and photo and the upcoming sessions. Registrations go to Zoom. Confirmation, reminders, follow-ups and the replay go out from our system. Everything is attributed in the ledger. GoHighLevel is read only and plays no part in it.

---

## 1. What exists today

Status key: **exists** works end to end; **partial** some parts work; **missing** not built.

| Area | Status | Where | Notes |
|---|---|---|---|
| Funnel builder: funnels, steps, variants, drafts, publish, versions | exists | `funnels.js:27-216`, tables in `014-funnels.sql` (`funnel_versions` at `:42`) | `versions` and `restore` (`funnels.js:200-216`) and `preview` (`:272`) are exported but have no route |
| Funnel page render and registration | exists | `funnels.js:250-270`, `funnels.js:287-309`, routes `engine-routes.js:293-321` | `/f` ignores `?creator&cid`; creator comes from `visitorCreator` (`funnels.js:229`) |
| Funnel as a link destination | exists | `funnels.js:321-336` (`setLinkFunnel`, `destination`) | one funnel per link |
| HTML pages `/p` with signed page token | exists | `html-serve.js:244-286` | `ca_v` is a signed hidden input (12 h); rate limit 5 per 10 min; consent required |
| Built-in workshop page `/w/<slug>` | partial | `views.js:17-31`, `server.js:577-582` | pre-fills `referral_code` (`views.js:29`); passes `sessionId=null` so no Zoom registrant; GHL redirect at `server.js:578` |
| Link templates `/w/<template>/<creator>` | partial | `engine-routes.js:276-285` | skips the click filters (DESIGN problem 12) |
| Workshop sessions | exists | `workshops` table (`012-workshops.sql`), `timezone` per row | DST-safe |
| Second date list | partial | `workshop_dates` (`027`) | fixed `+10:00`, no Zoom link; retired for registration (ADR-0006) |
| Zoom: OAuth, meetings and webinars, registrants, webhook, report import | exists | `zoom.js` (`addRegistrant`; webhook `zoom.js:147-215`), `workshops.js:235-312`, `workshops.js:381-422` | registrant within `REGISTER_BUDGET_MS=8000`, else job `zoom_register`, `MAX_ATTEMPTS=6` |
| Confirmation message after Zoom connect | exists | `workshops.js:284-312` | message key `ws:<w>:confirm:<g>` |
| Reminders per workshop | exists | `workshops.js:359-378`, `workshop_reminders` (`012-workshops.sql:63`) | separate from workflows; keyed `ws:<w>:rem:<r>:<g>:<epoch>` |
| Workflow engine | exists | `workflows.js` (triggers `:69-82`, steps `:131-159`, `until_workshop` wait `:690-700`, send window and daily cap `:809-811`), tick `runtime.js:53-55` | builder UI `apps/admin-portal/frontend/workflows/`; all workflow messages are marketing (`workflows.js:580`) |
| Outbox and drain | exists | `platform.js:462-521` | consent and suppression checks; quiet hours marketing only, one timezone (`platform.js:418-432`) |
| Email sending | partial | `engine-delivery.js:7-14` | generic signed webhook, no real provider |
| SMS sending | partial | `engine-delivery.js:16-23` | Twilio REST; errors not marked retryable |
| STOP, bounce, complaint handling | missing | | no inbound Twilio or email webhooks |
| Unsubscribe link | exists | `/u/<token>` | email only |
| Creator provisioning on approval | partial | `store.js:205-228` (`approve`) | creates creator, slug, default link, `creator.approved` event; no page, no funnel binding |
| Writes to GHL | exist, must go | `server.js:136`, `:285`, `:294`, `:445`, `:453`; `mobile-auth.js:23` | ADR-0014 |
| Events emitted nowhere | missing | `platform.js:283-285` `EVENT_TYPES` | `commission.reversed`, `commission.available`, `payout.requested`, `payout.paid`, `message.replied` |
| Per-session creator analytics | partial | `console-pages.js:65-97` | admin only, own SQL |
| Sales handover | missing | | no event or queue when an attendee is ready for sales |

---

## 2. End-to-end flow

```
owner approves creator
   |  provision(creator)  (R-F01..R-F05)   -> creator_pages row, default link -> master funnel
   v
creator shares /c/<slug>  -> click.js (DESIGN R-17) -> 302 to /j/<creator slug>[/<type slug>]?k=<click ref>
   v
/j/<creator>/<type>  type template v<N> + creator fields + upcoming sessions (R-F10..R-F16)
   v
POST /j/<creator>/<type>/register   session chosen, consent captured       (R-F20..R-F26)
   |  attribution.signup.record  (DESIGN §6, §7)
   |  workshops.register -> Zoom registrant (inline, else job)             (R-F30..R-F34)
   v
event registration.created  -> workflow "Workshop journey" run             (R-F40..R-F48)
   |  confirm now (email + SMS, transactional, join link + calendar file)
   |  wait until_workshop -1440 -> reminder (day before)
   |  wait until_workshop -60   -> reminder (hour before)
   |  wait until_workshop 0     -> "starting now" (stale after 15 min)
   |  (reschedule: waiting runs re-evaluate at once, one "new time" message, R-F33)
   |  wait_event attendance.recorded | attendance.no_show (after report import)
   |     attended -> thank-you + replay + sales handover (marketing)
   |     no_show  -> replay + next session invite (marketing)
   v
credit -> attr_ledger; messages, views, consent -> their own tables (§8) -> read API -> creator and admin views
```

---

## 3. One-click provisioning

R-F01. `Store.approve` (`store.js:205-228`) calls `funnel.provision(db, creatorId)` in the same transaction, after `ensureLinks`. Provisioning is an upsert. Running it again changes nothing that already exists and fills anything missing.

R-F02. Provisioning creates exactly:
- One `creator_pages` row per active workshop type that has a published default funnel (`funnels.workshop_type_id`, `017-link-templates.sql:34`): `creator_id`, `workshop_type_id`, `template_funnel_id`, `fields` jsonb (display name, photo asset id, short bio, all optional), `enabled=true`. Revision 1 assumed a single master funnel; the repo already models workshop types (`016-custom-values.sql:9`) with their own funnels and link templates, so pages follow types, as `alt/PROPOSAL.md` D1 proposed. With one type today this is one row. Whether a new type auto-provisions for every creator is OWNER-DECISIONS R4.
- On the creator's default link: `setLinkFunnel` (`funnels.js:321`) to the master funnel, only when the link has no destination set by the owner.
- One `admin_audit` row per page, key `provision:<creator_id>:<workshop_type_id>`.

Nothing else is copied. No page HTML, no workflow and no Zoom object belongs to one creator.

R-F03. The display name defaults to the creator's first name. The photo defaults to the creator's profile photo if one exists, else the template's neutral placeholder. The creator edits these fields in onboarding and the portal. The owner can override them in the console. No other field is editable by the creator.

R-F04. Slug changes. Pages are addressed by the creator's live slug and the type slug, resolved at request time, so `creator_pages` stores no slug and has nothing to keep in step. The old creator slug keeps resolving through the retired-slug path `links.resolveCreator` already has (`links.js:222-229`). Links already posted keep working.

R-F05. Template rollout. The master template is a funnel with published versions (`funnel_versions`). Publishing a new version changes every creator page on the next request, because pages render from the latest published version (ADR-0011). Restore uses `funnels.restore` (`funnels.js:206`), which gets a console route as part of this work. Publishing first renders the new version on the owner's preview (`funnels.preview`, `funnels.js:272`, which gets a route) for one real creator page; the owner confirms before the version goes live for all. That is the canary `alt/PROPOSAL.md` D1 asks for, without a percentage rollout system.

R-F06. Smoke check (from `alt/PROPOSAL.md`). After approval commits, a job fetches the new creator's page through the real `/c/<slug>` redirect and checks for a 200, the display name in the HTML, and the session list or the notify form. A failure is an owner alert in business hours. A page never stores the version it rendered with; the registration records `template_version` in the ledger so analytics can split results by version.

Schema (migration 053):
```
creator_pages(id bigserial PRIMARY KEY,
  creator_id bigint NOT NULL REFERENCES creators(id),
  workshop_type_id bigint NOT NULL REFERENCES workshop_types(id),
  UNIQUE (creator_id, workshop_type_id),
  template_funnel_id bigint NOT NULL REFERENCES funnels(id),
  fields jsonb NOT NULL DEFAULT '{}' CHECK (pg_column_size(fields) <= 4096),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())
consent_records(id bigserial PRIMARY KEY, contact_id bigint REFERENCES contacts(id),   -- nulled by forget
  channel text NOT NULL CHECK (channel IN ('email','sms')),
  class text NOT NULL CHECK (class IN ('transactional','marketing')),
  action text NOT NULL CHECK (action IN ('granted','withdrawn')),
  wording_version text NOT NULL, source text NOT NULL, ip_hmac text, at timestamptz NOT NULL DEFAULT now())
index consent_records_contact (contact_id, channel, at DESC)
trigger consent_records_append_only: rejects DELETE, and any UPDATE other than setting contact_id to NULL (forget)
ALTER TABLE contacts ADD COLUMN sms_opted_out_at timestamptz, ADD COLUMN visitor_tz text CHECK (length(visitor_tz) <= 64)
ALTER TABLE workflow steps config: send steps require class IN ('transactional','marketing') and stale_after_minutes (validated in workflows.js, no column)
```

---

## 4. Page template and custom fields

R-F10. URL. `/j/<creator slug>/<type slug>` on the registration host (`registration_host` setting). `/j/<creator slug>` serves the creator's page for the default workshop type. Creator links send people there through `/c/<slug>`, which records the click, sets `ca_vid`, and appends the click ref `k` (DESIGN R-12). A direct visit with no click still renders and counts as a `PAGE` candidate only (DESIGN R-25). The existing `/w/<template>/<creator>` link-template route (`engine-routes.js:280`) keeps working and, from phase F5, redirects through the same click handler to `/j/`.

R-F11. Render inputs:
- the master funnel's latest published version for the step `register`;
- `creator_pages.fields`;
- the session list from R-F12;
- a signed page token (`ca_v`, as `html-serve.js` issues today) carrying `creator_id`, `page_id`, `template_version`, the verified click ref from `k` if any, and issue time.

R-F12. Session picker. It shows `workshops` rows of the page's workshop type (index `workshops_type_next`, `016-custom-values.sql:19`) with:
- `status='scheduled'` and `registration_open`;
- `starts_at > now() + registration_cutoff_minutes` (owner setting, Q-F4);
- not full, when a capacity is set.

They are ordered by `starts_at` and capped at the next 6. With no session listed, the page shows a "Get notified of the next session" form that creates a sign-up with `session_key='none'`, and the journey's "new session" branch invites them when one is published. When a workshop type with live creator pages has no session in the picker, the owner gets one business-hours alert per type, because every creator of that type is sharing a page with nothing to book (from `alt/PROPOSAL.md`).

R-F13. Times. The server renders each session's start in the session's own `timezone` column, with its abbreviation, for example "Tue 6 Jan, 7:00 pm AEST" for a Brisbane session, using `Intl.DateTimeFormat` as `workshops.js:27` does. Dates, days and times are never typed into a page; they come from `workshops.starts_at` only. The page also emits the start as an ISO instant in a `<time datetime>` element. A 20-line inline script rewrites a second line under it in the visitor's own zone with `Intl.DateTimeFormat().resolvedOptions().timeZone`. With script off, the session-zone line still shows. The visitor's zone is posted with the form (R-F22), checked with the existing timezone validator (`platform.js:41`), and used for their quiet hours. An invalid zone is dropped, not stored.

R-F14. Custom fields use the existing tag system in `custom-values.js` (one-pass `{{namespace.key}}` replacement). New tags are `{{creator.display_name}}`, `{{creator.photo_url}}`, `{{creator.bio}}`, `{{session.list}}`, `{{session.next.day}}`, `{{session.next.date}}` and `{{session.next.time}}`. Every value is HTML-escaped. The photo URL is served from our media store only.

R-F15. Creator-facing pages show no price, rate or amount. A template lint (the publish step) rejects a template whose text matches the currency pattern already used by the creator-scope test (DESIGN R-92) unless the owner overrides it with a reason.

R-F16. Performance and caching. The page is rendered per request (sessions and fields change), with `Cache-Control: private, no-store` because it carries a signed token. The master template version is cached in process for 60 s, keyed by version id.

---

## 5. Registration and Zoom

R-F20. `POST /j/<creator slug>/<type slug>/register` accepts: first name, email, mobile (optional unless the template marks it required), `session_id` or `none`, email consent (required), SMS consent (separate box, unticked by default), the `ca_v` token, visitor zone, and a `form_nonce`.

R-F21. Validation at the boundary:
- email must be syntactically valid and not suppressed for transactional mail;
- mobile is parsed to E.164 with country from the visitor zone, else `+61`;
- `session_id` must be in the list R-F12 would show at submit time;
- the `ca_v` token must verify and must be under 12 h old; the click ref inside it is checked again (DESIGN R-12).

Failures re-render the page with field errors and keep the typed values.

R-F22. Consent capture. Stored on `contacts` (`email_consent_at`, `sms_consent_at` exist, `010:29-41`) plus a `consent_records` row: channel, class (`transactional` or `marketing`), wording version id, source page, the IP HMAC, time. The wording shown is versioned so a record proves what the person agreed to. The checkbox wording is the owner's and counsel's (Q-F6).

R-F23. One transaction does all of this, under the person advisory lock:
- contact upsert;
- `attribution.signup.record` (DESIGN §6), which dedupes on person plus session (DESIGN R-32);
- `workshop_registrants` insert through `workshops.register` (`workshops.js:235-281`), with the engine call as its `saveReferral` callback, as `engine-routes.js:226-236` does today;
- event `registration.created`.

R-F24. Zoom. After commit, `workshops.connect` tries the Zoom registrant within `REGISTER_BUDGET_MS` (8000). On failure or timeout the existing job `zoom_register` retries with backoff up to `MAX_ATTEMPTS` (6). The thank-you page never waits on Zoom; it says the join link is on its way.

R-F25. Duplicate submit. A second submit for the same person and session returns the same thank-you page and sends nothing new. Idempotency key: DESIGN R-62 sign-up key. A submit for a different session by the same person is a new sign-up and a new registrant. Leaving the first session is a separate "change session" link in the confirmation.

R-F26. Abuse. The existing `/p` limit (5 per 10 min per IP HMAC) applies, through the existing in-process limiter (`input.js:32`); the shared table is deferred until a second instance exists (DESIGN §20 limit 1). A honeypot field that must stay empty is added. CAPTCHA is not added in v1; R-81 observe rules show whether it is needed.

R-F30. Zoom down. While the job retries, the registrant has no join link. The journey's confirm step waits up to 30 minutes for `zoom.connected` (a new event emitted by `connect`), then sends the confirmation without the link and says it will follow. When the link arrives later, a "your join link" message is sent once, key `ws:<w>:link:<g>`.

R-F31. Zoom exhausted. After `MAX_ATTEMPTS`, the job raises an owner alert listing the registrant and session. The owner can retry from the console. If the session starts with registrants still unconnected, an alert fires 60 minutes before start.

R-F32. Zoom registrant dedupe. `workshop_registrants` is unique per workshop and contact (existing). `addRegistrant` on an email Zoom already has returns Zoom's existing join URL, which is stored.

R-F33. Cancel or reschedule. A cancelled session:
- ends every journey run waiting on it (`if_past` handling, `workflows.js:375`);
- sends a "session cancelled, pick another" message, class transactional, once per registrant, key `ws:<w>:cancel:<g>`.

A rescheduled session keeps its id. Revision 1 said waits re-read `starts_at` on the next tick. They do not: a parked `until_workshop` wait re-reads the workshop only when it wakes at its old time (`workflows.js:783-797`). Moving a session later works. Moving it earlier is broken: the run wakes after the new start, finds the time passed, and "carries on" (`workflows.js:794`), sending the day-before reminder after the session. Fix:
- `workshops.reschedule` already emits `workshop.rescheduled` per registrant (`workshops.js:118`). The workflow engine handles it by setting `resume_at=now()` on every run parked on an `until_workshop` wait for that workshop, in the same transaction. Each run re-evaluates against the new time on the next tick.
- Steps whose new due time has passed are skipped by `stale_after` (R-F41), never sent late.
- The journey sends one "new time" message per registrant, class transactional, key `ws:<w>:moved:<g>:<new start epoch>` (from `alt/PROPOSAL.md`).

R-F34. Join links are stored encrypted (`join_url_enc`, existing) and only decrypted at send time.

---

## 6. The workshop journey

One seeded workflow, "Workshop journey", trigger `registered` (`workflows.js:69-82`). The owner edits it in the builder. Seeds are applied by migration, idempotent on the workflow key `system.workshop_journey`.

| Step | Wait | Channel | Class | Skip when |
|---|---|---|---|---|
| Confirm, with join link and calendar file (`/w/event/<id>.ics`, `engine-routes.js:276`) | none (after `zoom.connected` or 30 min, R-F30) | email, then SMS if consented | transactional | |
| Day before | `until_workshop` offset -1440 | email, SMS | transactional | due time already passed at sign-up (`if_past=specific_step` to the next wait) |
| Hour before | `until_workshop` offset -60 | email, then SMS if consented (changed 16 Dec 2026) | transactional | due time already passed at sign-up |
| Starting now | `until_workshop` offset 0 | email, then SMS if consented (changed 16 Dec 2026) | transactional | more than 15 min late (`stale_after`) |
| Outcome | `wait_event` `attendance.recorded` or `attendance.no_show`, timeout 24 h after end | | | |
| Attended: thanks and replay | none | email | marketing until counsel says otherwise (OWNER-DECISIONS M3) | no replay URL on the session |
| Attended: sales handover | none | internal (`team.notify`) plus event `handover.ready` | internal | |
| No show: replay and next session | none | email, then SMS next day | marketing | |
| No outcome by timeout | | owner alert: report import failed | | |

R-F40. The journey replaces `workshop_reminders`. At funnel cutover, `workshops.reminders()` (`workshops.js:359-378`) stops sending for workshops that have the journey enabled. Existing `workshop_reminders` rows are converted into the seed's offsets once, by migration, so the owner's current timings carry over.

R-F41. Every send step has `stale_after_minutes`. When the tick runs later than `due + stale_after`, the step is logged `skipped_stale` and not sent. Defaults: 15 for "starting now", 120 for "hour before", 720 for "day before", none for confirm.

R-F42. Send idempotency. Each send writes `workflow_step_effects` keyed `wf:<run>:<step>` (existing). The outbox row carries a dedupe key `msg:<run>:<step>:<channel>`. A retry after a crash re-reads the key and does not send twice.

R-F43. Class rules at drain (`platform.js:462-521`):
- **transactional**: requires a valid address and no hard bounce or complaint suppression. It ignores marketing opt-out. Quiet hours do not apply because the person chose the session time.
- **marketing**: requires channel consent and no opt-out. Quiet hours apply.

Today every workflow message is marketing (`workflows.js:580`). The class becomes a required field on each send step. Two more workflow checks must follow the class, or a transactional reminder can be held past the session:
- the workflow `send_window` and `daily_cap` (`workflows.js:806-811`) apply to marketing steps only;
- the per-step consent check (`workflows.js:574-575`) requires marketing consent only for marketing steps. Transactional email needs a valid, unsuppressed address; transactional SMS still needs SMS consent, because the person ticked or did not tick that box (R-F22).

R-F44. Quiet hours are per recipient. Zone: the visitor zone captured at sign-up, else the contact's phone country default, else Australia/Brisbane. Window: the owner's existing `quiet_start_hour` and `quiet_end_hour` settings (`platform.js:47-48`), evaluated in the recipient's zone instead of the one platform timezone (`platform.js:422-430`). Revision 1 hard-coded 08:00 to 20:00; that was an invented pair of numbers and is removed. The owner's hours must sit inside the US TCPA window of 8am to 9pm recipient time for US numbers; the settings form refuses hours outside it. Counsel confirms AU (OWNER-DECISIONS M4). A message due inside quiet hours moves to the next allowed minute, computed with the zoned arithmetic `quietUntil` already does, so a daylight-saving change in the recipient's zone moves it correctly.

R-F45. Handover to sales emits `handover.ready` with the contact id, session key and creator id (no PII in the event). The sales team sees it in the console queue and through `team.notify`. Nothing is sent to GHL. If the owner wants sales to work in GHL, a person copies the lead across. That is their call and outside this system.

R-F46. Per-creator variation is limited to the template tokens (R-F14). Messages say who invited the person ("You're booked in through Sam") using `{{creator.display_name}}`. Creators cannot edit messages.

R-F47. Every message carries:
- the sender identity and a physical address in email (CAN-SPAM);
- for marketing, an unsubscribe link (`/u/<token>`, existing);
- for SMS, "Reply STOP to opt out" on the first marketing SMS to a number and at least once a month after that. Counsel confirms the cadence (Q-F6).

R-F48. Links inside messages go through `/mt/<message token>`, which records the click on the `messages` row and redirects. Revision 1 used `/m/`, which shares a prefix with `/m/auth`, the iOS universal-link path in the app site association (`engine-routes.js:289-292`). It never sets or changes attribution cookies, so a forwarded email cannot move credit.

---

## 7. Channels and providers

R-F50. Adapter contract (ADR-0013), one module per provider under `backend/engine/messaging/`:
```
send({ channel, to, from, subject, html, text, body, dedupe_key, class }) ->
  { provider_message_id } | throws { retryable: bool, reason: 'rate_limited'|'invalid_address'|'suppressed'|'provider_down'|'rejected' }
```
The drain retries `retryable` errors with the existing backoff (`platform.js:11`). Non-retryable errors mark the message failed and, for `invalid_address`, add a suppression.

R-F51. Email. A transactional email provider with webhooks for delivered, bounced and complained, and a sending domain the owner controls, set up with SPF, DKIM and DMARC. Transactional and marketing mail use separate streams or subdomains so a marketing complaint rate cannot hurt join-link delivery. The provider is the owner's choice (Q-F1). Postmark (separate message streams) and Amazon SES (configuration sets) both fit this contract.

R-F52. SMS. Twilio stays as the existing adapter, behind a Messaging Service so number pools and opt-out handling are set in one place. Sender:
- for AU recipients, a dedicated number or a registered alphanumeric sender ID (confirm current registration rules with the provider);
- for US recipients, a 10DLC-registered number, which is required for A2P SMS.

What the owner supplies is in Q-F2.

R-F53. Inbound webhooks, each signature-verified and idempotent on the provider event id:
- `/hooks/sms/inbound`: STOP, STOPALL, UNSUBSCRIBE, CANCEL, END and QUIT set `sms_opted_out_at` and add an SMS suppression for that number. START and UNSTOP clear it. HELP replies with the owner's help text. Any other text emits `message.replied` (an existing type never emitted today) and shows in the console inbox.
- `/hooks/sms/status`: delivered, undelivered, failed.
- `/hooks/email/events`: delivered, bounced (hard adds a suppression; soft is logged), complained (adds a marketing suppression), opened and clicked if the provider sends them.

R-F54. Opt-out timing. An opt-out is written in the webhook transaction, and the drain checks suppression at send time, so no message is sent after the webhook is processed. This is well inside the AU Spam Act 5 working days and the CAN-SPAM 10 business days.

R-F55. Failure handling. A provider outage shows as `provider_down` retryable errors:
- after 3 consecutive failed attempts for one channel, an owner alert fires;
- transactional messages keep retrying until their step's `stale_after`;
- marketing messages keep retrying for 24 h, then fail.

No silent drops. Every terminal state is recorded on the `messages` row.

---

## 8. Where funnel facts are stored

Revision 1 wrote every page view, message status and consent change into `attr_ledger`. That copied facts which already have an append-only or audited home, and made the credit ledger grow with page traffic. The ledger stays the credit and money record (DESIGN §11). Funnel facts live here:

| Fact | Stored in | Key |
|---|---|---|
| creator page provisioned | `admin_audit` | `provision:<creator_id>:<workshop_type_id>` |
| page viewed | `funnel_views` (`014-funnels.sql:51`) | existing |
| Zoom registrant connected | `workshop_registrants`, event `zoom.connected` | `zoom:reg:<workshop_id>:<contact_id>` |
| message queued, sent, delivered, failed, bounced, complained, clicked | `messages` row and its status history | `msg:<run>:<step>:<channel>`, `msgev:<provider event id>` |
| consent granted or withdrawn | `consent_records` (append only) | `consent:<contact_id>:<channel>:<class>:<event id>` |
| ready for sales | event `handover.ready` | `handover:<contact_id>:<session_key>` |

Per-creator message funnels are a `read.js` query that joins `messages` to the registrant's sign-up and its lead.

---

## 9. Analytics

Creator view (portal, hub, app), per session the creator has sign-ups in, counts only:
- page views (from `funnel_views`), sign-ups, confirmed (got a join link), attended, no-show, partners. Attended and partners follow DESIGN R-95: per session and total, never by day.

There are no names, emails or amounts. This extends `read.creatorWorkshops` (DESIGN R-91) with `page_views` and `confirmed`.

Admin view per session: the DESIGN `adminSession` table, plus these columns per creator and in total:
- messages sent and delivered by step;
- reminder-to-attend rate by step;
- opt-outs;
- Zoom connection failures.

Admin view per template version: sign-ups per page view, attendance rate, by `template_version`.

---

## 10. Build phases

These run alongside the attribution phases in DESIGN §21. Funnel phases do not move money, so they do not wait for money cutover.

| Phase | Ships | Removes | Gate |
|---|---|---|---|
| F1 Foundations | `creator_pages`, `provision` in approve, smoke check, `/j/` render with session picker, consent records | nothing | the owner previews three creator pages |
| F2 Registration | `/j/.../register` to engine plus Zoom, `zoom.connected` event | `referral_code` pre-fill (`views.js:29`) | a test registration appears in Zoom and the ledger |
| F3 Messaging | provider adapters, inbound webhooks, message class, per-recipient quiet hours, `/m/` links | nothing | owner receives every journey message on a test session |
| F4 Journey on | seeded journey enabled per workshop, owner turns off the matching GHL workflow by hand | `GHL_WORKSHOP_HOOK` relay (`server.js:294`), `workshop_reminders` sends for that workshop | one live session runs with zero GHL sends and zero duplicate messages |
| F5 Creator links | default links point to `/j/`; `/w/<slug>` serves `/j/` | GHL redirect (`server.js:578`), `GHL_APPROVED_HOOK` (`server.js:136`), `GHL_HOOK` (`server.js:285`), resends (`server.js:445`, `:453`) | a week with no GHL write in the outbound test log |
| F6 Cleanup | `MOBILE_AUTH_EMAIL_HOOK` moved to our email adapter after Q-F9 | `mobile-auth.js:23` relay | no `GHL_*_HOOK` left in code; the outbound-host test passes |

Rollback per phase: F1 to F3 are additive. F4 rollback re-enables the GHL workflow and the relay flag for that workshop. F5 rollback points `/w/<slug>` back at the old redirect. Each removal is behind a flag for one release before the code is deleted.

---

## 11. What pages someone at 3am

Policy (ADR-0017): only what hurts a guest in the next few hours pages someone. Everything else goes to the business-hours queue or the weekly digest. The minute values below are engineering defaults for DevOps to tune, not business figures.

| Alert | Condition | When | Action |
|---|---|---|---|
| Registration failing | any 5xx on `POST /j/.../register`, or an engine error that rolls a registration back (engine mode, R-F23) | page now | roll back with `attribution_mode='shadow'`, which takes the engine out of the request path; then investigate |
| Synthetic probe failing | a scripted request follows a test creator link, renders the page, and finds a session list or notify form; two failures in a row | page now | check the app and database |
| Join links missing | a session starts within the owner-set window (OWNER-DECISIONS Z3) with registrants lacking a join URL | page now | check Zoom status; retry from console; send the room link by hand |
| Transactional sends failing | 3 consecutive retryable failures on a channel while a transactional step is due for a session starting within the same window | page now | check provider status; the drain keeps retrying until `stale_after` |
| Journey stalled | transactional steps due more than 5 minutes ago for a session starting within the same window | page now | the tick or the process is down; restart; stale steps skip safely |
| Provider down, nothing urgent queued | 3 consecutive retryable failures, no transactional step at risk | business hours | check provider status |
| Report import failed | no attendance outcome 24 h after a session ended | business hours | re-run import from console |
| Session list empty for a type | R-F12 | business hours | schedule a session |
| Bounce or complaint spike | owner-set threshold after two weeks of data | business hours | pause marketing class; check domain reputation |

---

## 12. Open questions for the owner (funnel)

All of these are now in `OWNER-DECISIONS.md`, merged with the other designs' questions. Map: Q-F1 to M1, Q-F2 to M2, Q-F3 to Z1, Q-F4 to Z2, Q-F5 to M5, Q-F6 to M3 and M4, Q-F7 to R5, Q-F8 to Z4, Q-F9 to R6, Q-F10 to R7. The list below is kept for reference.

- Q-F1. Email provider and sending domain. We need a domain you control and DNS access for SPF, DKIM and DMARC.
- Q-F2. SMS: which countries you text. For AU, a dedicated number or alphanumeric sender ID. For US, a 10DLC brand and campaign registration in your business name. Who holds the Twilio account?
- Q-F3. Zoom licence: Meetings or Webinars, and the expected registrant count per session (to set capacity).
- Q-F4. Registration cutoff: how many minutes before start the session leaves the picker.
- Q-F5. Reminder timings and copy: keep day before, hour before and starting now, or use your current `workshop_reminders` timings?
- Q-F6. Counsel: consent wording, which messages count as transactional, quiet hours for AU, STOP reminder cadence.
- Q-F7. Bounce and complaint alert thresholds, set after two weeks of data.
- Q-F8. Replay: where recordings are hosted and how long replay links stay live.
- Q-F9. Where `MOBILE_AUTH_EMAIL_HOOK` points today and what it sends.
- Q-F10. Sales handover: who works the queue, and what "ready for sales" means beyond "attended".
