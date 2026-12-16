// Routing for the redesigned console. server.js has already checked the admin session (and the CSRF token on POST) before calling in.
// GET returns { html } or null so the legacy handlers keep serving anything not redesigned. ?view=classic always falls through to the old page.
const { fail, rows, first } = require('./store');
const hub = require('./hub');
const uploads = require('./uploads');
const d = require('./console-data');
const pg = require('./console-pages');
const { frame } = require('../../apps/admin-portal/backend/console-shell');
const V = require('../../apps/admin-portal/backend/console-views');
const M = require('../../apps/admin-portal/backend/console-views-more');
const T = require('../../apps/admin-portal/backend/console-team');
const CW = require('../../apps/admin-portal/backend/console-workflows');
const A = require('../../apps/admin-portal/backend/console-applications');
const team = require('./team');
const kits = require('./kits');
const settings = require('./console-settings');
const googleAuth = require('./google-auth');
const connectors = require('./connectors');
const platform = require('./platform');
const plans = require('./plans');
const P = require('../../apps/admin-portal/backend/plan-views');

// The rail's counts, next workshop and feed: every console page, and the older admin pages drawn in the same frame, share it.
// Amounts need View on Payouts. Without it they are never read into the page, so no view can show them by mistake.
const seesMoney = who => !who || team.can(who.perms, 'payouts', 'v');
const shellData = (s, tasks, who = null) => d.shell(s, tasks, seesMoney(who));
const page0 = (s, csrf, count, opts, extra = {}) => shellData(s, extra.tasks, opts.who).then(data => ({ html: frame({ ...opts, csrf, data }) }));
const ID = /^\d{1,18}$/;

