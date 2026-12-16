// A plan for one creator: the team writes plan items and sends them, the creator sends in a draft, the team approves or declines it,
// then the creator posts it and pastes the live link. Every write locks the plan item first, so two people never decide the same thing twice.
const { transaction } = require('./db');
const { first, rows, fail } = require('./store');
const { PLATFORMS, PNAME, parsePost } = require('./content');
const links = require('./links');
const hub = require('./hub');

const CAPTION = 2200, REASON = 1000;
const FILE = /^[a-f0-9]{40}\.(png|jpg|webp|mp4|mov)$/;
const text = v => typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim() : '';
const STATE = { make: 'To make', review: 'In review', declined: 'Declined', approved: 'Approved', posted: 'Posted' };
const stateOf = r => r.posted_at ? 'posted' : { pending: 'review', declined: 'declined', approved: 'approved' }[r.draft_status] || 'make';
// What a creator does next: post what is approved, then fix what was declined, then make what is due first.
const ORDER = { approved: 0, declined: 1, make: 2, review: 3, posted: 4 };
const next = items => items.filter(i => ORDER[i.state] < 3).sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.due || '9').localeCompare(b.due || '9'))[0] || null;

const SELECT = `SELECT i.id,i.creator_id,i.title,i.brief,i.platform,to_char(i.due_on,'YYYY-MM-DD') AS due,i.kit_item_id,k.title AS kit_title,
    (k.published AND k.deleted_at IS NULL) AS kit_live,i.sent_at,i.post_url,i.posted_at,
    d.id AS draft_id,d.status AS draft_status,d.file,d.media_kind,d.caption,d.version,d.decline_reason,d.created_at AS draft_at
  FROM plan_items i LEFT JOIN hub_items k ON k.id=i.kit_item_id
  LEFT JOIN LATERAL (SELECT * FROM plan_drafts WHERE plan_item_id=i.id ORDER BY version DESC LIMIT 1) d ON true
  WHERE i.removed_at IS NULL`;
const shape = r => ({ ...r, id: String(r.id), state: stateOf(r) });
const forTeam = async (db, creatorId) => (await rows(db, `${SELECT} AND i.creator_id=$1 ORDER BY i.due_on NULLS LAST,i.id`, [creatorId])).map(shape);
const forCreator = async (db, creatorId) => (await rows(db, `${SELECT} AND i.creator_id=$1 AND i.sent_at IS NOT NULL ORDER BY i.due_on NULLS LAST,i.id`, [creatorId])).map(shape);
async function item(db, creatorId, id) {
  const r = await first(db, `${SELECT} AND i.creator_id=$1 AND i.id=$2 AND i.sent_at IS NOT NULL`, [creatorId, id]) || fail(404);
  return { ...shape(r), drafts: await rows(db, 'SELECT id,version,status,decline_reason,created_at,reviewed_at FROM plan_drafts WHERE plan_item_id=$1 ORDER BY version DESC', [id]) };
}
const lock = (db, id, creatorId) => first(db, 'SELECT * FROM plan_items WHERE id=$1 AND creator_id=$2 AND removed_at IS NULL FOR UPDATE', [id, creatorId]).then(r => r || fail(404));
const latest = (db, id) => first(db, 'SELECT * FROM plan_drafts WHERE plan_item_id=$1 ORDER BY version DESC LIMIT 1', [id]);

