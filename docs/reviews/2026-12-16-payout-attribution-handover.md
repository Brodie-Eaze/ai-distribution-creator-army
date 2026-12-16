# Handover, 16 December 2026: attribution and payouts

## Release, evening of 16 December

The owner chose to release now and not wait for the usage reset. This slice was merged with the live version `91317ed9`. Everything below this section was written before that merge and describes the slice on its own.

What the merge settled:

- GoHighLevel stays removed. The slice's changes to its hooks and sync went with it.
- The workshop page names nobody and prefills no code. A visit still carries its click to the form.
- With no provider connected, messages wait. Account emails to creators and applicants wait as long as it takes. Every other message is closed after 3 days. The two versions disagreed here, and merged as they were, an approval email would have been thrown away after 3 days.
- A page view without a cookie counts for the creator's link, but is never filed as the person who clicked.

Open item 1 below is closed. Six sale-order tests failed at random because the test read one of a buyer's two sign-ups without saying which, and Postgres returned either one once it had refreshed its table statistics. Refreshing them on purpose made the old test fail 25 of 152 and the fixed one pass all 152. The product was right.

`boot-race.test.js` failed at random on GitHub. The server stopped listening for database errors before it closed its own connections, so a database that dropped during a shutdown ended the process. It now listens until they are closed, and a test covers it.

Checks on the merged version: 1,116 server tests, 1,114 passed, 0 failed, 2 skipped. 137 app tests passed.

Upgrade rehearsal on the sample data, Postgres 16: the live version served made-up visitors while the new one migrated, then both ran together, then the new one alone. 2,584 visitors and 861 sales, no errors. No earlier row went missing and no amount changed. `tracking-reconcile.js` found 0 mismatches and `db-check.js` 0 failures. The old version then ran on the upgraded database without errors, so a rollback works. This covers migrations 074 to 077 running after 086. No payout was recorded while the two versions overlapped.

**Every sale now waits for the owner.** With the default setting (`hold`), each sale goes to Payouts, Review sales, and is not payable until approved. Unpaid sales from before the upgrade are held too. The setting is under Links, Links control, Settings: "A sale whose click cannot be proven to come first". Changing it does not release sales already held.

At the time of writing nothing was committed, pushed or deployed. All work was in the working tree of `~/cah-colour`, branch `wire-engines`, on top of `01cd3718`. Tests used made-up data on a local Postgres 16. No provider was called.

## Where it stands

The final source is `307117b5b996`. Its full suite: 970 tests, 968 passed, 0 failed, 2 skipped, exit 0. The hash was the same before and after. This hash covers all of `apps/admin-portal` and `apps/creator-portal`. The one before it, `36c7a92e9239`, was worked out over fewer folders, so the two cannot be compared. By the new method that source is `7437aaa92a2f`.

Earlier results belong to earlier sources and are kept apart:

| Source | What ran on it | Result |
| --- | --- | --- |
| `d2f18a6a51b7` | Full suite (947), the focused suites each in its own database, three mixed-version runs, boot mutations | All green, all 5 boot mutations caught |
| `90266d0b43c8` | Full suite (948), after the database check was extended | 946 passed, 2 skipped, exit 0 |
| `4a0fe8f8812b` | Full suite (952), 16 money mutations after 4 green baselines | 950 passed, 2 skipped, all 16 caught |
| `36c7a92e9239` | Full suite (967), after the clock fix in sign-ups | 965 passed, 2 skipped, exit 0 |
| `307117b5b996` | Full suite (970), after the fixes the scale run led to | 968 passed, 2 skipped, exit 0 |

The mutations and the mixed-version runs were not repeated on the final source. The four payout mutations ran on their own: three on `d2f18a6a51b7`, and the settled lines one on `4a0fe8f8812b` after a test was added for it.

The two skips:

- The Zoom personal join link after a change needs the real Zoom sandbox. This blocks launch.
- The Postgres startup failure test skips whenever a test database is supplied. It passed earlier when run alone with its own cluster.

## Open

1. **Six sale-order tests failed once,** in the first baseline on `d2f18a6a51b7`. The same source passed 151 of 151 before that and eight more times after. The cause is not proven. A database clock stepping back 60 ms gives the same wrong value, but the Mac's log showed no clock change. Sale-order mutations from that run are not counted.
2. **The `payment row lock` mutation** was stopped partway. It waits on a lock until its time limit. It is not certified.
3. **The mixed-version harness** makes its own databases (`mix_51633`, `mix_51688`, `mix_51760`). The `cert0107_mixed_*` names printed around them are empty. Runs A and B had the committed server `01cd3718` running. Run C had this release running.

## Found and fixed in the last stretch

