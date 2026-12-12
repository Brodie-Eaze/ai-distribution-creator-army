# Whop design tokens and component spec

Captured 12 Dec 2026 from the logged-in Whop web app (dark theme, `html.frosted-ui.dark`) with computed styles read live in Chrome. Viewport during capture: 846 x 997 CSS px, so the main column sits at its narrow breakpoint (content max-width 1200px with a 420px right column at container width 960px and up). Screenshots: `/private/tmp/claude-501/s/463077942370/scratchpad/whop-look/whop-*.png` (customer names and emails painted out of `whop-biz-users.png`).

Whop's UI kit is **Frosted UI** (Radix Themes fork). Class prefixes: `fui-Button`, `fui-Text`, `fui-BaseTabsTrigger`, `fui-AvatarRoot`. Tailwind utilities sit on top.

## 1. Token table (exact computed values)

### Colour: gray scale (dark)
| Token | Value | Used for |
|---|---|---|
| `--gray-1` / `--color-background` | `#111111` | page bg, top bar bg, rail bg, sticky table footer |
| `--gray-2` / `--color-panel-solid` | `#191919` | task cards, modal, filter buttons, header action buttons |
| `--gray-3` | `#222222` | table row divider (`border-bottom 1px rgb(34,34,34)`), icon tile bg |
| `--gray-4` | `#2a2a2a` | active rail icon bg; chart placeholder gradient top stop |
| `--gray-5` | `#313131` | chart zero baseline |
| `--gray-6` | `#3a3a3a` | |
| `--gray-7` | `#484848` | dashed "add filter" pill border |
| `--gray-8` | `#606060` | chart axis tick text |
| `--gray-9` | `#6e6e6e` | zero-value money in tables |
| `--gray-10` | `#7b7b7b` | small stat labels (dt), legend values, level label |
| `--gray-11` | `#b4b4b4` | secondary text, labels, table header text |
| `--gray-12` | `#eeeeee` | primary text |
| `--gray-a2` | `#ffffff09` (~0.035) | "caught up" banner bg, hero card bg |
| `--gray-a3` | `#ffffff12` (0.07) | ghost button bg, search pill bg, badges, rail tiles |
| `--gray-a4` | `#ffffff1b` (0.106) | hairlines: top bar bottom, rail right, tab baseline, card borders, step-number dot |
| `--gray-a5` | `#ffffff22` (0.133) | section card border (Balances), input inset ring |
| `--gray-a6` | `#ffffff2c` (0.173) | chart placeholder line, floating bar border |
| Stat tile bg | `rgba(255,255,255,0.027)` | stat tiles and analytics cards (bg and border same value) |
| Text alpha levels | `rgba(255,255,255,0.93 / 0.686 / 0.447 / 0.392 / 0.333)` | segmented active / inactive icon + secondary / inactive tab + meta / muted / disabled |

### Colour: accent and status
| Token | Value | Used for |
|---|---|---|
| `--blue-9` (accent solid) | `#185beb` rgb(24,91,235) | primary button bg, active stat-tile border, Start pill, modal step dot |
| Tab underline | `rgb(6,75,218)` `#064bda` | 2px `::before` on active tab |
| Blue soft bg | `rgba(14,90,253,0.26)` | soft button (Copy link), active filter chip, active range pill, avatar fallback |
| Blue soft border | `rgb(23,56,125)` | active filter chip border |
| `--blue-11` | `#699bff` | soft-button text, link text ("Learn more"), avatar initials |
| `--success-9` | `#17be00` | analytics dots, legend swatch "Money in"/"Affiliates", "Open" dot |
| `--success-11` (money green) | `#49d93d` rgb(73,217,61) | money amounts in cards/feed, balance chart line |
| `--green-9/10/11` | `#30a46c / #33b074 / #3dd68c` | Radix greens (not used for money) |
| Chart in-line | `rgb(0,178,0)` 1.5px; fill `rgba(72,254,54,0.11)` | analytics money in |
| Chart out-line | `rgb(239,0,20)` 1.5px; fill `rgba(252,0,0,0.204)` | analytics money out |
| `--danger-9 / -11` | `#ff0326 / #ff6e66` | |
| `--orange-9` | `#fa4616` | brand orange, "Discover" series |
| Series cyan | `rgb(0,162,199)` | "Direct" series |
| Info panel | bg `rgb(30,36,51)`, border `oklab(1 0 0 / 0.1)` | API callout under empty state |
| `--color-overlay` | `#00000099` | modal scrim |