// ---- Team
async function clean(db, b) {
  const title = text(b.title), brief = text(b.brief), due = text(b.due), kit = text(String(b.kit ?? ''));
  if (!title || title.length > 140) fail(400, 'Add a title of up to 140 characters.');
  if (!brief || brief.length > 4000) fail(400, 'Add a brief of up to 4,000 characters.');
  if (!PLATFORMS.includes(b.platform)) fail(400, 'Choose where it will be posted.');
  if (due && (!/^\d{4}-\d\d-\d\d$/.test(due) || Number.isNaN(+new Date(due)) || new Date(due).toISOString().slice(0, 10) !== due)) fail(400, 'Choose a due date.');
  if (kit && (!/^\d{1,18}$/.test(kit) || !await first(db, "SELECT 1 AS x FROM hub_items WHERE id=$1 AND kind='content' AND published AND deleted_at IS NULL", [kit]))) fail(400, 'That kit piece is not in the kit any more.');
  return [title, brief, b.platform, due || null, kit || null];
}
async function save(pool, creatorId, id, b) {
  return transaction(pool, async db => {
    if (!id) {
      if (!await first(db, "SELECT 1 AS x FROM creators WHERE id=$1 AND status='active'", [creatorId])) fail(409, 'This creator is paused. Reactivate them first.');
      return (await first(db, 'INSERT INTO plan_items(creator_id,title,brief,platform,due_on,kit_item_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [creatorId, ...await clean(db, b)])).id;
    }
    const i = await lock(db, id, creatorId);
    if (i.posted_at || (await latest(db, id))?.status === 'approved') fail(409, 'The draft is already approved, so this item can no longer change.');
    await db.query('UPDATE plan_items SET title=$2,brief=$3,platform=$4,due_on=$5,kit_item_id=$6 WHERE id=$1', [id, ...await clean(db, b)]);
    return id;
  });
}
async function remove(pool, creatorId, id) {
  return transaction(pool, async db => {
    if ((await lock(db, id, creatorId)).posted_at) fail(409, 'This item is already posted, so it stays on the plan.');
    await db.query('UPDATE plan_items SET removed_at=now() WHERE id=$1', [id]);
  });
}
// Alerts join the same transaction as the change they announce, so neither happens without the other.
async function alert(system, db, creatorId, key, type, ref, extra) {
  await require('./mail').sendCreator(system, db, creatorId, key, extra, `${key}:${ref}`);
  await require('./platform').jobs.enqueue(db, { kind: 'push_creator', key: `${type}:${ref}`, runAt: new Date(), data: { creator_id: Number(creatorId), type, ref: String(ref) } });
}
const urlOf = (system, path) => new URL(system.env.PUBLIC_URL).origin + path;
async function send(system, creatorId) {
  return transaction(system.pool, async db => {
    if (!await first(db, "SELECT 1 AS x FROM creators WHERE id=$1 AND status='active'", [creatorId])) fail(409, 'This creator is paused. Reactivate them first.');
    const sent = await rows(db, 'UPDATE plan_items SET sent_at=now() WHERE creator_id=$1 AND sent_at IS NULL AND removed_at IS NULL RETURNING id', [creatorId]);
    if (!sent.length) fail(409, 'There is nothing new to send.');
    await alert(system, db, creatorId, 'creator.plan_ready', 'plan.ready', Math.max(...sent.map(r => Number(r.id))), { plan_count: sent.length, plan_url: urlOf(system, '/hub/plan') });
    return sent.length;
  });
}
const waiting = db => rows(db, `SELECT d.id,d.created_at,d.version,i.title,i.platform,d.creator_id FROM plan_drafts d JOIN plan_items i ON i.id=d.plan_item_id
  WHERE d.status='pending' AND i.removed_at IS NULL ORDER BY d.created_at,d.id`);
async function draft(db, id) {
  const d = await first(db, `SELECT d.*,i.title,i.brief,i.platform,to_char(i.due_on,'YYYY-MM-DD') AS due,i.posted_at,i.post_url,i.removed_at FROM plan_drafts d JOIN plan_items i ON i.id=d.plan_item_id WHERE d.id=$1`, [id]) || fail(404);
  return { ...d, versions: await rows(db, 'SELECT id,version,status,decline_reason,created_at FROM plan_drafts WHERE plan_item_id=$1 ORDER BY version DESC', [d.plan_item_id]) };
}
async function review(system, id, decision, reason, by) {
  const why = text(reason);
  if (decision === 'declined' && (!why || why.length > REASON)) fail(400, 'Say what needs to change, in up to 1,000 characters.');
  return transaction(system.pool, async db => {
    const at = await first(db, 'SELECT plan_item_id,creator_id FROM plan_drafts WHERE id=$1', [id]) || fail(404);
    const i = await lock(db, at.plan_item_id, at.creator_id);
    const done = await first(db, "UPDATE plan_drafts SET status=$2,decline_reason=$3,reviewed_by=$4,reviewed_at=now() WHERE id=$1 AND status='pending' RETURNING id", [id, decision, decision === 'declined' ? why : null, by]);
    if (!done) fail(409, 'This draft was already decided. Reload the page to see the decision.');
    const extra = { plan_title: i.title, plan_url: urlOf(system, `/hub/plan/${i.id}`), draft_reason: why };
    await (decision === 'approved' ? alert(system, db, i.creator_id, 'creator.draft_approved', 'draft.approved', id, extra) : alert(system, db, i.creator_id, 'creator.draft_declined', 'draft.declined', id, extra));
  });
}

// ---- Creator
// A draft can come in once the agreement and the rules check are done.
const ready = c => !!c.agreement_accepted_at && !!c.quiz_passed_at;
// Checked before the file is read, then again under the lock when the draft is saved.
async function openFor(db, creator, i) {
  if (!ready(creator)) fail(409, 'Finish the creator agreement and the rules check first.');
  if (!i || i.sent_at === null) fail(404);
  const d = await latest(db, i.id);
  if (i.posted_at || d?.status === 'approved') fail(409, 'This draft is already approved.');
  if (d?.status === 'pending') fail(409, 'Your draft is already in review.');
  return (d?.version || 0) + 1;
}
const canUpload = async (pool, creator, id) => openFor(pool, creator, await first(pool, 'SELECT * FROM plan_items WHERE id=$1 AND creator_id=$2 AND removed_at IS NULL', [id, creator.id]));
const captionOf = v => { const c = text(v); if (!c || c.length > CAPTION) fail(400, 'Add a caption of up to 2,200 characters.'); return c; };
async function submit(pool, creator, id, caption, media) {
  const c = captionOf(caption), file = media.url.slice('/drafts/'.length);
  return transaction(pool, async db => {
    const version = await openFor(db, creator, await lock(db, id, creator.id));
    return (await first(db, 'INSERT INTO plan_drafts(plan_item_id,creator_id,file,media_kind,caption,version) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [id, creator.id, file, media.kind, c, version])).id;
  });
}
async function posted(pool, creator, id, url) {
  const post = parsePost(url);
  try {
    return await transaction(pool, async db => {
      const i = await lock(db, id, creator.id);
      if (!i.sent_at) fail(404);
      if (i.posted_at) fail(409, 'This one is already marked as posted.');
      if ((await latest(db, id))?.status !== 'approved') fail(409, 'Wait for the draft to be approved before you post it.');
      if (!post || post.platform !== i.platform) fail(400, `That is not a ${PNAME[i.platform]} post link we can read. Paste the full https link to the post.`);
      await db.query('UPDATE plan_items SET post_url=$2,post_key=$3,posted_at=now() WHERE id=$1', [id, new URL(String(url).trim()).href, post.key]);
      // Counts toward the creator's posts and streak, the same as a kit post.
      await db.query('INSERT INTO creator_posts(creator_id,item_id,platform) VALUES($1,$2,$3)', [creator.id, i.kit_item_id, i.platform]);
    });
  } catch (e) { if (e.code === '23505') fail(409, 'That post link is already used on a plan.'); throw e; }
}
// The creator's own tracked link for this item. p<id>, so its clicks never count for a kit piece (k<id>).
async function linkFor(system, creator, i) {
  const [main, camp] = await Promise.all([links.mainUrl(system.pool, system.env, creator), hub.campaignLinks(system.pool, creator.id)]);
  return main + '?' + new URLSearchParams({ utm_source: i.platform, ...(camp[i.platform] ? { utm_campaign: camp[i.platform] } : {}), utm_content: 'p' + i.id });
}

// ---- Files: private. The server lets in staff with content access and the creator whose draft it is.
const ownsFile = async (db, creatorId, file) => !!await first(db, 'SELECT 1 AS x FROM plan_drafts WHERE file=$1 AND creator_id=$2 LIMIT 1', [file, creatorId]);
// Files are named by content, so the same file can serve two drafts: it goes only when no draft uses it.
async function dropFiles(pool, env, files) {
  for (const f of new Set(files)) if (FILE.test(f) && !await first(pool, 'SELECT 1 AS x FROM plan_drafts WHERE file=$1 LIMIT 1', [f])) await require('./uploads').removeFile(env, f, 'drafts');
}
// Owner, 16 Dec 2026: a draft's file goes 90 days after the piece is finished with: posted, removed, or the draft decided, whichever is last.
// A draft still waiting for a decision keeps its file. The file goes first, so a failed delete is tried again on the next run.
const KEEP_DAYS = 90;
async function expire({ pool, env, log }) {
  const due = await rows(pool, `SELECT d.file,array_agg(d.id) AS ids FROM plan_drafts d JOIN plan_items i ON i.id=d.plan_item_id WHERE d.file IS NOT NULL
    GROUP BY d.file HAVING bool_and(COALESCE(GREATEST(d.reviewed_at,i.posted_at,i.removed_at) < now()-make_interval(days => $1),false))`, [KEEP_DAYS]);
  for (const f of due) {
    try { await require('./uploads').removeFile(env, f.file, 'drafts'); } catch { log('drafts: an old file could not be deleted'); continue; }
    await pool.query('UPDATE plan_drafts SET file=NULL WHERE id=ANY($1)', [f.ids]);
  }
}
module.exports = { expire, STATE, FILE, next, forTeam, forCreator, item, save, remove, send, waiting, draft, review, ready, canUpload, captionOf, submit, posted, linkFor, ownsFile, dropFiles };
