#!/bin/bash
# Restore drill, step 3: load app + auth data from a pg_dump custom-format file into a database that already has
# the schema (migrations applied). Runs as the normal postgres role (no superuser needed), in one transaction.
# usage: scripts/restore-data.sh <database-url> <dump-file>   (run where pg_restore/psql >= the server's major version exist)
set -euo pipefail
DB="$1"; DUMP="$2"; WORK=$(mktemp -d)
# Every table's data except auth.schema_migrations (the auth server writes its own on start).
pg_restore --data-only --schema=app --schema=auth -l "$DUMP" | grep -v "TABLE DATA auth schema_migrations" > "$WORK/list"
pg_restore --data-only -L "$WORK/list" -f "$WORK/data.sql" "$DUMP"
psql "$DB" --single-transaction -v ON_ERROR_STOP=1 -q \
  -c "set session_replication_role = replica" \
  -c "do \$\$ begin execute (select 'truncate ' || string_agg(format('%I.%I', schemaname, tablename), ', ') || ' cascade' from pg_tables where schemaname = 'app'); end \$\$" \
  -f "$WORK/data.sql"
rm -rf "$WORK"
