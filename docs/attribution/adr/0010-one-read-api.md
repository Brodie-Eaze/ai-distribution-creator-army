# ADR-0010: One read API; creator scope returns counts only

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: owner, engineering lead

## Context

About ten screens compute creator stats with their own SQL (DESIGN §17.4). The creator portal shows earned, gross and net amounts (`portal.js:10`, `portal.js:60-64`). The owner's rule is that creators never see prices, rates or amounts.

## Decision

`engine/attribution/read.js` is the only module that computes a number shown on a screen (R-90). Creator-scope functions return counts only and a test rejects any money, rate or person key in their output (R-92). Admin-scope functions add cash and commission.

## Alternatives Considered

### Fix each screen's SQL in place
- **Why not**: the next screen will drift again; nothing enforces agreement.

### A materialised view per screen
- **Why not**: same drift risk, plus refresh timing. Rollups stay an optional later step (DESIGN §20 limit 3).

## Consequences

### Positive
- Console, hub, portal and app agree by construction.

### Negative
- Removing money from creator surfaces changes what creators see today (DESIGN §22 item 12).

### Risks
- The lint test may block legitimate SQL. Its allowlist is explicit and reviewed.

## Research evidence
- `research/networks.md` rule 18: one reporting source for partner and advertiser views.

## Revision 2 amendment (14 Dec 2026)

Grafted from `alt/PROPOSAL.md`: counts can leak what amounts hide. A creator who sees partners split by payment state next to a bank transfer can divide and learn the per-partner commission. `creatorCredits` ships off until the owner decides (DESIGN R-95, OWNER-DECISIONS D1). Attended and partner counts are shown per session and in total, never as a daily series.
