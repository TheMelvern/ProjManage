# Final design acceptance and release closure

This record defines the final acceptance work for PR #58. The PR body records the
exact accepted candidate, Actions run, inspection result and post-merge run.
A prepared change or a historical green run is not release acceptance.

## Starting evidence

Candidate aa751ba3947d6932c03b6718d114fa3b156dbe21, base
5b973adc5b707b2e185514d6055944bf6954960e; run
https://github.com/TheMelvern/ProjManage/actions/runs/48826423371 passed all seven jobs.

All 64 actual before/after sheets emitted by that run were inspected: Workplace,
My Work, Portfolio, Projects, Create project, RAID, Timesheets, Reports, Leave,
Team Leave Calendar, Claims, Users, Parameters, Audit, Notifications and Login,
each in light/dark at 1440px and 390px. Their JPEG metadata matched the source
SHAs and every log-transport chunk was present. The full original captures and
pixel reports remain authoritative. The complete inventory had 1,571 paired,
zero missing and 366 added captures; the separate pilot had 108 paired,
zero missing and 51 added captures.

The inspection confirmed these concrete defects:

| Finding | Remediation owner | Verification |
|---|---|---|
| Approved badge split mid-word beside a long My Work request on mobile | Personal queue composition in workplace-layout.css | Real populated row text geometry, no overlap, 390px/320px, both themes |
| RAID standalone Project label gained a 130px vertical flex basis | Reusable filter toolbar in filter-controls.css | Actual label-to-field gap/alignment and mobile target |
| Users default status truncated and local row/refresh actions stayed 32/34px on mobile | ActionButton and directory layout | Actual action dimensions, selected label fit and responsive screenshots |
| Audit search squeezed beside a date field | Shared narrow filter composition | Actual full-row search width and existing reciprocal date constraints |
| Create project page card used floating-overlay elevation | ProjectCreate.css | Actual computed panel radius/shadow and wizard screenshots |
| Team agenda displayed 1 records | TeamAvailability.tsx | Singular/plural presentation; unchanged approved absence data |
| Public password mismatch lacked field association and focus | Signup and AccountAccess | Real mismatch, correction and focus/error association |
| Public asynchronous forms did not expose busy state | Login, Signup and AccountAccess | Actual request hold, aria-busy, disabled submit and duplicate prevention |
| Cancelling MFA unmounted the focused button without moving focus to the replacement form | Login focus lifecycle | Real keyboard cancellation from a rejected challenge, cleared error/password/busy state, email focus and clean reauthentication |
| Recovery acknowledgement trapped Shift+Tab away from the copyable code textarea | ProfileManagementModal focus trap | Actual native textarea/checkbox/Done traversal; acknowledgement and disabled-close guards retained |
| Reopening a new invitation/reset token retained the preceding route result | AccountAccess token transition | Actual stale/consumed link, fresh empty credentials and recovered form |
| Member picker and selected-chip remove controls retained 30px/22px targets | ProjectCreate compact action composition | Canonical 32px desktop and 44px narrow/coarse minimum targets; actual selection/removal/restoration and popup/selected-state captures |
| Desktop member picker extended below the viewport; entry focus was not explicit | ProjectCreate native popover placement | Actual top-layer flip/clamp, visual viewport bounds, search entry/Escape restoration, three native engines |
| RAID native actions retained local styles outside the canonical action contract | ActionButton with existing RAID callbacks and selection | Original workflow plus full route control geometry and pressed-state review |
| Selected active work, sprint, flow, access, team and add-entry panels retained incompatible radii | Their actual shared/module surface owner | Visible four-corner measurements and actual specialized captures; coverage records distinguish absent optional surfaces |

The Bootstrap icon decision retains the user's requested library, its original
licensed geometry and existing semantic mappings. Final visual acceptance must
review its actual shell, reference, status and interactive states. A second icon
library is not introduced as a prerequisite for this release.

## Phase 5 — data patterns

