# Creator Army: what to build, what to sync from GHL, what to skip

Built 12 Dec 2026 from the three journey walks (`journey-audience.md`, `journey-creator.md`, `journey-owner.md`), the five GHL inventories (`ghl-inventory-1.md` to `-5.md`) and the GHL lane notes in `research/ghl/` (`events.md`, `funnels.md`, `integrations.md`, `tracking.md`, `workflows.md`, `zoom.md`, `amala-workflow.md`). App state was re-checked against `creator-portal-build/` including migration `010-accounts-hub.sql`. The owner "Pay all" hold gap is still present in `lib/payouts.js` `payAll` and `lib/hub.js` `pendingPayouts`.

Short references used below: A = journey-audience step, C = journey-creator step, O = journey-owner step, E = edge case in that file. I1 to I5 = ghl-inventory files. ev, fn, int, trk, wf, zm, amala = the `research/ghl/` files.

How the call was made:
- BUILD IN APP when the feature carries creator attribution, decides a commission, or is something the creator sees. GHL cannot hold these well: its attribution is UTM and session based, custom values are location wide, and creators should not be GHL users (I4 s8, I5 gaps 1 to 4).
- USE GHL VIA SYNC when the sales team already works the feature in GHL, it is a large surface to rebuild, and the app only needs the outcome back.
- SKIP when nothing in the journey needs it.

No figures below are new. Reminder offsets, limits and field names come from the cited files. Anything Brodie has to set is marked **[Brodie sets]**.

---

## 1. Every step that is not fully done

