# UI remediation evidence inventory

The normative contract is [UI Design Ecosystem](ui-design-ecosystem.md). This file maps the implemented verification to screen families and states; it does not replace that contract or certify every possible UI state.

## Acceptance record

The [PR #57 verification record](https://github.com/TheMelvern/ProjManage/pull/57) is the current acceptance ledger. It must identify the final candidate SHA, all seven job results, exact-base visual comparison, captures inspected, legacy PR #23/#51 disposition, and the post-merge main SHA/run. Earlier candidate `def334223052a5ab53db1f12c5596f1476e9ad58` passed [run 47507630030](https://github.com/TheMelvern/ProjManage/actions/runs/47507630030); that evidence applies only to that earlier revision. The expanded candidate requires its own results.

The old foundation status table is superseded by the inventory below. “Required gate” describes what CI must execute, not an assertion that an unrun candidate has passed.

## Required gate inventory

| Suite / boundary | Role, data and combinations | Assertions and evidence |
|---|---|---|
| Repository-wide CSS contract | All tracked frontend source; canonical token owners and explicit legacy aliases | Rejects undeclared palette and checked contract violations across the source inventory. Static checks supplement rendered evidence. |
| Shared reference: `design-system.mjs` | Actual Chromium, Firefox and WebKit; authenticated admin at `/admin/design-system`; synthetic examples without source writes. Light/dark × six accents at desktop; blue at tablet/390/320; system mode against both OS schemes. | Action/semantic contrast, field boundary/focus transfer, selected and hovered controls, expanded select/calendar, native controls, disabled/read-only behavior, keyboard dialog containment/dismissal and restored focus. Reduced-motion contexts and Chromium forced-color checks. Engine-prefixed captures preserve the variants. |
| Complete appearance matrix: `ui-routes.mjs` | 58 public/admin route and approved-workspace variants × 18 appearance/width cases = 1,044 required rows per actual engine. Twelve desktop theme/accent pairs, plus light/dark blue at 768/390/320. | Route identity and access, rendered control contrast/geometry and page overflow; resting-state captures and per-engine reports. Coverage totals must be verified from each report rather than inferred from the job name. |
| Route/accessibility and shell: `route-compliance.mjs` | Actual Chromium, Firefox and WebKit; public routes and admin fixtures; desktop/mobile light/dark, shell six-accent samples, approved sprint/hybrid views, mobile drawer at 768/390/320. | Automated axe WCAG 2/2.1 A/AA rules, route access, scroll-region keyboard reachability, shell/search/account/notification interaction, permission and request dialogs, nested calendar dismissal, drawer focus containment, and real profile appearance persistence. Reports name the route/state and referenced captures. |
| Business lifecycle: `smoke.mjs` | Chromium, even when invoked inside a differently named engine job; disposable admin/maker/checker/member fixtures. | Actual charter fields and validation, member selection, Agile/Waterfall/Hybrid planning, schedule controls, submission/independent approval, project/RAID/time/report/leave/claim/admin flows, permission editing, notifications and responsive navigation. This script is additional functional coverage, not a three-engine lifecycle claim. |
| Account and MFA | `auth-flow.mjs` uses Chromium with a mock mailbox; `mfa-flow.mjs` uses each actual engine and a dedicated disposable identity. | Signup, independent account approval, verification and reset; authenticator enrollment, challenge, recovery-code login and disable. MFA screenshots exclude setup secrets and recovery codes. |
| Operational queue/drafts: `operational-flow.mjs` | Each actual engine; dedicated maker/checker organization, 261 requests and independent fresh browser contexts. Desktop and 390 px mobile. | Older pending records, cursor continuation and exact counts; approved history; row-column geometry and page reflow; explicit private-draft save/load/clear and retained local form values. Desktop/mobile captures include the expanded and resumed draft. |
| Aggregate visual gate | Exact candidate versus the passing exact base tree | Requires complete reports/captures and all engine jobs; compares the matching prior inventory without silently dropping baseline captures. Visual inspection of intentional differences remains part of the PR acceptance record. |

## Screen-family mapping

| UI contract family | Implemented inspection and interaction coverage |
|---|---|
| Authentication | Seven public account routes in the appearance matrix; account success lifecycle, error/invalid-token public states and dedicated real-engine MFA flow. |
| Shell/navigation | Expanded/collapsed navigation, active route, workspace search/results, notifications/account menus, skip-to-content and trapped mobile drawer; palette and width variants above. |
| Workplace / My Work / portfolio / directory | Actual populated resting routes, metrics/control contrast and overflow; workplace shortcuts and navigation in the business lifecycle. |
| Project creation | Charter field focus/error associations, correction and first-invalid focus, team/member picker, method/approach states, draft persistence, planning views, schedule/list actions, review/submission and private workspace draft disclosure. |
| Project workspace | Approved Kanban/Waterfall/Hybrid info, time, capacity, analytics, backlog and applicable timeline/waterfall views; sprint/flow tabs and lifecycle/work-item/workflow-amendment interactions. |
| RAID / timesheets / reports | Lists and detail routes, form/submission/approval flows, status/filter controls, published report behavior, and named keyboard-reachable approved-time table. |
| People | Leave list/team calendar, leave request dialog and nested date control, claims and people setup routes, submission/approval behavior and HR policy navigation. |
| Administration | User/access and add-user dialogs, permission switches, role/parameter governance, audit and module-approval routes. Actual permissions and tenant boundaries also have API regressions. |
| Profile / notifications / shared system | Saved appearance and dismissal, account menu, notification preview/center, common reference controls and demo route; authenticator security settings and profile busy protection. |

## Coverage limits and follow-up ownership

These suites provide broad explicit fixtures and assertions, not the Cartesian product of every role, data shape and interaction state. The route matrix is primarily admin resting-state coverage. Business permissions are separately exercised in API and selected browser workflows; every custom role combined with every route/state has not been exhaustively inspected. Populated fixtures and selected empty, validation, error and busy states do not establish complete offline/network-failure or loading-state coverage.

Narrow-width reflow is tested; native browser 200% zoom and manual screen-reader behavior are not certified by a 320 px viewport or axe. Forced-color emulation and reduced-motion settings do not establish behavior across every OS accessibility configuration. No full WCAG 2.2 AA certification or universal portal-conformance claim is made.

Repository maintainers own targeted fixture/assertion additions when a change affects a state outside this inventory; the PR must identify the actual role, data, theme/accent/viewport and inspected evidence. Deployment owners separately own manual assistive-technology and target-environment acceptance in [the release runbook](../operations/release-and-recovery-runbook.md). These limits remain visible and do not waive the UI contract for future changes.

## Historical implementation evidence

The sections below preserve earlier milestones and failures. Their job counts, engine descriptions and candidate status apply to those revisions only; the current required inventory and acceptance record above supersede them.

## Module conformance branch

The foundation release (PR #48) passed all four jobs in run 47489841137; post-merge run 47490676444 passed. Module conformance work removes legacy palette declarations and rebuilds the public account layout, navigation and profile appearance controls. A new real-route Chromium matrix covers the active public routes, administration/people/delivery modules, approvals, detail routes and approved Agile/Waterfall/Hybrid workspace views. It records actual route, accent, theme, viewport, control contrast, geometry and overflow. The route matrix intentionally fails on findings; completion requires a clean result plus reviewed screenshots. Interaction-specific lifecycle tests remain separate. Do not treat resting-state route coverage as exhaustive verification of all modal, role and input states.

## PR #50 — complementary verification and accessibility

PR #49 independently merged as `f3cc21b93c2749909fb2bae05f74137a66721f4f` while PR #50 was under review. Its exact PR head `cee725fab014c47e7c494de016fe997ae8b073bc` passed four CI jobs (47492622014); the Chromium matrix reported 1,044 checks, 5,472 contract-control samples and zero findings (287 screenshots). The reconciliation uses the merged PR #49 module/auth/shell styling, preserving all its route checks, then applies only independent PR #50 enhancements: shell keyboard navigation, required-date descriptions, notification semantics, claims date control, sprint semantics, additional cross-browser/axe matrix, exact-base screenshot comparison and a zero-debt repository-wide CSS gate. The original PR #50 intermediate audit (`e6fd36a`, run 47492442427) had 465 findings, including mixed theme sampling, invalid ARIA and detail-page overflow. PR #49 fixed the shared transition and mobile detail geometry; the new date and notification fixes target the semantic findings. Generated fixture IDs must be normalized for screenshot comparison. Final merge requires exact reconciled-head CI, inspected evidence and zero remaining blockers. No production deployment or production data changes.

### Parallel release verification

The release workflow now isolates Chromium, Firefox and WebKit in independent ephemeral CI databases/runners. Each runs the unchanged functional lifecycle and the complete browser-specific accessibility and route matrix; Chromium additionally runs the established 1,044-check UI contract matrix. The aggregate `browser-e2e` job requires all three zero-finding reports and their referenced screenshots, the Chromium contract report, the exact passing main-base visual comparison, and success of every browser job. Reports and screenshots are merged into the canonical `pmo-browser-captures` artifact without engine collisions. The timesheet detail table now exposes a named focusable scroll region and has a keyboard focus assertion. The route audit navigates once per document and checks the live profile response, without disabling browser security. No CI failure is waived.

