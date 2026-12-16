// Creator links: vanity slugs, the default and campaign links of every creator,
// the settings that control them, and where a link sends the visitor. Clicks are recorded in link-click.js; the owner's controls are in console-links.js.
// `db` is a pool or a transaction client. Every owner or system change writes config_changes (append only) and admin_audit.
const crypto = require('node:crypto');
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const metrics = require('./metrics');
const platform = require('./platform');

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;
const RESERVED = new Set(['admin', 'hub', 'app', 'api', 'w', 'c', 'f', 'p', 'go', 'start', 'join', 'auth', 'hooks', 'media', 'static', 'www', 'support', 'help', 'login',
  'aidistribution', 'ai-distribution', 'creator-army', 'aifs', 'main', 'qr']);
const PLATFORMS = ['instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'x'];
const SUB_RE = /^[A-Za-z0-9_-]{1,64}$/;
const STATUSES = ['active', 'paused', 'archived'];

// ---------- Settings (decisions D3, D6, D8, D14 to D18 and D18: each has the spec's recommendation as its default) ----------
// Stored in platform_settings as links_<key>. Read through a short cache because every click needs them.
const DEFAULTS = { max_active_links: 20, repeat_window_minutes: 60, slug_creator_changes: 1, code_wins: 'on', self_referral: 'hold', unproven_order: 'hold', alias_days: 365,
  require_onboarding: 'off', link_host: '', default_template_id: '', paused_behaviour: 'workshop_page' };
const CHOICES = { code_wins: ['on', 'off'], self_referral: ['hold', 'block'], unproven_order: ['hold', 'accept'], require_onboarding: ['on', 'off'], paused_behaviour: ['workshop_page'] };
const RANGES = { max_active_links: [1, 500], repeat_window_minutes: [1, 1440], slug_creator_changes: [0, 10], alias_days: [1, 3650] };
// Keyed by pool or by the client of a transaction, so forget marks every entry old at once instead of finding them.
const cache = new WeakMap(); let saved = 0;
const TTL = 15000;
async function settings(db, now = Date.now()) {
  const base = db.pool || db, hit = cache.get(base);
  if (hit && hit.exp > now && hit.saved === saved) return hit.value;
  const asked = saved;
  const set = Object.fromEntries((await rows(db, "SELECT key,value FROM platform_settings WHERE key LIKE 'links\\_%'")).map(r => [r.key.slice(6), r.value]));
  const value = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) {
    if (set[k] === undefined) continue;
    value[k] = typeof DEFAULTS[k] === 'number' ? Number(set[k]) : set[k];
  }
  cache.set(base, { value, exp: now + TTL, saved: asked });
  return value;
}
const forget = () => { saved++; };
async function saveSettings(pool, actor, b) {
  const before = await settings(pool, 0), next = {};
  for (const k of Object.keys(DEFAULTS)) {
    if (!(k in b)) continue;
    const v = String(b[k]).trim();
    if (RANGES[k]) { const n = Number(v); if (!Number.isInteger(n) || n < RANGES[k][0] || n > RANGES[k][1]) fail(400, `${k.replaceAll('_', ' ')} must be a whole number from ${RANGES[k][0]} to ${RANGES[k][1]}.`); next[k] = n; }
    else if (CHOICES[k]) { if (!CHOICES[k].includes(v)) fail(400, `Choose one of: ${CHOICES[k].join(', ')}.`); next[k] = v; }
    else if (k === 'link_host') { if (v && !/^https:\/\/[a-z0-9.-]+(?::\d{1,5})?$/.test(v)) fail(400, 'Use a host such as https://go.example.com with no path.'); next[k] = v; }
    else if (k === 'default_template_id') { if (v && !/^\d{1,18}$/.test(v)) fail(400, 'Choose a template.'); next[k] = v; }
  }
  const out = await transaction(pool, async db => {
    for (const [k, v] of Object.entries(next)) {
      if (v === '' || v === undefined) await db.query('DELETE FROM platform_settings WHERE key=$1', ['links_' + k]);
      else await db.query('INSERT INTO platform_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=$2,updated_at=now()', ['links_' + k, String(v)]);
    }
    const after = { ...before, ...next };
    await logChange(db, { entity: 'link_setting', id: 0, ref: Object.keys(next).join(',') || 'none', before, after, actor });
    await audit(db, 'link settings saved', '', Object.keys(next).join(','));
    return after;
  });
  forget(); // after the commit, or a read in between would keep the old value
  return out;
}