| Step | Gap today | GHL feature that solves it | Decision |
|---|---|---|---|
| C2, O8 Apply twice | No unique key on `applications.email_hmac` | Contact upsert with duplicate rule by email or phone (I1 1.2) | BUILD IN APP. Applications are creator records |
| C3 Decline | `store.decline` tells nobody | Workflow Send Email off a tag or webhook (I5 3.3) | USE GHL VIA SYNC. Add `GHL_DECLINED_HOOK`, GHL sends |
| O6 Applicant follow-up | Lives only in a GHL workflow off `GHL_HOOK` | Form Submitted trigger, Send Email and SMS (I5 3.2, 3.3) | USE GHL VIA SYNC. Already wired, keep |
| O10, O42 ABN, GST, statements | No tax fields, no RCTI | Affiliate W-8 and W-9 fields (I2 3.8) | BUILD IN APP. Needed before payout |
| C7 Forgot password | Owner reset only | None needed, GHL affiliate portal has its own login (I2 3.3) | BUILD IN APP. Small |
| C1 Creator recruits creator | No referral by creator | Affiliate sub-affiliate link and second-tier commission (I2 3.1) | SKIP for now. Only if Brodie sets a recruiter rate |
| C26 Levels with perks | Milestones only | Community leaderboard (I2 5.2) | SKIP until Brodie sets tiers and perks |
| A3, O16 Workshop sessions | One date from `NEXT_WORKSHOP` env, no session table | Class booking calendar with seats, recurring webinar schedule, custom values (I5 1.1, ev W3 W5, I5 5.1) | BUILD IN APP. Everything after it hangs off the session |
| A3, O17 Registration page per session | Static `/w/` or GHL page at `WORKSHOP_URL` | Webinar funnel registration, confirmation and broadcast pages (ev W4, I3 s1) | BUILD IN APP. Keeps creator code on our own form |
| A4, E1, O19 Duplicate registration | New row each submit, counts inflate | Contact upsert, sticky contact on forms (I1 1.2, I3 s4) | BUILD IN APP |
| A4 Session chosen not stored | No `session_id` | Dropdown custom field workaround (ev W5) | BUILD IN APP |
| A5 Confirmation email and SMS | App sends nothing | Calendar notification `confirmation`, webinar recipe (I5 1.8, ev W4) | BUILD IN APP for timing and content, delivery through GHL (see build item 5) |
| A6 Calendar invite | None | Funnel thank-you step with calendar add (I3 needs table) | BUILD IN APP |
| A7 Personal Zoom join link | No Zoom integration | GHL cannot do it for group sessions: event and class calendars take a static Zoom URL only (ev s3, I5 1.9) | BUILD IN APP with Zoom API (zm 3.2, 3.4) |
| A8 Reminders | None | Calendar `beforeTime[]` reminders, workflow Wait until appointment time (I5 1.8, ev W2) | BUILD IN APP (schedule), delivery through GHL |
| A9 Join tracked | None | Trigger links (I3 s9, trk 3.3) | BUILD IN APP as a signed `/j/<token>` redirect |
| A10, O21 Attendance with minutes | Email-only webhook, latest row only, no duration | No native Zoom attendance import in GHL (I5 2.1, ev W3) | BUILD IN APP from Zoom webhooks and report (zm 3.5, s4) |
| A11 No-show | Implied by empty `attended_at` | Appointment status `noshow`, afterTime follow-ups (ev 2.3, W1 step 11) | BUILD IN APP |
| A12 Replay | None | On-demand webinar with Video Tracking trigger by % watched (ev W6) | BUILD IN APP |
| A13 Post-workshop follow-up | None | Workflow with goal event, stop on response (I5 3.1, wf 4.3) | BUILD IN APP (engine), delivery through GHL |
| A14, O24 Book a sales call | None | Round robin calendar, availability schedules, free slots, reschedule and cancel (I5 1.1 to 1.5) | USE GHL VIA SYNC. Data back: appointment and status |
| A15, O25, O26 Pipeline and call outcome | Nothing knows a call happened | Pipelines, opportunity status, lost reasons, owner (I2 1.1 to 1.5) | BUILD IN APP a thin lead record fed by GHL sync. Reps keep working in GHL |
| C17 Creator sees "call booked" | None | No creator-facing view in GHL (I5 gap 3) | BUILD IN APP |
| A16, O27 Payment link per lead | Attribution by Stripe email only | Text to Pay invoice link, order form (I2 2.11, 2.3) | BUILD IN APP with Stripe Checkout metadata |
| E4, O29 Paid with another email | Saved with no commission and no queue row | None, GHL matches by contact (int 1.4) | BUILD IN APP |
| O31 Bank transfer or finance sale | No manual entry | Record payment permission, manual transactions (I5 s10) | BUILD IN APP |
| A18, O32 Instalments past day 90 | Each charge attributed fresh | Affiliate commission length: first payment or recurring for a set time (I2 3.1) | BUILD IN APP once the rule is written **[Brodie sets]** |
| C21, O39 Hold on owner Pay all | `payAll`, `pendingPayouts` skip `HOLD` | Commission `dueAt` then `approved` (I2 3.6) | BUILD IN APP. Fix first |
| E8, O33 Sale after 90 days | Silent | Commission status `denied` (I2 3.6) | BUILD IN APP |
| E10, C (leave) Inactive creator | Cannot log in to see earned money | Affiliate suspend keeps ledger (I2 3.2) | BUILD IN APP. Rule **[Brodie sets]** |
| C19, O52 Sale, payout, review, clawback alerts | Bell only | Workflow Send Email and SMS off inbound webhook (I5 3.2, 8.2) | USE GHL VIA SYNC. One creator-events hook |
| O51 Broadcast to creators | In-hub only | Email campaigns, bulk SMS (I4 s2, s3) | USE GHL VIA SYNC. Creators are GHL contacts already |
| A21 Partner onboarding | No partner record | Membership offer granted on purchase, Grant Offer action (I2 4.2, I5 3.3) | BUILD IN APP the partner record and status. Where the onboarding content lives **[Brodie confirms]** |
| O4, O56 Team logins and actor audit | One shared admin login, no actor column | Users with roles and `assignedDataOnly`, audit logs (I5 s10, 9.1) | BUILD IN APP |
| O38 Stripe backfill and reconciliation | No backfill job | Transactions list (I2 2.5) | BUILD IN APP |
| O54 Report by session and source | Per link only | Appointment and webinar analytics, attribution widgets (I4 s9, ev 4.5) | BUILD IN APP |
| O34, O55 Rep performance | None | Agent report, call reporting (I4 s9, I1 9.7) | USE GHL VIA SYNC. App shows creator column only |
| E12 Unsubscribe and STOP | Consent captured, opt-out not | Contact `dndSettings` per channel (I1 1.1) | BUILD IN APP for our sends, mirror GHL DND |
| E13 Erase a person | No erase action | Delete contact (I5 3.3) | BUILD IN APP. Keep ledger, drop PII |
| E14 Self-referral | No check | None | BUILD IN APP. Small |
| E9 Losing creator sees nothing | Last touch takes all, silently | None | SKIP. Write the rule on the creator terms page instead |
| C15 Creator sees registrant names | Counts only by design | Affiliate portal lists leads and customers (I2 3.5) | SKIP until Brodie decides. Privacy call, not code |
| O13 Dead link misses | Not logged | None | BUILD IN APP. One log row |
| A1, C25, O43 to O48 Content Rewards | Built (live view pulls need connector keys) | None in GHL | Done. Not a GHL item |
| A2, A3 Creator links still go to GHL | With `WORKSHOP_URL` set, `/c/` redirects to the GHL page (`server.js` `ghlLink`), so sessions, the picker, Zoom links and reminders built in-app are skipped for every creator click | None | BUILD IN APP. Point `/c/` at `/w/` once item 5 ships; if the GHL page stays, its hook must carry `session_id` (critic pass) |
| E11 Session moved or cancelled | `cancelled` status exists in item 5, nothing moves people or tells them | Calendar `reschedule` and `cancellation` notifications (I5 1.8) | BUILD IN APP (item 5a, critic pass) |
| A7 Session full | Zoom error 3043 is listed, the visitor outcome is not | Class calendar closes the slot when full (ev s3) | BUILD IN APP. Close the session, offer the next one (item 7, critic pass) |
| A10 Joined without their own link | A forwarded or generic link gives a participant row with no `registrant_id`; that person is never marked attended | None | BUILD IN APP. Unmatched participant queue (item 10, critic pass) |
| A14, O24 Matching GHL bookings back | The app stores no GHL contact id anywhere, so `AppointmentCreate` and `OpportunityStatusUpdate` events cannot be tied to a lead | Contact id on every GHL event (int 6) | BUILD IN APP. `ghl_contact_id` on the lead (item 13, critic pass) |
| O23 Reps see attendance | Once attendance moves into the app, GHL no longer learns who attended, so GHL tasks, pipeline and smart lists go blind | Inbound webhook trigger (I5 3.2) | USE GHL VIA SYNC. Lead events out (item 13a, critic pass) |
| A16, O27 Rep makes the pay link | Item 14 puts the button in the app, but reps have no app login until item 21 | Custom field on the contact (I1 1.1) | BUILD IN APP. Push a per-lead `/pay/<token>` URL to GHL (item 14, critic pass) |
| A18 Instalment charges | `enrichCharge` finds the product through the Checkout Session by `payment_intent`; subscription invoice charges have no such session, so every later instalment would land in `needs_review` with no creator | None | BUILD IN APP (items 14 and 16, critic pass) |
| C5 Agreement version changes | Only `/start/` compares versions, hub pages do not re-ask | None | BUILD IN APP. Small (item 27, critic pass) |
| C8 Quiz not passed | Links credit before the rules quiz is passed | None | Rule **[Brodie sets]** (critic pass) |
| O3 Relay failures | More traffic now rides GHL hooks (decline, creator events, reminders); a failed reminder sends nothing and nobody sees it | Workflow execution log (wf s5) | BUILD IN APP. Relay health (item 26, critic pass) |
| E13, O57 Erase and retention | Item 24 erases in the app only; the person stays in Zoom and GHL; no retention period | Delete contact (I5 3.3) | BUILD IN APP (item 24, critic pass) |

