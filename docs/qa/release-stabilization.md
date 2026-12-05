# Phase 2.1 release stabilization and follow-through

Base: b51214ef754a37ad01153a5983410b2d13f06f0f (PR #52). The exact pre-merge candidate passed seven jobs; main run 47498991034 failed twice. The lifecycle scripts were actually Chromium-based even on the Firefox and WebKit matrix runners. The per-engine route matrix does run the named browser.

## Historical stabilization changes
- Profile controls explicitly disable dismissal and section changes while saving. The second lifecycle save previously attempted dismissal without observing save completion; now wait for the actual successful API persistence and busy state. This retains the existing save/close semantics.
- Browser jobs use a production-built frontend, not an on-demand dev server. Wait for the correct landing page and route before design-system checks. Explicit account name theme tokens remove inherited foreground ambiguity.
- Route audits independently create missing approved planning fixtures using the actual maker/checker API, only in disposable test environments. Failures in the preceding lifecycle still fail the job. Real profile save/dismissal is exercised in all three named browser engines.
- If main has a failed push gate, visual comparison may use only a successful seven-job merged-PR run whose Git tree is identical to the exact main base. All prior capture names must still exist; this is not a release-gate waiver.

## Follow-through for phases 3–5

| Phase | Implemented scope and evidence location |
|---|---|
| 3. Security and architecture | PR #55 replaced the retired Vue MFA proposal with React/API enrollment, challenge and recovery-code flows, shared PostgreSQL throttling, runtime configuration checks, scoped read improvements and indexes. Existing integrity regressions remain mandatory. PR #57 extracts registration, safe review projection and review decisions without changing their policy or transaction bodies. See [enterprise security](enterprise-security.md) and [review service boundaries](../architecture/review-service-boundaries.md). |
| 4. Functional completeness | The integrity audit traces the active module rules; PR #55 adds serialized returned-request successors; PR #56 adds reachable approval history and versioned private drafts. PR #57 exercises approval paging and independent-context draft resume in actual Chromium, Firefox and WebKit and reconciles the remaining UI verification work. See [system integrity](system-integrity-audit.md), [operational completeness](operational-completeness.md) and [UI evidence inventory](../design/ui-remediation-status.md). |
| 5. Production preparation | Mandatory build, full dependency audit and disposable restore gates are implemented. [The release/recovery runbook](../operations/release-and-recovery-runbook.md) documents secrets, external email, staging, protected backups, MFA-safe rollback, recovery and rollout acceptance. Actual hosting configuration, live data changes and deployment remain outside this GitHub-only work. |

These entries describe implementation scope, not a waiver of verification. [PR #57 verification record](https://github.com/TheMelvern/ProjManage/pull/57) records the final candidate SHA, required jobs, inspected visual differences, legacy-PR disposition and post-merge main result. Earlier candidate `def334223052a5ab53db1f12c5596f1476e9ad58` passed all seven jobs in [run 47507630030](https://github.com/TheMelvern/ProjManage/actions/runs/47507630030); that result does not verify later commits. Historical architecture proposals that remain unimplemented are explicitly identified in [the modernization plan](../architecture/modernization-plan.md).

## Development dependency remediation

Registry audit run 47502408709 identified 2 frontend and 21 backend advisory instances. Explicit Vite 8.4.1 upgrade, pinned axe-core, removal of unused Jest and Nest CLI tooling, and compatible npm lock resolution yielded zero advisories in both proposed manifests. The lock changes are reconstructed from the exact diagnostic records and committed for real npm ci, TypeScript build, Node native unit tests, API integration and full production-preview browser verification. Full dev+production audit gates now fail on low or higher advisory severity. No npm audit fix --force or unpinned test runtime installation. Node 22 remains the tested CI runtime; Vite 8 requires a sufficiently recent Node 22 release.
