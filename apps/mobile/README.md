# AI Distribution creator app

The iOS app for Creator Army members. The four native tabs connect to the mobile API in `API.md`. Expo SDK 58, TypeScript, Expo Router.

## Run it today

```
npm install
npm run mock          # mock API on :4010
npx expo start        # then press i, or scan with a development build
```

In development the app calls the mock on the machine running Metro, so a phone on the same Wi-Fi works too. Set `EXPO_PUBLIC_API_BASE_URL` to point anywhere else.

Mock sign-in: any email, code `246810`. Use `new@example.com` to walk the onboarding path as a brand new creator. The step-up code for payout details, delete account and sign out everywhere is `135790`. Every person, handle and amount in the mock is fake test data.

The mock approves submitted posts after 10 seconds and marks payouts paid after 15, and each writes an inbox item. Start it with `MOCK_PUSH=1 npm run mock` to also send real pushes to a registered device through the Expo push service.

Push needs a development build (`npx eas-cli build --profile development`), not Expo Go.

## Checks

```
npx tsc --noEmit
npm test                       # API client, auth storage, notification routing
npm run mock:check             # end to end run of every mock endpoint
npx expo export --platform ios
```

## Layout

- `src/app` routes. Four native tabs (Home, Post, Earnings, Me), with native stacks and sheets for detail and onboarding.
- `src/lib` API client, SecureStore token, deep link allow list, push registration, session.
- `src/ui` the small component set: system type, SF Symbols, grouped rows, buttons, sheets, native segments, fields and loading states.
- `src/components` pieces shared across screens: creator links, kit actions, posting reminders, Google sign-in and the step-up code sheet.
- `mock/server.js` the mock API, plain Node with no dependencies.

## Rules the code follows

- The session token uses SecureStore with `WHEN_UNLOCKED_THIS_DEVICE_ONLY`. Local posting reminders and the last celebrated sale are scoped to the creator. The email is held in memory during sign-in only. Payout details are write only.
- Every amount, status and error is the server's text. The app does not compute earnings.
- The push prompt appears at onboarding step 3 or from Me, never on launch.
- Every deep link (push, inbox, universal link) goes through `routeFromUrl`, which only opens known screens.
- No icons, no green, no stat tiles, no em or en dashes in UI text.

## Before the App Store

These are placeholders in `app.json` and `eas.json` and need Brodie:

1. Confirm the bundle id `com.aidistribution.creators`. DESIGN.md used `com.aidistribution.creatorarmy`.
2. Replace `creators.example.com` with the real `PUBLIC_URL` host (API base, associated domains, privacy and terms URLs) and set `supportEmail`.
3. Run `npx eas-cli init` so `extra.eas.projectId` exists. Expo push tokens need it.
4. Set `ascAppId` in `eas.json` and the App Store id in `src/app/_layout.tsx` (update prompt).
5. Upload the APNs key and App Store Connect key to EAS. They never go in the repo.
6. Build the server side from DESIGN.md 5.2: the `/api/m/v1` router, `apple-app-site-association`, the magic link relay and the review demo account.

## Not built yet

- Share extension (DESIGN 1.7). Needs a native target through a config plugin. Until then the Submit screen takes a pasted or typed URL.
- Face ID to open (optional in DESIGN).
- Encrypted on-disk response cache and offline submit drafts. The cache is in memory only.
- The commission chart is daily bars, not a running total line.
