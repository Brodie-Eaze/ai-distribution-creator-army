#!/usr/bin/env bash
# The only way Creator Army code reaches Railway. Demo first, smoke checked, then live only with --live.
#
# Usage:
#   scripts/deploy.sh                 deploy HEAD to creator-army-demo, then smoke check it
#   scripts/deploy.sh --live          the same, then back up the live database and deploy HEAD to creator-army, then smoke check live
#   scripts/deploy.sh --ref <commit>  deploy an older commit instead of HEAD (rollback). Allowed without a green CI run only if that
#                                     commit was deployed before (its sha is in a Railway deployment message).
#
# Refuses unless: tracked files are clean, the commit is pushed to origin, and GitHub Actions CI is green for that exact commit.
# Deploys `git archive` of the commit, so untracked or ignored files on this machine can never reach Railway.
# Needs: git, gh (logged in), railway CLI (logged in), curl, jq. Never prints environment values.
set -euo pipefail
PROJECT=2fa880cc-16b7-4503-9d2a-e8be8c848953 ENVIRONMENT=production
here="$(cd "$(dirname "$0")" && pwd)"; root="$(dirname "$here")"; cd "$root"
live=0 ref=HEAD
while [ $# -gt 0 ]; do
  case "$1" in
    --live) live=1 ;;
    --ref) ref="${2:?--ref needs a commit}"; shift ;;
    *) echo "usage: $0 [--live] [--ref <commit>]" >&2; exit 2 ;;
  esac; shift
done
die() { echo "REFUSED: $*" >&2; exit 1; }
sha="$(git rev-parse --verify "$ref^{commit}")" || die "unknown commit $ref"
short="${sha:0:8}"

# 1. Clean tree: no staged or unstaged change to a tracked file. (Untracked files are fine: they are never uploaded.)
git diff --quiet && git diff --cached --quiet || die "tracked files have uncommitted changes. Commit or stash them."
# 2. Pushed: the commit exists on origin, so CI and the deployed code are the same bytes anyone can check out.
git fetch -q origin
[ -n "$(git branch -r --contains "$sha" 2>/dev/null)" ] || die "$short is not on origin. Push it first."

# 3. Tests: CI green for this exact commit. A rollback target that ran before is allowed without it.
previously_deployed() { railway deployment list -p "$PROJECT" -e "$ENVIRONMENT" -s "$1" --json 2>/dev/null | grep -q "git $sha"; }
ci="$(gh run list --commit "$sha" --workflow CI --json status,conclusion --jq '[.[] | select(.status=="completed")][0].conclusion // "none"' 2>/dev/null || echo none)"
if [ "$ci" != success ]; then
  if [ "$ref" != HEAD ] && { previously_deployed creator-army-demo || previously_deployed creator-army; }; then
    echo "note: CI is '$ci' for $short, allowed because it was deployed before (rollback)"
  else
    die "CI for $short is '$ci', not success. See: gh run list --commit $sha"
  fi
else echo "PASS  CI green for $short"; fi

# Upload exactly the commit's files and wait for Railway to report the deployment's final status.
deploy() {
  local service="$1" dir status id
  dir="$(mktemp -d)"; trap 'rm -rf "$dir"' RETURN
  git archive "$sha" | tar -x -C "$dir"
  echo "deploying $short to $service"
  railway up "$dir" --path-as-root -p "$PROJECT" -e "$ENVIRONMENT" -s "$service" --detach -m "git $sha" >/dev/null
  for _ in $(seq 1 90); do
    sleep 10
    read -r id status < <(railway deployment list -p "$PROJECT" -e "$ENVIRONMENT" -s "$service" --json | jq -r '[.[] | select((.meta.deploymentMessage // .meta.message // "") | contains("'"$sha"'"))][0] | "\(.id) \(.status)"')
    case "$status" in
      SUCCESS) echo "PASS  $service deployment $id is SUCCESS"; return 0 ;;
      FAILED|CRASHED|REMOVED) echo "FAIL  $service deployment $id is $status. Logs: railway logs -s $service --deployment $id" >&2; return 1 ;;
    esac
  done
  echo "FAIL  $service deployment did not finish in 15 minutes" >&2; return 1
}

deploy creator-army-demo || die "demo deploy failed. Live was not touched."
sleep 5
"$here/check-live.sh" demo || die "demo smoke check failed. Live was not touched. To undo demo: $0 --ref <last good commit>"
if [ "$live" != 1 ]; then echo "DEMO DEPLOYED: $short. Live untouched (add --live to deploy live)."; exit 0; fi

# Live: a fresh logical backup first, because migrations run at boot.
"$here/db-backup.sh" --railway Postgres-GMSw || die "live backup failed, live not deployed"
deploy creator-army || die "live deploy failed. The previous live deployment keeps serving until a new one is healthy. See docs/cto/runbooks/failed-deploy.md"
sleep 5
"$here/check-live.sh" live || die "LIVE SMOKE CHECK FAILED for $short. Roll back now: docs/cto/runbooks/rollback.md"
echo "LIVE DEPLOYED: $short"
