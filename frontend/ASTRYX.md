# Astryx project-directory pilot

## Boundary and ownership

Read [the PMO design contract](../docs/design/ui-design-ecosystem.md) before changing the frontend. The pilot uses Astryx only in the project directory at `/projects` and its Quick view/task dialogs. It does not replace the project workspace, authentication, app shell, approval engine or other modules.

Use the shared adapters in `src/components/astryx/PmoAstryx.tsx`. They preserve PMO typography, palette, appearance preferences, action variants, native disabled behavior and field focus ownership. Component-specific imports from the public `@astryxdesign/core/<Component>` entry points keep the dependency boundary visible.

## Pinned API and build

The pilot pins `@astryxdesign/core`, `@astryxdesign/theme-neutral` and `@astryxdesign/cli` to **0.7.19**, with `@stylexjs/stylex` **0.19.0**. The lockfile is generated and verified in GitHub Actions, not handwritten.

API reference for this release: [Astryx v0.7.19 source](https://github.com/meta/astryx/tree/cb7f3988b6e1b49e2b9aa4baad81bf7626568099). Consult the pinned CLI's component documentation or these exact sources before changing props. Do not use an example from a newer main branch as an assumed compatible API.

The app imports the distributed core/reset and Neutral CSS and the built Neutral theme object. It does not add a StyleX compiler to the application build. Layer order is declared before component imports, and Tailwind 3 preflight is wrapped in its own layer. Keep Inter; do not import the Neutral font.

Do not run `astryx init` over the repository instructions. It may replace guidance and scaffolding that this project already owns.

## Integration constraints

- The upstream Theme component synchronizes root appearance attributes. PMO already owns them, including the literal `system` preference, so this pilot uses the exported ThemeContext and observes PMO's mode without writing it.
- Keep the single PMO-to-Astryx token map. Its CSS variable values intentionally serve the pilot's CSS consumers. Detached roots and programmatic canvas/chart colors need separate design and verification before adoption.
- Field-family styling uses `containerClassName` and `controlClassName`; a root `className` is not their styling contract.
- Astryx `isDisabled` alone retains a focusable control. Our adapters also pass native `disabled`; retain the browser assertions for tab order and blocked activation.
- The actual input or combobox trigger drives its visual box's focus state. Focus on another control must clear that ring.
- Both modal levels use the same native dialog adapter. Escape dismisses the nearest popup first, then the nearest eligible dialog. Busy submission locks dismissal.
- Status/health changes and tasks remain proposals for independent approval. Never update the displayed approved project optimistically as if a proposal were committed.

## Verification and adoption decision

The existing seven CI jobs remain required. The targeted suite adds sorting, paging, search/filter, modal nesting, focus and state assertions, real approval/permission tests, all six accents in light/dark, system-mode switching, responsive captures, reduced motion and forced colors.

CI captures the exact PR base and candidate sequentially on the same origin and API with an isolated deterministic fixture. Preview identity is checked before each phase. Paired screenshot differences are review artifacts; they do not overwrite the global approved baseline.

Bundle reports include raw, gzip and Brotli JavaScript/CSS totals and initial static-import closure, source/lockfile hashes and the build environment. They report measured cost without inventing a size budget.

Record the exact candidate, CI run, visual inspection, functional results, dependency results and bundle deltas in the draft PR. Leave the PR unmerged until that evidence supports a separate adoption decision. No production deployment or live-database work is part of this pilot.
