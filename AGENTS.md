# Repository instructions

## Mandatory frontend design contract

Before modifying any frontend source, read [PMO Portal UI Design Ecosystem](docs/design/ui-design-ecosystem.md). It is the normative specification for all UI components, tokens, interaction states, layouts, themes, responsive behaviour and verification.

- Reuse the canonical shared primitives; remove conflicting legacy declarations at their source.
- Do not introduce module-specific visual tokens or unexplained overrides. Any design-contract change must update the specification and shared implementation together, with review.
- Verify real rendered default, hover, focus, selected, expanded, active, invalid, disabled and loading states, not only resting screenshots.
- Record route, role, theme, accent, viewport, assertions, screenshot comparison and any unverified coverage in the pull request.
- Preserve authorization, approval governance, data and existing functionality. Do not merge a failing or unverified change; do not deploy to production without explicit approval.
- Existing deviations are remediation work, not exemptions. Do not claim full UI conformance without evidence for the entire audit inventory.

## Astryx integration boundary

For Astryx integration, also read [frontend/ASTRYX.md](frontend/ASTRYX.md). Use its pinned public APIs and shared PMO adapters. The user-authorized shared Icon renderer and calendar components apply across the portal; the other Astryx component adapters remain confined to the Projects pilot. Do not replace the appearance owner or run upstream initialization over these instructions.

For any date field or calendar, also read [frontend/CALENDARS.md](frontend/CALENDARS.md). Reuse `SmartDatePicker` for date selection and `CalendarMonthView` with `useCalendarMonthView` for read-only event months. `frontend/src/styles/shared/calendar.css` is the single reusable owner for popup and month-grid visuals; `field-controls.css` retains trigger field states. Do not copy calendar CSS into modules or introduce another calendar implementation. Preserve each caller's date-only values, validation, range rules, timezone policy and approved-event semantics. Gantt and timeline data geometry remains owned by the scheduling components.
