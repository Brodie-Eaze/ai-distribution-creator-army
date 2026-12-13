#!/bin/sh
set -eu
cd "$(dirname "$0")/../../mobile"
CA_APP_WEB_BUILD=1 EXPO_NO_DOTENV=1 npx expo export -p web --output-dir ../platform/public-app
test -s ../platform/public-app/index.html
node -e 'require("node:assert/strict").match(require("node:fs").readFileSync("../platform/public-app/index.html", "utf8"), /src="\/app\/_expo\//)'