// who: the signed in person; it trims the rail and names the Owner menu.
async function get(s, u, csrf, said, count, who = null) {
  const q = u.searchParams, p = u.pathname;
  // The older Creators pages print earnings throughout, so without Payouts the console page opens instead.
  const money = seesMoney(who), oldMoney = !money && /^\/admin\/creators(?:\/\d{1,18})?$/.test(p);
  if (q.get('view') === 'classic' && !oldMoney && !p.startsWith('/admin/workflows') || p === '/admin' && q.get('log')) return null; // the change log is drawn by server.js
  const page = (s_, c_, n_, o, x) => page0(s_, c_, n_, { ...o, who }, x);
  // console-controls.md 3: a task's links and buttons are dropped when the viewer's role cannot use them, so they never lead to a 403.
  const may = (path, level) => team.can(who.perms, team.areaOf(path.split(/[?#]/)[0]), level), usable = a => a && (a.post ? may(a.post, 'e') : may(a.href, 'v')) ? a : null;
  const reach = list => who ? list.map(t => ({ ...t, href: t.href && may(t.href, 'v') ? t.href : '', act: usable(t.act), alt: usable(t.alt) })) : list;
  const extra = await settingsGet(s, u, csrf, said, who, page, count);
  if (extra) return extra;
  if (p === '/admin') {
    const days = q.get('range') === '7' ? 7 : 30, home = await d.home(s, days, undefined, money);
    home.tasks = reach(home.tasks);
    return page(s, csrf, count, { title: 'Home', active: 'home', crumbs: [['Home']], body: V.homePage(home, csrf, said) }, { tasks: home.tasks });
  }
  if (p === '/admin/applications') {
    if (q.get('tab') === 'questions') return { location: '/admin/settings#apply' };
    return page(s, csrf, count, { title: 'Applications', active: 'creators', crumbs: [['Creators', '/admin/creators'], ['Applications']], body: A.listPage(await s.store.applications(), csrf, said, q) });
  }
  let m = /^\/admin\/applications\/(\d{1,18})$/.exec(p);
  if (m) {
    const a = (await s.store.applications()).find(x => String(x.id) === m[1]); if (!a) fail(404);
    const iv = (await rows(s.pool, "SELECT value FROM platform_settings WHERE key='interview_url'"))[0];
    return { ...await page(s, csrf, count, { title: a.data.first_name || 'Application', active: 'creators', crumbs: [['Creators', '/admin/creators'], ['Applications', '/admin/applications'], [[a.data.first_name, a.data.last_name].filter(Boolean).join(' ') || 'Application']], body: A.detailPage(a, csrf, said, iv?.value || '', { pages: await require('./landing-pages').pickPages(s), mail: !!await require('./mail').inviteSender(s), edit: !who || team.can(who.perms, 'applications', 'e'), settings: !who || team.can(who.perms, 'settings', 'e') }) }), frames: true };
  }
  if (p === '/admin/creators') return { ...await page(s, csrf, count, { title: 'Creators', active: 'creators', crumbs: [['Creators']], body: V.creatorsPage({ ...await pg.creatorsPage(s, undefined, money), pages: await require('./landing-pages').pickPages(s) }, csrf, said, q.get('v')) }), frames: true };
  m = /^\/admin\/creators\/(\d{1,18})$/.exec(p);
  if (m) {
    const prof = await pg.creatorProfile(s, m[1], undefined, money);
    const edit = !who || team.can(who.perms, 'creators', 'e'), pieces = (await hub.items(s.pool, 'content')).filter(hub.isKitPiece);
    prof.kit = require('../../apps/admin-portal/backend/kit-views').tab(prof.creator, await kits.forTeam(s.pool, prof.creator.id), { pieces, audiences: await hub.audiences(s.pool), application: prof.application }, csrf, { edit, application: !who || team.can(who.perms, 'applications', 'v'), asCreator: money });
    prof.canLink = !who || team.can(who.perms, 'links', 'e');
    prof.plan = P.tab(prof.creator, await plans.forTeam(s.pool, prof.creator.id), (await hub.items(s.pool, 'content')).map(i => ({ id: i.id, title: i.title })), csrf, { edit: !who || team.can(who.perms, 'creators', 'e'), review: !who || team.can(who.perms, 'content', 'v'), mail: await plans.planMail(s.pool, prof.creator.id) });
    return { ...await page(s, csrf, count, { title: prof.creator.display_name, active: 'creators', crumbs: [['Creators', '/admin/creators'], [prof.creator.display_name]], body: V.profilePage(prof, csrf, s.env, said, q.get('tab')) }), frames: true };
  }
  if (p === '/admin/drafts') { const view = Object.hasOwn(plans.VIEWS, q.get('v') || '') ? q.get('v') : 'pending'; return page(s, csrf, count, { title: 'Drafts', active: 'content', crumbs: [['Content', '/admin/content'], ['Drafts']], body: P.queue(await plans.byStatus(s.pool, view), (await d.creatorsById(s)).by, said, view, { csrf, edit: !who || team.can(who.perms, 'content', 'e'), page: Number(q.get('p')) || 1 }) }); }
  m = /^\/admin\/drafts\/(\d{1,18})$/.exec(p);
  if (m) {
    const x = await plans.draft(s.pool, m[1]), cr = await hub.creatorById(s.store, x.creator_id), link = await plans.linkFor(s, cr, { id: x.plan_item_id, platform: x.platform });
    return page(s, csrf, count, { title: x.title, active: 'content', crumbs: [['Content', '/admin/content'], ['Drafts', '/admin/drafts'], [x.title]], body: P.review(x, cr, csrf, said, !who || team.can(who.perms, 'content', 'e'), link) });
  }
  if (p === '/admin/attribution/parity') return page(s, csrf, count, { title: 'Attribution parity', active: 'links', crumbs: [['Links', '/admin/links'], ['Attribution parity']],
    body: require('../../apps/admin-portal/backend/attribution-views').parityPage({ ...await require('../engine/attribution/reconcile').parity(s.pool), screens: await pg.screensParity(s) }, csrf, said) });
  if (p === '/admin/sales') return page(s, csrf, count, { title: 'Sales', active: 'payouts', crumbs: [['Payouts', '/admin/payouts'], ['Sales']], body: M.salesPage(await pg.salesPage(s), said) });
  if (p === '/admin/workshops') {
    const w = await pg.workshopsPage(s, q.get('session'));
    return page(s, csrf, count, { title: 'Workshops', active: 'workshops', crumbs: [['Workshops']], body: M.workshopsPage(w, csrf, s.env, said, q.get('tab'), q.get('q')) });
  }
  const LP = '/admin/workshops/page', lpView = require('../../apps/admin-portal/backend/workshop-page-view');
  const linksFor = async id => !who || team.can(who.perms, 'links', 'v') ? { links: await require('./landing-pages').linkChoices(s, id), editLinks: !who || team.can(who.perms, 'links', 'e') } : {};
  if (p === LP) return { ...await page(s, csrf, count, { title: 'Landing pages', active: 'workshops', crumbs: [['Workshops', '/admin/workshops'], ['Landing pages']],
    body: lpView.list({ ...await require('./landing-pages').load(s), ...await linksFor('') }, csrf, said, !who || team.can(who.perms, 'workshops', 'e')) }), frames: true };
  if (p === LP + '/preview' || p === '/admin/creators/page') return { framed: await require('./landing-pages').builtInPreview(s) };
  m = /^\/admin\/workshops\/page\/(\d{1,18})$/.exec(p);
  if (m) { const x = { ...await require('./landing-pages').values(s, m[1]), ...await linksFor(m[1]) }; return { ...await page(s, csrf, count, { title: x.name, active: 'workshops', crumbs: [['Workshops', '/admin/workshops'], ['Landing pages', LP], [x.name]], body: lpView.values(x, csrf, said, !who || team.can(who.perms, 'workshops', 'e')) }), frames: true }; }
  if (p === LP + '/edit') return page(s, csrf, count, { title: 'Edit page', active: 'workshops', crumbs: [['Workshops', '/admin/workshops'], ['Landing pages', LP], ['Edit page']],
    body: require('../../apps/admin-portal/backend/workshop-page-view')({ ...await require('./workshop-page').load(s), mail: !!await require('./mail').inviteSender(s) }, csrf, said, !who || team.can(who.perms, 'workshops', 'e')) });
  if (/^\/admin\/workshops\/\d+\/reschedule$/.test(p)) { const wd = await require('./console-workshop-dates').get(s, u, csrf, page); if (wd) return wd; }
  if (p.startsWith('/admin/links/control') || p === '/admin/commissions') { const lc = await require('./console-links-routes').get(s, u, csrf, page, said); if (lc) return lc; }
  if (p === '/admin/links') {
    const cr = ID.test(q.get('creator') || '') ? q.get('creator') : '', l = await pg.linksPage(s, q.get('range'), q.get('who'), undefined, undefined, money);
    return page(s, csrf, count, { title: 'Links', active: 'links', crumbs: [['Links']], body: M.linksPage(l, csrf, s.env, said, { cr, edit: !who || team.can(who.perms, 'links', 'e') }) });
  }
  if (p === '/admin/analytics') {
    // Cash needs the Payouts permission, on the page and in the sort and chart choices.
    const N = require('./analytics'), AV = require('../../apps/admin-portal/backend/analytics-view'), cash = !who || team.can(who.perms, 'payouts', 'v'), one = (v, list, or) => list.includes(v) ? v : or;
    const x = await N.load(s, { days: one(Number(q.get('range')), N.RANGES, 30), creator: ID.test(q.get('creator') || '') ? q.get('creator') : '' });
    const body = AV.page(x, { cash, sessions: !who || team.can(who.perms, 'workshops', 'v'), show: one(q.get('show'), ['clicks', 'registrations', 'attended', 'purchases', ...(cash ? ['cash'] : [])], 'clicks'),
      sort: one(q.get('sort'), AV.COLS.filter(c => cash || c[3] !== 'pay').map(c => c[0]), 'clicks') });
    return page(s, csrf, count, { title: x.creator ? `${x.creator.display_name}, Analytics` : 'Analytics', active: 'analytics', crumbs: x.creator ? [['Analytics', '/admin/analytics'], [x.creator.display_name]] : [['Analytics']], body });
  }
  if (p === '/admin/payouts') return page(s, csrf, count, { title: 'Payouts', active: 'payouts', crumbs: [['Payouts']], body: M.payoutsPage(await pg.payoutsPage(s), csrf, said, q.get('tab')) });
  if (p === '/admin/tasks') {
    const list = reach(await d.tasks(s, { money }));
    return page(s, csrf, count, { title: 'Tasks', active: 'tasks', crumbs: [['Tasks']], body: V.tasksPage(list, csrf, said) }, { tasks: list });
  }
  if (p === '/admin/content') return page(s, csrf, count, { title: 'Content', active: 'content', crumbs: [['Content']], body: M.contentPage(await pg.kitPage(s), csrf, said) });
  return null;
}

const kitJson = (r, extra = {}) => ({ json: { ok: true, ...extra, item: r } });
// Content kit edits and the creator photo. Returns { json } for fetch callers, or null for paths that are not ours.
async function post(s, u, b, form, who = null) {
  const p = u.pathname, pool = s.pool;
  if (p.startsWith('/admin/workshops/page/')) return await require('./landing-pages').post(s, p.slice('/admin/workshops/page/'.length), b, form?.files?.file, String(who?.by || 'owner'), !who || team.can(who.perms, 'links', 'e')) || require('./workshop-page').post(s, p, b, String(who?.by || 'owner'));
  if (who) { const t = await teamPost(s, u, b, form, who); if (t) return t; }
  // Phase E: the owner turns one screen's read API flag on or off (DESIGN section 21). Audit-logged in screens.set.
  if (p === '/admin/attribution/read-api') {
    if (who?.role !== 'owner') fail(403, 'Only the owner can switch a screen to the read API.');
    const key = String(b.screen || '');
    await require('../engine/attribution/screens').set(pool, key, b.value === 'on' ? 'on' : 'off', who.by || who.staffId || 'owner');
    return { location: `/admin/attribution/parity#read-${encodeURIComponent(key)}` };
  }
  const pl = /^\/admin\/creators\/(\d{1,18})\/plan\/(?:(add|send)|(\d{1,18})\/(save|remove))$/.exec(p);
  if (pl) {
    if (pl[2] === 'send') await plans.send(s, pl[1]);
    else if (pl[4] === 'remove') await plans.remove(pool, pl[1], pl[3]);
    else await plans.save(pool, pl[1], pl[3], b);
    return { location: `/admin/creators/${pl[1]}?tab=plan` };
  }
  const kt = /^\/admin\/creators\/(\d{1,18})\/kit\/(?:(suggest|share|save|pieces|add)|(\d{1,18})\/(save|remove))$/.exec(p);
  if (kt) {
    const by = who?.by || 'owner', id = kt[1];
    if (kt[2] === 'suggest') {
      const c = await hub.creatorById(s.store, id), a = (await s.store.applications()).find(x => String(x.id) === String(c.application_id));
      await kits.suggest(pool, id, a?.data, by);
    } else if (kt[2] === 'share') await kits.share(s, id, by);
    else if (kt[2] === 'save') await kits.save(pool, id, b, by);
    else if (kt[2] === 'pieces') await kits.pieces(pool, id, b, by);
    else if (kt[4] === 'remove') await kits.remove(pool, id, kt[3], by);
    else await kits.saveItem(pool, id, kt[3], b, by);
    return { location: `/admin/creators/${id}?tab=kit` };
  }
  const em = /^\/admin\/(?:drafts\/(\d{1,18})\/email|creators\/(\d{1,18})\/plan\/email)$/.exec(p);
  if (em) { await (em[1] ? plans.draftMailAgain(pool, em[1]) : plans.planMailAgain(pool, em[2])); return { location: em[1] ? `/admin/drafts/${em[1]}` : `/admin/creators/${em[2]}?tab=plan` }; }
  if (p === '/admin/drafts/approve') {
    // Only what was ticked, and never more than one page can show. The address is under /admin/drafts, so it needs Content edit like a single approval.
    const ids = Object.keys(b).filter(k => /^id_\d{1,18}$/.test(k) && b[k] === 'on').map(k => k.slice(3));
    if (!ids.length) fail(400, 'Pick at least one draft.');
    if (ids.length > P.PER) fail(400, `Approve up to ${P.PER} at once.`);
    return { location: '/admin/drafts', line: P.approvedLine(await plans.approveMany(s, ids, who?.by || 'owner')) };
  }
  const rv = /^\/admin\/drafts\/(\d{1,18})\/(approve|changes|decline)$/.exec(p);
  if (rv) { await plans.review(s, rv[1], { approve: 'approved', changes: 'changes', decline: 'declined' }[rv[2]], b.reason, who?.by || 'owner'); const n = await plans.following(pool, rv[1]); return { location: '/admin/drafts' + (n ? '/' + n : '') }; }
  const lr = require('./console-links-routes');
  const lp = await lr.post(s, u, b, who) || await lr.postCreator(s, u, b, who) || await require('./console-workshop-dates').post(s, u, b, who);
  if (lp) return lp;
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
  let m = /^\/admin\/kit\/(\d{1,18})\/media$/.exec(p);
  if (m) {
    const file = form?.files?.media; if (!file?.length) fail(400, 'Choose a photo or video to upload.');
    return kitJson(await hub.kitMedia(pool, m[1], await uploads.saveMedia(s.env, file)));
  }
  m = /^\/admin\/kit\/(\d{1,18})\/cover$/.exec(p);
  if (m) {
    const file = form?.files?.media; if (!file?.length || !uploads.imageType(file)) fail(400, 'A cover is a picture.');
    const { url } = await uploads.saveMedia(s.env, file);
    return { json: { ok: true, image: await hub.kitCover(pool, m[1], String(b.of || ''), url) ? url : '' } };
  }
  m = /^\/admin\/kit\/(\d{1,18})\/(save|delete|restore)$/.exec(p);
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


// ---- Settings, Team, My profile, Connections and Workflows (the redesigned Settings area)
const EVENT_ACTIONS = ['integration save', 'integration enable', 'integration disable', 'integration ok', 'integration error', 'integration disconnect', 'connector save', 'connector enable', 'connector disable', 'connector disconnect'];
async function connectionsData(s) {
  const store = s.store || s, [integrations, conn, log] = await Promise.all([platform.integrations.list(s), connectors.list(store),
    rows(s.pool, 'SELECT action,target,ts FROM admin_audit WHERE action=ANY($1) ORDER BY ts DESC,id DESC LIMIT 300', [EVENT_ACTIONS])]);
  const events = {};
  for (const r of log) (events[r.target] ||= []).push(r);
  const env = s.env || {};
  return { integrations, ...conn, events, publicUrl: env.PUBLIC_URL || '', stripe: { webhook: !!env.STRIPE_WEBHOOK_SECRET, key: !!env.STRIPE_SECRET_KEY },
    googleEnv: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET), googleRedirect: googleAuth.redirectUri(s) };
}
async function settingsGet(s, u, csrf, said, who, page, count) {
  const p = u.pathname, q = u.searchParams, nav = who || { staffId: null, role: 'owner' };
  const at = (title, body) => page(s, csrf, count, { title, active: 'settings', crumbs: title === 'Settings' ? [[title]] : [['Settings', '/admin/settings'], [title]], body });
  if (p === '/admin/settings') return at('Settings', T.settingsPage(await settings.load(s), { csrf, flash: said, google: !!(await googleAuth.credentials(s)) }));
  if (p === '/admin/team') return at('Team', T.teamPage({ staff: await team.list(s), domain: await team.domain(s.pool) }, { csrf, flash: said, who: nav, google: !!(await googleAuth.credentials(s)) }));
  if (p === '/admin/profile') return at('My profile', T.profilePage(nav.staffId ? await team.me(s, nav.staffId) : null, { csrf, flash: said }));
  if (p === '/admin/team/preview') {
    const { ASSET } = require('../../apps/admin-portal/backend/console-shell');
    return { html: T.joinInvite({ program: await team.programName(s.pool), email: 'new.person@' + ((await team.domain(s.pool)) || 'yourcompany.com'), role: 'member', domain: await team.domain(s.pool), google: true, token: '', preview: true }, { css: ASSET.css, js: ASSET.admin }) };
  }
  if (p === '/admin/connectors/integrations' && !q.has('app') && !q.has('webhook')) return at('Connections', require('../../apps/admin-portal/backend/apps-views').connections(await connectionsData(s), csrf, said));
  const w = /^\/admin\/workflows(?:\/(\d{1,18}|rule-(?:sale|hold)))?$/.exec(p), wid = w && (w[1] || q.get('id'));
  if (w && !wid) return at('Workflows', await CW.listPage(s, csrf));
  if (w) {
    const rule = /^rule-(sale|hold)$/.exec(wid)?.[1], row = rule ? null : await first(s.pool, 'SELECT id::text,name FROM workflows WHERE id::text=$1', [wid]);
    if (!rule && !row) fail(404);
    return page(s, csrf, count, { title: row?.name || 'Money rule', active: 'settings', crumbs: [['Settings', '/admin/settings'], ['Workflows', '/admin/workflows'], [row?.name || 'Money rule']],
      body: rule ? await CW.rulePage(s, rule) : CW.canvasPage(row, csrf) });
  }
  return null;
}

const rowOf = async (s, who, id) => { const r = (await team.list(s)).find(x => x.id === String(id)); return { id: String(id), row: r ? T.teamRow(r, who.staffId) : '' }; };
const jsonField = (v, fallback) => { if (typeof v !== 'string') return v ?? fallback; try { return JSON.parse(v); } catch { return fallback; } };
async function teamPost(s, u, b, form, who) {
  const p = u.pathname;
  if (p === '/admin/settings/save') return { json: { ok: true, questions: (await settings.save(s, who, b)).questions } };
  if (p === '/admin/settings/commission') { await settings.commission(s, who, b); return { location: '/admin/settings#commission' }; }
  if (p === '/admin/team/domain') return { json: { ok: true, domain: await team.setDomain(s, who, b.domain) } };
  if (p === '/admin/team/invite') {
    const emails = jsonField(b.emails, String(b.emails || '').split(/[\s,;]+/));
    return { json: { ok: true, ...(await team.invite(s, who, { emails: Array.isArray(emails) ? emails : [], role: b.role })) } };
  }
  if (p === '/admin/team/profile') {
    if (!who.staffId) fail(400, 'You sign in with the owner password, so there is no profile to save.');
    const file = form?.files?.photo;
    let photo = null;
    if (file?.length) {
      const media = await uploads.saveMedia(s.env, file);
      if (media.kind !== 'image' || !/^\/media\/[a-f0-9]{40}\.(png|jpg|webp)$/.test(media.url)) fail(400, 'Use a PNG, JPEG or WebP photo.');
      photo = media.url;
    }
    await team.saveProfile(s, who.staffId, b, photo);
    return { location: '/admin/profile' };
  }
  const m = /^\/admin\/team\/(\d{1,18})\/(resend|copy-link|role|deactivate|reactivate)$/.exec(p);
  if (!m) return null;
  const [, id, action] = m;
  if (action === 'resend') { await team.reinvite(s, who, id); return { json: { ok: true } }; }
  if (action === 'copy-link') return { json: { ok: true, url: (await team.reinvite(s, who, id, { copy: true })).url } };
  if (action === 'role') { const r = await team.setAccess(s, who, id, { role: b.role, perms: jsonField(b.perms, null) }); return { json: { ok: true, role: r.role, ...(await rowOf(s, who, id)) } }; }
  await team.setActive(s, who, id, action === 'reactivate');
  return { json: { ok: true, ...(await rowOf(s, who, id)) } };
}

// A page from another module in the console frame (used by the emails and agreement pages).
const framed = (s, csrf, count, who, opts) => page0(s, csrf, count, { ...opts, who });
// The page shown once after Approve, Add creator or Reissue.
const issued = async (s, csrf, p, who = null, again = false) => (await page0(s, csrf, 0, { title: again ? 'New private links' : 'Creator approved', active: 'creators', crumbs: [['Creators', '/admin/creators'], [again ? 'New private links' : 'Approved']], body: A.issuedPage(p, again), who })).html;

// Connections after a token, Test or Fetch now: the console page with the token or the result on it.
const connected = async (s, csrf, who, shown, note) => (await page0(s, csrf, 0, { title: 'Connections', active: 'settings', crumbs: [['Settings', '/admin/settings'], ['Connections']],
  body: require('../../apps/admin-portal/backend/apps-views').connections(await connectionsData(s), csrf, note || '', shown), who })).html;
module.exports = { get, post, issued, framed, connected, shellData };
