# PMO Portal verification and release gates

## GitHub Actions checks

`.github/workflows/verify.yml` is the mandatory merge gate. It performs:
1. **Frontend build**: `npm ci` and Vite production build.
2. **Production frontend dependency audit**: fail on high severity vulnerabilities.
3. **Backend/PostgreSQL integration**: committed Prisma migrations and seed, NestJS build, real HTTP lifecycle in `backend/test/integration.mjs` and system-integrity regressions plus persisted invariants in `backend/test/integrity.mjs`. Verifies tenant isolation, signup pending/review, maker and independent checker, project and task CRUD through approval, RAID, timesheets, executive published snapshots, leave weekdays/half-day/cancellation, reviewed admin parameters and roles, audit events, session revocation, login lockout, email verification, resend rotation, reset password and expiring one-time token controls.
4. **Browser engines (three jobs)**: Chromium, Firefox and WebKit against a live API and PostgreSQL. Existing lifecycle, route and accessibility matrix, and Chromium design contract checks remain mandatory.
5. **Aggregate browser E2E**: verifies all three browser jobs and visual evidence, and compares the exact passing base inventory for pull requests.

## Merge policy

Only merge a feature branch into `main` when all seven jobs pass for the *exact latest feature branch commit*. Confirm the PR mergeability and head SHA before merging. Do not use stale successful runs from earlier commits.

## Supported scope

Active Framer PMO modules run as a local authenticated application with responsive sidebar and independently reviewed source writes. The governed expense claim workflow is included; retired mock-only invoice/wiki screens are excluded.

## Production readiness requirements (separate release gate)

- MFA for high-privilege identities; staged validation of transactional email sender and delivery.
- Distributed/edge rate limiting for multiple API processes; HTTPS, secure secret storage.
- Independent security review of RBAC, object-level scope, token storage, CORS and input validation.
- HR holiday calendars and accrual/pro-rating, additional approval routing and delegation.
- Notifications, escalation SLAs, operational monitoring and protected database backups.
- Complete manual keyboard/screen-reader WCAG review; automated Firefox/WebKit browser coverage is already included.
- Deployment staging, incident response, privacy assessment and capacity/load tests.

**Note:** Passing CI proves the targeted local workflows, not regulatory certification or production deployment readiness. Continuous deployment remains disabled.
