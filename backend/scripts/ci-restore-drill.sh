#!/usr/bin/env bash
set -euo pipefail
[[ "${CI:-}" == true && "${NODE_ENV:-}" == test ]]
[[ "${DATABASE_URL:-}" == postgresql://postgres:postgres@localhost:5432/pmo_test?schema=public ]]
[[ "${POSTGRES_CONTAINER:-}" =~ ^[a-f0-9]+$ ]]
archive="$(mktemp)"
trap 'rm -f "$archive"; docker exec "$POSTGRES_CONTAINER" dropdb --if-exists -U postgres pmo_restore >/dev/null 2>&1 || true' EXIT
chmod 600 "$archive"
docker exec "$POSTGRES_CONTAINER" pg_dump -U postgres -Fc --no-owner --no-acl pmo_test > "$archive"
[[ -s "$archive" ]]
docker exec "$POSTGRES_CONTAINER" createdb -U postgres pmo_restore
docker exec -i "$POSTGRES_CONTAINER" pg_restore --exit-on-error --no-owner --no-acl -U postgres -d pmo_restore < "$archive"
node test/restore-verification.mjs
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/pmo_restore?schema=public npx --no-install prisma migrate status
