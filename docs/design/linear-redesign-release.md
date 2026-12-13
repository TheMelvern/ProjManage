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
| Protected password validation exposed only a global message without field association, focus recovery or edit clearing | ProfileManagementModal password form | Real mismatch, current-password/new-password rejection, corrected field state, pending-input guards and single submission |
| Protected password credential-validation 401 cleared an otherwise valid session | Exact axios change-password response handling | Both real validation messages retain the authenticated form; successful change revokes a second context, whose genuine profile guard 401 still clears credentials and redirects |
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

## Intermediate acceptance checkpoint — d2c23b05

The second full review binds head d2c23b05478b1476c6a7928d13c723c5efbd53b0
to the same base 5b973adc5b707b2e185514d6055944bf6954960e and source run
https://github.com/TheMelvern/ProjManage/actions/runs/48955649620.
Its seven verification jobs passed. The separate reader run
https://github.com/TheMelvern/ProjManage/actions/runs/48955649678 delivered
770 specialized panels from 696 source states, in addition to the 64 core
comparison sheets. Reader delivery alone did not establish design acceptance.

The actual per-panel reviews reconcile exactly to 64 core sheets and 770
specialized panels: 834 unique inspected entries, zero missing and zero duplicate.
The accompanying d2 review ledgers record each observation and source binding;
the supplemental analytics cross-review is not counted twice.
That candidate is not accepted for merge: its green automated results did not
catch the following visible defects or the rejected native-zoom image evidence.
The next candidate must pass fresh execution and actual screenshot inspection.

| Actual finding | Bounded correction | Required new evidence |
|---|---|---|
| Timesheets project selector compresses its selected name at 390px | Shared narrow filter label takes the complete row | 390px/320px selected-label geometry and light/dark captures |
| Consumed invitation displays reset-link wording | Invitation-only presentation mapping for the exact shared server message | Real consumed-link response and four appearances |
| Native 200% browser zoom produces six blank and eight cropped screenshots | Unclipped CDP compositor capture retains actual browser zoom | All 14 physical-viewport images, pixel/content/focused-target proof and actual review |
| Detail RAID categories and submission actions retain legacy geometry | Existing ActionButton with original pressed/submit/callback semantics | Native 1440px/390px/320px targets, keyboard states and real amendment editor |
| Detail navigation links, ProjectHub submission links and read-only metric cards retain obsolete control/card skins | Shared pmo-control links; card radius on metric articles; remove superseded owner CSS | Actual navigation target and metric-corner checks, unchanged destinations |
| User permission words split Disabled/Limited across lines | Intrinsic permission column width and canonical switch-label gap; preserve local horizontal scrolling | Complete measured vertical and horizontal dialog tiles in both themes at 1440px/390px/320px |
| Users at 320px split ordinary names midword | Full-width identity row, then status and unchanged full-size actions | Real populated names and status/action nonoverlap |
| Workflow amendment checkbox captions fall under inputs | Keep native-option labels out of the generic grid-label selector | Actual same-row caption geometry and required Hybrid Task/Milestone state |
| Capacity heading Available splits midword | Shared table headings wrap at word boundaries; body-data wrapping remains | Actual narrow heading geometry and named keyboard-scroll region |
| Quick-view and project review show singular counts with plural nouns | Conditional task/member presentation only | Actual one-task quick view and existing project review captures |
| Mobile planning Search clips to Sea | One complete search row in the existing responsive filter owner; remove superseded declarations | Actual placeholder fit, canonical 44px search shell and filter controls |
| Mobile burndown labels scale to about 6px | Responsive SVG coordinate width with the established caption token | Actual screen-transform text size, containment, overlap and narrow captures |
| Recorded approval Event/Unit values split COMPLETE/points | Intrinsic unbroken short semantic columns inside the existing local scroll region | Actual unchanged approval event/unit values and complete word geometry |

The mobile work-item composer also requires measured scroll coverage: its original
resting image shows the top of the body but does not establish acceptance of the
lower fields and submission action. Additional real scroll views must overlap,
cover the complete measured body, retain the empty draft and restore close/focus
behavior without submitting any work item.

