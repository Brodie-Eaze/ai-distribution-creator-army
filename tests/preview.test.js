const assert = require('node:assert/strict');
const { Store } = require('../backend/lib/store');
const { privacy, signSession, readSession, tokenHash } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const preview = require('../apps/creator-portal/backend/creator-preview');
const creatorSession = require('./creator-session');

module.exports = async function previewTests(t, { pool, env, base, request, cookies, csrf, applicant, adminLogin }) {
  const store = new Store(pool, privacy(env));
  const make = async (first_name, email) => store.approve((await store.apply(cleanApplication({ ...applicant, first_name, email }), 'preview-test')).id);
  const a = await make('PreviewAlpha', 'preview-alpha@example.test'), b = await make('PreviewBeta', 'preview-beta@example.test');
  const id = a.creator.id, { cookie: owner } = await adminLogin();
  const signed = preview.mint(id, env.HMAC_KEY), headers = { Authorization: `Preview ${signed}` };
  const real = await creatorSession(pool, env, b.dashboard);
  let cookie;
  const api = (path, body, extra = {}) => request('/api/m/v1' + path, body, { ...headers, ...extra });
  const snap = async () => {
    const tables = ['creators', 'creator_links', 'creator_posts', 'lesson_progress', 'submissions', 'payout_requests', 'content_submissions', 'content_view_snapshots', 'content_accounts', 'mobile_sessions', 'mobile_devices', 'mobile_notifications', 'mobile_preferences', 'mobile_requests', 'mobile_step_up', 'deletion_requests', 'magic_links', 'clicks'];
    const values = {};
    for (const table of tables) values[table] = (await pool.query(`SELECT to_jsonb(t) AS v FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows;
    return values;
  };

  await t.test('owner-only console preview mints one audited 30-minute link and uses console components', async () => {
    assert.equal((await request('/admin/preview')).status, 302);
    assert.equal((await request('/admin/preview', undefined, { Cookie: real })).status, 302);
    const r = await request('/admin/preview?creator=' + id, undefined, { Cookie: owner }), html = await r.text();
    assert.equal(r.status, 200);
    assert.match(html, /name="creator"/); assert.match(html, /PreviewAlpha/); assert.match(html, /PreviewBeta/);
    assert.match(html, /title="Creator app preview"/); assert.match(html, /title="Desktop portal preview"/);
    assert.match(html, /<svg[^>]+aria-label="Open this preview on your phone"/); assert.match(html, /data-copy="https?:\/\/[^"]+\/app\/\?preview=[^"]+">Copy phone link</); assert.match(html, /<body class="cx"/);
    assert.doesNotMatch(html, /style=|[\u2013\u2014]/);
    const value = /src="\/app\/\?preview=([^"]+)"/.exec(html)[1], session = readSession(value, env.HMAC_KEY);
    assert.equal(session.role, 'creator_preview'); assert.equal(session.creator, id);
    assert.ok(session.exp > Date.now() + 29 * 60000 && session.exp <= Date.now() + 30 * 60000);
    const audit = (await pool.query('SELECT action,target,detail FROM admin_audit ORDER BY id DESC LIMIT 1')).rows[0];
    assert.equal(audit.action, `Owner previewed creator ${id}`); assert.equal(audit.target, id); assert.equal(audit.detail, null);
    assert.match(r.headers.get('content-security-policy'), /frame-src 'self'/);
    assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    const detail = await (await request('/admin/creators/' + id, undefined, { Cookie: owner })).text();
    assert.ok(detail.includes(`href="/admin/preview?creator=${id}"`));
    assert.equal((await request('/admin/preview?creator=invalid', undefined, { Cookie: owner })).status, 404);
  });

  await t.test('preview tokens reject other roles, expiry, tampering and invalid creator ids on both surfaces', async () => {
    for (const bad of [signSession({ role: 'creator', creator: id }, env.HMAC_KEY), signSession({ role: 'admin', creator: id }, env.HMAC_KEY), preview.mint(id, env.HMAC_KEY, Date.now() - 31 * 60000), signed + 'x', preview.mint('0', env.HMAC_KEY)]) {
      assert.equal((await request('/hub/_preview?t=' + bad)).status, 401);
      assert.equal((await request('/api/m/v1/me', undefined, { Authorization: `Preview ${bad}` })).status, 401);
    }
    assert.equal(preview.read(signed, env.HMAC_KEY, readSession(signed, env.HMAC_KEY).exp), null);
  });

  await t.test('separate cookie renders the selected creator, ignores real session and never grants owner access', async () => {
    const r = await request('/hub/_preview?t=' + signed);
    assert.equal(r.status, 303); assert.equal(r.headers.get('location'), '/hub');
    const set = r.headers.get('set-cookie');
    assert.match(set, /^ca_preview=/); assert.match(set, /HttpOnly/); assert.match(set, /SameSite=Lax/);
    assert.match(set, /Max-Age=1[78]\d\d/); assert.doesNotMatch(set, /ca_creator/);
    cookie = cookies(r);
    const hub = await request('/hub', undefined, { Cookie: cookie + '; ' + real }), html = await hub.text();
    assert.equal(hub.status, 200); assert.match(html, /Preview of PreviewAlpha Creator\. Read only\./);
    assert.doesNotMatch(html, /PreviewBeta|Commission rate|Gross|Net revenue|<th[^>]*>Fees/);
    assert.equal(hub.headers.get('set-cookie'), null);
    assert.match(html, /action="\/me\/signout"/);
    assert.doesNotMatch(html, /class="readonly"/);
    assert.match(hub.headers.get('content-security-policy'), /frame-ancestors 'self'/);
    assert.match((await request('/hub', undefined, { Cookie: real })).headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal((await request('/admin/creators', undefined, { Cookie: cookie })).status, 302);
    assert.equal((await request('/admin/preview', undefined, { Cookie: cookie })).status, 302);
    assert.equal((await request('/admin/preview', undefined, { Cookie: 'ca_admin=' + signed })).status, 302);
    const publicUrl = env.PUBLIC_URL;
    try {
      env.PUBLIC_URL = publicUrl.replace('http:', 'https:');
      assert.match((await request('/hub/_preview?t=' + signed)).headers.get('set-cookie'), /; Secure/);
    } finally { env.PUBLIC_URL = publicUrl; }
    for (const path of ['/me/' + b.dashboard, '/start/' + b.onboarding]) {
      const r = await request(path, undefined, { Cookie: cookie });
      assert.equal(r.headers.get('location'), '/hub'); assert.equal(r.headers.get('set-cookie'), null);
    }
  });

  await t.test('preview GETs and every creator write leave creator data and mobile last-seen unchanged', async () => {
    await pool.query('INSERT INTO mobile_sessions(creator_id,token_hash,binding,device_label,last_seen_at) VALUES($1,$2,$3,\'Test phone\',now()-interval \'1 day\')', [id, tokenHash('test-mobile-session'), a.creator.dashboard_token_hash]);
    const before = await snap();
    for (const path of ['', '/content', '/training', '/leaderboard', '/results', '/payouts', '/settings', '/rules', '/links', '/campaigns', '/campaign-posts', '/workshops', '/search.json']) {
      const r = await request('/hub' + path, undefined, { Cookie: cookie }); assert.equal(r.status, 200, path);
      assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'self'/);
    }
    for (const path of ['/me', '/home', '/notifications', '/notification-preferences', '/onboarding/agreement', '/onboarding/rules', '/content/kit', '/content/drop', '/content/hooks', '/content/offer', '/content/disclosure', '/lessons', '/campaigns', '/posts', '/accounts', '/results', '/leaderboard', '/earnings', '/ledger.csv', '/account/delete']) {
      const r = await api(path); assert.equal(r.status, 200, path);
      const body = await r.text(); assert.doesNotMatch(body, /"(commission_rate_bp|gross|net|fee|fees)"/);
    }
    for (const path of ['/hub', '/hub/settings', '/hub/password', '/hub/payouts/request', '/hub/posts', '/hub/accounts', '/hub/campaigns/1/submit', '/hub/campaign-posts/1/views', '/me/signout', '/me/links', '/me/settings', '/start/', '/login']) {
      const r = await request(path, { csrf: csrf((await (await request('/hub', undefined, { Cookie: real })).text())), display_name: 'Changed', label: 'Changed', source: 'instagram' }, { Cookie: cookie + '; ' + real });
      assert.equal(r.status, 403, path); assert.equal(await r.text(), preview.MESSAGE);
      assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'self'/);
    }
    for (const path of ['', '/me', '/auth/sign-out', '/auth/sign-out-everywhere', '/auth/magic-link', '/auth/exchange', '/account/delete', '/devices', '/notifications/read', '/links', '/payouts/request', '/campaigns/1/submit', '/posts/campaign/1/views']) {
      const r = await api(path, { display_name: 'Changed', email: 'preview-alpha@example.test', all: true });
      assert.equal(r.status, 403, path); assert.deepEqual(await r.json(), { error: { code: 'forbidden', message: preview.MESSAGE } });
    }
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      assert.equal((await fetch(base + '/hub/settings', { method, headers: { Cookie: cookie } })).status, 403);
      const r = await fetch(base + '/api/m/v1/me', { method, headers }); assert.equal(r.status, 403);
    }
    const expiredCookie = 'ca_preview=' + preview.mint(id, env.HMAC_KEY, Date.now() - 31 * 60000);
    assert.equal((await request('/hub/settings', { display_name: 'Changed' }, { Cookie: expiredCookie + '; ' + real })).status, 403);
    assert.equal((await request('/hub', undefined, { Cookie: expiredCookie + '; ' + real })).status, 401);
    assert.deepEqual(await snap(), before);
  });

  await t.test('committed web app has SPA fallback, same-origin framing, asset types and isolated CSP', async () => {
    const r = await request('/app/?preview=' + signed), html = await r.text();
    assert.equal(r.status, 200); assert.match(r.headers.get('set-cookie'), /^ca_preview=/);
    const policy = r.headers.get('content-security-policy');
    assert.match(policy, /frame-ancestors 'self'/); assert.match(policy, /script-src 'self';/); assert.doesNotMatch(policy, /unsafe-eval/);
    assert.match(policy, /style-src 'self' 'unsafe-inline'/);
    assert.equal(await (await request('/app/home')).text(), html);
    const asset = /<script src="([^"]+)"/.exec(html)[1];
    assert.match(asset, /^\/app\//); assert.match((await request(asset)).headers.get('content-type'), /javascript/);
    assert.equal((await request('/app/missing.js')).status, 404);
    assert.equal((await request('/app/%2e%2e%2fbackend/server.js')).status, 404);
    const normal = (await request('/hub', undefined, { Cookie: real })).headers.get('content-security-policy');
    assert.match(normal, /frame-ancestors 'none'/); assert.doesNotMatch(normal, /unsafe-inline|unsafe-eval/);
  });
};
