# ADR-0009: Shadow mode, backfill and one-setting rollback

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: owner, engineering lead, DevOps

## Context

The brief forbids silent behaviour change. Commissions feed real payouts that people make by hand, so a wrong number costs money and trust.

## Decision

`platform_settings.attribution_mode` is `legacy`, `shadow` or `engine`. In shadow the engine runs after legacy inside a savepoint, writes `mode='shadow'` rows and records every disagreement in `attr_shadow_diffs`, tagged with the known problem it matches (DESIGN §21). History is backfilled with `mode='backfill'`; historic commissions are imported as `LEGACY` and never rewritten. Cutover needs zero unexplained diffs over an owner-set period. Rollback is setting the mode back to `shadow`.

## Alternatives Considered

### Big-bang switch with a migration
- **Why not**: no way to see disagreements before money moves.

### Feature flag per creator
- **Pros**: gradual.
- **Cons**: credit decisions involve two creators (winner and contender); per-creator flags give inconsistent answers for one person.
- **Why not**: whole-system modes are simpler to reason about.

### Separate shadow database
- **Why not**: needs a second database and replication; a savepoint in the same transaction sees exactly the same data.

## Consequences

### Positive
- The owner approves each behaviour change with evidence.

### Negative
- Engine code runs twice the writes during shadow.

### Risks
- A shadow bug that throws could break legacy writes. Prevented by the savepoint pattern already used in `payments.js:103-107`.

## Research evidence
- `research/saas-trackers.md` "migration mistakes": run old and new side by side before switching.
