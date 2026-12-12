# Astryx Project directory pilot verification

## Scope and dependency boundary

This draft pilot evaluates Astryx in the Project directory and its project-edit interaction. The existing PMO design contract, authorization, independent approval, data persistence and shared application workflows remain acceptance requirements. The pilot does not authorize a wider migration or production deployment.

The initial approved baseline is `5b973adc5b707b2e185514d6055944bf6954960e`. Pull-request evidence always uses that PR's exact `base.sha`; it must not substitute a newer or unrelated passing run.

| Dependency | Exact pilot version | Scope |
|---|---|---|
| `@astryxdesign/core` | 0.7.19 | Production |
| `@astryxdesign/theme-neutral` | 0.7.19 | Production |
| `@stylexjs/stylex` | 0.19.0 | Production peer |
| `@astryxdesign/cli` | 0.7.19 | Development |

PMO's Inter typography and semantic tokens remain the visual authority. The pilot does not import Neutral's font stylesheet. Charts, Vega, Lab and Native are outside this experiment.

## Actions-only lockfile preparation

`.github/workflows/astryx-pilot-lockfile.yml` runs on the isolated `pilot/astryx-project-directory` branch when the frontend manifest or preparation workflow changes. It has read-only repository permission.

The job verifies the four exact manifest pins against npm registry metadata, generates the lockfile in the disposable runner with lifecycle scripts disabled, and verifies the result using immutable `npm ci --ignore-scripts`. It uploads `astryx-pilot-lockfile-<source SHA>`, containing:

- The matching `package.json` and generated `package-lock.json`.
- `astryx-registry-metadata.json`, including exact versions, tarballs, integrity hashes, peer ranges and engine requirements.
- `astryx-lockfile-receipt.json`, including source SHA, run/attempt, Node/npm versions, manifest/lock hashes and successful preparation status.

The preparation job does not write a branch or install anything on a user's machine. Review the artifact and commit the generated lock with its matching manifest. A lock-only commit does not retrigger preparation. Preparation is not an exemption from the normal dependency audit or immutable installation: all seven verification jobs must pass on the final candidate.

## Exact source and preview identity

Every checkout in `verify.yml` names `github.event.pull_request.head.sha || github.sha`. The three browser jobs run the existing suites first, then build the exact base in a separate temporary directory using that revision's own lockfile.

Baseline and candidate previews run sequentially at `http://localhost:5174`, preserving the real API CORS origin. Direct Vite process IDs are recorded. Each preview must release the port before the other starts.

The CI-only `pmo-evidence-commit.json` file identifies the served source SHA, workflow run, built HTML hash and lock hash. A bounded readiness check verifies the expected SHA and the live preview PID before tests start. A wrong, missing or stale preview identity fails; it never falls back to another revision.

A separate synthetic organization contains two independent administrators, a member viewer, twelve deterministically ordered projects and one task. The baseline characterization is read-only. Pilot screenshots are captured before functional approval tests mutate that organization's records.

## Targeted before-and-after visual evidence

Each browser (Chromium, Firefox and WebKit) captures both modes:

- **Baseline:** the approved Project directory and its existing inline detail/edit presentation.
- **Pilot:** the Project directory and Astryx dialog presentation.

The appearance matrix has eighteen cases per mode: light/dark across all six accents at 1440 px, plus light/dark blue at 768, 390 and 320 px. Each case records separate directory and edit captures, yielding at least thirty-six screenshots per mode and engine. Matching basenames allow direct comparison despite the intentional inline-to-dialog layout change.

Reports live at:

- `test-results/astryx-pilot/baseline/report-<browser>.json`
- `test-results/astryx-pilot/pilot/report-<browser>.json`

`verify-astryx-evidence.mjs` requires exact mode, source SHA, browser, route, fixture count, all eighteen unique combinations, distinct directory/edit captures, the required checks, zero findings and every referenced image. Pilot checks cover directory controls, dialog keyboard behavior, permission boundaries, loading/error/empty states, failed-submission recovery, duplicate-submit prevention, independent maker-checker approval, persistence, system appearance and forced-color behavior as represented by the engine report.

The aggregate job creates `astryx-pilot/visual-comparison.json` and `astryx-pilot/evidence-verification.json`. Automated pixel differences require human inspection; they are not a visual-conformance score. The existing complete exact-base screenshot comparison also remains mandatory, including all previously approved captures.

## Bundle-size evidence

The frontend build job builds both the exact base and candidate with immutable installs and the same Node/npm/Vite environment. Vite manifests identify the initial static dependency closure. The report also measures the initial application plus the ProjectWorkspace route's static dependency closure, so deferring the pilot behind the `/projects` lazy route keeps its cost visible.

The route collector matches the manifest key or `src` exactly to `src/views/modules/projects/ProjectWorkspace.tsx`. It follows `imports` and associated `css`, then unions those files with the initial set before summing; shared chunks are counted once. Additional ProjectWorkspace bytes are the difference from the initial set. Further `dynamicImports`, including interaction-loaded chunks, are excluded from both static closures and remain in the all-output totals.

The measured source must show either the lazy import in `src/main.tsx` or the direct static import and rendered ProjectWorkspace in `ModuleWorkspace.tsx`. A lazy source without its dynamic manifest entry fails measurement. For the approved static baseline, ProjectWorkspace is already in the initial closure; route-loaded cost equals initial and additional cost is zero. The report records the resolution, exact included/additional files, checked source conditions and hashes of both routing sources.

The `pmo-astryx-bundle-comparison` artifact contains baseline, candidate and comparison JSON plus a Markdown comparison. It records:

- Both source SHAs and the runtime/build environment.
- Manifest and lock hashes and exact resolved pilot dependencies.
- All JavaScript and CSS sizes, and initial JavaScript/CSS/combined sizes.
- Initial + ProjectWorkspace JavaScript/CSS/combined sizes, and additional-over-initial sizes for the same three categories.
- Raw bytes, per-file gzip level 9 bytes and per-file Brotli quality 11 bytes.
- Absolute and percentage changes.

These are reproducible bundle-size estimates, not network-transfer or performance measurements. They cover emitted JavaScript and CSS; images, fonts and other asset types are outside these totals. No unmeasured passing budget is invented. The adoption decision must review total, initial and route-loaded costs together with functional and visual evidence. A smaller initial closure alone does not establish a reduction in the cost of using Projects.

## Acceptance record

Keep the PR's evidence record current with the final candidate SHA, seven-job run, exact baseline SHA/run, lockfile receipt, bundle deltas, inspected before/after images and remaining limitations.

Existing gates retain their scope: frontend contract/typecheck/build; complete frontend/backend dependency audits; backend PostgreSQL integration/security/restore checks; three browser engines; and aggregate browser evidence. The 58-route, 1,044-row, eighteen-case-per-route requirements and existing thresholds are unchanged. All applicable checks must pass on the exact final candidate, and any eventual merge needs verification on the actual merged main revision.
