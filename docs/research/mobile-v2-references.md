# Creator Army iPhone app v2: reference patterns and fixes

Compiled 12 Dec 2026. Read-only research: web search, public docs and press, Apple's Human Interface Guidelines, plus our own earlier teardowns in this folder (`whop-design-tokens.md`, `contentrewards-teardown.md`). Nothing was downloaded, installed or signed into. No brand name, logo or art is to be copied into the app. Patterns only.

How to read the values. Each value is tagged:
- **[HIG]** taken from Apple's Human Interface Guidelines.
- **[Whop]** measured earlier from the Whop web app (`whop-design-tokens.md`), useful as a dark-theme reference.
- **[spec]** our pick for this app, chosen to fit the HIG numbers and the brief. Tune on a device.

Stack note: the app is Expo 58 with expo-router, reanimated 4, gesture-handler, expo-haptics and expo-clipboard already installed (`creator-app/package.json`). Every pattern below can be built with what is there. No new dependency is needed.

---

## 0. Global system (applies to every screen)

### 0.1 Type scale

Apple's default iOS text styles at the Large (default) setting [HIG]:

| Style | Size / leading (pt) | Weight |
|---|---|---|
| Large Title | 34 / 41 | Regular, emphasized Bold |
| Title 1 | 28 / 34 | Regular |
| Title 2 | 22 / 28 | Regular |
| Title 3 | 20 / 25 | Regular |
| Headline | 17 / 22 | Semibold |
| Body | 17 / 22 | Regular |
| Callout | 16 / 21 | Regular |
| Subhead | 15 / 20 | Regular |
| Footnote | 13 / 18 | Regular |
| Caption 1 | 12 / 16 | Regular |

iOS default text size is 17 pt and the minimum is 11 pt [HIG]. Apple also says thin custom weights need larger sizes to stay legible [HIG].

Our Inter scale [spec], mapped to those styles so Dynamic Type can scale it:

| Token | Use | Inter size / line / weight / tracking |
|---|---|---|
| `hero` | The one money figure | 48 / 52 / 600 / -0.03em, tabular numbers |
| `largeTitle` | Screen title, collapses on scroll | 34 / 41 / 700 / -0.02em |
| `title` | Sheet titles, campaign name on detail | 22 / 28 / 600 / -0.01em |
| `headline` | Row titles, button labels | 17 / 22 / 600 / -0.01em |
| `body` | Captions to copy, explanations | 17 / 24 / 400 / 0 |
| `subhead` | Row second line, meta | 15 / 20 / 400 / 0, ink at 60% |
| `footnote` | Timestamps, fine print | 13 / 18 / 400 / 0, ink at 45% |
| `tab` | Tab bar labels | 10 / 12 / 600 / 0.01em |

Rule: three weights only (400, 600, 700). Headings are bold and tight, body is regular. The current build uses light 300 for titles and 400 for almost everything else, which is why nothing stands out. Brodie's "light headlines" rule is for dark marketing pages, not app chrome; in the app a 34 pt title at 700 is what makes the screen read as a product. If the light look is wanted, keep it on the hero number only (48 pt at 500), never on row text.

### 0.2 Spacing, radius, elevation [spec]

- Base unit 4. Steps: 4, 8, 12, 16, 20, 24, 32, 40.
- Screen side margin 20. Section gap 32. Row vertical padding 14 (row height 60 to 64 with a two-line row).
- Minimum touch target 44 x 44 pt (HIG standard; every icon button gets a 44 pt hit area even if the glyph is 22).
- Radius: 12 for inputs and small buttons, 14 for the primary button, 20 for grouped list containers and media thumbnails, sheet top corners use the system value. Whop's dark app uses 10 to 16 for controls and 24 to 28 for hero containers [Whop], which sits in the same band.
- Surfaces: page `#0a0a0b`, raised `#141416`, raised-pressed `#1c1c1f`, hairline `rgba(255,255,255,0.08)`. Elevation on dark comes from a lighter surface plus a hairline, not from shadows. Grouped rows sit inside one raised container with inset hairlines (the iOS Settings pattern), which is a list, not a card grid.
- Ink: primary `#f5f5f7`, secondary 60%, tertiary 45%. Accent `#3b82f6` used for: the one primary button per screen, the active tab, the chart line, live dots, selection. Nothing else. No green anywhere, including "available" and "approved" states: use ink plus a filled blue dot.

