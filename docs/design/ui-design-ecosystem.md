# PMO Portal UI Design Ecosystem

**Specification:** 1.3 | **Status:** Normative target and acceptance standard  
**Scope:** Every PMO Portal frontend route, shared component, modal, popup, responsive layout and appearance mode.  
**Design direction:** restrained, enterprise-grade, Linear-inspired operational workspace; clear hierarchy, calm surfaces, precise interactions and efficient project delivery.  
**Ownership:** The design ecosystem is a product contract, not optional styling guidance.

> A screen is not design-complete merely because it uses shared variables or passes a functional test. Its actual rendered states must satisfy this specification. Legacy implementation differences are defects to remediate, not precedents to copy.

## 1. Governing principles

- MUST reuse shared design primitives before introducing a new component. Equivalent actions and fields MUST look and behave equivalently across modules.
- MUST preserve functionality, authorization, project data, independent approvals and all meaningful empty/error/loading states. Visual design never changes business rules.
- MUST keep hover, keyboard focus, selection, expanded state, pressed state, validation, loading and disabled state independent. An inactive control MUST NOT look focused.
- MUST support light, dark and system themes and all supported accent colours. Semantic states do not change meaning when the user changes accent.
- MUST NOT invent a local colour palette, font size, control size, shadow, corner radius, icon convention or form treatment simply to finish a page.
- MUST NOT conceal an inconsistency with a new module-level override or unexplained !important declaration.
- A documented, approved exception is required for a genuinely different component (for example, a Gantt cell or compact table action). An exception defines its reason, token mapping, responsive behaviour and tests.

## 2. Design-system ownership

| Layer | Canonical owner | Responsibility |
|---|---|---|
| Foundation | frontend/src/styles/shared/tokens.css | Geometry, typography, spacing, timing and sizing |
| Theme | frontend/src/styles/shared/themes.css | Light/dark surfaces, text, accent, borders and semantic colour pairs |
| Typography | frontend/src/styles/shared/typography.css | Role-based text hierarchy |
| Actions | frontend/src/components/ActionButton.tsx and ActionButton.css | Action variants, sizes and states |
| View controls | frontend/src/styles/shared/view-controls.css | Shared underline and segmented button navigation, selection/hover/disabled and responsive hit targets |
| Fields and interaction | frontend/src/styles/shared/field-controls.css | Common field, focus, validation, SmartSelect structure, native option and selection-card treatment, including date triggers |
| Filters | frontend/src/components/FilterSummary.tsx and frontend/src/styles/shared/filter-controls.css | Toolbar composition, field labels, removable filters, clear action, result count and responsive targets |
| Feedback | frontend/src/components/Feedback.tsx and frontend/src/styles/shared/feedback.css | Status badges, loading/skeleton, inline feedback, unread marker and caller-controlled toast |
| Floating surfaces | frontend/src/styles/shared/overlays.css and frontend/src/components/Tooltip.tsx | Shared popup appearance and non-interactive native top-layer tooltip; callers retain domain placement and dismissal |
| Calendars | frontend/src/styles/shared/calendar.css; SmartDatePicker.tsx, astryx/PmoCalendarPopover.tsx and CalendarMonthView.tsx in frontend/src/components/ | Reusable date-popup and read-only month visuals, scoped public Astryx tokens, shared calendar behavior and date-only boundaries |
| Components | frontend/src/components/ | Select, date picker, search, icons, dialogs, errors and other shared primitives |
| Native data tables | frontend/src/styles/shared/data-tables.css | Shared opt-in native table surface, cells, column headers, numeric alignment and scroll region; domain columns and adaptive layouts remain with their modules |
| Application shell | frontend/src/styles/shared/shell.css | Navigation, sidebar/drawer/rail, header, account and search placement; imports once from main.tsx |
| Page composition | frontend/src/styles/shared/workplace-layout.css and product-design.css | Content layout, legacy tables, panels and responsive composition |
| Compatibility | frontend/src/styles/shared/adaptive-premium.css | Transitional legacy mappings only; remove conflicts during remediation |
| Module | frontend/src/views/modules/ | Content layout and domain-specific composition; no independent visual language |

Stylesheets MUST have one owner for each visual property. Keep component-specific selectors scoped to the component; do not use broad descendant selectors that accidentally change a nested control. Do not depend on CSS import order to correct contradictory rules. Use semantic tokens, not literal values, for visual roles. Prefer removing obsolete rules to piling on specificity. Legacy selectors may remain temporarily only while their migration is tracked.

