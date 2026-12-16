# Creator and visitor web journeys

The screenshots named below show earlier versions of the product and are no longer kept here. They are in Git at commit bff4685.

Tested on a local server with the demo seed (DEMO_MODE=1, throwaway database) in headless Chrome at 1440 and 390, plus server tests in `tests/journeys-portal.test.js`. Screenshots are in `docs/journeys/creator-portal/`.
Status: Pass (worked as built), Fixed (broken, fixed in this branch), Gap (known, not fixed, reason given).

## 1. Public: landing to apply
Who: a prospective creator. Entry: `/`.
1. `/` landing, "Apply to create". 2. Form `#apply`: platforms (a link and audience size per platform), content questions, consent tick. 3. Submit posts to `/api/apply`.
Expected: empty submit says "Pick at least one platform you post on."; each missing field is named; a malformed email is named; no consent says "Please tick the box to continue."; success shows the done panel; one application row is stored (encrypted) and the team is alerted.
Data: `applications` row, status pending. Honeypot field and per-IP limit guard it.
Status: Pass. Fixed: a malformed email said "Please fill in email" (now "Please check your email address."). Fixed: the success panel gave no next step (now says the approval email has a private link, check spam). Fixed: landing copy said "partner seat" in the hero, steps, FAQ, page description and the phone mock-ups; now "new partner who joins".
Gap: no email confirmation of receipt is sent. Duplicate applications from one email are accepted and only caught at approval (409 "This email already belongs to a creator").

