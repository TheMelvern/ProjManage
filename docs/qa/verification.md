# PMO Portal verification and release gates

## GitHub Actions checks

`.github/workflows/verify.yml` is the mandatory merge gate. It performs:
1. **Frontend build**: locked `npm ci`, repository-wide UI design inventory, TypeScript checking and Vite production build.
2. **Dependency audit**: all frontend and backend production and development packages; fail on low or higher advisory severity.
3. **Backend/PostgreSQL integration**: committed Prisma migrations and seed, NestJS build, real HTTP lifecycle in `backend/test/integration.mjs` and system-integrity regressions plus persisted invariants in `backend/test/integrity.mjs`. Verifies tenant isolation, signup pending/review, maker and independent checker, project and task CRUD through approval, RAID, timesheets, executive published snapshots, leave weekdays/half-day/cancellation, reviewed admin parameters and roles, audit events, session revocation, login lockout, email verification, resend rotation, reset password and expiring one-time token controls. Also runs native unit tests, MFA and shared-throttle security regressions, private draft and cursor-paging regressions, and the disposable database backup/restore content/constraint/index comparison.
4. **Browser engines (three jobs)**: Chromium, Firefox and WebKit against a live API and disposable PostgreSQL. Each actual engine runs the shared design reference, full 58-route × 18-case appearance matrix (1,044 rows per engine), route/accessibility and shell interaction matrix, authenticator enrollment/recovery/disable, approval cursor paging and independent-context private-draft resume. The reference includes native/read-only/disabled controls, keyboard/focus/dialog states, responsive reflow and system appearance; forced-color reference assertions run in Chromium. Legacy `smoke.mjs` and `auth-flow.mjs` remain explicit Chromium business/email lifecycle coverage even when invoked in another engine's job.
5. **Aggregate browser E2E**: requires the three complete engine reports and appearance matrices, their referenced captures, and success of every browser job; compares the exact passing base visual inventory for pull requests. Automated comparison does not replace inspection of intentional visual changes.

## Merge policy

Only merge a feature branch into `main` when all seven jobs pass for the *exact latest feature branch commit*. Confirm the PR mergeability and head SHA before merging. Do not use stale successful runs from earlier commits. Inspect affected visual evidence and repeat verification on the actual merged main revision.

The [PR #57 verification record](https://github.com/TheMelvern/ProjManage/pull/57) records the final candidate SHA/run, inspected captures, legacy PR reconciliation and post-merge main SHA/run. Earlier candidate `def334223052a5ab53db1f12c5596f1476e9ad58` passed [run 47507630030](https://github.com/TheMelvern/ProjManage/actions/runs/47507630030); later candidates require their own complete result. The [UI evidence inventory](../design/ui-remediation-status.md) identifies actual fixtures, engine distinctions, interaction states and coverage limits.

## Supported scope

Active Framer PMO modules implement an authenticated application with responsive sidebar and independently reviewed source writes. The governed expense claim workflow is included; retired mock-only invoice/wiki screens are excluded. The execution evidence here comes from GitHub Actions using synthetic data, not from the user's local installation or a production environment.

## Production readiness requirements (separate release gate)

- Authenticator MFA is implemented as opt-in. A mandatory high-privilege enrollment policy, independent recovery operations and real transactional email validation remain deployment policy work.
- Shared PostgreSQL-backed application rate limiting is implemented. Edge limits, TLS, secure secret storage and load/capacity validation require the actual deployment environment.
- Independent security review of RBAC, object-level scope, token storage, CORS and input validation.
- Configured organization holidays are implemented. Country/state calendar imports, employment-date accrual/pro-rating, additional approval routing and delegation require agreed policies and implementation.
- Persistent in-app notifications and elapsed approval-SLA indicators are implemented. Scheduled external escalation, operational monitoring and protected offsite backups require deployment/product acceptance.
- Complete manual keyboard/screen-reader WCAG review; automated Firefox/WebKit browser coverage is already included.
- Deployment staging, incident response, privacy assessment and capacity/load tests.

**Note:** Passing CI proves the targeted local workflows, not regulatory certification or production deployment readiness. Continuous deployment remains disabled.
