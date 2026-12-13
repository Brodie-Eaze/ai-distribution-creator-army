// Custom values, custom fields and workshop types (research/custom-values-spec.md sections 1, 2, 4, 5, 6).
// GHL model: nothing is pushed. Text holds tags like {{custom_values.workshop_date}} and every surface fills them in
// at the moment it is served or sent, through render(). One merge engine for every surface.
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const { escape } = require('./views');
const { validEmail } = require('./input');

// ---------- Engineering constants (spec 9) ----------
const VALUE_MAX = 5000, KEY_MAX = 60, FALLBACK_MAX = 200, NAME_MAX = 120, CACHE_TTL_MS = 5000, FOLDER_STEP = 50;
const DATE_STYLE = 'long', TIME_STYLE = 'short'; // Intl styles used only when the owner sets a display_locale
const CHANNEL = 'ca_config';
const KEY_RE = /^[a-z0-9_]{1,60}$/, SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/, QUERY_KEY_RE = /^[A-Za-z0-9_.-]{1,60}$/;
const NAMESPACES = ['custom_values', 'contact', 'registration', 'partner'];
// Object.prototype names: never keys, query keys or lookups (a tag {{custom_values.constructor}} must not read Object).
const RESERVED_KEYS = ['constructor', 'prototype', '__proto__'];
const own = (o, k) => o != null && Object.hasOwn(o, k) ? o[k] : undefined;
const COMPUTED = ['next_session_id', 'next_session_starts_at', 'next_session_date', 'next_session_time', 'next_session_timezone', 'next_session_title',
  'next_session_weekday', 'next_session_date_long', 'next_session_times', 'next_session_google_calendar_url', 'next_session_outlook_url', 'next_session_ics_url', 'next_session_countdown_iso'];