Shared table/metric, status, local scroll and numeric alignment patterns remain
the canonical implementation. The final matrix covers populated and empty
directory/portfolio/report/leave/time/administrative routes, project details,
planning, capacity, analytics, sorting/filtering/paging and permission states.
Fixture counts and formulas are not changed to improve screenshots.

The final source inventory covers 39 module/shared portfolio TSX files and 20
native table declarations in 16 owners. Every declaration uses the shared table
base; the two declarations in the retained RolePermissions editor are not routed
(the current user-access interface imports only its status/type helpers).
The shared table base now supplies tabular numerals for date/time columns as well
as numeric values; column alignment remains explicit. Recorded approval history
is opened through its actual keyboard disclosure using the completed sprint from
the real maker/checker lifecycle, then checked and captured in light/dark at
1440px and 390px in each native engine. Closed analytics views do not establish
coverage of that separate history table.

## Phase 6 — module acceptance

The 64 resting sheets are supplemented by every emitted Chromium specialized
state selected in prepare-specialized-review.mjs: real dialogs, public account
lifecycles, profile, shell overlays/drawers, planning wizard, member picker,
sprint/flow/queue/timeline, capacity, analytics, approval details, calendars and
feedback. Focused cross-browser suites and the entire matching screenshot
inventory are retained. The public account inventory explicitly requires 35 states x four appearances
(140 Chromium images), including password visibility and remembered-email
persistence. Native MFA challenge/cancellation requires four states x four
appearances in three engines plus the three preserved legacy views (51 images).
The security setup, pending enrollment, unchecked/checked recovery acknowledgement
and enabled summary also receive 20 required Chromium appearance views, plus
actual bottom views for measured internal scrolling. The actual setup-key input
and recovery textarea are masked without changing their DOM values. Their entire
masked rectangles are excluded from pixel acceptance; unmasked layout/overflow,
accessibility and native keyboard/copy access are verified separately. Current
source has no provisioning QR graphic. The exact scroll and redaction geometry
is retained with the state manifest.
Added states without a historical screenshot are explicitly labelled
candidate-only, never assigned an invented baseline.
Tall images are divided into readable panels, not reduced to illegible thumbnails.
The original aggregate emits the 64 core sheets; specialized JPEGs are retained
as an artifact and transported by a separate read-only Actions workflow in bounded
log chunks. It binds the exact source run/attempt/artifact/head/base, validates
image dimensions and SHA-256 hashes, and reconciles one receipt per chunk with
complete, unique image coverage. Its final gate also requires all seven original
jobs and a complete regression inventory. Delivery receipts are not visual
acceptance; each actual panel still requires inspection. Failed-source images can
be exposed for diagnosis, but cannot make the helper gate pass.

## Phase 7 — CSS ownership

shell.css owns application chrome previously distributed across app.css,
adaptive-premium.css, product-design.css and workplace-layout.css. Rule
specificity and media branches are preserved while superseded declarations are
removed. app.css retains only document reset/foundation. Filter toolbar
composition moves to filter-controls.css; SmartSelect structure moves to
field-controls.css. Obsolete legacy pmo-control/select skins are removed in
favor of canonical action/field owners. Project creation removes verified
superseded declarations and keeps popup elevation only on actual popups.
Shell-specific typography moves from typography.css to the shell owner, retaining
its effective sizes. Composite search fields move to field-controls.css. The
follow-up cleanup removes 73 proven shadowed shell declarations and 13 empty
rules, along with nine superseded shell typography rules. Generic filters retain
layout only; their field/action skins come from the shared control owners.
Member action/utility artwork uses the canonical icon owner and official expanded-state pair, replacing local 18px/14px/12px SVG sizing. A source guard prevents shell/select/search/type ownership from drifting back.
The guard is not a claim that every possible CSS redundancy has been eliminated.

## Phases 8–9 — responsive and accessibility acceptance

Retain 58 routes x 18 appearance combinations x 3 native engines, six accents,
light/dark/system, 1440/768/390/320 CSS viewports, reduced motion and applicable
forced colors, keyboard focus, popup/drawer containment, error association,
disabled/read-only/loading and independent selected/hover/expanded states.

