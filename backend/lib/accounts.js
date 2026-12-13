// Accounts hub: every creator social account, the posts connectors find on it, and its sync log.
// A connector reads an account only after the owner activates it. Nothing here moves money.
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const content = require('./content');

const { audit, PLATFORMS, HANDLE_CTX } = content;
const STATUSES = ['pending', 'active', 'suspended'];
const PROFILE = { tiktok: h => `https://www.tiktok.com/@${h}`, instagram: h => `https://www.instagram.com/${h}/`, youtube: h => `https://www.youtube.com/@${h}`, x: h => `https://x.com/${h}`, facebook: h => `https://www.facebook.com/${h}` };
const profileUrl = (platform, handle) => PROFILE[platform](encodeURIComponent(handle));
const decode = (store, a) => { const handle = store.privacy.decrypt(a.handle_enc, HANDLE_CTX); return { ...store.decode(a), handle, profile_url: profileUrl(a.platform, handle), handle_enc: undefined }; };
const idOf = v => /^\d{1,18}$/.test(String(v ?? '')) ? String(v) : null;

// Console list. Handles are encrypted, so search runs after decryption.
async function list(store, f = {}) {
  const all = await rows(store.pool, `SELECT a.*,c.display_name,c.code,(SELECT count(*)::int FROM content_account_posts p WHERE p.account_id=a.id) AS posts
    FROM content_accounts a JOIN creators c ON c.id=a.creator_id
    WHERE ($1::text IS NULL OR a.platform=$1) AND ($2::text IS NULL OR a.status=$2) AND ($3::bigint IS NULL OR a.creator_id=$3)
    ORDER BY (a.status='pending') DESC,a.created_at DESC,a.id DESC LIMIT 1000`, [PLATFORMS.includes(f.platform) ? f.platform : null, STATUSES.includes(f.status) ? f.status : null, idOf(f.creator)]);
  const q = String(f.q || '').trim().toLowerCase().replace(/^@/, '');
  return all.map(a => decode(store, a)).filter(a => !q || a.handle.includes(q) || a.display_name.toLowerCase().includes(q));
}

// Activate or suspend. Activation needs the owner's confirmation that each handle belongs to its creator.
async function setStatus(pool, ids, status, { confirmed = false, by = 'owner' } = {}) {
  const list = [...new Set([].concat(ids).map(idOf).filter(Boolean))];
  if (!list.length) fail(400, 'Choose at least one account.');
  if (!['active', 'suspended'].includes(status)) fail(400, 'Choose activate or suspend.');
  if (status === 'active' && !confirmed) fail(400, 'Confirm you opened each profile and the handle belongs to the creator.');
  return transaction(pool, async db => {
    let changed = 0;
    for (const id of list) {
      const a = await first(db, 'SELECT id,status,removed_at FROM content_accounts WHERE id=$1 FOR UPDATE', [id]);
      if (!a) fail(404);
      if (a.status === status) continue;
      if (status === 'active' && a.removed_at) fail(409, 'The creator removed this account. They need to add it again.');
      if (status === 'active') await db.query("UPDATE content_accounts SET status='active',activated_at=now(),activated_by=$2,suspended_at=NULL WHERE id=$1", [id, by]);
      else {
        // Suspending would strand earnings the creator is owed, so the post is paid or rejected first.
        if (await first(db, "SELECT 1 FROM content_earnings e JOIN content_submissions s ON s.id=e.submission_id WHERE s.account_id=$1 AND s.status='approved' AND e.status='pending' LIMIT 1", [id]))
          fail(409, 'This account has an approved post with unpaid earnings. Pay it out or reject the post first.');
        await db.query("UPDATE content_accounts SET status='suspended',suspended_at=now() WHERE id=$1", [id]);
      }
      await audit(db, status === 'active' ? 'account activate' : 'account suspend', `account:${id}`, by);
      changed++;
    }
    return changed;
  });
}

