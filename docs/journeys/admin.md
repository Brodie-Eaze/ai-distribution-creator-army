# Admin console journeys

The screenshots named below show earlier versions of the product and are no longer kept here. They are in Git at commit bff4685.

Every journey an owner or team member walks in the admin console, tested in headless Chrome at 1440 and 390 on the demo build, plus server checks in `tests/journeys-admin.test.js`. Screenshots are in `docs/journeys/admin/` (`<page>-1440.png`, `<page>-390.png`).

Status: Pass (worked as designed), Fixed (found broken, fixed on this branch), Known gap (works but not finished, or needs an owner decision).

Roles: Owner (password), Admin, Member, Read only (Google sign-in). Every POST needs the CSRF token and a role check; every change is written to the audit log.

## 1. Owner sign-in and sign-out
Who: Owner. Entry: `/admin`.
1. Open `/admin` with no session: sent to the sign-in page.
2. Wrong password: "Please check your password." stays on the page.
3. Right password: lands on Home.
4. Owner menu then Sign out: session cookie cleared, back at sign-in.
Data: session cookie only. Audit entry for sign-in. Status: Pass.

## 2. Staff sign-in with Google
Who: Team. Entry: Continue with Google on the sign-in page.
1. Google keys are not set: button is disabled with the reason beside it. `/auth/google/start` answers "Google sign-in is not set up yet." (503).
2. A callback with no sign-in in progress answers "That sign-in expired." (400).
Status: Pass. Known gap: the full Google round trip needs the Google keys (owner to supply).

## 3. Home
Who: any role. Entry: `/admin`.
1. 7 / 30 day toggle changes the headline figure, funnel and timeline.
2. Funnel words link to their pages. See all opens Tasks.
3. Needs you buttons (Review application, Open application, Done) act, then return to Home with a line saying what happened.
4. Pay pill opens Payouts.
Data: Done marks the task done. Status: Fixed (Done used to land on Tasks; now returns to Home). Fixed: the funnel line clipped at 390 ("8 new p"), now wraps.

## 4. Search palette, bell and owner menu
Entry: Cmd-K or the search box; bell; Owner button.
1. Typing finds pages and creators. Enter on a page result opens that page. No match says so.
2. Bell lists recent activity, closes on Esc and outside click.
3. Owner menu: Settings, Application questions, My profile, Change log, Sign out.
Status: Fixed (Enter on a page result went to Home because the result tuple was in the wrong order; the menu showed the page through it, now opaque).

## 5. Applications
Who: Owner, Admin. Entry: Creators > Applications, `/admin/applications`.
1. List: filters Waiting, Approved, Declined, Everyone; search (press `/`). Rows show name, niche, socials, stage. No photos for applicants.
2. Open one: 8-stage bar, the next step in words, portfolio, answers, notes, facts.
3. Add your booking link (https only). Email the link: opens the mail app and records "link sent".
4. Mark booked, Mark interviewed. Add private notes.
5. Approve: private invite, dashboard and tracked links shown once with Copy buttons. The creator gets the approval email through the GHL welcome hook when configured.
6. Decline: reason required. Nothing is emailed; the reason stays internal.
7. Approving twice, or approving a declined one, is refused (409).
Data: application status, interview status and notes, creator row on approve, audit entries. Status: Fixed (the whole flow moved from the old shell into the console; old `?tab=questions` redirects to Settings). Phone: filter and search stack at 390.

## 6. Creators
Entry: `/admin/creators`.
1. Gallery or list, search, pipeline filter. No match shows "Nobody matches that."
2. Select several: Remind, Pause, Resume. Each says what it did and, for reminders, whether email is connected.
3. Invite creator: sheet with name, email, phone, platform, link. Creates and approves, shows the private links.
4. Profile: tabs, name, rate (0 to 90 percent), note and photo sheets. Photo says "Photo saved...". Resend invite and Copy link.
5. Preview their app appears only for active creators.
Data: creator rows, audit. Status: Fixed (Invite creator and Copy apply link were dead or hidden; photo and empty search had no feedback; Preview 404 for paused creators is no longer offered).

