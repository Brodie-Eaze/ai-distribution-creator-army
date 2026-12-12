# Audience journey: creator post to onboarded partner

Scope: one audience member, from seeing a creator post to becoming an onboarded AI Distribution partner. For each step: what happens, what the system must do, and whether the creator portal at `creator-portal-build/` does it today. Status was checked against `server.js`, `lib/*.js` and `db/migrations/001` to `009` on 12 Dec 2026. `research/ghl/` was empty, so GHL capability notes come from how the app already relays to GHL, not from a GHL teardown.

Status key: **yes** = built, **partial** = some of it, **no** = nothing in the app.

## Summary

The app already owns attribution and money: click capture, cookie, registration credit, the GHL relay, Stripe charge, refund and dispute handling, 5% of net, the 14 day hold, clawbacks and manual payouts. It owns none of the audience communication. Confirmation, reminders, SMS, calendar invites, Zoom join links, attendance (other than an inbound webhook), replay, follow-up, call booking, sales-call tracking, the checkout link and partner onboarding all live in GHL, Zoom and Stripe, or nowhere.

The GHL features worth rebuilding are the ones that carry attribution data: workshop sessions with dates, per-registrant Zoom join links, the confirmation and reminder sequence, attendance from Zoom, the booking calendar, and the sales pipeline (call booked, call held, won, lost). Without them, a creator's dashboard stops at "attended" and the sale is credited only if the buyer pays with the same email they registered with.

## The journey

