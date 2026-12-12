# Creator Army iPhone app, design v2 (direction: desktop hub on mobile)

Two rules decide every screen:

1. The look comes from the desktop creator hub. The colours, surfaces, hairlines, radii, shadows, blue accent, line icons, hero card with floating app icons, underline tabs, range segments and list rows are all taken from `creator-portal-build/hub.css`, `lib/portal-views.js` (ICONS) and `lib/appicons.js`.
2. The simplicity comes from Instagram, ChatGPT and Snapchat. Each screen does one obvious thing, uses very few words and has one big button.

Each screen has one main action and it is a blue filled button (`primary`, as on the desktop Start and Copy). Everything else is a neutral button with a hairline (`g3` fill, `input` border) or a bare icon. Blue also marks the unread dot, the level bar, the chart line and the toast tick. No glow.

Mockups (390 x 844, rendered at 3x): `screens/mobile-v2/01-home.png` to `13-home-loading.png`. 10 to 13 are states: submit sheet, link copied, new creator, loading. The HTML source and `tokens.json` sit next to the build script in the session scratchpad (`mobile-v2/build.js`, `mobile-v2/dir-hub/`).

All figures in the mockups, including the +$64.80 sale, are fake sample data for "Maya Reid" (code `maya-6a9`, link `aidist.co/c/maya-6a9`), the same demo creator as the desktop mocks. One dataset runs through every screen: $24.00 available (Launch week clips), $71.08 on the way (seat sale $64.80 plus a $6.28 Instagram reel in Summer workshop clips), 412 clicks, 38 sign-ups, 1 sale, last payout $18.00 on 2 Dec. None of it is a real result or an income claim.

---

## 1. Tokens (from hub.css `:root`)

| Token | Value | Use |
|---|---|---|
| background | `#09090b` | page |
| card | `#0c0c0e` | cards, grouped lists, hero |
| popover | `#111113` | sheets, toasts |
| muted | `#18181b` | icon tiles, post media, range track |
| secondary | `#27272a` | avatar, badge, small buttons |
| g3 | `#1c1c20` | big button face (with `input` hairline) |
| accent | `#1f1f23` | pressed row |
| foreground | `#fafafa` | ink |
| muted-foreground | `#a1a1aa` | second line, labels |
| g7 / g8 | `#52525b` / `#71717a` | chevrons / inactive tab |
| primary | `#3b82f6` (hover/pressed `#2f74e8`) | the one main button per screen, Copy chips in the feed, unread dot, level bar, chart line, toast tick. Never a glow |
| bsoft / bsoftline | `rgba(59,130,246,.14)` / `.4` | not used on mobile. "Joined" is a plain `secondary` badge, as on desktop |
| border | `rgba(255,255,255,.08)` | every hairline |
| input | `rgba(255,255,255,.12)` | input and outline button border |
| destructive | `#e5484d` | errors only |
| ring | `#3b82f6`, focus glow `0 0 0 3px rgba(59,130,246,.25)` | focused input |
| shadow-sm | `0 1px 2px rgba(0,0,0,.3)` | buttons, cards |
| shadow-lg | `0 10px 38px -10px rgba(0,0,0,.6), 0 10px 20px -15px rgba(0,0,0,.4)` | sheets, toasts |
| radius | `.625rem` (10px) base | button 10, input 10, list group 10, card and hero 12 (hub `.card` and `.herocard`), sheet top 12, badge 6, small button 8 |

No green anywhere. Money, approved and success states use ink plus a blue dot or blue fill.

### Type

Inter with `cv11` and `ss01`, the same font features as the hub.

| Style | Spec | Desktop source |
|---|---|---|
| Large title | 600, 28/34, -0.015em | h1 24/32 600 |
| Hero figure | 500, 44/52 (48 on Campaign, 36 in the feed, 60 on the sale screen), -0.03em, tabular, currency 15/500 muted | `.balance` 500 36/44 -0.03em + `.cur` |
| Section title | 600, 17/22, -0.01em | h2 16/24 600 |
| Row title | 500, 15/20 | `.ltext b` |
| Body | 400, 15/20 | body 14/20 |
| Meta | 400, 13/18 muted | `.meta` |
| Button | 500, 16/20 | `.btn` 500 14 |
| Tab label | 500, 10/12 | `.ri` |

