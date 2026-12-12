# Reusable PMO calendars

## Scope and ownership

Read [the normative UI design contract](../docs/design/ui-design-ecosystem.md), especially §7.8, and [the Astryx integration boundary](ASTRYX.md) before changing date or calendar UI. The user-authorized calendar work applies across the portal. It standardizes date selection and read-only event months while preserving each module's date rules, approval workflow and API behavior.

| Responsibility | Canonical owner |
|---|---|
| Controlled date-field facade, trigger semantics, lazy loading and popup placement/dismissal | `src/components/SmartDatePicker.tsx` |
| Selectable calendar and shared constraint evaluation | `src/components/astryx/PmoCalendarPopover.tsx` |
| Gregorian date-only validation, local today and display formatting | `src/components/calendarDate.ts` |
| Read-only month state and event-grid presentation | `src/components/CalendarMonthView.tsx` |
| Reusable calendar visuals and scoped public Astryx token aliases | `src/styles/shared/calendar.css` |
| Date-trigger fill, border, focus, expanded, invalid and disabled treatment | `src/styles/shared/field-controls.css` |
| Legacy stylesheet import compatibility only | `src/components/SmartDatePicker.css` |

Both shared components import `calendar.css` automatically. A future consumer imports the component and supplies data; it does not copy CSS, import the old stylesheet, install an Astryx theme provider or build another calendar. Module CSS may control the field's placement and the page's summary/agenda layout. Shared calendar geometry, surfaces, typography, day states, navigation and event-marker styling stay in the canonical stylesheet.