The protected password eight-state verification described below is added because
a resting blank modal did not establish validation, busy, session-revocation or
reauthentication coverage. The exact credential-validation 401 exception remains
restricted to the two protected-change-password controller messages; unrelated
authentication failures continue to sign out.

The d2 checkpoint retains 1,571 paired and zero missing captures, with 717 added
captures; its separate pilot retains 108 paired, zero missing and 51 added.
The native browser suites each report 1,044 matrix checks and 291 route captures
without automated findings. These passing counts do not override the actual
visual defects above.

## Failed diagnostic checkpoint — 7289eb71

Source run https://github.com/TheMelvern/ProjManage/actions/runs/48959742815
and reader run https://github.com/TheMelvern/ProjManage/actions/runs/48959742834
bind head 7289eb71bfaa1b8e850f54dd0ec62865a7aa8c47 to the same base.
This candidate is not accepted. Build, dependency audit and disposable backend
integrity passed; browser verification failed, and the reader correctly rejected
final acceptance despite delivering all 22 diagnostic chunks.

The full regression inventory retained 765 paired captures but reported 806
missing after the smoke fixture lifecycle stopped; 803 additions do not replace
those missing states. The core 64-sheet gate therefore did not emit a valid final
comparison set. The separate pilot retained 108 pairs, zero missing and 51 additions.
No capture baseline or acceptance threshold is relaxed.

| Verified finding or blocked evidence | Correction and required proof |
|---|---|
| Native workflow caption still falls below its checkbox | The active shared PremiumComposeDialog grid-label selector also needs to exclude native-option labels. Keep the strict same-row geometry check and record its actual screenshot before asserting. |
| User-access capture starts while native horizontal keyboard scrolling is still moving | Wait for actual native scroll stability, return focus without scrolling, and seek each measured tile. Retain the one-pixel position tolerance and overlapping no-gap coverage. |
| Downstream approved RAID and onboarding fixtures are absent after the smoke abort | Restore the original real independent lifecycle by fixing the upstream layout. Do not inject replacement approvals or skip missing routes. |
| Firefox route and protected-password pages crash | Preserve the first operation error through route cleanup and record the precise held-request phase. A complete fresh Firefox pass is required; the crash is not waived. |
| Native 200% Project Create footer covers the focused Planned start field | Remove the obsolete fixed-footer and stale create-grid padding/offset rules. Keep all pixel proof and add actual DOM occlusion checks after writing the diagnostic image. |
| Native 200% notification focus outline clips the top viewport edge | Add canonical outline clearance in the shared shell owner, retaining the existing focus ring and touch-target tokens. Verify the complete outline is visible. |
| Held protected-password submit has no visible progress and loses selected Security-tab styling while disabled | Use canonical loading feedback and stable action dimensions; preserve selected styling independently of disabled state. Verify the actual held POST, single submission, real revocation and reauthentication again in every native engine. |
| Remaining standalone navigation and project-submission links retain local control geometry | Reuse the shared action contract for the actual links, preserving hrefs. Check native target and keyboard geometry, plus six real pending-review success appearances from the existing charter submission. |

Actual targeted diagnosis inspected the seven available native-zoom panels, all
56 protected-password panels, and 20 composer/Detail panels. Separate per-panel
ledgers retain exact filenames, hashes and provenance; cross-reviews are not
additional unique images. These diagnostic views cannot establish final release
acceptance or complete the missing 14-state native-zoom inventory.

The original runtime comparator passed all 18 paired samples with no errors.
Entry gzip was 183,393 bytes versus 242,255 on base; the Projects closure was
428,522, calendar-before-Projects 319,184 and combined closure 441,608 bytes.
This diagnostic runtime evidence remains separate from the failed overall gate.
The next candidate requires fresh runtime results, all seven source jobs,
complete screenshot inventories and actual final image inspection.

## Firefox crash correction and final evidence continuity

The 90d0a122 diagnostic source run
https://github.com/TheMelvern/ProjManage/actions/runs/48961983529
completed Chromium and WebKit successfully but reproduced two Firefox content
process crashes. The route failed while reading the permission-table headers;
the protected password flow failed while checking disabled fields after its one
real POST was intercepted. The preserved first errors and process stderr show
signal 11 in separate browser child processes. Cleanup errors were secondary.
The 1ddf02f7 follow-up retained those Firefox failures while correcting the
password action's accessible name to match its visible busy caption.

