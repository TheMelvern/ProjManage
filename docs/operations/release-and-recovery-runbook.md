# PMO Portal release and recovery runbook

## Scope and release gate

GitHub Actions is the only environment exercised by this implementation. No live infrastructure, real mail provider, local installation or production database is connected. The recovery drill uses synthetic records only and destroys the temporary archive and restored database afterward. It verifies all table row counts and content digests, constraints, indexes and Prisma migration status, but it is not an offsite backup or a production disaster-recovery test.

1. Confirm the exact candidate revision passed frontend typecheck/build and UI contract, full npm audits, backend smoke/integrity/security, all three browser jobs and aggregate visual evidence.
2. Review generated screenshot differences, migration SQL and expected behavior changes. Do not bypass failed jobs. Confirm the exact main tree and run post-merge CI.
3. Review the intended production host, TLS certificate, ingress configuration, restricted database network, storage and email sender domain. Set environment configuration in a secret manager, never in source. Provide a high-entropy JWT secret and, if enabling authenticator MFA, an independently generated 32-byte encryption key. Keep an encrypted recovery copy of the MFA key separate from database backups. Do not replace an active MFA key without a reviewed rotation plan.
4. Before any real migration, take a PostgreSQL-consistent encrypted backup, verify the backup checksum and perform a restore into a separate staging database using the intended production PostgreSQL major version. Record actual RPO/RTO targets and measured recovery time. No live restore or destructive migration may be inferred from CI success.
5. Deploy only after a verified staging rehearsal and explicit target configuration. The existing automated deployment remains disabled. Use a restricted database role and migrations from a controlled release process; do not run demo seed data on production. Verify `GET /api/health` (liveness) and `GET /api/health/ready` (readiness), authentication, an independent approval, email delivery and scoped read endpoints. Configure external monitoring, alerting and backup rotation appropriate to the actual host.

## Rollback

Retain the previous application artifact and migration history. These security schema migrations are additive; the older application can ignore new columns and tables, but reverting an MFA-aware release to password-only code would bypass enabled users' second factor. If an MFA release fails, halt traffic and repair forward using an MFA-capable version; never silently remove MFA state or restore an old password-only service to public traffic. If data recovery is required, restore a verified backup in isolation, reconcile later writes and revalidate access before switching traffic. Document the actual incident and recovery decision.

## Remaining external acceptance

Production credentials, encrypted offsite backup scheduling, real recovery timing, operational dashboards/alert destinations, independent penetration testing, data residency and access policy acceptance are deployment-owner tasks. Production readiness cannot be certified from source and synthetic CI alone.
