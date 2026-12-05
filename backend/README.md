# PMO Portal — NestJS API

Node 22, NestJS 11, Prisma 5 and PostgreSQL 16+. All protected endpoints require a JWT bearer token and perform organization membership rechecks. Local default `http://127.0.0.1:3000/api`, frontend origin `http://localhost:5174`.

## Setup

Copy `.env.example` to `.env` and configure database, secure JWT secret and two independent administrator identities. Run:

```powershell
npm install
npm run db:generate
npm run db:deploy
npm run db:seed
npm run build
npm run dev
```

Do not run `prisma db push` against a shared database. The seed is for local bootstrap and test environments; use two distinct administrator credentials to initialize separation of duties.

## REST endpoints

- Public: `GET /health`, `POST /auth/login`, `POST /auth/register`, `POST /auth/verify-email`, `POST /auth/resend-verification`, `POST /auth/request-password-reset`, `POST /auth/reset-password`.
- Auth: `POST /auth/logout` (revokes all existing tokens via sessionVersion). MFA uses authenticated status/enrollment/confirmation/disable routes under `/auth/mfa`; `POST /auth/mfa/complete` completes an eligible login challenge. See [MFA policy and recovery boundaries](../docs/qa/enterprise-security.md).
- Projects: `GET /projects`, `GET /projects/:id`, `GET /projects/summary`. Legacy direct POST/PATCH routes reject writes; submit `POST /reviews/operations` (`PROJECT_CREATE`) or `POST /reviews/projects` (status, health, name, client, description changes).
- Tasks: `GET /projects/:id/tasks`, write through `/reviews/operations` (`TASK_CREATE`, `TASK_UPDATE`).
- RAID: `GET /projects/:id/raid`, write through `/reviews/operations` (`RISK_CREATE`, `RISK_UPDATE`, `ISSUE_CREATE`, `ISSUE_UPDATE`, `ACTION_CREATE`, `ACTION_UPDATE`, `DECISION_CREATE`).
- Timesheets: `GET /projects/:id/timesheets`, write through `/reviews/operations` (`TIMESHEET_CREATE`).
- Reports: `GET /reports/portfolio`, `GET /reports/projects/:id`, `GET /reports/published`; maker submits `REPORT_PUBLISH` proposal; PMO/admin checker releases a snapshot.
- Leave: `GET /leave/mine`, `GET /leave/balances`, `GET /leave/team` (manager), `POST /leave` (including optional AM/PM half-day), `POST /leave/:id/cancel` (maker, pending only).
- Approvals: `GET /reviews`, `POST /reviews/operations`, `POST /reviews/projects`, `POST /reviews/:id/decision`. Queues opt into authorization-scoped cursor paging with `pageSize`, `cursor`, `scope` and `status`; legacy detail and pending-project consumers remain compatible.
- Private project drafts: `GET /projects/draft`, `PUT /projects/draft`; each authenticated user/organization has its own versioned draft. Stale writes conflict, clear retains a versioned tombstone, and submission clears only a matching saved version.
- Admin: `GET /admin/parameters`, `POST /admin/parameters/proposals`, `GET /admin/users`, `POST /admin/users/proposals`, `GET /admin/audit`. Restricted to ADMIN.

## Governance rules

A maker creates a pending ReviewRequest. Appropriate different checker approves/rejects/returns it. Approved effects are applied transactionally with the decision and audit event. Direct legacy source-mutation paths are disabled. Project and RAID updates use previously approved version checks. Membership role changes revoke existing JWTs. Leave revalidates overlap and entitlement when approved. Pending leave may be cancelled by its maker.

Account signup is an approval request: the admin checker activates an unverified account, then the owner must redeem a one-time emailed verification token before sign-in. Password recovery uses a separately purposed one-time token and revokes active JWTs. See `../docs/email-security.md` for mail provider configuration. Review APIs never return the pending password hash. The application supports organization-scoped role checks and user account lockout (5 failed attempts for 15 minutes), with shared PostgreSQL rate-limit buckets across API instances. Opt-in authenticator MFA binds enrollment and login challenges to the current session version; successful enable/disable revokes existing sessions. Authentication uses expiring access tokens and session-version revocation; rotating refresh tokens are not implemented.

## Development tests and limitations

GitHub Actions uses disposable PostgreSQL and `backend/test/integration.mjs`, `test/integrity.mjs` and `test/security.mjs` for cross-tenant isolation, approved project/task/RAID/timesheet/report lifecycles, leave balances, independent review, account enrollment, role controls, audit, session revocation, MFA, shared throttling, queue paging and private drafts. The restore drill compares table contents, constraints, indexes and migration status. Browser coverage and exact candidate/post-merge acceptance are recorded in [verification](../docs/qa/verification.md) and [PR #57 verification record](https://github.com/TheMelvern/ProjManage/pull/57).

Production acceptance remains separate: validate real email delivery, HTTPS, secrets and network configuration; agree privileged-MFA and independent recovery policies; define any additional project-access, HR accrual or delegated-approval rules; and complete manual accessibility, penetration/privacy, monitoring, staging and protected backup/restore review. The configured holiday list is implemented; country/state calendar imports and employment-date accrual are not inferred. No local or production deployment is performed by these CI checks.
