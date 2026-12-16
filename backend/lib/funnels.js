// Funnels engine (spec Packet 2): funnels, ordered steps, split-test variants, publish with kept versions and restore,
// public serving with deterministic bucketing, per-creator tracked links, view and registration counters, analytics.
// No routes here. `system` is { pool, privacy, env: { HMAC_KEY }, store? }. Money is only read (seat counts), never written.
const crypto = require('node:crypto');
const { transaction } = require('./db');
const { rows, first, fail, Store } = require('./store');
const { token, signSession, readSession } = require('./security');
const { cleanRegistration, validRegistration } = require('./input');
const { period } = require('./portal');
const blocks = require('./funnel-render');

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
const CID = /^[\w-]{43}$/;
const ID = v => /^\d{1,18}$/.test(String(v ?? '')) ? String(v) : null;
const JOIN_MS = 30 * 60000; // ca_join lifetime from spec 2.6
const SESSION_MS = 12 * 3600000; // signSession's fixed lifetime, offset below to get JOIN_MS

const audit = (db, action, target = '', detail = null) => db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)',
  [action, String(target).slice(0, 80), detail == null ? null : String(detail).slice(0, 500)]);
const invalid = (message, errors) => { throw Object.assign(new Error('Request could not be completed'), { status: 400, publicMessage: message, errors }); };
const name = (v, max, label) => { const s = typeof v === 'string' ? v.trim() : ''; if (!s || s.length > max) fail(400, `${label} must be 1 to ${max} characters.`); return s; };
const slug = (v, label = 'Slug') => { const s = typeof v === 'string' ? v.trim().toLowerCase() : ''; if (!SLUG.test(s)) fail(400, `${label} must be lowercase letters, numbers and dashes.`); return s; };
const unique = async (work, message) => { try { return await work(); } catch (e) { if (e.code === '23505') fail(409, message); throw e; } };

// ---------- Funnels ----------
async function create(pool, b) {
  const n = name(b.name, 120, 'Name'), s = slug(b.slug);
  return unique(() => transaction(pool, async db => {
    const f = await first(db, 'INSERT INTO funnels(name,slug) VALUES($1,$2) RETURNING *', [n, s]);
    await audit(db, 'funnel created', f.id);
    return f;
  }), 'That slug is already used.');
}
async function update(pool, id, b) {
  const sets = [], values = [];
  if ('name' in b) values.push(name(b.name, 120, 'Name')), sets.push(`name=$${values.length}`);
  if ('slug' in b) values.push(slug(b.slug)), sets.push(`slug=$${values.length}`);
  if ('creators_can_link' in b) values.push(b.creators_can_link === true || b.creators_can_link === 'on'), sets.push(`creators_can_link=$${values.length}`);
  // Workshop funnel R-F01: a funnel bound to a workshop type is that type's creator page template.
  if ('workshop_type_id' in b) values.push(b.workshop_type_id === '' || b.workshop_type_id == null ? null : ID(b.workshop_type_id) || fail(400, 'Choose a workshop type.')), sets.push(`workshop_type_id=$${values.length}`);
  if (!sets.length) return get(pool, id);
  values.push(ID(id) || fail(404));
  await unique(() => transaction(pool, async db => {
    (await first(db, `UPDATE funnels SET ${sets.join(',')},updated_at=now() WHERE id=$${values.length} RETURNING id`, values)) || fail(404);
    await audit(db, 'funnel settings saved', id, sets.map(s => s.split('=')[0]).join(','));
    if ('workshop_type_id' in b) await require('../engine/funnel').provisionAll(db);
  }), 'That slug is already used.');
  return get(pool, id);
}
// draft takes a page offline; archived also hides it from lists. Publishing goes through publish().
async function setStatus(pool, id, status) {
  if (!['draft', 'archived'].includes(status)) fail(400);
  await transaction(pool, async db => {
    (await first(db, `UPDATE funnels SET status=$2,is_default=CASE WHEN $2='archived' THEN false ELSE is_default END,updated_at=now() WHERE id=$1 RETURNING id`, [ID(id) || fail(404), status])) || fail(404);
    await audit(db, `funnel ${status}`, id);
  });
}
async function setDefault(pool, id, by = 'owner') {
  await transaction(pool, async db => {
    await db.query('UPDATE funnels SET is_default=false WHERE is_default');
    if (id) (await first(db, "UPDATE funnels SET is_default=true WHERE id=$1 AND status='published' RETURNING id", [ID(id) || fail(404)])) || fail(400, 'Only a published funnel can be the default.');
    await audit(db, 'default funnel set', id || '', `by ${by}`);
  });
}
async function list(pool, now = new Date()) {
  return rows(pool, `SELECT f.*,(SELECT count(*)::int FROM funnel_steps s WHERE s.funnel_id=f.id AND s.deleted_at IS NULL) AS steps,
    (SELECT count(*)::int FROM funnel_views v WHERE v.funnel_id=f.id AND v.ts>=$1) AS views_30,
    (SELECT count(*)::int FROM registrations r JOIN funnel_variants fv ON fv.id=r.funnel_variant_id JOIN funnel_steps s ON s.id=fv.step_id
      WHERE s.funnel_id=f.id AND r.ts>=$1) AS registrations_30
    FROM funnels f WHERE f.status<>'archived' ORDER BY f.updated_at DESC,f.id DESC`, [new Date(+now - 30 * 86400000)]);
}
async function get(pool, id) {
  const funnel = await first(pool, 'SELECT * FROM funnels WHERE id=$1', [ID(id) || fail(404)]) || fail(404);
  const steps = await rows(pool, 'SELECT * FROM funnel_steps WHERE funnel_id=$1 AND deleted_at IS NULL ORDER BY position', [funnel.id]);
  const variants = steps.length ? await rows(pool, 'SELECT * FROM funnel_variants WHERE step_id=ANY($1) ORDER BY id', [steps.map(s => s.id)]) : [];
  for (const s of steps) s.variants = variants.filter(v => v.step_id === s.id);
  return { ...funnel, steps };
}

