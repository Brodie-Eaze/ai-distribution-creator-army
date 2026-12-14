# Creator lifecycle journey audit

Branch `wire-engines`, 14 Dec 2026. Read-only: no code changed, nothing committed.

## How this was checked

1. Code read for every step below, following each write to the next reader.
2. Test suite run. 548 of 552 pass. The failures are environment only: `pg` is not installed in this worktree (borrowed through `NODE_PATH`), the sandbox blocks `pg_ctl`, and Postgres needs `LC_ALL=C` on this Mac. With those set, every journey test passes (`journeys-admin`, `journeys-portal`, `mail-b`, `v2-fixes`, `push`, `onboarding-b`). The two remaining failures spawn `node server.js` without `NODE_PATH`.
3. A local copy of the demo (DEMO_MODE=1, its own Postgres, random test keys, every outbound key stripped by `demo.lock`) was crawled as the owner and as the demo creator Maya. 400 admin pages and 75 hub pages were fetched; every form target was listed. Mobile API calls were made with a locally minted session. Decline, approve, invite and "Send reminder" were run only against fake `example.com` people on that local copy, where no email can leave.
4. SELECT-only queries on the Railway demo database.

Nothing was sent to GHL, email, SMS or push.

## The journey, step by step

| Step | Entry point | What it writes | Who reads it next | Hand-off |
|---|---|---|---|---|
| Apply | Landing `/` form, POST `/api/apply` (`backend/server.js` /api/apply block) | `applications` row (encrypted payload), owner alert, applicant receipt email, GHL relay | Applications list (`console-applications.js` listPage), Tasks "applied" | Works |
| Interview link | Application page "Email interview link" (mailto, then hidden form posts `status=link_sent`, `console-applications.js:37`, `shared/frontend/console.js:97`) | `applications.interview_status` | Application stage bar, Tasks | Works, see finding 14 |
| Booked / interviewed / no show | POST `/admin/applications/:id/interview` (`store.js:194`) | interview status and encrypted notes | Application page, Tasks | Works |
| Decline | Decline sheet, POST `/admin/applications/:id/decline` (`server.js:446`) | status declined, encrypted reason, and an email to the applicant | List filter "Declined" | Works, but emails the person; finding 2 |
| Approve | POST `/admin/applications/:id/approve` (`store.js:209`) | `creators` row, default links, `creator.approved` event, welcome email in the outbox, GHL hook | Issued page with invite, dashboard and link | Works, flash wrong; finding 6 |
| Invite creator | Creators "Invite creator" sheet, POST `/admin/creators/add` (`server.js:428`) | same as apply plus approve | Issued page | Breaks on a repeat email; finding 4 |
| Onboarding (web) | `/start/<token>` or `/hub/start` (`onboarding.js` STEPS, `affiliate-b-routes.js`) | agreement acceptance, quiz pass, checklist, tax, payout, password, profile | Setup strip, console Setup panel, reminder emails | Works on web |
| Onboarding (app) | `apps/mobile/src/app/onboarding/agreement.tsx`, `rules.tsx`, `notifications.tsx` | acceptance, quiz pass, device | `/me` path card | Agreement step broken; finding 1 |
| Links | `/c/<slug>`, `/c/<slug>/<campaign>`, `/c/<slug>/qr.svg` (`link-click.js`) | `clicks`, cookies | Results, attribution | Works with the default settings; finding 3 if the owner turns gating on |
| Content kit (admin) | Content page, POST `/admin/kit/new`, `/admin/kit/:id/save`, `/media`, `/reorder` (`console-routes.js:92` to `117`) | `hub_items`, new-creative push job | Creator hub and app kit | Works; finding 22 is an edge case |
| Content kit (creator) | `/hub/content/:id` Download, Mark as posted (`portal-pages.js:33`, `hub.js:267`); app `POST /content/kit/:id/posted` | `creator_posts` | Home streak, console | Works on both; the platform picker appears for "any" pieces |
| Lessons | POST `/hub/lessons/:id/complete|undo`, app `/lessons/:id/complete` | `lesson_progress` | Training counter | Works on both |
| Tasks | Home and Tasks (`console-data.js:72`) | depends on the task | | Works; findings 10 and 18 |
| Pause / resume | Profile Pause, Creators bulk Pause/Resume (`store.js:174`) | `creators.status` | link-click, sign-in | Works; findings 12 and 19 |
| Delete account | App Me, Delete account, `POST /account/delete` (`mobile-api.js:129`) | `deletion_requests`, status inactive, links archived | Classic Creators view and `/admin/queues` only | Never completed; finding 5 |
| Sign in | Web `/login` (password only). App: email code or link, Google, Apple (`mobile-auth.js`) | sessions | | Works; findings 9, 20, 21 |