| # | Stage | What happens | System must | In the app today |
|---|---|---|---|---|
| 1 | Sees the post | Creator posts in their own voice with their link (`/c/<code>`) or posts a Content Rewards campaign piece. | Give creators ready captions, hooks and scripts with disclosure. Track posts for Content Rewards. | **yes**. Hub content library and scripts (`lib/hub.js`), post logging (`creator_posts`), Content Rewards campaigns, submissions, views, CPM and per-post earnings (`lib/content.js`, migration 009). |
| 2 | Clicks the link | Visitor hits `/c/<code>?utm_*`. | Validate the creator, log the click, set a 90 day first-party cookie, keep UTMs, redirect. | **yes**. `server.js` `/c/` route: `clicks` row (ip HMAC, UA, UTM, cookie id), cookies `ca_ref` + `ca_cid` for 90 days, redirect to `WORKSHOP_URL` (GHL) with `creator` and `cid`, or to `/w/<code>`. Per-link labels in `creator_links`. |
| 3 | Lands on the workshop page | Sees the workshop pitch and the next session time. | Show the real next session date and timezone, the creator's name, and seats. Pick the session if there are several. | **partial**. `/w/` page in `lib/views.js` shows one date from the `NEXT_WORKSHOP` env var. No sessions table, no session picker, no capacity, no timezone choice. If `WORKSHOP_URL` is set, the GHL page is used instead. |
| 4 | Registers | Enters name, email, mobile, consent. | Store PII encrypted, record consent text and time, credit the creator if a valid click exists in 90 days, push to the CRM. | **yes**. `/api/register` stores an encrypted payload, `consent_text` + `consent_at`, credits by cookie click, relays to `GHL_WORKSHOP_HOOK`, failed relays queue for resend. On the GHL page path, GHL posts back to `/hooks/ghl/registered` with `cid`. Not stored: which session they chose. |
| 5 | Confirmation | Gets "you're in" by email and SMS. | Send email and SMS with the session time and a unique join link. | **no**. The page says "Check your email for the Zoom link", but the app sends nothing. It all relies on a GHL workflow off the relay. |
| 6 | Calendar invite | Adds the session to their calendar. | .ics attachment plus Google and Outlook add links, updated if the time moves. | **no**. |
| 7 | Zoom registration | Gets a personal Zoom join link. | Register them on the Zoom webinar or meeting (API) and store the `join_url` and registrant id, so attendance can be matched back. | **no**. No Zoom integration. |
| 8 | Reminders | Gets 24h, 1h, 10m and "we're live" reminders. | Scheduled sends per session over email and SMS, with opt-out handling and quiet hours. | **no**. |
| 9 | Joins Zoom | Clicks the join link at start time. | Track the join through the personal link (a redirect through our domain) so the join is logged even if Zoom data is late. | **no**. |
| 10 | Attends | Watches the workshop. | Record attended, join and leave times and minutes watched, per session. Feed it to the creator dashboard. | **partial**. `/hooks/ghl/attended` (shared secret) sets `attended_at` on the latest registration for that email. No duration, no session, no Zoom report pull. |
| 11 | No-show | Registered but never joined. | Mark as no-show after the session ends, send the replay and the next session invite. | **no**. No-show is only implied by a missing `attended_at`. |
| 12 | Replay | Watches the recording later. | Host a gated replay page with an expiry, log replay views per person. | **no**. |
| 13 | Follow-up | Gets the post-workshop sequence. | Attended and no-show tracks, offer deadline, stop the sequence on booking or purchase. | **no**. |
| 14 | Books a sales call | Picks a time on the closer's calendar. | Booking page with round robin across closers, availability, confirmation, reminders, reschedule and cancel, all linked to the registration and the creator. | **no**. No calendar or booking model. |
| 15 | Gets the call | Closer runs the call. | Pipeline stages (booked, showed, no-show, won, lost), closer assigned, notes, outcome. | **no**. Nothing in the app knows a call happened. |
| 16 | Gets the payment link | Closer sends the Stripe checkout. | A per-lead Stripe Checkout link carrying `client_reference_id` or metadata (registration id, creator code) so attribution does not depend on the email matching. | **no**. The app only receives charges. The product check uses `STRIPE_SEAT_PRODUCT_IDS`, but no link is generated with attribution metadata. |
| 17 | Pays $6,997 AUD | Pays on Stripe. | Verify the webhook, store gross, fee and net, check the product, attribute to the creator, write 5% of net. | **yes**. `/hooks/stripe` signature check, idempotent `stripe_events`, `payments`, fee lookup and later `reconcileFees`, product check with a `needs_review` queue, last touch within 90 days by email HMAC across clicks and registrations, rate fixed from `creator_rate_changes`, `commission()` in `lib/rules.js`. |
| 18 | Payment plans | Pays in instalments. | Commission on each instalment collected inside the 90 days, stop when a plan defaults. | **partial**. Each charge is its own payment and gets its own commission, but the 90 day window is measured from the click to each charge, so later instalments can fall out of window. Nothing ties instalments to one seat. |
| 19 | 14 day hold | Commission waits. | Show pending, then available on day 14, only once fees are confirmed. | **yes**. `HOLD` in `lib/rules.js`, `commissionState` in `lib/payouts.js`, "available on" date shown to the creator. |
| 20 | Creator gets paid | Owner pays manually. | Creator requests a payout, owner records a reference, no money moves from the app. | **yes**. `payout_requests`, `markPaid`, `payAll`, encrypted payout details, audit log. |
| 21 | Onboards as partner | Signs the agreement, gets access, kickoff call, training. | Partner record, agreement, welcome sequence, access provisioning, onboarding checklist, status visible to the creator ("partner started"). | **no**. "Partners" in metrics means "a commissioned seat payment". There is no partner record or onboarding flow. `GHL_APPROVED_HOOK` is for approved creators, not partners. |

## Edge cases

