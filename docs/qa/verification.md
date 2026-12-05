# PMO Portal verification and release gates

## GitHub Actions checks

`.github/workflows/verify.yml` is the mandatory merge gate. It performs:
1. **Frontend build**: locked `npm ci`, repository-wide UI design inventory, TypeScript checking and Vite production build.
2. **Dependency audit**: all frontend and backend production and development packages; fail on low or higher advisory severity.
3. **Backend/PostgreSQL integration**: committed Prisma migrations and seed, NestJS build, real HTTP lifecycle in `backend/test/integration.mjs` and system-integrity regressions plus persisted invariants in `backend/test/integrity.mjs`. Verifies tenant isolation, signup pending/review, maker and independent checker, project and task CRUD through approval, RAID, timesheets, executive published snapshots, leave weekdays/half-day/cancellation, reviewed admin parameters and roles, audit events, session revocation, login lockout, email verification, resend rotation, reset password and expiring one-time token controls. Also runs native unit tests, MFA and shared-throttle security regressions, private draft and cursor-paging regressions, and the disposable database backup/restore content/constraint/index comparison.
4. **Browser engines (three jobs)**: Chromium, Firefox and WebKit against a live API and PostgreSQL. Existing lifecycle, route and accessibility matrix, and Chromium design contract checks remain mandatory. All three actual engines run authenticator enrollment/recovery/disable, approval cursor paging and cross-device draft resume tests.
5. **Aggregate browser E2E**: verifies all three browser jobs and visual evidence, and compares the exact passing base inventory for pull requests.

## Merge policy

Only merge a feature branch into `main` when all seven jobs pass for the *exact latest feature branch commit*. Confirm the PR mergeability and head SHA before merging. Do not use stale successful runs from earlier commits.

## Supported scope

Active Framer PMO modules run as a local authenticated application with responsive sidebar and independently reviewed source writes. The governed expense claim workflow is included; retired mock-only invoice/wiki screens are excluded.

## Production readiness requirements (separate release gate)

- Authenticator MFA is implemented as opt-in. A mandatory high-privilege enrollment policy, independent recovery operations and real transactional email validation remain deployment policy work.
- Shared PostgreSQL-backed application rate limiting is implemented. Edge limits, TLS, secure secret storage and load/capacity validation require the actual deployment environment.
- Independent security review of RBAC, object-level scope, token storage, CORS and input validation.
- HR holiday calendars and accrual/pro-rating, additional approval routing and delegation.
- Notifications, escalation SLAs, operational monitoring and protected database backups.
- Complete manual keyboard/screen-reader WCAG review; automated Firefox/WebKit browser coverage is already included.
- Deployment staging, incident response, privacy assessment and capacity/load tests.

**Note:** Passing CI proves the targeted local workflows, not regulatory certification or production deployment readiness. Continuous deployment remains disabled.