---

## 2. Build list in journey order

P0 means fix before anything else because money is wrong today. Everything else runs in the order the person meets it.

### Creator side

#### 1. One application per person (C2, O8)
GHL behaviour: duplicate rule identifies a person by email, phone or both, in a set priority, then updates instead of creating (I1 1.2).

Build: unique partial index on `applications(email_hmac)` for open applications; a repeat submit updates the existing row and logs the attempt. Extends `store.apply`, `lib/input.js` `cleanApplication`.

#### 2. Decline relay (C3)
GHL behaviour: workflow fires on inbound webhook, sends the email (I5 3.2, 8.2).

Build: `GHL_DECLINED_HOOK` relayed from `store.decline` the same way `issue()` relays approval, with resend through `/admin/queues`. Extends `lib/relay.js`.

#### 3. Tax identity before first payout (O10, O42)
GHL behaviour: affiliate record carries tax form fields and VAT id (I2 3.2, 3.8).

Build: ABN, GST registered yes or no, encrypted like `payout_details_enc`; payout blocked until filled; statement CSV per payout. Whether RCTI is needed **[Brodie confirms with accountant]**. Extends `lib/payouts.js`, `/hub/payouts`.

#### 4. Self-serve forgot password (C7)

Build: emailed one-time reset token through the GHL creator hook. Extends `hub.setPassword`.