### 0.3 Motion and haptics

- Springs, not timing curves, for anything that moves under a finger. Library defaults in the RN ecosystem sit around stiffness 300, damping 20 to 22 for press scale (`reanimated-touchable-scale` ships 0.98 scale, stiffness 300, damping 22, mass 1.5). [spec] Press state: scale 0.97, opacity 0.9, spring stiffness 400 damping 30 in, stiffness 300 damping 20 out. Row press: background to raised-pressed in 80 ms, no scale.
- Screen push: native stack transition (react-native-screens), never a custom fade.
- Number changes: count the hero figure from old to new over 600 ms with an ease-out, digits in tabular figures so the width never jumps (the odometer feel a Robinhood critique singles out as reinforcing a change, ixd.prattsi.org 2025).
- Skeletons: same shapes as the loaded rows, surface `#141416` with a 1.2 s shimmer sweep at 6% white. Show only if the load takes over 300 ms, so fast loads do not flash.
- Haptics. Apple groups them into notification, impact and selection, and warns that overuse dilutes meaning [HIG]. Map:
  - `selectionAsync` on segment change, chart scrub tick, filter chip change.
  - `impactAsync(Light)` on primary button press and pull-to-refresh trigger.
  - `notificationAsync(Success)` only on: link copied, post submitted, payout requested, sale celebration.
  - `notificationAsync(Error)` on a failed submit.

### 0.4 Tab bar and top bar

Apple guidance that applies directly [HIG, Tab bars]:
- Tab bar is for navigation, never actions.
- Include a label under each icon, single words where possible.
- Prefer filled icons for consistency with the platform.
- Never disable or hide a tab; if a section is empty, explain why inside it.
- Badges are for critical information only.
- On iOS 26 the bar floats on Liquid Glass above the content and can minimise on scroll.

Linear rebuilt its mobile bar on a shared glass material with a continuous rounded outline, a variable blur at scroll edges, and a slight lift on touch (linear.app, "Linear spin on Liquid Glass"). Their post cites five as the sensible limit for general-audience apps.

Our spec:
- 4 tabs: **Home, Post, Earnings, Me**. Icon 24 pt line glyph, filled variant when active, label 10 pt / 600 under it. Active ink `#f5f5f7` with the blue only on the icon fill; inactive ink 45%.
- Use the native tab bar (`react-native-screens` native tabs / expo-router native tabs) so iOS 26 gives the glass and minimise behaviour for free. If a JS bar is kept: height 49 plus the home-indicator inset, top hairline, blurred `#0a0a0b` at 85%.
- One consistent icon set, line style 1.75 px stroke at 24 pt, rounded joins. Suggested glyph meanings: house, plus-in-square (Post), chart-line or wallet (Earnings), person-circle (Me), bell (Inbox). Pick one set (SF Symbols through `expo-symbols` is the native choice) and do not mix.
- Inbox is a bell at the top right of Home only, 44 pt hit area, with a small blue dot when unread (not a count, not red; the count lives inside Inbox).
- Large title on every tab root, collapsing to a 17 pt centred inline title on scroll (native `headerLargeTitle`).

---

## 1. Home

Job: "Is anything happening, and what do I do next?" One money figure, one next step, the link one tap away, then a feed.

### Pattern 1. One balance at the top, history underneath (Cash App)
Cash App's home puts the current balance prominently at the top with a chronological list of activity below (Gerald consumer guides; Mobbin "Wallet & Balance" capture). Why it works: the eye lands on one number, and everything else is evidence for it. Revolut is the counter-example: forum users counted 23 buttons and links on its home and complained that promos pushed the transaction list off the main screen (community.revolut.com "UI Overhaul" threads).
Copy for us:
- Hero block at the top under the large title: label "Available" (subhead, 60% ink), figure `hero` 48 pt, then one sentence in subhead: "AUD 84.80 on the way. AUD 24.00 paid so far." Tap the block to open Earnings.
- Figure aligned left, 20 pt margin, 8 pt between label and figure, 6 pt between figure and sentence.