The integration uses the pinned Astryx **0.7.19** public APIs. [Pinned source](https://github.com/meta/astryx/tree/cb7f3988b6e1b49e2b9aa4baad81bf7626568099) is the compatibility reference; the live [useCalendarConstraints guide](https://astryx.atmeta.com/components/useCalendarConstraints) may describe a newer release. Do not replace these shared owners with a current-main example without checking the pinned API.

## Adding a date field

Use a controlled `SmartDatePicker` with an explicit visible label, stable ID and accessible name. Empty selection is the empty string.

```tsx
import { useState } from 'react';
import { SmartDatePicker } from '../../../components/SmartDatePicker';

export function OptionalDateField() {
  const [dueDate, setDueDate] = useState('');
  return <div>
    <label htmlFor="example-due-date">Due date</label>
    <SmartDatePicker
      id="example-due-date"
      ariaLabel="Due date"
      modelValue={dueDate}
      onChange={setDueDate}
    />
  </div>;
}
```

The import path varies with the consumer's location. Use the existing shared field layout and `FieldError`/field-error helpers for real forms. The facade intentionally does not expose module styling or upstream Calendar props.

| Prop | Contract |
|---|---|
| `modelValue?: string` | Controlled Gregorian `YYYY-MM-DD` value; defaults to `''`. An invalid nonempty value is retained visibly and marks the trigger invalid. |
| `onChange: (value: string) => void` | Receives the selected date, or `''` from optional Clear. The caller owns state and persistence. |
| `id?: string` | ID of the actual trigger button; associate a visible label and errors with it. |
| `ariaLabel?: string` | Explicit accessible field name. Defaults exist, but business fields should supply their actual label. |
| `min?: string`, `max?: string` | Inclusive date-only bounds. Omit or use an empty string when that side is unbounded. |
| `dateConstraints?: ReadonlyArray<CalendarDateConstraint>` | Optional predicates; each receives a local `Date` and returns true to allow it. All supplied rules must allow a date. |
| `required?: boolean` | Adds the required description and disables Clear. It does not provide browser form constraint validation. |
| `disabled?: boolean` | Disables the native button and closes an open popup. |
| `aria-invalid?: boolean` | Consumer validation state, combined with the facade's invalid-date check. |
| `aria-describedby?: string` | Space-separated helper/error IDs; the facade preserves them and adds its required description when needed. |

There is no `readOnly`, `name`, native date-input or range-picker API. Render a labelled value when a date is informational. Submit the caller's controlled state through the existing application workflow.

### Validation and paired dates

The trigger is a button. Neither `required` nor `min`/`max` replaces the caller's explicit submit validation. Keep errors associated with the trigger, reject missing or out-of-range values before submitting, and focus the first invalid field. Existing business/API validation remains authoritative.

For a start/end pair, retain its established directional rules. For example, the existing end-date rule can be expressed as:

```tsx
<SmartDatePicker
  id="end-date"
  ariaLabel="End date"
  modelValue={endDate}
  min={startDate}
  required
  aria-invalid={Boolean(endError)}
  aria-describedby={endError ? 'end-date-error' : undefined}
  onChange={setEndDate}
/>
```

The surrounding form must still check that both dates are valid, that required values exist and that the end is not before the start. A reciprocal bound on the start may be appropriate for a filter such as Audit Log, but must not be added to another workflow merely for visual consistency.

Changing a bound or predicate never silently rewrites the selected value. A previously selected date can become unavailable; keep it visible and let the caller report/correct it. The popup moves to a usable month and recovers focus when bounds move. Invalid bound strings or reversed bounds fail closed with “Date limits are unavailable.” rather than opening an unrestricted calendar.

### Optional domain constraints

`CalendarDateConstraint` is exported from `calendarDate.ts`:

```tsx
import { useMemo } from 'react';
import { localCalendarDate, type CalendarDateConstraint } from '../../../components/calendarDate';

const dateConstraints = useMemo<ReadonlyArray<CalendarDateConstraint>>(
  () => [date => !unavailableDates.has(localCalendarDate(date))],
  [unavailableDates],
);
```

Pass this array to `SmartDatePicker` only when the caller's existing domain rules require those dates to be unavailable. Keep predicate state immutable/stable, and use local calendar accessors or `localCalendarDate(date)`, not `toISOString().slice(0, 10)`, to inspect the date passed by the calendar.

There is no global weekend or holiday restriction. Leave endpoints, for example, can span nonworking dates while the existing working-day calculation counts only eligible days. Do not convert a working-day counting rule into a blanket prohibition on selecting endpoints. The reference's Monday-closure predicate is demonstration data only.

### Date-only and timezone behavior

`isCalendarDate` validates the exact `YYYY-MM-DD` form and real Gregorian month lengths/leap years. Field state remains a date, never a timestamp. `localCalendarDate()` reads the browser's local year, month and day for Today. `displayCalendarDate` uses an en-GB day/short-month/year display; its UTC formatting frame preserves the original date instead of converting the field value to another timezone.

Existing callers have different date boundaries and API serialization rules. The shared picker does not change them, adopt organization-timezone settings or reinterpret historical values. Preserve those policies at the consumer/API boundary and test dates near timezone/day boundaries when changing them deliberately.

## Popup behavior and reusable CSS

The facade starts one cached dynamic import of `PmoCalendarPopover.tsx` when an enabled field opens. It renders the resolved component through explicit loading state, keeping the JavaScript/CSS boundary deferred without a Suspense retry delay. Closing, disabling or unmounting a field cancels that field's load observer so late resolution cannot reopen it or steal focus; the shared import remains reusable. An active import failure reaches the existing route error boundary. That owner imports the distributed core component CSS and public `Calendar`, `useCalendarConstraints`, Calendar utilities and internationalization APIs. It uses an en-GB Gregorian calendar with Monday-first, fixed six-row month layout. It does not import Neutral theme CSS or mount `PmoAstryxProvider`.

The popup is a named native top-layer popover with dialog semantics. DOM ancestry is retained so PMO appearance and a parent dialog's context remain intact. Loading has an announced status and a busy popup; the calendar establishes focus once ready. Escape closes the nearest calendar first and restores its trigger, as does selection. Outside pointer interaction or focus moving outside closes it while leaving the new target's focus intact. A disabled trigger cannot open it. Today uses the same min/max/predicate checks as day selection.

`.pmo-calendar-scope` maps only the public Astryx variables needed for the calendar to canonical PMO surface, foreground, accent, semantic, spacing, type and focus tokens. It never changes `html[data-theme]` or `html[data-accent]`. The Projects theme mapping remains separately owned by its adapter.

| Calendar rule | Shared treatment |
|---|---|
| Preferred picker width | 20rem, clamped to the visual viewport |
| Viewport gutter / anchor gap | `--pmo-space-4` / `--pmo-space-2` (16px / 8px) |
| Dense picker target / cell | `--pmo-control-compact` / `--pmo-control-medium` (32px / 36px) |
| Boundary and today marker | 1px, with selected/today/focus remaining distinguishable |
| Full-radius picker day | Scoped 9999px public full-radius alias |
| Hover / pressed overlay | Current text colour mixed at 5% / 10%, rather than a fixed light/dark shade |
| Selected date | Solid PMO accent with on-accent foreground, retained while hovered |
| Event cell | Content-bearing cell with shared spacing/minimum height; never the picker's 32px target |
| Forced colours | System-colour boundaries and meaningful today/event markers; verify actual rendering |
| Trigger states | Existing `field-controls.css` owner, not a second calendar border/focus implementation |

The 32px/36px picker geometry is the documented dense-grid exception in the design contract, not a new default for ordinary controls. Preserve keyboard alternatives and spacing, and verify narrow mobile, zoom/reflow and coarse-pointer behavior. The popup prefers below the trigger, flips above when necessary and clamps within visual-viewport gutters; constrained height scrolls inside the popup. Its placement updates on anchor/popup resize and viewport scroll/resize.

Do not add module overrides for `.date-popover`, `.astryx-calendar`, calendar navigation/day states or `.pmo-calendar-*`. Correct a shared visual defect in `calendar.css` and test the affected consumers. Do not use `!important`, another theme provider or import order to hide a conflicting owner.

## Adding a read-only event month

Use one `useCalendarMonthView()` instance for the displayed month, related summaries and the view. The hook wraps released public `useCalendarNavigation` and `useCalendarDays`. It initializes to the browser-local month, uses Gregorian dates, Monday-first headings and a fixed 42-cell/six-week grid. It does not require a theme provider.

```tsx
import { CalendarMonthView, useCalendarMonthView } from '../../../components/CalendarMonthView';

export function EventMonth({ events }: { events: Array<{ id: string; date: string; label: string }> }) {
  const calendar = useCalendarMonthView();
  return <CalendarMonthView
    calendar={calendar}
    ariaLabel="Monthly event calendar"
    renderDay={day => day.isOutside ? null : events
      .filter(event => event.date === day.iso)
      .map(event => <span key={event.id} className="pmo-calendar-event" title={event.label}>
        <span className="pmo-calendar-event-label">{event.label}</span>
      </span>)}
  />;
}
```

`CalendarMonthView` props are `calendar`, `ariaLabel`, `renderDay`, optional `actions` (such as a shared Refresh button), optional `children` (status content), `showGrid` (default true) and `scrollClassName` (composition hook). The returned hook model includes `baseMonth`, `monthYearLabel`, `navigateMonth`, `days`, `weeks` and `dayNames`. Derive a current month's date keys with `calendar.days.filter(day => !day.isOutside).map(day => day.iso)`; do not create a second month state or reparse those keys as UTC timestamps.

The shared view owns the toolbar, month announcement, Previous/Next month buttons, named focusable local scroll region and read-only table roles. Dates are cells with `time` labels, not selection buttons. Event content uses `pmo-calendar-event`, optional `pmo-calendar-event-avatar`, `pmo-calendar-event-label` and `pmo-calendar-event-more`; their styling stays shared. The frame is layout-neutral so the page can supply its existing card.

Team Availability retains its approved event data, full labels, AM/PM session details, overlap/conflict counts and monthly summaries. The API's `workingDates` array remains authoritative even when empty. It shows up to three event markers plus a remaining count per day, and its agenda preserves readable details. At widths up to 600px, the month grid is hidden and the agenda remains; at wider widths any necessary horizontal scrolling belongs to the named local region. Calendar day size must not compress these content cells.

The reusable view does not turn a schedule into a picker. DHTMLX Gantt bars, sprint/epic timelines, milestones, capacity summaries and weekly timesheet ledgers retain their domain data geometry. Public-holiday policy text is configuration input, not another visual date picker.

## Consumer inventory and preserved rules

The standardized source has **15 business date fields plus four reference fixtures: 19 SmartDatePicker usages**. The table identifies existing rules to preserve, not a new global validation policy.

| Consumer under `src/views/modules/` | Fields | Preserved behavior |
|---|---:|---|
| `administration/AuditLog.tsx` | 2 | Optional From/To filters; reciprocal max/min; clearing and local-day filtering remain supported. |
| `projects/ProjectCreate.tsx` | 3 | Required planned start, optional planned end with min=start, required scheduled-task start. A predecessor disables manual task start; finish dates and duration rules stay derived. |
| `people/ClaimsWorkspace.tsx` | 1 | Required expense date, existing UTC-today maximum and explicit missing/future-date submit checks. |
| `people/LeaveTracker.tsx` | 2 | Required start/end, end min=start, reverse/range guards, AM/PM rules, working-day/holiday counts, balance, overlap and independent approval. |
| `projects/ProjectHub.tsx` | 2 | Optional start/due fields shared by create/edit; due cannot precede start; existing item-type visibility and API conversion/clear semantics. |
| `projects/ProjectWorkspace.tsx` | 1 | Optional task due date in a nested dialog; disabled while offline/busy; existing proposal workflow. |
| `projects/ResourceCapacity.tsx` | 1 | Week selector accepts a date; existing Monday/Sunday normalization and previous/next-week behavior; caller retains its current empty-value handling. |
| `projects/SprintBacklog.tsx` | 2 | Optional sprint start/end, end min=start and reverse-range validation; existing date-only API semantics. |
| `projects/TimesheetWorkspace.tsx` | 1 | Required work date, browser-local today maximum, offline/busy disabled state and existing API future-date/serialization checks. |
| `administration/DesignSystem.tsx` | 4 | Optional, required, disabled and custom-constraint synthetic examples; dynamic narrow/wide/moved bounds preserve current selection. |

The scheduled-task editor already checks `taskFieldErrors` when Done is activated and again for every timeline item before the project advances/submits. A missing/unparseable `taskStart` blocks completion, shows the associated error and receives focus. Preserve both guards when editing that consumer; the former native `required` attribute was not its only validation.

Team Availability is a separate read-only month/agenda consumer. Existing range fields remain pairs of single-date controls; this integration does not introduce a new range-picker workflow or change approved records.

## Verification and delivery

The design reference contains Preview planned date, Required bounded date, Disabled planned date and Monday closure date. Controls move bounds later within the month, widen them, move them into January and restore the original bounds. Use these fixtures to test optional Clear, required Clear disabled, native disabled, custom blocked dates, inclusive boundaries, retained out-of-range values and focus/month recovery. Synthetic examples do not persist data and do not replace real consumer coverage.

Required evidence includes:

- Real keyboard navigation, month changes, selected/hovered/today/focused distinctions, disabled dates, required/error association, loading and focus recovery.
- Escape/outside/focus dismissal, nested calendar-before-parent dismissal, trigger focus restoration and safe popup placement at 1440, 768, 390 and 320px, including constrained height and reflow.
- Existing business flows: Project creation and scheduled-task validation/derived dates, Audit Log reciprocal filters, Claims dates, Leave calculations/approval, sprint dates and the nested Projects task form.
- Team Availability's seven columns/42 read-only cells, month navigation, approved-event/session/conflict preservation and mobile agenda.
- Light/dark with every accent, system appearance, reduced motion and forced colours, plus global controls/icons/native-search behavior before and after lazy core CSS loads.

Keep all seven CI jobs, all 58 routes × 18 appearance cases (1,044 checks per engine), the existing 25-minute per-engine budget and exact-source screenshot provenance. Shared tests belong in the existing design-system, smoke and route-compliance suites; do not replace full-route coverage with reference-only checks.

Measure the popup dependency boundary as well as startup and Projects. The bundle report retains existing fields and adds `calendarPopup`, `calendarPopupAdditional`, `projectWorkspaceWithCalendarPopup` and `calendarPopupAfterProjectWorkspaceAdditional`. These deduplicated static JS/CSS closures show the popup cost before and after Projects; [ASTRYX.md](ASTRYX.md) defines their evidence and limits. Further dynamic chunks, non-JS/CSS assets and runtime/network performance are not part of those closure estimates.

Record the exact candidate, CI run, assertions, screenshots/manual review, bundle deltas and any unverified coverage in the draft PR. This guide defines the reusable implementation contract; it does not claim that a calendar candidate has passed verification. Keep the PR unmerged until the complete current evidence is reviewed. Production deployment and live-database changes remain outside this work.
