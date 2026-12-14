# Gaps for the engineer

One list of everything on the platform map that is not "works" or has no test proving it. Each bullet is `[status][proof] control . route . handler . why . finding id`. Status and proof meanings are in [README.md](README.md). Line numbers were read while the working tree was being edited, so re-read before you edit.

| Lane | Sections | Controls | Jobs | Works | Broken | Misleading | Unwired | Proof MISSING |
|---|---|---|---|---|---|---|---|---|
| Admin console A (shell, home, applications, creators) | 4 | 156 | 19 | 146 | 1 | 28 | 0 | 91 |
| Admin console B (workshops, links, content, payouts) | 4 | 146 | 24 | 134 | 4 | 22 | 10 | 86 |
| Admin console C (tasks, settings, team, connections, workflows, parity, classic) | 7 | 177 | 28 | 175 | 3 | 19 | 8 | 91 |
| Creator web hub | 15 | 170 | 28 | 182 | 1 | 13 | 2 | 77 |
| Mobile app | 13 | 160 | 27 | 132 | 6 | 15 | 7 | 95 |
| Public pages and machine endpoints | 9 | 150 | 26 | 157 | 8 | 7 | 4 | 62 |
| **All lanes** | 52 | 959 | 152 | 926 | 23 | 104 | 31 | 502 |

Bullets in this file: broken 26, unwired 31, misleading 112, works with proof MISSING 415. Total 584.

## Fix first

Every broken and unwired item, all surfaces.

### Admin console

