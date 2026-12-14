# Attribution engine build notes (phases B, C, D)

Where the design was open or ambiguous, this build took the smallest correct option. Each choice is listed here with the reason.

## What was built

- Migrations 045, 046, 047, 048, 049, 051, 052. 050 is unused, as the design says.
- `backend/engine/attribution/`: one file per stage, the read API, `README.md` with the pipeline and the runbook.
- Shadow hooks at every legacy call site that writes credit or money. In `legacy` mode each hook opens a savepoint, reads the mode and releases. No legacy row changes.
- Backfill, reconcile (scheduled from the engine tick), and the console page at `/admin/attribution/parity`.
- `tests/attribution.test.js`.

## Choices and deviations

1. Owner decisions. The recommended option is built for each: C1 lock at signup (`attr_terms.credit_policy`), C3 provisional held code leads, C5 hold inactive creators, C7 fraud rules observe or hold with no thresholds, D1 `creator_credit_states` off, D2 per-session counts only. `last_click_at_sale` is a valid terms value, but no code path reads it in shadow.

2. `/admin/attribution` already serves the engine contact timeline. The parity page is at `/admin/attribution/parity`, which the team permission table already maps to the Links area. A link to it sits beside "Attribution" in the classic Links nav.

3. `platform_settings` gains four keys: `attribution_mode` (with its own CHECK on the value), `attribution_t0`, `attribution_backfill_done` and `creator_credit_states`. The design names only the first. The other three hold T0, completion and the R-95 switch.

4. `attr_actions.commission_id` is `ON DELETE SET NULL`. Legacy deletes an open clawback when a dispute is won (`payments.js`, `syncCommission`). A plain foreign key would make the mirror block that delete and change legacy behaviour.

5. Forget. The schema allows `attr_identity_links.contact_id` to be nulled by forget. The forget hook deletes the person's links instead, and clears `attr_signups.vid`. A link with no person carries nothing useful, and deleting it leaves less behind. The ledger row `forget.applied` records how many links went.

6. Ledger `data` PII check. `ledger.checkData` uses the platform rule (no PII keys, integer cents) and also refuses any string value that looks like an email address.

6a. `attr_ledger` and `attr_action_changes` refuse UPDATE and DELETE by trigger, as the design says, but have no TRUNCATE trigger. They reference `clicks` and `payments`, so an existing test's `TRUNCATE ... CASCADE` of those tables reaches them. `attr_terms` keeps its TRUNCATE trigger. TRUNCATE needs the table owner in any case.

7. Shadow hook placement. One hook per call site, at the end of the legacy write and inside its transaction:
   - `store.register` (covers `/api/register`, the Zoom session form via `engine-routes.register`, funnels, `/p`, the GHL hook and GHL sync);
   - `store.attribute`;
   - `store.attend`;
   - `payments.syncCommission` (covers the Stripe webhook, disputes, payment approval and fee reconciliation);
   - `payments.reviewCommission`;
   - `unattributed.credit`;
   - `payouts.markPaid`, `payAll` and `settleClawbacks`;
   - `workshops.importReport`;
   - `platform.forgetContact`.

   Where legacy passes a bare pool (`reviewCommission` from the console), the hook runs in its own transaction after the legacy commit. The GHL hook now passes `{ source: 'ghl_hook' }` to `store.register`, which legacy ignores.

8. Shadow sign-up key. Legacy has no form nonce, so the shadow key is `shadow:signup:reg:<registration id>`. The engine runs only when legacy inserted a new registration. A legacy repeat that returned the existing row changes nothing, so there is nothing to compare.

9. Engine inputs in shadow:
   - the visitor is the legacy `ca_cid` cookie (quality `legacy_cookie`, or `form` when it came from the form, which is a candidate but never links an identity);
   - a GHL post or sync passes no visitor at all, so the engine sees only the page's creator (R-60);
   - the typed code is `referral_code` and the page is `creator_code`;
   - a person with no contact row (no `HMAC_KEY`) is skipped.

10. Would-be action review. The engine's would-be action takes the owner's own review decision on the legacy commission (approved or voided) as a fact. Without it, every owner-reviewed sale would show as a state diff.

11. Backfill order. The design lists replay table by table. This build replays one merged stream in time order (registrations, Zoom outcomes, GHL attendance, payments). A sale is then matched against the lead that was live at the time. Table by table would match every historic sale against leads created after it.