// Account page: one account, a daily series of views across its posts, the posts and the sync log.
async function detail(store, id, days = 30) {
  const a = await first(store.pool, `SELECT a.*,c.display_name,c.code,(SELECT l.status FROM social_links l WHERE l.account_id=a.id AND l.status<>'revoked') AS link_status FROM content_accounts a JOIN creators c ON c.id=a.creator_id WHERE a.id=$1`, [id]);
  if (!a) fail(404);
  const [daily, posts, syncs, campaigns] = await Promise.all([
    // Each day: the sum of each post's latest count seen by the end of that day.
    rows(store.pool, `SELECT d::date AS day,COALESCE(sum((SELECT v.views FROM content_account_post_views v WHERE v.post_id=p.id AND v.observed_at < d + interval '1 day' ORDER BY v.observed_at DESC LIMIT 1)),0)::bigint AS views
      FROM generate_series(current_date - ($2::int - 1), current_date, interval '1 day') d LEFT JOIN content_account_posts p ON p.account_id=$1 GROUP BY d ORDER BY d`, [id, days]),
    rows(store.pool, `SELECT p.*,s.id AS submission_id,s.status AS submission_status,s.flagged_at,s.source AS submission_source,k.title AS campaign_title,
      (SELECT v.views FROM content_account_post_views v WHERE v.post_id=p.id ORDER BY v.observed_at DESC LIMIT 1) AS latest,
      (SELECT v.source FROM content_account_post_views v WHERE v.post_id=p.id ORDER BY v.observed_at DESC LIMIT 1) AS latest_source,
      (SELECT v.metrics FROM content_account_post_views v WHERE v.post_id=p.id AND v.metrics IS NOT NULL ORDER BY v.observed_at DESC LIMIT 1) AS latest_metrics,
      COALESCE((SELECT v.views FROM content_account_post_views v WHERE v.post_id=p.id AND v.observed_at < current_date - ($2::int - 1) ORDER BY v.observed_at DESC LIMIT 1),
        (SELECT v.views FROM content_account_post_views v WHERE v.post_id=p.id ORDER BY v.observed_at LIMIT 1)) AS base
      FROM content_account_posts p LEFT JOIN content_submissions s ON s.post_key=p.post_key LEFT JOIN content_campaigns k ON k.id=s.campaign_id
      WHERE p.account_id=$1 ORDER BY p.posted_at DESC NULLS LAST,p.id DESC LIMIT 300`, [id, days]),
    rows(store.pool, 'SELECT * FROM content_account_syncs WHERE account_id=$1 ORDER BY ts DESC,id DESC LIMIT 50', [id]),
    attachable(store.pool, a)]);
  return { ...decode(store, a), days, daily: daily.map(r => ({ day: r.day, views: Number(r.views) })),
    posts: posts.map(p => ({ ...p, latest: p.latest == null ? null : Number(p.latest), change: p.latest == null ? null : Number(p.latest) - Number(p.base) })), syncs, campaigns };
}
// Live campaigns this creator can post to on this platform, once they accepted the terms in force. The page narrows them per post with fits().
async function attachable(db, a) {
  const version = content.termsVersion(await content.settings(db));
  if (a.status !== 'active' || !version) return [];
  return rows(db, `SELECT k.id,k.title,k.starts_at,k.submit_window_hours FROM content_campaigns k JOIN content_campaign_members m ON m.campaign_id=k.id AND m.creator_id=$1
    JOIN creators c ON c.id=m.creator_id AND c.content_terms_version=$3 AND c.content_banned_at IS NULL
    WHERE k.status='live' AND k.starts_at<=now() AND k.ends_at>now() AND $2=ANY(k.platforms) AND m.status IN ('joined','approved')
      AND ((k.access='open' AND m.status='joined') OR (k.access='application' AND m.status='approved')) ORDER BY k.title,k.id`, [a.creator_id, a.platform, version]);
}
// The same post-age rule as a creator submit: posted after the campaign started and inside its submit window.
const fits = (k, postedAt, now = Date.now()) => !!postedAt && +new Date(postedAt) >= +new Date(k.starts_at) && +new Date(postedAt) >= now - k.submit_window_hours * 3600000;

