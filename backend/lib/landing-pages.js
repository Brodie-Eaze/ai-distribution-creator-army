// Workshops > Landing pages: every page a creator link can open, the Zoom session each one signs people up for, and which is the default.
// The built-in page ("Are you our next AI millionaire?") is id ''. An uploaded page is a one-step html funnel (lib/html-pages.js).
// A page reads its session on every view, so a new date shows on every creator's copy of it at once.
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const cv = require('./custom-values');
const pages = require('./html-pages'), words = require('./page-words'), funnels = require('./funnels'), workshops = require('./workshops');

const BASE = '/admin/workshops/page', BUILT_IN = 'Are you our next AI millionaire?';
const ID = v => /^\d{1,18}$/.test(String(v ?? '')) ? String(v) : fail(404);
// Used where the owner set no limit of their own.
const LIMITS = { pages_html_max_bytes: 5 << 20, pages_zip_max_bytes: 30 << 20, pages_zip_max_files: 500, pages_zip_max_unzipped_bytes: 120 << 20 };
const UPLOAD_MAX = LIMITS.pages_zip_max_bytes + 20000;

// ---------- Which session ----------
// The picked session while it takes sign-ups, else the next open one, else null.
async function sessionFor(system, wanted, now) {
  const open = await workshops.open(system, now), pick = open.find(w => String(w.id) === String(wanted)) || open[0];
  return pick ? first(system.pool, 'SELECT * FROM workshops WHERE id=$1', [pick.id]) : null;
}
const builtInPick = async db => (await first(db, "SELECT value FROM platform_settings WHERE key='workshop_page_session'"))?.value || '';
const builtIn = async system => sessionFor(system, await builtInPick(system.pool));
// For links made for a workshop type: the session picked for the built-in page, and the next one that has no type (as pulled in from Zoom).
async function picked(system) { const id = await builtInPick(system.pool), w = id && await sessionFor(system, id); return w && String(w.id) === id ? w : null; }
const untyped = async system => first(system.pool, 'SELECT * FROM workshops WHERE workshop_type_id IS NULL AND id=ANY($1::bigint[]) ORDER BY starts_at,id LIMIT 1', [(await workshops.open(system)).map(w => w.id)]);
// A page tied to a workshop type keeps that type's own dates unless a session was picked for it.
const forFunnel = async (system, f, now) => f.workshop_type_id && !f.workshop_id ? null : sessionFor(system, f.workshop_id, now);

// ---------- The sign-up form an uploaded page gets when it brings none ----------
const CONSENT = 'I agree to AI Distribution contacting me about the workshop by email and text.';
const SIGN_UP = id => `<style>.ca-su{background:#111113;color:#fff;padding:56px 20px;font:400 16px/1.5 system-ui,sans-serif}.ca-su>div{max-width:520px;margin:0 auto}.ca-su h2{margin:0 0 6px;font-size:28px;line-height:1.2;font-weight:500;color:#fff}.ca-su p{margin:0 0 4px;color:#c9c9cf}
.ca-su form{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:22px}.ca-su label{display:block;font-size:14px;color:#c9c9cf}.ca-su .w{grid-column:1/-1}.ca-su input:not([type=checkbox]){display:block;box-sizing:border-box;width:100%;height:46px;margin-top:6px;padding:0 14px;border:1px solid #3a3a40;border-radius:10px;background:#1b1b1f;color:#fff;font:inherit}
.ca-su .c{display:flex;gap:10px;align-items:flex-start}.ca-su .c input{width:18px;height:18px;margin:1px 0 0;flex:none}.ca-su button{width:100%;height:48px;border:0;border-radius:24px;background:#fff;color:#111;font:500 16px system-ui,sans-serif;cursor:pointer}.ca-su :focus-visible{outline:2px solid #fff;outline-offset:2px}</style>
<section class="ca-su"${id ? ` id="${id}"` : ''}><div><h2>Save your spot</h2><p>{{custom_values.next_session_date_long | "We email you when the next session is set."}}</p><p>{{custom_values.next_session_times | ""}}</p>
<form data-register><label>First name<input name="first_name" autocomplete="given-name" maxlength="80" required></label><label>Last name<input name="last_name" autocomplete="family-name" maxlength="80" required></label><label class="w">Email<input name="email" type="email" autocomplete="email" maxlength="200" required></label><label class="w">Mobile<input name="phone" type="tel" autocomplete="tel" maxlength="40" required></label>
<label class="w c"><input name="consent" type="checkbox" required><span>${CONSENT}</span></label><button class="w" type="submit">Save my spot</button></form></div></section>`;
function withSignUp(html) {
  if (pages.hasRegisterForm(html, 'marked')) return html;
  const masked = pages.mask(html), end = masked.toLowerCase().lastIndexOf('</body');
  const block = SIGN_UP(pages.tags(masked).some(t => t.attr('id')?.value === 'register') ? '' : 'register');
  return end < 0 ? html + block : html.slice(0, end) + block + html.slice(end);
}

