# Attribution engine and workshop funnel: test plan

Status: proposed. Date: 14 Dec 2026.
Every rule in `DESIGN.md` (`R-xx`) and `WORKSHOP-FUNNEL.md` (`R-Fxx`) has at least one test here. Test ids are `T-<section><n>`. Tests run with `node --test` against a real Postgres, as the suite does today (`package.json` `test`). New files are listed per section.

Conventions:
- `t0` is a fixed instant: 2027-01-05T09:00:00Z, which is 19:00 Tuesday in Australia/Brisbane.
- Creators `A` and `B` are active and onboarded. Creator `P` is paused. Creator `I` is inactive.
- Person `X` has email `x@example.test`. Amounts are integer cents.
- Terms v1: 500 bp, click window 90 days, sale window 90 days, hold 14 days.
- "Ledger has K" means exactly one `attr_ledger` row with idempotency key `K`.
- Every test that writes also asserts that the ledger rows written carry no key matching the PII pattern used by `platform.checkData`.

---

## A. The 15 known problems (`tests/attribution-known-problems.test.js`)

T-A1 (problem 1, typed code beats click)
- Given A's counted click on X's visitor at t0 - 1 day,
- When X signs up at t0 typing B's code,
- Then the lead is A, `match_type='CLICK'`, `state='locked'`, flag `code_click_conflict`, and ledger has a `lead.contender` for B with reason `LOST_PRECEDENCE`.

T-A2 (problem 1, code with no click)
- Given no click,
- When X signs up typing A's code,
- Then the lead is A, `CODE`, `provisional`, hold `unverified_code`, and A's creator stats count the sign-up while any sale action is held.

T-A3 (problem 2, unsigned GHL hook)
- Given a POST to `/hooks/ghl/registered` without `x-ghl-secret`,
- Then the response is 401, no sign-up exists, and `attr_ingest_log` has status 401.

T-A4 (problem 2, rate limit)
- Given 61 signed GHL hook posts inside 60 s,
- Then the 61st returns 429.

T-A5 (problem 3, pre-fill)
- Given a GET of `/w/<A slug>` or `/j/<A slug>`,
- Then the HTML has no `referral_code` value attribute.
- And when X submits without typing a code, the lead is `PAGE`, hold `page_only`, and A's creator stats do not count it.

T-A6 (problem 4, no id in URLs)
- Given a click on `/c/<A slug>` with every destination type (funnel, template, `destination_url`, `WORKSHOP_URL`),
- Then the `Location` header contains neither `cid=` nor `creator=`.
- And `Set-Cookie` has `ca_vid` matching `^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{22}$` with `HttpOnly` and `SameSite=Lax`.

T-A7 (problem 4, forged cookie)
- Given a request with `ca_vid=<valid vid>.<wrong mac>`,
- Then a new vid is issued and the forged one is not linked to anyone.

T-A8 (problem 5, one credited touch)
- Given a sale credited to A,
- Then `payments.last_touch_id` equals the click id of A's lead, and `read.creatorSummary(A)` and `read.adminCreators` count the same partner.

T-A9 (problem 6, no email back-fill)
- Given X signed up through A's click on visitor V1, and later B's click on V1 at t0 + 1 day,
- Then `clicks.email_hmac` is null on both clicks,
- And a sale by X at t0 + 2 days is credited to A (locked lead), never to B.

T-A10 (problem 7, credited_at)
- Given A's click at t0 - 80 days and X's sign-up at t0,
- Then `credited_at = t0`, `click_at = t0 - 80 days`, and a sale at t0 + 85 days is credited.

T-A11 (problem 8, CGNAT)
- Given two browsers with no cookies, the same IP and the same user agent, clicking A's link 1 minute apart,
- Then each gets a different vid, the second click is `counted=false` with `filter_reason='repeat'`,
- And a sign-up from the second browser links only to its own vid.