// Owner attaches a found post to a live campaign: one submission made on the creator's behalf, marked source owner.
async function attach(store, postId, campaignId) {
  if (!idOf(campaignId)) fail(400, 'Choose a campaign.');
  return transaction(store.pool, async db => {
    const p = await first(db, 'SELECT p.*,a.creator_id,a.platform,a.status AS account_status,a.handle_hmac FROM content_account_posts p JOIN content_accounts a ON a.id=p.account_id WHERE p.id=$1 FOR UPDATE OF p', [postId]);
    if (!p) fail(404);
    if (p.account_status !== 'active') fail(409, 'Activate the account first.');
    if (!p.owner_confirmed_at) fail(409, 'Confirm this post is from this account first.');
    const c = await content.lockCampaign(db, campaignId, false);
    if (content.effectiveStatus(c) !== 'live' || !content.started(c) || !c.platforms.includes(p.platform) || content.remaining(c) <= 0) fail(409, 'That campaign is not taking posts on this platform.');
    const m = await content.member(db, c.id, p.creator_id), cr = await first(db, 'SELECT content_banned_at,content_terms_version FROM creators WHERE id=$1', [p.creator_id]);
    if (!m || !(c.access === 'open' ? m.status === 'joined' : m.status === 'approved') || cr.content_banned_at) fail(409, 'This creator is not in that campaign.');
    const version = content.termsVersion(await content.settings(db));
    if (!version || cr.content_terms_version !== version) fail(409, 'This creator has not accepted the campaign terms in force.');
    if (!p.posted_at) fail(409, 'We do not know when this was posted, so it cannot be attached.');
    if (!fits(c, p.posted_at)) fail(409, `Only posts made after the campaign started and inside its ${c.submit_window_hours} hour submit window can be attached.`);
    if (c.max_posts_per_creator && (await first(db, "SELECT count(*)::int n FROM content_submissions WHERE campaign_id=$1 AND creator_id=$2 AND status<>'rejected'", [c.id, p.creator_id])).n >= c.max_posts_per_creator)
      fail(409, 'This creator has reached the post limit for that campaign.');
    const sid = await content.insertSubmission(db, c, p.creator_id, { id: p.account_id, platform: p.platform, handle_hmac: p.handle_hmac }, p.url, p.post_key, p.posted_at, 'owner');
    await db.query('UPDATE content_account_posts SET ignored_at=NULL WHERE id=$1', [postId]);
    await audit(db, 'account post attached', `post:${sid}`, `account_post:${postId} campaign:${c.id} source owner`);
    return sid;
  });
}
// Owner confirms a post with no handle in its link belongs to the account it was found on. Attach needs this.
async function confirmOwner(pool, postId) {
  await transaction(pool, async db => {
    const p = await first(db, 'UPDATE content_account_posts SET owner_confirmed_at=now(),disputed_at=NULL WHERE id=$1 AND owner_confirmed_at IS NULL RETURNING account_id', [postId]);
    if (!p) fail(409, 'This post is already confirmed.');
    await audit(db, 'account post owner confirmed', `account_post:${postId}`, `account:${p.account_id}`);
  });
}
async function ignore(pool, postId) {
  await transaction(pool, async db => {
    const p = await first(db, 'UPDATE content_account_posts SET ignored_at=now() WHERE id=$1 AND ignored_at IS NULL RETURNING account_id', [postId]);
    if (!p) fail(409, 'This post is already ignored.');
    await audit(db, 'account post ignored', `account_post:${postId}`, `account:${p.account_id}`);
  });
}

