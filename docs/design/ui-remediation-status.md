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