## Findings

Ranks: **broken** (wrong outcome or a promise the code does not keep), **misleading** (works, but a label, counter or message says something untrue), **polish**.

### Broken

1. **The app cannot accept the creator agreement.** CONFIRMED.
   Repro: in the app, open Me, Creator agreement (or sign in as a creator who has not accepted). Tick both boxes, test the link, tap "Agree and continue".
   `apps/mobile/src/app/onboarding/agreement.tsx:50` calls `Object.keys(d.checklist)`, but `GET /onboarding/agreement` (`backend/lib/mobile-data.js:189`) returns `consents`, not `checklist`. That throws before any request is made. Even with that fixed, the body sent (`agreement_version`, `checklist`) has no `typed_name` and no `consents`, and `agreement.accept` refuses it: `agreement.js:66` "Type your full name, first and last." and `:68` "Tick every box". Reproduced against the local server: POST returns 400 with that message. The app also reads `accepted_at`, which is set for an older version too, so after a material update the app shows "Accepted" and never asks again. The app's mock server (`apps/mobile/mock/server.js:542`) still returns the old `checklist` shape, which is why this was not caught.

2. **Decline emails the applicant while the console says it does not.** CONFIRMED.
   Repro: Applications, open a pending one, Decline, give a reason. The sheet says "They are not emailed. Your reason stays with you." (`console-applications.js:73`) and afterwards "They were not emailed." (`:42`). `server.js:446` always calls `mail.declined`, which queues `creator.declined` ("About your Creator Army application"). On the local copy the outbox row `creator.declined:app:10` appeared straight after the decline. `docs/journeys/admin.md` section 5 repeats the wrong claim.

3. **Turning on "Credit only creators who finished onboarding" stops every click crediting anyone.** CONFIRMED by code.
   `link-click.js:29` treats a creator as onboarded only when `agreement_version === views.agreement().version`, a hash of the static `content/agreement` file. Accepting the published agreement writes the published version id (for example `2026-12-14`) into `agreement_version` (`agreement.js:79`). The two never match, so with the Links setting on, every click is filtered as `agreement_missing`. The onboarding page (`onboarding.js:30`) reads the same setting and uses the correct check, so the creator is told their links are on. The setting is off on the demo today.

4. **Invite creator with an email that already belongs to a creator leaves a stray application, and the advice given emails the existing creator.** CONFIRMED.
   Repro (local): Invite creator with Maya's email. `server.js:428` saves the application first, then `store.approve` refuses (`store.js:215`) with "This email already belongs to a creator. Decline this application." A new pending application stays in the list. Following that advice sends the existing creator the decline email from finding 2.

5. **Account deletion (RTBF) requests are never completed.** CONFIRMED.
   The app's delete flow (`mobile-api.js:129`) records `deletion_requests`, pauses the creator and archives their links, and tells them "Your account deletion request has been sent to the team." Nothing in the codebase sets `deletion_requests.completed_at` or erases the creator's data, and there is no console action for it. The request shows only on the classic Creators view (`engine-routes.js:217`) and `/admin/queues`. The default Creators page (`console-routes.js:49`) does not show it, so the person just looks "Paused". If the owner presses Resume, `store.js:174` refuses and the owner sees "Link not found. Ask the owner for a current link." A bulk Resume that includes them resumes the others, then fails part way.