### Pattern 2. One action row, one primary (Whop earner home, Cash App)
Whop's business home uses three equal ghost buttons in one row (40 px, radius 10, 7% white fill, icon plus label) [Whop]; its Workforce hero pairs "Available to earn" with the figure and withdraw. Why it works: secondary actions sit in one quiet row, so the single filled button is unmistakable.
Copy for us:
- Under the hero: one filled blue button full width, 52 pt tall, radius 14, label "Share my link". This is the primary action on Home.
- Directly under it, the link as a single tappable row: link text in footnote, trailing "Copy" text button. Tap copies with a success haptic and a toast (see 2).
- "Request payout" leaves Home. It lives on Earnings. "Submit a post" leaves Home. It lives on Post.

### Pattern 3. Next step as a single dismissible card, then the feed (Instagram professional dashboard, TikTok Creator Rewards)
Instagram's professional dashboard leads with an at-a-glance view, then a section of tools to act on (Social Media Examiner). TikTok's Creator Rewards dashboard shows estimated rewards and qualified views with a page per video (TikTok newsroom, March 2024). Why it works: one "what's next" prompt, then detail you can drill into.
Copy for us:
- Onboarding step as one row with a 4 px progress bar (blue fill, 8% track), title "Turn on notifications", one line why, chevron. Tap opens the step as a sheet. Hidden once all steps are done. Never a second blue button on the screen.
- Activity feed below, title "Activity" (title 3, 20 pt / 600). Rows: 36 pt round icon tile (raised surface, line glyph), headline line ("New sign-up from your Instagram link"), footnote time ("2h"). Sale rows lead with the amount in headline weight. Group by Today, Yesterday, Earlier.
- Pull to refresh on the whole screen (native RefreshControl, blue tint, light impact).

Empty state (new creator, no activity): illustration-free. Title "Nothing yet", body "Share your link and sign-ups show up here.", one button "Share my link". Mobbin, Toptal and Atlassian guidance agree: say why it is empty, give one next step, keep words few.

---

## 2. Share my link

Job: get the link out in under two taps.

### Pattern 1. Native share sheet first
The system share sheet already knows the creator's apps and recent contacts. Apple's sheets guidance: medium detent for progressive disclosure, as the share sheet itself does [HIG, Sheets]. Why it works: zero learning, and the apps they post in are already there.
Copy for us: "Share my link" calls `Share.share` with the message plus URL directly. No in-app intermediate screen.

### Pattern 2. Copy with confirmation that you can feel
Copy for us: tap Copy, `notificationAsync(Success)`, the word "Copy" swaps to "Copied" with a check glyph for 1.5 s, plus a toast pill from the top: raised surface, radius 14, 44 pt tall, "Link copied", slides 12 pt with spring (stiffness 300, damping 24), auto hides after 1.6 s. No modal, no alert.

### Pattern 3. Per-platform links in a sheet, not a screen
Copy for us: long press the link row (or a small "Links" text button) opens a medium-detent sheet with a grabber listing one row per platform: real platform app icon (28 pt, radius 7, from `creator-portal-build/lib/appicons.js`: instagram, youtube, tiktok, x, linkedin, facebook, threads, snapchat), platform name, its tracked link in footnote, trailing Copy. Swipe down to dismiss [HIG].

---

## 3. Inbox (bell, not a tab)

### Pattern 1. Notifications grouped by time with a clear unread marker (Threads, Instagram activity)
Why it works: newest first, a single dot says unread, every row deep-links.
Copy for us: pushed screen from the bell. Rows as the Home feed, plus a 8 pt blue dot leading unread rows. Tapping a row marks it read and deep-links (sale to the sale in Earnings, post approved to that post in Post).

### Pattern 2. Swipe actions on rows
Copy for us: swipe left to "Mark read". One action only. Haptic selection at the threshold.

### Pattern 3. Topic switches live in Me, not here
Whop notifications are a bell plus a switch per topic (our teardown, section 2.7). Copy for us: a "Notification settings" text link at the bottom of Inbox goes to Me > Notifications.

Empty: "You're all caught up." One line, no button.

---

## 4. Post (ready posts and paid campaigns merged)

Job: "Give me something to post, then let me hand in the link."

### Pattern 1. Media-first library with one copy action per item (Instagram, Threads composer feel)
Why it works: creators recognise a post by its look and first line, not by a title and a type label.
Copy for us:
- Top of the tab: large title "Post", then a horizontally scrolling row of platform filter chips (36 pt tall, radius 18 is a pill, but this is a filter control, not an eyebrow bubble; label 15 / 600; active: ink fill `#f5f5f7` with `#0a0a0b` text; inactive: raised surface). Leading chip "All". Each chip shows the real platform icon at 16 pt. One row, scrolls sideways, never wraps.
- Sections down the page, each with a title 3 heading and a "See all" text button:
  1. "Paid now" (campaigns, only if any are open)
  2. "Ready to post" (the approved post library)
  3. "Your posts" (submitted, with status)
