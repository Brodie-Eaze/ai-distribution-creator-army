// A plan for one creator: the team writes plan items and sends them, the creator sends in a draft, the team approves or declines it,
// then the creator posts it and pastes the live link. Every write locks the plan item first, so two people never decide the same thing twice.
const { transaction } = require('./db');
const { first, rows, fail } = require('./store');
const { PLATFORMS, PNAME, parsePost } = require('./content');
const links = require('./links');
const hub = require('./hub');

const CAPTION = 2200, REASON = 1000;
const FILE = /^[a-f0-9]{40}\.(png|jpg|webp|mp4|mov)$/;
// A draft is one to ten files in order. The first sits in file, the rest in extra.
const MOST = 10, HELD = 30;
const VIDEO = /\.(mp4|mov)$/;
const filesOf = d => [d.file, ...(d.extra || [])].filter(Boolean).map(f => ({ name: f, kind: VIDEO.test(f) ? 'video' : 'image' }));
const USES = '(file=$1 OR extra @> ARRAY[$1::text])';
const text = v => typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim() : '';
// declined is a decline from before migration 079: the creator was told to send a new version, so they still can. closed is a final decline.
const STATE = { make: 'To make', review: 'In review', changes: 'Changes needed', declined: 'Declined', closed: 'Declined', approved: 'Approved', posted: 'Posted' };
const stateOf = r => r.posted_at ? 'posted' : { pending: 'review', changes: 'changes', declined: r.closed ? 'closed' : 'declined', approved: 'approved' }[r.draft_status] || 'make';
// What a creator does next: post what is approved, then make the changes asked for, then make what is due first.
const ORDER = { approved: 0, changes: 1, declined: 1, make: 2, review: 3, closed: 4, posted: 5 };
// A draft should be answered within five days. Nothing is ever approved by silence: a late draft is marked overdue for the team instead.
const REVIEW_DAYS = 5;
const overdue = at => Date.now() - new Date(at) > REVIEW_DAYS * 86400000;
// The team writes one change per line. The creator ticks each one off when they send the next version.
const points = t => String(t || '').split('\n').map(x => x.trim()).filter(Boolean);
const next = items => items.filter(i => ORDER[i.state] < 3).sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.due || '9').localeCompare(b.due || '9'))[0] || null;

const SELECT = `SELECT i.id,i.creator_id,i.title,i.brief,i.platform,to_char(i.due_on,'YYYY-MM-DD') AS due,i.kit_item_id,k.title AS kit_title,
    (k.published AND k.deleted_at IS NULL) AS kit_live,i.sent_at,i.post_url,i.posted_at,
    d.id AS draft_id,d.status AS draft_status,d.file,d.extra,d.media_kind,d.caption,d.note,d.version,d.closed,d.decline_reason,d.created_at AS draft_at
  FROM plan_items i LEFT JOIN hub_items k ON k.id=i.kit_item_id
  LEFT JOIN LATERAL (SELECT * FROM plan_drafts WHERE plan_item_id=i.id ORDER BY version DESC LIMIT 1) d ON true
  WHERE i.removed_at IS NULL`;