6. **"Send reminder" and "Resend invite" sign the creator out of the app and the hub without saying so.** CONFIRMED.
   Repro (local): signed a fake creator into the app (`/me` returned 200), pressed Creators, select, Send reminder. `/me` then returned 401. `store.reissue` (`store.js:244`) replaces `dashboard_token_hash`, and both web sessions (`store.js:27`) and app sessions (`mobile-auth.js:78`) are bound to it. The bulk bar (`console-views.js:119`) has no confirm and no warning. The Tasks card says old links stop working, but not that the creator is signed out everywhere. A paused creator in the selection makes the whole request fail with a 404 after the earlier ones were reissued.

### Misleading

7. **The app and the web disagree on setup progress.** CONFIRMED.
   For Maya, the app's `/me` path says 3 of 4 (`mobile-data.js:62`, built from `path-views.js:10`). Web Home, the web Setup page and the console all say "Setup: 4 of 8" with Payout and tax details required (`onboarding.js:9`). The app list has no payout or tax step at all. The app's "agreement done" reads the legacy `agreement_accepted_at`, and "links done" counts the default system link, which the 8-step list does not count.

8. **App-only creators can never finish onboarding.** CONFIRMED.
   Step 7 needs tax details (`onboarding.js:47`). The app has no tax screen: `PATCH /me/tax` exists (`mobile-api.js:99`) but nothing calls it, and `app/me/payout.tsx` only takes bank details. So `onboarding_completed_at` is never set, the "You're all set" email never goes out, and the console keeps them open. On the demo, 0 of 8 creators are onboarded and none have tax details.

9. **The app says a sign-in email is on its way when email is not set up.** CONFIRMED by code.
   `mobile-auth.js:34` ignores what `mail()` returns ("Email is unconfigured") and always answers 202 "a sign-in link is on its way". The same file's step-up path does fail with 503, so the two disagree. On the demo there is no mail hook.

10. **The console and Tasks chase creators for things that are already done or cannot be done.** CONFIRMED.
    `hub.attention` (`hub.js:306`, `:309`) and the console flags (`console-pages.js:36` to `40`, `console-views.js:153`, `:193`) use the legacy agreement column and the password column only. A creator who signs in to the app with Google has no password, so the console says "Has not set a password ... so they cannot see their earnings" (`console-data.js:98`). That is untrue: earnings show in the app, and onboarding counts the Google identity as done (`onboarding.js:49`). On the live demo, no agreement is published (0 versions), yet 6 creators show "Signed" from a legacy hash and 2 show "Not signed" with a Resend invite task for an agreement nobody can accept.

11. **The welcome email status on the approve page ignores the built-in email.** CONFIRMED.
    `server.js:136` sets `sent` only from the GHL approved hook. `mail.approved` always queues the branded welcome email in the outbox. On the local copy the page said "The welcome email is not connected, so nothing was sent" while `creator.approved:9:...` was queued. With email connected in Integrations, the owner is told to send the link by hand and the creator gets two. The Send reminder flash line has the same cause.

12. **Pause says only "Their links stop crediting them".** CONFIRMED by code. Pausing also signs the creator out of the hub and the app and blocks sign-in (`store.js:27`, `mobile-auth.js:78`), so they cannot see earnings or ask for a payout. The confirm text is at `console-views.js:186`.

13. **Reminder emails promise a gate that is off and send people to a password page.** CONFIRMED by code. `creator.onboarding_1` has the subject "Two steps left before your link works" and says "Your link switches on once the open steps below are done" (`mail-templates.js:31`, `:32`). Links credit from day one unless the owner turns gating on (default `off`, `links.js:20`). "Finish setup" goes to `/hub/start`, which sends anyone without a session to the password sign-in. App-only creators have no password.

