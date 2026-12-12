// HTML landing pages, public side (research/html-pages-spec.md sections 5, 6, 7, 10.2). No routes are wired here.
//
// Route handlers for server.js. Each returns plain data; the route writes it. /p/* handlers read only ca_cid and ca_ref.
//   (any host, first)        hostRoute(pageSettings, env, host, pathname, search) -> { status: 301, location } | { status: 404 } | null
//   GET  /f/:funnel/:step     redirectFromF(pool, funnel, step, search) -> location or null; call before funnels.page (spec 7.1 step 1)
//   GET  /p/:funnel[/:step]   page(system, { slug, step, query, cookies, ip, ua, referrer, url, record: method !== 'HEAD', error: query ca_error })
//                             -> { status: 404 } | { status: 200, html, headers, setCookie, cookieId }. Set ca_cid (90 days, existing cookie())
//                                only when setCookie is true. Send `headers` as given: they hold the sandbox CSP.
//   GET  /p/_a/:key/*         asset(pool, key, rest) -> { status, body, headers }
//   GET  /p/_preview?t=       preview(system, t, { query }) -> { status, html, headers }
//   POST /p/_register         register(system, { body (urlencoded object, body cap REGISTER_MAX), ip, registerFn, limited })
//                             -> { status: 303, location } | { status: 200, thanks: true } (honeypot, or no next step: send views.thanks())
//                                | { status: 200, preview: true } (send "Preview only. Nothing was submitted.")
//   POST /p/_e                event(system, rawBody (cap EVENT_MAX), ip, { limited }) -> { status: 204 }
//   GET  /f/_join?t=          joinHop(env, t) -> { cookie, location } | null. Set ca_join = cookie (HttpOnly, Lax, Path /f, funnels.JOIN_MS) and 303.
// Money is never read or written here. Credit comes only from store.register's click check with the signed token's cid and ref.
const { transaction } = require('./db');
const { rows, first, fail, Store } = require('./store');
const { token: newToken, signSession, readSession } = require('./security');
const { escape } = require('./views');
const { cleanRegistration, validRegistration, rateLimiter } = require('./input');
const customValues = require('./custom-values');
const tracking = require('./tracking');
const funnels = require('./funnels');
const pages = require('./html-pages');

const CID = /^[\w-]{43}$/, KEY = /^[\w-]{43}$/, ID = v => /^\d{1,18}$/.test(String(v ?? '')) ? String(v) : null;
const EVENTS_PER_VIEW = 50, EVENT_MAX = 2000, REGISTER_MAX = 20000, URL_VALUE_MAX = 500, SESSION_MS = 12 * 3600000;
const REGISTER_URL = '/p/_register', EVENT_URL = '/p/_e';
const ERRORS = {
  details: 'Please check your details and try again.', name: 'Please enter your first and last name.',
  consent: 'Please tick the consent box to continue.', full: 'That session is full. Pick another one.',
  closed: 'That session is not open. Pick another one.', wait: 'Too many tries. Please wait a few minutes and try again.'
};
// Same budget as /api/register for the form; beacons get the machine endpoint budget. Callers may pass their own.
const formLimited = rateLimiter(), eventLimited = rateLimiter({ max: 120, window: 60000 });

// ---------- Headers (spec 6.1, 6.2) ----------
function HEADERS(settings = {}, { preview = false } = {}) {
  const same = settings.pages_host && settings.pages_same_origin === 'yes' ? ' allow-same-origin' : '';
  return { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': `sandbox allow-scripts allow-forms allow-popups${same}`,
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Cache-Control': 'no-store',
    ...(preview ? { 'X-Robots-Tag': 'noindex' } : {}) };
}
const ASSET_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cache-Control': 'public, max-age=31536000, immutable' };

// Separate pages host: the app host 301s /p/*, the pages host answers nothing else.
function hostRoute(settings, env, host, pathname, search = '') {
  if (!settings.pages_host) return null;
  const pagesHost = new URL(settings.pages_host).host, isPages = /^\/p(\/|$)/.test(pathname);
  if (String(host).toLowerCase() === pagesHost) return isPages ? null : { status: 404 };
  return isPages ? { status: 301, location: settings.pages_host.replace(/\/$/, '') + pathname + (search || '') } : null;
}

