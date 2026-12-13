#!/bin/sh
set -eu
cd "$(dirname "$0")/../apps/mobile"
OUT=../landing/app-web
CA_APP_WEB_BUILD=1 EXPO_NO_DOTENV=1 npx expo export -p web --output-dir "$OUT"
test -s "$OUT/index.html"
node -e 'require("node:assert/strict").match(require("node:fs").readFileSync(process.argv[1], "utf8"), /src="\/app\/_expo\//)' "$OUT/index.html"
