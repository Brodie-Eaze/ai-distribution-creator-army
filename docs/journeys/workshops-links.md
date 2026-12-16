# Journey audit: Workshops and Links

Branch wire-engines, audited 14 Dec 2026. Read-only. Sources: code on this branch, the test suite (103 tests, 102 pass, 1 skipped), SELECT-only queries in a read-only transaction on creator-army-demo, and unauthenticated GETs of public demo pages. No admin or hub login was used, so no screen was clicked through in a browser.

Demo state at audit time: three Zoom sessions (1 and 2 ended, 3 scheduled for Fri 18 Dec 7:00 pm Brisbane with 61 registrants). No workshop_dates rows. No workshop_url setting. 146 registrations, 52 attended. 7 creator links, all default "main". No campaigns, aliases, link rules or link templates. 1972 counted clicks. Read API flags are on for workshops, links, home, mobile and portal home. read_api_portal_results is off.

Ranks: **broken** means the step does not do what it says. **misleading** means it works but the label, count or time tells the user something false. **polish** means a small gap.

## Journey 1: Workshops

| # | Step | Entry and code | Writes | Read next by | Hand-off |
|---|------|----------------|--------|--------------|----------|
| 1 | Owner sets workshop page URL | Classic view form, POST /admin/workshops/link, backend/server.js:333 | platform_settings.workshop_url | workshop-settings.apply copies it to env.WORKSHOP_URL every 60s (server.js:223). /w redirects there when set (server.js:579) | Yes, code and tests/workshop-dates.test.js |
| 2 | Owner adds a date | New console "Schedule a session" sheet or classic form, POST /admin/workshops/dates, server.js:334, backend/lib/workshop-settings.js:26 | workshop_dates (Brisbane +10:00, past rejected) | apply sets env.NEXT_WORKSHOP. Read by console-data.js:60, mobile-data.js:124, new console tiles | Partly. Hub Workshops page never reads it (finding B5) |
| 3 | Zoom connect and schedule session | Classic view, engine-routes.js:105-126, backend/lib/workshops.js save/schedule | workshops row, Zoom meeting via API | workshops.open() (workshops.js:461) feeds hero, hub, mobile, /w | Yes in tests/zoom.test.js. Classic view hard to reach afterwards (B1) |
| 4 | Guest registers from /w or /w/<slug> | server.js:578-582 renders views.workshop with no session id. Form posts /api/register (server.js:294) | registrations row. No workshop_registrants row, no Zoom registrant | Engine assigns session by time (engine/attribution/session.js:4-9) | No for Zoom. See B7 |
| 5 | Guest registers from /w?type=<slug> | engine-routes.js:286-288 passes w.id as workshop_id | registrations plus workshop_registrants, Zoom registrant job | Classic registrants table, Home banner, new console | Yes, tests/zoom.test.js |
| 6 | Guest registers through GHL page | /hooks/ghl/registered, server.js:303-305 | registrations only (store.register) | Engine session by time | Same gap as step 4 when Zoom is used |
| 7 | Guest registers through a funnel | engine-routes.js:318 funnels.register with registerFn | Through engine register, Zoom only if funnel step sends workshop_id | as above | Code only |
| 8 | Workflow adds contact to workshop | workflow-fx.js:25-34 | workshop_registrants via workshops.register | as above | Yes in code. Demo has no workflow using it |
| 9 | Session ends | Zoom webhook "ended", zoom.js:205-211 | workshops.status=ended, queues zoom_report jobs | workshops.importReport (workshops.js:381-425) | Yes, tests/zoom.test.js |
| 10 | Attendance import | zoom_report job, or classic "Import attendance" (engine-routes.js:126) | workshop_registrants.outcome, registrations.attended_at | Attended tab, by-creator table, creator hub results, mobile | Yes. Demo: 52 attended in both tables |
| 11 | Owner reads Workshops console | /admin/workshops, console-routes.js:58-61, console-pages.js:75-113, console-views-more.js:10-44 | nothing | | See findings B1, B2, M5, P11 |
| 12 | Creator sees next workshop in hub | hub strip portal-shell.js:55, portal-pages.js:58; /hub/workshops engine-views.js:175-181 via engine-routes.js:222-225 | nothing | | Strip yes. Workshops page Zoom only (B5) |
| 13 | Creator sees next workshop in mobile | apps/mobile/src/app/workshop.tsx, mobile-data.js:124-127 | nothing | | Yes. Copy and share of main_link work |

