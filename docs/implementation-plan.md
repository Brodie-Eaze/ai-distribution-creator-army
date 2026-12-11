# Creator system implementation plan

The supplied SPEC-creator-system.md is the approved design. Implement inline; do not commit or deploy.

- [x] Add failing unit checks for privacy, tokens, signatures, attribution, commission/refund arithmetic, form validation and abuse controls.
- [x] Implement these shared rules using Node built-ins; install pg as the only direct dependency.
- [x] Add idempotent PostgreSQL migrations and storage for applications, creators, clicks, registrations, payments, commissions and event deduplication.
- [x] Exercise the real HTTP/database journey: application, admin approval, link click, registration, attendance, instalments, refunds, onboarding, link reissue and dashboards. Check isolation, encryption, malformed input and replay handling.
- [x] Implement the routes and mobile pages using the existing black, silver and Inter language. Keep index.html, base.css, img/ and vid/ unchanged.
- [x] Document all configuration, exact relay fields, external workflow setup, accounting assumptions and deployment command.
- [x] Run node --test test/ and node --check for every project JavaScript file; preserve exact output and review the final diff.

Scope reaches server.js, package.json/package-lock.json, lib/*.js, db/migrations/*.sql, system.css/system.js, content/*.md, test/* and README.md. No payouts, deployment, new product claims or additional dependencies.