### Sizes

Big button 52 tall. Small button 32 to 36. Row 56 or more. Row icons are bare 22pt line icons in a 28pt column, with no tile or border. Tab bar 83 including the home indicator. Side margin 20. Every tap target is at least 44 x 44.

### Icons

Desktop rail paths (`ICONS` in `lib/portal-views.js`) on a 24 grid with round caps. Stroke is 1.75, or 2 when active. Added in the same style: share, copy, back. Real platform icons (`APPICON` plus `GLOSS`) are used only where a platform is named and in the hero cloud. No emoji.

---

## 2. Navigation map

```
Sign in ──> Tabs (every tab root: large title left, bell right)
             ├─ Home ──── Share my link (share sheet), link row copies
             ├─ Post ──── one feed: ready posts and paid campaigns
             │      ├─ post ──> Post detail
             │      └─ campaign ──> Campaign ──> Rules sheet / Submit sheet
             ├─ Earnings ── Results, history row ──> detail sheet, Request payout sheet
             └─ Me ──── Leaderboard, Training, Payout details, Settings
Bell (on every tab) ──> Inbox ──> (row deep link)
Push / sale event ──> Sale celebration (full screen modal) from anywhere
```

Header rule, one for the whole app. Tab roots (Home, Post, Earnings, Me) show a 28pt large title on the left and the bell on the right, the same as the desktop page H1 under the global top bar. Pushed screens (Inbox, Post detail, Campaign) show a back chevron in a slim bar and then the large title as the first thing in the content. No centred nav titles.

There are 4 tabs: Home (house), Post (bolt, the desktop "Content" icon), Earnings (wallet, the desktop "Payouts" icon) and Me (person). Active is white icon and label, inactive is `g8` grey. The bar is translucent `rgba(9,9,11,.82)` with blur and a top hairline. Inbox is the bell, not a tab. The bell carries a blue dot only when something is unread, so it is absent on a fresh account and while loading.

Desktop to mobile mapping:

| Desktop | Mobile |
|---|---|
| Sidebar | 4-tab bar, same icons |
| Breadcrumb + h1 | Large title on every screen |
| Top bar bell | Bell in the title row of every tab |
| Top bar level capsule (bronze hex, "Level 5", segments) | Same hex, "Level 5 of 8" and segments under the name in Me |
| Hero card + icon cloud + four labelled numbers | Hero card at the desktop proportions (cloud in the top band, figure at the bottom) + one figure + one sentence. The four-number row is dropped |
| Primary blue Start / Copy | One blue main button per screen |
| Your path step grid | New creator Home: the current step as a hero card, the other four steps as rows, 5-segment progress |
| Content card (platform tile, "Instagram / Caption", Copy, title, caption) | Same anatomy in the Post feed, minus the character count and footer |
| Campaign card | Feed card with megaphone label, name, Joined badge, rate, platforms, end date |
| Payouts hero + blue line chart | Earnings hero + a small blue line chart (no range picker) |
| Seat sales table, Pending / Paid | History rows. Pending amounts muted, available amounts in ink, payouts out with a minus |
| Dialog | Bottom sheet with grabber |
| Table | List rows |

---

## 3. Screens

Every tab root has pull to refresh. States that apply everywhere:
- Skeleton (13): it appears only if loading takes longer than 300 ms. Blocks match the loaded shapes (hero, figure, link line, 52pt button) in `muted` with a 1.2s shimmer at 6% white.
- Offline: a 36pt bar under the title on `popover` with a hairline reads "Offline. Showing what we had." Actions that need the network are disabled at 50% opacity and show a toast if tapped.
- Error: a row-level or toast message in plain words with "Try again". No modal alerts. The error haptic fires on failed submits.
- Toasts always drop from the top: a full-width bar under the status bar, over the title row, never over the content the user just tapped.

