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

## Post-48 continuation: PR #50

- Exact first head `bec1d5d` passed four CI jobs (run 47491833276). Compared 55 matching screenshots with PR #48 (run 47489841137). Contact-sheet review found the intended shell/canvas/priority changes; the capture set lacks open/collapsed navigation states and most real routes. This is limited visual evidence, not acceptance.
- New route-compliance script adds real authenticated and public route captures in Chromium, Firefox and WebKit, keyboard shell checks, six accent colours, mobile widths, system/forced colours, and axe WCAG 2/2.1 A/AA checks. Findings are release blockers. The existing CSS gate also inventories unresolved declarations across all stylesheets. Neither the expanded suite nor its screenshots are accepted until the exact new commit has passed and been reviewed.
- All business/API behavior and authorization remain in scope for regression; no production data or deployment is changed.

### Automated visual inventory regression

For each PR the workflow selects the successful push run of the exact base SHA, retrieves its browser captures, compares the common PNG inventory and stores a pixel/dimension report. Missing base captures fail the check. New coverage is explicitly reported; pixel differences are not automatically approved or rejected by an arbitrary threshold. Stable seeded-project labels avoid random fixture IDs in screenshots. Human visual review of all material differences remains required. The base PR #48 did not capture all routes or popup states; those new captures establish coverage, not before/after equivalence.

### Repository-wide debt and accessibility remediation

The intermediate CI audit on `8d4d071` reported 465 findings across 582 screenshots (417 contrast rule instances, 24 detail-route overflow instances, 12 unsupported date-button required attributes and 12 notification-marker role instances). The contrast report repeatedly mixed theme foreground/background values; application-wide color transitions were removed and the audit now waits for computed theme/paint settling. Date required announcements use descriptions, notifications use a named indicator role, and detail page grids are bounded. The old login CSS was removed only after repository code searches returned no imports or uses of its unique classes; the live Login.tsx imports its own Login.css. Remaining shared visual literals were replaced with tokens; the release gate now requires zero CSS design debt. None of these corrections substitute for exact-head browser results.
