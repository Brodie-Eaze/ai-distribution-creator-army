# GHL inventory 4: Marketing

Scope: email builder and campaigns, SMS campaigns, social planner, ad manager, reputation and reviews, Facebook and Google ads reporting, attribution and reporting dashboards.

Method, all read only. Nothing in GHL was created, saved, sent, edited or toggled. No location data was read and no contact record was opened.

- [api] GHL MCP connector: `search_operations` and `describe_operation` only. These return the public API catalogue and request schemas. No `execute_operation` call was made, so no sub-account data was read. The connection's location list is AIFS Partner and AES sub-accounts, which this task must not touch.
- [docs] help.gohighlevel.com articles found by search (sources at the end). Several are old and some contradict each other. Those conflicts are noted.
- [ui] Not used. The logged-in Chrome walk was skipped this pass, so menu labels and screen layouts are unverified. Anything that reads like a UI detail comes from docs.
- INFERRED marks my own reading where no source says it directly.

Use line key: CRA = creator-referral workshop business (creators refer people into a workshop; seat sale; payout on referrals).

---

## 1. Email builder and templates

What it does. Design reusable emails in three editors and store them as templates in folders. [api] [docs]

Key settings and data
- Editor types: `builder` (drag and drop, MJML style JSON tree), `html` (code), `text` (plain). [api `create-email-template`, `create-email-campaign`]
- Builder blocks: text, image, logo, button, divider, spacer, social, video, raw HTML, footer, accordion, carousel, countdown timer, form, product, shopping cart, review link, RSS header and item, URL preview. [api]
- Template wide theme: body width and colours, button, divider, text fonts, custom CSS, Google fonts and brand-board fonts. [api]
- Merge fields are Handlebars: `{{contact.first_name}}`, `{{default contact.first_name "there"}}`, `{{#if ...}}`. Liquid syntax blocks the send. [api]
- Button link actions: url, mail, telephone, sms, skype, file, other. [api]
- Operations: list, get, preview, test send, duplicate, import, folders. [api]

Connects to: email campaigns, workflow email actions, bulk actions, brand board, media library (images must be public https URLs uploaded via Medias API). [api]

CRA use: Yes. Workshop invites, reminders and replay emails need one shared template set with creator name merge fields. Rebuild as a small template store with merge fields, not a full drag and drop builder (INFERRED).

## 2. Email campaigns (broadcasts)

What it does. One-off or scheduled sends of a designed email to a set of contacts, with stats. [api] [docs]

Key settings and data
- Lifecycle: create draft, update content, subject and sender, validate, test send, schedule, then pause, resume, cancel, archive, unarchive, duplicate, delete. [api]
- Timezone per campaign. Sender and subject set on update. [api]
- A/B variations via `upsert-campaign-variation`, with a winner flag on each variation. [api] A/B works only with Send Now or a scheduled send, not batch or RSS schedules. [docs]
- Batch schedule (send in batches) and RSS scheduled campaigns. [docs]
- Resend to unopened. Docs conflict: an older article excludes batch, RSS and A/B campaigns; a newer one says RSS and batch are supported. A/B resend is unconfirmed. [docs]
- Stats endpoint covers three sources: `email-campaigns`, `workflow-campaigns` (per workflow step via `subSourceId`) and `bulk-actions`. Opens, clicks and unsubscribes per docs. [api] [docs]
- Email Campaign Agent (beta) drafts and builds campaigns with AI. [docs]

Connects to: templates, smart lists and tags for audience, workflows (workflow email stats share the same stats model), DND and unsubscribe status on contacts, dashboards.

CRA use: Yes. Pre-workshop nurture, show-up reminders and post-workshop offer broadcasts. Needed: schedule, audience by tag or creator, open and click stats per creator. A/B and RSS are nice to have.

## 3. SMS campaigns and bulk SMS

What it does. Send one SMS (or RCS, WhatsApp) to a selected group of contacts now, later, or in drip batches. [docs]

