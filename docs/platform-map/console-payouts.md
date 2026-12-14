# Console: Payouts

Purpose: record creator payouts the owner has already sent from the bank (the app never moves money), cancel requests, settle money owed back, review held sales, and see and export every seat sale.
Who can see it: view for owner, admin, member, read_only. Edit for owner and admin only (member has no edit on payouts). Recording money (payouts/:id/paid and cancel, creators/:id/pay and clawbacks, commissions review and seat approve) also needs the record payouts switch, which owner and admin have. Gate: backend/lib/team.js:49 (payouts area: payouts, sales, unattributed, payments, commissions, including payouts.csv and sales.csv), team.js:53 REC, team.js:18-24 role presets, team.js:58-62 authorize, called at backend/server.js:645 (GET) and backend/server.js:338 (POST, with CSRF). Note creators/:id/pay and clawbacks sit in the creators area, so they pass on creators edit plus the record switch.
URL(s): /admin/payouts?tab=<pay|hold|paid>, /admin/payouts#pay-<request|payable>-<id>, /admin/payouts.csv?tab=, /admin/sales, /admin/sales.csv, /admin/commissions, classic /admin/payouts?view=classic.

Pages: apps/admin-portal/backend/console-views-more.js:90-125 payoutsPage and :141-156 salesPage, data backend/lib/console-pages.js:165-196 payoutsPage, :197-212 salesPage, :215-221 salesCsv, :223-230 payoutsCsv, routed at backend/lib/console-routes.js:60 and :71. Commissions review: backend/lib/console-links-routes.js:25-32 (GET) and :40-43 (POST), view apps/admin-portal/backend/links-control-views.js:75-83 heldPage. Money logic: backend/lib/payouts.js:143 markPaid, :168 cancel, :180 payAll, :214 settleClawbacks. Client: shared/frontend/console.js:120-147 (selection and confirm sheet). Flash lines: backend/lib/results.js:22-25.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| "Payouts" / "Sales" page tabs (links) | all | GET /admin/payouts, /admin/sales | console-views-more.js:119, :152; console-routes.js:60, :71 | nothing | the other page | tests/attribution-read-cutover.test.js: "every flag on: each console screen and creator page renders" (render) | works |
| Tabs "To pay", "On hold", "Paid" (links) | all | GET /admin/payouts?tab=pay, hold, paid | console-views-more.js:119; console-pages.js:165-196 | nothing | that list | tests/journeys-admin.test.js: "money: 5% of cash collected net of Stripe fees, 14 day hold, payable after, recorded paid with a reference, never twice" | works |
| Row checkbox and "Select all" (#pAll) | owner, admin | none (client) | console.js:125-126 | nothing | selection bar "N selected · $total" | MISSING | works (by code) |
| Row click and #pay- link from Home or Tasks | owner, admin | none (client) | console.js:131, :146 | nothing | confirm sheet for that one row | MISSING | works (by code) |
| Selection bar "Record as paid" (#pbarGo) and "×" (#pbarX) | owner, admin | none (client) | console-views-more.js:121; console.js:127, :130 | nothing | confirm sheet, or selection cleared | MISSING | works (by code) |
| Confirm sheet "Transfer reference" and "I sent $X from my bank" (input, checkbox) | owner, admin | none (client gate) | console-views-more.js:116; console.js:132-133 | nothing | "Record as paid" enabled only with both | MISSING | works (by code) |
| Confirm sheet "Record as paid" (#confirm) on a payout request row | owner, admin (record switch) | POST /admin/payouts/:id/paid reference= | console.js:134-145; backend/server.js:426-427 to payouts.js:143-167 markPaid | request paid with the reference, its commissions paid, audit row | reload with "Recorded ..., reference .... The app moved no money." | tests/p0.test.js: "mark paid needs CSRF and a reference, then closes the request and its commissions together" | works |
| Confirm sheet "Record as paid" on a payable row (no request) | owner, admin (record switch) | POST /admin/creators/:cid/pay reference= | console.js:134-145; backend/server.js:477-479 to payouts.js:180-212 payAll | every payable commission for that creator paid (held for review and fee pending skipped, refused with no payout details), audit row | reload with the recorded line; on a part failure the sheet names which rows were recorded | tests/money-v2.test.js: "M8 and P2: fee-pending lines are on hold, and Pay all refuses a creator with no payout details" | works, fixed since money#B1, money#P2 |
| Confirm sheet "Cancel" and "×" | all | none | console-views-more.js:116 | nothing | sheet closes | MISSING | works (by code) |
| Request row "Cancel", sheet "Cancel request" with reason, "Keep it" | owner, admin (record switch) | POST /admin/payouts/:id/cancel reason= | console-views-more.js:103; backend/server.js:426-427 to payouts.js:168-177 cancel | request cancelled with the reason, amount back in the creator's balance, audit row | /admin/payouts, "Payout request cancelled. The amount is back in their balance." | tests/p0.test.js: "mark paid needs CSRF and a reference, then closes the request and its commissions together" | works |
| On hold row "After review" (link) | all | GET /admin/commissions | console-views-more.js:107 | nothing | commissions review | MISSING | works, fixed since money#B2 |
| Owed back "Mark recovered" (form button) | owner, admin (record switch) | POST /admin/creators/:cid/clawbacks | console-views-more.js:114; backend/server.js:480 to payouts.js:214-222 settleClawbacks | clawbacks marked settled, audit row | /admin/payouts, "Marked recovered." | tests/content.test.js: "content 11, 12: seat commission and content lines share one AUD request; cancel, pay, payAll and clawback netting agree" (function, not HTTP) | works, fixed since money#M5 |
| Actions "Export CSV" on the To pay tab | all | GET /admin/payouts.csv?tab=pay | backend/server.js:730-735 (anything but hold or paid falls to adminViews.payoutsCsv of hub.pendingPayouts) | nothing | download "pending-payouts.csv" with Payable now per creator, no open requests | tests/p0.test.js: "the admin payable amount is what Mark all pending paid records, with fee-pending amounts shown apart" (default export only) | misleading, new (the file does not match the To pay list: open payout requests are missing) |
| Actions "Export CSV" on On hold or Paid | all | GET /admin/payouts.csv?tab=hold or paid | backend/server.js:733 to console-pages.js:223-230 payoutsCsv | nothing | download payouts-hold.csv or payouts-paid.csv, no buyer names | MISSING | works (by code) |
| Actions "Review sales" (menu link) | all | GET /admin/commissions | console-views-more.js:119 | nothing | commissions review | MISSING | works (by code) |
| Actions "Sales with no creator" (menu link) | all | GET /admin/unattributed | console-views-more.js:119 | nothing | Unassigned sales | MISSING | works (by code) |
| Actions "Classic view" (menu link) | all | GET /admin/payouts?view=classic | console-routes.js:31 then backend/server.js:729 | nothing | classic Payouts | tests/console.test.js: "redesigned pages render for the owner, need a session, and keep the classic view" | works |
| Sales "Export CSV" (link) | all | GET /admin/sales.csv | console-views-more.js:153; backend/server.js:736 to console-pages.js:215-221 salesCsv | nothing | sales.csv, one row per sale, no buyer names | tests/sales.test.js: "the CSV has one row per sale and no buyer names" (function) | works |
| Sales "Assign creator" and the no-creator banner (links) | all, edit there for owner, admin | GET /admin/unattributed | console-views-more.js:141-156 | nothing | Unassigned sales | tests/sales.test.js: "the page lists every sale, flags the one with no creator and offers to assign it" (render) | works |
| Sales "held for review" banner and review state (links) | all | GET /admin/commissions | console-views-more.js:141-156 | nothing | commissions review | MISSING | works (by code) |
| Sales creator name (link) | all | GET /admin/creators/:id | console-views-more.js:141-156 | nothing | creator profile | MISSING | works (by code) |
| Commissions "Approve" with reason (form button, decision=approve) | owner, admin (record switch) | POST /admin/commissions/:id/review | links-control-views.js:77; console-links-routes.js:40-41 to payments.reviewCommission | review_status cleared, commission joins the 14 day hold, audit | /admin/commissions?msg=saved, "Saved." | tests/affiliate-links.test.js: "M8, M9: a held commission is not payable until approved; a voided one is fully reversed and never payable" (function) | works |
| Commissions "Void" with reason (form button, decision=void) | owner, admin (record switch) | POST /admin/commissions/:id/review | links-control-views.js:77; console-links-routes.js:40-41 | commission reversed in full, never payable | /admin/commissions?msg=saved | tests/affiliate-links.test.js: "M8, M9: a held commission is not payable until approved; a voided one is fully reversed and never payable" (function) | works |
| Commissions "Count as a partner seat" (form button) | owner, admin (record switch) | POST /admin/commissions/payments/:id/approve | links-control-views.js:79; console-links-routes.js:42-43 to payments.approvePayment | payment counted as a seat, commission created on hold | /admin/commissions?msg=approved, "Counted as a partner seat. The commission is on its 14 day hold." | tests/money-v2.test.js: "B4: a payment that needs review shows as a task and can be counted as a seat from the console route" | works, fixed since money#B4 |

## Jobs
### Pay the creators who are owed
1. "To pay" tab (link) . proof: tests/journeys-admin.test.js: "money: 5% of cash collected net of Stripe fees, 14 day hold, payable after, recorded paid with a reference, never twice"
2. Send the money from the bank (outside the app) . proof: not testable
3. Tick rows, "Record as paid" (selection bar) . proof: MISSING
4. Type the reference, tick "I sent $X from my bank", "Record as paid" . proof: tests/journeys-admin.test.js: "money: 5% of cash collected net of Stripe fees, 14 day hold, payable after, recorded paid with a reference, never twice"
5. See the row under "Paid" . proof: tests/journeys-admin.test.js: "money: 5% of cash collected net of Stripe fees, 14 day hold, payable after, recorded paid with a reference, never twice"
Job proof: tests/journeys-admin.test.js: "money: 5% of cash collected net of Stripe fees, 14 day hold, payable after, recorded paid with a reference, never twice". Status: works.

### Pay one payout request
1. Open the request from Home, Tasks or the row . proof: MISSING
2. Reference, tick, "Record as paid" . proof: tests/p0.test.js: "mark paid needs CSRF and a reference, then closes the request and its commissions together"
Job proof: tests/p0.test.js: "mark paid needs CSRF and a reference, then closes the request and its commissions together". Status: works.

### Cancel a payout request
1. "Cancel", reason, "Cancel request" . proof: tests/p0.test.js: "mark paid needs CSRF and a reference, then closes the request and its commissions together"
Job proof: tests/p0.test.js: "mark paid needs CSRF and a reference, then closes the request and its commissions together". Status: works.

### Settle money owed back
1. "Mark recovered" under Owed back . proof: tests/content.test.js: "content 11, 12: seat commission and content lines share one AUD request; cancel, pay, payAll and clawback netting agree"
Job proof: MISSING (no HTTP test of /admin/creators/:id/clawbacks). Status: works (by code).

### Clear sales held for review
1. "After review" or "Review sales" . proof: MISSING
2. "Approve" with a reason, or "Void" . proof: tests/affiliate-links.test.js: "M8, M9: a held commission is not payable until approved; a voided one is fully reversed and never payable"
3. "Count as a partner seat" for a payment that needs review . proof: tests/money-v2.test.js: "B4: a payment that needs review shows as a task and can be counted as a seat from the console route"
Job proof: tests/affiliate-links.test.js: "console: Links control pages, CSRF on every change, role check, history and undo over HTTP" (the review POST runs only when a held row exists). Status: works.

### Export for the books
1. "Export CSV" on the tab you are on . proof: tests/p0.test.js: "the admin payable amount is what Mark all pending paid records, with fee-pending amounts shown apart"
2. Sales "Export CSV" . proof: tests/sales.test.js: "the CSV has one row per sale and no buyer names"
Job proof: MISSING (no test compares the To pay export with the To pay list). Status: misleading (new: To pay export leaves out open requests).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| To pay rows and total | console-pages.js:173-176 (open requests plus console-data.js:131 toPay payable groups) | Home "to pay" and the creator's available balance use the same toPay and payouts.js commissionState; tests/money-v2.test.js: "console payable equals what pay all takes, and equals the creator side available". Agrees, fixed since money#M1. The To pay CSV does not (new). |
| On hold rows (dated hold, review, fees) | console-pages.js:178-181 | Held for review and fee pending lines are on hold whatever the date. Fixed since money#M8. The Sales page shows the same lines as "Held for review" (console-pages.js:205-206). Agrees. |
| Owed back | console-pages.js:182 (groups with payable below 0) | Home owed back (console-data.js:137-145) and the Home link to /admin/payouts?tab=hold#owed (console-views.js:64). Agrees, fixed since money#M5. |
| Paid list | console-pages.js:183 (payout_requests with status paid) | payAll writes a paid payout_requests row too (payouts.js:201), so both ways of recording show here and on the creator's payouts. Agrees. |
| Sales list amount, commission, state | console-pages.js:197-212 (500 newest seat payments) | State uses payouts.commissionState rules, review held never payable. Agrees, fixed since money#M3. |
| Sales CSV | console-pages.js:215-221 | Same rows as the page. Agrees. |

## Classic page still reachable
/admin/payouts?view=classic (Actions "Classic view"). Served by backend/server.js:729 adminViews.payouts (apps/admin-portal/backend/admin-views.js:354-379). Controls: tiles "Requests waiting", "Owed", "History" (GET ?tab=requests|pending|history), "Mark paid" dialog with "Transfer reference" (POST /admin/payouts/:id/paid), "Cancel" dialog with "Reason for cancelling" (POST /admin/payouts/:id/cancel), "Mark paid" dialog "Mark all pending paid" with "I have sent this" (POST /admin/creators/:id/pay), "Mark owed back recovered" (POST /admin/creators/:id/clawbacks, confirm), toolbar download (GET /admin/payouts.csv), History "Status" filter (Paid, Cancelled). Same handlers and proofs as above (tests/p0.test.js: "mark paid needs CSRF and a reference, then closes the request and its commissions together"; tests/hub.test.js: "owner console edits content, creators and payouts with CSRF and an audit row"). Status: works; after each POST it redirects to /admin/payouts, the redesigned page, not back to the classic view (same pattern as workshops-links#B1). /admin/sales?view=classic and /admin/commissions?view=classic have no classic page and end at backend/server.js:740 fail(404) (by code).
