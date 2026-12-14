# Money journey audit

Read-only audit of the path from a creator link click to a creator payout, on branch `wire-engines` (head `1187162e`) and the demo at `creator-army-demo-production.up.railway.app`. No code was changed and nothing was written to the demo, GHL, Stripe or Zoom. Demo reads ran inside read-only transactions (`BEGIN READ ONLY` or `default_transaction_read_only=on`).

Status words: CONFIRMED means reproduced (a scratch test against a local database, a demo read, or the served HTML). SUSPECTED means found by reading the code and not reproduced.

## Counts

| Rank | Count |
|---|---|
| Broken | 6 |
| Misleading | 9 |
| Polish | 7 |

Tests: `money-v2`, `sales`, `attribution`, `attribution-read-cutover`, `zoom`, `tracking`, `p0`, `journeys`, `journeys-admin`, `journeys-portal`, `review`, `rules` ran against a local scratch database. 107 tests, 106 pass, 1 skipped (the Postgres startup test), 0 fail. None of them cover the broken items below.

Demo state at audit time: `attribution_mode=shadow`, backfill done, every `read_api_*` flag on except `portal_results`. 8 creators, 1,972 clicks, 146 sign-ups, 52 attended, 8 seat payments, 8 commissions (1 paid, 7 pending, all review `clear`), 2 payout requests (1 paid, 1 open for creator 3). Stripe, GHL inbound, GHL workshop relay, Zoom and `WORKSHOP_URL` are not configured on the demo, so the Stripe, GHL and Zoom inbound steps cannot run there.

## The journey, step by step

| Step | Entry point | Writes | Read next by | Hand-off |
|---|---|---|---|---|
| Link click | `GET /c/<slug>[/<campaign>]`, `link-click.js:34` | `clicks` row (counted or with `filter_reason`), cookies `ca_ref`, `ca_cid` (90 days), a `touches` row | `store.credit` at sign-up (`store.js:63`), `legacySyncCommission` at sale (`payments.js:39`) | Works. A filtered click (paused, no agreement, archived link) sends the visitor to `/w/<slug>` with no cookie (`links.js:284`). |
| QR | `GET /c/<slug>/qr.svg`, `link-click.js:43` | nothing | n/a | Works. The encoded URL carries `utm_medium=qr`. |
| Template link | `GET /w/<template>/<code>`, `engine-routes.js:282` | `clicks` row, cookies | same as above | Works. |
| Workshop page | `GET /w/<slug>`, `server.js:578` | nothing | the form posts to `/api/register` | Broken hand-off to the session, see B3. |
| Sign-up, built-in page | `POST /api/register`, `server.js:289` then `engines.register` (`engine-routes.js:226`) | `registrations`, contact, touches, `registration.created` event, shadow lead and sign-up | GHL relay (`server.js:295`), Zoom registrant only when `workshop_id` is posted | Relay result stored in `relayed_at` / `relay_error`. |
| Sign-up, funnel | `POST /f/<funnel>/<step>/register`, `funnels.js:287` | same, plus `funnel_variant_id` | Zoom registrant when the form shows sessions | No GHL relay, see M7. |
| Sign-up, HTML page | `POST /p/_register`, `html-serve.js:244` | same | Zoom registrant when the page has a workshop type | No GHL relay, see M7. |
| Sign-up, GHL | `POST /hooks/ghl/registered`, `server.js:299` | `registrations` with `source='ghl_hook'` | sale attribution | No authentication, see B6. |
| Session assignment | `workshops.register`, `workshops.js:235`; engine `session.assign`, `session.js:3` | `workshop_registrants`, Zoom job; `attr_signups.session_key` | Zoom report, Workshops page | Legacy and engine disagree for `/w` sign-ups, see M10. |
| Attendance, Zoom | `zoom_report` job, `workshops.importReport`, `workshops.js:381` | `workshop_registrants.outcome`, `registrations.attended_at`, attendance events, shadow outcomes | metrics, workflows | Works for registrants only. |
| Attendance, GHL | `POST /hooks/ghl/attended`, `server.js:308`, `store.attend` (`store.js:180`) | `registrations.attended_at` on the latest sign-up | metrics | Works when `GHL_INBOUND_SECRET` is set. Returns 401 on the demo. |
| Stripe charge | `POST /hooks/stripe`, `server.js:262`, `handleStripe` (`payments.js:115`) | `stripe_events`, `payments` (`seat` or `needs_review`), touches | `syncCommission` | `needs_review` payments have no path in the new console, see B4. |
| Commission | `legacySyncCommission`, `payments.js:29`; shadow `afterPayment`, `shadow.js:134` | `commissions` (rate fixed, `payable_at` = sale + 14 days, `review_status` held or clear), `sale.created` and `commission.created` events; `attr_actions` mirror, ledger, `attr_shadow_diffs` | earnings, payouts, Sales | Works. |
| Review holds | `GET /admin/commissions`, `console-links-routes.js:25`; `POST /admin/commissions/<id>/review`, `payments.js:96` | `review_status`, audit, change log, event | payout state | The screen is unreachable and the hold is ignored by Pay all, see B1 and B2. |
| 14-day hold | `HOLD` in `rules.js:13`; `commissionState`, `payouts.js:9` | n/a | earnings, payouts | Works on the creator side. |
| Payout request | `POST /hub/payouts/request`, `server.js:533`; mobile `POST /payouts/request`, `mobile-api.js:124`; `requestPayout`, `payouts.js:118` | `payout_requests`, commission and content lines linked | admin Payouts, Home tasks | Works. |
| Admin pays | `POST /admin/payouts/<id>/paid` (`payouts.markPaid`, `payouts.js:137`), `POST /admin/creators/<id>/pay` (`payAll`, `payouts.js:174`) | lines marked paid, request paid, audit, shadow mirror | creator Earnings, history | Pay all ignores review holds (B1). No cancel on the new page (B5). |
| Refund, dispute | `charge.refunded`, `charge.dispute.*`, `payments.js:118`, `payments.js:147` | `refunded_amount`, `disputed_amount`, commission reversal or `clawback_owed` row | earnings, payouts | Works. Owed-back amounts are hidden on the new console (M5). |
| Creator view | `/hub/payouts` (`portal-pages.js:141`), `/api/m/v1/earnings` (`mobile-data.js:65`), `/me/ledger.csv` | n/a | n/a | Figures share `payouts.earnings`. See M3, M4, P1. |
| Admin view | Home (`console-data.js:123`), Sales (`console-pages.js:192`), Payouts (`console-pages.js:165`), creator profile (`console-views.js:141`), parity (`console-routes.js:55`) | n/a | n/a | Figures disagree between screens, see M1, M2, M8. |

