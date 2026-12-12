# Owner and sales team journey: Creator Army

Walk of every step Brodie and the sales team take, from recruiting a creator to paying them, with edge cases. For each step: what happens, what the system must do, and whether the current app at `creator-portal-build/` already does it. Checked against `server.js`, `lib/*.js` and `db/migrations/001` to `009` on 12 Dec 2026.

Status key: **yes** built, **partial** some of it built, **no** not built (today it lives in GHL, Zoom, Stripe dashboard or Brodie's head).

## Gaps that matter most

1. There is no workshop object. Sessions, Zoom meetings, reminders, attendance by session and no-show follow-up all live in GHL. The app only stores `registrations.attended_at` from one email-only webhook.
2. There is no sales layer. No call booking, no pipeline, no reps, no call outcomes, no payment link tied to a lead. A sale is credited only when the Stripe email matches the registration email.
3. A sale that does not match by email (different card email, bank transfer, finance) is saved with no creator and appears in no queue. The owner has no tool to attach a payment to a creator.
4. The owner "Pay all" button and the payouts list do not apply the 14 day hold. `payouts.payAll` and `hub.pendingPayouts` take every pending commission with confirmed fees; only the creator's own request path (`requestPayout` via `commissionState`) checks `HOLD`. Brodie can pay a sale that is still inside its refund window.
5. Payment plans: each Stripe charge is its own payment, and the 90 day window is measured from each charge back to the last touch. Instalments taken more than 90 days after the touch earn nothing. Decide if "net cash collected within 90 days" means that.
6. Duplicate registrations are stored as separate rows and counted twice in every registration metric.
7. A deactivated creator still earns on sales from earlier touches (`syncCommission` ignores creator status). That may be right, but it is not a decision anyone has written down.
8. No messaging from the app. Every email and SMS (applicant replies, welcome, reminders, sale alerts, payout notices) depends on GHL workflows fed by three outbound webhooks.

## A. Program setup

| # | Step | What happens | System must | Built |
|---|---|---|---|---|
| 1 | Commission rules | 5% of net, 90 day window, 14 day hold, per-creator overrides | Store rate, window, hold; fix the rate on each commission at sale time | partial. `rules.js` constants (RATE_BP 500, WINDOW 90d, HOLD 14d). Per-creator rate with history (`creator_rate_changes`, `hub.setRate`). Window and hold need a code change |
| 2 | Stripe | Seat product, webhook, fee lookup | Verify signature, dedupe events, read fees and product | yes. `/hooks/stripe`, `stripe_events`, `STRIPE_SEAT_PRODUCT_IDS`, `enrichCharge` |
| 3 | GHL wiring | Webhooks for applications, registrations, approvals, attendance | Relay, record failures, retry | partial. `relay.js` plus `/admin/queues` resend. No health page, no inbound GHL API use |
| 4 | Team access | Brodie, sales reps, assistant | Per-person logins, roles, audit with actor | partial. One shared admin login. `admin_audit` has no actor column. No sales role |

## B. Recruit creators

| # | Step | What happens | System must | Built |
|---|---|---|---|---|
| 5 | Application form | Creator applies with platforms, audience, custom questions | Capture, encrypt PII, consent text | yes. `/api/apply`, `application_questions` |
| 6 | Applicant follow-up | Confirm receipt, chase incomplete applicants | Send email/SMS, sequence | no. GHL `GHL_HOOK` workflow |
| 7 | Review and decide | Approve or decline with reason | Queue, decision, reason, audit | yes. `/admin/applications`, `store.approve`, `store.decline` |
| 8 | Duplicate application | Same person applies twice | Detect by email, merge or block | no. No unique key on `applications.email_hmac` |
| 9 | Welcome and onboarding | Agreement, checklist, password, rules quiz, training | Versioned agreement acceptance, progress tracking | yes. `/start`, `agreement_version`, quiz in `hub.js`, `lesson_progress`, `GHL_APPROVED_HOOK` |
| 10 | Tax and payment identity | ABN, GST status, bank details | Capture, encrypt, change protection | partial. Bank details encrypted with change lock (`payout_details_changed_at`). No ABN, GST or RCTI fields |

## C. Links and attribution

| # | Step | What happens | System must | Built |
|---|---|---|---|---|
| 11 | Generate links | Main link plus named campaign links | Unique code, UTM, per-link stats | yes. `creators.code`, `creator_links`, `/hub/links` |
| 12 | Click | Visitor clicks `/c/code` | Log click, set 90 day cookie, forward to GHL page with `creator` and `cid` | yes. `server.js` `/c/` route, `ghlLink` |
| 13 | Wrong or dead link | Typo code or inactive creator | Land somewhere sane, log the miss for the owner | partial. Redirects to `/w/` untracked. Misses are not logged |
| 14 | Two creators touch one lead | Lead clicks creator A then creator B | Pick one by rule, keep the other touch visible | partial. Last touch wins in `syncCommission`. No split, no view of the losing touch |
| 15 | Creator leaves | Deactivated or quits | Stop new credit, settle open commissions, final statement | partial. `status='inactive'` stops new clicks and registrations. Past touches still earn. No offboarding step or final statement |

## D. Workshops and funnels

| # | Step | What happens | System must | Built |
|---|---|---|---|---|
| 16 | Schedule sessions | Pick date and time, create Zoom meeting | Session record, Zoom meeting id, capacity | no. No workshop table. Zoom made by hand |
| 17 | Landing page and funnel | Registration page per offer, maybe per creator | Page builder or templates, variants, tracking | no. Static `/w/` view or the GHL page at `WORKSHOP_URL` |
| 18 | Registration | Lead signs up | Store, attribute, relay | yes. `/api/register`, `/hooks/ghl/registered`, needs-review queue for unverified codes |
| 19 | Duplicate registration | Same email signs up twice or for two sessions | Dedupe per session, count once | no. New row every time, counted twice |
| 20 | Confirmation and reminders | Email and SMS with Zoom link, calendar invite, 24h/1h/live reminders | Scheduled sends, per-registrant join link | no. GHL workflow |
| 21 | Attendance | Who joined and for how long | Pull Zoom participants per session, match to registrations | partial. `/hooks/ghl/attended` takes an email and marks the latest registration. No session, no duration, no Zoom pull |
| 22 | No-show | Registered but did not attend | Replay email, re-invite to next session | no |
| 23 | After the workshop | Attendees move to sales | Hand off to booking with creator attached | no |

## E. Sales

| # | Step | What happens | System must | Built |
|---|---|---|---|---|
| 24 | Book a call | Attendee books with a rep | Calendar, round robin, reminders | no |
| 25 | Pipeline | Lead moves through stages | Opportunity per lead with creator, rep, stage | no. GHL holds `creator_code` as a custom field only |
| 26 | Run the call | Rep calls, records outcome | Notes, outcome, call no-show, next step | no |
| 27 | Take payment | Rep sends checkout | Payment link carrying lead id and cid | no. Attribution only by Stripe email |
| 28 | Sale recorded | Stripe charge lands | Save payment, net of fees, create commission | yes. `payments.js` `handleStripe`, `syncCommission` |
| 29 | Email mismatch | Buyer pays with another email | Flag unmatched seat sales, let owner attach a creator | partial. Payment saved, log line only. No queue, no manual attach |
| 30 | Unknown product | Charge not clearly a seat | Review queue, approve as seat | yes. `needs_review`, `approvePayment` |
| 31 | Off-Stripe sale | Bank transfer or finance | Manual sale entry with evidence | no |
| 32 | Payment plan | Seat paid in instalments | Commission on each collected charge inside the rule | partial. Each charge handled. Instalments past 90 days from the touch earn nothing |
| 33 | Sale after 90 days | Late buyer | No commission, but visible as expired | partial. Rule enforced. No report of expired sales |
| 34 | Rep performance | Calls, shows, closes by rep | Rep table and leaderboard | no |

## F. Money: reconcile, commissions, payouts

| # | Step | What happens | System must | Built |
|---|---|---|---|---|
| 35 | Fees | Stripe fee settles later | Fill net, recompute commission | yes. `reconcileFees` |
| 36 | Refund | Full or partial | Reverse in proportion, claw back if paid | yes. `refundReversal`, `clawback_owed` rows |
| 37 | Chargeback | Dispute opened, won or lost | Hold back, restore on win | yes. `handleDispute`. Known shortcut: events applied in arrival order |
| 38 | Stripe reconciliation | Missed webhooks, payouts to bank | Backfill charges, match Stripe balance | no. No backfill job or reconciliation report |
| 39 | Hold | 14 days before payable | Apply hold everywhere money is paid | partial. Creator request honours it. Owner "Pay all" and payouts list do not |
| 40 | Pay creators | Brodie pays by bank | Request, pay all, mark paid with reference, CSV | yes. `payouts.js`, `/admin/payouts`, `/admin/payouts.csv` |
| 41 | Clawback settlement | Creator owes money back | Net against future earnings or mark settled | yes. `settleClawbacks`, netting in `payAll` |
| 42 | Statements | Creator needs records | Ledger, RCTI or invoice | partial. `/me/ledger.csv`. No RCTI |

## G. Content Rewards

| # | Step | What happens | System must | Built |
|---|---|---|---|---|
| 43 | Create campaign | Budget, per post or CPM, rules, dates | Builder, launch checks | yes. `content_campaigns`, `/admin/campaigns` |
| 44 | Creators join | Open or application | Membership, decline, ban | yes. `content_campaign_members` |
| 45 | Accounts | Creator declares social accounts | Owner or connector verifies | yes. `content_accounts`, `/admin/content-accounts` |
| 46 | Review posts | Submissions with deadline | Approve or reject with reason code, overdue and flagged filters | yes. `/admin/campaign-review` |
| 47 | Track views | Views counted over window | Connectors, screenshots, fraud flags | partial. Connector framework and manual proof built; live API pulls need keys |
| 48 | Earn and pay | Budget caps, max payout | Earnings ledger into payouts | yes. `content_earnings` joins payouts |

## H. Accounts and communication

| # | Step | What happens | System must | Built |
|---|---|---|---|---|
| 49 | Manage creators | Rename, note, rate, reset password, reissue links, view as | Owner tools | yes. `/admin/creators/:id` |
| 50 | Inactivity | Creator goes quiet | Alert list | yes. `hub.attention` |
| 51 | Broadcast | Tell creators about a new session or hook | Announcements, content drops | partial. In-hub only. No email, SMS or DM |
| 52 | Event alerts | New sign-up, sale, payout sent | Notify creator and owner | no |

## I. Reporting

| # | Step | What happens | System must | Built |
|---|---|---|---|---|
| 53 | Funnel by creator | Clicks to registrations to attended to partners to cash | Per creator, per period | yes. Admin overview and `groupedMetrics` |
| 54 | Funnel by session and source | Show-up rate per workshop, results per UTM | Session and source reports | partial. Per-link stats for creators. No session report |
| 55 | Sales funnel | Booked, showed, closed, cash by rep | Sales report | no |
| 56 | Audit | Who did what | Audit trail with actor | partial. `admin_audit` without actor |
| 57 | Privacy | Delete a person on request, retention | Erase or anonymise, retention job | partial. PII encrypted and emails hashed. No deletion tool |

## What to rebuild from GHL, in order

1. Workshop sessions with Zoom: create meeting by API, per-registrant join links, attendance pull with duration.
2. Messaging: email and SMS templates, reminder schedule, no-show replay, sale and payout alerts.
3. Booking calendar with round robin and reminders.
4. Pipeline: opportunity per lead with creator, rep, stage, notes, outcome.
5. Stripe checkout links created per lead so attribution does not rest on email matching.
6. Manual sale entry and an unmatched-sales queue.
7. Funnel pages: at minimum a template registration page per session the owner can edit.

Fix in the current app before rebuilding anything: the hold on owner payouts, duplicate registration counting, and a written rule for inactive creators and instalments.