This matches the documented Playwright/Firefox ARIA reflection regression:
https://github.com/microsoft/playwright/issues/43967. The locked 1.65.1 harness
uses affected Firefox build 1572. The published stable 1.66.0 release carries
Firefox build 1586 and the corresponding cached-ARIA null guard in
https://github.com/microsoft/playwright/blob/v1.66.0/browser_patches/firefox/patches/bootstrap.diff.
That source evidence supports a bounded harness correction; it does not itself
establish a passing application run.

The new Playwright version is pinned to exactly 1.66.0. GitHub Actions generated
both package files from the exact 1ddf02f7 source using Node 22, package-lock-only
and ignore-scripts. Run
https://github.com/TheMelvern/ProjManage/actions/runs/48963263735
emitted complete bounded file parts with SHA-256 digests. The generated bytes
were independently reconstructed and hash-checked, and the complete parsed diff
changes only the root Playwright development dependency and the Playwright/core
lock entries. No production dependency, backend, schema, browser assertion or
acceptance threshold changes. The committed provenance record retains the
generator source, run, job and exact file hashes.

The runtime report's audited source version/link changes in the same tree as
the real dependency update. Both production builds are still measured with the
same installed browser in one job; the comparator retains its exact environment,
browser version, run and fixture assertions. Historical runtimes are not treated
as a controlled comparison across browser versions. Fresh complete native and
runtime execution is required on the corrected source.

Review metadata now also records the SHA-256 of each original candidate and
baseline PNG, separately from its labelled JPEG. Every numbered panel shares
its original source image digest. This supports post-merge comparison against
the actually inspected accepted images: only identical original PNG bytes may
inherit that exact inspection; a missing or changed hash requires actual review.
Canvas rendering, image inventory, JPEG validation, baseline requirements,
transport receipts and all acceptance thresholds remain unchanged.

## Final fixture corrections and remaining actual review

Source run https://github.com/TheMelvern/ProjManage/actions/runs/48963556074
binds head 1ddf79d6a2244767af8df7a1f5645ac3748a3628 to the unchanged base.
Its Firefox 1586 process passes the former ARIA crash points. The complete
terminal log contains no SIGSEGV or signal 11, and the actual authenticator,
protected-password validation, held submission, revocation and reauthentication
lifecycle passes with all 17 native MFA captures. This does not accept the run:
the public-account mailbox listener fails with EADDRINUSE on
127.0.0.1:39222 before any browser launch, and the later route test then selects
an all-grants user instead of a mixed-permission fixture. The six strict
mixed-state assertions and their downstream coverage errors remain failures.

The next correction configures the disposable mailbox on port 25252 in both
Actions jobs, derives both fixture listeners from MAIL_API_URL, makes bind errors
explicit, and guarantees listener cleanup even if another cleanup operation fails. It selects the existing independently approved Role
Test Member through the actual directory UI, restores the prior search, and
retains the required real grants and denials. Coverage metadata labels the expected
subject/content difference from the historical first-row Browser fixture; its
original before images remain intact. It does not create substitute
approvals, alter permissions, retry a failed suite into a pass, or weaken the
mixed-state assertion. Fresh complete execution is required.

The targeted actual review of failed source 90d0a122 reconciles 75 unique views:
eight core sheets and 67 specialized panels, with zero duplicate entries.
These diagnostic reviews do not represent inspection of all 64 core sheets or
all 966 specialized panels from that source. Per-image ledgers record exact
filenames, source identity, hashes, observations and excluded masked areas.
They confirm the corrected native zoom, busy-password, navigation, charter
success and analytics states while exposing two further issues:

- The access table's full-width permission values leave workflow names with
  one-character intrinsic widths. The existing first-column owner now keeps
  individual workflow words intact and retains the local horizontal scroll
  region. Geometry checks cover each actual word and its icon in every row;
  all permission columns, status labels, targets and measured tiles remain.
