# Spec: Creator Hub v3 (members area + owner control console)

Read README.md, SPEC-creator-system.md, SPEC-creator-portal.md, server.js, lib/*.js, system.css, portal.css, base.css, index.html and test/ first. Node 22 + Postgres, no framework, one dependency (`pg`). Keep it that way: no new dependencies, no build step, server-rendered HTML, small inline JS only with the existing CSP nonce pattern. All existing behaviour (attribution, commissions, Stripe/GHL hooks, application flow, onboarding checklist, existing tests) must keep working.

The owner rejected v2 (`/me`) as a plain stats page. v3 turns it into a branded members area creators log into, and turns `/admin` into a console where the owner controls everything.

## 1. Brand (both creator area and admin)
Match the public site (index.html + base.css): near-black background, white and soft grey text, purple glow accents (read the exact colours, gradients and fonts from base.css/system.css and reuse them), wordmark "AI DISTRIBUTION" top left, light (300 to 500) large headlines with the purple gradient word like the current `/start` page. Dense and calm, never noisy. No icons, no emoji, no pill eyebrow labels, no dot bullets. Buttons: lifted look (subtle face, soft shadow, glow and lift on hover, pressed on active). Tables compact with tabular figures. Must work at 375px. Visible focus. Replace portal.css with `hub.css`; keep base.css untouched.

## 2. Creator login
- Creators keep the private token links (they still work and set the session).
- New: on first visit through a token link, if no password is set, show a "Set a password" step at the top of the hub (min 10 chars, confirm field). Store `password_hash` on creators using node:crypto scrypt with a per-user random salt (format `scrypt$N$r$p$salt$hash`), constant-time compare.
- `/login` page: email + password. Look up the creator by the HMAC of the lowercased email from their application (add `email_hmac` to creators in the migration and backfill it from the decrypted application payload at approve time and in the migration via a startup backfill in JS, since SQL cannot decrypt). Rate limit login per IP and per email (reuse rateLimiter). Generic error message. On success set the existing signed `ca_creator` session.
- `/logout` clears the session.
- Owner can trigger "reset password" for a creator in admin (clears password_hash and reissues links via the existing reissue path).

## 3. Creator hub (all behind the creator session, CSRF on every POST, scoped to session creator)
Top nav: Home, Content, Training, Leaderboard, Results, Payouts, Settings. Each its own route under `/hub/...`; `/me` and `/me/<token>` redirect to `/hub` (token still logs in).
- **Home** `/hub`: welcome line with display name, their main link with copy, pinned announcements from the owner (newest first), "next workshop" block showing `NEXT_WORKSHOP` env text if set (else hidden), onboarding progress (reuse the `/start` checklist state with a link to finish it), headline numbers for last 30 days.
- **Content** `/hub/content`: the content kit. Items the owner manages in admin: title, platform (instagram, tiktok, youtube, facebook, linkedin, x, any), type (caption, video script, hook, story, email), body text, optional image URL. Creators filter by platform and type, see the full text, and press Copy. Each item shows a "Copy with my link" button that copies the body with their main link appended. Always show the disclosure reminder from content/disclosure.md at the top.
- **Training** `/hub/training`: lessons the owner manages: title, section, order, body (markdown subset: headings, paragraphs, lists, bold, links; write a tiny safe renderer that escapes everything else), optional video URL (YouTube, Loom or Vimeo only, rendered as an iframe with the provider's embed URL; extend CSP frame-src for exactly those hosts on hub pages only). Creators can mark a lesson complete (stored per creator); show progress per section.
- **Leaderboard** `/hub/leaderboard`: ranking of active creators by workshop registrations and by partners started, switchable 30 days / all time. Show display name only, never contact details. Creators can opt out in Settings ("Show me on the leaderboard", default on); opted-out creators appear to others as "Hidden creator" and still see their own rank.
- **Results** `/hub/results`: everything from v2 (tracking links create/archive/restore, range control, per-link and per-platform tables, daily chart, activity feed). Move it here unchanged except styling.
- **Payouts** `/hub/payouts`: the v2 commission ledger with filters and CSV, plus totals: earned, pending, paid, clawback owed.
- **Settings** `/hub/settings`: display name, change password (needs current password), leaderboard visibility, sign out.

## 4. Owner console `/admin` (behind existing admin auth, CSRF on every POST)
Restyle and restructure into tabs: Overview, Applications, Creators, Content, Training, Announcements, Payouts, Review queues.
- **Overview**: counts for 7/30 days: applications, approved creators, clicks, registrations, attended, partners, commission pending, commission paid; top 10 creators by registrations.
- **Applications**: existing approve/decline, as a table with the platform links and details.
- **Creators**: sortable table of every creator (name, code, status, clicks, registrations, partners, earned, pending, last activity). Search by name or code. Row opens `/admin/creators/<id>`: their full stats (reuse the report), their tracking links (owner can archive/restore), edit display name, deactivate/reactivate, reissue links, reset password, add a private note (owner only), and impersonate-view (opens their hub read-only in a new tab via a signed short-lived admin-view session; no POSTs allowed in that mode).
- **Content**, **Training**, **Announcements**: create, edit, reorder, publish/unpublish, delete (soft delete) the items in sections 3. Announcements: title, body, pinned flag, publish date.
- **Payouts**: per creator pending commission by currency; "Mark paid" per creator (marks all their pending commissions paid with paid_at, existing logic if present, else add it), with a confirm step. Export pending payouts CSV. No money moves; this only records.
- **Review queues**: the existing unverified registrations, payments needing review, unrelayed rows.
- Every owner write goes into an `admin_audit` table (ts, action, target, detail json without PII) shown at the bottom of Overview (latest 50).

## 5. Data
New migration `db/migrations/004-hub.sql`: creators.password_hash, creators.email_hmac (+ index), creators.leaderboard_visible bool default true, creators.owner_note_enc text; tables content_items, lessons, lesson_progress(creator_id, lesson_id, completed_at, pk both), announcements, admin_audit. Owner notes encrypted with the existing privacy.encrypt.

## 6. Starter content (seed on first boot only when the tables are empty)
Write 12 content items and 6 lessons and 1 pinned welcome announcement. Use ONLY facts found in index.html, content/disclosure.md and content/agreement.md: the free live workshop on Zoom about becoming an AI Distribution partner, the AI agents named on the page, the find/close/deliver model, the 90-day tracking window, 5% of cash collected net of fees. Rules for every line of copy: plain spoken English, short sentences, no em or en dashes, no income or results claims, no "millionaire", no promises, no urgency or deadlines, no hype words (game-changer, unlock, seamless, delve, revolutionary). Captions must tell people it is a free live workshop and ask them to save a seat through the link. Lessons: "How your link works", "Posting rules and disclosure", "What happens at the workshop", "Writing hooks that are true", "Using tracking links per post", "How and when you get paid" (say payouts are made by the owner by hand and recorded in Payouts; do not invent a schedule).

## 7. Tests (`npm test` must pass, existing + new)
Password set/login/logout, wrong password generic error, login rate limit, scrypt format; hub routes 404 without session; CSRF on every new POST; creator cannot read or edit another creator's data; leaderboard hides opted-out names and never includes email/phone; markdown renderer escapes HTML and script; video URL whitelist; admin content CRUD + audit rows; impersonate-view rejects POSTs; mark-paid records paid_at and only for that creator; seed runs once; migration 004 on fresh DB and on DB at 003.

## Done when
`npm test` passes; `node server.js` boots on a fresh DB; README lists new routes and env (`NEXT_WORKSHOP`). Do not deploy, do not touch secrets or .env.
