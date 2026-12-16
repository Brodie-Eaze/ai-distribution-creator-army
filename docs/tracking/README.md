# Tracking and attribution: how every number is made

The owner's rule is that every tracked number is accurate, at all times. This page is the map: each event, where it is stored, the rule that decides whose it is, and every screen that shows it. The code is the authority. `tests/tracking-accuracy.test.js` pins each rule below with exact numbers, and `scripts/tracking-reconcile.js` re-derives the numbers from raw rows and fails if the app disagrees.

## The pipeline

| Step | What happens | Stored in | Code |
| --- | --- | --- | --- |
| 1. Click | A creator shares `/c/<code>?utm_source=&utm_campaign=&utm_content=k<kit item id>`. A counted visit writes one row and sets two cookies. | `clicks` (creator, `cookie_id`, `utm` jsonb, `ts`, hashed IP, user agent), plus a `touches` row of kind `link` | `server.js` `/c/`, `Store.click`, `tracking.record` |
| 2. Cookie | `ca_cid` (random 43 character browser id) and `ca_ref` (creator code). HttpOnly, SameSite=Lax, 90 days (7,776,000 s), renewed on every counted click. | browser | `server.js` |
| 3. Sign-up | The visitor submits the free workshop form. `Store.credit` decides whose it is (rules below). A sign-up nobody can be sure about is held for the owner. | `registrations` (`creator_id`, `suggested_creator_id`, `needs_review`, `flags`, `own_visit`, `attributed_at` = the click time, `ts`), `contacts`, first and last `touches` | `Store.register`, `Store.credit`, `tracking.attachRegistration` |
| 5. Sale | A Stripe `charge.succeeded` for a partner product. Matched by the buyer's email to their own credited sign-up. | `payments` (`gross`, `fee`, `net`, `currency`, `ts` = Stripe `created`, `refunded_amount`, `disputed_amount`, `fee_pending`), `commissions` | `payments.handleStripe`, `legacySyncCommission` |
| 6. Commission | The rate of the terms in force at the sale (5% by default), or the creator's own rate at that time, of the Stripe net. Fixed on the payment. | `commissions` (`amount`, `rate_bp`, `reversed_amount`, `review_status`, `flags`, `payable_at`, `status` pending / reversed / paid / clawback_owed) | `rules.commission` |
| 7. Review and hold | Payable once the owner has approved it, the hold in the terms has passed (14 days by default) and the Stripe fee is confirmed. | `commissions.review_status`, `payable_at` | `payouts.commissionState` |
| 8. Payout | The creator requests it; the owner sends the transfer outside the app and records it as paid. The app never moves money. | `payout_requests`, `commissions.payout_request_id` | `payouts.js` |
| 9. Refund, dispute | Reverses the commission in proportion. After payout it becomes an open clawback row. | `payments.refunded_amount`, `disputed_amount`, `commissions.reversed_amount`, `clawback_owed` rows | `legacySyncCommission` |

## Rules as implemented

**What counts as a click.** A GET of `/c/<link name>[/<campaign>]` by a browser, once per person per creator per hour. Every request is kept in `clicks` with `counted` and a `filter_reason`; only counted rows credit anyone, and every creator-facing read uses the `counted_clicks` view. Kept but not counted, and still redirected: link-preview fetchers, search crawlers, scripts, headless browsers, requests with no user agent (`bot`); prefetch and prerender headers (`prefetch`); the creator's own visits (`self`); a paused creator, an archived, paused or expired link (`creator_paused`, `link_*`); a repeat (`repeat`). HEAD requests are not logged. Filtered rows set no cookie. This is a user agent heuristic (`tracking.botReason`); a bot that pretends to be a browser is still counted. In-app browsers (Instagram, TikTok, Facebook) are people and count.

**Repeat visits.** The same browser on the same creator inside 60 minutes (setting `links_repeat_window_minutes`) is one click, whatever the link. A browser the app has seen before is only ever compared with itself, because people on one mobile network can share an address. A browser with no id yet is compared on address and user agent. That kind of repeat is not counted, but it keeps its own id and can still credit a sign-up. A different creator, or 60 minutes later, is a new click. A database lock makes simultaneous requests count once. `visitors` is the number of distinct browsers behind counted clicks.

**Sign-up credit.** The first of these that applies wins (`Store.credit`):

1. A creator code the person typed. If a click names someone else, the code still wins (setting `links_code_wins`, default `on`) and the sign-up is flagged `code_cookie_conflict`.
2. The latest click inside the click window of the terms in force (90 days by default). It is found by the page the form was on or by the browser's signed cookie, whichever click is later. The creator must be active, and the browser must still name that same creator.
3. Nobody. If the page names a creator, the owner is asked, with that creator suggested.

The owner is also asked when a copied page address has already signed up someone else (`shared_click`), and when the browser's records disagree about which click came last (`click_unclear`). A paused creator is never credited. A disposable email address or the creator's own network is flagged.

**One sign-up per person per session.** Submitting the same email twice for the same workshop session returns the first sign-up and the first creator keeps the credit. Without a session, the same email from the same browser within 10 minutes is the same sign-up. Another browser or a later date is a new sign-up (people do sign up again).

