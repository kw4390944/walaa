#!/bin/bash
# Every file in tests/sql, each on its own new database. Stops the release at the first wrong number.
set -uo pipefail
cd "$(dirname "$0")/.."
bad=0
for f in tests/sql/*.sql; do
  bash tests/db.sh tany_sql --seed || exit 1
  if out=$(PGOPTIONS="-c client_min_messages=warning" psql -q -v ON_ERROR_STOP=1 -d tany_sql -f "$f" 2>&1); then
    echo "ok   $f"
  else
    echo "FAIL $f"; echo "$out" | tail -15; bad=1
  fi
done
exit $bad