### Typography
| Token | Value |
|---|---|
| UI font | `Inter, "Inter Fallback", -apple-system, system-ui, sans-serif` |
| Number font | `"Acid Grotesk"` (balance hero, stat-tile numbers, Analytics money). Fallback: Inter 500 with `font-variant-numeric: tabular-nums` |
| Scale `--font-size-1..9` | 12 / 14 / 16 / 18 / 20 / 24 / 28 / 32 / 40 px |
| Page title (biz) | 28px / 600 / 34-36px, `#eee` |
| Page title (personal compact, Affiliates) | 20px / 700 / 26px |
| Section title | 20px / 600 / 26px (Economic Intelligence, Open tasks); 24px / 600 / 30px (Affiliate setup); 18px / 500 / 24px (Leaderboard) |
| Balance hero | 40px / 500 / 48px Acid Grotesk |
| Analytics hero money | 32px / 500 / 38px Acid Grotesk |
| Stat tile number | 20px / 500 / 28px (Acid Grotesk on Payments, Inter on Customers) |
| Workforce hero money | 40px / 600 / 48px Inter |
| Card title | 16px / 600 / 24px |
| Body | 16px / 400 / 24px |
| Secondary / list text | 14px / 400 / 20px `#b4b4b4` |
| Label | 14px / 500 / 20px `#b4b4b4` |
| Table header | 12px / 500 / 16px `#b4b4b4` |
| Meta / small label | 12px / 400 / 16px `rgba(255,255,255,0.447)` or `#7b7b7b` |
| Letter spacing | about -0.006em on 16px medium (computed -0.096 / -0.112px) |

### Radius
| Token | Value | Used for |
|---|---|---|
| `--radius-1..6` | 3 / 4 / 6 / 8 / 12 / 16 px | |
| Control | 8px | 32px buttons, inputs, list cards |
| Large button | 10px | 40px buttons, rail tiles |
| Search pill | 12px | |
| Tile / card | 16px | stat tiles, task cards, analytics cards, banners |
| Section card | 24px | Balances / Websites outlined sections, modal |
| Hero card | 28px | Workforce "Available to earn" |
| Pill | 9999px | badges, Start, avatars, legend swatches |

### Size and spacing
| Item | Value |
|---|---|
| Top bar | height 56px, bg `#111`, border-bottom 1px `rgba(255,255,255,0.106)`, inner row 44px, padding 0 16px |
| Left rail | width 64px (63 + 1px right border `rgba(255,255,255,0.106)`), bg `#111`, padding 4px 8px 8px, item gap 8px (40px tile + 8px) |
| Rail tile | 40 x 40, radius 10px, glyph box 30px, icon 20px |
| Main padding | 20px 40px (`--root-container-padding` 1.25rem vertical) |
| Content column | max-width 1200px; two-column at container 960px+: `minmax(0,1fr) 420px`, gap 32px |
| Section gap | 32px |
| Button heights | 24 (xs pill), 32 (default), 40 (large) |
| Table row | 40px, cell padding 0 12px |

### Shadows
| Token | Value |
|---|---|
| Input inset ring | `inset 0 0 0 1px rgba(255,255,255,0.133), 0 1px 2px rgba(0,0,0,0.05)` |
| Task card | `0 1px 2px rgba(0,0,0,0.05)` |
| `--shadow-5` / modal | `0 0 0 1px (gray-a6 mix #3a3a3a), 0 12px 60px rgba(0,0,0,.2), 0 16px 64px rgba(0,0,0,.4) ...` |
| `--shadow-3` popover | `0 0 0 1px mix, 0 2px 3px -2px #00000026, 0 3px 8px -2px #0006, 0 4px 12px -4px #00000080` |