14. **Interview link is marked sent on click.** CONFIRMED. The mailto button posts `link_sent` 400 ms after the click (`shared/frontend/console.js:97`), even if the owner closes the draft. Settings says the booking link is "Sent to every applicant" (`console-team.js:28`); it is only sent when the owner emails it from each application.

15. **The "Your profile" step stays open for every demo creator.** CONFIRMED (0 of 8 on the demo have `creators.niche`). The step needs `photo_url` and `niche` (`onboarding.js:49`). The Settings niche picker writes `audience` (`hub.js:104`), approval does not copy the niche from the application, and the console header shows the application niche. So the console shows a photo and a niche while the step reads Open.

16. **The app's onboarding progress bar says "Step 3 of 5" on the last screen.** CONFIRMED. `ONBOARDING_STEPS = 5` (`apps/mobile/src/components/onboarding.tsx:11`), and there are three screens. The rules screens say "Your links are unlocked" (`rules.tsx:27`, `:69`) even though links were never locked.

17. **Admin "View their hub" links to 404s.** CONFIRMED by the crawl. The preview route (`server.js:683`) does not include `start` or `agreement`, so the Setup strip's links open "Link not found. Ask the owner for a current link." for 6 of 8 demo creators. The same wording appears to the owner for `/admin/preview?creator=<paused id>`, which the classic profile still offers (`admin-views.js:301`).

### Polish

18. **Duplicate Tasks.** A creator approved over 10 days ago without the agreement gets both "has not signed the agreement" and "is stuck in setup" (`console-data.js:93` to `104`). CONFIRMED by code.
19. **Reset password says "They set a new one from their invite"**, but nothing is sent and an old invite may be gone (`hub.js:207`). CONFIRMED by code.
20. **No self-serve password reset on web.** `/login` says to reply to the welcome email (`hub-views.js:47`). The web has no email-link sign-in either, and the app has no password sign-in. CONFIRMED.
21. **Email links open the website instead of the app on the demo.** `/.well-known/apple-app-site-association` needs `APPLE_TEAM_ID` (`engine-routes.js:312`), and the demo answers 302. The six-digit code still works. CONFIRMED on the demo.
22. **Replacing a kit photo may not change what creators see.** `kitMedia` keeps the old `image_url` (`hub.js:133`), and the hub (`portal-data.js:20`) and app (`mobile-data.js:142`) prefer `image_url`. No demo item has both fields today. SUSPECTED.
23. **No avatar in the app.** `/me` returns no `photo_url` (`mobile-data.js:63`), and Home and Me read it (`home/index.tsx:99`, `me/index.tsx:61`). CONFIRMED by the local response.
24. **The payout nudge asks for "payout and tax details" when only tax is missing** (`onboarding.js:64`). Maya's hub says this next to "Bank account ending 000". CONFIRMED.
25. **Two different links for one creator.** The console copies `/c/<code>` (for example `/c/mayareid-demo-yyv`). The hub shows `/c/<slug>` (`/c/maya-reid`). Both work. CONFIRMED.
26. **Approved application, "Open creators" button** goes to the list, not that creator's profile (`console-applications.js:41`). From Link sent or Booked there is no Approve button until the owner marks the interview done (`:44`, `:45`). CONFIRMED.
27. **Passing the rules check does not mark onboarding complete straight away.** `/hub/rules` (`server.js:542`) and the app's `POST /onboarding/rules` (`mobile-api.js:100`) do not call `onboarding.refresh`. The next page view does it, so the email can be late. SUSPECTED.

## Counts

- Broken: 6
- Misleading: 11
- Polish: 10
- Total: 27. 25 confirmed (by a local run, the demo database, or code with no other path). 2 suspected: 22 and 27.

## Not checked

- No real browser clicks on the live demo: its owner and creator passwords were off limits, so the live demo was checked by public route probes and SELECT queries. The click-through ran on a local demo copy.
- The iOS app was not run in the Simulator. App findings come from code and from calling the real API the way the app does.
- Google sign-in for creators exists only in the app and needs keys, so it was read, not run.
