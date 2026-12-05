# Phase 2.1 release stabilization and remaining roadmap

Base: b51214ef754a37ad01153a5983410b2d13f06f0f (PR #52). The exact pre-merge candidate passed seven jobs; main run 47498991034 failed twice. The lifecycle scripts were actually Chromium-based even on the Firefox and WebKit matrix runners. The per-engine route matrix does run the named browser.

## Changes under verification
- Profile controls explicitly disable dismissal and section changes while saving. The second lifecycle save previously attempted dismissal without observing save completion; now wait for the actual successful API persistence and busy state. This retains the existing save/close semantics.
- Browser jobs use a production-built frontend, not an on-demand dev server. Wait for the correct landing page and route before design-system checks. Explicit account name theme tokens remove inherited foreground ambiguity.
- Route audits independently create missing approved planning fixtures using the actual maker/checker API, only in disposable test environments. Failures in the preceding lifecycle still fail the job. Real profile save/dismissal is exercised in all three named browser engines.
- If main has a failed push gate, visual comparison may use only a successful seven-job merged-PR run whose Git tree is identical to the exact main base. All prior capture names must still exist; this is not a release-gate waiver.

## Remaining phases
3. Security and architecture: review stale MFA PR #5 before reimplementing or integrating; bound rate limiting, validate runtime configuration, inspect query limits/indexes and database integrity. No direct unverified merge or infrastructure access.
4. Functional completeness: trace implemented module objectives against real workflows, prioritize reproducible gaps and keep business-policy assumptions explicit.
5. Production preparation: enforce build, audit and restore evidence; document secrets, external email, hosting, monitoring, backups, recovery and rollout. Do not deploy to an unspecified environment or alter live data.

Development dependencies need an exact audit report before compatible lockfile remediation. No broad force-upgrades. All phases require evidence; a static review alone does not establish production readiness.

## Development dependency remediation

Registry audit run 47502408709 identified 2 frontend and 21 backend advisory instances. Explicit Vite 8.4.1 upgrade, pinned axe-core, removal of unused Jest and Nest CLI tooling, and compatible npm lock resolution yielded zero advisories in both proposed manifests. The lock changes are reconstructed from the exact diagnostic records and committed for real npm ci, TypeScript build, Node native unit tests, API integration and full production-preview browser verification. Full dev+production audit gates now fail on low or higher advisory severity. No npm audit fix --force or unpinned test runtime installation. Node 22 remains the tested CI runtime; Vite 8 requires a sufficiently recent Node 22 release.