## 3. Theme and colour

### 3.1 Surface hierarchy

The canonical effective values for explicit light and dark appearance modes are:

| Role | CSS token | Light | Dark |
|---|---|---|---|
| App canvas | --pmo-canvas | #F7F7F8 | #18191C |
| Primary surface / panel | --pmo-surface / --pmo-panel | #FFFFFF | #202125 |
| Secondary surface | --pmo-surface-alt | #FAFAFA | #292A2E |
| Sidebar | --pmo-sidebar | #F0F1F3 | #17181B |
| Field fill | --pmo-input | #FFFFFF | #26272C |
| Primary text | --pmo-text | #26272B | #F0F0F2 |
| Secondary text | --pmo-muted | #595C65 | #A8AAB3 |
| Field labels | --pmo-field-label | #31445F | #B6C2D2 |
| Hairline border | --pmo-border | #E0E1E5 | #36373D |
| Actionable control border | --pmo-control-border | #777780 | #858B99 |

Use surface and border separation rather than decorative gradients or excessive shadows. The subtle border token is for structural separation; an actionable boundary, focus indicator or meaningful chart element MUST have sufficient contrast against its actual adjacent surface. Where an ordinary field border is too faint, use a dedicated accessible control-border token rather than darkening all panel dividers.

### 3.2 Personal accent

| Accent | Light | Dark |
|---|---|---|
| Blue (default) | #315FAD | #9DB9EE |
| Graphite | #535D6E | #B6BFCD |
| Purple | #6549A4 | #BFAEE6 |
| Teal | #256D66 | #91CBC0 |
| Green | #366B50 | #9BCBAA |
| Rose | #913F60 | #E2ABC0 |

- Use --pmo-accent for primary actions, meaningful selection, active navigation and non-error focus.
- Use --pmo-on-accent for text/icons on a solid accent; light uses white and dark uses #101115.
- Use --pmo-accent-ink for accent text on neutral/tinted surfaces. Use --pmo-selection-fill and --pmo-selection-strong for selected backgrounds; --pmo-hover-fill is a neutral hover surface.
- Use --pmo-hover-border, --pmo-focus-color and --pmo-disabled-fill for the corresponding interaction roles.
- Do not assign raw blue, purple, green or a fixed white/black foreground to ordinary components. Do not use accent as a synonym for success, error or warning.

### 3.3 Semantic colour roles

| Role | Signal token | Light signal | Dark signal | Use |
|---|---|---|---|---|
| Neutral | --pmo-muted | theme value | theme value | Draft, to do, not applicable |
| Information | --pmo-info | #315FAD | #9DB9EE | In progress, information |
| Success | --pmo-success | #13805B | #8BD6AF | Approved, done, healthy |
| Warning | --pmo-warning | #A66012 | #F0C17E | Pending, returned, amber, medium risk |
| Danger | --pmo-danger | #C43E50 | #F39BAC | Error, rejected, blocked, critical, overdue |
| Secondary data | --pmo-violet | #6549A4 | #BFAEE6 | Additional non-status data series |

Each semantic family uses its -soft background, -border boundary, readable -ink foreground and -on-* foreground for solid fills. These roles are separate because a signal colour that passes on white may fail on a tinted background. Define/read the pair in themes.css; never guess a local shade. New semantic pairs MUST be tested at 4.5:1 for normal text on their real background, and 3:1 for meaningful non-text graphics and control states. Large text may use the applicable 3:1 minimum. Never rely on colour alone: include text, icon, pattern or state label. A returned request is not a rejected request; a high-priority task is not necessarily an error. Preserve actual domain state names.

## 4. Typography and iconography

Initial shell milestone: expanded sidebar 240px, collapsed rail 64px, desktop location bar 48px, navigation row 36px, shell corner radius 6px; coarse-pointer/drawer targets retain 44px. Authentication retains its existing 26px desktop heading pending its module pass. Phase 4A introduces compact shared desktop working controls while retaining authentication, coarse-pointer and narrow viewport targets.

Use Inter, with the existing system sans-serif fallback. Text is left aligned except numeric tabular data and intentional compact control alignment.