- [broken][proof: ok] "Actions ▾" then "View their hub" (link, new tab) . GET /admin/creators/:id/view/hub . backend/server.js:696-700 . the creator's desktop hub read only, with a banner. Pages `start` and `agreement` are not in the route list, so links to them 404 (creator-lifecycle#1 . creator-lifecycle#17 . section: [console-creators.md](console-creators.md)
- [broken][proof: MISSING] "Tell N registrants" and "Tell N creators" (checkboxes) . sent with the reschedule POST . workshop-dates-views.js:13; backend/lib/workshop-dates.js:131 . an unticked box sends nothing, and the code only skips when the value is "off" . new . section: [console-workshops.md](console-workshops.md)
- [broken][proof: MISSING] Job: Reschedule a Zoom session and tell people . see section . see steps . no entry point, and unticking the tell boxes does nothing . new . section: [console-workshops.md](console-workshops.md)
- [unwired][proof: MISSING] Reschedule "Preview" (GET form: New date, New time, Time zone) . GET /admin/workshops/:id/reschedule?date=&time=&timezone= . console-routes.js:65 to console-workshop-dates.js:14-25; workshop-dates.js preview . no link anywhere opens this page; URL only . new . section: [console-workshops.md](console-workshops.md)
- [unwired][proof: ok] "Move the workshop" (form button) . POST /admin/workshops/:id/reschedule . console-workshop-dates.js:30-32 to workshop-dates.js:126-134 reschedule . reachable by URL only . new . section: [console-workshops.md](console-workshops.md)
- [broken][proof: ok] "Undo" (history row) . POST /admin/links/control/:id/undo . console-links-routes.js:52-59; console-links.js:89-102 undo . undo of a rotation leaves the new campaign name . workshops-links#B3 . section: [console-links.md](console-links.md)
- [broken][proof: MISSING] Job: Rotate a campaign name and undo it . see section . see steps . workshops-links#B3 . workshops-links#B3 . section: [console-links.md](console-links.md)
- [unwired][proof: MISSING] "Control" tab, not on /admin/links . GET /admin/links/control . links-control-views.js:16 (tabs rendered only on control pages) . reachable by typed URL only . new . section: [console-links.md](console-links.md)
- [unwired][proof: MISSING] Undo a bulk change . none . console-links.js bulkUndo has no route . no control on screen . workshops-links#P10 . section: [console-links.md](console-links.md)
- [unwired][proof: ok] Job: Pause a set of links, then put them back . see section . see steps . no entry link, no bulk undo control . new . section: [console-links.md](console-links.md)
- [unwired][proof: MISSING] Way into Campaigns, Review, Campaign settings and Accounts from the console . GET /admin/campaigns and the others . none: the rail (apps/admin-portal/backend/console-shell.js:34-35) and the Content page have no link; only search results from /admin/search.json (backend/server.js:668-669) list existing campaigns and accounts . pages reachable by typed URL, or by search once a campaign or account exists . new . section: [console-content.md](console-content.md)
- [unwired][proof: MISSING] Pending posts, overdue reviews and accounts to activate as tasks . none . backend/lib/content.js:685-696 attention() is never called; console-data.js tasks has no content rows . nothing on Home, Tasks or the bell . new . section: [console-content.md](console-content.md)
- [unwired][proof: ok] Job: Run a campaign from draft to launch . see section . see steps . no entry from the console . new . section: [console-content.md](console-content.md)
- [unwired][proof: MISSING] Job: Review a submitted post and its views . see section . see steps . new: content.attention is never shown . new . section: [console-content.md](console-content.md)
- [unwired][proof: ok] Job: Activate a creator's social account . see section . see steps . no entry from the console . new . section: [console-content.md](console-content.md)
- [broken][proof: MISSING] Open (workflow task or alert) . GET /admin/workflows/:id . console-routes.js:142 settingsGet . 403 for member and read_only, because /admin/workflows is in the settings area . console-controls#3 . section: [console-tasks.md](console-tasks.md)
- [broken][proof: MISSING] Job: Member follows a workflow task to its workflow . see steps . console-tasks.md . broken (console-controls#3). . console-controls#3 . section: [console-tasks.md](console-tasks.md)
- [broken][proof: MISSING] Classic save POST . POST /admin/workflows/:id/save (form) . console-workflows.js:154 catches it before engine-routes . raw JSON instead of a redirect . new . section: [console-workflows.md](console-workflows.md)
- [unwired][proof: MISSING] Rename . POST /admin/workflows/:id/rename . console-workflows.js:163 . no control calls this route . console-controls#25 . section: [console-workflows.md](console-workflows.md)
- [unwired][proof: ok] Classic form page (create, append step, save, publish, pause, resume) . GET /admin/workflows?view=classic . engine-views owner('workflows') . never shown, workflow-builder.js answers every GET first with the React page . new . section: [console-workflows.md](console-workflows.md)
- [unwired][proof: MISSING] Reaching the page from the console . GET /admin/attribution/parity . console-routes.js:55 . no console link leads here . console-controls#26 . section: [console-parity.md](console-parity.md)
- [unwired][proof: ok] Job: Move one screen to the read API . see steps . console-parity.md . unwired for discovery (console-controls#26), works once there. . console-controls#26 . section: [console-parity.md](console-parity.md)
- [unwired][proof: MISSING] Reaching Emails from the console . GET /admin/emails . affiliate-b-routes.js adminGet . crumbs say Settings, but the Settings page has no link here . new . section: [console-classic.md](console-classic.md)
- [unwired][proof: MISSING] Reaching the agreement from the console . GET /admin/agreement . affiliate-b-routes.js adminGet . crumbs say Settings, no Settings link here . new . section: [console-classic.md](console-classic.md)
- [unwired][proof: ok] Job: Publish a new creator agreement . see steps . console-classic.md . unwired (new, no console link). . new . section: [console-classic.md](console-classic.md)
- [unwired][proof: ok] Job: Check a system email before it goes out . see steps . console-classic.md . unwired (new, no console link). . new . section: [console-classic.md](console-classic.md)

### Creator web hub

- [broken][proof: MISSING] Photo menu "Setup" in the owner read-only view . GET `/admin/creators/<id>/view/hub/start` . backend/server.js:696 . creator-lifecycle#17 (still open) . creator-lifecycle#17 . section: [hub-shell.md](hub-shell.md)
- [unwired][proof: ok] Campaign and account search, `/hub/search.json` . GET `/hub/search.json` . backend/server.js:773 . new: no hub page fetches it. The shell palette reads only `#px-data` (portal.js:41); the `data-search` hook that ui.js reads (shared/frontend/ui.js:250) is only emitted by `frame()`, which `page()` never reaches because `bridge` always sets `opts.px` (portal-views.js:125). Campaigns and accounts are not searchable . new . section: [hub-shell.md](hub-shell.md)
- [unwired][proof: MISSING] Job: Get back in after forgetting the password . see steps . hub-login.md . unwired, creator-lifecycle#20 (no self-serve reset). . creator-lifecycle#20 . section: [hub-login.md](hub-login.md)

### Mobile app

- [unwired][proof: ok] QR code or Share . none . mobile-data.js:78 . no way to show a QR at a table or share from here . workshops-links#P4 . section: [app-links.md](app-links.md)
- [unwired][proof: ok] Change slug . PATCH /me/slug . mobile-api.js:81 . not reachable in the app . new . section: [app-links.md](app-links.md)
- [broken][proof: MISSING] "Creator agreement" . app /onboarding/agreement . me/index.tsx:113 . agreement screen, whose accept button fails (see app-onboarding.md) . creator-lifecycle#1 . section: [app-me.md](app-me.md)
- [broken][proof: MISSING] "Privacy policy", "Terms" . in-app browser on privacyUrl, termsUrl . me/index.tsx:115 . broken (new, by code; app.json todo says they 302) . new . section: [app-me.md](app-me.md)
- [unwired][proof: MISSING] "Contact the team" . mailto: . me/index.tsx:111 . hidden: supportEmail is empty in apps/mobile/app.json . new . section: [app-me.md](app-me.md)
- [unwired][proof: MISSING] Notifications: "Show amounts in notifications" . PUT /notification-preferences {show_amounts} . notifications.tsx:68 . unwired (new): nothing reads show_amounts; pushes never carry amounts (push.js:55) . new . section: [app-me.md](app-me.md)
- [broken][proof: MISSING] "Agree and continue" . POST /onboarding/agreement . agreement.tsx:49 . "Something went wrong. Try again." agreement.tsx:50 calls Object.keys(d.checklist) but the server returns consents, so it throws before any request. Even... . creator-lifecycle#1 . section: [app-onboarding.md](app-onboarding.md)
- [broken][proof: MISSING] Job: Accept the creator agreement in the app . see steps . app-onboarding.md . broken (creator-lifecycle#1). An app-only creator cannot accept; the web /start flow is the only path. . creator-lifecycle#1 . section: [app-onboarding.md](app-onboarding.md)
- [broken][proof: MISSING] Review post screen load . GET /posts/review/{id} . apps/mobile/src/app/posts/[kind]/[id].tsx:14 . load error, never the post . console-controls#27 . section: [app-posts.md](app-posts.md)
- [broken][proof: MISSING] Review post: "Open the post" menu . opens post URL . [id].tsx:31 . never reachable, screen does not load . console-controls#27 . section: [app-posts.md](app-posts.md)
- [broken][proof: MISSING] Job: See why a review post was rejected . see steps . app-posts.md . broken (console-controls#27). . console-controls#27 . section: [app-posts.md](app-posts.md)
- [broken][proof: MISSING] Setup reminder push "Finish your setup" tapped . data deep_link: creatorarmy://onboarding . backend/lib/push.js:63 . nothing opens, the app stays where it was . new . section: [app-shell.md](app-shell.md)
- [broken][proof: MISSING] Job: Get a push and land on the right screen . see steps . app-shell.md . works for sign-up, sale and creative pushes; broken for the setup reminder (deep link creatorarmy://onboarding is not mapped). . new . section: [app-shell.md](app-shell.md)
- [unwired][proof: MISSING] Sale push arrives while the app is open (auto celebrate) . none . notifications.ts:62 . never fires . new . section: [app-shell.md](app-shell.md)
- [unwired][proof: MISSING] "Open the App Store" button (update screen) . itms-apps:// . _layout.tsx:45 . unwired: hidden while appStoreId is empty in app.json extra (apps/mobile/src/lib/config.ts:31) . new . section: [app-shell.md](app-shell.md)
- [unwired][proof: MISSING] "Apply to join" (ghost button in the email sheet) . external . sign-in.tsx:144 . only renders when the error code is not_a_creator, which the email flow never returns . new . section: [app-sign-in.md](app-sign-in.md)

### Public pages

- [unwired][proof: MISSING] Footer (text only, no links) . none . apps/landing/index.html:391 . no way from `/` to `/login`, and no privacy or terms link next to a form that collects personal data . new . section: [public-landing.md](public-landing.md)
- [unwired][proof: MISSING] Job: A returning creator signs in from the home page . see steps . see steps . unwired (new) . new . section: [public-landing.md](public-landing.md)
- [broken][proof: ok] Paused creator (`creators.paused_at` set by the owner) . GET . `filterReason` reason `creator_paused`; `links.destination` backend/lib/links.js:281-284 . a sign-up from that page still credits the paused creator, because the prefilled referral code is a "code" credit and `store.credit` checks only `status='active'`, not `paused_at` (backend/lib/store.js:63-75). The comment at links.js:280 says this page carries "nothing identifying the creator" . new . section: [public-creator-link.md](public-creator-link.md)
- [broken][proof: MISSING] Agreement missing (only when `links_require_onboarding` is on) . GET . `filterReason` reason `agreement_missing` . same prefilled code credit as the paused case . new . section: [public-creator-link.md](public-creator-link.md)
- [broken][proof: ok] Archived link or ended alias . GET . `filterReason` reason `link_archived` . the sign-up still credits through the prefilled code . new . section: [public-creator-link.md](public-creator-link.md)
- [broken][proof: ok] Paused link . GET . `filterReason` reason `link_paused` . as above . new . section: [public-creator-link.md](public-creator-link.md)
- [broken][proof: MISSING] Job: A paused or archived link earns nothing . see steps . see steps . broken (new) . new . section: [public-creator-link.md](public-creator-link.md)
- [broken][proof: ok] "First name", "Last name", "Email", "Phone" (inputs, all required) . form fields . funnel-render.js:139-144; server `cleanRegistration` and `validRegistration` backend/lib/input.js:9-15 . the form's error banner reads `ctx.formError`, which no caller sets (only comments name it), so server validation errors never come back to the form . new . section: [public-funnels.md](public-funnels.md)
- [broken][proof: ok] "Choose a session" (radios `workshop_id`, block option `show_sessions`) . form field . funnel-render.js:145-146; sessions from `workshops.open` (engine-routes.js:325) . same error path as above . new . section: [public-funnels.md](public-funnels.md)
- [broken][proof: MISSING] Job: A visitor makes a mistake in the form . see steps . see steps . broken (new) . new . section: [public-funnels.md](public-funnels.md)
- [unwired][proof: MISSING] Forgotten password . none . none; the hint says to reply to the welcome email . (creator-portal#4, still true by code) . creator-portal#4 . section: [public-sign-in.md](public-sign-in.md)
- [unwired][proof: MISSING] Job: A creator who forgot the password gets back in . see steps . see steps . unwired (creator-portal#4) . creator-portal#4 . section: [public-sign-in.md](public-sign-in.md)

## By surface and section

### Admin console

#### [console-shell.md](console-shell.md) (Admin console: Shell, sign-in and My profile)

- [misleading][proof: MISSING] Palette "Campaigns" results (links) . GET /admin/campaigns/:id . backend/server.js:666-670, :708 . the classic campaign page (not the redesigned console). Shown even to people who would get 403 there (console-controls#21) . console-controls#21
- [misleading][proof: MISSING] Palette "Accounts" results (links) . GET /admin/accounts/:id . backend/server.js:666-670, :725 . the classic account page, outside the console frame . console-controls#21
- [misleading][proof: MISSING] Bell feed rows (links) . GET /admin . console-shell.js:68 . every row goes to Home, not to the sale, sign-up or payout it names (console-controls#14) . console-controls#14
- [misleading][proof: MISSING] My profile "Save profile" (form) . POST /admin/team/profile (multipart) . backend/lib/console-routes.js:176-187, backend/lib/team.js:238-244 . /admin/profile with "Profile saved. Your team sees the new details straight away." (backend/lib/results.js:69). Job title, signature and time zone are . console-controls#20
- [misleading][proof: MISSING] My profile section tabs "Settings", "Team", "Connections", "Workflows" (links) . GET /admin/settings, /admin/team, /admin/connectors/integrations, /admin/workflows . apps/admin-portal/backend/console-team.js:7, :128-133 . owner and admin: those pages. Member and read_only: 403 "Your role does not allow that." because they have no settings view . new
- [misleading][proof: MISSING] Job: Check what just happened . see steps . see section file . misleading. . new
- [works][proof: MISSING] "Next workshop" strip (sidebar link) . GET /admin/workshops . console-shell.js:66 . Workshops page. Shows only when `nextWorkshop` finds a future Zoom session or `NEXT_WORKSHOP` env date (console-data.js:60-66) . new
- [works][proof: MISSING] Breadcrumb links (top bar) . GET of each crumb href . console-shell.js:67 . the parent page . new
- [works][proof: MISSING] Cmd-K / Ctrl-K (shortcut) . client only . shared/frontend/console.js:38 . opens the palette. The pill shows no Cmd-K hint (console-controls#22) . new
- [works][proof: MISSING] Palette text box (search) . client only . shared/frontend/console.js:29, :35 . filters loaded items on title plus subtitle, 40 max, "No matches" when empty . new
- [works][proof: MISSING] Palette "Creators" results (links) . GET /admin/search.json then GET /admin/creators/:id . backend/server.js:666-670 . the creator profile. Matches on name and creator code . new
- [works][proof: MISSING] Palette close (Esc, backdrop click) . client only . native dialog Esc; shared/frontend/console.js:37 . palette closes . new
- [works][proof: MISSING] Bell (button, "Recent activity") . client only . shared/frontend/console.js:20-23 . opens the popover with the last 5 feed items; a dot shows when the newest item is newer than the last one seen . new
- [works][proof: MISSING] "See all on Home" (bell link) . GET /admin . console-shell.js:80 . Home . new
- [works][proof: MISSING] Owner button (menu) . client only . shared/frontend/console.js:20-22 . opens the menu; label is "Owner" for the password owner, the staff name otherwise (console-shell.js:81) . new
- [works][proof: MISSING] Outside click / Esc on popovers . client only . shared/frontend/console.js:24, :38 . bell and owner menu close; open `details.dd` menus close on outside click . new
- [works][proof: MISSING] My profile "Upload photo" / "Change photo" (file input) . client preview, saved with the form . shared/frontend/console-admin.js:209-214 . preview of the image, or "Use a JPG, PNG or WebP under 5 MB." . new
- [works][proof: MISSING] "/" (shortcut) . client only . shared/frontend/console.js:84 (Creators `#crQ`), :96 (Applications `#apQ`), :107 (Workshops `#gQ`), :66 (Links control `#lcQ`), :245 (Content `#kq`) . focuses that page's search box when not typing . new
- [works][proof: MISSING] "j" / "k" (shortcut, Tasks) . client only . shared/frontend/console.js:91 . moves to the next or previous task pane . new
- [works][proof: MISSING] "d" "w" "t" "a" and "f" (shortcut, Links) . GET /admin/links?range=1, 7, 30, all; f opens the Links actions menu . shared/frontend/console.js:110 . Links page for that range . new
- [works][proof: MISSING] Enter on a focused `[data-open].go` row (shortcut) . client only . shared/frontend/console.js:55 . opens that row's dialog . new
- [works][proof: MISSING] Esc (shortcut, Content kit editor) . client only . shared/frontend/console.js:245 . closes the open kit piece . new
- [works][proof: MISSING] Esc (shortcut, Team menus) . client only . shared/frontend/console-admin.js:94 . closes the open row menus on Team . new
- [works][proof: MISSING] Alt+Arrow Up / Alt+Arrow Down (shortcut, Settings questions) . client, then the Settings save . shared/frontend/console-admin.js:52-54 . question moves up or down . new
- [works][proof: MISSING] Enter / Esc in the team domain box (shortcut) . POST /admin/team/domain on Enter . shared/frontend/console-admin.js:138, backend/lib/console-routes.js teamPost . domain saved, or Esc restores the old value . new
- [works][proof: MISSING] Enter, comma, space, semicolon, Tab, Backspace in the invite chips box (shortcut) . client only . shared/frontend/console-admin.js:158-161 . adds or removes an email chip . new
- [works][proof: MISSING] Job: Find a creator fast . see steps . see section file . works (by code). . new
- [works][proof: MISSING] Job: Staff member edits their profile . see steps . see section file . works (by code), with job title, signature and time zone stored but unused (console-controls#20). . console-controls#20

#### [console-home.md](console-home.md) (Admin console: Home)

- [misleading][proof: MISSING] Headline figure "New sales through creators, last N days" (link) . GET /admin/payouts . console-views.js:75 . Payouts page. The figure is gross sales, which is listed on Sales (`/admin/sales`), not Payouts . new
- [misleading][proof: ok] "Approve <first name>" (Needs you button, interviewed application) . POST /admin/applications/:id/approve with `back=/admin` . backend/server.js:454-458 . the "Creator approved" page with private links, not Home (`back` is ignored here). Its email line follows the GHL hook only (creator-lifecycle#11) . creator-lifecycle#11
- [misleading][proof: ok] "Resend invite" (Needs you button, agreement or password missing) . POST /admin/creators/bulk with `one=remind:<id>`, `back=/admin` . backend/server.js:486-493 . back on Home with "Invite links refreshed and sent to the welcome workflow." or, when GHL is not set, "New invite links made, but the welcome email is . creator-lifecycle#6, creator-lifecycle#11, creator-lifecycle#10
- [misleading][proof: MISSING] "Payouts" (Recent activity header link) . GET /admin/payouts . console-views.js:83 . Payouts; the feed also lists sign-ups, so the label does not match (console-controls#15) . console-controls#15
- [works][proof: MISSING] Funnel "N clicks" (link) . GET /admin/links . console-views.js:76 . Links page . new
- [works][proof: MISSING] Funnel "N sign-ups" (link) . GET /admin/workshops . console-views.js:76 . Workshops page . new
- [works][proof: MISSING] Funnel "N attended" (link) . GET /admin/workshops . console-views.js:76 . Workshops page . new
- [works][proof: MISSING] Funnel "N new partners" (link) . GET /admin/creators . console-views.js:76 . Creators page . new
- [works][proof: MISSING] Sale marker on the timeline (link, hover tip) . GET /admin/creators/:id, or /admin/payouts when the creator is unknown . console-views.js:49 . that creator's profile . new
- [works][proof: MISSING] Needs you row title (link) . GET the task's href, or /admin/tasks when `reach()` dropped it . console-views.js:56, console-routes.js:35 . the page the task points at . new
- [works][proof: MISSING] "Assign creator" (Needs you link, sale with no creator) . GET /admin/unattributed . console-data.js:88-89 . the classic unattributed sales page . new
- [works][proof: MISSING] "Open creator" (Needs you link, stuck in setup or no payout details) . GET /admin/creators/:id . console-data.js:110-113 . the profile . new
- [works][proof: MISSING] "Connect Google sign-in" (Needs you link) . GET /admin/connectors/integrations . console-data.js:122-124 . Connections. Shown only when someone is invited and Google sign-in is not set up . new
- [works][proof: MISSING] "N held for review" (Money link) . GET /admin/commissions . console-views.js:64 . commissions review page . new
- [works][proof: MISSING] "N owed back by creators" (Money link) . GET /admin/payouts?tab=hold#owed . console-views.js:64 . Payouts on the hold tab . new
- [works][proof: MISSING] "Pay $X" (Money button link) . GET /admin/payouts . console-views.js:66 . Payouts; recording payments needs the Record payouts permission there (team.js:54) . new
- [works][proof: MISSING] "See payouts" (Money link) . GET /admin/payouts . console-views.js:66 . Payouts . new
- [works][proof: MISSING] "All sessions" (Next workshop header link) . GET /admin/workshops . console-views.js:81 . Workshops . new
- [works][proof: MISSING] Next workshop banner with live countdown (link) . GET /admin/workshops . console-views.js:68, countdown shared/frontend/console.js:41-42 . Workshops. With no session: "No workshop is scheduled. Add a date in Workshops." (no link) . new
- [works][proof: MISSING] "All creators" (Top creators header link) . GET /admin/creators . console-views.js:82 . Creators . new
- [works][proof: MISSING] Top creator tile (link) . GET /admin/creators/:id . console-views.js:70-71 . the profile . new

#### [console-applications.md](console-applications.md) (Admin console: Applications)

- [misleading][proof: MISSING] "Actions ▾" then "Apply form questions" (menu link) . GET /admin/settings#apply . console-applications.js:26 . owner and admin: Settings at the questions block. Member and read_only: 403 "Your role does not allow that." . new
- [misleading][proof: ok] "Save link" (booking link sheet, form) . POST /admin/settings/interview-url . backend/server.js:450-456 . back on this application with "Booking link saved. Every application now has an Email interview link button." Admin, member: 403 . new
- [misleading][proof: ok] "Email interview link" (mailto link, shown when a booking link is set and no step yet) . mail client, then POST /admin/applications/:id/interview `status=link_sent` 400 ms after the click . console-applications.js:37, shared/frontend/console.js:97, backend/server.js:452-453 . "Marked as link sent. Next: mark it booked once they pick a time." . creator-lifecycle#14
- [misleading][proof: ok] "Approve <first name>" (form; shown with no step yet, and after "Mark interviewed") . POST /admin/applications/:id/approve . backend/server.js:454-458, backend/lib/store.js:209-234, server.js:142-147 . the "Creator approved" page with three private links shown once. Text says the email was sent only if the GHL hook worked, and "nothing was sent" othe . creator-lifecycle#11
- [misleading][proof: ok] Decline sheet "Reason" + "Decline" (form) . POST /admin/applications/:id/decline . backend/server.js:456, backend/lib/store.js:235-240, backend/lib/mail.js:67-71 . the list with "Declined. They will not get an invite." The sheet says "They are not emailed. Your reason stays with you." and the detail page later sa . creator-lifecycle#2
- [misleading][proof: MISSING] "Email the link again" (mailto link, after no show) . mail client, then POST interview `status=link_sent` . console-applications.js:46, shared/frontend/console.js:97 . "Marked as link sent..." . creator-lifecycle#14
- [misleading][proof: MISSING] "Open creators" (link, approved applicant) . GET /admin/creators . console-applications.js:41 . the Creators list, not this creator's profile (creator-lifecycle#26) . creator-lifecycle#26
- [misleading][proof: ok] Job: Decline an applicant . see steps . see section file . misleading (creator-lifecycle#2: a decline email is queued while the page says nobody is emailed; the test does not check the outbox). . creator-lifecycle#2
- [works][proof: MISSING] "Copy apply link" (button) . client only . console-applications.js:26, shared/frontend/console.js:46 . copies `<site>/#apply`; "Copied." . new
- [works][proof: MISSING] "Search applications" (text box, "/" focuses it) . client only . console-applications.js:27, shared/frontend/console.js:95-96 . hides rows whose name, niche, socials or stage do not match; "Nobody here yet." style line when none . new
- [works][proof: MISSING] "Applications ›" (breadcrumb) . GET /admin/applications . console-applications.js:63 . the list . new
- [works][proof: MISSING] "Actions ▾" then "Email <first name>" (mailto link) . mail client . console-applications.js:65 . opens the person's mail app addressed to the applicant . new
- [works][proof: MISSING] "Actions ▾" then "Add booking link" / "Change booking link" (opens sheet) . client only . console-applications.js:65 . opens the "Interview booking link" sheet . new
- [works][proof: MISSING] "Actions ▾" then "Back to applications" (link) . GET /admin/applications . console-applications.js:65 . the list . new
- [works][proof: MISSING] "Add your booking link" (button, shown when no booking link is set) . client only . console-applications.js:38 . opens the booking link sheet . new
- [works][proof: MISSING] "Decline" (opens sheet) . client only . console-applications.js:40 . opens the decline sheet . new
- [works][proof: MISSING] Decline sheet "Cancel" / "×" . client only . console-applications.js:52 . sheet closes . new
- [works][proof: MISSING] "No show" (form, after booked) . POST /admin/applications/:id/interview `status=no_show` . same . detail with "Email the link again" . new
- [works][proof: MISSING] Stage bar "Stage N of 8" (display) . none . console-applications.js:66 . Applied, Interview or Approved; a declined applicant shows the bar stopped . new
- [works][proof: MISSING] Portfolio tile (link, new tab) . GET /admin/portfolio/:file . console-applications.js:53-55, backend/server.js (portfolio route) . the uploaded image or video . new
- [works][proof: MISSING] Best posts and media kit links (links, new tab) . external . console-applications.js:58 . the applicant's own pages (https only) . new
- [works][proof: MISSING] "Open profile" per platform (link, new tab) . external . console-applications.js:61 . the applicant's social profile . new
- [works][proof: MISSING] "Add notes" / "Edit notes" (opens sheet) . client only . console-applications.js:72 . opens the notes sheet . new
- [works][proof: MISSING] Approved page "Back to applications" / "Open their profile" (links) . GET /admin/applications, GET /admin/creators/:id . console-applications.js:85 . list or the new creator's profile . new

#### [console-creators.md](console-creators.md) (Admin console: Creators)

- [broken][proof: ok] "Actions ▾" then "View their hub" (link, new tab) . GET /admin/creators/:id/view/hub . backend/server.js:696-700 . the creator's desktop hub read only, with a banner. Pages `start` and `agreement` are not in the route list, so links to them 404 (creator-lifecycle#1 . creator-lifecycle#17
- [misleading][proof: ok] Invite sheet "First name", "Last name", "Email", "Phone", "Main platform" (Instagram, TikTok, YouTube, Facebook, LinkedIn, X), "Profile link" + "Invite creator" (form) . POST /admin/creators/add . backend/server.js:438-444, backend/lib/store.js:209-234 . the "Creator approved" page with the private links shown once. 400 "Fill in name, email, phone and a profile link starting with https://". An email th . creator-lifecycle#4, creator-lifecycle#11
- [misleading][proof: ok] Selection bar "Send reminder" (form) . POST /admin/creators/bulk `action=remind` `ids=...` . backend/server.js:486-493 . Creators list with "Invite links refreshed and sent to the welcome workflow." or, without GHL, "New invite links made, but the welcome email is not co . creator-lifecycle#6, creator-lifecycle#11
- [misleading][proof: ok] Next step "Mark owed back recovered" (form, owes back) . POST /admin/creators/:id/clawbacks . backend/server.js:480, backend/lib/payouts.js settleClawbacks . Payouts page (not the profile) with "Marked recovered." Member and read_only: 403 . new
- [misleading][proof: MISSING] Next step "Resend invite" (form, no password or agreement) . POST /admin/creators/bulk `one=remind:<id>` `back=''` . console-views.js:155, backend/server.js:486-493 . lands on the Creators list, not back on the profile (new). Email wording follows GHL only (creator-lifecycle#11) . creator-lifecycle#6, creator-lifecycle#10, creator-lifecycle#11
- [misleading][proof: ok] "Actions ▾" then "Pause creator" then "Pause" (confirm strip) . POST /admin/creators/:id/deactivate . backend/server.js:477-482 . profile with "Paused. Their links stop crediting them until you reactivate." The confirm text omits that they lose access to the hub and app (creator- . creator-lifecycle#12
- [misleading][proof: ok] "Actions ▾" then "Reissue private links" then "Reissue" (confirm strip) . POST /admin/creators/:id/reissue . backend/server.js:502-503, backend/lib/store.js:241-250 . "New private links" page shown once (no flash, it is a 200 page). Email wording follows GHL only (creator-lifecycle#11) . creator-lifecycle#11
- [misleading][proof: ok] "Actions ▾" then "Reset password" then "Reset" (confirm strip) . POST /admin/creators/:id/reset-password . backend/server.js:409-414, backend/lib/hub.js:207-210 . profile with "Password cleared. They set a new one from their next invite link." The strip says "They set a new one from their invite." but their old  . creator-lifecycle#19
- [misleading][proof: ok] Job: Invite a creator without an application . see steps . see section file . misleading (creator-lifecycle#4, #11). . creator-lifecycle#4
- [misleading][proof: ok] Job: Chase creators who have not finished setup . see steps . see section file . misleading (signs creators out, silent 25 cap, email wording). . new
- [misleading][proof: MISSING] Job: Give a creator a fresh start after they lost access . see steps . see section file . misleading (creator-lifecycle#19: the reset text implies step 2 is not needed). . creator-lifecycle#19
- [works][proof: MISSING] Invite sheet "Cancel" / "×" . client only . console-views.js:121, :126 . sheet closes . new
- [works][proof: MISSING] Pipeline stage buttons "Applied", "Interview", "Approved", "Onboarding", "Posting", "Sign-ups", "Partner" with counts (toggle filter) . client only . console-views.js:92, shared/frontend/console.js:73 . shows only that stage; press again to clear . new
- [works][proof: MISSING] "Search creators" (text box, "/" focuses it) . client only . console-views.js:117, shared/frontend/console.js:74, :84 . filters on name, niche, platforms and stage; "Nobody matches that." when empty; count in `#crCount` . new
- [works][proof: MISSING] "List" / "Gallery" (view switch) . client only, `?v=` on load . console-views.js:118, shared/frontend/console.js:75-77 . the other layout; Gallery is the default . new
- [works][proof: MISSING] Sort . none . none . there is no sort control on this page. Order is fixed: active creators by sign-ups then clicks, then paused, then applicants (console-views.js:94-95). . new
- [works][proof: MISSING] Row checkbox / tile "✓" (select) . client only . console-views.js:103, :106, shared/frontend/console.js:79-81 . selection bar shows "N selected" . new
- [works][proof: MISSING] Header "Select all" (checkbox) . client only . console-views.js:111, shared/frontend/console.js:80-81 . selects every visible creator row . new
- [works][proof: MISSING] Selection bar "×" (clear) . client only . shared/frontend/console.js:82 . selection cleared, bar hides . new
- [works][proof: MISSING] "Creators ›" (profile breadcrumb) . GET /admin/creators . console-views.js:186 . list . new
- [works][proof: MISSING] Next step "Open payouts" (link, money due) . GET /admin/payouts . console-views.js:153 . Payouts . new
- [works][proof: MISSING] "Actions ▾" then "Copy their link /c/<code>" (button) . client only . console-views.js:181 . copies the full tracked link; "Copied." . new
- [works][proof: MISSING] "Actions ▾" then "See payouts" (link) . GET /admin/payouts . console-views.js:181 . the whole Payouts page, not filtered to this creator . new
- [works][proof: MISSING] Confirm strips "Keep as is" (button) . client only . shared/frontend/console.js:53 . hides the strip. Opening one strip hides every other `[data-confirm]` on the page (console-controls#18) . new
- [works][proof: MISSING] Overview chart hover . client only . shared/frontend/console.js:111-118 . clicks and sign-ups for the hovered day . new
- [works][proof: MISSING] Overview "Commission on hold" / "Best link" / "Latest post" (links) . GET /admin/payouts, /admin/links, /admin/content . console-views.js:163-165 . those pages, not filtered to this creator . new
- [works][proof: MISSING] Links tab rows . none . console-views.js:168 . label, clicks, sign-ups, Archived. No archive or restore here; those are on the classic page only . new
- [works][proof: MISSING] Payouts tab "Paid to" and commission lines . none . console-views.js:170-171 . masked payout destination and the last 20 lines . new
- [works][proof: MISSING] Settings "Display name" "Edit" then "Save" (sheet form) . POST /admin/creators/:id/name . backend/server.js:409-414, backend/lib/hub.js:202-206 . profile on Settings with the rename line . new
- [works][proof: MISSING] Settings sheets "Cancel" / "×" . client only . console-views.js:176 . sheet closes . new
- [works][proof: MISSING] Highlights "Clicks" / "Sign-ups" / "Partners" / "Earned" (links) . GET /admin/links, /admin/workshops, /admin/payouts, /admin/payouts . console-views.js:190-191 . those pages, not filtered to this creator; "Partners" goes to Payouts . new
- [works][proof: MISSING] Facts "Main link" "Copy" (button) . client only . console-views.js:194 . copies the tracked link . new
- [works][proof: MISSING] Pay, credits . none . none . the redesigned profile has no "Pay" or credit control. Paying is on Payouts, and assigning a sale to a creator is `/admin/unattributed` (Payouts area) . new
- [works][proof: MISSING] Job: Edit a creator's settings . see steps . see section file . works. . new

#### [console-workshops.md](console-workshops.md) (Console: Workshops)

- [broken][proof: MISSING] "Tell N registrants" and "Tell N creators" (checkboxes) . sent with the reschedule POST . workshop-dates-views.js:13; backend/lib/workshop-dates.js:131 . an unticked box sends nothing, and the code only skips when the value is "off" . new
- [broken][proof: MISSING] Job: Reschedule a Zoom session and tell people . see section . see steps . no entry point, and unticking the tell boxes does nothing . new
- [unwired][proof: MISSING] Reschedule "Preview" (GET form: New date, New time, Time zone) . GET /admin/workshops/:id/reschedule?date=&time=&timezone= . console-routes.js:65 to console-workshop-dates.js:14-25; workshop-dates.js preview . no link anywhere opens this page; URL only . new
- [unwired][proof: ok] "Move the workshop" (form button) . POST /admin/workshops/:id/reschedule . console-workshop-dates.js:30-32 to workshop-dates.js:126-134 reschedule . reachable by URL only . new
- [misleading][proof: MISSING] "Copy join link" (hero button, also Actions menu item) . none (client copy of env WORKSHOP_URL) . console-views-more.js:16, :38; console.js:46 . copies the one WORKSHOP_URL, not the session's own Zoom join link . workshops-links#M2
- [misleading][proof: ok] Schedule sheet "Save session" (form: date, time, title) . POST /admin/workshops/dates . backend/server.js:350 to backend/lib/workshop-settings.js:26-32 addDate . page says the session is on Zoom; no Zoom meeting is made, only a date . workshops-links#M1
- [misleading][proof: MISSING] "Search guests" (search, #gQ) . none (client filter, ?q= on load) . console-views-more.js:41; console.js:99-107 . matches name and creator only, so a Direct guest cannot be found by "Direct" . workshops-links#P3
- [misleading][proof: MISSING] Session links and the redirect after every classic POST . GET /admin/workshops?session=<id> . engine-views.js:80-104; engine-routes.js:211-212 . view=classic is dropped . workshops-links#B1
- [misleading][proof: ok] Job: Schedule a session . see section . see steps . workshops-links#M1, no Zoom meeting is created; a real Zoom session needs the classic view . workshops-links#M1
- [misleading][proof: MISSING] Job: Share the join link . see section . see steps . workshops-links#M2 . workshops-links#M2
- [misleading][proof: ok] Job: See who signed up, attended or joined . see section . see steps . workshops-links#P3 . workshops-links#P3
- [works][proof: MISSING] "Schedule a session" (hero button, also Actions menu item) . none (opens dialog wSheet) . console-views-more.js:16, :38; console.js:47 . no test exercises this control . new
- [works][proof: MISSING] Sheet "Cancel" and "×" . none . console-views-more.js:34-36; console.js data-close . no test exercises this control . new
- [works][proof: MISSING] Sign-ups count link (hero, to #guests) . none (anchor) . console-views-more.js:14 . no test exercises this control . new
- [works][proof: MISSING] Tabs "Registered", "Attended", "No-show", "Joined" (data-gf links) . GET /admin/workshops?session=..&tab=<k> . console-routes.js:61-64; console.js:99-107 filters in place . no test exercises this control . new
- [works][proof: MISSING] "Back to next session" (link) . GET /admin/workshops . console-views-more.js:39 . no test exercises this control . new
- [works][proof: MISSING] GHL values "Copy" (button per value) . none (client copy) . workshop-dates-views.js:21; console.js:46 . no test exercises this control . new
- [works][proof: MISSING] GHL values "Pasted" (checkbox, autosubmit) . POST /admin/workshops/:id/ghl-values . console-workshop-dates.js:34-39; console.js:65 . no test exercises this control . new
- [works][proof: MISSING] "Open registration" / "Close registration" (button) . POST /admin/workshops/:id/open or /close . engine-routes.js:124 . no test exercises this control . new
- [works][proof: MISSING] "Set replay" (form) . POST /admin/workshops/:id/replay . engine-routes.js:107 . no test exercises this control . new
- [works][proof: MISSING] "Remove reminder" (button) . POST /admin/workshops/:id/remove-reminder . engine-routes.js:106 . no test exercises this control . new
- [works][proof: MISSING] "Connect Zoom" (link) . GET /admin/connectors/integrations . settings . no test exercises this control . new

#### [console-links.md](console-links.md) (Console: Links)

- [broken][proof: ok] "Undo" (history row) . POST /admin/links/control/:id/undo . console-links-routes.js:52-59; console-links.js:89-102 undo . undo of a rotation leaves the new campaign name . workshops-links#B3
- [broken][proof: MISSING] Job: Rotate a campaign name and undo it . see section . see steps . workshops-links#B3 . workshops-links#B3
- [unwired][proof: MISSING] "Control" tab, not on /admin/links . GET /admin/links/control . links-control-views.js:16 (tabs rendered only on control pages) . reachable by typed URL only . new
- [unwired][proof: MISSING] Undo a bulk change . none . console-links.js bulkUndo has no route . no control on screen . workshops-links#P10
- [unwired][proof: ok] Job: Pause a set of links, then put them back . see section . see steps . no entry link, no bulk undo control . new
- [misleading][proof: MISSING] Range "All" (segment link) . GET /admin/links?range=all . console-pages.js:116 (all is 90 days) . "All" is 90 days . workshops-links#M3
- [misleading][proof: MISSING] Chart (#lChart hover) . none (client) . console-views-more.js:55; console.js:111-118 . 24h groups by hour of day, so buckets from yesterday and today merge . workshops-links#M4
- [misleading][proof: MISSING] "Copy link" (sheet button) . none (client copy of PUBLIC_URL plus path) . console-views-more.js:69; console.js:46 . path is built from the creator code, not the link slug . workshops-links#M10
- [misleading][proof: MISSING] "QR code" (sheet toggle, data-toggle) . none (client) . console-views-more.js:69; console.js:50 . QR has no utm_medium=qr, so scans are not told apart . workshops-links#M10
- [misleading][proof: MISSING] "Who gets credit" (search form, name who) . GET /admin/links?who=<text>&range= . console-views-more.js:84; console-pages.js:148-161 creditChain . the form drops the creator filter . workshops-links#P1
- [misleading][proof: MISSING] Status, Health, Template selects (autosubmit) . GET /admin/links/control?status=&health=&template= . links-control-views.js:25; console.js:64; console-links.js:17-35 . an "expired" status filter can never match . workshops-links#P9
- [misleading][proof: ok] "Save status" (select Active, Paused, Archived, plus reason) . POST /admin/links/control/:id/status . console-links-routes.js:52-59; console-links.js:52-72 update . Archived is offered for the main link, then the save fails with 400 . new
- [misleading][proof: ok] "Save destination" (destination, Expires, after-expiry URL) . POST /admin/links/control/:id/destination . console-links-routes.js:52-59; console-links.js:52-72 . Expires is read and shown in UTC . workshops-links#M7
- [misleading][proof: MISSING] Job: Find out who gets credit for a person . see section . see steps . workshops-links#P1 . workshops-links#P1
- [misleading][proof: MISSING] Job: Share a creator's link or QR . see section . see steps . workshops-links#M10 . workshops-links#M10
- [misleading][proof: ok] Job: Point one link somewhere else until a date . see section . see steps . workshops-links#M7, expiry in UTC . workshops-links#M7
- [works][proof: MISSING] Range "24h", "7d", "30d" (segment links) . GET /admin/links?range=1, 7, 30 . console-routes.js:67-70 to console-pages.js:118 . no test exercises this control . new
- [works][proof: MISSING] Keys d, w, t, a (range) and f (filter) . GET /admin/links?range= . console.js:110 . no test exercises this control . new
- [works][proof: MISSING] "Filter" (popover, creator links) . GET /admin/links?range=&creator=<id> . console-views-more.js:80; console-routes.js:67-70 . no test exercises this control . new
- [works][proof: MISSING] Filter chip "×" (Remove filter) . GET /admin/links?range= . console-views-more.js:80 . no test exercises this control . new
- [works][proof: MISSING] Link row (opens the link sheet, data-open) . none (client) . console-views-more.js:69; console.js:47 . no test exercises this control . new
- [works][proof: MISSING] "Link templates" (header link) . GET /admin/link-templates . engine-routes.js:200 admin() . no test exercises this control . new
- [works][proof: MISSING] "Assign a creator" (link in the chain) . GET /admin/unattributed . unattributed page . no test exercises this control . new
- [works][proof: MISSING] "Clear" (link) . GET /admin/links/control . links-control-views.js:25 . no test exercises this control . new
- [works][proof: MISSING] "Previous" / "Next" (links) . GET /admin/links/control?page= . links-control-views.js:30 . no test exercises this control . new
- [works][proof: MISSING] Row checkbox and "Select all" (#lcAll) . none (client) . links-control-views.js:29; console.js:58-63 . no test exercises this control . new
- [works][proof: MISSING] Selection bar "Resume" (submit) . POST /admin/links/control/bulk/preview action=resume . links-control-views.js:34; console-links-routes.js:46-50 . no test exercises this control . new
- [works][proof: MISSING] Selection bar "Set destination" (opens lcDest sheet, "Preview") . POST /admin/links/control/bulk/preview action=destination . links-control-views.js:34-36; console-links-routes.js:46-50 . no test exercises this control . new
- [works][proof: MISSING] Selection bar "×" and sheet "Cancel" . none . console.js:62; data-close . no test exercises this control . new
- [works][proof: MISSING] Preview page "Back" (link) . GET /admin/links/control . links-control-views.js:42, :44 . no test exercises this control . new
- [works][proof: MISSING] "Back to links" (link) . GET /admin/links/control . links-control-views.js:51 . no test exercises this control . new
- [works][proof: MISSING] Job: See how links performed this week . see section . see steps . by code . new

#### [console-content.md](console-content.md) (Console: Content)

- [unwired][proof: MISSING] Way into Campaigns, Review, Campaign settings and Accounts from the console . GET /admin/campaigns and the others . none: the rail (apps/admin-portal/backend/console-shell.js:34-35) and the Content page have no link; only search results from /admin/search.json (backend/server.js:668-669) list existing campaigns and accounts . pages reachable by typed URL, or by search once a campaign or account exists . new
- [unwired][proof: MISSING] Pending posts, overdue reviews and accounts to activate as tasks . none . backend/lib/content.js:685-696 attention() is never called; console-data.js tasks has no content rows . nothing on Home, Tasks or the bell . new
- [unwired][proof: ok] Job: Run a campaign from draft to launch . see section . see steps . no entry from the console . new
- [unwired][proof: MISSING] Job: Review a submitted post and its views . see section . see steps . new: content.attention is never shown . new
- [unwired][proof: ok] Job: Activate a creator's social account . see section . see steps . no entry from the console . new
- [misleading][proof: MISSING] New panel "Add to the kit" (submit) . POST /admin/kit/new (multipart) . console.js:234-240; console-routes.js:95-107 . the Type, Platform, "Visible to creators" and "Show as a banner" fields on the new panel are ignored; only type from the menu, title, caption and file are sent . new
- [misleading][proof: MISSING] Job: Add a reel to the kit . see section . see steps . new: Type, Platform, Visible and Banner on the new panel are ignored . new
- [works][proof: MISSING] "Add content" menu: "Banner", "Reel or video", "Static image" (menu items, data-add) . none (client opens a new tile panel) . console-views-more.js:131; console.js:217 . no test exercises this control . new
- [works][proof: MISSING] New panel "Drop a video or image" (file input and drop) . none (client) . console.js:168, :229-230 . no test exercises this control . new
- [works][proof: MISSING] Filters "All", "Reels", "Images", "Hidden" (buttons) . none (client) . console-views-more.js:133; console.js:205 . no test exercises this control . new
- [works][proof: MISSING] "Search content" (search, #kq) and "/" key . none (client) . console-views-more.js:134; console.js:245-246 . no test exercises this control . new
- [works][proof: MISSING] Tile click and tile edit pencil (data-kopen, data-kedit) . none (client) . console.js:202 . no test exercises this control . new
- [works][proof: MISSING] "Edit" (panel button, #kedit) . none (client) . console.js:209 . no test exercises this control . new
- [works][proof: MISSING] Edit form "Cancel" (#kcancel) . none (client) . console.js:210 . no test exercises this control . new
- [works][proof: MISSING] "Download" (link) . GET the media file . console.js:175 . no test exercises this control . new
- [works][proof: MISSING] Panel close "×" and Escape . none (client) . console.js:208, :245 . no test exercises this control . new
- [works][proof: MISSING] Campaigns "Review posts" (link) . GET /admin/campaign-review . content-views.js:139-146 . no test exercises this control . new
- [works][proof: MISSING] Builder "Cancel" (link) . GET /admin/campaigns . content-views.js:148-199 . no test exercises this control . new
- [works][proof: MISSING] Builder "Overview" / "Settings" tabs (links) . GET /admin/campaigns/:id?tab=settings . content-views.js:148-199; server.js:712 . no test exercises this control . new
- [works][proof: MISSING] "Delete draft" (menu action with confirm) . POST /admin/campaigns/:id/delete . server.js:358-359 . no test exercises this control . new
- [works][proof: MISSING] Member "Approve" (button) . POST /admin/campaigns/:id/members/:mid/approve . server.js:361-362 to content.memberAction . no test exercises this control . new
- [works][proof: MISSING] Member "Decline" (dialog with reason) . POST /admin/campaigns/:id/members/:mid/decline . server.js:361-362 . no test exercises this control . new
- [works][proof: MISSING] Review filters "All, overdue first", "Overdue", "Flagged" (links) . GET /admin/campaign-review?overdue=1 or flagged=1 . content-views.js:201-208; server.js:714 . no test exercises this control . new
- [works][proof: MISSING] Snapshot "Verify" (form with count) . POST /admin/view-snapshots/:id/verify . server.js:365-370 to content.snapshotAction . no test exercises this control . new
- [works][proof: MISSING] Snapshot "Refuse" (dialog with note) . POST /admin/view-snapshots/:id/reject . server.js:365-370 . no test exercises this control . new
- [works][proof: MISSING] Post account link and "View evidence" (links) . GET /admin/accounts/:id, external proof . content-views.js:213, :221 . no test exercises this control . new
- [works][proof: MISSING] Settings "Read terms" (sheet) . none . content-views.js:262 . no test exercises this control . new
- [works][proof: MISSING] Settings "Cancel" (link) . GET /admin/campaign-settings . content-views.js:271 . no test exercises this control . new
- [works][proof: MISSING] Accounts filter menus "Platform", "Status", "Creator" . GET /admin/accounts?platform=&status=&creator= . accounts-views.js:32-35; server.js:718-724 . no test exercises this control . new
- [works][proof: MISSING] Accounts "Search handle or creator" (search) . GET /admin/accounts?q= . accounts-views.js:36 . no test exercises this control . new

#### [console-payouts.md](console-payouts.md) (Console: Payouts)

- [misleading][proof: ok] Actions "Export CSV" on the To pay tab . GET /admin/payouts.csv?tab=pay . backend/server.js:730-735 (anything but hold or paid falls to adminViews.payoutsCsv of hub.pendingPayouts) . the file does not match the To pay list: open payout requests are missing . new
- [misleading][proof: MISSING] Job: Export for the books . see section . see steps . new: To pay export leaves out open requests . new
- [works][proof: MISSING] Row checkbox and "Select all" (#pAll) . none (client) . console.js:125-126 . no test exercises this control . new
- [works][proof: MISSING] Row click and #pay- link from Home or Tasks . none (client) . console.js:131, :146 . no test exercises this control . new
- [works][proof: MISSING] Selection bar "Record as paid" (#pbarGo) and "×" (#pbarX) . none (client) . console-views-more.js:121; console.js:127, :130 . no test exercises this control . new
- [works][proof: MISSING] Confirm sheet "Transfer reference" and "I sent $X from my bank" (input, checkbox) . none (client gate) . console-views-more.js:116; console.js:132-133 . no test exercises this control . new
- [works][proof: MISSING] Confirm sheet "Cancel" and "×" . none . console-views-more.js:116 . no test exercises this control . new
- [works][proof: MISSING] On hold row "After review" (link) . GET /admin/commissions . console-views-more.js:107 . no test exercises this control . money#B2
- [works][proof: MISSING] Actions "Export CSV" on On hold or Paid . GET /admin/payouts.csv?tab=hold or paid . backend/server.js:733 to console-pages.js:223-230 payoutsCsv . no test exercises this control . new
- [works][proof: MISSING] Actions "Review sales" (menu link) . GET /admin/commissions . console-views-more.js:119 . no test exercises this control . new
- [works][proof: MISSING] Actions "Sales with no creator" (menu link) . GET /admin/unattributed . console-views-more.js:119 . no test exercises this control . new
- [works][proof: MISSING] Sales "held for review" banner and review state (links) . GET /admin/commissions . console-views-more.js:141-156 . no test exercises this control . new
- [works][proof: MISSING] Sales creator name (link) . GET /admin/creators/:id . console-views-more.js:141-156 . no test exercises this control . new
- [works][proof: MISSING] Job: Settle money owed back . see section . see steps . by code . new

#### [console-tasks.md](console-tasks.md) (Console: Tasks)

- [broken][proof: MISSING] Open (workflow task or alert) . GET /admin/workflows/:id . console-routes.js:142 settingsGet . 403 for member and read_only, because /admin/workflows is in the settings area . console-controls#3
- [broken][proof: MISSING] Job: Member follows a workflow task to its workflow . see steps . console-tasks.md . broken (console-controls#3). . console-controls#3
- [misleading][proof: ok] Approve (workflow approval) . POST /admin/tasks/:id/approve . workflows.js:1326 taskAction . flash says Approved even on the timed out path . console-controls#10
- [misleading][proof: ok] Job: Approve a workflow approval step . see steps . console-tasks.md . misleading (console-controls#10). . console-controls#10
- [works][proof: MISSING] Row click, j and k keys (open the row's pane) . none (client) . shared/frontend/console.js:88 . no test exercises this control . new
- [works][proof: MISSING] Approve (application row) . POST /admin/applications/:id/approve . classic applications handler, backend/server.js admin POST . no test exercises this control . new
- [works][proof: MISSING] Decline (application row) . GET /admin/applications/:id . applications detail . no test exercises this control . new
- [works][proof: MISSING] Open / Review application . GET /admin/applications/:id . applications detail . no test exercises this control . new
- [works][proof: MISSING] Assign creator (unassigned sale) . GET /admin/unattributed . console unattributed page . no test exercises this control . new
- [works][proof: MISSING] Record as paid (payout request) . GET /admin/payouts#pay-request-<id> . payouts page . no test exercises this control . new
- [works][proof: MISSING] Review payments / Review held . GET /admin/commissions . commissions page . no test exercises this control . new
- [works][proof: MISSING] Open creator (setup stuck, no payout details) . GET /admin/creators/:id . creator profile . no test exercises this control . new
- [works][proof: MISSING] Connect Google sign-in (setup row) . GET /admin/connectors/integrations . console-routes.js:152 . no test exercises this control . new
- [works][proof: MISSING] Job: Decide on a new application . see steps . console-tasks.md . works (by code). . new

#### [console-settings.md](console-settings.md) (Console: Settings)

- [misleading][proof: ok] Save changes as admin role . POST /admin/settings/save . team.authorize . 403 error toast after the button showed as usable . console-controls#9
- [misleading][proof: ok] Job: Admin tries to change settings . see steps . console-settings.md . misleading (console-controls#9). . console-controls#9
- [works][proof: MISSING] Delete question (data-qdel) with Undo . same save . saveQuestions soft delete . no test exercises this control . new
- [works][proof: MISSING] Reorder (Alt plus arrow keys, drag and drop) . same save . saveQuestions . no test exercises this control . new
- [works][proof: MISSING] Email me when someone applies (notify_applications) . POST /admin/settings/save . save . no test exercises this control . new
- [works][proof: MISSING] Email me when a connection fails (notify_connections) . POST /admin/settings/save . save . no test exercises this control . new
- [works][proof: MISSING] Registered hook auth select (ghl_registered_auth: require X-GHL-Secret or accept without) . POST /admin/settings/save . console-settings.js save . no test exercises this control . new
- [works][proof: MISSING] Send applications, approvals and sign-ups to GoHighLevel (ghl_relays switch) . POST /admin/settings/save . save . no test exercises this control . new
- [works][proof: MISSING] Connect Google sign-in (banner link, shown when Google is not set) . GET /admin/connectors/integrations . console-routes.js:152 . no test exercises this control . new
- [works][proof: MISSING] Discard (data-stx) . none (reloads snapshot) . console-admin.js Settings . no test exercises this control . new
- [works][proof: MISSING] Job: Require the GoHighLevel secret on sign-up posts . see steps . console-settings.md . works (by code). . new

#### [console-team.md](console-team.md) (Console: Team)

- [misleading][proof: ok] Team edit controls shown to admin role . the POSTs above . team.authorize . buttons render, then 403 toast . console-controls#9
- [misleading][proof: MISSING] Profile time zone, signature, notify applications, notify payouts . POST /admin/team/profile . console-routes.js:173 . saved, but nothing reads them for that person . console-controls#20
- [misleading][proof: MISSING] Job: Set my own alert preferences . see steps . console-team.md . misleading (console-controls#20). . console-controls#20
- [works][proof: MISSING] Invite people (data-tminv) . none (opens #tmInv) . console-admin.js Team . no test exercises this control . new
- [works][proof: MISSING] Change / Set it (work domain, data-domed) . none . console-admin.js . no test exercises this control . new
- [works][proof: MISSING] Search (#tmQ) . none (client filter) . console-admin.js . no test exercises this control . new
- [works][proof: MISSING] Filters Active / Invited / Deactivated (data-tf) . none (client filter) . console-admin.js . no test exercises this control . new
- [works][proof: MISSING] Resend invite (menu) . POST /admin/team/:id/resend (json) . console-routes.js:185 . no test exercises this control . new
- [works][proof: MISSING] Profile photo (PNG, JPEG, WebP, 5 MB, preview) . POST /admin/team/profile (multipart) . console-routes.js:173 . no test exercises this control . new
- [works][proof: MISSING] Profile first name, last name, phone, job title . POST /admin/team/profile . console-routes.js:173 . no test exercises this control . new
- [works][proof: MISSING] Save profile . POST /admin/team/profile . console-routes.js:173 . no test exercises this control . new
- [works][proof: MISSING] Job: Resend a lost invite . see steps . console-team.md . works (by code). . new

#### [console-connections.md](console-connections.md) (Console: Connections)

- [misleading][proof: MISSING] Claude: Create token . POST /admin/mcp-tokens/issue . backend/server.js:397 connectors.issue purpose mcp . token shown once on the old classic Connectors page (content-views.js:232), outside the console frame, with no way back but the browser . console-controls#7
- [misleading][proof: MISSING] View counts: Test, Fetch now, Issue ingest token . POST /admin/connectors/:id/test, /fetch, /tokens/issue . backend/server.js:386 . the old classic Connectors page, outside the console. The console sheets have no buttons for these, so they are only reachable from that classic page . console-controls#7
- [misleading][proof: MISSING] Token Rotate / Revoke (classic page only) . POST /admin/connector-tokens/:id/rotate or /revoke . backend/server.js:397 . rotate: classic page with the new token. revoke: redirect to Connections . console-controls#7
- [misleading][proof: MISSING] Job: Give Claude access to the platform . see steps . console-connections.md . misleading (console-controls#7). . console-controls#7
- [misleading][proof: MISSING] Job: Turn on a view count source and check it . see steps . console-connections.md . misleading (console-controls#7). . console-controls#7
- [works][proof: MISSING] Tile (Connect or Manage, Enter key too) . none (opens sheet dialog) . console.js:46 data-open . no test exercises this control . new
- [works][proof: MISSING] Claude: Copy server URL (data-copy) . none . console.js:46 . no test exercises this control . new
- [works][proof: MISSING] Claude: scope checkboxes (read scopes ticked by default) . part of the form below . apps-views.js . no test exercises this control . new
- [works][proof: MISSING] Clear the saved key checkbox (clear_<key>) . part of Save . engine-routes connectors/integrations save . no test exercises this control . new
- [works][proof: MISSING] Integration Turn on / Turn off . POST /admin/connectors/integrations/:id/enable or /disable . engine-routes.js ownerPost . no test exercises this control . new
- [works][proof: MISSING] Google: Copy redirect URI . none . console.js:46 . no test exercises this control . new
- [works][proof: MISSING] Stripe sheet (status only, no key field) . none . apps-views.js . no test exercises this control . new
- [works][proof: MISSING] View counts: key fields and Count views without review (auto_verify) . part of Save . apps-views.js . no test exercises this control . new
- [works][proof: MISSING] View counts: Save . POST /admin/connectors/:id/save . backend/server.js:386 connectors.save . no test exercises this control . new
- [works][proof: MISSING] View counts: Turn on / Turn off . POST /admin/connectors/:id/enable or /disable . backend/server.js:386 connectors.toggle . no test exercises this control . new
- [works][proof: MISSING] View counts: Disconnect . POST /admin/connectors/:id/disconnect . backend/server.js:386 connectors.disconnect . no test exercises this control . new
- [works][proof: MISSING] Sync issues: Resend all (shown when 2 or more) . POST /admin/queues/resend-all . backend/server.js:460 . no test exercises this control . new
- [works][proof: MISSING] Job: Clear GHL sync failures . see steps . console-connections.md . works (by code). . new

#### [console-workflows.md](console-workflows.md) (Console: Workflows)

- [broken][proof: MISSING] Classic save POST . POST /admin/workflows/:id/save (form) . console-workflows.js:154 catches it before engine-routes . raw JSON instead of a redirect . new
- [unwired][proof: MISSING] Rename . POST /admin/workflows/:id/rename . console-workflows.js:163 . no control calls this route . console-controls#25
- [unwired][proof: ok] Classic form page (create, append step, save, publish, pause, resume) . GET /admin/workflows?view=classic . engine-views owner('workflows') . never shown, workflow-builder.js answers every GET first with the React page . new
- [misleading][proof: ok] On/off switch (data-wfsw), with confirm when it sends, and Undo . POST /admin/workflows/:id/toggle (json) . console-workflows.js:164 . switch on, but saved draft edits are not live and the builder no longer shows Publish changes . console-controls#2
- [misleading][proof: ok] Message subject and body (data-wfm) . POST /admin/workflows/message (json, autosave) . console-workflows.js post message . saved quietly . console-controls#12
- [misleading][proof: ok] Publish changes (data-wfpub) . POST /admin/workflows/:id/toggle on, publish, confirm . console-workflows.js:164 wf.publish . "Changes are live." Button only shows when status is published, and the script never updates status after the switch, so after a resume it can stay hidden . console-controls#2
- [misleading][proof: ok] Job: Start a welcome workflow from a template . see steps . console-workflows.md . misleading (console-controls#12, the message edit is live before the workflow is on). . console-controls#12
- [misleading][proof: ok] Job: Edit a live workflow, pause it, then turn it back on . see steps . console-workflows.md . misleading (console-controls#2). . console-controls#2
- [works][proof: MISSING] New workflow (#wfNew) . none (opens #wfTpl) . console-admin.js . no test exercises this control . new
- [works][proof: MISSING] Row click (data-href) . GET /admin/workflows/:id . console-routes.js:158 . no test exercises this control . new
- [works][proof: MISSING] Merge tag buttons (data-wftag) . none (inserts text) . console-admin.js . no test exercises this control . new
- [works][proof: MISSING] Delete step (data-wfdel) with Undo . POST /save . console-workflows.js:154 . no test exercises this control . new
- [works][proof: MISSING] Test run (data-wftest) . POST /admin/workflows/:id/test (json) . console-workflows.js:154 wf.simulate . no test exercises this control . new
- [works][proof: MISSING] Tabs Flow / History (data-wftab) . none . console-admin.js . no test exercises this control . new
- [works][proof: MISSING] Open the full builder (for step types the console cannot edit) . GET /admin/workflows?id=N&view=classic . workflow-builder.js . no test exercises this control . new
- [works][proof: MISSING] Search, folder select, status segments (All, Published, Draft, Paused, Archived) . GET /admin/workflows/api . workflow-builder.js . no test exercises this control . new
- [works][proof: MISSING] Resume . POST /api/:id action resume . workflow-builder.js . no test exercises this control . new
- [works][proof: MISSING] Tabs Build, Settings, Test, History, Versions . GET /api/:id . workflow-builder.js . no test exercises this control . new
- [works][proof: MISSING] Trigger form (trigger, filters creator, workshop, first only, action, text, Save trigger) . POST save . forms.jsx TriggerForm . no test exercises this control . new
- [works][proof: MISSING] Settings tab (re-enter, stop on response, daily cap, send window hours and weekdays, goal event, notes) . POST save . forms.jsx SettingsTab . no test exercises this control . new
- [works][proof: MISSING] History filter and run detail: Skip the wait, Remove from workflow . POST /admin/workflows/api/runs/:id stop or skip . workflow-builder.js . no test exercises this control . new
- [works][proof: MISSING] Versions: Copy to draft . POST save with that version's def . Builder.jsx . no test exercises this control . new
- [works][proof: MISSING] Job: Dry run a workflow . see steps . console-workflows.md . works (by code). . new
- [works][proof: MISSING] Job: Unstick one person in a run . see steps . console-workflows.md . works (by code). . new

#### [console-parity.md](console-parity.md) (Console: Attribution parity)

- [unwired][proof: MISSING] Reaching the page from the console . GET /admin/attribution/parity . console-routes.js:55 . no console link leads here . console-controls#26
- [unwired][proof: ok] Job: Move one screen to the read API . see steps . console-parity.md . unwired for discovery (console-controls#26), works once there. . console-controls#26
- [misleading][proof: ok] Switch as admin, member or read_only . same POST . console-routes.js:83 . 403 after the switch looked usable . console-controls#9

#### [console-classic.md](console-classic.md) (Console: Classic pages)

- [unwired][proof: MISSING] Reaching Emails from the console . GET /admin/emails . affiliate-b-routes.js adminGet . crumbs say Settings, but the Settings page has no link here . new
- [unwired][proof: MISSING] Reaching the agreement from the console . GET /admin/agreement . affiliate-b-routes.js adminGet . crumbs say Settings, no Settings link here . new
- [unwired][proof: ok] Job: Publish a new creator agreement . see steps . console-classic.md . unwired (new, no console link). . new
- [unwired][proof: ok] Job: Check a system email before it goes out . see steps . console-classic.md . unwired (new, no console link). . new
- [misleading][proof: MISSING] Developer tools: Platform settings (timezone, owner alert email, business name, registration host, creator sees registrant names, privacy and terms URLs, quiet hours, Slack webhook and clear) . POST /admin/connectors/integrations/settings . engine-routes.js . flash . new
- [works][proof: MISSING] Rail: Home, Creators, Workshops, Links (to /admin/link-templates), Content, Payouts, Tasks, Preview, Settings (to /admin/connectors/integrations) . GET . admin-views.js:7 . no test exercises this control . new
- [works][proof: MISSING] Place tabs (Sessions, Funnels, HTML pages; Templates, Custom values, Attribution, Attribution parity; Content kit, Training, Announcements, Campaigns; Payouts, Unattributed sales; Apps, Workflows, Social accounts, Advanced) . GET . admin-views.js:12 SECTIONS . no test exercises this control . new
- [works][proof: MISSING] Bell and Needs you card Open . GET /admin#attention . admin-views.js:41 . no test exercises this control . new
- [works][proof: MISSING] User menu Add content . GET /admin/content#add . content page . no test exercises this control . new
- [works][proof: MISSING] Open tasks row . GET /admin/tasks . console-routes.js:69 . no test exercises this control . new
- [works][proof: MISSING] Review and resend (records not sent to GHL) . GET /admin/queues . server.js:737 . no test exercises this control . new
- [works][proof: MISSING] Change log View all (and the console Owner menu Change log, /admin?view=classic&log=all) . GET /admin?log=all#log . admin-views.js changeLog . no test exercises this control . new
- [works][proof: MISSING] Phone preview link copy . none . copyLink . no test exercises this control . new
- [works][proof: MISSING] Read terms (sheet) . none . content-views.js:262 . no test exercises this control . new
- [works][proof: MISSING] Ban scope, Fetch views every, Flag view jumps over, Save settings, Cancel . POST /admin/campaign-settings/save . content handler . no test exercises this control . new
- [works][proof: MISSING] Custom values: delete field, delete value (Before you delete preview) . POST /admin/custom-values/delete-field, /delete . engine-routes.js . no test exercises this control . new
- [works][proof: MISSING] Link templates: delete, archive . POST /admin/link-templates/:id/delete, /archive . engine-routes.js . no test exercises this control . new
- [works][proof: MISSING] Funnels: settings, move, remove step, variant, weight, draft, default . POST /admin/funnels/:id/(settings, move, remove-step, variant, weight, draft, default) . engine-routes.js . no test exercises this control . new
- [works][proof: MISSING] HTML pages: paste, resume, split . POST /admin/html-pages/:id/paste, /resume, /split . engine-routes.js . no test exercises this control . new
- [works][proof: MISSING] Developer tools: Create inbound hook; Rotate secret, Pause or Resume, Delete per hook . POST .../inbound, /:id/inbound-rotate, /inbound-pause, /inbound-resume, /inbound-delete . engine-routes.js . no test exercises this control . new
- [works][proof: MISSING] Developer tools: Suspend or Activate app, Revoke key, Rotate key . POST .../:id/suspend, /activate, /:app/revoke-key, /rotate-key . engine-routes.js . no test exercises this control . new
- [works][proof: MISSING] Developer tools: Add webhook; Rotate secret, Delete, Retry failed deliveries, Pause or Unpause . POST .../webhook, /:id/rotate, /remove, /retry, /pause, /unpause . engine-routes.js . no test exercises this control . new
- [works][proof: MISSING] Developer tools: First GHL import date, Run read-only GHL sync . POST .../sync-date, /sync . engine-routes.js . no test exercises this control . new
- [works][proof: MISSING] Job: Set up an outbound webhook for a partner . see steps . console-classic.md . works (by code). . new

### Creator web hub

#### [hub-shell.md](hub-shell.md) (Creator hub: Shell (menu, top bar, bell, palette, banners, preview))

- [broken][proof: MISSING] Photo menu "Setup" in the owner read-only view . GET `/admin/creators/<id>/view/hub/start` . backend/server.js:696 . creator-lifecycle#17 (still open) . creator-lifecycle#17
- [unwired][proof: ok] Campaign and account search, `/hub/search.json` . GET `/hub/search.json` . backend/server.js:773 . new: no hub page fetches it. The shell palette reads only `#px-data` (portal.js:41); the `data-search` hook that ui.js reads (shared/frontend/ui.js:250) is only emitted by `frame()`, which `page()` never reaches because `bridge` always sets `opts.px` (portal-views.js:125). Campaigns and accounts are not searchable . new
- [misleading][proof: ok] "Sign out" while previewing . POST `/me/signout` . backend/server.js:244-245 . new: the button is rendered because preview passes a csrf token and no `readonly` (backend/server.js:799) . new
- [misleading][proof: MISSING] Forms on the older pages inside the read-only view . whatever the form posts (not base prefixed) . apps/creator-portal/frontend/portal-legacy.css:585; portal-shell.js:71 . new: the dimming rule `.px .lg .readonly form` never matches because the shell puts `.lg` inside `.readonly`, so Settings, Links, Rules, Campaigns forms look and click as live . new
- [works][proof: MISSING] "Skip to content" (link) . `#content` anchor . apps/creator-portal/backend/portal-shell.js:63 . no test exercises it . new
- [works][proof: MISSING] "Your link /c/<slug>" chip with "Copy" (button) . client only, `data-copy` . portal-shell.js:54; apps/creator-portal/frontend/portal.js:18 . no test exercises it . new
- [works][proof: MISSING] Content kit new-piece dot (badge) . client only, localStorage `pxKit` . portal-shell.js:49; portal.js:37 . no test exercises it . new
- [works][proof: MISSING] Earnings "$x on hold" badge . none . portal-shell.js:49 (`x.hold` = `payouts.earnings().totals.pending`, apps/creator-portal/backend/portal-data.js:54) . no test exercises it . new
- [works][proof: MISSING] Workshop strip "Next workshop", countdown, "Share invite" (button) . client only, `data-copy` . portal-shell.js:55; portal.js:77 . no test exercises it . new
- [works][proof: MISSING] Menu button (phone, button) and scrim . client only, `data-menu` . portal-shell.js:64-65; portal.js:25 . no test exercises it . new
- [works][proof: MISSING] Breadcrumb "Home" (link) . GET `/hub` . portal-shell.js:58 . no test exercises it . new
- [works][proof: MISSING] "Search the kit or jump to… ⌘K" (button) and Cmd/Ctrl+K (shortcut) . client only, palette `#pal` . portal-shell.js:66, :72; portal.js:40-53 . no test exercises it . new
- [works][proof: MISSING] Palette rows (button, arrow keys, Enter) . GET the row's href, or copy . portal.js:47, :52 . no test exercises it . new
- [works][proof: MISSING] Bell rows (text) . none . portal-shell.js:31-45 . no test exercises it . new
- [works][proof: MISSING] Photo menu (button) . client only, `data-pop="tmenu"` . portal-shell.js:68, :70 . no test exercises it . new
- [works][proof: MISSING] Error page "Go back" and "Open the hub" . client `data-back`; GET `/hub` . backend/lib/portal-views.js:224; backend/server.js:831 . no test exercises it . new
- [works][proof: MISSING] Job: Find a page or a kit piece . see steps . hub-shell.md . works (by code) for pages and kit; campaigns and accounts are not searchable (search.json unwired). . new

#### [hub-login.md](hub-login.md) (Creator hub: Sign in, magic links, locked and paused states)

- [unwired][proof: MISSING] Job: Get back in after forgetting the password . see steps . hub-login.md . unwired, creator-lifecycle#20 (no self-serve reset). . creator-lifecycle#20
- [misleading][proof: MISSING] `/me` or `/start` with no token and no session . GET `/me`, `/start` . backend/server.js:812-813 . new: a signed-out creator who opens `/start` gets "Link not found" instead of being sent to `/login` . new
- [works][proof: MISSING] POST without the login cookie or CSRF . POST `/login` . backend/server.js:526 . no test exercises it . new
- [works][proof: MISSING] Hint "No password yet? ... Forgotten it? Reply to your welcome email and the team will send a new link." (text) . none . hub-views.js:50 . as text. There is no self-serve reset, creator-lifecycle#20 (still open) . creator-lifecycle#20
- [works][proof: MISSING] Session after the team resends the dashboard link . any `/hub` . backend/lib/store.js:27 (`dashboard_token_hash` binding) . no test exercises it . new

#### [hub-start.md](hub-start.md) (Creator hub: Setup (/start, /hub/start))

- [works][proof: MISSING] Step "Copy your link": "Make links for each platform" (link) . GET `/hub/links` . start-views.js:32 . no test exercises it . new
- [works][proof: MISSING] Step "Connect a social account": "Connect an account" (link) . GET `/hub/settings#accounts` . start-views.js:35 . no test exercises it . new
- [works][proof: MISSING] Step "Get the app": "Open the app" (link) . GET `/app/` . start-views.js:36; backend/server.js:248-255 . no test exercises it . new
- [works][proof: MISSING] Job: Finish the optional steps . see steps . hub-start.md . works (by code). "Your profile" needs `niche`, while the Settings niche picker writes `audience`, so a creator who picks a niche in Settings still sees the step open, creator-lifecycle#15 (still open). . creator-lifecycle#15

#### [hub-agreement.md](hub-agreement.md) (Creator hub: Creator agreement)

- [works][proof: MISSING] Print an older accepted version . GET `/hub/agreement/print?version=<v>` . backend/server.js:790-793 . No link renders it: the "Your acceptances" list has no print links . new

#### [hub-home.md](hub-home.md) (Creator hub: Home)

- [misleading][proof: ok] Home "This week" vs Results "7 days" and app month sentence . GET `/hub` . apps/creator-portal/backend/portal-data.js:63 (portal_home) . different read flags and windows from Results and the app . new
- [misleading][proof: MISSING] Gate line "Pass the rules check to unlock your links." with "Take the rules check" (link) . GET `/hub/rules` . portal-pages.js:52 . creator-lifecycle#16: links credit from day one unless the owner turns gating on (backend/lib/links.js settings) . creator-lifecycle#16
- [works][proof: MISSING] Gate line "Read and sign the creator agreement before you post." with "Open the agreement" (link) . GET `/start/` . portal-pages.js:52, :55; backend/server.js:808-815 . Reads the legacy `agreement_accepted_at` column, creator-lifecycle#10 . creator-lifecycle#10
- [works][proof: MISSING] "Mark as posted" in owner view . none . portal-pages.js:33 (`disabled` when readonly) . no test exercises it . new
- [works][proof: MISSING] "See results" (link in the week line) . GET `/hub/results` . portal-pages.js:61 . no test exercises it . new
- [works][proof: MISSING] Workshop strip countdown and "Share the invite" (button) . client only . portal-pages.js:58; portal.js:76 . no test exercises it . new
- [works][proof: MISSING] "More from the kit" tiles (links) and "See all" (link) . GET `/hub/content/<id>`, `/hub/content` . portal-pages.js:59 . no test exercises it . new
- [works][proof: MISSING] Celebrate dialog: "View earnings" (link), "Share the news" (button), "Done" (button), backdrop click . GET `/hub/payouts`; client copy; client close . portal-pages.js:37-47; portal.js:81 . Not shown at all when read flag `portal_home` is on (portal-data.js:73) . new

#### [hub-content.md](hub-content.md) (Creator hub: Content kit (kit, kit item, weekly drop, hooks, know the offer))

- [works][proof: MISSING] "Posting rules" (button) and dialog . client `data-open` . portal-pages.js:70; apps/creator-portal/frontend/portal.js:28 . no test exercises it . new
- [works][proof: MISSING] Filter "All", "Reels", "Images" (buttons) . client only . portal-pages.js:71; portal.js:56-66 . no test exercises it . new
- [works][proof: MISSING] "Search content" (input) and "/" shortcut . client only . portal-pages.js:72; portal.js:56-66 . no test exercises it . new
- [works][proof: MISSING] Item "Download image" / "Download video" (link, `download`) . GET asset URL . portal-pages.js:85 . no test exercises it . new
- [works][proof: MISSING] Item character limit line (text) . none . portal-pages.js:86 . no test exercises it . new
- [works][proof: MISSING] Drop "Show script" (details toggle, `data-more`) . client only . path-views.js:69; shared/frontend/ui.js . no test exercises it . new
- [works][proof: MISSING] Drop "Open the asset" (link, new tab) . GET asset URL . path-views.js:69 . no test exercises it . new
- [works][proof: MISSING] Hooks "Copy" per hook (button) . client only . path-views.js:75 . no test exercises it . new

#### [hub-training.md](hub-training.md) (Creator hub: Training)

- [works][proof: MISSING] Lesson title (details toggle) . client only . portal-pages.js:120 . no test exercises it . new
- [works][proof: MISSING] "Mark as not done" (form button) . POST `/hub/lessons/<id>/undo` . backend/server.js:550-551 . no test exercises it . new
- [works][proof: MISSING] Either button in owner view . none . portal-pages.js:121 (`disabled` when readonly) . no test exercises it . new

#### [hub-rules.md](hub-rules.md) (Creator hub: Rules check)

- [misleading][proof: MISSING] "Check my answers" in owner read-only view . button posts to `/hub/rules` with an empty csrf . path-views.js:48 (not disabled when `opts.readonly`) . new: the form looks and acts live. portal-legacy.css:585 dims `.px .lg .readonly form`, but the shell nests `.lg` inside `.readonly` (apps/creator-portal/backend/portal-shell.js:71), so the rule never matches . new
- [works][proof: MISSING] "Go to your links" (link, after a pass) . GET `/hub/links` . path-views.js:49 . no test exercises it . new

#### [hub-results.md](hub-results.md) (Creator hub: Results and links)

- [misleading][proof: MISSING] Results counts vs app and console . GET `/hub/results` . backend/lib/portal.js:92 (key portal_results) vs backend/lib/mobile-data.js:134 (key mobile) . read flags differ on the demo, so the same range can show different counts . new
- [works][proof: MISSING] Chart points (hover tooltip) . client only . portal-pages.js:110; apps/creator-portal/frontend/portal.js (chart tooltip) . no test exercises it . new
- [works][proof: MISSING] "Make a tracking link" (link) . GET `/hub/links` . portal-pages.js:111 . no test exercises it . new
- [works][proof: MISSING] "Copy" per tracking link (button) . client only . portal-pages.js:112 . Copies a different URL shape from Links (no sub-ID), see hub-links.md . new

#### [hub-links.md](hub-links.md) (Creator hub: Tracking links)

- [works][proof: MISSING] Locked state "Pass the rules check first" with "Take the rules check" (link) . GET `/hub/rules` . path-views.js:57 . no test exercises it . new
- [works][proof: MISSING] "Your link name is set. Ask the team if you need another change." (text) . none . portal-views.js:158 . no test exercises it . new
- [works][proof: MISSING] "QR code" per link (link, new tab) . GET `/c/<slug>[/<campaign>]/qr.svg[?sub=]` . portal-views.js:157; backend/lib/link-click.js:40-45 . no test exercises it . new
- [works][proof: MISSING] "Archive" on a link the team paused . POST `/me/links/<id>/archive` . backend/lib/links.js:211 . no test exercises it . new
- [works][proof: MISSING] "Archived" (details toggle) . client only . portal-views.js:158 . no test exercises it . new
- [works][proof: MISSING] Job: Change the link name once . see steps . hub-links.md . works (by code). . new

#### [hub-leaderboard.md](hub-leaderboard.md) (Creator hub: Leaderboard)

- [misleading][proof: MISSING] Subtitle "Ranked by partners, then sign-ups, then clicks." (text) . none . portal-pages.js:134 . new: the sort puts campaign earnings second (backend/lib/hub.js:182), so a creator with fewer sign-ups can rank above . new
- [misleading][proof: MISSING] Hero "n more to pass <name>" (text) . none . portal-pages.js:131-132 . new: the gap ignores campaign earnings, so "1 sign-up more" can be wrong when the creator above leads on earnings . new
- [works][proof: MISSING] Range tabs "30 days", "All" (links) . GET `/hub/leaderboard?range=<r>` . portal-pages.js:134; backend/lib/hub.js:173 . no test exercises it . new

#### [hub-payouts.md](hub-payouts.md) (Creator hub: Earnings (payouts))

- [misleading][proof: MISSING] Earnings headline "Ready to request" figure . GET `/hub/payouts` . apps/creator-portal/backend/portal-pages.js:145 . shows gross available while the request sheet and console profile due net out what is owed back . new
- [misleading][proof: ok] "Download CSV" (link) . GET `/me/ledger.csv` . backend/server.js:802-806; backend/lib/portal.js:59, :82 . money#P1 (still open): the link passes no range, so the file holds only the last 30 days while the page lists all time, and status is the raw database word . money#P1
- [misleading][proof: ok] Job: Keep a record . see steps . hub-payouts.md . misleading, money#P1. . money#P1
- [works][proof: MISSING] "Request payout" (button, opens sheet) . client `data-open="reqsheet"` . portal-pages.js:167; apps/creator-portal/frontend/portal.js:28 . no test exercises it . new
- [works][proof: MISSING] "Add payout details" (link in the reason line) . GET `/hub/settings#payout` . portal-pages.js:167 . no test exercises it . new
- [works][proof: MISSING] Tabs "Pending", "Ready", "Paid" with counts (links) . GET `/hub/payouts?show=<tab>` . portal-pages.js:168 . no test exercises it . new
- [works][proof: MISSING] Campaign line title (link) . GET `/hub/campaign-posts/<id>` . portal-pages.js:160 . no test exercises it . new
- [works][proof: MISSING] Payout details "Replace" / "Add" (link) . GET `/hub/settings#payout` . portal-pages.js:172 . no test exercises it . new

#### [hub-workshops.md](hub-workshops.md) (Creator hub: Workshops)

- [misleading][proof: ok] "Connected apps": "Revoke" (confirm dialog) . POST `/hub/apps/<id>/revoke` . same . new: shown for every app, including ones already revoked; pressing it again writes a fresh audit row and changes nothing a creator can see . new
- [works][proof: MISSING] Same POST before the rules check . POST `/hub/links/<id>/funnel` . backend/server.js:537 . no test exercises it . new

#### [hub-campaigns.md](hub-campaigns.md) (Creator hub: Campaigns and my posts)

- [misleading][proof: MISSING] Any of these forms in the owner read-only view . POST to `<base>/hub/...` under `/admin/creators/<id>/view` . content-views.js (actions use `base`) . new (see hub-shell.md, read-only forms stay clickable) . new
- [works][proof: MISSING] Sort "Newest" / "Highest reward" (links, when more than 2) . GET `/hub/campaigns?sort=` . content-views.js:47-60 . no test exercises it . new
- [works][proof: MISSING] "Read and accept the terms" (sheet), "I have read and accept these terms" (checkbox), "Accept" (submit) . POST `/hub/content-terms` (version, back) . backend/server.js:553-557; `content.acceptTerms` . (route by code) . new
- [works][proof: MISSING] "Join campaign" (form button) . POST `/hub/campaigns/<id>/join` . backend/server.js:558-566; `content.join` . (route by code) . new
- [works][proof: MISSING] "Apply" (dialog), "Why you are a good fit" (textarea), "Send application" (submit) . POST `/hub/campaigns/<id>/apply` . same, `content.join(..., true, pitch)` . no test exercises it . new
- [works][proof: MISSING] "Add your <platform> account" (link) . GET `/hub/settings#accounts` . content-views.js:82 . no test exercises it . new
- [works][proof: MISSING] Disabled CTAs "Opens <date>", "Closed", "Application pending", "Not open to you", "Post limit reached" . none . content-views.js `CTA` . no test exercises it . new
- [works][proof: MISSING] My posts tabs "Pending", "Approved", "Rejected" (links), "See campaigns", "Open post" . GET `/hub/campaign-posts?tab=` . content-views.js:97-114 . no test exercises it . new
- [works][proof: MISSING] "Open the post" (link, new tab) . external . content-views.js:131 . no test exercises it . new
- [works][proof: MISSING] Job: Earn from a campaign . see steps . hub-campaigns.md . works (by code). . new

#### [hub-settings.md](hub-settings.md) (Creator hub: Settings (profile, niche, connected accounts, payout details, password))

- [misleading][proof: MISSING] "Creator code" (text) . none . hub-views.js:38 . creator-lifecycle#25: the shell and Links show the slug, a different value . creator-lifecycle#25
- [misleading][proof: MISSING] Job: Pick my niche . see steps . hub-settings.md . misleading, creator-lifecycle#15 (Setup step stays open). . creator-lifecycle#15
- [works][proof: MISSING] "Your niche" (select, `data-autosubmit`) and "Save" (button), shown when there is more than one niche . POST `/hub/niche` . backend/server.js:543; backend/lib/hub.js:104 `setAudience` . with "Save". Two issues: `data-autosubmit` is only handled by shared/frontend/console.js, which the hub does not load, so changing the select alone does nothing (new); and it writes `audience`, not the `niche` that Setup "Your profile" checks, creator-lifecycle#15 (still open) . creator-lifecycle#15
- [works][proof: MISSING] "Paused by the team" (text) . none . accounts-views.js:80 . no test exercises it . new

### Mobile app

#### [app-earnings.md](app-earnings.md) (App: Earnings (tab, entry, payout request, payout, celebrate))

- [misleading][proof: ok] Payout request: "Request payout" . POST /payouts/request with Idempotency-Key . apps/mobile/src/app/payout-request.tsx:24 . back on Earnings with toast "Payout requested". The owner gets no email: the hub route calls team.notify (backend/server.js:549), the app route does not . console-controls#1
- [misleading][proof: MISSING] Payout request: subtitle under the amount . none . payout-request.tsx:44 . "Ready to request today" when can_request is false (owed balance or open request), the opposite of the state . new
- [misleading][proof: ok] Job: Request a payout . see steps . app-earnings.md . misleading. The request lands, but the owner is not alerted (console-controls#1), and the sheet subtitle reads "Ready to request today" when the creat . console-controls#1
- [works][proof: MISSING] "Add payout details" (no details on file) . app /me/payout . earnings/index.tsx:72 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Request payout" . app /payout-request . earnings/index.tsx:74 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Commission line row . app /earnings-entry?kind=sale|campaign&id= . earnings/index.tsx:87 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Post today's pick" (empty state) . app /kit/{id} or /post . earnings/index.tsx:102 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Payout history row . app /payouts/{id} . earnings/index.tsx:112 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Payout in progress" row . app /payouts/{open id} . earnings/index.tsx:124 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Results" row . app /results . earnings/index.tsx:133 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Entry: "View post" (campaign line) . app /posts/campaign/{post_id} . apps/mobile/src/app/earnings-entry.tsx:19 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Payout request: "Add payout details" . app /me/payout . payout-request.tsx:28 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Payout request: auto close . none . payout-request.tsx:31 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Celebrate: "View earnings" . app /earnings . apps/mobile/src/app/celebrate.tsx:59 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Celebrate: "Share the news", "Show the amount" switch, "Share" . OS share sheet . celebrate.tsx:61 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Celebrate: "Done" . none . celebrate.tsx:45 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Job: Check a commission . see steps . app-earnings.md . works (by code). . new

#### [app-home.md](app-home.md) (App: Home tab)

- [misleading][proof: MISSING] Avatar with streak ring . app /me . home/index.tsx:98 . Me tab. The photo never shows: /me returns no photo_url (backend/lib/mobile-data.js:63) . creator-lifecycle#23
- [misleading][proof: MISSING] "Next step" card . app route from STEP_ROUTE . home/index.tsx:80 . misleading (creator-lifecycle#7): built from the 4-step /me path, not the 8-step setup the hub and console show . creator-lifecycle#7
- [works][proof: MISSING] Bell icon "Inbox" (dot when unread) . app /notifications . apps/mobile/src/app/(tabs)/home/index.tsx:97 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Today's pick" card . app /kit/{id} . home/index.tsx:120 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Mark posted" (pick); "Where did you post it?" action sheet for an any-platform piece . POST /content/kit/{id}/posted {platform} . home/index.tsx:56 . no test drives this control through the app or its route; works . new
- [works][proof: MISSING] "This week" block . app /results . home/index.tsx:140 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Next workshop" row . app /workshop . home/index.tsx:161 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Activity "See all" . app /results . home/index.tsx:173 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "More from the kit" "See all" . app /post . home/index.tsx:180 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Kit tile (horizontal row) . app /kit/{id} . home/index.tsx:182 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Sale celebration (auto, once per unread sale notice) . app /celebrate?sale= . home/index.tsx:35 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Job: Post today's pick . see steps . app-home.md . works (by code). . new

#### [app-learn.md](app-learn.md) (App: Learn (training, lesson, offer, disclosure))

- [works][proof: MISSING] Lesson row . app /lessons/{id} . training.tsx:19 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Know the offer" row . app /offer . training.tsx:21 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Lesson: "Watch the video" . in-app browser on embed_url . apps/mobile/src/app/lessons/[id].tsx:32 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Lesson: "Mark as done" / "Undo" . POST /lessons/{id}/complete or /undo . lessons/[id].tsx:20 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Job: Finish a lesson . see steps . app-learn.md . works (by code). . new

#### [app-links.md](app-links.md) (App: Links)

- [unwired][proof: ok] QR code or Share . none . mobile-data.js:78 . no way to show a QR at a table or share from here . workshops-links#P4
- [unwired][proof: ok] Change slug . PATCH /me/slug . mobile-api.js:81 . not reachable in the app . new
- [misleading][proof: MISSING] Link status (paused, expired) . none . mobile-data.js:78 . a paused or expired link looks live . workshops-links#M8
- [works][proof: MISSING] "Take the rules check" (locked, 422) . app /onboarding/rules . links.tsx:27 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Copy link" (main) . clipboard . links.tsx:80 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Row "Copy" . clipboard . links.tsx:60 . no test drives this control through the app or its route . new

#### [app-me.md](app-me.md) (App: Me (tab, payout details, notifications, delete account, social accounts, settings))

- [broken][proof: MISSING] "Creator agreement" . app /onboarding/agreement . me/index.tsx:113 . agreement screen, whose accept button fails (see app-onboarding.md) . creator-lifecycle#1
- [broken][proof: MISSING] "Privacy policy", "Terms" . in-app browser on privacyUrl, termsUrl . me/index.tsx:115 . broken (new, by code; app.json todo says they 302) . new
- [unwired][proof: MISSING] "Contact the team" . mailto: . me/index.tsx:111 . hidden: supportEmail is empty in apps/mobile/app.json . new
- [unwired][proof: MISSING] Notifications: "Show amounts in notifications" . PUT /notification-preferences {show_amounts} . notifications.tsx:68 . unwired (new): nothing reads show_amounts; pushes never carry amounts (push.js:55) . new
- [misleading][proof: MISSING] Avatar / level ring / "Leaderboard" pill . app /leaderboard . me/index.tsx:60 . Leaderboard. No photo ever shows (/me has no photo_url) . creator-lifecycle#23
- [misleading][proof: MISSING] Notifications: topic switches (Sign-ups, Workshop attendance, Sales and commission, Payouts, Workshop reminders, Weekly drop, New creatives, From the team; Security alerts locked) . PUT /notification-preferences {topics} . notifications.tsx:28 . misleading (new): only registration, sale, setup and creative pushes exist (backend/lib/push.js:19, :57, :58, :63). The other switches have no push to turn off . new
- [misleading][proof: ok] Delete: "Type DELETE to confirm", "Delete my account", code . POST /auth/step-up {purpose:'delete_account'}, POST /account/delete {confirm, step_up_code} with Idempotency-Key . delete.tsx:45 . misleading (creator-lifecycle#5): the request is queued; no code completes the deletion . creator-lifecycle#5
- [misleading][proof: ok] Job: Delete the account . see steps . app-me.md . misleading (creator-lifecycle#5). . creator-lifecycle#5
- [misleading][proof: MISSING] Job: Choose which pushes arrive . see steps . app-me.md . misleading for topics with no push. . new
- [works][proof: MISSING] "Edit profile", name sheet, "Save" . PATCH /me {display_name} . me/index.tsx:44 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Row "Payout details" . app /me/payout . me/index.tsx:91 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Row "Social accounts" . app /me/accounts . me/index.tsx:92 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Row "Your links" . app /links . me/index.tsx:93 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Rows "Training", "Rules", "Disclosure", "Know the offer" . app /training, /onboarding/rules, /disclosure, /offer . me/index.tsx:101 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Row "Notifications" . app /me/notifications . me/index.tsx:107 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Sign out everywhere" . POST /auth/step-up, POST /auth/sign-out-everywhere . me/index.tsx:124 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Delete account" row . app /me/delete . me/index.tsx:129 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Notifications: "Open Settings" (denied) . OS settings . notifications.tsx:46 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Delete: "Request payout first" . app /earnings . delete.tsx:36 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Job: Hide from the leaderboard . see steps . app-me.md . works (by code). . new

#### [app-notifications.md](app-notifications.md) (App: Inbox (notifications))

- [misleading][proof: MISSING] "New campaign" and "Campaign application reviewed" rows . creatorarmy://campaigns/<id> . mobile-data.js:39 . the Post tab, which has no campaigns. The app does not show campaigns, yet the inbox lists every live campaign (the preferences screen hides that topic,... . new
- [misleading][proof: MISSING] Job: Act on a notice . see steps . app-notifications.md . works, except campaign rows (misleading). . new
- [works][proof: MISSING] Scroll to the end (next page) . GET /notifications?cursor= . notifications.tsx:58 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Swipe, "Mark read" . POST /notifications/read {ids} . notifications.tsx:118 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Payout marked paid" row . creatorarmy://earnings/payouts/<id> . mobile-data.js:37 . no test drives this control through the app or its route . new

#### [app-onboarding.md](app-onboarding.md) (App: Onboarding (agreement, rules, notifications))

- [broken][proof: MISSING] "Agree and continue" . POST /onboarding/agreement . agreement.tsx:49 . "Something went wrong. Try again." agreement.tsx:50 calls Object.keys(d.checklist) but the server returns consents, so it throws before any request. Even... . creator-lifecycle#1
- [broken][proof: MISSING] Job: Accept the creator agreement in the app . see steps . app-onboarding.md . broken (creator-lifecycle#1). An app-only creator cannot accept; the web /start flow is the only path. . creator-lifecycle#1
- [misleading][proof: MISSING] "Continue" (shown when accepted_at is set) . none . agreement.tsx:63 . Rules screen. accepted_at is the latest acceptance of any version (mobile-data.js:190), so a creator who must re-accept a new material version is shown... . creator-lifecycle#1
- [misleading][proof: MISSING] Progress bar "Step N of 5" . none . onboarding.tsx:11 . 5 segments for 3 screens; step 3 is the last . creator-lifecycle#16
- [misleading][proof: MISSING] "Your links are unlocked." line . none . rules.tsx:27 . says links were locked; links credit from day one unless the owner turns gating on . creator-lifecycle#16
- [works][proof: MISSING] "Read the full agreement" . none . agreement.tsx:78 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Start the check" . none . rules.tsx:54 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Continue" after a pass, or on the already-passed screen . none . rules.tsx:27 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Try again" after a fail . GET /onboarding/rules . rules.tsx:75 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Not now" . none . notifications.tsx:34 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Job: Turn on notifications . see steps . app-onboarding.md . works (by code), blocked until EAS project id is set. . new

#### [app-post.md](app-post.md) (App: Post tab and kit piece)

- [works][proof: MISSING] "Show all pieces" (empty filter) . none . post/index.tsx:90 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Kit piece: "Save the image" / "Save the video" . opens media_url . apps/mobile/src/app/kit/[id].tsx:45 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Kit piece: "Share" . OS share sheet . kit/[id].tsx:65 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Kit piece: "Too long for <platform> with your link." . none . kit/[id].tsx:60 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Job: Find a piece and post it . see steps . app-post.md . works (by code). The piece screen has no Mark posted, so a post made from here is not logged unless the creator goes back to Home and the same piece i . new

#### [app-posts.md](app-posts.md) (App: Post detail (posts/[kind]/[id]))

- [broken][proof: MISSING] Review post screen load . GET /posts/review/{id} . apps/mobile/src/app/posts/[kind]/[id].tsx:14 . load error, never the post . console-controls#27
- [broken][proof: MISSING] Review post: "Open the post" menu . opens post URL . [id].tsx:31 . never reachable, screen does not load . console-controls#27
- [broken][proof: MISSING] Job: See why a review post was rejected . see steps . app-posts.md . broken (console-controls#27). . console-controls#27
- [works][proof: MISSING] Campaign post: "Open the post" menu (open, copy) . opens post URL . [id].tsx:81 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Campaign post: "Views" field . none . [id].tsx:92 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Campaign post: "Add a screenshot" / "Change screenshot" . photo picker . [id].tsx:94 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Campaign post: "Send views" . POST /posts/campaign/{id}/views multipart {views, file} . [id].tsx:57 . no test drives this control through the app or its route; works (by code). Without a screenshot the server uses the post URL as proof (mobile-api.js:167) . new
- [works][proof: MISSING] Job: Report views on a campaign post . see steps . app-posts.md . works (by code). . new

#### [app-results.md](app-results.md) (App: Results and Leaderboard)

- [misleading][proof: MISSING] Opening Results from a link with range=90 or range=all or type= . none . deeplinks.ts:44 . 30 days, not what the link asked for . new
- [works][proof: MISSING] "Leaderboard" row ("You are #N of M") . app /leaderboard . results.tsx:81 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Leaderboard segment "30 days" / "All time" . GET /leaderboard?range= . leaderboard.tsx:13 . no test drives this control through the app or its route . new

#### [app-shell.md](app-shell.md) (App: Shell (tab bar, deep links, push, sign-out))

- [broken][proof: MISSING] Setup reminder push "Finish your setup" tapped . data deep_link: creatorarmy://onboarding . backend/lib/push.js:63 . nothing opens, the app stays where it was . new
- [broken][proof: MISSING] Job: Get a push and land on the right screen . see steps . app-shell.md . works for sign-up, sale and creative pushes; broken for the setup reminder (deep link creatorarmy://onboarding is not mapped). . new
- [unwired][proof: MISSING] Sale push arrives while the app is open (auto celebrate) . none . notifications.ts:62 . never fires . new
- [unwired][proof: MISSING] "Open the App Store" button (update screen) . itms-apps:// . _layout.tsx:45 . unwired: hidden while appStoreId is empty in app.json extra (apps/mobile/src/lib/config.ts:31) . new
- [works][proof: MISSING] Tab "Home" (native tab) . app /home . apps/mobile/src/app/(tabs)/_layout.tsx:5 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Tab "Post" . app /post . (tabs)/_layout.tsx:6 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Tab "Earnings" . app /earnings . (tabs)/_layout.tsx:7 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Tab "Me" . app /me . (tabs)/_layout.tsx:8 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Launch redirect (index) . app / . apps/mobile/src/app/index.tsx:7 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Push registration on launch (silent) . POST /api/m/v1/devices . apps/mobile/src/app/_layout.tsx:28 . no test drives this control through the app or its route; works (by code). Needs extra.eas.projectId, not set in apps/mobile/app.json (todo list), so registerDevice returns unava . new
- [works][proof: MISSING] "Sign out everywhere" (Me tab row, needs emailed code) . POST /auth/step-up then POST /auth/sign-out-everywhere . me/index.tsx:124 . no test drives this control through the app or its route . new
- [works][proof: MISSING] +not-found . any unknown path . apps/mobile/src/app/+not-found.tsx:4 . no test drives this control through the app or its route . new
- [works][proof: MISSING] /settings . app /settings . apps/mobile/src/app/settings.tsx:4 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Universal link https://<host>/m/auth?t=... . GET /.well-known/apple-app-site-association . backend/lib/engine-routes.js:312 . no test drives this control through the app or its route; works (by code), config gap creator-lifecycle#21 . new
- [works][proof: MISSING] Job: Sign out on every device . see steps . app-shell.md . works (by code). . new

#### [app-sign-in.md](app-sign-in.md) (App: Sign in (sign-in, m/auth))

- [unwired][proof: MISSING] "Apply to join" (ghost button in the email sheet) . external . sign-in.tsx:144 . only renders when the error code is not_a_creator, which the email flow never returns . new
- [misleading][proof: ok] Email field, Return key, "Send link" . POST /auth/magic-link {email} . sign-in.tsx:92 . misleading (creator-lifecycle#9): magic ignores the mail() result, so it answers 202 "a sign-in link is on its way" when email is not set up . creator-lifecycle#9
- [misleading][proof: ok] "Creator agreement" (legal line link) . GET /auth/agreement (or EXPO_PUBLIC_CREATOR_AGREEMENT_URL when set) . sign-in.tsx:68 . misleading (new): nothing is agreed at sign-in, and the agreement text is not shown . new
- [misleading][proof: ok] Job: Sign in with an email code . see steps . app-sign-in.md . works where email delivery is configured; misleading where it is not (creator-lifecycle#9). . creator-lifecycle#9
- [works][proof: MISSING] "Continue with email" . none . sign-in.tsx:125 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Apply to join" (legal line link) . external config.applyUrl . sign-in.tsx:129 . no test drives this control through the app or its route; works (by code), page not checked . new
- [works][proof: MISSING] Close sheet (swipe or X) . none . sign-in.tsx:97 . no test drives this control through the app or its route . new
- [works][proof: MISSING] m/auth: "Back to sign in" . none . m/auth.tsx:32 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Job: Sign in with the email link . see steps . app-sign-in.md . works with the env var set; otherwise the link opens the web page "Open the app and enter the six-digit code" (engine-routes.js:311), creator-lifecycl . creator-lifecycle#21

#### [app-workshop.md](app-workshop.md) (App: Workshop)

- [works][proof: MISSING] "Copy" (your link) . clipboard . workshop.tsx:47 . no test drives this control through the app or its route . new
- [works][proof: MISSING] "Share your link" . OS share sheet . workshop.tsx:56 . no test drives this control through the app or its route . new
- [works][proof: MISSING] Job: Invite people to the next workshop . see steps . app-workshop.md . works (by code). . new

### Public pages

#### [public-landing.md](public-landing.md) (Public: Landing page and static files)

- [unwired][proof: MISSING] Footer (text only, no links) . none . apps/landing/index.html:391 . no way from `/` to `/login`, and no privacy or terms link next to a form that collects personal data . new
- [unwired][proof: MISSING] Job: A returning creator signs in from the home page . see steps . see steps . unwired (new) . new
- [works][proof: MISSING] "AI DISTRIBUTION" wordmark (link) . `#top` anchor . apps/landing/index.html:278 . no test exercises this route or effect . new
- [works][proof: MISSING] "How it works" (nav link) . `#how` anchor . apps/landing/index.html:279 . no test exercises this route or effect . new
- [works][proof: MISSING] "Community" (nav link) . `#community` anchor . apps/landing/index.html:279 . no test exercises this route or effect . new
- [works][proof: MISSING] "Apply" (nav button link) . `#apply` anchor . apps/landing/index.html:279 . no test exercises this route or effect . new
- [works][proof: MISSING] "See how it works" (hero ghost link) . `#how` anchor . apps/landing/index.html:288 . no test exercises this route or effect . new
- [works][proof: MISSING] "Previous creator" (arrow button) . client only . inline script, `prev.onclick` in apps/landing/index.html (hero rail block) . no test exercises this route or effect . new
- [works][proof: MISSING] "Next creator" (arrow button) . client only . inline script, `next.onclick` . no test exercises this route or effect . new
- [works][proof: MISSING] "Show creator N" (dot buttons, one per creator in `window.CREATORS`, apps/landing/apps.js:49) . client only . inline script, `D.forEach(... goTo(i))` . no test exercises this route or effect . new
- [works][proof: MISSING] Rail ArrowLeft / ArrowRight (keyboard shortcut) and mouse drag . client only . inline script, `rail.addEventListener('keydown')`, pointer handlers . no test exercises this route or effect . new
- [works][proof: MISSING] Creator phone videos (autoplay when on screen) . `/vid/<name>.mp4` byte ranges . `staticFile` range support backend/server.js:86; `watchVideos` shared/frontend/base.js:6 . no test exercises this route or effect . new
- [works][proof: MISSING] "Apply to create" (army section button link) . `#apply` anchor . apps/landing/index.html:330 . no test exercises this route or effect . new
- [works][proof: MISSING] "Do I need a big following?" (FAQ disclosure) . native `<details>` . apps/landing/index.html FAQ section (#faq, line 378) . no test exercises this route or effect . new
- [works][proof: MISSING] "Do I have to use your content?" (FAQ disclosure) . native `<details>` . as above . no test exercises this route or effect . new
- [works][proof: MISSING] "What is a partner?" (FAQ disclosure) . native `<details>` . as above . no test exercises this route or effect . new
- [works][proof: MISSING] "When do I get paid?" (FAQ disclosure) . native `<details>` . as above . no test exercises this route or effect . new
- [works][proof: MISSING] "What are the rules?" (FAQ disclosure) . native `<details>` . as above . no test exercises this route or effect . new
- [works][proof: MISSING] "Does it cost anything to join?" (FAQ disclosure) . native `<details>` . as above . no test exercises this route or effect . new
- [other finding, on a row marked works, not counted] marketing/creators-landing/ is not in frontendRoots and is served by no route; apps/landing/index.html still carries a stale "form is not connected yet" comment . new

#### [public-apply.md](public-apply.md) (Public: Apply to create)

- [misleading][proof: MISSING] "Remove" (button on each uploaded tile) . client only . portfolio IIFE `b.onclick` . the file already uploaded stays stored on the server with nothing pointing at it . new
- [misleading][proof: MISSING] Job: Apply twice with the same email . see steps . see steps . misleading (creator-portal#1 gap, still true by code: `store.apply` inserts without a lookup, backend/lib/store.js:29) . creator-portal#1
- [works][proof: MISSING] "Where are you based?" (input `#lo`, required) . as above . as above . no test exercises this route or effect . new
- [works][proof: MISSING] "<Platform> profile link" (url input in each platform row, required) . in `platforms[].link` . client `ok()` needs `https?://`; server `url()` in `cleanApplication` . no test exercises this route or effect . new
- [works][proof: MISSING] "<Platform> audience size" (custom dropdown over a select: "Under 1k", "1k to 10k", "10k to 50k", "50k to 250k", "250k+") . in `platforms[].audience` . inline script `dd()` (ArrowUp, ArrowDown, Enter, Space, Escape, Tab, click) . no test exercises this route or effect . new
- [works][proof: MISSING] "What do you make content about?" (input `#ni`, required) . `niche` . as above . no test exercises this route or effect . new
- [works][proof: MISSING] "Who watches it?" (input `#pe`, required) . `audience` . as above . no test exercises this route or effect . new
- [works][proof: MISSING] "How often do you post?" (custom dropdown `#fq`: "Daily", "A few times a week", "Weekly", "A few times a month") . `post_frequency` . inline script `dd()` . no test exercises this route or effect . new
- [works][proof: MISSING] "On camera?" (custom dropdown `#cm`: "Yes, I talk to camera", "Sometimes", "No, voiceover or text only") . `on_camera` . inline script `dd()` . no test exercises this route or effect . new
- [works][proof: MISSING] "Links to two or three posts you are proud of" (url inputs `#l1` required, `#l2`, `#l3` optional) . `post1..post3` . client `ok()`; server joins into `best_posts` . no test exercises this route or effect . new
- [works][proof: MISSING] "Media kit or portfolio" (url input `#mk`, optional) . `media_kit` . server `url()` . no test exercises this route or effect . new
- [works][proof: MISSING] "Have you worked with brands before?" (input `#bw`, optional) . `brand_work` . server `str(…,500)` . no test exercises this route or effect . new
- [works][proof: MISSING] "Why do you want to create with us?" (textarea `#wy`, optional) . `why` . server `str(…,1500)` . no test exercises this route or effect . new
- [works][proof: MISSING] Progress bar (`#bar`) . client only . inline `prog()` . no test exercises this route or effect . new

#### [public-creator-link.md](public-creator-link.md) (Public: Creator link click (/c) and QR)

- [broken][proof: ok] Paused creator (`creators.paused_at` set by the owner) . GET . `filterReason` reason `creator_paused`; `links.destination` backend/lib/links.js:281-284 . a sign-up from that page still credits the paused creator, because the prefilled referral code is a "code" credit and `store.credit` checks only `status='active'`, not `paused_at` (backend/lib/store.js:63-75). The comment at links.js:280 says this page carries "nothing identifying the creator" . new
- [broken][proof: MISSING] Agreement missing (only when `links_require_onboarding` is on) . GET . `filterReason` reason `agreement_missing` . same prefilled code credit as the paused case . new
- [broken][proof: ok] Archived link or ended alias . GET . `filterReason` reason `link_archived` . the sign-up still credits through the prefilled code . new
- [broken][proof: ok] Paused link . GET . `filterReason` reason `link_paused` . as above . new
- [broken][proof: MISSING] Job: A paused or archived link earns nothing . see steps . see steps . broken (new) . new
- [misleading][proof: ok] GHL page destination when the owner turned GHL relays off . GET . `links.destination` reads `env.WORKSHOP_URL` with no check of `funnel_ghl_relays` (links.js:300-301) . the two entry points disagree once relays are off . new
- [misleading][proof: ok] Template link `/w/<template>/<creator code>` . GET . backend/lib/engine-routes.js:297-306, `link-templates.resolve` . skips every `link-click.js` filter (paused creator, self visit, agreement) and sets the cookies even on a repeat, so it credits where `/c` would not . new
- [works][proof: MISSING] Job: A visitor scans a creator's QR code . see steps . see steps . works (by code). See workshops-links#M10: the console sheet's QR has no `utm_medium=qr`. . workshops-links#M10

#### [public-workshop.md](public-workshop.md) (Public: Workshop invite page (/w))

- [misleading][proof: MISSING] Job: A visitor reaches `/w/<slug>` directly, with no click . see steps . see steps . misleading (new). system.test.js: "a recent registration cannot renew an expired click and direct page codes require review" posts only `creator_code` and expects review, but the real page always sends the prefilled `referral_code` as well, so that review path never happens from this page. . new
- [misleading][proof: MISSING] Job: A visitor registers when only a manual date is set . see steps . see steps . misleading (related to workshops-links#M1 and #B5) . workshops-links#M1
- [works][proof: MISSING] Open `/w?type=<type>[&session=<id>]` (page) . GET . backend/lib/engine-routes.js:307-309 . no test exercises this route or effect; (by code). `/w/?type=` (trailing slash) skips this route and ignores the type . new
- [works][proof: MISSING] "AI DISTRIBUTION" wordmark (link) . `/` . backend/lib/views.js `page` . no test exercises this route or effect . new
- [works][proof: MISSING] "Save my spot" (nav button link) . `#register` anchor . views.js `workshop` (page nav argument) . no test exercises this route or effect . new
- [works][proof: MISSING] "Save my free spot" (second call to action, "What we cover live" section) . `#register` anchor . views.js `workshop`, `cta()` . no test exercises this route or effect . new
- [works][proof: MISSING] "You are registered." (no-JS thank-you page) . response to an urlencoded POST `/api/register` . `views.thanks(session)` backend/lib/views.js . no test exercises this route or effect . new
- [works][proof: MISSING] Job: A visitor saves a spot in the next session . see steps . see steps . works (by code, fixed since workshops-links#B7) . workshops-links#B7
- [other finding, on a row marked works, not counted] a 409 from a full or closed session on /w shows "We could not save your registration. Please try again.", which will keep failing . shared/frontend/system.js:15-30 . new
- [other finding, on a row marked works, not counted] /w/?type= (trailing slash) ignores the type and falls to the plain /w page . backend/lib/engine-routes.js:307 . new
- [other finding, on a row marked works, not counted] session times show PT, ET and Sydney, not Brisbane . backend/lib/workshop-dates.js:8,21 . workshops-links#M11

#### [public-join-funnel.md](public-join-funnel.md) (Public: Creator workshop page (/j))

- [works][proof: MISSING] Hero button (template block, label from the type) . `#form` anchor or the next step . funnel-render.js block `hero` . no test exercises this route or effect . new
- [works][proof: MISSING] Countdown, FAQ and footer blocks (FAQ is native `<details>`; footer has "Privacy" and "Terms" links) . anchors and links . funnel-render.js `RENDER` . no test exercises this route or effect . new
- [works][proof: MISSING] "Get notified of the next session." (no open session; hidden `session_id=none`) . `session_id` . `form` line 97 . no test exercises this route or effect . new
- [works][proof: MISSING] Job: The chosen session fills while the visitor is on the page . see steps . see steps . works (by code, backend/engine/funnel/index.js register 409 branch) . new

#### [public-funnels.md](public-funnels.md) (Public: Block funnels (/f))

- [broken][proof: ok] "First name", "Last name", "Email", "Phone" (inputs, all required) . form fields . funnel-render.js:139-144; server `cleanRegistration` and `validRegistration` backend/lib/input.js:9-15 . the form's error banner reads `ctx.formError`, which no caller sets (only comments name it), so server validation errors never come back to the form . new
- [broken][proof: ok] "Choose a session" (radios `workshop_id`, block option `show_sessions`) . form field . funnel-render.js:145-146; sessions from `workshops.open` (engine-routes.js:325) . same error path as above . new
- [broken][proof: MISSING] Job: A visitor makes a mistake in the form . see steps . see steps . broken (new) . new
- [misleading][proof: MISSING] Paused variant . GET . `funnels.choose` funnels.js:229 skips archived and unweighted variants but not `paused_at` . (new), only if a block variant can be paused; html-pages.js:451 is the only writer of `paused_at` . new
- [works][proof: MISSING] Hero button (block) . `#form` anchor or the next step URL . funnel-render.js `hero` . no test exercises this route or effect . new
- [works][proof: MISSING] Countdown, FAQ (`<details>`) and footer "Privacy" and "Terms" links (blocks; links only when set to https) . anchors and links . funnel-render.js `RENDER`, footer line 154 . no test exercises this route or effect . new
- [works][proof: MISSING] Honeypot "Company" (hidden) . `company` . `submissionGuard` engine-routes.js:336 . no test exercises this route or effect . new
- [other finding, on a row marked works, not counted] last-step thanks after POST /f/<funnel>/<step>/register uses views.thanks() default and promises a Zoom link even when the form has no sessions . backend/lib/engine-routes.js:340, backend/lib/views.js:33 . new

#### [public-pages.md](public-pages.md) (Public: Uploaded HTML pages (/p))

- [works][proof: MISSING] Honeypot `ca_hp` filled . POST `/p/_register` . html-serve.js:248 . no test exercises this route or effect . new
- [other finding, on a row marked works, not counted] POST /p/_register last-step thanks promises a Zoom link when the funnel has no workshop type and no session was booked . backend/lib/engine-routes.js:345 . new
- [other finding, on a row marked works, not counted] /f variant choice (funnels.choose, backend/lib/funnels.js:229) compares a 0 to 99 bucket with raw weights that need not add to 100, so a split under 100 sends the rest to the last variant . new
- [other finding, on a row marked works, not counted] an error return from /p/_register does not keep the typed values . backend/lib/html-serve.js:84 . new

#### [public-sign-in.md](public-sign-in.md) (Public: Sign-in doors)

- [unwired][proof: MISSING] Forgotten password . none . none; the hint says to reply to the welcome email . (creator-portal#4, still true by code) . creator-portal#4
- [unwired][proof: MISSING] Job: A creator who forgot the password gets back in . see steps . see steps . unwired (creator-portal#4) . creator-portal#4
- [works][proof: MISSING] Mobile magic link landing `/m/auth?t=<token>` (opened on a device without the app) . GET . engine-routes.js:310-311 . no test exercises this route or effect; (by code). With the app installed and `APPLE_TEAM_ID` set, iOS opens the app instead (public-hooks.md, apple-app-site-association) . new
- [works][proof: MISSING] Job: A creator taps the email sign-in link on a phone . see steps . see steps . works (by code) . new

#### [public-hooks.md](public-hooks.md) (Public: Machine endpoints and webhooks)

- [works][proof: MISSING] SMS delivery status . POST `/hooks/sms/status` . same file, `smsStatus` . no test exercises this route or effect . new
- [works][proof: MISSING] Unsubscribe link `/u/<token>` with "Confirm unsubscribe" (button) . GET shows the page; POST opts out . engine-routes.js:266-269; `platform.outbox.readUnsubscribe` and `optOut` . no test exercises this route or effect . new
- [works][proof: MISSING] iOS universal links file . GET `/.well-known/apple-app-site-association` . engine-routes.js:312-313 (only when `APPLE_TEAM_ID` is a 10-character team id) . no test exercises this route or effect . new
- [works][proof: MISSING] Job: A recipient unsubscribes from an email . see steps . see steps . works (by code) . new
- [other finding, on a row marked works, not counted] while platform_settings ghl_registered_auth is 'open', POST /hooks/ghl/registered needs no secret and forces consent on . backend/server.js:311-322 . new (follow-up to money#B6)

