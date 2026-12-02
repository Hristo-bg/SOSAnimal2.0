#!/usr/bin/env bash
# Takes a backup, restores it elsewhere and proves rows, RLS and policies survived.
#   PostgreSQL:  DATABASE_URL=postgres://... RESTORE_DATABASE_URL=postgres://.../EMPTY_DB  bash scripts/test-backup-restore.sh
#   No server:   bash scripts/test-backup-restore.sh      (embedded PGlite round trip)
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ "${DATABASE_URL:-}" != postgres* ]]; then
  exec pnpm --filter @sos/api exec tsx scripts/backup-restore-check.ts
fi

: "${RESTORE_DATABASE_URL:?Set RESTORE_DATABASE_URL to an EMPTY database. It is written to.}"
[[ "$RESTORE_DATABASE_URL" != "$DATABASE_URL" ]] || { echo "Refusing to restore over the source."; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Tables use FORCE ROW LEVEL SECURITY, so an owner without BYPASSRLS must dump through the admin policy.
PGOPTIONS="-c app.role=system" pg_dump --enable-row-security --format=custom --no-owner --file="$work/sos.dump" "$DATABASE_URL"

# The dump grants to sos_app, which is a cluster-level role and is not part of a database dump.
psql -v ON_ERROR_STOP=1 -q "$RESTORE_DATABASE_URL" -c "DO \$\$ BEGIN CREATE ROLE sos_app NOLOGIN NOBYPASSRLS; EXCEPTION WHEN duplicate_object THEN NULL; END \$\$;"
pg_restore --no-owner --exit-on-error --dbname="$RESTORE_DATABASE_URL" "$work/sos.dump"

check="select 'users', count(*) from users union all select 'signals', count(*) from signals
  union all select 'organizations', count(*) from organizations union all select 'audit_logs', count(*) from audit_logs
  union all select 'policies', count(*) from pg_policies
  union all select 'forced_rls', count(*) from pg_class where relforcerowsecurity order by 1"
before=$(PGOPTIONS="-c app.role=system" psql -At "$DATABASE_URL" -c "$check")
after=$(PGOPTIONS="-c app.role=system" psql -At "$RESTORE_DATABASE_URL" -c "$check")
if [[ "$before" != "$after" ]]; then
  printf 'MISMATCH\nsource:\n%s\nrestored:\n%s\n' "$before" "$after"
  exit 1
fi
printf 'Backup and restore: PASS\n%s\n' "$after"