| Role | Token | Desktop | Mobile (<=600px) | Weight |
|---|---|---:|---:|---:|
| Display / workplace | --pmo-type-display | 24px | 22px | 600 |
| Page heading | --pmo-type-page | 22px | 22px | 600 |
| KPI value | --pmo-type-metric | 24px | 22px | 700 |
| Section | --pmo-type-section | 16px | 16px | 600 |
| Subsection | --pmo-type-subsection | 14px | 14px | 600 |
| Body and field value | --pmo-type-body | 14px | 14px; editable fields 16px | 400 |
| Label | --pmo-type-label | 13px | 13px | 600 |
| Button | --pmo-type-button | 13px | 13px | 600 |
| Caption / table heading | --pmo-type-caption | 12px | 12px | 400 / 600 |
| Kicker | --pmo-type-kicker | 11px | 11px | 800, sparingly |

Body line-height 1.5; heading line-height 1.22; headings use the shared tracking token. Use tabular numerals for amounts, hours, estimates, counts and dates in aligned data. Do not use all-caps for ordinary labels, long headings or table rows. Use emphasis selectively; no blanket bold body text.

Use the shared `frontend/src/components/Icon.tsx` component across every route. It renders the pinned Astryx public `@astryxdesign/core/Icon` API with official Bootstrap Icons v1.13.2 SVG glyphs (MIT, pinned upstream commit `afbfcbcb9bea79ea9923fa9ef82ea03d7ee6c01f`). Astryx remains the renderer; Bootstrap supplies the application artwork. Use the local reviewed subset, not a CDN or icon font. Astryx-owned internal component affordances remain upstream-owned. Keep the semantic name-to-glyph map in this one owner, including notifications, story markers and Gantt controls. Do not import icon libraries or draw replacement icon paths in modules.

Use the official 16×16 Bootstrap geometry and shared `icons.css`. Navigation and workplace shortcuts keep a stable filled silhouette at rest and when selected; semantic status icons also use filled artwork where available. Ordinary actions and utilities use outline artwork; real selected/expanded controls may use their official filled counterpart. No hover/focus fill switching. Navigation reserves 18px with 16px artwork, shortcuts 28px with 22px artwork without decorative tiles, utilities 18px with 16px artwork, actions/status 16px, disclosure 12px, unread 8px. Keep simple unpaired glyphs unchanged. Selection uses accent ink and subtle tint, not a visible permanent border. Maintain contrast, accessible names, decorative ARIA and focus on the owning control. `purpose` and `selected` are the shared component API; never simulate an outline by removing fill from SVG paths. The reference previews both variants. Project Delivery retains Kanban artwork.

The shared wrapper and `icons.css` own icon geometry before and after lazy Astryx component styles load. Unknown names display an explicit fallback with a missing-name diagnostic and fail verification; never silently ship a blank glyph. The design reference lists every supported name, and each route matrix checks rendered icons. Data-chart geometry, timeline milestones, native browser affordances, avatar images/initials and the PMO brand are not interchangeable icon artwork.

## 5. Geometry and layout

| Role | Standard |
|---|---|
| Space scale | 4, 8, 12, 16, 24, 32, 48px through --pmo-space-* |
| Status and compact inset | 4px radius |
| Standard action, field, menu | 6px radius |
| Panel and card | 12px radius |
| Dialog | 12px radius |
| Standard action and single-line field | 36px minimum in signed-in desktop content (fine pointer, >900px); 44px elsewhere, including narrow/touch, authentication and current Astryx Projects pilot |
| Medium inline control | 36px minimum height |
| Compact desktop table/icon action | 32px minimum height |
| Field internal padding | 8px vertical, 12px horizontal |
| Control motion | 140ms ease, reduced-motion safe |

Use minimum heights, not fixed heights that clip zoomed/wrapped text. On coarse pointers, actionable targets should be at least 44 x 44px; documented dense calendar/grid exceptions need adequate spacing, keyboard alternatives and mobile tests. Use the shared gutter and panel-spacing tokens. Align labels, values, card edges and actions to the same grid. Grid tracks must allow shrinking with minmax(0,1fr) or min-inline-size:0.

Page structure: application shell → page heading and principal action → optional navigation/filters → content sections → status/empty state. Avoid duplicated titles, nested cards without a purpose, oversized empty banners and arbitrary gutters. Group related actions at one edge; keep equivalent footer alignment across dialogs. Use local horizontal scrolling for wide tables/timelines, never horizontal overflow for the whole viewport.

