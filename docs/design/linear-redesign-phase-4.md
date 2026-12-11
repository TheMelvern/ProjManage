# Phase 4A — shared working controls and feedback
Status: candidate, acceptance pending.

Baseline 7a61aa375327ad8f683d82ae4e9d37aff5cc3445. [Run 48334129916](https://github.com/TheMelvern/ProjManage/actions/runs/48334129916) build, backend and dependency checks passed, all browser jobs failed; Chromium log verified auth heading 22px vs contract 26px. Auth-layout now consumes the auth-specific heading token instead of signed-in page token; existing regression remains strict.

## Implemented
- Shared 36px desktop action/field heights, 6px control corners, 12px dialog corners, canonical padding, 44px narrow/coarse targets. Authentication and standard Astryx Projects controls retain 44px. Existing module-specific geometry is not yet fully migrated.
- Legacy pmo-control delegates to shared ActionButton presentation; SmartSelect row and placement respect the field token. Search, inputs, date triggers and calendar styling continue through shared owners; no calendar behavior changes.
- Compose and error dialog visual restraint, compact header/body/footer, no decorative blur, preserved existing keyboard behavior.
- Shared EmptyState removes decorative illustration, uses meaningful semantic icon and compact feedback.css; interactive design-system reference and assertions.

## Remaining
Exact-commit build/browser/visual checks, actual screenshot review, complete icon-family comparison and shell acceptance remain pending. Phase 4B still covers comprehensive control inventory, loading, toast, popover, tooltip, status badges, native form variants and module-specific legacy overrides. Phases 5–11 remain pending. No backend/database/dependency changes or production deployment.

## Phase 4B shared-component implementation (candidate; acceptance pending)
- Geometry-only revision 106c27a passed all 1,044 appearance rows per engine (3,132 total, zero findings) in run 48813725106. The remaining Astryx pilot system-theme assertion expected the previous palette; 95e38b3 corrects the independent values, retaining field-to-token checks. Full exact-candidate acceptance is separate.
- 588863b centralizes legacy record-state badges, semantic feedback, loading/skeleton, unread marker and caller-controlled toast. Notification Center consumes the real loading/error components; badges retain health, approval and RAID severity meaning.
- 3df9d41 centralizes shell notification, search, quick-create and account popup surfaces and adds real desktop/narrow notification assertions. Existing opening, focus, permissions and dismissal remain caller-owned.
- 1572951 gives FilterSummary a single reusable stylesheet, native reference labels shared hit targets, planning cards shared state presentation and approval queues shared feedback. Removal/clear, decision rules and radio values remain unchanged.
- The tooltip increment adds a viewport-bounded native top-layer description with focus, hover, hover transfer and Escape, plus actual shell-guide use and reference checks. No blanket replacement of existing native titles or upstream Astryx internal tooltips.
- New automated assertions and screenshots cover rendered semantic pairs, toast dismissal, filter removal/focus, planning selection, reduced-motion loading and actual notification/tooltip states. Exact-source CI and actual screenshot review are required. Legacy native permission variants, module-specific feedback/selection/tooltip consumers, alternate icon comparison and all Phases 5–11 still require systematic review. No backend, dependency or database changes.

## Loading-preview regression remediation

Run [451](https://github.com/TheMelvern/ProjManage/actions/runs/48815465477) Chromium passed the full design-contract matrix but route compliance timed out on desktop and mobile `/admin/design-system`: the permanent demonstration used the same live `role=status` Loading announcement as real asynchronous records, correctly keeping the existing readiness gate closed. The reference now uses a non-announcing example (`announce=false`); live loading remains the default and the test readiness condition is unchanged. The reference assertion checks this distinction. Exact-head CI still required.

## Native permission controls and feedback migration
User access and role access now use the shared switch geometry, palette, checked/disabled state and focus owner. Removed competing role-switch CSS, checked-disabled opacity override, custom access status and role toast CSS. Existing role feedback timeout, permission relationships, changeset and submission behavior are retained. Actual add-user route tests exercise keyboard draft toggling, independent focus, state fill, track size and full label hit target on desktop and mobile; cancel remains the only action. User directory feedback consumes the shared primitive. CI and screenshot review still required.

## Operational module feedback migration
Leave Records, Leave request, Claims, Timesheets, RAID and Parameters now use shared inline notices and live loading states. Retired local message/notice palettes; ledger retains only layout spacing. Retry balances stays the original action, rendered outside the live announcement by the new optional action slot. Returned-request guidance remains static. No changes to submission, balance calculation, export, permission or approval behavior. Exact-head verification required.

## Project, workplace and security feedback
Project directory/quick view, project detail, portfolio, report and approved snapshot loading/errors, My Work, Workplace and authenticator settings adopt shared feedback. Retry and snapshot links retain their original handlers and destinations outside the announcement. Independent submission and approval, account security and loading guards remain unchanged. Firefox permission regression in run 48818291611 used programmatic focus immediately after pointer input; candidate 47f4f3c requires actual Tab traversal, :focus-visible, and the 2px ring/offset before accepting keyboard activation. Exact-head CI decides whether further implementation repair is needed.

## Profile and security control remediation
Removed the global compatibility selector that forced all profile buttons to solid accent, along with competing profile field overrides. Shared ActionButton now owns secondary, primary, tertiary, danger and pressed states in Profile and MFA; the actual account forms retain their handlers, busy/disabled guards, recovery-code acknowledgement and session revocation. Shared notices replace local feedback, and the overlay uses the unblurred scrim. Header, footer, identity panels and field labels use canonical geometry. Added actual profile field palette/radius, scrim and distinct selection assertions to existing appearance-persistence verification. No changes to credential logic or API calls. Exact-head and actual dialog screenshot review required.
