# Console design audit, 13 Dec 2026

I went through all 22 console pages on the local copy, and through the code behind them (admin-views.js, engine-views.js, apps-views.js, portal-views.js and six CSS files).

## Scores (0 to 10)

| Area | Score | What is wrong |
|---|---|---|
| Colour | 6 | 57 different hex values in hub.css. Pink means "needs attention" on Creators and is decoration elsewhere. |
| Type | 4 | 22 font sizes, including 12.5, 13.5, 14.5 and 9px. Section labels change size from page to page. |
| Spacing | 5 | 17 corner radii. Some sections sit in boxes and others are bare. |
| Components | 3 | Five ways to filter a list, seven ways to show row actions, four ways to show a status. |
| Layout | 4 | Tables scroll inside the page, so there are two scrollbars. Link templates wraps its row buttons onto a second line. |
| Motion | 5 | Every page fades in. For the first second the page looks half loaded. |
| Honesty | 4 | Every table footer says "Page 1 of 1" with dead arrows and a rows menu that does nothing. |
| Density | 5 | Some sections repeat the page name (Funnels > Funnels, Link templates > Templates). |

## The inconsistencies

### Filters (five patterns)
- Count tiles: Training (All 6, Live 6, Hidden 0) and Payouts (Requests waiting 2, Owed 3, History 5).
- Dropdown chips: Content kit (Niche, Platform, Status).
- Segmented buttons: Workflows (All, Published, Draft, Paused, Archived).
- Underlined toggle: Campaign settings ban scope.
- Show menu: Creators and Applications.

### Row actions (seven patterns)
- Actions menu: Creators.
- Two grey buttons: Applications.
- Plain words: Custom values (Edit, Delete) and Workflows (Copy, Move, Pause, Archive).
- Four filled buttons plus a stacked creator picker on a second line: Link templates.
- White Mark paid next to grey Cancel: Payouts.
- One word: Workshop dates (Remove).
- A kebab menu: Creator profile.

### Status (four patterns)
- Raw lowercase words: "active" on Link templates, "draft" on Funnels.
- A dot before the word: "Live" on Training.
- A tick before the word: "Active" on the Creator profile.
- Coloured words: the Creators list.

### Money and time
- "aud 6997.00" with no currency sign and no comma on Unattributed sales. Its Fee column has no currency at all.
- Most tables show the full date and time ("13 Dec 2026, 5:43 pm"). The new lists use "5h ago".

### Page structure
- Workshops puts its settings in boxed cards. No other page does.
- Workshops shows Add session twice. Campaigns has two header buttons. Workflows puts "+ New workflow" in the toolbar, not the header.
- Campaign settings shows "Approved" at 40px, the largest text in the console.

## Code (ponytail)

- hub.css is 1,139 lines, with override blocks appended on top of earlier ones. The .racts rules alone are restated four times.
- `ftiles`, `fmenu`, `showMenu` and the segmented buttons all do the same job: pick which rows to show.
- `pill()` is called ten times, against the no-pills rule.
- `tfoot()` draws a fake pager on every table.

## The system every page follows from now on

1. Page: Title, then one tab row, then one toolbar, then the content. The primary button sits at the top right, once.
2. Toolbar: Search on the left, then a Show menu, then the row count on the right. Export sits at the right when the page has it.
3. Sections: No boxes. A 13px grey label above a hairline. Never a label that repeats the page title.
4. Tables: The page scrolls, not the table. No pager until a list really pages.
5. Row actions: One plain button for the main action at most. Everything else goes in an Actions menu. Destructive actions ask first.
6. Status: A plain word in sentence case. White when normal, pink when it needs you, grey when inactive. No dots, ticks or pills.
7. Money: Always `$6,997.00`.
8. Time: "5h ago" in lists, with the full date when you hover. Detail pages show the full date.
9. Type: Six sizes: 12, 13, 14, 16, 22, 32. Three radii: 6, 10, 999.
10. Motion: A 150ms fade on first load, with nothing delayed past 200ms.