### Audience side

#### 5. Workshop sessions (A3, O16)
GHL behaviour to copy: class booking calendar, `appointmentPerSlot` as seats, slot closes when full (ev s3, W3); recurring webinar schedule daily, weekly or monthly with end after N or on a date, and the registrant picks nothing (ev W5), which we improve on with a picker; custom values `workshop_date`, Zoom link, replay link as single sources for every message (I5 5.1).

Build: `workshop_sessions` (start_at, timezone, duration, capacity, status `scheduled | live | ended | cancelled`, zoom_kind `meeting | webinar`, zoom_id, replay_url, replay_expires_at) and `registrations.session_id`. Admin page to add, edit, cancel. `/w/` reads the next open sessions instead of `NEXT_WORKSHOP`. Meeting or webinar licence choice **[Brodie confirms]**: zm s6 says a Pro meeting suits interactive sessions under 500, webinars are view only.

Cut-over: `/c/` must send people to `/w/` (not to `WORKSHOP_URL`) once sessions exist, or every creator click bypasses items 5 to 11. If the GHL page is kept, it must pass the session id back on `/hooks/ghl/registered`.

#### 5a. Reschedule and cancel a session (E11)
GHL behaviour: `reschedule` and `cancellation` notification types (I5 1.8).

Build: owner moves a session's time or cancels it. On a move: update the Zoom meeting, keep registrants, re-send confirmation with a new `.ics` (`SEQUENCE` bump), re-time pending reminders. On cancel: offer the next open session with one-click move (new Zoom registration, new join link), stop reminders, cancel the Zoom registrant. Both are engine triggers (item 9).

#### 6. Registration with session picker and dedupe (A4, E1, O19)
GHL behaviour: form hidden fields filled from URL params, sticky contact prefill, consent checkbox, on-submit redirect (I3 s4); First Attribution never changes, Latest changes on each submit (trk s5 rule 1).

Build: one registration per person per session (unique on email_hmac plus session_id); keep `first_touch_creator` and `last_touch_creator` on the person; metrics count people, not rows. Moving to another session updates the row. Extends `/api/register`, `store.register`, `/hooks/ghl/registered`, `groupedMetrics`.

#### 7. Zoom registrant and personal join link (A7)
Zoom behaviour: `POST /meetings/{id}/registrants` or `/webinars/{id}/registrants` returns a unique `join_url` and `registrant_id`; no `join_url` when approval is manual; error 3043 at capacity; 3 registrations per day per registrant; 100 create or update calls per host per day (zm 3.2, 3.4, s5).

