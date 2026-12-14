// scripts/deploy.sh against fake railway and gh commands, in a throw-away git repo with its own origin. Nothing reaches
// Railway or GitHub: the copy's project id is replaced, and the fakes are first on PATH (checked).
// Pre-live review 3, items 3, 4 and 5.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SCRIPT = process.env.DEPLOY_SCRIPT || path.join(__dirname, '..', 'scripts', 'deploy.sh');
const hasTools = ['git', 'jq', 'bash'].every(c => spawnSync('which', [c]).status === 0);

// railway: `deployment list` prints $STATE/list.json (only the newest 20 without --limit, as the real CLI does);
// `up` exits 1 when $STATE/up-fails exists, else adds a new deployment with the status in $STATE/new-status (listed one poll late).
const RAILWAY = `#!/usr/bin/env bash
set -e
if [ "$1 $2" = "deployment list" ]; then
  # A new deployment shows up one listing after the upload, as on Railway, where the first poll can still miss it.
  if [ -e "$STATE/pending.json" ]; then
    if [ -e "$STATE/seen" ]; then jq -s '.[0] + .[1]' "$STATE/pending.json" "$STATE/list.json" > "$STATE/l2"; mv "$STATE/l2" "$STATE/list.json"; rm -f "$STATE/pending.json" "$STATE/seen"; else touch "$STATE/seen"; fi
  fi
  if [[ " $* " == *" --limit "* ]]; then cat "$STATE/list.json"; else jq '.[:20]' "$STATE/list.json"; fi; exit 0
fi
if [ "$1" = up ]; then
  [ ! -e "$STATE/up-fails" ] || exit 1
  msg=""; while [ $# -gt 0 ]; do [ "$1" = -m ] && msg="$2"; shift; done
  jq -n --arg m "$msg" --arg s "$(cat "$STATE/new-status")" '[{id:"new-1",status:$s,createdAt:"2030-01-01T00:00:00Z",meta:{cliMessage:$m}}]' > "$STATE/pending.json"; exit 0
fi
exit 3
`;

test('deploy.sh: waits on its own deployment, fails on upload failure, finds old rollback targets, live only from the reviewed branch', { skip: !hasTools && 'needs git, jq, bash' }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-deploy-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, 'bin'), state = path.join(dir, 'state'), repo = path.join(dir, 'repo'), origin = path.join(dir, 'origin.git');
  for (const d of [bin, state, repo]) fs.mkdirSync(d);
  const put = (f, s) => { fs.writeFileSync(f, s); fs.chmodSync(f, 0o755); };
  put(path.join(bin, 'railway'), RAILWAY);
  put(path.join(bin, 'gh'), '#!/usr/bin/env bash\necho "${CI_RESULT:-success}"\n');
  put(path.join(bin, 'sleep'), '#!/usr/bin/env bash\nexit 0\n');
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, STATE: state, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' };
  assert.equal(execFileSync('bash', ['-c', 'command -v railway'], { env }).toString().trim(), path.join(bin, 'railway'), 'the fake railway is the one used');
  const git = (...a) => execFileSync('git', a, { cwd: repo, env }).toString().trim();
  execFileSync('git', ['init', '-q', '--bare', origin]);
  git('init', '-q', '-b', 'wire-engines');
  fs.mkdirSync(path.join(repo, 'scripts'));
  put(path.join(repo, 'scripts', 'deploy.sh'), fs.readFileSync(SCRIPT, 'utf8').replace(/PROJECT=[\w-]+/, 'PROJECT=fake-project'));
  put(path.join(repo, 'scripts', 'check-live.sh'), '#!/usr/bin/env bash\nexit 0\n');
  put(path.join(repo, 'scripts', 'db-backup.sh'), '#!/usr/bin/env bash\nexit 0\n');
  git('add', '.'); git('commit', '-qm', 'one'); git('remote', 'add', 'origin', origin); git('push', '-q', 'origin', 'wire-engines');
  const sha = git('rev-parse', 'HEAD');
  const deployment = (id, status, s = sha) => ({ id, status, createdAt: '2029-01-01T00:00:00Z', meta: { cliMessage: `git ${s}` } });
  const run = (args, { list, newStatus = 'SUCCESS', upFails = false, ci = 'success' }) => {
    fs.writeFileSync(path.join(state, 'list.json'), JSON.stringify(list));
    fs.writeFileSync(path.join(state, 'new-status'), newStatus);
    for (const f of ['pending.json', 'seen']) fs.rmSync(path.join(state, f), { force: true });
    if (upFails) fs.writeFileSync(path.join(state, 'up-fails'), ''); else fs.rmSync(path.join(state, 'up-fails'), { force: true });
    const r = spawnSync('bash', ['scripts/deploy.sh', ...args], { cwd: repo, env: { ...env, CI_RESULT: ci } });
    return { code: r.status, out: r.stdout.toString() + r.stderr.toString() };
  };

  await t.test('item 3: an older SUCCESS of the same commit does not pass a new build that fails', () => {
    const r = run([], { list: [deployment('old-ok', 'SUCCESS')], newStatus: 'FAILED' });
    assert.equal(r.code, 1, r.out); assert.match(r.out, /deployment new-1 is FAILED/);
  });
  await t.test('item 3: an older REMOVED of the same commit does not fail a working rollback', () => {
    const r = run(['--ref', sha], { list: [deployment('old-gone', 'REMOVED')], newStatus: 'SUCCESS', ci: 'none' });
    assert.equal(r.code, 0, r.out); assert.match(r.out, /deployment new-1 is SUCCESS/);
  });
  await t.test('item 3: a failed railway up stops at once', () => {
    const r = run([], { list: [], upFails: true });
    assert.equal(r.code, 1, r.out); assert.match(r.out, /railway up to creator-army-demo failed/);
  });
  await t.test('item 4: a rollback target older than the newest 20 deployments is found', () => {
    const list = [...Array.from({ length: 25 }, (_, i) => deployment(`d${i}`, 'REMOVED', 'f'.repeat(40))), deployment('old', 'REMOVED')];
    const r = run(['--ref', sha], { list, ci: 'none' });
    assert.equal(r.code, 0, r.out); assert.match(r.out, /allowed because it was deployed before/);
  });
  await t.test('item 4: a large deployment list does not turn a match into a refusal (SIGPIPE under pipefail)', () => {
    const pad = 'x'.repeat(2000), list = [deployment('old', 'REMOVED'), ...Array.from({ length: 1500 }, (_, i) => ({ ...deployment(`p${i}`, 'REMOVED', 'e'.repeat(40)), pad }))];
    const r = run(['--ref', sha], { list, ci: 'none' });
    assert.equal(r.code, 0, r.out); assert.match(r.out, /allowed because it was deployed before/);
  });
  await t.test('item 5: --live refuses a green commit that is not on the reviewed branch', () => {
    git('checkout', '-q', '-b', 'scratch'); fs.writeFileSync(path.join(repo, 'x.txt'), 'x'); git('add', 'x.txt'); git('commit', '-qm', 'scratch'); git('push', '-q', 'origin', 'scratch');
    const r = run(['--live'], { list: [] });
    git('checkout', '-q', 'wire-engines');
    assert.equal(r.code, 1, r.out); assert.match(r.out, /not on origin\/wire-engines/); assert.doesNotMatch(r.out, /deploying/);
  });
});
