#!/usr/bin/env bash
# Run the read-only integrity check inside a deployed Railway service (it already has DATABASE_URL on the private network).
# Usage: scripts/db-check-railway.sh creator-army        (live)
#        scripts/db-check-railway.sh creator-army-demo   (demo)
# Needs: railway CLI logged in and linked to the Brodie project. Prints counts only. Never writes to the database.
set -euo pipefail
service="${1:?service name, e.g. creator-army or creator-army-demo}"
here="$(cd "$(dirname "$0")" && pwd)"
payload="$(base64 < "$here/db-check.js" | tr -d '\n')"
railway ssh -s "$service" -- "echo $payload | base64 -d > /tmp/db-check.js && NODE_PATH=/app/node_modules node /tmp/db-check.js --migrations /app/database/migrations; code=\$?; rm -f /tmp/db-check.js; exit \$code" 2>&1 | grep -v '^Using SSH key'