const shape = r => ({ ...r, id: String(r.id), state: stateOf(r), files: filesOf(r) });
const forTeam = async (db, creatorId) => (await rows(db, `${SELECT} AND i.creator_id=$1 ORDER BY i.due_on NULLS LAST,i.id`, [creatorId])).map(shape);
const forCreator = async (db, creatorId) => (await rows(db, `${SELECT} AND i.creator_id=$1 AND i.sent_at IS NOT NULL ORDER BY i.due_on NULLS LAST,i.id`, [creatorId])).map(shape);
async function item(db, creatorId, id) {
  const r = await first(db, `${SELECT} AND i.creator_id=$1 AND i.id=$2 AND i.sent_at IS NOT NULL`, [creatorId, id]) || fail(404);
  return { ...shape(r), drafts: await rows(db, 'SELECT id,version,status,closed,note,decline_reason,created_at,reviewed_at FROM plan_drafts WHERE plan_item_id=$1 ORDER BY version DESC', [id]) };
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
    const d = await latest(db, id);
    if (i.posted_at || d?.status === 'approved' || d?.closed) fail(409, 'This piece is already decided, so it can no longer change.');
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
// What became of one email. 'sent' means the provider took it; only its own report makes it 'delivered'. 'logged' is from when no provider was on: nobody got it.
const mailed = async (db, like, creatorId = null) => (await first(db, `SELECT CASE WHEN provider_status IN ('bounced','logged') THEN provider_status WHEN delivered_at IS NOT NULL THEN 'delivered' WHEN provider_status='unsure' THEN status||'_unsure' ELSE status END AS s FROM messages WHERE idempotency_key LIKE $1 AND ($2::bigint IS NULL OR creator_id=$2) ORDER BY id DESC LIMIT 1`, [like, creatorId]))?.s || null;
// Puts a failed or logged email back in the queue under its own key, keeping any doubt that it already arrived. A blocked address is never tried. A bounced, suppressed, waiting or sent one is left alone, so two presses queue it once.
async function again(db, like, creatorId = null) {
  const stop = await first(db, "SELECT s.reason FROM messages m JOIN suppressions s ON s.channel=m.channel AND s.to_hmac=m.to_hmac WHERE m.idempotency_key LIKE $1 AND ($2::bigint IS NULL OR m.creator_id=$2) AND s.reason<>'unsubscribed' LIMIT 1", [like, creatorId]);
  if (stop) fail(409, 'Email to this address is blocked, so it was not sent again. Tell them yourself.');
  if (!await first(db, `UPDATE messages SET status='queued',attempts=0,send_after=now(),last_error=NULL,provider_ref=NULL,provider_status=NULLIF(provider_status,'logged'),sent_at=NULL
    WHERE id=(SELECT id FROM messages WHERE idempotency_key LIKE $1 AND ($2::bigint IS NULL OR creator_id=$2) ORDER BY id DESC LIMIT 1) AND (status='failed' OR (status='sent' AND provider_status='logged')) RETURNING id`, [like, creatorId])) fail(409, 'There is no failed email to send again.');
}
const planMailAgain = (db, creatorId) => again(db, 'creator.plan_ready:%', creatorId);
const draftMailAgain = async (db, id) => { const d = await draft(db, id); if (!ALERT[d.status]) fail(409, 'This draft is not decided yet.'); await again(db, `${ALERT[d.status][0]}:${d.id}`); };
const planMail = (db, creatorId) => mailed(db, 'creator.plan_ready:%', creatorId);
const waiting = db => rows(db, `SELECT d.id,d.created_at,d.version,d.file,d.extra,i.title,i.platform,d.creator_id FROM plan_drafts d JOIN plan_items i ON i.id=d.plan_item_id
  WHERE d.status='pending' AND i.removed_at IS NULL ORDER BY d.created_at,d.id`);
// The Drafts page by status: each piece once, under its latest draft. Waiting is oldest first, the decided ones newest first.
const VIEWS = { pending: 'Waiting', changes: 'Changes needed', approved: 'Approved', declined: 'Declined' };
// shortcut: the newest 200 decided pieces per status, add pages when a status outgrows that.
const byStatus = (db, status) => status === 'pending' ? waiting(db) : rows(db, `SELECT * FROM (SELECT DISTINCT ON (d.plan_item_id) d.id,d.status,d.created_at,d.reviewed_at,d.version,d.file,d.extra,i.title,i.platform,d.creator_id FROM plan_drafts d JOIN plan_items i ON i.id=d.plan_item_id
  WHERE i.removed_at IS NULL ORDER BY d.plan_item_id,d.version DESC) x WHERE status=$1 ORDER BY reviewed_at DESC,id DESC LIMIT 200`, [status]);
async function draft(db, id) {
  const d = await first(db, `SELECT d.*,i.title,i.brief,i.platform,to_char(i.due_on,'YYYY-MM-DD') AS due,i.posted_at,i.post_url,i.removed_at FROM plan_drafts d JOIN plan_items i ON i.id=d.plan_item_id WHERE d.id=$1`, [id]) || fail(404);
  // The decision email, so the team can see when it has not reached the creator.
  return { ...d, mail: d.status === 'pending' ? null : await mailed(db, `${ALERT[d.status][0]}:${d.id}`), files: filesOf(d), versions: await rows(db, 'SELECT id,version,status,closed,note,decline_reason,created_at FROM plan_drafts WHERE plan_item_id=$1 ORDER BY version DESC', [d.plan_item_id]) };
}
// creator.draft_declined has always said "needs a change", so it keeps that job. A final decline has its own message.
const ALERT = { approved: ['creator.draft_approved', 'draft.approved'], changes: ['creator.draft_declined', 'draft.declined'], declined: ['creator.draft_closed', 'draft.closed'] };
async function review(system, id, decision, reason, by) {
  const why = text(reason);
  if (decision !== 'approved' && (!why || why.length > REASON)) fail(400, decision === 'changes' ? 'Say what needs to change, in up to 1,000 characters.' : 'Say why it is declined, in up to 1,000 characters.');
  return transaction(system.pool, async db => {
    const at = await first(db, 'SELECT plan_item_id,creator_id FROM plan_drafts WHERE id=$1', [id]) || fail(404);
    const i = await lock(db, at.plan_item_id, at.creator_id);
    const done = await first(db, "UPDATE plan_drafts SET status=$2,decline_reason=$3,reviewed_by=$4,reviewed_at=now(),closed=($2='declined') WHERE id=$1 AND status='pending' RETURNING id", [id, decision, decision === 'approved' ? null : why, by]);
    if (!done) fail(409, 'This draft was already decided. Reload the page to see the decision.');
    const extra = { plan_title: i.title, plan_url: urlOf(system, `/hub/plan/${i.id}`), draft_reason: why };
    await alert(system, db, i.creator_id, ...ALERT[decision], id, extra);
  });
}

// The next one to decide, so a reviewer never goes back to the list between two. Oldest first, after the one just decided.
async function following(db, id) {
  const r = await first(db, `SELECT d.id FROM plan_drafts d JOIN plan_items i ON i.id=d.plan_item_id, (SELECT created_at,id FROM plan_drafts WHERE id=$1) was
    WHERE d.status='pending' AND i.removed_at IS NULL AND d.id<>$1 ORDER BY (d.created_at,d.id)<(was.created_at,was.id),d.created_at,d.id LIMIT 1`, [id]);
  return r ? String(r.id) : null;
}
// Each is its own decision, checked again here under its own lock. One that cannot be approved is named with the reason and never stops the rest.
async function approveMany(system, ids, by) {
  const done = [], missed = [];
  for (const id of ids) try { await review(system, id, 'approved', '', by); done.push(id); } catch (e) {
    if (![404, 409].includes(e.status)) system.log?.(`drafts: ${id} could not be approved`);
    const d = await first(system.pool, 'SELECT i.title,i.removed_at FROM plan_drafts d JOIN plan_items i ON i.id=d.plan_item_id WHERE d.id=$1', [id]).catch(() => null);
    missed.push({ id, title: d?.title || 'One draft', why: e.status === 409 ? 'was already decided' : !d ? 'is gone' : d.removed_at ? 'was removed from the plan' : 'did not save, so it is still waiting' });
  }
  return { done, missed };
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
  if (d?.closed) fail(409, 'This piece was declined, so it takes no more drafts.');
  if (d?.status === 'pending') fail(409, 'Your draft is already in review.');
  return (d?.version || 0) + 1;
}
const canUpload = async (pool, creator, id) => openFor(pool, creator, await first(pool, 'SELECT * FROM plan_items WHERE id=$1 AND creator_id=$2 AND removed_at IS NULL', [id, creator.id]));
const captionOf = v => { const c = text(v); if (!c || c.length > CAPTION) fail(400, 'Add a caption of up to 2,200 characters.'); return c; };
async function submit(pool, creator, id, fields, media) {
  const c = captionOf(fields.caption), note = text(fields.note);
  if (note.length > 1000) fail(400, 'Keep the note to 1,000 characters.');
  const file = media.url.slice('/drafts/'.length);
  if (!FILE.test(file)) fail(400);
  // Written down first and on its own, so it outlives a crash between the file getting its name and the draft being saved.
  // A clean up may finish with the note before we hold the file: then write it again.
  for (let n = 0; n < 5; n++) {
    await pool.query('INSERT INTO draft_cleanup(creator_id,file) VALUES($1,$2) ON CONFLICT DO NOTHING', [creator.id, file]);
    const saved = await transaction(pool, db => saveDraft(db, creator, id, fields, media, { c, note, file }));
    if (saved) return saved;
  }
  fail(503, 'Try again in a minute.');
}
async function nextVersion(db, creator, i, fields) {
  const version = await openFor(db, creator, i), before = await latest(db, i.id);
  if (before?.status === 'changes' && points(before.decline_reason).some((_, n) => fields['fixed_' + n] !== 'on')) fail(400, 'Tick each change once you have made it.');
  return version;
}
// ---- Files go up while the creator is still writing, then one press sends them.
// Until then a file is held: only its creator can open it, and it is deleted if they take it out or a day goes by.
const canHold = async (db, creator) => {
  if (!ready(creator)) fail(409, 'Finish the creator agreement and the rules check first.');
  if ((await first(db, 'SELECT count(*)::int AS n FROM draft_cleanup WHERE creator_id=$1 AND held_until>now()', [creator.id])).n >= HELD) fail(429, 'You have a lot of files waiting. Send or remove some first.');
};
async function hold(pool, creator, media) {
  const file = media.url.slice('/drafts/'.length);
  if (!FILE.test(file)) fail(400);
  // Written down first and on its own, the same as submit: a crash after this leaves a note, never a lost file.
  await pool.query("INSERT INTO draft_cleanup(creator_id,file,held_until) VALUES($1,$2,now()+interval '1 day') ON CONFLICT (creator_id,file) DO UPDATE SET held_until=EXCLUDED.held_until", [creator.id, file]);
  await transaction(pool, async db => {
    await fileLock(db, file);
    if (!await first(db, 'SELECT 1 AS x FROM draft_cleanup WHERE creator_id=$1 AND file=$2 AND held_until>now()', [creator.id, file])) fail(409, 'That file could not be kept. Add it again.');
    await media.keep?.();
  });
  return { name: file, kind: media.kind };
}
async function letGo(pool, env, creator, file) {
  if (!FILE.test(String(file))) fail(400);
  if ((await pool.query('UPDATE draft_cleanup SET held_until=now() WHERE creator_id=$1 AND file=$2 AND held_until IS NOT NULL', [creator.id, file])).rowCount) await dropFiles(pool, env, [file]);
}
// One press. Every file must be one this creator is holding, or one from their own earlier version of the same piece.
// Safe to press again when the answer was lost: the same files and words still in review are the same draft.
async function sendHeld(pool, env, creator, b) {
  const c = captionOf(b.caption), note = text(b.note), names = Array.isArray(b.media) ? b.media.map(String) : [];
  if (note.length > 1000) fail(400, 'Keep the note to 1,000 characters.');
  if (!names.length) fail(400, 'Choose a video or an image.');
  if (names.length > MOST) fail(400, `Send up to ${MOST} files at once.`);
  if (names.some(f => !FILE.test(f))) fail(400);
  if (new Set(names).size !== names.length) fail(400, 'The same file is in there twice.');
  const id = text(String(b.item ?? '')), [file, ...extra] = names;
  if (id && !/^\d{1,18}$/.test(id)) fail(400);
  if (!id && !PLATFORMS.includes(b.platform)) fail(400, 'Choose where it will be posted.');
  return transaction(pool, async db => {
    // The creator first, so their sends take turns and an erasure cannot finish around one.
    if (!await first(db, "SELECT 1 AS x FROM creators WHERE id=$1 AND status='active' FOR NO KEY UPDATE", [creator.id])) fail(409, 'This account is paused.');
    if (!ready(creator)) fail(409, 'Finish the creator agreement and the rules check first.');
    const same = await first(db, `SELECT plan_item_id AS id FROM plan_drafts WHERE creator_id=$1 AND status='pending' AND file=$2 AND extra=$3::text[] AND caption=$4 AND ($5::bigint IS NULL OR plan_item_id=$5)`, [creator.id, file, extra, c, id || null]);
    if (same) return String(same.id);
    const i = id ? await lock(db, id, creator.id)
      : await first(db, "INSERT INTO plan_items(creator_id,title,brief,platform,sent_at) VALUES($1,$2,'Own idea',$3,now()) RETURNING *", [creator.id, [...c.split('\n')[0]].slice(0, 70).join('').trim(), b.platform]);
    const version = await nextVersion(db, creator, i, b);
    for (const f of [...names].sort()) await fileLock(db, f);
    const mine = await rows(db, `SELECT file FROM draft_cleanup WHERE creator_id=$1 AND held_until>now() AND file=ANY($2)
      UNION SELECT u.f FROM plan_drafts d CROSS JOIN LATERAL unnest(array_prepend(d.file,d.extra)) AS u(f) WHERE d.creator_id=$1 AND d.plan_item_id=$3 AND u.f=ANY($2)`, [creator.id, names, i.id]);
    const gone = await require('./uploads').missing(env, names, 'drafts');
    if (mine.length !== names.length || gone.length) throw Object.assign(new Error('Files gone'), { status: 410, publicMessage: 'Some files are no longer here. Add them again.', files: names.filter(f => gone.includes(f) || !mine.some(m => m.file === f)) });
    await db.query('INSERT INTO plan_drafts(plan_item_id,creator_id,file,extra,media_kind,caption,note,version) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [i.id, creator.id, file, extra, VIDEO.test(file) ? 'video' : 'image', c, note || null, version]);
    await db.query('DELETE FROM draft_cleanup WHERE creator_id=$1 AND file=ANY($2)', [creator.id, names]);
    return String(i.id);
  });
}
async function saveDraft(db, creator, id, fields, media, { c, note, file }) {
  const version = await nextVersion(db, creator, await lock(db, id, creator.id), fields);
  await fileLock(db, file);
  if (!await first(db, 'SELECT 1 AS x FROM draft_cleanup WHERE creator_id=$1 AND file=$2', [creator.id, file])) return null;
  const d = await first(db, 'INSERT INTO plan_drafts(plan_item_id,creator_id,file,media_kind,caption,note,version) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', [id, creator.id, file, media.kind, c, note || null, version]);
  // The file takes its real name last, so a draft is never saved without its file.
  await media.keep?.();
  await db.query('DELETE FROM draft_cleanup WHERE file=$1 AND (creator_id=$2 OR held_until IS NULL)', [file, creator.id]); return d.id;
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
// creatorId null is staff: any draft will do, but a file no draft uses opens for nobody.
// A file that is only held is not a draft yet, so it opens for its creator and not for staff.
const ownsFile = async (db, creatorId, file) => !!await first(db, `SELECT 1 AS x FROM plan_drafts WHERE ${USES} AND ($2::bigint IS NULL OR creator_id=$2) UNION ALL SELECT 1 FROM draft_cleanup WHERE file=$1 AND creator_id=$2 AND held_until>now() LIMIT 1`, [file, creatorId]);
// Files are named by content, so the same file can serve two drafts: it goes only when no draft uses it.
// Saving a draft and deleting a file with the same content take turns, or the delete could take a file that was just saved.
const fileLock = (db, file) => db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,3))', [file]);
// A disk error is not a database error, so it carries a status.
const unlink = (env, file) => require('./uploads').removeFile(env, file, 'drafts').catch(e => { throw Object.assign(e, { status: 500 }); });
async function dropFiles(pool, env, files) {
  for (const f of new Set(files)) if (FILE.test(f)) await transaction(pool, async db => {
    await fileLock(db, f);
    // The same file may also be waiting in someone's unsent post.
    if (!await first(db, `SELECT 1 AS x FROM plan_drafts WHERE ${USES} UNION ALL SELECT 1 FROM draft_cleanup WHERE file=$1 AND held_until>now() LIMIT 1`, [f])) await unlink(env, f);
    await db.query('DELETE FROM draft_cleanup WHERE file=$1 AND (held_until IS NULL OR held_until<=now())', [f]);
  });
}
// Part of erasing a creator. Pieces first: that waits for an upload being saved at this moment, so its draft goes too.
async function forget(db, id) {
  await db.query("UPDATE plan_items SET title='Erased',brief='Erased',removed_at=COALESCE(removed_at,now()),post_url=CASE WHEN post_url IS NULL THEN NULL ELSE 'erased' END,post_key=CASE WHEN post_key IS NULL THEN NULL ELSE 'erased:'||id END WHERE creator_id=$1", [id]);
  await db.query(`WITH gone AS (DELETE FROM plan_drafts WHERE creator_id=$1 RETURNING creator_id,file,extra)
    INSERT INTO draft_cleanup(creator_id,file) SELECT DISTINCT g.creator_id,u.f FROM gone g CROSS JOIN LATERAL unnest(array_prepend(g.file,g.extra)) AS u(f) WHERE u.f IS NOT NULL ON CONFLICT (creator_id,file) DO NOTHING`, [id]);
  // Files they uploaded but never sent go too.
  return (await rows(db, 'UPDATE draft_cleanup SET held_until=NULL WHERE creator_id=$1 RETURNING file', [id])).map(r => r.file);
}
// Finishes what was cut short: erasures the owner confirmed, including ones done while an older release without plans was running,
// and videos from a draft that was never saved. Nothing else is touched.
async function finishErased({ pool, env, log }) {
  for (const c of await rows(pool, "SELECT creator_id AS id FROM deletion_requests r WHERE completed_at IS NOT NULL AND EXISTS (SELECT 1 FROM plan_items i WHERE i.creator_id=r.creator_id AND i.title<>'Erased')"))
    await transaction(pool, db => forget(db, c.id));
  for (const f of await rows(pool, 'SELECT DISTINCT file FROM draft_cleanup WHERE held_until IS NULL OR held_until<=now()')) await dropFiles(pool, env, [f.file]).catch(() => log('drafts: an unused file could not be deleted'));
}
// Owner, 16 Dec 2026: a draft's file goes 90 days after the piece is finished with: posted, removed, or the draft decided, whichever is last.
// A draft still waiting for a decision keeps its file. The file goes first, so a failed delete is tried again on the next run.
const KEEP_DAYS = 90;
const due = (db, file = null) => rows(db, `SELECT u.f AS file,array_agg(d.id) AS ids FROM plan_drafts d JOIN plan_items i ON i.id=d.plan_item_id CROSS JOIN LATERAL unnest(array_prepend(d.file,d.extra)) AS u(f)
    WHERE u.f IS NOT NULL AND ($2::text IS NULL OR u.f=$2) AND NOT EXISTS (SELECT 1 FROM draft_cleanup h WHERE h.file=u.f AND h.held_until>now()) GROUP BY u.f HAVING bool_and(COALESCE(GREATEST(d.reviewed_at,i.posted_at,i.removed_at) < now()-make_interval(days => $1),false))`, [KEEP_DAYS, file]);
async function expire(system) {
  const { pool, env, log } = system;
  await finishErased(system);
  for (const { file } of await due(pool)) await transaction(pool, async db => {
    await fileLock(db, file);
    const [f] = await due(db, file); if (!f) return;
    await unlink(env, file);
    await db.query('UPDATE plan_drafts SET file=NULLIF(file,$2),extra=array_remove(extra,$2) WHERE id=ANY($1)', [f.ids, file]);
  }).catch(() => log('drafts: an old file could not be deleted'));
}
module.exports = { planMail, planMailAgain, draftMailAgain, expire, points, overdue, VIEWS, byStatus, STATE, FILE, next, forTeam, forCreator, item, save, remove, send, waiting, filesOf, following, approveMany, draft, review, ready, canUpload, captionOf, submit, canHold, hold, letGo, sendHeld, MOST, posted, linkFor, ownsFile, dropFiles, forget };