| # | Case | What must happen | In the app today |
|---|---|---|---|
| E1 | Duplicate registration | One person, one lead. Keep first and last touch, do not double count sign-ups, do not send a second welcome sequence. | **partial**. Each submit inserts a new `registrations` row and a new GHL relay. Sign-up metrics count rows, so duplicates inflate creator numbers. Attended marks only the latest row. |
| E2 | Wrong or dead link | Unknown or inactive code still lands on the workshop and the person can register. | **yes** for landing: unknown or inactive code redirects to `/w/` (no credit). A `creator_code` that differs from the cookie goes to the admin "attribute" review queue. |
| E3 | Cookie lost (new device, in-app browser, cleared) | Fall back to the creator code in the URL or form, then to manual review. | **partial**. The GHL path passes `cid` in the URL, which survives the in-app-browser to Safari jump only if the URL is kept. Without it the registration goes to review. |
| E4 | Paid with a different email | Match on phone, Stripe metadata or a closer-entered link to the registration. | **no**. Attribution is by email HMAC only. The payment is saved as a seat with no commission and only a log line. There is no admin queue for unattributed seat payments and no way to assign one to a creator. |
| E5 | No-show who buys later | Still credited if the sale is inside 90 days of the last touch. | **yes**. Attribution does not require attendance. |
| E6 | Refund (full or part) | Reverse commission pro rata. Claw back if already paid. | **yes**. `refundReversal`, `clawback_owed` lines, settle clawbacks against the next payout. |
| E7 | Chargeback | Hold the commission while disputed, release it if won, claw back if lost. | **yes**. `handleDispute`; warnings move no money; won restores. Known shortcut: out-of-order dispute events apply in arrival order. |
| E8 | Sale after 90 days | No commission, but the creator and owner should see the sale fell outside the window. | **partial**. No commission is created (correct). Nothing records or shows "sale outside window". |
| E9 | Two creators touched the person | One rule, written down and shown to creators: last touch within 90 days. | **yes**. Last touch across clicks and attributed registrations (`syncCommission`). The rule is not shown on the creator-facing terms page in the app. |
| E10 | Creator leaves or is deactivated | New clicks get no credit. Decide whether sales from earlier touches still pay out. | **partial**. Inactive creators get no new click or registration credit. A sale that matches an earlier touch still writes a commission for the inactive creator, with no policy or flag. |
| E11 | Session rescheduled or cancelled | Tell registrants, move them to the new session, update calendar invites. | **no**. |
| E12 | Unsubscribe or STOP | Stop email or SMS at once, keep the record. | **no**. Consent is captured; opt-out is not. |
| E13 | Right to be forgotten | Delete PII, keep the money ledger. | **partial**. PII is encrypted and email is HMAC'd. No erase action for registrants. |
| E14 | Fraud: self-referral, click spam | Flag creators buying through their own link, rate-limit clicks. | **partial**. Rate limits on forms and a review queue for mismatched codes. No self-purchase check. |
| E15 | Fees not yet known | Hold commission until the fee is confirmed. | **yes**. `fee_pending`, `reconcileFees`. |
| E16 | Non-AUD charge | Keep it out of AUD totals and send to review. | **yes**. Currency mismatch goes to `needs_review`. |

## What to build, in order

1. **Sessions.** A `workshop_sessions` table (start time, timezone, Zoom id, capacity, status) and `registrations.session_id`. Everything else hangs off it.
2. **Unattributed seat queue.** Any seat payment with no commission lands in admin with a "credit to creator" action, and phone match as a second key. This is the largest money risk today (E4).
3. **Attributed checkout links.** Generate the Stripe Checkout link per lead with the registration id in metadata, and attribute on that before email.
4. **Messaging engine.** Email plus SMS templates, scheduled per session (confirm, 24h, 1h, live, replay, no-show, follow-up), with opt-out, quiet hours and a send log. .ics and calendar links in the confirmation.
5. **Zoom.** Register each person through the API, store the join link, pull the participant report after the session to set attended, minutes and no-show.
6. **Replay page.** Gated by a personal token, logs views, expires.
7. **Booking and pipeline.** Closer calendars with round robin, booking page, reschedule and cancel, stages booked, showed, no-show, won, lost. The creator dashboard funnel extends to "call booked".
8. **Partner onboarding.** A partner record created on a seat payment, agreement, checklist, welcome sequence. "Partner started" in metrics should read from it.
9. **Policies to write down.** Inactive creator payouts (E10), out-of-window sales (E8), duplicate counting (E1), instalments (step 18).
