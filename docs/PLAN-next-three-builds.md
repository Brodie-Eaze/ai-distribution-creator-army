# Creator Army: the next three builds

Written 16 Dec 2026 against `main` at `01cd3718`. Nothing here is built yet.

Creator Army already covers applying, portfolios, interviews, approval, setup, the agreement flow, tax details, the content kit, tracked links, workshops, campaigns, view counts, commission, holds, payouts, workflows and the app. The gaps are small. These three builds help the team choose creators, notice when one goes quiet, and see which campaigns bring sign-ups.

## Order

| Build | What it answers | Waiting on |
|---|---|---|
| 1. Quiet creators | Who has stopped, and who never started? | Nothing |
| 2. Compare applicants | Who should we approve first? | Nothing |
| 3. Campaign results | Which campaign brought sign-ups and partners? | Campaign terms, before creators can use it |

## Build 1. Quiet creators

### Today

`hub.attention` already finds creators with no clicks yet, or none in 7 days. The task list then drops them, because `console-data.js` only keeps a missing agreement or a missing password.

### Build

- One task for creators with no clicks yet, and one for creators with no clicks in 7 days. Each names the count, so a long list of quiet creators still makes two tasks.
- The task opens the Creators page filtered to those people.
- Leave out anyone who already has a setup task, and anyone paused.
- Show the last post date beside the last click. The query already reads it.

### Leave alone

Nothing is sent to a creator automatically. The current Send reminder button sends a setup invite or a sign-in link, which is the wrong message for someone who has simply stopped posting.

### Files

`backend/lib/console-data.js`, `backend/lib/hub.js`, `backend/lib/console-pages.js`, `apps/admin-portal/backend/console-views.js`

### Done when

- A creator with no clicks for 8 days shows in the task, and one with a click yesterday does not.
- Paused creators and creators still in setup are not counted.
- The number on Home, the Tasks badge and the filtered page all match.

## Build 2. Compare applicants

### Today

The Applications list shows name, niche, socials, stage and age, with search and a status filter. The form also asks for audience size per platform, how often they post and whether they go on camera. Those only show after opening each person.

### Build

- Add audience size, posting frequency and on camera to each row.
- Filter by platform and on camera.
- Sort by newest or by largest audience. The form uses fixed size bands, so the order is reliable for new applications. Anything outside the bands sorts last.
- Previous and next links on an application, so the team can work through the list.

### Leave alone

No score and no automatic decline. A person decides. Audience size is what the applicant told us, so label it that way.

### Files

`apps/admin-portal/backend/console-applications.js`, `shared/frontend/console.js`, `backend/lib/console-routes.js`

### Done when

- Filters and sort work together with search and the status filter.
- An application with missing answers still shows, with a blank and not a guess.
- The list works at phone width.

## Build 3. Campaign results

### Today

A campaign reports spend, counted views and reviews. It does not report sign-ups or partners. Content kit pieces already do, because each piece's link carries its own tag (`k` plus the piece id). Campaigns have no tag.

### Build

- Give each campaign its own tagged link, made the same way, and show it to creators on the campaign page in the web portal. The app has no campaign page today, so adding one is separate work.
- Add clicks, sign-ups and partners beside spend and views on the owner's campaign page.
- Extend the functions that count kit pieces. Do not write a second way of counting.
- Follow the same switch the kit uses between the old and new credit engines, so both give the right numbers.

### Limits to show honestly

- A sign-up only counts here if the person used the campaign link. Someone who uses the creator's normal link still earns that creator credit, but not the campaign.
- Results are per campaign and creator, not per post. Most posts cannot carry their own clickable link.
- Campaigns that ran before this build show "No data", not zero.

### Leave alone

Who gets credit and how much they earn does not change. This is reporting only.

### Files

`backend/engine/attribution/read.js`, `backend/lib/content.js`, `backend/lib/content-views.js`

### Done when

- A test visitor clicks a campaign link and signs up, and the campaign shows one click and one sign-up.
- The same visitor through the normal link adds nothing to the campaign.
- Commission for the same sale is identical before and after the build.
- Creators see no rate, gross, fee or net figure.

## Decisions only Brodie can make

1. Campaign terms. `content/content-terms.md` is a placeholder marked for lawyer review. Creators cannot join any campaign until final terms are approved in the console. Build 3 can be built and tested first, but has no real use until then.
2. Who gets a sale two creators both reached. This is C1 in `docs/attribution/OWNER-DECISIONS.md`. It is needed before the new credit engine controls money. None of these builds wait on it.
3. How partners pay. This is P1 in the same file. A payment link made for each person would match a sale to its creator even when they pay with a different email.

## Later, once there is real data

- Creator levels with rewards. Milestones exist. Levels need rewards that Brodie sets.
- A weekly posting goal. Posts are logged by the creators themselves, so see how well that works first.
- A campaign cost estimate. This needs our own results from finished campaigns, not borrowed averages.

## Not building

- A creator wallet or automatic payouts. Creator Army never moves money. Brodie pays by hand.
- A public marketplace, agency accounts or talent manager logins. There is one brand and it invites its own creators.
- Paid membership for creators. Charging people who earn commission from us adds legal and trust risk.
- Built-in chat. The creator community is on Discord.
- Ad boosting. Organic results need proving first.
- An AI fit score. Sorting and filters are enough at this size, and a score is hard to explain to someone it turns down.

## How each one ships

Start each build from the latest `main` on its own branch. Claude builds it directly, with no Codex. Run the full tests, check it in a browser at desktop and phone width, then send Brodie screenshots. Deploy only when he says so.
