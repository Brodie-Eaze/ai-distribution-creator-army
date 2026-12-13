# Tracking and attribution: how every number is made

The owner's rule is that every tracked number is accurate, at all times. This page is the map: each event, where it is stored, the rule that decides whose it is, and every screen that shows it. The code is the authority. `tests/tracking-accuracy.test.js` pins each rule below with exact numbers, and `scripts/tracking-reconcile.js` re-derives the numbers from raw rows and fails if the app disagrees.

## The pipeline

| Step | What happens | Stored in | Code |
| --- | --- | --- | --- |
| 1. Click | A creator shares `/c/<code>?utm_source=&utm_campaign=&utm_content=k<kit item id>`. A counted visit writes one row and sets two cookies. | `clicks` (creator, `cookie_id`, `utm` jsonb, `ts`, hashed IP, user agent), plus a `touches` row of kind `link` | `server.js` `/c/`, `Store.click`, `tracking.record` |
| 2. Cookie | `ca_cid` (random 43 character browser id) and `ca_ref` (creator code). HttpOnly, SameSite=Lax, 90 days (7,776,000 s), renewed on every counted click. | browser | `server.js` |
| 3. Sign-up | The visitor submits the free workshop form. The creator is the one whose click is the latest on this browser inside 90 days, and only if it matches the `ca_ref` code. Otherwise the sign-up is held for the owner. | `registrations` (`creator_id`, `suggested_creator_id`, `needs_review`, `attributed_at` = the click time, `ts`), `contacts`, first and last `touches` | `Store.register`, `tracking.attachRegistration` |
| 4. Attendance | Zoom report import sets the attendance of the sign-up linked to each registrant that stayed at least the configured minutes. The GoHighLevel hook sets it for the latest sign-up with that email. First write wins. | `registrations.attended_at`, `workshop_registrants.outcome` | `workshops.importReport`, `Store.attend` |
| 5. Sale | A Stripe `charge.succeeded` for a seat product. Matched to a creator by the buyer's email, not by cookie. | `payments` (`gross`, `fee`, `net`, `currency`, `ts` = Stripe `created`, `refunded_amount`, `disputed_amount`, `fee_pending`), `commissions` | `payments.handleStripe`, `syncCommission` |
| 6. Commission | 5% (the creator's rate in force at the sale, `rate_bp`) of the Stripe net, fixed to the payment. | `commissions` (`amount`, `reversed_amount`, `status` pending / reversed / paid / clawback_owed) | `rules.commission` |
| 7. Hold and ready | Payable 14 days after the sale, once the Stripe fee is confirmed. | derived from `payments.ts` | `payouts.commissionState` |
| 8. Payout | The creator requests it; the owner sends the transfer outside the app and records it as paid. The app never moves money. | `payout_requests`, `commissions.payout_request_id` | `payouts.js` |
| 9. Refund, dispute | Reverses the commission in proportion. After payout it becomes an open clawback row. | `payments.refunded_amount`, `disputed_amount`, `commissions.reversed_amount`, `clawback_owed` rows | `syncCommission` |

## Rules as implemented

**What counts as a click.** A GET of `/c/<link name>[/<campaign>]` by a browser, once per person per creator per hour. Every request is kept in `clicks` with `counted` and a `filter_reason`; only counted rows credit anyone, and every creator-facing read uses the `counted_clicks` view. Kept but not counted, and still redirected: link-preview fetchers, search crawlers, scripts, headless browsers, requests with no user agent (`bot`); prefetch and prerender headers (`prefetch`); the creator's own visits (`self`); a paused creator, an archived, paused or expired link (`creator_paused`, `link_*`); a repeat (`repeat`). HEAD requests are not logged. Filtered rows set no cookie. This is a user agent heuristic (`tracking.botReason`); a bot that pretends to be a browser is still counted. In-app browsers (Instagram, TikTok, Facebook) are people and count.

**Repeat visits.** The same IP and browser on the same creator inside 60 minutes (Setting `links_repeat_window_minutes`) is one click, whatever the link or UTM. A different creator, or 60 minutes later, is a new click. A per-visitor database lock makes simultaneous requests count once. `visitors` is the number of distinct browsers behind counted clicks.

**Click-to-sign-up credit.** Last click wins. The latest click on the browser inside the 90 days before the sign-up, by an active creator, and the page must name that same creator (`ca_ref`). The window is inclusive at 90 days exactly and excludes 90 days plus one second. A sign-up with no cookie, a cookie older than 90 days, or a page code that disagrees with the recorded click is not credited: it goes to the owner's review queue with the creator it named as the suggestion. Signing up on another device lands there too, since a second browser has no click.

**One sign-up per person per session.** Submitting the same email twice for the same workshop session returns the first sign-up and the first creator keeps the credit. Without a session, the same email from the same browser within 10 minutes is the same sign-up. Another browser or a later date is a new sign-up (people do sign up again).

**Self-referral.** Setting `links_self_referral`, default `hold`. A creator signing up with their own email through their own link is kept with the flag `self_referral` and is left out of every creator total (`counted_registrations`). A creator buying with their own email earns a commission that is held for owner review (`commissions.review_status='held'`, never payable until approved) and shows in Admin, Commissions. The owner approves or voids it with a reason; both are logged. Set the Setting to `block` to drop both instead.

**Sale credit.** By the buyer's email. The creator is whoever has the latest touch for that email inside the 90 days up to the moment of the sale: a click that carries the email, or a credited sign-up (at its click time). Both ends are inclusive, to the second. Cross-device works for this reason. If the buyer signed up through creator A and later clicked creator B's link on the same browser before buying, B is paid and the sign-up stays A's. No touch inside the window means no commission: the sale waits in Unassigned for the owner to credit by hand with a reason.

**Money.** All integers (cents, basis points). Commission = round half up of net × rate_bp / 10,000, where net is Stripe's balance transaction net (gross minus fee) in the charge currency. Until Stripe confirms the fee the net is the gross, the row is flagged `fee_pending`, and it cannot become payable; a 15 minute job corrects it. A settlement currency different from the charge currency, or an unknown product, sends the payment to review instead of paying. Reversal = round half up of commission × min(gross, refunded + disputed) / gross, computed from the cumulative refunded amount, so the order of partial refund events never matters. A full reversal sets the commission to `reversed`. After the commission is paid the reversal becomes one open `clawback_owed` row that follows the refund up and down and is netted from the next payout. A lost dispute reverses like a refund; a won one gives it back. Stripe retries are safe: `stripe_events.id` is unique, `payments.stripe_charge_id` is unique, and one advisory lock per charge serialises events; refunded amounts only ever rise.

**Partners.** A partner is a person whose first standing seat payment (not refunded or disputed away, product approved) falls in the period. Two payments by one buyer are one partner and two commissions. A sale with no buyer email counts as one person.

**Currency.** Money is kept and shown per currency and never added across currencies. The seat is AUD and payouts, balances and the hold are AUD only; a non-AUD charge stays in the ledger and is not payable. See decision 3.

**What "day", "last 7 days" and "last 30 days" mean.** Everything is Brisbane calendar days (UTC+10 all year). A window of N days is today plus the N-1 days before it, from Brisbane midnight to the next Brisbane midnight, end exclusive. The previous period for comparison is the N days straight before with no gap and no overlap. "All time" starts at the epoch. Because a window is anchored to midnight and not to the minute, two screens opened at different moments the same day cannot disagree. One exception: the Links page "Last 24 hours" is a rolling 24 hours as its label says. The hold (14 days) and the attribution window (90 days) are exact durations from the sale or click, not calendar days. Storage is `timestamptz`, compared in UTC; only the day boundaries use Brisbane (`backend/lib/metrics.js`).

**Funnel numbers are events in the period, not a cohort.** Clicks by click time, sign-ups by sign-up time, attended by the time they attended, partners by the time of the first standing payment, money by the time of the sale. A person who signed up on Sunday and attended on Tuesday is a sign-up on Sunday and an attendee on Tuesday, so a period can show more attendees than sign-ups.

## Where every number is shown, and where it comes from

One function makes the funnel and money numbers for a creator and a period: `groupedMetrics(db, creatorId, since, until)` in `backend/lib/store.js`. Every screen below calls it, either directly or through `portal.report`, which calls it for the headline and adds the per-link, per-platform, per-day and activity breakdowns from the same tables. The windows come from `metrics.window` only.

| Number | Screen | Produced by |
| --- | --- | --- |
| Clicks, sign-ups, attended, partners, earned, pending, paid, clawback (creator and period) | Console Creators table (all time) and stage | `store.creators()` then `groupedMetrics` |
| Same, all creators, 7/30/90/365 days | Console Home funnel strip | `consoleData.home`: `groupedMetrics` summed |
| Clicks and sign-ups, total | Admin overview | `hub.overview`: `groupedMetrics` summed |
| Daily clicks, sign-ups, earned | Admin overview chart | `hub.daily` (Brisbane days) |
| 30 day report, lifetime sign-ups and partners, 30 day sparklines | Console creator profile | `portal.report('30')`, `groupedMetrics` all time, `clicks` and `registrations` by Brisbane day |
| Clicks and sign-ups per link, device, source | Console Links | `consolePages.linksPage`: `clicks` by campaign; sign-up counted to the campaign of the latest click by that browser before it |
| Clicks per kit item | Console Content gallery | `clicks` where `utm_content = k<id>`, all time |
| Sales strip, gross per day | Console Home | `consoleData.sales`: payments with a commission and not refunded or disputed away, by Brisbane sale day |
| Clicks, sign-ups, attended, partners, earned, with change against the previous period | Creator portal Results; mobile Results | `portal.report` |
| Per link and per platform rows, daily chart, activity feed, ledger | Creator portal Results, Links, Earnings; mobile links | `portal.report`, `portal.ledger` (they add back up to the headline) |
| Week sentence | Creator portal Home | `groupedMetrics` over `metrics.window(7)` |
| Month line, rank | Mobile Home | `groupedMetrics` over `metrics.window(30)`, `hub.leaderboard` |
| Leaderboard (30 days or all) | Portal and mobile | `hub.leaderboard`: `groupedMetrics` for everyone |
| Pending, available, paid, owed, next payable date | Portal and mobile Earnings, console Payouts | `payouts.earnings`, `payouts.commissionState`, `hub.pendingPayouts` |
| Per creative clicks, sign-ups, sales | Mobile kit | `mobileData.creativeStats`: sales are distinct people whose first standing seat payment follows a tagged sign-up |
| Clicks, sign-ups, attended, partners, money | Partner API stats | `plugins.apiStats`: `groupedMetrics` |
| Clicks in 30 days | Link templates | `link-templates.list`, `metrics.window(30)` |

## Decisions for the owner

Current behaviour is kept for all of these.

1. **First or last click.** Today it is last click (the newest cookie and the newest click win, for sign-ups and sales). Recommendation: keep last click. It matches the 90 day rule people already know, and first click would let an old click block a creator who actually brought the buyer to the workshop.
2. **Sale follows the last touch, sign-up stays with the first credited creator.** When a buyer clicks a second creator's link after signing up, the sale moves to that second creator while the sign-up and attendance stay with the first. Recommendation: keep, so each credit is a true last touch. The alternative (the sale always follows the sign-up) is simpler to explain; say if you want it.
3. **Non-AUD seat charges.** They earn a commission in their own currency that no payout screen can ever pay. Recommendation: send any non-AUD seat charge to the review queue like an unknown product.
4. **Duplicates already in the data.** The new rules stop new double counts; rows written before them are not rewritten. `scripts/tracking-reconcile.js` prints how many there are (`repeatClicks`, `repeatSignups`). Recommendation: leave the history alone for auditability and, if the numbers matter, delete repeats in one reviewed script.
5. **Attendance cannot be taken back.** A re-import after changing the minimum minutes updates the session list but never clears a sign-up's attended time. The reconcile script reports disagreements (`attendanceDisagrees`). Recommendation: allow an owner-confirmed correction.
6. **Funnel is events in a period, not a cohort.** Recommendation: keep, and add a cohort view (sign-ups of a week and what became of them) only if you want conversion rates.
7. **Bot filter is a user agent list.** It catches every link preview and crawler we know. Recommendation: review the click report monthly for unusual sources.

## Checking it

`LC_ALL=en_US.UTF-8 npm test` runs the rules. `DATABASE_URL=... node scripts/tracking-reconcile.js` recomputes each creator's funnel and commissions for 7, 30, 90 days and all time from raw rows and compares with `groupedMetrics` and the portal report, then checks every commission (amount, reversal, status, and that the creator is the last touch inside 90 days). It opens a read-only transaction and writes nothing. Output is counts only; `--detail` adds creator and payment ids with the two differing numbers, never names, emails or row contents. It exits 1 on any mismatch and 2 if it cannot connect. Run it before and after any change to attribution, commissions or windows, and after any data import.
