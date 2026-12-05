# Modernization release gates and operating boundaries

## Verified delivery workflow

The release uses independent maker-checker approvals. Approved task changes, assignment notifications and historical sprint measurements are committed within the review transaction. A rejected or returned request must not mutate approved delivery records. Work-item assignments are restricted to active members of the approved project team. Access is organization-scoped with explicit module read capabilities. Existing role access is preserved by the permission migration.

## Capacity and analytics definitions

- Standard weekly capacity defaults to 40 hours across five weekdays; the approved organization parameter `weeklyCapacityHours` overrides the default. Approved leave and configured public holidays reduce availability. Dated estimates are spread evenly over working days, across projects. Undated estimates and logged approved time are separate measures, not subtracted twice.
- Sprint burndown measures scope and remaining estimates at approval events. Closure snapshots are recorded before unfinished work is returned to backlog. Legacy activity without a verified baseline is identified as partial/unknown; no historical values are invented.
- Velocity compares completed sprint estimates within each unit (points, hours or story counts), and reports unestimated stories separately. Cycle time uses recorded transitions from in-progress to done within a rolling 90-day completion window, not ticket creation dates.
- SLA indicators are calculated at request-list refresh from approved organization parameters in calendar days. Default three days; no automatic approval, scheduled reminder or external email is implied.

## Release and rollback

1. Verify the exact candidate commit passed all seven jobs: frontend typecheck/build and UI contract, full frontend/backend dependency audits, PostgreSQL migration/integration/integrity/security and restore checks, all three browser-engine jobs and aggregate visual verification. Review the required desktop/mobile, theme/accent and interactive captures against the exact passing base. Record candidate and post-merge main evidence in [PR #57 verification record](https://github.com/TheMelvern/ProjManage/pull/57).
2. Back up the target PostgreSQL database and test restoration to a disposable database using the existing guarded backup and restore procedures. Confirm sufficient disk space and restricted credentials.
3. Deploy with Node 22 and locked dependencies using `npm ci`. Apply `npm run db:deploy` from backend, regenerate Prisma and build. Start the API and frontend with the existing environment configuration.
4. Verify health, authenticated organization isolation, maker-checker, approved project creation and existing records; smoke-test assignment, capacity and analytics. Monitor API errors and migration status.
5. If a release fails, stop writes and assess schema compatibility before rolling application code back. Do not drop the new analytics tables or other data-bearing columns to force a rollback. Restore from the verified backup only through an approved recovery process.

## Explicit production boundary

Automatic deployment is disabled. CI uses disposable PostgreSQL and actual Chromium, Firefox and WebKit for the named-engine suites; legacy business/email lifecycle scripts also provide Chromium coverage. It does not connect to the user's database or establish a production load SLA. Opt-in MFA, shared PostgreSQL throttling, email verification/recovery and automated browser/accessibility checks are implemented. Production rollout still requires HTTPS, secrets, real transactional email, monitoring and protected backup schedules, privileged-MFA/independent recovery and access-policy acceptance, staging/restore/security review and full manual accessibility testing. Follow [the current release and recovery runbook](../operations/release-and-recovery-runbook.md), including its prohibition on rolling enabled MFA users back to a password-only service.
