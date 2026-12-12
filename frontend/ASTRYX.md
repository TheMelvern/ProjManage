# PMO Astryx integration

## Boundary and ownership

Read [the PMO design contract](../docs/design/ui-design-ecosystem.md) before changing the frontend. The component pilot uses Astryx in the project directory at `/projects` and its Quick view/task dialogs. The user's subsequent authorizations extend the public Astryx Icon renderer and reusable calendar components across the portal. Icon ownership remains in `src/components/Icon.tsx`; calendar selection and read-only month views follow [CALENDARS.md](CALENDARS.md) and the canonical `src/styles/shared/calendar.css`. Other component families and the approval engine retain their existing implementations.

Use `src/components/astryx/PmoAstryx.tsx` for the Projects adapters, `SmartDatePicker` for date selection and `CalendarMonthView` with `useCalendarMonthView` for read-only event months. These owners preserve PMO typography, palette, appearance preferences and shared control states. Component-specific imports from the public `@astryxdesign/core/<Component>` entry points keep the dependency boundary visible; business modules must not create another calendar wrapper or token map.

## Pinned API and build

The pilot pins `@astryxdesign/core`, `@astryxdesign/theme-neutral` and `@astryxdesign/cli` to **0.7.19**, with `@stylexjs/stylex` **0.19.0**. The lockfile is generated and verified in GitHub Actions, not handwritten.

