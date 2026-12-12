# Creator Army mobile app: design

Status: design for build. Nothing here is built yet. The app is a native iOS client for the creator hub that already runs in `creator-portal-build`. It reads and writes through the mobile JSON API in `API.md`. Every rule and every number on screen comes from the server, which stays the single source of truth.

Source of every feature below: `creator-portal-build/server.js`, `lib/path-views.js`, `lib/hub-views.js`, `lib/content-views.js`, `lib/portal-views.js`, `lib/hub.js`, `lib/content.js`, `lib/payouts.js`, `research/content-rewards-build-spec.md`, `WHOP-TEARDOWN.md` section 2.

---

## 0. Principles

1. One job per screen. The first thing on every screen is the one thing a creator came to do.
2. The phone is where posting happens, so the app's core loop is three taps: copy the post, share the link, submit the live post.
3. Money shows as one hero figure and plain sentences. No tile grids, no projections, no "you could earn".
4. The server decides. The app never computes earnings, eligibility, hold periods or rank. It shows what the API returns, including the server's own wording for why a button is off.
5. PII stays on the server. The device holds a session token in SecureStore and nothing else that identifies a person. Buyer and registrant details never reach the app.
6. Native where it matters: share sheet, share extension, push, haptics, Face ID to open (optional), pull to refresh. Everything else is plain lists.

### What we learned from Whop and the clipping apps

Read from the public App Store listings and the earner teardown, read only.

- Whop (App Store id 1600181492, "Join the internet economy", 4.8 from 62K ratings) packs creation, chat, ads, cards and payouts into one app. Its earner side works because the money is always one tap away: a balance hero, then "Withdraw". We copy that and nothing else. Our app is far narrower, which is the advantage: five tabs, no chat, no marketplace.
- Whop's Content Rewards earner flow (teardown 2.3) is the model for Campaigns: Discover, campaign brief with rate, minimum and maximum, Join or Apply, "Submit clip" with a requirements checkbox, Submissions tabbed Pending, Approved, Rejected, and a per-clip payout timeline. We keep those words where they map to our server states.
- Whop notifications (teardown 2.7) are a bell plus a switch per topic. We do the same, with deep links on every item.
- No official Content Rewards iOS app could be confirmed on the App Store. Content Rewards points users to its web app. A third-party clipping app (Clippable) lists email, name and phone as linked data. We collect less: email only, held server side.
- Whop's privacy label lists tracking and advertising purposes. Ours declares no tracking at all.

---

## 1. The mobile creator journey

### 1.1 Get the app

The approval email (sent by GHL from `GHL_APPROVED_HOOK`) gains one line and an App Store badge: "Get the app to share your link and see sign-ups as they happen." The existing private dashboard link and the web hub keep working. The app is an extra door, never the only one.

### 1.2 Sign in by magic link

1. Welcome screen: brand mark, the line "Creator Army", one email field, one button "Email me a sign-in link".
2. The server always answers the same way whether or not the email belongs to a creator: "If that email belongs to a creator, a sign-in link is on its way. It works for 15 minutes." This stops anyone probing for members.
3. The email holds a universal link (`https://<PUBLIC_URL>/m/auth?t=<token>`) and a 6 digit code. Tapping the link on the phone opens the app straight in. If the email is read on a computer, the creator types the code into the app instead.
4. The app exchanges the link token or the code for a bearer session token and stores it in SecureStore (`keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY`). It never stores the email.
5. Inactive creators (status `inactive`) get the same neutral message and no email. Applicants who are not yet approved get no email either.
6. Optional, off by default: "Use Face ID to open the app" in Me. It gates the UI only. The token stays in the keychain either way.

No social login exists, so Sign in with Apple is not required (see 4).

### 1.3 Onboarding path (first run, and until every step is done)

The web path in `path-views.js steps()` has five steps. On mobile the password step is dropped, because the app signs in by email. The path becomes:

