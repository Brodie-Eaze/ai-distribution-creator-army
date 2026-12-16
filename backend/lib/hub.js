const crypto = require('node:crypto');
const { transaction } = require('./db');
const { rows, first, fail, emptyMetrics } = require('./store');
const { window, dayOf, dayKeys } = require('./metrics');

// Passwords: scrypt with a per-user salt, stored as scrypt$N$r$p$salt$hash.
const SCRYPT = { N: 16384, r: 8, p: 1 };
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('base64url');
  const hash = crypto.scryptSync(password, salt, 32, SCRYPT).toString('base64url');
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt}$${hash}`;
}
function checkPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt' || typeof password !== 'string') return false;
  const [, N, r, p, salt, hash] = parts, expected = Buffer.from(hash, 'base64url');
  const actual = crypto.scryptSync(password, salt, expected.length, { N: +N, r: +r, p: +p });
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
// An unknown email still pays for one scrypt, so the reply time does not say who is a creator (review 15 Dec, 5).
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('base64url'));
function newPassword(b) {
  const pw = typeof b.password === 'string' ? b.password : '';
  if (pw.length < 10 || pw.length > 200) fail(400, 'Use a password with at least 10 characters.');
  if (pw !== b.confirm) fail(400, 'The two passwords do not match.');
  return pw;
}
async function setPassword(pool, creator, b) {
  if (creator.password_hash && !checkPassword(b.current || '', creator.password_hash)) fail(400, 'Your current password is not right.');
  await rows(pool, 'UPDATE creators SET password_hash=$1 WHERE id=$2', [hashPassword(newPassword(b)), creator.id]);
}
async function login(store, email, password) {
  if (typeof email !== 'string' || !email.trim() || typeof password !== 'string') return null;
  const c = await first(store.pool, "SELECT * FROM creators WHERE email_hmac=$1 AND status='active' AND password_hash IS NOT NULL", [store.privacy.email(email)]);
  if (!c) { checkPassword(password, DUMMY_HASH); return null; }
  return checkPassword(password, c.password_hash) ? store.decode(c) : null;
}
// Creators approved before email_hmac existed take it from their application.
const backfill = pool => transaction(pool, db => db.query('UPDATE creators c SET email_hmac=a.email_hmac FROM applications a WHERE a.id=c.application_id AND c.email_hmac IS NULL'));

const platforms = ['any', 'instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'x'];
const types = ['image', 'reel', 'caption', 'video script', 'hook', 'story', 'email'];
const kinds = ['content', 'lesson', 'announcement', 'drop'];
const text = (v, max, message) => { const t = typeof v === 'string' ? v.trim() : ''; if (!t || t.length > max) fail(400, message); return t; };
const optional = (v, max) => (typeof v === 'string' ? v.trim() : '').slice(0, max);
function videoEmbed(value) {
  if (!value) return '';
  let u; try { u = new URL(value); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\./, '');
  let m;
  if (host === 'youtube.com' && u.pathname === '/watch' && /^[\w-]{6,20}$/.test(u.searchParams.get('v') || '')) return `https://www.youtube-nocookie.com/embed/${u.searchParams.get('v')}`;
  if (host === 'youtu.be' && (m = /^\/([\w-]{6,20})$/.exec(u.pathname))) return `https://www.youtube-nocookie.com/embed/${m[1]}`;
  if (host === 'loom.com' && (m = /^\/(?:share|embed)\/([0-9a-f]{20,40})$/.exec(u.pathname))) return `https://www.loom.com/embed/${m[1]}`;
  if (host === 'vimeo.com' && (m = /^\/(\d{5,12})$/.exec(u.pathname))) return `https://player.vimeo.com/video/${m[1]}`;
  return null;
}
function imageUrl(value) {
  if (!value) return '';
  try { const u = new URL(value); if (u.protocol === 'https:') return u.toString(); } catch { /* fall through */ }
  fail(400, 'Images must be an https link.');
}
async function saveItem(pool, kind, b, media = null) {
  if (!kinds.includes(kind)) fail(404);
  const item = {
    title: text(b.title, 140, 'Give it a title of up to 140 characters.'),
    section: optional(b.section, 80),
    platform: platforms.includes(b.platform) ? b.platform : 'any',
    item_type: media ? (media.kind === 'video' ? 'reel' : 'image') : types.includes(b.item_type) ? b.item_type : (kind === 'content' ? 'caption' : ''),
    body: kind === 'announcement' || kind === 'lesson' || kind === 'content' ? text(b.body, 20000, 'Add the text.') : '',
    image_url: imageUrl(optional(b.image_url, 500)),
    video_url: optional(b.video_url, 500),
    link_url: imageUrl(optional(b.link_url, 500)),
    pinned: b.pinned === 'on' || b.pinned === true,
    position: Math.max(0, Math.min(9999, parseInt(b.position, 10) || 0)),
    published: b.published === 'on' || b.published === true
  };
  if (kind === 'content') {
    if (media) Object.assign(item, { media_url: media.url, media_kind: media.kind });
    else if (b.remove_media === 'on') Object.assign(item, { media_url: '', media_kind: '' });
  }
  if (item.video_url && videoEmbed(item.video_url) === null) fail(400, 'Videos must be a YouTube, Loom or Vimeo link.');
  const values = [item.title, item.section, item.platform, item.item_type, item.body, item.image_url, item.video_url, item.pinned, item.position, item.published, item.link_url];
  if (/^\d+$/.test(b.id || '')) {
    const r = await first(pool, `UPDATE hub_items SET title=$1,section=$2,platform=$3,item_type=$4,body=$5,image_url=$6,video_url=$7,pinned=$8,position=$9,published=$10,link_url=$11,media_url=COALESCE($14,media_url),media_kind=COALESCE($15,media_kind),updated_at=now()
      WHERE id=$12 AND kind=$13 AND deleted_at IS NULL RETURNING id`, [...values, b.id, kind, item.media_url ?? null, item.media_kind ?? null]);
    if (!r) fail(404); return r.id;
  }
  return (await first(pool, `INSERT INTO hub_items(title,section,platform,item_type,body,image_url,video_url,pinned,position,published,link_url,kind,media_url,media_kind)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`, [...values, kind, item.media_url || '', item.media_kind || ''])).id;
}
async function deleteItem(pool, kind, id) {
  const r = await first(pool, 'UPDATE hub_items SET deleted_at=now() WHERE id=$1 AND kind=$2 AND deleted_at IS NULL RETURNING id', [id, kind]);
  if (!r) fail(404);
}
// Content the owner has placed in the console (kit_position set) comes first, in that order; the rest keeps the old section order.
const ORDER = { announcement: 'pinned DESC,created_at DESC', drop: 'pinned DESC,created_at DESC', content: 'kit_position NULLS LAST,min(id) OVER (PARTITION BY section),position,id' };
const items = (pool, kind, all = false) => rows(pool, `SELECT * FROM hub_items WHERE kind=$1 AND deleted_at IS NULL ${all ? '' : 'AND published'}
  ORDER BY ${ORDER[kind] || 'min(id) OVER (PARTITION BY section),position,id'}`, [kind]);