// ---------- History ----------
const audit = (db, action, target = '', detail = null) => db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)',
  [String(action).slice(0, 80), String(target).slice(0, 80), detail == null ? null : String(detail).slice(0, 500)]);
const logChange = (db, { entity, id, ref, before = null, after = null, affected = null, actor = 'owner' }) =>
  db.query('INSERT INTO config_changes(entity,entity_id,ref,before,after,affected_links,actor) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [entity, id, String(ref).slice(0, 200), before && JSON.stringify(before), after && JSON.stringify(after), affected, String(actor).slice(0, 80)]);

// ---------- Slugs (1.1) ----------
const slugProblem = slug => {
  if (typeof slug !== 'string' || !SLUG_RE.test(slug) || slug.includes('--')) return 'Use 3 to 30 lower case letters, numbers and single hyphens, with no hyphen at either end.';
  if (RESERVED.has(slug) || slug.includes('official')) return 'That link name is not available.';
  return null;
};
// Display name lower cased, spaces to hyphens, anything else removed, cut to 30.
function slugify(name) {
  const s = String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/[\s-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '');
  return s.length >= 3 ? s : (s + '-creator').slice(0, 30).replace(/^-+|-+$/g, '');
}
async function freeSlug(db, base) {
  const root = slugify(base);
  for (let n = 1; n < 1000; n++) {
    const suffix = n === 1 ? '' : '-' + n, candidate = root.slice(0, 30 - suffix.length).replace(/-+$/, '') + suffix;
    if (!slugProblem(candidate) && !(await first(db, 'SELECT 1 AS x FROM creator_slugs WHERE slug=$1', [candidate])) && !(await first(db, 'SELECT 1 AS x FROM creators WHERE code=$1', [candidate]))) return candidate;
  }
  fail(503, 'Could not make a link name. Try again.');
}
const liveSlug = async (db, creatorId) => (await first(db, 'SELECT slug FROM creator_slugs WHERE creator_id=$1 AND retired_at IS NULL', [creatorId]))?.slug || null;
// Retires the live slug (it keeps crediting the creator) and makes the new one live. The slug column is the primary key, so a retired slug can never go to anyone else.
async function claimSlug(db, creatorId, slug, source) {
  await db.query('UPDATE creator_slugs SET retired_at=now() WHERE creator_id=$1 AND retired_at IS NULL', [creatorId]);
  const r = await first(db, 'INSERT INTO creator_slugs(slug,creator_id,source) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING slug', [slug, creatorId, source]);
  if (!r) fail(409, 'That link name is not available.');
}
// Creator (once, by setting) or owner (any number of times). Returns { slug, previous }.
async function changeSlug(pool, { creatorId, slug, by, actor }) {
  const wanted = String(slug || '').trim().toLowerCase();
  if (slugProblem(wanted)) fail(400, slugProblem(wanted));
  return transaction(pool, async db => {
    await db.query('SELECT id FROM creators WHERE id=$1 FOR UPDATE', [creatorId]);
    const previous = await liveSlug(db, creatorId);
    if (previous === wanted) fail(400, 'That is already your link name.');
    // /c/ resolves slugs before codes, so another creator's code as a slug would take over their old links and cookie credit.
    if (await first(db, 'SELECT 1 AS x FROM creators WHERE lower(code)=$1 AND id<>$2', [wanted, creatorId])) fail(409, 'That link name is not available.');
    if (by === 'creator') {
      const used = Number((await first(db, "SELECT count(*) AS n FROM creator_slugs WHERE creator_id=$1 AND source='creator'", [creatorId])).n);
      if (used >= (await settings(db)).slug_creator_changes) fail(403, 'You have already changed your link name. Ask the team if you need another change.');
    }
    await claimSlug(db, creatorId, wanted, by);
    await logChange(db, { entity: 'creator_slug', id: creatorId, ref: wanted, before: { slug: previous }, after: { slug: wanted }, actor });
    await audit(db, 'creator slug change', String(creatorId), `${previous} to ${wanted} by ${actor}`);
    return { slug: wanted, previous };
  });
}

// ---------- URLs ----------
const base = (env, s) => s.link_host || env.PUBLIC_URL;
// The one shape of a tracking link address: /c/<slug> for the main link, /c/<slug>/<campaign> for any other.
const linkPath = (slug, link = null) => link && !link.is_default ? `/c/${slug}/${link.campaign}` : `/c/${slug}`;
function urlFor(env, s, slug, link = null, { sub = null, qr = false } = {}) {
  const u = new URL(linkPath(slug, link), base(env, s));
  if (sub) u.searchParams.set('sub', sub);
  if (qr) u.searchParams.set('utm_medium', 'qr');
  return u.href;
}
// The one code and main link every screen shows and copies (portal, app, console, emails): the live link name, which /c/ resolves first,
// else the old creator code. /c/<code> and retired names keep crediting; they are just never shown. Rows that carry slug (store
// bySession, byToken, creators) skip the lookup.
const publicSlug = async (db, c) => ('slug' in c ? c.slug : await liveSlug(db, c.id)) || c.code;
const mainUrl = async (db, env, c) => urlFor(env, await settings(db), await publicSlug(db, c));
const campaignUtm = link => link && !link.is_default ? { utm_campaign: link.campaign, ...(PLATFORMS.includes(link.source) ? { utm_source: link.source } : {}) } : {};

// ---------- Creator links (1.4, 6.1) ----------
const LINK_COLS = 'id,creator_id,label,source,campaign,status,status_reason,is_default,template_id,sub_id,destination_url,expires_at,expired_url,created_by,health,archived_at,created_at,updated_at';
const linkSnapshot = l => l && { status: l.status, status_reason: l.status_reason, destination_url: l.destination_url, expires_at: l.expires_at, expired_url: l.expired_url, template_id: l.template_id && String(l.template_id), campaign: l.campaign };
async function insertLink(db, creatorId, { label, source, campaign, isDefault = false, templateId = null, createdBy, actor = createdBy, subId = null }) {
  const l = await first(db, `INSERT INTO creator_links(creator_id,label,source,campaign,is_default,template_id,created_by,sub_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT(creator_id,campaign) DO NOTHING RETURNING *`, [creatorId, label, source, campaign, isDefault, templateId, createdBy, subId]);
  if (!l) return null;
  await logChange(db, { entity: 'creator_link', id: l.id, ref: campaign, before: null, after: linkSnapshot(l), actor });
  await platform.events.emit(db, { type: 'link.created', dedupeKey: `link:${l.id}:created`, creatorId, data: { link_id: Number(l.id), campaign, is_default: isDefault } });
  return l;
}
// Called in the transaction that creates the creator, and by backfill for creators who predate links. Safe to repeat.
async function ensureLinks(db, creator, { displayName, actor = 'system' } = {}) {
  let slug = await liveSlug(db, creator.id);
  if (!slug) {
    // A creator whose code already is a valid slug keeps it as their live slug, so every link already posted keeps working.
    const own = SLUG_RE.test(creator.code) && !creator.code.includes('--') && !(await first(db, 'SELECT 1 AS x FROM creator_slugs WHERE slug=$1', [creator.code]));
    slug = own && !displayName ? creator.code : await freeSlug(db, displayName || creator.code);
    await claimSlug(db, creator.id, slug, 'auto');
    await logChange(db, { entity: 'creator_slug', id: creator.id, ref: slug, before: null, after: { slug }, actor });
  }
  const s = await settings(db);
  let made = 0;
  if (!(await first(db, 'SELECT 1 AS x FROM creator_links WHERE creator_id=$1 AND is_default', [creator.id]))) {
    // The default link's own campaign is 'main'; an older link already using that name is moved aside rather than lost.
    const clash = await first(db, "SELECT id FROM creator_links WHERE creator_id=$1 AND campaign='main'", [creator.id]);
    if (clash) await db.query("UPDATE creator_links SET campaign='main-old-'||id WHERE id=$1", [clash.id]);
    if (await insertLink(db, creator.id, { label: 'Main link', source: 'other', campaign: 'main', isDefault: true, createdBy: 'system', templateId: s.default_template_id || null })) made++;
  }
  for (const t of await rows(db, "SELECT id,slug,name FROM link_templates WHERE status='active' AND create_for_every_creator ORDER BY id"))
    if (await insertLink(db, creator.id, { label: t.name.slice(0, 60), source: 'other', campaign: t.slug, templateId: t.id, createdBy: 'system' })) made++;
  return { slug, made };
}
// Creators approved before links existed. Bounded per call so a boot never stalls; the next boot continues.
async function backfill(pool, limit = 200) {
  const list = await transaction(pool, db => rows(db, `SELECT * FROM creators c WHERE status='active' AND (NOT EXISTS (SELECT 1 FROM creator_slugs s WHERE s.creator_id=c.id AND s.retired_at IS NULL)
    OR NOT EXISTS (SELECT 1 FROM creator_links l WHERE l.creator_id=c.id AND l.is_default)) ORDER BY id LIMIT $1`, [limit]));
  for (const c of list) await transaction(pool, async db => { await db.query('SELECT id FROM creators WHERE id=$1 FOR UPDATE', [c.id]); await ensureLinks(db, c); });
  return list.length;
}
// A template marked "create for every creator" later: one row per active creator, all in one transaction. Returns how many were made.
async function applyTemplateToAll(pool, templateId, actor = 'owner') {
  return transaction(pool, async db => {
    const t = await first(db, "SELECT id,slug,name FROM link_templates WHERE id=$1 AND status='active' FOR SHARE", [templateId]) || fail(404);
    let n = 0;
    for (const c of await rows(db, "SELECT id FROM creators WHERE status='active' ORDER BY id")) {
      if (await insertLink(db, c.id, { label: t.name.slice(0, 60), source: 'other', campaign: t.slug, templateId: t.id, createdBy: 'system' })) n++;
    }
    await audit(db, 'template links created', t.slug, `${n} links by ${actor}`);
    return n;
  });
}

const cleanCampaign = v => {
  const s = String(v || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '');
  if (!SLUG_RE.test(s) || RESERVED.has(s)) fail(400, 'Use 3 to 30 letters or numbers for the link name. Words like main or qr are kept.');
  return s;
};
const SOURCES = ['instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'x', 'email', 'other'];
// The extra links creators made before the team gave each one a single link. No page or API reaches this; it keeps those links' rules testable. The active-link limit is a setting (D15).
async function createLink(pool, creatorId, b) {
  const source = SOURCES.includes(b.source) ? b.source : fail(400, 'Choose a platform from the list.');
  const label = typeof b.label === 'string' ? b.label.trim() : '';
  if (!label || [...label].length > 60 || /[\u0000-\u001f\u007f]/.test(label)) fail(400, 'Enter a link name with 1 to 60 characters.');
  const subId = b.sub_id === undefined || b.sub_id === null || b.sub_id === '' ? null : SUB_RE.test(String(b.sub_id)) ? String(b.sub_id) : fail(400, 'A sub-ID may use letters, numbers, hyphens and underscores, up to 64.');
  return transaction(pool, async db => {
    await db.query('SELECT id FROM creators WHERE id=$1 FOR UPDATE', [creatorId]);
    await activeSlot(db, creatorId);
    const { campaign } = await freeCampaign(db, creatorId, b.campaign || label);
    return insertLink(db, creatorId, { label, source, campaign, createdBy: 'creator', subId });
  });
}
async function freeCampaign(db, creatorId, name) {
  const used = new Set((await rows(db, 'SELECT campaign FROM creator_links WHERE creator_id=$1', [creatorId])).map(r => r.campaign)), root = cleanCampaign(name);
  let campaign = root, n = 1;
  while (used.has(campaign)) { const suffix = '-' + ++n; campaign = root.slice(0, 30 - suffix.length).replace(/-$/, '') + suffix; }
  return { campaign, n };
}
// The team's one press: a link for this creator named by the day, ready to copy. Refused when its clicks would not count.
// page: the landing page (funnel id) to pin the link to. Blank follows the default page.
async function teamLink(pool, creatorId, actor, page = '') {
  if (!/^[1-9]\d{0,17}$/.test(String(creatorId || ''))) fail(400, 'Choose a creator.');
  return transaction(pool, async db => {
    const c = await first(db, 'SELECT id,status,paused_at,quiz_passed_at FROM creators WHERE id=$1 FOR UPDATE', [creatorId]) || fail(404);
    if (c.status !== 'active' || c.paused_at) fail(409, 'This creator is paused, so a new link would not credit them. Resume them first.');
    if ((await settings(db)).require_onboarding === 'on' && !(c.quiz_passed_at && await require('./link-click').agreementOk(db, c.id))) fail(409, 'This creator has not finished the agreement and rules check, so clicks would not count yet.');
    const opens = page ? (await require('./funnels').linkTargets(db)).find(f => String(f.id) === String(page)) || fail(400, 'That page is not live. Pick another one.') : null, funnelId = opens?.id ?? null;
    // shortcut: a double press, or a press repeated because the reply was lost, gets the same link only within 5 seconds.
    const twin = await first(db, "SELECT * FROM creator_links WHERE creator_id=$1 AND created_by='owner' AND status='active' AND funnel_id IS NOT DISTINCT FROM $2 AND created_at>now()-interval '5 seconds' ORDER BY id DESC LIMIT 1", [c.id, funnelId]);
    if (twin) return twin;
    await activeSlot(db, c.id, max => `This creator already has ${max} active links. Archive one first.`);
    // Named after the page it opens, so the creator can tell their links apart.
    const label = opens ? opens.name.slice(0, 50) : 'Link ' + new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'Australia/Brisbane' }), { campaign, n } = await freeCampaign(db, c.id, label);
    const link = await insertLink(db, c.id, { label: n > 1 ? `${label} ${n}` : label, source: 'other', campaign, createdBy: 'owner', actor: String(actor).slice(0, 80) });
    if (funnelId) await db.query('UPDATE creator_links SET funnel_id=$2 WHERE id=$1', [link.id, funnelId]);
    await audit(db, 'creator link created', String(link.id), `by ${actor}`);
    return link;
  });
}
async function activeSlot(db, creatorId, full = max => `You can have ${max} active links. Archive a link before adding or restoring another.`) {
  const max = (await settings(db)).max_active_links;
  const n = Number((await first(db, "SELECT count(*) AS n FROM creator_links WHERE creator_id=$1 AND status<>'archived' AND NOT is_default", [creatorId])).n);
  if (n >= max) fail(409, full(max));
}
// Creators archive and restore only their own non-default links. They cannot pause, redirect or edit a destination (that is the owner's, 9).
async function archiveLink(pool, creatorId, id, restore = false) {
  if (!/^[1-9]\d{0,18}$/.test(String(id)) || BigInt(id) > 9223372036854775807n) fail(404);
  await transaction(pool, async db => {
    await db.query('SELECT id FROM creators WHERE id=$1 FOR UPDATE', [creatorId]);
    const link = await first(db, 'SELECT * FROM creator_links WHERE creator_id=$1 AND id=$2 FOR UPDATE', [creatorId, id]) || fail(404);
    if (link.is_default) fail(400, 'Your main link cannot be archived.');
    if (restore && link.status === 'archived') await activeSlot(db, creatorId);
    if (!restore && link.status === 'paused') fail(409, 'The team has paused this link.');
    if (restore && link.archived_at && link.status_reason) fail(409, 'The team archived this link.');
    await db.query(`UPDATE creator_links SET status=CASE WHEN $1 THEN 'active' ELSE 'archived' END,archived_at=CASE WHEN $1 THEN NULL ELSE COALESCE(archived_at,now()) END,updated_at=now() WHERE id=$2`, [restore, id]);
    const after = await first(db, 'SELECT * FROM creator_links WHERE id=$1', [id]);
    await logChange(db, { entity: 'creator_link', id, ref: link.campaign, before: linkSnapshot(link), after: linkSnapshot(after), actor: 'creator' });
    await platform.events.emit(db, { type: 'link.updated', dedupeKey: `link:${id}:${restore ? 'restored' : 'archived'}:${Date.now()}`, creatorId, data: { link_id: Number(id), status: after.status } });
  });
}

