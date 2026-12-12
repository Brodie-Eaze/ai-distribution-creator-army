# Whop master teardown for the Creator Army build

Compiled 12 Dec 2026 from three research passes. This file replaces the earlier teardown.

Source tags:
- [docs] public documentation. That means Whop's help center, developer docs and OpenAPI spec, plus the published help center and FAQ of Content Rewards Inc., which now runs Content Rewards. Where a fact comes from Content Rewards Inc. rather than Whop, the line says "CR docs".
- [code] Whop's shipped web app code (routes, operations, enums, constants), read signed out.
- [ui] a logged-in, read-only walk of the personal side and one business dashboard. Nothing was joined, started, paid, saved or submitted.

INFERRED marks a reading of how things connect that no source states. UNCONFIRMED items are listed in section 7. No usernames, balances, business ids or personal details from the research are reproduced here.

One fact shapes everything below. Content Rewards (pay per 1,000 views) is now run by Content Rewards Inc. as its own marketplace. Whop handles campaign funding, withdrawals and the related KYC [docs]. Whop's native clipper product is Bounties, filed under the API group "Workforce", which pays a fixed reward per accepted submission and has no per-view pricing [docs].

---

## 1. The shell

### 1.1 Layout

- Two rails on the left, top bar across the page, content in the middle [ui].
- Far-left rail: "Personal", one square tile per business (initials), "Start a business" (+) [ui].
- Second rail, personal account: "Home", "Invest", "Messages", "Partners", "Affiliates", "Trends", "Workforce", and "Settings" at the bottom [ui].
- Second rail, business account: "Home", "Analytics", "Products", "Payments", "Customers", "Websites", "Ads", "Affiliates", "Partners", "Capital", "Cards", "Invest", "More", "Add" (goes to the app store), "Developer", "Settings" [ui].
- Business "More" menu: "Workforce" (badge "Beta"), "Checkout links", "Invoices", "Promo codes", "Community", "Team", "Subaccounts" [ui].
- Theme: near-black background, cards a lighter grey with large rounded corners, white type, blue primary buttons, green for money going up [ui]. The avatar menu also offers system, light and dark theme radios [ui].
- The app is a Vite build with TanStack Router, 433 route ids, 130 of them under the business dashboard `/_app/dashboard/$bizId/` [code].

### 1.2 Top bar

| Control | Exact labels | Source |
|---|---|---|
| Logo | "Whop home" | [ui] |
| Search | Modal with "Search" input, empty state "Find anything" and "Start typing or use commands with "/"". On a business it becomes combobox "Search [business]" | [ui] |
| AI chat | Shortcut ⌘I. Side panel "New AI chat", "View all chats", empty state "Click a suggestion to send", composer "Ask anything" with "+" attach and mic | [ui] |
| Notifications | Panel "Notifications", empty "No notifications yet" and "New payments and mentions will show up here" | [ui] |
| Level meter | Button "LEVEL 0" with a segmented bar, hidden text "Unlock 0% fees" | [ui] |
| Avatar menu | "View profile", "Resolution center", "Orders", "Settings", "Share feedback", "Help and support", "Language >", "Legal >", "Sign out" | [ui] |

### 1.3 Level system

Purpose: a points ladder that lowers the card processing fee a business pays. Whop's docs say Levels is for businesses' processing fees, not for earner withdrawal fees [docs]. The meter still sits in the top bar on the personal side [ui].

Screens [ui]:
- Dialog "Whop Levels": "How Levels work" (?), header "2.7% processing fee", "Close", a level carousel with "Previous level" and "Next level", "See perks", "[n] pts in December", "5,000 pts to Level 1", progress bar.
- Point sources: "Cards" "10×" "View"; "Ads" "10×" "Run"; "Invest" "1×" "Trade"; "Quests" "See all".
- Quests: "Pay a bill" "+1/$1"; "Create a Whop card" "+5,000"; "Add your card to Apple Pay" "+5,000"; "Join WhopX" "+500".
- Four-step guide: "Unlock 0% fees with Whop Levels", "Earn points to level up", "Fill stages as you go", "10 levels to 0%", ending in "View my level".
- "See perks" opens "Level 0 perks" with columns "Payments from" and "Processing fee".

Data fields [code]: `level` (integer), `minimum_points` (integer), `unlocks`, `unlock_step_points` (integer), `unlock_step_discounted_volume` (USD), `fees.card_processing{percentage, fixed, region, regions, adjustable}`. Level status enum: `current`, `unlocked`, `already_lower`, `next`, `future`. Endpoints GET /levels and GET /levels/rules need no auth.

Level table, live from the public API [code]:

| Level | minimum_points | Card fee US % | EU % | BR % | unlock_step_points |
|---|---|---|---|---|---|
| 0 | 0 | 2.7 | 2.7 | 8.0 | 500 |
| 1 | 5,000 | 2.6 | 2.2 | 7.7 | 10,000 |
| 2 | 100,000 | 2.4 | 1.7 | 7.2 | 50,000 |
| 3 | 500,000 | 2.1 | 1.4 | 6.6 | 100,000 |
| 4 | 1,000,000 | 1.8 | 1.1 | 6.0 | 250,000 (unlocks trends) |
| 5 | 2,500,000 | 1.5 | 0.9 | 5.4 | 1,000,000 |
| 6 | 10,000,000 | 1.2 | 0.7 | 4.8 | 3,000,000 |
| 7 | 30,000,000 | 0.9 | 0.5 | 4.2 | 5,000,000 |
| 8 | 50,000,000 | 0.6 | 0.3 | 3.8 | 7,500,000 |
| 9 | 75,000,000 | 0.3 | 0.15 | 3.4 | 10,000,000 |
| 10 | 100,000,000 | 0.0 | 0.0 | 3.0 | 10,000,000 |

Rules:
- Points: cards 10 per USD, ads 10 per USD, trading 1 per USD, partners 1 point per 3 referred points [code]. Docs also list points for creating a Whop Card, adding it to Apple Pay and posting in WhopX [docs].
- Points reset on the 1st of each month. Level carries across all of a user's businesses. The discount is paid as a monthly rebate on unlocked volume only [docs].
- Level 0 regional card fees: ca, eu, uk, au 2.7; co, mx, cl, ar 2.9; pe 4.9; br 8.0. Level 0 unlock_step_discounted_volume is 50.00 USD [code].
- Ledger line types `levels_points_partner` [docs] and `levels_rebate` [code] exist.

---

## 2. Earner side

### 2.1 Home and Pulse

Purpose: one landing page with total balance, balances by account, alerts and a live feed of platform activity.

Screens [ui]:
- "Total balance · All balances" with a chart and "Your balance will appear here."
- "Economic Intelligence" card with "Learn more" and body "You're all caught up." The modal "Grow faster with Economic Intelligence" compares "Current Setup" with "Economic Intelligence" ("Recommended actions", "Website A/B testing", "Automations") behind a checkbox "I agree to an additional 3% fee on payment volume. Renews every 3 days." and button "Unlock".
- "Balances" list with one row per balance.
- "Pulse" with a green live dot. Line formats: "A partner just earned $X for a referral · Whop partners · [niche] · [city]", "Someone just spent $X on their Whop card", "A [niche] operator just made a $X sale · Whop marketplace", "A business just tracked a $X sale · Whop payments", "A cardholder just added $X to their card".
- Footer "Track industries you care about", "Add market interests", modal "Name your watchlist", "List name", "Create list".

Data fields: Pulse API GET /events/pulse returns an anonymized platform-wide feed of money movement with type, USD amount, coarse location and a minute timestamp [docs]. Routes `home`, `home/activity`, `home/balance/$asset` [code].

Statuses: none.

Workflow, earner:
1. Open Home. See total balance and the balances list [ui].
2. Read Pulse. Optionally create a watchlist of industries [ui].

Rules: Pulse is anonymized: no names, coarse location only [docs][ui].

### 2.2 Workforce (earner)

Purpose: a board of paid tasks. A business escrows a reward up front, a worker attempts the task and records proof, a reviewer approves, and approval releases the reward [docs][ui].

