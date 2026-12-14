// Workshop link templates. A partner link is /w/<template slug>/<partner code>
// and stores nothing: every click resolves the template's params against the custom values of that moment, so one
// change in the portal reaches every partner link on the next click. Credit stays on creator + cid (never a param).
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const { utm } = require('./input');
const cv = require('./custom-values');

// ---------- Engineering constants (spec 9) ----------
const MAX_PARAMS = 30, PARAM_VALUE_MAX = 500, URL_MAX = 2000, SAMPLES = 3;
const PARAM_KEY_RE = /^[A-Za-z0-9_.-]{1,40}$/, RESERVED = ['creator', 'cid'];
const COMPARE_ORIGIN = 'https://compare.invalid'; // only for before/after comparison; never shown or redirected to

// ---------- Validation ----------
function cleanParams(list, label = 'Parameters') {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) fail(400, `${label} must be a list.`);
  if (list.length > MAX_PARAMS) fail(400, `Up to ${MAX_PARAMS} parameters.`);
  const seen = new Set();
  return list.map(p => {
    const key = typeof p?.key === 'string' ? p.key.trim() : '', value = typeof p?.value === 'string' ? p.value.trim() : null;
    if (!PARAM_KEY_RE.test(key)) fail(400, `Parameter name "${String(key).slice(0, 40)}" may use letters, numbers, dot, dash and underscore, up to 40.`);
    if (RESERVED.includes(key)) fail(400, `${key} is set by the app on every click and cannot be a parameter.`);
    if (seen.has(key)) fail(400, `Parameter ${key} appears twice.`);
    seen.add(key);
    if (value === null || value.length > PARAM_VALUE_MAX) fail(400, `Parameter ${key} needs a value of ${PARAM_VALUE_MAX} characters or fewer.`);
    if (cv.SECRET_NAME.test(key)) fail(400, `Parameter ${key} looks like a credential. Secrets never go in links.`);
    cv.refuseSecret(`Parameter ${key}`, value);
    if (cv.strayTags(value)) fail(400, `Parameter ${key} has an unrecognised merge tag. Use {{custom_values.key}} with a lowercase key, and double quotes for a fallback.`);
    return { key, value };
  });
}
function cleanDestination(b) {
  if (b.destination === 'app') return { destination: 'app', destination_url: null };
  if (b.destination !== 'url') fail(400, 'Pick where the link lands: the app page or a fixed URL.');
  const s = typeof b.destination_url === 'string' ? b.destination_url.trim() : '';
  let u; try { u = new URL(s); } catch { fail(400, 'Destination URL is not a valid URL.'); }
  if (u.protocol !== 'https:' || u.username || u.password || /[\s{}]/.test(s) || s.length > 500) fail(400, 'Destination URL must be https, up to 500 characters, with no merge tags.');
  // The URL goes to every partner and every clicker: no credentials in it.
  cv.refuseSecret('Destination URL', s);
  for (const k of u.searchParams.keys()) if (cv.SECRET_NAME.test(k)) fail(400, `Destination URL parameter ${k} looks like a credential. Secrets never go in links.`);
  return { destination: 'url', destination_url: s };
}
async function checkParamRefs(db, params, workshopTypeId) {
  for (const p of params) await cv.checkRefs(db, p.value, { allow: ['custom_values', 'partner'], workshopTypeId });
}

// ---------- Resolution (3.4 steps 3 to 6) ----------
const linkUrl = (base, slug, code) => new URL(`/w/${slug}/${code}`, base).href;
const typeById = (ctx, id) => Object.values(ctx.types).find(t => t.id === String(id)) || null;
// "Workshop page" templates send people to the workshop page while one is set, so switching it moves every template link too.
function appUrl(base, type, funnels) {
  if (funnels?.master) return new URL(`/f/${funnels.master}`, base);
  if (!type) return new URL('/w', base);
  return funnels?.[type.id] ? new URL(`/f/${funnels[type.id]}`, base) : new URL(`/w?type=${type.slug}`, base);
}

// Pure. ctx from customValues.context/build. Returns { url, omitted, truncated, off }.
const sessionColumn = `(SELECT json_build_object('id',w.id::text,'starts_at',w.starts_at,'timezone',w.timezone,'title',w.title)
  FROM workshops w WHERE w.id=link_templates.session_id AND w.workshop_type_id=link_templates.workshop_type_id
  AND w.status IN ('draft','scheduled') AND w.starts_at>now()) AS session`;
