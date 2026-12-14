// Owner control of creator links (spec 9). Every change is one transaction with a config_changes row (before and after) so it can be undone,
// plus an admin_audit line and a link.updated event. Creators never reach these functions: console routes are role checked in team.js.
const crypto = require('node:crypto');
const { transaction } = require('./db');
const { first, rows, fail } = require('./store');
const links = require('./links');
const platform = require('./platform');
const metrics = require('./metrics');

const MAX_BULK = 500, HTTPS = /^https:\/\/[^\s{}]{1,480}$/;
const ID = /^[1-9]\d{0,17}$/;
const REASON = v => { const r = String(v || '').trim(); if (!r) fail(400, 'Add a reason. The creator can see it.'); if (r.length > 200) fail(400, 'Keep the reason under 200 characters.'); return r; };
const url = (v, what) => { const u = String(v || '').trim(); if (!HTTPS.test(u)) fail(400, `${what} must be an https address.`); try { new URL(u); } catch { fail(400, `${what} is not a valid address.`); } return u; };
const when = v => { const d = new Date(v); if (!v || Number.isNaN(+d)) fail(400, 'Choose a valid expiry date.'); if (d <= new Date()) fail(400, 'The expiry must be in the future.'); return d; };

// ---------- Reads ----------
async function list(pool, q = {}) {
  const where = ['1=1'], v = [];
  const add = (sql, x) => { v.push(x); where.push(sql.replaceAll('?', '$' + v.length)); };
  if (ID.test(q.creator || '')) add('l.creator_id=?', q.creator);
  if (['active', 'paused', 'archived', 'expired'].includes(q.status)) add('l.status=?', q.status);
  if (q.health === 'failing') where.push("l.health='failing'");
  if (ID.test(q.template || '')) add('l.template_id=?', q.template);
  if (q.search) add(`(l.campaign ILIKE ? OR l.label ILIKE ? OR EXISTS (SELECT 1 FROM creator_slugs s WHERE s.creator_id=l.creator_id AND s.slug ILIKE ?))`, '%' + String(q.search).replace(/[%_\\]/g, '').slice(0, 40) + '%');
  const page = Math.max(0, Number(q.page) || 0), w = metrics.window(30);
  v.push(w.since, w.until);
  const [from, to] = [v.length - 1, v.length];
  // Same Brisbane window as every other click count. Clicks saved before links existed carry no link id and belong to the creator's main link.
  const out = await rows(pool, `SELECT l.id,l.creator_id,l.label,l.campaign,l.source,l.status,l.status_reason,l.is_default,l.template_id,l.destination_url,l.expires_at,l.expired_url,l.health,l.created_by,c.display_name,c.paused_at,
      (SELECT slug FROM creator_slugs s WHERE s.creator_id=l.creator_id AND s.retired_at IS NULL) AS slug,
      (SELECT count(*)::int FROM counted_clicks k WHERE (k.link_id=l.id OR (k.link_id IS NULL AND k.creator_id=l.creator_id AND l.is_default)) AND k.ts>=$${from} AND k.ts<$${to}) AS clicks_30d
    FROM creator_links l JOIN creators c ON c.id=l.creator_id WHERE ${where.join(' AND ')} ORDER BY l.id DESC LIMIT 101 OFFSET ${page * 100}`, v);
  return { rows: out.slice(0, 100), more: out.length > 100, page };
}
async function detail(pool, id) {
  if (!ID.test(String(id))) fail(404);
  const link = await first(pool, `SELECT l.*,c.display_name,(SELECT slug FROM creator_slugs s WHERE s.creator_id=l.creator_id AND s.retired_at IS NULL) AS slug FROM creator_links l JOIN creators c ON c.id=l.creator_id WHERE l.id=$1`, [id]) || fail(404);
  const history = await rows(pool, `SELECT id,ts,actor,before,after FROM config_changes WHERE entity='creator_link' AND entity_id=$1 ORDER BY id DESC LIMIT 50`, [id]);
  const aliases = await rows(pool, 'SELECT campaign,expires_at FROM creator_link_aliases WHERE link_id=$1 ORDER BY expires_at DESC', [id]);
  const filtered = await rows(pool, `SELECT filter_reason AS reason,count(*)::int AS n FROM clicks WHERE link_id=$1 AND NOT counted AND ts>now()-interval '30 days' GROUP BY 1 ORDER BY 2 DESC`, [id]);
  return { link, history, aliases, filtered };
}