**Self-referral.** Setting `links_self_referral`, default `hold`. A creator signing up with their own email through their own link is kept with the flag `self_referral` and is left out of every creator total (`counted_registrations`). A creator buying with their own email earns a commission that waits on Payouts, Review sales. Set it to `block` to drop both instead.

**Sale credit.** Only the buyer's own sign-up names the creator. It is the newest credited sign-up with the buyer's email whose click was at or before the sale and inside the sale window of the terms in force at that click. A click alone never credits a sale. With no such sign-up there is no commission, and the sale waits on Unattributed sales for the owner to credit by hand with a reason.

**Every sale waits for the owner.** Stripe's clock and ours are not the same clock, so nothing proves that a click came before the payment. Setting `links_unproven_order` (Links, Links control, Settings: "A sale whose click cannot be proven to come first") is `hold` by default. Each sale then goes to Payouts, Review sales with its records, and is not payable until the owner approves it. Set to `accept`, sales are credited by the recorded times. Changing it does not release sales already held.

**Held whatever that setting says.** The buyer's browser clicked another creator after the sign-up (`click_unclear`), the creator is paused, the creator bought through their own link, or the sign-up carried a flag. Who should get the sale when another creator was clicked later is still the owner's decision.

**New records.** When a later click or sign-up touches a buyer, `recheckOrder` reads that buyer's sales again, once a minute and before every answer and payout. It can only hold a sale, never release one. A sale already paid stays paid and comes back to Review sales.

**Money.** All integers (cents, basis points). Commission = round half up of net × rate_bp / 10,000, where net is Stripe's balance transaction net (gross minus fee) in the charge currency. Until Stripe confirms the fee the net is the gross, the row is flagged `fee_pending`, and it cannot become payable; a 15 minute job corrects it. A settlement currency different from the charge currency, or an unknown product, sends the payment to review instead of paying. Reversal = round half up of commission × min(gross, refunded + disputed) / gross, computed from the cumulative refunded amount, so the order of partial refund events never matters. A full reversal sets the commission to `reversed`. After the commission is paid the reversal becomes one open `clawback_owed` row that follows the refund up and down and is netted from the next payout. If the dispute is won after the creator has repaid it, the next payout gives it back. A lost dispute reverses like a refund; a won one gives it back. Stripe retries are safe: `stripe_events.id` is unique, `payments.stripe_charge_id` is unique, and one advisory lock per charge serialises events; refunded amounts only ever rise.

**Partners.** A partner is a person whose first standing seat payment (not refunded or disputed away, product approved) falls in the period. Two payments by one buyer are one partner and two commissions. A sale with no buyer email counts as one person.

**Currency.** Money is kept and shown per currency and never added across currencies. The seat is AUD and payouts, balances and the hold are AUD only; a non-AUD charge stays in the ledger and is not payable. See item 3 below.

**What "day", "last 7 days" and "last 30 days" mean.** Everything is Brisbane calendar days (UTC+10 all year). A window of N days is today plus the N-1 days before it, from Brisbane midnight to the next Brisbane midnight, end exclusive. The previous period for comparison is the N days straight before with no gap and no overlap. "All time" starts at the epoch. Because a window is anchored to midnight and not to the minute, two screens opened at different moments the same day cannot disagree. One exception: the Links page "Last 24 hours" is a rolling 24 hours as its label says. The hold and the click window are exact durations from the sale or click, not calendar days. Storage is `timestamptz`, compared in UTC; only the day boundaries use Brisbane (`backend/lib/metrics.js`).

**Funnel numbers are events in the period, not a cohort.** Clicks by click time, sign-ups by sign-up time, attended by the time they attended, partners by the time of the first standing payment, money by the time of the sale. A person who signed up on Sunday and attended on Tuesday is a sign-up on Sunday and an attendee on Tuesday, so a period can show more attendees than sign-ups.

**Before a payout is recorded.** The total and the exact lines must match what the owner saw. If an earlier paid payout to that creator no longer equals its lines, nothing more can be recorded for them until it is put right ([wrong payout](../engineering/runbooks/wrong-payout.md)).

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

## Waiting on the owner

1. Who gets a sale when the buyer signed up through one creator and their browser later clicked another. Today the sale names the sign-up's creator and is held.
2. Whether to keep holding every sale or to credit by the recorded times.
3. Charges in another currency earn a commission that no payout screen can pay.
4. Attendance cannot be taken back. A second import updates the session list and never clears a sign-up's attended time.

## Checking it

`LC_ALL=en_US.UTF-8 npm test` runs the rules. `DATABASE_URL=... node scripts/tracking-reconcile.js` recomputes each creator's funnel and commissions for 7, 30, 90 days and all time from raw rows and compares with `groupedMetrics` and the portal report, then checks every commission (amount, reversal, status, and that the creator is the one the rules above give). It opens a read-only transaction and writes nothing. Output is counts only; `--detail` adds creator and payment ids with the two differing numbers, never names, emails or row contents. It exits 1 on any mismatch and 2 if it cannot connect. Run it before and after any change to attribution, commissions or windows, and after any data import.