function resolveWith(ctx, template, creator, { incoming = {}, clickId = null, override = null, base, funnels = {} } = {}) {
  if (!base) fail(500, 'PUBLIC_URL is not set.');
  const type = typeById(ctx, template.workshop_type_id);
  const off = template.status !== 'active' || !!override?.disabled;
  const dest = !off && template.destination === 'url' ? new URL(template.destination_url) : appUrl(base, type, funnels);
  if (type && template.session_id && !off) {
    ctx = {...ctx,types:{...ctx.types,[type.slug]:{...type,computed:cv.computedFor(template.session,type.locale)}}};
    if (template.destination === 'app' && !funnels?.master) {
      dest.pathname = '/w'; dest.searchParams.set('type',type.slug); dest.searchParams.set('session',template.session_id);
    }
  }
  const c = { ...ctx, typeSlug: type?.slug || null, partner: { code: creator.code } };
  const tracked = Object.entries(utm(incoming || {}));
  const finish = (url, extra) => {
    for (const [k, v] of tracked) url.searchParams.set(k, v);
    for (const [k, v] of extra) url.searchParams.set(k, v);
    for (const k of RESERVED) url.searchParams.delete(k);
    url.searchParams.append('creator', creator.slug || creator.code); // the link name, as /c sends (links.publicSlug)
    if (clickId != null) url.searchParams.append('cid', String(clickId));
    return url;
  };
  const omitted = [], extra = new Map();
  if (!off) {
    const merged = new Map();
    for (const p of [...(template.params || []), ...(override?.params || [])]) merged.set(p.key, p.value); // override replaces by key
    for (const [k, v] of merged) {
      const out = cv.render(v, c, 'query').out;
      if (out === '') omitted.push(k); else extra.set(k, out);
    }
  }
  let url = finish(new URL(dest.href), extra), truncated = false;
  if (url.href.length > URL_MAX) { url = finish(new URL(dest.href), []); truncated = true; }
  return { url: url.href, omitted, truncated, off };
}

// ---------- State for previews, counts and regenerate ----------
const parseRow = t => t && { ...t, id: String(t.id), workshop_type_id: String(t.workshop_type_id), params: t.params || [] };
async function funnelsByType(db) {
  if (!(await first(db, "SELECT to_regclass('funnels') AS t", []))?.t) return {};
  const r = await rows(db, "SELECT DISTINCT ON (workshop_type_id) workshop_type_id, slug FROM funnels WHERE status='published' AND workshop_type_id IS NOT NULL ORDER BY workshop_type_id, id");
  const master = await first(db, "SELECT slug FROM funnels WHERE is_default AND status='published'");
  return { ...Object.fromEntries(r.map(x => [String(x.workshop_type_id), x.slug])), ...(master ? { master: master.slug } : {}) };
}
async function loadState(db) {
  return {
    templates: (await rows(db, `SELECT *,${cv.REV},${sessionColumn} FROM link_templates ORDER BY id`)).map(parseRow),
    creators: await rows(db, "SELECT c.id::text AS id, c.code, (SELECT slug FROM creator_slugs g WHERE g.creator_id=c.id AND g.retired_at IS NULL) AS slug FROM creators c WHERE c.status='active' ORDER BY c.id"),
    overrides: (await rows(db, 'SELECT template_id::text AS template_id, creator_id::text AS creator_id, params, disabled FROM link_overrides')),
    funnels: await funnelsByType(db)
  };
}
const ovKey = (t, c) => `${t}:${c}`;
const ovMap = list => new Map(list.map(o => [ovKey(o.template_id, o.creator_id), o]));

// Apply a proposed change to a copy of the state and context. Nothing is written.
function patch(state, ctx, change) {
  let s = state, c = ctx;
  if (change.entity === 'custom_value') {
    const set = m => { const n = { ...m }; if (change.value === null || change.value === undefined) delete n[change.key]; else n[change.key] = change.value; return n; };
    if (change.workshopTypeId) {
      const t = typeById(ctx, change.workshopTypeId);
      if (t) c = { ...ctx, types: { ...ctx.types, [t.slug]: { ...t, owner: set(t.owner) } } };
    } else c = { ...ctx, global: set(ctx.global) };
  } else if (change.entity === 'link_template') {
    const fields = Object.fromEntries(['workshop_type_id', 'params', 'destination', 'destination_url', 'status', 'name'].filter(k => k in change).map(k => [k, change[k]]));
    if (fields.workshop_type_id) fields.workshop_type_id = String(fields.workshop_type_id);
    const exists = s.templates.some(t => t.id === String(change.id));
    s = { ...s, templates: exists ? s.templates.map(t => t.id === String(change.id) ? { ...t, ...fields } : t)
      : [...s.templates, { id: 'new', slug: change.slug || 'new', status: 'active', params: [], ...fields }] };
  } else if (change.entity === 'link_override') {
    const rest = s.overrides.filter(o => ovKey(o.template_id, o.creator_id) !== ovKey(change.templateId, change.creatorId));
    s = { ...s, overrides: [...rest, { template_id: String(change.templateId), creator_id: String(change.creatorId), params: change.params || [], disabled: !!change.disabled }] };
  } else fail(400, 'Unknown change.');
  return { state: s, ctx: c };
}