1. **A dropped database connection stopped the whole server.** This is in the live code today. The server now stays up, the cut work rolls back, and a retry does it.
2. **A running server could deadlock with a migration that builds an index.** The boot steps now check their marker before asking for the lock, and never wait inside a transaction. Without a clear yes about the lock, the work does not start.
3. **A damaged paid commission could be paid twice.** If a paid line lost its status and its link to the payout (a bad restore, a hand edit), a second payout was recorded: 9,770 cents for a 4,885 cent commission. No app code does this. Payouts to that creator are now refused until the line is put right. The steps are in the [wrong payout runbook](../engineering/runbooks/wrong-payout.md).
4. **A dispute won after the creator had repaid the debt** left them short. The money now comes back in the next payout.
5. **A sign-up could lose its creator with nobody told.** If the database clock stepped back between the click and the sign-up, the click looked like it was in the future and was ignored. The sign-up now credits nobody, goes to the owner for review with that creator suggested, and the audit log says why. There is no allowance for small clock differences. A click stamped a day ahead is treated the same way. Expired clicks still credit nobody.
6. **The live database check did not compare payouts with the audit log.** `scripts/db-check.js` now does, and lists paid lines that have no payout on record.

The app records payouts. It never sends money, so "paid twice" means a second payout offered and recorded, which the owner would then have to transfer.

## Scale measurement, morning of 16 December

It ran on this Mac against local Postgres 16, one worker, with made-up data for 2,000 creators. It ran on a copy without the last comment in `payments.js`. It measures the database work. It is not a load test and does not show how many people can use the site at once.

| | 2,000 sales, 30,000 clicks | 20,000 sales, 300,000 clicks |
| --- | --- | --- |
| One recheck pass, 500 buyers | 730 ms | 790 ms (slowest 1,049) |
| Every sale read once | 2.2 s in 4 passes | 31.9 s in 40 passes |
| A pass with nothing to do | under 1 ms | 2 ms |
| A pass after about 100 new clicks | 148 ms | 249 ms |
| One payout of 900 lines | 128 ms | 146 ms |
| Unattributed sales, first page | 49 ms | 52 ms |
| Review sales list | 2 ms | 7 ms |
| `tracking-reconcile.js`, everything | 33 s | 38 s |

A pass runs each minute, so 20,000 old sales would take about 40 minutes to read after an upgrade. A payout reads its own creator's sales first and does not wait for that.

It found two faults, both with the same cause. The audit log refused any entry over 500 characters.

1. **A creator with many sales could not be paid.** The line list added last night passed 500 characters at somewhere from 60 to 90 lines. The payout failed and nothing was recorded.
2. **A sale could fail to save at all.** A Stripe charge for a buyer with about 8 or more creator records failed every time. The minute by minute recheck failed for such a buyer too.

Migration `077-audit-detail-length.sql` removes the limit. The new tests use payouts of 1,200 lines, by both ways to pay, and buyers with 40 records. They failed before the migration and pass after it.

`tracking-reconcile.js` also read every row again for every creator and every sale. It now looks them up. Its rules did not change.

Limits seen:

- Each buyer named in one transaction takes a lock. This server ran out when my loader named 20,000 at once. Its settings allow about 6,400. One payout covering more buyers than that would be refused, with nothing recorded.
- Each review entry repeats the buyer's whole record list. At 6,100 clicks from one browser, each further click added about 293,000 characters to the audit log. Nobody real is near that.

## Release constraints

- **Migrations 074 to 076 overlapped cleanly** with the committed server on 200,000 clicks, 40,000 sign-ups and 20,000 sales: 93 ms, no failed clicks. Migration 077 was added later and has not had that test. It only drops a check, which needs a brief lock on the audit log.
- **Do not put an index build (`CREATE INDEX CONCURRENTLY`) in a release until this version is the one running.** With the committed server running, the same test put that server at 503 for one refresh, and in production that lasts up to 30 seconds. Ship this version first, and any index build in a later release.
- **Before the first live payout,** `scripts/tracking-reconcile.js --detail` must list no paid payout without a line list, or the owner accepts the risk for each one in writing. Those older records are checked by total only. A line swapped for another of the same amount is not noticed and could be paid twice.
- While old and new servers overlap, the old one does not have the new payout check. Record no payouts during a deploy.

## Limits that remain

- A payout record that is itself missing, for example after restoring an older backup, is reported by the checks only if its audit entry survived. The payout screen does not stop on it. Record it again from the bank statement first.
- A paid line with no payout, no date and no audit entry leaves nothing to detect once its status is lost. The checks list such lines beforehand (`paidWithoutPayout`).
- One server can wait up to 60 seconds for the boot lock. It then answers 503 and tries again every 30 seconds.

## Decisions for the owner

- C1: when a buyer signs up through one creator and their browser later clicks another, who gets the sale. The code names the sign-up's creator and holds the sale for review under both settings.
- Whether sales with no proven order wait for review (`hold`, the default) or are credited by recorded time (`accept`). No choice has been made.

## Left on this Mac

Throwaway test databases are still in the local test Postgres, which is stopped: `ci_once`, `ci_final`, `ci_clean`, `ci_fix`, `db_hardening_test`, `scale16`, `full16`, `full16b`, and everything starting `cert` or `mix_`. They hold made-up data only. Deleting them needs your yes.

## Next

1. An independent review of this slice. Weekly usage is at 72%, over the 70% limit, so the owner chose to wait for the reset on Sunday 20 December, 11am Brisbane time.
2. Update the tracking docs and the owner decisions page.
3. Local commits. The `post-commit` hook runs `git push`, so committing pushes the branch. Decide that first.
4. Creator content library and links, then the rest of the plan.