// ---------- Steps ----------
async function addStep(pool, funnelId, b) {
  const s = slug(b.slug, 'Step slug'), kind = ['page', 'thank_you'].includes(b.kind) ? b.kind : fail(400, 'Step kind must be page or thank_you.');
  return unique(() => transaction(pool, async db => {
    const f = await first(db, 'SELECT id FROM funnels WHERE id=$1 FOR UPDATE', [ID(funnelId) || fail(404)]) || fail(404);
    const step = await first(db, `INSERT INTO funnel_steps(funnel_id,position,slug,kind)
      VALUES($1,(SELECT COALESCE(max(position)+1,0) FROM funnel_steps WHERE funnel_id=$1),$2,$3) RETURNING *`, [f.id, s, kind]);
    // The first variant takes all traffic, so a single-variant step serves without a weight edit.
    await db.query("INSERT INTO funnel_variants(step_id,name,weight) VALUES($1,'A',100)", [step.id]);
    await audit(db, 'funnel step added', f.id, step.id);
    return step;
  }), 'That step slug is already used in this funnel.');
}
// Scoped lookups: a step or variant id only counts inside the funnel named by the route.
const stepIn = (db, funnelId, stepId, lock = '') => first(db, `SELECT * FROM funnel_steps WHERE id=$1 AND funnel_id=$2 AND deleted_at IS NULL ${lock}`, [ID(stepId) || fail(404), ID(funnelId) || fail(404)]);
const variantIn = (db, funnelId, variantId, lock = '') => first(db, `SELECT v.*,s.kind,s.funnel_id FROM funnel_variants v JOIN funnel_steps s ON s.id=v.step_id
  WHERE v.id=$1 AND s.funnel_id=$2 AND s.deleted_at IS NULL ${lock ? 'FOR UPDATE OF v' : ''}`, [ID(variantId) || fail(404), ID(funnelId) || fail(404)]);

async function moveStep(pool, funnelId, stepId, direction) {
  if (!['up', 'down'].includes(direction)) fail(400);
  await transaction(pool, async db => {
    await db.query('SELECT id FROM funnels WHERE id=$1 FOR UPDATE', [ID(funnelId) || fail(404)]);
    const s = await stepIn(db, funnelId, stepId) || fail(404);
    const other = await first(db, `SELECT * FROM funnel_steps WHERE funnel_id=$1 AND deleted_at IS NULL AND position ${direction === 'up' ? '<' : '>'} $2
      ORDER BY position ${direction === 'up' ? 'DESC' : 'ASC'} LIMIT 1`, [s.funnel_id, s.position]);
    if (!other) return;
    // Positions are unique and not deferrable: park one row on NULL with a temporary deleted_at, then swap.
    await db.query('UPDATE funnel_steps SET position=NULL,deleted_at=now() WHERE id=$1', [s.id]);
    await db.query('UPDATE funnel_steps SET position=$2 WHERE id=$1', [other.id, s.position]);
    await db.query('UPDATE funnel_steps SET position=$2,deleted_at=NULL WHERE id=$1', [s.id, other.position]);
    await audit(db, 'funnel step moved', funnelId, `${stepId} ${direction}`);
  });
}
async function deleteStep(pool, funnelId, stepId) {
  await transaction(pool, async db => {
    const s = await stepIn(db, funnelId, stepId, 'FOR UPDATE') || fail(404);
    await db.query('UPDATE funnel_steps SET deleted_at=now(),position=NULL WHERE id=$1', [s.id]);
    await audit(db, 'funnel step deleted', funnelId, s.id);
  });
}

