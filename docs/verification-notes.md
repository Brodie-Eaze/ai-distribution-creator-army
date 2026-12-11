# Verification notes

- Tests run on Node 22.23.1 with a real temporary PostgreSQL cluster, HTTP requests and signed synthetic Stripe events. No production database or live external account was used.
- The browser access host was unavailable when opening the local preview. No screenshot or 375px browser-rendered verification is claimed. Responsive CSS specifies 16px inputs and at least 44px tap targets.
- `index.html`, `base.css`, `base.js`, `apps.css`, `apps.js`, and the `img/` and `vid/` symlinks are unchanged.
- No commit or deployment was run. GHL workflow delivery, Zoom invitations and real Stripe payload/fee configuration remain deployment checks.
- The agreement is the requested draft placeholder and needs legal review before rollout. Last-click attribution, direct-page fallback and fee-pending behavior are documented in README.md.