// ---------- Lookups ----------
// Creator code or slug to the creator row. Live slug, then retired slug, then the old creator code.
async function resolveCreator(db, ref) {
  const key = String(ref || '').toLowerCase();
  if (!/^[a-z0-9-]{1,100}$/.test(key)) return null;
  const s = await first(db, `SELECT s.slug,s.retired_at,c.* FROM creator_slugs s JOIN creators c ON c.id=s.creator_id WHERE s.slug=$1`, [key]);
  if (s) return { creator: stripSlug(s), slug: s.retired_at ? await liveSlug(db, s.creator_id) || s.slug : s.slug, via: s.retired_at ? 'retired' : 'slug' };
  const c = await first(db, 'SELECT * FROM creators WHERE code=$1', [key]);
  return c ? { creator: c, slug: await liveSlug(db, c.id) || c.code, via: 'code' } : null;
}
const stripSlug = ({ slug, retired_at, ...creator }) => creator;
// The link row for /c/<slug>/<campaign>. The default link answers to no campaign and to 'main'. A rotated name still finds its link until the alias ends.
async function findLink(db, creatorId, campaign, utmCampaign = null) {
  const name = campaign || utmCampaign;
  if (!name || name === 'main') return first(db, 'SELECT * FROM creator_links WHERE creator_id=$1 AND is_default', [creatorId]) || null;
  const own = await first(db, 'SELECT * FROM creator_links WHERE creator_id=$1 AND campaign=$2', [creatorId, name]);
  if (own) return own;
  const alias = await first(db, 'SELECT l.*,a.expires_at AS alias_expires FROM creator_link_aliases a JOIN creator_links l ON l.id=a.link_id WHERE a.creator_id=$1 AND a.campaign=$2', [creatorId, name]);
  return alias ? { ...alias, via_alias: true, alias_ended: new Date(alias.alias_expires) <= new Date() } : null;
}

