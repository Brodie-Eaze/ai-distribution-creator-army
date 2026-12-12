# Spec: creator portal v2 (a console creators can operate)

Read README.md, SPEC-creator-system.md, server.js, lib/store.js, lib/views.js, system.css and test/ first. This is a Node 22 + Postgres app with no framework and one dependency (`pg`). Keep it that way: no new dependencies, no build step, server-rendered HTML with small inline progressive-enhancement JS only where needed.

## Problem
The creator pages `/me/<token>` (dashboard) and `/start/<token>` (onboarding) are read-only and dark. Creators cannot control anything. Rebuild the dashboard into an operable console and restyle both creator pages. Do not change the admin pages, the public marketing page (index.html, base.*, apps.*), the Stripe/GHL hooks, the commission rules, or the token/session model, except where this spec says so.

## Auth (keep)
Creators reach the portal through the existing private-token links that set the signed `ca_creator` cookie. Every new route below requires that session (same check the current `/me` and `/start` use) and returns 404 otherwise. Every POST needs a CSRF token tied to the creator session (reuse the `privacy.csrf` helper pattern the admin uses) and must be rejected (403) without it. All data is scoped to the session's creator id; never accept a creator id from the request.

## Features

1. Tracking links (new table via a new migration `db/migrations/003-portal.sql`):
   `creator_links(id bigserial pk, creator_id bigint not null references creators(id), label text not null, source text not null, campaign text not null, archived_at timestamptz, created_at timestamptz not null default now(), unique(creator_id, campaign))`.
   - Create: form with Label (required, 1 to 60 chars, trimmed) and Platform (select: instagram, tiktok, youtube, facebook, linkedin, x, email, other). Campaign = slug of label (lowercase a-z0-9 and hyphens, max 40); on collision append -2, -3 ...
   - The link shown is `${PUBLIC_URL}/c/${code}?utm_source=${source}&utm_campaign=${campaign}`. The existing `/c/` route already stores utm params on the click; confirm it keeps `utm_source` and `utm_campaign` and fix it if not.
   - Archive and restore (POST). Archived links still count in stats, are listed in a collapsed "Archived" group, and still redirect.
   - Max 50 active links per creator (409 with a clear message past that).
   - Each link row has a copy button (clipboard via inline JS, falls back to a selectable input).
   - The plain creator link always shows first as "Main link".

2. Period control: `?range=7|30|90|all` (default 30). One control at the top as a segmented set of links. Every number, table, chart and feed below follows the range. Invalid values fall back to 30.

3. Headline numbers for the range: link clicks, workshop registrations, attended, partners started, commission earned, commission pending, commission paid. Each shows the value for the range and the change against the previous period of the same length (omit the change for `all`). Reuse `groupedMetrics` where possible.

4. Per-link performance table: one row per tracking link plus "Main link" (clicks with no utm_campaign) with columns Clicks, Registrations, Attended, Partners, Commission earned, Conversion (registrations / clicks, shown as a percentage, "0%" when no clicks). Attribution: a click belongs to a link by `utm_campaign`. A registration belongs to the link of the most recent click by the same `cookie_id` at or before the registration time. A partner and its commission belong to the link of the registration whose `email_hmac` matches the payment, falling back to "Main link" when none. Sortable by any column via `?sort=<col>&dir=asc|desc` links (server-side).

5. Per-platform table: same columns grouped by `utm_source` ("Direct" when empty).

6. Daily chart: clicks and registrations per day across the range (cap `all` at the last 365 days) as an inline SVG bar/line chart drawn server-side, with axis labels and a plain-text table fallback for screen readers. No chart library.

7. Commission ledger: every commission row for this creator in the range: date, partner reference (`Partner ` + first 6 chars of a hash of the payment id; never show email, name or any customer data), gross collected, net after fees, commission, status (pending, paid, reversed, clawback owed). Filter by status via `?status=`. Totals row. Download as CSV at `/me/ledger.csv?range=...` (same scoping, same columns, no PII).

8. Activity feed: the latest 30 events in the range, newest first: "Click from <platform> on <link label>", "Workshop registration from <link label>", "Attended the workshop", "Partner started", "Commission paid". No PII. Relative time plus exact time on hover (`title`).

9. Settings panel: change display name (1 to 60 chars, stored encrypted the same way as now); "Sign out on this device" (clears `ca_creator`). Show the creator code read-only.

10. Onboarding page `/start/`: keep its steps and logic; restyle only, and add a link to the console.

## Style (house style, mandatory)
Light paper background (#f7f6f2 or similar), navy text (#0b1b33), light blue (#3b82f6 family) only for borders, fills, chart marks and focus rings, never for body text. Inter (system fallback). Dense command-center layout: a top bar with the AI Distribution wordmark and nav (Console, Getting started, Settings), then sections in cards with hairline borders. Buttons: silver face, soft shadow, lift and soft glow on hover, pressed look on active. No icons, no emoji, no dot bullets, no pill-shaped eyebrow labels, no gradients or radial blobs. Tables are compact with right-aligned numbers and tabular figures. Must work at 375px wide (tables scroll horizontally inside their card). Visible keyboard focus. Put the styles in a new `portal.css` served like `system.css`; do not edit base.css or apps.css.

Copy rules for every UI string: plain spoken English, short, no em or en dashes, no income or results claims, no hype.

## Tests (must pass: `npm test`)
Add tests to the existing suite (it spins up a local Postgres the same way the current tests do) covering: link create, slug collision suffix, validation (empty label, bad platform, over 50), archive/restore, CSRF required on every new POST, another creator's link id cannot be archived (404), range parsing and fallback, per-link attribution (click -> registration -> payment lands on the right link, untagged lands on Main link), ledger CSV contains no email and only this creator's rows, settings name change, sign-out clears the cookie. All existing tests must still pass.

## Done when
- `npm test` passes with the new tests.
- `node server.js` boots and the migration applies on a fresh database and on one already at migration 002.
- A short note appended to README.md listing the new routes.
Do not deploy, do not touch any .env, do not add secrets.