function diff(before, after, base, filter = () => true) {
  const ob = ovMap(before.state.overrides), oa = ovMap(after.state.overrides), samples = [];
  let count = 0;
  for (const ta of after.state.templates) {
    const tb = before.state.templates.find(t => t.id === ta.id);
    if (!filter(ta) || ta.status !== 'active' && tb?.status !== 'active') continue;
    for (const c of after.state.creators) {
      const k = ovKey(ta.id, c.id);
      if (oa.get(k)?.disabled && ob.get(k)?.disabled) continue; // disabled before and after: nothing changes for that partner
      const b = tb ? resolveWith(before.ctx, tb, c, { override: ob.get(k), base, funnels: before.state.funnels }).url : null;
      const a = resolveWith(after.ctx, ta, c, { override: oa.get(k), base, funnels: after.state.funnels }).url;
      if (a === b) continue;
      count++;
      if (samples.length < SAMPLES) samples.push({ template: ta.slug, code: c.code, before: b, after: a });
    }
  }
  return { count, samples };
}

// Problems a set of templates has now (3.6): missing values, length, disabled overrides, archived types, no session.
function problemsOf(state, ctx, ids = null) {
  const out = [], ov = ovMap(state.overrides);
  for (const t of state.templates) {
    if (t.status !== 'active' || (ids && !ids.map(String).includes(t.id))) continue;
    const type = typeById(ctx, t.workshop_type_id);
    if (!type || type.status !== 'active') out.push({ template: t.slug, problem: 'workshop type archived' });
    if (type && !type.computed.next_session_id) out.push({ template: t.slug, problem: 'no upcoming session' });
    const missing = new Map();
    let long = 0, disabled = 0;
    for (const c of state.creators) {
      const o = ov.get(ovKey(t.id, c.id));
      if (o?.disabled) { disabled++; continue; }
      const r = resolveWith(ctx, t, c, { override: o, base: COMPARE_ORIGIN, funnels: state.funnels });
      for (const k of r.omitted) missing.set(k, (missing.get(k) || 0) + 1);
      if (r.truncated) long++;
    }
    for (const [key, partners] of missing) out.push({ template: t.slug, problem: 'missing value', key, partners });
    if (long) out.push({ template: t.slug, problem: 'over length, sent with tracking only', partners: long });
    if (disabled) out.push({ template: t.slug, problem: 'disabled for some partners', partners: disabled });
  }
  return out;
}

// Number of partner links whose resolved URL a change would alter. Runs inside the writer's transaction.
async function affected(db, change) {
  const state = await loadState(db), ctx = await cv.build(db);
  return diff({ state, ctx }, patch(state, ctx, change), COMPARE_ORIGIN).count;
}
// Same count for a change patch() cannot model (a locale, a session moving type): read, run the write, read again.
// Must run inside the writer's transaction so the second read sees the write.
async function affectedBy(db, write) {
  const before = { state: await loadState(db), ctx: await cv.build(db) };
  await write();
  return diff(before, { state: await loadState(db), ctx: await cv.build(db) }, COMPARE_ORIGIN).count;
}