## 2. Public: a referral clicks a creator link
Who: the visitor. Entry: `/c/<code>?utm_...`.
1. `/c/<code>` records a click, sets `ca_ref` and `ca_cid` (HttpOnly, SameSite Lax, 90 days), keeps UTM, redirects 302 to `/w/<code>` (or the creator's chosen funnel or the GHL page when set).
2. `/w/<code>` shows the invite. The page does not name the creator (owner decision, 16 Dec 2026); the link carries the credit.
3. Register form (name, email, mobile, consent) posts to `/api/register`; the registration is attributed through the cookies; confirmation replaces the form: "You are registered. Check your email for the Zoom link." The Zoom link only goes out by email through the real workshop path.
Invalid: unknown `/c/<code>` goes to `/w/` with no cookies; unknown `/w/<code>` shows the generic invite; `/c/` and malformed paths go to `/`. None error.
Status: Pass. Fixed: initial-letter avatar on the invite replaced by photo or silhouette. Fixed: "Save my seat / free seat" now "spot". Fixed: after registering, the heading and the sticky "Save my spot" bar stayed on screen above the confirmation; both now go. Fixed: a failed submit reset the button to a different label.
Gap: the /w page is the older gold-accent theme, not the portal black. The look belongs to the funnel rebuild.

## 3. Onboarding (approval email to first portal visit)
Who: an approved creator. Entry: `/start/<token>` (welcome link, until setup is finished and at most 14 days), a one-use sign-in link from the sign in page, or email and password. `/me/<token>` no longer signs in.
Steps on `/start/`: save creator link, acknowledge agreement, read disclosure rules, pre-post checklist, "Save progress". Then "Go to your portal" (`/hub`).
Expected: ticks and agreement version persist; the acceptance time and IP hash are recorded once; a stale agreement version is refused (409); a bad token is 404; POST needs the CSRF token.
Status: Pass for the data. Fixed: the exit button said "Open console" (a staff word, and it went through a redirect); now "Go to your portal".
Gaps (left for the onboarding rebuild, listed so the spec can cover them):
- `/start` is on the older shell, with the nav and an initial avatar ("Y"), and its tick boxes render as unstyled bordered labels. It has no password step, no payout details step and no rules quiz step; those live in Settings, Rules check and Earnings.
- The agreement shown is the "DRAFT, needs legal review" placeholder text.
- The creator display name comes from the application, so a pasted name shows as typed.
- A first visit to Home before signing says "Read and sign the creator agreement before you post" with a link; Mark as posted is still shown.
- Welcome and approval emails are relayed to GoHighLevel (`GHL_APPROVED_HOOK`); the templates are outside this repo and were not touched.

## 4. Sign-in, sign-out, locked
Entry: `/login`.
- Wrong password, unknown email and a paused creator all get the same 401 text, "That email and password do not match." (no account leak). 5 tries per address per 10 minutes, then 429.
- No CSRF token is 403. Signed-out visits to any `/hub` page go to `/login`; `/me/ledger.csv` is 404.
- Sign-out is a POST with CSRF (`/me/signout`, from the photo menu) and clears only the device cookie; a GET is 404.
- A paused creator's existing session stops working (the session lookup needs an active creator).
Status: Pass. Fixed: the page told people to "open the dashboard link"; it now says "portal link" and what to do if the password is forgotten.
Gap: no self-serve forgot-password. The team sends a fresh link (`/admin/creators/<id>/reissue`). A paused creator cannot tell why sign-in fails (kept on purpose, no account leak).

## 5. Portal pages (signed in)
All pages now render on the same shell: black, Inter, pill buttons, hairlines, photo or silhouette avatar, link copy chip, workshop strip, bell, photo menu, palette.
| Page | Status |
| --- | --- |
| Home: today's pick, copy caption, copy link, mark as posted and "Posted today" after, week sentence, workshop strip with countdown and share invite, more from the kit, from the team | Pass (existing tests cover the numbers and Mark as posted; walked in browser) |
| Content kit and item page: filters, search, copy, hidden pieces absent (404 on direct visit) | Pass (browser load plus existing tests) |
| Results (7/30 range, chart, by-link rows, link creation) | Pass (loaded in browser both widths; link creation covered by `portal.test.js`) |
| Training and Rules check (quiz) | Pass (loaded; quiz grading covered by `hub.test.js`) |
| Leaderboard (opt-out shows "Hidden creator") | Pass (`hub.test.js`) |
| Earnings: pending, ready, paid tabs, request payout, payout history | Pass (loaded; payout flow covered by `p0.test.js`). Empty brand-new state: "Nothing pending right now.", "Add payout details to request a payout." and a payout request is refused with a 4xx, no row |
| Settings: display name, leaderboard toggle, niche, connected accounts, payout details, password | Fixed: moved onto the shell (see below) |
| Rules check, Tracking links, Workshops, Campaigns, My posts, Weekly drop, Hooks, Know the offer | Fixed: moved onto the shell |
| Celebrate moment on a new commission | Not re-walked tonight. It is the Home banner when a commission landed in the last 3 days (`portal-data.celebration`) |
| Palette (⌘K), bell, photo menu | Loaded without console errors; the photo menu now lists Workshops, Campaigns, Tracking links, Rules check, Weekly drop, Hooks, Know the offer and Settings |
Fixed (the big one): Settings, Rules check, Links, Workshops, Campaigns, My posts, Drop, Hooks and Offer used the older shell (initials avatar "MR", "Level 7" capsule, tab bar at the bottom on phones). They now render inside the portal shell. How: `scripts/scope-legacy-css.js` writes `portal-legacy.css` (hub.css with every rule scoped under `.px .lg`), and `portalRender.bridge()` makes `page()` hand its body to the new shell. Nothing else in those pages changed. Re-run the script after editing `hub.css`.
Fixed: the old copy buttons point at an input id; the shared `portal.js` now reads that input.
Gap: those older page bodies keep their own markup (boxed forms, dialogs, tables). They sit on the new shell and tokens but are not redrawn to the comp card by card.
Gap: the level capsule from the old top bar is gone (the comp has none).

## 6. Empty and error states, phone layout
New creator (zero data): every page loads with plain sentences, no console errors, no horizontal overflow at 390 (Weekly drop had 35px; fixed). Errors: 404, 403, 429 and 5xx render the app error page with a link home.

## 7. Security and wording checks (automated)
- A creator session reads only its own rows; `/me/settings` ignores a submitted creator id; the leaderboard never shows emails; the ledger CSV is the signed-in creator's.
- Wording sweep over landing, `/w`, `/login`, `/start`, every portal page and the item page: no `$6,997`, `699700`, "seat", "bought".
- Known remaining mention: demo kit text already stored in an existing demo database still says "save your seat" (the seed now says "spot"; re-seed the demo to refresh).

## What I would change in the onboarding, email, agreement and link rebuild
- Put `/start` on the portal shell as a single guided page: link, agreement (real text, scroll to sign, typed name), password, payout details, rules check, first post. Today four of those are in four other pages.
- Done: the approval email has one button to `/start/<token>`. It works until setup is finished and at most 14 days, a reissue makes a new one, and `/me/<token>` no longer signs in.
- Add self-serve "email me a sign-in link".
- Creator links: `/c/<code>` is `<name>-<3 random>` and uses first platform handle; per-creator workshop custom values need a field on the creator and a place in the GHL redirect (`ghlLink` passes only `creator` and `cid`).
- Receipt email on apply.
