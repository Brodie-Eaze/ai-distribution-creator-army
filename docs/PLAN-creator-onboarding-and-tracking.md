# Creator Army: onboarding and tracking plan

Scope: from the moment a creator finds us to the moment a sign-up through their link is recorded against them. GHL invite emails and seat sales come after this and are only touched where they connect.

Each stage says what the creator sees, what we see, what the system does, what is built today, what has to be built, and the test that proves it works. Questions marked **Decide** need your answer before that stage is built.

---

## The journey in one line each

1. A creator lands on the recruitment page.
2. They apply: details, socials, portfolio.
3. The application lands in the console for review.
4. We interview them if we want to.
5. We approve or decline.
6. On approval they get one email: portal invite plus app download.
7. They onboard in the portal and the app: agreement, rules, password, profile, socials.
8. Their account comes with their own workshop page and tracking link, ready to post.
9. Someone signs up through that link and it is recorded against the creator, then passed to GHL.
10. Their social accounts report views and posts back to us.

---

## Stage 1. Recruitment landing page

Creator sees: the AI Distribution creator page with an Apply button.

Built today: the public site and its application form, which posts to `/api/apply`.

To build: nothing new. Confirm on live that the page loads and the form submits.

Test: submit one application on live with a test name. It appears in the console under Applications, waiting.

---

## Stage 2. The application

Creator sees: one form, mobile first, about 3 minutes to fill.

**Fields today** (`backend/lib/input.js`, `cleanApplication`): first name, last name, email, phone, consent, and up to 8 social profiles (platform, link, audience size), plus any custom questions you add in the console.

**To add: portfolio.**
- Up to 12 items per creator.
- Each item is an image or a video they upload, or a link to a post. **Decide:** all three, or only some.
- Limits: images JPG, PNG or WebP. Videos MP4 or MOV. Same 100 MB per file limit as the Content kit, which already stores media (`uploads.saveMedia`).
- Uploads are stored privately. Only signed-in admins can see them. They are not public links.
- The form saves as they go, so a dropped connection does not lose their uploads.

Data captured: contact details (encrypted, as today), socials, portfolio files, answers, consent with time stamp.

Test: apply with 2 images, 1 video and 1 link. All four show in the console as thumbnails.

---

## Stage 3. Review in the console

We see: Applications, with tabs for waiting, decided and questions (built today).

**To build: the application page shows the whole creator on one screen.**
- Name, contact, where they heard about us.
- Each social account with its audience size and a link out.
- Portfolio as a thumbnail grid. Images open full size. Videos play in place.
- Their answers to your questions.
- Status history: applied, interview booked, interviewed, approved or declined, with who did it and when (the console already keeps an audit log).

Test: open the test application and see everything above without leaving the page.

---

## Stage 4. Interview (optional per creator)

Decide: booking link plus notes, notes only, or no interview step.

**If booking link plus notes:**
- On the application, a Send interview link button sends the creator your booking calendar link. **Decide:** which calendar (a GHL calendar or another).
- The status moves to Interview booked when you mark it, or automatically if the calendar can tell us. Automatic needs the calendar to send us a webhook, which means a GHL change, so the default is marking it by hand.
- A notes box for the interview. Private to admins.
- Then Approve or Decline.

Test: send the link to the test creator, mark it booked, add a note, approve.

---

## Stage 5. Approve or decline

Built today: Approve creates the creator account, their unique code (for example `brodietest-ns9`) and their private onboarding and dashboard links.

Decline: status changes to declined, with an optional reason. **Decide:** send a decline email or not.

Test: approving the test creator creates their account and code, visible on the Creators page.

---

## Stage 6. The welcome email

**Creator gets one email with:**
- Their portal invite (a one-time onboarding link).
- The app download link. **Decide:** App Store or TestFlight. The app is not listed yet, so the link cannot work until one of those exists.
- What happens next, in two or three short lines.

Built today: approving sends GHL the creator's email, first name, tracking link, dashboard link and onboarding link. GHL is meant to send the email. I have not confirmed that GHL workflow exists, and the app link is not included.

Decide: who sends it.
- **GHL:** keeps every email in one place. You or the team build one GHL workflow that sends the email when Creator Army posts the approval. I will not touch GHL.
- **Creator Army:** the portal sends it itself. Needs an email service account and a sending domain set up first.

Test: approving the test creator puts the welcome email in their inbox within a minute, and both links work.

---

## Stage 7. Onboarding in the portal and the app

Built today: sign agreement, confirm the rules, set a password, turn on notifications.

**To add:**
- **Profile:** photo, display name, niche, short bio. Used inside the app and on the leaderboard. Never shown publicly without their OK.
- **Connect socials** (Stage 10).
- A progress bar showing what is left. They cannot share links until the agreement and rules are done (built today).

The same steps run in the app and the portal. Finishing a step in one shows as done in the other.

Test: the test creator finishes onboarding on the phone. The console shows them as fully onboarded.

---

## Stage 8. Their workshop page and tracking link

