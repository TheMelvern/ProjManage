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
