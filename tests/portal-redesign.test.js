const assert = require('node:assert/strict');
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const hub = require('../backend/lib/hub');
const creatorSession = require('./creator-session');

// The creator portal redesign: Home week sentence, no sale price or "seat" wording, kit order, Mark as posted, the bell.
module.exports = async function portalRedesignTests(t, { pool, env, request, cookies, csrf, applicant, stripe, charge }) {
  const p = privacy(env), store = new Store(pool, p), DAY = 86400000;
  const make = async email => store.approve((await store.apply(cleanApplication({ ...applicant, email }), 'test-ip')).id);
  const w = await make('redesign-w@example.test'), other = await make('redesign-o@example.test');
  const session = async c => { const cookie = await creatorSession(pool, env, c.dashboard); return { cookie, key: csrf(await (await request('/hub', undefined, { Cookie: cookie })).text()) }; };
  const get = async (route, s) => (await request(route, undefined, { Cookie: s.cookie })).text();
  const ws = await session(w), os = await session(other);

  await t.test('Home says this week in real numbers and nobody else\'s', async () => {
    const id = w.creator.id;
    await pool.query(`INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,ts) SELECT $1,'rd-'||n,'ip','','{}',now()-n*interval '1 minute' FROM generate_series(1,3) n`, [id]);
    await pool.query(`INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,ts) SELECT $1,'rd-old-'||n,'ip','','{}',now()-interval '20 days' FROM generate_series(1,5) n`, [id]);
    for (const email of ['rd-a@example.test', 'rd-b@example.test']) await pool.query("INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,cookie_id,attributed_at) VALUES($1,$2,$3,'ip','rd-'||$2,now())", [id, p.email(email), p.encrypt('{}', 'registrations.payload_enc')]);
    assert.match(await get('/hub', ws), /This week your link got 3 clicks, 2 workshop sign-ups and 0 new partners\./);
    await pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,ts) VALUES($1,'rd-buyer','ip','','{}',$2)", [id, new Date(Date.now() - DAY)]); await require('./signed-up')(pool, p, id, 'rd-buyer@example.test', new Date(Date.now() - DAY));
    assert.equal((await stripe('evt_rd_sale', 'charge.succeeded', { ...charge, id: 'ch_rd_sale', created: Math.floor(Date.now() / 1000), billing_details: { email: 'rd-buyer@example.test' } })).status, 200);
    assert.match(await get('/hub', ws), /This week your link got 4 clicks, 3 workshop sign-ups and 1 new partner\./);
    assert.match(await get('/hub', os), /This week your link got 0 clicks, 0 workshop sign-ups and 0 new partners\./);
  });

  await t.test('creator pages never show the sale price or seat wording', async () => {
    const routes = ['/hub', '/hub/content', '/hub/results', '/hub/training', '/hub/leaderboard', '/hub/payouts', '/hub/settings', '/hub/rules', '/hub/links', '/hub/drop', '/hub/hooks', '/hub/offer', '/hub/campaigns', '/hub/workshops'];
    const item = (await get('/hub/content', ws)).match(/href="\/hub\/content\/(\d+)"/)[1];
    for (const route of [...routes, `/hub/content/${item}`]) {
      const res = await request(route, undefined, { Cookie: ws.cookie }); assert.equal(res.status, 200, route);
      const html = (await res.text()).replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
      assert.doesNotMatch(html, /6,?997|699700|\bseats?\b|\bbought\b/i, route);
    }
  });

  await t.test('the content kit follows kit_position and hidden pieces stay out', async () => {
    const ids = html => [...html.matchAll(/class="kt[^"]*" href="\/hub\/content\/(\d+)"/g)].map(m => +m[1]);
    const want = (await hub.items(pool, 'content')).map(i => +i.id);
    const shown = ids((await get('/hub/content', ws)).split('id="pal"')[0]);
    assert.ok(shown.length > 3); assert.deepEqual(shown, want.filter(id => shown.includes(id)));
    await pool.query('UPDATE hub_items SET published=false WHERE id=$1', [shown[0]]);
    assert.ok(!ids((await get('/hub/content', ws)).split('id="pal"')[0]).includes(shown[0]));
    assert.equal((await request(`/hub/content/${shown[0]}`, undefined, { Cookie: ws.cookie })).status, 404);
    await pool.query('UPDATE hub_items SET published=true WHERE id=$1', [shown[0]]);
  });

  await t.test('Mark as posted logs once for the creator and flips to Posted today', async () => {
    const home = await get('/hub', ws), item = /name="item" value="(\d+)"/.exec(home)[1];
    assert.match(home, /Mark as posted/); assert.doesNotMatch(home, /Posted today/);
    // One control each: the link is copied from the top bar, and a piece for any platform asks where it went from the button itself.
    const main = h => /<main[^>]*>([\s\S]*?)<\/main>/.exec(h)[1], any = await hub.saveItem(pool, 'content', { title: 'Any place', body: 'Any body', platform: 'any', published: 'on' }), page = main(await get('/hub/content/' + any, ws));
    for (const h of [main(home).replace(/<div class="hm-ln">[\s\S]*?<\/div>/, ''), page]) assert.doesNotMatch(h, />(Copy my link|Upload your version)</);
    assert.doesNotMatch(page, /<select/); assert.deepEqual([...page.matchAll(/type="submit" name="platform" value="(\w+)"/g)].map(m => m[1]), ['instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'x']);
    await pool.query('UPDATE hub_items SET deleted_at=now() WHERE id=$1', [any]);
    assert.equal((await request('/hub/posts', { item, platform: 'instagram', back: 'home' }, { Cookie: ws.cookie })).status, 403, 'CSRF is required');
    const res = await request('/hub/posts', { csrf: ws.key, item, platform: 'instagram', back: 'home' }, { Cookie: ws.cookie });
    assert.equal(res.status, 303); assert.equal(res.headers.get('location'), '/hub');
    assert.equal((await pool.query('SELECT count(*)::int n FROM creator_posts WHERE creator_id=$1 AND item_id=$2', [w.creator.id, item])).rows[0].n, 1);
    assert.equal((await pool.query('SELECT count(*)::int n FROM creator_posts WHERE creator_id=$1', [other.creator.id])).rows[0].n, 0);
    assert.match(await get('/hub', ws), /Posted today/);
    const back = await request('/hub/posts', { csrf: ws.key, item, platform: 'instagram', back: `/hub/content/${item}` }, { Cookie: ws.cookie });
    assert.equal(back.headers.get('location'), `/hub/content/${item}`);
    const evil = await request('/hub/posts', { csrf: ws.key, item, platform: 'instagram', back: 'https://evil.example' }, { Cookie: ws.cookie });
    assert.equal(evil.headers.get('location'), '/hub/content');
  });

  await t.test('the bell lists the latest eight updates in plain words with no one else\'s names', async () => {
    const html = await get('/hub', ws), bell = /<div class="tpop" id="bellPop"[^>]*>[\s\S]*?<button class="owner"/.exec(html)?.[0] || '';
    assert.match(bell, /Updates/); assert.ok((bell.match(/class="v-fe"/g) || []).length <= 8);
    assert.doesNotMatch(bell, /redesign-|@example|redesign-buyer/);
    assert.match(html, /Partner · #\d+ of \d+/);
  });
  await t.test('the Home pick shows no raw link in its caption and no boxed panel; the copy buttons keep the full URLs', async () => {
    await hub.saveItem(pool, 'content', { title: 'Short path pick', body: 'Pick body', platform: 'any', published: 'on' });
    const html = await get('/hub', ws), cap = /<p class="cd-cap">([^<]*)<\/p>/.exec(html)?.[1];
    assert.ok(cap !== undefined, 'the pick has an open caption');
    assert.doesNotMatch(cap, /https?:|\/c\//, 'no address in the caption');
    assert.doesNotMatch(html, /class="kpanel"|class="lnk"|characters with your link/, 'no boxed panel, link line or character helper');
    assert.match(html, /data-copy="https?:\/\/[^"\/]+\/c\/[\w-]+">Copy my link/, 'Copy my link still holds the full URL with its host');
    assert.match(html, /data-copy="[^"]*https?:\/\/[^"\s]*\/c\/[\w-]+\?[^"]*utm_content=k\d+[^"]*">Copy caption/, 'the caption copies with the full tracked URL');
  });
  await t.test('the portal is on the console shell; Home has the clicks chart and no From the team', async () => {
    const html = await get('/hub', ws);
    assert.match(html, /<body class="cx cxp"/); assert.match(html, /console\.css/); assert.match(html, /creator\.css/); assert.doesNotMatch(html, /portal\.css"/);
    assert.match(html, /<nav class="rail" aria-label="Pages"><a class="ri" href="\/hub" aria-current="page">/); assert.match(html, /id="bellBtn"/); assert.match(html, /id="ownBtn"/);
    assert.match(html, /<div class="v-chart" id="lChart" data-series=/); assert.match(html, /class="mh"/);
    assert.doesNotMatch(/<main[^>]*>([\s\S]*?)<\/main>/.exec(html)[1], /From the team/); assert.doesNotMatch(html, /\bstyle="/);
  });

  await t.test('a video kit piece shows its reel on the tile and on its page', async () => {
    const file = '/media/' + 'b'.repeat(40) + '.mp4', id = await hub.saveItem(pool, 'content', { title: 'Reel tile test', body: 'Reel body', platform: 'instagram', item_type: 'reel', published: 'on' }, { url: file, kind: 'video' });
    const kit = await get('/hub/content', ws);
    assert.ok(kit.includes(`<a class="kt" href="/hub/content/${id}"`)); assert.ok(kit.includes(`<video class="kt-v" src="${file}#t=0.5"`), 'the tile carries the playable reel');
    const one = await get(`/hub/content/${id}`, ws); assert.ok(one.includes(`<video class="kp-v" src="${file}"`)); assert.match(one, new RegExp(`href="${file}" download>Download video`));
    const { piece, mediaPath, videoPath } = require('../apps/creator-portal/backend/portal-data');
    const p = piece({ id: 1, title: 't', body: 'b', platform: 'any', item_type: 'reel', media_url: file, media_kind: 'video' }, 'https://x.test/c/s', {}, { byItem: {} });
    assert.equal(p.video, file); assert.equal(p.download, file); assert.equal(p.art, '');
    assert.equal(videoPath('/media/../x.mp4'), ''); assert.equal(mediaPath(file), ''); assert.equal(videoPath('/media/' + 'c'.repeat(40) + '.mov'), '/media/' + 'c'.repeat(40) + '.mov');
    await pool.query('UPDATE hub_items SET deleted_at=now() WHERE id=$1', [id]);
  });

  await t.test("today's pick is never a banner", async () => {
    const ban = await hub.saveItem(pool, 'content', { title: 'Pick test banner', body: 'Banner body', platform: 'any', published: 'on' }, { url: '/media/' + 'a'.repeat(40) + '.jpg', kind: 'image' });
    await hub.kitPatch(pool, ban, { banner: 'on' });
    const html = await get('/hub', ws), pick = /<p class="kp-k">Today's pick[^<]*<\/p><h2>([^<]*)<\/h2>/.exec(html)?.[1];
    assert.ok(pick); assert.notEqual(pick, 'Pick test banner');
  });

  await t.test('review 14 Dec: odd ?show= values fall back to Pending instead of erroring', async () => {
    for (const show of ['constructor', '__proto__', 'toString']) {
      const r = await request(`/hub/payouts?show=${show}`, undefined, { Cookie: ws.cookie });
      assert.equal(r.status, 200, show); const html = await r.text();
      assert.match(html, /class="tab on"[^>]*>Pending/, show); assert.doesNotMatch(html, />undefined</, show);
    }
  });

  await t.test('review 14 Dec: level on new partners says level, never a zero or negative gap', () => {
    const pages = require('../apps/creator-portal/backend/portal-pages');
    const list = [{ rank: 1, name: 'Ari', partners: 2, registrations: 1, clicks: 5 }, { rank: 2, name: 'Bo', partners: 2, registrations: 9, clicks: 9, me: true }];
    const x = { who: { name: 'Bo' }, link: 'https://x.test/c/bo', lessons: { done: 0, of: 0 }, kit: [], plan: [], bell: [], earnings: { totals: {} } };
    let html = ''; try { html = pages.leaderboard(list, '30', x, {}); } catch { html = ''; }
    if (html) { assert.match(html, /Level with Ari on new partners/); assert.doesNotMatch(html, /-?\d+ sign-ups? more to pass/); assert.doesNotMatch(html, /Ranked by/); assert.match(html, /class="v-row v-lbr mine"/); assert.doesNotMatch(html, /v-lbr me"/); }
    else assert.fail('leaderboard did not render');
  });
  // The creator standard (14 Dec): open layout, light type, hairlines, one line per notice. Each check fails on the markup it replaced.
  await t.test('standard: every creator page drops its old boxes, helper lines and icons', async () => {
    const item = await hub.saveItem(pool, 'content', { title: 'Standard detail', body: 'Detail body', platform: 'instagram', published: 'on' });
    const detail = await get('/hub/content/' + item, ws);
    // The whole page, word for word, as a person reads it: a helper line, box title or icon anyone adds shows up here.
    const main = h => /<main[^>]*>([\s\S]*?)<\/main>/.exec(h)[1], read = h => main(h).replace(/<(script|dialog)[\s\S]*?<\/\1>/g, '').split(/<[^>]+>/).map(t => t.replace(/&#39;/g, "'").trim()).filter(Boolean);
    const copied = h => /data-copy="([^"]*)">Copy caption</.exec(main(h))[1], link = id => 'http://localhost/c/pat-creator-9?utm_content=k' + id, bare = h => assert.doesNotMatch(main(h), /<svg|<i[ >]|\p{Extended_Pictographic}/u, 'no icons on the page');
    assert.deepEqual(read(detail), ['Standard detail', 'Format', 'Caption', 'Platform', 'Instagram', 'Posted', 'Not yet', 'Caption', '#ad Detail body', 'Your link', 'localhost/c/pat-creator-9', 'Copy caption', 'Mark as posted']);
    bare(detail); assert.equal(copied(detail), '#ad Detail body\n\n' + link(item), 'the button copies the words, the disclosure and the link');
    // A longer piece is broken into the parts the team named, in order, and what is copied is still the whole caption.
    const words = 'Hook: Stop scrolling\n\nShow the first step\n\nShow the second\n\nAsk: Join me live', long = await hub.saveItem(pool, 'content', { title: 'Parts', body: words, platform: 'instagram', published: 'on' }), broken = await get('/hub/content/' + long, ws);
    assert.deepEqual([...main(broken).matchAll(/<section><h2>([^<]*)<\/h2><p>([^<]*)<\/p><\/section>/g)].map(m => [m[1], m[2]]), [['Caption', '#ad Hook: Stop scrolling\n\nShow the first step\n\nShow the second'], ['Ask', 'Join me live'], ['Your link', 'localhost/c/pat-creator-9']]);
    assert.equal(copied(broken), `#ad ${words}\n\n${link(long)}`); bare(broken);
    assert.match(main(broken), new RegExp(`<form class="pf" action="/hub/posts" method="post">[\\s\\S]*name="item" value="${long}"`), 'Mark as posted is for this piece');
    // With a picture it is shown beside the words, with a download.
    const pic = await hub.saveItem(pool, 'content', { title: 'Pic', body: 'Pic body', platform: 'instagram', published: 'on' }, { url: '/media/' + 'b'.repeat(40) + '.jpg', kind: 'image' }), shown = await get('/hub/content/' + pic, ws);
    assert.doesNotMatch(shown, /cd-t"/); assert.match(main(shown), /<img[^>]+src="\/media\/b{40}\.jpg/); assert.match(main(shown), /<a class="kb kb-g" href="[^"]+" download>Download image</); assert.ok(read(shown).includes('#ad Pic body'));
    assert.match(detail, /<div class="cd cd-b cd-t">/, 'words only: one column'); assert.doesNotMatch(detail, /<span class="kfr"/, "a caption with no media shows no empty frame");
    assert.doesNotMatch(main(detail), /class="kpanel"|class="lnk"|characters with your link|class="kp-x"/, 'Higgsfield detail: no boxed panel, raw URL, character helper or close cross');
    assert.doesNotMatch(await get('/hub', ws), /Read and sign the creator agreement before you post|Nothing ready yet\./);
    const lb = await get('/hub/leaderboard', ws);
    assert.match(lb, /class="v-legal">Creators disclose every paid post. No results are promised or implied./, 'the disclosure line stays'); assert.match(lb, /class="v-av v-sil"/, 'a creator without a photo gets the silhouette');
    const rules = await get('/hub/rules', ws);
    assert.match(rules, /<h1>Rules check<\/h1>/); assert.doesNotMatch(rules, /class="num"|You have passed\. Take it again any time/);
    for (const [route, h1] of [['/hub/drop', 'Weekly drop'], ['/hub/hooks', 'Hooks'], ['/hub/offer', 'Know the offer']]) {
      const html = await get(route, ws); assert.match(html, new RegExp('<h1>' + h1 + '</h1>'), route);
      assert.doesNotMatch(html, /class="(dot|ph-img|ptile|card|btn[ "])/, route);
    }
    const offer = await get('/hub/offer', ws); assert.match(offer, />Trainer</); assert.doesNotMatch(offer, /Sales Trainer/);
    const ws1 = await get('/hub/workshops', ws);
    assert.match(ws1, /<h1>Workshops<\/h1>/); assert.doesNotMatch(ws1, /<table|<thead|class="lg"/, 'Luma rows, not a table with a filled header');
    assert.match(ws1, /<a class="ri" href="\/hub" aria-current="page">/, 'Workshops lights Home in the rail');
    assert.match(await get('/hub', ws), /<a class="ri" href="\/hub\/campaigns">/, 'Campaigns sits in the rail');
    const legacy = await (await request('/portal-legacy.css')).text(); assert.match(legacy, /\.conn-icon\{display:none\}/, 'Connected accounts carry no brand-colour tiles');
  });

  await t.test('standard: the landing page uses brand pink, not violet or green, and no glyphs in the phone mockups', async () => {
    const fs = require('node:fs'), path = require('node:path'), dir = path.join(__dirname, '../apps/landing');
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), js = fs.readFileSync(path.join(dir, 'apps.js'), 'utf8');
    assert.doesNotMatch(html, /#a78bfa|#c4b5fd|#ede9fe|167,139,250|139,92,246|#30d158/i); assert.match(html, /--v:#ff3d77/);
    assert.doesNotMatch(js, /&#9835;|♫/i);
  });
};