// ---------- Variants ----------
async function addVariant(pool, funnelId, stepId, b) {
  const n = name(b.name, 60, 'Variant name');
  return transaction(pool, async db => {
    const s = await stepIn(db, funnelId, stepId) || fail(404);
    const from = b.from ? await variantIn(db, funnelId, b.from) || fail(404) : null;
    if (from && from.step_id !== s.id) fail(404);
    const v = await first(db, 'INSERT INTO funnel_variants(step_id,name,weight,draft) VALUES($1,$2,0,$3) RETURNING *', [s.id, n, from ? from.draft : { blocks: [] }]);
    await audit(db, from ? 'funnel variant duplicated' : 'funnel variant added', funnelId, v.id);
    return v;
  });
}
async function setWeight(pool, funnelId, variantId, weight) {
  const w = Number(weight);
  if (!Number.isInteger(w) || w < 0 || w > 100) fail(400, 'Weight must be a whole number from 0 to 100.');
  await transaction(pool, async db => {
    const v = await variantIn(db, funnelId, variantId, true) || fail(404);
    if (v.archived_at) fail(409);
    await db.query('UPDATE funnel_variants SET weight=$2,updated_at=now() WHERE id=$1', [v.id, w]);
    await audit(db, 'funnel variant weight', funnelId, `${v.id}=${w}`);
  });
}
async function archiveVariant(pool, funnelId, variantId) {
  await transaction(pool, async db => {
    const v = await variantIn(db, funnelId, variantId, true) || fail(404);
    await db.query('UPDATE funnel_variants SET archived_at=COALESCE(archived_at,now()),weight=0,updated_at=now() WHERE id=$1', [v.id]);
    await audit(db, 'funnel variant archived', funnelId, v.id);
  });
}
// Winner takes 100, every other variant on the step is archived. No significance claim is made anywhere.
async function declareWinner(pool, funnelId, variantId) {
  await transaction(pool, async db => {
    const v = await variantIn(db, funnelId, variantId, true) || fail(404);
    if (v.archived_at || !v.published_version_id) fail(409, 'Only a live variant can win.');
    await db.query('UPDATE funnel_variants SET archived_at=now(),weight=0,updated_at=now() WHERE step_id=$1 AND id<>$2 AND archived_at IS NULL', [v.step_id, v.id]);
    await db.query('UPDATE funnel_variants SET weight=100,updated_at=now() WHERE id=$1', [v.id]);
    await audit(db, 'funnel winner declared', funnelId, v.id);
  });
}
// Autosave target. Validation errors come back per block on error.errors.
async function saveDraft(pool, funnelId, variantId, content) {
  return transaction(pool, async db => {
    const v = await variantIn(db, funnelId, variantId, true) || fail(404);
    const errors = blocks.validate(content, { kind: v.kind });
    if (errors.length) invalid('Some blocks need fixing.', errors);
    await db.query('UPDATE funnel_variants SET draft=$2,updated_at=now() WHERE id=$1', [v.id, JSON.stringify(content)]);
    await audit(db, 'funnel draft saved', funnelId, v.id);
    return { saved: true };
  });
}

// ---------- Publish, versions, restore ----------
// Publishes every non-archived variant. Refuses untitled pages, invalid blocks, and live weights not totalling 100 when a step has two or more.
// Idempotent: a variant whose draft equals its live version gets no new version.
// R-F15: a workshop type's page is shown to the public under every creator's name; creator-facing pages carry no price.
const PRICE = /[$€£¥]\s?\d|\b\d[\d,.]*\s?(?:AUD|USD|NZD|GBP|EUR|dollars?)\b/i;
// master: this funnel is the workshop page, so every creator link that is not pinned shows the new version.
async function publish(pool, funnelId, { overrideReason, by = 'owner' } = {}) {
  return transaction(pool, async db => {
    const f = await first(db, 'SELECT * FROM funnels WHERE id=$1 FOR UPDATE', [ID(funnelId) || fail(404)]) || fail(404);
    const steps = await rows(db, 'SELECT * FROM funnel_steps WHERE funnel_id=$1 AND deleted_at IS NULL ORDER BY position', [f.id]);
    if (!steps.length) fail(400, 'Add a step before publishing.');
    const errors = [], created = [];
    const variants = await rows(db, `SELECT v.*,pv.content AS live FROM funnel_variants v LEFT JOIN funnel_versions pv ON pv.id=v.published_version_id
      WHERE v.step_id=ANY($1) AND v.archived_at IS NULL ORDER BY v.id FOR UPDATE OF v`, [steps.map(s => s.id)]);
    for (const s of steps) {
      const mine = variants.filter(v => v.step_id === s.id);
      if (!mine.length) errors.push({ step: s.slug, block: null, field: null, message: 'This step has no variant.' });
      if (mine.length >= 2 && mine.reduce((t, v) => t + v.weight, 0) !== 100) errors.push({ step: s.slug, block: null, field: 'weight', message: 'Variant weights on this step must total 100.' });
      if (mine.length && !mine.some(v => v.weight > 0)) errors.push({ step: s.slug, block: null, field: 'weight', message: 'At least one variant needs traffic.' });
      for (const v of mine) for (const e of blocks.validate(v.draft, { kind: s.kind, publish: true })) errors.push({ step: s.slug, variant: v.name, ...e });
    }
    const reason = typeof overrideReason === 'string' ? overrideReason.trim().slice(0, 300) : '';
    if (f.workshop_type_id && !reason) for (const v of variants) if (PRICE.test(JSON.stringify(v.draft)))
      errors.push({ step: steps.find(s => s.id === v.step_id)?.slug, variant: v.name, block: null, field: null, message: 'Creator pages show no price. Remove the amount or give a reason to publish anyway.' });
    if (errors.length) invalid('The funnel is not ready to publish.', errors);
    if (f.workshop_type_id && reason) await audit(db, 'funnel price lint overridden', f.id, reason);
    for (const v of variants) {
      if (v.live && JSON.stringify(v.live) === JSON.stringify(v.draft)) continue;
      const version = await first(db, 'INSERT INTO funnel_versions(variant_id,content) VALUES($1,$2) RETURNING id', [v.id, JSON.stringify(v.draft)]);
      await db.query('UPDATE funnel_variants SET published_version_id=$2,updated_at=now() WHERE id=$1', [v.id, version.id]);
      created.push(Number(version.id));
    }
    await db.query("UPDATE funnels SET status='published',updated_at=now() WHERE id=$1", [f.id]);
    await audit(db, 'funnel published', f.id, `${created.join(',') || 'no changes'} by ${by}`);
    // OWNER-DECISIONS R4: a type's first published template gives every active creator a page for that type.
    if (f.workshop_type_id) await require('../engine/funnel').provisionAll(db);
    return { versions: created, master: f.is_default };
  });
}
async function versions(pool, funnelId, variantId) {
  const v = await variantIn(pool, funnelId, variantId) || fail(404);
  return (await rows(pool, 'SELECT id,published_at FROM funnel_versions WHERE variant_id=$1 ORDER BY id DESC', [v.id]))
    .map(r => ({ ...r, live: String(r.id) === String(v.published_version_id) }));
}
// Copies a kept version into the draft. The live page changes only on the next publish.
async function restore(pool, funnelId, variantId, versionId) {
  await transaction(pool, async db => {
    const v = await variantIn(db, funnelId, variantId, true) || fail(404);
    const version = await first(db, 'SELECT * FROM funnel_versions WHERE id=$1 AND variant_id=$2', [ID(versionId) || fail(404), v.id]) || fail(404);
    await db.query('UPDATE funnel_variants SET draft=$2,updated_at=now() WHERE id=$1', [v.id, JSON.stringify(version.content)]);
    await audit(db, 'funnel version restored to draft', funnelId, `${v.id}<-${version.id}`);
  });
}