### 01 Home
1. Title row: "Home" and the bell.
2. Hero card at the desktop `.herocard` proportions (356pt tall, desktop min-height 368). The real app icon cloud floats in the top 170pt. At the bottom: "Available to pay out", **$24.00 AUD**, "$71.08 on the way". Tapping it opens Earnings.
3. The link as one list row: link icon, `aidist.co/c/maya-6a9` in ink, copy icon. Tapping copies it with a success haptic and the "Link copied" toast (11).
4. **Share my link** in blue, in the thumb zone above the tab bar. It opens the native share sheet.

New creator (12): no money hero. "Your path" with a 5-segment progress bar, the current step as a hero card ("1", "Up next", **Sign the creator agreement**), then the other four steps as rows with number tiles (done steps show a check and "Done"). The blue button is the step's action, "Open the agreement". When all five are done this becomes the normal Home.

Loading (13): skeletons in the same shapes. No unread dot.

### 02 Post
- Title row: "Post" and the bell. No tabs, no filters.
- One vertical feed, one card at a time filling the width.
- Ready post card, same anatomy as the desktop content card: platform app tile, "Instagram" over "Caption", a blue **Copy** chip and a share icon; then the bold title ("Most people use AI like a search bar") and the caption itself, up to six lines. Copy puts the caption plus the creator's platform link on the clipboard and shows "Copied with your link".
- Paid campaign card looks different on purpose: the hero card surface with its faint blue corner, a megaphone and "Paid campaign" label, the Joined badge and a chevron, the name, **$2.00** per 1,000 views, platform icons and "Ends 11 Jan". The whole card opens Campaign.
- Tapping a post opens Post detail.

Empty: "No posts right now. New ones drop every week."

### 03 Post detail
- Back chevron. Platform tile with "Instagram" over "Caption", then the title as a large title.
- The caption in ink at 16/24, with the link written out at the end and underlined.
- Docked: blue **Copy caption** and a square share button.
- An hour after a copy the Inbox shows "Posted it? Add the link", which opens the submit sheet.

### 04 Campaign
- Back chevron. Large title is the campaign name, then the "Joined" badge and "Ends 11 Jan".
- Hero card: **$2.00** per 1,000 views, "Up to $50.00 a post.", platform icons.
- One Rules row (opens a sheet with the rules as a list).
- Your posts: list rows with an "In review" badge (same badge style as Joined) or the amount earned.
- Docked blue **Submit a post**. Not joined: **Join campaign**. Budget gone: disabled, "Campaign full".

### 10 Submit sheet
"Add your post link" and one field. On open the field fills from the clipboard if it holds a post URL, with a clear button. One blue **Send for review**, at 50% opacity and inactive while the field is empty. Sending gives a success haptic, closes the sheet and adds an "In review" row. An invalid URL shows "That link does not look like a post" in destructive under the field, with the error haptic.

### 05 Earnings
- Title row: "Earnings" and the bell.
- "Available to pay out", **$24.00 AUD**, "$71.08 on the way".
- The desktop Payouts chart, small: a 1.75pt blue line with a faint blue fill, start and end dates under it. No range picker.
- Results row: "412 clicks. 38 sign-ups. 1 sale." It opens results by platform as list rows.
- History: seat sales (people icon), campaign earnings (megaphone, the desktop Campaigns icon) and payouts (wallet). Pending rows say "Ready on <date>" and their amount is muted grey. Available rows say "Ready now" in ink. Payouts going out show a minus sign.
- Docked blue **Request payout**. Disabled with "Nothing to pay out yet" when available is $0. It opens a confirm sheet with the amount, where it goes and that payouts are sent by hand.