- Ready post row: 64 pt square thumbnail (radius 12) or platform icon tile if there is no media, headline = first line of the caption, subhead = platform and format ("Instagram caption"), trailing round 36 pt Copy button (line glyph). Tap the row opens the post detail sheet (large detent): full caption in body 17/24, "#ad" visible, one blue button "Copy with my link", secondary text button "Open Instagram". After copy, the button becomes "Posted it? Add the link" which opens submit.

### Pattern 2. Campaign cards that lead with the rate (Whop Content Rewards, TikTok Creator Rewards)
Third-party guides say each Content Rewards campaign card shows the rate per 1,000 views, total and remaining budget, allowed platforms and category (OpenClip, Sirency guides). Our teardown also records spent over budget and creator count on the public strip (`contentrewards-teardown.md` line 133). Whop's task card is a whole-card button with a 40 px logo, kind over name, and a small "Start" action (radius 16, padding 16) [Whop]. TikTok gives each video its own page with RPM and qualified views (TikTok newsroom).
Copy for us:
- "Paid now" is a horizontal carousel of wide tiles (280 x 156, radius 20, raised surface, 16 padding), snapping per tile. This is a carousel of campaigns, not a stat grid: each tile holds one rate, written as a sentence.
- Tile content: campaign name (headline), rate in title 2 22 pt ("$2.00 per 1,000 views"), cap in subhead ("Up to $60 a post"), platform icons row 20 pt, state at bottom left as ink text plus dot ("Joined", "Apply", "Opens 22 Dec"). Budget remaining as a thin 4 pt bar if the server sends it.
- Tap opens the campaign detail (pushed screen): name as large title, rate sentence, rules as a checklist (see Pattern 3), example posts, one sticky bottom button: "Join" / "Apply" / "Submit a post" depending on state.

### Pattern 3. Rules as a checklist, not numbered prose
Why it works: a checklist reads as "things to do" and can be ticked in the submit flow, which is where Content Rewards puts its requirements checkbox (our teardown, Whop earner flow).
Copy for us: each rule is a row with a 22 pt line check-circle glyph and the rule in body text. On submit, the same rules appear with real checkboxes and the Submit button stays off until all are ticked. "Posting rules" for the whole program is one row at the bottom of Post and in Me > Help, not a row at the top of every list.

### Submit a post (sheet)
- Large-detent sheet, Cancel at leading edge, no Done; the action is the bottom button [HIG: Cancel leading].
- Step 1: paste field auto-filled from the clipboard if it holds a URL from a known platform (show "Paste from clipboard" chip), platform detected and shown with its icon. Step 2: rules checklist. Step 3: "Submit for review" blue button. Success: the sheet collapses, success haptic, toast "Sent for review. We'll tell you when it's checked."
- Your posts rows: thumbnail or platform icon, first line, status as text plus dot: "In review" (45% ink dot), "Approved" (blue dot), "Not approved" (ink, tap for reason). No red or green.

Empty states:
- No campaigns open: hide the "Paid now" section completely rather than an empty box.
- No ready posts: "New posts land here every week." No button.
- No posts submitted: "Post one of the ready posts, then add the link here." Button "Pick a post".

---

## 5. Earnings

Job: "How much, when does it land, how do I get it?"