## Broken

### B1. Pay all pays a commission that is held for review. CONFIRMED.

`payAll` selects commission rows without `review_status` (`payouts.js:182`), so `commissionState` reads `undefined !== 'held'` as clear (`payouts.js:14`) and treats a held commission as available. `hub.pendingPayouts` has the same gap (`hub.js:240`), so the admin Payouts page lists the held line under To pay.

Repro (scratch test, local database): a seat sale 15 days old with a commission at `review_status='held'`, `flags={self_referral}`.
- Creator side: available 0, pending 485. `requestPayout` refuses with "Nothing is available to pay out yet." (expected)
- Admin Payouts: payable 485 (expected 0, held 485).
- `payAll(creator, 'TX-HELD')`: the commission becomes `status='paid'` with `review_status='held'` (expected: left pending until the owner approves or voids).

A self-referral or paused-creator sale is paid without anyone reviewing it.

### B2. Held commissions cannot be found in the console. CONFIRMED (code).

The review screen `/admin/commissions` exists (`console-links-routes.js:25`) but nothing links to it: no nav item, no Home task (`console-data.js:72` builds tasks from applications, sales with no creator, payout requests and creator setup only), no Payouts or Sales link. Sales shows a held sale by date only (`console-pages.js:199` and `:191`), so it reads "payable" after 14 days. Together with B1 the owner sees a held sale as ready to pay and has no prompt to review it.

Repro: open `/admin`, `/admin/payouts`, `/admin/sales`; search the page source for `/admin/commissions`. Expected a link or task when a commission is held. Actual: none.

### B3. The default creator link lands on a page that does not book a session. CONFIRMED.

With no `WORKSHOP_URL` and no funnel, `/c/<slug>` redirects to `/w/<slug>` (demo: `302 location: /w/mayareid-demo-gd3`). That page is rendered with `sessionId = null` (`server.js:582`), so the form has no `workshop_id` field (`views.js:29`). `/api/register` then calls `store.register` with no workshop (`engine-routes.js:227`): no `workshop_registrants` row, no Zoom registrant, no join link, and no Zoom attendance later. No seeded workflow adds the person to a session (`workflows.js:1376`).

Repro: `GET /w/mayareid-demo-gd3` on the demo. The page shows "Friday 18 December ... 8:00 pm AEDT" (workshop 3, open) and promises "We email you the Zoom link and a reminder before we go live." The form fields are `creator_code` only. Expected a hidden `workshop_id` for workshop 3. Actual: none. The only route to a Zoom link is the GHL relay, which is not configured on the demo.

