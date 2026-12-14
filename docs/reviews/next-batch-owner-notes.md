# Next batch: owner notes from 14 Dec (Home, Content, Payouts)

Depth over breadth. No new features. Fix meaning, wiring and design of what exists.

## Home hero
- Funnel mixes windows: "0 attended" when no session ran in the window while partners > 0. Count each stage correctly; when no session ran in the window, show that instead of 0.
- Every figure links to its filtered page (clicks > Links, sign-ups > guests, attended > session, partners > Sales).
- Read from the attribution read API, same figures as Workshops, Links, Sales.
- Remove the empty gap between the hero and the sales timeline.

## Content tiles
- "posted0 clicks": missing gap between the posted part and the counts on every tile.
- Read API kit stats show 0 clicks and 0 sign-ups for posted pieces: the engine does not attribute clicks to kit items (k<id> tag). Wire it in the engine; test tile = creator view = parity.
- Unposted pieces: show only "Not posted yet", no zero counts.

## Payouts
- Delete the Actions button (move any action that must exist to where it belongs, e.g. per-row or the bulk bar).
- Redesign the "To pay" hero; drop the faces next to the amount.
- Calendar (keep it, owner loves it): it is a rolling next-14-days view built from each commission's payable date (sale + 14-day hold), so nothing can land past day 14. Prove it works all year: Brisbane dates, month and year rollover (Dec to Jan), DST irrelevance, empty days, many creators on one day. Tests for each.
- Commission settings: there is no place to see or set the rate, window and hold. Add one clear owner-only place (Settings > Commission) backed by the versioned terms: shows current 5% of net, 90-day window, 14-day hold; a change creates a new version with an effective date and never rewrites past commissions; per-creator overrides (creator_rate_changes) visible on the creator profile. Audit logged.
- Row bugs: the "Cancel" control inside the Requested cell renders as a grey highlighted block; "For sale" text truncates; "Payable commission" / "Payable now" filler text says nothing; a creator with no bank details is shown "Ready to pay" and can be selected for payment: block or flag it clearly.

## Workshops
- Delete the Actions button; any action that must exist lives on the session it acts on.
- One clear structure: the date strip is the session picker, the hero shows the selected session (not always "next"), so hero and tiles stop repeating each other.
- Hero meta line: "Brisbane time · Zoom ready · 61 sign-ups" renders as underlined links; make them plain text or real, clearly styled links that go somewhere.
- The "ALL · DATES" tile reads as a broken tile; redesign how "every session" is chosen.
- Session actions row (Move this session, GHL values, Registrants and Zoom) is broken layout: it wraps into the guest filter row and pushes search to the far right. Put session actions with the selected session; tabs and search on one aligned row.
- "GHL values": GHL is kept separate and read only. Remove it unless it only reads; if it stays, label what it shows.
- "Schedule a session" adds a date only (audit finding); its label must say exactly what it does.
- Remove the large empty gap between hero and guests.

## All pages
- Remove every "Actions" dropdown in the console (Workshops, Payouts, Applications, Workflows, creator profile, any other). Each action that must exist moves next to the thing it acts on (the selected session, the row, the bulk selection bar) with a clear label; anything nobody needs is deleted. Test that no page renders an Actions menu.

## Links
- Header controls are three different styles (Control and Link templates as buttons, Attribution parity as plain text). Make them one consistent set of tabs or links; parity stays owner-only.
- Filter button sits alone on its own row. Put it on the same row as the 24h/7d/30d/All range.
- Check the sign-ups figure matches the selected window: "146 workshop sign-ups" equals the all-sessions total, so it may be all-time while the clicks are 30 days. One window for every figure on the page; test it per range.
- Large empty gap between the summary line and the chart. Remove it.
- Chart: the date axis sits below a divider, detached from the chart. Attach it. Add hover values per day.
- Chart: the last point drops sharply because today is a partial day. Mark today as partial or leave it out, so it doesn't read as a crash.
- Every link in the table: row opens that link's detail; figures come from the same source as the hero (test sum of rows = hero).