## 6. Interaction-state contract (mandatory)

| State | Visible treatment | Behaviour |
|---|---|---|
| Default | Neutral surface and boundary appropriate to role | No residual focus indicator |
| Hover | Subtle neutral hover fill or variant-specific fill change | Only hovered enabled control; never show a focus ring, translate or resize |
| Field focus | Accent border + 1px flush outline in --pmo-focus-color; invalid uses danger | Actual focused field only, mouse or keyboard; clear immediately on blur |
| Keyboard focus on actions, links, cards, switches | 2px outline, 2px offset using shared focus token | :focus-visible; no extra ring on inner decorative elements |
| Expanded | Accent border and selection tint on the trigger, open indicator | aria-expanded=true; independent from focus |
| Selected / current | Persistent selection tint, accent ink and check/marker/underline appropriate to component | aria-selected, aria-pressed, checked or aria-current; remains after focus moves |
| Pressed / active | Brief darker/lighter variant fill | Pointer/keyboard activation; never cause layout movement |
| Invalid | Danger border, readable error text, danger focus ring when focused | aria-invalid and associated error description; do not clear merely on blur |
| Disabled | Muted foreground, disabled surface or variant opacity | Native disabled where possible; no hover, focus or activation |
| Read-only | Legible content, subdued surface if needed | Still selectable/focusable where applicable; do not imply disabled |
| Loading | Stable dimensions, spinner and clear busy label | Prevent duplicate submission; aria-busy / status as appropriate |

A composite field (search with icon, password with reveal, member picker) owns **one** focus indication at the actual focus owner. A wrapper uses focus matching its direct input; opening a menu or focusing a sibling button/result MUST NOT keep the input highlighted. A visually hidden radio card has one visible card-level keyboard indicator, not an additional invisible-input ring. Moving focus from a search input to a result moves the ring to the result. Selected options and calendar days retain their selected contrast even while hovered. Escape closes the nearest open popup before closing its parent dialog. Do not use global outline:none without an equivalent accessible indication. Respect forced colours and reduced motion.

The shared reduced-motion rule in `adaptive-premium.css` MUST set CSS transition duration and delay to `0s`, while preserving `scroll-behavior: auto` and the existing short `.01ms` keyframe-animation completion policy. A positive universal transition duration MUST NOT be used: with the initial `transition-property: all`, it creates transitions on otherwise static descendants during inherited theme changes. Components that wait for transition completion MUST also complete when no transition is created.

## 7. Component contracts

### 7.1 Buttons and actions

Prefer ActionButton for new work; map existing pmo-control and legacy primary/secondary actions to the same contract before retiring those aliases.

| Variant | Resting appearance | Intended use |
|---|---|---|
| Primary | Solid accent, on-accent foreground, accent border | Main action: create, save, submit, approve |
| Secondary | Surface, neutral control border, accent ink | Cancel, back, refresh, alternative action |
| Tertiary | Transparent, no visible border, accent ink | Low-emphasis inline action |
| Danger | Danger-soft surface, danger border, danger ink | Remove, reject or destructive action |
| Icon action | Same variant, square target, centred icon | Row edit, refresh, close, overflow |

All variants share typography, 6px radius, spacing, focus, disabled behaviour and motion. Default uses --pmo-action-height (36px in fine-pointer desktop content, 44px elsewhere); explicit medium/compact variants retain 36/32px desktop sizes and expand to 44px on narrow/touch displays. Pilot standard Astryx actions retain 44px. Hover changes fill without a focus-like ring or lifting shadow. Solid primary hover/pressed mixes the fill with its paired foreground; secondary/tertiary use neutral hover; danger keeps its semantic family. Disabled styling is applied once, not compounded on parent and child. A pressed toggle uses selection tint and a stable border; it is not equivalent to hover. Avoid more than one competing primary action in one action group. Use a descriptive verb. Destructive confirmation uses the danger variant, not accent colour.

### 7.2 Fields, select, date and search