// One connector pass over one account: posts it found and their counts. Only active accounts are read.
// item: { account_id, followers?, posts: [{ external_id, post_url, posted_at?, views, observed_at }] }
async function record(store, source, item, { autoVerify = false, connector = true } = {}) {
  const a = await first(store.pool, 'SELECT * FROM content_accounts WHERE id=$1', [item.account_id]);
  if (!a) return { account_id: item.account_id, result: 'refused', reason: 'unknown_account', posts: [] };
  if (a.status !== 'active') {
    await transaction(store.pool, async db => {
      await db.query("UPDATE content_accounts SET last_sync_at=now(),last_sync_status='refused',last_sync_source=$2 WHERE id=$1", [a.id, source]);
      await db.query("INSERT INTO content_account_syncs(account_id,source,result,detail) VALUES($1,$2,'refused',$3)", [a.id, source, `Account is ${a.status}`]);
      await audit(db, 'connector ingest refused', `account:${a.id}`, `${source}: account ${a.status}`);
    });
    return { account_id: Number(a.id), result: 'refused', reason: 'account_not_active', posts: [] };
  }
  const posts = [];
  for (const it of item.posts || []) posts.push({ external_id: it.external_id, ...await recordPost(store, source, a, it, autoVerify, connector) });
  const stored = posts.filter(p => p.result === 'accepted').length, refused = posts.filter(p => p.result === 'refused');
  // Every post refused means the connector is reading something it should not, so the pass is an error, with the reasons counted.
  const failed = posts.length > 0 && refused.length === posts.length, result = failed ? 'error' : 'ok';
  const reasons = Object.entries(refused.reduce((n, p) => ({ ...n, [p.reason]: (n[p.reason] || 0) + 1 }), {})).map(([k, v]) => `${v} ${k}`).join(', ');
  const followers = Number.isSafeInteger(item.followers) && item.followers >= 0 ? item.followers : null;
  await transaction(store.pool, async db => {
    await db.query(`UPDATE content_accounts SET last_sync_at=now(),last_sync_status=$4,last_sync_source=$2,
      follower_count=COALESCE($3,follower_count),follower_count_at=CASE WHEN $3::bigint IS NULL THEN follower_count_at ELSE now() END WHERE id=$1`, [a.id, source, followers, result]);
    await db.query('INSERT INTO content_account_syncs(account_id,source,result,detail) VALUES($1,$2,$3,$4)', [a.id, source, result, (failed ? `${posts.length} refused: ${reasons}` : `${stored} of ${posts.length} counts stored${reasons ? `, refused ${reasons}` : ''}`).slice(0, 300)]);
  });
  return { account_id: Number(a.id), result: 'accepted', posts };
}
// Only known counts, as whole numbers. Anything else from a connector is dropped.
const METRICS = ['likes', 'comments', 'shares', 'reach', 'saves'];
const metricsOf = m => { const o = Object.fromEntries(METRICS.filter(k => Number.isSafeInteger(m?.[k]) && m[k] >= 0).map(k => [k, m[k]])); return Object.keys(o).length ? o : null; };
async function recordPost(store, source, a, it, autoVerify, connector) {
  const post = content.parsePost(it.post_url), observed = new Date(it.observed_at), posted = it.posted_at ? new Date(it.posted_at) : null;
  if (!post || post.platform !== a.platform) return { result: 'refused', reason: 'bad_url' };
  if (post.handle && store.privacy.handle(a.platform, post.handle) !== a.handle_hmac) return { result: 'refused', reason: 'handle_mismatch' };
  // A link with no handle: the connector may name the author. A different author is refused; no author leaves ownership unconfirmed.
  const author = typeof it.author === 'string' ? it.author.trim().replace(/^@/, '').toLowerCase().slice(0, 80) : '';
  if (!post.handle && author && store.privacy.handle(a.platform, author) !== a.handle_hmac) return { result: 'refused', reason: 'handle_mismatch' };
  const confirmed = !!(post.handle || author);
  if (!Number.isSafeInteger(it.views) || it.views < 0) return { result: 'refused', reason: 'bad_views' };
  if (Number.isNaN(+observed) || +observed > Date.now() + 60000 || (posted && (Number.isNaN(+posted) || +posted > Date.now() + 60000))) return { result: 'refused', reason: 'bad_time' };
  const r = await transaction(store.pool, async db => {
    // A post already submitted from another account stays with that account.
    const sub = await first(db, 'SELECT account_id FROM content_submissions WHERE post_key=$1', [post.key]);
    if (sub && String(sub.account_id) !== String(a.id)) return { result: 'refused', reason: 'other_account' };
    await db.query('INSERT INTO content_account_posts(account_id,post_key,url,posted_at,found_by,owner_confirmed_at) VALUES($1,$2,$3,$4,$5,CASE WHEN $6 THEN now() END) ON CONFLICT (post_key) DO NOTHING',
      [a.id, post.key, new URL(it.post_url).href, posted, source, confirmed]);
    const p = await first(db, `SELECT p.id,p.account_id,p.owner_confirmed_at,p.disputed_at,o.platform,o.handle_hmac,o.removed_at
      FROM content_account_posts p JOIN content_accounts o ON o.id=p.account_id WHERE p.post_key=$1 FOR UPDATE OF p`, [post.key]);
    if (String(p.account_id) !== String(a.id)) {
      // The same handle removed and added again, or a confirmed author over an unconfirmed first claim, takes the post over.
      const sameHandle = !!p.removed_at && p.platform === a.platform && p.handle_hmac === a.handle_hmac;
      if (!sameHandle && !(confirmed && !p.owner_confirmed_at)) {
        if (!p.owner_confirmed_at && !p.disputed_at) {
          await db.query('UPDATE content_account_posts SET disputed_at=now() WHERE id=$1', [p.id]);
          await audit(db, 'account post disputed', `account_post:${p.id}`, `account:${p.account_id} and account:${a.id}`);
        }
        return { result: 'refused', reason: 'other_account' };
      }
      await db.query('UPDATE content_account_posts SET account_id=$2,owner_confirmed_at=COALESCE(owner_confirmed_at,CASE WHEN $3 THEN now() END),disputed_at=NULL WHERE id=$1', [p.id, a.id, confirmed]);
      await audit(db, 'account post moved', `account_post:${p.id}`, `account:${p.account_id} to account:${a.id} ${sameHandle ? 'same handle' : 'author confirmed'}`);
    } else if (confirmed && !p.owner_confirmed_at) await db.query('UPDATE content_account_posts SET owner_confirmed_at=now(),disputed_at=NULL WHERE id=$1', [p.id]);
    if (posted) await db.query('UPDATE content_account_posts SET posted_at=COALESCE(posted_at,$2) WHERE id=$1', [p.id, posted]);
    const v = await first(db, 'INSERT INTO content_account_post_views(post_id,source,external_id,views,observed_at,metrics) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (source,external_id) DO NOTHING RETURNING id', [p.id, source, String(it.external_id).slice(0, 200), it.views, observed, metricsOf(it.metrics)]);
    return { result: v ? 'accepted' : 'duplicate' };
  });
  // A submitted post also gets the count on its submission, through the normal snapshot rules. A duplicate retries it:
  // the snapshot write is idempotent, so a pass that failed between the two writes is repaired by the resend.
  const s = r.result !== 'refused' && connector ? await first(store.pool, 'SELECT id FROM content_submissions WHERE post_key=$1 AND account_id=$2', [post.key, a.id]) : null;
  if (s) {
    try { await content.recordSnapshot(store.pool, { submissionId: s.id, sourceKind: 'connector', connectorId: source, externalId: `acct:${String(it.external_id).slice(0, 190)}`, views: it.views, observedAt: observed, autoVerify }); }
    catch (e) { if (![404, 409].includes(e.status)) throw e; }
  }
  return r;
}
async function syncError(pool, accountId, source, message) {
  await pool.query("UPDATE content_accounts SET last_sync_at=now(),last_sync_status='error',last_sync_source=$2 WHERE id=$1", [accountId, source]);
  await pool.query("INSERT INTO content_account_syncs(account_id,source,result,detail) VALUES($1,$2,'error',$3)", [accountId, source, String(message).slice(0, 300)]);
}
// Active accounts a connector may read: public profile details only, never the creator's name or code.
const active = async (store, platforms = PLATFORMS) => (await rows(store.pool, "SELECT id,platform,handle_enc,last_sync_at FROM content_accounts WHERE status='active' AND platform=ANY($1) ORDER BY id LIMIT 1000", [platforms]))
  .map(a => { const handle = store.privacy.decrypt(a.handle_enc, HANDLE_CTX); return { account_id: Number(a.id), platform: a.platform, handle, profile_url: profileUrl(a.platform, handle), last_sync_at: a.last_sync_at }; });

module.exports = { STATUSES, profileUrl, list, setStatus, detail, attach, fits, confirmOwner, ignore, record, syncError, active };