// Section 6 step 1. change: { entity: 'custom_value', id? | workshopTypeId+key, value } | { entity: 'link_template', id, ...fields }
// | { entity: 'link_override', templateId, creatorId, params, disabled }.
async function preview(pool, change, { base } = {}) {
  if (!base) fail(500, 'PUBLIC_URL is not set.');
  let rev = null;
  if (change.entity === 'custom_value' && change.id) {
    const v = await first(pool, `SELECT key,workshop_type_id,${cv.REV} FROM custom_values WHERE id=$1`, [change.id]) || fail(404);
    change = { ...change, key: v.key, workshopTypeId: v.workshop_type_id }; rev = v.rev;
  } else if (change.entity === 'custom_value') change = { ...change, key: change.key || cv.keyFrom(change.name) };
  if (change.entity === 'link_template' && change.id) rev = (await first(pool, `SELECT ${cv.REV} FROM link_templates WHERE id=$1`, [change.id]) || fail(404)).rev;
  if (change.entity === 'link_template' && change.params) change = { ...change, params: cleanParams(change.params) };
  if (change.entity === 'link_override') {
    change = { ...change, params: cleanParams(change.params) };
    rev = (await first(pool, `SELECT ${cv.REV} FROM link_overrides WHERE template_id=$1 AND creator_id=$2`, [change.templateId, change.creatorId]))?.rev || null;
  }
  const state = await loadState(pool), ctx = await cv.build(pool), after = patch(state, ctx, change);
  const { count, samples } = diff({ state, ctx }, after, base);
  const had = new Set(problemsOf(state, ctx).map(x => JSON.stringify(x)));
  const problems = problemsOf(after.state, after.ctx).filter(x => !had.has(JSON.stringify(x))); // only what this change causes
  // Pages, messages and templates whose text a value change alters (spec 6 step 1).
  const usages = change.entity === 'custom_value' ? await cv.valueUsages(pool, change.key, change.workshopTypeId || null) : [];
  return { count, samples, problems, usages, rev };
}

// ---------- CRUD ----------
async function list(db) {
  const r = await rows(db, `SELECT t.*, w.name AS workshop_type, w.slug AS workshop_type_slug, jsonb_array_length(t.params) AS param_count,
      (SELECT count(*)::int FROM creators WHERE status='active') AS partner_links,
      (SELECT count(*)::int FROM counted_clicks k WHERE k.link_template_id=t.id AND k.ts >= $1) AS clicks_30d,
      (extract(epoch from t.updated_at)*1000000)::bigint::text AS rev
    FROM link_templates t JOIN workshop_types w ON w.id=t.workshop_type_id ORDER BY t.status, t.name, t.id`, [require('./metrics').window(30).since]);
  return r.map(t => ({ ...t, partner_links: t.status === 'active' ? t.partner_links : 0 }));
}
const get = async (db, id) => parseRow(await first(db, `SELECT *,${cv.REV} FROM link_templates WHERE id=$1`, [id]));
const bySlug = async (db, slug) => cv.SLUG_RE.test(String(slug)) ? parseRow(await first(db, `SELECT *,${sessionColumn} FROM link_templates WHERE slug=$1`, [slug])) : null;

// b: { id?, name, slug (create only), workshop_type_id (create only; use reassign after), destination, destination_url, params }.
async function save(pool, b, { actor = 'owner', rev } = {}) {
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name || name.length > 120) fail(400, 'Name is required, up to 120 characters.');
  const dest = cleanDestination(b), params = cleanParams(b.params);
  return transaction(pool, async db => {
    const cur = b.id ? parseRow(await first(db, `SELECT *,${cv.REV} FROM link_templates WHERE id=$1 FOR UPDATE`, [b.id])) || fail(404) : null;
    if (cur) cv.checkRev(cur, rev);
    const typeId = cur ? cur.workshop_type_id : b.workshop_type_id;
    const type = await first(db, 'SELECT * FROM workshop_types WHERE id=$1 FOR SHARE', [typeId || null]); // waits out a concurrent archive
    if (!type || (!cur && type.status !== 'active')) fail(400, 'Pick an active workshop type.');
    await checkParamRefs(db, params, type.id);
    let r, affectedN;
    if (cur) {
      affectedN = await affected(db, { entity: 'link_template', id: cur.id, name, ...dest, params });
      r = await first(db, 'UPDATE link_templates SET name=$2,destination=$3,destination_url=$4,params=$5,updated_at=now() WHERE id=$1 RETURNING *',
        [cur.id, name, dest.destination, dest.destination_url, JSON.stringify(params)]);
    } else {
      const slug = typeof b.slug === 'string' ? b.slug.trim() : '';
      if (!cv.SLUG_RE.test(slug)) fail(400, 'Slug must be lowercase letters, numbers and single hyphens, up to 40 characters.');
      if (await first(db, 'SELECT 1 AS x FROM link_templates WHERE slug=$1', [slug])) fail(400, `Slug ${slug} is taken.`);
      affectedN = Number((await first(db, "SELECT count(*) AS n FROM creators WHERE status='active'")).n);
      r = await first(db, 'INSERT INTO link_templates(slug,name,workshop_type_id,destination,destination_url,params) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',
        [slug, name, type.id, dest.destination, dest.destination_url, JSON.stringify(params)]);
    }
    const pick = t => t && { name: t.name, destination: t.destination, destination_url: t.destination_url, params: t.params };
    await cv.logChange(db, { entity: 'link_template', id: r.id, ref: r.slug, before: pick(cur), after: pick({ ...r, params }), affected: affectedN, actor });
    await cv.audit(db, cur ? 'link template update' : 'link template create', r.slug, `${affectedN} partner links affected`);
    return { ...parseRow(r), affected_links: affectedN };
  });
}