// ---------- The screen ----------
async function load(system) {
  const db = system.pool, sessions = await workshops.open(system), master = await funnels.master(db), picked = await builtInPick(db);
  const shown = id => sessions.find(w => String(w.id) === String(id)) || sessions[0] || null, pick = id => sessions.some(w => String(w.id) === String(id)) ? String(id) : '';
  const list = (await rows(db, `SELECT f.id,f.name,f.slug,f.status,f.workshop_id,f.workshop_type_id,s.format,
      (SELECT (pv.content->>'html_version_id')::bigint FROM funnel_variants v JOIN funnel_versions pv ON pv.id=v.published_version_id
        WHERE v.step_id=s.id AND v.archived_at IS NULL AND v.paused_at IS NULL ORDER BY v.weight DESC,v.id LIMIT 1) AS version
    FROM funnels f JOIN LATERAL (SELECT id,format FROM funnel_steps WHERE funnel_id=f.id AND deleted_at IS NULL ORDER BY position LIMIT 1) s ON true
    WHERE f.status='published' ORDER BY f.name,f.id`)).map(f => ({ id: String(f.id), name: f.name, url: `/${f.format === 'html' ? 'p' : 'f'}/${f.slug}`, html: f.format === 'html',
    thumb: f.version ? '/p/_preview?t=' + pages.previewToken(system.env, f.version) : '', isDefault: String(master?.id) === String(f.id), typed: !!f.workshop_type_id, pick: pick(f.workshop_id), session: f.workshop_type_id && !f.workshop_id ? null : shown(f.workshop_id) }));
  const own = { id: '', name: BUILT_IN, url: master ? '' : '/w', thumb: BASE + '/preview', isDefault: !master, pick: pick(picked), session: shown(picked) };
  return { pages: [own, ...list].sort((a, b) => b.isDefault - a.isDefault), sessions };
}
// The built-in page as a picture, for the screen's thumbnail while another page is the default.
async function builtInPreview(system) {
  const w = await builtIn(system);
  return require('./views').workshop(null, system.env, w?.id || null, { ...await require('./workshop-page').forPage(system.pool), session: w && { ...require('./workshop-dates').values(w), title: w.title } });
}
// The page the next workshop fills up from, as a picture: the default page unless only another page signs people up for that session.
// Records nothing. shortcut: a page built from blocks has no preview of its own, so the built-in page stands in; give those a preview if they come back.
async function snapshot(system) {
  const list = (await load(system)).pages.filter(p => p.thumb), next = (await workshops.open(system))[0];
  const page = list[0].isDefault && !list[0].pick ? list[0] : list.find(p => next && p.pick === String(next.id)) || list[0];
  return page.id ? (await require('./html-serve').preview(system, new URL(page.thumb, 'http://x').searchParams.get('t'))).html : builtInPreview(system);
}
// The picture is only for looking at: no scripts, forms, popups, players or frames, and images only from the page's own files, so a
// tracking image or a creator link used as an image never loads. The sandbox here holds even when the address is opened on its own.
const snapshotHeaders = host => { const own = /^[\w.-]+(?::\d+)?$/.test(host || '') ? ` ${host}/p/_a/ ${host}/img/` : '';
  return { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': `default-src 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:${own}; form-action 'none'; base-uri 'none'; frame-ancestors 'self'; sandbox` }; };
// What fills an uploaded page: its session's day, date and time, and the owner's own custom values it uses.
const usedKeys = html => [...new Set(cv.parse(html).filter(t => t.ns === 'custom_values' && !t.type && !cv.COMPUTED.includes(t.key)).map(t => t.key))];
const pageRow = async (db, id) => await first(db, `SELECT f.*,s.form_mode,s.id AS step_id,v.id AS variant_id,h.id AS version,v.html_version_id AS newest,h.html FROM funnels f JOIN funnel_steps s ON s.funnel_id=f.id AND s.format='html' AND s.deleted_at IS NULL
  JOIN funnel_variants v ON v.step_id=s.id AND v.archived_at IS NULL JOIN funnel_versions pv ON pv.id=v.published_version_id JOIN html_versions h ON h.id=(pv.content->>'html_version_id')::bigint
  WHERE f.id=$1 AND f.status='published' ORDER BY s.position,v.weight DESC,v.id LIMIT 1`, [ID(id)]) || fail(404);
// What a page asks for that did not come with it: files, whole folders a script reads from, and links to pages of its old site.
function gaps(html, files) {
  const have = new Set(files), tops = new Set(files.map(f => f.split('/')[0])), out = new Set();
  for (const x of pages.references(html)) {
    const root = /^\/(?![/\\])/.test(x.url), rel = pages.resolveRel(root ? x.url.slice(1) : x.url);
    if (rel && rel.path !== 'index.html' && !have.has(rel.path) && !(root && /^(privacy|terms)$/.test(rel.path))) out.add((root ? '/' : '') + rel.path);
  }
  for (const m of html.matchAll(/["'`(=]\/(img|images|assets|media|static|css|js|fonts)\//g)) if (!tops.has(m[1])) out.add(`/${m[1]}/`);
  return [...out].filter(p => p.endsWith('/') || !out.has(`/${p.split('/')[1]}/`));
}
const gapsOf = async (db, version) => gaps((await first(db, 'SELECT html FROM html_versions WHERE id=$1', [version])).html, (await rows(db, 'SELECT path FROM html_version_files WHERE version_id=$1', [version])).map(f => f.path));
const htmlOf = async (db, version) => (await first(db, 'SELECT html FROM html_versions WHERE id=$1', [version])).html;
async function values(system, id) {
  const f = await pageRow(system.pool, id), keys = usedKeys(f.html), sessions = await workshops.open(system);
  const waits = f.newest && String(f.newest) !== String(f.version) ? String(f.newest) : '';
  return { id: String(f.id), name: f.name, isDefault: String((await funnels.master(system.pool))?.id) === String(f.id), gaps: await gapsOf(system.pool, f.version),
    waiting: waits && { version: waits, gaps: await gapsOf(system.pool, waits) }, session: await forFunnel(system, f), sessions, typed: !!f.workshop_type_id, pick: sessions.some(w => String(w.id) === String(f.workshop_id)) ? String(f.workshop_id) : '',
    url: '/p/' + f.slug, thumb: '/p/_preview?t=' + pages.previewToken(system.env, waits || f.version), shown: waits || String(f.version), words: words.words(await htmlOf(system.pool, waits || f.version)),
    list: await rows(system.pool, `SELECT id,name,key,value,${cv.REV} FROM custom_values WHERE scope='global' AND key=ANY($1) ORDER BY name`, [keys]) };
}
// The pages a new creator link can be pinned to: every live one but the default, which plain links already open.
const linkable = async db => (await funnels.linkTargets(db)).filter((m => f => String(f.id) !== String(m?.id))(await funnels.master(db)));
// The pages a creator's one link can open, for the team to choose from. 'default' is the page every plain link opens.
const creatorPages = async db => [{ id: 'default', name: (await funnels.master(db))?.name || BUILT_IN }, ...(await linkable(db)).map(f => ({ id: String(f.id), name: f.name }))];
// The same list with a picture of each page. The built-in one is drawn under Creators, so someone without Workshops still sees it.
const pickPages = async system => {
  const art = new Map((await load(system)).pages.map(p => [p.isDefault ? 'default' : p.id, p.id ? p.thumb : '/admin/creators/page']));
  return (await creatorPages(system.pool)).map(p => ({ ...p, thumb: art.get(p.id) || '' }));
};
// The team's choice, checked. With one live page there is nothing to choose.
async function choose(db, id) {
  const list = await creatorPages(db);
  return list.find(p => p.id === String(id || '')) || (!id && list.length === 1 ? list[0] : fail(400, id ? 'That page is not live. Pick another one.' : 'Pick the page their link opens.'));
}
async function pageOf(db, creatorId) {
  const list = await creatorPages(db), on = (await first(db, 'SELECT funnel_id FROM creator_links WHERE creator_id=$1 AND is_default', [creatorId]))?.funnel_id;
  return list.find(p => p.id === String(on)) || list[0];
}
// The page sits on the main link, and every other address of that creator follows it (funnels.destination). The link itself never changes.
async function setPage(db, creatorId, page, actor) {
  const links = require('./links'), l = await first(db, 'SELECT * FROM creator_links WHERE creator_id=$1 AND is_default FOR UPDATE', [ID(creatorId)]) || fail(404);
  if (l.destination_url) fail(409, 'This link opens its own web address. Clear that on the link first.');
  const to = page.id === 'default' ? null : page.id;
  if (String(l.funnel_id ?? '') === String(to ?? '')) return;
  if (to) await first(db, "SELECT id FROM funnels WHERE id=$1 AND status='published' FOR SHARE", [to]) || fail(409, 'This page is not live.');
  await db.query('UPDATE creator_links SET funnel_id=$2,updated_at=now() WHERE id=$1', [l.id, to]);
  await links.logChange(db, { entity: 'creator_link', id: l.id, ref: l.campaign, actor, before: { ...links.linkSnapshot(l), funnel_id: l.funnel_id && String(l.funnel_id) }, after: { ...links.linkSnapshot(l), funnel_id: to } });
}
// Every live link and what it opens now, so the team can choose which ones open a page. A link with its own web address keeps it, so it cannot be chosen here.
async function linkChoices(system, pageId = '') {
  const links = require('./links'), [list, people] = await Promise.all([rows(system.pool, `SELECT l.id,l.creator_id,l.label,l.campaign,l.is_default,l.status,l.destination_url,l.funnel_id,f.name AS opens FROM creator_links l
    LEFT JOIN creator_links d ON d.creator_id=l.creator_id AND d.is_default
    LEFT JOIN funnels f ON f.id=COALESCE(l.funnel_id,d.funnel_id) AND f.status='published' WHERE l.status<>'archived' ORDER BY l.is_default DESC,l.id`), system.store.creators()]);
  const by = new Map(people.map(c => [String(c.id), c]));
  return list.flatMap(l => {
    const c = by.get(String(l.creator_id)), on = !!pageId && !l.destination_url && String(l.funnel_id) === String(pageId);
    if (!c || (!on && c.status !== 'active')) return [];
    return [{ id: String(l.id), creator: c.display_name, name: l.is_default ? 'Main link' : l.label, path: links.linkPath(c.slug || c.code, l), on, fixed: !!l.destination_url,
      now: l.destination_url ? 'Opens its own web address' : on || !l.opens ? '' : `Opens ${l.opens}`, paused: l.status === 'paused' }];
  }).sort((a, b) => b.on - a.on || a.creator.localeCompare(b.creator));
}

// ---------- Actions ----------
// Only the ticks that changed: links the screen did not show, or that somebody else moved meanwhile, are left alone.
function linkChange(b, may) {
  if (b.opens !== 'some' || typeof b.links_on !== 'string') return null;
  const was = new Set(b.links_on.split(',').filter(i => /^\d{1,18}$/.test(i))), now = new Set(Object.keys(b).filter(k => /^l_\d{1,18}$/.test(k)).map(k => k.slice(2)));
  const add = [...now].filter(i => !was.has(i)), drop = [...was].filter(i => !now.has(i));
  if (!add.length && !drop.length) return null;
  return may ? { add, drop } : fail(403, 'Your role does not allow changing links.');
}
// The address, the creator and every past click stay with the link: only the page behind it moves. A link taken off opens the default page.
async function setLinks(system, pageId, change, actor) {
  if (!change) return;
  const links = require('./links'), { add, drop } = change;
  await transaction(system.pool, async db => {
    await first(db, "SELECT id FROM funnels WHERE id=$1 AND status='published' FOR SHARE", [pageId]) || fail(409, 'This page is not live.');
    const list = await rows(db, "SELECT * FROM creator_links WHERE id=ANY($1::bigint[]) AND status<>'archived' ORDER BY id FOR UPDATE", [[...add, ...drop]]);
    if (add.some(i => !list.some(l => String(l.id) === i))) fail(409, 'One of those links is gone. Reload to see the links as they are now.');
    for (const l of list) {
      const on = add.includes(String(l.id)), here = String(l.funnel_id) === String(pageId);
      if (on && l.destination_url) fail(409, 'One of those links opens its own web address. Clear that on the link first.');
      if (on === here) continue;
      await db.query('UPDATE creator_links SET funnel_id=$2,updated_at=now() WHERE id=$1', [l.id, on ? pageId : null]);
      await links.logChange(db, { entity: 'creator_link', id: l.id, ref: l.campaign, actor, before: { ...links.linkSnapshot(l), funnel_id: l.funnel_id && String(l.funnel_id) }, after: { ...links.linkSnapshot(l), funnel_id: on ? String(pageId) : null } });
    }
  });
}
async function freeSlug(db, name) {
  const stem = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'page';
  for (let n = 1; ; n++) { const slug = n > 1 ? `${stem}-${n}` : stem; if (!await first(db, 'SELECT 1 AS x FROM funnels WHERE slug=$1', [slug])) return slug; }
}
// A new page, or a new version of one when id is given. Nothing is kept if the file is refused.
async function upload(system, b, file, actor) {
  if (!Buffer.isBuffer(file) || !file.length) fail(400, 'Choose an HTML file or a ZIP.');
  return transaction(system.pool, async db => {
    let step, variantId;
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('landing_pages',0))");
    if (b.id) {
      step = await first(db, `SELECT s.id FROM funnel_steps s JOIN funnels f ON f.id=s.funnel_id WHERE f.id=$1 AND f.status='published' AND s.format='html' AND s.deleted_at IS NULL ORDER BY s.position LIMIT 1`, [ID(b.id)]) || fail(404);
      variantId = (await first(db, 'SELECT id FROM funnel_variants WHERE step_id=$1 AND archived_at IS NULL AND paused_at IS NULL ORDER BY weight DESC,id LIMIT 1', [step.id]) || fail(404)).id;
    } else {
      const name = String(b.name || '').trim(), made = await pages.createPage(db, { name, slug: await freeSlug(db, name) }, actor);
      step = made.step; variantId = made.variant.id;
      await db.query('UPDATE funnels SET creators_can_link=true WHERE id=$1', [made.funnel.id]);
    }
    // A value the page asks for and nobody has made yet is made blank, so it can be filled in on the page's Values screen.
    const zip = pages.isZip(file) && pages.readZip(file, { maxBytes: LIMITS.pages_zip_max_bytes, maxFiles: LIMITS.pages_zip_max_files, maxUnzipped: LIMITS.pages_zip_max_unzipped_bytes }), text = (zip ? zip.html : file).toString('utf8');
    let made = 0;
    for (const key of usedKeys(text)) {
      if (key.startsWith('next_session')) fail(400, `{{custom_values.${key}}} is not a session value. Check the spelling.`);
      if (await first(db, "SELECT 1 AS x FROM custom_values WHERE scope='global' AND key=$1", [key])) continue;
      await cv.saveIn(db, { name: key.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()), value: '' }, { actor, viaWorkflow: true }); made++;
    }
    const v = await pages.saveVersion(db, { stepId: step.id, variantId, ...(pages.isZip(file) ? { zip: file, source: 'zip' } : { html: file, source: 'file' }), consentText: CONSENT, actor, env: system.env, limits: LIMITS, prepare: withSignUp });
    // A replacement with something missing waits: creator links keep the page they have until the owner looks and decides.
    const lost = await gapsOf(db, v.version_id), waits = !!b.id && lost.length > 0;
    if (!waits) await pages.publish(db, step.id, variantId, v.version_id, actor);
    const funnelId = (await first(db, 'SELECT funnel_id FROM funnel_steps WHERE id=$1', [step.id])).funnel_id;
    const fill = made ? ` Fill in ${made === 1 ? 'the new value' : `the ${made} new values`} below.` : '';
    // A date typed into the page is never swapped by itself: the owner is told where to do it.
    const typed = words.words(await htmlOf(db, v.version_id)).some(w => w.dated) ? ' It has a day, date or time typed in. Check them below.' : '';
    return { id: String(funnelId), lost: lost.length > 0, line: waits ? 'Not live yet. Something is missing, so every link still opens the page you had.' : `${b.id ? 'New version is live.' : 'Page added.'}${lost.length ? ' Something is missing.' : ''}${fill}${typed}` };
  });
}
// She Distributes comes with the app, pictures and all. Added once: a page the owner replaced, renamed or removed is left alone.
async function seed(system) {
  return transaction(system.pool, async db => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('landing_pages_seed',0))");
    if (await first(db, "SELECT 1 AS x FROM funnels WHERE slug='she-distributes'")) return false;
    const zip = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../content/landing-pages/she-distributes.zip'));
    await upload({ ...system, pool: db }, { name: 'She Distributes' }, zip, 'system');
    return true;
  });
}
async function setSession(system, b, actor) {
  const id = b.workshop_id ? ID(b.workshop_id) : null;
  if (id && !(await workshops.open(system)).some(w => String(w.id) === id)) fail(409, 'That session is not taking sign-ups. Pick another one.');
  await transaction(system.pool, async db => {
    if (b.id) (await first(db, "UPDATE funnels SET workshop_id=$2,updated_at=now() WHERE id=$1 AND status='published' RETURNING id", [ID(b.id), id])) || fail(404);
    else if (id) await db.query("INSERT INTO platform_settings(key,value) VALUES('workshop_page_session',$1) ON CONFLICT(key) DO UPDATE SET value=$1,updated_at=now()", [id]);
    else await db.query("DELETE FROM platform_settings WHERE key='workshop_page_session'");
    await db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', ['landing page session', b.id || 'built in', `${id ? 'session ' + id : 'next session'} by ${actor}`]);
  });
}
// The owner looked at what is missing and wants the waiting version live anyway.
async function useWaiting(system, b, actor) {
  await transaction(system.pool, async db => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('landing_pages',0))");
    const f = await pageRow(db, b.id);
    if (String(f.newest) === String(f.version) || String(f.newest) !== String(b.version)) fail(409, 'That version is no longer waiting. Reload to see the page as it is now.');
    await pages.publish(db, f.step_id, f.variant_id, f.newest, actor);
    await db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', ['landing page used with files missing', String(f.id), `version ${f.newest} by ${actor}`]);
  });
}
// Who opens it: "all" makes it the page behind every partner link, "some" hands that back to the built-in page. Returns a line only when it could not.
async function setOpens(system, id, opens, actor, anyway) {
  const db = system.pool, on = String((await funnels.master(db))?.id) === id;
  if (opens === 'some' && on) await funnels.setDefault(db, null, actor);
  if (opens !== 'all' || on) return '';
  if (!anyway && (await gapsOf(db, (await pageRow(db, id)).version)).length) return 'Not the default yet. Something is missing from this page.';
  await funnels.setDefault(db, id, actor); return '';
}
// New words make a new version, with the same files, form and consent text. The version the owner was looking at has to be the one still there.
// A version waiting for missing files stays waiting; otherwise the new one is live on every link at once.
async function saveWords(db, system, b, actor) {
  const edits = new Map(Object.entries(b).filter(([k, v]) => /^t_\d{1,6}$/.test(k) && typeof v === 'string').map(([k, v]) => [+k.slice(2), v]));
  if (!edits.size) return;
  const f = await pageRow(db, b.id), waits = f.newest && String(f.newest) !== String(f.version), on = waits ? f.newest : f.version;
  const was = await first(db, 'SELECT html,consent_text FROM html_versions WHERE id=$1', [on]), html = words.rewrite(was.html, edits);
  if (String(b.shown) !== String(on)) fail(409, 'This page changed while you had it open. Reload to see it as it is now.');
  if (html === was.html) return;
  if (was.consent_text && pages.visibleText(was.html).includes(was.consent_text) && !pages.visibleText(html).includes(was.consent_text)) fail(400, 'The consent wording beside the tick box has to stay as it is. It is the record of what people agreed to.');
  const v = await pages.saveVersion(db, { stepId: f.step_id, variantId: f.variant_id, html, source: 'paste', consentText: was.consent_text, copyFrom: on, actor, env: system.env, limits: LIMITS });
  if (!waits) await pages.publish(db, f.step_id, f.variant_id, v.version_id, actor);
}
async function saveValues(system, b, actor) {
  const { list, name, pick } = await values(system, b.id);
  await transaction(system.pool, async db => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('landing_pages',0))");
    await saveWords(db, system, b, actor);
    if (typeof b.name === 'string' && b.name.trim() !== name) {
      if (!b.name.trim() || b.name.trim().length > 120) fail(400, 'Give the page a name.');
      await db.query('UPDATE funnels SET name=$2,updated_at=now() WHERE id=$1', [ID(b.id), b.name.trim()]);
    }
    for (const v of list) if (typeof b['v_' + v.id] === 'string' && b['v_' + v.id].trim() !== v.value) {
      if (b['r_' + v.id] !== v.rev) fail(409, `Someone else changed ${v.name} while you had this open. Reload to see it.`);
      await cv.checkRefs(db, b['v_' + v.id]);
      await cv.saveIn(db, { id: v.id, name: v.name, value: b['v_' + v.id] }, { actor, viaWorkflow: true });
    }
  });
  cv.invalidate(system.pool, 'global');
  if (typeof b.workshop_id === 'string' && b.workshop_id !== pick) await setSession(system, b, actor);
}
async function post(system, action, b, file, actor, mayLinks = true) {
  const { pool } = system, done = line => ({ location: BASE, line }), change = linkChange(b, mayLinks);
  switch (action) {
    case 'upload': { const r = await upload(system, b, file, actor); cv.invalidate(pool, 'global'); if (b.id) return { location: `${BASE}/${r.id}`, line: r.line };
      if (b.workshop_id) await setSession(system, { id: r.id, workshop_id: b.workshop_id }, actor);
      const held = await setOpens(system, r.id, b.opens, actor); await setLinks(system, r.id, change, actor);
      return { location: `${BASE}/${r.id}`, line: held ? `Page added. ${held}` : b.opens === 'all' ? r.line.replace('Page added.', 'Page added. Every partner link opens it now.') : r.line }; }
    case 'use': await useWaiting(system, b, actor); return { location: `${BASE}/${ID(b.id)}`, line: 'New version is live on every link.' };
    case 'values': { await saveValues(system, b, actor); const held = await setOpens(system, ID(b.id), b.opens, actor); await setLinks(system, ID(b.id), change, actor); return { location: `${BASE}/${ID(b.id)}`, line: held ? `Saved. ${held}` : 'Saved. Every creator\'s page shows it now.' }; }
    case 'session': await setSession(system, b, actor); return done('Session changed. Every creator\'s page shows it now.');
    case 'default':
      if (b.id && (await first(pool, "SELECT format FROM funnel_steps WHERE funnel_id=$1 AND deleted_at IS NULL ORDER BY position LIMIT 1", [ID(b.id)]))?.format === 'html') {
        const held = await setOpens(system, ID(b.id), 'all', actor, b.anyway === 'on');
        if (held) return { location: `${BASE}/${b.id}`, line: held };
        return done('This is the default page now. Every creator link opens it.');
      }
      await funnels.setDefault(pool, b.id ? ID(b.id) : null, actor); return done('This is the default page now. Every creator link opens it.');
    case 'remove':
      if (String((await funnels.master(pool))?.id) === ID(b.id)) fail(409, 'This is the default page. Make another page the default first.');
      await funnels.setStatus(pool, b.id, 'archived'); return done('Page removed. Links made for it open the default page now.');
  }
  return null;
}
module.exports = { BASE, BUILT_IN, LIMITS, UPLOAD_MAX, CONSENT, sessionFor, builtIn, picked, untyped, forFunnel, withSignUp, linkable, creatorPages, pickPages, choose, pageOf, setPage, linkChoices, builtInPreview, snapshot, snapshotHeaders, values, load, seed, post };
