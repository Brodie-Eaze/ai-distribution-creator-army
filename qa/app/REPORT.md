# App QA, 13 Dec 2026

Run on the iPhone 17 Pro simulator against the real platform running locally with demo data. I signed in as the demo creator Maya and went through the app from start to finish. A test visitor registered through her link and a signed test Stripe sale was sent in.

## Journeys tested

| # | Journey | Result | Screenshot |
|---|---|---|---|
| 1 | Sign in with an email link | Works. Lands on onboarding step 1 | 01 |
| 2 | Agreement: Accept stays off until all six boxes are ticked | Works | 02, 03 |
| 3 | Rules check, failing | Works. 3 of 11, with the reason for each answer and Try again | 04, 05 |
| 4 | Rules check, passing | Works. 11 of 11, links unlocked | 06 |
| 5 | Turn on notifications | Fails safely on the simulator with a clear message (needs the Expo push setup) | 07, 08 |
| 6 | Make a tracking link (Instagram, labelled) | Works. "Link made" | 09 |
| 7 | Creatives feed, new marked first, 10 real creatives | Works | 11 |
| 8 | Share a creative to the share sheet | Works | 12 |
| 9 | Copy a caption with the creator's link | Fixed, see below | 13 |
| 10 | Results: sign-ups, clicks, sales, links | Works with live numbers | 14 |
| 11 | Visitor registers through the Instagram link and it shows in the app | Works. 2 to 3 sign-ups, link shows 1 click and 1 sign-up, push queued | 15 |
| 12 | Stripe sale credited to the creator | Works. "Commission earned +$344.59", with no rate, gross or fees shown | 16 |
| 13 | Commission screen and detail | Fixed, see below | 17, 18, 19 |
| 14 | Payout details with an email code | Fails safely locally because no email is set up. The server will not change payout details without the code | 20 |
| 15 | Me, notification switches (saved on the server, checked in the database) | Works. Trimmed, see below | 21, 22, 23 |
| 16 | Workshop screen and share link | Works | 24 |
| 17 | Inbox: sale, sign-ups, new sign-in alert, new creatives | Works. Restyled, see below | 25 |
| 18 | Posting rules | Works | 26 |

## Fixed in this pass

1. **Copied captions had no #ad.** The caption a creator pastes contained their tracking link but no disclosure. It now starts with "#ad" unless the text already discloses. A test covers this.
2. **Onboarding dead-ended on Links** with no way forward. After notifications it now lands on the Creatives feed. Step labels say "of 3" because there are three steps.
3. **Onboarding and screen titles were heavy bold.** They are now light.
4. **Notifications step listed icons and left out sales.** It now lists sign-ups, sales and new creatives, with no icons.
5. **Commission opened on an empty "Ready" tab** while the new commission sat under Pending. It now opens on whichever tab has money in it.
6. **Mixed date formats** ("13 Dec" next to "27/12/2026"). Both now read like "27 Dec".
7. **Icons on Me, the workshop button, sign-in and commission detail.** Removed.
8. **Inbox used icon circles.** Each row now has a small glowing dot when unread.
9. **Notification switches for features no longer in the app** (post decisions, campaign applications, new campaigns). Hidden.
10. **Inbox line "Open the app for details."** New items now say "New creative ready to post." or "From the team."

## Production settings missing (yours to add in Railway)

The live service has none of these, so these parts cannot work in production yet:

- **MOBILE_AUTH_EMAIL_HOOK.** Without it no sign-in email or confirmation code is sent, so creators cannot sign in to the app, and nobody can save payout details.
- **STRIPE_WEBHOOK_SECRET, STRIPE_SECRET_KEY, STRIPE_SEAT_PRODUCT_IDS.** Without them no sale is recorded and no commission is created.
- **NEXT_WORKSHOP.** Without it the app has no workshop date to show.
- **EXPO_ACCESS_TOKEN and the APNs key in EAS.** Without them push notifications cannot be delivered.

## Not tested

- Real push delivery to a phone (needs your Apple account and EAS).
- Video playback with sound on a creative. The demo creatives are text cards.
- Saving bank details. I do not type bank numbers, even fake ones.
- Delete account and sign out. Left alone so the demo account stays usable.