// ---------- Split bucketing ----------
const bucket = (cookieId, stepId) => parseInt(crypto.createHash('sha256').update(`${cookieId}:${stepId}`).digest('hex').slice(0, 8), 16) % 100;
// Live variants ordered by id (archived and paused ones skipped); first whose running weight exceeds the bucket,
// scaled to the live total so the split holds when weights do not add up to 100. One variant is served as is.
function choose(variants, cookieId, stepId) {
  const live = variants.filter(v => !v.archived_at && !v.paused_at && v.published_version_id && v.weight > 0).sort((a, b) => Number(a.id) - Number(b.id));
  if (live.length <= 1) return live[0] || null;
  const b = Math.floor(bucket(cookieId, stepId) * live.reduce((t, v) => t + v.weight, 0) / 100);
  let run = 0;
  for (const v of live) { run += v.weight; if (run > b) return v; }
  return live.at(-1);
}

// ---------- Visitor and creator ----------
// Same check store.register uses for credit: the latest click on this visitor id inside the window, by the creator named with it.
async function visitorCreator(db, privacy, cookies, now = new Date()) {
  if (!CID.test(cookies?.ca_cid || '') || !cookies?.ca_ref) return null;
  const k = await first(db, `SELECT k.ts,k.utm,c.id,c.code,c.display_name FROM credit_clicks k JOIN creators c ON c.id=k.creator_id
    WHERE k.cookie_id=$1 AND c.status='active' AND k.ts >= $2 AND k.ts <= $3 ORDER BY k.ts DESC,k.id DESC LIMIT 1`, [cookies.ca_cid, new Date(+now - (await require('../engine/attribution/terms').at(db, now)).windowMs), now]);
  if (!k || String((await require('./links').resolveCreator(db, cookies.ca_ref))?.creator.id) !== String(k.id)) return null;
  const link = k.utm?.utm_campaign ? await first(db, 'SELECT id FROM creator_links WHERE creator_id=$1 AND campaign=$2', [k.id, k.utm.utm_campaign]) : null;
  return { id: k.id, code: k.code, name: privacy.decrypt(k.display_name, 'creators.display_name'), linkId: link?.id || null, ts: k.ts };
}
// Who is looking at a page. cookieId files the view; setCookie says it is new. click is the id the address carried (cid and creator, added by
// /c), which the page's form posts back: an app's browser and the phone's own do not share cookies. The creator shown is the later click's.
async function visitor(db, privacy, cookies, q, now) {
  const get = k => String((typeof q?.get === 'function' ? q.get(k) : q?.[k]) || ''), own = CID.test(cookies.ca_cid || '') ? cookies.ca_cid : null;
  const click = CID.test(get('cid')) && /^[a-z0-9-]{1,100}$/i.test(get('creator')) ? { cid: get('cid'), creator: get('creator') } : cookies.form_cid ? { cid: cookies.form_cid, creator: cookies.form_ref } : null;
  const found = [await visitorCreator(db, privacy, cookies, now), click && await visitorCreator(db, privacy, { ca_cid: click.cid, ca_ref: click.creator }, now)].filter(Boolean);
  // An old unsigned cookie stays until the next link click: replacing it here would lose its click on the next visit.
  return { cookieId: own || cookies.form_cid || token(), own, setCookie: !own && !cookies.form_cid, click, creator: found.sort((a, b) => b.ts - a.ts)[0] || null };
}
const ctxFor = (funnel, step, steps, variantId, extra) => {
  const next = steps.find(s => s.position > step.position);
  return { funnel: { slug: funnel.slug }, step: { slug: step.slug, kind: step.kind }, nextStep: next?.slug || null, variantId, ...extra };
};
async function settingsOf(db) {
  const out = {};
  for (const r of await rows(db, "SELECT key,value FROM platform_settings WHERE key IN ('business_name','privacy_url','terms_url','timezone')")) out[r.key] = r.value;
  return out;
}