## 7. Workshops
Entry: `/admin/workshops`.
1. Tabs Registered and Attended, search, session pills.
2. Schedule a date (future only; the date field blocks the past). It appears under Upcoming dates with Remove.
3. Hero shows sign-ups for the next Zoom session.
Data: workshop dates. Status: Fixed (tab pills ran together, hero count, past dates gave a bare error, no way to see or remove dates). Known gap: Zoom sessions, types, funnels and HTML pages still use the older screens.

## 8. Links
Entry: `/admin/links`. Range choices, link sheet, QR, Copy, credit chain. Status: Pass.

## 9. Content kit
Entry: `/admin/content`. Add a banner, reel or image, edit, reorder, hide, delete with undo. Items show in every creator hub and the mobile API. Status: Pass (add checked in the browser; edit, reorder, hide and undo covered by `tests/console.test.js`).

## 10. Sales, commission and payouts
Entry: `/admin/payouts`.
1. A paid sale through a creator link earns 5% of the cash collected net of Stripe fees. The last link clicked in the 90 days before gets the credit. A retried Stripe event changes nothing.
2. Commission is held 14 days, then becomes payable. Paying before the hold ends does nothing.
3. Select a creator, open the sheet, enter the bank reference and tick "I sent it". Record. A reference is required.
4. Result line: "Recorded <name>, <amount>, reference <ref>. The app moved no money."
Data: payout record and commission status, audit entry. Nothing left to pay creates no second record.
Status: Fixed (confirmation line added). Known gap and owner decision: there is no undo for a recorded payout; only open requests can be cancelled.

## 11. Tasks
Entry: `/admin/tasks`. Done, Approve, Reject, Mark alert read. Each returns to where it was pressed (only to `/admin` or `/admin/tasks`) and says what happened. Status: Fixed.

## 12. Settings
Entry: `/admin/settings`.
1. Business, time zone, interview link, commission (fixed rules shown, not editable), notifications: Save changes and Discard.
2. Apply form: add, drag to reorder, mark required, remove. Save, then `/api/questions` and the public form show the change. A blank question is refused.
Status: Pass.

## 13. Team
Entry: `/admin/team`. Invite people (chips, domain rule), edit access, Deactivate and reactivate, Resend invite, Copy invite link, `/join/:token`, My profile. The last Owner cannot be removed. Owner password sign-in has no profile; the page says so.
Status: Pass for what the demo can reach. Known gap: invites and Google join cannot complete until Google keys are set.

## 14. Connections
Entry: `/admin/connectors/integrations`. Connect, Manage, Disconnect per service. Saved keys are never shown again (kept on file, shown as "keys kept"). Status: Pass. Known gap: real connections need the owner's keys.

## 15. Workflows
Entry: `/admin/workflows`. List with on/off, runs and last run; New workflow; builder, steps, test run, templates. The two money rules (credit 5% and hold 14 days, mark payable) are locked. Status: Pass.

## 16. Empty and error states
Empty search, no tasks, no applications, bad form values (400 pages in plain words), unknown ids (404). Status: Pass.

## 17. Phone layout (390)
Every page above was loaded at 390 with no console errors. Fixed: Home funnel clipping, Applications filter and search stacking. Known gap: the old classic Home (`/admin?view=classic`) overflows sideways at 390.

## Other fixes found during the walk
- "Seat sales with no creator" on the unassigned-sales page changed to "New sales" wording.

## Open items for the owner
- Payout undo: decide whether recorded payouts should be reversible.
- Public apply link is `/#apply`.
- Google, Stripe, Zoom and GHL keys are not set in the demo; those paths were checked only up to the "not set up" message.
- Remaining older-shell screens: queues, link templates, custom values, attribution, funnels, HTML pages, campaigns.
