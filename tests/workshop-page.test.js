// The workshop page (the default funnel): one page the owner edits, publishes, rolls back and switches in the console, and every
// creator link form follows it on the next click, with credit and the creator's name intact. Pinned links stay put until moved.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate } = require('../backend/lib/db');
const { privacy, signSession, adminBinding } = require('../backend/lib/security');
const { Store } = require('../backend/lib/store');
const { cleanApplication } = require('../backend/lib/input');
const funnels = require('../backend/lib/funnels');
const links = require('../backend/lib/links');
const templates = require('../backend/lib/link-templates');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

test('workshop page', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'wsp_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
      if (server) await new Promise(r => server.close(r));
      if (pool) await pool.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      if (dir) {
        try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch { /* Startup may have failed. */ }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-wsp-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool);

  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ef'.repeat(32), HMAC_KEY: 'master-page-key-'.repeat(3), ADMIN_PASSWORD: 'owner-' + crypto.randomBytes(6).toString('hex'), PUBLIC_URL: 'http://localhost' };
  const p = privacy(env), store = new Store(pool, p, env);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const approve = async (first, email) => (await store.approve((await store.apply(cleanApplication({ first_name: first, last_name: 'Creator', email, phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: `https://instagram.com/${email.split('@')[0]}`, audience: '1k to 10k' }] }), 'ip')).id)).creator;
  const page = (title, blocks) => ({ seo: { title, description: 'Free workshop' }, blocks });
  const form = { id: 'f', type: 'form', button_label: 'Save my seat', show_sessions: false, success: 'next_step' };
  const typeId = (await row("INSERT INTO workshop_types(slug,name) VALUES('intro','AI intro') RETURNING id")).id;

  // A: a plain page. T: the intro type's creator page template, so every creator also gets a /j page.
  const make = async (slug, heading, typed) => {
    const f = await funnels.create(pool, { name: slug, slug });
    await funnels.addStep(pool, f.id, { slug: 'start', kind: 'page' });
    if (typed) await funnels.update(pool, f.id, { workshop_type_id: String(typeId) });
    const v = (await funnels.get(pool, f.id)).steps[0].variants[0];
    const draft = h => funnels.saveDraft(pool, f.id, v.id, page('Free workshop', [{ id: 'h', type: 'hero', heading: h, subheading: typed ? '{{creator.display_name}} invites you.' : '{{creator_name}} sent you here.', button_label: 'Go', button_target: 'form' }, form]));
    await draft(heading); await funnels.publish(pool, f.id);
    return { ...f, v, draft };
  };
  const T = await make('intro-page', 'Template one', true);
  const ann = await approve('Ann', 'ann@example.test'), bo = await approve('Bo', 'bo@example.test');
  const A = await make('page-a', 'Version A1', false);
  const annSlug = await links.liveSlug(pool, ann.id), boSlug = await links.liveSlug(pool, bo.id);
  const spring = await links.createLink(pool, ann.id, { source: 'instagram', label: 'Spring', campaign: 'spring' });
  await links.changeSlug(pool, { creatorId: ann.id, slug: 'ann-new', by: 'owner', actor: 'owner' });
  const tpl = await templates.save(pool, { slug: 'intro-link', name: 'Intro link', workshop_type_id: typeId, destination: 'app', params: [] });

  const { createServer } = require('../backend/server');
  server = await createServer({ pool, env, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  await server.system?.initial;
  const base = `http://127.0.0.1:${server.address().port}`;
  const admin = signSession({ role: 'admin', binding: adminBinding(env) }, env.HMAC_KEY), adminCookie = 'ca_admin=' + encodeURIComponent(admin);
  const post = async (route, fields = {}) => {
    const res = await fetch(base + route, { method: 'POST', redirect: 'manual', headers: { Cookie: adminCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf: p.csrf(admin), ...fields }).toString() });
    assert.equal(res.status, 303, `${route} answered ${res.status}`);
    return decodeURIComponent(/ca_said=([^;]*)/.exec(res.headers.getSetCookie().join(' '))?.[1] || '');
  };
  const status = async (route, fields = {}) => (await fetch(base + route, { method: 'POST', redirect: 'manual', headers: { Cookie: adminCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrf: p.csrf(admin), ...fields }).toString() })).status;
  // Follows redirects like a browser, keeping cookies. Returns the last response, its body, the hops and the cookie jar.
  const visit = async (route, { method = 'GET', jar = {}, ua = CHROME } = {}) => {
    let url = base + route, res;
    const hops = [];
    for (let i = 0; i < 8; i++) {
      res = await fetch(url, { method, redirect: 'manual', headers: { 'user-agent': ua, Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') } });
      for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'), at = kv.indexOf('='); jar[kv.slice(0, at)] = kv.slice(at + 1); }
      hops.push(new URL(url).pathname);
      if (res.status !== 302 && res.status !== 303) break;
      const next = new URL(res.headers.get('location'), url);
      if (next.origin !== new URL(base).origin && next.origin !== env.PUBLIC_URL) { hops.push(next.href); break; }
      url = base + next.pathname + next.search; // PUBLIC_URL is this server
    }
    return { res, hops, jar, html: method === 'HEAD' ? '' : await res.text() };
  };
  const ROUTES = () => [`/c/${annSlug}`, '/c/ann-new', '/c/ann-new/spring', '/c/ann-new?utm_medium=qr', `/c/${ann.code}`, `/c/${ann.code}?utm_source=instagram&utm_campaign=spring`,
    '/w', '/w/', '/w/ann-new', '/w?type=intro', `/w/intro-link/${ann.code}`, '/c/nobody-here'];
  const everyLinkShows = async (text, label) => {
    for (const r of ROUTES()) {
      const { res, html, hops } = await visit(r);
      assert.equal(res.status, 200, `${label}: ${r} via ${hops.join(' > ')}`);
      assert.match(html, text, `${label}: ${r} via ${hops.join(' > ')}`);
      assert.equal(res.headers.get('cache-control'), 'no-store', `${label}: ${r} is never cached`);
    }
    const head = await visit('/c/ann-new', { method: 'HEAD' });
    assert.equal(head.res.status, 200, `${label}: HEAD via ${head.hops.join(' > ')}`);
  };

  await t.test('making a page the workshop page sends every creator link form there, ahead of creator pages and templates', async () => {
    assert.equal(await post(`/admin/funnels/${A.id}/default`), 'This is the workshop page now. Every creator link that is not pinned shows it.');
    await everyLinkShows(/Version A1/, 'A1');
    assert.equal((await visit('/c/ann-new/qr.svg')).res.status, 200, 'the QR image itself is unchanged');
    const html = (await visit('/admin/funnels', { jar: { ca_admin: encodeURIComponent(admin) } })).html;
    assert.match(html, /Workshop page/); assert.match(html, /page-a/);
    assert.doesNotMatch(html, /[–—]/, 'no en or em dashes');
  });

  await t.test('a publish reaches every link on the next click, and one rollback brings the last version back', async () => {
    const console_ = async () => (await visit('/admin/funnels', { jar: { ca_admin: encodeURIComponent(admin) } })).html;
    const liveOf = async () => /name="live" value="([^"]*)"/.exec(await console_())?.[1];
    assert.equal(await liveOf(), undefined, 'no Roll back while there is no earlier version');
    await A.draft('Version A2');
    assert.equal(await post(`/admin/funnels/${A.id}/publish`), 'Published. Every creator link that is not pinned shows the new version now.');
    await everyLinkShows(/Version A2/, 'A2');
    // The owner previews a draft first; nothing goes live until publish.
    await A.draft('Version A3 draft');
    const preview = await visit(`/admin/funnels/${A.id}/preview?variant=${A.v.id}&creator=${ann.id}`, { jar: { ca_admin: encodeURIComponent(admin) } });
    assert.match(preview.html, /Version A3 draft/); assert.match(preview.html, /Ann Creator sent you here/);
    assert.match((await visit('/w')).html, /Version A2/, 'a draft is not live');
    const live = await liveOf();
    assert.ok(live, 'Roll back is offered with what is live now');
    assert.equal(await post(`/admin/funnels/${A.id}/rollback`, { confirm: 'on', live }), 'Rolled back to the previous version. Every creator link shows it now.');
    await everyLinkShows(/Version A1/, 'rolled back');
    const versions = await funnels.versions(pool, A.id, A.v.id);
    assert.equal(versions.length, 2, 'both published versions are kept');
    assert.equal(versions.find(v => v.live).id, versions.at(-1).id, 'the first version is live again');
    assert.match(JSON.stringify((await funnels.get(pool, A.id)).steps[0].variants[0].draft), /Version A3 draft/, 'a draft the owner changed after the publish is kept');
    // A second press from the same page, and a press with nothing earlier, are refused, change nothing and are not in the history.
    assert.equal(await status(`/admin/funnels/${A.id}/rollback`, { confirm: 'on', live }), 409);
    assert.equal(await liveOf(), undefined, 'nothing earlier, so no Roll back');
    assert.equal(await status(`/admin/funnels/${A.id}/rollback`, { confirm: 'on', live: await funnels.liveKey(pool, A.id) }), 409);
    assert.equal(versions.find(v => v.live).id, (await funnels.versions(pool, A.id, A.v.id)).find(v => v.live).id);
    const html = await console_(), hist = html.slice(html.indexOf('Workshop page history'));
    assert.match(html, /Workshop page history/); assert.match(hist, /Published/); assert.match(hist, /owner/);
    assert.equal(hist.match(/Rolled back/g).length, 1, 'only the rollback that worked is listed');
  });

  await t.test('rollback moves exactly what the latest publish changed, skips versions already rolled back, and resets an untouched draft', async () => {
    const B = await funnels.create(pool, { name: 'Split', slug: 'split-b' });
    await funnels.addStep(pool, B.id, { slug: 'start', kind: 'page' });
    await funnels.addVariant(pool, B.id, (await funnels.get(pool, B.id)).steps[0].id, { name: 'Two' });
    const [v1, v2] = (await funnels.get(pool, B.id)).steps[0].variants;
    for (const v of [v1, v2]) await funnels.setWeight(pool, B.id, v.id, 50);
    const draft = (v, h) => funnels.saveDraft(pool, B.id, v.id, page('Free workshop', [{ id: 'h', type: 'hero', heading: h, subheading: 'Hi', button_label: 'Go', button_target: 'form' }, form]));
    const heading = async v => (await row('SELECT pv.content FROM funnel_variants x JOIN funnel_versions pv ON pv.id=x.published_version_id WHERE x.id=$1', [v.id])).content.blocks[0].heading;
    const draftOf = async v => (await row('SELECT draft FROM funnel_variants WHERE id=$1', [v.id])).draft.blocks[0].heading;
    const back = async () => funnels.rollback(pool, B.id, { live: await funnels.liveKey(pool, B.id) });
    await draft(v1, 'One a'); await draft(v2, 'Two a'); await funnels.publish(pool, B.id);
    await draft(v2, 'Two b'); await funnels.publish(pool, B.id);
    await draft(v1, 'One b'); await funnels.publish(pool, B.id);
    const stale = await funnels.liveKey(pool, B.id);
    assert.equal(await back(), 1, 'only the variant the latest publish changed');
    assert.deepEqual([await heading(v1), await heading(v2)], ['One a', 'Two b']);
    assert.equal(await draftOf(v1), 'One a', 'a draft equal to what was rolled back is reset, so the next publish does not bring it back');
    await assert.rejects(funnels.rollback(pool, B.id, { live: stale }), e => e.status === 409, 'a second press with the old live state');
    assert.deepEqual([await heading(v1), await heading(v2)], ['One a', 'Two b'], 'and nothing moved');
    await draft(v1, 'One c'); await funnels.publish(pool, B.id);
    assert.equal(await back(), 1);
    assert.deepEqual([await heading(v1), await heading(v2)], ['One a', 'Two b'], 'back past One b, which was already rolled back');
    assert.equal(await back(), 1);
    assert.deepEqual([await heading(v1), await heading(v2)], ['One a', 'Two a'], 'then the publish before');
    await assert.rejects(back(), e => e.status === 409, 'and then nothing earlier');
    assert.equal(await post(`/admin/funnels/${B.id}/publish`), 'Published. The new version is live.', 'a page that is not the workshop page does not claim every link');
  });

  await t.test('a variant first published by the latest publish does not stop rollback going further back', async () => {
    const C = await funnels.create(pool, { name: 'Grown', slug: 'grown-c' });
    await funnels.addStep(pool, C.id, { slug: 'start', kind: 'page' });
    const stepId = (await funnels.get(pool, C.id)).steps[0].id, [a] = (await funnels.get(pool, C.id)).steps[0].variants;
    const draft = (v, h) => funnels.saveDraft(pool, C.id, v.id, page('Free workshop', [{ id: 'h', type: 'hero', heading: h, subheading: 'Hi', button_label: 'Go', button_target: 'form' }, form]));
    const heading = async v => (await row('SELECT pv.content FROM funnel_variants x JOIN funnel_versions pv ON pv.id=x.published_version_id WHERE x.id=$1', [v.id])).content.blocks[0].heading;
    const back = async () => funnels.rollback(pool, C.id, { live: await funnels.liveKey(pool, C.id) });
    await draft(a, 'A1'); await funnels.publish(pool, C.id);
    await draft(a, 'A2'); await funnels.publish(pool, C.id);
    await funnels.addVariant(pool, C.id, stepId, { name: 'New' });
    const b = (await funnels.get(pool, C.id)).steps[0].variants.find(v => v.id !== a.id);
    await draft(a, 'A3'); await draft(b, 'B1'); await funnels.publish(pool, C.id);
    assert.equal(await back(), 1); assert.equal(await heading(a), 'A2');
    assert.equal(await back(), 1, 'the second press still goes back'); assert.equal(await heading(a), 'A1');
    assert.equal(await heading(b), 'B1', 'a first version has nothing before it and stays');
  });

  await t.test('credit and the creator name survive the page: a click then a sign-up on the workshop page credits the creator', async () => {
    const v = await visit('/c/ann-new');
    assert.match(v.html, /Ann Creator sent you here/);
    const variant = /name="variant_id" value="(\d+)"/.exec(v.html)[1], action = /<form[^>]+action="([^"]+)"/.exec(v.html)[1];
    const res = await fetch(base + action, { method: 'POST', redirect: 'manual', headers: { 'user-agent': CHROME, 'Content-Type': 'application/x-www-form-urlencoded', Cookie: Object.entries(v.jar).map(([k, x]) => `${k}=${x}`).join('; ') },
      body: new URLSearchParams({ first_name: 'Sam', last_name: 'Lee', email: 'sam@example.test', phone: '0400111222', consent: 'on', variant_id: variant }).toString() });
    assert.ok([200, 303].includes(res.status), `register answered ${res.status}`);
    assert.equal(String((await row("SELECT creator_id FROM registrations ORDER BY id DESC LIMIT 1")).creator_id), String(ann.id));
  });

  await t.test('/w/<creator> opened directly is a creator click: recorded, cookies set, credited; unknown names and expired links just show the page', async () => {
    for (const [ref, n] of [['ann-new', 1], [annSlug, 2], [ann.code, 3]]) {
      const before = Number((await row('SELECT count(*) n FROM clicks WHERE creator_id=$1', [ann.id])).n);
      const v = await visit(`/w/${ref}?utm_source=email`);
      assert.deepEqual(v.hops.slice(0, 2), [`/w/${ref}`, `/c/${ref}`], v.hops.join(' > '));
      assert.match(v.html, /Version A1/); assert.match(v.html, /Ann Creator sent you here/);
      assert.equal(v.jar.ca_ref, ann.code); assert.match(v.jar.ca_cid || '', /^[\w-]{43}\.[\w-]{22}$/, 'the visitor cookie is signed');
      assert.equal(Number((await row('SELECT count(*) n FROM clicks WHERE creator_id=$1', [ann.id])).n), before + 1, `click recorded for ${ref}`);
      const variant = /name="variant_id" value="(\d+)"/.exec(v.html)[1];
      const res = await fetch(`${base}/f/page-a/start/register`, { method: 'POST', redirect: 'manual', headers: { 'user-agent': CHROME, 'Content-Type': 'application/x-www-form-urlencoded', Cookie: Object.entries(v.jar).map(([k, x]) => `${k}=${x}`).join('; ') },
        body: new URLSearchParams({ first_name: 'Dee', last_name: 'Rect', email: `direct${n}@example.test`, phone: '0400111222', consent: 'on', variant_id: variant }).toString() });
      assert.ok([200, 303].includes(res.status));
      assert.equal(String((await row('SELECT creator_id FROM registrations ORDER BY id DESC LIMIT 1')).creator_id), String(ann.id), `direct /w/${ref} credits the creator`);
    }
    // Template links: creators see their link name; the link name, a retired name and the old code all credit.
    assert.equal((await templates.partnerLinks(pool, ann.id, { base: env.PUBLIC_URL }))[0].url, 'http://localhost/w/intro-link/ann-new');
    for (const ref of ['ann-new', annSlug, ann.code]) {
      const v = await visit(`/w/intro-link/${ref}`, { ua: `${CHROME} ${ref}` }); // its own browser, so the click counts (not a repeat)
      assert.match(v.html, /Ann Creator sent you here/, `/w/intro-link/${ref}`); assert.equal(v.jar.ca_ref, ann.code);
    }
    // A repeat from the same browser inside the repeat window, with its cookies and then without them, still credits and shows the name.
    for (const label of ['with cookies', 'cookie-less']) {
      const ua = `${CHROME} repeat ${label}`, first = await visit('/w/intro-link/ann-new', { ua }), jar = label === 'cookie-less' ? {} : { ...first.jar };
      const hop = await fetch(`${base}/w/intro-link/ann-new`, { redirect: 'manual', headers: { 'user-agent': ua, Cookie: Object.entries(jar).map(([k, x]) => `${k}=${x}`).join('; ') } });
      const sent = new URL(hop.headers.get('location')).searchParams.get('cid'), earlier = first.jar.ca_cid.slice(0, 43);
      if (label === 'with cookies') assert.equal(sent, earlier, 'the same browser keeps its visitor id'); else assert.notEqual(sent, earlier, 'R-13: a browser with no cookie is never given another visitor\'s id');
      const v = await visit('/w/intro-link/ann-new', { ua, jar });
      assert.equal((await row('SELECT filter_reason FROM clicks WHERE creator_id=$1 ORDER BY id DESC LIMIT 1', [ann.id])).filter_reason, 'repeat', label);
      assert.equal(v.jar.ca_cid === first.jar.ca_cid, label === 'with cookies', label);
      assert.match(v.html, /Ann Creator sent you here/, label);
      const variant = /name="variant_id" value="(\d+)"/.exec(v.html)[1];
      await fetch(`${base}/f/page-a/start/register`, { method: 'POST', redirect: 'manual', headers: { 'user-agent': ua, 'Content-Type': 'application/x-www-form-urlencoded', Cookie: Object.entries(v.jar).map(([k, x]) => `${k}=${x}`).join('; ') },
        body: new URLSearchParams({ first_name: 'Rae', last_name: 'Peat', email: `repeat-${label.length}@example.test`, phone: '0400111222', consent: 'on', variant_id: variant }).toString() });
      assert.equal(String((await row('SELECT creator_id FROM registrations ORDER BY id DESC LIMIT 1')).creator_id), String(ann.id), `${label}: credited`);
    }
    // A named link's campaign rides the /w to /c hop, so the click lands on that link.
    const named = await visit('/w/ann-new?utm_campaign=spring', { ua: `${CHROME} named` });
    assert.deepEqual(named.hops.slice(0, 2), ['/w/ann-new', '/c/ann-new'], named.hops.join(' > '));
    assert.equal(String((await row('SELECT link_id FROM clicks WHERE creator_id=$1 ORDER BY id DESC LIMIT 1', [ann.id])).link_id), String(spring.id));
    // With no workshop page set, /w/<creator> is the built-in page with the creator named and their link name as the referral code.
    await funnels.setDefault(pool, null);
    const plain = await visit('/w/ann-new');
    assert.deepEqual(plain.hops, ['/w/ann-new']); assert.equal(plain.res.status, 200);
    assert.match(plain.html, /Shared by Ann Creator/); assert.doesNotMatch(plain.html, /name="referral_code"[^>]*value=/, 'R-25, T-A5');
    assert.match(plain.html, /name="cid" value="[\w-]{43}"/, 'R-18: the direct visit is a recorded click');
    await funnels.setDefault(pool, A.id);
    const stranger = await visit('/w/nobody-here');
    assert.deepEqual(stranger.hops, ['/w/nobody-here', '/f/page-a']); assert.equal(stranger.jar.ca_ref, undefined);
    await pool.query("UPDATE creator_links SET expires_at=now()-interval '1 day' WHERE id=$1", [spring.id]);
    const expired = await visit('/c/ann-new/spring');
    assert.equal(expired.res.status, 200, expired.hops.join(' > ')); assert.equal(expired.hops.at(-1), '/f/page-a');
    await pool.query('UPDATE creator_links SET expires_at=NULL WHERE id=$1', [spring.id]);
    assert.equal(require('../backend/lib/results').line('/admin/workshops/link', { url: 'https://x.test' }), 'Workshop link saved. Creator links use it only while no workshop page is set in Funnels.');
  });

  await t.test('switching the workshop page swaps every link over, creator pages included, with the creator on the page', async () => {
    assert.match(await post(`/admin/funnels/${T.id}/default`), /workshop page now/);
    await everyLinkShows(/Template one/, 'switched');
    const v = await visit(`/c/${boSlug}`);
    assert.ok(v.hops.includes(`/j/${boSlug}/intro`), v.hops.join(' > '));
    assert.match(v.html, /Bo invites you/);
    const token = /name="ca_v" value="([^"]+)"/.exec(v.html)[1];
    const res = await fetch(`${base}/j/${boSlug}/intro/register`, { method: 'POST', headers: { 'user-agent': CHROME, 'Content-Type': 'application/x-www-form-urlencoded', Cookie: Object.entries(v.jar).map(([k, x]) => `${k}=${x}`).join('; ') },
      body: new URLSearchParams({ first_name: 'Hal', email: 'hal@example.test', session_id: 'none', email_consent: 'on', ca_v: token }).toString() });
    assert.equal(res.status, 200);
    assert.equal(String((await row("SELECT creator_id FROM registrations ORDER BY id DESC LIMIT 1")).creator_id), String(bo.id));
    // A new publish of the template reaches the creator pages too.
    await T.draft('Template two'); await post(`/admin/funnels/${T.id}/publish`);
    assert.match((await visit(`/c/${boSlug}`)).html, /Template two/);
  });

  await t.test('pinned links keep their page; the console counts them and one action moves them all to the workshop page', async () => {
    await funnels.update(pool, A.id, { creators_can_link: true });
    await funnels.setLinkFunnel(pool, ann.id, spring.id, A.id);
    await pool.query("UPDATE creator_links SET destination_url='https://partner.example.test/page' WHERE creator_id=$1 AND is_default", [bo.id]);
    assert.match((await visit('/c/ann-new/spring')).html, /Version A1/, 'pinned to page A');
    assert.match((await visit(`/c/${boSlug}`)).hops.at(-1), /^https:\/\/partner\.example\.test\/page/, 'pinned to the owner destination');
    assert.equal(await funnels.pinned(pool, T.id), 2);
    const html = (await visit('/admin/funnels', { jar: { ca_admin: encodeURIComponent(admin) } })).html;
    assert.match(html, /Move 2 pinned links to it/);
    assert.equal(await post(`/admin/funnels/${T.id}/unpin`), 'Pinned links moved. They show the workshop page now.');
    assert.equal(await funnels.pinned(pool, T.id), 0);
    assert.match((await visit('/c/ann-new/spring')).html, /Template two/);
    assert.match((await visit(`/c/${boSlug}`)).html, /Template two/);
    assert.equal(Number((await row("SELECT count(*) n FROM config_changes WHERE entity='creator_link' AND actor='owner' AND after->>'funnel_id' IS NULL AND before->>'funnel_id' IS NOT NULL")).n), 1);
    assert.ok(tpl.id);
  });
});
