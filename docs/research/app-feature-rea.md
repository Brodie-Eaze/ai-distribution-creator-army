# Creator earning apps: feature teardown for the Creator Army iPhone app

Date: 14 Dec 2026. Scope: creator-facing features only, no visual styling. Whop and Content Rewards are already covered in `whop-rea-inventory.md`, `WHOP-TEARDOWN.md`, `contentrewards-teardown.md`, `whop-ui-walk.md` and `mobile-v2-references.md`, so they are not repeated here.

Method. Public surfaces only, no logins: the App Store Search and Lookup API and version history pages, the public JavaScript bundles each company serves to every visitor of its web app, and public help centres. Bundles were fetched as plain files and their strings and route tables were read statically. Nothing was executed, no paywall or bot check was touched and no iOS binary was downloaded. The REA browser tools were not needed because both bundles are served as plain static files.

Our app was read from `apps/mobile/src` and the server topic list in `backend/lib/mobile-data.js`.

## 1. Chosen apps and why

| App | App Store (US, 14 Dec 2026) | Why |
|---|---|---|
| ShopMy (primary) | 4.91 from 5,421 ratings, v3.0.17, updated 10 Dec 2026 (id 6443850511) | The highest rated creator affiliate app with a real rating base. Its model is closest to ours: tracked links, pending then locked commission, weekly payouts, brand campaigns with link and post submission, a tier system and creator referrals. Its web bundle includes the mobile app's own deep link screen map, so app screens can be confirmed from code. |
| LTK Creator (secondary) | 4.43 from 669 ratings, v5.30.0, updated 7 Dec 2026 (id 632918824) | The largest creator commerce network. Its listing claims 40 million monthly shoppers and 8,000 retailers (their claim, not verified). Its mobile-first habits (scheduled posts, drafts, 7 and 30 day earnings, next payout date, creator referral by QR) map well onto our posting loop. |

Not chosen. Beacons scores 3.12 from 104 ratings, too weak. Amazon's creator app (Amazon Live Creator) scores 2.79 from 94. TikTok Studio scores 4.83 from 40,827, but it pays for views, not referrals, and has no public bundle. Instagram's professional dashboard is not an earning-by-link product. Whop scores 4.81 from 62,355 and is already covered.

## 2. Feature inventory

Key to the "Ours" column: "Have" means our app does it. "Partial" means some of it is there. "Missing" means not in the app. "Data only" means the API returns it but no screen shows it.

Sources, shortened in the table:
- SM-JS: `https://shopmy.us/static/index-BfGZSWxT.js`
- SM-MAP: the deep link screen map inside SM-JS (`y={opportunity:..., creator_tier:{app:()=>"/links/tier"}...}`), which lists the iOS app's screens
- SM-HELP-LINKS: `https://shopmy.helpkit.so/the-shopmy-app/3ViMaZXyQ1gadxVT2SG6i3/how-do-i-track-my-links-and-earnings/8n9dA9MhM54BAoBFppii7g`
- SM-HELP-PAY: `https://shopmy.helpkit.so/payment/43V9gf7Co7gb6ZT2oTe8eM/payment-faq/43V9gf7Co5t5aH6rWwpwyi`
- LTK-HOME, LTK-REF, LTK-SET, LTK-MAIL: `https://creator.shopltk.com/assets/Homepage.26d256d6.js`, `Referrals.ace18138.js`, `Settings.7a03667a.js`, `EmailPreferences.f1b18946.js`
- LTK-JS: `https://creator.shopltk.com/assets/app.0c5843b4.js`
- LTK-AS: the App Store listing and release notes for id 632918824

### ShopMy

