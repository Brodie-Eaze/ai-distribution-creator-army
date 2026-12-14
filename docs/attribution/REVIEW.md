# Attribution engine and workshop funnel: review

Date: 14 Dec 2026. Branch: `wire-engines`. Reviewer role: judge between the two designs, then adversarial reviewer of the merged one.
Inputs: `DESIGN.md`, `WORKSHOP-FUNNEL.md`, `TEST-PLAN.md`, `adr/` (revision 1), `alt/PROPOSAL.md`, `research/`. Claims about current code were checked against the repo on this branch; file references are `path:line`.
Load assumed: one Node instance on one Postgres, a small team, workshop launches as the burst case. No traffic figures exist in the repo (DESIGN §20 asks DevOps to measure them), so nothing below depends on a volume number.

All changes below are now in the documents. Revision 2 of each document says so in its header.

---

## 1. Judge: decision by decision

"Design" is revision 1 of `DESIGN.md` and `WORKSHOP-FUNNEL.md`. "Alt" is `alt/PROPOSAL.md`.

| # | Decision | Design | Alt | Outcome | Reason |
|---|---|---|---|---|---|
| J1 | Credit rule | Latest counted click before sign-up wins and locks for the sale window; codes and page context give provisional held leads | First qualifying registration wins and freezes a claim; `claim_policy` switch on the terms version | Graft. Design's rule, plus the alt's policy switch as `attr_terms.credit_policy` (`lock_at_signup` default, `last_click_at_sale`) | The two rules agree on locking at sign-up. Lock versus last touch is the owner's business call, so it is configurable and pinned per lead (R-23a, OWNER-DECISIONS C1) |
| J2 | Typed codes and page context | Provisional, held for review, never beat a click | Not credited at all; no claim means house | Design, with the alt's option listed for the owner | Held leads keep word-of-mouth sign-ups reviewable at low risk (C3) |
| J3 | Identity in URLs | No ids in URLs; signed `cah` token with the visitor id only on cross-host hops | Signed click token `?k=` on every landing URL, posted back by the form | Graft. Alt's always-on `k`, but it carries a click id only, never a visitor id, and a second person using it gets only a `PAGE` candidate | In-app browsers lose the cookie on "Open in browser"; a visitor id in a URL would join strangers' browsers (R-12, ADR-0016) |
| J4 | Cookie stuffing | Bot and prefetch filters | Count top-level navigation only (`Sec-Fetch-Dest: document`) | Graft. Alt's header check added to the prefetch filter | One line, closes `<img>` and `<iframe>` stuffing in browsers that send it (R-17) |
| J5 | Page provisioning | One master funnel, `creator_pages` row per creator, render-time binding | One template per workshop type, render-time binding, smoke check, waitlist alert | Graft. Design's mechanism, alt's per-type pages, smoke check and empty-schedule alert | The repo already has `workshop_types` with their own funnels (`016-custom-values.sql:9`, `017-link-templates.sql:34`) (R-F02, R-F06, R-F12) |
| J6 | Template rollout | Publish, preview, restore | Canary on an internal slug, then a percentage, then all | Design plus a preview on one real creator page before publish | The percentage canary needs machinery nobody asked for; A/B variants already exist if wanted (ADR-0011) |
| J7 | Dates on the page | From `workshops.starts_at`, Brisbane line plus visitor line | From the live schedule, visitor zone with the session zone shown | Design, with the primary line in the session's own zone | Both read the schedule; revision 1's text mixed "Brisbane" with "the session's own timezone" (R-F13). Zoom-side time edits already raise an owner alert (`zoom.js` webhook `updated`) |
| J8 | Reminders anchored to start | `until_workshop` waits in `workflows.js` | New `journey_plan` rows with absolute due times, recomputed on reschedule | Design's engine, with the reschedule defect fixed and the alt's "new time" message added | One scheduler per person. The alt is right that the current wait does not follow an earlier reschedule (finding 2) |
| J9 | Workflow engine | Keep `workflows.js` | Keep it for ad hoc automations, add a planner for journeys | Design | Two schedulers sending to one guest is the failure to avoid; the alt's "next hour" view is a query over parked runs (ADR-0012) |
| J10 | Email streams | Transactional and marketing on separate streams or subdomains; provider is the owner's | Postmark with two streams; SES rejected | Design (owner picks provider), both agree on the split | Provider choice is a contract and cost decision (M1) |
| J11 | Message classes | Confirmation and reminders transactional; replays and follow-ups marketing | Replay and no-show follow-ups "owner to classify" | Graft. Design's defaults, the contested ones flagged for counsel | Classification is legal exposure, not engineering (M3) |
| J12 | GHL read only | Remove relays; suite-wide outbound test | Read-scoped token, GET-only client, outbound allowlist | Graft. Design plus a read-scoped token | `ghl-sync.js:23-34` is already GET-only with a path allowlist, so the runtime allowlist adds nothing (ADR-0014) |
| J13 | Alerts policy | Money mismatches page now | Only guest harm in the next hours pages; money to the morning digest | Alt, plus a payout block while any money check is red | Nothing pays automatically, so a money alarm at 3am costs sleep and saves nothing (ADR-0017) |
| J14 | Creator-facing price leak | Counts only; credits by state shown to creators | Flags that "partners joined" next to earnings lets a creator divide | Alt's concern adopted: credits by state off by default; attended and partners per session only | Counts can leak what amounts hide (R-95, D1) |
| J15 | Money ledger | Actions with intended and current amounts plus a change table | Actions as a sum of entries with a `payable` state and statements | Design | Same audit, one fewer state; `payouts.js` already records payouts |
| J16 | Stripe matching | Reference, customer, visitor, email | Reference, email, phone | Design minus `VISITOR`; phone left out | Nothing can set `metadata.ca_vid`; phone adds a key no data says we need |
| J17 | Rollout | Whole-system mode `legacy`, `shadow`, `engine` | Per workshop type `ghl`, `shadow`, `live` | Design for money, per-workshop flags for the funnel | Credit involves two creators at once, so money cannot be split by type (ADR-0009) |
| J18 | Right to be forgotten | Null links and erase HMAC and profile | Crypto shredding with per-row keys | Design | The repo already erases encrypted profiles; per-row keys are a new key-management system |
| J19 | Ad platform conversions | Board-pitch list | Later phase, consent gated | Both out of the build | Neither is needed to pay creators correctly |