T-A12 (problem 9, attendance owner)
- Given X signed up for S1 through A's click (lead A locked) and later for S2 through B's link (B recorded as a contender),
- When the GHL attended hook fires after S2 started,
- Then the outcome attaches to the S2 sign-up and the lead creator stays A.

T-A13 (problem 10, duplicate rows)
- Given X registers on the app for S1, then the GHL hook arrives for S1, then GHL sync imports S1,
- Then there is one `attr_signups` row for (X, S1), and ledger has three `signup.received` or `signup.duplicate` entries.

T-A14 (problem 11, reference match)
- Given a Checkout Session created for X's lead with `client_reference_id`, paid with a different billing email,
- Then the action has `match_type='STRIPE_REF'` and creator A.

T-A15 (problem 12, template link filters)
- Given P is paused,
- When `/w/<template>/<P slug>` is hit,
- Then the click is `counted=false`, `filter_reason='creator_paused'`, and no `ca_vid` link to P is created.
- The same holds for bot user agents and self clicks.

T-A16 (problem 13, dispute before charge)
- Given `charge.dispute.created` for an unseen charge,
- Then `attr_stripe_objects` stores it unapplied.
- When `charge.succeeded` arrives, the action is created with the dispute already applied and reason `CONS_FRAUD`.

T-A17 (problem 13, refund decreases)
- Given a refund of 10000 then `charge.refund.updated` with status `failed`,
- Then `refunded_amount` returns to 0 and the action's `current_amount_cents` returns to intended, with two `attr_action_changes` rows.

T-A18 (problem 14, window constant)
- Given terms v2 published with `sale_window_days=60` effective t0,
- Then a lead credited at t0 - 1 day still allows a sale at +89 days, and a lead credited at t0 + 1 day rejects a sale at +61 days with reason `OUTSIDE_WINDOW`.
- A static test asserts no `'90 days'` literal in `backend/lib/payments.js` or `backend/engine/attribution/`.

T-A19 (problem 15, hand credit holds)
- Given the owner hand-credits a sale to A where the buyer email equals A's email,
- Then the action has hold `self_referral` and stays `PENDING` past `lock_at`.

T-A20 (problem 15, inactive creator)
- Given A is set inactive at t0,
- When X (locked to A) pays at t0 + 1 day,
- Then the action has hold `creator_inactive`.

---

## B. Identity and clicks (`tests/attribution-identity.test.js`)

- T-B1 (R-10): a cookie's `Max-Age` equals `click_window_days * 86400` of the terms live at issue.
- T-B2 (R-11): a legacy `ca_cid` with a matching `clicks.cookie_id` within the window is accepted, and ledger `identity.linked` has `data.quality='legacy_cookie'`. After the window it is ignored.
- T-B3 (R-12): the `cah` token verifies only with the handoff key; tampering with `k` fails; an expired `e` fails.
- T-B4 (R-12): a `cah` token for click 5 can only produce a `CLICK` candidate for click 5's creator.
- T-B5 (R-13): a repeat click with the same vid inside 60 minutes is `filter_reason='repeat'`. At 61 minutes it is counted.
- T-B6 (R-14): a creator app login on vid V creates an identity link with `creator_id` and `source='login'`, and a later sign-up on V through that creator's link is held `self_referral`.
- T-B7 (R-15): no column in any `attr_*` table holds a value equal to a raw test email (scan after the full suite).
- T-B8 (R-17): `/c`, `/c/<campaign>`, `/w/<template>/<slug>` and `/w/<slug>` all write a `click.recorded` ledger row through the same handler. Each filter reason is reachable from each route.
- T-B9 (R-18): `/w/<slug>` never redirects to a GHL host after phase F5.

## C. Credit rule (`tests/attribution-credit.test.js`)