| Step | Screen | Done when (server field) |
|---|---|---|
| 1 Agreement | Scrollable agreement text, the five checklist ticks from the web onboarding page (saved my link, agreement, disclosure rules, own voice, label is easy to see), "Accept and continue" | `agreement_accepted_at` set for the current `agreement_version` |
| 2 Rules check | The eight rules as a swipe-through list, then the ten scenarios one per screen, "Allowed" or "Not allowed". Result screen shows each answer with the reason. Nine right to pass. | `quiz_passed_at` set |
| 3 Turn on notifications | Explains what will arrive (sign-ups on your link, post decisions, payouts), then the iOS permission prompt. "Not now" is always offered. | Device registered, or skipped |
| 4 Your links | Main link with a Share button, then "Make a link for each platform you post on" with platform chips | At least one tracking link exists |
| 5 First three posts | "Send each post for review once it is live." Paste or share in a URL, pick the platform. Progress "{n} of 3 approved". | 3 approved submissions |

Rules for the path:
- Steps 1 and 2 block links. Until the rules check is passed, the Links screen shows the server's empty state: "Pass the rules check first. Your links unlock as soon as you pass. It takes about three minutes."
- Step 3 never blocks. Asking for push here, after the creator has a reason to want it, follows guideline 4.5.4 and gets a higher opt-in than asking on launch.
- After step 2 the path collapses into a card at the top of Home ("Your path, {done} of 5") until it is finished, then disappears.

### 1.4 Get and share links

- Main link: `PUBLIC_URL/c/<code>`, tracked for 90 days per the onboarding copy.
- Tracking links: label plus platform (instagram, tiktok, youtube, facebook, linkedin, x, email, other). Up to 50 active. Archive and restore.
- Share uses the native share sheet (`Share.share` / `UIActivityViewController`). The shared payload is the URL only, so the creator adds their own words. A second action "Copy" copies to the clipboard with a light haptic and a toast "Link copied".
- When the creator shares from a platform chip (for example Instagram), the app uses that platform's tracking link if one exists, otherwise offers to make one in one tap: "Make an Instagram link?" with label prefilled "Instagram".

### 1.5 Content kit with one-tap copy

Mirrors `/hub/content`, `/hub/drop`, `/hub/hooks`, `/hub/offer` and `/hub/training`.

- Kit posts: platform, type, title, body, optional image. "Copy" copies body plus a blank line plus the creator's tracking link for that platform (the web `data-append` behaviour). The character count line from the web ("{n} of 2,200 characters with your link" on Instagram) shows under the body and turns red when over the platform limit.
- "I posted this" logs the post (`/hub/posts`). For kit items whose platform is "any", a platform picker sheet opens first.
- Weekly drop: scripts with "Copy script". The three steps from the web card show above the script.
- Hooks: grouped list, one tap copies a hook.
- Know the offer: the read-only offer page, including "Replying to comments". This is the approved language reference.
- Training: lessons with video (YouTube, Loom, Vimeo embeds in a web view), "Mark as done" and "Undo".
- Posting rules: a "Posting rules" link at the top of Content opens the disclosure rules sheet, every time, from anywhere in the tab.

### 1.6 Campaigns board

Mirrors `/hub/campaigns` and the Content Rewards spec.