Screens [ui]:
- Page "Workforce" with "How it works". Hero card: "Available to earn", "Open tasks", "Live now".
- List header "Open tasks" with count chip, "Search tasks", "Near me" (country filter), sort "Sorted by Highest paid" with options "Highest paid" and "Newest". There is no task-type filter.
- Task card: brand logo, type label, business name, blue "Start" button, title, the first three numbered steps plus "+N more step(s)" or one paragraph, footer "You earn" $X and "Eligible countries" (flags plus "+37", opening an "Eligible countries" list) or "Worldwide".
- Type labels seen: "Task", "Film content", "Clip and post", "Engage with posts", "Grow an account". Type is a label only.
- End of list: "That is every open task for now."
- "How it works", five steps: "This is a bounty", "Check the reward and task", "Follow the requirements", "Attempt the bounty", "Submit and wait", buttons "Get started", "Next", "Back", "Done". Proof dialog: "Submit your proof?", "Your livestream will end and the recording will be sent for review.", "Keep streaming", "Submit Proof".
- Task detail renders as a forum post in the business's "Public forum": "Back", poster, "Remix bounty", "..." menu, optional embedded product card, reward, "Open", country flags, title, description with "See more" expanding to "What you'll do:", "Requirements:", "What to submit:". Then "Earners n / max >", "Rejected n >" (modal "Rejected submissions" with thumbnail, handle, reason, date, "Load more"), "Awaiting review n >". Footer "Reply", "Like", "View all activity", "Share". Sticky "Attempt this bounty".
- Rejection reasons shown to workers: "Proof missing or unclear", "Did not meet requirements".

Data fields:
- Workforce home reads [code]: `accepted_submissions_limit` (integer), `accepted_submissions_per_user_limit` (integer), `active_claim`, `allowed_country_codes` (ISO alpha-2 array), `available_actions`, `available_to_earn`, `budget_amount`, `business_goal_type` (enum), `discussion_experience_id`, `discussion_post_id`, `experience_id`, `expires_at` (timestamp), `hosting_account`, `live_count`, `open_count`, `min_total_verified_duration_seconds` (integer, shown in hours), `net_reward_amount`, `spots_remaining` (integer), `viewer_accepted_submissions_count`, `viewer_region_locked` (boolean). Home endpoint GET /users/me/bounties_home.
- `net_reward_amount` is the worker's quote after the platform fee. `affiliate_share_amount` is a referrer's cut taken from the worker's post-fee reward [docs].
- Submission fields [docs]: deliverable with up to 10 `urls` and up to 10 `file_ids`, `caption` (at least one link or file required), optional `affiliate_code`, optional capture metadata (city, country, device, fov, operator, site, station), timestamps `claimed_at`, `submitted_at`, `resolved_at`.
- `business_goal_type` enum: `clipping`, `post_engagement`, `owned_account_growth`, `ugc_content`, `local_activation`, `data_capture`, `other` [docs][code].
- `accepted_deliverable_types`: `content_url`, `media`, `data_capture` [docs].
- Workforce standing enum: `joined`, `invited`, `pending`, `not_joined` [code].

Statuses and transitions:
- Bounty (REST): `scheduled` (unpublished draft) to `open` (takes submissions) to `closed` (live, no new submissions, also a pending cancel) to `completed` (every slot paid) or `canceled` (ended before slots filled) [docs].
- Bounty display state in the UI: `open`, `scheduled`, `completed`, `cancelled`, `unavailable`. `archived` shows as completed when spots remaining is 0, else cancelled [code]. INFERRED that `canceled` is the server spelling and `cancelled` the UI label.
- Submission (REST): `in_progress` (attempt, no proof) to `submitted` (awaiting decision) to `approved` (paid from escrow) or `denied` (with `denial_reason` when presentable). `null` means the attempt ended without proof and is hidden from public lists. Public lists show only submitted, approved, denied [docs].
- Submission (protobuf): `PENDING`, `APPROVED`, `DENIED`, `CLAIMED`, `SUBMITTED`, `EXPIRED`, `UNCLAIMED` [code].
- Capture clip (data_capture only): `recording`, `verifying`, `ready`, `failed` [docs].
- Proof recording: `RECORDING`, `PROCESSING`, `COMPLETED`, `FAILED` [code].

Workflow, worker:
1. Open "Workforce". Optionally read "How it works" [ui].
2. Narrow with "Search tasks", "Near me" or sort [ui]. API: GET /bounties filters by status, goal, country, experience and text [docs].
3. Open a card. Read steps, requirements and what to submit. Check "Earners n / max" and the "Rejected" list [ui].
4. Tap "Start" or "Attempt this bounty". This starts a livestream or screen recording [ui]. A worker runs one attempt at a time [docs].
5. Do the task on camera, then "Submit Proof". The entry shows under "Awaiting review" [ui]. API: POST /bounty_submissions with bounty_id and deliverable sends it to review; it needs a user credential, not an account key [docs].
6. Withdraw an attempt with DELETE /bounty_submissions/{id} if needed [docs].
7. On approval the reward lands in the balance. Payouts need "Verifications" done first [ui].

Rules, limits and fees:
- Fixed reward per accepted submission. No CPM on Bounties [docs].
- Per-worker accepted limit defaults to 1 [docs].
- Eligibility by country list; empty list means worldwide [docs].
- Proof is a livestream or screen recording [ui].
- "You earn" looks like about 70% of the advertised bounty, so Whop appears to keep about 30%. INFERRED [ui].

### 2.3 Content Rewards (earner)

Purpose: earn on views of approved posts from your own social accounts. Now run by Content Rewards Inc.; Whop only handles withdrawal and KYC [docs, CR docs]. The UI walk did not open campaigns because the product sits in a separate store page that must be joined first [ui].

Screens [docs, CR docs]:
- Settings, "Accounts" tab, "Connect account".
- "Discover" with search and filters for platform, model and category. Cards show platforms accepted and budget left.
- Campaign page with the brief, rate, minimum and maximum. Buttons "Join Campaign" or "Apply".
- "Submit clip" with a link box (one link per line) and the checkbox "I've read the requirements and accept that non-compliant submissions may be auto-rejected".
- Submissions page tabs "Pending", "Approved", "Rejected".
- Earnings page sections "Queued" (rows "Pending", "Accumulating"), "Arriving" (row "Processing"), "Received" (row "Paid"). Balance card with "Withdraw".
- Clip panel "Payout details": "Total earned", "Received", "Pending", timeline "Payout processing", "Payout sent", "Payout clawed back".

Data fields:
- ContentRewardsSubmission [code]: `id`, `total_paid`, `total_view_count`, `content_url`, `platform` (enum), `status` (enum), `campaign_id`, `platform_post_id`, `user_id`, `attachments`, `total_like_count`, `total_comment_count`, `total_save_count`, `total_share_count`, `total_repost_count`.
- Platform enum: `INSTAGRAM`, `TIKTOK`, `X`, `YOUTUBE` [code]. CR docs also connect Facebook by code [docs, CR docs].
- Each submission carries a bot score from 0 to 100, higher is worse [docs, CR docs].

Statuses and transitions:
- Submission enum: `PENDING`, `APPROVED`, `REJECTED`, `FLAGGED` [code].
- Join button: "Application submitted" to "Application pending" to "Submit clip" once approved, or "Not eligible" if declined. Removed creators see that they were removed [docs, CR docs].
- Earnings: Pending or Accumulating to Processing to Paid, with "Payout clawed back" as a reversal [docs, CR docs].
- Account: "Account suspended" (one appeal) or "Access denied: You've been removed from this organization" (brand decision) [docs, CR docs].
- Campaign as seen by creators: budget spent (Submit clip greys out, leaves Discover, no paused label), brand ended (leaves Discover, approved clips keep settling), brand paused (Submit clip greys out, no Paused label) [docs, CR docs].

Workflow, creator:
1. Connect accounts. Instagram, TikTok, YouTube and X by platform sign-in; Instagram must be a Business account. Facebook by posting a public Reel with a code, then "Verify". Accounts linked in Whop's own settings do not count [docs, CR docs].
2. Find a campaign on "Discover" and read the brief [docs, CR docs].
3. "Join Campaign", or "Apply" with the posting account, why you fit, and the brand's questions [docs, CR docs].
4. Post publicly from a connected account [docs, CR docs].
5. Within 30 minutes of posting, "Submit clip" with the link, tick the checkbox, submit [docs, CR docs].
6. Three checks must pass: posted from a linked account; never submitted anywhere before; posted in the last 30 minutes [docs, CR docs].
7. Pre-approval campaigns: upload a draft, the brand approves, rejects or asks for changes, then post and submit the live link [docs, CR docs].
8. Earn, get paid in rounds, withdraw (section 2.10 and workflow 4b) [docs, CR docs].