## 2. Component spec

### Top bar
- Fixed, 56px, bg `#111`, 1px bottom hairline `rgba(255,255,255,0.106)`. No blur, no shadow.
- Left: Whop wordmark (orange logo glyph + white "Whop", 101 x 22) at x=16.
- Centre: search pill 300 x 36, bg `rgba(255,255,255,0.07)`, radius 12px, padding 6px 8px 6px 12px, magnifier icon then placeholder "Search" (14px / 500, placeholder grey). Placeholder becomes "Search <business name>" in a business context.
- Right: icon buttons 40 x 40 round (radius 9999), transparent, 20px icon `#eee` (sparkle AI, bell). Then the Level capsule: 155 x 44, bg `#191919`, pill radius, padding 2px, holds a bronze hex badge, "LEVEL" 9px / 600 / ls 0.54px `#7b7b7b` + number, a dashed progress row, and the 40px round user avatar (initials on `#606060`-ish).

### Rails
- One rail, 64px wide, full height under the top bar, right hairline. Top block is the context switcher: personal (person icon) tile, business avatar tiles (40px, radius 10px; fallback avatar bg `rgba(14,90,253,0.26)`, initials `#699bff` 16px / 500), and a "+" tile (bg `rgba(255,255,255,0.07)`). The selected context tile gets a 2px `#eee` ring (inset outline).
- Below: nav icons. Default: no bg, icon `rgba(255,255,255,0.686)`. Active: tile bg `#2a2a2a`, icon `#eee`, plus a 4px white bar flush against the left screen edge (x 0 to 4, about 40px tall, rounded right side).
- Groups separated by ~18px extra gap. Bottom pinned: developer `</>` and settings cog, separated from the scroll area by a hairline.
- Personal rail items (top to bottom): Home, Bolt (activity), Workforce/rocket, Handshake, Affiliates share, Flame, Wallet/coin. Business rail: Home, Analytics, Products (cube), Payments (card), Customers, Websites (globe), Marketing (megaphone), Affiliates (share), Partners (handshake), Bank, Cards, Bolt, More (...).
- No labels. Tooltips on hover only.

### Page header
- Business pages: H1 28px / 600 `#eee`, top padding about 24px, primary action right-aligned on the same row (blue 32px button with leading "+"), overflow kebab 32 x 32.
- Personal compact header (Affiliates): H1 20px / 700, header row with right-side 32px buttons on `#191919` (one with a 90deg orange tint gradient `rgba(250,130,0,0.133)` to transparent at 30%; one with blue text `#699bff`), then a full-width hairline.
- Under the title: underline tabs (see Tabs).

### Balance hero card with chart (Home)
- No card container. Label row "Total balance · <scope>" 16px / 500 `#eee`.
- Amount: 40px / 500 / 48px Acid Grotesk, animated digits (`number-flow`).
- Area chart 702 x 210 directly below, no axes, no grid. Line 2px `#49d93d` (success-11); fill gradient success-11 from 0.16 opacity at the top to 0 at the bottom. Empty state: placeholder line `rgba(255,255,255,0.173)` 2px over a gradient fill `#2a2a2a` to `#111`. A dotted baseline (1px dash) runs along the bottom.
- Range pills under the chart: 1D 1W 1M 3M 1Y ALL, 24px high, radius 8px, padding 0 8px, 12px / 600; inactive text `rgba(255,255,255,0.686)` no bg; active bg `rgba(14,90,253,0.26)` text `#699bff`.
- Action row (business home): three equal ghost buttons Deposit / Accept / Send, 40px, radius 10px, bg `rgba(255,255,255,0.07)`, 16px / 500, 20px leading icon, gap 8px.