Key settings and data
- Modes: bulk SMS now, scheduled bulk SMS, bulk with drip mode. [docs]
- Drip settings: start on, batch quantity (1 to 10,000 per run), repeat after (minutes, hours, days), send on weekdays, process between hours, end at. [docs]
- Snippets (SMS templates) for reuse; RCS templates. [docs]
- Eligibility: contacts with SMS opt-out or DND are excluded automatically. [docs]
- Tracking in the Bulk Actions dashboard. [docs] [api `list-bulk-action-campaigns`, `get-bulk-action-campaign` sit in the emails domain]
- Sent messages cannot be cancelled per an older article. [docs]
- No dedicated bulk SMS endpoint showed up in the API catalogue search. [api] INFERRED: bulk SMS is UI and workflow driven, sending goes through the conversations messaging API.

Connects to: phone numbers (LC Phone or Twilio, A2P registration), contacts and DND, conversations inbox (replies land there), workflows, bulk actions log.

CRA use: Yes for reminders 24h and 1h before the workshop and "we're live" nudges. Must respect opt-in and quiet hours (TCPA in US, Spam Act in AU). Drip throttling matters less at workshop volumes (INFERRED).

## 4. Social Planner

What it does. Compose, schedule and publish posts to many social accounts from one calendar, plus comments and analytics. [api] [docs]

Key settings and data
- Channels named in the API: Facebook, Instagram, LinkedIn, YouTube, TikTok, Pinterest, Google Business Profile, Threads, Bluesky, and GHL Communities. [api]
- Post fields: accountIds, caption (`summary`, trimmed to the strictest platform limit when one post targets many accounts), media, type (post, story, reel), status (draft, scheduled, in_review, published, failed and others), scheduleDate, best time slot, follow-up first comment, OG tags, tags, category, watermark, approval details, per-platform options (IG collaborators, LinkedIn PDF carousel, YouTube title and short, Pinterest boards, GBP post details, TikTok details). [api `create-post`]
- Calendar view, edit sessions, CSV or XLSX bulk upload (up to 90 posts per file), recurring posts (daily, weekly, monthly, yearly; series cannot be paused), category queues (evergreen, can pause and resume), RSS to post. [api] [docs]
- Approval flow (`in_review` status, approval details). Detail of the approval steps not found. [api] [docs]
- Content AI writes captions up to 900 words. [docs]
- Comments: list and reply to post comments. [api] [docs]
- Analytics: posts, likes, comments, followers, impressions, reach across the listed platforms. [api `get-statistics`] [docs]
- Social listening for trends. [docs]
- Review posts: turn a review into a social post. [docs]
- Watermark templates. [api]

Connects to: OAuth social accounts, media library, reputation (review posts), communities, users (createdBy, approvals).

CRA use: Partly. The business may post its own workshop promos. Creators post from their own accounts, so a shared content library and approved captions per creator matter more than a scheduler (INFERRED). Approval queue is useful if creators draft posts that need brand sign-off.

## 5. Ad Manager

What it does. Build, publish and manage paid campaigns on Meta (Facebook and Instagram), Google and LinkedIn inside GHL. [api] [docs]

Key settings and data
- Meta: ad accounts, default page, campaigns with linked ad sets and ads (upsert), publish, publishing progress, pause, resume, duplicate, delete; custom audiences with member add, remove and batch update. [api]
- Google: ad accounts, Search campaigns (Demand Gen listed as coming soon), ads, audiences, target interests, conversion goals and conversion upsert. [api] [docs]
- LinkedIn: ad accounts, campaign groups, ad status, ad analytics. [api]
- Lead forms: Meta lead forms chosen or built at ad level; form field mapping into contact fields; "Facebook Lead Form Submitted" workflow trigger. [docs]
- Meta Conversion API action from workflows for Ad Manager. [docs]
- Lead sync rules: connecting user must be Page admin with lead access; ad, ad set and campaign names must be unique or contacts duplicate. [docs]

Connects to: contacts (lead form leads), workflows (lead trigger, CAPI event), custom audiences from smart lists, reporting (ad spend and results), attribution.

CRA use: Low for the creator side; creators drive traffic, not paid ads. Medium for the business's own top-of-funnel. Rebuild is not worth it; connect Meta directly and only ingest lead forms and spend (INFERRED).