Rules, limits and fees [docs, CR docs]:
- Earnings = (counted views / 1,000) x rate, up to the per-clip maximum. Nothing is earned until the clip reaches the minimum payout.
- CPM timing for clips sent from 25 Sep 2026: views count from submission, approval sets aside everything earned so far, then rounds of 7 days earning plus a 3-day hold, about every 10 days, until 30 days after submission. First payout about 12 days after sending if approved within 2 days.
- Per post: paid about 15 minutes after approval once minimum views are reached; if never reached, the money returns to the campaign. Retainer: about 15 minutes after the cycle ends. Pool: when the brand ends it, after the 3-day hold.
- Creator fee: 10% of each payout on CPM. Per post and retainer: 10% if campaign budget is under $5,000, nothing at $5,000 or more. Carried-over campaigns may show 7%.
- Views are read from each platform's public count on a schedule and lag the platform. Terms say views are verified through platform APIs. Monitoring window usually 30 days, sometimes 7.
- Bought views, bots, view farms, click farms and engagement pods are banned. Botting means a permanent ban. Confirmed fraud losses can be offset against a banned creator's balance.
- Common rejections: wrong platform, missing tags or disclosure, reused content, post edited or deleted after submitting.

### 2.4 Affiliates (earner)

Purpose: promote other businesses' products with a tracked link and earn a commission on paying referrals [docs][ui].

Screens [ui]:
- Header "Affiliates" with "Affiliate marketplace", "Apply to be a partner", and an unlabelled "$" button. Tabs "Dashboard", "Refer buyers".
- Dashboard: filters "All companies" in a period ("Today", "Yesterday", "Last 7 days", "Last 4 weeks", "Last 3 months", "Last 12 months", "All time", "Month to date", "Quarter to date", "Year to date") with a calendar. "All activity" with "Transaction type" ("All", "Payments", "Refunds"). Columns "Gross amount", "Commission", "Type", "Company", "User", "Created at". Empty "No affiliate activity during this period", "Find more products to promote", "Browse marketplace". Pagination "0-0 of 0 results", "Page 1 of 1".
- Refer buyers: "Hot offers" with "View all"; featured card fields "Product price", "Commission rate", "Affiliate sales", "Affiliate earnings", "Conversion rate", "Earnings per click", "+" ("Become an affiliate"). "Your affiliate programs" with columns "Company", "Clicks", "Conversions", "Earnings", "Assets" ("View assets"). "Pending applications" with "Company", "Status", "Date"; empty "No pending applications".
- View assets: "Your affiliate links", filter "Link type", columns "Type" (Product or Company), "Name", "Price", "Affiliate rate", "Affiliate link" (format `whop.com/{store}/{product}?a={username}`, "Copy to clipboard"), "Earned", "Clicks", "Users", "Conversion rate".
- Affiliate marketplace: filter "Business type" (All, Education, Ecommerce, Software, Services, Platform, Brick & mortar, Events, Other), "Search". Columns "Company", "Industry type", "Commission rate", "Affiliate earnings" (buckets such as $10k+), "Conversions" (buckets), "Earnings per click", "Conversion rate". Row button "Become affiliate" or "Apply". The marketplace listed 12,438 results.
- Company join page: "Become an affiliate with [company]", "Name*", "I accept the Terms of Use and Privacy Policy", "Become affiliate".

Data fields [code]:
- userAffiliateCompanies: `company`, `clicksCount` (integer), `conversionsCount` (integer), `totalEarned` (money), filtered by `status` (AccessPassAffiliateStatuses).
- affiliateLinksSearch: `id`, `name`, `linkType`, `formattedPrice`, `referralLink`, `convertedUsers`, `createdAt`, `userClicksCount`, `userUsersCount`, `userTotalUsdEarned`, `userConversionRate`, `affiliatePayoutType`, `affiliateRate`.
- Application create: `companyId`, `customFieldResponses`; returns `id`, `status`, `createdAt`.
- Referral log transaction type enum: `earning`, `reversal`.

Statuses and transitions:
- Application: `pending` to `approved` or `denied` (with `denialReason`) [code].
- Affiliate: `active`, `archived`, `deleted` [docs].
- Commission: `earning` and, on refund, a `reversal` row [code][docs].

Workflow, affiliate:
1. Affiliates, "Refer buyers", "Affiliate marketplace" [ui][docs].
2. Compare commission rate, earnings per click and conversion rate [ui].
3. "Become affiliate" for open programs, or "Apply" where approval is needed. The join form asks only "Name*" plus terms [ui].
4. "View assets", copy the product or company link [ui][docs].
5. Track in "Dashboard" by company, period and transaction type [ui].
6. Withdraw from the balance (section 2.10) [docs].

Rules [docs]:
- Attribution cookie window is 30 days by default.
- Payout wait is usually 14 days, up to 30.
- Refunds, disputes and fraud detection return the commission to the business.
- No sub-affiliates. Affiliates need a Whop account to be paid.

### 2.5 Partners (earner)

Purpose: refer businesses to Whop and earn a share of Whop's profit on them, alone or inside an "organization" of partners [docs][ui].

Screens [ui]:
- Landing: "Organizations", "Organizations are businesses that you refer on behalf of." Cards "Join an organization" ("Sell with an existing team.", button "Browse") and "Start your own" (badge "Verified only", button "Get verified").
- Browse: "Featured", "My Organizations" (empty "You are not in an organization yet"), "Discover", "Search organizations", sort "Sorted by Volume (30d)" with "Volume (30d)", "Avg earning partner", "Businesses referred", "Newest".
- Org card: logo, name, rank "#n", pitch, community features, "Your cut of profit" (0% to 30%; the featured Whop org shows "$150 + 30%"), "Avg earning partner" per month, button "Start" or "Join".
- "Get verified": multi-step form with "Back", progress bar, "~5 min left". First question "Which best describes you?" with "I have clientele / a book of business to influence", "I have a current team of sales people", "I have influence to quickly get either", "Other", then "Continue".