- T-C1 (R-21): a click at exactly `t - 90 days` is a candidate; at `t - 90 days - 1 ms` it is not.
- T-C2 (R-21): two clicks with the same `ts` pick the higher `clicks.id`.
- T-C3 (R-21): a click by inactive creator I is not a candidate.
- T-C4 (R-22): with CLICK(A), CODE(B) and PAGE(B) all present, A wins and there are two contenders.
- T-C5 (R-23): a locked lead A, then a new click by B and a sign-up for another session, keeps A. Ledger has `lead.contender` B, reason `LEAD_LOCKED`.
- T-C6 (R-23): a provisional CODE lead A, then a click lead B, gives A `superseded` with `superseded_by` = B's lead, and B is `locked`.
- T-C7 (R-23): a provisional CODE lead A, then a CODE for B, keeps A.
- T-C8 (R-24): a lead credited at t0 is expired by a sign-up at `t0 + 90 days + 1 ms`, and the new rule run can credit B.
- T-C9 (R-26): the setting `code_wins` has no effect on any outcome (run T-C4 with it on and off).
- T-C10 (R-27): confirming a PAGE lead writes `lead.confirmed` with actor `owner` and a reason. Without a reason it is refused.
- T-C11 (R-28): with `self_referral='block'`, a self-referral produces no lead and ledger `lead.rejected` with reason `SELF_REFERRAL`.
- T-C12 (R-29): CODE or PAGE for paused P is not a candidate.
- T-C13 (R-30): `credited_at` equals the server receive time for app sign-ups and the source submission time for GHL sync.
- T-C14: concurrent sign-ups for X from two processes produce one live lead (unique index `attr_leads_one_live` plus the advisory lock). Run 20 parallel attempts.

## D. Sessions and attendance (`tests/attribution-sessions.test.js`)

- T-D1 (R-33): a sign-up through a Zoom session form gets `session_key='w:<id>'` and `session_rule='registered'`.
- T-D2 (R-33): a sign-up with no session at t0 gets the first `workshops` row with `starts_at >= t0`. A session starting exactly at t0 is chosen.
- T-D3 (R-33): with no future session, `session_key='none'`.
- T-D4 (R-33): parity. For a fixture of 200 sign-ups, the engine's per-session counts equal `console-pages.js:75-80` for every session, except the cases listed in DESIGN §22 item 11, which are reported as tagged diffs.
- T-D5 (R-34): rescheduling S1 to a later time does not change existing `session_key` values.
- T-D6 (R-34): cancelling S1 keeps the sign-ups on S1. The admin view shows them under a cancelled session.
- T-D7 (R-35): a Zoom report marking X attended writes `attendance.recorded` with key `att:w:<id>:<X>`. Importing the report twice writes nothing new.
- T-D8 (R-36): a GHL attended hook with no session started before it goes to `attr_unmatched` with reason `NO_SESSION`.

## E. Sales, actions, reversals (`tests/attribution-sales.test.js`)

- T-E1 (R-40): each match type is reached in order. With all keys present, `STRIPE_REF` is used. Remove it, then `CUSTOMER`, `VISITOR`, `EMAIL`, then the unattributed queue.
- T-E2 (R-41): with no live lead and a verified `ca_vid` whose click is inside the window, a CLICK lead is created at sale time.
- T-E3 (R-42): reference names lead A and email names lead B; A wins with hold `ref_email_conflict`.
- T-E4 (R-43): a non-seat product creates no action. A `needs_review` payment creates none until approved.
- T-E5 (R-44): two instalments 30 days apart each create an action. An instalment at sign-up + 91 days goes to unattributed with `OUTSIDE_WINDOW`.
- T-E6 (R-50): net 699700, rate 500 gives intended 34985. Net 1 gives 0. Net 10 gives 1 (half-up at 0.5).
- T-E7 (R-50): a creator rate change effective before the sale is used. One effective after is not.
- T-E8 (R-52): at `lock_at - 1 ms` the action is PENDING; the tick after `lock_at` makes it APPROVED with `locked_at` set, when there are no holds and the fee is known.
- T-E9 (R-52): `fee_pending=true` keeps it PENDING past `lock_at`. Fee confirmation then locks it on the next tick.
- T-E10 (R-52): owner approval of a held action before `lock_at` does not lock it early.
- T-E11 (R-54): a 50% refund before payout halves `current_amount_cents` (rounded half-up), reason `ITEM_RETURNED`. A 100% refund sets `REVERSED`.
- T-E12 (R-54): dispute opened, then won, restores the amount with reasons `CONS_FRAUD` then `DISPUTE_WON`.
- T-E13 (R-55): events applied out of order (refund `created` 200 arrives before 100) end in the state of event 200. Event 100 is recorded and not applied.
- T-E14 (R-57): a full refund after the action is cleared opens one adjustment with negative `current_amount_cents` equal to the cleared amount, mirrored to `commissions.status='clawback_owed'`. A partial refund reversal of that refund lowers it.
- T-E15 (R-57): the next payout nets the adjustment and sets its `cleared_at`. A second open adjustment for the same parent is impossible (unique index).
- T-E16 (R-58): void of a PENDING action sets REVERSED with a reason. Void of a cleared action creates an adjustment.
- T-E17 (R-59): the 21st change on one action raises one owner alert. The change still applies.
- T-E18: every row in `attr_action_changes` has a reason code from the closed list. Inserting another code fails the `CHECK`.