---

## 2. Findings from the stress test

Method: the `ponytail-review` order (correct, safe, holds under load, tested, fast, lean), applied to the merged design, then a second pass as a hostile reviewer. Every finding has a concrete failure case. All must-fix and should-fix items are applied.

### Must fix

1. **Money cutover starts with no leads** (DESIGN §15, §21 in revision 1)
   - Problem: projections were split by mode (`unique (contact_id, mode)`), and shadow (phase C) ran before backfill (phase D).
   - Failure case: a person signs up through creator A in October. Shadow starts in January with no history, so their January re-registration through B creates a fresh shadow lead for B and a false diff. At the flip to `engine`, the live engine reads `mode='live'` rows, finds none, and every sale from a known person goes to the unattributed queue.
   - Fix: backfill first up to `T0`, then shadow; projections carry no mode (the ledger keeps `mode` as provenance); actions mirror legacy as `LEGACY` until the flip; legacy pending actions keep their amount and `payable_at` after it.
   - Where: DESIGN R-65, §15 (048, 049), §21; ADR-0009 amendment; T-M9 to T-M11.

2. **Moving a session earlier sends reminders after it starts** (WORKSHOP-FUNNEL R-F33)
   - Problem: revision 1 said waits re-read `starts_at` every tick. A parked `until_workshop` wait re-reads only when it wakes at its old time (`workflows.js:783-797`).
   - Failure case: a Thursday session moves to Tuesday. Runs parked for Wednesday's day-before reminder wake on Wednesday, find the time passed, and "carry on" (`workflows.js:794`), so guests get "see you tomorrow" a day after the session.
   - Fix: on `workshop.rescheduled` (already emitted per registrant, `workshops.js:118`), set `resume_at=now()` for runs waiting on that workshop; past steps skip as stale; one "new time" message per registrant.
   - Where: R-F33, journey table skip rules; ADR-0012 amendment; T-F21, T-F22.

3. **A transactional reminder can be held past the session** (WORKSHOP-FUNNEL R-F43)
   - Problem: the workflow `send_window` and `daily_cap` (`workflows.js:806-811`) and the marketing consent check (`workflows.js:574-575`) apply to every send step.
   - Failure case: an owner sets a 9am to 5pm send window on the journey. The 7pm "starting now" SMS is parked until 9am tomorrow. Or a guest who got a confirmation and a day-before message hits a daily cap of 2 and misses the hour-before reminder.
   - Fix: window and cap apply to marketing steps only; transactional email needs a valid unsuppressed address, transactional SMS still needs SMS consent.
   - Where: R-F43; T-G16.

