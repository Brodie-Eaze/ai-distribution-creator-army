# Creator journey: Creator Army

Read from the code in `creator-portal-build` on 12 Dec 2026: `server.js`, `lib/*.js`, `db/migrations/001` to `009`. Status per step is **yes**, **partial** or **no**. File references point to where the behaviour lives. `research/ghl/` was empty, so nothing here relies on a GHL feature audit.

## Summary of gaps

| Gap | Why it matters |
|---|---|
| No email, SMS or push from the app to a creator | Approval goes out through the GHL relay. Decline, sale, payout paid, post review and clawback reach the creator only through the in-app bell. |
| Decline is never sent to the applicant | `store.decline` stores the reason and relays nothing. |
| Owner "Pay all" ignores the 14-day hold | `payouts.payAll` and `hub.pendingPayouts` take every `pending` commission with fees confirmed. Only the creator's own request checks `HOLD`. |
| Sales with no matching email are silent | `syncCommission` saves the payment with no commission and no review row when the buyer pays with an email that never registered. |
| Payment plans lose commission after day 90 | Each Stripe charge is attributed on its own. A later instalment more than 90 days after the last touch earns nothing. |
| No no-show state, replay or re-registration nudge | Only `attended_at` exists. |
| Creator never sees who registered | By design: counts and event rows only (`portal.report`, "No buyer identity is selected"). Needs a decision, not code. |
| No self-serve leave, data export of own record, or erasure | Deactivation is owner-only. An inactive creator cannot log in to see or request money already earned. |
| Levels are milestones only | `hub.MILESTONES` (8 count targets). No tiers, no rate step-ups, no perks tied to level. |
| Two creators touching one sale | Last touch takes 100%. No split, no visibility for the losing creator. |

## The journey

| # | Stage | What happens | System must | In app today |
|---|---|---|---|---|
| 1 | Discover | Creator sees the program on the public site or from a referral. | Serve landing page, capture UTM on the visit, carry it into the application. | partial. `index.html` plus `utm` field in `cleanApplication` (`lib/input.js`). No referral-by-creator for recruiting creators. |
| 2 | Apply | Fills name, email, phone, location, platforms, audience, best posts, why. Custom owner questions. | Validate, consent timestamp, encrypt, rate limit, dedupe, relay to GHL. | yes. `POST /api/apply`, `store.apply`, `hub.answers`, `application_questions`, relay `GHL_HOOK`. Edge: no duplicate check on email, the same person can apply many times. |
| 3 | Review | Owner reads the application and approves or declines. | Queue, decision, reason, audit, tell the applicant either way. | partial. `/admin/applications`, `store.approve`, `store.decline` with required reason. Decline sends nothing to the applicant. |
| 4 | Approved | Creator gets their tracking link, dashboard link and onboarding link. | Create creator, unique code, tokens, send welcome. | yes. `store.approve` builds a code from the first platform handle; `issue()` relays `GHL_APPROVED_HOOK`. Admin screen shows links if the relay is not set. Reissue at `/admin/creators/:id/reissue`. |
| 5 | Agreement | Accepts the creator agreement. | Record version, time, IP hash. Re-ask when the version changes. | yes. `store.onboarding`, `agreement_version` check returns 409 on a stale version. No re-prompt on hub pages when the version changes, only the onboarding page compares. |
| 6 | Onboarding checklist | Copy link, disclosure, Discord, first post. | Track each step, show progress. | yes. `creators.checklist`, `/start/`. `renderHub` `done` flags gate start, rules, links, review. |
| 7 | Set password, log in | Moves from token link to email and password. | Hash, login rate limit, reset by owner. | yes. `hub.setPassword`, `hub.login`, `/admin/creators/:id/reset-password`. No self-serve forgot password. |
| 8 | Rules quiz | Ten-plus scenario questions on disclosure and claims. | Grade server-side, pass mark, record pass. | yes. `hub.QUIZ` (11 items), pass at total minus 1, `quiz_passed_at`. Nothing blocks link use before passing. |
| 9 | Training | Watches lessons. | Track completion. | yes. `lesson_progress`, `hub.complete`. |
| 10 | Get links | Main link plus labelled links per platform or campaign. | Unique per creator, UTM source and campaign, archive and restore. | yes. `/c/:code`, `creator_links`, `portal.createLink`, `archiveLink`. |
| 11 | Make content | Picks approved hooks, posts and drops. | Content library, post of the day, approved claims only. | yes. `hub_items` kinds content, drop, announcement; `/hub/hooks`, `/hub/drop`. |
| 12 | Post | Publishes in own voice, logs the post. First three posts reviewed. | Log post, submit link, review with reason codes, streak. | yes. `hub.logPost`, `creator_posts`, `hub.submit`, `submissions`, `REJECT_REASONS`, `/admin/review`. Review outcome reaches the creator in the bell only. |
| 13 | Click | Audience member taps the link. | Record click, set 90-day cookie, forward to the GHL workshop page with creator and click id. | yes. `GET /c/:code`, `store.click`, cookies `ca_ref` and `ca_cid`, `ghlLink`. |
| 14 | Register | Visitor signs up for the free Zoom workshop on the GHL page. | Credit the creator from the click id, store registration, relay. | yes. `/hooks/ghl/registered` and `/api/register` both call `store.register`. Verified only when the cookie click matches the creator code. |
| 15 | See sign-ups | Creator checks numbers by link and platform. | Counts, conversion, daily chart, event feed. | yes. `portal.report`, `/hub/links`, `/hub/results`. No names or contact details, by design. |
| 16 | Attendance | Registrant joins the live Zoom. | Mark attended, credit the creator. | partial. `/hooks/ghl/attended` with `x-ghl-secret` sets `attended_at` on the latest registration for that email. Depends on a GHL or Zoom workflow posting it. No Zoom join-duration data. |
| 17 | Sales call | Sales team calls attendees. | Optional: show the creator that a call is booked. | no. Nothing tracks booked or held calls. |
| 18 | Sale | Buyer pays $6,997 AUD in Stripe. | Verify webhook, check product, record gross, fee, net, find last touch within 90 days, create commission at the rate in force. | yes. `/hooks/stripe`, `payments.handleStripe`, `syncCommission`, `STRIPE_SEAT_PRODUCT_IDS`, `creator_rate_changes`. Unknown product goes to `/admin/queues`. |
| 19 | Sale notification | Creator hears they made a sale. | In-app and push or email. | partial. Bell row "Commission earned" (`hub.notifications`). No email, SMS or push. No unread state. |
| 20 | See commission | Ledger by sale with state and date it becomes payable. | Pending, available, paid, reversed, owed. CSV. | yes. `payouts.earnings`, `lines`, `totals`, `/hub/payouts`, `/me/ledger.csv`. |
| 21 | Hold | 14 days from the sale. | Keep pending until then. | partial. Enforced for the creator's request (`commissionState`). Not enforced for owner Pay all (`payouts.payAll`). |
| 22 | Payout details | Creator enters bank details. | Encrypt, show last 3, record changes, alert on change. | yes. `payouts.saveDetails`, `payout_details_enc`, `payout_details_changed_at`, bell row. Requires password re-check (`checkPassword` import). |
| 23 | Request payout | Creator asks to be paid. | Sum available minus owed clawbacks, lock lines, one open request. | yes. `payouts.requestPayout`, unique open request index. No minimum payout amount. |
| 24 | Get paid | Owner transfers outside the app and records the reference. | Mark paid, refuse if details or amounts changed, audit. | yes. `payouts.markPaid`, `cancel`, `admin_audit`. Creator told through bell only. |
| 25 | Campaigns | Creator joins Content Rewards campaigns, declares accounts, submits posts, reports views. | Join or apply, terms, account verification, CPM or per-post earnings, caps, budget, flags, view snapshots. | yes. `lib/content.js` (`join`, `declareAccount`, `submit`, `reportViews`, `accrueIn`, `cpmEarned`), connectors and MCP. Earnings share the payout flow. |
| 26 | Level up | Creator sees progress. | Levels, milestones, leaderboard, perks. | partial. `hub.MILESTONES`, `hub.level`, `hub.leaderboard` with opt-out, streaks. No tiers, no higher rate by level, no rewards. Owner can set a per-creator rate by hand (`hub.setRate`). |