// ---------- Which link a click or sign-up belongs to (every screen that splits by link) ----------
// A counted click belongs to its link_id. A click from before clicks carried one (no link_id and no template) goes to the
// creator link with its utm_campaign; anything else is the main link. `k` is the alias of a clicks row.
const clickLinkSql = k => `COALESCE(${k}.link_id,(SELECT x.id FROM creator_links x WHERE x.creator_id=${k}.creator_id
  AND (x.is_default OR (${k}.link_template_id IS NULL AND x.campaign=${k}.utm->>'utm_campaign')) ORDER BY x.is_default LIMIT 1))`;
// A sign-up belongs to the link of the creator's latest counted click on that browser at or before it, the click store.credit
// credits; with no such click (the code typed on the form, a copied link) it is the main link's. `r` is the alias of a registrations row.
const regLinkSql = r => `COALESCE((SELECT ${clickLinkSql('k')} FROM credit_clicks k WHERE k.creator_id=${r}.creator_id AND k.cookie_id=${r}.cookie_id
  AND k.ts<=${r}.ts ORDER BY k.ts DESC,k.id DESC LIMIT 1),(SELECT x.id FROM creator_links x WHERE x.creator_id=${r}.creator_id AND x.is_default))`;

// ---------- Link list for a creator (portal and app) ----------
// Clicks (counted), sign-ups and attended over the same Brisbane window the rest of the app uses, split by clickLinkSql and regLinkSql.
// Self-referral sign-ups are left out like everywhere else.
// key: the screen asking (mobile), so it follows its own read_api flag; on the read API clicks, sign-ups and attended come from read.creatorLinks.
async function creatorLinks(pool, creator, env, { days = 30, now = new Date(), key = 'mobile', read } = {}) {
  const w = metrics.window(days, now), s = await settings(pool), slug = await publicSlug(pool, creator);
  const list = await rows(pool, `WITH k AS (SELECT ${clickLinkSql('k')} AS link_id FROM counted_clicks k WHERE k.creator_id=$1 AND k.ts>=$2 AND k.ts<$3),
      r AS (SELECT ${regLinkSql('r')} AS link_id,r.ts,r.attended_at FROM counted_registrations r WHERE r.creator_id=$1 AND ((r.ts>=$2 AND r.ts<$3) OR (r.attended_at>=$2 AND r.attended_at<$3)))
    SELECT ${LINK_COLS.split(',').map(c => 'l.' + c).join(',')},
      (SELECT count(*)::int FROM k WHERE k.link_id=l.id) AS clicks,
      (SELECT count(*)::int FROM clicks f WHERE f.link_id=l.id AND f.ts>=$2 AND f.ts<$3 AND NOT f.counted) AS filtered,
      (SELECT count(*)::int FROM r WHERE r.link_id=l.id AND r.ts>=$2 AND r.ts<$3) AS registrations,
      (SELECT count(*)::int FROM r WHERE r.link_id=l.id AND r.attended_at>=$2 AND r.attended_at<$3) AS attended
    FROM creator_links l WHERE l.creator_id=$1 ORDER BY l.is_default DESC,l.id`, [creator.id, w.since, w.until]);
  if (await require('../engine/attribution/screens').on(pool, key, read)) {
    const by = new Map((await require('../engine/attribution/read').creatorLinks(pool, creator.id, w)).map(r => [String(r.link_id), r])), main = by.get('null');
    for (const l of list) { const r = by.get(String(l.id)), m = l.is_default ? main : null;
      l.clicks = (r?.clicks || 0) + (m?.clicks || 0); l.registrations = (r?.signups || 0) + (m?.signups || 0); l.attended = (r?.attended || 0) + (m?.attended || 0); }
  }
  const active = list.filter(l => l.status !== 'archived' && !l.is_default).length;
  return { slug, code: slug, window: w, max_active: s.max_active_links, active, can_add: active < s.max_active_links, can_change_slug: await slugChangesLeft(pool, creator.id, s) > 0,
    paused: !!creator.paused_at, links: list.map(l => { const u = new URL(urlFor(env, s, slug, l, { sub: l.sub_id })), url = u.href; u.pathname += '/qr.svg'; return { ...l, id: String(l.id), url, qr_url: u.href }; }) };
}
async function slugChangesLeft(db, creatorId, s) {
  const used = Number((await first(db, "SELECT count(*) AS n FROM creator_slugs WHERE creator_id=$1 AND source='creator'", [creatorId])).n);
  return Math.max(0, s.slug_creator_changes - used);
}