- Text, number, email, password, text area, native select, SmartSelect and SmartDatePicker use the same field surface, boundary, radius, font and horizontal alignment. Text areas are multi-line, not enlarged single-line fields.
- Labels sit above fields with 8px spacing; helper/error text belongs directly beneath the relevant field. Do not use placeholders as the only label.
- SmartSelect: stable value area, trailing chevron, listbox with neutral hover/active keyboard preview and persistent selected check mark. Opening is distinct from focus. Support arrow keys, Home/End, Enter/Space, Escape, Tab and outside click. Menu chooses a safe upward/downward placement; no clipping or offscreen popup. No duplicate check markers.
- SmartDatePicker: consistent trigger, selected date solid accent/on-accent, today has a separate subtle marker, disabled dates noninteractive. Month navigation and clear/today actions share their own button types; keyboard focus remains visible. Close on Escape, outside click or focus leaving the component. Reuse the calendar ownership, constraints and dense-grid exception in §7.8.
- Search: shared icon/placeholder and clear behaviour; results have separate active/selected treatment. Focus belongs to input or active result, never the whole sidebar.
- Checkbox, radio, switch: explicit checked/unchecked state, clear accessible label, contrast in both themes. Permission switches do not use a different palette, size or focus rule from equivalent switches. A switch's state conveys its value, not approval status.

### 7.3 Selection cards, tabs and navigation

Delivery-method and planning-approach cards share a neutral default, hover, selected tint with marker, and independently visible keyboard focus. Cards have stable dimensions; do not increase border width on selection. Sidebar active items use accent tint and accent ink; icons inherit foreground. A tab has one clear active indicator (underline or selected segment, chosen by the tab component) with aria-current or aria-selected/pressed as appropriate. Do not confuse tabs, action buttons and filter chips. A selected tab is not an outlined focus ring. Filter chips use consistent spacing and accessible removal.

### 7.4 Dialogs and menus

Use PremiumComposeDialog or the shared error dialog pattern. One consistent scrim without decorative backdrop blur, overlay elevation, 12px radius, title, optional concise supporting text, scrollable body, and separated wrapping action footer. Desktop width fits content; mobile keeps visible close and action controls. Focus is moved to a meaningful target, trapped within modal, and restored to the opening control on close. Escape/backdrop follow component and unsaved-change rules. Popup menus inside modals must close first and remain in the dialog's focus context. Avoid nested dialog appearance changes, duplicate Close and Cancel actions, and ad hoc backdrops.

### 7.5 Tables, cards, lists, feedback

- Table headers use the caption role and secondary surface; body rows use primary surface, hairline separators, readable labels, numeric alignment and consistent row actions. Row hover is neutral; selected row tint is distinct. Sort direction has visible indicator and aria-sort. Empty, loading, error and pagination states are explicit. Do not hardcode white table rows or black text.
- Cards/panels use one surface/border/radius hierarchy. Do not add shadows to every card; reserve elevation for floating elements. KPI cards have label, value and necessary context, not decorative icon clutter.
- Badges/status chips use semantic pairs, short text and consistent padding; they are not buttons. Priority/health/status remain separate concepts. Do not encode an entire row by colour.
- Alerts/toasts/error prompts have consistent semantic surface, border, readable text and icon. Error wording explains the problem and a corrective action. Loading skeletons must preserve layout and avoid excessive animation. Empty states explain why the view is empty and offer the relevant next action if authorized. Shared EmptyState uses feedback.css: one meaningful icon, compact 144px minimum, no decorative placeholder illustrations. Existing domain-specific empty states remain for module review.

### 7.6 Charts, schedules and delivery planning

Use theme-aware axes, grid, labels, legends and semantic chart/data tokens. Chart series keep a consistent meaning across screens and themes. No fixed white chart canvas in dark mode. Tooltips follow the shared popup hierarchy. Dates, planned/approved metrics, hours, points and count units remain explicit. Never fabricate historical data or combine different estimate units. Use text/table equivalents for key chart values. Gantt, sprint timeline, board, queue and capacity tables may use compact domain geometry, but their buttons, filters, selection, error and focus states follow this contract. Pending changes remain visually distinguishable from approved records; never imply an unapproved change is committed.

### 7.7 Bounded Astryx pilot

The Astryx component pilot covers the project directory at `/projects`: its table, search and health filter, Quick view, and nested delivery-task composer. The user's subsequent authorization extends the shared Icon renderer and the reusable calendars in §7.8 across the portal. Other component families, including the remaining detailed `/projects/:id/workspace` primitives, retain their existing implementations. These explicit scope extensions do not authorize unrelated component migration or deployment.