| Feature | Labels as shown | How it works | Source | Ours |
|---|---|---|---|---|
| Link performance chart | "Link Performance", toggle "Clicks" / "Commission" | A weekly chart on Home. The toggle switches the series. | SM-HELP-LINKS | Have: Home "This week" chart, `app/(tabs)/home/index.tsx`. Results 7/30 day, `app/results.tsx` |
| Earnings summary | "All Earnings": today's earnings, "Next Payment", "Lifetime Earnings" | A summary block on Home that opens the Earnings tab. | SM-HELP-LINKS, SM-HELP-PAY | Have: ready/pending figure, `app/(tabs)/earnings/index.tsx` |
| Link list with status | Status labels "No recent activity", "Recently copied or shared", "Has clicks", "Has orders". Sort by "Recently Created", "Most Clicks", "Most Orders", "Highest Earned". Date range control. Search. | Each link row carries a progress status that moves as the link gets used. It also shows clicks, orders and earnings. | SM-HELP-LINKS | Partial: `app/links.tsx` shows clicks and sign-ups per link. No status label, no sort, no date range (fixed at 30 days). |
| Per link performance page | Deep link `pin_performance` goes to `/links/pin/:id/performance?tab=clicks`, and `links_clicks` goes to `/links/performance?tab=clicks` | A page per link with a clicks tab. "See where your clicks come from: social media, websites, and your storefront." | SM-MAP, SM-JS | Missing: "By link" rows in `app/results.tsx` cannot be tapped. `by_platform` is returned by `/results` but not shown (Data only). |
| Earnings by month | Earnings tab by month and year. Tap a month to see paid and pending. Filter by earning type. "Payments" toggle shows upcoming and recent payouts with status. | A drill-down from year to month to entries. | SM-HELP-LINKS | Partial: Pending/Ready/Paid list and payout detail in `app/(tabs)/earnings/index.tsx` and `app/payouts/[id].tsx`. No month grouping. |
| Commission states | "Pending", "Locked Earnings", "Amount Locked", "Eligible for payout", "Commission pending". "A pending commission can still be reversed, for example after a return." "Commissions lock after the return window closes, the purchase is verified, and the retailer pays ShopMy." Their text then gives a usual wait of 30 to 120 days. | Pending becomes locked when funds arrive. Locked is paid in the next weekly run, Fridays. A minimum balance applies. | SM-JS, SM-HELP-PAY | Have: 14 day hold, release timeline and Pending/Ready/Paid in `app/(tabs)/earnings/index.tsx` and `components/timeline.tsx`. Ours shows release dates, which is clearer. |
| Payment sent push | "Payments: Get a notification the moment a payment is sent to your PayPal or Stripe account." | Push on payout sent. | SM-JS (settings list) | Have: topic `payout_sent`, `backend/lib/mobile-data.js` |
| Earnings goal | "Set your monthly goal", "Monthly Goal", "Stay consistent and grow your earnings by setting a monthly earnings goal.", "Your goal can only be updated once per calendar month.", "past your goal", "Remove your goal?" | The creator sets a monthly amount. Progress and "past your goal" show in Payouts (deep link `goals` goes to `/payouts?goal=open`). Reminders go out under Earnings Milestones. One edit per month. | SM-JS, SM-MAP | Missing |
| Milestone and activity pushes | "Link Activity: Get notified when your links start getting clicks and reach milestones." "Earnings Milestones: ... your highest earning day, week, or month so far, and monthly goal reminders." "Orders: daily commission milestones." "Weekly Performance Updates: Get weekly updates about your performance and updates for the week ahead." | Server-detected firsts and personal bests are pushed. A weekly summary is pushed. | SM-JS (notification settings list) | Missing: our topics are registration, attended, sale, payout_sent, workshop_reminder, drop, creative, announcement and security (`backend/lib/mobile-data.js`). There is no first-click push, personal-best push or weekly summary. |
| Creator tier | Tiers "Enthusiast" (score 0, "Just Getting Started"), "Ambassador" (30), "Trendsetter" (70), "Icon" (85). "Your Tier Progress", "points until [next] Status", "Unlock more features", "Level up your creator tier by completing tasks and reaching milestones." Starter tasks: "Bio Added", "Social Media Linked", "Photo Uploaded". | A score from 0 to 100 sets the tier. Each tier lists what it unlocks, for example "Priority consideration for Opportunities" and "Ability to initiate chat with brands". If the score falls below the tier minimum, a grace warning shows: "You still have N days to get your points back up above your tier minumum" (spelling theirs; 14 days in code). Scoring inputs include clicks and sales consistency as "the monthly average over the past 3 months". The app screen is `/links/tier`. | SM-JS (`R2()` tier table), SM-MAP | Partial: Me has a level ring, a progress bar and milestones (`app/(tabs)/me/index.tsx`, `/results` milestones). There are no named unlocks and no grace warning. |
| Creator referrals | "Creator Referrals", "Direct Referral Link", "Invite Creators to ShopMy", "Copied Invite URL", referral counts by tier, "Referral Credit". Reward text: "Earn up to $1,000 for each creator you refer + up to 20 bonus points towards your creator tier." | The creator shares an invite link. Referred creators are counted by the tier they reach within 12 months. The referrer gets a cash bonus per tier reached and tier points. A Referrals push fires "when someone joins or reaches a new tier". The deep link is `invite`. | SM-JS, SM-MAP | Missing |
| Comment-to-DM ("ShopMy DM", "Smart DM") | "ShopMy DM sends the link when a comment on a post or Reel shows interest in a product." "Personalize your comment replies", "Saved Comment Replies", "Thanks for commenting! Here's the link:", "Public reply on the comment", "New comments will not get a DM. Comments already answered stay answered." "Send it as one card or as a swipeable carousel with up to 10 links in one DM." | Connected Instagram. When a comment shows interest, the system DMs the link and posts a rotating public reply such as "Check your DMs!" (never the same twice in a row). Per-post on/off and a custom message. Story replies are handled too. Screens: `smart_dm_post`, `smart_dm_stories`, `smart_dm_analytics`, `smart_dm_dms`. Pushes: "Post and Reel Reminders", "Story Reminders". | SM-JS, SM-MAP | Missing |
| Social mention tracking | "Days with Social Mentions", "The social tag must be visible on your mention. Hidden tags will not count.", "[name] does not have a connected TikTok account, meaning that we are unable to track videos...", "Connected Accounts" (`/links/social`) | Connected accounts let ShopMy find the creator's posts on its own. A push fires on "social account disconnection". | SM-JS, SM-MAP | Partial: `app/me/accounts.tsx` links accounts, but posting is manual ("Mark posted" on Home) and views are self-reported with a screenshot (`app/posts/[kind]/[id].tsx`). |
| Brand opportunities | `/opportunity/:id`, `/opportunity/:id/submit-link`, `/opportunity/:id/submit-mention`, "Complete your deliverables to become eligible for payment." | Campaign briefs with link or post submission, then payment. | SM-MAP, SM-JS | Have: campaigns and post submission, `app/posts/[kind]/[id].tsx`, `CampaignDetail` in `lib/types.ts` |
| Chat with brands | `/chat`, deep link `brand_chat`, "Direct Messages", "General Messages: Wider updates or announcements" | Two-way chat plus broadcast messages. | SM-MAP, SM-JS | Partial: Inbox is one-way (`app/notifications.tsx`). Support is a mailto link (`app/(tabs)/me/index.tsx`). |
| What's New | "What's New", "See What's New", route `/whats-new`, `/latest` | A feed of product and program updates. | SM-JS | Data only: `home.announcements` is returned by `/home` but no screen renders it (grep finds no use in `app/` or `components/`). |
| Link tools | "Quick Link", "Snapshop", Safari extension, "mobile keyboard" | Ways to make product links anywhere. | SM-JS | Not relevant: we have one destination. Tracking links per platform exist in `app/links.tsx`. |

