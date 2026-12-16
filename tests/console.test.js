const assert = require('node:assert/strict');
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const hub = require('../backend/lib/hub');
const mobileData = require('../backend/lib/mobile-data');
const creatorSession = require('./creator-session');

// Redesigned owner console: kit ordering, banner and visibility persistence, and the new routes' auth and CSRF.
module.exports = async function consoleTests(t, { pool, env, request, cookies, csrf, applicant, adminLogin }) {
  const store = new Store(pool, privacy(env));
  const creator = (await store.approve((await store.apply(cleanApplication({ ...applicant, email: 'console-a@example.test' }), 'test-ip')).id));
  const cCookie = await creatorSession(pool, env, creator.dashboard);
  const { cookie, key } = await adminLogin();
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const post = (route, body = {}, as = cookie) => request(route, { csrf: key, ...body }, { Cookie: as, Accept: 'application/json' });
  const mk = async title => hub.saveItem(pool, 'content', { title, body: 'Caption ' + title, platform: 'any', published: 'on' });

  await t.test('kit order persists and creators, the feed and mobile see it', async () => {
    const [a, b, c] = [await mk('Console A'), await mk('Console B'), await mk('Console C')];
    assert.equal((await post('/admin/kit/reorder', { ids: [c, a, b].join(',') })).status, 200);
    assert.equal((await post('/admin/kit/reorder', { ids: [c, a, b].join(',') })).status, 200, 'retry lands on the same order');
    const order = (await hub.items(pool, 'content', true)).map(i => i.id).filter(i => [a, b, c].includes(i));
    assert.deepEqual(order, [c, a, b]);
    assert.deepEqual(hub.forAudience(await hub.items(pool, 'content'), creator.creator.audience || '').map(i => i.id).filter(i => [a, b, c].includes(i)), [c, a, b]);
    const hubHtml = await (await request('/hub/content', undefined, { Cookie: cCookie })).text();
    assert.ok(hubHtml.indexOf('Console C') < hubHtml.indexOf('Console A') && hubHtml.indexOf('Console A') < hubHtml.indexOf('Console B'));
  });

  await t.test('banner and visibility save, hidden items leave the creator hub, and Undo restores', async () => {
    const id = await mk('Console banner');
    let r = await post(`/admin/kit/${id}/save`, { banner: '1' });
    assert.equal(r.status, 200); assert.equal((await row('SELECT banner,published FROM hub_items WHERE id=$1', [id])).banner, true);
    assert.match(await (await request('/hub/content', undefined, { Cookie: cCookie })).text(), /khero kban[^]*?<span class="kfr-tab" aria-hidden="true"><span>Featured<\/span>/);
    r = await post(`/admin/kit/${id}/save`, { published: '0' });
    assert.deepEqual(await row('SELECT banner,published FROM hub_items WHERE id=$1', [id]), { banner: false, published: false }, 'hiding a banner turns it back into a tile');
    assert.doesNotMatch(await (await request('/hub/content', undefined, { Cookie: cCookie })).text(), /Console banner/);
    await post(`/admin/kit/${id}/save`, { title: 'Console renamed', body: 'New caption', item_type: 'reel', platform: 'tiktok', published: '1' });
    assert.deepEqual(await row('SELECT title,body,item_type,platform,published FROM hub_items WHERE id=$1', [id]), { title: 'Console renamed', body: 'New caption', item_type: 'reel', platform: 'tiktok', published: true });
    assert.equal((await post(`/admin/kit/${id}/delete`)).status, 200);
    assert.equal((await post(`/admin/kit/${id}/restore`)).status, 200);
    assert.equal((await row('SELECT deleted_at FROM hub_items WHERE id=$1', [id])).deleted_at, null);
    assert.equal((await post(`/admin/kit/${id}/restore`)).status, 404, 'restoring a live item is not a silent no-op');
  });

  await t.test('kit routes reject bad input, missing CSRF and non-owners', async () => {
    const id = await mk('Console guard');
    assert.equal((await request(`/admin/kit/${id}/save`, { title: 'x' }, { Cookie: cookie })).status, 403, 'no csrf');
    assert.equal((await request(`/admin/kit/${id}/save`, { csrf: key, title: 'x' }, { Cookie: cCookie })).status, 401, 'creator session');
    assert.equal((await request(`/admin/kit/${id}/save`, { csrf: key, title: 'x' })).status, 401, 'anonymous');
    for (const bad of [{ title: '' }, { title: 'x'.repeat(141) }, { body: 'x'.repeat(2201) }, { item_type: 'video' }, { platform: 'myspace' }]) assert.equal((await post(`/admin/kit/${id}/save`, bad)).status, 400, JSON.stringify(bad).slice(0, 30));
    assert.equal((await post('/admin/kit/999999999/save', { title: 'x' })).status, 404);
    assert.equal((await post('/admin/kit/reorder', { ids: '' })).status, 400);
    assert.equal((await post('/admin/kit/reorder', { ids: '1,abc' })).status, 400);
    assert.equal((await post('/admin/kit/reorder', { ids: `${id},999999999` })).status, 404);
    const e = await (await post(`/admin/kit/${id}/save`, { item_type: 'video' })).json(); assert.equal(e.ok, false);
    assert.equal((await post('/admin/kit/new', { type: 'banner', title: 'No file' })).status, 400);
    assert.equal((await post(`/admin/creators/${creator.creator.id}/photo`)).status, 400, 'photo needs a file');
    assert.equal((await post('/admin/creators/999999999/photo')).status, 400);
  });

  await t.test('kit media swap: a video turns a piece into a reel, a file is required, and staff need the owner session', async () => {
    const id = await mk('Swap me'), base = new URL((await request('/login')).url).origin;
    const send = async (as, withFile = true) => { const f = new FormData(); f.set('csrf', key);
      if (withFile) f.set('media', new Blob([Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(64)])], { type: 'video/mp4' }), 'r.mp4');
      const r = await fetch(`${base}/admin/kit/${id}/media`, { method: 'POST', headers: { Cookie: as, Accept: 'application/json' }, body: f }); return { status: r.status, body: await r.json().catch(() => null) }; };
    assert.ok([400, 401, 403].includes((await send(cCookie)).status), 'creator session is refused');
    assert.equal((await row('SELECT media_kind FROM hub_items WHERE id=$1', [id])).media_kind || '', '', 'nothing changed');
    assert.equal((await send(cookie, false)).status, 400, 'no file');
    const ok = await send(cookie);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const item = await row('SELECT * FROM hub_items WHERE id=$1', [id]);
    assert.equal(item.media_kind, 'video'); assert.equal(item.item_type, 'reel'); assert.match(item.media_url, /^\/media\/[a-f0-9]{40}\.mp4$/);
    assert.equal(ok.body.item.media_url, item.media_url);
    // Its cover: a picture only, for the video it was taken from only, never over one that is there.
    const cover = async (as, of, bytes) => { const f = new FormData(); f.set('csrf', key); f.set('of', of); f.set('media', new Blob([bytes]), 'c.jpg'); const r = await fetch(`${base}/admin/kit/${id}/cover`, { method: 'POST', headers: { Cookie: as, Accept: 'application/json' }, body: f }); return { status: r.status, body: await r.json().catch(() => null) }; };
    const jpg = n => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, n)]), now = async () => (await row('SELECT image_url FROM hub_items WHERE id=$1', [id])).image_url || '';
    assert.ok([400, 401, 403].includes((await cover(cCookie, item.media_url, jpg(1))).status), 'a creator cannot set a cover');
    assert.equal((await cover(cookie, item.media_url, Buffer.from('not a picture'))).status, 400); assert.equal((await cover(cookie, '/media/' + 'a'.repeat(40) + '.mp4', jpg(1))).body.image, '', 'from a video that was replaced'); assert.equal(await now(), '');
    const first = (await cover(cookie, item.media_url, jpg(1))).body.image; assert.match(first, /^\/media\/[a-f0-9]{40}\.jpg$/); assert.equal(await now(), first);
    assert.equal((await cover(cookie, item.media_url, jpg(2))).body.image, ''); assert.equal(await now(), first, 'the one it has stays');
  });

  await t.test('workshop sessions: a sign-up lands in the first session after it, and each tile counts its own list', async () => {
    const day = 864e5, now = Date.now();
    const [a, b] = [(await row('INSERT INTO workshop_dates(starts_at,title) VALUES($1,$2) RETURNING id', [new Date(now + 40 * day), 'Session A'])).id, (await row('INSERT INTO workshop_dates(starts_at,title) VALUES($1,$2) RETURNING id', [new Date(now + 50 * day), 'Session B'])).id];
    const reg = (await row("INSERT INTO registrations(email_hmac,payload_enc,ip_hmac,ts,creator_id) VALUES('ws-test','x','x',$1,$2) RETURNING id", [new Date(now + 45 * day), creator.creator.id])).id;
    try {
      const html = async q => (await request('/admin/workshops?session=' + q, undefined, { Cookie: cookie })).text();
      const inB = await html('d' + b), inA = await html('d' + a), all = await html('all');
      const tile = (h, id) => new RegExp(`session=d${id}"[^>]*>[\\s\\S]*?<em>(\\d+)</em>`).exec(h)?.[1];
      assert.equal(tile(inB, b), '1', 'B counts the sign-up made between A and B');
      assert.equal(tile(inA, a), String((await row('SELECT count(*)::int n FROM registrations WHERE ts<=$1', [new Date(now + 40 * day)])).n), 'A counts only what came before it');
      assert.match(inB, /class="v-dt on"[^>]*href="\/admin\/workshops\?session=d\d+"|href="\/admin\/workshops\?session=d\d+" aria-current/);
      assert.match(all, /Guests, every session/);
    } finally {
      await pool.query('DELETE FROM registrations WHERE id=$1', [reg]); await pool.query('DELETE FROM workshop_dates WHERE id=ANY($1::bigint[])', [[a, b]]);
    }
  });

  await t.test('owner notes 14 Dec: the workshops hero is the session picked in the strip, with its actions; plain meta line; an All tile that reads', async () => {
    const day = 864e5, now = Date.now(), get = async q => (await request('/admin/workshops' + q, undefined, { Cookie: cookie })).text();
    const past = (await row('INSERT INTO workshop_dates(starts_at,title) VALUES($1,$2) RETURNING id', [new Date(now - 20 * day), 'Old one'])).id;
    const z = (await row(`INSERT INTO workshops(title,zoom_kind,starts_at,timezone,duration_minutes,zoom_sends_emails,status,zoom_id) VALUES('Zoom one','meeting',$1,'Australia/Brisbane',60,false,'scheduled','98765432101') RETURNING id`, [new Date(now + 60 * day)])).id;
    try {
      const hero = h => /<section class="v-hero v-photo"[\s\S]*?<\/section>/.exec(h)[0];
      const p = hero(await get('?session=d' + past)), fmt = x => new Date(x).toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric' });
      assert.match(p, /Past session/); assert.match(p, new RegExp(`<h1 class="v-name">\\w+ ${fmt(now - 20 * day)} `)); assert.doesNotMatch(p, /class="v-cd"/, 'no countdown for a session that has run');
      const zh = hero(await get('?session=' + z));
      assert.match(zh, /Upcoming session/); assert.match(zh, /Move this session/); assert.doesNotMatch(zh, /GHL/); assert.match(zh, /Registrants and Zoom/);
      assert.doesNotMatch(/<p class="v-ln[^"]*">[\s\S]*?<\/p>/.exec(zh)[0], /<a /, 'the meta line is plain text');
      const all = await get('?session=all');
      assert.doesNotMatch(all, /<b>·<\/b>|>GHL values</); assert.match(all, /<span class="w">All sessions<\/span><span class="tm">\d+ sessions?<\/span>/);
      const guestsAt = all.indexOf('id="guests"'), actsAfter = all.slice(guestsAt).indexOf('Move this session');
      assert.equal(actsAfter, -1, 'no session actions row between the strip and the guest list');
    } finally { await pool.query('DELETE FROM workshop_dates WHERE id=$1', [past]); await pool.query('DELETE FROM workshops WHERE id=$1', [z]); }
  });
  await t.test('standard 14 Dec: open layout, neutral status, no KPI strips, no helper lines on the console core pages', async () => {
    const get = async route => (await request(route, undefined, { Cookie: cookie })).text();
    const app = await store.apply(cleanApplication({ ...applicant, email: 'console-standard@example.test' }), 'test-ip');
    const prof = await get(`/admin/creators/${creator.creator.id}`);
    assert.doesNotMatch(prof, /class="v-hl"|class="v-m3"|kb-red|<div class="crumb">/, 'no KPI strips, no red confirm, no repeated crumb');
    assert.match(prof, /<div class="v-sum"><div class="v-big">[^<]+<small>earned<\/small>/); assert.match(prof, /class="v-mc"/); assert.match(prof, /class="v-list v-pfacts"/);
    for (const route of ['/admin/applications', `/admin/applications/${app.id}`, '/admin/creators', '/admin/payouts', '/admin/sales', '/admin/tasks', '/admin'])
      assert.doesNotMatch(await get(route), /class="v-dot/, route + ' shows status as text, not a coloured dot');
    const detail = await get(`/admin/applications/${app.id}`);
    assert.doesNotMatch(detail, /No notes yet|Next: add the calendar link|<div class="crumb">/);
    const ws = await get('/admin/workshops');
    assert.doesNotMatch(ws, /straight away|class="v-shnote"/, 'the add-date sheet has no helper note');
    const css = require('node:fs').readFileSync(require.resolve('../shared/frontend/console.css'), 'utf8');
    assert.doesNotMatch(css, /\.v-said::before/); assert.doesNotMatch(css, /\.ph h1\{[^}]*font-weight:[5-9]00/); assert.match(css, /\.v-dot\{display:none\}/);
    assert.match(css, /\.v-tile\.v-nopic\{/, 'a tile with no photo shows a silhouette');
  });
  await t.test('mobile kit carries banner and the owner order', async () => {
    const [x, y] = [await mk('Mobile X'), await mk('Mobile Y')];
    await pool.query("UPDATE hub_items SET media_url='/media/'||repeat('a',40)||'.jpg',media_kind='image' WHERE id=ANY($1::bigint[])", [[x, y]]);
    await hub.kitReorder(pool, [y, x]); await hub.kitPatch(pool, y, { banner: 'on' });
    const items = (await mobileData.kit({ pool, env, store }, creator.creator, new URLSearchParams())).items.filter(i => [x, y].map(String).includes(String(i.id)));
    assert.deepEqual(items.map(i => String(i.id)), [String(y), String(x)]); assert.equal(items[0].banner, true); assert.equal(items[1].banner, false);
  });

  await t.test('workshop picture: the landing page itself, the same one in both portals, framed by this site only, recording nothing', async () => {
    const count = async () => (await row('SELECT (SELECT count(*) FROM clicks)+(SELECT count(*) FROM funnel_views)+(SELECT count(*) FROM page_events) AS n')).n, n = await count();
    for (const [route, as] of [['/admin', cookie], ['/admin/workshops', cookie], ['/hub', cCookie]]) {
      const r = await request(route, undefined, { Cookie: as }), html = await r.text();
      const framed = html.includes('/w/_snapshot'), csp = r.headers.get('content-security-policy');
      assert.equal(/frame-src 'self';/.test(csp), framed, route + ': allowed to frame this site only when the picture is there'); assert.doesNotMatch(csp, /frame-src[^;]*https/, route); assert.doesNotMatch(html, /editorial\.jpg/, route);
      for (const f of html.match(/<iframe[^>]*_snapshot[^>]*>/g) || []) assert.match(f, / sandbox=""/, route);
      if (route === '/admin/workshops') assert.match(html, /src="\/w\/_snapshot"/);
    }
    const shot = await request('/w/_snapshot'); assert.equal(shot.status, 200); const csp = shot.headers.get('content-security-policy');
    for (const rule of [/^default-src 'none';/, /form-action 'none';/, /frame-ancestors 'self';/, /; sandbox$/]) assert.match(csp, rule); assert.doesNotMatch(csp, /script-src|connect-src|frame-src|allow-/); assert.equal(shot.headers.get('set-cookie'), null);
    assert.match((await shot.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), /Are you our next AI millionaire\?/); assert.equal(await count(), n, 'looking at the picture counts as no visit');
    assert.match((await request('/w')).headers.get('content-security-policy'), /frame-ancestors 'none'/, 'the real page still cannot be framed');
  });

  await t.test('redesigned pages render for the owner, need a session, and keep the classic view', async () => {
    for (const route of ['/admin', '/admin/creators', `/admin/creators/${creator.creator.id}`, '/admin/workshops', '/admin/links', '/admin/payouts', '/admin/tasks', '/admin/content']) {
      const r = await request(route, undefined, { Cookie: cookie }), html = await r.text();
      assert.equal(r.status, 200, route); assert.match(html, /console\.css/, route); assert.doesNotMatch(html, /<[^>]+ style=/, route + ' has an inline style, which the CSP blocks');
      assert.equal((await request(route, undefined, { Cookie: cCookie })).status, route === '/admin' ? 200 : 302, route);
      // The classic view keeps its extra controls, drawn in the same console frame. The old Home is gone: it sends the owner to the console Home.
      const classic = await request(route + '?view=classic', undefined, { Cookie: cookie });
      if (route === '/admin') assert.equal(classic.status, 302); else if (classic.status === 200) assert.match(await classic.text(), /console\.css/, route);
    }
    assert.equal((await request('/admin/creators/999999999', undefined, { Cookie: cookie })).status, 404);
  });
  await t.test('standard 14 Dec: no admin page renders the legacy hub shell or its markup', async () => {
    const id = creator.creator.id, legacy = /hub\.css|class="sbcard"|class="btn[ "]|class="empty"|class="table-wrap|<div class="notice"|class="lempty"|class="av24"|class="pmark"/;
    for (const route of ['/admin?log=all', '/admin/creators?view=classic', `/admin/creators/${id}?view=classic`, `/admin/creators/${id}?view=classic&tab=payouts`, `/admin/creators/${id}?view=classic&tab=settings`,
      '/admin/payouts?view=classic', '/admin/content?view=classic', '/admin/training', '/admin/announcements', '/admin/workshops?view=classic', '/admin/tasks?view=classic',
      '/admin/link-templates', '/admin/custom-values', '/admin/attribution', '/admin/funnels', '/admin/html-pages', '/admin/unattributed', '/admin/queues',
      '/admin/campaigns', '/admin/campaigns/new', '/admin/campaign-review', '/admin/campaign-settings', '/admin/accounts', '/admin/connectors/integrations?view=classic']) {
      const r = await request(route, undefined, { Cookie: cookie }), html = await r.text();
      assert.equal(r.status, 200, route); assert.match(html, /console\.css/, route); assert.match(html, /id="s-lc"/, route);
      assert.doesNotMatch(html, legacy, route + ' still renders legacy shell markup');
      assert.doesNotMatch(html, /[\u2013\u2014]/, route + ' has a dash'); assert.doesNotMatch(html, /<[^>]+ style=/, route + ' has an inline style');
    }
    // Workshops: no red Zoom bar and no explaining prose under an empty list.
    const ws = await (await request('/admin/workshops?view=classic', undefined, { Cookie: cookie })).text();
    assert.doesNotMatch(ws, /Zoom off|sessions save as drafts|the app shows it to every creator/);
    // Accounts: one line when empty, never a boxed "Accounts 0".
    assert.doesNotMatch(await (await request('/admin/accounts', undefined, { Cookie: cookie })).text(), /<span class="count">0<\/span>|<h3>/);
    // Content kit: the usage column shows a count, never a raw object.
    assert.doesNotMatch(await (await request('/admin/content?view=classic', undefined, { Cookie: cookie })).text(), /\[object Object\]/);
    // Creator campaigns board: one plain line when nothing is open, not a centred box.
    const board = require('../backend/lib/content-views').board([], 'new', '', {});
    assert.match(board, /<p class="v-more">No campaigns right now\.<\/p>/); assert.doesNotMatch(board, /<div class="empty">/);
  });
  await t.test('owner notes 14 Dec: no console page renders an Actions menu; each action sits by what it acts on', async () => {
    const app = await store.apply(cleanApplication({ ...applicant, email: 'console-actions@example.test' }), 'test-ip');
    const id = creator.creator.id, menu = /<summary[^>]*>\s*Actions\b|Actions ▾/;
    for (const route of ['/admin', '/admin/creators', `/admin/creators/${id}`, '/admin/workshops', '/admin/links', '/admin/payouts', '/admin/sales', '/admin/tasks', '/admin/content',
      '/admin/applications', `/admin/applications/${app.id}`, '/admin/workflows', '/admin/settings', '/admin/creators?view=classic', `/admin/creators/${id}?view=classic`]) {
      const r = await request(route, undefined, { Cookie: cookie }), html = await r.text();
      assert.equal(r.status, 200, route); assert.doesNotMatch(html, menu, route);
    }
    assert.doesNotMatch(require('node:fs').readFileSync(require.resolve('../shared/frontend/ui.js'), 'utf8'), /Actions<\/summary>/, 'classic tables no longer fold row buttons into a menu');
    const prof = await (await request(`/admin/creators/${id}`, undefined, { Cookie: cookie })).text();
    for (const label of ['Pause creator', 'Reissue', 'Reset password', 'Preview their app']) assert.ok(prof.includes(label), label + ' is on the creator page');
    const pay = await (await request('/admin/payouts', undefined, { Cookie: cookie })).text();
    assert.match(pay, /href="\/admin\/payouts\.csv\?tab=pay">Export CSV/);
    const ws = await (await request('/admin/workshops', undefined, { Cookie: cookie })).text();
    assert.match(ws, />Add a date</); assert.doesNotMatch(ws, /Schedule a session/, 'the button says what it does: it adds a date');
  });
  await t.test('owner notes 14 Dec: Settings, Commission shows the live terms and saves a new version; the profile shows rate overrides', async () => {
    let set = await (await request('/admin/settings', undefined, { Cookie: cookie })).text();
    assert.match(set, /<b>Rate<\/b><\/span><span class="st-q">5% of net/); assert.match(set, /<b>Credit window<\/b><\/span><span class="st-q">90 days/); assert.match(set, /<b>Hold<\/b><\/span><span class="st-q">14 days/);
    const r = await request('/admin/settings/commission', { csrf: key, rate: '6', window_days: '60', hold_days: '21', starts: '2099-02-01', reason: 'Test schedule' }, { Cookie: cookie });
    assert.equal(r.status, 303); assert.match(r.headers.get('location'), /\/admin\/settings#commission$/);
    set = await (await request('/admin/settings', undefined, { Cookie: cookie })).text();
    assert.match(set, /From 1 Feb 2099<\/b><\/span><span class="st-q">6% · 60 days window · 21 days hold/); assert.match(set, /5% of net/, 'the live rate is unchanged until then');
    assert.ok(await row("SELECT 1 AS x FROM admin_audit WHERE action='attribution terms published'"));
    assert.equal((await request('/admin/settings/commission', { rate: '6', window_days: '60', hold_days: '21', starts: '2099-02-01', reason: 'x' }, { Cookie: cookie })).status, 403, 'needs CSRF');
    const id = creator.creator.id;
    await request(`/admin/creators/${id}/rate`, { csrf: key, rate: '7.5' }, { Cookie: cookie });
    const prof = await (await request(`/admin/creators/${id}`, undefined, { Cookie: cookie })).text();
    assert.match(prof, /<span>Commission rate<\/span><span>7\.5%/); assert.match(prof, /v-rate"><span>From [^<]+<\/span><span class="m">7\.5%/, 'the override and when it started');
    await request(`/admin/creators/${id}/rate`, { csrf: key, rate: '' }, { Cookie: cookie });
  });
  await t.test('the Tasks badge is the same number on every page and matches "See all N"', async () => {
    await store.apply(cleanApplication({ ...applicant, email: 'console-badge@example.test' }), 'test-ip');
    await pool.query("INSERT INTO owner_alerts(run_id,idempotency_key,body_enc) SELECT r.id,'badge-test',$1 FROM workflow_runs r LIMIT 1", [privacy(env).encrypt('Badge test', 'owner_alerts.body')]).catch(() => {});
    const badge = async route => /href="\/admin\/tasks"[^>]*>.*?<span class="ri-n hot">(\d+)/s.exec(await (await request(route, undefined, { Cookie: cookie })).text())?.[1];
    const home = await (await request('/admin', undefined, { Cookie: cookie })).text(), seeAll = /See all (\d+)/.exec(home)?.[1];
    const audits = async () => Number((await row("SELECT count(*) n FROM admin_audit WHERE action IN ('owner tasks view','owner alerts view')")).n);
    assert.ok(seeAll && Number(seeAll) > 0, 'there is something waiting');
    const before = await audits();
    for (const route of ['/admin', '/admin/content', '/admin/workshops', '/admin/payouts', '/admin/links', '/admin/settings', '/admin/connectors/integrations', '/admin/creators']) assert.equal(await badge(route), seeAll, route);
    // console-controls.md 23: Home and the badge are quiet; only opening Tasks itself is audited.
    assert.equal(await audits(), before, 'Home and the badge on other pages write no audit rows');
    await request('/admin/tasks', undefined, { Cookie: cookie });
    assert.ok(await audits() > before, 'opening Tasks is audited');
  });
  await t.test('Tasks leaves out a workflow alert about someone who already has a task there', async () => {
    const name = [applicant.first_name, applicant.last_name].filter(Boolean).join(' ');
    for (const [k, text] of [['dup-alert', name + ' applied through the creator form.'], ['own-alert', 'Zoom recording is ready.']])
      await pool.query("INSERT INTO owner_alerts(run_id,idempotency_key,body_enc) SELECT r.id,$1,$2 FROM workflow_runs r LIMIT 1", [k, privacy(env).encrypt(text, 'owner_alerts.body')]).catch(() => {});
    const html = await (await request('/admin/tasks', undefined, { Cookie: cookie })).text();
    if (!/Zoom recording is ready/.test(html)) return; // no workflow run in this database to hang an alert on
    assert.ok(!html.includes(name + ' applied through the creator form'), 'the duplicate alert is left out');
    assert.doesNotMatch(html, /Zoom recording is ready\./, 'alert titles drop the trailing full stop');
  });

  await t.test('owner notes 14 Dec, Links: no section tabs, the panel of a link opens its controls, Filter beside the ranges, a partial last point, every row opens its detail', async () => {
    const html = await (await request('/admin/links?range=7', undefined, { Cookie: cookie })).text();
    assert.doesNotMatch(/<main[^>]*>([\s\S]*?)<\/main>/.exec(html)[1], /class="ptabs"|Attribution parity|Link templates/, 'the old section tabs are gone');
    assert.doesNotMatch(html, /class="kb kb-g" href="\/admin\/links\/control"/, 'no header buttons');
    assert.match(html, /<div class="v-fl v-lr"><details class="dd"><summary class="kb kb-g kb-s">Filter<\/summary>[\s\S]*?<\/details><nav class="v-seg"/, 'Filter on the range row');
    assert.match(html, /<summary class="kb kb-p v-nl">New link<\/summary><form class="pop v-nlpop"[^>]*data-newlink>/, 'one New link button that asks whose'); assert.doesNotMatch(html, /Someone else|New link for [A-Z]/);
    assert.match(html, /class="v-part"/); assert.match(html, /<span>Today so far<\/span><\/div><\/div>/);
    const opens = [...html.matchAll(/class="v-row v-lk go" data-open="(ls-\d+)"/g)].map(m => m[1]);
    for (const id of opens) assert.ok(html.includes(`<dialog id="${id}"`), id);
    const V = require('../apps/admin-portal/backend/console-views-more'), d = await require('../backend/lib/console-pages').linksPage({ pool, store, privacy: store.privacy, env }, '30', null);
    const own = d.links.find(l => l.id); assert.ok(own); assert.ok(V.linksPage(d, 'x', env, '', {}).includes(`href="/admin/links/control/${own.id}">Manage</a>`));
    assert.match(V.linksPage({ ...d, keys: d.keys.slice(0, 3), hourly: true, links: [] }, 'x', env, '', {}), /This hour so far/);
  });

  await t.test('owner notes 14 Dec, Home: every funnel figure links to its page; no session in the window says so instead of 0 attended; figures from the read API', async () => {
    const home = async () => (await (await request('/admin', undefined, { Cookie: cookie })).text()).match(/<div class="sub v-fun">([\s\S]*?)<\/div>/)[1];
    await pool.query("DELETE FROM workshop_dates WHERE starts_at BETWEEN now()-interval '30 days' AND now()");
    const ranIds = (await pool.query("SELECT id FROM workshops WHERE starts_at BETWEEN now()-interval '30 days' AND now()")).rows.map(r => r.id);
    await pool.query("UPDATE workshops SET starts_at=starts_at-interval '400 days' WHERE id=ANY($1::bigint[])", [ranIds]);
    try {
      let f = await home();
      assert.match(f, /href="\/admin\/links\?range=30"/); assert.match(f, /href="\/admin\/workshops\?session=all#guests"/); assert.match(f, /href="\/admin\/sales"/);
      assert.match(f, /<span>no session in the last 30 days<\/span>/); assert.doesNotMatch(f, /attended/);
      const ran = (await row("INSERT INTO workshop_dates(starts_at,title) VALUES(now()-interval '2 days','Ran') RETURNING id")).id;
      f = await home(); assert.match(f, new RegExp(`href="/admin/workshops\\?session=d${ran}#guests">\\d+ attended`));
      await pool.query('DELETE FROM workshop_dates WHERE id=$1', [ran]);
      const d = await require('../backend/lib/console-data').home({ pool, store, privacy: store.privacy, env }, 30, true), A = require('../backend/engine/attribution/read');
      const w = require('../backend/lib/metrics').window(30), all = await A.adminCreators(pool, w);
      assert.deepEqual([d.funnel.clicks, d.funnel.signups], [all.reduce((n, r) => n + r.clicks, 0), all.reduce((n, r) => n + r.signups, 0)], 'the read API figures');
    } finally { await pool.query("UPDATE workshops SET starts_at=starts_at+interval '400 days' WHERE id=ANY($1::bigint[])", [ranIds]); }
  });

  await t.test('owner notes 14 Dec, Content tiles: an unposted piece shows only Not posted yet, and the meta line wraps instead of running together', async () => {
    const fs = require('node:fs'), path = require('node:path'), js = fs.readFileSync(path.join(__dirname, '../shared/frontend/console.js'), 'utf8'), css = fs.readFileSync(path.join(__dirname, '../shared/frontend/console.css'), 'utf8');
    const meta = /<p class="kt-m">([\s\S]*?)<\/p><\/div>/.exec(js)[1];
    assert.match(meta, /'Not posted yet'\}<\/span>\$\{x\.creators \? `<span class="kt-n">/, 'counts only for a posted piece');
    assert.match(css, /\.kt \.kt-info \.kt-m\{flex-wrap:wrap;row-gap:4px\}/); assert.match(css, /\.kt \.kt-info \.kt-m>span\{white-space:nowrap\}/);
  });

  await t.test('owner notes 16 Dec: every console page carries the loading screen, which clears by CSS alone; no crossfade is left', async () => {
    for (const route of ['/admin', '/admin/links', '/admin/settings']) assert.match(await (await request(route, undefined, { Cookie: cookie })).text(), /<body class="cx"[^>]*><div class="ld" aria-hidden="true"><svg/, route);
    const css = require('node:fs').readFileSync(require('../backend/paths').frontendFile('console.css'), 'utf8');
    assert.match(css, /\.ld\{[^}]*opacity:0;visibility:hidden;animation:ldout [^}]*backwards\}/, 'it rests hidden, so nothing has to run to take it down'); assert.doesNotMatch(css, /@view-transition/);
  });

  await t.test('GAPS: hidden console pages are linked, and the classic and owner-view routes answer properly', async () => {
    const page = async route => (await request(route, undefined, { Cookie: cookie })).text();
    const content = await page('/admin/content');
    for (const href of ['/admin/campaigns', '/admin/drafts', '/admin/training', '/admin/announcements']) assert.ok(content.includes(`href="${href}"`), href);
    assert.ok((await page('/admin/campaigns')).includes('href="/admin/campaign-review"'));
    const settings = await page('/admin/settings');
    for (const href of ['/admin/accounts', '/admin/campaign-settings', '/admin/queues', '/admin/attribution/parity', '/admin/agreement', '/admin/emails', '/admin/links/control', '/admin/links/control/settings', '/admin/link-templates']) assert.ok(settings.includes(`href="${href}"`), href);
    const start = await request(`/admin/creators/${creator.creator.id}/view/hub/start`, undefined, { Cookie: cookie });
    assert.equal(start.headers.get('location'), `/admin/creators/${creator.creator.id}`);
    // A social account waiting for activation is a task.
    const acct = await row("INSERT INTO content_accounts(creator_id,platform,handle_enc,handle_hmac) VALUES($1,'instagram','x','console-gaps-acct') RETURNING id", [creator.creator.id]);
    assert.match(await page('/admin/tasks'), /social accounts? to activate/);
    await pool.query('DELETE FROM content_accounts WHERE id=$1', [acct.id]);
    // The classic workflow form saves and redirects instead of answering with builder JSON.
    const wf = require('../backend/lib/workflows'), id = await wf.create(pool, { name: 'Classic form' }), draft = (await wf.get(pool, id)).draft;
    const saved = await request(`/admin/workflows/${id}/save`, { csrf: key, trigger: 'sale_made', def: JSON.stringify(draft) }, { Cookie: cookie });
    assert.equal(saved.status, 303, (await saved.text()).replace(/<[^>]+>/g, ' ').slice(0, 300));
    // A bulk link change can be undone from the console.
    const lk = await row('SELECT id FROM creator_links WHERE creator_id=$1 LIMIT 1', [creator.creator.id]);
    const cl = require('../backend/lib/console-links'), bulk = await cl.bulkApply(pool, 'owner', { links: [String(lk.id)] }, { action: 'pause', reason: 'Audit', expected: 1 });
    assert.match(await page(`/admin/links/control?bulk=${bulk.id}`), new RegExp(`/admin/links/control/bulk/${bulk.id}/undo`));
    const undo = await request(`/admin/links/control/bulk/${bulk.id}/undo`, { csrf: key }, { Cookie: cookie });
    assert.equal(undo.headers.get('location'), '/admin/links/control');
    // Every Links control action says what happened through the shared result line, the bulk Preview and Resume buttons too.
    const said = r => decodeURIComponent((/ca_said=([^;]*)/.exec(String(r.headers.get('set-cookie'))) || [])[1] || '');
    assert.equal(said(undo), '1 link put back.');
    for (const body of [{ action: 'pause', reason: 'Audit', links: String(lk.id) }, { action: 'resume', links: String(lk.id) }]) {
      const r = await request('/admin/links/control/bulk/preview', { csrf: key, ...body }, { Cookie: cookie }), line = said(r);
      assert.equal(r.status, 303); assert.match(line, /Check how many links this changes/, body.action);
      assert.match(await (await request(r.headers.get('location'), undefined, { Cookie: `${cookie}; ca_said=${encodeURIComponent(line)}` })).text(), /class="v-said" role="status"><span>Check how many links this changes/);
    }
    assert.equal((await row('SELECT status FROM creator_links WHERE id=$1', [lk.id])).status, 'active');
  });
};
