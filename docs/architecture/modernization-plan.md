# PMO Portal modernization plan

## Document status and current disposition

This document preserves the original modernization proposal and its reviewed Vue baseline. Its original gap list and targets are historical, not a statement of current missing functionality or delivered features. The active application uses React/TypeScript, NestJS, Prisma/PostgreSQL, authenticated organization-scoped APIs and governed maker/checker writes. Current behavior and acceptance gates are described in [verification](../qa/verification.md), [system integrity](../qa/system-integrity-audit.md), [enterprise security](../qa/enterprise-security.md) and [PR #57 verification record](https://github.com/TheMelvern/ProjManage/pull/57).

| Original proposal | Current disposition |
|---|---|
| Replace sample services and absent persistence | Active modules use persisted authenticated API workflows; the original Vue paths below identify the baseline reviewed at the time. |
| Shared UI and automated testing | The UI Design Ecosystem and repository-wide contract, component/route/interaction suites and three named browser engines define current coverage. See [the evidence inventory and omissions](../design/ui-remediation-status.md); exhaustive UI or accessibility certification is not implied. |
| REST + OpenAPI | REST endpoints and DTO validation are implemented. Generated OpenAPI documentation is not implemented. It remains an original proposal, not a claim of delivered functionality; adding it requires a separate explicit scope decision. |
| Expiring access tokens and rotating refresh tokens | Current authentication uses expiring access tokens, membership rechecks and session-version revocation, plus opt-in MFA. Rotating refresh tokens are not implemented. They remain an original proposal, not a claim of delivered functionality; adding a refresh-session lifecycle requires a separate explicit scope decision. |
| Project/task access | Organization and module permissions, independent review and work-item relationship/team validation are implemented. Finer project-membership read restrictions require an agreed access policy. |
| Production preparation | Build/audit/restore gates and [the release/recovery runbook](../operations/release-and-recovery-runbook.md) are implemented. Actual hosting, local installation and production acceptance remain separate. |

## Existing baseline
At the start of the modernization, the repository was a Vue 3 + Vite application using Vue Router, Pinia, Tailwind CSS and Axios. Preserve the existing project, Gantt/timeline, timesheet, access-control and PMO views. The initial modernization kept that frontend. The portal subsequently migrated to React and TypeScript.

## Original verified integration gaps
- `src/services/projectService.js` returns sample projects and simulates mutations.
- `src/services/dashboardService.js` returns hardcoded statistics.
- `src/views/modules/projects/reports/ReportsView.vue` is a placeholder.
- `src/App.vue` simulates user/role, leave and claim submissions.
- `src/api/axiosConfig.js` reads `VUE_APP_API_BASE_URL` rather than Vite's `VITE_API_BASE_URL`.
- Token keys differ between Axios (`auth_token` / `access_token`) and `authService.js` (`auth-token`).
- Sidebar links to `/analytics` but `src/main.js` does not register that route.
- No backend or database migration directory is present in the reviewed tree.

## Original target architecture
- Frontend: React + TypeScript with Vite and React Router; reusable design tokens/components, responsive and WCAG AA.
- Backend: NestJS + TypeScript, REST + OpenAPI, request validation and centralized error handling.
- Persistence: local PostgreSQL with Prisma migrations. No secrets committed.
- Auth: server-side password hashing, short-lived access tokens and rotating refresh tokens, permission guards.
- Tests: unit, API integration, migration checks and Playwright E2E.
- Development: isolated feature branches and pull requests; preserve existing main.

## Original phased delivery
1. Audit and stabilize frontend navigation, authentication and API configuration.
2. Define Framer design system and key screens: dashboard, projects, project detail, tasks, RAID, reports, resources, timeline, settings.
3. Implement design tokens and accessible shared UI primitives.
4. Add backend, database schema and migrations.
5. Replace mock services with real APIs; add audit logs, role checks and automated reports.
6. Test, document local setup and open PRs.

## Core relational entities
User, Organization, Membership, Role, Permission, Project, ProjectMember, Milestone, Task, TaskDependency, Risk, Issue, Decision, ActionItem, TimesheetEntry, StatusReport, ReportSnapshot, AuditEvent.

All tenant-owned rows require organization scoping. Project and task updates must check membership and role permissions. Reporting calculations should be reproducible from persisted source records.

## Local PostgreSQL
Use a dedicated development database and role. Store `DATABASE_URL` only in a gitignored environment file. Run migrations before seeding and keep schema evolution versioned.
