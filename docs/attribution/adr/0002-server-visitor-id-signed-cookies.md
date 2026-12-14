# ADR-0002: Server-issued visitor id in a signed first-party cookie

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: engineering lead, DevOps

## Context

`ca_cid` and `ca_ref` are unsigned (`server.js:118`, `link-click.js:61`). The click id is appended to destination URLs (`links.js:262-266`, `link-templates.js:73-80`), so anyone can copy it into a form or the GHL hook. Repeat dedupe on IP plus user agent hands one person's cookie id to another person on the same carrier NAT (`store.js:39-45`).

## Decision

Issue `ca_vid=<vid>.<mac>` from the server on the click redirect, HttpOnly, Secure, SameSite=Lax, lifetime from terms (DESIGN R-10). Ignore an unverified cookie (R-11). Never put a visitor id or an unsigned id in a URL. The landing URL carries one signed click reference `k` that names one recorded click and no visitor (R-12, ADR-0016). Repeat detection keys on `vid`, never on IP alone (R-13).

## Alternatives Considered

### Keep unsigned `ca_cid` and fix the URL leak only
- **Pros**: smallest change.
- **Cons**: a forged cookie value still credits any click id.
- **Why not**: signing costs one HMAC with a key we already derive (`security.js`).

### Client-side id in localStorage
- **Pros**: survives some cookie clearing.
- **Cons**: Safari caps script-written storage at 7 days; readable by any script on the page.
- **Why not**: GHL's client-only capture is the weak point the research names [ghl "weak points"].

### Device fingerprint
- **Pros**: no cookie needed.
- **Cons**: unreliable, privacy risk, not accepted as credit by the networks studied.
- **Why not**: fingerprints are fraud signals only [impact "don't copy" 1, networks rule 9].

## Consequences

### Positive
- Credit needs a click our server recorded. Copying ids from a URL no longer works.
- CGNAT users stop sharing a cookie.

### Negative
- Legacy cookies need a one-window read path (R-11).

### Risks
- Key rotation would invalidate all live cookies. Mitigation: `deriveKey` purpose `visitor` gets a key id suffix when rotation is first needed; until then the key does not rotate.

## Research evidence
- `research/impact.md` §1.7, §1.8: server-set first-party cookie, identify step.
- `research/ghl.md` "weak points": client-only capture, Safari limits.
- `research/networks.md` rule 1: opaque server click id.

## Revision 2 amendment (14 Dec 2026)

The cookie stays the only thing that creates an identity link. The cross-host `cah` token, which carried the visitor id, is replaced by the click reference in ADR-0016, which carries no visitor id and is used on every landing URL so credit survives an in-app browser handing off to the phone's real browser.
