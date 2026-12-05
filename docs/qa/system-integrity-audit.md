# Phase 2 system integrity audit

Baseline: main `45b1031240d945c61308982bf00c6907f63d7205`; UI release run 47495849298 passed seven jobs. All execution and test records are isolated in GitHub Actions PostgreSQL service containers. No production or local connection, deployment, schema migration changes, or live data correction is part of this phase.

## Evidence and fixes

- [First baseline, PR 53](https://github.com/TheMelvern/ProjManage/actions/runs/47497189052): 17 regressions reproduced against the unchanged backend.
- [First corrected batch](https://github.com/TheMelvern/ProjManage/actions/runs/47497176077): all 17 passed.
- [Second test-only batch](https://github.com/TheMelvern/ProjManage/actions/runs/47497429830): first 17 passed and all seven new regressions reproduced.
- [Second corrected batch](https://github.com/TheMelvern/ProjManage/actions/runs/47497539353): all 24 backend regressions passed.
- Final batch adds partial relationship validation at submission and approval, rejection of empty amendments and blank rationales, atomic submission/activity/notification transactions, idempotent bootstrap and four post-lifecycle database invariant checks. The exact final head must pass the complete release gate; the PR records that evidence.

## Module coverage and disposition

| Module / boundary | Reviewed rules and regression coverage |
| --- | --- |
| Authentication, registration, profile | Lockout, expiry/reset, concurrent credentials, one-time email tokens, UTF-8 bcrypt limit for newly chosen credentials, session revocation, idempotent bootstrap; existing auth lifecycle retained. |
| User access, roles, administration | Organization-scoped effective permissions, independent review, administrator continuity on changes/deletion, validation and notification fanout. |
| Project setup, project hub | Valid project fields, date ordering, optional field clearing, governed charter/update, approval and stale-source protection. |
| Tasks, backlog, sprint, schedule | Parent and dependency ownership/cycles/effective partial pair, approved workflow and assignee validation, sprint lifecycle, persisted graph/sprint invariants. |
| RAID | Register-specific status validation, explicit nullable clears, concurrent stale amendments rejected. |
| Timesheets and capacity | Own/team access, tenant boundaries, UTC work dates, per-entry and daily limit, approved hours, scheduled workload and leave integration. |
| Leave and availability | Requested-year entitlement, overlap, weekday/holiday policy at approval, AM/PM sessions, calendar conflict calculation. |
| Claims | Existing request/approval and amount/currency regression, audited atomic submission; request-time currency and claim limit preserved. |
| Reports, portfolio and analytics | Risk threshold applied to live escalated-risk metrics; retain separate high-risk counts; immutable submission-time published snapshot, existing sprint/capacity/report tests. |
| Reviews and activity | Independent decisions, state transitions, stale source rejection, notification eligibility, audit rollback on failed writes. |
| Database | Fresh PostgreSQL migration/seed and integration lifecycle, explicit checks of stored task relationships, sprint lifecycle, approved hours and reviewer/registration invariants. No production database audit or schema changes. |

## Explicit policy decisions

- Retain existing UTC work-day convention; no future UTC date accepted.
- Preserve two active effective administrators capable of access management and independent approval when a change would reduce their number. Do not silently repair pre-existing governance deficits.
- Bcrypt truncates after 72 UTF-8 bytes; reject newly chosen longer passwords. Do not invalidate existing credentials solely by length.
- Bootstrap creates missing accounts but never replaces an existing password. Use audited password recovery/change for credential reset.
- Approved absence dates use the effective configured holiday policy; full/AM/PM overlap reflects working sessions.
- Preserve published report snapshots and existing high-risk count; add threshold-dependent escalated-risk count.
- Database-only write/audit/notification operations commit together; external mail delivery retains its existing separately handled behavior.

## Release gate and limitations

The existing lifecycle and UI contracts, production dependency audits, backend integration and integrity suite, and three real browser engines plus aggregate visual verification remain mandatory. These tests do not establish exhaustive security certification, manual accessibility compliance, performance at production scale, production data consistency, or recovery readiness. Subsequent work adds opt-in MFA, shared PostgreSQL rate limiting, serialized returned charter/leave successors and a disposable restore drill (PR #55), plus queue pagination and private drafts (PR #56). See [enterprise security](enterprise-security.md), [operational completeness](operational-completeness.md) and [PR #57 verification record](https://github.com/TheMelvern/ProjManage/pull/57) for current implementation and exact acceptance results. Real email delivery, production backup/restore and monitoring, independent penetration testing and unagreed product policies such as accrual/proration remain external acceptance requirements. Existing historical rows are not rewritten. There is no production deployment.