API reference for this release: [Astryx v0.7.19 source](https://github.com/meta/astryx/tree/cb7f3988b6e1b49e2b9aa4baad81bf7626568099). Consult the pinned CLI's component documentation or these exact sources before changing props. Do not use an example from a newer main branch as an assumed compatible API.

The app consumes the distributed CSS and does not add a StyleX compiler to the application build. Layer order and the reset stay in the eager application entry, and Tailwind 3 preflight is wrapped in its own layer. ProjectWorkspace imports core component CSS, Neutral theme CSS and the built Neutral theme object inside its lazy graph. The lazy calendar popup imports core component CSS only; it does not import Neutral CSS or install the Projects theme provider. Shared calendar entry points import their PMO stylesheet automatically. The shared Icon renderer is eager and uses explicit unlayered PMO geometry and inherited foreground, including on the initial shell before either lazy boundary loads. Keep Inter; do not import the Neutral font.

The `/projects` directory uses React Router's lazy route API with `src/views/modules/projects/ProjectWorkspace.tsx` as its module entry. Preserve the established route-heading focus behavior when changing this boundary. The directory stylesheet, shared Astryx adapters and their component/theme styles travel with that route's dependency graph.

The date-field facade starts one cached dynamic import of `src/components/astryx/PmoCalendarPopover.tsx` when an enabled field opens and renders the resolved component through explicit loading state. The import is not prefetched and remains outside the initial static graph; this avoids React's Suspense fallback retry throttle. That owner uses the public `Calendar`, `useCalendarConstraints`, Calendar utilities and internationalization entry points. The read-only `CalendarMonthView.tsx` uses public `useCalendarDays` and `useCalendarNavigation` without mounting an Astryx theme provider. Keep these two roles separate: selectable dates belong to the picker, while approved event content belongs to a read-only month or agenda.

Do not run `astryx init` over the repository instructions. It may replace guidance and scaffolding that this project already owns.

## Portal icon ownership

The public `@astryxdesign/core/Icon` component accepts an SVG component through its `icon` prop. PMO uses that supported direct component mode with a locally embedded subset of official Bootstrap Icons v1.13.2 SVG artwork (MIT, upstream commit `afbfcbcb9bea79ea9923fa9ef82ea03d7ee6c01f`). The shared owner retains the semantic aliases; Astryx supplies the renderer. No CDN, icon font, new npm dependency or global theme provider is needed. Built-in Astryx controls retain their upstream-owned affordances. The upstream license is distributed at `public/licenses/bootstrap-icons.txt`.

- Keep official filled silhouettes for navigation, shortcuts and semantic status roles. Ordinary controls use outline at rest; genuine selected/expanded controls may use matching filled variants. Retain simple marks and unpaired glyphs. Keep all pinned Bootstrap glyph geometry and legacy semantic aliases in `src/components/Icon.tsx`; its exported `ICON_NAMES` drives the complete design-reference catalogue.
- Retain `span.pmo-icon > svg.astryx-icon`, decorative ARIA, nonfocusable SVGs, inherited `currentColor` fill, `stroke: none`, and native 16×16 viewBox. `src/styles/shared/icons.css` owns physical/logical dimensions and role colours, including SmartSelect's explicit inner slot. The reusable `purpose` prop selects navigation, shortcut, utility, action, disclosure, status or unread styling; `inherit` is the compatibility mode. Navigation/shortcut/utility reserve 18/28/18px slots and render 16/22/16px glyphs; status/action use 16px and disclosure 12px. Navigation uses muted foreground unless selected. The artwork variant is determined by purpose and selected state together. The catalogue can preview both states.
- Pass `selected={isActive}` from the actual owning control's route, toggle, or popup state. Hover and focus do not switch artwork. Navigation remains filled in both states; open notification/calendar/select menus and selected appearance options use matching filled variants. The parent retains accessible state and colour. Do not recreate hand-drawn filled variants.
- The `unread` status alias uses the official `circle-fill` glyph so its existing 8px notification dot remains visibly solid. All glyphs use `fill="currentColor"` with their original path geometry. This semantic status treatment does not encode navigation selection. Verify the real 8px sample and notification captures; computed foreground alone cannot establish legibility of a subpixel outline.
- Unknown names carry `data-icon-missing` and a visible fallback; source and browser checks must reject missing names.
- The Gantt library still owns its disclosure hit targets, keyboard semantics and row state. Shared React Icon portals supply only the artwork; preserve delegated `gantt_open`/`gantt_close` classes and clean up portal targets with the chart.
- Keep actual data-chart SVG, timeline/legend geometry, browser-native affordances and brand/avatar identity outside the artwork catalogue.

Verify every catalogue entry and all visible route icons before and after the lazy Projects or calendar styles load. Preserve icon-only action labels, selected/focus behavior, compact member-picker geometry, draft disclosure behavior, Gantt disclosure/fullscreen controls and the existing native workspace-search clear behavior.

## Integration constraints

- The upstream Theme component synchronizes root appearance attributes. PMO already owns them, including the literal `system` preference, so this pilot uses the exported ThemeContext and observes PMO's mode without writing it.
- Keep the Projects PMO-to-Neutral token map in its adapter owner. The limited calendar aliases are separately scoped under `.pmo-calendar-scope` in the single shared `calendar.css`, not copied into modules. These CSS variable mappings serve CSS consumers; detached roots and programmatic canvas/chart colors need separate design and verification before adoption.
- Field-family styling uses `containerClassName` and `controlClassName`; a root `className` is not their styling contract.
- Astryx `isDisabled` alone retains a focusable control. Our adapters also pass native `disabled`; retain the browser assertions for tab order and blocked activation.
- The actual input or combobox trigger drives its visual box's focus state. Focus on another control must clear that ring.
- The eager Astryx reset suppresses native search cancel buttons. `field-controls.css` restores the browser's clear affordance for legacy search inputs outside `.pmo-astryx-field`. Retain real pointer-clear checks in Chromium/WebKit and keyboard clearing in Firefox when changing this boundary.
- Both modal levels use the same native dialog adapter. Escape dismisses the nearest popup first, then the nearest eligible dialog. Busy submission locks dismissal.
- Shared calendars retain Gregorian date-only values, inclusive bounds and opt-in predicates. They do not impose weekend/holiday policy, change caller timezone serialization or replace submit validation. Required fields, paired ranges, disabled states and native-dialog nesting follow [CALENDARS.md](CALENDARS.md).
- Status/health changes and tasks remain proposals for independent approval. Never update the displayed approved project optimistically as if a proposal were committed.

## Verification and adoption decision

The existing seven CI jobs remain required, including the 58-route × 18-appearance matrix (1,044 checks per engine) and the existing 25-minute per-engine budget. The Projects suite covers sorting, paging, search/filter, modal nesting, focus and state assertions, real approval/permission tests, all six accents in light/dark, system-mode switching, responsive captures, reduced motion and forced colors. Calendar changes must also exercise their optional/required/disabled/custom reference fixtures, dynamic bounds, real business validation, popup keyboard/dismissal/placement and read-only Team Availability month/agenda behavior.

CI captures the exact PR base and candidate sequentially on the same origin and API with an isolated deterministic fixture. Preview identity is checked before each phase. Paired screenshot differences are review artifacts; they do not overwrite the global approved baseline.

Bundle reports from `scripts/measure-bundle.mjs` include raw, gzip and Brotli JavaScript/CSS totals, initial static-import closure and the deduplicated initial + ProjectWorkspace static dependency closure. They also show additional route bytes beyond initial, exact included files, source/lockfile hashes and the build environment. The static baseline's route-loaded total equals initial only after checking its source import/render evidence; a lazy source without the exact manifest entry fails collection.

The additive schemaVersion 1 calendar scopes preserve those fields:

| Scope | Deduplicated files measured |
|---|---|
| `calendarPopup` | Initial + the lazy PmoCalendarPopover static JS/CSS dependency closure |
| `calendarPopupAdditional` | Calendar-popup scope minus initial |
| `projectWorkspaceWithCalendarPopup` | Initial + ProjectWorkspace + PmoCalendarPopover static JS/CSS closures |
| `calendarPopupAfterProjectWorkspaceAdditional` | Combined scope minus initial + ProjectWorkspace |

Each scope contains `javascript`, `css` and `combined` totals with `files`, `bytes`, `gzipBytes` and `brotliBytes`. `calendarPopupEvidence` records exact source/facade paths, path/SHA-256 source records, source checks, manifest key, included/additional file sets and `followsDynamicImports: false`. Resolution is `dynamic-entry` for a verified deferred loader/render and matching manifest entry. Source proof recognizes the historical React.lazy binding or the current cached import, open-enabled effect and resolved-component binding; both require one dynamic import, no runtime static import and a separate entry outside the initial closure. It is `legacy-in-facade` only when the baseline proves inline calendar rendering and no lazy popup. Zero additional popup bytes in that legacy case do not mean the old date control contained no code. `scripts/compare-bundles.mjs` adds twelve rows (four calendar scopes × three asset kinds), validates the per-file sums and requires the candidate to retain the dynamic entry.

Review total, initial, route-loaded and popup-loaded figures together. Lazy loading defers bytes; those bytes remain part of the cost of using Projects or opening a calendar. The explicit popup scopes account for that interaction boundary; further dynamic imports remain excluded from each static closure and retained in all-output totals. Compression is summed per emitted file (gzip level 9 and Brotli quality 11). These JavaScript/CSS estimates exclude fonts, images and other asset types and do not measure network transfer or runtime performance. Reports require review without inventing a passing size budget.

Record the exact candidate, CI run, visual inspection, functional results, dependency results and bundle deltas in the draft PR. Documentation and prepared source do not establish verification; earlier icon or Projects results do not certify a later calendar candidate. Leave the PR unmerged until current evidence supports a separate adoption decision. No production deployment or live-database work is part of this work.