// One regex, one pass (5.2). Namespace is case sensitive, so {{Custom_Values.k}} is left as literal text.
// {{opportunity.<key>}} is GHL's name for what we call a registration (spec 2.1) and resolves as {{registration.<key>}}.
const TAG = /\{\{\s*(custom_values|contact|registration|opportunity|partner)\.([a-z0-9_-]+(?:\.[a-z0-9_]+)?)\s*(?:\|\s*"([^"{}]{0,200})"\s*)?\}\}/g;
// GHL standard contact fields, read from the contact record in the same {{contact.*}} namespace as custom fields (CF 7, LP 1.2).
const CONTACT_BUILTINS = ['first_name', 'last_name', 'name', 'full_name', 'email', 'phone', 'phone_raw'];

// Values and keys that look like credentials are refused: custom values end up on public pages and in URLs.
const SECRET_NAME = /(secret|password|passwd|api[_ -]?key|private[_ -]?key|access[_ -]?token|auth[_ -]?token|bearer)/i;
const SECRET_VALUE = [
  /\b[sr]k_(live|test)_[A-Za-z0-9]{8,}/, /\bwhsec_[A-Za-z0-9]{8,}/, /\bgh[pousr]_[A-Za-z0-9]{20,}/, /\bgithub_pat_\w{20,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/, /\bAKIA[0-9A-Z]{16}\b/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/,
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}/, /\bpit-[0-9a-f]{8}-[0-9a-f]{4}-/i, /\bAIza[0-9A-Za-z_-]{35}\b/,
  /[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i, /\b(password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\s*[:=]/i
];
const looksSecret = v => SECRET_VALUE.some(re => re.test(String(v)));
function refuseSecret(label, ...texts) {
  for (const t of texts) if (looksSecret(t)) fail(400, `${label} looks like a password, key or token. Secrets cannot be stored here; use Integrations.`);
}

// ---------- Keys and tags ----------
function keyFrom(name) {
  const key = String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, KEY_MAX).replace(/_+$/, '');
  if (!key) fail(400, 'The name needs at least one letter or number.');
  if (RESERVED_KEYS.includes(key)) fail(400, `${key} is a reserved word. Pick another name.`);
  return key;
}

function parse(text) {
  const out = [];
  for (const m of String(text ?? '').matchAll(TAG)) {
    const [raw, nsRaw, path, fallback] = m, parts = path.split('.'), ns = nsRaw === 'opportunity' ? 'registration' : nsRaw;
    const typed = ns === 'custom_values' && parts.length === 2;
    const tag = { ns, type: typed ? parts[0] : null, key: typed ? parts[1] : path, fallback: fallback ?? null, raw };
    if ((typed && !SLUG_RE.test(tag.type)) || !KEY_RE.test(tag.key) || (ns !== 'custom_values' && parts.length > 1)) continue;
    out.push(tag);
  }
  return out;
}

const present = v => v !== undefined && v !== null && v !== '';
// Resolution order (4): computed, the type's owner value, global, then the caller's fallback.
function lookup(ctx, tag) {
  if (tag.ns === 'partner') return tag.key === 'code' ? ctx.partner?.code : undefined;
  if (tag.ns === 'contact' || tag.ns === 'registration') return own(ctx[tag.ns], tag.key);
  const t = own(ctx.types, tag.type || ctx.typeSlug);
  if (tag.type && !t) return undefined;
  for (const layer of [t?.computed, t?.owner, ctx.global]) if (present(own(layer, tag.key))) return layer[tag.key];
  return undefined;
}

const MODES = {
  html: escape,
  text: v => v,
  subject: v => v.replace(/[\x00-\x1f\x7f]/g, ''),
  query: v => v, // caller sets it with URLSearchParams.set, which encodes exactly once. Never pre-encode.
  url: v => encodeURIComponent(v), // only for callers concatenating a URL string by hand
  json: v => JSON.stringify(v)
};

// Pure. Third argument is a mode name or { escape: mode }. Returns { out, missing }, missing listing tags with no
// value and no fallback (as 'custom_values.key', 'custom_values.slug.key', 'contact.key' ...).
function render(text, ctx = {}, opts = 'text') {
  const mode = typeof opts === 'string' ? opts : opts?.escape || 'text';
  const esc = MODES[mode] || fail(500, `Unknown render mode ${mode}`);
  const missing = [];
  const out = String(text ?? '').replace(TAG, raw => {
    const tag = parse(raw)[0];
    if (!tag) return raw;
    const v = lookup(ctx, tag);
    if (present(v)) return esc(String(v));
    if (tag.fallback !== null) return esc(tag.fallback);
    missing.push(`${tag.ns}.${tag.type ? tag.type + '.' : ''}${tag.key}`);
    return mode === 'json' ? '""' : '';
  });
  return { out, missing };
}
// True when text still holds '{{' once every valid tag is taken out: a mistyped tag such as {{custom_values.Date}} or
// {{custom_values.k | 'x'}} would otherwise go out as literal text.
const strayTags = text => /\{\{/.test(String(text ?? '').replace(TAG, raw => parse(raw).length ? '' : raw));

// ---------- Computed next session (1.4) ----------
function localParts(date, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(date).map(x => [x.type, x.value]));
  return p;
}
function computedFor(session, locale) {
  if (!session) return {};
  const at = new Date(session.starts_at), tz = session.timezone, p = localParts(at, tz);
  const off = Math.round((Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at / 1000) * 1000) / 60000);
  const hhmm = m => `${String(Math.floor(Math.abs(m) / 60)).padStart(2, '0')}:${String(Math.abs(m) % 60).padStart(2, '0')}`;
  return {
    next_session_id: String(session.id),
    next_session_starts_at: `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${off < 0 ? '-' : '+'}${hhmm(off)}`,
    next_session_date: locale ? new Intl.DateTimeFormat(locale, { timeZone: tz, dateStyle: DATE_STYLE }).format(at) : `${p.year}-${p.month}-${p.day}`,
    next_session_time: locale ? new Intl.DateTimeFormat(locale, { timeZone: tz, timeStyle: TIME_STYLE }).format(at) : `${p.hour}:${p.minute}`,
    next_session_timezone: tz,
    next_session_title: session.title,
    ...require('./workshop-dates').values(session)
  };
}

// ---------- Context and cache (5.3) ----------
// One cache per pool, so two pools in one test behave like two replicas.
const caches = new WeakMap();
const cacheOf = pool => { let c = caches.get(pool); if (!c) caches.set(pool, c = new Map()); return c; };

async function loadGlobal(db) {
  return Object.fromEntries((await rows(db, "SELECT key,value FROM custom_values WHERE scope='global'")).map(r => [r.key, r.value]));
}
async function loadTypes(db, now) {
  const types = await rows(db, 'SELECT id,slug,name,display_locale,status FROM workshop_types ORDER BY id');
  const owner = await rows(db, "SELECT workshop_type_id,key,value FROM custom_values WHERE scope='workshop_type'");
  const next = await rows(db, `SELECT DISTINCT ON (workshop_type_id) id,workshop_type_id,starts_at,timezone,title,duration_minutes,display_zones,ics_sequence,updated_at FROM workshops
    WHERE workshop_type_id IS NOT NULL AND status='scheduled' AND starts_at > $1 ORDER BY workshop_type_id, starts_at, id`, [new Date(now)]);
  return Object.fromEntries(types.map(t => {
    const s = next.find(n => String(n.workshop_type_id) === String(t.id));
    return [t.slug, { id: String(t.id), slug: t.slug, name: t.name, status: t.status, locale: t.display_locale,
      owner: Object.fromEntries(owner.filter(o => String(o.workshop_type_id) === String(t.id)).map(o => [o.key, o.value])),
      computed: computedFor(s, t.display_locale), rollsAt: s ? new Date(s.starts_at).getTime() : Infinity }];
  }));
}
// Fresh build, no cache. Used inside transactions and by previews.
async function build(db, { workshopTypeId = null, now = Date.now() } = {}) {
  const global = await loadGlobal(db), types = await loadTypes(db, now);
  return shape(global, types, workshopTypeId);
}
function shape(global, types, workshopTypeId) {
  const typeSlug = workshopTypeId == null ? null : Object.values(types).find(t => t.id === String(workshopTypeId))?.slug || null;
  return { global, types, typeSlug, partner: {}, contact: {}, registration: {} };
}
// Cached. Entry life is the TTL or the next session start, whichever is sooner, so "next session" rolls on time.
async function context(pool, { workshopTypeId = null, now = Date.now() } = {}) {
  const cache = cacheOf(pool);
  const get = async (scope, load, life) => {
    const hit = cache.get(scope);
    if (hit && hit.exp > now) return hit.data;
    const data = await load();
    cache.set(scope, { data, exp: Math.min(now + CACHE_TTL_MS, life(data)) });
    return data;
  };
  const global = await get('global', () => loadGlobal(pool), () => Infinity);
  const types = await get('types', () => loadTypes(pool, now), d => Math.min(...Object.values(d).map(t => t.rollsAt), Infinity));
  return shape(global, types, workshopTypeId);
}
// Scope names: 'global' (or 'all') drops everything; anything else drops the type layer.
function invalidate(pool, scope = 'global') {
  const cache = cacheOf(pool);
  if (scope === 'global' || scope === 'all') cache.clear(); else cache.delete('types');
}
const notify = (db, scope) => db.query('SELECT pg_notify($1,$2)', [CHANNEL, scope]);

// One LISTEN client per process (lib/runtime.js wires it). Lost connection: clear everything and reconnect.
function listen(pool, { retryMs = 2000 } = {}) {
  let client = null, stopped = false, timer = null;
  const connect = async () => {
    if (stopped) return;
    try {
      client = await pool.connect();
      client.on('notification', m => { if (m.channel === CHANNEL) invalidate(pool, m.payload); });
      client.on('error', drop);
      await client.query(`LISTEN ${CHANNEL}`);
    } catch (e) { drop(e); }
  };
  const drop = e => {
    invalidate(pool, 'all');
    if (client) { try { client.release(e || true); } catch { /* already released */ } client = null; }
    if (!stopped) timer = setTimeout(connect, retryMs);
  };
  const ready = connect();
  return { ready, async stop() { stopped = true; clearTimeout(timer); if (client) { const c = client; client = null; await c.query(`UNLISTEN ${CHANNEL}`).catch(() => {}); c.release(); } } };
}

// ---------- Save time reference check (1.6) ----------
async function checkRefs(db, text, { allow = ['custom_values'], workshopTypeId = null } = {}) {
  const tags = parse(text);
  if (!tags.length) return;
  const ctx = await build(db, { workshopTypeId });
  const fields = tags.some(t => t.ns === 'contact' || t.ns === 'registration')
    ? new Set((await rows(db, 'SELECT model,key FROM custom_fields WHERE deleted_at IS NULL')).map(f => `${f.model}.${f.key}`)) : new Set();
  for (const t of tags) {
    if (!allow.includes(t.ns)) fail(400, `{{${t.ns}.*}} cannot be used here.`);
    const name = `${t.ns}.${t.type ? t.type + '.' : ''}${t.key}`;
    let known;
    if (t.ns === 'partner') known = t.key === 'code';
    else if (t.ns !== 'custom_values') known = fields.has(`${t.ns}.${t.key}`) || (t.ns === 'contact' && CONTACT_BUILTINS.includes(t.key));
    else {
      const type = own(ctx.types, t.type || ctx.typeSlug);
      known = (t.type ? !!type : true) && (Object.hasOwn(ctx.global || {}, t.key) || (type && (Object.hasOwn(type.owner, t.key) || COMPUTED.includes(t.key))));
    }
    if (!known) fail(400, `Unknown merge field ${name}. Create it first.`);
  }
}

// ---------- Usage scan (6) ----------
// shortcut: regex scan over owner-sized tables per call; add a custom_value_refs table when any reaches tens of thousands of rows.
// Workflow drafts and published versions are scanned too (notify_owner text, inline bodies, webhook customData).
// refs: one ref or a list. onlyTypes / skipTypes limit the type-bound content (link templates, their overrides,
// funnels) to, or away from, those workshop type ids. Message templates carry no type, so they are always scanned.
async function usages(db, refs, { onlyTypes = null, skipTypes = [] } = {}) {
  const list = [refs].flat();
  if (!list.length) return [];
  const r = `(?:${list.map(x => String(x).replace(/[.]/g, '\\.')).join('|')})`;
  const re = `\\{\\{\\s*${r}\\s*(\\||\\}\\})|"field_key"\\s*:\\s*"${r}"`;
  const bound = col => `($2::bigint[] IS NULL OR ${col} = ANY($2)) AND NOT coalesce(${col} = ANY($3::bigint[]), false)`;
  const tv = [re, onlyTypes && onlyTypes.map(String), skipTypes.map(String)];
  const has = async t => !!(await first(db, 'SELECT to_regclass($1) AS t', [t]))?.t;
  const out = [];
  out.push(...(await rows(db, `SELECT 'message template' AS kind, id, name FROM message_templates
    WHERE deleted_at IS NULL AND (coalesce(subject,'') ~ $1 OR body ~ $1)`, [re])));
  if (await has('funnel_variants')) out.push(...(await rows(db, `SELECT DISTINCT 'funnel' AS kind, f.id, f.name FROM funnels f
    JOIN funnel_steps s ON s.funnel_id=f.id JOIN funnel_variants v ON v.step_id=s.id LEFT JOIN funnel_versions p ON p.id=v.published_version_id
    WHERE f.status <> 'archived' AND v.archived_at IS NULL AND (v.draft::text ~ $1 OR coalesce(p.content::text,'') ~ $1)
      AND ${bound('f.workshop_type_id')}`, tv)));
  if (await has('workflow_versions')) out.push(...(await rows(db, `SELECT 'workflow' AS kind, w.id, w.name FROM workflows w WHERE w.status <> 'archived'
    AND (w.draft::text ~ $1 OR EXISTS (SELECT 1 FROM workflow_versions v WHERE v.workflow_id=w.id AND v.version=w.version AND v.def::text ~ $1))`, [re])));
  if (await has('link_templates')) {
    out.push(...(await rows(db, `SELECT 'link template' AS kind, id, name FROM link_templates WHERE status='active' AND params::text ~ $1
      AND ${bound('workshop_type_id')}`, tv)));
    out.push(...(await rows(db, `SELECT 'partner link override' AS kind, o.template_id AS id, t.name || ' / ' || c.code AS name FROM link_overrides o
      JOIN link_templates t ON t.id=o.template_id JOIN creators c ON c.id=o.creator_id WHERE o.params::text ~ $1 AND ${bound('t.workshop_type_id')}`, tv)));
  }
  return out.map(u => ({ kind: u.kind, id: String(u.id), name: u.name }));
}
// Everything that resolves to this value (4). A type value: its typed tag anywhere, and the untyped tag in content bound
// to that type. A global value: the untyped tag outside types that have their own key, and the typed tag of every type
// with no own key, because lookup falls back to global for those.
async function valueUsages(db, key, typeId = null) {
  const seen = new Set(), keep = u => !seen.has(`${u.kind}:${u.id}:${u.name}`) && seen.add(`${u.kind}:${u.id}:${u.name}`);
  if (typeId) {
    const slug = (await first(db, 'SELECT slug FROM workshop_types WHERE id=$1', [typeId])).slug;
    return [...await usages(db, `custom_values.${slug}.${key}`), ...await usages(db, `custom_values.${key}`, { onlyTypes: [typeId] })].filter(keep);
  }
  const types = await rows(db, `SELECT t.id, t.slug, EXISTS (SELECT 1 FROM custom_values v WHERE v.workshop_type_id=t.id AND v.key=$1) AS has FROM workshop_types t`, [key]);
  return [...await usages(db, `custom_values.${key}`, { skipTypes: types.filter(t => t.has).map(t => t.id) }),
    ...await usages(db, types.filter(t => !t.has).map(t => `custom_values.${t.slug}.${key}`))].filter(keep);
}
const refuseInUse = async (db, refs) => refuseUses(await usages(db, refs));
function refuseUses(uses) {
  if (uses.length) fail(409, `Still used by ${uses.slice(0, 10).map(u => `${u.kind} "${u.name}"`).join(', ')}${uses.length > 10 ? ` and ${uses.length - 10} more` : ''}. Remove those references first.`);
}

// ---------- Change log and audit (6) ----------
const audit = (db, action, target = '', detail = null) => db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)',
  [String(action).slice(0, 80), String(target).slice(0, 80), detail == null ? null : String(detail).slice(0, 500)]);