## F. Workshop funnel (`tests/workshop-funnel.test.js`)

- T-F1 (R-F01): approving a creator creates one `creator_pages` row and ledger `provision:<id>`. Approving again changes nothing.
- T-F2 (R-F02): a default link with an owner-set destination is not repointed.
- T-F3 (R-F04): after a slug change, the old `/j/<old>` and `/c/<old>` still resolve to the creator.
- T-F4 (R-F05): publishing template v2 changes the HTML of three different creator pages on the next request, with no write to `creator_pages`.
- T-F5 (R-F05): restoring v1 brings v1 back for all pages.
- T-F6 (R-F12): a session inside the cutoff, a full session and a cancelled session are not listed. The list is ordered and capped at 6.
- T-F7 (R-F12): with no sessions, the notify form shows, and a submit creates a sign-up with `session_key='none'`.
- T-F8 (R-F13): see section H for times.
- T-F9 (R-F14): a display name `<script>` renders escaped.
- T-F10 (R-F15): publishing a template containing `$6,997` is refused without an override reason.
- T-F11 (R-F21): an invalid email, an expired `ca_v`, and a `session_id` not on the list each re-render with an error and keep typed values.
- T-F12 (R-F22): SMS consent unticked means `sms_consent_at` stays null and no SMS is ever queued for the person.
- T-F13 (R-F23): a failure inside the engine call rolls back the contact and registrant inserts (engine mode).
- T-F14 (R-F24): Zoom returning 503 leaves the thank-you page at status 200, and a `zoom_register` job is queued.
- T-F15 (R-F25): a double submit within 1 s returns the same page, creates one registrant, and queues one confirmation.
- T-F16 (R-F26): the honeypot field filled returns the thank-you page and creates nothing.
- T-F17 (R-F30): Zoom down for 31 minutes gives a confirmation without a link at minute 30, then exactly one "your join link" message when Zoom recovers.
- T-F18 (R-F31): 6 failed attempts raise one owner alert.
- T-F19 (R-F33): cancelling a session ends waiting runs and sends one cancellation per registrant.
- T-F20 (R-F33): moving a session 2 hours later moves the hour-before reminder to the new time.

## G. Messaging (`tests/messaging.test.js`)

