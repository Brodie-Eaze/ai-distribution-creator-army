// Instagram and TikTok login links: state binding, ownership, activation, token storage, sync with refresh, expiry and disconnect.
// The platforms are faked at fetch; nothing leaves the machine.
const assert = require('node:assert/strict');
const connectors = require('../backend/lib/connectors');
const fixtures = require('./content-fixtures');
const creatorSession = require('./creator-session');

module.exports = async function socialTests(t, { pool, env, server, request, cookies, csrf, applicant }) {
  const f = fixtures(pool, env, applicant, 'soc'), { store, ready } = f, system = server.system;
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const session = async c => { const cookie = await creatorSession(pool, env, c.dashboard); return { cookie, key: csrf(await (await request('/hub', undefined, { Cookie: cookie })).text()) }; };
  const page = async s => (await request('/hub/settings', undefined, { Cookie: s.cookie })).text();
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  // Fake platforms. `seen` keeps every call so the test can check what was sent.
  let platform = () => json({}, 404);
  const seen = [], realFetch = globalThis.fetch;
  const fake = async (url, init = {}) => { const u = new URL(url); seen.push({ u, init }); return platform(u, init); };
  globalThis.fetch = (url, init) => /instagram\.com|tiktokapis\.com/.test(String(url)) ? fake(url, init) : realFetch(url, init);
  const connect = async (s, p) => {
    const res = await request(`/hub/connect/${p}`, undefined, { Cookie: s.cookie });
    assert.equal(res.status, 302);
    return new URL(res.headers.get('location'));
  };
  const callback = async (s, p, q) => {
    const res = await request(`/hub/connect/${p}/callback?${new URLSearchParams(q)}`, undefined, { Cookie: s.cookie });
    assert.equal(res.status, 302, await res.text());
    return new URL(res.headers.get('location'), 'http://x');
  };

  try {
    await t.test('social 1: Instagram login links the account, activates it, keeps the token sealed and refuses reuse and other creators', async () => {
      const A = await ready(null, 'tiktok', false), as = await session(A.r), ig = `soc_ig_${Date.now()}`;
      // Off: no login, the handle dialog instead.
      assert.doesNotMatch(await page(as), /href="\/hub\/connect\/instagram"/);
      await connectors.save(store, 'instagram', { client_id: 'app123', client_secret: 'IG-SECRET' });
      await connectors.toggle(store, 'instagram', true);
      const html = await page(as);
      assert.match(html, /class="conn-grid"/); assert.match(html, /href="\/hub\/connect\/instagram"/); assert.doesNotMatch(html, /style="|[–—]/);
      const go = await connect(as, 'instagram');
      assert.equal(go.origin + go.pathname, 'https://www.instagram.com/oauth/authorize');
      assert.equal(go.searchParams.get('redirect_uri'), `${new URL(env.PUBLIC_URL).origin}/hub/connect/instagram/callback`);
      assert.match(go.searchParams.get('scope'), /instagram_business_manage_insights/);
      const state = go.searchParams.get('state');
      assert.equal((await callback(as, 'instagram', { state: 'wrong', code: 'c' })).searchParams.get('result'), 'expired');
      platform = u => u.pathname === '/oauth/access_token' ? json({ data: [{ access_token: 'IG-SHORT', user_id: 'igu1', permissions: 'instagram_business_basic' }] })
        : u.pathname === '/access_token' ? json({ access_token: 'IG-LONG', token_type: 'bearer', expires_in: 5184000 })
        : u.pathname.endsWith('/me') ? json({ user_id: 'igu1', username: ig, followers_count: 900 }) : json({}, 404);
      assert.equal((await callback(as, 'instagram', { state, code: 'abc#_' })).searchParams.get('result'), 'ok');
      assert.equal(seen.find(c => c.u.pathname === '/oauth/access_token').init.body.get('code'), 'abc');
      const acct = await row("SELECT a.*,l.token_enc,l.status AS link FROM content_accounts a JOIN social_links l ON l.account_id=a.id WHERE a.creator_id=$1 AND a.platform='instagram'", [A.cr.id]);
      assert.equal(acct.status, 'active'); assert.equal(acct.activated_by, 'login'); assert.equal(acct.link, 'linked'); assert.equal(Number(acct.follower_count), 900);
      assert.doesNotMatch(acct.token_enc, /IG-LONG/);
      assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='account linked' AND target=$1", [`account:${acct.id}`]));
      assert.match(await page(as), /✓<\/span> Connected/);
      assert.equal((await callback(as, 'instagram', { state, code: 'abc' })).searchParams.get('result'), 'expired', 'a state works once');
      // The same Instagram user cannot feed a second creator.
      const B = await ready(null, 'tiktok', false), bs = await session(B.r);
      assert.equal((await callback(bs, 'instagram', { state: (await connect(bs, 'instagram')).searchParams.get('state'), code: 'x' })).searchParams.get('result'), 'taken');
      // Cancel on Instagram.
      assert.equal((await callback(bs, 'instagram', { state: (await connect(bs, 'instagram')).searchParams.get('state'), error: 'access_denied' })).searchParams.get('result'), 'cancelled');

      // Sync: recent posts with insights; albums skipped; metrics kept; token never in a log line.
      platform = u => u.pathname.endsWith('/me') ? json({ username: ig, followers_count: 950 })
        : u.pathname.endsWith('/me/media') ? json({ data: [{ id: '1801', permalink: 'https://www.instagram.com/reel/socREEL1/', timestamp: new Date(Date.now() - 3600000).toISOString(), media_type: 'VIDEO', like_count: 7, comments_count: 2 },
          { id: '1802', permalink: 'https://www.instagram.com/p/socALBUM1/', media_type: 'CAROUSEL_ALBUM' }] })
        : u.pathname.endsWith('/1801/insights') ? json({ data: [{ name: 'views', values: [{ value: 1234 }] }, { name: 'reach', values: [{ value: 800 }] }, { name: 'shares', values: [{ value: 5 }] }] }) : json({}, 404);
      const run = await connectors.fetchNow(system, 'instagram', fake);
      assert.equal(run.accounts.errors, 0);
      const post = await row("SELECT p.*,v.views,v.metrics FROM content_account_posts p JOIN content_account_post_views v ON v.post_id=p.id WHERE p.account_id=$1", [acct.id]);
      assert.equal(Number(post.views), 1234); assert.deepEqual(post.metrics, { likes: 7, comments: 2, shares: 5, reach: 800 }); assert.ok(post.owner_confirmed_at);
      assert.equal(Number((await row('SELECT follower_count FROM content_accounts WHERE id=$1', [acct.id])).follower_count), 950);
      assert.equal((await row("SELECT count(*)::int n FROM content_account_posts WHERE post_key='instagram:socALBUM1'")).n, 0);
      // The creator removed the app on Instagram: the link expires and the page offers Reconnect.
      platform = () => json({ error: { message: 'bad token' } }, 400);
      await connectors.fetchNow(system, 'instagram', fake);
      assert.equal((await row('SELECT status FROM social_links WHERE account_id=$1', [acct.id])).status, 'expired');
      assert.match(await page(as), />Reconnect</);
    });

    await t.test('social 2: TikTok refreshes and rotates its tokens, builds post links from the handle, and Disconnect revokes and deletes them', async () => {
      const A = await ready(null, 'youtube', false), as = await session(A.r), tt = `soc_tt_${Date.now()}`;
      await connectors.save(store, 'tiktok', { client_key: 'ck1', client_secret: 'TT-SECRET' });
      await connectors.toggle(store, 'tiktok', true);
      const go = await connect(as, 'tiktok');
      assert.equal(go.origin + go.pathname, 'https://www.tiktok.com/v2/auth/authorize/'); assert.match(go.searchParams.get('scope'), /video\.list/);
      // A short access token, so the next sync must refresh it.
      platform = (u, init) => u.pathname === '/v2/oauth/token/' ? json({ open_id: 'tto1', access_token: 'TT-A1', refresh_token: 'TT-R1', expires_in: 60, refresh_expires_in: 31536000, scope: 'video.list' })
        : u.pathname === '/v2/user/info/' ? json({ data: { user: { username: tt, follower_count: 42 } }, error: { code: 'ok' } }) : json({}, 404);
      assert.equal((await callback(as, 'tiktok', { state: go.searchParams.get('state'), code: 'tc' })).searchParams.get('result'), 'ok');
      const acct = await row("SELECT id FROM content_accounts WHERE creator_id=$1 AND platform='tiktok'", [A.cr.id]);
      const auths = [];
      platform = (u, init) => {
        if (u.pathname === '/v2/oauth/token/') { assert.equal(init.body.get('refresh_token'), 'TT-R1'); return json({ open_id: 'tto1', access_token: 'TT-A2', refresh_token: 'TT-R2', expires_in: 86400, refresh_expires_in: 31536000 }); }
        if (init.headers?.Authorization) auths.push(init.headers.Authorization);
        if (u.pathname === '/v2/user/info/') return json({ data: { user: { username: tt, follower_count: 43 } }, error: { code: 'ok' } });
        if (u.pathname === '/v2/video/list/') return json({ data: { videos: [{ id: '7300000000000000001', create_time: Math.floor(Date.now() / 1000) - 600, view_count: 5000, like_count: 300, comment_count: 12, share_count: 9 }], cursor: 0, has_more: false }, error: { code: 'ok' } });
        if (u.pathname === '/v2/oauth/revoke/') return new Response('', { status: 200 });
        return json({}, 404);
      };
      await connectors.fetchNow(system, 'tiktok', fake);
      assert.ok(auths.length && auths.every(a => a === 'Bearer TT-A2'), 'the refreshed token is used');
      const post = await row('SELECT p.url,v.views,v.metrics FROM content_account_posts p JOIN content_account_post_views v ON v.post_id=p.id WHERE p.account_id=$1', [acct.id]);
      assert.equal(post.url, `https://www.tiktok.com/@${tt}/video/7300000000000000001`); assert.equal(Number(post.views), 5000); assert.deepEqual(post.metrics, { likes: 300, comments: 12, shares: 9 });
      // Disconnect: TikTok is told, the tokens go, the account and its posts stay.
      assert.equal((await request(`/hub/accounts/${acct.id}/disconnect`, { csrf: as.key, confirm: 'on' }, { Cookie: as.cookie })).status, 303);
      assert.equal(seen.at(-1).u.pathname, '/v2/oauth/revoke/'); assert.equal(seen.at(-1).init.body.get('token'), 'TT-A2');
      const link = await row('SELECT status,token_enc FROM social_links WHERE account_id=$1', [acct.id]);
      assert.equal(link.status, 'revoked'); assert.equal(link.token_enc, null);
      assert.equal((await row('SELECT count(*)::int n FROM content_account_posts WHERE account_id=$1', [acct.id])).n, 1);
      assert.match(await page(as), /href="\/hub\/connect\/tiktok"/);
      // Another creator cannot disconnect it.
      const B = await ready(null, 'youtube', false), bs = await session(B.r);
      assert.equal((await request(`/hub/accounts/${acct.id}/disconnect`, { csrf: bs.key, confirm: 'on' }, { Cookie: bs.cookie })).status, 404);
    });
  } finally {
    globalThis.fetch = realFetch;
    await connectors.toggle(store, 'instagram', false); await connectors.toggle(store, 'tiktok', false);
  }
};