async function archive(pool, id, { actor = 'owner', rev } = {}) {
  return transaction(pool, async db => {
    const cur = await first(db, `SELECT *,${cv.REV} FROM link_templates WHERE id=$1 FOR UPDATE`, [id]) || fail(404);
    cv.checkRev(cur, rev);
    const n = await affected(db, { entity: 'link_template', id: cur.id, status: 'archived' });
    await db.query("UPDATE link_templates SET status='archived',updated_at=now() WHERE id=$1", [id]);
    await cv.logChange(db, { entity: 'link_template', id, ref: cur.slug, before: { status: cur.status }, after: { status: 'archived' }, affected: n, actor });
    await cv.audit(db, 'link template archive', cur.slug, `${n} partner links affected, posted links now land on the workshop type page`);
    return { affected_links: n };
  });
}

// Section 3.5. Only workshop_type_id changes; every partner link follows on the next click.
async function reassign(pool, id, workshopTypeId, rev, { actor = 'owner' } = {}) {
  return transaction(pool, async db => {
    const cur = parseRow(await first(db, `SELECT *,${cv.REV} FROM link_templates WHERE id=$1 FOR UPDATE`, [id])) || fail(404);
    cv.checkRev(cur, rev);
    const type = await first(db, 'SELECT * FROM workshop_types WHERE id=$1 FOR SHARE', [workshopTypeId || null]); // waits out a concurrent archive
    if (type?.status !== 'active') fail(400, 'Pick an active workshop type.');
    await checkParamRefs(db, cur.params, type.id);
    // Override params follow the same rule as template params, or those partners silently lose them after the move.
    for (const o of await rows(db, 'SELECT o.params, c.code FROM link_overrides o JOIN creators c ON c.id=o.creator_id WHERE o.template_id=$1 ORDER BY c.code', [cur.id])) {
      try { await checkParamRefs(db, o.params || [], type.id); } catch (e) { fail(e.status || 400, `Partner ${o.code} override: ${e.publicMessage || 'invalid'} Fix that override first.`); }
    }
    const n = await affected(db, { entity: 'link_template', id: cur.id, workshop_type_id: type.id });
    await db.query('UPDATE link_templates SET workshop_type_id=$2,updated_at=now() WHERE id=$1', [cur.id, type.id]);
    await cv.logChange(db, { entity: 'link_template', id: cur.id, ref: cur.slug, before: { workshop_type_id: cur.workshop_type_id }, after: { workshop_type_id: String(type.id) }, affected: n, actor });
    await cv.audit(db, 'link template reassign', cur.slug, `to ${type.slug}, ${n} partner links affected`);
    return { affected_links: n };
  });
}

// Per-partner params (replace by key or add) and the disabled flag (3.3).
async function override(pool, templateId, creatorId, b, { actor = 'owner', rev } = {}) {
  const params = cleanParams(b.params), disabled = b.disabled === true || b.disabled === 'on';
  return transaction(pool, async db => {
    const t = await first(db, 'SELECT * FROM link_templates WHERE id=$1', [templateId]) || fail(404);
    const c = await first(db, 'SELECT id,code FROM creators WHERE id=$1', [creatorId]) || fail(404);
    const cur = await first(db, `SELECT *,${cv.REV} FROM link_overrides WHERE template_id=$1 AND creator_id=$2 FOR UPDATE`, [t.id, c.id]);
    if (cur) cv.checkRev(cur, rev);
    await checkParamRefs(db, params, t.workshop_type_id);
    const n = await affected(db, { entity: 'link_override', templateId: t.id, creatorId: c.id, params, disabled });
    await db.query(`INSERT INTO link_overrides(template_id,creator_id,params,disabled) VALUES($1,$2,$3,$4)
      ON CONFLICT (template_id,creator_id) DO UPDATE SET params=EXCLUDED.params, disabled=EXCLUDED.disabled, updated_at=now()`, [t.id, c.id, JSON.stringify(params), disabled]);
    await cv.logChange(db, { entity: 'link_override', id: t.id, ref: `${t.slug}/${c.code}`, before: cur && { params: cur.params, disabled: cur.disabled },
      after: { params, disabled }, affected: n, actor });
    await cv.audit(db, 'link override save', `${t.slug}/${c.code}`, disabled ? 'disabled' : `${params.length} params`);
  });
}

