# Pages and addresses

Every page a person can open, taken from the code. `tests/docs.test.js` fails when a menu changes and this page does not.

## Admin portal

The left menu is in `apps/admin-portal/backend/console-shell.js`. A person sees only the sections their role allows.

| Section | Page | Address |
| --- | --- | --- |
| Home | Home | `/admin` |
| Creators | Creators | `/admin/creators` |
| | One creator | `/admin/creators/<id>` |
| | Applications | `/admin/applications` |
| Workshops | Workshops | `/admin/workshops` |
| | Landing pages | `/admin/workshops/page` |
| Links | Links | `/admin/links` |
| | Links control | `/admin/links/control` |
| | Link settings | `/admin/links/control/settings` |
| | Link templates | `/admin/link-templates` |
| | Custom values | `/admin/custom-values` |
| | Attribution | `/admin/attribution` |
| | Attribution checks | `/admin/attribution/parity` |
| Analytics | Analytics | `/admin/analytics` |
| Content | Content | `/admin/content` |
| | Drafts | `/admin/drafts` |
| | Campaigns | `/admin/campaigns` |
| | Campaign review | `/admin/campaign-review` |
| | Training | `/admin/training` |
| | Announcements | `/admin/announcements` |
| Payouts | Payouts | `/admin/payouts` |
| | Sales | `/admin/sales` |
| | Unattributed sales | `/admin/unattributed` |
| | Review sales | `/admin/commissions` |
| Tasks | Tasks | `/admin/tasks` |
| Settings | Settings | `/admin/settings` |
| | Team | `/admin/team` |
| | Connections | `/admin/connectors/integrations` |
| | Workflows | `/admin/workflows` |
| | Creator agreement | `/admin/agreement` |
| | System emails | `/admin/emails` |
| | Campaign settings | `/admin/campaign-settings` |
| | Social accounts | `/admin/accounts` |
| | Sync issues | `/admin/queues` |
| | My profile | `/admin/profile` |

Some older pages still open with `?view=classic`, because a few controls live only there. They are listed in [debt.md](engineering/debt.md).

## Creator portal

The menu is in `apps/creator-portal/backend/portal-shell.js`.

| Page | Address |
| --- | --- |
| Home | `/hub` |
| For you | `/hub/kit` |
| Your plan | `/hub/plan` |
| Content kit | `/hub/content` |
| Campaigns | `/hub/campaigns` |
| My campaign posts | `/hub/campaign-posts` |
| Training | `/hub/training` |
| Results | `/hub/results` |
| Leaderboard | `/hub/leaderboard` |
| Earnings | `/hub/payouts` |
| Settings | `/hub/settings` |
| Setup | `/hub/start` |
| Workshops | `/hub/workshops` |
| Your link | `/hub/links` |
| Rules check | `/hub/rules` |
| Weekly drop | `/hub/drop` |
| Hooks | `/hub/hooks` |
| Know the offer | `/hub/offer` |

The team chooses the link a creator gets. Creators copy it and do not make new ones.

## iPhone app

Five tabs: Home, Content, Upload, Earnings and Me. Each file in `apps/mobile/src/app` is one screen.

| Screen | File |
| --- | --- |
| Home | `(tabs)/home/index.tsx` |
| Content | `(tabs)/post/index.tsx` |
| Upload | `(tabs)/upload/index.tsx` |
| Earnings | `(tabs)/earnings/index.tsx` |
| Me | `(tabs)/me/index.tsx` |
| Sign in, and its email link | `sign-in.tsx`, `m/auth.tsx` |
| Setup | `onboarding/agreement.tsx`, `onboarding/rules.tsx`, `onboarding/notifications.tsx` |
| For you | `for-you.tsx` |
| Content kit and one piece | `kit/index.tsx`, `kit/[id].tsx` |
| Script | `script/[id].tsx` |
| Your plan and one post in it | `plan/index.tsx`, `plan/[id].tsx` |
| Send content for approval | `send.tsx` |
| One sent post | `posts/[kind]/[id].tsx` |
| Your link | `links.tsx` |
| Next workshop | `workshop.tsx` |
| Know the offer, disclosure | `offer.tsx`, `disclosure.tsx` |
| Training and one lesson | `training.tsx`, `lessons/[id].tsx` |
| Results, leaderboard | `results.tsx`, `leaderboard.tsx` |
| Balance and one entry | `balance.tsx`, `earnings-entry.tsx` |
| Ask to be paid, one payout | `payout-request.tsx`, `payouts/[id].tsx` |
| A sale to celebrate | `celebrate.tsx` |
| Notifications | `notifications.tsx` |
| Profile, settings | `profile.tsx`, `settings.tsx` |
| Payout details, social accounts | `me/payout.tsx`, `me/accounts.tsx` |
| Notification choices, delete account | `me/notifications.tsx`, `me/delete.tsx` |

## Public

| Page | Address |
| --- | --- |
| Landing page and application form | `/` |
| Creator link, which opens the workshop page the team chose | `/c/<link name>` |
| Workshop page | `/w` |
| A creator's own workshop page | `/j/` |
| App web build | `/app/` |
| Health check | `/healthz` |
