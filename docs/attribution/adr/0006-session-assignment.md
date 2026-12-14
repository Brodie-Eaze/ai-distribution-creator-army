# ADR-0006: Sign-up belongs to its registered session, else the next one

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: owner, engineering lead

## Context

The rule lives only in a console page (`console-pages.js:75-80`). Date-window counts there include sign-ups already tied to a Zoom session, and `workshop_dates` (`027`) is a second schedule with a fixed `+10:00` offset and no Zoom link.

## Decision

`session.assign` in the engine: a sign-up that named a Zoom session (`workshop_registrants.workshop_id`) belongs to it; otherwise to the first `workshops` row with `starts_at >= signed_up_at`; otherwise `none` (R-33). Assignment is fixed at sign-up (R-34). `workshop_dates` is read only during backfill as `d:<id>`.

## Alternatives Considered

### Keep the rule in the console page
- **Why not**: the creator portal and app need the same answer; one place must own it.

### Nearest session before or after
- **Why not**: the owner's rule is "the first scheduled session after it", already in production.

### Recompute assignment when sessions move
- **Why not**: numbers on past reports would change without an event. A reschedule keeps the same id, so the sign-up stays with its session anyway.

## Consequences

### Positive
- Creator and admin per-session numbers agree.

### Negative
- Date-window counts drop where sign-ups were double counted. Listed as DESIGN §22 item 11.

### Risks
- A sign-up made after the last scheduled session gets `none` until a session is created. It is never reassigned, so the console shows it in a "No session" row.

## Research evidence
- No external source; this is the owner's rule from the brief, kept as written.