// ---------- Pure helpers ----------
// Merge (spec 5): one pass, values HTML escaped, output never rescanned. url.* and partner.name are filled here;
// everything else goes to customValues.render one tag at a time.
const ALL_TAGS = /\{\{\s*(custom_values|contact|registration|opportunity|partner|url)\.([a-z0-9_-]+(?:\.[a-z0-9_]+)?)\s*(?:\|\s*"([^"{}]{0,200})"\s*)?\}\}/g;
function merge(html, ctx, query, creator) {
  const q = query instanceof URLSearchParams ? query : new URLSearchParams(query || {});
  return html.replace(ALL_TAGS, (raw, ns, key, fb) => {
    if (ns === 'url') return key.includes('.') ? raw : escape((q.get(key) || '').slice(0, URL_VALUE_MAX) || fb || '');
    if (ns === 'partner' && key === 'name') return escape(creator?.name || fb || '');
    return customValues.render(raw, ctx, 'html').out;
  });
}
const encPath = p => p.split('/').map(encodeURIComponent).join('/');
// Relative src, href, srcset, poster and url(...) that name a file of the version become /p/_a/<key>/<path>.
function rewritePaths(html, files, base) {
  const have = files instanceof Set ? files : new Set(files);
  let out = '', at = 0;
  for (const r of pages.references(html)) {
    const rel = pages.resolveRel(r.url);
    if (!rel || !have.has(rel.path) || r.start < at) continue;
    out += html.slice(at, r.start) + base + encPath(rel.path) + rel.suffix;
    at = r.end;
  }
  return out + html.slice(at);
}
const ATTR_RE = /([^\s"'>/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;
const HONEYPOT = '<div aria-hidden="true" hidden><input type="text" name="ca_hp" tabindex="-1" autocomplete="off" value=""></div>';
// Register forms get the register action, method, enctype, the view token and the honeypot; nothing else in the form changes.
function hookForms(html, mode, token, error = null) {
  const m = pages.mask(html), list = pages.registerForms(m, mode);
  const msg = error && Object.hasOwn(ERRORS, error) ? `<p role="alert" data-ca-error>${escape(ERRORS[error])}</p>` : '';
  let out = html;
  for (const f of [...list].reverse()) {
    const raw = html.slice(f.open.start, f.open.end), inner = raw.slice(5, raw.endsWith('/>') ? -2 : -1);
    const kept = [...inner.matchAll(ATTR_RE)].map(a => a[0]).filter(a => !/^(action|method|enctype)\b/i.test(a.split('=')[0].trim()));
    const open = `<form${kept.map(a => ' ' + a).join('')} action="${REGISTER_URL}" method="post" enctype="application/x-www-form-urlencoded">`;
    out = out.slice(0, f.open.start) + open + `<input type="hidden" name="ca_v" value="${escape(token)}">` + HONEYPOT + msg + out.slice(f.open.end);
  }
  return out;
}
// The one inline script (spec 7.2). No external file, no PII: click targets are labels, link origin plus path, or a button name.
function snippet(ctx) {
  const cfg = JSON.stringify({ page: ctx.page, variant: ctx.variant, creator: ctx.creator || null, base: ctx.base, t: ctx.t || null, v: ctx.v || null,
    action: REGISTER_URL, beacon: EVENT_URL }).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16));
  return `<script${ctx.nonce ? ' nonce="' + escape(ctx.nonce) + '"' : ''}>(function(){var c=${cfg};
function enc(p){return String(p).replace(/^\\.?\\//,'').split('/').map(encodeURIComponent).join('/')}
window.caPage={page:c.page,variant:c.variant,creator:c.creator,asset:function(p){return c.base+enc(p)}};
function send(o){if(!c.t||!navigator.sendBeacon)return;o.t=c.t;try{navigator.sendBeacon(c.beacon,JSON.stringify(o))}catch(e){}}
var seen={};function depth(){var d=document.documentElement,b=document.body,full=Math.max(d.scrollHeight,b?b.scrollHeight:0)||1,at=(window.scrollY||d.scrollTop||0)+window.innerHeight;
[25,50,75,100].forEach(function(p){if(!seen[p]&&at>=full*p/100-2){seen[p]=1;send({k:'scroll',d:p})}})}
addEventListener('scroll',depth,{passive:true});addEventListener('load',depth);
document.addEventListener('click',function(e){var el=e.target&&e.target.closest?e.target.closest('[data-track],a[href],button'):null;if(!el)return;
var x=el.getAttribute('data-track');if(!x&&el.tagName==='A'){try{var u=new URL(el.href,location.href);x=u.origin+u.pathname}catch(_){}}
if(!x&&el.tagName==='BUTTON')x=el.getAttribute('name');if(x)send({k:'click',x:String(x).slice(0,300)})},true);
document.addEventListener('submit',function(e){var f=e.target;if(!c.v||!f||!f.matches||!f.matches('form[data-register]')||f.querySelector('input[name="ca_v"]'))return;
f.setAttribute('action',c.action);f.setAttribute('method','post');f.setAttribute('enctype','application/x-www-form-urlencoded');
var i=document.createElement('input');i.type='hidden';i.name='ca_v';i.value=c.v;f.appendChild(i)},true);
})();</script>`;
}
function inject(html, script) {
  const i = pages.mask(html).toLowerCase().lastIndexOf('</body');
  return i < 0 ? html + script : html.slice(0, i) + script + html.slice(i);
}

// ---------- Serving ----------
// Paused and archived variations are skipped; the bucket is scaled to the live total, so with live weights at 100 the
// result equals funnels.choose (shortcut: kept here because lib/funnels.js is not ours to edit; move into funnels.choose).
function chooseLive(variants, cookieId, stepId) {
  const live = variants.filter(v => !v.archived_at && !v.paused_at && v.published_version_id && v.weight > 0).sort((a, b) => Number(a.id) - Number(b.id));
  if (live.length <= 1) return live[0] || null;
  const total = live.reduce((t, v) => t + v.weight, 0), b = Math.floor(funnels.bucket(cookieId, stepId) * total / 100);
  let run = 0;
  for (const v of live) { run += v.weight; if (run > b) return v; }
  return live.at(-1);
}
async function loadStep(db, fSlug, sSlug, { published = true } = {}) {
  if (!funnels.SLUG.test(fSlug || '') || (sSlug != null && !funnels.SLUG.test(sSlug))) return null;
  const funnel = await first(db, `SELECT * FROM funnels WHERE slug=$1 ${published ? "AND status='published'" : ''}`, [fSlug]);
  if (!funnel) return null;
  const steps = await rows(db, 'SELECT * FROM funnel_steps WHERE funnel_id=$1 AND deleted_at IS NULL ORDER BY position', [funnel.id]);
  const step = sSlug == null ? steps[0] : steps.find(s => s.slug === sSlug);
  return step ? { funnel, steps, step } : null;
}
const pathOf = (funnel, steps, step) => steps[0]?.id === step.id ? `/p/${funnel.slug}` : `/p/${funnel.slug}/${step.slug}`;
async function redirectFromF(pool, fSlug, sSlug, search = '') {
  const x = await loadStep(pool, fSlug, sSlug);
  return x && x.step.format === 'html' ? pathOf(x.funnel, x.steps, x.step) + (search || '') : null;
}
async function versionFiles(db, versionId) {
  const v = await first(db, 'SELECT * FROM html_versions WHERE id=$1', [versionId]);
  const files = (await rows(db, 'SELECT path FROM html_version_files WHERE version_id=$1', [versionId])).map(f => f.path);
  return { version: v, files };
}
// Merge text and markup, preserving owner-authored code literally. Query values never become executable code.
function renderMarkup(html,ctx,query,creator,nonce) {
  if (!nonce) return merge(html,ctx,query,creator);
  const masked = pages.mask(html);
  let out = '', at = 0;
  for (const t of pages.tags(masked)) {
    if (t.start < at || !['style','script'].includes(t.name)) continue;
    out += merge(html.slice(at,t.start),ctx,query,creator);
    const close = new RegExp('</'+t.name+'\\s*>','ig');
    close.lastIndex = t.end;
    const end = close.exec(masked);
    at = end ? close.lastIndex : html.length;
    out += '<'+t.name+' nonce="'+escape(nonce)+'"'+html.slice(t.start+t.name.length+1,at);
  }
  return out+merge(html.slice(at),ctx,query,creator);
}
async function render(system, { funnel, step, variant, version, files, creator, query, formToken, beaconToken, error, nonce }) {
  const ctx = await customValues.context(system.pool, { workshopTypeId: funnel.workshop_type_id ?? null });
  const base = `/p/_a/${version.public_key}/`;
  let html = renderMarkup(version.html, { ...ctx, partner: creator ? { code: creator.code } : {} }, query, creator, nonce);
  html = rewritePaths(html, files, base);
  html = hookForms(html, step.form_mode, formToken, error);
  return inject(html, snippet({ nonce, page: `${funnel.slug}/${step.slug}`, variant: variant.name, creator: creator?.code, base, t: beaconToken, v: formToken }));
}

async function page(system, { slug, step: sSlug, query = {}, cookies = {}, ip, ua, referrer, url, record = true, now = new Date(), error = null, nonce }) {
  const db = system.pool, q = query instanceof URLSearchParams ? query : new URLSearchParams(query);
  const x = await loadStep(db, slug, sSlug);
  if (!x || x.step.format !== 'html') return { status: 404 };
  const { funnel, steps, step } = x;
  // Visitor: the ca_cid cookie, else the cid that /c appended when it matches a click by the named creator (spec 5.1).
  let cookieId = CID.test(cookies.ca_cid || '') ? cookies.ca_cid : null, creator = null;
  if (cookieId) creator = await funnels.visitorCreator(db, system.privacy, { ca_cid: cookieId, ca_ref: cookies.ca_ref || q.get('creator') }, now);
  else if (CID.test(q.get('cid') || '') && q.get('creator')) {
    creator = await funnels.visitorCreator(db, system.privacy, { ca_cid: q.get('cid'), ca_ref: q.get('creator') }, now);
    if (creator) cookieId = q.get('cid');
  }
  const setCookie = !CID.test(cookies.ca_cid || '');
  cookieId ||= newToken();
  const variants = await rows(db, 'SELECT * FROM funnel_variants WHERE step_id=$1', [step.id]);
  const live = id => variants.find(v => String(v.id) === String(id) && !v.archived_at && !v.paused_at && v.published_version_id && v.weight > 0);
  // Sticky: the variation of this visitor's latest view on the step, while it is still live; else bucket.
  const last = await first(db, 'SELECT variant_id FROM funnel_views WHERE cookie_id=$1 AND step_id=$2 ORDER BY ts DESC,id DESC LIMIT 1', [cookieId, step.id]);
  const variant = (last && live(last.variant_id)) || chooseLive(variants, cookieId, step.id);
  if (!variant) return { status: 404 };
  const pv = await first(db, 'SELECT content FROM funnel_versions WHERE id=$1', [variant.published_version_id]);
  const { version, files } = await versionFiles(db, pv.content.html_version_id);
  const err = error && Object.hasOwn(ERRORS, error) ? error : null;
  let viewId = null;
  if (record && !err) viewId = await transaction(db, async t => {
    const v = await first(t, 'INSERT INTO funnel_views(funnel_id,step_id,variant_id,cookie_id,creator_id,link_id,ts) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [funnel.id, step.id, variant.id, cookieId, creator?.id || null, creator?.linkId || null, now]);
    await tracking.record(t, system, { kind: 'funnel', cookieId, url, referrer, creatorId: creator?.id || null, funnelViewId: v.id, mediumId: variant.id, ip, ua, at: now });
    return v.id;
  });
  const path = pathOf(funnel, steps, step);
  const formToken = signSession({ role: 'page_view', view: viewId && String(viewId), variant: String(variant.id), step: String(step.id), cid: cookieId, ref: creator?.code || null, p: path }, system.env.HMAC_KEY);
  const html = await render(system, { funnel, step, variant, version, files, creator, query: q, nonce, formToken, beaconToken: viewId ? formToken : null, error: err });
  return { status: 200, html, headers: HEADERS(await pages.settings(db)), setCookie, cookieId, viewId: viewId && Number(viewId), variantId: Number(variant.id) };
}

// Preview of any version (spec 4.2). Records nothing; its forms answer "Preview only".
async function preview(system, t, { query = {}, now = Date.now(), nonce } = {}) {
  const s = readSession(t, system.env.HMAC_KEY, now);
  if (s?.role !== 'page_preview' || !ID(s.version)) return { status: 404 };
  const db = system.pool, { version, files } = await versionFiles(db, s.version);
  if (!version) return { status: 404 };
  const variant = await first(db, 'SELECT * FROM funnel_variants WHERE id=$1', [version.variant_id]);
  const step = await first(db, 'SELECT * FROM funnel_steps WHERE id=$1', [variant.step_id]);
  const funnel = await first(db, 'SELECT * FROM funnels WHERE id=$1', [step.funnel_id]);
  const c = s.creator ? await first(db, 'SELECT code,display_name FROM creators WHERE id=$1', [s.creator]) : null;
  const creator = c ? { code: c.code, name: system.privacy.decrypt(c.display_name, 'creators.display_name') } : null;
  const html = await render(system, { funnel, step, variant, version, files, creator, query, nonce, formToken: t, beaconToken: null });
  return { status: 200, html, headers: HEADERS(await pages.settings(db), { preview: true }) };
}

async function asset(pool, key, rest) {
  if (!KEY.test(key || '') || typeof rest !== 'string' || rest.length > 1000) return { status: 404 };
  let p; try { p = rest.split('/').map(decodeURIComponent).join('/'); } catch { return { status: 404 }; }
  const r = await first(pool, `SELECT a.bytes,f.content_type FROM html_versions h JOIN html_version_files f ON f.version_id=h.id
    JOIN html_assets a ON a.sha256=f.sha256 WHERE h.public_key=$1 AND f.path=$2`, [key, p]);
  return r ? { status: 200, body: r.bytes, headers: { 'Content-Type': r.content_type, ...ASSET_HEADERS } } : { status: 404 };
}

// ---------- Register (spec 6.3, 7.3) ----------
const one = v => typeof v === 'string' ? v.trim() : '';
function fieldsOf(b) {
  let first_name = one(b.first_name), last_name = one(b.last_name);
  if (!first_name && !last_name) {
    const full = one(b.name) || one(b.full_name), i = full.lastIndexOf(' ');
    if (i < 1) return { error: 'name' };
    first_name = full.slice(0, i).trim(); last_name = full.slice(i + 1).trim();
  }
  return { first_name, last_name, email: one(b.email), phone: one(b.phone) || one(b.tel) || one(b.mobile), consent: b.consent === 'on' || b.consent === 'true' || b.consent === true || b.consent === 'yes' };
}
async function register(system, { body = {}, ip = '', registerFn, limited = formLimited, now = Date.now() }) {
  const db = system.pool, s = readSession(body.ca_v, system.env.HMAC_KEY, now);
  if (s?.role === 'page_preview') return { status: 200, preview: true };
  if (s?.role !== 'page_view' || !ID(s.variant) || !ID(s.step) || !CID.test(s.cid || '')) fail(400, 'This form has expired. Reload the page and try again.');
  if (one(body.ca_hp)) return { status: 200, thanks: true };
  const back = code => ({ status: 303, location: `${s.p}?ca_error=${code}`, error: code });
  if (limited(`/p/_register:${ip}`, now)) return back('wait');
  const v = await first(db, `SELECT v.id,v.step_id,h.consent_text,s.funnel_id,s.position,f.slug AS funnel_slug,f.workshop_type_id FROM funnel_variants v
    JOIN funnel_versions pv ON pv.id=v.published_version_id JOIN html_versions h ON h.id=(pv.content->>'html_version_id')::bigint
    JOIN funnel_steps s ON s.id=v.step_id AND s.deleted_at IS NULL AND s.format='html' JOIN funnels f ON f.id=s.funnel_id AND f.status='published'
    WHERE v.id=$1 AND v.step_id=$2 AND v.archived_at IS NULL`, [s.variant, s.step]);
  if (!v) fail(400, 'This page is no longer live.');
  const f = fieldsOf(body);
  if (f.error) return back(f.error);
  if (!f.consent) return back('consent');
  // Session: the named one must be an open future session of the page's type; else the type's next one; else none.
  let workshopId = null;
  if (v.workshop_type_id || ID(body.workshop_id)) {
    const w = await first(db, `SELECT id FROM workshops WHERE workshop_type_id=$1 AND status='scheduled' AND registration_open AND starts_at>$2
      AND ($3::bigint IS NULL OR id=$3) ORDER BY starts_at,id LIMIT 1`, [v.workshop_type_id, new Date(now), ID(body.workshop_id)]);
    if (!w) return back('closed');
    workshopId = Number(w.id);
  }
  const a = { ...cleanRegistration(f), consent_text: v.consent_text, page_url:(system.env.PUBLIC_URL || '') + s.p }; // never what the browser sent
  if (!a.consent_text || !validRegistration(a)) return back('details');
  const run = registerFn || ((x, c, i) => (system.store || new Store(db, system.privacy, system.env)).register(x, c, i));
  let r;
  try { r = await run(a, { ca_cid: s.cid, ca_ref: s.ref || undefined }, ip, { workshopId }); }
  catch (e) { if (e.status === 409) return back(/full/i.test(e.publicMessage || '') ? 'full' : 'closed'); if (e.status === 400) return back('details'); throw e; }
  const id = r.id;
  await transaction(db, async t => {
    await t.query('UPDATE registrations SET funnel_variant_id=$2 WHERE id=$1 AND funnel_variant_id IS NULL', [id, v.id]);
    const reg = await first(t, 'SELECT contact_id,last_touch_id FROM registrations WHERE id=$1', [id]);
    if (reg?.contact_id && !reg.last_touch_id) await tracking.attachRegistration(t, system, { registrationId: id, contactId: reg.contact_id, cookieId: s.cid, pageUrl: (system.env.PUBLIC_URL || '') + s.p, at: new Date(now) });
    await t.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', ['page registration', String(id), `variant ${v.id}`]);
  });
  const next = await first(db, 'SELECT slug,format FROM funnel_steps WHERE funnel_id=$1 AND deleted_at IS NULL AND position>$2 ORDER BY position LIMIT 1', [v.funnel_id, v.position]);
  if (!next) return { status: 200, thanks: true, id: Number(id) };
  const nextPath = `/${next.format === 'html' ? 'p' : 'f'}/${v.funnel_slug}/${next.slug}`;
  // signSession always sets 12 hours; shift now back so the join token lives funnels.JOIN_MS, like funnels.register.
  const joinToken = signSession({ role: 'join', registrant: String(id), cid: s.cid, next: nextPath }, system.env.HMAC_KEY, now - SESSION_MS + funnels.JOIN_MS);
  return { status: 303, location: `${(system.env.PUBLIC_URL || '').replace(/\/$/, '')}/f/_join?t=${encodeURIComponent(joinToken)}`, joinToken, id: Number(id) };
}
// GET /f/_join on the app host: the register POST may have landed on the pages host, whose cookies never reach here.
function joinHop(env, t, now = Date.now()) {
  const s = readSession(t, env.HMAC_KEY, now);
  if (s?.role !== 'join' || !ID(s.registrant) || !/^\/[fp]\/[a-z0-9-]+\/[a-z0-9-]+$/.test(s.next || '')) return null;
  return { cookie: t, location: s.next };
}

// ---------- Beacons (spec 7.2) ----------
async function event(system, raw, ip = '', { limited = eventLimited, now = Date.now() } = {}) {
  const done = { status: 204 };
  const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw ?? '');
  if (text.length > EVENT_MAX || limited(`/p/_e:${ip}`, now)) return done;
  let b; try { b = JSON.parse(text); } catch { return done; }
  const s = readSession(b?.t, system.env.HMAC_KEY, now);
  if (s?.role !== 'page_view' || !ID(s.view)) return done;
  if (b.k === 'scroll' && [25, 50, 75, 100].includes(b.d))
    await system.pool.query("INSERT INTO page_events(view_id,kind,depth) VALUES($1,'scroll',$2) ON CONFLICT (view_id,depth) WHERE kind='scroll' DO NOTHING", [s.view, b.d]);
  else if (b.k === 'click' && typeof b.x === 'string') {
    const x = b.x.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 300);
    if (x) await system.pool.query(`INSERT INTO page_events(view_id,kind,target) SELECT $1,'click',$2
      WHERE (SELECT count(*) FROM page_events WHERE view_id=$1 AND kind='click') < $3`, [s.view, x, EVENTS_PER_VIEW]);
  }
  return done;
}

module.exports = {
  EVENTS_PER_VIEW, EVENT_MAX, REGISTER_MAX, ERRORS, HEADERS, ASSET_HEADERS,
  hostRoute, redirectFromF, page, preview, asset, register, joinHop, event,
  merge, rewritePaths, hookForms, snippet, chooseLive, fieldsOf
};