// ---------- One link ----------
const lockLink = async (db, id) => first(db, 'SELECT * FROM creator_links WHERE id=$1 FOR UPDATE', [id]) || fail(404);
async function record(db, before, after, actor, note) {
  await links.logChange(db, { entity: 'creator_link', id: after.id, ref: after.campaign, before: links.linkSnapshot(before), after: links.linkSnapshot(after), actor });
  await links.audit(db, 'creator link ' + note, String(after.id), `by ${actor}`);
  await platform.events.emit(db, { type: 'link.updated', dedupeKey: `link:${after.id}:${note}:${crypto.randomBytes(6).toString('hex')}`, creatorId: after.creator_id, data: { link_id: Number(after.id), status: after.status } });
}
// patch keys: status, reason, destination_url, expires_at, expired_url. A key that is absent is left as it is; '' clears an optional field.
async function update(pool, actor, id, patch) {
  return transaction(pool, async db => {
    const before = await lockLink(db, id), set = {};
    if ('status' in patch) {
      if (!['active', 'paused', 'archived'].includes(patch.status)) fail(400, 'Choose active, paused or archived.');
      if (before.is_default && patch.status === 'archived') fail(400, 'The main link cannot be archived. Pause the creator instead.');
      set.status = patch.status;
      set.status_reason = patch.status === 'active' ? null : REASON(patch.reason);
      set.archived_at = patch.status === 'archived' ? new Date() : null;
    }
    if ('destination_url' in patch) set.destination_url = patch.destination_url === '' ? null : url(patch.destination_url, 'The destination');
    if ('expires_at' in patch) set.expires_at = patch.expires_at === '' ? null : when(patch.expires_at);
    if ('expired_url' in patch) set.expired_url = patch.expired_url === '' ? null : url(patch.expired_url, 'The expired page');
    const keys = Object.keys(set);
    if (!keys.length) fail(400, 'Nothing to change.');
    await db.query(`UPDATE creator_links SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')},updated_at=now() WHERE id=$1`, [id, ...keys.map(k => set[k])]);
    const after = await first(db, 'SELECT * FROM creator_links WHERE id=$1', [id]);
    await record(db, before, after, actor, keys.join(','));
    return after;
  });
}
// Rotation: a new campaign name goes live, the old one keeps crediting this link for alias_days and then 404s into the workshop page.
async function rotate(pool, actor, id) {
  return transaction(pool, async db => {
    const before = await lockLink(db, id);
    if (before.is_default) fail(400, 'The main link has no campaign name to rotate.');
    const days = (await links.settings(db)).alias_days, name = links.rotated();
    await db.query('INSERT INTO creator_link_aliases(creator_id,campaign,link_id,expires_at) VALUES($1,$2,$3,now()+$4*interval \'1 day\') ON CONFLICT(creator_id,campaign) DO UPDATE SET link_id=$3,expires_at=now()+$4*interval \'1 day\'', [before.creator_id, before.campaign, id, days]);
    await db.query('UPDATE creator_links SET campaign=$2,updated_at=now() WHERE id=$1', [id, name]);
    const after = await first(db, 'SELECT * FROM creator_links WHERE id=$1', [id]);
    await record(db, before, after, actor, 'rotated');
    return after;
  });
}

// ---------- Undo ----------
// Restores the snapshot a change recorded, only when the link still matches what that change left behind, so a later edit is never overwritten.
async function undo(pool, actor, changeId) {
  if (!ID.test(String(changeId))) fail(404);
  return transaction(pool, async db => undoOne(db, actor, await first(db, "SELECT * FROM config_changes WHERE id=$1 AND entity='creator_link' FOR UPDATE", [changeId]) || fail(404)));
}
async function undoOne(db, actor, ch) {
  if (!ch.before) fail(400, 'This change created the link, so there is nothing to go back to.');
  const cur = await lockLink(db, ch.entity_id), norm = o => JSON.stringify(Object.entries(JSON.parse(JSON.stringify(o))).sort());
  if (norm(links.linkSnapshot(cur)) !== norm(ch.after)) fail(409, 'This link has changed since. Undo the newer change first.');
  const b = ch.before;
  // Undo of a rotation puts the old campaign name back and ends the alias the rotation made for it (workshops-links B3).
  if (b.campaign && b.campaign !== cur.campaign) {
    await db.query('DELETE FROM creator_link_aliases WHERE creator_id=$1 AND campaign=$2 AND link_id=$3', [cur.creator_id, b.campaign, cur.id]);
    await db.query('UPDATE creator_links SET campaign=$2 WHERE id=$1', [cur.id, b.campaign]);
  }
  await db.query(`UPDATE creator_links SET status=$2,status_reason=$3,destination_url=$4,expires_at=$5,expired_url=$6,archived_at=CASE WHEN $2='archived' THEN COALESCE(archived_at,now()) ELSE NULL END,updated_at=now() WHERE id=$1`,
    [cur.id, b.status, b.status_reason, b.destination_url, b.expires_at, b.expired_url]);
  const after = await first(db, 'SELECT * FROM creator_links WHERE id=$1', [cur.id]);
  await record(db, cur, after, actor, 'undo');
  return after;
}

