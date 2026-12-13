const accounts = require('../backend/lib/accounts');
// Connectors, ingest endpoint and owner MCP (build spec section 8, tests 21 to 29).
const assert = require('node:assert/strict');
const content = require('../backend/lib/content');
const connectors = require('../backend/lib/connectors');
const apify = require('../backend/lib/connectors/apify');
const youtube = require('../backend/lib/connectors/youtube');
const fixtures = require('./content-fixtures');

module.exports = async function connectorTests(t, { pool, env, server, request, applicant, adminLogin }) {
  const f = fixtures(pool, env, applicant, 'conn'), { store, campaign, ready, submit } = f, system = server.system;
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const all = async (sql, v) => (await pool.query(sql, v)).rows;
  const now = () => String(Math.floor(Date.now() / 1000));
  const ingestTok = () => connectors.issue(pool, { purpose: 'ingest', connectorId: 'claude-mcp', label: 'test' });
  const mcpTok = scopes => connectors.issue(pool, { purpose: 'mcp', label: 'test', scopes });
  const send = (tok, snapshots, ts = now(), route = '/api/connectors/views') => request(route, snapshots === undefined ? undefined : { snapshots }, { ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...(ts ? { 'X-CA-Timestamp': ts } : {}) });
  const snap = (s, u, views, extra = {}) => ({ external_id: `run:${s}:${views}:${extra.tag || ''}`, submission_id: Number(s), post_url: u, views, observed_at: new Date().toISOString(), ...extra, tag: undefined });
  const a = await campaign(), c = await ready(a, 'youtube');
  const u1 = 'https://www.youtube.com/watch?v=connvid1', s1 = await submit(c, a, u1);
  await connectors.toggle(store, 'claude-mcp', true);

  await t.test('connectors 21: ingest refuses missing, wrong, revoked, mcp and stale-timestamp tokens with an empty 401, and stores nothing', async () => {
    const good = await ingestTok(), revoked = await ingestTok(), mcp = await mcpTok(['campaigns:read']);
    await connectors.revoke(pool, (await row('SELECT id FROM connector_tokens WHERE token_hash=$1', [require('../backend/lib/security').tokenHash(revoked)])).id);
    const body = [snap(s1, u1, 10)];
    const before = (await row('SELECT count(*)::int n FROM content_view_snapshots')).n;
    for (const [tok, ts] of [[null, now()], ['cak_ingest_' + 'x'.repeat(43), now()], [revoked, now()], [mcp, now()], [good, null], [good, String(Math.floor(Date.now() / 1000) - 301)], [good, 'abc']]) {
      const r = await send(tok, body, ts);
      assert.equal(r.status, 401); assert.equal(await r.text(), '');
    }
    await connectors.toggle(store, 'claude-mcp', false);
    assert.equal((await send(good, body)).status, 401);
    await connectors.toggle(store, 'claude-mcp', true);
    assert.equal((await row('SELECT count(*)::int n FROM content_view_snapshots')).n, before);
    // Another connector's token is never an ingest token: only the MCP connector takes them.
    await assert.rejects(connectors.issue(pool, { purpose: 'ingest', connectorId: 'apify' }), e => e.status === 400);
  });

  await t.test('connectors 22, 23: replays are duplicates, older counts are stale, wrong links and windows are refused; auto-verify decides the status', async () => {
    const tok = await ingestTok();
    const first = [snap(s1, u1, 100, { external_id: 'r1:a' }), snap(s1, 'https://youtu.be/connvid1', 120, { external_id: 'r1:b', observed_at: new Date(Date.now() + 1000).toISOString() })];
    let r = await (await send(tok, first)).json();
    assert.deepEqual(r.results.map(x => x.result), ['accepted', 'accepted']);
    r = await (await send(tok, first)).json();
    assert.deepEqual(r.results.map(x => x.result), ['duplicate', 'duplicate']);
    const other = await submit(await ready(a, 'youtube'), a, 'https://www.youtube.com/watch?v=connvid2');
    await pool.query("UPDATE content_submissions SET submitted_at=now()-interval '31 days' WHERE id=$1", [other]);
    r = await (await send(tok, [snap(s1, u1, 90, { external_id: 'r2:a', observed_at: new Date(Date.now() - 60000).toISOString() }), snap(s1, 'https://www.youtube.com/watch?v=wrongvid', 5, { external_id: 'r2:b' }),
      snap(other, 'https://www.youtube.com/watch?v=connvid2', 5, { external_id: 'r2:c' }), snap(999999, u1, 5, { external_id: 'r2:d' }), snap(s1, u1, -4, { external_id: 'r2:e', observed_at: new Date(Date.now() + 2000).toISOString() })])).json();
    assert.deepEqual(r.results.map(x => [x.result, x.reason]), [['stale', undefined], ['refused', 'url_mismatch'], ['refused', 'outside_window'], ['refused', 'unknown_submission'], ['refused', 'bad_views']]);
    const rows = await all('SELECT source_kind,connector_id,status FROM content_view_snapshots WHERE connector_id IS NOT NULL');
    assert.ok(rows.length >= 2); assert.ok(rows.every(x => x.source_kind === 'connector' && x.connector_id === 'claude-mcp' && x.status === 'pending'));
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='connector ingest' AND target='claude-mcp' AND detail='accepted 2 of 2'"));
    // Auto-verify on: the count arrives verified and accrues on an approved post.
    await connectors.save(store, 'claude-mcp', { auto_verify: 'on' });
    await content.postAction(pool, s1, 'approve');
    const tok2 = await ingestTok();
    r = await (await send(tok2, [snap(s1, u1, 5000, { external_id: 'r3:a', observed_at: new Date(Date.now() + 3000).toISOString() })])).json();
    assert.equal(r.results[0].result, 'accepted');
    assert.equal((await row("SELECT status FROM content_view_snapshots WHERE external_id='r3:a'")).status, 'verified');
    assert.equal(Number((await row('SELECT sum(amount) n FROM content_earnings WHERE submission_id=$1', [s1])).n), 1000);
    await connectors.save(store, 'claude-mcp', {});
    // The work list carries public links only.
    const work = await (await send(tok2, undefined, now(), '/api/connectors/work')).json();
    assert.ok(work.posts.some(p => p.submission_id === Number(s1) && p.post_url === u1));
    assert.deepEqual(Object.keys(work.posts[0]).sort(), ['platform', 'post_url', 'submission_id', 'tracking_ends_at']);
  });

  await t.test('connectors 24: rotation kills the old token at once; only hashes are stored', async () => {
    const old = await ingestTok(), id = (await row('SELECT id FROM connector_tokens WHERE token_hash=$1', [require('../backend/lib/security').tokenHash(old)])).id;
    const fresh = await connectors.rotate(pool, id);
    assert.equal((await send(old, [snap(s1, u1, 1, { external_id: 'rot:a' })])).status, 401);
    assert.equal((await send(fresh, [snap(s1, u1, 1, { external_id: 'rot:b', observed_at: new Date(Date.now() + 4000).toISOString() })])).status, 200);
    const dump = JSON.stringify(await all('SELECT * FROM connector_tokens'));
    assert.ok(!dump.includes(old) && !dump.includes(fresh) && !dump.includes(old.slice(11)));
    assert.match(old, /^cak_ingest_[\w-]{43}$/);
  });

  await t.test('connectors 25: requests past the limiter for one token get 429', async () => {
    const tok = await ingestTok(), codes = [];
    // Ingest has its own per-token budget of 60 a minute.
    for (let i = 0; i < 61; i++) codes.push((await send(tok, undefined, now(), '/api/connectors/work')).status);
    assert.deepEqual(codes, [...Array(60).fill(200), 429]);
  });

  await t.test('connectors 26: secrets are stored encrypted, never shown, kept on blank and removed by Clear', async () => {
    const secret = 'apify_api_SECRET_value_123';
    await connectors.save(store, 'apify', { token: secret, input_field: 'startUrls', url_field: 'url', views_field: 'playCount', actor_youtube: 'someone~yt' });
    const stored = await row("SELECT config_enc FROM connectors WHERE id='apify'");
    assert.ok(stored.config_enc && !stored.config_enc.includes(secret));
    const admin = await adminLogin();
    const html = await (await request('/admin/connectors/integrations', undefined, { Cookie: admin.cookie })).text();
    assert.ok(!html.includes(secret)); assert.match(html, /Set\. Leave blank to keep it/);
    await connectors.save(store, 'apify', { token: '', input_field: 'startUrls', url_field: 'url', views_field: 'playCount', actor_youtube: 'someone~yt' });
    assert.ok((await connectors.list(store)).connectors.find(x => x.id === 'apify').fields.find(x => x.key === 'token').set);
    await connectors.save(store, 'apify', { clear_token: 'on', input_field: 'startUrls', url_field: 'url', views_field: 'playCount', actor_youtube: 'someone~yt' });
    assert.equal((await connectors.list(store)).connectors.find(x => x.id === 'apify').fields.find(x => x.key === 'token').set, false);
    assert.ok(!(await all('SELECT action,target,detail FROM admin_audit')).some(r => JSON.stringify(r).includes(secret)));
  });

  await t.test('connectors 27: adapters send the key in a header and only post links, drop bad counts, and errors hide secrets', async () => {
    const posts = [{ submission_id: 1, platform: 'youtube', post_url: 'https://www.youtube.com/watch?v=abcdefg', post_key: 'youtube:abcdefg' }, { submission_id: 2, platform: 'youtube', post_url: 'https://youtu.be/hijklmn', post_key: 'youtube:hijklmn' }];
    let seen;
    const fake = items => async (u, o) => { seen = { u: String(u), o }; return { ok: true, status: 200, json: async () => items }; };
    const cfg = { token: 'SECRET-TOKEN', actor_youtube: 'me~actor', input_field: 'startUrls', url_field: 'url', views_field: 'views' };
    const out = await apify.fetchViews(posts, cfg, { fetch: fake([{ url: 'https://youtube.com/watch?v=abcdefg', views: 42 }, { url: 'https://youtu.be/hijklmn', views: 1.5 }]), signal: AbortSignal.timeout(1000) });
    assert.equal(seen.o.headers.Authorization, 'Bearer SECRET-TOKEN'); assert.ok(!seen.u.includes('SECRET'));
    assert.match(seen.u, /^https:\/\/api\.apify\.com\/v2\/acts\/me~actor\/run-sync-get-dataset-items$/);
    assert.deepEqual(JSON.parse(seen.o.body), { startUrls: posts.map(p => p.post_url) });
    assert.deepEqual(out.map(x => [x.submission_id, x.views]), [[1, 42]]); assert.equal(out.errors, 1);
    const yt = await youtube.fetchViews(posts, { api_key: 'YT-SECRET' }, { fetch: fake({ items: [{ id: 'abcdefg', statistics: { viewCount: '1234' } }, { id: 'hijklmn', statistics: {} }] }), signal: AbortSignal.timeout(1000) });
    assert.deepEqual(yt.map(x => [x.submission_id, x.views]), [[1, 1234]]);
    assert.equal(seen.o.headers['X-goog-api-key'], 'YT-SECRET'); assert.ok(!seen.u.includes('YT-SECRET'));
    // A network error through the registry marks the connector in error with a message that carries no secret.
    await connectors.save(store, 'youtube', { api_key: 'YT-SECRET' });
    await connectors.toggle(store, 'youtube', true);
    const r = await connectors.fetchNow(system, 'youtube', async () => { throw new Error('connect failed for key YT-SECRET'); });
    assert.equal(r.error, 'The request failed');
    const y = await row("SELECT status,last_error FROM connectors WHERE id='youtube'");
    assert.equal(y.status, 'error'); assert.ok(!y.last_error.includes('SECRET'));
    await connectors.toggle(store, 'youtube', false);
  });

  const rpc = (tok, method, params, headers = {}) => request('/mcp', { jsonrpc: '2.0', id: 1, method, params }, { ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...headers });
  const call = (tok, name, args) => rpc(tok, 'tools/call', { name, arguments: args }).then(r => r.json());
  await t.test('connectors 28: MCP needs an mcp token, the right scope, an own origin and an intent', async () => {
    const reader = await mcpTok(['campaigns:read', 'submissions:read']), ingest = await ingestTok();
    assert.equal((await rpc(null, 'tools/list')).status, 401);
    assert.equal((await rpc(ingest, 'tools/list')).status, 401);
    assert.equal((await rpc(reader, 'tools/list', {}, { Origin: 'https://evil.example' })).status, 403);
    const list = await (await rpc(reader, 'tools/list')).json();
    assert.ok(list.result.tools.some(x => x.name === 'approve_submission'));
    // Posts are not approved by hand; only a post on an account still waiting to be activated stays pending.
    const d = await ready(a, 'youtube', false), s = await submit(d, a, 'https://www.youtube.com/watch?v=mcpvid1');
    const denied = await call(reader, 'approve_submission', { submission_id: Number(s), intent: 'Testing scope' });
    assert.equal(denied.error.message, 'insufficient_scope');
    assert.equal((await row('SELECT status FROM content_submissions WHERE id=$1', [s])).status, 'pending');
    assert.equal((await call(reader, 'get_submission', { submission_id: Number(s) })).error.code, -32602);
    const reviewer = await mcpTok(['submissions:read', 'submissions:review']);
    await accounts.setStatus(pool, [d.acct.id], 'active', { confirmed: true });
    const ok = await call(reviewer, 'approve_submission', { submission_id: Number(s), intent: 'Clearing the queue' });
    assert.equal(ok.result.structuredContent.changed, true);
    assert.equal((await row('SELECT status FROM content_submissions WHERE id=$1', [s])).status, 'approved');
  });

  await t.test('connectors 29: every MCP call is audited with its intent; repeats change nothing; output has no handles or emails', async () => {
    const tok = await mcpTok(['campaigns:read', 'submissions:read', 'submissions:review']), id = (await row('SELECT max(id) id FROM connector_tokens')).id;
    const d = await ready(a, 'youtube'), s = Number(await submit(d, a, 'https://www.youtube.com/watch?v=mcpvid2'));
    await content.ownerViews(pool, s, { views: '2000' });
    const before = await all('SELECT count(*)::int n FROM admin_audit');
    await call(tok, 'approve_submission', { submission_id: s, intent: 'First approve' });
    const lines = (await row('SELECT count(*)::int n FROM content_earnings WHERE submission_id=$1', [s])).n;
    const again = await call(tok, 'approve_submission', { submission_id: s, intent: 'Second approve' });
    assert.equal(again.result.structuredContent.changed, false);
    assert.equal((await row('SELECT count(*)::int n FROM content_earnings WHERE submission_id=$1', [s])).n, lines);
    await call(tok, 'reject_submission', { submission_id: s, reason_code: 'requirements_not_met', intent: 'Off brief' });
    const ledger = (await row('SELECT count(*)::int n FROM content_earnings WHERE submission_id=$1', [s])).n;
    const rej = await call(tok, 'reject_submission', { submission_id: s, reason_code: 'requirements_not_met', intent: 'Off brief again' });
    assert.equal(rej.result.structuredContent.changed, false);
    assert.equal((await row('SELECT count(*)::int n FROM content_earnings WHERE submission_id=$1', [s])).n, ledger);
    const audit = await all("SELECT action,target,detail FROM admin_audit WHERE target LIKE $1 AND action LIKE 'mcp %' AND action NOT LIKE 'mcp token%' ORDER BY id", [`token:${id}%`]);
    assert.deepEqual(audit.map(r => [r.action, r.detail]), [['mcp approve_submission', 'First approve'], ['mcp approve_submission', 'Second approve'], ['mcp reject_submission', 'Off brief'], ['mcp reject_submission', 'Off brief again']]);
    assert.ok(Number(before[0].n) > 0);
    const tok2 = await mcpTok(['campaigns:read', 'submissions:read']);
    const outs = JSON.stringify([await call(tok2, 'get_submission', { submission_id: s, intent: 'Read' }), await call(tok2, 'get_submission_moderation', { submission_id: s, intent: 'Read' }),
      await call(tok2, 'list_review_queue', { intent: 'Read' }), await call(tok2, 'list_submissions', { intent: 'Read' }), await call(tok2, 'get_campaign_stats', { campaign_id: Number(a), intent: 'Read' })]);
    assert.ok(!outs.includes(d.handle) && !outs.includes(c.handle)); assert.doesNotMatch(outs, /@example\.test|payout_details|bsb|account_number/);
    assert.match(outs, /"formatted":"\$/);
  });
};