// Public page. Returns { status: 404 } or { status: 200, html, cookieId, setCookie, variantId }. The caller sets ca_cid
// (90 days) when setCookie is true, and sends the /f CSP plus Cache-Control: no-store. record:false for HEAD.
// extra: { sessions, nextWorkshop, join, formError } from packet 1 and the join cookie.
async function page(system, { slug: fSlug, step: sSlug, query, cookies = {}, record = true, now = new Date(), extra = {}, url, referrer, ip, ua }) {
  const db = system.pool;
  if (!SLUG.test(fSlug || '') || (sSlug != null && !SLUG.test(sSlug))) return { status: 404 };
  const funnel = await first(db, "SELECT * FROM funnels WHERE slug=$1 AND status='published'", [fSlug]);
  if (!funnel) return { status: 404 };
  const steps = await rows(db, 'SELECT * FROM funnel_steps WHERE funnel_id=$1 AND deleted_at IS NULL ORDER BY position', [funnel.id]);
  const step = sSlug == null ? steps[0] : steps.find(s => s.slug === sSlug);
  if (!step) return { status: 404 };
  const { cookieId, setCookie, click, creator } = await visitor(db, system.privacy, cookies, query, now);
  const variant = choose(await rows(db, 'SELECT * FROM funnel_variants WHERE step_id=$1', [step.id]), cookieId, step.id);
  if (!variant) return { status: 404 };
  const content = (await first(db, 'SELECT content FROM funnel_versions WHERE id=$1', [variant.published_version_id])).content;
  if (record) await transaction(db,async t => {
    const view = await first(t,'INSERT INTO funnel_views(funnel_id,step_id,variant_id,cookie_id,creator_id,link_id,ts) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [funnel.id,step.id,variant.id,cookieId,creator?.id || null,creator?.linkId || null,now]);
    if (url) await require('./tracking').record(t,system,{kind:'funnel',cookieId,creatorId:creator?.id,funnelViewId:view.id,mediumId:variant.id,url,referrer,ip,ua,at:now});
  });
  const html = blocks.render(content, ctxFor(funnel, step, steps, variant.id, { ...extra, click, creatorName: creator?.name || null, settings: await settingsOf(db) }));
  return { status: 200, html, cookieId, setCookie, variantId: Number(variant.id) };
}
// Owner preview of a draft (any status), optionally as a creator. Records no view. Behind the admin cookie at the route.
async function preview(system, { funnelId, variantId, creatorId = null, extra = {} }) {
  const db = system.pool;
  const v = await variantIn(db, funnelId, variantId) || fail(404);
  const funnel = await first(db, 'SELECT * FROM funnels WHERE id=$1', [v.funnel_id]);
  const steps = await rows(db, 'SELECT * FROM funnel_steps WHERE funnel_id=$1 AND deleted_at IS NULL ORDER BY position', [funnel.id]);
  const c = creatorId ? await first(db, 'SELECT display_name FROM creators WHERE id=$1', [ID(creatorId) || fail(404)]) || fail(404) : null;
  if (c) await audit(db, 'funnel preview as creator', funnel.id, creatorId);
  return blocks.render(v.draft, ctxFor(funnel, steps.find(s => String(s.id) === String(v.step_id)), steps, v.id,
    { ...extra, noindex: true, creatorName: c ? system.privacy.decrypt(c.display_name, 'creators.display_name') : null, settings: await settingsOf(db) }));
}

// ---------- Registration (spec 2.6) ----------
// Handler for POST /f/:slug/:step/register. The route runs submissionGuard (honeypot and rate limit) first, as /api/register does.
// registerFn defaults to store.register; packet 1 passes its workshop-aware function: (a, cookies, ip, { workshopId }) => { id, creator }.
// Returns { id, creator, next, joinCookie }; the route sets ca_join (HttpOnly, SameSite Lax, Path /f, 30 minutes) and 303s to next.
async function register(system, { slug: fSlug, step: sSlug, body = {}, cookies = {}, ip, registerFn, now = Date.now() }) {
  const db = system.pool;
  if (!SLUG.test(fSlug || '') || !SLUG.test(sSlug || '')) fail(404);
  const funnel = await first(db, "SELECT * FROM funnels WHERE slug=$1 AND status='published'", [fSlug]) || fail(404);
  const steps = await rows(db, 'SELECT * FROM funnel_steps WHERE funnel_id=$1 AND deleted_at IS NULL ORDER BY position', [funnel.id]);
  const step = steps.find(s => s.slug === sSlug) || fail(404);
  const variant = await first(db, `SELECT v.id,pv.content FROM funnel_variants v JOIN funnel_versions pv ON pv.id=v.published_version_id
    WHERE v.id=$1 AND v.step_id=$2 AND v.archived_at IS NULL`, [ID(body.variant_id) || fail(400), step.id]) || fail(400);
  const form = (variant.content.blocks || []).find(b => b.type === 'form') || fail(400);
  const workshopId = form.show_sessions ? ID(body.workshop_id) || fail(400, 'Choose a session.') : null;
  const a = cleanRegistration(body);
  if (!validRegistration(a)) fail(400, 'Please check your details and try again.');
  const run = registerFn || ((x, c, i) => (system.store || new Store(db, system.privacy, system.env)).register(x, c, i));
  const { id, creator } = await run(a, require('./link-click').withPageClick(cookies, body.cid, body.creator), ip, { workshopId: workshopId && Number(workshopId) });
  await transaction(db, async t => {
    await t.query('UPDATE registrations SET funnel_variant_id=$2 WHERE id=$1 AND funnel_variant_id IS NULL', [id, variant.id]);
    await audit(t, 'funnel registration', id, `variant ${variant.id}`);
  });
  const next = steps.find(s => s.position > step.position);
  // signSession always sets a 12 hour expiry; shifting `now` back makes it expire JOIN_MS from now.
  const joinCookie = signSession({ role: 'join', registrant: String(id), cid: CID.test(cookies.ca_cid || '') ? cookies.ca_cid : null }, system.env.HMAC_KEY, now - SESSION_MS + JOIN_MS);
  return { id: Number(id), creator: creator || null, next: next ? `/f/${funnel.slug}/${next.slug}` : null, joinCookie };
}
// Registration id named by a valid ca_join, bound to this browser's ca_cid when it had one. Null when forged, expired or for someone else.
function readJoin(env, value, cookies = {}, now = Date.now()) {
  const s = readSession(value, env.HMAC_KEY, now);
  if (s?.role !== 'join' || !ID(s.registrant)) return null;
  if (s.cid && s.cid !== cookies.ca_cid) return null;
  return Number(s.registrant);
}

// ---------- Per-creator tracked links (spec 2.7) ----------
const linkTargets = pool => rows(pool, "SELECT id,name,slug FROM funnels WHERE status='published' AND creators_can_link ORDER BY name,id");
// A creator may only point their own link at a published, linkable funnel. Blank clears it.
async function setLinkFunnel(pool, creatorId, linkId, funnelId) {
  await transaction(pool, async db => {
    const link = await first(db, 'SELECT id FROM creator_links WHERE id=$1 AND creator_id=$2 FOR UPDATE', [ID(linkId) || fail(404), ID(creatorId) || fail(404)]) || fail(404);
    const f = funnelId ? await first(db, "SELECT id FROM funnels WHERE id=$1 AND status='published' AND creators_can_link", [ID(funnelId) || fail(400)]) || fail(400, 'Pick a funnel from the list.') : null;
    await db.query('UPDATE creator_links SET funnel_id=$2 WHERE id=$1', [link.id, f?.id || null]);
    await audit(db, 'creator link funnel set', link.id, f?.id || 'default');
  });
}
// ---------- The workshop page (the default funnel) ----------
// The one page every creator link shows unless the link is pinned elsewhere. Read per request, so a publish, a rollback or a
// switch reaches every link on the next click. type_slug and format say whether creator pages (/j) can render it.
const master = db => first(db, `SELECT f.*,t.slug AS type_slug,(SELECT s.format FROM funnel_steps s WHERE s.funnel_id=f.id AND s.deleted_at IS NULL ORDER BY s.position LIMIT 1) AS format
  FROM funnels f LEFT JOIN workshop_types t ON t.id=f.workshop_type_id AND t.status='active' WHERE f.is_default AND f.status='published'`);
// Links that keep their own destination when the workshop page changes: an owner destination, or a funnel other than the workshop page.
const PINNED = "status<>'archived' AND (destination_url IS NOT NULL OR (funnel_id IS NOT NULL AND funnel_id IS DISTINCT FROM $1))";
const pinned = async (db, masterId) => (await first(db, `SELECT count(*)::int AS n FROM creator_links WHERE ${PINNED}`, [masterId])).n;
// One action: every pinned link follows the workshop page again. Each link's change is kept in config_changes.
async function unpin(pool, funnelId, actor = 'owner') {
  return transaction(pool, async db => {
    const m = await master(db);
    if (!m || String(m.id) !== String(ID(funnelId))) fail(409, 'Only the workshop page can take pinned links.');
    const links = require('./links'), list = await rows(db, `SELECT * FROM creator_links WHERE ${PINNED} ORDER BY id FOR UPDATE`, [m.id]);
    for (const l of list) {
      await db.query('UPDATE creator_links SET destination_url=NULL,funnel_id=NULL,updated_at=now() WHERE id=$1', [l.id]);
      await links.logChange(db, { entity: 'creator_link', id: l.id, ref: l.campaign, actor, before: { ...links.linkSnapshot(l), funnel_id: l.funnel_id && String(l.funnel_id) },
        after: { ...links.linkSnapshot({ ...l, destination_url: null }), funnel_id: null } });
    }
    await audit(db, 'links moved to workshop page', m.id, `${list.length} links by ${actor}`);
    return list.length;
  });
}
// What is live: the live version ids, sorted. The Roll back button posts it, so a second press or a stale page is refused.
const liveKey = async (db, funnelId) => (await rows(db, `SELECT v.published_version_id AS id FROM funnel_variants v JOIN funnel_steps s ON s.id=v.step_id AND s.deleted_at IS NULL
  WHERE s.funnel_id=$1 AND v.archived_at IS NULL AND v.published_version_id IS NOT NULL ORDER BY v.published_version_id`, [funnelId])).map(r => r.id).join(',');
// The variants the latest publish changed, each with the version before it. Every version one publish makes shares its
// published_at (one transaction), and a version already rolled back is skipped, so each press goes back one publish.
// A variant's first version has nothing before it, so it never decides which publish is the latest.
async function rollbackPlan(db, funnelId) {
  const versions = `SELECT pv.*,v.published_version_id AS live_id FROM funnel_versions pv JOIN funnel_variants v ON v.id=pv.variant_id AND v.archived_at IS NULL
    JOIN funnel_steps s ON s.id=v.step_id AND s.deleted_at IS NULL WHERE s.funnel_id=$1 AND pv.rolled_back_at IS NULL
    AND EXISTS (SELECT 1 FROM funnel_versions p WHERE p.variant_id=pv.variant_id AND p.id<pv.id AND p.rolled_back_at IS NULL)`;
  const latest = await rows(db, `SELECT * FROM (${versions}) x WHERE published_at=(SELECT max(published_at) FROM (${versions}) y) ORDER BY id`, [funnelId]), plan = [];
  for (const x of latest) {
    if (String(x.live_id) !== String(x.id)) continue;
    const prev = await first(db, 'SELECT id FROM funnel_versions WHERE variant_id=$1 AND id<$2 AND rolled_back_at IS NULL ORDER BY id DESC LIMIT 1', [x.variant_id, x.id]);
    if (prev) plan.push({ variant: x.variant_id, from: x.id, to: prev.id });
  }
  return plan;
}
// One action back: exactly the variants the latest publish changed go to the version before it. A draft still equal to what was
// rolled back is reset to the version now live, so the next publish does not put it back; a draft the owner has changed since is kept.
async function rollback(pool, funnelId, { live, by = 'owner' } = {}) {
  return transaction(pool, async db => {
    const f = await first(db, 'SELECT id FROM funnels WHERE id=$1 FOR UPDATE', [ID(funnelId) || fail(404)]) || fail(404);
    if (String(live ?? '') !== await liveKey(db, f.id)) fail(409, 'The page changed since you opened this screen. Reload it and try again.');
    const plan = await rollbackPlan(db, f.id);
    if (!plan.length) fail(409, 'There is no earlier version to go back to.');
    for (const m of plan) {
      // Only if the variant still shows what the plan saw: an html page publish takes no funnel lock, so it may have landed since.
      const moved = await db.query(`UPDATE funnel_variants SET published_version_id=$2,updated_at=now(),
        draft=CASE WHEN draft=(SELECT content FROM funnel_versions WHERE id=$3) THEN (SELECT content FROM funnel_versions WHERE id=$2) ELSE draft END WHERE id=$1 AND published_version_id=$3`, [m.variant, m.to, m.from]);
      if (!moved.rowCount) fail(409, 'The page changed since you opened this screen. Reload it and try again.');
      await db.query('UPDATE funnel_versions SET rolled_back_at=now() WHERE id=$1', [m.from]);
    }
    await audit(db, 'funnel rolled back', f.id, `${plan.map(m => `${m.variant}:${m.from}>${m.to}`).join(',')} by ${by}`);
    return plan.length;
  });
}
// Who changed the workshop page and when. Each action writes its own audit row once it has worked, so a refused one is not listed.
const HISTORY = ['default funnel set', 'funnel published', 'funnel rolled back', 'links moved to workshop page', 'page published'];
const history = pool => rows(pool, `SELECT a.ts,a.action,a.target,substring(a.detail from '(?:^| )by (.+)$') AS by,COALESCE(f.name,hf.name) AS name FROM admin_audit a
  LEFT JOIN funnels f ON a.action<>'page published' AND f.id::text=a.target
  LEFT JOIN funnel_steps s ON a.action='page published' AND s.id::text=a.target LEFT JOIN funnels hf ON hf.id=s.funnel_id
  WHERE a.action=ANY($1) ORDER BY a.ts DESC,a.id DESC LIMIT 20`, [HISTORY]);

// Where /c/:code sends a visitor after logging the click: the link's funnel, else the workshop page, else null (today's behaviour).
async function destination(pool, creatorId, campaign) {
  const r = await first(pool, `SELECT COALESCE(
      (SELECT f.slug FROM creator_links l JOIN funnels f ON f.id=l.funnel_id AND f.status='published' AND f.creators_can_link
        WHERE l.creator_id=$1 AND l.campaign=$2 AND l.archived_at IS NULL),
      (SELECT slug FROM funnels WHERE is_default AND status='published')) AS slug`, [creatorId, campaign || '']);
  return r?.slug ? `/f/${r.slug}` : null;
}

// ---------- Analytics (spec 2.8) ----------
// Per variant and per creator over portal.period ranges: views, unique visitors, registrations, rate (registrations / uniques,
// null when no visitors), attended, seats (seat payments whose buyer's latest registration before the payment came from the variant).
async function stats(pool, funnelId, range, now = new Date()) {
  const p = period(range, now);
  const f = await first(pool, 'SELECT id FROM funnels WHERE id=$1', [ID(funnelId) || fail(404)]) || fail(404);
  // byCreator: key on the credited creator (0 = no creator); else key on the variant.
  const q = byCreator => {
    const kv = byCreator ? 'COALESCE(w.creator_id,0)' : 'w.variant_id', kr = byCreator ? 'COALESCE(r.creator_id,0)' : 'r.funnel_variant_id';
    return rows(pool, `WITH vs AS (SELECT v.id,v.name,v.step_id,s.slug AS step_slug,s.position FROM funnel_variants v JOIN funnel_steps s ON s.id=v.step_id
        WHERE s.funnel_id=$1 AND s.deleted_at IS NULL),
      views AS (SELECT ${kv} AS g,count(*)::int AS views,count(DISTINCT w.cookie_id)::int AS uniques FROM funnel_views w JOIN vs ON vs.id=w.variant_id
        WHERE w.ts>=$2 AND w.ts<$3 GROUP BY 1),
      regs AS (SELECT ${kr} AS g,count(*)::int AS registrations,count(r.attended_at)::int AS attended FROM registrations r JOIN vs ON vs.id=r.funnel_variant_id
        WHERE r.ts>=$2 AND r.ts<$3 GROUP BY 1),
      seats AS (SELECT ${kr} AS g,count(*)::int AS seats FROM payments p
        JOIN LATERAL (SELECT * FROM registrations r2 WHERE r2.email_hmac=p.email_hmac AND r2.ts<=p.ts ORDER BY r2.ts DESC,r2.id DESC LIMIT 1) r ON true
        JOIN vs ON vs.id=r.funnel_variant_id WHERE p.status='seat' AND p.ts>=$2 AND p.ts<$3 GROUP BY 1),
      k AS (${byCreator ? 'SELECT g FROM views UNION SELECT g FROM regs UNION SELECT g FROM seats' : 'SELECT id AS g FROM vs'})
      SELECT k.g,vs.name,vs.step_id,vs.step_slug,vs.position,COALESCE(views.views,0) AS views,COALESCE(views.uniques,0) AS uniques,
        COALESCE(regs.registrations,0) AS registrations,COALESCE(regs.attended,0) AS attended,COALESCE(seats.seats,0) AS seats
      FROM k LEFT JOIN vs ON NOT $4 AND vs.id=k.g LEFT JOIN views ON views.g=k.g LEFT JOIN regs ON regs.g=k.g LEFT JOIN seats ON seats.g=k.g`,
    [f.id, p.since, p.until, byCreator]);
  };
  const rate = r => ({ ...r, rate: r.uniques ? r.registrations / r.uniques : null });
  const variants = (await q(false)).map(({ g, ...r }) => rate({ variant_id: Number(g), ...r }))
    .sort((a, b) => a.position - b.position || a.variant_id - b.variant_id);
  const creators = (await q(true)).map(({ g, name, step_id, step_slug, position, ...r }) => rate({ creator_id: Number(g) || null, ...r }))
    .sort((a, b) => b.registrations - a.registrations || b.views - a.views);
  return { range: p.range, since: p.since, until: p.until, variants, creators };
}

module.exports = {
  blocks, SLUG, JOIN_MS,
  create, update, setStatus, setDefault, list, get,
  addStep, moveStep, deleteStep,
  addVariant, setWeight, archiveVariant, declareWinner, saveDraft,
  publish, versions, restore,
  bucket, choose, visitorCreator, visitor, page, preview,
  register, readJoin,
  linkTargets, setLinkFunnel, destination,
  master, pinned, unpin, liveKey, rollbackPlan, rollback, history,
  stats
};
