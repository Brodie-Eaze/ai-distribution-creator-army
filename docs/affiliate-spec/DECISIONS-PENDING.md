# Decisions pending

Every decision in SPEC.md section 12 was built with the spec's recommendation. Each is "default applied, owner to confirm". The ones that touch creators or money are Settings (key `links_<name>` in `platform_settings`, edited at Admin, Links control, Settings, with history).

| ID | Default applied | Where it lives |
|----|----------------|----------------|
| D1 | Creator Army hosts the sign-up page and registrant emails. GHL stays read-only; a "values to paste" panel shows workshop values | `/admin/workshops/:id/ghl-values` |
| D2 | Hold stays 14 days. Confirm the seat refund window is 14 days or less | `rules.HOLD` (not yet a Setting) |
| D3 | A typed code beats another creator's cookie, flagged for a look | Setting `links_code_wins` = on |
| D4 | Payout schedule and A$50 minimum | Part B and payouts, not changed here |
| D5 | ABN, GST, overseas creators | Part B (agreement and onboarding) |
| D6 | Self-referred sales are held, owner approves or voids at Admin, Commissions | Setting `links_self_referral` = hold (alternative: block) |
| D7 | Views are reported, never paid on a referral link | `backend/lib/views-report.js` |
| D8 | Link host: current domain until a short one is bought | Setting `links_link_host` = empty |
| D9 | ABN check | Part B |
| D10 | Creator emails from Creator Army | Part B |
| D11 | Creators see counts only | Portal and app |
| D12 | No country rules | Not built |
| D13 | Pending commission when a creator ends | Not changed here |
| D14 | Repeat click window 60 minutes per creator, IP and user agent | Setting `links_repeat_window_minutes` = 60 |
| D15 | 20 active links per creator | Setting `links_max_active_links` = 20 |
| D16 | One slug change by the creator, unlimited by the owner, old slugs kept and never reissued | Setting `links_slug_creator_changes` = 1, `links_alias_days` = 365 |
| D17 | Paused links still go to the workshop page, with no credit | Setting `links_paused_behaviour` = workshop_page |
| D18 | Agreement change notice | Part B |
| D19 | Disclosure standard | Part B copy |
| D20 | Zoom meeting or webinar | Existing Zoom integration, unchanged |

Other settings: `links_require_onboarding` = off (switch on together with Part B onboarding), `links_default_template_id` = none.

## Launch blockers

1. W5: confirm against a real Zoom sandbox that a PATCH to a meeting's start time keeps the same join link. The test is written and skipped (`tests/workshop-dates.test.js`). Nothing here calls Zoom live.
2. Turn `links_require_onboarding` on once Part B onboarding is live. Until then every approved creator gets links at once.
3. Owner confirms D2 against the real refund window before launch.

## Deferred, not built

- Promotion codes at Stripe checkout (spec 6.6, 7.5). Typed codes work on the sign-up form only.
- A `/w/register` alias. The existing `POST /api/register` is kept.
- The public .ics file has no join link, so there is no token to leak. A tokenised version is later work.
- The owner dashboard "available on" date for held rows still uses payment time plus hold.
- HTTP-level test of the reschedule admin routes. The logic is tested; the routes are checked by hand only.
- A single `workshop.rescheduled` webhook event.
- Per-link `utm_content` and sub-ID reporting beyond the link list.

## Notes for Part B

- Migration 043 adds `ca_extend_check(tbl, cname, vals[])`. Use it in 044 to widen CHECK lists without copying constraint text.
- The reschedule notices use templates keyed `registrant.time_changed` and `creator.workshop_changed` with a `system_key`. They are created on first use if 044 has not seeded them, so seeding the same keys is safe.
- Part B owns the `creator.commission_reversed` email.
