# ADR-0016: A signed click reference in the landing URL, never a visitor id

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: engineering lead, owner

## Context

Revision 1 kept every id out of URLs and relied on the `ca_vid` cookie, with a `cah` token only for cross-host hops. The competing proposal (`alt/PROPOSAL.md` D3) points at the common path: a tap inside the Instagram or TikTok in-app browser, then "Open in browser". The cookie set inside the in-app browser does not reach Safari or Chrome, so the click is lost and the sign-up falls to a `PAGE` lead for review, or to nobody. Revision 1's `cah` token carried the visitor id, so a copied URL would also join two people's browsers.

## Decision

Every click redirect appends one parameter, `k`, a signed reference to the recorded click: click id and expiry, MAC under a purpose key, no visitor id (DESIGN R-12). The page puts it in the signed page token and the form posts it back. It is accepted for the page-token life (12 h, `html-serve.js:28`) and never past the click window. It never creates an identity link. Once it has produced a lead for one person, it yields only a `PAGE` candidate for anyone else, with flag `shared_click`. It replaces `cah`.

## Alternatives Considered

### Cookie only (revision 1)
- **Pros**: nothing in the URL.
- **Cons**: loses the click on every in-app browser hand-off.
- **Why not**: that hand-off is the main path for social traffic.

### Signed visitor id in the URL (revision 1 `cah`, used everywhere)
- **Pros**: the receiving browser becomes the same visitor.
- **Cons**: a pasted URL merges strangers into one visitor, which recreates known problem 6 (cross-person back-fill).
- **Why not**: a click reference credits one click and joins nobody.

## Consequences

### Positive
- Credit survives the in-app browser hand-off.
- A shared URL cannot spread one click's credit to many people.

### Negative
- One more token to sign and verify.

### Risks
- A creator posts their own landing URL with `k` attached. The first person gets click credit; everyone else becomes a `PAGE` lead for that same creator, which is what an unclicked page visit already gives. No credit moves between creators.

## Research evidence
- `alt/PROPOSAL.md` D3.
- `research/networks.md` rule 1: opaque, server-issued click ids.