### B4. Payments that need review have no path in the new console. CONFIRMED (code), production impact SUSPECTED.

A charge whose product is not in `STRIPE_SEAT_PRODUCT_IDS`, or any charge when that variable is unset, is saved as `needs_review` (`payments.js:19`, `:136`) and gets no commission until approved. Sales and Sales with no creator filter `status='seat'` (`console-pages.js:197`, `unattributed.js:27`), tasks do not include them, and the only Approve button is on the classic `/admin/queues` page (`views.js:51`, `admin-views.js:396`), which the new console never links to. `STRIPE_SEAT_PRODUCT_IDS` is unset on the demo; if production matches, every real sale would sit unseen with no commission.

Repro: insert or receive a charge without seat product metadata, then open `/admin`, `/admin/sales`, `/admin/payouts`. Expected a review item. Actual: nothing outside `/admin/queues`.

### B5. A payout request that changed cannot be closed from the new Payouts page. CONFIRMED (code).

`markPaid` refuses with "Cancel it so the creator can request again." when the payout details or amounts changed (`payouts.js:145`, `:153`). The new Payouts page offers only Record as paid (`console-views-more.js:101`). The Cancel form exists only in the classic view (`admin-views.js:359`, reached by Actions, Classic view). While the request stays open the creator cannot request again or change payout details (`payouts.js:124`, `:237`).

Repro: creator requests a payout, then a refund reverses one covered line. Record as paid on `/admin/payouts` returns the 409. Expected a Cancel action on that row. Actual: none on the page that sent the error.

### B6. The GHL sign-up hook credits any email with no secret. SUSPECTED.

`POST /hooks/ghl/registered` has no shared secret (`server.js:299`). It credits the creator when the body or `page_url` carries a 43-character click id that matches a counted click for that creator. Anyone who has clicked a creator link has such an id. Posting an arbitrary buyer email with it writes a verified, credited registration, and `legacySyncCommission` takes the latest registration inside 90 days as the sale's touch (`payments.js:43`). The engine ignores GHL click ids (R-60, `shadow.js:112`), so this shows up only as known problem 2 on the parity page while legacy pays.

Repro (not run, it writes): `POST /hooks/ghl/registered` with `email=<buyer>`, `creator=<slug>`, `cid=<own click id>`. Expected 401. Actual by code: 200 and a credited registration.

## Misleading

### M1. Creator profile adds money owed back to "payable now". CONFIRMED.

`due = Math.max(0, earn.totals.available + earn.totals.owed)` (`console-views.js:146`). `totals.owed` is positive (`payouts.js:61`), so a clawback raises the figure.

Repro (scratch test): available 485, open clawback 300. Profile says "$7.85 is payable now". Payouts says 185, and `requestPayout` would pay 185. Expected $1.85.

### M2. Home "Owed to creators" leaves out open payout requests. CONFIRMED on the demo.

Home sums `pendingPayouts`, which skips lines already in a request (`console-data.js:124`, `hub.js:242`). Payouts adds open requests to To pay (`console-pages.js:170`).