Public pages checked on demo: /w/ returns 200 and the form has no workshop_id field. /w/event/3.ics returns 200 with DTSTART 20261218T090000Z (correct 7 pm Brisbane). /w/event/99.ics returns 404. /admin/* and /hub/* redirect to login when signed out.

## Journey 2: Links

| # | Step | Entry and code | Writes | Read next by | Hand-off |
|---|------|----------------|--------|--------------|----------|
| 1 | Owner sets link templates | engine-routes.js:97, link-templates.js | link_templates | partnerLinks (link-templates.js:329) for hub Workshops page, /w/<slug>/<code> | Yes, tests/link-templates.test.js |
| 2 | Creator gets default link | creator approval creates creator_links main and creator_slugs | creator_links, creator_slugs | link-click.js, hub, mobile | Yes, demo 7 links, 8 live slugs |
| 3 | Creator makes a campaign link | POST /me/links, server.js:495 | creator_links (campaign) | link-click utmFor, hub list, mobile list | Yes, tests/affiliate-links.test.js |
| 4 | Creator archives or restores | server.js:495-507, links.js:212 | creator_links.archived_at, archived_by | link-click filterReason sends to link_archived | Restore broken for owner archive (B4) |
| 5 | Owner pauses, sets destination, expiry, rotates | console-links-routes.js, console-links.js update/rotate:74-85 | creator_links, creator_link_aliases, history | link-click.js destination and filters | Yes. Undo of rotate broken (B3) |
| 6 | Device rules | link_rules table only, read at links.js:276 | | link-click destination | No UI or route writes link_rules on this branch. Demo has none |
| 7 | Slug change | /me/slug and owner slug route | creator_slugs (old one retired) | resolveCreator | Yes in tests |
| 8 | Visitor clicks /c/<slug>[/<camp>] | link-click.js handle | clicks (link_id, utm_campaign) | Links console, hub, mobile, engine | Yes. Demo: every click has link_id NULL (seeded) |
| 9 | QR scan | /c/<slug>[/<camp>]/qr.svg adds utm_medium=qr | clicks | as above | Yes in tests. Demo has 0 QR clicks |
| 10 | Owner reads Links console | /admin/links, console-routes.js:64-67, console-pages.js:116-147, console-views-more.js:49-87 | nothing | | See M3, M4, M10, B6 |
| 11 | Creator reads hub Links | portal.js report:92-143, portal-views.js:155-162 | nothing | | Works on demo. Joins by utm_campaign (B6) |
| 12 | Creator reads mobile Links | apps/mobile/src/app/links.tsx, mobile-data.js:74-82, read.js:38 | nothing | | Works. Copy only, no status (M8, P4) |

## Findings

### Broken (7)

**B1. Classic Zoom screens drop the user after one click.** CONFIRMED by code.
Repro: open /admin/workshops?view=classic, click a session name or press any button (Open, Close, Cancel, Replay, Import attendance). Session links are `/admin/workshops?session=<id>` with no view=classic (apps/admin-portal/backend/engine-views.js:85) and every classic POST redirects to `/admin/workshops` plus query (backend/lib/engine-routes.js:126, 211-212). The new console takes that URL. The registrants table, Import attendance, replay and reminder panels and a just-saved draft session are no longer on screen.

**B2. Scheduled sessions vanish from the new console when full, closed or started.** FIXED by code reading, 16 Dec 2026: the page lists every scheduled session (backend/lib/console-pages.js). Not walked in the browser.
Repro: close registration on session 3 (or fill it, or let it start before the Zoom report arrives). console-pages.js:76-80 builds tiles from workshops.open() plus ended sessions, and open() needs registration_open, starts_at > now and not full (workshops.js:461-464). The session drops out of the hero and tiles and its guests fall into the next tile's window or none.

**B3. Undoing a rotation says "Change undone." but keeps the new campaign name.** CONFIRMED by code.
Repro: Links control, rotate a campaign link, press Undo on the history row. console-links.js:96-98 restores status, reason, destination and expiry only. links-control-views.js:49 shows Undo on rotation rows.

**B4. Hub Restore on an owner-archived link fails with 409.** CONFIRMED by code.
Repro: owner archives a creator's campaign link. The creator sees Restore in /hub/links (portal-views.js:159) and pressing it hits links.js:212, which refuses owner archives.

**B5. Hub Workshops page ignores dates added in the new console.** CONFIRMED by code. Still open 16 Dec 2026.
Repro: with no Zoom session open, add a date through "Schedule a session". Home, mobile and the hub strip show the date. /hub/workshops says "No open sessions" because it lists workshops.open() only (engine-routes.js:224, engine-views.js:178).

**B6. Campaign clicks are matched by name in the hub and Links console but by link_id in mobile and Links control.** CONFIRMED by code. Not seen on demo (no campaigns).
Repro: rotate a campaign link or share it with a different utm_campaign. portal.js:105-106 joins on `l.campaign = utm_campaign` so history moves to "Main link". console-pages.js:124 and 133 group by utm_campaign so a stray row appears. Mobile (read.js:38) and Links control keep the clicks on the right link. The four screens disagree.

**B7. Registering on /w or /w/<slug> never signs the guest up to the Zoom session.** FIXED locally 16 Dec 2026 (tests/landing-page.test.js, tests/link-journey.test.js). Not deployed.
Repro: open https://creator-army-demo-production.up.railway.app/w/ (session 3 is shown). The form has no workshop_id (views.js:29 adds it only when sessionId is passed, and server.js:582 passes null). /api/register then calls store.register only (engine-routes.js:227), so no workshop_registrants row and no Zoom registrant is made. The page still says "Check your email for the Zoom link." Only /w?type=<slug> (engine-routes.js:286-288) passes the session. The guest shows in the console window by time but not in the session's registrant list or Home banner count.

### Misleading (11)

**M1. "Schedule a session" says it is on Zoom but makes no Zoom session.** CONFIRMED by code. The sheet copy says "Free live workshop on Zoom" and that every link shows the date straight away (console-views-more.js:34-36). It only posts to /admin/workshops/dates.

**M2. "Copy join link" copies the registration page, not a Zoom join link.** CONFIRMED by code. console-views-more.js:16 and 38 copy env.WORKSHOP_URL. On demo WORKSHOP_URL is not set, so the button is likely hidden there.

**M3. Links range "All" is 90 days.** CONFIRMED by code. console-pages.js:116 `all: 90`. The button says All and the caption says "Last 90 days" (console-views-more.js:48, 58).

**M4. The 24h chart buckets by hour of day, not the last 24 hours.** CONFIRMED by code. console-pages.js:120-122 groups a rolling 24h by HH24, so 9 am yesterday and 9 am today never sit apart, and the last bar is labelled "Now" whatever the hour (console-views-more.js:54, 57).

**M5. Sign-up counts disagree between Home, Workshops and the All tile.** CONFIRMED by code and demo.
- Home banner counts raw workshop_registrants and shows 0 for date sessions (console-data.js:145-148).
- Workshops tiles use engine counts, which drop unattributed guests. Demo: session 1 is 21 raw vs 20 engine, session 2 is 64 vs 63.
- The All tile shows guests.length capped at 500 when selected and a session sum when not (console-pages.js:108).
- An inactive creator keeps raw sign-ups but not engine ones. Demo creator 6: 2 raw, 0 engine in 30 days.

**M6. Next workshop prefers a later Zoom session over an earlier manual date.** CONFIRMED by code. console-data.js:60-66 and mobile-data.js:124-127 take open()[0] first and fall back to NEXT_WORKSHOP only when no Zoom session is open.

**M7. Link Expires is entered in UTC while the owner works in Brisbane.** CONFIRMED by code. links-control-views.js:54 labels a datetime-local field "UTC." and the server parses it in the container zone (demo container TZ is unset, so UTC). An owner typing 5 pm gets 3 am Brisbane next day.

**M8. Hub and mobile never show a link as expired, and mobile hides paused.** CONFIRMED by code. portal.js links query has no expires_at. links.tsx shows no paused, expired or status_reason. Creators keep sharing a link that sends people to the expired page.

**M9. "Upcoming dates" lists dates up to a day old.** CONFIRMED by code. workshop-settings.js:9 uses `> now() - interval '1 day'`.

**M10. Links console rows and QR use the creator code and PUBLIC_URL, not the live slug and link host.** CONFIRMED by code. console-pages.js:131 builds `/c/${c.code}`, and the QR in the sheet (console-views-more.js:69) has no utm_medium=qr, so console QR scans count as plain clicks. Mobile main_link (mobile-data.js:11) also ignores link_host. On demo slug equals code, so it is not visible yet.

**M11. Public workshop page shows Sydney time while every other screen says Brisbane.** CONFIRMED on demo. /w/ and the .ics say "8:00 pm AEDT" for session 3. Admin, hub strip and creator invite copy say "7:00 pm Brisbane time". Both are correct, but a creator who posts "7 pm" sends people to a page that says 8 pm.

### Polish (11)

- P1. Links chain search form drops the creator filter (console-views-more.js chain form).
- P2. By-creator table has no session label, so it is unclear it covers only the shown guest list.
- P3. Guest search cannot find "Direct" guests (console.js:101-107 data-q holds name and creator only).
- P4. Mobile Links has copy only. No QR (qr_url is returned but unused) and no share.
- P5. Mobile archive and restore toast reads act.error straight after act.run and can show a stale error (links.tsx).
- P6. Link history rows do not say what changed.
- P7. Default link heading reads "slug/main".
- P8. Bulk preview sample shows the campaign only.
- P9. The 'expired' status filter in console-links.js:17-34 can never match (status never holds it) and the view does not offer it.
- P10. bulkUndo exists in console-links.js but no route calls it.
- P11. With no next session, the Workshops page shows every registration under "Guests" with no tile selected.

### Suspected (2)

- S1. Date tile windows (console-pages.js:87) start at the previous session, so registrations before the first session or after the last one fall outside every tile. Not seen on demo (21 registrations before session 1 all belong to it).
- S2. importReport (workshops.js:381-425) only updates status 'registered' rows, so a guest still 'pending' with Zoom at report time never gets an outcome. Demo has no pending rows.

## Counts

Broken 7. Misleading 11. Polish 11. Suspected 2.
