# Console: Connections

Purpose: one tile per outside service (Claude, Zoom, email, Twilio, Postmark, Google sign-in, GoHighLevel, Stripe, view count sources) with keys set in a sheet, plus the GHL sync issues queue.
Who can see it: owner. Settings area, so admin views only and member and read_only get 403 (backend/lib/team.js:43 AREA_OF, team.js:59). mcp-tokens and connector-tokens paths are not in AREA_OF, so they fall to settings too.
URL(s): /admin/connectors/integrations (backend/lib/console-routes.js:152, only without ?app or ?webhook), /admin/connectors redirects there (backend/server.js:727), /admin/queues (backend/server.js:737). Page: apps/admin-portal/backend/apps-views.js connections(). Sheets open through data-open in shared/frontend/console.js:46. Key POSTs: engine-routes.js ownerPost connectors/integrations, backend/server.js:386 connectors, backend/server.js:397 tokens, backend/server.js:460 queues.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Tile (Connect or Manage, Enter key too) | owner, admin | none (opens sheet dialog) | console.js:46 data-open | nothing | the service sheet | MISSING | works (by code) |
| Sheet close (x, click outside) | owner, admin | none | console.js:48 | nothing | sheet closes | n/a | works |
| Claude: Copy server URL (data-copy) | owner | none | console.js:46 | nothing | "Copied." | MISSING | works (by code) |
| Claude: scope checkboxes (read scopes ticked by default) | owner | part of the form below | apps-views.js | nothing | ticks | MISSING | works (by code) |
| Claude: Create token | owner | POST /admin/mcp-tokens/issue | backend/server.js:397 connectors.issue purpose mcp | new MCP token with ticked scopes | token shown once on the old classic Connectors page (content-views.js:232), outside the console frame, with no way back but the browser | MISSING | misleading (console-controls#7) |
| Integration key fields (zoom, email, sms, postmark, google, ghl) and More settings | owner | part of Save | apps-views.js keyed | nothing | secrets show only "Set. Leave blank to keep it" | tests/team.test.js: "team 10: connection keys are never echoed, Disconnect removes them, and the Google tile follows the sign-in rules" | works |
| Clear the saved key checkbox (clear_<key>) | owner | part of Save | engine-routes connectors/integrations save | key removed | "Key set" badge gone | MISSING | works (by code) |
| Integration Save | owner | POST /admin/connectors/integrations/:id/save | engine-routes.js ownerPost | keys stored encrypted | Connections page with flash | tests/team.test.js: "team 10: ..." | works |
| Integration Turn on / Turn off | owner | POST /admin/connectors/integrations/:id/enable or /disable | engine-routes.js ownerPost | enabled flag | tile state Connected or Off | MISSING | works (by code) |
| Integration Disconnect (details confirm) | owner | POST /admin/connectors/integrations/:id/disconnect | engine-routes.js ownerPost | keys removed. Not shown for GoHighLevel, which returns 404 | tile back to Connect | tests/team.test.js: "team 10: ..." | works |
| Google: Copy redirect URI | owner | none | console.js:46 | nothing | "Copied." | MISSING | works (by code) |
| Get your X keys (external link, new tab) | owner | GET vendor site | apps-views.js GET map | nothing | vendor console | n/a | works |
| Stripe sheet (status only, no key field) | owner | none | apps-views.js | nothing | Webhook secret and Read key Set or Not set | MISSING | works (by code) |
| View counts: key fields and Count views without review (auto_verify) | owner | part of Save | apps-views.js | nothing | ticks | MISSING | works (by code) |
| View counts: Save | owner | POST /admin/connectors/:id/save | backend/server.js:386 connectors.save | keys and auto_verify | redirect to Connections | MISSING (tests/connectors.test.js covers the library, not the route) | works (by code) |
| View counts: Turn on / Turn off | owner | POST /admin/connectors/:id/enable or /disable | backend/server.js:386 connectors.toggle | enabled | redirect to Connections | MISSING | works (by code) |
| View counts: Disconnect | owner | POST /admin/connectors/:id/disconnect | backend/server.js:386 connectors.disconnect | keys removed | redirect to Connections | MISSING | works (by code) |
| View counts: Test, Fetch now, Issue ingest token | owner | POST /admin/connectors/:id/test, /fetch, /tokens/issue | backend/server.js:386 | test result, a fetch run, or a new ingest token | the old classic Connectors page, outside the console. The console sheets have no buttons for these, so they are only reachable from that classic page | MISSING | misleading (console-controls#7) |
| Token Rotate / Revoke (classic page only) | owner | POST /admin/connector-tokens/:id/rotate or /revoke | backend/server.js:397 | token rotated (shown once) or revoked | rotate: classic page with the new token. revoke: redirect to Connections | MISSING | misleading (console-controls#7) |
| Developer tools link | owner | GET /admin/connectors/integrations?view=classic | engine-views owner('connectors/integrations') | nothing | classic developer page, see console-classic.md | tests/engine-journey.js: "owner publishes block and uploaded pages, changes workflow status, creates integration and credits sale" | works |
| Sync issues: Credit this creator | owner | POST /admin/registrations/:id/attribute | backend/server.js:473 store.attribute | registration credited | back on /admin/queues | tests/system.test.js: "unverified registration never auto-credits and admin attribution requires CSRF" | works |
| Sync issues: Approve as seat | owner | POST /admin/payments/:id/approve | backend/server.js:476 approvePayment | one commission created | back on /admin/queues | tests/system.test.js: "unknown products need review and approval creates one commission with CSRF" | works |
| Sync issues: Resend (one row) | owner | POST /admin/(applications or registrations)/:id/resend | backend/server.js:467 ghlRelay | relay retried, result stored | back on /admin/queues | tests/system.test.js: "admin resends unrelayed applications and registrations and tracks delivery" | works |
| Sync issues: Resend all (shown when 2 or more) | owner | POST /admin/queues/resend-all | backend/server.js:460 | first 25 unrelayed rows retried | back on /admin/queues. More than 25 needs repeat presses, the page does not say so | MISSING | works (by code) |

## Jobs
### Connect Zoom (or any keyed integration)
1. (Tile) . proof: MISSING
2. (Integration key fields) . proof: tests/team.test.js: "team 10: ..."
3. (Integration Save) . proof: tests/team.test.js: "team 10: ..."
4. (Integration Turn on / Turn off) . proof: MISSING
Job proof: partial. Status: works (by code).

### Give Claude access to the platform
1. (Tile) . proof: MISSING
2. (Claude: scope checkboxes) . proof: MISSING
3. (Claude: Create token) . proof: MISSING
Job proof: MISSING. Status: misleading (console-controls#7).

### Turn on a view count source and check it
1. (View counts: Save) . proof: MISSING
2. (View counts: Turn on / Turn off) . proof: MISSING
3. (View counts: Test, Fetch now) . proof: MISSING
Job proof: MISSING. Status: misleading (console-controls#7).

### Clear GHL sync failures
1. Reach /admin/queues (only linked from the classic Home "Review and resend" row, admin-views.js:111) . proof: MISSING
2. (Sync issues: Resend all) . proof: MISSING
Job proof: MISSING. Status: works (by code).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Tile state (Connected, Off, Needs attention, Connect) | apps-views.js stateOf from integrations and connectors.list, console-routes.js:133 connectionsData | Not compared |
| Active Claude token count | apps-views.js mcp filter on revoked_at | Not compared |
| Recent events per tile (last 5) | console-routes.js:133 audit events | Not compared |
| Sync issues counts (deletions, unverified sign-ups, payments to review, not sent to GHL) | store.queues via backend/server.js:737 | Classic Home "records not sent to GHL" uses the same count (by code) |