// ---------- Bulk ----------
// Filter: creator ids, template id, status. One preview shows the count and the first rows; apply needs the same count back so a list that grew is not applied blind.
async function bulkTargets(db, f) {
  const where = ["l.status<>'archived'"], v = [];
  if (Array.isArray(f.links) && f.links.length) { v.push(f.links.filter(x => ID.test(String(x))).slice(0, 500)); where.push(`l.id=ANY($${v.length}::bigint[])`); }
  if (Array.isArray(f.creators) && f.creators.length) { v.push(f.creators.filter(x => ID.test(String(x))).slice(0, 500)); where.push(`l.creator_id=ANY($${v.length}::bigint[])`); }
  if (ID.test(String(f.template || ''))) { v.push(f.template); where.push(`l.template_id=$${v.length}`); }
  if (f.status && ['active', 'paused'].includes(f.status)) { v.push(f.status); where.push(`l.status=$${v.length}`); }
  if (where.length === 1) fail(400, 'Choose links, creators, a template or a status first.');
  return rows(db, `SELECT l.* FROM creator_links l WHERE ${where.join(' AND ')} ORDER BY l.id LIMIT ${MAX_BULK + 1}`, v);
}
function bulkPatch(b) {
  const a = String(b.action || '');
  if (a === 'pause') return { status: 'paused', reason: REASON(b.reason) };
  if (a === 'resume') return { status: 'active' };
  if (a === 'destination') return { destination_url: url(b.destination_url, 'The destination') };
  fail(400, 'Choose pause, resume or a new destination.');
}
async function bulkPreview(pool, f, b) {
  bulkPatch(b);
  const t = await bulkTargets(pool, f);
  return { count: Math.min(t.length, MAX_BULK), over: t.length > MAX_BULK, sample: t.slice(0, 20).map(l => ({ id: l.id, campaign: l.campaign, status: l.status })) };
}
async function bulkApply(pool, actor, f, b) {
  const patch = bulkPatch(b);
  return transaction(pool, async db => {
    const t = await bulkTargets(db, f);
    if (t.length > MAX_BULK) fail(400, `That is more than ${MAX_BULK} links. Narrow the filter.`);
    if (Number(b.expected) !== t.length) fail(409, `The list changed: it is now ${t.length} links. Preview again.`);
    const bulk = await first(db, `INSERT INTO config_changes(entity,entity_id,ref,before,after,affected_links,actor) VALUES('link_bulk',0,$1,$2,$3,$4,$5) RETURNING id`,
      [String(b.action).slice(0, 40), JSON.stringify({ filter: f }), JSON.stringify(patch), t.length, actor.slice(0, 80)]);
    for (const before of t) {
      const set = { ...patch }, cols = [];
      if (set.status) { cols.push(['status', set.status], ['status_reason', set.status === 'active' ? null : set.reason], ['archived_at', null]); }
      if (set.destination_url) cols.push(['destination_url', set.destination_url]);
      await db.query(`UPDATE creator_links SET ${cols.map(([k], i) => `${k}=$${i + 2}`).join(',')},updated_at=now() WHERE id=$1`, [before.id, ...cols.map(([, x]) => x)]);
      await record(db, before, await first(db, 'SELECT * FROM creator_links WHERE id=$1', [before.id]), actor, 'bulk ' + b.action);
    }
    await links.audit(db, 'creator links bulk', String(bulk.id), `${t.length} links ${b.action} by ${actor}`);
    return { id: bulk.id, count: t.length };
  });
}
// Undo one bulk change: only the rows that bulk wrote (same transaction time and actor, written after its own row), all or
// nothing. If any of those links was edited since, nothing is undone and the owner is told to undo the newer edits first.
async function bulkUndo(pool, actor, bulkId) {
  if (!ID.test(String(bulkId))) fail(404);
  return transaction(pool, async db => {
    const bulk = await first(db, "SELECT id,actor FROM config_changes WHERE id=$1 AND entity='link_bulk' FOR UPDATE", [bulkId]) || fail(404);
    const own = await rows(db, "SELECT * FROM config_changes WHERE entity='creator_link' AND ts=(SELECT ts FROM config_changes WHERE id=$1) AND actor=$2 AND id>$1 ORDER BY id DESC FOR UPDATE", [bulk.id, bulk.actor]);
    let changed = 0;
    // A refused row throws before it writes, so the transaction stays usable; any refusal rolls the whole undo back below.
    for (const ch of own) { try { await undoOne(db, actor, ch); } catch (e) { if (e.status !== 409 && e.status !== 400) throw e; changed++; } }
    if (changed) fail(409, `${changed === 1 ? 'One of these links was' : changed + ' of these links were'} changed after this bulk change, so nothing was undone. Undo those changes first.`);
    return { restored: own.length, skipped: 0 };
  });
}