4. **Re-importing attendance raises a false alarm and does not apply** (DESIGN R-35, R-62)
   - Problem: the key `att:w:<workshop>:<contact>` was single per person, and a same-key different-payload write is `key_reuse` (R-63).
   - Failure case: the owner lowers `attended_min_minutes` and re-imports (a manual re-import exists, `workshops.js:420`). A guest flips from no-show to attended; the engine refuses it as key reuse and alerts the owner.
   - Fix: key includes outcome and import run; the sign-up keeps the latest outcome; counts read the projection.
   - Where: R-35, R-62; T-D7, T-D9.

5. **A won dispute after a clawback cannot be paid back** (DESIGN R-57, schema 049)
   - Problem: `CHECK (current_amount_cents <= 0)` on adjustments.
   - Failure case: a sale is paid out, the buyer disputes, the clawback is netted in the next payout, then the bank rules for the merchant. The creator is owed the money back and the schema has no way to record it. Same for a refund that fails after its clawback settled.
   - Fix: adjustments may be either sign; nightly check that cleared plus open per sale stays between 0 and intended.
   - Where: R-57, §15 049, §19 check 2; ADR-0008 amendment; T-E20.

6. **A sale can attach to a lead that is being superseded** (DESIGN §8, §18)
   - Problem: the sale path held only the charge lock while reading the person's live lead; sign-up holds the person lock.
   - Failure case: a person types B's code (provisional lead), clicks A's link and re-registers in the same second their card payment lands. The sale reads B's lead while the sign-up replaces it with A's; the action is credited to B on a superseded lead.
   - Fix: the sale takes the person lock after the charge lock, always in that order; sign-up never takes a charge lock, so no deadlock. The lock job uses `FOR UPDATE SKIP LOCKED`; the payout locks the actions it clears.
   - Where: R-41a, R-52, R-53; T-E17, T-E19.

7. **Refund events in the same second can leave the old amount** (DESIGN R-55, R-56)
   - Problem: ordering by `event.created`, which Stripe gives in whole seconds.
   - Failure case: a refund is created and then cancelled within one second. The two events tie, the older one is applied last, and the commission stays reduced for a refund that never happened.
   - Fix: every money event re-fetches the charge with refunds and disputes (a read-only GET) under the charge lock and applies Stripe's current totals. Orphan disputes vanish because the fetch inserts the payment. `attr_stripe_objects` is deleted. A failed fetch returns 500 so Stripe retries.
   - Where: R-55, R-56, §15 050 removed, §18; ADR-0008 amendment; T-A16, T-A17, T-E13.

8. **Lead squatting: lock at sign-up rewards registering other people early** (DESIGN R-23)
   - Problem: once a click lead locks, nobody else can earn on that person for the sale window.
   - Failure case: a creator pastes a list of real people's emails into their own page from one browser. Each becomes a locked lead. When those people later come through another creator's workshop and buy, the squatter is paid.
   - Fix: a browser already linked to another person's live lead produces only a provisional lead (`shared_visitor`), which a real click supersedes; one click or visitor crediting many people is always flagged. Whether to lock only after email confirmation is left to the owner (C2).
   - Where: R-23b, R-82; ADR-0001 amendment; T-C16, T-C17.

9. **In-app browsers lose the click** (DESIGN R-12)
   - Problem: credit relied on a cookie; the cross-host token carried the visitor id.
   - Failure case: a person taps a creator's link in Instagram, taps "Open in browser", and registers in Safari. Safari has no cookie, so the sign-up becomes a `PAGE` lead for review or credits nobody.
   - Fix: a signed click ref `k` on every landing URL, with no visitor id, valid for the 12 h page-token life, reused only as a `PAGE` candidate by a second person.
   - Where: R-12, R-20, R-21, §3; new ADR-0016; ADR-0002 amendment; T-A6, T-B3, T-B4, T-B10, T-B12.

10. **A broken registration form pages nobody** (WORKSHOP-FUNNEL §11)
    - Problem: in engine mode an engine error rolls back the whole registration (R-F23), and no alert watched the form.
    - Failure case: during a launch a bad terms row makes every sign-up throw. Guests see an error page for hours; the first anyone hears is a creator's message in the morning.
    - Fix: page on any register 5xx or engine rollback, plus a synthetic probe; the runbook action is switching to `shadow`, which takes the engine out of the request path.
    - Where: WORKSHOP-FUNNEL §11; DESIGN §19; ADR-0017; T-O1, T-O4.

