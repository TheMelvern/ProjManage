# PMO Astryx integration

## Boundary and ownership

Read [the PMO design contract](../docs/design/ui-design-ecosystem.md) before changing the frontend. The component pilot uses Astryx in the project directory at `/projects` and its Quick view/task dialogs. The user's subsequent icon migration extends the public Astryx Icon renderer across the portal through `src/components/Icon.tsx`. This icon-only scope includes shell, authentication, module actions, notification indicators, story markers and Gantt controls; other component families and the approval engine retain their existing implementations.

Use the shared adapters in `src/components/astryx/PmoAstryx.tsx`. They preserve PMO typography, palette, appearance preferences, action variants, native disabled behavior and field focus ownership. Component-specific imports from the public `@astryxdesign/core/<Component>` entry points keep the dependency boundary visible.

## Pinned API and build

The pilot pins `@astryxdesign/core`, `@astryxdesign/theme-neutral` and `@astryxdesign/cli` to **0.7.19**, with `@stylexjs/stylex` **0.19.0**. The lockfile is generated and verified in GitHub Actions, not handwritten.

API reference for this release: [Astryx v0.7.19 source](https://github.com/meta/astryx/tree/cb7f3988b6e1b49e2b9aa4baad81bf7626568099). Consult the pinned CLI's component documentation or these exact sources before changing props. Do not use an example from a newer main branch as an assumed compatible API.

The app imports the distributed core/reset and Neutral CSS and the built Neutral theme object. It does not add a StyleX compiler to the application build. Layer order and the reset stay in the eager application entry, and Tailwind 3 preflight is wrapped in its own layer. Core component CSS and Neutral theme CSS are imported by ProjectWorkspace inside its lazy dependency graph. The shared Icon renderer is eager and uses explicit unlayered PMO geometry and inherited foreground, including on the initial shell before Projects loads. Keep Inter; do not import the Neutral font.

The `/projects` directory uses React Router's lazy route API with `src/views/modules/projects/ProjectWorkspace.tsx` as its module entry. Preserve the established route-heading focus behavior when changing this boundary. The directory stylesheet, shared Astryx adapters and their component/theme styles travel with that route's dependency graph.

Do not run `astryx init` over the repository instructions. It may replace guidance and scaffolding that this project already owns.

## Portal icon ownership

The public `@astryxdesign/core/Icon` component accepts an SVG component through its `icon` prop. PMO uses that supported direct component mode with named Lucide imports, matching the artwork family used by Neutral's icon registry. Astryx supplies the renderer and semantic system, not a separate comprehensive glyph pack. No new icon dependency or global theme provider is needed.

- Keep all named glyph imports and legacy semantic aliases in `src/components/Icon.tsx`; its exported `ICON_NAMES` drives the complete design-reference catalogue.
- Retain `span.pmo-icon > svg.astryx-icon`, decorative ARIA, nonfocusable SVGs, inherited currentColor and stroke width 2. The shared stylesheet owns physical/logical dimensions, including SmartSelect's explicit inner slot.
- Selected navigation uses the same outline glyph and the existing parent selected/current treatment. Do not recreate hand-drawn filled variants.
- The `unread` status alias uses the public SVG `fill="currentColor"` prop so its existing 8px notification dot remains visibly solid. Other aliases retain `fill="none"`. This semantic status treatment does not encode navigation selection. Verify the real 8px sample and notification captures; computed foreground alone cannot establish legibility of a subpixel outline.
- Unknown names carry `data-icon-missing` and a visible fallback; source and browser checks must reject missing names.
- The Gantt library still owns its disclosure hit targets, keyboard semantics and row state. Shared React Icon portals supply only the artwork; preserve delegated `gantt_open`/`gantt_close` classes and clean up portal targets with the chart.
- Keep actual data-chart SVG, timeline/legend geometry, browser-native affordances and brand/avatar identity outside the artwork catalogue.

Verify every catalogue entry and all visible route icons before and after the lazy Projects styles load. Preserve icon-only action labels, selected/focus behavior, compact member-picker geometry, draft disclosure behavior, Gantt disclosure/fullscreen controls and the existing native workspace-search clear behavior.

## Integration constraints

- The upstream Theme component synchronizes root appearance attributes. PMO already owns them, including the literal `system` preference, so this pilot uses the exported ThemeContext and observes PMO's mode without writing it.
- Keep the single PMO-to-Astryx token map. Its CSS variable values intentionally serve the pilot's CSS consumers. Detached roots and programmatic canvas/chart colors need separate design and verification before adoption.
- Field-family styling uses `containerClassName` and `controlClassName`; a root `className` is not their styling contract.
- Astryx `isDisabled` alone retains a focusable control. Our adapters also pass native `disabled`; retain the browser assertions for tab order and blocked activation.
- The actual input or combobox trigger drives its visual box's focus state. Focus on another control must clear that ring.
- The eager Astryx reset suppresses native search cancel buttons. `field-controls.css` restores the browser's clear affordance for legacy search inputs outside `.pmo-astryx-field`. Retain real pointer-clear checks in Chromium/WebKit and keyboard clearing in Firefox when changing this boundary.
- Both modal levels use the same native dialog adapter. Escape dismisses the nearest popup first, then the nearest eligible dialog. Busy submission locks dismissal.
- Status/health changes and tasks remain proposals for independent approval. Never update the displayed approved project optimistically as if a proposal were committed.

## Verification and adoption decision

The existing seven CI jobs remain required. The targeted suite adds sorting, paging, search/filter, modal nesting, focus and state assertions, real approval/permission tests, all six accents in light/dark, system-mode switching, responsive captures, reduced motion and forced colors.

CI captures the exact PR base and candidate sequentially on the same origin and API with an isolated deterministic fixture. Preview identity is checked before each phase. Paired screenshot differences are review artifacts; they do not overwrite the global approved baseline.

Bundle reports include raw, gzip and Brotli JavaScript/CSS totals, initial static-import closure, and the deduplicated initial + ProjectWorkspace static dependency closure. They also show the additional route bytes beyond initial, exact included files, source/lockfile hashes and the build environment. The static baseline's route-loaded total equals initial only after checking its source import/render evidence; a lazy source without the exact manifest entry fails collection.

Review total, initial and route-loaded figures together. Lazy loading defers route bytes; those bytes remain part of the cost of using Projects. Further dynamic imports, including interaction-loaded chunks, are excluded from the static route closure and retained in all-output totals. These JavaScript/CSS estimates exclude other asset types and do not measure network transfer or runtime performance. Reports require review without inventing a passing size budget.

Record the exact candidate, CI run, visual inspection, functional results, dependency results and bundle deltas in the draft PR. Leave the PR unmerged until that evidence supports a separate adoption decision. No production deployment or live-database work is part of this pilot.