Build: S2S OAuth credentials in the existing encrypted settings; register on sign-up, store `zoom_registrant_id` and `join_url` (encrypted); retry queue on 429. New `lib/zoom.js`. Session create sets registration required with auto approval, since the registrants API gives no personal `join_url` otherwise (zm 3.2). On 3043 mark the session full and show the next open one on the form. If Zoom registration fails after retries, the person is still registered and goes to `/admin/queues`, so the confirmation is never sent without a join link.

#### 8. Confirmation page and calendar invite (A5, A6)
GHL behaviour: funnel thank-you step with calendar add (I3 needs table); confirmation notification on booking (I5 1.8).

Build: thank-you page showing session time in the visitor's zone, `.ics` download plus Google and Outlook add links, updated `.ics` on reschedule (`SEQUENCE` bump). Extends `lib/views.js`.

#### 9. Messaging engine with reminders, opt-out and tracked join (A5, A8, A9, A13, E12)
GHL behaviour to copy:
- Calendar notification object: receiverType, channel `email | sms | whatsapp | inApp`, notificationType `booked | confirmation | cancellation | reminder | followup | reschedule`, `beforeTime[]` and `afterTime[]` offsets (I5 1.8, ev 2.4).
- Webinar recipe defaults: 24 hours, 1 hour, 10 minutes before (ev W4 step 6).
- Workflow builder: triggers with filters, If/Else, Wait (time or until event time), Goal, stop on response, allow re-entry, time window, draft and publish with versions, execution log (I5 3.1, wf s1, s4, s5).
- Trigger link: tracked link that logs the click against the person (I3 s9).
- Per-channel DND on the contact (I1 1.1).

Build: port the AMALA engine as `amala` "What to reuse" lists (tables, registries, `validate`, `enrol`, `emit`, `tick` with `FOR UPDATE SKIP LOCKED`, `simulate`, versions) with creator-army triggers (registered, session reminder due, joined, attended, no-show, replay watched, call booked, paid) and steps (wait, wait until session time, if/else, goal, send email, send SMS, webhook out, notify admin, end). Use `Intl` time zones, not the AMALA fixed offset. `/j/<token>` logs the join click and redirects to the Zoom `join_url`. Opt-out per channel stored on the registration and checked before every send. Quiet hours **[Brodie sets]**.

Delivery: send through GHL so replies land in the team's GHL inbox (INFERRED that the GHL conversations messaging API carries outbound sends, I4 s3). The app owns timing, content and the send log.

#### 10. Attendance with minutes (A10, O21)
Zoom behaviour: `meeting.participant_joined` and `participant_left` webhooks for a fast first pass; on `meeting.ended` pull `/report/meetings/{id}/participants?include_fields=registrant_id`, retry while durations read 0, sum rows per `registrant_id` because rejoins create new rows, do not match on email; ignore waiting-room events (zm 3.5, s4). Webhook needs the CRC challenge and signature check (zm s4).

Build: `attendance` per registration (first_join_at, last_leave_at, seconds); state `attended` at a minimum watch time **[Brodie sets]**; creator dashboard reads it. Participants with no `registrant_id` (forwarded link, joined from another account) go to an unmatched queue with their Zoom display name and minutes, and the owner matches them to a registration by hand; matching is audited and sets attendance the same way. Keep `/hooks/ghl/attended` as fallback. Extends `store.register` metrics, `portal.report`.

#### 11. No-show state and replay page (A11, A12)
GHL behaviour: appointment status `showed | noshow`, follow-ups on `afterTime[]` (ev 2.3, W1 step 11); on-demand video with a Video Tracking trigger filtered by % watched (ev W6).

Build: `no_show` set when the session ends with no attendance; replay at `/r/<token>` gated by a personal token, expires at `replay_expires_at`, logs views and furthest % reached; no-show and attended tracks in the engine (item 9), each ending on the goal "call booked or paid".

