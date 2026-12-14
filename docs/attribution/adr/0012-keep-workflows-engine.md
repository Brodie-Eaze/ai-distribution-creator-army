# ADR-0012: Keep workflows.js as the journey engine

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: engineering lead

## Context

Reminders, follow-ups and replays need durable timed steps. `workflows.js` already has triggers on engine events, `wait` with `until_workshop` and `offset_minutes` (`workflows.js:690-700`), send windows, daily caps, a builder UI and idempotent step effects keyed `wf:<run>:<step>`, ticked every 60 s.

## Decision

Keep it. Seed a default "Workshop journey" workflow (WORKSHOP-FUNNEL §6) and retire the separate `workshop_reminders` path by folding it into that workflow. Add the missing pieces: per-recipient quiet hours, message class, and ledger events per step.

## Alternatives Considered

### Temporal
- **Pros**: best-in-class durable execution, retries, versioning.
- **Cons**: a server cluster to run, a new SDK dependency, and a second source of state beside Postgres.
- **Why not**: step effects in Postgres already give exactly-once effects at our scale. Temporal is worth it when workflows span many services; ours span one database.

### Customer.io, Braze or Klaviyo
- **Pros**: strong journey UIs and deliverability tooling.
- **Cons**: contact PII leaves our system; triggers on our ledger need a sync; per-contact pricing.
- **Why not**: the brief is PII-first and wants everything inside our system. The provider adapters (ADR-0013) keep sending best-in-class without moving the journey out.

## Consequences

### Positive
- No new infrastructure; owner already uses the builder.

### Negative
- We own the scheduler's correctness, including the 60 s tick resolution.

### Risks
- A long outage delays reminders past usefulness. Each send step has a `stale_after` (WORKSHOP-FUNNEL R-F41) so a late "starting now" is skipped, not sent.

## Research evidence
- No external source; this weighs existing code against named alternatives.

## Revision 2 amendment (14 Dec 2026)

Judged against `alt/PROPOSAL.md` D4, which adds a separate time-anchored planner (`journey_plan`) beside `workflows.js`. Kept one engine: two schedulers sending to one person is the thing to avoid. Two defects the alternative's framing exposed are fixed instead:
- A parked `until_workshop` wait re-reads the workshop only when it wakes at its old time (`workflows.js:783-797`), so moving a session earlier sent reminders after the start. Reschedule now wakes every run waiting on that workshop at once (WORKSHOP-FUNNEL R-F33).
- `send_window`, `daily_cap` and the marketing-consent check applied to every send. They now apply to marketing steps only (R-F43).
The alternative's "how many reminders go out in the next hour" view is a query over parked runs (`workflow_runs` waiting with a resume time), added to the admin journey health view. No new table.