This is the part that is broken today, and it matters most.

Today: the creator link `/c/<code>?utm_source=instagram` counts the click and sends the visitor to your GHL page with the creator code and a click id on the end. The GHL page is a preview link. Sign-ups happen in GHL and only count if GHL sends each one back to us. Live has never received one.

Decide: where the sign-up page lives.

**Option A, recommended: Creator Army hosts the page.**
- The same workshop page content, served by Creator Army.
- Dates, times and the Zoom details come from values you edit in the console (Workshops). Change them once and every creator's page updates at the same moment. The custom values system for this is already built (`{{custom_values.workshop_date}}`).
- Each creator's link carries their code and the platform it was posted on.
- When someone signs up, Creator Army records it and credits the creator at once. Then it passes the contact to GHL so your invite emails send as they do now.
- GHL needs one change: a workflow that starts from an inbound webhook and adds the contact to your workshop campaign. You or the team set that up, and I will write the exact steps.

**Option B: keep the GHL page.**
- Publish the real page and stop using the preview link.
- Add a webhook step to the GHL registration workflow that posts each sign-up back to Creator Army, with the click id. The endpoint is built (`/hooks/ghl/registered`).
- If that step fails or is removed, creators silently stop getting credit.

**Tracking link anatomy (both options):**
- `https://creator-army-production.up.railway.app/c/<creator code>?utm_source=<platform>`
- On click we record: creator, platform, time, and a 43 character click id stored in a cookie.
- The sign-up is matched to the creator by that click id. If it is missing, by email against earlier clicks.
- **Decide:** which UTM fields you want beyond source (for example campaign, or the content item they posted).

Test: from a phone, open the test creator's link, sign up with a test email, and within 10 seconds see it on the console Home with the creator credited. Then confirm the contact reached GHL.

---

## Stage 9. Attendance and sales (connection points only)

- **Attended:** GHL or Zoom tells us who turned up. The endpoint is built (`/hooks/ghl/attended`, protected by a shared secret). It needs a GHL workflow step to call it.
- **Sales:** Stripe tells us about each seat purchase. The live server has no Stripe keys, so no sale can be recorded today. It needs a restricted Stripe key and a webhook, which you enter in Railway yourself.
- **Credit rule (built):** the creator who last brought that person in within 90 days earns commission on the seat, 5% net of Stripe fees, held for 14 days. Creators only ever see "commission" and the dollar amount.

---

## Stage 10. Social accounts and analytics

| Platform | How it connects | What we get | Status |
|---|---|---|---|
| Instagram | Creator signs in with Instagram | Posts, views, reach, followers | Built. Needs a Meta developer app and its review |
| TikTok | Creator signs in with TikTok | Videos, views, likes, followers | Built. Needs a TikTok developer app and its review |
| YouTube | Creator gives their channel | Public views and videos | Needs a YouTube API key |
| Facebook, X | Creator gives their handle | Public posts and counts | Needs an Apify account |

Decide: which platforms matter at launch. Instagram and TikTok are the slowest because of app review, so those applications should start first.

Test: the test creator connects Instagram. Their last 10 posts and their views show in the console within a day.

---

## What you need to do (I cannot do these)

1. Decide each **Decide** above.
2. GHL (no changes from me): the welcome email workflow, plus either the inbound webhook (Option A) or the registration webhook and published page (Option B), plus the attended webhook.
3. Stripe: a restricted key and a webhook, entered in Railway.
4. Meta and TikTok developer apps. I will write the steps and the privacy page they ask for.
5. App Store or TestFlight for the download link.

## Build order once decided

1. Workshop page and tracking (Stage 8), because nothing is measurable without it.
2. Application with portfolio, and the full review page (Stages 2 and 3).
3. Interview step and decline (Stages 4 and 5).
4. Welcome email with both links (Stage 6).
5. Profile and Connect steps in onboarding (Stage 7 and 10).

Each one ships to live and is proven with its test before the next starts.

---

## Still to decide

Money
- Tax and payout details at onboarding: ABN or W-9, GST status, and bank details the creator enters themselves.
- How payouts happen: how often, whether creators invoice, who approves each payout.
- What the agreement says: commission, the 90 day window, refunds clawing commission back, termination.
- The pay model: partner sales only, or also per post or per view.

Attribution
- A person already in GHL before they clicked a creator link: who gets credit.
- Two creators, one person: the built rule is last click within 90 days. Confirm.
- Self referral and fake clicks: creators buying their own seat, bot clicks.
- One person applying twice or running two creator accounts.

Workshops
- More than one workshop: time zones (AU and US), replays, several types.
- No shows: move them to the next workshop, and whether the creator keeps the credit.

Running it
- Team roles: who can approve creators, see sign-up details, edit workshop dates.
- What creators see about their sign-ups: counts only, or first names too.
- A push to the creator when someone signs up or buys through their link.
- Pausing or removing a creator: their link, pending commission and app access.
- Bot protection on the application form.
- A test copy of the platform so each section is proven without touching live data or GHL.