### 06 Me
Avatar, "Maya Reid", then the desktop level capsule: bronze hex badge, "Level 5 of 8" and the five-segment bar (filled = level / max x 5, as on desktop). Then four rows: Leaderboard (#1), Training, Payout details, Settings. Links live on Home, posts on Post and each campaign. Settings holds notifications, password, posting rules and sign out.

### 07 Sale celebration
A full-screen modal on the `sale_made` push or the next app open after a sale. The background is the hub's faint corner gradient, nothing more. Logo tile. A burst of blue and white confetti (dots, bars and streaks) around the logo with a soft blue halo. "You made a sale", **+$64.80**, "Ready to pay out on 26 Dec". Blue **Share my link** and Done. No close X. Motion: the logo springs in (scale 0.6 to 1), the figure counts up over 600ms, the confetti bursts out and falls over 1.4s, one success haptic. With Reduce Motion on, it fades with no count-up and no drift.

### 08 Sign in
The same app icon cloud as the Home hero, logo tile, "Creator hub", "by AI Distribution". Email field, blue **Email me a sign-in link**, "Use a password" as a ghost button. After sending, the button reads "Check your email" with "Resend" after 30s. Error: inline under the field.

### 09 Inbox
Back chevron, large title "Inbox". Today and Earlier. Each row: bare line icon, a title, one line saying what it is about, the time trailing (12m, 2h, 2d, 10d), a blue dot if unread, and a chevron, because every row opens its target: sale and payout rows open Earnings, sign-ups open Results, "Posted it? Add the link" opens the submit sheet for that post, approvals and fixes open the post. Swipe left marks read (blue action with the row's own radius, selection haptic at the threshold). "Post needs a fix" uses the alert icon and says what to fix. Empty: "You're all caught up."

### Not drawn yet
The notification permission prompt (shown after the first share, with one line on what you will hear about) and the empty Inbox and empty Post states.

---

## 4. Motion and haptics

- Press: scale 0.97 and opacity 0.9 on a spring (stiffness 300, damping 22). Big buttons go from `g3` to `#323238` while pressed (the hub hover colour). The Copy chip goes to `primary-hover`.
- Screen push: native stack. Sheets: native detents with grabber (medium, then large).
- Large titles collapse natively. The tab bar sits on a blurred `rgba(9,9,11,.82)` with a top hairline, the same as the desktop topbar.
- The hero icon cloud uses the desktop `ca-float` loop (5.6 to 7.6s, tilt plus or minus 7deg, shadow breathing). It pauses off-screen and under Reduce Motion.
- Toast: drops 12pt on a spring (300 / 24) and hides after 1.6s.
- Numbers count from old to new over 600ms in tabular figures.
- Haptics: selection on tab, segment and scrub changes. Light impact on primary press and refresh. Success only on link copied, caption copied, post sent, payout requested and sale celebration. Error on failed submit.

## 5. Push notification copy

| Event | Title | Body |
|---|---|---|
| New sign-up | New sign-up | Someone joined the workshop from your Instagram link. |
| Attended | They showed up | A sign-up from your link joined the live workshop. |
| Sale made | You made a sale | +$64.80 lands in 14 days. |
| Post approved | Post approved | "Most people use AI like a search bar" is live on your results. |
| Post not approved | Post needs a fix | Add #ad to the first line, then send it again. |
| Payout sent | Payout sent | $24.00 is on its way to your bank. |
| New campaign | New paid campaign | Summer workshop clips. $2.00 per 1,000 views. |

Every push deep links to the matching row. Sale opens the celebration.

## 6. Components

AppShell (status bar safe area, tab bar), TabBar (4 items, white active, grey inactive), LargeTitle / InlineNav, TopBar (logo, bell), HeroCard (label, figure, sentence, optional IconCloud), StepCard, StepRow, LevelCapsule (hex, label, segments), MiniChart, IconCloud (APPICON + GLOSS, positions, float), AppIcon (sizes 28/32/36/80/88), LinkLine, Button (big primary blue 52, big neutral 52, ghost, square 52, small 32/36, Copy chip in primary), Badge (secondary, outline, destructive), ListRow (bare line icon or app icon, one or two lines, trailing amount, badge, count, chevron or dot), SwipeAction, FeedPost, FeedCampaign, CaptionView, Sheet (grabber, detents), SubmitSheet, Toast, Skeleton (hero, figure, line, button), EmptyState (one line plus an optional single action), OfflineBar, CelebrationModal.