## 6. Facebook and Google ads reporting

What it does. Pull spend and results from connected ad accounts into reports and dashboard widgets. [api] [docs]

Key settings and data
- Reporting list and campaign reporting per network: `fb-get-reporting-list`, `fb-get-campaign-reporting`, `fb-get-reporting`, the same for Google, and LinkedIn campaign group reporting and ad analytics. [api]
- Metrics: impressions, clicks, spend, CTR, CPC, conversions, campaign and ad group breakdowns. [docs] [api]
- Google Ads widgets can sit in custom reports with scheduled email delivery daily, weekly or monthly. [docs]
- Call report labels calls from Facebook ads as "Facebook Paid". Google Ads calls need a number pool script on the site. [docs]

Connects to: Ad Manager accounts, call tracking number pools, dashboards and custom reports, attribution source on contacts.

CRA use: Only if the business runs paid ads. The question that matters is cost per workshop seat by source, which needs spend joined to attribution (INFERRED).

## 7. Reputation and reviews

What it does. Request, collect, reply to and display reviews from Google and Facebook, plus video testimonials. [docs]

Key settings and data
- Guided setup wizard: connect Google or Facebook, review link, first review request, Reviews AI, widget. [docs]
- Review requests by SMS or email, from the contact or by workflow. [docs]
- Reviews AI modes: Off, Suggestive (draft replies), Auto Responses (agents reply automatically, with wait time, response footer and per-source handling). Agency can set the mode for sub-accounts. Pricing per sent AI reply; docs disagree on the rate. [docs]
- Website widgets: list, floating badge, slider, AI review summary (short, detailed, action points). [docs]
- Video testimonials collected and shown in widgets, hide or show each one. [docs]
- Dashboard reputation widgets, including AI vs manual reply counts. [docs]
- Product reviews (store) are a separate API in the products domain. [api] No public API for Google or Facebook reviews or review requests appeared in the catalogue search. [api]

Connects to: contacts, workflows (send review request), social planner (review posts), website and funnel pages (widgets), dashboards.

CRA use: Yes for proof. Collect workshop attendee testimonials and video clips, and show them on creator landing pages. A Google review engine matters less (INFERRED).

## 8. Attribution

What it does. Records where each contact and opportunity came from and lets reports filter by it. [docs]

Key settings and data
- First Attribution and Latest Attribution per contact (older docs say First Touch and Last Touch). [docs]
- Fields: session source, medium, UTM parameters, referrer. Child fields unlock only after the attribution condition is added, and only within one filter group. [docs]
- Built-in widgets: Contacts by Medium, Contacts by Source, Top Sources for Contacts Created. [docs]
- Lead Source Report counts opportunities by the record's own source field, which can differ from attribution session source. [docs]

Connects to: forms, funnels and sites (capture UTMs), calendars, call tracking, opportunities, every dashboard widget.

CRA use: Critical. Creator payout depends on knowing which creator referred each registrant and buyer. GHL's attribution is UTM and session based, which is fragile for referral payouts; the rebuild needs a first-class referral ID that survives forms, booking and checkout, with first-touch lock and an audit trail (INFERRED).

## 9. Reporting dashboards and reports tab

What it does. Custom dashboards made of widgets, plus fixed reports. [docs]

Key settings and data
- Widget families: contacts, opportunities, appointments (booked, confirmed, showed, no-show, cancelled), conversations, calls, Google Ads, Facebook Ads, reputation. Widgets can filter and group by attribution and UTM. Table widgets show attribution columns. [docs]
- Custom reports with scheduled email delivery. [docs]
- Fixed reports: Google Ads report, Facebook Ads report, call report (status, first-time calls, duration, source, won deals), appointment report, agent report (opportunities, conversions, SMS, email, calls, leaderboard; Pro plan). [docs]
- Agency rolled up reporting across sub-accounts. [docs]
- Email stats per campaign, workflow step and bulk action. [api]
- Social analytics. [api]

Connects to: every module above.

