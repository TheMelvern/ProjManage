# Framer to portal parity and integration

**Design reference:** [PMO workspace in Framer](https://framer.com/projects/STom7jCmgSh7YkuQlZOB). Native editable Framer layers are not directly React and NestJS application code: UI runs in the React frontend, with PostgreSQL-backed NestJS workflows.

## Screen/route parity

| Framer design | App route | Live backend |
|---|---|---|
| Login | `/#/login` | JWT sign-in and account lockout |
| Signup | `/#/signup` | New account pending admin check |
| Portfolio | `/#/portfolio` | Approved project, RAID and task reporting |
| Projects & Tasks | `/#/projects`, `/#/projects/detail` | Project/task create/update approval; versions |
| RAID | `/#/raid`, `/#/raid/detail` | Risk/issue/decision/action maker proposal and checker |
| Timesheets | `/#/timesheets`, `/#/timesheets/detail` | Effort submission, approved history |
| Executive reports | `/#/reports`, `/#/reports/detail` | Executive KPIs and approved snapshot CSV export |
| Leave Tracker | `/#/leave`, `/#/leave/records`, `/#/leave/approvals`, `/#/leave/team` | Entitlement, half-day, cancellation, approved calendar |
| Approval Center | `/#/approvals`, `/#/approvals/detail` | Independent decisions, review state and audit |
| Admin Parameters | `/#/admin`, `/#/admin/parameters`, `/#/admin/workflows` | Approved master settings and policy values |
| Users & Roles | `/#/admin/users`, `/#/admin/access` | Membership directory, maker/second-admin checker |
| Audit & Security | `/#/admin/audit` | Audit event viewer |
| Connected Workflows | `/#/workflows` | Cross-module navigation and record relationships |

Every app module links to related modules and uses a common responsive sidebar. Initials avatar badges and role labels appear in user records. A `/#/` hash prefix is expected in the portal but not Framer prototype URLs. Frontend is **localhost:5174**, backend 127.0.0.1:3000.

## Shared data rules

- `organizationId` separates tenants; `projectId` joins projects/tasks/RAID/timesheets/reports.
- Membership is rechecked on each authenticated API call and roles constrain maker/checker actions.
- `ReviewRequest` stores maker, checker, kind, target, proposed value, previous version, decision and time.
- Unapproved proposals do **not** modify source records or live reports.
- Approved project/task/RAID/timesheet changes recalculate the dashboard from PostgreSQL on refresh.
- Executive publication uses the captured snapshot at submission; CSV export is only allowed after independent approval.
- Leave requests have approval state, entitled weekdays and half-day handling; only approved leave affects balance and team availability.
- Audit events capture proposal and checker decisions. Role changes revoke old JWTs.

## Repository verification

`.github/workflows/verify.yml` requires seven jobs: frontend build/UI contract, full frontend/backend dependency audits, PostgreSQL migration/integration/integrity/security and restore checks, three browser-engine jobs, and aggregate visual verification. Actual Chromium, Firefox and WebKit run the reference component, complete route appearance, route/accessibility, MFA and operational queue/draft suites. Legacy business and email lifecycle scripts additionally run Chromium. See [coverage and limits](qa/verification.md), [UI evidence inventory](design/ui-remediation-status.md), and [PR #57 verification record](https://github.com/TheMelvern/ProjManage/pull/57). CI uses synthetic data; a user's local installation is a separate environment.

## Constraints before internet-facing production

The active PMO implementation includes email ownership verification/recovery, opt-in authenticator MFA, shared PostgreSQL login throttling, configured holidays, persistent in-app notifications, elapsed approval-SLA indicators, private drafts and approval pagination. Automated Chromium/Firefox/WebKit coverage is included. A public launch still requires real mail/provider validation, a privileged-MFA and independent recovery policy, protected backups/monitoring, full manual assistive-technology review and environment-specific security/privacy acceptance. HR accrual/proration, delegated routing, scheduled external escalation and finer project-membership restrictions require agreed policy and implementation; existing access is organization-scoped. CI does not establish production operation merely because a Framer design or automated test exists. Auto-deploy is disabled.
