# ADR-0011: One master workshop page, bound to the creator at render

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: owner

## Context

The owner wants one click on approval to give a creator a ready workshop page. Copying a page per creator means a template fix has to be pushed into every copy, and copies drift.

## Decision

One master funnel template, versioned in the existing funnel version store. A creator gets a `creator_pages` row (slug, overrides, enabled) and nothing else. The page is rendered at request time from the master's published version plus the creator's fields and the live session list (WORKSHOP-FUNNEL §4). Provisioning is an idempotent upsert run inside approval.

## Alternatives Considered

### Copy the page per creator
- **Pros**: creators could edit freely.
- **Cons**: every template change is a mass migration; broken copies stay broken.
- **Why not**: the owner wants consistency and one-click setup.

### Hosted page builder (Unbounce, Webflow, GHL funnels)
- **Pros**: drag and drop.
- **Cons**: attribution leaves our host; GHL is read only; another vendor holds visitor data.
- **Why not**: first-party pages keep the signed cookie and the registration on our server.

## Consequences

### Positive
- A template change reaches every creator on the next request. Links never change.

### Negative
- Creators cannot restructure their page, only fill the allowed fields.

### Risks
- A bad template version breaks every page at once. Mitigation: preview, publish with a version id, one-click restore (the version store already has restore).

## Research evidence
- `research/impact.md` §1: tracking lives on the brand's own domain.
