# Creator hub: Leaderboard

Purpose: every active creator ranked for the last 30 days or all time, with the viewer's own rank and gap to the next place.
Who can see it: creator session, preview cookie, owner read-only view (backend/server.js:797, :696). Opted-out creators show as "Hidden creator" to others.
URL(s): `/hub/leaderboard`, `/hub/leaderboard?range=30|all`.

Render: `pages.leaderboard` (apps/creator-portal/backend/portal-pages.js:128), data `hub.leaderboard(store, id, range)` with key `portal_leaderboard` (backend/lib/hub.js:172).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Range tabs "30 days", "All" (links) | all hub roles | GET `/hub/leaderboard?range=<r>` | portal-pages.js:134; backend/lib/hub.js:173 | nothing | table for that range | MISSING (only the default range is requested) | works (by code) |
| Subtitle "Ranked by partners, then sign-ups, then clicks." (text) | all hub roles | none | portal-pages.js:134 | nothing | text | MISSING | misleading, new: the sort puts campaign earnings second (backend/lib/hub.js:182), so a creator with fewer sign-ups can rank above |
| Hero "n more to pass <name>" (text) | all hub roles | none | portal-pages.js:131-132 | nothing | text | MISSING | misleading, new: the gap ignores campaign earnings, so "1 sign-up more" can be wrong when the creator above leads on earnings |
| Rows and "You" tag | all hub roles | none | portal-pages.js:135 | nothing | text | tests/hub.test.js: "lessons and settings stay with the session creator; leaderboard hides opted-out names" | works |

## Jobs
### See where I rank
1. Menu "Leaderboard", or the profile block in the menu . proof: tests/hub.test.js: "lessons and settings stay with the session creator; leaderboard hides opted-out names"
2. Switch to "All" . proof: MISSING
Job proof: tests/hub.test.js: "lessons and settings stay with the session creator; leaderboard hides opted-out names". Status: works, with the two misleading lines above.

### Hide my name from others
1. Settings, "Show me on the leaderboard" switch (see hub-settings.md) . proof: tests/hub.test.js: "lessons and settings stay with the session creator; leaderboard hides opted-out names"
Job proof: same. Status: works.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Rank, partners, sign-ups, clicks | `hub.leaderboard` key `portal_leaderboard` (backend/lib/hub.js:172-183) | App leaderboard calls the same function with key `mobile` (backend/lib/mobile-data.js:114). Same order, figures can differ while the two read flags differ |
| "of n creators" | all active creators | Agrees with app |
