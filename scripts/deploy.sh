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
# --live also refuses a commit that is not on the reviewed branch (origin/$RELEASE_BRANCH).
# Every deployment it makes is tagged "git <sha>" in Railway, which is the record --ref reads.
# Deploys `git archive` of the commit, so untracked or ignored files on this machine can never reach Railway.
# Needs: git, gh (logged in), railway CLI (logged in), curl, jq. Never prints environment values.
set -euo pipefail
PROJECT=2fa880cc-16b7-4503-9d2a-e8be8c848953 ENVIRONMENT=production RELEASE_BRANCH=wire-engines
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
# Live only from the reviewed branch: green CI on a scratch branch is not a review.
if [ "$live" = 1 ]; then git merge-base --is-ancestor "$sha" "origin/$RELEASE_BRANCH" || die "$short is not on origin/$RELEASE_BRANCH, the reviewed branch. Live deploys only from it."; fi

# 3. Tests: CI green for this exact commit. A rollback target that ran before is allowed without it.
# The whole history (the default list is the newest 20 only), read into a variable first: under pipefail, grep -q closing the
# pipe early would kill railway with SIGPIPE and turn a match into a refusal.
deployments() { railway deployment list -p "$PROJECT" -e "$ENVIRONMENT" -s "$1" --limit 1000 --json 2>/dev/null; }
previously_deployed() { local out; out="$(deployments "$1")" || return 1; grep -q "git $sha" <<<"$out"; }
ci="$(gh run list --commit "$sha" --workflow CI --json status,conclusion --jq '[.[] | select(.status=="completed")][0].conclusion // "none"' 2>/dev/null || echo none)"
if [ "$ci" != success ]; then
  if [ "$ref" != HEAD ] && { previously_deployed creator-army-demo || previously_deployed creator-army; }; then
    echo "note: CI is '$ci' for $short, allowed because it was deployed before (rollback)"
  else
    die "CI for $short is '$ci', not success. See: gh run list --commit $sha"
  fi
else echo "PASS  CI green for $short"; fi

# Upload exactly the commit's files and wait for Railway to report the final status of THE deployment this upload made.
# A commit deployed before (rollback, redeploy, demo then live) has older deployments with the same tag; those are excluded
# by id, so an old SUCCESS cannot pass a new build and an old REMOVED cannot fail a working rollback.
deploy() {
  local service="$1" dir status id="" before out
  dir="$(mktemp -d)"; trap 'rm -rf "$dir"' RETURN
  git archive "$sha" | tar -x -C "$dir"
  before="$(deployments "$service" | jq -c '[.[].id]')" || { echo "FAIL  cannot list $service deployments" >&2; return 1; }
  echo "deploying $short to $service"
  # Called as `deploy ... || die`, so set -e is off in here: every failure must return explicitly.
  railway up "$dir" --path-as-root -p "$PROJECT" -e "$ENVIRONMENT" -s "$service" --detach -m "git $sha" >/dev/null || { echo "FAIL  railway up to $service failed" >&2; return 1; }
  for _ in $(seq 1 90); do
    sleep 10
    out="$(deployments "$service")" || continue
    if [ -z "$id" ]; then
      id="$(jq -r --argjson before "$before" --arg msg "git $sha" '[.[] | select((.meta.cliMessage // "") == $msg and (.id as $i | $before | index($i) | not))][0].id // ""' <<<"$out")"
      [ -n "$id" ] || continue
    fi
    status="$(jq -r --arg id "$id" '.[] | select(.id == $id) | .status' <<<"$out")"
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
deploy creator-army || die "live deploy failed. The previous live deployment keeps serving until a new one is healthy. See docs/engineering/runbooks/failed-deploy.md"
sleep 5
"$here/check-live.sh" live || die "LIVE SMOKE CHECK FAILED for $short. Roll back now: docs/engineering/runbooks/rollback.md"
echo "LIVE DEPLOYED: $short"
