# Phase 2 system integrity audit

Baseline: main `45b1031240d945c61308982bf00c6907f63d7205`; UI release run 47495849298 passed seven jobs. Work is isolated in the Phase 2 branch. All fixtures are created only in the disposable GitHub Actions PostgreSQL database. The existing UI and maker-checker lifecycle remain mandatory release gates.

## Initial code findings and executable hypotheses

- Timesheet list lacks the explicit read capability check used by project, RAID and report routes.
- RAID amendment validation mixes task and register status enums; approved null clears are ignored; source-version reads and updates can race.
- Timesheet proposal date parsing accepts impossible or non-ISO dates, and the future-date bound permits tomorrow.
- Login failed-attempt counters use read/modify/write and can lose concurrent increments; an expired lock retains the counter.
- Leave submission uses the current-year balance rather than the requested year(s); overlapping submissions can race. Approval does not reject a request that becomes entirely non-working after a holiday change.
- Registration pending check and creation are not atomic.
- Risk threshold and session-duration parameter proposals accept values outside the intended domain.

The new backend/test/integrity.mjs records independent results so one failure does not conceal the others. This is a regression baseline, not a verified fix. Additional modules, cross-module semantics, permission and database constraints remain to be audited. No production migration or data operation is authorized by this audit.