### Stat row (Customers, Payments)
- Horizontal row of tiles, each 160 x 90, gap 8px, overflowing horizontally (scrolls).
- Tile: bg `rgba(255,255,255,0.027)`, 1px border same colour, radius 16px, padding 16px.
- Label 14px / 500 `#eee` with a dotted underline (tooltip hint). Number 20px / 500 / 28px under it (Acid Grotesk on Payments).
- Selected tile (acts as a filter): border becomes 1px `#185beb`. No fill change.
- Workforce hero variant: big rounded card (radius 28px, bg `rgba(255,255,255,0.035)`, 702 x 368) with a floating logo cloud in the top half, then "Available to earn" 14px / 500 `#b4b4b4`, amount 40px / 600, then a `dl` of mini stats: dt 12px / 400 `#7b7b7b`, dd 20px / 600, split by a 1px vertical hairline with 24px padding.

### Task card grid (Workforce)
- Toolbar above: section title 20px / 600 + count badge (pill, bg `rgba(255,255,255,0.07)`, 12px / 500 `rgba(255,255,255,0.686)`, padding 2px 8px). Row: search input 32px (bg `rgba(255,255,255,0.07)`, radius 8px) then two 32px ghost buttons "Near me" (flag icon) and "Highest paid" (chevron).
- Grid: 2 columns, gap 16px.
- Card: bg `#191919`, radius 16px, padding 16px, shadow `0 1px 2px rgba(0,0,0,.05)`, no border. Whole card is a button.
  - Header: 40px logo (radius 25%), kind 14px / 400 `rgba(255,255,255,0.447)` over org name 14px / 500 `#eee`; right: "Start" pill 24px, bg `#185beb`, white 12px / 500, padding 0 8px.
  - Title 16px / 600 / 24px, max 2 lines.
  - Steps list: numbered dots 16px circle bg `rgba(255,255,255,0.106)`, 10px / 600 `#b4b4b4`; step text 14px / 400 `#b4b4b4`, single line ellipsis; "+N more step" 12px `rgba(255,255,255,0.392)` indented 24px. Or a 2-line description in 14px `#b4b4b4`.
  - Footer: full-bleed 1px top hairline `rgba(255,255,255,0.106)`, padding 12px 16px 0. Left "You earn" 12px meta + amount 18px / 600 `#49d93d`. Right "Eligible countries" + 18 x 14 flag images + "+N" 12px / 600, or globe + "Worldwide".

### Tabs
- Underline style. Tab link 14px / 400, height 40px, padding 0 4px, item gap about 24px (incl. padding). Active text `#eee`; inactive `rgba(255,255,255,0.447)`.
- Active indicator: `::before`, 2px, `rgb(6,75,218)`, full tab width, at bottom 0, no radius.
- Tab bar baseline: `box-shadow: inset 0 -1px 0 rgba(255,255,255,0.106)` across the full content width.
- Segmented variant (Analytics "Visitors / Page views / Checkout"): container bg `rgba(255,255,255,0.07)`, radius 8px, padding 4px; items 32px, radius 6px, padding 0 10px, 14px / 500; active `rgba(255,255,255,0.93)`, inactive `rgba(255,255,255,0.392)`.

### Filter pills and toolbar
- Search input: 288 x 32, bg `rgba(0,0,0,0.25)`, radius 8px, inset ring `rgba(255,255,255,0.133)`, 14px text, 16px magnifier at left.
- Filter dropdown button: 32px, bg `#191919`, radius 8px, inset ring, padding 0 6px 0 12px, 14px / 500 `#eee`, trailing chevron 16px.
- Joined button group (date range + calendar): radius 8px on outer corners only (`8px 0 0 8px` / `0 8px 8px 0`).
- Active filter chip: bg `rgba(14,90,253,0.26)`, 1px border `rgb(23,56,125)`, text `#699bff` 14px / 500, padding 0 32px 0 12px with an "x" button inside.
- Add-filter chip: 30px, 1px dashed-look border `#484848`, pill radius, padding 0 8px, leading circled "+".
- Tertiary text button: transparent, 14px / 500, `rgba(255,255,255,0.686)` (View reports, Customize, Export).
- Column-settings icon button 32 x 32 at the row's right end.