// ---------- Destination (7.2 steps 8 and 9) ----------
const trackedParams = (url, { utm, slug, cid }) => {
  for (const k of ['creator', 'cid']) url.searchParams.delete(k);
  for (const [k, v] of Object.entries(utm)) if (v) url.searchParams.set(k, v);
  url.searchParams.set('creator', slug); url.searchParams.set('cid', cid);
  return url;
};
async function deviceTarget(db, link, device) {
  if (!['ios', 'android', 'desktop'].includes(device)) return null;
  const r = await first(db, `SELECT target_url FROM link_rules WHERE active AND match_device=$1 AND (scope='program' OR (scope='link' AND link_id=$2) OR (scope='template' AND template_id=$3))
    ORDER BY CASE scope WHEN 'link' THEN 0 WHEN 'template' THEN 1 ELSE 2 END,position,id LIMIT 1`, [device, link?.id || null, link?.template_id || null]);
  return r?.target_url || null;
}
// Returns the redirect target string. A reason that earns no credit sends the visitor to the workshop page with nothing identifying the creator.
// A creator page is drawn from blocks. The owner's own HTML page has none, so it is never a creator page template (it would show blank).
const blockTemplate = f => `COALESCE((SELECT s.format FROM funnel_steps s WHERE s.funnel_id=${f}.id AND s.deleted_at IS NULL ORDER BY s.position LIMIT 1),'')<>'html'`;
async function destination(system, { creator, slug, link, reason, utm, cid, device, incoming, now = new Date() }) {
  // With a workshop page set, home is that page itself: /w/<slug> would send the visitor back through /c.
  const { pool, env } = system, funnels = require('./funnels'), master = await funnels.master(pool), home = master ? `/f/${master.slug}` : `/w/${slug}`;
  if (reason === 'link_expired') return link?.expired_url || home;
  // No slug: the page would name a creator this visit does not credit.
  if (['link_paused', 'link_archived', 'creator_paused', 'agreement_missing'].includes(reason)) return '/w';
  const ctx = { utm, slug, cid }, rel = u => u.origin === 'http://internal' ? u.pathname + u.search : u.href;
  const url = href => trackedParams(new URL(href, 'http://internal'), ctx);
  const rule = await deviceTarget(pool, link, device);
  if (rule) return rel(url(rule));
  if (link?.destination_url) return rel(url(link.destination_url));
  // Workshop funnel R-F02: a link with no owner destination and no chosen funnel goes to the creator's own page. With a workshop page
  // set, only to the creator page built from it (block pages of a workshop type); otherwise straight to the workshop page below.
  const typeId = !master ? null : master.type_slug && master.format !== 'html' ? master.workshop_type_id : 0;
  // The page the team picked sits on the creator's main link, so it also covers their other links.
  const picked = link?.funnel_id || (await first(pool, 'SELECT funnel_id FROM creator_links WHERE creator_id=$1 AND is_default', [creator.id]))?.funnel_id;
  if (!picked && typeId !== 0 && await first(pool, `SELECT 1 AS x FROM creator_pages p JOIN workshop_types t ON t.id=p.workshop_type_id AND t.status='active'
    WHERE p.creator_id=$1 AND p.enabled AND ($2::bigint IS NULL OR t.id=$2) AND EXISTS (SELECT 1 FROM funnels f WHERE f.workshop_type_id=t.id AND f.status='published' AND ${blockTemplate('f')}) LIMIT 1`,
  [creator.id, typeId])) return rel(url(master ? `/j/${slug}/${master.type_slug}` : `/j/${slug}`));
  const funnel = await funnels.destination(pool, creator.id, link ? link.campaign : utm.utm_campaign);
  if (funnel) return rel(url(funnel));
  if (link?.template_id) {
    const lt = require('./link-templates'), t = await lt.get(pool, link.template_id);
    if (t && t.status === 'active') {
      const full = new URL((await lt.resolve(pool, await lt.bySlug(pool, t.slug), creator, { incoming: utm, clickId: cid, base: env.PUBLIC_URL })).url);
      return rel(trackedParams(full, ctx));
    }
  }
  return rel(url(home));
}

const deviceOf = ua => /iPhone|iPad|iPod/i.test(ua) ? 'ios' : /Android/i.test(ua) ? 'android' : /Windows NT|Macintosh|X11|CrOS|Linux/i.test(ua) ? 'desktop' : 'other';
// Rotation key for a new random campaign name.
const rotated = () => 'r' + crypto.randomBytes(4).toString('hex');

module.exports = { publicSlug, mainUrl, linkPath, SLUG_RE, RESERVED, PLATFORMS, SOURCES, STATUSES, SUB_RE, DEFAULTS, LINK_COLS, settings, saveSettings, forget, audit, logChange, slugProblem, slugify, freeSlug, liveSlug, claimSlug, changeSlug,
  slugChangesLeft, urlFor, campaignUtm, linkSnapshot, insertLink, ensureLinks, backfill, applyTemplateToAll, createLink, teamLink, archiveLink, cleanCampaign, resolveCreator, findLink, creatorLinks,
  clickLinkSql, regLinkSql, blockTemplate, destination, deviceTarget, deviceOf, rotated, trackedParams };