### LTK Creator

| Feature | Labels as shown | How it works | Source | Ours |
|---|---|---|---|---|
| Home earnings | "7 Day Earnings", "30 Day Earnings", "No earnings yet.", "See how to earn quickly", "Last updated at [time]" | A 7/30 switch on Home with a last-updated stamp. | LTK-HOME, LTK-JS | Have: 7/30 in `app/results.tsx`, "updatedAt" handled in `LoadError` |
| Next payout | "Next payout", "Payout date", "Payment due" | Shows the next payout amount and date on Home. | LTK-HOME | Have: release timeline in Earnings |
| Recent activity feed | "Recent transaction activity", "No activity yet", "See how to start selling", "View more recent transaction activity" | A chronological list of earning events on Home. | LTK-HOME | Data only: `/results` returns `events` (`lib/types.ts` `Results.events`), but no screen renders it. |
| Scheduled posts and drafts | "Schedule post", "Post scheduled!", "Change schedule", "Scheduled posts will appear here", "Drafted on", "Bulk upload your content to save as drafts for publishing in the LTK Creator app." | The creator picks content and a time. The app publishes or reminds at that time. | LTK-JS, `SchedulePostDesktop.708f9aec.js` | Missing |
| Creator referral with QR | "Invite creators to LTK and you both get $25.", "Earn $25 if your referral is approved. The creator you refer also gets $25 after creating their first post.", "Scan the QR code to download the LTK Creator app and share your referral link." | A two-sided invite. The referral is approved after the invitee's first post. | LTK-REF | Missing. We also have no QR code for the creator's own link. |
| Instant payout | "Get paid faster with Instant Payout", "Instant payout · %{fee}% fee", "Payout method updates are unavailable during our weekly payout processing. Try again after Friday 11 AM PT." | An optional fee-based instant payout. The weekly run is Fridays. | LTK-JS, LTK-AS (release note) | Not recommended: it shows a fee. Our payout request is in `app/payout-request.tsx`. |
| Gift Guide | "Tap Create, choose Gift Guide" | Curated product sets with one share link. | LTK-AS (release notes, Dec 2026) | Not relevant |
| Caption help | "Write a caption full of keywords to increase your discoverability!", "Categorize your post. Select up to 3 below" | Caption and category prompts at publish. | `CaptionHashtag.ca5dee3c.js` | Have: our kit supplies the caption (`app/kit/[id].tsx`) |
| Trending | "Trending Searches" | Shows what shoppers search for now. | LTK-HOME | Partial: "today's pick" on Home plays a similar role |
| Email topics | "Sales & Promotions", "Shop Strategy & Personalized Performance Insights/Updates", "LTK 1:1 Creator Success or Team Member Communication", "Product & LTK Event Updates" | Opt-in groups. | LTK-MAIL | Have: push topics in `app/me/notifications.tsx` |
| Creator Success contact | "Need help growing your business? Contact Creator Success for strategy, tips and insight." | A help entry on Home. | LTK-HOME | Partial: mailto in Me |
| Settings | "Allow @tags from", "Share location", "Display currency", "Short linking preference" | Account controls. | LTK-SET | Not relevant |