- The workflow-amendment image shows its upper fields but leaves Board,
  Timeline and Team unseen. Measured overlapping body views now cover every
  actual caption, summary, legend and field, preserve the original image,
  restore draft/focus/scroll state, and retain the real independent submission.

The final exact candidate still requires all seven source jobs, the complete
regression inventory, actual inspection of all 64 core sheets and every emitted
specialized panel, followed by expected-head merge and full main verification.

## Resumed final acceptance corrections

The resumed inspection remains bound to candidate 2ff330d3a6a7f1575a3d476770a5582e01ca9fe3,
source run https://github.com/TheMelvern/ProjManage/actions/runs/48965146654 and
reader run https://github.com/TheMelvern/ProjManage/actions/runs/48965146643.
All seven source jobs and the reader passed. The image inventory contains 64 core
sheets and 967 specialized panels from 889 source states. The core inspection
completed, while specialized inspection and reconciliation continue. These
counts and green execution are not final release acceptance.

Actual review found the one-item analytics caption still saying "executable
items", enabled project-wizard navigation retaining a 9px control radius, and
the 320px member search placeholder clipping its final word. The corrections
use singular/plural presentation for the analytics count, the existing shared
action-height and control-radius tokens for the wizard, and a concise "Search
members" hint with the unchanged accessible name and filtering logic. The
obsolete competing wizard radius declaration is removed at its owner. Data,
formulas, stage guards and approval behavior are unchanged. The old 40px CSS
minimum was a source concern; no unmeasured narrow rendered height is claimed.

The existing native member lifecycle retains its original selection, role,
removal, popup-boundary and Escape checks. Its extension navigates actual
Project info, Workflow and Review stages using a disposable private draft,
measures all three controls, verifies disabled/current versus enabled stages,
uses Tab/Enter on earlier steps, and verifies project/date/member-role
preservation and zero domain writes. Two actual focused wizard captures across
three widths, two themes and three engines require 36 new images; the source
inventory explicitly requires every appearance and both states. The member
hint also receives an actual text-width check. Prepared checks require fresh
Actions execution and actual image inspection before acceptance.