// For GET /w/:t/:code. Context is the cached one (5.3); template and override are read fresh per click.
async function resolve(pool, template, creator, { incoming = {}, clickId = null, override: ov, base } = {}) {
  const ctx = await cv.context(pool, { workshopTypeId: template.workshop_type_id });
  if (ov === undefined) ov = await first(pool, 'SELECT params, disabled FROM link_overrides WHERE template_id=$1 AND creator_id=$2', [template.id, creator.id]);
  return resolveWith(ctx, template, { ...creator, slug: await require('./links').publicSlug(pool, creator) }, { incoming, clickId, override: ov, base, funnels: await funnelsByType(pool) });
}

// Section 3.6. Logs no clicks. Writes checked_at and one audit row.
async function regenerate(pool, ids = null, { actor = 'owner' } = {}) {
  const state = await loadState(pool), ctx = await cv.build(pool);
  const problems = problemsOf(state, ctx, ids);
  const checked = state.templates.filter(t => t.status === 'active' && (!ids || ids.map(String).includes(t.id))).map(t => t.id);
  await transaction(pool, async db => {
    await db.query('UPDATE link_templates SET checked_at=now() WHERE id = ANY($1::bigint[])', [checked]);
    await cv.audit(db, 'link templates regenerate', ids ? checked.join(',') : 'all', `${checked.length} templates, ${problems.length} problems, by ${actor}`);
  });
  return problems;
}

// Partner hub rows (3.3). Never params or overrides.
async function partnerLinks(pool, creatorId, { base } = {}) {
  const c = await first(pool, "SELECT id,code FROM creators WHERE id=$1 AND status='active'", [creatorId]);
  if (!c) return [];
  // The creator's link name, as on every other screen; /w/<template>/ still resolves retired names and the old code.
  const ctx = await cv.context(pool), name = await require('./links').publicSlug(pool, c);
  return (await rows(pool, `SELECT id,slug,name,session_id,workshop_type_id,${sessionColumn} FROM link_templates WHERE status='active' ORDER BY name,id`)).map(t => {
    const type = typeById(ctx, t.workshop_type_id);
    return { template: t.name, workshop_type: type?.name || '', next_session_date: (t.session_id ? cv.computedFor(t.session,type?.locale) : type?.computed)?.next_session_date || null, url: linkUrl(base, t.slug, name) };
  });
}

// Owner CSV: partner code, display name, template, link. Audited. Cells guarded against spreadsheet formulas.
const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
// display_name is stored encrypted (creators.display_name), so the caller passes privacy.
async function exportCsv(pool, privacy, templateIds = null, { base, actor = 'owner' } = {}) {
  if (!base) fail(500, 'PUBLIC_URL is not set.');
  const ts = await rows(pool, "SELECT id,slug,name FROM link_templates WHERE status='active' AND ($1::bigint[] IS NULL OR id = ANY($1::bigint[])) ORDER BY name,id", [templateIds]);
  const cs = await rows(pool, "SELECT code,display_name FROM creators WHERE status='active' ORDER BY code");
  const lines = [['partner_code', 'partner_name', 'template', 'link'].join(',')];
  for (const c of cs) for (const t of ts) lines.push([c.code, privacy.decrypt(c.display_name, 'creators.display_name'), t.name, linkUrl(base, t.slug, c.code)].map(cell).join(','));
  await cv.audit(pool, 'link templates export', ts.map(t => t.slug).join(',') || 'none', `${lines.length - 1} rows, by ${actor}`);
  return lines.join('\n') + '\n';
}

module.exports = {
  MAX_PARAMS, PARAM_VALUE_MAX, URL_MAX, RESERVED,
  cleanParams, linkUrl, resolveWith, resolve, affected, affectedBy, preview, list, get, bySlug, save, archive, reassign, override, regenerate, partnerLinks, exportCsv
};