- Board sorted Newest or Highest rate. Card: payout type ("Per 1,000 views" or "Per post"), title, first three requirements and "+N more", "You earn {rate} per 1,000 views, up to {max} per post" (from the server's own rate line), and one state pill: Join, Apply, Joined, Pending, Opens {date}, Closed.
- Campaign detail: brief (markdown), "Payout terms" list (You earn, Minimum and maximum per post, Minimum views, Tracking window, Submit window, Review time, Post limit, Platforms, Dates, Budget left), then one primary button whose label and state come from the server (`cta`): Read and accept the terms, Join campaign, Apply, Add your TikTok account, Submit a post, or a disabled reason such as "Post limit reached".
- Apply opens a sheet "Why you are a good fit" (up to 1,000 characters).
- "Leave campaign" shows only when the server allows it (joined, no posts).
- Accept terms: full terms text in a sheet, checkbox "I have read and accept these terms", "Accept terms".

### 1.7 Submit a post URL

Three ways in, one form:

1. Share extension. From TikTok, Instagram, YouTube, X or Facebook, the creator taps Share, then "Creator Army". The extension receives the URL, shows a compact sheet and asks "What is this post for?" with the campaigns the creator can submit to right now plus "First three posts review". Platform is detected from the URL host and confirmed, not guessed silently.
2. Paste. On the submit screen, if the clipboard holds a URL, a "Paste link" button appears (iOS paste button, so no clipboard permission prompt).
3. Typing.

Campaign submit form (matches `content.submit`): account (only declared accounts on that campaign's platforms, "Not verified" shown), post link, "When you posted it" (defaults to now, cannot be in the future, shown in the device time zone and sent as UTC), checkbox "I've read the requirements and my post follows them", "Submit post".

First three posts form (matches `hub.submit`): post link and platform.

Errors are shown inline in the server's words, for example "This post has already been submitted." or "Paste the full https link to your post." The share extension holds no session of its own. It reads the token from a shared keychain access group and calls the same API. If the creator is signed out, the extension says "Open Creator Army and sign in first."

### 1.8 My submissions and their status

One list, two sources, merged by date:
- Campaign posts (`content_submissions`): tabs Pending, Approved, Rejected, with counts. Row: campaign title, platform, counted views, earned, and "Available on {date}" or "On hold".
- First three posts (`submissions`): Waiting for review, Approved, Needs changes, Not approved, with the reject reason in plain English from `REJECT_REASONS` and any team note.

Post detail: link to open the post in its app, status, counted views, earned, the timeline (submitted, views snapshots with source "You reported" or "Verified by the team", approval, earnings lines, reversals), and "Report views" while the tracking window is open: a view count plus an optional screenshot from the photo picker (PHPicker, no photo library permission needed). Upload limit and types come from `uploads.js` (`MAX`).

### 1.9 Results

Mirrors `/hub/results`, `/hub/links` and the home stats.

- Range control: 7D, 30D, 90D, All.
- Headline sentence, not tiles: "In the last 30 days your links got {clicks} clicks, {sign-ups} sign-ups, {attended} attended and {sales} sales." Every number is the API value for the range. If the previous period exists, one short follow-up sentence: "That is {n} more sign-ups than the 30 days before."
- One line chart: clicks and sign-ups per day.
- By link: a list, one row per link, showing clicks and sign-ups, with tap for detail (attended, partners, commission earned, conversion).
- By platform: same list shape.
- Activity: the event feed (click from Instagram on "Bio link", Workshop registration from "Reel 3", Attended the workshop, Partner, Commission, Reversal, Paid), filterable by type. No names, no emails, no cities.
- Milestones: the eight milestones as a checklist with "{n} to go" on the next one.
- Leaderboard: "You are #{rank} of {of} this month" as a sentence that opens the ranked list (30 days or All time). Hidden creators show as "Hidden creator".

Terminology on mobile: "Sales" is the creator-facing word for the server's `partners` (a partner seat sale). The API keeps `partners`.

### 1.10 Earnings, payouts and request payout

Mirrors `/hub/payouts` and `payouts.earnings`.

- Hero: "Available to pay out" with the AUD figure. Under it, one sentence: "Pending {amount}. Paid {amount}." plus "Owed back {amount}." only when non-zero.
- Primary button "Request payout". When the server says it cannot be requested, the button is disabled and the reason sits directly under it in full (on mobile there is no hover tooltip): "Add your payout details to request a payout.", "Nothing is available to pay out yet.", "You asked for {amount} on {date}. It shows as paid here once the transfer is sent."
- Confirm sheet: "Request {amount} to the bank account ending {last 3}?" with "Request payout" and "Cancel". The amount and destination come from the server.
- Running total chart of commission earned, with range 7D, 30D, 90D, 1Y.
- Seat sales list: date, amount, state (Pending until {date}, Available, Paid, Reversed). Footer "Buyer details are never shown."
- Campaign earnings list: date, campaign, amount, state, reversal lines in their own rows.
- Payout history: requested date, amount, status (Requested, Paid, Cancelled), reference.
- "Export CSV" fetches the ledger CSV and opens the share sheet with the file. It is never written anywhere but the app's temp directory, and is deleted after sharing.
- Payout details (in Me, linked from here): see 1.12.

### 1.11 Notifications inbox

- Bell in the Home header with an unread count badge.
- Inbox lists every notification from section 3, newest first, grouped Today, This week, Earlier. Unread rows have a blue dot. Tapping marks read and follows the deep link.
- "Mark all as read" in the header.
- Empty: "Nothing yet. Sign-ups on your link, post decisions and payouts show up here."

### 1.12 Settings and connected accounts (Me tab)

- Profile: display name (edit sheet), creator code (read only, copy), "Show my name on the leaderboard" switch.
- Connected accounts: the declared social accounts (platform plus handle, Verified or Not verified, Remove unless used by a post). "Add an account": platform and handle. Copy under the list: "The team checks each handle before your first post is approved."
- Payout details: shows "Bank account ending {last 3}" or "Other method" or "Nothing on file yet". "Add" or "Replace" opens a form (account name, BSB, account number, or other method). Because the app has no password, changing payout details needs a 6 digit code emailed to the creator first ("We sent a code to your email to confirm this change."). The form fields are secure-entry, never autofilled into logs, never cached, and cleared from memory on submit. Refused while a payout request is open, in the server's words.
- Notifications: a switch per topic from section 3, plus "Show amounts in notifications" (off by default, so commission figures do not sit on a lock screen). A link to iOS Settings when system permission is off.
- Face ID to open (optional).
- Help: Posting rules, Know the offer, Contact the team (mailto to the support address from config).
- Legal: Creator agreement, Privacy policy, Terms.
- Sign out (this device). Sign out everywhere.
- Delete account (see 1.13).

### 1.13 Account deletion (in app, guideline 5.1.1(v))

1. Me, Delete account. Screen explains in plain words:
   - Your links stop working and your hub closes.
   - Anything available to pay out should be requested first. The screen shows the available amount if it is above zero, with a "Request payout first" button.
   - Financial records (commissions, payouts, audit entries) are kept for the period the law and the creator agreement require, with your name and contact details removed. [confirm retention period with the accountant before launch]
2. Type DELETE to confirm, then a 6 digit email code (same step-up as payout details).
3. Server: marks the creator `deletion_requested`, revokes every session and device token, archives links, stops new attribution, and queues erasure of personal fields (display name, email HMAC, payout details, handles, notes) under the existing PII rules. Owner sees it in the console queue. The app signs out and shows "Your account is being deleted. We will email you when it is done."
4. If an open payout request exists, deletion waits for it to be paid or cancelled, and the screen says so.

---

## 2. Navigation and screens

### 2.1 Tab bar (five tabs)

| Tab | Holds | Why it is a tab |
|---|---|---|
| Home | Next move, path card, earnings hero, today's post, main link share, from the team | The daily open |
| Content | Kit, Weekly drop, Hooks, Training, Know the offer | Where posting starts |
| Campaigns | Board, campaign detail, My posts | Paid per view or per post work |
| Earnings | Balance, request payout, Results, sales, payout history | The money and the numbers that drive it |
| Me | Links, profile, accounts, payout details, notifications, help, sign out, delete | Everything about the creator |

The centre of the bar is not a raised button. A persistent "Submit" action lives in the Campaigns header and on Home, which keeps the bar calm.

Tab bar style, per house rules (no icons): text labels in Inter 11 semibold, inactive ink at 55%, active ink at 100% with a small accent dot (#3b82f6, soft glow) above the label. Decision for Brodie: iOS users expect tab icons. If we relax the no-icons rule anywhere, the tab bar is the one place it pays off.

Links live in Me and on Home (main link card), not as a tab, because after setup creators share from Home and from the Content copy action.

### 2.2 Visual system

- Brand: mark from `brand/final/mark.svg` (uses `currentColor`, so it renders ink on light and white on dark). App icon from `brand/final/apple-touch-icon.png` source art, regenerated at 1024 with no transparency.
- Colour: accent #3b82f6 for the one primary action per screen, links, the active tab dot and unread dots. Ink #09090b. Dark mode background #09090b with ink inverted. Neutral greys for secondary text and hairlines. No green anywhere: Approved and Paid use the accent, Pending uses neutral grey, Rejected and Owed back use a muted red.
- Type: Inter (bundled, OFL). Headlines light (300 to 400). Body 16. Numbers tabular.
- Layout: open lists with hairline separators, no boxed cards, no stat tiles. One hero figure where money is the point.
- Buttons: the house lifted button (silver face, soft shadow, pressed state). Primary is accent filled. Minimum 44 point targets.
- Copy rules: no em or en dashes, sentence case, full stops over commas, server wording for every status and error.
- Accessibility: Dynamic Type to XXL, VoiceOver labels on every control, charts have a text summary, Reduce Motion respected, contrast AA.

### 2.3 State patterns used everywhere

- Loading: skeleton rows in the real layout, never a full-screen spinner after first launch. Cached last response (non-PII, in memory and a small encrypted cache) shows instantly with "Updated {n} min ago" while refreshing.
- Empty: one line title, one line reason, at most one button. Text from the server's empty states where they exist.
- Error: inline banner at the top of the list: "We could not load this. Pull to try again." Offline: "You are offline. Showing what was loaded at {time}." Actions that change data are disabled offline, never queued silently, except Submit post which can be kept as a draft on the device (URL only, no PII) and sent when online after the creator taps it.
- 401: token expired or revoked. Clear SecureStore, return to Welcome with "Please sign in again."
- 403 inactive: "Your creator account is not active. Contact the team." with mailto.
- 429: "Please wait a moment and try again." using Retry-After.
- 503: "Creator Army is down for a moment. Try again shortly."

### 2.4 Screens

Each screen lists components, then empty, loading and error behaviour beyond the shared patterns above.

#### Welcome and sign in
- Welcome: mark, "Creator Army", email field (`textContentType=emailAddress`), "Email me a sign-in link".
- Check your email: "We sent a link to the email you entered. It works for 15 minutes." 6 digit code field (one-time-code autofill), "Resend" after 30 seconds, "Use a different email".
- Loading: button shows progress, field disabled. Error: "That code did not work. Check it or send a new link." After 5 wrong codes: "Send a new link to try again."

#### Home
Components, top to bottom:
1. Header: "Hi, {display name}" and the bell with unread count.
2. Path card (until done): "Your path, {done} of 5" and the next step as one line with a button (server `next_step`).
3. Earnings hero: "Available to pay out" and the AUD figure, one sentence for pending and paid, button "Request payout" (or the disabled reason), link "Earnings".
4. Next move: the server's next move (title, why, button), from `nextMove()`.
5. Share your link: main link, "Share" and "Copy".
6. Today's post: the post of the day with "Copy with my link" and "I posted this".
7. Open tasks: up to three drop or kit items, "See all" to Content.
8. This month: one sentence "{clicks} clicks, {sign-ups} sign-ups, {attended} attended, {sales} sales in the last 30 days. You are #{rank} this month." Link "Results".
9. From the team: latest three announcements, pinned first.
10. Next live workshop (when `NEXT_WORKSHOP` is set and in the future): "{weekday date, time} Brisbane time. Point people to your link before then." (the web wording)

Empty: brand new creator sees only the path card, share link and the team section. Loading: skeleton for hero and lists. Error: the hero keeps the cached figure with "Updated at" and the error banner.

#### Content
- Segmented control: Kit, Drop, Hooks, Learn. "Posting rules" link and a filter button (platform, type) on Kit.
- Kit item row: platform label, type, title, two lines of body, "Copy". Tap opens the full post: image, full body, char count, link that will be appended, "Copy with my link", "Share" (share sheet with text plus link), "I posted this" with "Posted {n} times".
- Drop: script card in a list, three steps, "Copy script".
- Hooks: grouped list, tap to copy.
- Learn: Training lessons with done ticks and progress "{done} of {total} done", then "Know the offer" as the last row.
- Empty: Kit "Nothing here for this filter yet. Try another platform or type." Drop "No drop this week yet. The next drop lands on Monday." Learn "No lessons yet."
- Error on copy (clipboard refused): "Could not copy. Press and hold the text to copy it."

#### Campaigns
- Header: "Campaigns" with count, sort control Newest or Highest rate, "Submit" button, and a "My posts" segment.
- Board rows as in 1.6. Detail as in 1.6. Submit sheet as in 1.7.
- My posts as in 1.8 with tabs and counts. Post detail with timeline and Report views.
- Empty board: "No campaigns right now. New campaigns show up here when they open." Empty My posts: "No posts yet. Join a campaign and submit your first post." with "See campaigns".
- Campaign terms not final (server `termsPending`): disabled button "Opens once the campaign terms are final".
- Errors on submit stay inside the sheet with the typed values kept.

#### Earnings
- Segmented control: Money, Results.
- Money: as in 1.10.
- Results: as in 1.9.
- Empty Money: hero shows $0.00 and "Nothing is available to pay out yet." Sales list empty: "No seat sales yet. Sales from your links show here once they are paid." Payout history hidden when empty.
- Empty Results: "No clicks in this period. Share your link to get started." with "Share my link".

#### Me
- Rows: Links, Profile, Connected accounts, Payout details, Notifications, Face ID, Help, Legal, Sign out, Sign out everywhere, Delete account.
- Links screen: main link row (Share, Copy), list of tracking links (label, platform, clicks and sign-ups in 30 days, Share, Copy, swipe to Archive), "Archived" section with Restore, "New link" sheet (label 1 to 60 characters, platform picker). At the 50 link cap, "New link" is disabled with "You can have 50 active links. Archive a link before adding or restoring another."
- Links locked: rules check empty state with "Take the rules check".

#### Notifications inbox
As in 1.11.

#### Share extension
Compact sheet: detected URL and platform, "What is this post for?" picker, account picker for campaigns, posted time, requirements checkbox, "Submit". Success: "Sent for review. You will get a notification when the team decides." with "Open in app". Not signed in: "Open Creator Army and sign in first."

---

## 3. Push notification catalogue

Delivery: APNs through the Expo push service (or direct APNs, same payloads). Every notification is also written to the inbox, so nothing is lost if push is off. Payloads carry no PII: no buyer, registrant or attendee names, emails, phone numbers or locations. Amounts are included only when "Show amounts in notifications" is on.

| Key | Trigger (server) | Title | Body | Deep link | Default |
|---|---|---|---|---|---|
| `registration` | `store.register` credits a registration to the creator | Someone signed up on your link | They registered for the live workshop through "{link label}". | `creatorarmy://earnings/results?range=30` | On, batched: at most one push per 15 minutes, then "{n} more sign-ups on your link" |
| `attended` | `store.attend` marks a credited registration attended | Someone attended the workshop | A sign-up from your link attended the live workshop. | `creatorarmy://earnings/results?type=attended` | On, batched the same way |
| `sale` | Commission row created on a seat payment | You made a sale | A partner seat sale was credited to your link. Commission: {amount}. (amount only if allowed, else "Open the app to see your commission.") | `creatorarmy://earnings` | On |
| `payout_sent` | `payouts.markPaid` | Payout sent | {amount} was marked paid. Reference {ref}. | `creatorarmy://earnings/payouts/{id}` | On |
| `payout_cancelled` | `payouts.cancel` | Payout request cancelled | Open the app to see why. | `creatorarmy://earnings/payouts/{id}` | On |
| `post_approved` | `hub.review` approve, or campaign `postAction` approve | Post approved | Your {platform} post for {campaign or "your first three posts"} was approved. | `creatorarmy://posts/{kind}/{id}` | On |
| `post_rejected` | `hub.review` reject, campaign `postAction` reject | Post not approved | {reason in plain English}. | `creatorarmy://posts/{kind}/{id}` | On |
| `post_on_hold` | Submission flagged | Post on hold | The team is checking this post. Earnings wait until it is cleared. | `creatorarmy://posts/campaign/{id}` | On |
| `application_decided` | `memberAction` approve or decline | Campaign application approved / not approved | {campaign title} | `creatorarmy://campaigns/{id}` | On |
| `new_campaign` | `campaignAction` launch | New campaign | {title}. {rate line}. | `creatorarmy://campaigns/{id}` | On |
| `workshop_reminder` | Scheduled from `NEXT_WORKSHOP`, 24 hours and 2 hours before | Live workshop {tomorrow / in 2 hours} | {label}, {time} Brisbane time. Share your link before it starts. | `creatorarmy://home` | On |
| `drop` | New weekly drop item published | This week's drop is ready | {title} | `creatorarmy://content/drop/{id}` | On |
| `announcement` | Announcement published | From the team | {title} | `creatorarmy://home#announcement-{id}` | On |
| `payout_details_changed` | `payouts.saveDetails` | Payout details changed | If this was not you, contact the team now. | `creatorarmy://me/payout` | Always on (security, cannot be turned off) |
| `new_device` | Session created on a new device | New sign-in | Your account was signed in on a new device. If this was not you, sign out everywhere. | `creatorarmy://me` | Always on (security) |

Rules:
- `registration` and `attended` are batched per creator with a 15 minute window so a busy post does not buzz the phone 30 times.
- Quiet hours: none by default. iOS Focus handles it. Pushes use `interruption-level: active`, never time-sensitive.
- Badge count = unread inbox count, set by the server on each push.
- Marketing pushes are not sent. `new_campaign`, `drop` and `announcement` are operational for creators and each has its own switch (guideline 4.5.4).
- Universal links use the same paths under `https://<PUBLIC_URL>/m/...` so an email or a push can open the same screen.

---

## 4. iOS App Store requirements checklist

| Item | What we do | Status |
|---|---|---|
| Apple Developer Program | Organisation account for the trading entity, D-U-N-S number | Brodie to confirm which entity |
| Bundle ID | `com.aidistribution.creatorarmy` with app group and keychain sharing for the share extension | To set up |
| Sign in with Apple (4.8) | Not required. Sign-in is our own email magic link and no third-party or social login is offered. Declaring a TikTok or Instagram handle is not a login. If OAuth sign-in with a social platform is ever added as a way to log in, Sign in with Apple must be added at the same time. | Not needed |
| Account deletion (5.1.1(v)) | In-app flow in 1.13. Reachable from Me in two taps. Not just a "contact us" link. | To build |
| Demo account for review (2.1) | A seeded review creator with campaigns, posts and earnings data that is clearly test data, and a review-only magic link bypass: a fixed code accepted only for the review email, set by env var, logged, off by default. Notes in App Review Information explain the program. | To build |
| Privacy nutrition labels | Data linked to the user: Contact Info: Email Address (App Functionality). Identifiers: User ID (App Functionality). User Content: Other User Content (submitted post links, view count screenshots, social handles) (App Functionality). Financial Info: Other Financial Info (payout bank details) (App Functionality). Diagnostics: Crash Data, only if a crash reporter is added, not linked. Data used to track you: none. | To file |
| Privacy manifest `PrivacyInfo.xcprivacy` | `NSPrivacyTracking` false, no tracking domains. Collected data types as in the label above. Required reason APIs: UserDefaults (`CA92.1`), file timestamp (`C617.1`), system boot time (`35F9.1`) as needed by React Native and Expo modules. Each third-party SDK ships its own manifest; check every one in the build report. | To write |
| Push entitlement | `aps-environment` production, APNs auth key (.p8) held on the server or in Expo, never in the repo. Permission asked at onboarding step 3, never on launch. | To set up |
| Associated Domains | `applinks:<PUBLIC_URL host>` and an `apple-app-site-association` file served by `server.js` at `/.well-known/apple-app-site-association` for `/m/*` | To build |
| Payments (3.1.1, 3.1.3) | Creators are paid, they never pay. The app sells nothing, unlocks nothing and shows no price or buy button for the partner seat or workshop. The creator's link sends other people to a free workshop on the web, which is outside the app. No in-app purchase needed. Keep the seat price out of the app entirely. | Holds if we keep it that way |
| Minimum functionality (4.2) | Native share sheet, share extension, push notifications, inbox, native lists, offline cache, Face ID option. Not a wrapped web view. Only training videos use an embedded web view. | Designed for it |
| Accurate metadata (2.3) | Screenshots show real screens with test data. No income claims, no earnings figures in screenshots or description. | To follow |
| Review risk: referral rewards | A reviewer may question an app that pays people for referrals. App Review notes should say plainly: approved creators promote a free live workshop, are paid a commission under a written agreement when a seat sells, and must disclose every paid post. Link to the agreement and disclosure rules. | Prepare notes |
| Content and age rating | 4+ unlikely to fit a commission program. Choose the rating the questionnaire gives and set the age gate in the agreement to 18+. [confirm with the agreement] | To answer |
| Export compliance | Uses only standard HTTPS. `ITSAppUsesNonExemptEncryption` false. | To set |
| Privacy policy URL and support URL | Hosted on the site. The policy must cover the app, push tokens and deletion. | To write |
| Push content (4.5.4) | Not required to use the app, each topic has a switch, no ads in push. | Designed for it |
| Data minimisation (5.1.1) | No contacts, location, camera or photo library permission. PHPicker gives one chosen screenshot without library access. | Designed for it |
| Kids and tracking | No ATT prompt because nothing tracks. No ad SDKs. No analytics SDK at launch. | Designed for it |

---

## 5. Build notes

### 5.1 Stack

- Expo (React Native, TypeScript), Expo Router for tabs and deep links. One codebase means Android later is cheap, but launch is iOS only.
- `expo-secure-store` for the session token only. `expo-notifications` for push. `expo-sharing` and React Native `Share` for the share sheet. `expo-clipboard`. `expo-local-authentication` for the optional Face ID gate. `expo-image-picker` (PHPicker) for screenshots.
- Share extension: a native extension target added with a config plugin (for example `@bacons/apple-targets` or `expo-share-intent`). It reads the token from the shared keychain group.
- Inter bundled with `expo-font`.
- EAS Build and EAS Submit for TestFlight and App Store. Secrets (APNs key, App Store Connect API key) live in EAS secrets, never in the repo.

### 5.2 Server work this needs (in `creator-portal-build`)

1. Mobile API router under `/api/m/v1` (see `API.md`), bearer auth, no cookies, no CSRF, same `fail()` errors mapped to JSON.
2. New tables: `mobile_sessions` (token hash, creator id, device label, created, last seen, revoked), `magic_links` (token hash, code hash, creator id, expires, used, attempts), `devices` (push token encrypted, platform, creator id, session id), `notifications` (creator id, key, title, body, deep link, data, created, read_at), `notification_prefs`, `deletion_requests`.
3. Magic link email: a new relay hook (`GHL_MAGIC_LINK_HOOK`) so GHL sends it, like the approval email. The server never sends mail itself today.
4. Notification producer: one `notify(pool, creatorId, key, data)` call added at each trigger in section 3, writing the inbox row and queueing the push. The current bell query in `hub.notifications` becomes a read of this table.
5. `/.well-known/apple-app-site-association` and the `/m/*` universal link fallback pages (open the web hub if the app is not installed).
6. Review demo account switch, off by default.

### 5.3 Security

- Session tokens: 43 character random, stored hashed with `tokenHash`, bound to the creator's `dashboard_token_hash` like the web cookie so a reissue from the console revokes every app session.
- Idle expiry 60 days, absolute 180 days, rolling on use. Sign out everywhere revokes all.
- Step-up email code for payout details, deletion and sign out everywhere.
- No PII in logs, push payloads, crash reports or the device cache. Payout details are write only from the app: the API never returns them, only "ending {last 3}".
- Certificate pinning is not added at launch. shortcut: standard TLS only; add pinning if payout fraud appears.
- The app ships no secrets. API base URL is public config.