## Edge cases

| Case | What should happen | In app today |
|---|---|---|
| No-show | Registrant marked absent, invited to the next workshop or replay, still credited if they later buy within 90 days. | partial. Credit holds because attribution uses registration and click time, not attendance. No absent state, no replay, no follow-up. |
| Refund, full or partial | Commission reduced pro rata. If already paid, a clawback line is owed and netted from the next payout. | yes. `refundReversal`, `clawback_owed`, netting in `requestPayout` and `payAll`, `settleClawbacks`. |
| Chargeback | Disputed amount withdrawn until won; reinstated if won. | yes. `handleDispute`, `disputed_amount`. Known shortcut: out-of-order dispute events apply in arrival order. |
| Duplicate registration | One person, one credit. | partial. Each sign-up inserts a new row, so counts inflate. Attendance marks only the latest row. Commission still pays once per charge. |
| Wrong or dead link | Visitor still reaches the workshop; owner can credit by hand. | yes. Unknown code redirects to `/w/` with no credit. A sign-up carrying a creator code without a matching click lands in `/admin/queues` as needs review (`store.attribute`). |
| Buyer pays with a different email | Sale surfaces for manual matching. | no. Payment saved with no commission and no queue entry. |
| Creator leaves or is removed | Links stop crediting, earned money stays payable, creator can still see it. | partial. `store.status` inactive: links stop crediting and login is blocked. Commissions in the window still attach (no status check in `syncCommission`). Creator cannot see or request them. No self-serve leave. |
| Sale after 90 days | No commission, shown as outside the window. | partial. No commission is created, silently. |
| Two creators touched one buyer | Rule stated to creators, one winner. | yes for the rule: last touch wins across clicks and registrations. No split, no notice to the other creator. |
| Instalment payments | Each instalment credited to the same creator inside the window. | partial. Each charge is attributed fresh, so late instalments past day 90 drop. |
| Rate change mid-window | Each sale keeps the rate in force at the sale. | yes. `creator_rate_changes`, `commissions.rate_bp`. |
| Non-AUD charge or settlement currency mismatch | Sent to review. | yes. `chargeData` mismatch sets needs review. Totals count AUD only. |
| Payout details changed after request | Request blocked until re-requested. | yes. `details_hash` check in `markPaid`. |

## Build list to close the gaps, smallest first

1. Apply the hold in `payAll` and `pendingPayouts` (same filter as `commissionState`).
2. Relay decline to GHL (`GHL_DECLINED_HOOK`) the same way `issue()` relays approval.
3. Put unattributed seat payments in `/admin/queues` with a manual credit action.
4. Relay creator events (sale, payout paid, post reviewed, clawback) to a GHL hook so GHL sends the email or SMS.
5. Decide whether creators see registrant first names. If yes, add it to the event feed.
6. Let an inactive creator log in read-only to their payouts page.
7. Attribute later instalments to the creator credited on the first charge of the same customer.
8. Add an absent state and replay link once the attended hook is live.
9. Levels with real perks, only once Brodie sets the tiers and what each one unlocks.
