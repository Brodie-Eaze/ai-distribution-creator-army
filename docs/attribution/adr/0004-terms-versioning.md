# ADR-0004: Versioned terms pinned per lead and per action

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: owner

## Context

The 90-day window, 5% rate and 14-day hold live in `rules.js` constants and a hardcoded `'90 days'` in SQL (`payments.js:35,39`). Changing a constant would silently re-price every pending commission and change past windows.

## Decision

`attr_terms` holds versions with `commission_bp`, `click_window_days`, `sale_window_days`, `hold_days`, `notice_days` and `effective_from`. Rows are append-only. A lead pins the version live at `credited_at`; an action pins the version live at the sale for rate and hold; the sale window comes from the lead (R-70 to R-73). Version 1 is today's values. Per-creator rates keep coming from `creator_rate_changes`.

## Alternatives Considered

### Keep constants, document changes
- **Pros**: nothing to build.
- **Cons**: every change rewrites history.
- **Why not**: the brief requires that a rule change never rewrites past actions.

### Store the full terms on every action
- **Pros**: no join.
- **Cons**: duplicated values, no single place to see what changed when.
- **Why not**: a version number plus an immutable table gives the same guarantee.

## Consequences

### Positive
- A terms change is one owner-approved row with a reason and an effective date.

### Negative
- Code must look up terms instead of reading a constant.

### Risks
- A version published with `effective_from` in the past. Prevented by the `now() + notice_days` check.

## Research evidence
- `research/impact.md` §3 "contract versioning": the contract live on the action date fixes payout and window.
- `research/networks.md` rule 14.
