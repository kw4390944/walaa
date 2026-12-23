#!/bin/bash
# tests/db.sh <name> [--seed]: makes a new local database with every migration (--seed adds made-up shops). Uses PGHOST, PGPORT, PGUSER, PGPASSWORD.
# It DROPS a database of that name first, so it refuses to run against anything but this computer.
set -euo pipefail
case "${PGHOST:-localhost}" in localhost|127.0.0.1|/*) ;; *) echo "tests only run on a local Postgres" >&2; exit 1 ;; esac
cd "$(dirname "$0")/.."
export PGOPTIONS="-c client_min_messages=warning"
psql -q -v ON_ERROR_STOP=1 -d postgres -c "DROP DATABASE IF EXISTS $1 WITH (FORCE)" -c "CREATE DATABASE $1"
for f in tests/e2e/stub.sql supabase/migrations/*.sql; do
  psql -q -v ON_ERROR_STOP=1 -d "$1" -f "$f" >/dev/null || { echo "FAILED $f" >&2; exit 1; }
done
if [ "${2:-}" = --seed ]; then psql -q -v ON_ERROR_STOP=1 -d "$1" -f tests/seed.sql >/dev/null; fi