The existing 720px equivalent viewport test remains accurately labelled.
release-zoom.mjs additionally sets and verifies actual native Chromium 200%
browser zoom through a temporary CI extension, confirming changed CSS viewport
and DPR. It exercises login, workplace, directory, creation, real dialog/calendar
and keyboard access. design-system.mjs independently doubles actual text tokens
in Chromium/Firefox/WebKit, checks clipping/focus and restores original values.
Automated axe coverage includes WCAG 2.2 AA tags. These results are automated
and visual release evidence, not a claim of formal accessibility certification.

## Phase 10 — runtime and integrity

The exact baseline and candidate production builds are measured with the same
browser, runner and immutable approved fixture. Three samples of six scenarios
cover cold Workplace/Projects, first calendar before and after Projects, and
reopen. The after-Projects case must retain the same document and loaded modules.
Reports include readiness, interaction paint, FCP/LCP, first-input delay, layout
shift, long tasks and actual preview resource bytes. Calendar interaction timing
is armed before trusted pointer input and recorded inside the browser at visible
popup/day readiness, cleared busy state and two stable animation frames. The
original automation observation is retained separately with signed polling
overhead; both builds use the same probes and all timestamp arithmetic is checked.
The pinned Playwright locator backoff can overshoot a render, so its observation
time must not be relabelled as the browser's paint time. Broad engineering smoke
ceilings and material regression checks are explicit in compare-runtime.mjs;
they are not a production SLA or an invented prior product budget.

Run 476 on f9f8f404 was correctly blocked by the unchanged first-open regression
guard after all three native browser jobs passed. Source review found the pinned
React Suspense fallback retry throttle in the lazy Calendar loading path. The
shared facade now uses one cached dynamic import that starts only when an enabled
field opens, retaining deferred JS/CSS and explicit loading. Closing, disabling or
unmounting cancels that field's observer; failures still reach the route boundary.
An isolated held-chunk test checks announced loading, Escape, no late reopening or
focus theft, one cached request and focus on reopening in all three native engines.
Source and bundle guards retain the exact deferred boundary and historical base
recognition. New measurements must pass the original thresholds before acceptance.

Static gzip bundle closures remain separate evidence. At the initial candidate,
entry gzip was 183,081 bytes versus 242,255 on base; initial+Projects was 428,610,
calendar-before-Projects 318,724 and combined Projects+calendar 441,691. The
additional lazy dependency cost must be reported alongside the lower entry cost.

Backend routes, Prisma schema/migrations and production data are not changed.
The retained disposable PostgreSQL gate applies committed migrations, integration,
36 named integrity cases, five security suites and backup/restore verification
(24 table digests, 62 constraints, 64 indexes at the starting run). Native browser
tests retain independent maker/checker decisions, pending versus approved data,
permission restrictions, MFA and resumable private drafts.

## Phase 11 — release gate

1. Full seven-job verification passes on the exact final PR head and exact base.
2. All 64 comparison sheets and specialized state panels are actually inspected;
   every confirmed defect is repaired and recaptured.
3. Source/CSS, responsive, accessibility, performance, permission, independent
   approval and disposable database evidence is complete and no required failure
   is waived.
4. Record exact source/run/evidence and the assessed bundle/runtime tradeoff in
   the PR. Mark ready and merge with an expected-head SHA only after acceptance.
5. Verify merged main using the same complete workflow; check its source tree
   against the accepted candidate and inspect any differing visual evidence.
   The workflow now retains exact-base visual comparisons for main pushes too.
   Independent suites continue collecting evidence after a different suite fails,
   only when their own source/fixture/preview prerequisites pass. Failures still
   fail the engine and the retained aggregate all-engine gate; no continue-on-error
   is used.

No production deployment, production database access, approval bypass, disabled
test, rebaselining of missing screenshots, or local checkout is part of closure.
