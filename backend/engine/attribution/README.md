# Attribution engine

Decides which creator gets credit for a sign-up and a sale, and records every decision in an append-only ledger.
What decides money today is [docs/tracking/README.md](../../../docs/tracking/README.md).
Rule ids (R-nn here, R-Fnn in the workshop funnel) come from the first design, kept in Git: `git show 91317ed9:docs/attribution/DESIGN.md`.

`platform_settings.attribution_mode` decides who runs:

| Mode | What happens |
|---|---|
| `legacy` (default) | Today's code only. Every hook reads the mode and returns. |
| `shadow` | Legacy decides and pays. After each legacy write the engine runs in `SAVEPOINT attr_shadow`, records its own view, mirrors legacy commissions as `LEGACY` actions and writes `attr_shadow_diffs`. An engine error rolls back to the savepoint and logs `attr.shadow.error`. |
| `engine` | Phase F. Not built. |

## Pipeline

```
 click /c/<slug>          sign-up (app, funnel, /p)                            Zoom report
        |                              |                                               |
   clicks row             store.register (legacy write, person lock)          workshops.importReport, store.attend
   cookie_id = vid                     |                                               |
        |                   shadow.afterRegister                              shadow.afterReport / afterAttend
        |                              |                                               |
        +------------------> signup.record  (R-20..R-32)                      attendance.fromZoom / fromEmail (R-35, R-36)
                             1 identity.link     visitor -> person (cookie only)       |
                             2 session.assign    w:<id> | d:<id> | none                v
                             3 dedupe            one sign-up per person and session   attr_signups.outcome
                             4 candidates        CLICK > CODE > PAGE
                             5 lock / supersede  CLICK locks, CODE and PAGE provisional
                             6 fraud.signup      flags, holds (R-80..R-82)
                                       |
                                       v
                              attr_leads, attr_signups ----------------------------+
                                                                                     |
 Stripe charge / refund / dispute, owner review, hand credit, payout                |
        |                                                                            |
 payments.syncCommission (legacy commission write)                                   |
        |                                                                            |
 shadow.afterPayment                                                                 |
   compat.mirrorPayment   commissions -> attr_actions (LEGACY, exact amounts)        |
   sale.record            sale.received, sale.matched | sale.unmatched  <------------+ lead live at the sale (R-41)
   shadow.diffPayment     legacy commission vs sale.wouldBe (in memory, never stored)
        |
        v
 attr_ledger (append-only, one idempotency key per row)  -->  reconcile (03:00 Brisbane): checks 1..9, checkpoints
 attr_shadow_diffs (known_problem 1..15 or unexplained)   -->  console: /admin/attribution/parity
 read.js: the one read API for screens (phase E moves screens onto it)
```

## Files

| File | Stage |
|---|---|
| `ids.js` | signed visitor id, click ref and lead ref (R-10..R-12, R-40). Not called until phase A moves the click entry. |
| `terms.js` | live terms at an instant, owner publish with notice period (R-70..R-73) |
| `ledger.js` | append with idempotency, PII check, key reuse log and alert (R-62..R-66) |
| `identity.js` | visitor to person links, cookie only (R-14..R-16) |
| `session.js` | session assignment, fixed at sign-up (R-33, R-34) |
| `signup.js` | the credit rule; owner confirm of a provisional lead (R-20..R-32, R-27) |
| `fraud.js` | flags and holds from `attr_fraud_rules`; thresholds stay empty until the owner sets them |
| `attendance.js` | Zoom outcomes, and attendance known only by email (R-35, R-36) |
| `action.js` | rate, amounts, refund formula, state at an instant (R-50, R-52, R-54) |
| `sale.js` | match order, lead at the sale, holds, would-be action (R-40..R-44, R-51) |
| `compat.js` | legacy commissions mirrored as `LEGACY` actions |
| `shadow.js` | the hooks called from legacy code, and the diff writer |
| `backfill.js` | history replay before T0 |
| `reconcile.js` | nightly checks, ledger checkpoints, screen diffs, parity page data |
| `read.js`, `explain.js` | read API and "why this creator got credit" |

Not built yet (later phases): `click.js` (phase A), `stripe.js` re-fetch (phase F), `lock.js` (phase F), `clawback.js` (phase F).

## Run it

Backfill and switch to shadow (T0 is fixed on the first run, and shadow turns on at T0):

```
node -e "const {Pool}=require('pg');const A=require('./backend/engine/attribution');const pool=new Pool({connectionString:process.env.DATABASE_URL});
A.backfill.run(pool,{log:console.log}).then(r=>{console.log(r);return pool.end()})"
```

It is safe to stop and run again. It resumes from the last replayed item.

Reconcile now (it also runs once a day after 03:00 Brisbane from the scheduler tick):

```
node -e "const {Pool}=require('pg');const A=require('./backend/engine/attribution');const pool=new Pool({connectionString:process.env.DATABASE_URL});
A.reconcile.run({pool,log:console.log}).then(r=>{console.log(JSON.stringify(r.checks));return pool.end()})"
```

Turn the engine off: `UPDATE platform_settings SET value='legacy' WHERE key='attribution_mode'`. Nothing else changes. Legacy never read an `attr_` table.

## Runbook

Each alert: what it means, what to look at, the safe action, how to roll back.

### attr.shadow.error site=<name>

in the logs. The engine failed after a legacy write and rolled back to its savepoint. The legacy write stood.
Look at the message and the site. Safe action: none needed for money. If it repeats, set the mode to `legacy` while it is fixed. Rollback: the mode setting.

### Reconcile check 1 failed

(a seat payment with no action, no unplaced row and no open diff).
Query: `SELECT * FROM payments p WHERE status='seat' AND NOT EXISTS (SELECT 1 FROM attr_actions a WHERE a.payment_id=p.id)`.
Safe action: call `shadow.afterPayment` for that payment inside a transaction, or rerun backfill. Nothing pays from `attr_actions` before phase F.

### Check 2 failed

(an action total does not match the refund formula).
Query the action, its adjustments and its payment's `gross`, `refunded_amount`, `disputed_amount`. In shadow this means legacy and the formula disagree, so raise it before any payout run.

### Check 3 failed

(a mirror differs from its commission). Rerun `compat.mirrorPayment` for the payment. If it still differs, the mapping in `compat.target` is wrong.

### Check 4 or 5 failed.

A locked CODE or PAGE lead without a `lead.confirmed` row, or two live leads for one person. Both mean a bug in `signup.js`. Look at the person's ledger rows by `contact_id`.

### Check 6 failed.

A sign-up points at a workshop that no longer exists. Workshops are not deleted today, so look for a manual delete.

### Check 7 failed

(a ledger checkpoint does not recompute). The ledger is append-only by trigger, so this means a checkpoint row was edited or rows were changed by someone with the trigger off. Compare `attr_ledger_checkpoints` with `reconcile.digestDay(db, day)`. Do not run payouts until it is explained.

### Check 8 skipped.

The Stripe cross-check needs a read-only Stripe client passed to `reconcile.run`. Not wired in this phase.

### Check 9 (unexplained diffs).

Open `/admin/attribution/parity`. Each unexplained row names the entity and the ref. `explain(db, 'payment:<id>')` or `'lead:<id>'` shows what the engine decided and why.

### key_reuse owner alert.

A request reused an idempotency key with different content. Nothing was changed. The row is in `attr_ingest_log`.
