# Creator Army web journeys: QA report

Run on 13 Dec 2026 against the local demo (localhost:4502, database hubdemo). The driver is `platform/scripts/journeys.js`; rerun it from `platform/` with `node scripts/journeys.js`. Each run creates a fresh applicant. Per-check data is in `results.json`.

Every page was checked for server errors, console errors, dashes in visible text, "Creator Hub" anywhere, and inline styles in admin HTML. Creator pages were also checked for any sight of rate, gross, fees or net. The final run made 215 checks with 0 issues.

## Journeys

| Journey | Result | Screenshots |
|---|---|---|
| 1. Public site and apply form | Pass | 001 to 009. Home, both buttons, empty submit, missing fields, bad email, no consent, success, duplicate application. |
| 2. Admin login | Pass | 010 to 013. Wrong password, right password, sign out. The console is locked after sign out. |
| 3. Applications and creators | Pass | 014 to 041. Approve and links issued. Approving the duplicate is refused (016), then it is declined. Questions added and removed. Creators list with every filter and sort, every creator tab, read-only hub view. Rename, rate, invalid rate, note, suspend, reactivate, reset password, reissue links. |
| 4. New creator | Pass | 042 to 054. Agreement saved. Rules check failed, then passed. Password mismatch, too short, then set. Sign out, wrong then right password at login. |
| 7. Attribution and commission | Pass | 055 to 067. A visitor arrives through the creator link. Registration is blocked without consent, then succeeds. The sign-up shows on the creator's results and links pages and in admin attribution. A future-dated sale is refused. A sale is recorded and credited. The creator sees only "Commission" and a dollar amount. |
| 5. Every creator portal page | Pass | 068 to 106. Every page and tab. Mark posted, lesson done and undone. Links created, empty label refused, archived, restored. Results for every range and sort. Invalid payout details rejected, then saved. Payout requested; a second request is refused. Niche, password change, display name, social account, search, search.json and ledger.csv. |
| 6. Every admin page | Pass | 107 to 171. Every page. Content kit added with an image and with a video, edited, unpublished, republished, deleted; the creator sees it. Announcement. Campaign created, launch blocked until filled, terms approved, launched; the creator accepts and joins. Payout marked paid and the creator sees it. payouts.csv. Workshop type, funnel, HTML page, link template, custom value, preview, social account, advanced settings, search. |
| 6b. Workflow builder | Pass | 172 to 183. Create, trigger, two steps. Publish blocked with 2 things to fix, then publishes as version 1. Test run, history, versions. |
| 8. Mobile at 390 wide | Pass | 184 to 201. Home, login, every portal page, workshop page. No sideways scrolling. |

## Bugs found

1. **Duplicate application made a second account. Fixed.** Approving a second application from the same email made a second creator, and sign-in could land on either. Approve now refuses with "This email already belongs to a creator. Decline this application." (`platform/backend/lib/store.js`, screenshot 016)
2. **Web "Copy with link" had no #ad. Fixed.** The caption, the copied text and the character count now start with "#ad " unless the body already discloses. (`platform/backend/lib/hub-views.js`, screenshot 070)
3. **Question changes landed on the wrong tab. Fixed.** Adding or removing an application question now returns to the Questions tab. (`platform/backend/server.js`)
4. **Creator edits landed on Overview. Fixed.** Name, note and rate now return to Settings. Link archive and restore return to Links. (`platform/backend/server.js`)
5. **Ledger CSV status doesn't match the Payouts page. Not fixed.** The CSV labels a commission past its 14-day hold "pending" while the Payouts page shows "Available". The CSV prints the raw database status (`platform/backend/lib/portal.js`). Needs a decision on one shared label.

Headless Chrome logs "Transition was aborted because of invalid state" after some form redirects. It comes from the page transition rule in `frontend/hub.css`, not app code.

## Not tested

- **Real Stripe sales, refunds and disputes.** No Stripe locally. The sale went through Unattributed sales, which runs the same commission code.
- **Queue resend, Apps and integrations save, GHL sync.** These call GHL or other outside services, so the pages were loaded but nothing was saved or sent.
- **Campaign post submission and view reporting.** These need a live post and real view counts.
- **Workshop sessions.** No Zoom locally. A workshop type was created but no session scheduled.
- **Clipboard.** Headless Chrome blocks clipboard writes, so copied text was checked on the page.

## Notes

- Each run sends its own client address in an `x-real-ip` header because login and form limits are 5 per 10 minutes per address. The server trusts that header since the Railway edge sets it.
- Test uploads sit under `platform/uploads/media` (not committed). The demo database holds QA applicants, creators, campaigns and workflows from several runs.