const logChange = (db, { entity, id, ref, before = null, after = null, affected = null, actor = 'owner' }) =>
  db.query('INSERT INTO config_changes(entity,entity_id,ref,before,after,affected_links,actor) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [entity, id, String(ref).slice(0, 200), before && JSON.stringify(before), after && JSON.stringify(after), affected, String(actor).slice(0, 80)]);
const REV = "(extract(epoch from updated_at)*1000000)::bigint::text AS rev";
function checkRev(row, rev) {
  if (rev === undefined || rev === null || String(rev) !== row.rev) fail(409, 'Changed since preview. Review the change again.');
}
const str = (v, max, label, { required = true } = {}) => {
  if (v !== undefined && v !== null && typeof v !== 'string') fail(400, `${label} must be text.`);
  const s = (v ?? '').trim();
  if (required && !s) fail(400, `${label} is required.`);
  if (s.length > max) fail(400, `${label} must be ${max} characters or fewer.`);
  return s;
};
// Lazy: link-templates requires this module.
const affectedLinks = (db, change) => require('./link-templates').affected(db, change);
const affectedBy = (db, write) => require('./link-templates').affectedBy(db, write);

// ---------- Workshop types (3.1, 1.5) ----------
const validLocale = l => { try { return Intl.DateTimeFormat.supportedLocalesOf([l]).length === 1; } catch { return false; } };
const workshopTypes = {
  list: db => rows(db, `SELECT id,slug,name,display_locale,status,${REV} FROM workshop_types ORDER BY name,id`),
  async save(pool, b, { actor = 'owner', rev } = {}) {
    const name = str(b.name, NAME_MAX, 'Name'), locale = str(b.display_locale, 35, 'Display locale', { required: false }) || null;
    if (locale && !validLocale(locale)) fail(400, 'Display locale is not a locale this server can format. Use a tag like en-AU, or leave it blank for ISO dates.');
    refuseSecret('Name', name); // the name seeds the public title value
    const result = await transaction(pool, async db => {
      if (b.id) {
        const cur = await first(db, `SELECT *,${REV} FROM workshop_types WHERE id=$1 FOR UPDATE`, [b.id]) || fail(404);
        checkRev(cur, rev);
        let r;
        // display_locale reformats next_session_* in every partner link of the type: count by diffing before and after the write.
        const affected = await affectedBy(db, async () => { r = await first(db, 'UPDATE workshop_types SET name=$2,display_locale=$3,updated_at=now() WHERE id=$1 RETURNING *', [cur.id, name, locale]); });
        await logChange(db, { entity: 'workshop_type', id: cur.id, ref: cur.slug, before: { name: cur.name, display_locale: cur.display_locale }, after: { name, display_locale: locale }, affected, actor });
        await audit(db, 'workshop type update', cur.slug, `${affected} partner links affected`);
        await notify(db, `type:${cur.id}`);
        return r;
      }
      const slug = str(b.slug, 40, 'Slug');
      if (!SLUG_RE.test(slug)) fail(400, 'Slug must be lowercase letters, numbers and single hyphens, up to 40 characters.');
      if (await first(db, 'SELECT 1 AS x FROM workshop_types WHERE slug=$1', [slug])) fail(400, `Slug ${slug} is taken.`);
      const r = await first(db, 'INSERT INTO workshop_types(slug,name,display_locale) VALUES($1,$2,$3) RETURNING *', [slug, name, locale]);
      // The one seed (1.5): a title value holding the name the owner typed.
      await db.query("INSERT INTO custom_values(scope,workshop_type_id,key,name,value) VALUES('workshop_type',$1,'title','Title',$2)", [r.id, name]);
      await logChange(db, { entity: 'workshop_type', id: r.id, ref: slug, after: { name, display_locale: locale }, actor });
      await audit(db, 'workshop type create', slug);
      await notify(db, `type:${r.id}`);
      return r;
    });
    invalidate(pool, `type:${result.id}`);
    return result;
  },
  async archive(pool, id, { actor = 'owner', rev } = {}) {
    await transaction(pool, async db => {
      const cur = await first(db, `SELECT *,${REV} FROM workshop_types WHERE id=$1 FOR UPDATE`, [id]) || fail(404);
      checkRev(cur, rev);
      const n = (await first(db, "SELECT count(*)::int AS n FROM link_templates WHERE workshop_type_id=$1 AND status='active'", [id])).n;
      if (n) fail(409, `${n} active link template${n === 1 ? '' : 's'} still point at this workshop type. Reassign them first.`);
      await db.query("UPDATE workshop_types SET status='archived',updated_at=now() WHERE id=$1", [id]);
      // No active template points here (checked above), so no partner link changes.
      await logChange(db, { entity: 'workshop_type', id, ref: cur.slug, before: { status: cur.status }, after: { status: 'archived' }, affected: 0, actor });
      await audit(db, 'workshop type archive', cur.slug, '0 partner links affected');
      await notify(db, `type:${id}`);
    });
    invalidate(pool, `type:${id}`);
  },
  // Puts a session under a workshop type (or none) so next_session_* follows it. Notifies like every config write.
  // lib/workshops.js save/schedule/cancel must also notify `type:<id>` when a typed session changes: not wired yet.
  async assignSession(pool, workshopId, typeId, { actor = 'owner' } = {}) {
    const result = await transaction(pool, async db => {
      const w = await first(db, 'SELECT id,workshop_type_id FROM workshops WHERE id=$1 FOR UPDATE', [workshopId]) || fail(404);
      const type = typeId ? await first(db, 'SELECT id,slug,status FROM workshop_types WHERE id=$1 FOR SHARE', [typeId]) : null;
      if (typeId && type?.status !== 'active') fail(400, 'Pick an active workshop type.');
      const affected = await affectedBy(db, () => db.query('UPDATE workshops SET workshop_type_id=$2 WHERE id=$1', [w.id, type?.id ?? null]));
      await logChange(db, { entity: 'workshop_type', id: type?.id ?? w.workshop_type_id ?? 0, ref: `${type?.slug ?? 'none'}/session ${w.id}`,
        before: { workshop_type_id: w.workshop_type_id && String(w.workshop_type_id) }, after: { workshop_type_id: type && String(type.id) }, affected, actor });
      await audit(db, 'workshop session assign', `session ${w.id}`, `to ${type?.slug ?? 'none'}, ${affected} partner links affected`);
      for (const id of new Set([w.workshop_type_id, type?.id].filter(Boolean).map(String))) await notify(db, `type:${id}`);
      return { affected_links: affected };
    });
    invalidate(pool, 'types');
    return result;
  }
};

// ---------- Folders (1.7) ----------
const folders = {
  list: (db, { kind, workshopTypeId = null, model = null }) => rows(db, `SELECT * FROM folders WHERE kind=$1 AND workshop_type_id IS NOT DISTINCT FROM $2
    AND model IS NOT DISTINCT FROM $3 ORDER BY position,id`, [kind, workshopTypeId, model]),
  async create(pool, b, { actor = 'owner' } = {}) {
    const name = str(b.name, 80, 'Folder name'), kind = b.kind;
    if (!['custom_values', 'custom_fields'].includes(kind)) fail(400, 'Unknown folder kind.');
    const model = kind === 'custom_fields' ? b.model : null, typeId = kind === 'custom_values' ? b.workshop_type_id || null : null;
    if (kind === 'custom_fields' && !['contact', 'registration'].includes(model)) fail(400, 'Pick Contact or Registration.');
    return transaction(pool, async db => {
      const pos = (await first(db, `SELECT coalesce(max(position),-${FOLDER_STEP})+${FOLDER_STEP} AS p FROM folders WHERE kind=$1
        AND workshop_type_id IS NOT DISTINCT FROM $2 AND model IS NOT DISTINCT FROM $3`, [kind, typeId, model])).p;
      const r = await first(db, 'INSERT INTO folders(kind,workshop_type_id,model,name,position) VALUES($1,$2,$3,$4,$5) RETURNING *', [kind, typeId, model, name, pos]);
      await logChange(db, { entity: 'folder', id: r.id, ref: name, after: { name }, actor });
      await audit(db, 'folder create', name);
      return r;
    });
  },
  async rename(pool, id, name, { actor = 'owner' } = {}) {
    name = str(name, 80, 'Folder name');
    return transaction(pool, async db => {
      const cur = await first(db, 'SELECT * FROM folders WHERE id=$1 FOR UPDATE', [id]) || fail(404);
      await db.query('UPDATE folders SET name=$2 WHERE id=$1', [id, name]);
      await logChange(db, { entity: 'folder', id, ref: name, before: { name: cur.name }, after: { name }, actor });
      await audit(db, 'folder rename', name);
    });
  },
  async remove(pool, id, { actor = 'owner' } = {}) {
    return transaction(pool, async db => {
      const cur = await first(db, 'SELECT * FROM folders WHERE id=$1 FOR UPDATE', [id]) || fail(404);
      const n = (await first(db, `SELECT (SELECT count(*) FROM custom_values WHERE folder_id=$1) + (SELECT count(*) FROM custom_fields WHERE folder_id=$1 AND deleted_at IS NULL) AS n`, [id])).n;
      if (Number(n)) fail(409, 'This folder is not empty. Move its items first.');
      await db.query('UPDATE custom_fields SET folder_id=NULL WHERE folder_id=$1', [id]); // soft-deleted fields only
      await db.query('DELETE FROM folders WHERE id=$1', [id]);
      await logChange(db, { entity: 'folder', id, ref: cur.name, before: { name: cur.name }, actor });
      await audit(db, 'folder delete', cur.name);
    });
  },
  async reorder(pool, ids, { actor = 'owner' } = {}) {
    return transaction(pool, async db => {
      for (const [i, id] of ids.entries()) await db.query('UPDATE folders SET position=$2 WHERE id=$1', [id, i * FOLDER_STEP]);
      await audit(db, 'folders reorder', '', `${ids.length} folders`);
    });
  }
};
async function checkFolder(db, folderId, { kind, workshopTypeId = null, model = null }) {
  if (!folderId) return null;
  const f = await first(db, 'SELECT * FROM folders WHERE id=$1', [folderId]);
  if (!f || f.kind !== kind || String(f.workshop_type_id ?? '') !== String(workshopTypeId ?? '') || (f.model ?? null) !== model) fail(400, 'That folder belongs somewhere else.');
  return f.id;
}

// ---------- Custom values CRUD (1.1, 1.2, 6) ----------
const valueRef = (v, slug) => v.scope === 'global' ? v.key : `${slug}.${v.key}`;
async function list(db, { workshopTypeId = null, q = '', folderId = null } = {}) {
  return rows(db, `SELECT v.id,v.scope,v.workshop_type_id,v.key,v.name,v.value,v.folder_id,f.name AS folder,
      (extract(epoch from v.updated_at)*1000000)::bigint::text AS rev, '{{custom_values.' || v.key || '}}' AS tag
    FROM custom_values v LEFT JOIN folders f ON f.id=v.folder_id
    WHERE v.workshop_type_id IS NOT DISTINCT FROM $1 AND ($2 = '' OR v.name ILIKE '%' || $2 || '%' OR v.key ILIKE '%' || $2 || '%')
      AND ($3::bigint IS NULL OR v.folder_id=$3) ORDER BY v.name,v.id`, [workshopTypeId, String(q || '').slice(0, 100), folderId]);
}

// b: { id?, workshop_type_id?, name, value, folder_id? }. Create when no id. Update needs the preview's rev. Key never changes.
async function save(pool, b, { actor = 'owner', rev } = {}) {
  const result = await transaction(pool, db => saveIn(db, b, { actor, rev }));
  invalidate(pool, result.workshop_type_id ? `type:${result.workshop_type_id}` : 'global');
  return result;
}
// Same save inside the caller's transaction (the workflow update_custom_value step). viaWorkflow skips the preview rev:
// the workflow step is the change, made by 'workflow:<run id>'. Other replicas hear of it through pg_notify.
async function saveIn(db, b, { actor = 'owner', rev, viaWorkflow = false } = {}) {
  const name = str(b.name, NAME_MAX, 'Name');
  if (typeof (b.value ?? '') !== 'string') fail(400, 'Value must be text.');
  const value = (b.value ?? '').trim();
  if (value.length > VALUE_MAX) fail(400, `Value must be ${VALUE_MAX} characters or fewer.`);
  {
    let cur = null, typeId, key;
    if (b.id) {
      cur = await first(db, `SELECT *,${REV} FROM custom_values WHERE id=$1 FOR UPDATE`, [b.id]) || fail(404);
      if (!viaWorkflow) checkRev(cur, rev);
      typeId = cur.workshop_type_id; key = cur.key;
    } else {
      typeId = b.workshop_type_id || null; key = keyFrom(name);
      if (typeId && !await first(db, 'SELECT 1 AS x FROM workshop_types WHERE id=$1', [typeId])) fail(400, 'Unknown workshop type.');
      if (await first(db, 'SELECT 1 AS x FROM custom_values WHERE workshop_type_id IS NOT DISTINCT FROM $1 AND key=$2', [typeId, key])) fail(400, `The key ${key} already exists in this scope. Pick another name.`);
    }
    if (SECRET_NAME.test(name) || SECRET_NAME.test(key)) fail(400, 'Custom values cannot hold passwords, keys or tokens. Store secrets under Integrations.');
    refuseSecret('Value', value);
    const folderId = await checkFolder(db, b.folder_id ?? cur?.folder_id, { kind: 'custom_values', workshopTypeId: typeId });
    const slug = typeId ? (await first(db, 'SELECT slug FROM workshop_types WHERE id=$1', [typeId])).slug : null;
    const affected = await affectedLinks(db, { entity: 'custom_value', workshopTypeId: typeId, key, value });
    const r = cur
      ? await first(db, 'UPDATE custom_values SET name=$2,value=$3,folder_id=$4,updated_at=now() WHERE id=$1 RETURNING *', [cur.id, name, value, folderId])
      : await first(db, 'INSERT INTO custom_values(scope,workshop_type_id,key,name,value,folder_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',
        [typeId ? 'workshop_type' : 'global', typeId, key, name, value, folderId]);
    const ref = valueRef(r, slug);
    await logChange(db, { entity: 'custom_value', id: r.id, ref, before: cur && { name: cur.name, value: cur.value, folder_id: cur.folder_id },
      after: { name, value, folder_id: folderId }, affected, actor });
    await audit(db, cur ? 'custom value update' : 'custom value create', ref, `${affected} partner links affected`);
    await notify(db, typeId ? `type:${typeId}` : 'global');
    return { ...r, affected_links: affected };
  }
}

async function remove(pool, id, { actor = 'owner' } = {}) {
  const result = await transaction(pool, async db => {
    const cur = await first(db, 'SELECT * FROM custom_values WHERE id=$1 FOR UPDATE', [id]) || fail(404);
    const slug = cur.workshop_type_id ? (await first(db, 'SELECT slug FROM workshop_types WHERE id=$1', [cur.workshop_type_id])).slug : null;
    refuseUses(await valueUsages(db, cur.key, cur.workshop_type_id));
    const affected = await affectedLinks(db, { entity: 'custom_value', workshopTypeId: cur.workshop_type_id, key: cur.key, value: null });
    await db.query('DELETE FROM custom_values WHERE id=$1', [id]);
    await logChange(db, { entity: 'custom_value', id, ref: valueRef(cur, slug), before: { name: cur.name, value: cur.value, folder_id: cur.folder_id }, affected, actor });
    await audit(db, 'custom value delete', valueRef(cur, slug), `${affected} partner links affected`);
    await notify(db, cur.workshop_type_id ? `type:${cur.workshop_type_id}` : 'global');
    return cur;
  });
  invalidate(pool, result.workshop_type_id ? `type:${result.workshop_type_id}` : 'global');
}

// Bulk move to folder (CV 4). folderId null moves out of any folder.
async function move(pool, ids, folderId, { actor = 'owner' } = {}) {
  return transaction(pool, async db => {
    for (const id of ids) {
      const cur = await first(db, 'SELECT * FROM custom_values WHERE id=$1 FOR UPDATE', [id]) || fail(404);
      const f = await checkFolder(db, folderId, { kind: 'custom_values', workshopTypeId: cur.workshop_type_id });
      await db.query('UPDATE custom_values SET folder_id=$2,updated_at=now() WHERE id=$1', [id, f]);
      const slug = cur.workshop_type_id ? (await first(db, 'SELECT slug FROM workshop_types WHERE id=$1', [cur.workshop_type_id])).slug : null;
      await logChange(db, { entity: 'custom_value', id, ref: valueRef(cur, slug), before: { folder_id: cur.folder_id }, after: { folder_id: f }, actor });
    }
    await audit(db, 'custom values move', String(folderId ?? 'none'), `${ids.length} values`);
  });
}

// ---------- Custom fields (2) ----------
const OPTION_TYPES = ['SINGLE_OPTIONS', 'MULTIPLE_OPTIONS', 'RADIO', 'CHECKBOX'];
const FIELD_TYPES = ['TEXT', 'LARGE_TEXT', 'NUMERICAL', 'FLOAT', 'MONETORY', 'PHONE', 'EMAIL', ...OPTION_TYPES, 'DATE', 'DATE_TIME', 'URL'];
const FIELD_MAX = { TEXT: 200, LARGE_TEXT: 5000, URL: 500, PHONE: 40, EMAIL: 200 };
const FIELD_CTX = { contact: 'contacts.custom_fields', registration: 'registrations.custom_fields' };
const realDate = s => { const d = new Date(s + 'T00:00:00Z'); return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === s; };

// Returns the cleaned value or throws 400 naming the field (2.3).
function validate(field, raw) {
  const bad = () => fail(400, `${field.name} is not valid.`);
  const t = field.data_type;
  // GHL writes NUMERICAL, FLOAT and MONETORY as JSON numbers (CF 3); a form sends strings. Both pass the same checks.
  const s = typeof raw === 'string' ? raw.trim() : ['NUMERICAL', 'FLOAT', 'MONETORY'].includes(t) && typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : raw;
  if (OPTION_TYPES.includes(t)) {
    const many = t === 'MULTIPLE_OPTIONS' || t === 'CHECKBOX', list = many ? (Array.isArray(s) ? s : [s]) : [s];
    if (!many && Array.isArray(s)) bad();
    if (!list.length || list.some(v => typeof v !== 'string' || !field.options.includes(v))) bad();
    return many ? [...new Set(list)] : list[0];
  }
  if (typeof s !== 'string' || !s) bad();
  if (FIELD_MAX[t] && s.length > FIELD_MAX[t]) bad();
  switch (t) {
    case 'TEXT': case 'LARGE_TEXT': return s;
    case 'NUMERICAL': if (!/^-?\d{1,15}$/.test(s)) bad(); return Number(s);
    case 'FLOAT': if (!/^-?\d{1,15}(\.\d{1,10})?$/.test(s)) bad(); return Number(s);
    case 'MONETORY': if (!/^-?\d{1,13}(\.\d{1,2})?$/.test(s)) bad(); return Number(Number(s).toFixed(2));
    case 'PHONE': if (!/^[+\d][\d ()+.-]{5,39}$/.test(s) || s.replace(/\D/g, '').length < 6) bad(); return s; // same rule as lib/input.js registrations
    case 'EMAIL': if (!validEmail(s)) bad(); return s;
    case 'DATE': if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !realDate(s)) bad(); return s;
    case 'DATE_TIME': if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(s) || !realDate(s.slice(0, 10)) || Number.isNaN(+new Date(s))) bad(); return s;
    case 'URL': { let u; try { u = new URL(s); } catch { bad(); } if (u.protocol !== 'https:' || u.username || u.password) bad(); return s; }
  }
  return bad();
}