## 3. Missing from our app, ranked

Ranked by value to a creator. Every note keeps to our rules: no commission rate, price or partner fee on screen, no income claims, no invented numbers, no subtitle text under titles, no KPI tile grids, no green, and "joined as a partner".

### 1. Comment-to-DM link sender (ShopMy DM)

Belongs in Me > Social accounts, with a per-post switch on each posted kit item. A creator's audience comments a keyword such as "WORKSHOP". The system sends the commenter a DM with the creator's tracked link and posts a short public reply that rotates between a few options, never the same one twice in a row. This turns comments into clicks without "link in bio" friction, and it is the biggest lever on clicks per post. It needs the Instagram Graph API messaging permissions and Meta app review. It should launch on Instagram only, and the DM must carry the disclosure. Every DM goes through the creator's own tracking link so attribution holds for the 90-day window. Show the creator a plain count of DMs sent per post in Results. Never show what a sign-up is worth.

### 2. Activity feed

Belongs on Home under the chart, with a "See all" link to Results. Each row reads as one event in time: a click from a tracking link, a workshop sign-up, a sign-up who attended, a referral who joined as a partner, and a payout sent. The `/results` endpoint already returns `events` with `ts`, `kind`, `text` and `amount`, so this is mostly a list component. Amounts follow the existing "Show amounts in notifications" preference and stay hidden by default. It matches LTK's "Recent transaction activity". It makes the 90-day attribution visible as it happens, instead of only at the moment of a sale.

### 3. Automatic post detection

Belongs in Me > Social accounts, and it replaces the manual step behind "Mark posted" on Home. Once an account is connected, the server reads the creator's new public posts and matches them to kit items by caption or link. It then marks the item posted and extends the streak on its own. On campaigns it fills in the view count, so the screenshot upload in `app/posts/[kind]/[id].tsx` becomes a fallback. ShopMy uses the same approach ("Days with Social Mentions", "Hidden tags will not count") and pushes when an account disconnects. Keep "Mark posted" for platforms we cannot read.

