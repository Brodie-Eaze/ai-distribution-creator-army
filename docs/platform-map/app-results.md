# App: Results and Leaderboard

Purpose: clicks, sign-ups and partners for 7 or 30 days with chart, links, platforms, top post and activity; the creator leaderboard for 30 days or all time.
Who can see it: signed-in creator (`apps/mobile/src/app/_layout.tsx:55`). Leaderboard hides opted-out names (`backend/lib/hub.js:172`).
URL(s): app `/results?range=`, `/leaderboard`. Deep links `creatorarmy://earnings/results?range=7|30|90|all&type=` (`apps/mobile/src/lib/deeplinks.ts:41` to :46). API: GET `/api/m/v1/results?range=7|30`, `/home`, `/leaderboard?range=30|all`.

Proof keys: see `app-shell.md`. TA: `tests/tracking-accuracy.test.js`: "one scenario, one answer: console, portal, mobile and the leaderboard show identical figures for the same creator and period". RC: `tests/attribution-read-cutover.test.js`: "mobile API: results, leaderboard, links, kit stats and home counts carry no money (T-K3, T-K5, T-K8)".

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Results load and pull to refresh | creator | GET `/results?range=7|30`, GET `/home` | app `apps/mobile/src/app/results.tsx:30`, :32; server `backend/lib/mobile-api.js:42`, `backend/lib/mobile-data.js:134` | nothing | sentence, totals vs previous period, area chart, by link, by platform, top post, recent activity, rank row; "No clicks yet" when zero | EJ, TA, RC | works |
| Segment "7 days" / "30 days" | creator | GET `/results?range=` | `results.tsx:40` | nothing | figures for that window | TA (7 and 30 days) | works |
| Opening Results from a link with `range=90` or `range=all` or `type=` | creator | none | `deeplinks.ts:44`, :45 pass them; `results.tsx:29` keeps only `7`, else 30, and ignores `type` | nothing | 30 days, not what the link asked for | MISSING | misleading (new) |
| "Leaderboard" row ("You are #N of M") | creator | app `/leaderboard` | `results.tsx:81` | nothing | Leaderboard | MISSING | works (by code) |
| Leaderboard load | creator | GET `/leaderboard?range=30|all` | app `apps/mobile/src/app/leaderboard.tsx:9`; server `mobile-api.js:43`, `mobile-data.js:114`, `hub.leaderboard` key `mobile` | nothing | top 50 plus the creator, "#N name (you)", sales, sign-ups, clicks | EJ, TA ("the leaderboard"), RC | works |
| Leaderboard segment "30 days" / "All time" | creator | GET `/leaderboard?range=` | `leaderboard.tsx:13` | nothing | board for that range | MISSING | works (by code) |

## Jobs
### See which link or platform works
1. Earnings or Home, Results . proof: MISSING
2. Pick 7 or 30 days, read By link and By platform . proof: TA
Job proof: TA. Status: works.

### See my rank
1. Results, Leaderboard row, or Me, Leaderboard . proof: MISSING
2. Switch to All time . proof: MISSING
Job proof: TA covers the 30-day board figures. Status: works.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Clicks, sign-ups, partners, previous period, daily chart | `mobile-data.js:135` (`portal.report` key `mobile`), :145 | Hub Results uses `portal.report` with its own key. TA proves the console, portal, mobile and leaderboard agree for the same period. |
| By link and by platform | `mobile-data.js:144`, :146 | Same `portal.report` rows. Counts only on the read API (`mobile-data.js:144`); RC proves no money keys. |
| Top post | `mobile-data.js:137` to :141 (sales, then sign-ups, then clicks) | The hub picks the same way in its results page (`creativeStats`). Not asserted by a test. |
| Rank "You are #N of M" | `/home` `rank` (`mobile-data.js:131`, `hub.leaderboard` 30 days) | Same as the hub header rank (`apps/creator-portal/backend/portal-data.js:52`). Read-API flag differs: app key `mobile`, hub `portal_leaderboard` (`hub.js:172`). |
| Leaderboard rows | `mobile-data.js:116` | Same `hub.leaderboard` the hub board uses. TA asserts the board figure. |
