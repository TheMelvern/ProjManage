# UI remediation tracking

The normative contract is [UI Design Ecosystem](ui-design-ecosystem.md). This file tracks evidence, not design requirements. No screen is complete until its actual route and states are verified.

| Scope | Implementation | Evidence required |
|---|---|---|
| Shared field/focus contract | First corrective batch committed | Computed style/keyboard tests, composite focus transfer |
| Shared action variants | First corrective batch committed | Real and legacy aliases across palettes, hover/pressed/disabled |
| Permission matrix | Theme and switch changes committed | Actual user/access dialog; every state and role |
| Authentication | Initial semantic/action corrections | Sign-in, signup, recovery, verification and errors |
| Component reference | Added | All six accents and themes; tablet/mobile/320; interactive states |
| CSS change gate | Added | Run and validate against base; legacy rules not grandfathered as compliant |
| Shell/navigation | Not fully audited | Expanded/collapsed/mobile, search, topbar, popups |
| Workplace/My Work, portfolio | Outstanding | All populated/empty/permission states |
| Project creation and workspace | Outstanding | All steps/views/modals, schedule, team, capacity, analytics |
| RAID, timesheets, reports | Outstanding | Tables/forms/status/filters/exports |
| Leave, claims, people setup | Outstanding | Forms, calendar, lists and approvals |
| Administration, profiles, notifications | Outstanding | User/role/permission editing, parameters, logs, review center, preferences |
| Full cross-browser and accessibility | Outstanding | Browser matrix, zoom, contrast, forced colours, reduced motion |
| Release | Not merged | Exact CI and inspected before/after evidence |

The reference route is authenticated and gated by the existing users-read capability. It uses synthetic local-only examples; no mutations are sent to the backend. This batch does not constitute full module redesign or conformance.

## Module conformance branch

The foundation release (PR #48) passed all four jobs in run 47489841137; post-merge run 47490676444 passed. Module conformance work removes legacy palette declarations and rebuilds the public account layout, navigation and profile appearance controls. A new real-route Chromium matrix covers the active public routes, administration/people/delivery modules, approvals, detail routes and approved Agile/Waterfall/Hybrid workspace views. It records actual route, accent, theme, viewport, control contrast, geometry and overflow. The route matrix intentionally fails on findings; completion requires a clean result plus reviewed screenshots. Interaction-specific lifecycle tests remain separate. Do not treat resting-state route coverage as exhaustive verification of all modal, role and input states.

## PR #50 — complementary verification and accessibility

PR #49 independently merged as `f3cc21b93c2749909fb2bae05f74137a66721f4f` while PR #50 was under review. Its exact PR head `cee725fab014c47e7c494de016fe997ae8b073bc` passed four CI jobs (47492622014); the Chromium matrix reported 1,044 checks, 5,472 contract-control samples and zero findings (287 screenshots). The reconciliation uses the merged PR #49 module/auth/shell styling, preserving all its route checks, then applies only independent PR #50 enhancements: shell keyboard navigation, required-date descriptions, notification semantics, claims date control, sprint semantics, additional cross-browser/axe matrix, exact-base screenshot comparison and a zero-debt repository-wide CSS gate. The original PR #50 intermediate audit (`e6fd36a`, run 47492442427) had 465 findings, including mixed theme sampling, invalid ARIA and detail-page overflow. PR #49 fixed the shared transition and mobile detail geometry; the new date and notification fixes target the semantic findings. Generated fixture IDs must be normalized for screenshot comparison. Final merge requires exact reconciled-head CI, inspected evidence and zero remaining blockers. No production deployment or production data changes.

### Parallel release verification

The release workflow now isolates Chromium, Firefox and WebKit in independent ephemeral CI databases/runners. Each runs the unchanged functional lifecycle and the complete browser-specific accessibility and route matrix; Chromium additionally runs the established 1,044-check UI contract matrix. The aggregate `browser-e2e` job requires all three zero-finding reports and their referenced screenshots, the Chromium contract report, the exact passing main-base visual comparison, and success of every browser job. Reports and screenshots are merged into the canonical `pmo-browser-captures` artifact without engine collisions. The timesheet detail table now exposes a named focusable scroll region and has a keyboard focus assertion. The route audit navigates once per document and checks the live profile response, without disabling browser security. No CI failure is waived.