11. **Funnel phase F1 depended on attribution phase B** (WORKSHOP-FUNNEL §10, DESIGN 051)
    - Problem: F1 shipped `rate_limits`, defined in migration 051, while claiming funnel phases do not wait for attribution phases.
    - Failure case: F1 deploys first and the limiter has no table.
    - Fix: `rate_limits` deleted from v1. The app runs one instance and the in-process limiter (`input.js:32`) stays; the shared limiter arrives with a second instance.
    - Where: DESIGN §15 051, §20 limit 1; R-F26; F1 row.

12. **Invented quiet hours overrode the owner's settings** (WORKSHOP-FUNNEL R-F44)
    - Problem: revision 1 hard-coded 08:00 to 20:00, while the owner already sets `quiet_start_hour` and `quiet_end_hour` (`platform.js:47-48`).
    - Failure case: the owner sets 9 to 7 for AU; the engine sends at 8.
    - Fix: use the owner's settings in the recipient's zone; the form refuses hours outside the US 8am to 9pm window.
    - Where: R-F44; T-G6, T-G17.

### Should fix

13. **A typo fix on resubmit raised an owner alert** (DESIGN R-63)
    - Problem: the replay check hashed the whole payload.
    - Failure case: a guest submits, notices a misspelt first name, submits again from the same page. Same key, different body, `key_reuse` alert.
    - Fix: the hash covers decision inputs only (person, session, click ref, visitor, code, page creator).
    - Where: R-62 table; T-I8.

14. **Money problems paged at 3am** (DESIGN §19)
    - Problem: reconcile failures were "page now" although nothing pays automatically.
    - Failure case: a fee confirmation arrives late, check 2 fails at 3am, someone is woken for a number nobody will pay until Friday.
    - Fix: money to business hours; payout refused while any money check is red.
    - Where: §19, R-53a; ADR-0017; T-E21, T-O2.

15. **The ledger copied facts that already have homes** (DESIGN §11, WORKSHOP-FUNNEL §8)
    - Problem: clicks, visitor issue, page views, message statuses, consent changes and provisioning were written to `attr_ledger` as well as to `clicks`, `funnel_views`, `messages`, `consent_records` and `admin_audit`.
    - Failure case: a viral post doubles the write cost of every click and fills the money ledger with page views, so the checkpoint job slows on traffic that never affects credit.
    - Fix: ledger holds credit and money facts only; `attr_visitors` deleted.
    - Where: §11, §15 047, §16, §20; WORKSHOP-FUNNEL §8; ADR-0018; T-B8.

16. **`VISITOR` match could never run** (DESIGN R-40, R-41)
    - Problem: matched on `metadata.ca_vid`, which nothing sets.
    - Failure case: none can occur, which is the point: dead code with tests and an index to maintain.
    - Fix: deleted, with the sale-time click lead it fed. The only sale-time click lookup is the optional `last_click_at_sale` policy.
    - Where: R-40, R-41, §15 049; ADR-0007 amendment; T-E1, T-E2.

17. **Message links collided with the app's universal link prefix** (WORKSHOP-FUNNEL R-F48)
    - Problem: `/m/<token>` shares `/m/` with `/m/auth`, the path in the iOS app site association (`engine-routes.js:289-292`).
    - Failure case: a later change that widens the association to `/m/*` makes every tracked email link open the creator app instead of the page.
    - Fix: `/mt/<token>`.
    - Where: R-F48; T-G9.

18. **Workshop types were ignored** (WORKSHOP-FUNNEL R-F02, R-F10, R-F12)
    - Problem: one master funnel and a creator-unique page row, while the repo models types with their own funnels, link templates and a per-type session index.
    - Failure case: the owner adds a second workshop type; every creator still has one page, and its picker lists both types' sessions mixed.
    - Fix: one page per (creator, type), URL `/j/<creator>/<type>`, picker filtered by type.
    - Where: R-F02, R-F04, R-F10, R-F12, schema; ADR-0011 amendment; T-F23.