CRA use: Yes. Needed views: registrations, show-up rate, seat sales and payout owed per creator, per workshop date. The agent leaderboard pattern maps well onto a creator leaderboard (INFERRED).

---

## What a CRA rebuild needs from this area (INFERRED summary)

Must have: email templates with merge fields, scheduled email broadcasts with stats, SMS reminders with opt-out and quiet hours, attendee testimonial capture and display, referral attribution locked to a creator, a per-creator and per-workshop dashboard.

Later or skip: drag and drop email builder, A/B tests, RSS email, social scheduler for many networks, in-app ad builder for Meta, Google and LinkedIn, Google review management, Reviews AI.

## Sources

- API: GHL MCP `search_operations` and `describe_operation` for domains emails, social-planner, ad-publishing, products (read only, 12 Dec 2026).
- https://help.gohighlevel.com/support/solutions/articles/155000005201-guided-review-setup-wizard-reputation-management-
- https://help.gohighlevel.com/support/solutions/articles/155000001074-maximizing-customer-engagement-with-reviews-ai-a-guide-to-suggestive-and-auto-pilot-modes
- https://help.gohighlevel.com/support/solutions/articles/155000005684-reputation-management-new-widget-types-full-ai-summary-control
- https://help.gohighlevel.com/support/solutions/articles/155000007009-reputation-management-video-testimonials
- https://help.gohighlevel.com/support/solutions/articles/155000009177-reputation-widgets-in-highlevel-location-dashboards
- https://help.gohighlevel.com/support/solutions/articles/155000002549-how-to-add-attribution-and-utm-parameters-as-filters-on-custom-widgets
- https://help.gohighlevel.com/support/solutions/articles/48001219997-understanding-attribution-source
- https://help.gohighlevel.com/support/solutions/articles/155000009036-lead-source-report-see-leads-status-and-value-by-source
- https://help.gohighlevel.com/support/solutions/articles/155000005065-getting-started-launch-an-sms-campaign
- https://help.gohighlevel.com/support/solutions/articles/155000006472-new-drip-mode-architecture-for-bulk-actions
- https://help.gohighlevel.com/support/solutions/articles/155000002100-guide-to-bulk-sms-send-messages-people-actually-want-to-receive
- https://help.gohighlevel.com/support/solutions/articles/155000002433-overview-of-ad-manager
- https://help.gohighlevel.com/support/solutions/articles/155000008348-ad-manager-public-apis-campaign-creation-reporting
- https://help.gohighlevel.com/support/solutions/articles/155000005064-getting-started-setup-facebook-and-instagram-lead-ads
- https://help.gohighlevel.com/support/solutions/articles/48001220950-troubleshooting-facebook-ad-reporting
- https://help.gohighlevel.com/support/solutions/articles/155000003691
- https://help.gohighlevel.com/support/solutions/articles/155000006660-a-b-testing-in-email-campaigns
- https://help.gohighlevel.com/support/solutions/articles/155000002088-resend-to-un-opened-best-practices-and-guide
- https://help.gohighlevel.com/support/solutions/articles/155000006670
- https://help.gohighlevel.com/support/solutions/articles/155000005063-getting-started-setup-social-planner
- https://help.gohighlevel.com/support/solutions/articles/155000000648-how-to-post-recurring-social-posts-through-the-social-planner-
- https://help.gohighlevel.com/support/solutions/articles/155000005514-social-planner-category-queue
- https://help.gohighlevel.com/support/solutions/articles/155000004101-social-planner-track-social-performance-using-advance-analytics
- https://help.gohighlevel.com/support/solutions/articles/155000006433-manage-comments-in-social-planner
- https://help.gohighlevel.com/support/solutions/articles/155000006434
- https://help.gohighlevel.com/support/solutions/articles/155000002705-call-reporting
- https://help.gohighlevel.com/support/solutions/articles/48001183037-user-agent-reporting
- https://help.gohighlevel.com/support/solutions/articles/48001224166-agency-rolled-up-reporting
- https://help.gohighlevel.com/support/solutions/articles/155000008112-google-ads-widgets-for-dashboards-reporting