- `frontend/src/components/astryx/PmoAstryx.tsx` owns the Projects adapters and their PMO-to-Neutral theme mapping. It reuses the pinned, compiled Neutral theme without importing its font. The separate, limited calendar token aliases belong to `calendar.css` under `.pmo-calendar-scope`; calendar consumers do not install the Projects provider. Inter, the six existing accents, semantic pairs and the existing appearance preference remain authoritative.
- `PmoAstryxProvider` observes the existing root appearance and does not write `html[data-theme]` or `html[data-accent]`. It uses the exported ThemeContext with a layout-neutral wrapper; the upstream Theme provider's root synchronization is unsuitable for this pilot. This API coupling requires explicit review when upgrading Astryx.
- `PmoAstryxButton` maps primary, secondary, tertiary and danger to the canonical ActionButton treatment. It defaults to secondary; submission actions explicitly request primary. Native disabled is forwarded for disabled and loading buttons.
- `PmoAstryxTextInput` and `PmoAstryxSelector` use the supported container/control styling slots. Selector is a labelled combobox and listbox. Both forward native disabled to their actual input/trigger. Their visual box owns one flush field ring through `field-controls.css`; legacy field rules exclude their descendants.
- `PmoAstryxDialog` is the shared native-dialog wrapper for both Quick view and the task composer, with the existing radius, scrim, elevation and spacing. DialogHeader names the dialog and receives opening focus. Busy forms prevent dismissal and duplicate submission.
- `layers.css` declares reset, Tailwind preflight, Astryx base and Astryx theme order before stylesheet imports. The global reset and shared Icon renderer are eager. Core component CSS loads in the lazy Projects graph or on first opening the lazy calendar popup; Neutral theme CSS remains in the Projects graph. Shared calendar wrappers import their canonical PMO stylesheet automatically. Icon geometry and inherited foreground remain explicit in the unlayered PMO owner styles, so first-load shell icons do not depend on visiting Projects or opening a calendar. Module styles may compose the shared components but must not create another palette or state contract.
- Native top-layer dialogs/popovers retain DOM inheritance. Calendar popups use that boundary without changing the root appearance owner. Detached React roots, toasts, canvas/chart token resolution and further Astryx families remain outside the authorized integration and must be designed and verified before use.
- Existing authorization, pending proposals, independent checking and approved-record persistence are unchanged. Pilot tests must prove this against the real test API.

The mandatory gates below continue to apply. Before considering wider adoption, inspect paired screenshots from the exact PR base and candidate, the complete affected state matrix, all existing route checks, dependency audits and measured initial, total, initial-plus-Projects and calendar-popup dependency closures. Measure the popup both before and after Projects loads so shared dependencies are counted once. An intentional visual difference is evidence for review, not an automatic approval or a new golden baseline.

### 7.8 Reusable calendar contract

All date selection uses `SmartDatePicker`; read-only event months use `CalendarMonthView` with `useCalendarMonthView`. The implementation/API guide is [frontend/CALENDARS.md](../../frontend/CALENDARS.md). Both shared entry points import `frontend/src/styles/shared/calendar.css` automatically. Future consumers MUST compose these owners instead of copying calendar markup, CSS or Astryx hooks into modules.

- `calendar.css` owns popup geometry, calendar surfaces, navigation/day states, read-only month grids, event markers and the small scoped PMO-to-public-Astryx token map. `field-controls.css` continues to own the trigger's fill, boundary, focus, expanded, invalid and disabled treatment. `SmartDatePicker.css` is an import-only compatibility stub. Module CSS may position the field or choose an agenda layout, but MUST NOT redefine calendar visuals.
- `SmartDatePicker` is a controlled date-only facade. Its lazy `astryx/PmoCalendarPopover.tsx` uses the pinned public `Calendar` and `useCalendarConstraints` APIs, the distributed core CSS and an en-GB Gregorian locale. It does not load Neutral theme CSS, install `PmoAstryxProvider` or write root appearance attributes. The native top-layer popup retains the field's DOM ancestry and enclosing dialog context.
- Values and bounds are Gregorian `YYYY-MM-DD` strings; an empty value means no selection. Validate actual dates, not only their string shape. The display format is en-GB and today is the browser-local calendar date. A UTC frame used to format a date-only value MUST NOT shift its day or change existing API serialization/timezone policy.
- `min` and `max` are inclusive. Optional `dateConstraints` predicates return true to allow a date; all supplied predicates must allow it. There is no universal weekend, holiday or business-day restriction. Preserve each consumer's existing paired-start/end, workday-count, approval and timezone rules. Invalid or reversed bounds fail closed and show an unavailable-limits status.
- Changes to bounds or predicates MUST NOT silently change the caller's selected value. The popup must recover an appropriate visible month and usable focus when bounds move. The caller remains responsible for reporting and rejecting a selected value that has become invalid.
- `required` announces the requirement and disables Clear; it does not supply native form constraint validation for the button trigger. Every required/range-constrained consumer MUST keep explicit submit validation, associated errors and focus recovery. `disabled` uses a native disabled trigger and closes an open popup. Optional Clear emits an empty string. Today is disabled whenever the same constraints disallow today.
- Keep selected, today, hover, focus and disabled treatments distinct. Selected dates retain solid accent/on-accent contrast while hovered. Today uses a separate 1px marker. Opening moves focus into the calendar; selection or Escape restores the trigger. Escape closes the calendar before its parent dialog. Outside pointer interaction and focus leaving the field close the popup without stealing the new target's focus.