### Pattern 1. Hero figure with a scrubbable line chart (Robinhood)
Robinhood lets you long-press the chart to scrub to a point in time, with range switching underneath (robinhood.com support, "Using advanced charts"; Pratt critique 2025 calls the interactive chart and timeframe switching the part that works). Why it works: one number, and the chart explains it without a second number on screen.
Copy for us:
- Large title "Earnings". Hero "Available" `hero` 48 pt. Sentence under it: "AUD 84.80 pending. Pending money becomes available 14 days after a sale."
- Line chart, 180 pt tall, full bleed, 2 pt blue line, area fill blue at 12% fading to 0, no axes, no grid, one dashed hairline at the start value. Long press to scrub: the hero figure changes to that day's cumulative total and the label to the date; `selectionAsync` on each day tick. Release springs back.
- Range under the chart as plain text buttons, not a boxed segmented control: "1W 1M 3M 1Y All", 13 / 600, active = ink with 8% white pill behind it (Whop's range pills: 24 px tall, radius 8 [Whop]).
- The commission chart is cumulative so a creator with two sales sees a rising step line, not two lonely grey bars.

### Pattern 2. One payout button, sticky (Cash App, Whop Workforce)
Copy for us: "Request payout" is a full-width blue button, 52 pt, pinned above the tab bar on this screen only when available is above zero. When zero: the button is not shown; a footnote explains "You can request a payout once money is available." Tap opens a medium-detent confirm sheet: amount (title 1), "To bank account ending 678", "Paid by hand, usually within X days" only if the server sends that wording, blue "Request AUD 24.00". Success haptic plus toast.

### Pattern 3. History as a grouped list with a per-item page (TikTok per-video page, YouTube Studio estimated revenue column)
YouTube Studio's Content tab added an estimated revenue column per video and merged alerts into one Notices column (ppc.land, Social Media Today). Why it works: each money line maps to the thing that earned it.
Copy for us:
- Segmented control is gone. Two sections on one scroll: "Money" (sales and campaign payments, newest first) and "Results" behind a row "See your results" that pushes a results screen.
- Money row: leading 36 pt icon tile, headline "Seat sale" or campaign name, subhead date, trailing amount in headline with tabular figures, and under it the state in footnote ("Available", "Pending until 8 Jan"). Tap opens a detail sheet with a simple timeline: Sale made, Pending 14 days, Available, Paid.
- Payouts are a third section, "Payouts", each row "Paid to bank ending 678" with date and amount.
- Results screen: one funnel told as rows, not tiles: Clicks, Registrations, Attended, Sales as four list rows with the number trailing each row and a thin bar under each showing share of clicks. Filter by link and range at the top as text buttons. Figures come from the server only.
- "Buyer details are never shown." stays, as footnote at the very bottom.

Empty: "Your first sale shows up here. You earn 5% of what the sales team collects from people who came through your link." Button "Share my link". No projections, no "you could earn".

### Sale made celebration
- Trigger: a new sale event since last open, or the push tapped.
- Full-screen moment for 1.8 s over the current tab: background dims to 70%, the amount scales from 0.8 to 1.0 with a spring (stiffness 220, damping 14, slight overshoot), success haptic, a short burst of small blue and white particles from the logo mark's core dot. Text: "You made a sale" and "AUD 48.00 pending. Available on 8 Jan." Button "Nice" to dismiss; tap anywhere also dismisses. Once per sale, never on refresh.
- Respect Reduce Motion: show the same text without particles or scale.

---

## 6. Me

### Pattern 1. Profile header then grouped settings (iOS Settings, Threads profile)
Copy for us: 64 pt avatar (initials on raised surface), name in title 2, creator code in subhead with a Copy glyph. Below, grouped list containers (radius 20, raised, inset hairlines, 52 pt rows, 28 pt icon tile at leading edge).

### Pattern 2. Fewer groups, clearer names
Groups: "Account" (Payout details, Notifications, Connected accounts), "Your links", "Help" (Posting rules, How it works, Contact the team), "Legal" (Privacy, Terms), then "Sign out" as a plain centred text row in ink, not red.

### Pattern 3. Toggles only for true on/off
"Show my name on the leaderboard" stays a switch, but the switch tint is the brand blue only when on, and the row moves into "Account".

---

## 7. Sign in

### Pattern 1. Logo, one line, one field, one button, keyboard up
Copy for us: mark 56 pt, 64 pt from the top safe area. Title "Creator Army" largeTitle 700. One line "Sign in with the email you applied with." Email field 52 pt, radius 12, raised surface, autofocused with keyboard open, `textContentType="emailAddress"`. Button pinned above the keyboard, 52 pt, enabled state full blue; disabled state is raised surface with 45% ink (not a muddy dark blue). Privacy and Terms as 13 pt footnote links in 60% ink at the bottom, not blue.

### Pattern 2. Check-your-email state with a code fallback
After submit: same screen, title "Check your email", the server's neutral sentence, a 6 box code field, and "Open Mail" text button. Success haptic when the code verifies.

### Pattern 3. No dead air
Spinner inside the button while sending; the button keeps its size.

---

## 8. Mistakes in the current screenshots, with the fix

Screens: `screens/mobile/1-sign-in.png` to `6-me.png`.

### Global
1. Five text-only tabs with "Ready posts" shrunk to a smaller size to fit. Fix: four tabs with icon over a 10 pt single-word label: Home, Post, Earnings, Me. Merge Ready posts and Paid posts into Post.
2. Active tab is a dark navy rounded box behind the label, which reads as a button, not a selection. Fix: filled icon plus full-ink label for active; no box.
3. Tab bar labels have no icons, so the bar looks like a web nav. Fix: one line icon set, filled when active.
4. Inbox is a "• Inbox 3" text label. Fix: bell icon, 44 pt hit area, blue dot when unread.
5. Everything sits on the same weight (300 to 400) and roughly the same size. Fix: the type scale in 0.1; 34/700 titles, 17/600 row titles, 15/400 secondary.
6. Dark blue `#3b82f6` buttons appear three or four times per screen. Fix: one filled blue button per screen; others become text buttons or a quiet row.
7. Meta lines like "Instagram. caption" and "LinkedIn. post" use a full stop as a separator. Fix: the platform icon in front and the format as plain text ("Caption", "Script"), no separator.
8. No icons in any list row, so rows are walls of text. Fix: 36 pt icon tile or platform icon on every list row.
9. No pull to refresh, skeletons or haptics are visible in the design. Fix: section 0.3.

### Sign in
10. Disabled button is a muddy navy that looks broken. Fix: raised surface with 45% ink when disabled, full blue when valid.
11. Privacy policy and Terms are blue text, competing with the button. Fix: 13 pt footnote in 60% ink, bottom of screen.
12. Large empty lower half while the keyboard is down. Fix: autofocus the field so the keyboard is up and the button sits above it.

### Home
13. Four blue or grey primary buttons stacked (Share my link, Copy, Turn on notifications, Request payout) plus Submit a post. Fix: one blue "Share my link"; Copy becomes a trailing text button on the link row; notifications becomes a progress row; payout moves to Earnings; submit moves to Post.
14. The raw URL `https://creators.example.com/c/sam-k` is shown as body text at full size. Fix: show it as footnote in 60% ink inside the link row, without the `https://`.
15. Money sits below the fold under the onboarding step. Fix: hero figure first, then the share button, then the next step, then activity.
16. "AUD 24.00" hero uses a thin weight and the currency code at the same size as the number. Fix: number at 48/600 with tabular figures; "AUD" as a 20 pt prefix at 60% ink, or drop the code when the account currency is fixed.
17. "Pending AUD 84.80. Paid AUD 24.00." reads like a receipt. Fix: "AUD 84.80 on the way. AUD 24.00 paid so far."
18. "Today's post" is cut off at the bottom with no visual container. Fix: drop it from Home; the feed replaces it, and Post owns content.

### Ready posts
19. A segmented control of four ("Ready posts / This week / Opening lines / Training") with the label crushed. Fix: remove. "This week" becomes a section in Post; opening lines and training move to Me > Help or into the post detail.
20. "Posting rules" row at the top of the list pushes content down on every visit. Fix: show rules inside the post detail and submit flow; one "Posting rules" row at the bottom of Post.
21. Platform filter chips wrap to two lines. Fix: one horizontal scroll row with platform icons.
22. Every row has its own large "Copy with my link" grey button, making a stack of identical buttons. Fix: a small round Copy icon button trailing each row; the full "Copy with my link" button lives in the detail sheet.
23. Chevron and a button on the same row give two tap targets with unclear meaning. Fix: whole row opens detail; the trailing Copy icon is the only inner target.

### Paid posts
24. Two segmented controls stacked (Board / My posts, then Newest / Highest rate). Fix: one scroll with sections "Paid now" and "Your posts"; sort becomes a single text menu button ("Newest") on the section header.
25. "3 campaigns" count line adds nothing. Fix: remove.
26. Rules rendered as "1. Say #ad in the first line" plain numbered text. Fix: checklist rows with a check-circle glyph, shown in detail and submit.
27. Rate shown twice ("Per 1,000 views" then "$1.50 per 1,000 views, up to $40.00 per post"). Fix: one rate line at title 2, cap on the line under it.
28. State ("Opens 22 Dec", "Apply", "Joined") floats mid-right, competing with the chevron. Fix: state at the bottom of the campaign tile as text plus dot; action as the sticky button on the detail screen.
29. Sticky "Submit a post" button covers the last campaign. Fix: submit lives in the campaign detail and in the post detail; on the list, add bottom content inset equal to any sticky element.

### Earnings
30. Segmented "Money / Results" splits one story into two pages. Fix: one scroll; Results is a pushed screen from a row.
31. "Available to pay out" figure and paragraph repeat Home exactly. Fix: Home shows the figure only; Earnings adds the chart, the timeline and the history, and holds the payout button.
32. Grey bar chart with two isolated bars on a dashed baseline. Fix: cumulative blue line chart with area fill and scrub.
33. 7D / 30D / 90D / 1Y in a boxed segmented control. Fix: plain range text buttons under the chart.
34. History rows show the amount as the title and the date as subtitle with status far right. Fix: title = what earned it ("Seat sale"), trailing amount, status in footnote under the amount.

### Me
35. Values are shown as row titles ("Sam" with "Display name" under it, "sam-k" with "Creator code. Tap to copy."). Fix: profile header with name and code; rows are labels ("Display name") with the value trailing in 60% ink.
36. Long single list with section labels in grey caps-like weight. Fix: grouped containers, four groups, icon tile per row.
37. Toggle row sits between profile rows. Fix: move to Account group.

---

## 9. Proposed information architecture (4 tabs)

| Tab | Root screen holds | Primary action |
|---|---|---|
| Home | Bell, hero Available figure, Share my link, link row, next step row, Activity feed | Share my link |
| Post | Platform chips, Paid now carousel, Ready to post list, Your posts list | Copy with my link (in detail), Submit a post (in detail or after copy) |
| Earnings | Hero, scrub chart, ranges, Money list, Payouts list, Results row | Request payout (only when available) |
| Me | Profile header, Account, Your links, Help, Legal, Sign out | none |

Why Post merges ready posts and campaigns: both answer "what do I post?" and both end in the same submit sheet. Splitting them made the creator choose a tab before choosing content, and doubled the rules lists.

---

## Sources

- Apple HIG, Typography (Dynamic Type tables, 17 pt default, 11 pt minimum): https://developer.apple.com/design/human-interface-guidelines/typography
- Apple HIG, Tab bars: https://developer.apple.com/design/human-interface-guidelines/tab-bars
- Apple HIG, Sheets (detents, grabber, swipe to dismiss, Cancel placement): https://developer.apple.com/design/human-interface-guidelines/sheets
- Apple HIG, Playing haptics: https://developer.apple.com/design/human-interface-guidelines/playing-haptics
- Linear, "Linear spin on Liquid Glass": https://linear.app/now/linear-liquid-glass
- Robinhood support, Using advanced charts: https://robinhood.com/us/en/support/articles/using-advanced-charts
- Pratt IXD, Design critique of Robinhood iOS (2025): https://ixd.prattsi.org/2025/02/design-critique-robinhood-ios-app/
- Revolut community, UI Overhaul threads: https://community.revolut.com/t/ui-overhaul/147896
- Mobbin, Cash App wallet screen: https://mobbin.com/explore/screens/e07a4df3-35d5-4fac-bc78-289aa1ceb6ef
- Gerald, Cash App home screen guide: https://joingerald.com/learn/banking--payments/cash-app-home-screen
- TikTok newsroom, Creator Rewards Program: https://newsroom.tiktok.com/introducing-the-new-creator-rewards-program
- PPC Land, YouTube Studio Content tab revenue column: https://ppc.land/youtube-studios-content-tab-gets-a-notices-column-and-estimated-revenue-view/
- Social Media Examiner, Instagram professional dashboard: https://www.socialmediaexaminer.com/instagram-professional-dashboard-streamline-your-instagram-management/
- OpenClip, Whop clipping guide (campaign card fields): https://openclip.app/guides/whop-clipping-guide
- Mobbin glossary, Empty state: https://mobbin.com/glossary/empty-state
- Atlassian design, Empty state: https://atlassian.design/foundations/content/designing-messages/empty-state
- reanimated-touchable-scale defaults (press spring values): https://www.pkgstats.com/pkg:reanimated-touchable-scale
- Local: `research/whop-design-tokens.md`, `research/contentrewards-teardown.md`, `creator-app/DESIGN.md`
