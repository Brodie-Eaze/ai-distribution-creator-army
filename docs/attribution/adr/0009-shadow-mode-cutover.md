# ADR-0009: Shadow mode, backfill and one-setting rollback

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: owner, engineering lead, DevOps

## Context

The brief forbids silent behaviour change. Commissions feed real payouts that people make by hand, so a wrong number costs money and trust.

## Decision

`platform_settings.attribution_mode` is `legacy`, `shadow` or `engine`. History is backfilled first, up to an instant `T0`. From `T0` the engine runs after legacy inside a savepoint, keeps its own leads and sign-ups current, mirrors legacy commissions into `attr_actions` as `LEGACY`, and records every disagreement in `attr_shadow_diffs`, tagged with the known problem it matches (DESIGN §21). Projections carry no mode; the ledger's `mode` column records provenance only. Historic commissions are never rewritten. Cutover needs zero unexplained diffs over an owner-set period. Rollback is setting the mode back to `shadow`.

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

## Revision 2 amendment (14 Dec 2026)

Revision 1 split every projection by mode and ran shadow before backfill. Shadow therefore decided returning people's credit with no history, and at money cutover the live engine started with zero leads, so every sale from an existing person would have gone to the unattributed queue. Fix: backfill first, one projection set, actions mirror legacy until the flip. The flip is a setting with no copy step. `alt/PROPOSAL.md` rolls out per workshop type (`ghl`, `shadow`, `live`); that granularity is kept for the funnel (WORKSHOP-FUNNEL §10 flags per workshop) and rejected for money, for the reason under "Feature flag per creator".