Data fields:
- `payout_percentages` per income source as a fraction: `sales`, `transfer`, `card_interchange` (shares of Whop's gross profit), `ad_spend` (share of spend), plus `withdrawal` [docs].
- New referral: business name, optional website, optional estimated annual revenue, owner email [docs].
- Referred business: `referral_started_at`, `referral_expires_at` [docs].
- Start-earning steps: `profile`, `volume`, `payment`, `verification`, `verified` [code].
- Defaults in client code: salesCommission 30, adsCommission 1, cardFee 2.7, bnplFee 6 [code].
- Metrics: `partner_projected_earnings`, `partner_payouts`, `partner_volume`, `partner_businesses`, `partner_link_clicks` [code].

Statuses [docs][code]:
- Referred business: `active`, `removed`.
- Earnings: `awaiting_settlement`, `pending`, `completed`, `canceled`, `reversed`.
- Referral request: `pending`, `accepted`, `denied`, `cancelled`; types `manual`, `ownership_transfer`, `link`, `lead`.
- Commission advance: `projected`, `available`, `accepted`, `funded`, `clawed_back`, `completed`, `expired`, `withdrawn` [docs]; client enum `offered`, `funded`, `completed`, `clawed_back` [code].
- Partner tiers: `first`, `second`, `blueprint` [code].

Workflow, partner [docs]:
1. Share the partner link from the partners page, or create a "New referral" and "Create & invite". Whop creates the business and emails the owner.
2. For an existing business, send an attribution request the owner accepts in settings. Allowed only within the business's first 120 days if it has made sales.
3. Optionally lower an attributed business's processing fees within the allowed range; the owner is notified.
4. Track on the leaderboard: GET /partners/leaderboard with periods `day`, `month`, `year`, `last_30_days`, `all_time`.

Rules: 30% of Whop's profit from referred businesses [docs]; UI tiles say "Earn 30% of revenue" and "Earn 1% of ad spend" [ui]. Guide example: 30% of $1,000 gross profit is $300; 1% of $20,000 ad spend is $200 [docs].

### 2.6 Messages

Purpose: direct messages and group chat between any Whop users [ui][docs].

Screens [ui]: header "Messages", "New message", "Search...", chips "Unread", "Requests". Empty "Welcome to Whop DMs!", "You can now direct message anyone on Whop. Give it a try!", "Search for a user". Right pane "Select a conversation".

Data fields [docs]: channel types `private`, `community`, `support`; DMs with accept or decline; pin, mark read, reactions, polls, search. Routes `/messages`, `/chats/$chatId`, `/chats_/new` [code].

Statuses: DM request accepted or declined [docs].

Workflow, earner:
1. "New message" or "Search for a user" [ui].
2. The recipient sees it under "Requests" until accepted. INFERRED from the "Requests" chip and the accept or decline API [ui][docs].

Rules: team payments trigger an email and a DM to the recipient [docs].

### 2.7 Notifications

Purpose: bell panel plus per-topic preferences [ui][docs].

Screens [ui]: bell panel (1.2). Settings, "Notifications": "In the app" with "Pop-up notifications" and "Sound effects". "Notify me about": "AI chat message", "AI chat question", "Bounty claimed" ("When someone claims your bounty"), "New follower", "Payment failed", "Upcoming payment reminders", "Withdrawal status change" ("When your withdrawal changes status"), "You've just received a transfer", "Your waitlist request has been accepted". Each is a switch.

Data fields: endpoints for badges, topics, mark read, retrieve, and /users/me/preferences/notifications [code]. Scope enum `UNKNOWN`, `GENERIC`, `EXPERIENCE`, `COMPANY`, `COMPANY_TEAM`, `ACCESS_PASS` [code]. Preferences per experience and topic [docs].

Statuses: read or unread [docs].

Workflow, earner:
1. Event happens (bounty claimed, withdrawal changes status, transfer received).
2. Badge count rises, item shows in the panel.
3. Earner opens the panel; items are marked read [docs].

### 2.8 Settings

Purpose: profile, security, connected socials and payout verification [ui].

Screens [ui]: modal "Account settings" with "Search settings" and sections "Profile", "Orders", "Payment methods", "Resolution center", "Security", "Notifications", "Connected accounts", "Invites", "Verifications".
- Profile: "Change banner", avatar, "Name", "Username" (@ prefix), "Bio", "Date of birth" (dd / mm / yyyy). "Show on your profile" switches "Level", "Location", "Owned whops", "Joined whops".
- Security: "Email", "Phone" "Set up", "Authenticator app", "Text message", "Add a passkey", "Sign out everywhere". "Wallet authorizations". "Privacy" "Cookies". "Danger zone": "Export wallet key", "Delete account".
- Connected accounts, "Socials": X, Instagram, Discord, Telegram, TradingView, YouTube, TikTok, LinkedIn, each "Connect".
- Invites: empty "No invites", "Companies that invite you to their team appear here".
- Verifications: "Payout recipient" "Not set up" "Verify a person or business entity to receive payouts." "Set up"; "Identity verification" "Get verified"; "Capabilities": "Payouts" "Inactive", "Bank deposits" "Apply".

Data fields and statuses: see 2.10 for identity and payout account enums.

Rules: Content Rewards ignores accounts connected here; it uses its own connections [docs, CR docs].

### 2.9 Levels (earner view)

The earner sees the same meter and dialog as section 1.3 [ui]. Whop documents Levels only as a business processing-fee ladder; an earner-side level that changes earner fees is UNCONFIRMED [docs]. The profile switch "Level" lets a user show their level publicly [ui].

### 2.10 Balance and withdraw

Purpose: hold earnings and move them to a bank or wallet [docs].

Screens:
- Dashboard "Balances" or Profile "Balance": amount withdrawable now, balance available soon, and the date pending funds become available [docs].
- Routes `/payouts/$companyId` (overview, balance/cash, balance/crypto), `/payouts/activate/$ledgerId`, `/wdrl_{$withdrawalTag}/` [code].
- Verifications screen (2.8) [ui].

Data fields:
- Ledger account [code]: `reservePercentage`, `reserveDelayDays`, `withdrawalFrequency`, `instantPayoutFee`, `balanceCaches{balance, pendingBalance, reserveBalance, totalWithdrawableBalance}`.
- Ledger activity [docs]: `line_type`, `amount`, `available_at`, `posted_at`. Relevant line types include `affiliate_fee`, `payment_referral`, `payment_referral_reversal`, `payment_revshare_payout`, `withdrawal`, `withdrawal_fee`, `withdrawal_clawback`. No bounty or content-reward line type was found [docs].
- Withdrawal frequency enum: `manual`, `daily`, `weekly`, `monthly` [docs]. Speed `standard` or `instant`; source `api`, `dashboard`, `automatic` [docs].

Statuses:
- Payout (help center): Requested, Processing / In Transit, Completed, Canceled [docs].
- Payout (API): `requested`, `in_review`, `processing`, `completed`, `reversed`, `canceled`, `failed`, `denied` [docs].
- Identity profile: `not_started`, `pending`, `manual_review`, `approved`, `rejected`, `action_required` [docs].
- Payout account: `connected`, `disabled`, `action_required`, `pending_verification`, `verification_failed`, `manual_review`, `denied`, `not_started`, `blocked_by_parent` [docs]; client enum `connected`, `disabled`, `needs_completion` [code].

Workflow, earner [docs]:
1. Set up Whop Payments: choose country, complete KYC (details, bank, ID upload). API verification returns a hosted session for ID and selfie.
2. Dashboard, Balances, "Withdraw".
3. Enter an amount or Max, "Continue".
4. Review, "Payout".
5. Optional automatic withdrawals: Balances, three dots, Automatic withdrawals, frequency, minimum balance to keep, Confirm.

Rules, limits and fees [docs]:
- Minimum withdrawal $10 "if applicable".
- Sale funds available in 1 to 4 business days. Reserves can hold part of the balance.
- Standard up to 5 business days; instant in minutes and can draw on unsettled funds.
- Instant daily limit $9,999 to a bank or other method, $49,999 for Whop Card top-up, one shared daily total, reset midnight US Central.
- Withdrawals can go to manual compliance review, and then instant is not offered.
- Payout method must belong to you or your verified business. A failed payout returns to the available balance.
- Fees: next day ACH $2.50; instant bank (RTP) 4% + $2.50; crypto 5% + $1.00; Venmo 5% + $2.50 (US only); bank wire $23.00. Converted settlement currency 0.5% per sale.
- US individuals must supply a tax identification number. Sanctioned countries are rejected.
- Content Rewards path: "Withdraw" any amount from $1 to the Content Rewards balance, no CR fee, lands in the Whop balance within minutes, then the normal Whop withdrawal [docs, CR docs].

---

## 3. Business side

### 3.1 Workforce: create and review bounties

Purpose: post a paid task, escrow the reward, review attempts, pay only approved ones [docs][ui].

Screens:
- More, "Workforce" ("Beta"), route `bounties/` with page title "Workforce" and search param `create` [ui][code].
- On the walked account this is a waitlist page: "A global workforce, on demand.", demo composer "Task", "Budget per earner", "Pay with Whop [balance]", "Earners" stepper, "Total: $30.00", sections "Create a bounty", "Watch the world work", "Pay only for approved results" ("We review all entries, so you only pay for winners"), button "Join waitlist" [ui].
- Submissions page route `bounties/$experienceId/$postId/submissions` [code].
- Reviewer portal route `/_app/bounties_/reviewer-portal`, title "Bounty reviewer portal" [code].

Data fields, create (POST /bounties) [docs]:

| Field | Type | Required | Rule |
|---|---|---|---|
| title | string, max 100 [code] | yes | Short task name |
| description | string | yes | Full instructions. A 5,000 limit appears in code; INFERRED to be the description cap [code] |
| gross_reward_amount | whole USD | yes | Per accepted submission. Fees and affiliate shares come out of it |
| accepted_submissions_limit | integer | no | Default 1. Escrow = reward x limit, at least $5 |
| accepted_submissions_per_user_limit | integer | no | Default 1, cannot exceed the limit |
| account_id | id | no | Funding balance. Default is the caller's personal balance |
| experience_id | id | conditional | Required unless account_id is set |
| allowed_country_codes | ISO alpha-2 array | no | Empty means worldwide |
| business_goal_type | enum | no | clipping, post_engagement, owned_account_growth, ugc_content, local_activation, data_capture, other. Declared once |
| capture_spec | object | no | Only with data_capture |
| publish_at | timestamp | no | Creates a hidden draft that funds and publishes then |
| publish_at_timezone | string | conditional | Required with publish_at |
| frequency | enum | no | once, hourly, daily, weekly, monthly. Only with publish_at. Each run is a separate bounty with its own escrow |

Other bounty fields [docs][code]: `budget_amount`, `net_reward_amount`, `affiliate_share_amount`, `spots_remaining`, accepted, denied, unresolved and awaiting-review counts, `gross_paid_out_amount`, `planned_budget_amount`, `remaining_live_budget_amount`, `is_public`, `viewer_can_moderate`, `cancel_requested_at`, `submissions_closed_at`, `scheduled_publish_at`, `scheduled_frequency`. Protobuf adds `reward_unit` (`PER_SUBMISSION`, `PER_VIEW`), `vote_threshold`, `allow_payout_multiples`, `allow_multiple_submissions`, `bounty_type` (`CLASSIC`, `USER_FUNDED`, `WORKFORCE`), platform flags `allow_instagram`, `allow_tiktok`, `allow_youtube`, `allow_x` [code].

Owner submission fields [code]: `status`, `claimed_at`, `submitted_at`, `created_at`, `denial_reason`, `internal_status`, `worker_workforce_standing`, `viewer_can_manage_workforce`, worker id and picture, `latest_proof_livestream_feed{started_at, ended_at, recording_url, thumbnail_url}`.

Reviewer portal fields [code]: `decision`, `rejection_reason_code`, `rejection_reason_details`, `viewer_vote`, `votes_cast`, `resolved_count`, `resolved_at`, `approval_rate`, `platform_approval_rate`, `earned_this_week_cents`, `earned_this_month_cents`, `total_earned_cents`, `worker_review_stats`, `worker_bounty_attempts`, `capture_clips`, `proof_livestream_feeds`, `duration_seconds`, `video_url`, `failure_message`.

Rejection reason codes [code]: `requirements_not_met`, `missing_or_unclear_proof`, `wrong_or_unrelated_submission`, `fake_or_manipulated_proof`, `policy_or_safety_issue`, `other`.

Waitlist [code]: mutation applyForBountyWaitlist returns `waitlistStatus`. Use cases: ugc "User-generated content (UGC)", affiliate "Affiliate campaigns", marketing, sales, other.

Reward guidance in the create form [code]: the UI shows the 25th to 75th percentile as a suggested USD range per unit, once a goal has at least 30 samples, else a global band. Global: P25 1, P50 3, P75 10. Clipping: P25 1, P50 3, P75 6. Post engagement: P25 0.25, P50 0.5, P75 1. UGC: P25 2.25, P50 5, P75 5. INFERRED that these are snapshot stats baked into the build.

Statuses: as in 2.2. Schedule errors `past`, `too_far` [code].

Workflow, business:
1. Join the waitlist if gated [ui].
2. Create: write the task, set budget per earner and number of earners, pick the funding balance. Total = budget x earners [ui][docs]. API key needs `bounty:create` and `payout:transfer_funds` [docs].
3. Escrow is taken at create, or at publish_at for scheduled drafts [docs].
4. Edit: drafts accept every field. Published bounties accept only title, description, countries and goal, and nothing once any submission is submitted or approved [docs].
5. Watch attempts live and review entries [ui].
6. Approve or deny in the dashboard. The API has no approve or deny call [docs]. Poll GET /bounty_submissions?status=submitted about once a minute, backing off when quiet [docs].
7. Cancel with POST /bounties/{id}/cancel: immediate refund if nothing is in flight, otherwise stops new submissions and cancels once in-flight work resolves. A fully paid bounty returns 400 [docs].

Rules: no bounty webhooks [docs]. Validation traps: missing experience_id with no account_id; frequency without publish_at; capture_spec on a non-data_capture goal; deliverable with no link and no file [docs].

### 3.2 Content Rewards campaign create

Purpose: a brand funds a campaign and pays creators per 1,000 views, per post, per cycle or from a pool [docs, CR docs].

Screens, legacy Whop app [docs]: add the app from the App Store, then an 11-field form: "Campaign name", "Campaign type" (Clipping or UGC), "Brand category", "Campaign budget" (with currency), "Reward rate" (per 1,000 views), "Minimum payout", "Maximum payout", "Flat fee bonus" (optional), "Platform selection", "Available content", "Requirements". Then the "Add budget" popup.

Screens, current wizard [docs, CR docs]:
1. "New campaign", choose the model.
2. Details: name, description, type, category, thumbnail (required), reference links (up to four), videos and files.
3. Configuration: access ("Open to public", "Application only", "Private"), platforms (at least one), budget (at least $1,000), and on CPM the rate plus minimum and maximum per clip. Toggle "Require pre-approval before posting". "Show on Discover" on by default for public campaigns.
4. Requirements: written rules plus toggles for brand mention, face on camera, logo or watermark, minimum length, no recycled content, link in bio, caption text, required sound.
5. Creator details.
6. Summary, then "Fund now" or "Save as draft".

Data fields, ContentRewardsCampaign [code]: `id`, `title`, `allow_instagram`, `allow_tiktok`, `allow_x`, `allow_youtube` (booleans), `total_budget`, `category` (enum), `content_type` (enum), `expires_at`, `pending_submissions_count`, `requirements`, `reward_rate_per_thousand_views`, `status` (enum), `submissions_count`, `total_paid`, `file_upload_required`, `total_view_count`, `auto_approve_submissions_in_hours`, `required_description_text`, `required_creator_bio_link`, `required_tiktok_audio`, `required_instagram_audio`, `fixed_reward_per_submission`, `total_pending_payouts`.
- `content_type`: `UGC`, `CLIPPING`, `FACELESS`, `OTHER_CONTENT_TYPE` [code].
- `category`: `CREATOR`, `BRAND`, `INFLUENCER`, `STREAMER`, `MUSICIAN`, `OTHER`, `ECOMMERCE`, `LOGO`, `MUSIC`, `PODCAST`, `SOFTWARE`, `STREAM`, `ENTERTAINMENT`, `PRODUCTS`, `PERSONAL_BRAND` [code].
- Payout models: CPM, per post, retainer, pool [docs, CR docs]. Retainer adds total budget, amount per cycle, cycle length (weekly, every two weeks, monthly), deliverables per cycle, pro rata or all-or-nothing.
- Fee fields `percent_of_content_rewards_campaign_maker` and `percent_of_content_rewards_earner` exist with no values in client code [code].
- Permission scopes `content_rewards:basic:read`, `basic:export`, `create`, `update`, `delete`, `moderate_submission` [code].

Statuses:
- Campaign enum: `ACTIVE`, `PENDING`, `EXPIRED`, `ARCHIVED` [code]. Legacy flow: Pending budget to Active after funding [docs]. Current: draft, scheduled, active, paused; refund path "Refund requested" to "Refund in review" [docs, CR docs].
- Brand payouts page: "Pending", "Cleared", "Blocked" (a flag is open) [docs, CR docs].

Workflow, brand: see workflow 4b.

Rules, limits and fees [docs, CR docs]:
- Locked after launch: model, platforms, access type, budget (budget only grows by top-up).
- First payment at least $1,000; top-ups $100 or more, allowed while scheduled, active or paused.
- Each approved clip draws creator payout plus platform fee from the budget. Example given: a $1,000 budget pays creators about $909 at the standard fee.
- Brand fee 10% on delivered work, 8% for a verified organization. Payment processing shown at checkout. No subscription.
- Budget out: campaign pauses and leaves Discover; approved money still settles.
- Unspent refund: clear the pending queue, "Hold to request refund", 5 to 7 business days, delivered work not refundable.
- Guidance, not rules: rates that fill sit between $0.80 and $2.00 per 1,000 views, $1.00 most common; $2 usual minimum; $200 usual cap.
- Legacy example: $3 rate and $6 minimum means 2,000 views before review; $3,000 cap at $3 stops at 1 million views; $3 rate, $10 flat fee and 2,000 views pays $16 [docs].
- Off-platform engagement of a creator met there is restricted for six months (CPM) or twelve months (retainer) [docs, CR docs].
- Reporting: views, approved submissions, likes, comments and effective CPM by campaign, platform and day; CSV export; shareable live link. Agency roles owner, admin, moderator, member [docs, CR docs].

### 3.3 Affiliates (business), three tabs

Purpose: pay commission when a referral link brings a paying member [docs].

Tab 1, "Creator dashboard" [ui]:
- Metric dropdown "New users from affiliates" or "Revenue from affiliates", range "Last 1 month", legend "Direct", "Discover", "Affiliates".
- "Set the affiliate commission for a specific product", subtitle "All your products have a 30% commission by default". Page fields: "Featured product" toggle and select, "Affiliate instructions" textarea, "Affiliate commission per whop" with "Global affiliate rate" % and "Member affiliate rate" % per product, "Save".
- "Set an affiliate commission for a specific user", panel "Invite affiliate": "User" (email or username), "Reward" number with unit "Percent", scope "First payment" or "Recurring payments", "Only allow referring to these products:" with checkboxes, "Invite".
- "External links": "Create", filters "Destination", "Product", columns "Name", "Link", "Clicks", "Converted users", "Conversion rate", "Revenue generated", "Created". Create panel "Name", "Redirect URL", "Cancel", "Create".
- "Leaderboard": "User", "Referrals", "Rewards (USD)", "Past 3 month retention", "All time retention", "Affiliate plans", "Custom rewards". Empty "No affiliates yet".

Tab 2, "Affiliate portal" [ui]:
- "Affiliate setup": "Portal link" ("Give your affiliates a place to organize their resources", "Copy link"); "Waitlist" toggle ("Set up a waitlist for your affiliates program").
- "Affiliate management": search, chip "Status: Pending", columns "User", "Date", "Status". Empty "No pending applications", "When someone applies to become an affiliate, their application will show up here for you to review."

Tab 3, "Revenue share" [ui]:
- "Revenue share partners", "Share your revenue" ("Automatically pay partners a percentage of all sales"). Panel: "User", "Share type" (default "Post fee"), "Share %", "Products" with "Select all" and "All products (company-wide)", "Invite". Columns "User", "Product", "Earned", "Share", "Payout type".

Data fields:
- Product: `global_affiliate_status` (enabled, disabled), `global_affiliate_percentage`, `member_affiliate_status`, `member_affiliate_percentage` [docs].
- Account: `affiliate_instructions`, `affiliate_application_required`, `featured_affiliate_product_id`, application questions (text) [docs].
- Override [docs]: `override_type` (standard, rev_share), `commission_type` (percentage 1 to 100, or flat_fee in dollars), `commission_value`, `applies_to_payments` (first_payment, all_payments), `plan_id`, `product_id`, `applies_to_products` (single_product, all_products), `product_direct_link`, `checkout_direct_link`, `total_referral_earnings_usd`. Revenue basis enum `pre_fees`, `post_fees`.
- CompanyAffiliate [code]: `status`, `affiliateType`, `totalReferrals`, `totalReferralEarnings`, `customerRetention`, `customerRetention90Days`, `totalRevenue`, `mrr`, `activeMembersCount`, `totalPlanCount`, `totalOverridesCount`.
- Application [code]: `id`, `status`, `createdAt`, `denialReason`, `user`, `customFieldResponses{question, answer}`. Mutations approve and deny.
- Referral log [code]: `amount`, `createdAt`, `affiliateType`, `buyerCompanyMember`, `plan`.
- Input limits [code]: global affiliate percentage min 0, max 90, placeholder 30. Revenue share percentage positive, max 100.

Statuses:
- Affiliate `active`, `archived`, `deleted`; product enrollment `active`, `archived` [docs].
- Application `pending` to `approved` or `denied` [code].
- Commission source on a membership: `custom`, `member`, `marketplace`, `global` [docs].

Workflow, business [docs][ui]:
1. Marketing, Affiliates. Set product rates (Global and Member), pick a featured product, write instructions, Save.
2. Custom rate: invite a user with percent or fixed, first payment or recurring, product scope.
3. Revenue share: invite a user with a share % across all products and per-product overrides.
4. Optional external links for an off-Whop sales page.
5. Portal: share the link; optionally turn on the waitlist and approve or deny pending applications.
6. Track on the leaderboard.
7. Edit through the three-dots menu, Manage, Edit. Remove by archiving.

Rules [docs]:
- Types: Global (any Whop user, default 30%), Member (existing customers; if Member rate is 0%, members earn the Global rate), Custom, Revenue share (calculated after all Whop fees, paid to the partner's Whop balance).
- Archived affiliates earn nothing on new sales but keep recurring commission on sales closed before archiving.
- 30-day cookie, 14-day payout wait (up to 30), refunds reverse commission, no sub-affiliates, no affiliate webhooks (poll total_referral_earnings_usd).
- A promo code can credit sales to an affiliate (3.4) [ui].

### 3.4 Promo codes

Purpose: discounts, optionally tied to an affiliate [docs][ui].

Screens [ui]: "Promo codes", "Create promo code", chip "Status: Active", "Export". Columns "Promo code", "Products", "Discount", "Limit", "Uses", "Affiliate", "Status", "Created". Empty "Create your first promo code". Modal: "Code*" (placeholder SUMMER_SALE), "Discount type" ("Percentage" or "Fixed amount"), "Discount amount*", "Applies to" (default "Every payment"), "Advanced options": "Eligible users" (default "Everyone"), "Affiliate" ("Optional. Credit sales from this code to an affiliate."), "Usage limits" ("Expires on a date", "Limit total number of uses", "Limit to one use per customer", "Only for specific products"), "Cancel", "Create promo code".

Data fields [docs]: code, discount, duration, eligible users, expiry, usage limit, one per customer, product scope.

Statuses: Active, then expired by date, by manual "Expire", or by hitting the limit. INFERRED for the limit case [docs][ui].

Workflow, business:
1. "Create promo code", fill code, type and amount [ui].
2. Optionally set an affiliate and usage limits [ui].
3. Share the code; uses count up in the table [ui].
4. Expire manually when done [docs].

Rules: expiry defaults to one month, usage limit to 100, one per customer on by default [docs].

### 3.5 Customers

Purpose: everyone who joined or paid [docs][ui].

Screens [ui]: "Customers"; cards "Total", "Needs reply", "New customers", "Trialing", "Paid subscribers", "Canceling", "Avg spend, 7 days". View switch "Customers", "Memberships", "People". Search, "Filters", "Status" (Renewing, Past due, Trialing, Canceling, Paused, Expiring, Paid once, Paid subscriber, Finished split pay, Churned, Joined, Left), "Date joined", "Export". Columns "Customer", "Last message", "Total spend", "Status", "Email", "Joined".

Statuses [docs]: user `joined`, `left`, `paused`, `churned`, `renewing`, `paid once`. Membership `trialing`, `active`, `past_due`, `completed`, `canceled`, `expired`, `unresolved`, `scheduled`, plus `drafted` and `canceling` in list views.

Workflow, business [docs]: open a member and use transfer link, ban, add free days, apply promo, pause payments, cancel, terminate, access details.

### 3.6 Analytics

Purpose: revenue, traffic, payments and disputes [ui][docs].

Screens [ui]: tabs "Overview", "Websites", "Payments", "Disputes".
- Overview: period presets, "All products", "View reports", "Customize". "Profit" ("Money in", "Money out"), "Cashflow", "Gross earnings by source", "Traffic over time" ("Visitors", "Page views", "Checkouts"), "Live events", "Top sources", "Devices", "Top pages", "Countries", and charts "Gross payment revenue", "MRR", "New customers", "Paid active members", "Refund rate", "Churn rate".
- Payments: "Payment success rate", "Accepted volume", "Accepted payments", breakdown by card brand, failure table.
- Disputes: "Dispute rate", "Disputes", "Dispute volume", network monitors with limits (Visa VAMP 1.5%, Mastercard 0.5%, Amex 0.9%).
- "View reports" opens "Balance summary": "Net cashflow", ranges "1M" "6M" "1Y" "ALL", cards "Starting balance", "Money in", "Money out", "Deposits", "Withdrawals", "Ending balance".

Data fields [docs]: widgets include Top users, New users, Users breakdown (Joined, Renewing, Trialing, Paused), Paid active users, Trial conversion, Top affiliates, Gross revenue, MRR, ARR, Revenue after fees, Payments breakdown (Paid, Failed, Past due, Canceled, Refunded, Pending), Churn rate, Affiliate fees, Disputes count.

Workflow, business [docs]: Home, "+ Add", pick widgets, Apply, drag to arrange, Done.

### 3.7 Payments

Purpose: every payment, refund and dispute [ui][docs].

Screens [ui]: "Payments", "Accept a payment", overflow "Early dispute alerts", "Payment rules", "Setup intent history". Status cards "All", "Needs review", "Succeeded", "Open resolutions", "Open disputes", "Failed", "Pending", "Blocked". Filters "Status" (Succeeded, Requires capture, Pending, Failed, Blocked, Past due, Canceled, Price too low, Uncollectible, Refunded, Auto refunded, Partially refunded), "Method", "Date", "Amount", "Export". Columns "Amount", "Status", "Product", "Plan", "Method", "Email", "Paid", "Reason", "User", "Promo code", "Created".

Statuses: as in the Status filter [ui].

Workflow, resolution center [docs]:
1. Customer files a claim; the business is notified.
2. The business responds. Auto-respond refund thresholds can be set.
3. Whop decides if there is no reply in 7 days.
4. One appeal per side, then final.

### 3.8 Team

Purpose: staff access, roles and an audit trail [ui][docs].

Screens [ui]: toggle "Require 2FA for every team member". Tabs "Members", "Invites", "Audit logs".
- Members: "Manage roles", "Org Chart", "Invite team member", "Export". Columns "Team member", "Email", "Role", "Auth", "Added", "Pay". Invite modal "Email or username", "Role", "Send invite".
- Audit logs: filters "Resource Type", "Event Type", "Date Created", "Team Member". Columns "Event", "Changes" (old to new), "Date". Event phrasing such as "[user] created product".

Data fields [docs]: roles Owner, Operations, Sales, Support, Advertiser, plus custom roles.

Rules [docs]:
- Owner: everything, including payouts, API keys and webhooks.
- Operations: everything except payouts, developer tools, analytics, account profile settings and crypto wallets.
- Sales: view members, plans, payments, promo codes; create plans; chat; view tracking links and waitlists.
- Support: moderate chat, tickets, courses, mute and ban.
- Advertiser: ads, analytics, balance view.
- "Pay" on a member sends money with a 3% fee [docs].

Workflow, business:
1. "Invite team member", pick a role, "Send invite" [ui].
2. Invitee accepts from Settings, "Invites" [ui].
3. Every change lands in "Audit logs" [ui].

### 3.9 Developer

Purpose: API keys, webhooks and apps [ui][docs].

Screens [ui]: tabs "API keys", "Webhooks", "API logs", "Your apps", "Authorized apps".
- API keys: "Create API key", columns "Name", "API key", "Created", "Last updated", "Last used", "Expires", "IP allow-listed".
- Webhooks: "Create webhook", columns "Endpoint", "Status", "API version", "Secret", "Events", "Created". Create panel "Endpoint URL*", presets "Payments", "Memberships", "Payments and memberships", "Everything", "Custom", advanced "Name (optional)", "API version", "Subaccount events".

Rules [docs]:
- Signatures are Standard Webhooks HMAC-SHA256 over `{id}.{timestamp}.{body}`.
- Respond 2xx within 5 seconds. Delivery is at least once. 12 retries over about 3 days. Deliveries kept 30 days. Endpoint disabled after 72 hours of failures with 10 or more failed deliveries. Order not guaranteed.
- No bounty, bounty submission, affiliate, partner or content reward events exist.
- Owner-only access.

Permission scopes [code]: `bounty:basic:read`, `bounty:create`, `bounty:update`, `bounty:submission:create`, `bounty:submission:delete`, `bounty:submission:vote`; `affiliate:basic:read`, `create`, `update`; `payout:account:read`, `account:update`, `withdraw_funds`, `transfer_funds`, `destination:read`, `withdrawal:read`.

---

## 4. End-to-end workflows

### 4a. A clipper finds a bounty and is paid

1. Business creates a bounty with reward, slots, goal and countries; escrow of reward x slots (at least $5) is taken [docs].
2. Bounty status is `open` and shows on the Workforce board with "You earn" and "Earners n / max" [docs][ui].
3. Clipper filters with "Search tasks", "Near me" or "Highest paid", opens the card and reads "What you'll do:", "Requirements:", "What to submit:" [ui].
4. Clipper taps "Attempt this bounty". Submission becomes `in_progress` (protobuf `CLAIMED`) and a livestream or recording starts [docs][code][ui].
5. Clipper finishes and taps "Submit Proof". Submission becomes `submitted` and shows under "Awaiting review" [docs][ui].
6. Business or reviewers decide (workflow 4d). Submission becomes `approved` or `denied` [docs].
7. On approval the reward is paid from escrow to the clipper's balance at the net amount after the platform fee [docs]. "You earn" is about 70% of the advertised bounty. INFERRED [ui].
8. When every slot is paid the bounty is `completed` [docs].
9. Clipper completes Verifications, then withdraws (section 2.10) [ui][docs].

### 4b. A brand launches a CPM campaign, a clipper submits, views are tracked, review, payout rounds and clawback

All steps are from CR docs unless tagged otherwise.
1. Brand opens "New campaign", picks CPM, fills details, sets access, platforms, budget (at least $1,000), rate, minimum and maximum per clip, writes requirements [docs].
2. Brand presses "Fund now" and pays inside Whop. The campaign goes live once payment confirms [docs].
3. Clipper connects accounts, finds the campaign on Discover, joins or applies [docs].
4. Clipper posts publicly and submits the link within 30 minutes. Checks: linked account, never submitted before, posted in the last 30 minutes [docs].
5. Views count from submission. They are read from the platform's public count on a schedule and lag the platform [docs].
6. Each clip gets a 0 to 100 bot score. A score at or above the campaign's threshold may auto-flag the clip and pause its payout. No clip is rejected on the score alone [docs].
7. Once the clip reaches the minimum payout it enters review with a deadline. The brand has 7 days; past that the clip is overdue and Content Rewards may review it [docs].
8. Approval sets aside everything earned so far [docs].
9. Payout rounds: 7 days earning plus a 3-day hold, about every 10 days, until 30 days after submission. Each round settles the creator's share minus the 10% creator fee; the brand's budget is drawn for payout plus platform fee [docs].
10. Earnings move Pending or Accumulating, then Processing, then Paid. The creator withdraws from $1 to the Whop balance, then out through Whop [docs].
11. Clawback: decisions can change until the payout is paid. Rejecting an approved clip returns unpaid money to the budget. A clip rejected for fake views returns its unpaid set-aside money, fee included. The timeline can show "Payout clawed back". Confirmed fraud losses can be offset against a banned creator's balance [docs].
12. When the budget runs out the campaign pauses and leaves Discover; approved money still settles. Unspent budget can be refunded through "Hold to request refund" [docs].

### 4c. An affiliate is invited or applies, gets approved, gets a link, a sale happens, commission is earned and paid out

1. Business sets product rates (default 30%) and, if wanted, turns on the affiliate waitlist with application questions [docs][ui].
2a. Invite path: business uses "Invite affiliate" with a custom reward, first payment or recurring, and a product scope [ui].
2b. Apply path: the person finds the program in the marketplace and taps "Apply" (or "Become affiliate" if open), answering "Name*" plus any questions [ui][code].
3. The application is `pending` and shows in "Affiliate management" with "Status: Pending" [code][ui].
4. Business approves or denies. A denial carries `denialReason` [code].
5. Affiliate opens "View assets" and copies a link in the form `whop.com/{store}/{product}?a={username}` [ui].
6. A buyer clicks; attribution lasts 30 days by default [docs].
7. Buyer pays. A referral log row of type `earning` is created with amount and plan [code]. The affiliate's dashboard shows gross amount and commission [ui].
8. Commission waits usually 14 days, up to 30 [docs].
9. If the sale is refunded, disputed or flagged as fraud, a `reversal` row returns the commission to the business [code][docs].
10. Once available the commission is in the affiliate's balance; they withdraw through section 2.10 [docs].

### 4d. The business reviews submissions, with reject reason codes and voting

Bounties:
1. Open the bounty's submissions page; each row shows status, worker, standing and the proof livestream with recording URL [code].
2. Reviewers in the "Bounty reviewer portal" see the proof, duration, the worker's approval rate against the platform approval rate, and their own earnings this week, this month and in total [code].
3. A reviewer votes with POST /bounty_submissions/{id}/vote, accept or deny [code]. Votes are listed by GET /bounty_votes filtered by submission and decision [code].
4. A deny carries a `rejection_reason_code` (`requirements_not_met`, `missing_or_unclear_proof`, `wrong_or_unrelated_submission`, `fake_or_manipulated_proof`, `policy_or_safety_issue`, `other`) plus free-text `rejection_reason_details` [code].
5. The bounty has a `vote_threshold`; submissions count `verified_votes_count` and `rejected_votes_count`. Vote outcome strings are `achieved` and `not_achieved` [code]. INFERRED that reaching the threshold resolves the submission.
6. Final approval or denial is made in the dashboard, not by API [docs].
7. Workers see the public reason, such as "Proof missing or unclear" or "Did not meet requirements" [ui].
8. Reviewer earnings fields exist, and the docs mention "reviewers start voting", "tips" and "reviewer rewards" without detail [code][docs]. How voting and reviewer pay work is UNCONFIRMED.

Content Rewards (CR docs):
1. Queue card shows video, estimated payout, engagement rate, bot likelihood and view curve. Sort by newest, oldest, highest or lowest views, highest or lowest bot confidence [docs].
2. Actions: "Approve" (no confirmation), "Reject" (typed reason required, shown to creator), "Hold to reject and ban" (removes the creator from all of the brand's campaigns), "Flag" (freezes payout, sends to Content Rewards, hidden from the creator) [docs].
3. A rejection must rest on the written brief [docs].
4. Creators get one appeal per clip, answered in 2 to 7 days [docs].

### 4e. Level and fee progression

1. A business starts at Level 0 with a 2.7% US card processing fee [code][ui].
2. Points accrue in the month: 10 per USD on Whop Card and Ads, 1 per USD on trading or Invest, quests (for example "+5,000" for creating a Whop card) [code][ui].
3. Each level fills in stages of `unlock_step_points`. Each stage unlocks `unlock_step_discounted_volume` of sales at the lower fee [code][ui].
4. Reaching `minimum_points` moves the business to the next level: 5,000 for Level 1 (2.6%), 100,000 for Level 2 (2.4%), up to 100,000,000 for Level 10 (0% US) [code].
5. The discount is paid as a monthly rebate on unlocked volume only [docs].
6. Points reset on the 1st of the month [docs].
7. Earner-side fees run on separate rules: Bounty net reward after a platform fee (about 30% INFERRED), Content Rewards 10% creator fee, Whop withdrawal fees by method [ui][docs].

---

## 5. Build map

Our app today: apply form; approve flow; tracked links per platform and campaign; click, registration, attendance and sale attribution; 5% commission ledger with manual payouts; leaderboard; content kit; training lessons; announcements; rules quiz; first-three-posts review queue; admin console with audit log. Program terms: 5% of cash collected net of fees on a $6,997 AUD seat, 90-day credit window.

Payouts stay manual. The system never moves money. The owner pays outside the app and marks each payout paid with a reference.

| Whop part | Our equivalent today | What to build | Priority |
|---|---|---|---|
| Shell: two rails, top bar, avatar menu | Side nav | One rail (we have one program, no business switcher), top bar with notifications bell, level meter and avatar menu, in our own look | P0 |
| Level meter | None | Milestone levels driven by our own events (registrations, attendance, seats). No fee effect, because creators pay no fee | P1 |
| Home balance card | Commission ledger | Earnings card: pending, available, paid, with the date pending amounts become available | P0 |
| Pulse | Announcements | Anonymized program feed ("A creator just drove a workshop registration"), no names | P2 |
| Workforce task board | Content kit | Task cards with type label, steps, "You earn", eligible regions, Start, submit proof as a post link plus screenshot. Fixed reward per approved task, owed in the ledger | P1 |
| Livestream proof | None | Skip. Use post link and screenshot evidence | skip |
| Workforce create and review (business) | First-three-posts review queue | Task composer (title, steps, requirements, what to submit, reward, slots, per-creator limit, regions, schedule) | P1 |
| Review reason codes | Review queue | Reject with a code (requirements_not_met, missing_or_unclear_proof, wrong_or_unrelated_submission, fake_or_manipulated_proof, policy_or_safety_issue, other) plus details, shown to the creator; decisions logged to audit | P0 |
| Reviewer voting and reviewer pay | None | Multi-reviewer votes with a threshold, only once there are several reviewers | P2 |
| Content Rewards CPM campaigns | None | See note below the table | P2 |
| Affiliate dashboard (earner) | Tracked links, attribution | Activity table: gross amount, commission, type (sale or reversal), campaign, date; period presets and type filter | P0 |
| Affiliate links table (earner) | Tracked links | Per-link columns: clicks, registrations, attended, sales, conversion rate, earned, copy button | P0 |
| Affiliate marketplace | None | Skip. One program, not a marketplace | skip |
| Applications and waitlist | Apply form, approve flow | Custom questions and answers, pending, approved, denied with a denial reason shown to the applicant | P0 |
| Per-user special rate | None | Per-creator commission override (percent, scope), audit-logged | P0 |
| Revenue share partners | 5% ledger | Covered by the override. No separate product | skip |
| External links | Tracked links | Already have per-platform and per-campaign links | skip |
| Affiliate leaderboard columns | Leaderboard | Add referrals, rewards, and a retention-style column such as show-up rate | P1 |
| Creator dashboard chart (business) | Admin console | Registrations and sales by source (direct vs creator) over a period | P1 |
| Commission states and reversal | Commission ledger | States pending, available, paid, reversed. A refund inside the window writes a reversal line. Paid lines carry the payout reference | P0 |
| Balance and withdraw | Manual payouts | "Request payout" creates a request; owner pays outside the app and marks it paid with a reference. No automatic or instant withdrawals | P0 |
| Payout verification | None | Payout details form (name, account details) stored encrypted, owner-only, audit on view | P0 |
| Payments table (business) | Sale attribution | Seat sale record: cash collected, fees, net, refund status (paid, refunded, partially refunded), linked creator and commission line | P0 |
| Customers | Registrations | Registrant and buyer list with status (registered, attended, bought, refunded) and joined date | P1 |
| Promo codes tied to an affiliate | None | Code that credits a sale to a creator when the link is lost | P1 |
| Analytics | Admin console | Overview with period presets: clicks, registrations, attendance, seats, commission owed | P1 |
| Messages | Announcements | Creator to owner DMs with unread state | P1 |
| Notifications and preferences | None | Bell with topics (application decision, submission decision, commission earned, payout marked paid) and per-topic switches | P1 |
| Settings | Partial | Profile, connected socials (display only), payout details, 2FA | P1 |
| Team roles and audit logs | Admin console, audit log | Roles (owner, reviewer, support) with filters on the audit log by resource, event, date and member | P1 |
| Developer: API keys and webhooks | None | Outbound webhook on sale and commission events, signed | P2 |
| Partners (B2B referral orgs) | None | Skip. Not our model | skip |
| Invest, Capital, Cards | None | Skip. Regulated money products | skip |
| Ads, Economic Intelligence, Websites, Trends, Subaccounts, Pay your team | None | Skip. Not our business, or moves money | skip |

A CPM or per-view model needs view counts. They can only come from platform APIs (connected accounts with read permission) or from numbers the creator reports with evidence such as a dated screenshot of the post's analytics. Self-reported numbers need review and can be faked, which is why Content Rewards runs bot scores, a 30-day monitoring window and clawbacks. Until one of those sources is in place we should not pay per view.

---

## 6. Not copied

Whop's name, logo, art and icons stay theirs. Content Rewards' name and branding stay theirs too. We match structure and features in AI Distribution's own look.

---

## 7. UNCONFIRMED

1. Creator-side steps, statuses, timing, fees and fraud rules for the legacy Whop-hosted Content Rewards app [docs].
2. How reviewer voting, tips and reviewer rewards on Bounties work, including what reaching `vote_threshold` does [docs][code].
3. Any view tracking on Whop Bounties, despite the protobuf `PER_VIEW` reward unit [docs][code].
4. A per-business affiliate leaderboard in the docs. The UI shows one; the docs do not describe it [docs][ui].
5. W-9, W-8 or 1099 handling for Whop earners. Only the US tax identification number requirement is documented [docs].
6. Capital screens, eligibility and terms. The UI shows a waitlist page with demo values only [docs][ui].
7. Earner-side levels that change earner fees. Levels as documented apply to businesses' processing fees [docs].
8. Content Rewards' Pool model fields [docs].
9. Whether the 8% verified-organization brand fee appears anywhere other than one CR article's summary [docs].
10. The Content Rewards campaign UI and its REST or GraphQL operations. It is an embedded app whose code was not reached [code].
11. Business Workforce create form internals and reviewer onboarding. The chunks were not fetched and the business screen is behind a waitlist [code][ui].
12. Why the Workforce header count was higher than the number of cards rendered. INFERRED: some tasks are hidden by country or eligibility [ui].
13. The exact percentage Whop keeps on bounty rewards. The 30% figure is INFERRED from displayed amounts [ui].
14. Invoice wizard steps 2 to 4, "Manage roles", "Org Chart", Developer "API logs" and "Authorized apps" were not opened [ui].
