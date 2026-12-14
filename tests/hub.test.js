const assert = require('node:assert/strict');
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const hub = require('../backend/lib/hub');
const { markdown } = require('../apps/creator-portal/backend/hub-views');
const creatorSession = require('./creator-session');

module.exports = async function hubTests(t, { pool, env, request, cookies, csrf, applicant, adminLogin }) {
  const p = privacy(env), store = new Store(pool, p);
  const make = async email => store.approve((await store.apply(cleanApplication({ ...applicant, email }), 'test-ip')).id);
  const a = await make('hub-a@example.test'), b = await make('hub-b@example.test');
  const open = token => creatorSession(pool, env, token);
  const aCookie = await open(a.dashboard), bCookie = await open(b.dashboard);
  const page = async (route, cookie) => { const r = await request(route, undefined, { Cookie: cookie }); return { status: r.status, html: await r.text(), r }; };
  const aKey = csrf((await page('/hub', aCookie)).html), bKey = csrf((await page('/hub', bCookie)).html);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];

  await t.test('starter content seeds once and every hub page renders for a session', async () => {
    assert.equal((await row('SELECT count(*)::int n FROM hub_seed')).n, 1);
    const before = (await row('SELECT count(*)::int n FROM hub_items')).n; await hub.seed(pool);
    assert.equal((await row('SELECT count(*)::int n FROM hub_items')).n, before);
    for (const route of ['/hub', '/hub/content', '/hub/training', '/hub/leaderboard', '/hub/results', '/hub/payouts', '/hub/settings']) {
      const r = await page(route, aCookie); assert.equal(r.status, 200, route); assert.match(r.html, /(hub|portal|creator)\.css/);
      assert.equal((await request(route)).status, 302, route);
    }
    const content = await page('/hub/content?platform=tiktok', aCookie);
    assert.match(content.html, /paid partnership/i); assert.doesNotMatch(content.html.split('id="pal"')[0], /The model in three lines/);
    assert.match((await page('/hub/training', aCookie)).r.headers.get('content-security-policy'), /frame-src https:\/\/www\.youtube-nocookie\.com/);
    assert.doesNotMatch((await page('/hub', aCookie)).r.headers.get('content-security-policy'), /frame-src/);
  });

  await t.test('password set, login, wrong password and rate limit', async () => {
    assert.match((await page('/hub/settings', aCookie)).html, /password/i);
    assert.equal((await request('/hub/password', { csrf: aKey, password: 'short', confirm: 'short' }, { Cookie: aCookie })).status, 400);
    assert.equal((await request('/hub/password', { password: 'correct horse battery', confirm: 'correct horse battery' }, { Cookie: aCookie })).status, 403);
    assert.equal((await request('/hub/password', { csrf: aKey, password: 'correct horse battery', confirm: 'correct horse battery' }, { Cookie: aCookie })).status, 303);
    assert.match((await row('SELECT password_hash FROM creators WHERE id=$1', [a.creator.id])).password_hash, /^scrypt\$16384\$8\$1\$/);
    assert.equal((await request('/hub/password', { csrf: aKey, password: 'another long one', confirm: 'another long one' }, { Cookie: aCookie })).status, 400);
    const form = await request('/login'), lc = cookies(form), lk = csrf(await form.text());
    assert.equal((await request('/login', { csrf: lk, email: 'hub-a@example.test', password: 'nope nope nope' }, { Cookie: lc })).status, 401);
    assert.equal((await request('/login', { email: 'hub-a@example.test', password: 'correct horse battery' }, { Cookie: lc })).status, 403);
    const ok = await request('/login', { csrf: lk, email: ' HUB-A@example.test ', password: 'correct horse battery' }, { Cookie: lc });
    assert.equal(ok.status, 303); assert.equal(ok.headers.get('location'), '/hub');
    assert.equal((await page('/hub', cookies(ok))).status, 200);
    let last; for (let i = 0; i < 6; i++) last = await request('/login', { csrf: lk, email: 'hub-a@example.test', password: 'x' }, { Cookie: lc });
    assert.equal(last.status, 429);
    await pool.query("UPDATE creators SET status='inactive' WHERE id=$1", [a.creator.id]);
    assert.equal(await hub.login(store, 'hub-a@example.test', 'correct horse battery'), null);
    await pool.query("UPDATE creators SET status='active' WHERE id=$1", [a.creator.id]);
    assert.ok(await hub.login(store, 'hub-a@example.test', 'correct horse battery'));
  });

  await t.test('lessons and settings stay with the session creator; leaderboard hides opted-out names', async () => {
    const lesson = await row("SELECT id FROM hub_items WHERE kind='lesson' ORDER BY id LIMIT 1");
    assert.equal((await request(`/hub/lessons/${lesson.id}/complete`, { csrf: aKey }, { Cookie: bCookie })).status, 403);
    assert.equal((await request(`/hub/lessons/${lesson.id}/complete`, { csrf: bKey }, { Cookie: bCookie })).status, 303);
    assert.equal((await row('SELECT count(*)::int n FROM lesson_progress WHERE creator_id=$1', [a.creator.id])).n, 0);
    assert.match((await page('/hub/training', bCookie)).html, /1<small>of 6 lessons done/);
    assert.equal((await request('/hub/lessons/999999/complete', { csrf: bKey }, { Cookie: bCookie })).status, 404);
    assert.equal((await request('/hub/settings', { csrf: aKey, display_name: 'Alpha Hidden' }, { Cookie: aCookie })).status, 303);
    const seenByB = (await page('/hub/leaderboard', bCookie)).html, seenByA = (await page('/hub/leaderboard', aCookie)).html;
    assert.doesNotMatch(seenByB, /Alpha Hidden/); assert.match(seenByB, /Hidden creator/); assert.match(seenByA, /Alpha Hidden<span class="sr"> \(you, Number/);
  });

  await t.test('post log counts only the session creator, checks platform, and drives streak and admin usage', async () => {
    const anyItem = await row("SELECT id FROM hub_items WHERE kind='content' AND platform='any' ORDER BY id LIMIT 1");
    const tiktok = await row("SELECT id FROM hub_items WHERE kind='content' AND platform='tiktok' ORDER BY id LIMIT 1");
    assert.equal((await request('/hub/posts', { csrf: aKey, item: String(anyItem.id), platform: 'myspace' }, { Cookie: bCookie })).status, 403);
    assert.equal((await request('/hub/posts', { csrf: bKey, item: String(anyItem.id), platform: 'myspace' }, { Cookie: bCookie })).status, 400);
    assert.equal((await request('/hub/posts', { csrf: bKey, item: String(anyItem.id), platform: 'linkedin' }, { Cookie: bCookie })).status, 303);
    const r = await request('/hub/posts', { csrf: bKey, item: String(tiktok.id), platform: 'x', back: 'home' }, { Cookie: bCookie });
    assert.equal(r.headers.get('location'), '/hub');
    assert.deepEqual((await pool.query('SELECT platform FROM creator_posts WHERE creator_id=$1 ORDER BY id', [b.creator.id])).rows.map(x => x.platform), ['linkedin', 'tiktok']);
    const stats = await hub.postStats(pool, b.creator.id); assert.equal(stats.streak, 1); assert.equal(stats.week, 2); assert.equal(stats.total, 2);
    assert.equal((await hub.postStats(pool, a.creator.id)).total, 0);
    const home = (await page('/hub', bCookie)).html; assert.doesNotMatch(home, /<h2>Your path/); assert.doesNotMatch(home, /open step/);
    assert.equal((await request('/hub/posts', { csrf: bKey, item: '999999' }, { Cookie: bCookie })).status, 404);
  });
  await t.test('markdown escapes HTML and only links https; video links are allow-listed', () => {
    const out = markdown('## Hi <b>\n\n- **x** [ok](https://example.com/a?b=1&c=2)\n- [bad](javascript:alert(1)) <img src=x onerror=1>');
    assert.match(out, /<h3>Hi &lt;b&gt;<\/h3>/); assert.match(out, /href="https:\/\/example.com\/a\?b=1&c=2"/);
    assert.doesNotMatch(out, /<img|href="javascript/);
    assert.equal(hub.videoEmbed('https://youtu.be/dQw4w9WgXcQ'), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    assert.equal(hub.videoEmbed('https://www.loom.com/share/0123456789abcdef0123456789abcdef'), 'https://www.loom.com/embed/0123456789abcdef0123456789abcdef');
    assert.equal(hub.videoEmbed('https://vimeo.com/123456789'), 'https://player.vimeo.com/video/123456789');
    for (const bad of ['http://youtu.be/dQw4w9WgXcQ', 'https://evil.com/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)']) assert.equal(hub.videoEmbed(bad), null);
  });

  await t.test('owner console edits content, creators and payouts with CSRF and an audit row', async () => {
    const { cookie, key } = await adminLogin();
    const post = (route, body = {}) => request(route, { csrf: key, ...body }, { Cookie: cookie });
    for (const route of ['/admin/content', '/admin/creators', `/admin/creators/${a.creator.id}`, '/admin/payouts', '/admin/payouts.csv']) {
      assert.equal((await request(route, undefined, { Cookie: aCookie })).status, 302, route);
      assert.equal((await page(route, cookie)).status, 200, route);
    }
    assert.equal((await request('/admin/items/content/save', { title: 'X', body: 'Y' }, { Cookie: cookie })).status, 403);
    assert.equal((await post('/admin/items/lesson/save', { title: 'Vid', body: 'Body', video_url: 'https://evil.com/v' })).status, 400);
    assert.equal((await post('/admin/items/content/save', { title: 'Brand new post', body: 'Hello <script>', platform: 'tiktok', item_type: 'caption', published: 'on' })).status, 303);
    const item = await row("SELECT id FROM hub_items WHERE title='Brand new post'");
    const shown = (await page('/hub/content', aCookie)).html; assert.match(shown, /Brand new post/);
    assert.match((await page(`/hub/content/${item.id}`, aCookie)).html, /Hello &lt;script&gt;/);
    assert.equal((await post('/admin/items/content/save', { id: String(item.id), title: 'Brand new post', body: 'Hidden now', platform: 'tiktok', item_type: 'caption' })).status, 303);
    assert.doesNotMatch((await page('/hub/content', aCookie)).html, /Brand new post/);
    assert.equal((await post(`/admin/items/content/${item.id}/delete`)).status, 303);
    assert.equal((await post(`/admin/items/lesson/${item.id}/delete`)).status, 404);
    assert.equal((await post(`/admin/creators/${a.creator.id}/note`, { note: 'Owner only note' })).status, 303);
    const n = await row('SELECT owner_note_enc FROM creators WHERE id=$1', [a.creator.id]); assert.doesNotMatch(n.owner_note_enc, /Owner only/);
    assert.match((await page(`/admin/creators/${a.creator.id}?tab=settings&view=classic`, cookie)).html, /Owner only note/);
    assert.doesNotMatch((await page('/hub/settings', aCookie)).html, /Owner only note/);
    assert.equal((await post(`/admin/creators/${a.creator.id}/reset-password`)).status, 303);
    assert.equal(await hub.login(store, 'hub-a@example.test', 'correct horse battery'), null);
    const view = await page(`/admin/creators/${b.creator.id}/view/hub/training`, cookie);
    assert.equal(view.status, 200); assert.match(view.html, /Read only/); assert.match(view.html, /class="readonly"/);
    const audit = (await pool.query('SELECT action,target FROM admin_audit ORDER BY id')).rows.map(r => r.action);
    assert.match((await page('/admin/content?view=classic', cookie)).html, /No images or reels yet/);
    assert.equal((await page('/admin?view=classic', cookie)).status, 302, 'the old Home is gone: it sends the owner to the console Home');
    for (const action of ['items/content/save', 'items/content/#/delete', 'creators/#/note', 'creators/#/reset-password']) assert.ok(audit.includes(action), action);
    assert.ok(!audit.some(x => /hub-a|Owner only/.test(x)));
    assert.match((await page('/admin?view=classic&log=all', cookie)).html, /Creators: note/);
  });
};