const fields = {
  FIELD_TYPES,
  validate,
  list: (db, model) => rows(db, `SELECT *,${REV} FROM custom_fields WHERE model=$1 AND deleted_at IS NULL ORDER BY position,id`, [model]),
  async save(pool, b, { actor = 'owner', rev } = {}) {
    const name = str(b.name, NAME_MAX, 'Name'), placeholder = str(b.placeholder, 120, 'Placeholder', { required: false });
    return transaction(pool, async db => {
      const cur = b.id ? await first(db, `SELECT *,${REV} FROM custom_fields WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`, [b.id]) || fail(404) : null;
      if (cur) checkRev(cur, rev);
      const model = cur ? cur.model : b.model, key = cur ? cur.key : keyFrom(name);
      if (!['contact', 'registration'].includes(model)) fail(400, 'Pick Contact or Registration.');
      if (!cur && model === 'contact' && CONTACT_BUILTINS.includes(key)) fail(400, `contact.${key} is a standard contact field. Pick another name.`);
      const type = cur ? cur.data_type : b.data_type;
      if (!FIELD_TYPES.includes(type)) fail(400, 'Pick a field type.');
      if (cur && b.data_type && b.data_type !== cur.data_type) fail(400, 'A field type cannot change after creation.');
      const options = OPTION_TYPES.includes(type) ? [...new Set((Array.isArray(b.options) ? b.options : String(b.options ?? '').split('\n')).map(o => String(o).trim()).filter(Boolean))] : [];
      if (OPTION_TYPES.includes(type) && !options.length) fail(400, 'Add at least one option.');
      if (options.length > 100 || options.some(o => o.length > 200)) fail(400, 'Up to 100 options of 200 characters each.');
      let queryKey = str(b.query_key, 60, 'Query key', { required: false }) || cur?.query_key || key;
      if (!QUERY_KEY_RE.test(queryKey) || RESERVED_KEYS.includes(queryKey)) fail(400, 'Query key may use letters, numbers, dot, dash and underscore, and cannot be a reserved word.');
      if (cur?.query_key_locked && queryKey !== cur.query_key) fail(400, 'The query key is locked because records already hold values for this field.');
      // Unique across both models: contact and registration fields share one form and one query string.
      if (await first(db, 'SELECT 1 AS x FROM custom_fields WHERE query_key=$1 AND deleted_at IS NULL AND id IS DISTINCT FROM $2', [queryKey, cur?.id || null])) fail(400, `Query key ${queryKey} is taken.`);
      if (!cur && await first(db, 'SELECT 1 AS x FROM custom_fields WHERE model=$1 AND key=$2 AND deleted_at IS NULL', [model, key])) fail(400, `The key ${model}.${key} already exists. Pick another name.`);
      const folderId = await checkFolder(db, b.folder_id ?? cur?.folder_id, { kind: 'custom_fields', model });
      const capture = b.capture === true || b.capture === 'on';
      let r;
      if (cur) r = await first(db, `UPDATE custom_fields SET name=$2,placeholder=$3,options=$4,query_key=$5,capture=$6,folder_id=$7,updated_at=now() WHERE id=$1 RETURNING *`,
        [cur.id, name, placeholder, options, queryKey, capture, folderId]);
      else {
        // GHL steps positions by 50 inside a folder (CF 1).
        const pos = (await first(db, `SELECT coalesce(max(position),-${FOLDER_STEP})+${FOLDER_STEP} AS p FROM custom_fields WHERE model=$1 AND folder_id IS NOT DISTINCT FROM $2 AND deleted_at IS NULL`, [model, folderId])).p;
        r = await first(db, `INSERT INTO custom_fields(model,key,name,data_type,placeholder,options,query_key,capture,folder_id,position)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, [model, key, name, type, placeholder, options, queryKey, capture, folderId, pos]);
      }
      const pick = f => f && { name: f.name, placeholder: f.placeholder, options: f.options, query_key: f.query_key, capture: f.capture, folder_id: f.folder_id };
      await logChange(db, { entity: 'custom_field', id: r.id, ref: `${model}.${key}`, before: pick(cur), after: pick(r), actor });
      await audit(db, cur ? 'custom field update' : 'custom field create', `${model}.${key}`);
      return r;
    });
  },
  async remove(pool, id, { actor = 'owner' } = {}) {
    return transaction(pool, async db => {
      const cur = await first(db, 'SELECT * FROM custom_fields WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [id]) || fail(404);
      await refuseInUse(db, [`${cur.model}.${cur.key}`]);
      await db.query('UPDATE custom_fields SET deleted_at=now(),updated_at=now() WHERE id=$1', [id]);
      await logChange(db, { entity: 'custom_field', id, ref: `${cur.model}.${cur.key}`, before: { name: cur.name }, actor });
      await audit(db, 'custom field delete', `${cur.model}.${cur.key}`);
    });
  },
  // Records holding an option, shown before the option is removed (2.3). Old values stay on the records.
  // shortcut: decrypts every row of the model; fine at owner scale, add an HMAC index per field when it is not.
  async optionHolders(pool, privacy, fieldId, option) {
    const f = await first(pool, 'SELECT * FROM custom_fields WHERE id=$1', [fieldId]) || fail(404);
    const table = f.model === 'contact' ? 'contacts' : 'registrations';
    let n = 0;
    for (const r of await rows(pool, `SELECT custom_fields_enc FROM ${table} WHERE custom_fields_enc IS NOT NULL`)) {
      const v = JSON.parse(privacy.decrypt(r.custom_fields_enc, FIELD_CTX[f.model]))[f.key];
      if (v === option || (Array.isArray(v) && v.includes(option))) n++;
    }
    return n;
  },
  // Form block prefill (2.4): the query parameter named by query_key (case sensitive) wins, else the block's default
  // rendered in text mode. defs: active custom_fields rows. block.fields: [{ field_key: 'registration.k', hidden, label, default }].
  // GHL also prefills from the key with the model prefix (?contact.who_referred_you=, CF 6.2). carried: values kept from an earlier step
  // (the signed ca_cf cookie, LP 3.3), used when the query has none.
  formFields(defs, block, query = {}, ctx = {}, carried = {}) {
    return (block?.fields || []).slice(0, 20).map(entry => {
      const def = defs.find(d => `${d.model}.${d.key}` === entry.field_key);
      if (!def) return null;
      const q = own(query, def.query_key) ?? own(query, `${def.model}.${def.query_key}`) ?? own(carried, def.query_key);
      const raw = typeof q === 'string' ? q.slice(0, FIELD_MAX[def.data_type] || 200) : render(entry.default || '', ctx, 'text').out;
      return { field: def, hidden: !!entry.hidden, label: entry.label || def.name, name: def.query_key, value: raw };
    }).filter(Boolean);
  },
  // Submitted values by query_key. A bad hidden value is dropped so a tampered URL never blocks a sign-up; a bad
  // visible value is a 400 naming the field. Returns { 'registration.k': v, 'contact.k': v }.
  accept(defs, block, submitted = {}) {
    const out = {};
    for (const entry of (block?.fields || []).slice(0, 20)) {
      const def = defs.find(d => `${d.model}.${d.key}` === entry.field_key);
      if (!def) continue;
      const raw = own(submitted, def.query_key) ?? own(submitted, `${def.model}.${def.query_key}`);
      if (raw === undefined || raw === '') continue;
      try { out[entry.field_key] = validate(def, raw); } catch (e) { if (!entry.hidden) throw e; }
    }
    return out;
  },
  // Encrypted write inside the caller's transaction (store.register). contact fields merge, latest write wins.
  async write(db, privacy, { contactId = null, registrationId = null }, values) {
    const defs = await rows(db, 'SELECT * FROM custom_fields WHERE deleted_at IS NULL');
    const by = { contact: {}, registration: {} };
    for (const [k, v] of Object.entries(values || {})) {
      const def = defs.find(d => `${d.model}.${d.key}` === k) || fail(400, `Unknown field ${k}.`);
      by[def.model][def.key] = validate(def, v);
    }
    for (const [model, id, table] of [['contact', contactId, 'contacts'], ['registration', registrationId, 'registrations']]) {
      if (!id || !Object.keys(by[model]).length) continue;
      const cur = await first(db, `SELECT custom_fields_enc FROM ${table} WHERE id=$1 FOR UPDATE`, [id]) || fail(404);
      const merged = { ...(cur.custom_fields_enc ? JSON.parse(privacy.decrypt(cur.custom_fields_enc, FIELD_CTX[model])) : {}), ...by[model] };
      await db.query(`UPDATE ${table} SET custom_fields_enc=$2 WHERE id=$1`, [id, privacy.encrypt(JSON.stringify(merged), FIELD_CTX[model])]);
      await db.query('UPDATE custom_fields SET query_key_locked=true WHERE model=$1 AND key = ANY($2) AND NOT query_key_locked', [model, Object.keys(by[model])]);
    }
  },
  async read(db, privacy, model, id) {
    const r = await first(db, `SELECT custom_fields_enc FROM ${model === 'contact' ? 'contacts' : 'registrations'} WHERE id=$1`, [id]);
    return r?.custom_fields_enc ? JSON.parse(privacy.decrypt(r.custom_fields_enc, FIELD_CTX[model])) : {};
  }
};

module.exports = {
  VALUE_MAX, KEY_MAX, FALLBACK_MAX, CACHE_TTL_MS, FOLDER_STEP, CHANNEL, COMPUTED, KEY_RE, SLUG_RE,
  CONTACT_BUILTINS, saveIn, keyFrom, parse, render, context, build, checkRefs, list, save, remove, move, folders, fields, workshopTypes,
  computedFor, usages, valueUsages, strayTags, listen, invalidate, notify, looksSecret, refuseSecret, SECRET_NAME, audit, logChange, checkRev, REV
};