#### 12. Lead record and pipeline (A15, O25, O26, C17)
GHL behaviour: opportunity with pipelineStageId, status `open | won | lost | abandoned`, monetaryValue, assignedTo, source, lostReasonId, lastStageChangeAt (I2 1.2, 1.3); triggers Pipeline Stage Changed, Opportunity Status Changed, Stale Opportunities (I2 1.1).

Build: one `leads` row per person carrying first and last touch creator, session, stage (`registered, attended, no_show, call_booked, call_showed, call_no_show, won, lost`), rep, lost reason, timestamps. Stages move from app events and from GHL sync (item 13). The creator funnel adds "call booked" and "won" as counts, no names. Extends `portal.report`, admin overview.

#### 13. Sales call booking via GHL (A14, O24)
GHL behaviour kept in GHL: round robin calendar in `RoundRobin_OptimizeForAvailability` or `RoundRobin_OptimizeForEqualDistribution`, team member priority, availability schedules, minimum notice, reschedule and cancel, per-booking Zoom (I5 1.1, 1.3, ev W1).

Build: booking link on the thank-you, replay and follow-up messages opens the GHL widget with the lead id in the URL; GHL appointment events come back on a signed hook (`AppointmentCreate`, `AppointmentUpdate`, `OpportunityStatusUpdate`, int 6) and move the lead stage. Extends `/hooks/ghl/*` with `GHL_INBOUND_SECRET`.

Matching: GHL events carry the GHL contact id, not our lead id, and the app stores no GHL id today. Store `ghl_contact_id` on the lead from the registration relay response or the inbound registered hook; match GHL events on it, then on email HMAC, then phone HMAC; anything unmatched goes to `/admin/queues`.

#### 13a. Lead events out to GHL (O23)
GHL behaviour: inbound webhook trigger starts a workflow that can tag, create a task or move an opportunity (I5 3.2, 3.3).

Build: one `GHL_LEAD_EVENTS_HOOK` fired on attended (with minutes), no-show, replay watched, session moved, paid. Without it, moving attendance into the app leaves reps' GHL tasks, smart lists and pipeline with no attendance data. Same relay and resend path as item 2.

#### 14. Attributed checkout link per lead (A16, O27)
GHL behaviour: Text to Pay creates an invoice and sends its pay link by SMS and email in one call (I2 2.11); prices can be one-time or instalments (I2 2.2).

Build: "Create payment link" on the lead creates a Stripe Checkout Session with `client_reference_id` = lead id and metadata creator code; closer copies or sends it through GHL. Attribution order in `syncCommission`: session metadata, then email HMAC, then phone HMAC. Extends `lib/payments.js`, `lib/stripe.js`.

Details that break if missed:
- Reps work in GHL and have no app login until item 21. Write a per-lead `/pay/<token>` URL to a GHL contact custom field (through item 13a); opening it creates the Checkout Session at that moment, so reps send it from GHL without logging in.
- Session `metadata` is not copied to the charge. Set the lead id and creator code on `payment_intent_data.metadata` (one payment) or `subscription_data.metadata` (instalments), and have `enrichCharge` also read the Checkout Session's `client_reference_id`.

#### 15. Unattributed seat queue and manual sale entry (E4, O29, O31) (P0)


Build: any seat payment with no commission lands in `/admin/queues` with "credit to creator" (picks a lead or creator, writes the commission at the rate in force, audited); manual sale entry for bank transfer or finance with evidence note. Extends `store.queues`, `approvePayment`.

#### 16. Instalments and out-of-window sales (A18, E8, O32, O33)
GHL behaviour: commission length set to first payment only or recurring for a set time (I2 3.1); `denied` status for non-paying events (I2 3.6).

Build: later instalments follow the creator credited on the first charge of the same customer, inside the rule **[Brodie sets: does "within 90 days" mean the click to each charge, or the first charge?]**; a sale outside the window writes a zero line marked `outside_window` so owner and creator see it.