### 4. Schedule a post reminder

Belongs on the kit detail screen (`app/kit/[id].tsx`) as a "Schedule" button next to Copy caption, with a "Scheduled" row on the Post tab. The creator picks a time. At that time a local notification opens the same kit item with the caption ready to copy and the right tracking link for the chosen platform. This is LTK's "Schedule post" adapted to our app, which cannot publish for the creator. It supports the posting streak without adding nags the creator did not ask for.

### 5. First-click, personal-best and weekly summary pushes

These are new server topics, so they appear automatically in Me > Notifications. Proposed pushes: the first click on a new tracking link, the best click week so far, the first sign-up in a month, and a Monday summary of last week's clicks and sign-ups with a deep link to Results. They are modelled on ShopMy's "Link Activity", "Earnings Milestones" and "Weekly Performance Updates". Personal bests compare the creator only with their own history. Dollar amounts stay off unless "Show amounts in notifications" is on.

### 6. Per-link detail page with status and source

Belongs in Links (`app/links.tsx`) and the "By link" rows in Results, which become tappable. The page shows a 30-day daily clicks line for that link, its sign-ups and partners, and the platform it was made for. Each row in the list gets ShopMy's style of status: "No recent activity", "Recently copied", "Has clicks", "Has sign-ups". The list gets sort options for most clicks and most sign-ups. Results gets a "By platform" section from the `by_platform` data the API already returns. Previous-period counts (`previous`) can go in the sentence under the hero figure, not in tiles.

### 7. Tier unlocks and a grace warning

Belongs in Me, below the level progress bar, on a "Your level" screen. It lists what the next level unlocks in plain words, for example earlier access to the weekly drop, first pick of campaigns, or a feature on the leaderboard. Unlocks must be things the team actually grants, never cash amounts. If the creator's recent activity drops below the level minimum, one line says how many days they have before the level changes, as ShopMy does with its 14-day grace. The milestone data already comes from `/results`. Unlock lists and grace rules need a server table, and the team decides the values. None are proposed here.

### 8. Refer a creator, with a QR code

Belongs in Me under Account, as "Invite a creator". The creator gets an invite link and a QR code. The list shows invited creators with plain status: invited, applied, approved, first post made. ShopMy and LTK both run this loop. LTK only approves a referral after the invitee's first post, which suits our first-three-posts review. Any reward is set by the team and shown only as the team words it. No figure is shown until one exists. The same QR sheet can show the creator's own main link for in-person sharing, a gap in `app/links.tsx` today.

Also missing but ranked lower: a creator-set monthly goal (ShopMy "Set your monthly goal"; if built, make it a posts or sign-ups goal so it carries no income framing), in-app chat with the team instead of the mailto link, month grouping in Earnings, and rendering the `announcements` and `next_move` fields that `/home` already returns.

## 4. Not copied, on purpose

- Commission rate on each link (ShopMy shows it on every link row). Our rule: never show the rate.
- Instant payout with a percentage fee (LTK). It shows a fee.
- Cash referral and tier bonus figures ($25, $1,000, $10/$50/$100). They are their numbers, not ours.
- Shopper-side features: Moments, Circles, Gift Guides, Snapshop, Quick Links.

## 5. Unverified

- ShopMy's iOS screens are inferred from the deep link map and help centre. The map names app routes (`/links/tier`, `/links/social`, `/links/earnings?tab=payments`, `/links/pin/:id/performance`), but the bundle is the web app. Exact iOS labels may differ.
- LTK's creator analytics screens could not be confirmed. The public web bundle has no analytics strings, and the help centre was not found in public search. "Analytics and insights", "Post Alerts" and "LTK Co-Pilot" come from the App Store description only.
- ShopMy's App Store release notes for creators are mostly "Continued improvements and bug fixes", so they add nothing.
- Store ratings are US storefront figures from the iTunes Lookup API on 14 Dec 2026.
