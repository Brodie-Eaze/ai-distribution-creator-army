# Creator app journey map

The screenshots named below show earlier versions of the product and are no longer kept here. They are in Git at commit bff4685.

How this was tested: iPhone 17 Pro simulator (iOS 26.5), dev client against `mock/server.js` (port 4093). Screens were reached with real deep links (`xcrun simctl openurl`), magic link sign in, app relaunches, a killed mock (offline), a restarted mock (expired session), and `simctl ui content_size` (Dynamic Type). **Taps, swipes and typing were not driven**: the simulator control tool was not available in this session and no UI automation (idb, Maestro) is installed. Every tap-only step below is marked "code read only". Screenshots are in `docs/journeys/`.

Status key: Pass, Fixed (changed in this pass), Gap (not done or not verifiable here).

## 1. Sign in
- Entry: cold start signed out, or any 401. Screens: `sign-in.tsx`, `m/auth.tsx`.
- Steps: Apple, Google, or email sheet (link or six digit code). Magic link opens `creatorarmy://m/auth?t=...` or the universal link, swaps for a session, then lands on onboarding or Home.
- API: `POST /auth/magic-link`, `/auth/exchange`, `/auth/apple`, `/auth/google`, `GET /me`.
- Status: Magic link deep link Pass (driven). Brand glow, spacing and hierarchy Fixed (`01-sign-in-before.png`, `01-sign-in-after.png`). Email sheet, code entry, Apple, Google: code read only. Password sign in does not exist in the app (not in API.md): Gap by design.

## 2. Onboarding (agreement, rules, notifications)
- Entry: new creator after sign in (`landAfterSignIn`), or Home "Next step".
- Steps: 1 agreement, 2 rules check, 3 notifications, then Links. 5 segment progress bar, big headline, summary of the agreement with "Read the full agreement", swipeable posting rule cards, one consent row, pink glow button pinned to the bottom, haptics.
- API: `GET/POST /onboarding/agreement`, `/onboarding/rules`, `POST /devices`.
- Status: Fixed. `61-agreement-after.png`, `63-agreement-dynamic-type.png`. Rules quiz and notification step restyled to the same shell (code read only for taps). Decision needed: one consent row now ticks all six server checklist keys, including "I have checked that my link works". Confirm that is acceptable.

## 3. Home
- Header (greeting, streak line, bell, avatar to Me), one hero card (today's pick, "Copy caption and link" flips to Copied, "Mark as posted" gives +1 day), one "This week" line, next workshop row ("Thu 7:30 pm · in 3 days" with Share), kit rail.
- API: `/home`, `/me`, `/notifications`, `/content/kit`, `/results`, `POST /content/kit/:id/posted`.
- Status: Fixed. `02-home.png` (before), `60-home-after.png`, `64-home-dynamic-type.png`. Taps on Copy and Mark as posted: code read only. Copy my link moved off Home (it lives on Workshop, Links and Celebrate).

## 4. Post tab, banner, filters, grid
- Status: Pass for layout (`03-post.png`, `23-new-post.png`). Floating tab bar no longer covers the last row (Screen `tab` prop). Filter taps: code read only.

## 5. Kit item
- Copy caption, Share, video play, "Open the image to save it".
- Status: Fixed: the tracking link was breaking mid word. It now shows host and path only on one line (`shortLink`), the full URL is still what is copied and shared. `04-kit-21.png`. Large titles capped at 1.35x Dynamic Type.

## 6. Workshop
- Countdown, copy link, share. Status: Pass (`05-workshop.png`), link line uses `shortLink`.

## 7. Results and Leaderboard
- 7/30 days, chart, by-link rows. Status: Pass (`06-results.png`). Chart crosshair drag and range taps: code read only. Leaderboard screen not screenshotted: Gap.

## 8. Earnings, hold timeline, Request payout
- Status: Pass (`07-earnings.png`). Fixed: the Request payout sheet could open over onboarding or with $0 ready (deep link or push to `earnings/request`). It now sends the creator to Home (onboarding) or Earnings (nothing ready) instead (`62-payout-request-guard.png`). With funds but no payout details the sheet shows "Add payout details" and "Not added yet". Sheet also gets a full height detent for large text (`33-dt-request.png`). Request tap and after-request state: code read only.

## 9. Payout details
- Step up code sheet, write only. Status: Pass for the screen (`09-payout-details.png`). Typing and saving: code read only.

## 10. Celebrate
- Push or next open after a sale, then View earnings, Share the news, Done. Status: Pass for the screen (`13-celebrate.png`); "Through" link now short. Real push needs a device.

## 11. Notifications inbox and prefs
- Status: Pass (`10-notifications.png`, `12-prefs.png`). Swipe to mark read: code read only. Mock inbox still contains a "New paid campaign" item (mock data).

## 12. Training and lessons
- Status: Pass (`14-training.png`, `15-lesson.png`). Mock lesson copy no longer says "mock".

## 13. Me tab: accounts, settings, delete, sign out
- Status: Pass for Me (`11-me.png`). Fixed: an en dash used as the loading placeholder in the stats is now a hyphen. Accounts, delete and sign out: code read only.

## 14. Deep links
- `creatorarmy://kit/21`, `earnings`, `earnings/results`, `earnings/request`, `me/payout`, `me/notifications`, `notifications`, `workshop`, `content/learn/1`, `celebrate`, `m/auth?t=`: Pass. Note `creatorarmy://m/kit/21` (with `m/`) does not route; the server's links do not use that form. Universal links (`https://host/m/...`) need the real domain and a device: Gap.

## 15. Offline, errors, empty, expired session
- Offline with cache shows saved data, red "Offline. Showing saved information." and Try again, Request payout disabled (`40-offline-earnings.png`). Cold start offline shows the error and Try again (`41-offline-cold-start.png`). Expired session returns to sign in with "Please sign in again." (`42-expired-session.png`). Brand new creator Earnings, Post and Home Pass (`22` to `24`). All Pass.

## 16. Pull to refresh, reduce motion, device sizes
- Pull to refresh: wired on Home, Post, Earnings, Me (code read only). Reduce motion: sign in glow and Press respect it (code read only). Dynamic Type AX2: Home and Kit checked, titles now capped, onboarding body capped.
- iPhone SE and Pro Max: Gap. A freshly installed second simulator stops on the dev client first run prompts that need taps.

## Demo backend
- `https://creator-army-demo-production.up.railway.app/api/m/v1` answers (401 without a session, agreement text served). Not driven: logging in needs typing.