// A creator sees items for their niche plus the ones for everyone. No niche picked: everything.
// Media first is the old default; once the owner has placed anything, their order is the order creators see.
const forAudience = (list, audience) => {
  const mine = list.filter(i => !audience || !i.section || i.section === 'Anyone' || i.section === audience);
  return list.some(i => i.kit_position != null) ? mine : mine.sort((a, b) => !!b.media_url - !!a.media_url);
};
// The kit: the one list of kit pieces every count and screen uses (portal kit, nav badge, bell, app feed and inbox).
// Hooks are not kit pieces (they live on Hooks); a text-only caption is.
const isKitPiece = i => i.item_type !== 'hook';
const kit = async (pool, audience) => forAudience((await items(pool, 'content')).filter(isKitPiece), audience);
const audiences = async pool => ['Anyone', ...(await rows(pool, "SELECT DISTINCT section FROM hub_items WHERE kind IN ('content','drop') AND section NOT IN ('','Anyone') AND deleted_at IS NULL ORDER BY section")).map(r => r.section)];
async function setAudience(pool, creatorId, value) {
  const list = await audiences(pool), v = String(value || '');
  if (v && !list.includes(v)) fail(400, 'Pick a niche from the list.');
  await pool.query('UPDATE creators SET audience=$1 WHERE id=$2', [v === 'Anyone' ? '' : v, creatorId]);
}
// Content kit editing from the console gallery. Each call is one idempotent write: the same patch twice leaves the same row.
const KIT_TYPES = ['reel', 'image', 'story', 'caption', 'hook'];
const KIT_PLATFORMS = ['instagram', 'tiktok', 'youtube', 'facebook', 'any'];
async function kitPatch(pool, id, b) {
  if (!/^\d{1,18}$/.test(String(id))) fail(404);
  const cur = await first(pool, "SELECT * FROM hub_items WHERE id=$1 AND kind='content' AND deleted_at IS NULL", [id]);
  if (!cur) fail(404);
  const has = k => Object.prototype.hasOwnProperty.call(b, k), flag = v => v === true || v === 'on' || v === 'true' || v === '1';
  const next = { title: cur.title, body: cur.body, item_type: cur.item_type, platform: cur.platform, published: cur.published, banner: cur.banner };
  if (has('title')) next.title = text(b.title, 140, 'Give it a title of up to 140 characters.');
  if (has('body')) { const v = typeof b.body === 'string' ? b.body.trim() : ''; if (v.length > 2200) fail(400, 'Captions can be up to 2200 characters.'); next.body = v; }
  if (has('item_type')) { if (!KIT_TYPES.includes(b.item_type)) fail(400, 'Pick a type from the list.'); next.item_type = b.item_type; }
  if (has('platform')) { if (!KIT_PLATFORMS.includes(b.platform)) fail(400, 'Pick a platform from the list.'); next.platform = b.platform; }
  if (has('published')) next.published = flag(b.published);
  if (has('banner')) next.banner = flag(b.banner);
  // Making something a banner shows it. Hiding a piece turns a banner back into a tile.
  if (has('banner') && next.banner && !has('published')) next.published = true;
  if (!next.published) next.banner = false;
  await rows(pool, 'UPDATE hub_items SET title=$1,body=$2,item_type=$3,platform=$4,published=$5,banner=$6,updated_at=now() WHERE id=$7', [next.title, next.body, next.item_type, next.platform, next.published, next.banner, id]);
  return { ...cur, ...next };
}
// Swap a piece's photo or video. A photo becomes the picture; a video makes it a reel and clears the old still.
async function kitMedia(pool, id, media) {
  if (!/^\d{1,18}$/.test(String(id))) fail(404);
  const r = await first(pool, `UPDATE hub_items SET media_url=$2,media_kind=$3,image_url=CASE WHEN $3='video' THEN '' ELSE image_url END,
    item_type=CASE WHEN $3='video' THEN 'reel' WHEN item_type='reel' THEN 'image' ELSE item_type END,updated_at=now()
    WHERE id=$1 AND kind='content' AND deleted_at IS NULL RETURNING *`, [id, media.url, media.kind]);
  if (!r) fail(404);
  return r;
}
// A video's own frame as its cover, for the app and for grids. of: the video it was taken from, so a late one never lands on a video that replaced it.
async function kitCover(pool, id, of, url) {
  return (await rows(pool, "UPDATE hub_items SET image_url=$3 WHERE id=$1 AND kind='content' AND media_kind='video' AND media_url=$2 AND COALESCE(image_url,'')='' AND deleted_at IS NULL RETURNING id", [id, of, url])).length > 0;
}
// ids: the whole gallery in its new order. Anything the list leaves out keeps its relative place after the listed ones.
async function kitReorder(pool, ids) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(String))];
  if (!list.length || list.length > 2000 || !list.every(i => /^\d{1,18}$/.test(i))) fail(400, 'Send the items in their new order.');
  await transaction(pool, async db => {
    const live = (await db.query("SELECT id FROM hub_items WHERE kind='content' AND deleted_at IS NULL AND id=ANY($1::bigint[])", [list])).rows.length;
    if (live !== list.length) fail(404);
    await db.query("UPDATE hub_items h SET kit_position=o.pos FROM (SELECT x.id,x.pos-1 AS pos FROM unnest($1::bigint[]) WITH ORDINALITY AS x(id,pos)) o WHERE h.id=o.id", [list]);
    // Idempotent: unlisted placed items are renumbered after the listed ones, so a retried request lands on the same rows.
    await db.query("UPDATE hub_items h SET kit_position=$1+r.n FROM (SELECT id,row_number() OVER (ORDER BY kit_position,id)-1 AS n FROM hub_items WHERE kind='content' AND deleted_at IS NULL AND kit_position IS NOT NULL AND id<>ALL($2::bigint[])) r WHERE h.id=r.id", [list.length, list]);
  });
}
// New pieces land at the top of the gallery.
async function kitPlaceFirst(pool, id) {
  await rows(pool, "UPDATE hub_items SET kit_position=(SELECT COALESCE(min(kit_position),0)-1 FROM hub_items WHERE kind='content' AND deleted_at IS NULL) WHERE id=$1 AND kind='content'", [id]);
}
async function kitRestore(pool, id) {
  const r = await first(pool, "UPDATE hub_items SET deleted_at=NULL,updated_at=now() WHERE id=$1 AND kind='content' AND deleted_at IS NOT NULL RETURNING id", [id]);
  if (!r) fail(404);
}
const item = (pool, kind, id) => first(pool, 'SELECT * FROM hub_items WHERE id=$1 AND kind=$2 AND deleted_at IS NULL', [id, kind]);
// Lessons may say {{terms.window_days}}: it is filled from the terms in force, so a lesson never states a window the creator is not on.
async function lessons(pool, creatorId) {
  const done = new Set((await rows(pool, 'SELECT lesson_id FROM lesson_progress WHERE creator_id=$1', [creatorId])).map(r => String(r.lesson_id)));
  const days = String((await require('../engine/attribution/terms').at(pool)).windowMs / 86400000);
  return (await items(pool, 'lesson')).map(l => ({ ...l, body: String(l.body || '').replace(/\{\{\s*terms\.window_days\s*\}\}/g, days), done: done.has(String(l.id)) }));
}
async function complete(pool, creatorId, lessonId, undo) {
  if (!await first(pool, "SELECT id FROM hub_items WHERE id=$1 AND kind='lesson' AND published AND deleted_at IS NULL", [lessonId])) fail(404);
  if (undo) await rows(pool, 'DELETE FROM lesson_progress WHERE creator_id=$1 AND lesson_id=$2', [creatorId, lessonId]);
  else await rows(pool, 'INSERT INTO lesson_progress(creator_id,lesson_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [creatorId, lessonId]);
}

// Leaderboard: display names and photos only. Opted-out creators show as "Hidden creator", with no photo, to everyone but themselves.
// key: which screen asks (portal_leaderboard or mobile), so each follows its own read_api flag.
async function leaderboard(store, viewerId, range, key = 'portal_leaderboard', read) {
  const win = window(30), since = range === 'all' ? new Date(0) : win.since;
  const metrics = await require('../engine/attribution/screens').grouped(store.pool, key, null, since, win.until, read);
  const creators = (await rows(store.pool, "SELECT id,display_name,leaderboard_visible,photo_url FROM creators WHERE status='active'")).map(c => store.decode(c));
  // Campaign earnings count on the board: AUD cents added in the period, net of reversals.
  const content = {};
  for (const r of await rows(store.pool, "SELECT creator_id,sum(amount-reversed_amount)::bigint AS v FROM content_earnings WHERE ts>=$1 AND ts<$2 GROUP BY creator_id", [since, win.until])) content[r.creator_id] = Number(r.v);
  return creators.map(c => {
    const m = metrics[c.id] || emptyMetrics(), me = String(c.id) === String(viewerId);
    const shown = c.leaderboard_visible || me;
    return { me, name: shown ? c.display_name : 'Hidden creator', photo: shown && /^\/media\/[a-f0-9]{40}\.(png|jpg|webp)$/.test(c.photo_url || '') ? c.photo_url : '', registrations: m.registrations, partners: m.partners, clicks: m.clicks, content: content[c.id] || 0 };
  }).sort((a, b) => b.partners - a.partners || b.content - a.content || b.registrations - a.registrations || b.clicks - a.clicks || a.name.localeCompare(b.name))
    .map((r, i) => ({ ...r, rank: i + 1 }));
}
async function settings(store, creator, b) {
  const name = text(b.display_name, 60, 'Enter a display name with 1 to 60 characters.');
  if (/[\u0000-\u001f\u007f]/.test(name)) fail(400, 'Enter a display name with 1 to 60 characters.');
  await rows(store.pool, 'UPDATE creators SET display_name=$1,leaderboard_visible=$2 WHERE id=$3',
    [store.privacy.encrypt(name, 'creators.display_name'), b.leaderboard_visible === 'on', creator.id]);
}

// Owner side.
const audit = (pool, action, target = '', detail = null) => rows(pool, 'INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', [String(action).slice(0, 80), String(target).slice(0, 80), detail == null ? null : String(detail).slice(0, 500)]);
const auditLog = pool => rows(pool, 'SELECT * FROM admin_audit ORDER BY ts DESC,id DESC LIMIT 50');
async function note(store, id, value) {
  const v = optional(value, 4000);
  const r = await first(store.pool, 'UPDATE creators SET owner_note_enc=$1 WHERE id=$2 RETURNING id', [v ? store.privacy.encrypt(v, 'creators.owner_note') : null, id]);
  if (!r) fail(404);
}
const readNote = (store, c) => c.owner_note_enc ? store.privacy.decrypt(c.owner_note_enc, 'creators.owner_note') : '';
async function rename(store, id, value) {
  const name = text(value, 60, 'Enter a display name with 1 to 60 characters.');
  const r = await first(store.pool, 'UPDATE creators SET display_name=$1 WHERE id=$2 RETURNING id', [store.privacy.encrypt(name, 'creators.display_name'), id]);
  if (!r) fail(404);
}
async function resetPassword(pool, id) {
  const r = await first(pool, 'UPDATE creators SET password_hash=NULL WHERE id=$1 RETURNING id', [id]);
  if (!r) fail(404);
}
async function creatorById(store, id) {
  if (!/^\d{1,18}$/.test(String(id))) fail(404);
  const c = store.decode(await first(store.pool, 'SELECT * FROM creators WHERE id=$1', [id]));
  if (!c) fail(404); return c;
}
async function lastActivity(pool) {
  const out = {};
  for (const r of await rows(pool, `SELECT creator_id,max(ts) AS ts FROM (SELECT creator_id,ts FROM counted_clicks UNION ALL SELECT creator_id,ts FROM counted_registrations WHERE creator_id IS NOT NULL) a GROUP BY creator_id`)) out[r.creator_id] = r.ts;
  return out;
}
// read: classic home on the read API (flag read_api_home). Counts and commission come from read.js; applications stay as they are.
async function overview(pool, days, read = false) {
  const win = window(days), since = win.since, screens = require('../engine/attribution/screens');
  // Clicks, sign-ups and attendance are the sums of the creator figures (groupedMetrics), so this page and every creator row agree.
  const sum = Object.values(await screens.grouped(pool, 'home', null, since, win.until, read)).reduce((a, m) => ({ clicks: a.clicks + m.clicks, registrations: a.registrations + m.registrations, attended: a.attended + m.attended }), { clicks: 0, registrations: 0, attended: 0 });
  const r = { ...sum, ...await first(pool, `SELECT
    (SELECT count(*) FROM applications WHERE created_at>=$1 AND created_at<$2)::int AS applications,
    (SELECT count(*) FROM creators WHERE created_at>=$1 AND created_at<$2)::int AS approved,
    (SELECT count(*) FROM applications WHERE status='pending')::int AS pending_applications`, [since, win.until]) };
  const money = read ? await require('../engine/attribution/read').adminMoney(pool, win) : await rows(pool, `SELECT p.currency,
    COALESCE(sum(c.amount-c.reversed_amount) FILTER (WHERE c.status='pending'),0) AS pending,
    COALESCE(sum(c.amount-c.reversed_amount) FILTER (WHERE c.status='paid' AND c.paid_at>=$1 AND c.paid_at<$2),0) AS paid
    FROM commissions c JOIN payments p ON p.id=c.payment_id GROUP BY p.currency`, [since, win.until]);
  return { ...r, money };
}
// payable is exactly what payouts.payAll records: lines the creator side calls available (hold passed, fees confirmed, post approved), net of open clawbacks.
// held is pending only because the hold has not passed; waiting is pending on Stripe fees; review is held by the owner for review (never payable until cleared).
// owed is money the creator owes back (positive); payable is already net of it.
async function pendingPayouts(store, now = Date.now()) {
  const { commissionState, contentState, lineKey, minimumCents } = require('./payouts'); // late require: payouts.js requires this file
  const com = await rows(store.pool, `SELECT c.id,c.creator_id,p.currency,c.status,c.amount,c.reversed_amount,c.review_status,c.payable_at,p.fee_pending,p.status AS payment_status,p.ts AS payment_ts
    FROM commissions c JOIN payments p ON p.id=c.payment_id
    WHERE c.payout_request_id IS NULL AND ((c.status='pending' AND p.status='seat') OR (c.status='clawback_owed' AND c.settled_at IS NULL))`);
  const con = await rows(store.pool, `SELECT e.id,e.creator_id,'aud' AS currency,e.status,e.amount,e.reversed_amount,e.ts,s.status AS sub_status,s.flagged_at
    FROM content_earnings e JOIN content_submissions s ON s.id=e.submission_id
    WHERE e.payout_request_id IS NULL AND (e.status='pending' OR (e.status='clawback_owed' AND e.settled_at IS NULL))`);
  const groups = new Map();
  const add = (r, state, content) => {
    const k = `${r.creator_id}:${r.currency}`;
    if (!groups.has(k)) groups.set(k, { creator_id: r.creator_id, currency: r.currency, payable: 0, waiting: 0, held: 0, review: 0, owed: 0, n: 0, ids: [] });
    const g = groups.get(k), v = Number(r.amount) - Number(r.reversed_amount);
    if (r.status === 'clawback_owed') { g.payable += v; g.owed -= v; g.ids.push((content ? 'e' : 'c') + r.id); return; }
    // Content lines on posts that are not approved, or are flagged, are not counted (unchanged).
    if (content && !(r.sub_status === 'approved' && !r.flagged_at)) return;
    g.n++;
    if (state === 'available') { g.payable += v; g.ids.push((content ? 'e' : 'c') + r.id); } else if (r.review_status === 'held') g.review += v; else if (r.fee_pending) g.waiting += v; else g.held += v;
  };
  for (const r of com) add(r, commissionState(r, now), false);
  for (const r of con) add(r, contentState(r, now), true);
  const out = [...groups.values()];
  const names = {};
  for (const c of await rows(store.pool, 'SELECT id,code,display_name FROM creators')) names[c.id] = store.decode(c);
  // below: payAll refuses an AUD amount under the payout minimum (an A$ figure), so it is shown as waiting, never as something to pay.
  const minimum = await minimumCents(store.pool);
  return out.filter(r => r.n || r.owed).sort((a, b) => Number(a.creator_id) - Number(b.creator_id)).map(({ ids, ...r }) => ({ ...r, lines: lineKey(ids), name: names[r.creator_id]?.display_name || '', code: names[r.creator_id]?.code || '',
    minimum, below: r.currency === 'aud' && r.payable > 0 && r.payable < minimum }));
}

// Post log: creators mark what they posted. Feeds streaks for them and usage counts for the owner.
const TZ = 'Australia/Brisbane';
async function logPost(pool, creatorId, itemId, platform) {
  // Only what this creator can see: posts and hooks for their niche, and pieces the team picked and shared. Anything else is not found.
  const c = await first(pool, 'SELECT id,audience FROM creators WHERE id=$1', [creatorId]);
  const it = c && [...forAudience(await items(pool, 'content'), c.audience), ...await require('./kits').library(pool, c)].find(i => String(i.id) === String(itemId));
  if (!it) fail(404);
  const p = it.platform !== 'any' ? it.platform : platform;
  if (!platforms.includes(p) || p === 'any') fail(400, 'Choose where you posted it.');
  if ((await first(pool, "SELECT count(*)::int n FROM creator_posts WHERE creator_id=$1 AND posted_at>now()-interval '1 day'", [creatorId])).n >= 50) fail(429);
  await rows(pool, 'INSERT INTO creator_posts(creator_id,item_id,platform) VALUES($1,$2,$3)', [creatorId, itemId, p]);
}
async function postStats(pool, creatorId) {
  const byItem = {};
  for (const r of await rows(pool, 'SELECT item_id,count(*)::int n FROM creator_posts WHERE creator_id=$1 GROUP BY item_id', [creatorId])) byItem[r.item_id] = r.n;
  const days = (await rows(pool, `SELECT DISTINCT (posted_at AT TIME ZONE '${TZ}')::date d FROM creator_posts WHERE creator_id=$1 ORDER BY d DESC LIMIT 400`, [creatorId])).map(r => +new Date(r.d));
  const today = +new Date(new Date().toLocaleDateString('en-CA', { timeZone: TZ })), day = 86400000;
  let streak = 0;
  if (days.length && today - days[0] <= day) { streak = 1; while (streak < days.length && days[streak - 1] - days[streak] === day) streak++; }
  const week = (await first(pool, "SELECT count(*)::int n FROM creator_posts WHERE creator_id=$1 AND posted_at>now()-interval '7 days'", [creatorId])).n;
  return { byItem, streak, week, total: Object.values(byItem).reduce((a, b) => a + b, 0) };
}
const MILESTONES = [['First click', 'clicks', 1], ['25 clicks', 'clicks', 25], ['100 clicks', 'clicks', 100], ['First sign-up', 'registrations', 1],
  ['10 sign-ups', 'registrations', 10], ['First attendee', 'attended', 1], ['First partner', 'partners', 1], ['5 partners', 'partners', 5]];
const milestones = all => MILESTONES.map(([label, key, target]) => ({ label, key, target, have: all[key], done: all[key] >= target }));
const postOfDay = list => list.length ? list[Math.floor(Date.now() / 86400000) % list.length] : null;
async function campaignLinks(pool, creatorId) {
  const out = {};
  for (const l of await rows(pool, 'SELECT source,campaign FROM creator_links WHERE creator_id=$1 AND archived_at IS NULL ORDER BY id DESC', [creatorId])) out[l.source] ||= l.campaign;
  return out;
}
async function contentUsage(pool) {
  const out = {};
  for (const r of await rows(pool, 'SELECT item_id,count(*)::int n,count(DISTINCT creator_id)::int creators FROM creator_posts GROUP BY item_id')) out[r.item_id] = r;
  return out;
}
async function attention(store) {
  const rs = await rows(store.pool, `SELECT c.id,c.code,c.display_name,c.created_at,c.password_hash IS NOT NULL AS has_password,c.agreement_accepted_at,
    (SELECT max(ts) FROM counted_clicks k WHERE k.creator_id=c.id) AS last_click,(SELECT max(posted_at) FROM creator_posts p WHERE p.creator_id=c.id) AS last_post
    FROM creators c WHERE c.status='active' ORDER BY c.created_at`);
  const week = Date.now() - 7 * 86400000, out = [];
  for (const r of rs) {
    const c = store.decode(r), why = [];
    if (!c.agreement_accepted_at) why.push('agreement not accepted');
    if (!c.last_click && +c.created_at < Date.now() - 3 * 86400000) why.push('no clicks yet');
    else if (c.last_click && +c.last_click < week) why.push('no clicks in 7 days');
    if (!c.has_password) why.push('no password set');
    if (why.length) out.push({ ...c, why });
  }
  return out;
}
// Home chart: creator-attributed clicks and sign-ups only, so it matches the creator table. One row per Brisbane day, today last.
async function daily(pool, days, read = false) {
  const win = window(days), at = [win.since, win.until], by = {};
  if (read) { const r = new Map((await require('../engine/attribution/read').adminDaily(pool, win)).map(x => [x.day, x]));
    return dayKeys(days).map(day => ({ day, clicks: r.get(day)?.clicks || 0, registrations: r.get(day)?.signups || 0, earned: r.get(day)?.earned || 0 })); }
  const add = (list, key) => { for (const r of list) (by[r.d] ||= {})[key] = Number(r.n); };
  add(await rows(pool, `SELECT ${dayOf('ts')} AS d,count(*) AS n FROM counted_clicks WHERE creator_id IS NOT NULL AND ts>=$1 AND ts<$2 GROUP BY 1`, at), 'clicks');
  add(await rows(pool, `SELECT ${dayOf('ts')} AS d,count(*) AS n FROM counted_registrations WHERE creator_id IS NOT NULL AND ts>=$1 AND ts<$2 GROUP BY 1`, at), 'registrations');
  add(await rows(pool, `SELECT ${dayOf('c.ts')} AS d,sum(c.amount-c.reversed_amount) AS n FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.currency='aud' AND c.ts>=$1 AND c.ts<$2 GROUP BY 1`, at), 'earned');
  return dayKeys(days).map(day => ({ day, clicks: by[day]?.clicks || 0, registrations: by[day]?.registrations || 0, earned: by[day]?.earned || 0 }));
}

// Rules check: every scenario but one right to pass (PASS_MARK). Answers live only on the server.
const QUIZ = [
  ['A Reel opens with #ad and says you will be at Thursday\'s free workshop, with your link in the caption.', true, 'Disclosed at the start and only says what is true.'],
  ['A caption says "My friend made $10k in his first month doing this."', false, 'Any income figure is an income claim, even about someone else.'],
  ['A story shows a screenshot of your commission notification.', false, 'Earnings screenshots imply results. They are never allowed.'],
  ['You put the link in your bio only, so you skip #ad on the post that points to it.', false, 'Every post that sends people to your link needs the disclosure.'],
  ['"Join and you will get clients, guaranteed."', false, 'No guarantees of any kind, including clients or results.'],
  ['You rewrite an approved hook in your own words without changing what it claims.', true, 'Restyle freely. Never change a claim.'],
  ['You message 200 people who never followed you and send them your link.', false, 'No cold messaging. Only people who chose to hear from you.'],
  ['You run a paid search ad on the words "AI Distribution".', false, 'Creators do not run paid ads on AI Distribution\'s name.'],
  ['You say "I have been a partner for a year" when you have not.', false, 'Speak as yourself. Never claim experience you do not have.'],
  ['You say "Only 3 spots left tonight" when nobody told you that.', false, 'Never invent urgency or deadlines.'],
  ['You tell people the workshop is free, live on Zoom, and they can ask questions at the end.', true, 'All true and approved.']
];
const PASS_MARK = QUIZ.length - 1;
// The one line every surface uses to say what passing takes, so the words follow PASS_MARK.
const quizRule = () => `${PASS_MARK} of ${QUIZ.length} right to pass.`;
const quiz = () => QUIZ.map(([q], i) => ({ i, q }));
async function gradeQuiz(pool, creatorId, b) {
  const results = QUIZ.map(([q, ok, why], i) => ({ q, ok, why, answer: b['q' + i], right: b['q' + i] === (ok ? 'yes' : 'no') }));
  const score = results.filter(r => r.right).length, passed = score >= PASS_MARK;
  if (passed) await rows(pool, 'UPDATE creators SET quiz_passed_at=COALESCE(quiz_passed_at,now()) WHERE id=$1', [creatorId]);
  return { results, score, total: QUIZ.length, passed };
}
// Post review: creators submit live post links. The first three must be approved.
async function submit(pool, creatorId, b) {
  let u; try { u = new URL(String(b.url || '').trim()); } catch { fail(400, 'Paste the full link to your post.'); }
  if (u.protocol !== 'https:' || u.href.length > 500) fail(400, 'Paste the full https link to your post.');
  const platform = platforms.includes(b.platform) && b.platform !== 'any' ? b.platform : fail(400, 'Choose the platform.');
  if ((await first(pool, "SELECT count(*)::int n FROM submissions WHERE creator_id=$1 AND created_at>now()-interval '1 day'", [creatorId])).n >= 20) fail(429);
  return first(pool, 'INSERT INTO submissions(creator_id,url,platform) VALUES($1,$2,$3) RETURNING id', [creatorId, u.href, platform]);
}
const submissions = (pool, creatorId) => rows(pool, 'SELECT * FROM submissions WHERE creator_id=$1 ORDER BY created_at DESC LIMIT 50', [creatorId]);
async function reviewQueue(store) {
  const list = await rows(store.pool, `SELECT s.*,c.display_name,c.code,(SELECT count(*)::int FROM submissions x WHERE x.creator_id=s.creator_id AND x.status='approved') approved
    FROM submissions s JOIN creators c ON c.id=s.creator_id ORDER BY (s.status='pending') DESC,s.created_at DESC LIMIT 200`);
  return list.map(r => store.decode(r));
}
// Review decisions: approve, or reject with a reason code shown to the creator in plain English. Every decision is audited.
const REJECT_REASONS = {
  requirements_not_met: 'The post does not meet the posting requirements.',
  missing_or_unclear_proof: 'The link is missing, private or we could not see the post.',
  wrong_or_unrelated_submission: 'The link is not a post for this program.',
  fake_or_manipulated_proof: 'The post or proof looks edited or not genuine.',
  policy_or_safety_issue: 'The post breaks the posting rules.',
  other: 'See the note from the team.'
};
async function review(pool, id, decision, code, details) {
  if (!['approved', 'rejected'].includes(decision)) fail(400);
  if (decision === 'rejected' && !Object.hasOwn(REJECT_REASONS, code)) fail(400, 'Choose a reason.');
  const note = optional(details, 500);
  if (code === 'other' && decision === 'rejected' && !note) fail(400, 'Add a note when the reason is other.');
  await transaction(pool, async db => {
    const r = await first(db, 'UPDATE submissions SET status=$1,reason_code=$2,reason=$3,reviewed_at=now() WHERE id=$4 RETURNING id',
      [decision, decision === 'rejected' ? code : null, note, id]);
    if (!r) fail(404);
    await db.query('INSERT INTO admin_audit(action,target) VALUES($1,$2)', [`post review ${decision}${decision === 'rejected' ? ' ' + code : ''}`, String(id)]);
  });
}

// Bell: recent events from existing tables. shortcut: no read state, the count is the last 7 days; add a seen_at column if creators ask for unread.
const notifications = (pool, creatorId) => rows(pool, `SELECT * FROM (
  SELECT c.ts,'Commission earned' AS title,'/hub/payouts' AS href FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.creator_id=$1 AND c.status<>'clawback_owed' AND p.status='seat'
  UNION ALL SELECT paid_at,'Payout marked paid','/hub/payouts' FROM payout_requests WHERE creator_id=$1 AND status='paid'
  UNION ALL SELECT payout_details_changed_at,'Payout details changed','/hub/settings#payout' FROM creators WHERE id=$1 AND payout_details_changed_at IS NOT NULL
  UNION ALL SELECT created_at,title,'/hub' FROM hub_items WHERE kind='announcement' AND published AND deleted_at IS NULL
) n WHERE ts>now()-interval '30 days' ORDER BY ts DESC LIMIT 8`, [creatorId]);
const level = ms => ({ n: ms.filter(m => m.done).length, of: ms.length });

// Per-creator commission override in percent. Empty clears it back to the standard rate.
async function setRate(pool, id, value) {
  const v = typeof value === 'string' ? value.trim().replace(/%$/, '') : '';
  if (v && (!/^\d{1,2}(\.\d{1,2})?$/.test(v) || +v > 90)) fail(400, 'Enter a rate from 0 to 90 percent, or leave it empty for the standard rate.');
  await transaction(pool, async db => {
    const r = await first(db, 'UPDATE creators SET commission_rate_bp=$1 WHERE id=$2 RETURNING id,commission_rate_bp', [v ? Math.round(+v * 100) : null, id]);
    if (!r) fail(404);
    // History: each sale earns the rate in force at its own time.
    await db.query('INSERT INTO creator_rate_changes(creator_id,rate_bp) VALUES($1,$2)', [r.id, r.commission_rate_bp]);
  });
}

// Custom application questions. Answers go inside the encrypted application payload.
const questions = pool => rows(pool, 'SELECT id,label,required FROM application_questions WHERE deleted_at IS NULL ORDER BY position,id');
async function answers(pool, given) {
  const raw = given && typeof given === 'object' && !Array.isArray(given) ? given : {};
  return (await questions(pool)).map(q => {
    const answer = typeof raw[q.id] === 'string' ? raw[q.id].trim().slice(0, 1000) : '';
    if (q.required && !answer) fail(400, 'Please answer every required question.');
    return { question: q.label, answer };
  }).filter(a => a.answer);
}

// Starter content, written only from what the workshop page and rules say. Seeds once.
const STARTER = {
  announcement: [{ title: 'Welcome to the Creator Army', pinned: true, body: 'Welcome in. Start with Training, then grab a post from Content. Every post goes out with your own link so sign-ups are tracked to you. Questions? Reply to your welcome email.' }],
  content: [
    ['Most people use AI like a search bar', 'instagram', 'caption', 'Most people use AI like a search bar. One question, one answer, close the tab.\n\nI found people who put a whole AI team to work instead. They are running a free live workshop on Zoom where you watch it happen.\n\nSave your free spot here:'],
    ['Watch the agents work live', 'tiktok', 'hook', 'POV: you watch an AI team find leads, write posts and book calls, live on a free Zoom workshop.'],
    ['The model in three lines', 'linkedin', 'caption', 'The model I keep hearing about from AI Distribution:\n\nThe AI agents find leads, make content and book calls.\nThe partner talks to the business and closes the deal.\nTheir team installs, onboards, trains and supports every customer.\n\nThey walk through it on a free live workshop. Save your spot:'],
    ['Meet the agents', 'instagram', 'caption', 'Prospector. IG Setter. Inbox Closer. Content Engine. Social Media Manager.\n\nThese are the AI agents you see working on the free AI Distribution workshop. It is live on Zoom and it costs nothing to watch.\n\nSave your spot:'],
    ['Ask anything at the end', 'facebook', 'caption', 'There is a free live workshop on Zoom where AI Distribution shows the business running, then opens it up for questions. If you have been curious about AI and business, this is a straight way to see it.\n\nSave your spot:'],
    ['What they cover on the call', 'any', 'caption', 'What the free AI Distribution workshop covers:\n1. The AI agents working, live on screen.\n2. The software partners resell and who buys it.\n3. How partners get paid.\n4. How to start, then open questions.\n\nSave your free spot:'],
    ['30 second talking video', 'tiktok', 'video script', 'Open: "Most people use AI like Google. Ask one thing, close the tab."\nMiddle: "I came across a group that puts a whole AI team to work. Agents that find leads, write content and book calls."\nTurn: "They run a free live workshop on Zoom where you watch it happen and ask anything."\nClose: "The link to save your spot is in my bio." (Say it is a paid partnership and add #ad.)'],
    ['Short reel script', 'instagram', 'video script', 'Shot 1, you to camera: "This is what an AI team looks like."\nShot 2, screen text: Prospector finds the leads. IG Setter books the calls. Content Engine writes the posts. Inbox Closer follows up.\nShot 3, you to camera: "Free live workshop on Zoom. Link in bio to save your spot." Add the paid partnership label.'],
    ['Story poll', 'instagram', 'story', 'Frame 1: "Do you use AI for one question at a time, or do you put it to work?" Poll: One question / Put it to work.\nFrame 2: "There is a free live workshop where you watch an AI team run a business." Link sticker with your link.'],
    ['Search bar hook', 'any', 'hook', 'Stop using AI like a search bar.'],
    ['YouTube description block', 'youtube', 'caption', 'Free live workshop: watch AI Distribution partners put an AI team to work, then ask your questions on Zoom. Save your spot here:'],
    ['Email to your list', 'any', 'email', 'Subject: A free AI workshop worth an hour\n\nHi,\n\nI wanted to pass this on. AI Distribution runs a free live workshop on Zoom. They show their AI agents finding leads, writing content and booking calls, explain how their partners work and answer questions at the end.\n\nIf you are curious, save your spot here:\n\nThis is a paid partnership. I earn a commission if someone I refer becomes a partner.']
  ],
  lesson: [
    ['Start here', 1, 'How your link works', '## Your link\n\nYour main link sends people to the free workshop page. Every click is recorded against you.\n\n## The {{terms.window_days}} days\n\nWhen someone clicks your link, sign-ups and payments from that person are credited to you for {{terms.window_days}} days. If they later click another creator\'s link, the last link they clicked gets the credit.\n\n## Tracking links\n\nIn **Results**, choose **Make a tracking link** to make a separate link for each platform or post. Use one per post so you can see which posts bring people in.'],
    ['Start here', 2, 'Posting rules and disclosure', '## The rules\n\n- Disclose every paid post. Use the platform\'s paid partnership label or put #ad where people can see it clearly.\n- Make no income or results claims. Never promise or guarantee an outcome.\n- Do not invent urgency or deadlines.\n- Use only approved product information. The posts in **Content** are approved.\n\nBreaking these rules can end your place in the Creator Army.'],
    ['Start here', 3, 'What happens at the workshop', '## What people see\n\nThe workshop is free and live on Zoom. It covers:\n\n1. The AI agents working, live on screen.\n2. The software partners resell and who buys it.\n3. How partners get paid.\n4. How to start, then open questions.\n\nYou do not need to explain any of this yourself. Your job is to get people curious enough to save your spot.'],
    ['Making posts', 1, 'Writing hooks that are true', '## What works\n\nA hook only has to make someone stop and want the next line. Use what is actually on the workshop: the AI agents working live, the search bar comparison, and the free workshop.\n\n## What to avoid\n\n- Money figures, income or lifestyle claims.\n- "Only a few spots left" or any deadline you were not given.\n- Saying you are a partner if you are not.'],
    ['Making posts', 2, 'Using tracking links per post', '## Set it up\n\n1. Open **Results** and choose **Make a tracking link**.\n2. Add a label such as "TikTok bio" or "Reel 3 December" and choose the platform.\n3. Copy that link into the post.\n\nAfter a few days, the Tracking links list in **Results** shows which posts bring in clicks and sign-ups. Do more of what works.'],
    ['Getting paid', 1, 'How and when you get paid', '## What you earn\n\nYou earn commission when someone you referred becomes a partner. Each payment counts when it is collected. A refund reverses the matching commission.\n\n## Payouts\n\nPayouts are made by the owner by hand and recorded in **Earnings**, where you can see pending, paid and any amount owed back. The creator agreement sets out the full terms.']
  ]
};
async function seed(pool) {
  await transaction(pool, async db => {
    await db.query('SELECT pg_advisory_xact_lock(724196319)');
    if ((await db.query('SELECT 1 FROM hub_seed')).rows.length) return;
    for (const a of STARTER.announcement) await db.query("INSERT INTO hub_items(kind,title,body,pinned) VALUES('announcement',$1,$2,$3)", [a.title, a.body, a.pinned]);
    let pos = 0;
    for (const [title, platform, type, body] of STARTER.content) await db.query("INSERT INTO hub_items(kind,title,platform,item_type,body,position) VALUES('content',$1,$2,$3,$4,$5)", [title, platform, type, body, pos++]);
    for (const [section, position, title, body] of STARTER.lesson) await db.query("INSERT INTO hub_items(kind,section,position,title,body) VALUES('lesson',$1,$2,$3,$4)", [section, position, title, body]);
    await db.query('INSERT INTO hub_seed VALUES(true)');
  });
}

// Second seed: the weekly drop and the hook bank. Facts only from the workshop page.
const DROP = [
  ['Corporate women 28 to 35', 'What my manager doesn\'t know I do after six', 'Open on you after work, bag still on your shoulder. "What my manager doesn\'t know I do after six." Cut to you at the laptop. "I have been looking at how people build something beside a corporate job. The thing that got me was a free live workshop where a team of AI agents finds the leads, writes the posts and books the calls." Back to camera. "The partner talks to the business. Their team installs and supports every customer. It is free, it is live on Zoom and you can ask anything at the end. Link is below." On screen at the start: #ad.'],
  ['Men 25 to 35 who close for a living', 'I close for a living. So I asked why not for me', 'Car or office, straight to camera. "I close for a living. So I asked why not for me." Beat. "AI Distribution runs a free live workshop. Their AI agents find the leads and book the calls. The partner does the part I already do every day: talk to the business and close the deal. Their team handles install, onboarding and support." Close. "Watch it run live on Zoom, then ask your questions. Link below." Paid partnership label on.'],
  ['Anyone', 'Most people use AI like a search bar', 'Type "how do I write an email" into a chat box on screen. "Most people use AI like this. One question, one answer, close the tab." Cut to you. "Then I watched a group put a whole AI team to work. Prospector finds the leads. IG Setter books the calls. Content Engine writes the posts. Inbox Closer follows up." End. "They show it live on a free Zoom workshop. Link is in my bio." #ad in the first line of the caption.'],
  ['Anyone', 'The model in three words: find, close, deliver', 'Three quick cuts, one word each on screen. "Find. The AI agents find leads, make content and book calls. Close. The partner talks to the business and closes the deal. Deliver. Their team installs, onboards, trains and supports every customer." Back to you. "They walk through the whole thing on a free live workshop. Come and ask your own questions. Link below." Disclose at the start.']
];
const HOOKS = {
  'Corporate women 28 to 35': ['What my manager doesn\'t know I do after six', 'Things I wish I knew before I only had one income', 'I watched a team of AI agents book calls. Here is what that looked like', 'If you have a corporate job and a quiet itch to build something, watch this', 'The free workshop I keep sending my friends to'],
  'Men 25 to 35 who close for a living': ['I close for a living. So I asked why not for me', 'The skill I use closing every day, I am now curious to use for myself', 'Car park debrief: I watched AI book the calls so the closer just closes', 'Salespeople, this is what an AI team that finds your leads looks like', 'Every closer should watch this free workshop once'],
  'Anyone': ['Stop using AI like a search bar', 'Prospector finds the leads. IG Setter books the calls. You close', 'POV: you watch an AI team run a business live on Zoom', 'Find. Close. Deliver. Here is the model in 30 seconds', 'A free live workshop where you can ask anything at the end', 'Most people ask AI one question. Partners put a team to work']
};
async function seed2(pool) {
  await transaction(pool, async db => {
    await db.query('SELECT pg_advisory_xact_lock(724196320)');
    if ((await db.query('SELECT 1 FROM hub_seed2')).rows.length) return;
    let pos = 0;
    for (const [persona, title, body] of DROP) await db.query("INSERT INTO hub_items(kind,section,title,body,position) VALUES('drop',$1,$2,$3,$4)", [persona, title, body, pos++]);
    for (const [persona, list] of Object.entries(HOOKS)) for (const h of list) await db.query("INSERT INTO hub_items(kind,section,title,body,platform,item_type,position) VALUES('content',$1,$2,$2,'any','hook',$3)", [persona, h, 100 + pos++]);
    await db.query('INSERT INTO hub_seed2 VALUES(true)');
  });
}

module.exports = { STARTER, DROP, HOOKS, kit, isKitPiece, forAudience, audiences, setAudience, seed2, hashPassword, checkPassword, setPassword, login, backfill, seed, platforms, types, kinds, videoEmbed, saveItem, deleteItem, items, item, lessons, complete,
  leaderboard, settings, audit, logPost, postStats, quiz, gradeQuiz, submit, submissions, reviewQueue, review, REJECT_REASONS, notifications, level, setRate, questions, answers, QUIZ, PASS_MARK, quizRule, milestones, postOfDay, campaignLinks, contentUsage, kitPatch, kitMedia, kitCover, kitReorder, kitPlaceFirst, kitRestore, KIT_TYPES, KIT_PLATFORMS, attention, daily, auditLog, note, readNote, rename, resetPassword, creatorById, lastActivity, overview, pendingPayouts };