### Table
- `table` full width, no outer border, no bg. Header row 40px; th 12px / 500 `#b4b4b4`, padding 0 12px, bottom border 1px `#222`. Sort indicator is a small arrow after the label; the sortable header is a pill-radius button.
- Body rows 40px, td 14px / 400 `#eee`, bottom border 1px `#222`. Muted cell text `rgba(255,255,255,0.392)`; zero money `#6e6e6e` right-aligned; 24px round avatar with initials.
- Status badge: pill, bg `rgba(255,255,255,0.07)`, 12px / 500 `rgba(255,255,255,0.686)`, padding 2px 8px, trailing check icon.
- Sticky footer bar: bg `#111`, top border 1px `#222`, padding 12px 32px. Left "N customers" 14px `#b4b4b4`; centre "Page 1 of 1" 14px / 500 with chevrons `rgba(255,255,255,0.333)`; right "Rows per page" + 24px select (radius 6px, inset ring, 12px).
- Floating bulk-action bar (Payments): 512 x 50, bg `#191919`, 1px border `rgba(255,255,255,0.173)`, radius 12px, centred at the bottom.

### Empty state with illustration slot
- Centred column, top margin about 80px under the table header.
- Illustration slot: about 96-120px wide, 3D grey/white isometric object with one orange `#fa4616` accent (envelope, credit card, megaphone).
- Title 18px / 600 `#eee`, 12px gap. Body 14px / 400 `#b4b4b4`, centred, max about 2 lines.
- Optional CTA: primary blue button 40px, radius 10px, 16px / 500, padding 0 16px. Optional info panel below: bg `rgb(30,36,51)`, border 1px `rgba(255,255,255,0.1)`, radius 12px, padding 12px 16px, text 16px `#b4b4b4`, with a white button (bg `#fff`, text `#000`, radius 8px, 42px) and a text button.
- Inline variant (Analytics): "No earnings in this period" 16px `#b4b4b4` centred inside the card.

### Modal guide (Workforce "How it works")
- Scrim `#00000099` over a blurred page.
- Dialog: bg `#191919`, radius 24px, shadow `--shadow-5` (1px ring + 12px 60px and 16px 64px drops), margin 16px from viewport edges (812 wide at 846 viewport), padding about 40px.
- Step indicator: active dash 24 x 6 `#185beb`, inactive dots 6 x 6 `rgba(255,255,255,0.133)`, gap 6px, pill radius.
- Title 32px / 600 / 40px. Body paragraphs 20px / 400 / 32.5px `#b4b4b4`, 16px apart.
- Buttons 40px, radius 10px: Back (bg `rgba(255,255,255,0.07)`, text `rgba(255,255,255,0.333)` when disabled), primary "Get started" `#185beb` white with trailing arrow.
- Lower half shows a live example card (task card at larger scale: amount 40px / 700, "Open" status with 8px `#17be00` dot, flags pill).

### Other cards
- Banner row ("You're all caught up"): bg `rgba(255,255,255,0.035)`, radius 16px, padding 12px 16px, no border, green check icon, text 14px / 500 `#b4b4b4`.
- Outlined section card (Balances, Websites, Pulse): transparent, 1px border `rgba(255,255,255,0.133)`, radius 24px, padding 24px 12px 12px, title 20px / 600 inset 12px; rows inside are 64px buttons radius 12px padding 12px (hover fill).
- Analytics card: bg + border `rgba(255,255,255,0.027)`, radius 16px, padding 16px; label 14px / 500 `#b4b4b4`; value 32px Acid Grotesk.
- Settings list card (Affiliates): 1px border `rgba(255,255,255,0.106)`, radius 8px, rows 60px padding 12px 16px separated by hairlines, 36px icon tile (bg `#222`, radius 8px), title 14px / 500, sub 12px `#b4b4b4`, trailing chevron.

### Charts (Analytics, Affiliates)
- Grid lines: 1.2px `#2a2a2a`, dash `1.5 3`. Axis text 10-12px `#606060` / `#7b7b7b`, y-axis on the right.
- Series: in `rgb(0,178,0)`, out `rgb(239,0,20)`, net line 2px segment gradients, points 3.5px radius `#17be00`. Zero line 1px `#313131`.
- Legend under the chart: 10px square swatch radius 4px (Analytics) or 15 x 4 pill bar (Affiliates), label 12px `#eee`, value 12px `#7b7b7b`.

