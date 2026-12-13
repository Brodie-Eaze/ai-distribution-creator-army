// Routing for the redesigned console. server.js has already checked the admin session (and the CSRF token on POST) before calling in.
// GET returns { html } or null so the legacy handlers keep serving anything not redesigned. ?view=classic always falls through to the old page.
const { fail, rows } = require('./store');
const hub = require('./hub');
const uploads = require('./uploads');
const d = require('./console-data');
const pg = require('./console-pages');
const { frame } = require('../../apps/admin-portal/backend/console-shell');
const V = require('../../apps/admin-portal/backend/console-views');
const M = require('../../apps/admin-portal/backend/console-views-more');

const page = (s, csrf, count, opts, extra = {}) => d.shell(s, extra.tasks, count).then(data => ({ html: frame({ ...opts, csrf, data }) }));
const ID = /^\d{1,18}$/;

async function get(s, u, csrf, said, count) {
  const q = u.searchParams, p = u.pathname;
  if (q.get('view') === 'classic') return null;
  if (p === '/admin') {
    const days = q.get('range') === '7' ? 7 : 30, home = await d.home(s, days);
    return page(s, csrf, count, { title: 'Home', active: 'home', crumbs: [['Home']], body: V.homePage(home, csrf, said) }, { tasks: home.tasks });
  }
  if (p === '/admin/creators') return page(s, csrf, count, { title: 'Creators', active: 'creators', crumbs: [['Creators']], body: V.creatorsPage(await pg.creatorsPage(s), csrf, said, q.get('v')) });
  let m = /^\/admin\/creators\/(\d{1,18})$/.exec(p);
  if (m) {
    const prof = await pg.creatorProfile(s, m[1]);
    return page(s, csrf, count, { title: prof.creator.display_name, active: 'creators', crumbs: [['Creators', '/admin/creators'], [prof.creator.display_name]], body: V.profilePage(prof, csrf, s.env, said, q.get('tab')) });
  }
  if (p === '/admin/workshops') {
    const w = await pg.workshopsPage(s, q.get('session'));
    return page(s, csrf, count, { title: 'Workshops', active: 'workshops', crumbs: [['Workshops']], body: M.workshopsPage(w, csrf, s.env, said, q.get('tab'), q.get('q')) });
  }
  if (p === '/admin/links') {
    const cr = ID.test(q.get('creator') || '') ? q.get('creator') : '', l = await pg.linksPage(s, q.get('range'), q.get('who'));
    return page(s, csrf, count, { title: 'Links', active: 'links', crumbs: [['Links']], body: M.linksPage(l, csrf, s.env, said, { cr }) });
  }
  if (p === '/admin/payouts') return page(s, csrf, count, { title: 'Payouts', active: 'payouts', crumbs: [['Payouts']], body: M.payoutsPage(await pg.payoutsPage(s), csrf, said, q.get('tab')) });
  if (p === '/admin/tasks') {
    const list = await d.tasks(s);
    return page(s, csrf, count, { title: 'Tasks', active: 'tasks', crumbs: [['Tasks']], body: V.tasksPage(list, csrf, said) }, { tasks: list });
  }
  if (p === '/admin/content') return page(s, csrf, count, { title: 'Content', active: 'content', crumbs: [['Content']], body: M.contentPage(await pg.kitPage(s), csrf, said) });
  return null;
}

const kitJson = (r, extra = {}) => ({ json: { ok: true, ...extra, item: r } });
// Content kit edits and the creator photo. Returns { json } for fetch callers, or null for paths that are not ours.
async function post(s, u, b, form) {
  const p = u.pathname, pool = s.pool;
  if (p === '/admin/kit/new') {
    const kind = ['banner', 'reel', 'image'].includes(b.type) ? b.type : '', file = form?.files?.media;
    if (!kind) fail(400, 'Pick banner, reel or image.');
    if (!file?.length) fail(400, 'Choose a photo or video to upload.');
    const media = await uploads.saveMedia(s.env, file);
    if (kind !== 'reel' && media.kind !== 'image') fail(400, 'That one needs an image.');
    const title = String(b.title || '').trim().slice(0, 140) || 'Untitled';
    const id = await hub.saveItem(pool, 'content', { title, body: String(b.body || '').trim().slice(0, 2200) || title, platform: 'any', published: 'on' }, media);
    if (kind === 'banner') await hub.kitPatch(pool, id, { banner: 'on' });
    await hub.kitPlaceFirst(pool, id);
    await require('./push').queueCreative(pool, id);
    return { json: { ok: true, id: String(id) } };
  }
  let m = /^\/admin\/kit\/(\d{1,18})\/(save|delete|restore)$/.exec(p);
  if (m) {
    if (m[2] === 'delete') { await hub.deleteItem(pool, 'content', m[1]); return { json: { ok: true } }; }
    if (m[2] === 'restore') { await hub.kitRestore(pool, m[1]); return { json: { ok: true } }; }
    const patch = {}; for (const k of ['title', 'body', 'item_type', 'platform', 'published', 'banner']) if (k in b) patch[k] = b[k];
    return kitJson(await hub.kitPatch(pool, m[1], patch));
  }
  if (p === '/admin/kit/reorder') { await hub.kitReorder(pool, String(b.ids || '').split(',').filter(Boolean)); return { json: { ok: true } }; }
  m = /^\/admin\/creators\/(\d{1,18})\/photo$/.exec(p);
  if (m) {
    const file = form?.files?.media;
    if (!file?.length) fail(400, 'Choose a photo to upload.');
    const media = await uploads.saveMedia(s.env, file);
    if (media.kind !== 'image' || !/^\/media\/[a-f0-9]{40}\.(png|jpg|webp)$/.test(media.url)) fail(400, 'Use a PNG, JPEG or WebP photo.');
    if (!(await rows(pool, 'UPDATE creators SET photo_url=$1 WHERE id=$2 RETURNING id', [media.url, m[1]])).length) fail(404);
    return { location: `/admin/creators/${m[1]}?tab=settings` };
  }
  return null;
}

module.exports = { get, post };
