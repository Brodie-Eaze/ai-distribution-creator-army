# Review: shipped fixes on wire-engines (14 Dec 2026)

Scope: `git diff 67a09f6f..HEAD` (workshop-funnel merge 0e6898b4, fixes f631793c, fafe23e8, c4879e9e, 3cc1ad4b, 82d48d0c). Read with the callers of every changed function. The full test suite passes (575 pass, 0 fail, 2 skipped). None of the findings below has a test that would catch it.

Load assumed: one Node process (the rate limiter says so itself), a few hundred creators, workshop launches with bursts of sign-ups, one owner plus a few staff in the console.

What this change does: it adds the workshop funnel (creator pages at `/j/`, a seeded "Workshop journey" workflow, Postmark and Twilio senders with their webhooks, owner alerts) and a GHL switch that stops every relay to GoHighLevel. The fix commits keep held commissions out of every payout path, add a "requested" commission state and one shared To pay figure, require a secret on the GHL sign-up hook, and add creator erasure, a self-serve sign-in link, a public `/terms` page and several console controls (bulk undo, seat approval, payouts CSV per tab).

## Must fix

1. **Switching a session to the journey can leave guests with no messages at all** (`backend/lib/workshops.js:61`, `backend/lib/zoom.js` body(), `backend/server.js:307-309`, `backend/lib/workflows.js` onEvent)
   - **What this is:** "Workshop journey sends the messages: yes" on a session hands every guest message to the seeded Workshop journey workflow.
   - **Problem:** The seed is created as a draft and nothing checks that a published journey workflow exists. With journey on, Zoom's own emails are switched off, the template confirmation is skipped, `reminders()` skips the session and the GHL relay is skipped. If the workflow is still a draft or paused, a guest gets no confirmation, no join link and no reminder from anyone.
   - **Fix:** In `workshops.save`, when `v.journey` is true, refuse with a 409 unless a published workflow has `def.settings.journey` true ("Publish the Workshop journey workflow first."). Add one test that saves `journey: 'yes'` with the seed still a draft and expects the refusal.
   - **If we skip it:** One tick of a dropdown silently cancels every confirmation and join link for a live session.

2. **Record as paid can record more than the owner sent** (`backend/lib/payouts.js:180-213`, `backend/server.js:485`, `apps/admin-portal/backend/console-views-more.js:105`)
   - **What this is:** A "Payable commission" row on Payouts posts to `/admin/creators/:id/pay`, and `payAll` marks paid every line that is available at that moment.
   - **Problem:** The dialog shows the amount from page load (`data-amt`) but the server never sees it. Say the page loads at 9:59 showing $500, a $100 commission passes its hold at 10:00, and the owner sends $500 and records at 10:01. `payAll` writes a $600 payout and marks the $100 line paid. The ledger says the creator got $600 when they got $500.
   - **Fix:** Post `amount` with the reference (the row already has it in `data-amt`) and in `payAll` fail 409 when the computed total differs: "The amount changed to $X. Reload Payouts and check before you record." One test: compute, advance `now` past a second line's hold, expect 409.
   - **If we skip it:** Creators are underpaid with a paid record, and nothing flags it.

3. **The sign-in link form tells an attacker which emails are creators, by timing** (`backend/server.js:545-553`)
   - **What this is:** `/login/link` gives the same text whether or not the email belongs to a creator.
   - **Problem:** For a real creator it awaits `issue()`, which writes the outbox row and posts to `GHL_APPROVED_HOOK` with a 5 second timeout. For an unknown email it answers at once. So a real email answers hundreds of milliseconds slower, or up to 5 seconds when GHL is slow. That leaks exactly what the owner said must not leak. The per-IP limit (5 in 10 minutes) slows this down but does not stop a spread-out probe.
   - **Fix:** Do not await the send: `if (who) store.reissue(who.id).then(issue).catch(() => log('login link: not sent'));` and reply straight away. Add a test that an unknown email and a creator's email both return 200 with the same body.
   - **If we skip it:** Anyone can confirm whether a given person is a creator.