12. Backfill commissions are imported at their state when backfill runs. The import uses the legacy amount and status, with `payment_credits` and payouts already reflected, and reason `LEGACY_IMPORT`. Change history before T0 is not reconstructed. Clicks need no replay rows: the credit rule reads `clicks` directly, and visitor links come from each registration's cookie.

13. Backfill and T0. The first backfill run fixes T0 and sets `attribution_mode='shadow'` in the same transaction, as section 21 says (shadow is on at T0). Diffs written between T0 and completion for a person whose history is not yet replayed carry `engine.pending_backfill`. Completion re-diffs them. The parity page counts them apart from unexplained diffs.

14. Backfill uses current creator status and workshops for historic decisions (for example, a creator inactive today is not a candidate for an old sign-up). There is no history of creator status to replay against. Any diff this causes shows as unexplained for the owner to accept.

15. Known-problem tagging. These signatures are the build's reading of section 21. Anything else stays unexplained.
    - Registration, `creator`:
      - 2: the sign-up came through the GHL hook or sync;
      - 1: legacy credited a code where the engine found a click;
      - 4: legacy found no click but the engine found one on the legacy cookie (legacy also requires `ca_ref` to name the click's creator);
      - 15: legacy credited a creator who is now paused or inactive and the engine credited no one.
    - Registration, `duplicate`: 10.
    - Registration, `attendance`: 9.
    - Payment, `creator`:
      - 6: legacy's creator has a click carrying the buyer's email, back-filled from another creator's registration, or any counted click with that email;
      - 7: a registration whose `attributed_at` is the click time puts the sale inside one window and outside the other;
      - 15: a hand credit, or an inactive creator.
    - Payment, `amount`, `state` or `lock_at`: 1 (engine holds an unverified code), 3 (page only), 15 (hand credit, inactive creator, or no `payable_at` on the legacy row).
    - `session_count` and `creator_metric`: 5.

    A paused creator is a section 22 change (R-29), not one of the 15 problems. It is tagged 15 because that problem covers creators who should not earn.

16. Reconcile check 1 also accepts an open payment diff as the explanation. In shadow, a seat sale the engine matched and legacy did not has no action by design. The diff is what explains it.

17. Reconcile check 8 (Stripe cross-check) needs a read-only Stripe list call. It is recorded as skipped unless a client is passed to `reconcile.run`. That keeps a Stripe dependency out of the nightly job in shadow.

18. Reconcile `session_count` compares Zoom sessions only: `workshop_registrants` registered or pending, against engine sign-ups for `w:<id>`. Date-window sessions on the console are recounted from `registrations` on every load and have no stable id to diff against. `creator_metric` compares `groupedMetrics` with `adminCreators` over the last 30 Brisbane days.

19. Reconcile also runs the screen diffs and writes ledger checkpoints for every Brisbane day before today. It recomputes the latest checkpoint nightly and all checkpoints on Brisbane Sundays.

20. The parity page shows no money. It lists counts by known problem, unexplained diffs with their latest refs, the last reconcile run's nine checks, and a short state line. There are no tiles. Layout uses one new grid class, `.v-ap`, in `console.css`.

## Deferred (later phases, as the design orders them)

- `click.js` and the signed `ca_vid` cookie (phase A). `ids.js` is built and unit-callable, but no route uses it.
- `stripe.js` re-fetch (R-55, R-56), `lock.js` (R-52), `clawback.js` (R-57) and the owner void (R-58). These decide money, so they belong to phase F. In shadow, actions only mirror legacy.
- R-53a payout block on a red reconcile. It changes payout behaviour, so it belongs to phase F.
- The R-90 lint test. Built in phase E, see below.
- An owner "accept this diff" action on the parity page. Diffs are resolved automatically when they converge. An owner acceptance needs a POST route and a reason, which section 21 leaves to the owner's process.
- STRIPE_REF and CUSTOMER matching (phase G). `sale.js` records them as tried, and they match nothing.

## Demo shadow run, 14 Dec 2026

Migrations 045 to 052 applied at boot on `creator-army-demo`. The backfill imported 146 sign-ups, 144 live leads, 85 attendances and 8 payments in one batch, then set `attribution_mode` to `shadow`. The ledger holds 545 rows. One reconcile run passed checks 1 to 7. Check 8 was skipped because no Stripe client was passed. Check 9 failed on 4 unexplained diffs.

Open diffs: 2 tagged problem 5 (creator screen counts for sign-ups and attended), 2 tagged problem 15 (registrations credited to a creator who should not earn), and 4 with no tag.

The 4 untagged diffs are payment `state` on payments 1 to 4. Legacy says APPROVED and the engine says PENDING with the hold `same_ip_as_creator`. The cause is the demo seed. It wrote all 146 registrations straight into the table from one IP hash, which also equals every creator's agreement IP, and left `flags` empty. A real `store.register` runs the same query (`store.js:79-80`) and would have flagged them. The engine runs that rule again during backfill and holds the sale, as R-81 says. On real data this diff appears only where the legacy flag was missed. None of the 15 problems covers it, so it stays untagged and the parity page shows it as unexplained. The owner should look at it there.

## Phase E: read cutover, 14 Dec 2026

Every screen that shows attribution numbers can read from `read.js`. Each has its own flag, `read_api_<screen>` in `platform_settings` (migration 053, values `on` or `off`, missing means off). `backend/engine/attribution/screens.js` reads the flags and gives a screen either `groupedMetrics` or the same shape built from `read.js`. The owner switches each screen on the parity page. Every switch writes an `admin_audit` row (`attribution/read-api`).

| Flag | Screen | On the read API |
|---|---|---|
| `home` | Console Home, classic Home | Funnel, top creators, daily series, sign-up feed |
| `creators` | Creators list and profile, classic too | All-time counts, profile report and series, earned total |
| `workshops` | Workshops | Session counts, guest list, by-creator split |
| `links` | Links | Clicks and sign-ups per link. The sparkline, devices and sources stay raw click facts |
| `sales` | Sales, Payouts "on hold" | Creator, commission and state from the sale action, hold until `lock_at` |
| `kit` | Content kit stats | Clicks and sign-ups per piece |
| `tasks` | Tasks badge | "Sale has no creator" from seat sales with no live action |
| `portal_home` | Creator home | Week counts. No sale celebration (it names an amount) |
| `portal_results` | Creator Results and Links | Counts only. No commission column, no person-level events |
| `portal_leaderboard` | Creator leaderboard | Counts |
| `mobile` | Mobile API | Home month, results (no amounts), leaderboard, links, creative and team stats |
| `partner` | Partner API stats | Counts, and money for apps with `commissions:read` |

What stays legacy on purpose: money owed and the pay list on Payouts, the creator Earnings page, the portal money badge and bell amounts, and mobile `home.earnings`. They are payout features and move in phase H (section 22 item 12).

`tests/attribution-read-only.test.js` is the R-90 lint. Files that still select from `commissions`, `counted_*` or `attr_` are listed with a count and the flag or phase that retires them, so the count can only go down. `tests/attribution-read-cutover.test.js` covers flag off and on per screen, the owner switch and its audit row, and counts only on creator routes over HTTP.

### Demo, every flag on

All 12 flags are on on `creator-army-demo`. Every console page, classic page, creator portal page and mobile route returned 200. Side by side before the switch:

| Screen | Figure | Legacy | Read API |
|---|---|---|---|
| Home, last 30 days | Sign-ups / Attended | 146 / 52 | 144 / 50 |
| Creators, all time | Sign-ups | 146 | 144 |
| Links, last 30 days | Sign-ups | 146 | 144 |
| Creator results, leaderboard, mobile, 30 days | Sign-ups | 146 | 144 |
| Partner API, all time | Sign-ups / Attended | 146 / 52 | 144 / 50 |

Every other figure agreed: clicks 1,969 (1,972 all time), 8 new partners, $2,750 commission, 8 credited sales with 4 on hold and 2 payable, 61 sign-ups for the next session, 11 tasks, creator home week 585 clicks, 43 sign-ups, 2 partners.

The 2 sign-ups and 2 attended are the two registrations tagged problem 15 on the parity page: credited to a creator who should not earn, so the engine does not count them. They are older than 7 days, which is why the creator home week agrees.

On the read API a creator's per-link Partners column shows 0. In shadow the sale actions are LEGACY mirrors with no `lead_id`, so a sale cannot be traced to a link. Engine-decided actions carry the lead, so this clears in phase G.
