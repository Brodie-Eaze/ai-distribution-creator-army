# App: Post tab and kit piece

Purpose: the content kit as a gallery, filtered by platform, with this week's drop scripts; one kit piece in full with copy, share, save and a reminder.
Who can see it: signed-in creator (`apps/mobile/src/app/_layout.tsx:55`, :57). Items are filtered to the creator's audience on the server (`backend/lib/mobile-data.js:106`, `hub.forAudience`).
URL(s): app `/post`, `/kit/{id}`. API: GET `/api/m/v1/content/kit`, `/content/drop`.

Proof keys: see `app-shell.md`. PU: `tests/push.test.js`: "new creative pushes". CK: `tests/console.test.js`: "mobile kit carries banner and the owner order" and "kit order persists and creators, the feed and mobile see it". MK: `apps/mobile/__tests__/kit.test.ts`. MR: `apps/mobile/__tests__/reminders.test.ts`.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Platform chips "All", "Instagram", ... (filter) | creator | none (client filter over GET `/content/kit`) | `apps/mobile/src/app/(tabs)/post/index.tsx:53` to :63, filter :35 | nothing | gallery for that platform plus "any" pieces; banners turn into tiles (`apps/mobile/src/components/kit.tsx` `layout`) | MK "banners become plain tiles on a platform filter" | works |
| Kit banner (full width) | creator | app `/kit/{id}` | `post/index.tsx:80` | nothing | Kit piece | CK (banner flag and owner order reach mobile) | works |
| Kit tile | creator | app `/kit/{id}` | `post/index.tsx:83` | nothing | Kit piece | MK "layout follows the server order, two to a row, banners full width" | works |
| "Show all pieces" (empty filter) | creator | none | `post/index.tsx:90`, :109 | filter reset | full gallery | MISSING | works (by code) |
| "This week" drop row, "Copy script" icon | creator | GET `/content/drop` | app `post/index.tsx:30`, :96; server `backend/lib/mobile-api.js:25` | clipboard | toast "Copied" | EJ (GET `/content/drop` 200) | works |
| Pull to refresh | creator | GET `/content/kit`, `/content/drop` | `post/index.tsx:40`; server `mobile-api.js:24`, :25, `mobile-data.js:102` | nothing | fresh gallery | EJ | works |
| Kit piece: "Save the image" / "Save the video" | creator | opens `media_url` | `apps/mobile/src/app/kit/[id].tsx:45` to :48 | nothing | the file in the browser or viewer, where the creator saves it | MISSING | works (by code) |
| Kit piece: "Remind me", time choice | creator | local notification | `kit/[id].tsx:50` to :52, `apps/mobile/src/lib/notifications.ts:86` | scheduled local notification that opens `creatorarmy://kit/<id>` | toast "Reminder set. <time>." or "Turn on notifications in Settings" | MR (times only); `remindToPost` MISSING | works (by code) |
| Kit piece: "Copy caption" | creator | none (clipboard) | `kit/[id].tsx:64`, `copy_text` from `mobile-data.js:109` | clipboard | "Copied" | PU ("copied captions open with #ad", "never disclosed twice", "every link names its creative") | works |
| Kit piece: "Share" | creator | OS share sheet | `kit/[id].tsx:65` | nothing | share sheet with the caption and link | MISSING | works (by code) |
| Kit piece: "Too long for <platform> with your link." | creator | none | `kit/[id].tsx:60`, `over_limit` `mobile-data.js:110` | nothing | warning | MISSING | works (by code) |

Not in the app although the API has it: hooks (`/content/hooks`, `mobile-api.js:26`), Mark posted on the kit piece screen (only on Home's pick), campaigns and campaign submit (removed; old links open Post, `apps/mobile/src/lib/deeplinks.ts:67`).

## Jobs
### Find a piece and post it
1. Filter by platform (client) . proof: MK
2. Open the piece . proof: MISSING
3. Copy caption or Share . proof: PU (text)
4. Save the media . proof: MISSING
Job proof: MISSING end to end. Status: works (by code). The piece screen has no Mark posted, so a post made from here is not logged unless the creator goes back to Home and the same piece is today's pick.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Gallery order | `mobile-data.js:106` (`kit_position`, then `position`, then id) | Same order as the hub kit (`portal-data.js:27`, `hub.items` and `hub.forAudience`). CK. |
| Caption text and tracked link | `mobile-data.js:107` to :109 (`#ad` added, `utm_content=k<id>`) | Same rule as the hub (`portal-data.js:15` to :21). PU. The hub kit leaves out `hook` items (`portal-data.js:28`); the app kit does not filter hooks. |
| Drop scripts | `mobile-api.js:25` | Same `hub.items('drop')` as hub Weekly drop. |