## 3. Page layouts captured

| Page | File | Layout |
|---|---|---|
| `/home/` (personal) | `whop-home.png` | Rail in personal context (person tile ringed). Single column 702px: balance label + 40px amount, area chart, range pills, "Economic Intelligence" heading + Learn more link, caught-up banner, Balances outlined card (Personal row), Pulse outlined card (live sale feed rows: 40px logo, 18px / 500 text with green money, 12px meta). |
| `/workforce/` | `whop-workforce.png`, `whop-workforce-modal-guide.png` | Title row (Workforce 28/600 + "How it works" raised button 12px radius, 1px border, 3px bottom lip). Hero card radius 28 with logo cloud and Available-to-earn stats. "Open tasks" + count, search + Near me + Highest paid. 2-col task card grid. |
| `/affiliates/dashboard/` | `whop-affiliates-dashboard.png` | Compact header (20/700 title, 3 header buttons right), hairline, tabs Dashboard / Refer buyers. Filter row: All companies in [Last 7 days][cal]. "All activity" 18/600 + dashed add-filter chip. Table header only, megaphone empty state, Browse marketplace primary button, pagination row. |
| `/dashboard/biz/` (business home) | `whop-biz-home.png`, `whop-biz-home-scrolled.png` | Business rail. Balance hero + chart, Deposit/Accept/Send row, Economic Intelligence, Websites outlined card with globe art, Balances card (currency rows with flag). Right 420px column appears at 960px+. |
| `/dashboard/biz/affiliates/` | `whop-biz-affiliates.png` | H1 28/600, underline tabs (Creator dashboard / Affiliate portal / Revenue share). Metric dropdown "New users from affiliates" + count 24/500, date-range button right, dashed-grid bar chart with right y-axis, 3-series legend. Settings list card (3 rows). Leaderboard 18/500 + sortable table. |
| `.../affiliates/portal/` | `whop-biz-affiliates-portal.png` | Same header + tabs. "Affiliate setup" 24/600, two setting cards (radius 8, border a4) with soft-blue Copy link and a switch. Divider. "Affiliate management", search + active filter chip + column button, table header, envelope empty state. |
| `.../users/` (Customers) | `whop-biz-users.png` | H1 28/600. Stat tile row (Total selected with blue border). Toolbar row 1: Customers view dropdown, search, Filters, Export, columns. Row 2: Status, Date joined dropdowns. Table, sticky pagination footer. |
| `.../payments/` | `whop-biz-payments.png` | H1 + blue "Accept a payment" + kebab. Stat tiles (All, Needs review, Succeeded, Open resolutions, Open disputes). Search + Filters + Status + Method + Export, row 2 Date + Amount. Checkbox column table. Credit-card empty state + navy API info panel. Sticky footer. |
| `.../analytics/` | `whop-biz-analytics.png` | H1 + tabs (Overview / Websites / Payments / Disputes). Joined Today + calendar, All products dropdown, View reports + Customize text buttons. Profit card (32px money, in/out chart, legend). 2-col: Cashflow list card (icon circle, title, sub, small pill CTA) and Gross earnings by source card. Below: segmented Visitors / Page views / Checkout. |

## 4. What makes it look like Whop (checklist)
1. Near-black `#111` canvas everywhere, no gradients on chrome; surfaces are white at 2.7 to 7 percent alpha, not grey hex boxes.
2. One 64px icon-only rail with 40px radius-10 tiles and a white edge bar for the active item.
3. Hairlines at `rgba(255,255,255,0.106)`; table lines at `#222`.
4. Money in Acid Grotesk (or tabular Inter) at 40 / 32 / 20px, weight 500; positive money `#49d93d`.
5. Blue `#185beb` only for primary actions, selection borders and the 2px tab underline; soft blue `rgba(14,90,253,.26)` + `#699bff` for secondary emphasis.
6. Radii step up with size: 8 controls, 10 large buttons, 16 tiles and cards, 24 sections and modals, 28 hero.
7. Dense 12-14px UI text; titles 28/600 only at page level.
