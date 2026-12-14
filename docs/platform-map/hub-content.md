# Creator hub: Content kit (kit, kit item, weekly drop, hooks, know the offer)

Purpose: the ready-to-post captions, images and videos with the creator's link built in, plus the older weekly drop, hooks and offer pages.
Who can see it: creator session, preview cookie, owner read-only view (backend/server.js:797, :696).
URL(s): `/hub/content`, `/hub/content/<id>`, `/hub/drop`, `/hub/hooks`, `/hub/offer`.

Render: kit `pages.content` (apps/creator-portal/backend/portal-pages.js:68) and `pages.item` (:76) with data from `portal-data.kit` / `piece`; drop, hooks, offer from apps/creator-portal/backend/path-views.js:72, :75, :81 through the shell bridge. Drop and hooks are reachable from the photo menu (apps/creator-portal/backend/portal-shell.js:26) and the palette only.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| "Posting rules" (button) and dialog | all hub roles | client `data-open` | portal-pages.js:70; apps/creator-portal/frontend/portal.js:28 | nothing | dialog with the disclosure rules | MISSING | works (by code) |
| Filter "All", "Reels", "Images" (buttons) | all hub roles | client only | portal-pages.js:71; portal.js:56-66 | nothing | tiles filtered in place | MISSING | works (by code) |
| "Search content" (input) and "/" shortcut | all hub roles | client only | portal-pages.js:72; portal.js:56-66 | nothing | tiles filtered by text | MISSING | works (by code) |
| Kit tiles (links) | all hub roles | GET `/hub/content/<id>` | portal-pages.js:73 | nothing | item page | tests/portal-redesign.test.js: "the content kit follows kit_position and hidden pieces stay out" | works |
| Unknown or hidden item id | creator | GET `/hub/content/<bad>` | portal-render.js (piece null) | nothing | 404 error page | tests/portal-redesign.test.js: "the content kit follows kit_position and hidden pieces stay out" | works |
| Item "Copy caption" (button) | all hub roles | client only | portal-pages.js:85; portal.js:18 | clipboard: caption with tracked link | "Copied" | tests/portal-redesign.test.js: "the Home pick shows the short link path; the copy buttons keep the full URLs" | works |
| Item "Copy link" (button) | all hub roles | client only | portal-pages.js:85 | clipboard: link with `utm_content=k<id>` | "Copied" | tests/portal-redesign.test.js: "the Home pick shows the short link path; the copy buttons keep the full URLs" | works |
| Item "Download image" / "Download video" (link, `download`) | all hub roles | GET asset URL | portal-pages.js:85 | nothing | file download | MISSING | works (by code) |
| Item "Mark as posted" (form button, platform select for "any" pieces) | creator | POST `/hub/posts` with `item`, `back=/hub/content/<id>` | backend/server.js:587; backend/lib/hub.js:268 | `creator_posts` row | back on the item, "Posted today" (disabled) | tests/portal-redesign.test.js: "Mark as posted logs once for the creator and flips to Posted today" | works |
| Item character limit line (text) | all hub roles | none | portal-pages.js:86 | nothing | "n of m characters" for the platform | MISSING | works (by code) |
| Drop "Copy script" (button) | all hub roles | client `data-copy` | path-views.js:69; shared/frontend/ui.js and portal.js both bind `data-copy` on legacy pages | clipboard | "Copied" | tests/portal.test.js: "copy buttons on the older pages point at their input, and the shared portal script copies that input's value" | works. Two handlers run on one click (portal.js and ui.js); harmless, new |
| Drop "Show script" (details toggle, `data-more`) | all hub roles | client only | path-views.js:69; shared/frontend/ui.js | nothing | script expands | MISSING | works (by code) |
| Drop "Open the asset" (link, new tab) | all hub roles | GET asset URL | path-views.js:69 | nothing | asset | MISSING | works (by code) |
| Hooks "Copy" per hook (button) | all hub roles | client only | path-views.js:75 | clipboard | "Copied" | MISSING | works (by code) |
| Know the offer (static page, no controls) | all hub roles | GET `/hub/offer` | path-views.js:81 | nothing | text | tests/portal-redesign.test.js: "creator pages never show the sale price or seat wording" | works |

## Jobs
### Post a piece from the kit
1. "Content kit" in the menu, filter or search . proof: MISSING (client filter)
2. Open a tile . proof: tests/portal-redesign.test.js: "the content kit follows kit_position and hidden pieces stay out"
3. "Copy caption", "Download image" . proof: tests/portal-redesign.test.js: "the Home pick shows the short link path; the copy buttons keep the full URLs"
4. "Mark as posted" . proof: tests/portal-redesign.test.js: "Mark as posted logs once for the creator and flips to Posted today"
Job proof: tests/portal-redesign.test.js: "Mark as posted logs once for the creator and flips to Posted today". Status: works.

### Use the weekly drop or a hook
1. Photo menu "Weekly drop" or "Hooks" . proof: tests/journeys-portal.test.js: "journey portal: every page sits on the one portal shell, the older ones included"
2. "Copy script" or "Copy" . proof: tests/portal.test.js: "copy buttons on the older pages point at their input, and the shared portal script copies that input's value"
Job proof: same. Status: works. Drop pieces carry no tracked link and no "Mark as posted", so posts from them are not counted, new.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Kit list and order | `portal-data.kit` with `kit_position`, hidden pieces dropped | App Post tab uses its own kit list (backend/lib/mobile-data.js) from the same `hub_items`. Same pieces; Home pick choice differs (see hub-home.md) |
| "New" dot on kit menu item | localStorage `pxKit` against newest item time (apps/creator-portal/frontend/portal.js:37) | Per browser only, so the app and a second browser still show it |