The documented dense-grid exception is a 20rem preferred popup with 16px viewport gutters, a 32px day target inside a 36px calendar cell, 1px boundaries/today markers and a 9999px full-radius day treatment. These values map through canonical PMO tokens and scoped public Astryx aliases. Neutral hover/pressed overlays mix the current text colour at 5%/10%, so they adapt to light/dark appearance. The exception requires complete keyboard navigation, spacing and mobile/reflow verification. Popups flip above the trigger when needed, clamp to the visual viewport and scroll internally when height is constrained; they must never cause page-wide overflow. This dense picker geometry MUST NOT shrink event-calendar content cells or ordinary 44px actions.

Read-only event calendars use the released headless navigation/day hooks in one shared month-state owner. Present six rows, seven Monday-first columns and 42 date-only cells with table semantics; do not imply selectable dates when cells only contain event information. Team Availability preserves approved records, authoritative `workingDates` (including an empty array), AM/PM occupancy, conflicts, event labels and summaries. Its mobile agenda remains the readable narrow-screen alternative; the desktop/tablet grid has a named keyboard-reachable local scroll region. Gantt bars, sprint lanes, milestones and weekly ledgers remain domain data geometry under §7.6, not date-picker grids.

The reference includes optional, required, disabled and custom-constraint examples plus moving/narrow/wide bounds. Its Monday-closure example is a fixture, not portal policy. Verify actual consumer routes as well as the reference: clearing, required errors, inclusive bounds, out-of-range retained selections, predicate-disabled dates, month/keyboard movement, nested dialog dismissal, loading/focus recovery and mobile placement. Retain all seven CI jobs, the 58-route × 18-appearance matrix (1,044 checks per engine) and the existing 25-minute per-engine budget. A documentation update or earlier candidate's green run is not verification of the calendar change.

## 8. Screen composition and complete audit inventory

All active routes and their shared states are in scope. This inventory is a checklist, not a statement that the existing screens are already compliant.

| Screen family | Required inspection |
|---|---|
| Authentication | Sign in, registration, verification, resend, recovery, invitation, reset, MFA challenge when available; normal/error/disabled/loading forms |
| Shell | Desktop and collapsed navigation, mobile drawer, workspace search/results, breadcrumbs, quick create, notifications, account menu |
| Workplace and My Work | Welcome hierarchy, cards, pending/overdue requests, empty and permission-restricted states |
| Portfolio / projects | KPI and portfolio dashboard, project directory, filters, empty state, selected project, create actions |
| Project creation | All wizard steps, method/approach cards, team/member picker, dates, sprints, epics/stories, scheduled work, validation/error prompt, review/submission |
| Project workspace | Overview/info, backlog, epics, flow board, queue, sprint lifecycle, Gantt/timeline, delivery phases, work-item edit, capacity, analytics, workflow amendments |
| RAID / detail views | Risks, actions, issues, decisions, lists, filters, forms and approval detail |
| Timesheets / reports | Entry forms, summaries, tables, filters, exports, status/approval, charts and empty states |
| People | Leave request/records, team availability calendar, claims, people setup, permission-aware actions |
| Administration | User directory, user/access editing and permission switches, roles, parameters, audit log, module approvals, notification centre |
| Profile and system | Profile edit, password, appearance/accent selection, system error, unauthorized, offline/loading states, guide/demo |