Demo now: Home shows Owed to creators $2,062.26, ready $687.42, button "Pay $687.42". Payouts shows To pay $1,031.13 (creator 3's open request of $343.71 plus creators 1 and 4). The seven pending commissions total $2,405.97, so Home is short by exactly the open request.

### M3. Creator Earnings says "Ready to request" for money already requested. CONFIRMED on the demo.

`commissionState` ignores `payout_request_id` (`payouts.js:14`), so lines inside an open request still count as available, and the headline picks `t.available > 0` before `en.open` (`portal-pages.js:145`).

Demo creator 3: open request $343.71. Earnings headline "Ready to request $343.71", the Ready tab lists the same line as "Ready now", the button is disabled and the note says "You asked for $343.71". Expected headline "Payout requested". The mobile API returns the same `available` with `open_request` (`mobile-data.js:67`).

### M4. A held sale shows the creator a wrong reason and a past date. CONFIRMED.

For a commission held for review past its 14 days, the line reads "Ready <date already passed>" (`portal-pages.js:157`; `held` is set only for content lines, `payouts.js:49`). `totals.next` skips held lines, so the note falls to "You can request this once the fees are settled." (`portal-pages.js:150`). Repro: the B1 scratch data, creator side totals available 0, pending 485, next null.

### M5. Money owed back is invisible on the new console. CONFIRMED (code).

`pendingPayouts` nets clawbacks into `payable` (`hub.js:251`). Payouts keeps only `payable > 0` (`console-pages.js:171`) and Home floors at zero (`console-data.js:125`). A creator who owes more than they have ready disappears from both. "Mark owed back recovered" (`admin-views.js:362`) exists only in the classic view.

### M6. Parity page shows four unexplained sale diffs on the demo. CONFIRMED on the demo.

`attr_shadow_diffs` has 4 open `payment / state` rows with `known_problem` null (payments 1 to 4): legacy `APPROVED`, engine `PENDING` with `hold_reasons=["same_ip_as_creator"]`. All 144 engine leads carry that flag and all 146 legacy registrations have `flags={}`. Every seeded buyer's `ip_hmac` equals the creator's `agreement_ip_hmac`, so the seed wrote registrations without the flag that `store.credit` would add (`store.js:79`).

Separately, by code: legacy holds a commission on any registration flag, whatever its rule mode, including `code_cookie_conflict` (`payments.js:86`). The engine holds only flags whose `attr_fraud_rules` mode is `hold` (`sale.js:24`). `diffPayment` gives no known-problem number for that case (`shadow.js:96`), so real data will also produce unexplained state diffs. SUSPECTED.

### M7. Funnel, HTML page and GHL sign-ups are reported as "Not sent to GHL". SUSPECTED.

Only `/api/register` relays to `GHL_WORKSHOP_HOOK` and records the result (`server.js:295`). `/f/.../register` (`funnels.js:287`), `/p/_register` (`html-serve.js:244`) and `/hooks/ghl/registered` never set `relayed_at`, so they sit in the "Not sent to GHL" queue (`store.js:165`, `admin-views.js:396`). "Resend all" (`server.js:445`) would post GHL's own sign-ups back to GHL. Demo: all 146 registrations unrelayed (relay not configured there, so it cannot show the split).

### M8. Payouts hides commissions waiting on Stripe fees. SUSPECTED.

A past-hold commission with `fee_pending` is `waiting` in `pendingPayouts`, so it is not in To pay, and the On hold list keeps only lines whose 14 days have not passed (`console-pages.js:172`). It is on neither tab. Home counts it as on hold (`console-data.js:125`). No demo row has `fee_pending`.

### M9. Workshop numbers count `/w` sign-ups as session guests that Zoom never saw. SUSPECTED.

The engine assigns a sign-up with no workshop to the next session (`session.js:5`, rule `next_scheduled`), and the Workshops page reads engine sign-ups when `read_api_workshops` is on (it is on the demo). Because of B3 those guests have no Zoom registrant, no join link and can never be marked attended by the Zoom report, so the session's sign-ups and no-shows are overstated. Demo data has a registrant for every sign-up, so it does not show yet.

## Polish

### P1. Earnings "Download CSV" covers 30 days only. CONFIRMED (code).
The link is `/me/ledger.csv` with no range (`portal-pages.js:168`), and `portal.period` defaults to 30 days (`portal.js:13`), while the page lists all time. The status column is the raw table status, so ready and on-hold lines both read `pending`.

### P2. Pay all records a payout for a creator with no payout details. CONFIRMED (code).
`payAll` does not check `payout_details_enc` (`payouts.js:174`); the row shows "None on file" but Record as paid still writes a paid request with an empty destination. Demo creator 4 is in To pay with no details.

### P3. Hand credits skip review flags and sale events. CONFIRMED (code).
`unattributed.credit` inserts the commission directly (`unattributed.js:56`): a paused, inactive or self-referring creator is not held, and no `sale.created` or `commission.created` event fires, so the sale alert workflow and webhooks never hear of it.

### P4. Two read API functions are never called. CONFIRMED (grep).
`adminOwed` and `creatorCredits` (`read.js:58`, `read.js:169`) have no callers.

### P5. Demo seed paid a commission before its hold ended. CONFIRMED on the demo.
Commission 1: `payable_at` 2026-12-05, `paid_at` 2026-12-02, request 1 requested 2026-11-30. Seed data only; the real request path would refuse it.

### P6. A refund that later fails keeps the commission reversed. SUSPECTED.
Only `charge.refunded` is handled and the upsert keeps `GREATEST(refunded_amount)` (`payments.js:128`), so a refund Stripe reports as failed or cancelled never restores the commission.

### P7. A Zoom re-import does not clear attendance. SUSPECTED.
`importReport` uses `attended_at=COALESCE(attended_at, ...)` (`workshops.js:414`), so a re-import that flips someone to no-show leaves the registration marked attended.

## Not checked

The Stripe, GHL and Zoom inbound webhooks were not called on the demo (they write, and their secrets are unset there). No browser pass was made over the screens; screen figures were computed with the app's own page functions against the demo under a read-only connection. The mobile app UI was not opened.