Product check for later instalments: `enrichCharge` looks up the Checkout Session by `payment_intent`, which subscription invoice charges do not have, so today each instalment after the first would go to `needs_review` with no creator. Resolve invoice charges through `invoice.subscription` to the subscription's metadata and price product.

#### 17. Hold on every payout path (C21, O39) (P0)

GHL behaviour: commission is `pending` until `dueAt`, then `approved` (I2 3.6).

Build: apply `commissionState` (`HOLD`) inside `payouts.payAll` and `hub.pendingPayouts`, same filter the creator request uses.

#### 18. Partner record (A21)
GHL behaviour: purchase grants a membership offer, workflow Grant Offer action (I2 4.2, I5 3.3).

Build: `partners` row created on a seat payment (status `paid, agreement_signed, onboarding, active`), "partner started" in metrics reads from it. Onboarding content location **[Brodie confirms]**.

### Owner side, alongside

#### 19. Creator alerts (C19, O52)
One `GHL_CREATOR_EVENTS_HOOK` for sale, payout paid, post reviewed, clawback; GHL sends. Extends `lib/relay.js`.
#### 20. Inactive creator read-only payouts (E10)
Login allowed to `/hub/payouts` only; payout rule **[Brodie sets]**. Extends `hub.login`.
#### 21. Team users and actor audit (O4, O56)
GHL behaviour: user role `admin | user` with per-feature booleans and `assignedDataOnly` (I5 s10). Build: `admin_users` with roles owner, sales, assistant; `actor` column on `admin_audit`.
#### 22. Stripe backfill (O38)
Nightly list of charges since the last event, fed through the same idempotent `stripe_events` path.
#### 23. Session and source report (O54)
Registrations, show rate, no-shows, replay views, calls booked, won, by session and by creator link.
#### 24. Erase and self-referral (E13, E14)
Erase drops PII, keeps HMACs and ledger; flag a sale whose buyer email or phone HMAC matches the creator's own. Erase also cancels the Zoom registrant and fires an erase event to GHL so the contact is deleted there. Retention job drops registrant PII after a set period **[Brodie sets]**.
#### 25. Dead link log (O13)
One row per unknown or inactive code hit.
#### 26. Relay health (O3)
Count and age of failed relays and failed sends on the admin overview, oldest first in `/admin/queues`; owner alert when a reminder fails inside an hour of session start.
#### 27. Agreement re-prompt (C5)
Hub pages redirect to the agreement step when `agreement_version` is behind the current version. Extends `renderHub`.

---

## 3. GHL features beyond the ask

