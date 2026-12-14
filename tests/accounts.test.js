// Accounts hub: IDOR, activation audit, ingest only for active accounts, attach once per URL, suspend stops ingest.
const assert = require('node:assert/strict');
const content = require('../backend/lib/content');
const connectors = require('../backend/lib/connectors');
const accounts = require('../backend/lib/accounts');
const fixtures = require('./content-fixtures');
const creatorSession = require('./creator-session');

module.exports = async function accountTests(t, { pool, env, server, request, cookies, csrf, applicant, adminLogin }) {
  const f = fixtures(pool, env, applicant, 'acct'), { store, campaign, ready, url } = f;
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const count = async (sql, v) => (await row(sql, v)).n;
  const now = () => String(Math.floor(Date.now() / 1000));
  const call = async (...a) => { const r = await request(...a); await r.text(); return r; };
  const session = async c => { const cookie = await creatorSession(pool, env, c.dashboard); return { cookie, key: csrf(await (await request('/hub', undefined, { Cookie: cookie })).text()) }; };
  await connectors.toggle(store, 'claude-mcp', true);
  // A fresh token per call: the limiter allows a handful of requests per token.
  const ingest = async body => request('/api/connectors/views', body, { Authorization: 'Bearer ' + await connectors.issue(pool, { purpose: 'ingest', connectorId: 'claude-mcp', label: 'acct' }), 'X-CA-Timestamp': now() });
  let seq = 0;
  const found = (c, views, u = url(c.platform, c.handle)) => ({ external_id: `acct-run:${++seq}`, post_url: u, posted_at: new Date(Date.now() - 3600000).toISOString(), views, observed_at: new Date(Date.now() + seq).toISOString() });

  await t.test('accounts 1: a creator sees only their own accounts; other ids are 404; the console is closed to creators', async () => {
    const A = await ready(null, 'tiktok', false), B = await ready(null, 'tiktok', false);
    const as = await session(A.r), bs = await session(B.r);
    const mine = await (await request('/hub/settings', undefined, { Cookie: as.cookie })).text(), theirs = await (await request('/hub/settings', undefined, { Cookie: bs.cookie })).text();
    assert.match(mine, new RegExp(`@${A.handle}<`)); assert.doesNotMatch(theirs, new RegExp(`@${A.handle}<`));
    assert.match(mine, /Waiting for review/);
    assert.equal((await call(`/hub/accounts/${A.acct.id}/remove`, { csrf: bs.key, confirm: 'on' }, { Cookie: bs.cookie })).status, 404);
    assert.equal((await row('SELECT status FROM content_accounts WHERE id=$1', [A.acct.id])).status, 'pending');
    assert.equal((await call(`/admin/accounts/${A.acct.id}`, undefined, { Cookie: bs.cookie })).status, 302);
    assert.equal((await call(`/admin/accounts/${A.acct.id}/activate`, { csrf: bs.key, confirm: 'on' }, { Cookie: bs.cookie })).status, 401);
    // Remove is suspend and hide: the row and its history stay.
    assert.equal((await call(`/hub/accounts/${A.acct.id}/remove`, { csrf: as.key, confirm: 'on' }, { Cookie: as.cookie })).status, 303);
    const gone = await row('SELECT status,removed_at FROM content_accounts WHERE id=$1', [A.acct.id]);
    assert.equal(gone.status, 'suspended'); assert.ok(gone.removed_at);
    assert.doesNotMatch(await (await request('/hub/settings', undefined, { Cookie: as.cookie })).text(), new RegExp(`@${A.handle}<`));
  });

  await t.test('accounts 2: activation needs the confirm box and is audited, one by one and in bulk', async () => {
    const admin = await adminLogin(), A = await ready(null, 'tiktok', false), B = await ready(null, 'youtube', false), C = await ready(null, 'x', false);
    assert.equal((await call(`/admin/accounts/${A.acct.id}/activate`, { csrf: admin.key }, { Cookie: admin.cookie })).status, 400);
    assert.equal((await row('SELECT status FROM content_accounts WHERE id=$1', [A.acct.id])).status, 'pending');
    assert.equal((await call(`/admin/accounts/${A.acct.id}/activate`, { csrf: admin.key, confirm: 'on' }, { Cookie: admin.cookie })).status, 303);
    const a = await row('SELECT * FROM content_accounts WHERE id=$1', [A.acct.id]);
    assert.equal(a.status, 'active'); assert.ok(a.activated_at); assert.equal(a.activated_by, 'owner');
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='account activate' AND target=$1", [`account:${A.acct.id}`]));
    const bulk = { csrf: admin.key, action: 'activate', [`id_${B.acct.id}`]: 'on', [`id_${C.acct.id}`]: 'on' };
    assert.equal((await call('/admin/accounts/bulk', bulk, { Cookie: admin.cookie })).status, 400);
    assert.equal((await call('/admin/accounts/bulk', { ...bulk, confirm: 'on' }, { Cookie: admin.cookie })).status, 303);
    assert.equal(await count("SELECT count(*)::int n FROM content_accounts WHERE id = ANY($1) AND status='active'", [[B.acct.id, C.acct.id]]), 2);
    assert.equal(await count("SELECT count(*)::int n FROM admin_audit WHERE action='account activate' AND target = ANY($1)", [[`account:${B.acct.id}`, `account:${C.acct.id}`]]), 2);
    assert.equal((await call('/admin/accounts/bulk', { csrf: admin.key, action: 'suspend', [`id_${C.acct.id}`]: 'on' }, { Cookie: admin.cookie })).status, 303);
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='account suspend' AND target=$1", [`account:${C.acct.id}`]));
    for (const route of ['/admin/accounts', `/admin/accounts/${A.acct.id}`, '/admin/accounts?status=pending&platform=tiktok']) {
      const res = await request(route, undefined, { Cookie: admin.cookie }), html = await res.text();
      assert.equal(res.status, 200, route); assert.doesNotMatch(html, /style="|[–—]/, route); assert.doesNotMatch(html, /class="(tile|tiles)"/, route);
    }
  });

  await t.test('accounts 3: ingest stores posts for active accounts and refuses pending ones with an audit line', async () => {
    const P = await ready(null, 'tiktok', false), A = await ready(null, 'tiktok');
    const r = await (await ingest({ accounts: [{ account_id: Number(P.acct.id), posts: [found(P, 10)] }, { account_id: Number(A.acct.id), followers: 1200, posts: [found(A, 50), found(A, 70)] }, { account_id: 99999999, posts: [] }] })).json();
    assert.deepEqual(r.accounts.map(x => [x.result, x.reason]), [['refused', 'account_not_active'], ['accepted', undefined], ['refused', 'unknown_account']]);
    assert.deepEqual(r.accounts[1].posts.map(p => p.result), ['accepted', 'accepted']);
    assert.equal(await count('SELECT count(*)::int n FROM content_account_posts WHERE account_id=$1', [P.acct.id]), 0);
    assert.equal(await count('SELECT count(*)::int n FROM content_account_posts WHERE account_id=$1', [A.acct.id]), 2);
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='connector ingest refused' AND target=$1", [`account:${P.acct.id}`]));
    const a = await row('SELECT * FROM content_accounts WHERE id=$1', [A.acct.id]);
    assert.equal(a.last_sync_status, 'ok'); assert.equal(Number(a.follower_count), 1200); assert.equal(a.last_sync_source, 'claude-mcp');
    // A post from someone else's handle is refused.
    const other = await (await ingest({ accounts: [{ account_id: Number(A.acct.id), posts: [found(A, 5, url('tiktok', 'someone_else'))] }] })).json();
    assert.equal(other.accounts[0].posts[0].reason, 'handle_mismatch');
  });

  await t.test('accounts 4: attach makes exactly one owner submission and keeps the once-per-URL rule', async () => {
    const admin = await adminLogin(), k = await campaign(), A = await ready(k, 'tiktok'), u = url('tiktok', A.handle);
    await ingest({ accounts: [{ account_id: Number(A.acct.id), posts: [found(A, 300, u)] }] });
    const p = await row('SELECT id FROM content_account_posts WHERE url=$1', [u]);
    const res = await call(`/admin/account-posts/${p.id}/attach`, { csrf: admin.key, campaign_id: String(k) }, { Cookie: admin.cookie });
    assert.equal(res.status, 303);
    const subs = (await pool.query('SELECT * FROM content_submissions WHERE post_key=$1', [content.postKey(u)])).rows;
    assert.equal(subs.length, 1); assert.equal(subs[0].source, 'owner'); assert.equal(String(subs[0].account_id), String(A.acct.id));
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='account post attached' AND target=$1", [`post:${subs[0].id}`]));
    assert.equal((await call(`/admin/account-posts/${p.id}/attach`, { csrf: admin.key, campaign_id: String(k) }, { Cookie: admin.cookie })).status, 409);
    await assert.rejects(f.submit(A, k, u), e => e.status === 409);
    assert.equal(await count('SELECT count(*)::int n FROM content_submissions WHERE post_key=$1', [content.postKey(u)]), 1);
    // A later count on the attached post also lands on the submission.
    await ingest({ accounts: [{ account_id: Number(A.acct.id), posts: [found(A, 450, u)] }] });
    assert.ok(await row("SELECT 1 FROM content_view_snapshots WHERE submission_id=$1 AND connector_id='claude-mcp' AND reported_views=450", [subs[0].id]));
    // A creator not in the campaign cannot get a post attached; ignore is audited.
    const B = await ready(null, 'tiktok'), ub = url('tiktok', B.handle);
    await ingest({ accounts: [{ account_id: Number(B.acct.id), posts: [found(B, 9, ub)] }] });
    const pb = await row('SELECT id FROM content_account_posts WHERE url=$1', [ub]);
    await assert.rejects(accounts.attach(store, pb.id, k), e => e.status === 409);
    await accounts.ignore(pool, pb.id);
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='account post ignored' AND target=$1", [`account_post:${pb.id}`]));
  });

  await t.test('accounts 5: suspend stops ingest at once', async () => {
    const A = await ready(null, 'instagram');
    let r = await (await ingest({ accounts: [{ account_id: Number(A.acct.id), posts: [found(A, 20)] }] })).json();
    assert.equal(r.accounts[0].result, 'accepted');
    const before = await count('SELECT count(*)::int n FROM content_account_post_views v JOIN content_account_posts p ON p.id=v.post_id WHERE p.account_id=$1', [A.acct.id]);
    await accounts.setStatus(pool, [A.acct.id], 'suspended');
    r = await (await ingest({ accounts: [{ account_id: Number(A.acct.id), posts: [found(A, 30)] }] })).json();
    assert.equal(r.accounts[0].reason, 'account_not_active');
    assert.equal(await count('SELECT count(*)::int n FROM content_account_post_views v JOIN content_account_posts p ON p.id=v.post_id WHERE p.account_id=$1', [A.acct.id]), before);
    assert.ok(await row("SELECT 1 FROM content_account_syncs WHERE account_id=$1 AND result='refused'", [A.acct.id]));
    // The Apify pass skips it too: only active accounts are listed.
    assert.ok(!(await accounts.active(store)).some(x => x.account_id === Number(A.acct.id)));
  });

  await t.test('accounts 6: owner MCP lists active accounts with read scope and activates only with write scope and confirmed', async () => {
    const A = await ready(null, 'youtube', false), rpc = (tk, name, args) => request('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { intent: 'test', ...args } } }, { Authorization: 'Bearer ' + tk });
    const read = await connectors.issue(pool, { purpose: 'mcp', label: 't', scopes: ['accounts:read'] }), write = await connectors.issue(pool, { purpose: 'mcp', label: 't', scopes: ['accounts:read', 'accounts:write'] });
    assert.equal((await (await rpc(read, 'activate_account', { account_id: Number(A.acct.id), confirmed: true })).json()).error.message, 'insufficient_scope');
    let out = await (await rpc(write, 'activate_account', { account_id: Number(A.acct.id), confirmed: false })).json();
    assert.equal(out.result.isError, true);
    out = await (await rpc(write, 'activate_account', { account_id: Number(A.acct.id), confirmed: true })).json();
    assert.equal(out.result.structuredContent.changed, true);
    const list = (await (await rpc(read, 'list_active_accounts', {})).json()).result.structuredContent.items;
    const mine = list.find(x => x.account_id === Number(A.acct.id));
    assert.equal(mine.handle, A.handle); assert.deepEqual(Object.keys(mine).sort(), ['account_id', 'handle', 'last_sync_at', 'platform', 'profile_url']);
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='account activate' AND target=$1 AND detail='mcp'", [`account:${A.acct.id}`]));
    assert.equal((await row('SELECT activated_by FROM content_accounts WHERE id=$1', [A.acct.id])).activated_by, 'mcp');
  });

  await t.test('accounts 7: the Apify adapter lists posts for active accounts behind owner settings', async () => {
    const A = await ready(null, 'facebook'), sys = server.system;
    await connectors.save(store, 'apify', { token: 'apify-test-token', input_field: 'startUrls', url_field: 'url', views_field: 'views', profile_actor_facebook: 'someone~fb-profile', profile_input_field: 'profiles', followers_field: 'followers' });
    await connectors.toggle(store, 'apify', true);
    const u = url('facebook', A.handle), seen = [];
    const fake = async (href, init) => { seen.push(JSON.parse(init.body)); return { ok: true, json: async () => JSON.parse(init.body).profiles ? [{ url: u, views: 77, followers: 400 }] : [] }; };
    await connectors.fetchNow(sys, 'apify', fake);
    assert.ok(seen.some(b => Array.isArray(b.profiles) && b.profiles.some(p => p.includes(A.handle))));
    const p = await row('SELECT p.id,(SELECT views FROM content_account_post_views v WHERE v.post_id=p.id) AS views FROM content_account_posts p WHERE p.url=$1', [u]);
    assert.equal(Number(p.views), 77);
    assert.equal(Number((await row('SELECT follower_count FROM content_accounts WHERE id=$1', [A.acct.id])).follower_count), 400);
    await connectors.toggle(store, 'apify', false);
  });
  await t.test('accounts 8: attach follows the submit rules: known post time, after the start, inside the window, current terms', async () => {
    const k = await campaign(), A = await ready(k, 'tiktok'), subs = async u => count('SELECT count(*)::int n FROM content_submissions WHERE post_key=$1', [content.postKey(u)]);
    const postId = async it => { await ingest({ accounts: [{ account_id: Number(A.acct.id), posts: [it] }] }); return (await row('SELECT id FROM content_account_posts WHERE url=$1', [it.post_url])).id; };
    const old = { ...found(A, 2000000), posted_at: new Date(Date.now() - 49 * 3600000).toISOString() };
    await assert.rejects(accounts.attach(store, await postId(old), k), e => e.status === 409 && /submit window/.test(e.publicMessage));
    assert.equal(await subs(old.post_url), 0);
    const early = { ...found(A, 100), posted_at: new Date(Date.now() - 2 * 3600000).toISOString() };
    await assert.rejects(accounts.attach(store, await postId(early), k), e => e.status === 409 && /after the campaign started/.test(e.publicMessage));
    const unknown = { ...found(A, 100), posted_at: undefined };
    await assert.rejects(accounts.attach(store, await postId(unknown), k), e => e.status === 409 && /do not know when/.test(e.publicMessage));
    const ok = found(A, 100), id = await postId(ok);
    await pool.query('UPDATE creators SET content_terms_version=NULL WHERE id=$1', [A.cr.id]);
    await assert.rejects(accounts.attach(store, id, k), e => e.status === 409 && /terms/.test(e.publicMessage));
    assert.deepEqual((await accounts.detail(store, A.acct.id)).campaigns, []);
    await content.acceptTerms(pool, A.cr, content.terms().version);
    assert.ok(await accounts.attach(store, id, k));
    assert.equal(await subs(ok.post_url), 1);
  });

  await t.test('accounts 9: a link with no handle stays unconfirmed, a second claim is disputed, a named author moves it, and attach waits for the owner', async () => {
    const admin = await adminLogin(), k = await campaign(), A = await ready(k, 'youtube'), B = await ready(k, 'youtube'), u = url('youtube');
    const post = () => row('SELECT * FROM content_account_posts WHERE post_key=$1', [content.postKey(u)]);
    await ingest({ accounts: [{ account_id: Number(A.acct.id), posts: [found(A, 10, u)] }] });
    let p = await post();
    assert.equal(String(p.account_id), String(A.acct.id)); assert.equal(p.owner_confirmed_at, null);
    await assert.rejects(accounts.attach(store, p.id, k), e => e.status === 409 && /Confirm this post/.test(e.publicMessage));
    let r = await (await ingest({ accounts: [{ account_id: Number(B.acct.id), posts: [found(B, 11, u)] }] })).json();
    assert.equal(r.accounts[0].posts[0].reason, 'other_account');
    assert.ok((await post()).disputed_at);
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='account post disputed' AND target=$1", [`account_post:${p.id}`]));
    r = await (await ingest({ accounts: [{ account_id: Number(A.acct.id), posts: [{ ...found(A, 12, u), author: 'someone_else' }] }] })).json();
    assert.equal(r.accounts[0].posts[0].reason, 'handle_mismatch');
    r = await (await ingest({ accounts: [{ account_id: Number(B.acct.id), posts: [{ ...found(B, 13, u), author: '@' + B.handle }] }] })).json();
    assert.equal(r.accounts[0].posts[0].result, 'accepted');
    p = await post();
    assert.equal(String(p.account_id), String(B.acct.id)); assert.ok(p.owner_confirmed_at); assert.equal(p.disputed_at, null);
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='account post moved' AND target=$1", [`account_post:${p.id}`]));
    // The owner can confirm an unconfirmed post by hand; the box is required and the action is audited.
    const u2 = url('youtube');
    await ingest({ accounts: [{ account_id: Number(A.acct.id), posts: [found(A, 14, u2)] }] });
    const p2 = await row('SELECT id FROM content_account_posts WHERE url=$1', [u2]);
    assert.equal((await call(`/admin/account-posts/${p2.id}/confirm`, { csrf: admin.key }, { Cookie: admin.cookie })).status, 400);
    assert.equal((await call(`/admin/account-posts/${p2.id}/confirm`, { csrf: admin.key, confirm: 'on' }, { Cookie: admin.cookie })).status, 303);
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='account post owner confirmed' AND target=$1", [`account_post:${p2.id}`]));
    assert.ok(await accounts.attach(store, p2.id, k));
    const html = await (await request(`/admin/accounts/${A.acct.id}`, undefined, { Cookie: admin.cookie })).text();
    assert.doesNotMatch(html, /style="|[–—]/);
  });

  await t.test('accounts 10: an account removed and added again keeps its posts', async () => {
    const A = await ready(null, 'tiktok'), u = url('tiktok', A.handle);
    await ingest({ accounts: [{ account_id: Number(A.acct.id), posts: [found(A, 10, u)] }] });
    await content.removeAccount(pool, A.cr, A.acct.id);
    await content.declareAccount(store, A.cr, { platform: 'tiktok', handle: A.handle });
    const again = (await content.accounts(store, A.cr.id)).find(a => a.platform === 'tiktok');
    assert.notEqual(String(again.id), String(A.acct.id));
    await accounts.setStatus(pool, [again.id], 'active', { confirmed: true });
    const r = await (await ingest({ accounts: [{ account_id: Number(again.id), posts: [found(A, 20, u)] }] })).json();
    assert.equal(r.accounts[0].posts[0].result, 'accepted');
    assert.equal(String((await row('SELECT account_id FROM content_account_posts WHERE url=$1', [u])).account_id), String(again.id));
    assert.equal((await accounts.detail(store, again.id)).posts.length, 1);
  });

  await t.test('accounts 11: refused and all-refused passes show on the account instead of a stale OK', async () => {
    const A = await ready(null, 'tiktok'), sync = () => row('SELECT * FROM content_account_syncs WHERE account_id=$1 ORDER BY id DESC LIMIT 1', [A.acct.id]);
    await ingest({ accounts: [{ account_id: Number(A.acct.id), posts: [found(A, 5, url('tiktok', 'someone_else')), found(A, 6, url('tiktok', 'someone_else'))] }] });
    assert.equal((await row('SELECT last_sync_status FROM content_accounts WHERE id=$1', [A.acct.id])).last_sync_status, 'error');
    const s = await sync(); assert.equal(s.result, 'error'); assert.match(s.detail, /^2 refused: 2 handle_mismatch$/);
    await ingest({ accounts: [{ account_id: Number(A.acct.id), posts: [found(A, 7)] }] });
    assert.equal((await row('SELECT last_sync_status FROM content_accounts WHERE id=$1', [A.acct.id])).last_sync_status, 'ok');
    await accounts.setStatus(pool, [A.acct.id], 'suspended');
    await ingest({ accounts: [{ account_id: Number(A.acct.id), posts: [found(A, 8)] }] });
    const a = await row('SELECT last_sync_status,last_sync_source FROM content_accounts WHERE id=$1', [A.acct.id]);
    assert.equal(a.last_sync_status, 'refused'); assert.equal(a.last_sync_source, 'claude-mcp');
  });

  await t.test('accounts 12: a resent count still reaches the submission when the first pass stopped after the account view', async () => {
    const k = await campaign(), A = await ready(k, 'tiktok'), u = url('tiktok', A.handle), sid = await f.submit(A, k, u), obs = found(A, 321, u);
    const p = await row("INSERT INTO content_account_posts(account_id,post_key,url,found_by,owner_confirmed_at) VALUES($1,$2,$3,'claude-mcp',now()) RETURNING id", [A.acct.id, content.postKey(u), u]);
    await pool.query("INSERT INTO content_account_post_views(post_id,source,external_id,views,observed_at) VALUES($1,'claude-mcp',$2,$3,$4)", [p.id, obs.external_id, 321, obs.observed_at]);
    const r = await (await ingest({ accounts: [{ account_id: Number(A.acct.id), posts: [obs] }] })).json();
    assert.equal(r.accounts[0].posts[0].result, 'duplicate');
    assert.ok(await row("SELECT 1 FROM content_view_snapshots WHERE submission_id=$1 AND connector_id='claude-mcp' AND reported_views=321", [sid]));
  });

  await t.test('accounts 13: an MCP session is not cut off after a handful of calls', async () => {
    const tk = await connectors.issue(pool, { purpose: 'mcp', label: 't', scopes: ['accounts:read'] });
    const rpc = (method, params, id = 1) => call('/mcp', { jsonrpc: '2.0', ...(id == null ? {} : { id }), method, ...(params ? { params } : {}) }, { Authorization: 'Bearer ' + tk });
    const codes = [(await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })).status,
      (await rpc('notifications/initialized', undefined, null)).status, (await rpc('tools/list', {})).status];
    for (let i = 0; i < 10; i++) codes.push((await rpc('tools/call', { name: 'list_active_accounts', arguments: { intent: 'test' } })).status);
    assert.ok(!codes.includes(429), codes.join(','));
  });
  await t.test('accounts 14: weekly kit batches need a kit:write key and a file, and land as images or reels', async () => {
    const base = `http://127.0.0.1:${server.address().port}`;
    const send = async (key, withFile = true) => { const f = new FormData(); f.append('title', 'Batch reel'); f.append('body', 'Batch caption'); f.append('platform', 'tiktok');
      if (withFile) f.append('media', new Blob([Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(64)])], { type: 'video/mp4' }), 'r.mp4');
      const r = await fetch(base + '/api/kit/items', { method: 'POST', headers: key ? { Authorization: 'Bearer ' + key } : {}, body: f }); return { status: r.status, body: await r.json().catch(() => null) }; };
    const read = await connectors.issue(pool, { purpose: 'mcp', label: 't', scopes: ['accounts:read'] }), kit = await connectors.issue(pool, { purpose: 'mcp', label: 't', scopes: ['kit:write'] });
    assert.equal((await send(null)).status, 401);
    assert.equal((await send(read)).status, 403);
    assert.equal((await send(kit, false)).status, 400);
    const ok = await send(kit);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const item = await row('SELECT * FROM hub_items WHERE id=$1', [ok.body.id]);
    assert.equal(item.item_type, 'reel'); assert.equal(item.media_kind, 'video'); assert.equal(item.published, true); assert.equal(item.platform, 'tiktok');
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action LIKE 'items/content/save (batch key)%' AND target=$1", [String(ok.body.id)]));
    await pool.query('DELETE FROM hub_items WHERE id=$1', [ok.body.id]);
  });
};