- T-G1 (R-F40): converting `workshop_reminders` rows produces journey offsets equal to `-minutes_before`.
- T-G2 (R-F41): a tick 16 minutes after "starting now" was due logs `skipped_stale` and sends nothing.
- T-G3 (R-F42): killing the process after the provider accepted a send and before the step effect committed, then restarting, sends once. The provider mock receives the same `dedupe_key` and is asked to dedupe on it.
- T-G4 (R-F43): a person with a marketing opt-out still gets the confirmation and reminders, and does not get the replay.
- T-G5 (R-F43): a hard-bounced address gets nothing on email, transactional included.
- T-G6 (R-F44): a marketing SMS due at 21:30 recipient local time is sent at 08:00 next day local.
- T-G7 (R-F44): a recipient in America/New_York is evaluated in their zone, including on the US daylight saving change day.
- T-G8 (R-F47): every marketing email has an unsubscribe link and a postal address. The first marketing SMS to a number has the STOP line.
- T-G9 (R-F48): a click on `/m/<token>` writes `msg.clicked` and leaves `ca_vid` unchanged.
- T-G10 (R-F50): a `retryable` error is retried with the existing backoff. `invalid_address` is not retried and adds a suppression.
- T-G11 (R-F53): inbound `STOP` sets `sms_opted_out_at`, writes `consent.withdrawn`, and the next queued SMS for that number is suppressed. `START` reverses it. `HELP` replies once. Other text emits `message.replied`.
- T-G12 (R-F53): an inbound webhook with a bad signature is rejected with 401 and changes nothing. A replayed provider event id changes nothing.
- T-G13 (R-F54): an opt-out processed 1 ms before the drain claims a message stops that message.
- T-G14 (R-F55): 3 consecutive `provider_down` errors raise one owner alert. A transactional message keeps retrying until `stale_after` and then fails with a ledger row.
- T-G15 (ADR-0014): a test intercepts all outbound HTTP during the whole suite and fails on any request to `*.leadconnectorhq.com`, `*.gohighlevel.com`, `*.msgsndr.com` or a URL taken from a `GHL_*_HOOK` variable, except `GET` requests from `ghl-sync.js`.

## H. Clocks and timezones (`tests/attribution-time.test.js`)

- T-H1: Brisbane day boundaries. A sign-up at 2027-01-05T13:59:59.999Z counts on Brisbane 5 Jan. One at 14:00:00.000Z counts on 6 Jan (`metrics.startOfDay`).
- T-H2: Brisbane has no daylight saving. A session stored with `timezone='Australia/Brisbane'` renders 19:00 AEST all year.
- T-H3: a session stored with `timezone='Australia/Sydney'` at 19:00 on 4 Apr 2027 (the day daylight saving ends) renders the correct Brisbane time on the page, and `until_workshop -60` fires at 1 hour before the true instant.
- T-H4: the sale window is measured in exact milliseconds (90 * 86400000), not calendar days. A sale at `credited_at + 90 days` is in; `+ 1 ms` is out.
- T-H5: `lock_at = event_at + 14 * 86400000` exactly, regardless of time zone.
- T-H6: terms with `effective_from` at Brisbane midnight apply to an event at that instant, and not to one 1 ms before.
- T-H7: the server clock is the only clock. A client-supplied time field on any form is ignored for `credited_at`.
- T-H8: the visitor-zone line on the page uses the browser zone, and with scripting off only the Brisbane line shows (rendered HTML check).
- T-H9: Stripe `event.created` (seconds) and our `occurred_at` (ms) compare correctly for out-of-order detection.

## I. Idempotency and replays (`tests/attribution-idempotency.test.js`)

For each key in DESIGN R-62:
- T-I1: replay the same input twice. The second call returns the first result, writes no ledger row, and changes no projection.
- T-I2: replay with the same key and a different payload. It writes `attr_ingest_log` `key_reuse` and raises an owner alert. Nothing else changes.
- T-I3: Stripe sends the same `event.id` 3 times concurrently. One payment, one action, one ledger row.
- T-I4: Zoom report import runs twice for one workshop. No duplicate attendance rows.
- T-I5: the lock job runs on two processes at once. Each action is locked once (`lock:<action_id>`).
- T-I6: the backfill run is stopped halfway and restarted. Final state equals a single uninterrupted run (compare projection digests).
- T-I7: the rebuild script replays the ledger into empty projections and produces rows equal to the live projections.

## J. Ledger integrity (`tests/attribution-ledger.test.js`)