| GHL feature | Why it helps this business | Call |
|---|---|---|
| Reminder cadence (I5 1.8, ev W4) | Reminders drive show rate, and only attendees reach the sales call | BUILD (item 9) |
| No-show recovery (ev W1 step 11) | A no-show can still buy inside 90 days and still pays the creator | BUILD (item 11) |
| Replay page with % watched (ev W6) | Gives no-shows a second path to a call and shows intent to closers | BUILD (item 11) |
| Round robin booking calendar (I5 1.1) | Spreads post-workshop calls across closers; the team already works GHL calendars | SYNC (item 13) |
| Generate One-Time Booking Link action (I5 3.3) | Single-use booking link per lead keeps the lead id on the booking | SYNC |
| Conversation inbox, assignment, followers (I1 s7) | Closers already reply here; rebuilding it adds nothing to attribution | SYNC |
| Inbox SLAs and speed to lead (I1 7.4) | Speed to lead after registration is named as the conversion lever | SYNC |
| Tasks "call attendee after workshop" (I1 s6) | Turns attendance into a closer to-do with an owner | SYNC. App fires the hook on `attended` |
| Missed call text back (I1 9.4) | A lead calling back after a missed call is hot | SYNC |
| Call recording and transcription (I1 9.5) | Settles "did the lead mention the creator" commission disputes | SYNC |
| Conversation AI on SMS (I5 4.2) | Answers "what time is the workshop" and rebooks no-shows | SYNC, only after compliance review |
| Voice AI (I5 4.3) | Inbound questions; outbound reminder calls need compliance review | SKIP for now |
| Trigger links (I3 s9) | Logs who clicked join or book from a message | BUILD as `/j/` and booking redirects (item 9) |
| Custom values (I5 5.1) | One place to change the date and link for every template | BUILD as session fields (item 5) |
| Smart lists (I1 s2) | "Registered not attended", "attended no booking" daily queues | BUILD as admin filters on `leads` |
| Lost reasons (I2 1.3) | "Why didn't they buy" by creator and session | BUILD (item 12) |
| Stale opportunities trigger (I2 1.1) | Catches attendees nobody followed up | BUILD as an engine trigger |
| Affiliate manager (I2 s3) | Same shape as the creator programme, but no attendance event, no creator-facing control and no Content Rewards | SKIP. The app already does this better; borrow its field model only |
| Affiliate media (I2 3.4) | Ready posts for creators | Done in the hub content library |
| Second-tier commission (I2 3.1) | Pays creators who recruit creators | SKIP until a rate is set **[Brodie sets]** |
| Coupons per creator (I2 2.7) | A fallback attribution key at checkout | SKIP. No discount in the offer; checkout metadata covers it |
| QR codes (I3 s8) | A slide QR during the live workshop pointing to the booking page | BUILD as a QR of the session's tracked booking link, any QR library |
| URL redirects, vanity paths (I3 s10) | `/name` is easier to say on video than `/c/code` | BUILD. A route table over `creator_links` |
| SEO share image and title (I3 s13) | Controls the preview when a creator posts the link | BUILD. Per page meta on `/w/` |
| Surveys with disqualify rules (I3 s5) | Knock-out questions on the creator application; post-workshop qualifier before booking | BUILD on `application_questions`; qualifier later |
| Review requests and video testimonials (I4 s7) | Attendee proof for creators to post | BUILD a testimonial capture after the workshop; skip Google reviews |
| Email campaign stats per creator (I4 s2) | Shows which creators' audiences open and click | BUILD in the engine send log |
| Facebook Conversion API (trk 3.5) | Only if the business runs its own paid ads | SKIP unless paid ads start |
| Ad Manager, ads reporting (I4 s5, s6) | Creators drive traffic, not ads | SKIP |
| Social Planner (I4 s4) | Creators post from their own accounts | SKIP |
| Funnel split testing (I3 s1) | Useful once registration traffic is real | SKIP for now |
| WhatsApp (I1 8.3) | May beat SMS for audiences outside AU and US | SKIP until audience location data says so |
| Memberships and courses (I2 s4) | Partner training after purchase | SKIP. Decide with item 18 |
| Communities (I2 s5) | Creators already have Discord in onboarding | SKIP |
| Invoices and recurring schedules (I2 2.8, 2.9) | Stripe Checkout covers the seat | SKIP |
| Snapshots (I5 s6) | Only useful if each creator got a sub-account | SKIP |
| Phone numbers, IVR, number pools (I1 s9) | Channel attribution, not per creator | SKIP rebuild; team keeps GHL phone |
| Blogs, websites, chat widget, store (I3) | Nothing in the journey uses them | SKIP |

---

## Open decisions for Brodie

1. Minimum minutes for "attended".
2. Quiet hours for reminders.
3. Zoom meeting or webinar licence for workshops.
4. Instalment rule inside the 90 day window.
5. Whether an inactive creator is paid on earlier touches.
6. Whether creators see registrant first names.
7. RCTI or creator invoices for payouts.
8. Where partner onboarding content lives.
9. Whether creator links credit before the rules quiz is passed (C8).
10. How long registrant PII is kept (O57).
11. What "net cash" means for a finance or bank transfer sale entered by hand (item 15), and whether GST comes out of net before the 5%.
12. Whether there is a minimum payout amount (C23).