4. **Erase leaves the creator identifiable while the console says their details are gone** (`backend/lib/store.js:182-198`, `apps/admin-portal/backend/console-views.js:152`)
   - **What this is:** "Erase their data" clears the name, email, password, payout and tax details, sessions and the application, then tells the owner "Their personal details were erased".
   - **Problem:** These stay, all tied to the creator id:
     - `creators.code`, which `approve` builds from their social handle (for example `janesmith-x7k`).
     - Their live `creator_slugs` row (often their name or handle). `/c/<slug>` still resolves to them, and nobody else can take that name.
     - `content_accounts.handle_enc` (their Instagram and TikTok handles).
     - `social_links.token_enc`: live OAuth tokens to their social accounts, still status `linked`. The unique index on `(provider, external_user_id)` also stops that person linking the account again if they come back.
     - `creator_pages.fields` (page display name, bio, photo).
     - `agreement_acceptances.typed_name_enc` (their typed full name; the table is append-only).
   - **Fix:** In the same transaction, set `code` to `erased-<id>`, retire their slugs and rename them to `erased-<id>-<n>`, set `content_accounts.removed_at` and blank `handle_enc`, set social links to `status='revoked', token_enc=NULL`, and set `creator_pages.fields='{}'` with `enabled=false`. For the typed name, decide: either keep it as the contract record and make the console line say so ("kept for the contract record"), or blank it through a narrow trigger exception like the one `consent_records` already has. Extend the erase test in `tests/engine-journey.js:316` to assert each of these.
   - **If we skip it:** A right-to-be-forgotten request is reported as done while the handle and working tokens to the person's social accounts remain.

5. **Postmark is connected but the app says email is not set up** (`backend/server.js:148`, `backend/lib/mobile-auth.js:16` and `:30`)
   - **What this is:** Approve, remind and the sign-in link report `sent`. The app's email sign-in refuses when no email sender exists.
   - **Problem:** Both check the old `engine-delivery` adapter (the signed webhook) only. Postmark, the recommended provider in this release, lives in `engine/messaging/adapters.js`. With Postmark on and the old webhook off: the welcome email really goes out through the outbox, but with GHL relays off the console says "the welcome email is not connected, so nothing was sent". In the app, `/auth/magic-link` returns 503 "Email sign-in is not set up yet", and `mail()` would not send the code anyway.
   - **Fix:** Use `require('../engine/messaging/adapters').adapters(s)` in all three places and treat an adapter with `log: true` as not connected. One test with Postmark faked on and the webhook off: approve reports sent, magic-link returns 202.
   - **If we skip it:** The owner re-sends links by hand that already went out, and creators cannot sign in to the app by email.

6. **Undoing a bulk change also undoes later, unrelated link edits** (`backend/lib/console-links.js:153-159`, exposed by `backend/lib/console-links-routes.js` bulk undo route)
   - **What this is:** The new Undo button on a bulk change calls `bulkUndo`.
   - **Problem:** It undoes every `creator_link` change by the same actor with `ts >=` the bulk's time, not only that bulk's rows. Say the owner bulk-pauses 40 links at 10:00, then at 10:05 points one link at a new destination, then presses Undo on the bulk. The 10:05 destination edit is reverted too. A second bulk made after the first is also undone.
   - **Fix:** Rows written by the bulk share its transaction time, so match on `ts = (SELECT ts FROM config_changes WHERE id=$2 AND entity='link_bulk')` and `id > $2`, not `>=`. Add to the L1 test: an individual edit after the bulk survives the bulk undo.
   - **If we skip it:** Traffic silently goes back to old destinations the owner changed on purpose.

## Should fix

7. **The classic seat approval skips the "Record payouts" permission** (`backend/server.js:480-481`, `backend/lib/team.js:54`)
   - **What this is:** This release added `commissions/payments/:id/approve` to `REC`, so approving a payment as a seat needs the Record payouts switch.
   - **Problem:** The same action is still reachable at `/admin/payments/:id/approve` (classic Queues). `REC` does not match it, so staff with Payouts edit but without Record payouts can still create commissions there.
   - **Fix:** Add `payments\/\d{1,18}\/approve` to `REC`. One line. Add one case to the team permission test.
   - **If we skip it:** The new permission is a door with a side entrance.

8. **Erasing a creator who is still owed money strands it** (`backend/lib/store.js:182`, `backend/lib/payouts.js:200`, `backend/lib/mobile-api.js:134`)
   - **What this is:** Account deletion is refused only while a payout request is open. Erase then clears the payout details.
   - **Problem:** Available or still-held commission stays. Once it matures it appears in To pay and in the Home "Pay" figure for "Deleted creator", but `payAll` now refuses ("no payout details on file") and they can no longer sign in to add details. The money can never be recorded as paid, and it inflates the owner's To pay figure forever.
   - **Fix:** In `erase`, refuse with a 409 while there is any pending or available commission or content earning ("Pay or settle what they are owed first"). The owner then pays, or voids with a reason, before erasing.
   - **If we skip it:** Earned commission is never paid and the console figure stays wrong.