// ---------- Creator level ----------
async function pauseCreator(pool, actor, creatorId, reason, resume = false) {
  return transaction(pool, async db => {
    const c = await first(db, 'SELECT id,paused_at,pause_reason FROM creators WHERE id=$1 FOR UPDATE', [creatorId]) || fail(404);
    const why = resume ? null : REASON(reason);
    await db.query('UPDATE creators SET paused_at=$2,pause_reason=$3 WHERE id=$1', [c.id, resume ? null : new Date(), why]);
    await links.logChange(db, { entity: 'creator_pause', id: c.id, ref: String(c.id), before: { paused: !!c.paused_at, reason: c.pause_reason }, after: { paused: !resume, reason: why }, actor });
    await links.audit(db, resume ? 'creator resumed' : 'creator paused', String(c.id), `by ${actor}`);
    return { paused: !resume };
  });
}
const setSlug = (pool, actor, creatorId, slug) => links.changeSlug(pool, { creatorId, slug, by: 'owner', actor });

// ---------- Health (9.5) ----------
// One GET per distinct destination: 10 second timeout, 5 redirects, never reaches /c/ so no click is logged. Two failures in a row mark the
// link failing and raise one owner alert; a pass clears it.
async function check(urlText, fetcher) {
  let target = urlText;
  for (let hop = 0; hop <= 5; hop++) {
    let res;
    try { res = await fetcher(target, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(10000) }); } catch { return false; }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { target = new URL(res.headers.get('location'), target).href; continue; }
    return res.status >= 200 && res.status < 400;
  }
  return false;
}
async function healthRun(s, fetcher = s.fetch || globalThis.fetch) {
  const pool = s.pool, hosts = new URL(s.env.PUBLIC_URL || 'http://localhost').host;
  const targets = await rows(pool, `SELECT destination_url AS u,array_agg(id) AS ids FROM creator_links WHERE destination_url IS NOT NULL AND status='active' GROUP BY 1 LIMIT 200`);
  let failing = 0;
  for (const t of targets) {
    if (new URL(t.u).host === hosts && new URL(t.u).pathname.startsWith('/c/')) continue;
    const ok = await check(t.u, fetcher);
    for (const id of t.ids) {
      const l = await first(pool, 'SELECT id,creator_id,health,health_failures FROM creator_links WHERE id=$1', [id]);
      if (!l) continue;
      const fails = ok ? 0 : Number(l.health_failures || 0) + 1, health = ok ? 'ok' : fails >= 2 ? 'failing' : l.health;
      await pool.query('UPDATE creator_links SET health=$2,health_failures=$3,health_checked_at=now() WHERE id=$1', [id, health, fails]);
      if (health === 'failing' && l.health !== 'failing') {
        failing++;
        await pool.query(`INSERT INTO owner_alerts(creator_id,idempotency_key,body_enc) VALUES($1,$2,$3) ON CONFLICT(idempotency_key) DO NOTHING`,
          [l.creator_id, `link-failing:${id}:${new Date().toISOString().slice(0, 10)}`, s.privacy.encrypt(`A creator link destination is not answering: ${t.u}`, 'owner_alerts.body')]);
      }
    }
  }
  return { checked: targets.length, failing };
}

module.exports = { list, detail, update, rotate, undo, bulkPreview, bulkApply, bulkUndo, pauseCreator, setSlug, healthRun, check, MAX_BULK };
