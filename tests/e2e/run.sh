#!/bin/bash
# The browser test of the main flows: npm run test:flows
# With a file name it runs that script instead: tests/e2e/run.sh record-help.js (the help page videos)
# Needs a local Postgres (PGHOST, PGPORT, PGUSER, PGPASSWORD) and Playwright's Chromium.
# Builds the app against a stand-in for Supabase, so nothing real is touched.
set -euo pipefail
cd "$(dirname "$0")/../.."
export DB=tany_e2e APP_URL=http://localhost:3123 API_PORT=5123
export NEXT_PUBLIC_SUPABASE_URL=http://localhost:$API_PORT NEXT_PUBLIC_SUPABASE_ANON_KEY=anon SUPABASE_SERVICE_ROLE_KEY=service
export NEXT_PUBLIC_APP_URL=$APP_URL NEXT_PUBLIC_WHATSAPP_NUMBER=201000000000 NEXT_TELEMETRY_DISABLED=1
unset VERCEL SMTP_USER SMTP_PASS BACKUP_KEY
# A .env.local would point the build at a real project
if [ -e .env.local ] || [ -e .env.production ]; then echo "Move .env.local / .env.production away first" >&2; exit 1; fi

bash tests/db.sh "$DB" --seed
npm run build
mkdir -p test-results
PORT=$API_PORT node tests/e2e/fake-supabase.js > test-results/api.log 2>&1 & api=$!
node node_modules/next/dist/bin/next start -p 3123 > test-results/app.log 2>&1 & app=$!
trap 'kill $api $app 2>/dev/null || true' EXIT
for _ in $(seq 60); do curl -sf -o /dev/null "$APP_URL/login" && break; sleep 0.5; done
node "tests/e2e/${1:-flows.js}" || { tail -30 test-results/api.log test-results/app.log; exit 1; }