- T-J1 (R-64): `UPDATE` and `DELETE` on `attr_ledger`, `attr_action_changes` and `attr_terms` raise errors.
- T-J2 (R-64): `data` over 4 KB is rejected. A key named `email` in `data` is rejected by `checkData`.
- T-J3 (R-66): a checkpoint recomputes equal. Changing one row through a superuser session (trigger disabled in the test) makes the recompute differ and raises a P1 alert.
- T-J4 (R-72): an action pins the terms version live at `event_at`. Publishing v2 afterwards does not change it.
- T-J5 (R-73): publishing terms without the owner role, or with `effective_from` before `now() + notice_days`, is refused.

## K. Privacy (`tests/attribution-privacy.test.js`)

- T-K1 (R-85): forgetting X nulls `attr_identity_links.contact_id` and `consent_records.contact_id`, sets `attr_signups.forgotten_at`, writes `forget.applied`, and leaves actions and amounts unchanged.
- T-K2 (R-86): an unconverted click older than the click window has `ip_hmac` and `ua` nulled by the retention job. A click that became a lead keeps them.
- T-K3 (R-92): every creator-scope read function's JSON has no key matching `/amount|cents|net|gross|rate|fee|price|email|name|phone/`.
- T-K4 (R-90): the lint test fails when a new file selects from `commissions` or `attr_` outside the allowlist.
- T-K6 (R-93): a partner who attended S2 after signing up for S1 is counted under S2 in per-session partner counts.
- T-K7 (R-94): a self-referral sign-up appears in the admin view with its flag and in no creator count.
- T-K5: the creator portal, hub creator views and mobile API responses contain no money fields (HTTP-level test on each route).

## L. Fraud (`tests/attribution-fraud.test.js`)

- T-L1 (R-80): a rule in `observe` writes a ledger flag and no hold.
- T-L2 (R-80): the same rule in `hold` adds the hold reason.
- T-L3 (R-81): with thresholds null, `observe` rules record the raw value (for example seconds from click to sign-up) and never fire.
- T-L4 (R-82): one `click_id` credited to two people adds `multi_signup_same_click` in the ledger whatever the rule's mode.

## M. Shadow mode and cutover (`tests/attribution-shadow.test.js`)

- T-M1: in `legacy` mode the engine writes nothing.
- T-M2: in `shadow` mode, a thrown error inside the engine leaves the legacy write committed and logs `attr.shadow.error`.
- T-M3: in `shadow` mode, a fixture covering every row in section A produces diffs tagged with the right `known_problem`, and no untagged diff.
- T-M4: parity. A fixture of ordinary cases (one creator, click, sign-up, sale inside window, no refunds) produces zero diffs on registration creator, payment creator, amount, status and `payable_at` versus `lock_at`.
- T-M5: backfill imports historic commissions as `LEGACY` actions with identical amounts and states. A recomputation that differs creates a diff and changes no amount.
- T-M6: switching to `engine` makes `compat.js` write `commissions` rows that `payouts.js` reads unchanged (run the existing payout tests against engine-written rows).
- T-M7: switching from `engine` back to `shadow` resumes legacy writes for the next event, and engine-written commissions remain valid.
- T-M8: the diff writer is idempotent. Running the same event twice updates `last_seen_at` only.

## N. Reconciliation (`tests/attribution-reconcile.test.js`)

One test per check in DESIGN §19:
- break the invariant in a fixture;
- run `reconcile.js`;
- assert the failure is recorded in `attr_reconcile_runs` with the right severity;
- repair it, and assert the next run is clean.

---

## Coverage map

| Rule range | Section |
|---|---|
| R-10 to R-18 | A, B |
| R-20 to R-31 | A, C, H |
| R-32 to R-36 | A, D |
| R-40 to R-59 | A, E |
| R-60 to R-66 | A, I, J |
| R-70 to R-73 | A, J |
| R-80 to R-82 | L (R-83 is out of scope for v1) |
| R-84 to R-87 | K |
| R-90 to R-94 | A, K |
| R-F01 to R-F34 | F |
| R-F40 to R-F55 | G |
| DESIGN §21 | M |
| DESIGN §19 | N |