9. **The GHL sign-up hook rate limit counts good posts** (`backend/server.js:317`)
   - **What this is:** `ingestLimited` allows 60 posts a minute per IP before the secret is checked.
   - **Problem:** GoHighLevel sends every webhook from a few shared IPs. A launch with more than 60 sign-ups in a minute gets 429s on real, correctly signed posts. GHL workflow webhooks do not reliably retry, so those creators lose the credit.
   - **Fix:** Check the secret first, and count only failed attempts: `if (!open && !secretEqual(...)) { ingestLimited('ghlreg:' + ip); fail(401); }`, with an early `fail(429)` when that key is already over.
   - **If we skip it:** The busiest hour of a launch drops attribution.

10. **CSV dates are UTC days, so early-morning Brisbane rows land on the day before** (`backend/lib/console-pages.js:228` and `:221`)
    - **What this is:** The new Payouts tab export and the sales export write dates with `toISOString().slice(0, 10)`.
    - **Problem:** A payout recorded at 7:00 on 15 Dec in Brisbane is 21:00 on 14 Dec UTC, so `paid_on` says 2026-12-14. Anything between midnight and 10:00 Brisbane is a day early in the owner's books.
    - **Fix:** Format in the business zone: `new Date(t).toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' })`. `console-views-more.js` already does this for the Coming up strip.
    - **If we skip it:** Month-end and BAS totals are off for every early-morning payout or sale on a boundary day.

11. **Paused and unsigned creators still have live workshop pages** (`backend/engine/funnel/index.js:48-51`)
    - **What this is:** `/j/<creator>` renders a page under the creator's name and takes sign-ups.
    - **Problem:** `resolve` checks `status='active'` only. A creator paused from Links control (`paused_at` set), or one who has not signed the agreement, keeps a public page. Sign-ups there do not credit them through cookies, but `credit()` still names them as the suggested creator, so the owner sees them in review and can credit them by hand. The 82d48d0c rule "paused links earn nothing" is enforced on `/c/` and `/w/` but not here.
    - **Fix:** Add `|| r.creator.paused_at` to the null check in `resolve`, and apply the same agreement test `/c/` uses (`link-click.agreementOk`) when `require_onboarding` is on.
    - **If we skip it:** A paused creator's page keeps collecting sign-ups under their name.

## Nice to have

12. **Tracked links swallow a trailing full stop** (`backend/lib/platform.js:522`)
    - **What this is:** Journey messages wrap every URL in the body through `/mt/`.
    - **Problem:** `[^\s<>"']+` takes trailing punctuation, so "Join here: https://zoom.us/j/123." redirects to `.../123.` If the owner edits a template to end a sentence with the link, the join link breaks.
    - **Fix:** Strip trailing `.,;:!?)` from the match before wrapping and put it back after the token.
    - **If we skip it:** A copy edit can break join links.

13. **Two comments on the GHL switch say opposite things** (`backend/server.js:132-135`)
    - **What this is:** The comment above `ghlOn`.
    - **Problem:** Its first two lines say that before the database is up "the relays keep working as before". The code and the next two lines do the opposite: an instance that never read the setting sends nothing.
    - **Fix:** Delete the first two lines.
    - **If we skip it:** The next person "fixes" the code to match the wrong comment and relays fail open again.

14. **Rows stopped by the switch can never be resent** (`backend/lib/store.js:168`)
    - **What this is:** The queue now hides rows marked `GHL relays are off`, and rows with no relay error at all.
    - **Problem:** After switching relays back on, sign-ups taken while they were off cannot be resent from Queues. A row whose relay result never got written (the `relayResult` catch disables the system) is also hidden.
    - **Fix:** Hide `GHL relays are off` rows only while the switch is off, and show rows with `relay_error IS NULL` older than a few minutes.
    - **If we skip it:** That backlog never reaches GHL. It may be what the owner wants, but nothing tells them.

Verdict: fix 1 to 6 first.

Lean: -2 lines possible (finding 13).

Not checked: whether production has `GHL_INBOUND_SECRET` set and the X-GHL-Secret header added in GoHighLevel. If not, every GHL page sign-up has been refused with 401 since fafe23e8 went live. Check the server log for 401s on `/hooks/ghl/registered` today.
