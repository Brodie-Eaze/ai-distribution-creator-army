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
