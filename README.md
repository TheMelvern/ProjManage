# PMO Portal

Framer-aligned project-management workspace, implementing the [PMO Framer design](https://framer.com/projects/STom7jCmgSh7YkuQlZOB) with **React + TypeScript frontend with Vite, NestJS API, Prisma and PostgreSQL**. Unlike Framer's static prototype, app modules read/write persisted records through authenticated API endpoints.

## Modules

| Module | URL (React Router hash routes) | Function |
|---|---|---|
| Sign In / Sign Up | `/#/login`, `/#/signup` | JWT sign-in, independent approval and email verification |
| Portfolio | `/#/portfolio` | Live project health, progress, risks and priorities |
| Projects & Tasks | `/#/projects` | Project creation and updates, tasks, status proposals |
| RAID | `/#/raid` | Risks, issues, decisions, actions |
| Timesheets | `/#/timesheets` | Staff effort proposals and approved time history |
| Executive Reports | `/#/reports` | Live KPIs, independently approved report snapshots and CSV export |
| Leave Tracker | `/#/leave` | Annual/medical/other requests, balances, half-day support, pending cancellation |
| Team Calendar / Records | `/#/leave/team`, `/#/leave/records` | Approved absences, own leave history and export |
| Approval Center | `/#/approvals` | Independently approve/reject/return changes; no self-approval |
| Administration | `/#/admin/parameters`, `/#/admin/users`, `/#/admin/audit` | Reviewed organization parameters, role proposals, audit trails |
| Connected Workflows | `/#/workflows` | Cross-module navigation and data lifecycle |
| Notification Center | `/#/notifications` | User-private pending approval and checker decision notifications |

Project, RAID, timesheet and report detail subpages are under `/#/projects/detail`, `/#/raid/detail`, `/#/timesheets/detail`, `/#/reports/detail`. Modules use responsive navigation and user profile avatar/role badges.

## Local setup (Node.js 22 LTS recommended, PostgreSQL)

1. Create the PostgreSQL database and restricted login. Choose your own secure DB password.
2. In `backend/`, copy `.env.example` to `.env`; configure `DATABASE_URL`, a unique 32+ character `JWT_SECRET`, and independent `BOOTSTRAP_ADMIN_EMAIL`/`PASSWORD` and `BOOTSTRAP_REVIEWER_EMAIL`/`PASSWORD`. The second administrator lets a fresh installation operate maker–checker role and policy changes without self-approval.
3. Open PowerShell in the repo's `backend` folder:

```powershell
npm ci
npm run db:generate
npm run db:deploy
npm run db:seed
npm run dev
```

`npm run build` and `npm run dev` now regenerate Prisma Client from `backend/prisma/schema.prisma` automatically before compiling or starting the API. After pulling schema changes, run `npm run db:deploy` against the configured database before starting the updated service. `npm run db:generate` can also be used explicitly to refresh the generated types.

If the Nest watcher reports `Cannot find module 'dist/main'` despite zero TypeScript errors, stop it, remove `backend/dist` and any `tsconfig.tsbuildinfo` cache, and run `npm run build`. Confirm `backend/dist/main.js` exists before using `npm run start` or `npm run dev`. Use Node.js 22 LTS for parity with CI; Node.js 24 is not the tested runtime for this project.

4. In another terminal:

```powershell
cd frontend
npm ci
Copy-Item .env.example .env.local
npm run dev
```

5. Open **http://localhost:5174**. API default is `http://127.0.0.1:3000/api`. Set `frontend/.env.local` `VITE_USE_LIVE_API=true` and `VITE_API_BASE_URL=http://127.0.0.1:3000/api`. Frontend route history uses `#/`.

**Important:** To activate account approvals and password recovery, configure transactional email in `backend/.env`. See [email verification and recovery](docs/email-security.md).

**Important:** New source changes use a two-stage process: maker submission → independent checker approval → persisted effect and audit. The maker's proposal is not the approved record. Invite/signup requests likewise cannot authenticate until approval.

## Modernized delivery workspace

- Create Agile, Waterfall or Hybrid charters; choose sprint, epic, flow or flexible planning for Agile work. Existing approved projects preserve their stored configuration.
- Configure work types, lifecycle labels, estimate units and planning views. Changes to approved projects require maker-checker review and cannot invalidate existing estimates or active sprint units.
- Rank work, drag approved board items to propose status changes, assign active team members and inspect weekly capacity with approved leave, holidays and time entries.
- Analytics starts recording at approved sprint and work-item events. Legacy history is not synthesized. Velocity reports units separately; cycle time uses observed starts and completions.
- Delivery and leave approval queues expose elapsed calendar-day SLAs; the default is three days, configurable through approved parameters. These indicators are not scheduled email reminders and never approve a request automatically.

## Verification and deployment

GitHub Actions is the verification environment for this work. All seven jobs must pass for the exact candidate: frontend typecheck/build and repository-wide UI contract, full frontend/backend dependency audits, PostgreSQL migration/integration/integrity/security and restore checks, three browser-engine jobs, and aggregate visual verification. Chromium, Firefox and WebKit each run the design reference, complete route appearance matrix, route/accessibility interactions, MFA and operational queue/draft suites; legacy business and email lifecycle scripts provide additional Chromium coverage. See [verification and coverage limits](docs/qa/verification.md), [Framer parity map](docs/framer-parity-implementation.md), [release and recovery runbook](docs/operations/release-and-recovery-runbook.md), and [PR #57 verification record](https://github.com/TheMelvern/ProjManage/pull/57) for the exact candidate, reviewed captures and post-merge result.

**Scope boundary:** The implemented application includes email verification/recovery, opt-in authenticator MFA, shared PostgreSQL rate limiting, organization-scoped permissions, configured holiday handling, persistent in-app notifications, approval SLAs, private workspace drafts and paginated approval queues. CI exercises synthetic records and disposable PostgreSQL; it does not verify the user's local installation or production environment. A public launch still requires real mail delivery, HTTPS and secret management, agreed access/MFA/recovery and HR policies, complete manual accessibility review, monitoring, protected offsite backups and staging/restore/security acceptance. Automatic deployment remains disabled. The governed expense-claim workflow is active; the retired mock-only claims, invoice and wiki implementations remain recoverable through Git history.


## Adaptive Premium appearance

The app supports **System**, **Light**, and **Dark** modes and six accent colors (Blue, Graphite, Purple, Teal, Green, Rose). Each authenticated user can open the sidebar account menu and choose **Manage profile → Appearance**. Selections preview immediately, and **Save appearance** persists them through `PATCH /api/profile/appearance` to the user's account. Unsaved preview changes are rolled back when the dialog closes. Saved settings restore after sign-in or refresh, and follow the device theme when System is selected. Project health, risk, and validation colors remain semantic rather than being repainted by the selected accent.

To upgrade a local installation after pulling this change, run the usual database migration and Prisma generation before restarting the API:

```powershell
cd backend
npm run db:deploy
npm run db:generate
npm run build
npm run dev
```

The navigation labels the existing administrator configuration entry **Parameters**; maker–checker approvals remain available as tabs within each module. **Manage profile** and **Sign out** are in the sidebar account menu. Workspace search is in the sidebar; recent notifications are in the topbar.

## Frontend design governance

The [PMO Portal UI Design Ecosystem](docs/design/ui-design-ecosystem.md) is the mandatory design and interaction contract for all frontend work. Follow its component, theme and verification requirements; report unverified screens and states explicitly.