Per screen, inspect text and icon alignment, spacing, card boundaries, action hierarchy, every input/control state, overlays, table columns, overflow, contrast, empty/loading/error, long text, keyboard flow and permission-dependent variants. Include nested subviews, populated and empty records, form validation, save/submit/cancel and confirmation states. Do not restrict the audit to screenshots of a resting page.

## 9. Responsive, accessibility and content rules

- Verify desktop (1440 x 900), tablet (768 x 1024), mobile (390 x 844) and narrow mobile (320px width). Keep navigation accessible and avoid page-wide horizontal scroll. Test 200% zoom and long labels. Use component-specific breakpoints only when justified by content.
- Test all six accents under explicit light and dark; test system mode against OS light and dark. Do not assume a colour pair is valid in another accent.
- Target WCAG 2.2 AA. Test text contrast, meaningful non-text contrast, keyboard operability, focus visibility and non-obscuration, accessible names, labels, error association, status announcements, reduced motion and forced-colour behaviour. No claim of accessibility certification without broader testing.
- Use actual data shapes and representative long content. Do not replace functional records with hardcoded demonstration values to make a screenshot look better. Show a clear unavailable/empty state rather than zero for missing measurements.
- Use concise, consistent terminology and casing: project, epic, story, task, sprint, milestone; preserve the configured delivery method and lifecycle labels. Use action names consistently. Approval state and work status are separate.

## 10. Enforcement and definition of done

**Mandatory PR gates:**

1. Read this document before touching frontend code. Identify the shared component and relevant tokens. Any proposed change to the contract must first amend this specification and its canonical tokens/components; obtain explicit review of the change.
2. Inspect existing implementation for competing CSS, literals, inaccessible states, local overrides and duplicated controls. Replace divergent rules at their owner, not only in the page that exposed them. New or modified CSS must not introduce undocumented raw visual literals or state overrides.
3. Add focused component/DOM regression assertions for computed colours, boundaries, dimensions and focus visibility, including focus transfer and blur, selected vs hovered, expanded vs selected, invalid, disabled, loading, keyboard and popup dismissal. Use actual rendered controls, not only class existence.
4. Exercise every affected route/variant through real browser interaction, including permissions, maker-checker behaviour and persisted data where relevant. Test light/dark and the applicable accent/viewport matrix.
5. Capture representative resting and interactive states, compare against the previous approved baseline and inspect differences manually. Pixel similarity alone is not a compliance test; intentional improvements require a reviewed baseline. No new golden capture may silently replace a failing one.
6. Run frontend typecheck/build, relevant functional and API integration tests, dependency audit and Playwright browser tests. Record the exact commit, CI run, route/state coverage, screenshots, defects fixed and known omissions. Merge only after the applicable gates pass; repeat verification on main.
7. Never describe the entire portal as standardized when any screen family or interaction state remains unverified. Open explicit remediation items with owners/coverage; do not silently exempt them.

### Release evidence format

| Item | Evidence required |
|---|---|
| Route / subview | Exact path, role and relevant data fixture |
| Component / state | What was inspected and expected contract |
| Theme / accent / viewport | Actual combinations exercised |
| Verification | Computed-style assertion, behaviour test and screenshot where appropriate |
| Result | Pass, fail, not applicable (reason), or unverified |
| Deviation | Issue/PR reference and explicit approval if exceptional |

### Current remediation boundary

This specification establishes the target. Existing CSS includes competing legacy action and focus rules, hardcoded status/permission colours and local control geometry. They must be corrected and verified; this file alone does not change the running UI. In particular, review semantic foreground contrast on tinted surfaces, legacy action mappings, composite field focus ownership, selected dropdown/calendar behaviour, mobile layout and the complete route inventory. Track implementation progress separately from this normative document. Production deployment and live-database changes are outside UI conformance verification.

### Interactive reference

The authenticated `/admin/design-system` route (Users read capability) contains interactive examples of the real shared actions, fields, select, date picker, switch, planning cards, dialog, and table treatment. The calendar examples cover optional, required, disabled and custom-constraint fields, with controls that move or widen their bounds while preserving selected values. Examples are synthetic and do not persist records or preferences. Inspect them using the current workspace appearance. The reference is not a substitute for inspecting actual business routes.