Review checkpoints are persisted on the separate
[evidence branch](https://github.com/TheMelvern/ProjManage/tree/evidence/pr58-final-design-acceptance).
This keeps the final tested application head unchanged when completing the
acceptance ledger. Inspection may carry between candidates only where both
original baseline and candidate PNG hashes are identical; every changed,
missing or new source image requires actual inspection. Historical defects
remain recorded with the exact source that exposed them.

## Failed resumed verification — 386893bc

Candidate 386893bc826fceac473104fbc0ccd47e6648655c is not accepted.
[Run 483](https://github.com/TheMelvern/ProjManage/actions/runs/49074895512)
passed build, dependency audit, disposable database integrity, Chromium and
Firefox. WebKit failed the existing 20-second page network-idle guard after its
first light desktop member/wizard lifecycle. That lifecycle rendered both new
wizard views and passed its geometry, keyboard, preserved-draft and no-write
assertions. Later navigation failures produced 27 route findings and 82 missing
source images. The aggregate correctly failed; diagnostic images and a passing
runtime comparator do not override that failure.

The next bounded correction batch addresses findings from actual 2ff330d3 image
review: shared one-item summaries use the singular noun based on the unchanged
total; the portfolio health helper says "projects" because its unchanged real
API denominator includes every status, while the separate Active metric keeps
its existing status filter; the narrow project example becomes "e.g. Customer
portal"; and the organization-name hint becomes "Ask your administrator" while
its explicit field label and signup behavior remain unchanged. The portfolio
assertion independently checks the live projects response against the displayed
health denominator and the separate Active count. The shared summary retains
all seven caller meanings, filtering, live-region and focus behavior.

To identify the WebKit failure, route compliance now tracks bounded request
metadata before navigation and reports whether the unchanged 20-second wait
failed before old-document teardown or after destination navigation. Diagnostics
record pathnames, methods, resource types, status and durations; they omit
headers, bodies, query strings and fragments. Both waits, all required captures
and assertions remain unchanged, and the original failure is rethrown. This
instrumentation is not a claimed fix; a fresh exact-source run must expose or
clear the blocker before release acceptance.

## Failed diagnostic verification — f16baaf7

[Run 484](https://github.com/TheMelvern/ProjManage/actions/runs/49076739775)
binds f16baaf7acbde8f9e774444fdaf66e11460b8e00 to the unchanged exact base.
Build, dependency audit, disposable database integrity and the complete Firefox
job passed. Chromium's business lifecycle received an API 500 during independent
TASK_UPDATE approval of the story "Verify an email address" from Sprint 2 to
Backlog. The UI proposal had been submitted and shown as pending. No failed
approval is retried or accepted. The runner did not retain the underlying server
exception, so its cause is not established from that run.

WebKit's ten new diagnostics all identify the old-document wait before teardown.
Every snapshot has zero observed active requests; the first is 21,131 ms after
the last request completion and the last is 201,904 ms after it. The Google
Fonts stylesheet and all five observed font requests completed successfully
before the first failure. An outstanding font request is therefore not supported
as the timeout cause. The exact internal Playwright lifecycle event sequence was
not captured. Pinned Playwright source distinguishes cached frame lifecycle from
fresh request observation; those are not interchangeable evidence.

The next navigation correction changes only the obsolete-page teardown boundary:
all observed requests must terminate and remain quiet for at least 500 ms, within
the existing 20-second deadline. An uncapped active-request set, monotonic quiet
time and close/crash/timer cleanup support that condition. Destination native
network-idle, authenticated profile, rendered-content, font, state and capture
guards remain unchanged. Each native engine must hold one real authenticated
read-only profile request longer than the quiet interval, prove the guard cannot
resolve while it is held, continue the real response, and observe a complete
500 ms after requestfinished. No response is fabricated and no domain data is
written by this proof. Fresh execution is required before accepting the change.

The actual f16baaf7 diagnostic review inspected 38 targeted panels. Twelve
Chromium/Firefox Workflow-focus images show the lazy "Loading schedule"
placeholder, and the eight narrow Review-focus views do not expose their lower
member row and footer. These are incomplete ready-state and body evidence.
The capture now waits for the real Gantt container and rendered nonempty timeline
scale, with the loading fallback absent. It retains all 36 primary focused wizard
screenshots. Measured Workflow/Review overflow requires additional overlapping
actual document-scroll views through the form bottom and unobscured footer.
Stable layout, real scroll positions, no unseen middle band and absence of
unaccounted nested vertical scrollers are required; exact scroll and keyboard
focus are restored before the original navigation assertions. Each necessary
companion is inventoried exactly once. Native geometry, draft/date/member
preservation and no-domain-write guards remain. No responsive-hidden toolbar
control is used as a readiness prerequisite.
The same diagnostic review confirmed complete narrow Portfolio wording,
project-name example, member-search hint and organization-name hint.
[The diagnostic image ledger and request trace](https://github.com/TheMelvern/ProjManage/tree/9d8768cff8075cf7837e6f20f3a2d858650de661/docs/design/evidence)
remain explicitly failed-source evidence.

The approval regression reproduces the actual UI's changed-field payload,
values: {sprintNumber: null}, while preserving the existing five-point estimate.
It verifies unchanged approved data while pending, a separate maker and checker,
exact approved field preservation, and a real restore to Sprint 2 before the
pre-existing five-to-zero-point test. Failure diagnostics add only bounded,
allowlisted exception classes/codes, fixed transaction/constraint facts, numeric
timing, parsed backend stack metadata and whitelisted task/version state.
Raw server lines, arbitrary messages, payloads, collections and credential
material are never emitted. Required self-tests include arrays, nested objects,
a read tail beginning inside a private-key block, environment values, retained
error evidence and the output byte cap. The decision is never retried, and its
original failure remains a failure.
Production approval logic is unchanged. These additions require fresh execution
and do not establish the cause or repair of the earlier unexplained API 500.

The complete historical 2ff330d3 review now reconciles 64 core sheets and 967
specialized panels: 1,031 actually inspected unique images, zero missing or
duplicate entries, and zero original PNG/JPEG metadata mismatches. Detailed
records, exact masks/scroll evidence and unresolved finding dispositions are in
[immutable review evidence](https://github.com/TheMelvern/ProjManage/tree/42ba7a63b386791c720fc7055c27dc4e8b2f9022/docs/design/evidence).
This does not accept f16baaf7. Its failed run emitted 942 diagnostic specialized
panels but no core comparison sheets, because required representative UI-audit
captures were missing. A complete passing final-source inventory remains required.


## Submission receipt regression correction — 1f7dfc1f

[Run 485](https://github.com/TheMelvern/ProjManage/actions/runs/49079435091)
failed the new backend regression before its decision request. The test read
`proposed.values` directly from the POST submission receipt, but the actual
endpoint returns only `id`, `kind` and `status`. This is a test response-shape
error, not evidence of an application approval defect or the earlier API 500.

The correction reads the saved request through the existing authenticated
`GET /reviews?id=...` endpoint. It requires exactly one matching request in
PENDING state before asserting the exact partial payload and source version.
The organization and maker visibility guards remain in force. Full approved
task immutability while pending, independent-checker approval, five-point and
other-field preservation, an approved restoration to Sprint 2 and the retained
five-to-zero regression are unchanged. Production API/DTO logic is unchanged.
Both root and an independent source reviewer checked the actual POST receipt,
authorized GET, response mapping and retained assertions. The correction still
requires a fresh complete exact-source Actions run; source review is not runtime
or visual acceptance.


## Remaining compact-surface ownership — bb5231d6

Review of the now-visible Workflow/Review content identified two additional
active source owners outside the documented geometry scale: the planning-status
chips used 5px radius and the Review identity/count inset used 8px. The normative
ecosystem maps both passive status and compact inset roles to 4px. The identity
inset sits inside the full Review panel; the surrounding panel retains 12px.
Root and an independent reviewer checked the actual TSX roles, module rules,
all shared CSS imports and the applicable documents and found no override or
documented exception. This is a verified source-contract gap, not a claim that
old screenshots independently measured the exact corner radius.

The bounded correction replaces only those two literals with the existing
`--pmo-radius-status` token at their original owners. The native stage inspection
requires both actual planning-status spans or the single Review identity inset,
nonzero rendered dimensions and all four computed corners at the independent
canonical 4px value. The measurements remain in the stage evidence. All primary
and required body captures, draft/date/member preservation, keyboard/scroll
restoration and no-domain-write checks remain unchanged. Exact new-source
execution and actual Workflow/Review image inspection are required; bb5231d6
is not accepted for merge with these source-contract findings open.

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

The protected Change password inventory adds exactly eight states: blank,
mismatch, current-invalid, new-invalid, valid, busy, signed-out and
old-password-rejected. Each has four required Chromium appearances (32 primary
images), with an additional actual bottom view for every measured scrolling
modal body (at most 24 extra images, 56 total). The
`chromium-profile-password-redacted-` captures are included by the existing
Chromium specialized-image selection. Bounds are measured before masking; top
and bottom must cover the complete body, and an unseen middle band fails the
inventory rather than being accepted. Only populated password input rectangles
are masked. Their complete contents and borders are excluded from pixel
acceptance; exact selectors, dimensions, field state and scroll positions are
recorded. Blank controls and the surrounding actual interface remain visible.

All three native engines exercise the dedicated authenticator fixture after its
real disable/login lifecycle: client mismatch and correction, both real protected
credential-validation 401 responses, a held real POST with disabled fields and
stable action dimensions, and duplicate-submit prevention. Success retains the
server's 201 response and forces sign-out; the old password is rejected and the
new password authenticates. A second context authenticated before the change is
revoked by the actual session-version increment. Its subsequent profile guard
401 must still clear local credentials and redirect. No responses, tokens or
protected-account screens are fabricated, and no shared pilot/admin credentials
are changed. These new checks require the final exact candidate Actions run;
prepared source does not establish a pass.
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
The d2 native-zoom DOM assertions passed, but all 14 of its actual screenshots
were rejected as blank or cropped. The repaired capture uses the browser's
unclipped compositor viewport, checks physical pixel dimensions against actual
CSS viewport/DPR, and verifies painted page and focused-target pixels. These
checks supplement actual inspection; they cannot substitute for it.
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