19. **Counts let a creator work out the price** (DESIGN R-91, R-92)
    - Problem: credits by state (pending, ready, paid) next to a bank transfer.
    - Failure case: "2 partners paid" and a transfer of the commission sum gives the per-partner commission; with the rate, the price.
    - Fix: credits by state off by default; attended and partners per session and total only, never by day.
    - Where: R-91, R-95; ADR-0010 amendment; T-K8; owner question D1.

20. **Invented reminder skip thresholds** (WORKSHOP-FUNNEL §6)
    - Problem: "signed up less than 26 h" and "less than 90 min" were made-up numbers.
    - Failure case: none harmful, but they were figures with no source.
    - Fix: skip a reminder only when its due time has already passed at sign-up (the workflow's `if_past`); timings stay with the owner (M5).
    - Where: §6 table.

21. **Owner-blind smoke and schedule gaps** (WORKSHOP-FUNNEL R-F06, R-F12)
    - Problem: a newly approved creator could be handed a broken page or a page with nothing to book.
    - Failure case: the owner approves ten creators on a week with no scheduled session; all ten share pages that only offer a waitlist.
    - Fix: smoke check after approval; one alert per type with an empty picker.
    - Where: R-F06, R-F12; T-F24, T-F25.

22. **Revision 1's R-59 modification cap had no use** (DESIGN §9)
    - Problem: an alert at 20 changes per action, a threshold the design itself said was not a business number.
    - Failure case: none; it was a speculative alert with a test.
    - Fix: deleted.
    - Where: §9; T-E17 reused for finding 6.

### Hostile-reviewer pass: what was still found

23. **Currency of the commission base was unstated.** The base is the balance transaction's net in settlement currency; a charge settled in another currency keeps today's route to review (`payments.js:13-14`). Written into R-50.
24. **Shadow switch-on left a gap.** If shadow starts when backfill finishes, events in between are lost. Shadow now starts at `T0` and sign-ups for people not yet replayed are re-diffed after backfill (§21).
25. **Visitor time zone was trusted raw.** It is now checked with the existing validator (`platform.js:41`) and dropped if invalid (R-F13).
26. **The page line said "Brisbane" while using the session's zone.** Primary line is the session's own zone and abbreviation; Brisbane has no daylight saving, Sydney sessions are tested both sides of April (R-F13, T-F26).
27. **A pasted landing URL could spread one click.** Covered by the reuse rule in R-12: a second person gets a `PAGE` candidate for the same creator, so no credit moves between creators.
28. **Credit-policy seed blocked on the owner.** Shadow and backfill run on `lock_at_signup`; if the owner picks `last_click_at_sale`, version 1 is reseeded before the flip, when no lead has been paid on it (§15 045).

---

## 3. Deliberately left out, and why

| Item | Source | Why it is out |
|---|---|---|
| Separate `journey_plan` scheduler | Alt D4 | Two schedulers for one guest; the reschedule fix gives the same behaviour in the existing engine |
| Percentage canary for templates | Alt D1 | Preview plus restore covers the risk; A/B variants already exist |
| `statements` table with export hash | Alt D7 | `payouts.js` records payouts; signed statements stay in the 10x list |
| Crypto shredding with per-row data keys | Alt data model | New key management for no gain over today's erase |
| Phone HMAC sale match | Alt D3 | No evidence of email misses yet; shadow will show them |
| Card fingerprint self-referral signal | Alt fraud list | We hold no creator card fingerprint to compare with |
| Brand-term paid search signal (`gclid`) | Alt fraud list | Only matters if the terms ban brand bidding; listed as owner question C7 |
| Idle second email provider | Alt operations | The adapter makes it a configuration change when wanted |
| Runtime outbound allowlist for GHL | Alt D9 | `ghl-sync.js` is the only GHL client and is GET-only; the suite test catches any other call |
| Shared `rate_limits` table | Design 051 | One instance today; arrives with a second instance |
| Ledger rows for clicks, views, messages, consent | Design §11, funnel §8 | Copies of facts with their own append-only homes |
| `VISITOR` match and sale-time click lead | Design R-40, R-41 | Cannot run |
| Modification cap alert | Design R-59 | No use |
| Meta and TikTok server-side conversions | Both | Not needed to pay creators; needs a consent audit first |
| Multi-touch credit, fingerprinting | Both reject | One creator per sign-up; fingerprints are fraud signals only |

Not checked: real traffic and send volumes, Zoom plan limits on the owner's account, the current state of AU SMS sender registration, and how the sales team issues Stripe links today. Each changes limits or timings, not the rules.
