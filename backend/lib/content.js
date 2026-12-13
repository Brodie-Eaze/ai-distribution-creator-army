// Content rewards: AI Distribution campaigns that pay creators for posts. Money is AUD cents; nothing here moves money.
// No rate, budget, minimum, window or schedule has a default. The owner enters each one.
const fs = require('node:fs');
const path = require('node:path');
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const { tokenHash } = require('./security');
const { cpmEarned, VIEW_JUMP_MULTIPLE, HOLD } = require('./rules');
const { REJECT_REASONS } = require('./hub');

const PLATFORMS = ['tiktok', 'instagram', 'youtube', 'x', 'facebook'];
const PNAME = { tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube', x: 'X', facebook: 'Facebook' };
const DAY = 86400000;
const str = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
const audit = (db, action, target = '', detail = null) => db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', [String(action).slice(0, 80), String(target).slice(0, 80), detail == null ? null : String(detail).slice(0, 500)]);
const uniqueViolation = e => e && e.code === '23505';

// Content terms: placeholder text until a lawyer supplies the final version (D1). Joining stays locked until the owner approves a version.
const terms = () => { const text = fs.readFileSync(path.join(__dirname, '../../content/content-terms.md'), 'utf8'); return { text, version: tokenHash(text).slice(0, 16) }; };

// Owner settings. A missing key means not set, which turns the feature it drives off.
async function settings(db) {
  const out = {};
  for (const r of await rows(db, 'SELECT key,value FROM content_settings')) out[r.key] = r.value;
  return out;
}
const termsVersion = s => s.terms_approved_version === terms().version ? s.terms_approved_version : '';
const jumpMultiple = s => s.view_jump_multiple ? Number(s.view_jump_multiple) : VIEW_JUMP_MULTIPLE;
async function saveSettings(pool, b) {
  const jump = str(b.view_jump_multiple, 10), sweep = str(b.sweep_minutes, 10), scope = str(b.ban_scope, 20);
  if (jump && (!/^\d{1,4}(\.\d{1,2})?$/.test(jump) || Number(jump) <= 1)) fail(400, 'Enter the view jump multiple as a number above 1, or leave it empty to turn the check off.');
  if (sweep && (!/^\d{1,6}$/.test(sweep) || Number(sweep) < 1)) fail(400, 'Enter the sweep interval in whole minutes, or leave it empty so only Fetch now runs.');
  if (scope && !['campaign', 'all'].includes(scope)) fail(400, 'Choose a ban scope.');
  await transaction(pool, async db => {
    for (const [key, value] of [['view_jump_multiple', jump], ['sweep_minutes', sweep], ['ban_scope', scope]]) {
      if (value) await db.query('INSERT INTO content_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=$2,updated_at=now()', [key, value]);
      else await db.query('DELETE FROM content_settings WHERE key=$1', [key]);
    }
    await audit(db, 'content settings saved');
  });
}
async function approveTerms(pool, approve) {
  await transaction(pool, async db => {
    if (approve) await db.query("INSERT INTO content_settings(key,value) VALUES('terms_approved_version',$1) ON CONFLICT(key) DO UPDATE SET value=$1,updated_at=now()", [terms().version]);
    else await db.query("DELETE FROM content_settings WHERE key='terms_approved_version'");
    await audit(db, approve ? 'content terms approved' : 'content terms withdrawn', terms().version);
  });
}
async function acceptTerms(pool, creator, version) {
  const s = await settings(pool), current = termsVersion(s);
  if (!current) fail(409, 'Campaign terms are not open yet.');
  if (version !== current) fail(409, 'The terms changed. Reload the page and read them again.');
  await transaction(pool, async db => {
    await db.query('UPDATE creators SET content_terms_version=$1,content_terms_accepted_at=now() WHERE id=$2', [current, creator.id]);
    await audit(db, 'content terms accepted', String(creator.id));
  });
}

// Post links: full https URLs on exact hosts (optional www. and m.). Short links that need a fetch are refused, except youtu.be.
function parsePost(raw) {
  let u; try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.href.length > 500) return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, ''), p = u.pathname.replace(/\/+$/, '');
  let m;
  if (host === 'tiktok.com' && (m = /^\/@([\w.]{1,64})\/video\/(\d{5,30})$/.exec(p))) return { platform: 'tiktok', key: 'tiktok:' + m[2], handle: m[1].toLowerCase() };
  if (host === 'instagram.com' && (m = /^\/(?:p|reels?)\/([\w-]{5,40})$/.exec(p))) return { platform: 'instagram', key: 'instagram:' + m[1] };
  if (host === 'youtube.com' && (m = /^\/shorts\/([\w-]{6,20})$/.exec(p))) return { platform: 'youtube', key: 'youtube:' + m[1] };
  if (host === 'youtube.com' && p === '/watch' && /^[\w-]{6,20}$/.test(u.searchParams.get('v') || '')) return { platform: 'youtube', key: 'youtube:' + u.searchParams.get('v') };
  if (host === 'youtu.be' && (m = /^\/([\w-]{6,20})$/.exec(p))) return { platform: 'youtube', key: 'youtube:' + m[1] };
  if ((host === 'x.com' || host === 'twitter.com') && (m = /^\/(\w{1,15})\/status\/(\d{5,30})$/.exec(p))) return { platform: 'x', key: 'x:' + m[2], handle: m[1].toLowerCase() };
  if (host === 'facebook.com' && (m = /^\/reel\/(\d{5,30})$/.exec(p) || /^\/[\w.-]{1,80}\/videos\/(\d{5,30})$/.exec(p))) return { platform: 'facebook', key: 'facebook:' + m[1] };
  if (host === 'facebook.com' && p === '/watch' && /^\d{5,30}$/.test(u.searchParams.get('v') || '')) return { platform: 'facebook', key: 'facebook:' + u.searchParams.get('v') };
  return null;
}
const postKey = (url, platform) => { const r = parsePost(url); return r && (!platform || r.platform === platform) ? r.key : null; };

// Campaign status is written lazily: a live or paused campaign past ends_at is ended.
const effectiveStatus = (c, now = Date.now()) => ['live', 'paused'].includes(c.status) && c.ends_at && +new Date(c.ends_at) <= +now ? 'ended' : c.status;
const started = (c, now = Date.now()) => c.starts_at && +new Date(c.starts_at) <= +now;
const remaining = c => c.budget_cents == null ? 0 : Number(c.budget_cents) - Number(c.spent_cents);
async function lockCampaign(db, id, draftOk = true) {
  const c = await first(db, 'SELECT * FROM content_campaigns WHERE id=$1 FOR UPDATE', [id]);
  if (!c || (!draftOk && c.status === 'draft')) fail(404);
  if (effectiveStatus(c) === 'ended' && c.status !== 'ended') {
    Object.assign(c, await first(db, "UPDATE content_campaigns SET status='ended',pause_reason=NULL,ended_at=now(),updated_at=now() WHERE id=$1 RETURNING *", [id]));
    await audit(db, 'campaign ended', String(id), 'end date passed');
  }
  return c;
}

// Owner form. Every number starts empty; blank stays blank and blocks launch.
const MONEY = /^\d{1,9}(\.\d{1,2})?$/;
function cents(v, label) {
  const t = str(String(v ?? ''), 20).replace(/[$,\s]/g, '');
  if (!t) return null;
  if (!MONEY.test(t)) fail(400, `Enter ${label} in dollars, like 250 or 250.50.`);
  return Math.round(Number(t) * 100);
}
function whole(v, label, min) {
  const t = str(String(v ?? ''), 15);
  if (!t) return null;
  if (!/^\d{1,12}$/.test(t) || Number(t) < min) fail(400, `Enter ${label} as a whole number${min ? ' above 0' : ''}.`);
  return Number(t);
}
// datetime-local inputs are Brisbane time (UTC+10, no daylight saving).
function when(v, label) {
  const t = str(String(v ?? ''), 40);
  if (!t) return null;
  const d = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(t) ? new Date(t + ':00+10:00') : new Date(t);
  if (Number.isNaN(+d)) fail(400, `Enter a valid ${label}.`);
  return d;
}
function campaignForm(b) {
  const f = {
    title: str(b.title, 200), brief: typeof b.brief === 'string' ? b.brief.replace(/\r\n/g, '\n').trim() : '',
    platforms: PLATFORMS.filter(p => b['platform_' + p] === 'on' || b['platform_' + p] === true),
    access: b.access, payout_type: b.payout_type,
    budget_cents: cents(b.budget, 'the budget'), rate_cents: cents(b.rate, 'the rate'),
    min_payout_cents: cents(b.min_payout, 'the minimum payout'), max_payout_cents: cents(b.max_payout, 'the maximum payout'),
    min_views: whole(b.min_views, 'the minimum views', 0), max_posts_per_creator: whole(b.max_posts, 'the post cap', 1),
    tracking_window_days: whole(b.tracking_window_days, 'the tracking window', 1), review_deadline_days: whole(b.review_deadline_days, 'the review deadline', 1),
    submit_window_hours: whole(b.submit_window_hours, 'the submit window', 1), starts_at: when(b.starts_at, 'start'), ends_at: when(b.ends_at, 'end')
  };
  if (!f.title || f.title.length > 120) fail(400, 'Give the campaign a title of up to 120 characters.');
  if (f.brief.length > 10000) fail(400, 'Keep the brief under 10,000 characters.');
  if (!['open', 'application'].includes(f.access)) fail(400, 'Choose open or application access.');
  if (!['cpm', 'per_post'].includes(f.payout_type)) fail(400, 'Choose a payout type.');
  if (f.payout_type === 'per_post') f.min_payout_cents = f.max_payout_cents = null;
  for (const [k, label] of [['budget_cents', 'The budget'], ['rate_cents', 'The rate'], ['max_payout_cents', 'The maximum payout']])
    if (f[k] === 0) fail(400, `${label} must be more than zero.`);
  if (f.min_payout_cents != null && f.max_payout_cents != null && f.min_payout_cents > f.max_payout_cents) fail(400, 'The minimum payout cannot be more than the maximum.');
  if (f.starts_at && f.ends_at && f.ends_at <= f.starts_at) fail(400, 'The end must be after the start.');
  return f;
}
const REQUIRED = [['title', 'Title'], ['brief', 'Brief'], ['platforms', 'Platforms'], ['budget_cents', 'Budget'], ['rate_cents', 'Rate'], ['min_views', 'Minimum views'],
  ['min_payout_cents', 'Minimum payout per post', 'cpm'], ['max_payout_cents', 'Maximum payout per post', 'cpm'], ['tracking_window_days', 'Tracking window'],
  ['review_deadline_days', 'Review deadline'], ['submit_window_hours', 'Submit window'], ['starts_at', 'Start'], ['ends_at', 'End']];
const missing = c => REQUIRED.filter(([k, , only]) => (!only || c.payout_type === only) && (c[k] == null || c[k] === '' || (Array.isArray(c[k]) && !c[k].length))).map(([, label]) => label);
function budgetRules(c) {
  if (c.payout_type === 'cpm' && Number(c.max_payout_cents) > Number(c.budget_cents)) fail(400, 'The maximum payout per post cannot be more than the budget.');
  if (c.payout_type === 'per_post' && Number(c.rate_cents) > Number(c.budget_cents)) fail(400, 'The rate per post cannot be more than the budget.');
}
const COLS = ['title', 'brief', 'platforms', 'access', 'payout_type', 'budget_cents', 'rate_cents', 'min_payout_cents', 'max_payout_cents', 'min_views', 'max_posts_per_creator', 'tracking_window_days', 'review_deadline_days', 'submit_window_hours', 'starts_at', 'ends_at'];
// Editable after launch. The changes apply to posts submitted afterwards: each submission copies its terms.
const LIVE_COLS = ['title', 'brief', 'rate_cents', 'min_payout_cents', 'max_payout_cents', 'min_views', 'max_posts_per_creator', 'tracking_window_days', 'review_deadline_days', 'submit_window_hours', 'ends_at'];

async function saveCampaign(pool, id, b) {
  const f = campaignForm(b);
  return transaction(pool, async db => {
    if (!id) {
      const r = await first(db, `INSERT INTO content_campaigns(${COLS.join(',')}) VALUES(${COLS.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING id`, COLS.map(k => f[k]));
      await audit(db, 'campaign created', String(r.id));
      return r.id;
    }
    const c = await lockCampaign(db, id);
    if (c.status === 'ended') fail(409, 'Ended campaigns cannot change.');
    if (c.status === 'draft') {
      await db.query(`UPDATE content_campaigns SET ${COLS.map((k, i) => `${k}=$${i + 2}`).join(',')},updated_at=now() WHERE id=$1`, [id, ...COLS.map(k => f[k])]);
    } else {
      const next = { ...c, ...Object.fromEntries(LIVE_COLS.map(k => [k, f[k]])) };
      if (next.payout_type === 'per_post') next.min_payout_cents = next.max_payout_cents = null;
      const gaps = missing(next);
      if (gaps.length) fail(400, `These cannot be blank once launched: ${gaps.join(', ')}.`);
      if (+new Date(next.ends_at) <= +new Date(c.starts_at)) fail(400, 'The end must be after the start.');
      budgetRules(next);
      await db.query(`UPDATE content_campaigns SET ${LIVE_COLS.map((k, i) => `${k}=$${i + 2}`).join(',')},updated_at=now() WHERE id=$1`, [id, ...LIVE_COLS.map(k => next[k])]);
    }
    await audit(db, 'campaign edited', String(id));
    return Number(id);
  });
}
// Creators are paid only commission on partner sales. Paid post campaigns stay off unless CAMPAIGNS=on (the campaign tests set it).
const off = () => process.env.CAMPAIGNS !== 'on' && fail(410, 'Paid campaigns are off. Creators earn commission on partner sales only.');
async function campaignAction(pool, id, action, b = {}) {
  if (action === 'launch') off();
  return transaction(pool, async db => {
    const c = await lockCampaign(db, id);
    if (action === 'launch') {
      if (c.status !== 'draft') fail(409, 'This campaign is already launched.');
      const gaps = missing(c);
      if (gaps.length) fail(400, `Fill in these before launch: ${gaps.join(', ')}.`);
      budgetRules(c);
      if (+new Date(c.ends_at) <= Date.now()) fail(400, 'The end date has already passed.');
      await db.query("UPDATE content_campaigns SET status='live',launched_at=now(),updated_at=now() WHERE id=$1", [id]);
    } else if (action === 'pause') {
      if (c.status !== 'live') fail(409, 'Only a live campaign can be paused.');
      await db.query("UPDATE content_campaigns SET status='paused',pause_reason='manual',updated_at=now() WHERE id=$1", [id]);
    } else if (action === 'resume') {
      if (c.status !== 'paused') fail(409, 'Only a paused campaign can resume.');
      if (remaining(c) <= 0) fail(409, 'The budget is spent. Top it up before resuming.');
      await db.query("UPDATE content_campaigns SET status='live',pause_reason=NULL,updated_at=now() WHERE id=$1", [id]);
    } else if (action === 'end') {
      if (!['live', 'paused'].includes(c.status)) fail(409, 'Only a live or paused campaign can end.');
      await db.query("UPDATE content_campaigns SET status='ended',pause_reason=NULL,ended_at=now(),updated_at=now() WHERE id=$1", [id]);
    } else if (action === 'top-up') {
      if (c.status === 'draft') fail(409, 'Set the budget on the draft instead.');
      const add = cents(b.amount, 'the top-up');
      if (!add) fail(400, 'Enter a top-up amount above zero.');
      await db.query('UPDATE content_campaigns SET budget_cents=budget_cents+$2,updated_at=now() WHERE id=$1', [id, add]);
      await audit(db, 'campaign topped up', String(id), `added ${add} cents`);
      // Shortfalls from the budget cap are paid oldest approval first.
      for (const s of await rows(db, "SELECT id FROM content_submissions WHERE campaign_id=$1 AND status='approved' ORDER BY approved_at,id", [id])) await accrueIn(db, s.id);
      return;
    } else if (action === 'delete') {
      if (c.status !== 'draft') fail(409, 'Only drafts can be deleted.');
      if ((await first(db, 'SELECT (SELECT count(*) FROM content_campaign_members WHERE campaign_id=$1)+(SELECT count(*) FROM content_submissions WHERE campaign_id=$1) AS n', [id])).n > 0) fail(409, 'This draft has members or posts.');
      await db.query('DELETE FROM content_campaigns WHERE id=$1', [id]);
    } else fail(404);
    await audit(db, { launch: 'campaign launched', pause: 'campaign paused', resume: 'campaign resumed', end: 'campaign ended', delete: 'campaign deleted' }[action], String(id));
  });
}

// Membership. Open campaigns join at once; application campaigns wait for the owner.
const member = (db, campaignId, creatorId) => first(db, 'SELECT * FROM content_campaign_members WHERE campaign_id=$1 AND creator_id=$2', [campaignId, creatorId]);
async function joinable(db, c, creator) {
  const now = Date.now();
  if (effectiveStatus(c, now) !== 'live' || !started(c, now)) fail(409, 'This campaign is not open.');
  const v = termsVersion(await settings(db));
  if (!v) fail(409, 'Campaign terms are not open yet.');
  const fresh = await first(db, 'SELECT content_terms_version,content_banned_at FROM creators WHERE id=$1', [creator.id]);
  if (fresh.content_terms_version !== v) fail(409, 'Accept the campaign terms first.');
  if (fresh.content_banned_at) fail(403, 'You cannot join campaigns.');
}
async function join(store, creator, id, apply, pitch) {
  off();
  await transaction(store.pool, async db => {
    const c = await lockCampaign(db, id, false);
    await joinable(db, c, creator);
    if (apply !== (c.access === 'application')) fail(409, apply ? 'This campaign is open. Join it instead.' : 'This campaign needs an application.');
    const text = apply ? str(pitch, 2000) : '';
    if (apply && (!text || text.length > 1000)) fail(400, 'Tell us why in up to 1,000 characters.');
    const m = await member(db, id, creator.id), status = apply ? 'applied' : 'joined';
    if (m && m.status !== 'left') fail(409, m.status === 'banned' || m.status === 'declined' ? 'You cannot join this campaign.' : 'You are already in this campaign.');
    const enc = apply ? store.privacy.encrypt(text, `content_members.pitch:${id}:${creator.id}`) : null;
    if (m) await db.query('UPDATE content_campaign_members SET status=$1,pitch_enc=$2,decided_at=NULL,updated_at=now() WHERE id=$3', [status, enc, m.id]);
    else await db.query('INSERT INTO content_campaign_members(campaign_id,creator_id,status,pitch_enc) VALUES($1,$2,$3,$4)', [id, creator.id, status, enc]);
    await audit(db, apply ? 'campaign applied' : 'campaign joined', `campaign:${id} creator:${creator.id}`);
  });
}
async function leave(pool, creator, id) {
  await transaction(pool, async db => {
    await lockCampaign(db, id, false);
    const m = await member(db, id, creator.id);
    if (!m || !['joined', 'applied', 'approved'].includes(m.status)) fail(409, 'You are not in this campaign.');
    if (await first(db, 'SELECT 1 FROM content_submissions WHERE campaign_id=$1 AND creator_id=$2 LIMIT 1', [id, creator.id])) fail(409, 'You have posted in this campaign, so you stay in it.');
    await db.query("UPDATE content_campaign_members SET status='left',updated_at=now() WHERE id=$1", [m.id]);
    await audit(db, 'campaign left', `campaign:${id} creator:${creator.id}`);
  });
}
async function memberAction(pool, campaignId, memberId, action, b = {}) {
  await transaction(pool, async db => {
    const c = await lockCampaign(db, campaignId, false);
    const m = await first(db, 'SELECT * FROM content_campaign_members WHERE id=$1 AND campaign_id=$2 FOR UPDATE', [memberId, campaignId]);
    if (!m) fail(404);
    if (action === 'approve' && m.status === 'applied') await db.query("UPDATE content_campaign_members SET status='approved',decided_at=now(),updated_at=now() WHERE id=$1", [m.id]);
    else if (action === 'decline' && m.status === 'applied') {
      const why = str(b.reason, 400);
      if (!why || why.length > 300) fail(400, 'Give a reason of up to 300 characters. The creator sees it.');
      await db.query("UPDATE content_campaign_members SET status='declined',decline_reason=$2,decided_at=now(),updated_at=now() WHERE id=$1", [m.id, why]);
    } else if (action === 'ban' && m.status !== 'banned') {
      if (!Object.hasOwn(REJECT_REASONS, b.code)) fail(400, 'Choose a reason.');
      await banIn(db, c.id, m.creator_id, b.code, str(b.details, 500), (await settings(db)).ban_scope);
    } else if (action === 'unban' && m.status === 'banned') {
      const cr = await first(db, 'SELECT content_banned_at FROM creators WHERE id=$1 FOR UPDATE', [m.creator_id]);
      if (cr.content_banned_at) {
        // An account-wide ban stamps every membership it touched with its own transaction time, so those are lifted together.
        for (const x of await rows(db, `SELECT m.id,k.access FROM content_campaign_members m JOIN content_campaigns k ON k.id=m.campaign_id
          WHERE m.creator_id=$1 AND m.status='banned' AND m.decided_at=(SELECT content_banned_at FROM creators WHERE id=$1) AND m.id<>$2 ORDER BY m.id FOR UPDATE OF m`, [m.creator_id, m.id]))
          await db.query("UPDATE content_campaign_members SET status=$2,ban_reason_code=NULL,decided_at=now(),updated_at=now() WHERE id=$1", [x.id, x.access === 'open' ? 'joined' : 'approved']);
        await db.query('UPDATE creators SET content_banned_at=NULL WHERE id=$1', [m.creator_id]);
        await audit(db, 'creator content ban lifted', `creator:${m.creator_id}`, `campaign:${campaignId} member:${memberId}`);
      }
      await db.query("UPDATE content_campaign_members SET status=$2,ban_reason_code=NULL,decided_at=now(),updated_at=now() WHERE id=$1", [m.id, c.access === 'open' ? 'joined' : 'approved']);
    } else fail(409, 'That does not apply to this member now.');
    await audit(db, `member ${action}${action === 'ban' ? ' ' + b.code : ''}`, `campaign:${campaignId} member:${memberId}`);
  });
}

// Social accounts, self-declared. The handle is encrypted; its HMAC enforces one owner per handle and matches post URLs.
const HANDLE_CTX = 'content_accounts.handle';
async function declareAccount(store, creator, b) {
  const platform = PLATFORMS.includes(b.platform) ? b.platform : fail(400, 'Choose the platform.');
  const handle = str(b.handle, 80).replace(/^@/, '').toLowerCase();
  if (!(platform === 'youtube' ? /^[a-z0-9._-]{1,50}$/ : /^[a-z0-9._]{1,50}$/).test(handle)) fail(400, `Enter the handle with letters, numbers, dots${platform === 'youtube' ? ', hyphens' : ''} or underscores only.`);
  const hmac = store.privacy.handle(platform, handle);
  await transaction(store.pool, async db => {
    const taken = await first(db, 'SELECT creator_id FROM content_accounts WHERE platform=$1 AND handle_hmac=$2 AND removed_at IS NULL', [platform, hmac]);
    if (taken) fail(409, String(taken.creator_id) === String(creator.id) ? 'You already added that account.' : 'That handle is already registered. Contact the team if it is yours.');
    try { await db.query('INSERT INTO content_accounts(creator_id,platform,handle_enc,handle_hmac) VALUES($1,$2,$3,$4)', [creator.id, platform, store.privacy.encrypt(handle, HANDLE_CTX), hmac]); }
    catch (e) { if (uniqueViolation(e)) fail(409, 'That handle is already registered. Contact the team if it is yours.'); throw e; }
    await audit(db, 'account declared', String(creator.id), platform);
  });
}
const accounts = async (store, creatorId) => (await rows(store.pool, `SELECT a.id,a.platform,a.handle_enc,a.status,a.activated_at,a.created_at,
  EXISTS(SELECT 1 FROM content_submissions s WHERE s.account_id=a.id) AS used FROM content_accounts a WHERE a.creator_id=$1 AND a.removed_at IS NULL ORDER BY a.platform,a.id`, [creatorId]))
  .map(a => ({ ...a, handle: store.privacy.decrypt(a.handle_enc, HANDLE_CTX), handle_enc: undefined }));
// Remove = suspend and hide from the creator. Posts, views and syncs stay for the record.
async function removeAccount(pool, creator, id, confirmed = true) {
  await transaction(pool, async db => {
    const a = await first(db, 'SELECT id FROM content_accounts WHERE id=$1 AND creator_id=$2 AND removed_at IS NULL FOR UPDATE', [id, creator.id]);
    if (!a) fail(404);
    if (!confirmed) fail(400, 'Tick the box to confirm.');
    if (await first(db, 'SELECT 1 FROM content_submissions WHERE account_id=$1 LIMIT 1', [id])) fail(409, 'A post you submitted uses this account, so it stays.');
    await db.query("UPDATE content_accounts SET status='suspended',suspended_at=now(),removed_at=now() WHERE id=$1", [id]);
    await audit(db, 'account removed', `account:${id}`, `creator:${creator.id}`);
  });
}

// Primary action on a campaign page, adapted from the Content Rewards state machine.
function cta(c, m, creator, accts, myPosts, version, now = Date.now()) {
  if (!started(c, now) && effectiveStatus(c, now) === 'live') return 'opens';
  if (effectiveStatus(c, now) !== 'live') return 'closed';
  if (!version) return 'termsPending';
  if (creator.content_terms_version !== version) return 'acceptTerms';
  if (creator.content_banned_at || m?.status === 'banned') return 'notEligible';
  const s = m && m.status !== 'left' ? m.status : '';
  if (c.access === 'open' && !s) return 'join';
  if (c.access === 'application') {
    if (!s) return 'apply';
    if (s === 'applied') return 'pendingReview';
    if (s === 'declined') return 'notEligible';
  }
  if (!accts.some(a => a.status !== 'suspended' && c.platforms.includes(a.platform))) return 'addAccount';
  if (c.max_posts_per_creator && myPosts >= c.max_posts_per_creator) return 'postCap';
  if (remaining(c) <= 0) return 'closed';
  return 'submit';
}
// Board: live campaigns plus paused or ended ones the creator is in. Drafts never show.
async function board(store, creator, sort) {
  const list = await rows(store.pool, `SELECT k.*,m.status AS member_status,(SELECT count(*)::int FROM content_submissions s WHERE s.campaign_id=k.id AND s.creator_id=$1 AND s.status<>'rejected') AS my_posts
    FROM content_campaigns k LEFT JOIN content_campaign_members m ON m.campaign_id=k.id AND m.creator_id=$1
    WHERE k.status='live' OR (k.status IN ('paused','ended') AND m.status IS NOT NULL AND m.status<>'left')
    ORDER BY ${sort === 'rate' ? 'k.rate_cents DESC,' : ''}k.launched_at DESC NULLS LAST,k.id DESC`, [creator.id]);
  return list.filter(k => k.status !== 'live' || effectiveStatus(k) === 'live' || k.member_status);
}
async function campaignForCreator(store, creator, id) {
  const c = await first(store.pool, "SELECT * FROM content_campaigns WHERE id=$1 AND status<>'draft'", [id]);
  if (!c) fail(404);
  const [m, accts, posts, s, fresh] = await Promise.all([member(store.pool, id, creator.id), accounts(store, creator.id), creatorPosts(store.pool, creator.id, id), settings(store.pool),
    first(store.pool, 'SELECT content_terms_version,content_banned_at FROM creators WHERE id=$1', [creator.id])]);
  const me = { ...creator, ...fresh }, version = termsVersion(s);
  return { c, m, accounts: accts, posts, version, terms: terms(), state: cta(c, m, me, accts, posts.filter(p => p.status !== 'rejected').length, version) };
}

// Submit a post. Checks run in order inside one transaction that holds the campaign row.
async function submit(store, creator, id, b, now = Date.now()) {
  off();
  if (b.confirm !== 'on' && b.confirm !== true) fail(400, 'Tick the box to confirm you read the requirements.');
  return transaction(store.pool, async db => {
    const c = await lockCampaign(db, id, false), m = await member(db, id, creator.id);
    const fresh = await first(db, 'SELECT content_terms_version,content_banned_at FROM creators WHERE id=$1', [creator.id]);
    const version = termsVersion(await settings(db));
    const okMember = m && (c.access === 'open' ? m.status === 'joined' : m.status === 'approved');
    if (effectiveStatus(c, now) !== 'live' || !started(c, now) || !version || fresh.content_terms_version !== version || fresh.content_banned_at || !okMember || remaining(c) <= 0)
      fail(409, 'This campaign is not taking posts from you right now.');
    const a = /^\d{1,18}$/.test(String(b.account_id)) ? await first(db, "SELECT * FROM content_accounts WHERE id=$1 AND creator_id=$2 AND removed_at IS NULL AND status<>'suspended'", [b.account_id, creator.id]) : null;
    if (!a || !c.platforms.includes(a.platform)) fail(400, 'Choose one of your own accounts on a platform this campaign uses.');
    const post = parsePost(b.url);
    if (!post || post.platform !== a.platform) fail(400, `That is not a ${PNAME[a.platform]} post link we can read. Paste the full https link to the post.`);
    if (post.handle && store.privacy.handle(a.platform, post.handle) !== a.handle_hmac) fail(400, 'That post is not from the account you picked.');
    const posted = when(b.posted_at, 'time you posted');
    if (!posted || +posted > now + 60000 || +posted < now - c.submit_window_hours * 3600000) fail(400, `Submit within ${c.submit_window_hours} hours of posting, and only once it is live.`);
    if (c.max_posts_per_creator && (await first(db, "SELECT count(*)::int n FROM content_submissions WHERE campaign_id=$1 AND creator_id=$2 AND status<>'rejected'", [id, creator.id])).n >= c.max_posts_per_creator)
      fail(409, 'You have reached the post limit for this campaign.');
    const r = await insertSubmission(db, c, creator.id, a, new URL(String(b.url).trim()).href, post.key, posted, 'creator');
    await audit(db, 'campaign post submitted', `campaign:${id} post:${r}`);
    // We do not approve posts: a post on an active account counts as soon as it is submitted. Flags and bans still remove it.
    if (a.status === 'active') await approveIn(db, r);
    return r;
  });
}
// One post, one submission, ever. The campaign terms are copied onto the row.
async function insertSubmission(db, c, creatorId, a, url, key, posted, source) {
  if (await first(db, 'SELECT 1 FROM content_submissions WHERE post_key=$1', [key])) fail(409, 'This post has already been submitted.');
  // A post a connector found on another account belongs to that account. The one exception: the same handle, removed and added again.
  const found = await first(db, 'SELECT p.id,p.account_id,o.removed_at,o.platform,o.handle_hmac FROM content_account_posts p JOIN content_accounts o ON o.id=p.account_id WHERE p.post_key=$1', [key]);
  if (found && String(found.account_id) !== String(a.id)) {
    if (!(found.removed_at && a.handle_hmac && found.platform === a.platform && found.handle_hmac === a.handle_hmac)) fail(409, 'This post was found on another account. Contact the team if it is yours.');
    await db.query('UPDATE content_account_posts SET account_id=$2 WHERE id=$1', [found.id, a.id]);
    await audit(db, 'account post moved', `account_post:${found.id}`, `account:${found.account_id} to account:${a.id} same handle`);
  }
  try {
    return (await first(db, `INSERT INTO content_submissions(campaign_id,creator_id,account_id,platform,url,post_key,posted_at,payout_type,rate_cents,min_payout_cents,max_payout_cents,min_views,tracking_window_days,review_due_at,source)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now()+$14*interval '1 day',$15) RETURNING id`,
    [c.id, creatorId, a.id, a.platform, url, key, posted, c.payout_type, c.rate_cents, c.min_payout_cents, c.max_payout_cents, c.min_views, c.tracking_window_days, c.review_deadline_days, source])).id;
  } catch (e) { if (uniqueViolation(e)) fail(409, 'This post has already been submitted.'); throw e; }
}

// Counted views: the highest verified count observed inside the tracking window. Earnings never go down on a lower count.
const COUNTED = `SELECT COALESCE(max(v.verified_views),0)::bigint AS n FROM content_view_snapshots v JOIN content_submissions cs ON cs.id=v.submission_id
  WHERE v.submission_id=$1 AND v.status='verified' AND v.observed_at <= cs.submitted_at + cs.tracking_window_days*interval '1 day'`;
const counted = async (db, id) => Number((await first(db, COUNTED, [id])).n);
function target(s, views) {
  if (s.payout_type === 'per_post') return { amount: views >= Number(s.min_views) ? Number(s.rate_cents) : 0, maxed: false };
  const amount = cpmEarned(views, s.rate_cents, s.min_views, s.min_payout_cents, s.max_payout_cents);
  return { amount, maxed: amount > 0 && BigInt(views) * BigInt(s.rate_cents) / 1000n > BigInt(s.max_payout_cents) };
}
async function lockSubmission(db, id) {
  const s0 = await first(db, 'SELECT campaign_id FROM content_submissions WHERE id=$1', [id]);
  if (!s0) fail(404);
  const c = await lockCampaign(db, s0.campaign_id);
  const s = await first(db, 'SELECT * FROM content_submissions WHERE id=$1 FOR UPDATE', [id]);
  return { c, s };
}
// Accrual: one transaction, campaign row then submission row. Grants up to the remaining budget and pauses the campaign when it runs out.
async function accrueIn(db, id) {
  const { c, s } = await lockSubmission(db, id);
  if (s.status !== 'approved' || s.flagged_at) return 0;
  // A suspended or removed account earns nothing more, whatever the source of the count.
  if ((await first(db, 'SELECT status FROM content_accounts WHERE id=$1', [s.account_id])).status !== 'active') return 0;
  const t = target(s, await counted(db, id));
  const accrued = await net(db, id);
  const delta = t.amount - accrued, left = remaining(c);
  if (delta <= 0) return 0;
  const grant = Math.min(delta, left);
  if (grant > 0) {
    await db.query('INSERT INTO content_earnings(submission_id,campaign_id,creator_id,amount,capped) VALUES($1,$2,$3,$4,$5)',
      [id, c.id, s.creator_id, grant, grant < delta ? 'budget' : t.maxed ? 'max_payout' : null]);
    await db.query('UPDATE content_campaigns SET spent_cents=spent_cents+$2,updated_at=now() WHERE id=$1', [c.id, grant]);
    c.spent_cents = Number(c.spent_cents) + grant;
  }
  if (remaining(c) <= 0 && c.status === 'live') {
    await db.query("UPDATE content_campaigns SET status='paused',pause_reason='budget_exhausted',updated_at=now() WHERE id=$1", [c.id]);
    c.status = 'paused';
    await audit(db, 'campaign paused budget_exhausted', String(c.id));
  }
  return grant;
}
const accrue = (pool, id) => transaction(pool, db => accrueIn(db, id));
// What a post has earned net: every line less reversals, less anything already owed or recovered back.
const net = async (db, id) => Number((await first(db, 'SELECT COALESCE(sum(amount-reversed_amount),0)::bigint n FROM content_earnings WHERE submission_id=$1', [id])).n);
// Brings a post's earnings down to keep: unpaid lines come off newest first and go back to the budget; any paid excess becomes a clawback owed.
async function trimIn(db, id, keep) {
  const { c, s } = await lockSubmission(db, id);
  if (await first(db, "SELECT 1 FROM content_earnings e JOIN payout_requests r ON r.id=e.payout_request_id WHERE e.submission_id=$1 AND r.status='requested' LIMIT 1", [id]))
    fail(409, 'Cancel the open payout request first.');
  let excess = await net(db, id) - keep, back = 0;
  if (excess <= 0) return;
  for (const e of await rows(db, "SELECT id,amount,reversed_amount FROM content_earnings WHERE submission_id=$1 AND status='pending' ORDER BY ts DESC,id DESC FOR UPDATE", [id])) {
    if (excess <= 0) break;
    const take = Math.min(excess, Number(e.amount) - Number(e.reversed_amount));
    await db.query("UPDATE content_earnings SET reversed_amount=reversed_amount+$2,status=CASE WHEN reversed_amount+$2=amount THEN 'reversed' ELSE status END WHERE id=$1", [e.id, take]);
    excess -= take; back += take;
  }
  if (back) await db.query('UPDATE content_campaigns SET spent_cents=spent_cents-$2,updated_at=now() WHERE id=$1', [c.id, back]);
  if (excess > 0) await db.query(`INSERT INTO content_earnings(submission_id,campaign_id,creator_id,amount,status) VALUES($1,$2,$3,$4,'clawback_owed')
    ON CONFLICT (submission_id) WHERE status='clawback_owed' AND settled_at IS NULL DO UPDATE SET amount=content_earnings.amount+EXCLUDED.amount`, [id, c.id, s.creator_id, -excess]);
}
// Reject after approval: unpaid lines go back to the budget, paid lines become one clawback owed back.
const reverseIn = (db, id) => trimIn(db, id, 0);

// Views from every source go through here: creator, owner, connector sweep and ingest.
async function recordSnapshotIn(db, { submissionId, sourceKind, connectorId = null, externalId = null, views, observedAt = new Date(), proofUrl = null, autoVerify = false }) {
  const { s } = await lockSubmission(db, submissionId);
  if (connectorId) {
    if (await first(db, 'SELECT 1 FROM content_view_snapshots WHERE connector_id=$1 AND external_id=$2', [connectorId, externalId])) return { result: 'duplicate' };
    const last = await first(db, 'SELECT max(observed_at) AS t FROM content_view_snapshots WHERE submission_id=$1 AND connector_id=$2', [submissionId, connectorId]);
    if (last.t && +observedAt <= +new Date(last.t)) return { result: 'stale' };
  }
  if (s.status === 'rejected') return { result: 'refused', reason: 'submission_rejected' };
  if (sourceKind === 'connector' && (await first(db, 'SELECT status FROM content_accounts WHERE id=$1', [s.account_id])).status !== 'active') return { result: 'refused', reason: 'account_not_active' };
  if (+observedAt > Date.now() + 60000) return { result: 'refused', reason: 'future_time' };
  if (+observedAt < +new Date(s.submitted_at) - 60000 || +observedAt > +new Date(s.submitted_at) + s.tracking_window_days * DAY) return { result: 'refused', reason: 'outside_window' };
  if (!Number.isSafeInteger(views) || views < 0) return { result: 'refused', reason: 'bad_views' };
  const verified = sourceKind === 'owner' || (sourceKind === 'connector' && autoVerify);
  const heuristic = await heuristicFor(db, s, views, proofUrl);
  let snap;
  try {
    snap = await first(db, `INSERT INTO content_view_snapshots(submission_id,source_kind,connector_id,external_id,reported_views,verified_views,proof_url,status,heuristic,observed_at,reviewed_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [submissionId, sourceKind, connectorId, externalId, views, verified ? views : null, proofUrl, verified ? 'verified' : 'pending', heuristic, observedAt, verified ? new Date() : null]);
  } catch (e) {
    if (uniqueViolation(e)) fail(409, sourceKind === 'creator' ? 'A view update for this post is already waiting for review.' : 'That snapshot is already stored.');
    throw e;
  }
  if (verified) {
    if (heuristic) await flagIn(db, submissionId, heuristic, 'Raised automatically');
    await accrueIn(db, submissionId);
  }
  return { result: 'accepted', id: snap.id, heuristic };
}
const recordSnapshot = (pool, o) => transaction(pool, db => recordSnapshotIn(db, o));
async function heuristicFor(db, s, views, proofUrl) {
  const now = await counted(db, s.id), multiple = jumpMultiple(await settings(db));
  if (views < now) return 'view_drop';
  if (multiple && now > 0 && views > now * multiple) return 'view_jump';
  if (proofUrl && proofUrl !== s.url && await first(db, 'SELECT 1 FROM content_view_snapshots WHERE proof_url=$1 LIMIT 1', [proofUrl])) return 'proof_reused';
  return null;
}
async function flagIn(db, id, cause, note) {
  await db.query('UPDATE content_submissions SET flagged_at=now(),flag_cause=$2,flag_note=$3 WHERE id=$1 AND flagged_at IS NULL', [id, cause, str(note, 500)]);
}
// Checks a creator view update can be taken. The upload route runs it before a screenshot is written to disk.
async function reportable(db, creatorId, id) {
  const s = await first(db, 'SELECT id,url,status,submitted_at,tracking_window_days FROM content_submissions WHERE id=$1 AND creator_id=$2', [id, creatorId]);
  if (!s) fail(404);
  const manual = await first(db, "SELECT enabled FROM connectors WHERE id='manual'");
  if (!manual?.enabled) fail(409, 'View updates are switched off right now.');
  if (await first(db, "SELECT 1 FROM content_view_snapshots WHERE submission_id=$1 AND status='pending' AND source_kind='creator'", [id])) fail(409, 'A view update for this post is already waiting for review.');
  if (s.status === 'rejected') fail(409, 'This post cannot take view updates.');
  if (Date.now() > +new Date(s.submitted_at) + s.tracking_window_days * DAY) fail(409, 'The tracking window for this post has closed.');
  return s;
}
// Creator: report the current count with a screenshot (an https link or an uploaded image).
async function reportViews(pool, creator, id, b, upload = null) {
  const views = /^\d{1,15}$/.test(String(b.views ?? '').trim()) ? Number(String(b.views).trim()) : -1;
  if (!Number.isSafeInteger(views) || views < 0) fail(400, 'Enter the view count as a whole number.');
  let proof = upload;
  if (!proof) {
    let u; try { u = new URL(str(b.proof_url, 500)); } catch { /* checked below */ }
    if (!u || u.protocol !== 'https:' || u.username || u.password) fail(400, 'Add a screenshot or an https link to one that shows the count.');
    proof = u.href;
  }
  return transaction(pool, async db => {
    await reportable(db, creator.id, id);
    const r = await recordSnapshotIn(db, { submissionId: id, sourceKind: 'creator', views, proofUrl: proof });
    if (r.result !== 'accepted') fail(409, r.reason === 'outside_window' ? 'The tracking window for this post has closed.' : 'This post cannot take view updates.');
    await audit(db, 'views reported', `post:${id}`);
    return r;
  });
}
async function ownerViews(pool, id, b) {
  const views = /^\d{1,15}$/.test(String(b.views ?? '').trim()) ? Number(String(b.views).trim()) : fail(400, 'Enter the count as a whole number.');
  return transaction(pool, async db => {
    const r = await recordSnapshotIn(db, { submissionId: id, sourceKind: 'owner', views });
    if (r.result !== 'accepted') fail(409, `Refused: ${String(r.reason || r.result).replaceAll('_', ' ')}.`);
    await audit(db, 'snapshot owner entered', `post:${id}`);
  });
}
async function snapshotAction(pool, snapId, action, b = {}) {
  await transaction(pool, async db => {
    const v0 = await first(db, 'SELECT submission_id FROM content_view_snapshots WHERE id=$1', [snapId]);
    if (!v0) fail(404);
    const { s } = await lockSubmission(db, v0.submission_id);
    const v = await first(db, 'SELECT * FROM content_view_snapshots WHERE id=$1 FOR UPDATE', [snapId]);
    if (action === 'void') {
      // A wrong verified count: it stops counting, and earnings above what the remaining counts support come off.
      if (v.status !== 'verified') fail(409, 'Only a verified count can be voided.');
      const note = str(b.note, 400);
      if (!note || note.length > 300) fail(400, 'Add a note of up to 300 characters.');
      await db.query("UPDATE content_view_snapshots SET status='rejected',verified_views=NULL,reject_note=$2,reviewed_at=now() WHERE id=$1", [snapId, note]);
      if (s.status === 'approved') await trimIn(db, s.id, target(s, await counted(db, s.id)).amount);
      await audit(db, 'snapshot void', `snapshot:${snapId} post:${s.id}`, `was ${v.verified_views} views`);
      return;
    }
    if (v.status !== 'pending') fail(409, 'This snapshot was already reviewed.');
    if (action === 'verify') {
      const n = /^\d{1,15}$/.test(String(b.verified_views ?? '').trim()) ? Number(String(b.verified_views).trim()) : fail(400, 'Enter the count the evidence shows.');
      const h = (await heuristicFor(db, s, n, null)) || v.heuristic;
      await db.query("UPDATE content_view_snapshots SET status='verified',verified_views=$2,heuristic=$3,reviewed_at=now() WHERE id=$1", [snapId, n, h]);
      if (h) await flagIn(db, s.id, h, 'Raised automatically');
      await accrueIn(db, s.id);
    } else if (action === 'reject') {
      const note = str(b.note, 400);
      if (!note || note.length > 300) fail(400, 'Add a note of up to 300 characters.');
      await db.query("UPDATE content_view_snapshots SET status='rejected',reject_note=$2,reviewed_at=now() WHERE id=$1", [snapId, note]);
    } else fail(404);
    await audit(db, `snapshot ${action}`, `snapshot:${snapId} post:${s.id}`);
  });
}

// Review decisions. Idempotent by state so an agent can retry safely.
async function approveIn(db, id) {
  const { s } = await lockSubmission(db, id);
  if (s.status === 'approved') return { changed: false };
  if (s.status === 'rejected') fail(409, 'This post was rejected.');
  const a = await first(db, 'SELECT status FROM content_accounts WHERE id=$1', [s.account_id]);
  if (a.status !== 'active') fail(409, 'Activate the account first.');
  if (s.flagged_at) fail(409, 'This post is flagged. Clear the flag first.');
  await db.query("UPDATE content_submissions SET status='approved',approved_at=now(),reviewed_at=now() WHERE id=$1", [id]);
  await audit(db, 'campaign post approve', `post:${id}`);
  await accrueIn(db, id);
  return { changed: true };
}
function reasonOf(code, details) {
  if (!Object.hasOwn(REJECT_REASONS, code)) fail(400, 'Choose a reason.');
  const note = str(details, 600);
  if (note.length > 500) fail(400, 'Keep the note under 500 characters.');
  if (code === 'other' && !note) fail(400, 'Add a note when the reason is other.');
  return note;
}
async function rejectIn(db, id, code, details, action = 'reject') {
  const note = reasonOf(code, details);
  const { s } = await lockSubmission(db, id);
  if (s.status === 'rejected') { if (s.reason_code === code) return { changed: false }; fail(409, 'This post is already rejected.'); }
  if (s.status === 'approved') await reverseIn(db, id);
  await db.query("UPDATE content_submissions SET status='rejected',reason_code=$2,reason=$3,reviewed_at=now() WHERE id=$1", [id, code, note]);
  if (action === 'reject') await audit(db, `campaign post reject ${code}`, `post:${id}`);
  return { changed: true };
}
// Ban: this post and every live post by the creator in scope are rejected. Posts are not approved by hand, so a ban reverses what they earned.
async function banIn(db, campaignId, creatorId, code, note, scope = '') {
  const all = scope === 'all';
  const ids = all ? (await rows(db, 'SELECT id FROM content_campaigns ORDER BY id')).map(r => r.id) : [campaignId];
  for (const cid of ids) await lockCampaign(db, cid);
  for (const p of await rows(db, `SELECT id FROM content_submissions WHERE creator_id=$1 AND status IN ('pending','approved') AND ${all ? 'true' : 'campaign_id=$2'} ORDER BY id`, all ? [creatorId] : [creatorId, campaignId]))
    await rejectIn(db, p.id, code, note, 'ban');
  for (const cid of all ? (await rows(db, 'SELECT campaign_id AS id FROM content_campaign_members WHERE creator_id=$1', [creatorId])).map(r => r.id) : [campaignId])
    await db.query(`INSERT INTO content_campaign_members(campaign_id,creator_id,status,ban_reason_code,decided_at) VALUES($1,$2,'banned',$3,now())
      ON CONFLICT (campaign_id,creator_id) DO UPDATE SET status='banned',ban_reason_code=$3,decided_at=now(),updated_at=now()`, [cid, creatorId, code]);
  if (all) await db.query('UPDATE creators SET content_banned_at=now() WHERE id=$1', [creatorId]);
}
async function postAction(pool, id, action, b = {}) {
  return transaction(pool, async db => {
    if (action === 'approve') return approveIn(db, id);
    if (action === 'reject') return rejectIn(db, id, b.code, b.details);
    const { s } = await lockSubmission(db, id);
    if (action === 'ban') {
      const note = reasonOf(b.code, b.details), scope = (await settings(db)).ban_scope;
      if (s.status !== 'rejected') await rejectIn(db, id, b.code, note, 'ban');
      await banIn(db, s.campaign_id, s.creator_id, b.code, note, scope);
      await audit(db, `campaign post ban ${b.code}`, `post:${id}`, scope === 'all' ? 'all campaigns' : 'this campaign');
    } else if (action === 'flag') {
      const note = str(b.note, 600);
      if (!note || note.length > 500) fail(400, 'Add a note of up to 500 characters.');
      if (s.flagged_at) fail(409, 'This post is already flagged.');
      await flagIn(db, id, 'manual', note);
      await audit(db, 'campaign post flag', `post:${id}`);
    } else if (action === 'unflag') {
      if (!s.flagged_at) fail(409, 'This post is not flagged.');
      await db.query('UPDATE content_submissions SET flagged_at=NULL,flag_cause=NULL,flag_note=NULL WHERE id=$1', [id]);
      await audit(db, 'campaign post unflag', `post:${id}`);
      await accrueIn(db, id);
    } else fail(404);
    return { changed: true };
  });
}

// Reads.
const LINE_STATE = (e, sub, now = Date.now()) => e.status === 'pending' ? (+new Date(e.ts) + HOLD <= now && !sub.flagged_at && sub.status === 'approved' ? 'available' : 'pending') : e.status;
async function creatorPosts(db, creatorId, campaignId = null, ids = null) {
  return rows(db, `SELECT s.id,s.campaign_id,s.platform,s.url,s.status,s.reason_code,s.reason,s.submitted_at,s.flagged_at,s.tracking_window_days,k.title,
    (${COUNTED.replace('$1', 's.id')}) AS views,
    (SELECT COALESCE(sum(amount-reversed_amount),0)::bigint FROM content_earnings e WHERE e.submission_id=s.id AND e.status<>'clawback_owed') AS earned,
    (SELECT min(e.ts) FROM content_earnings e WHERE e.submission_id=s.id AND e.status='pending') AS first_pending
    FROM content_submissions s JOIN content_campaigns k ON k.id=s.campaign_id WHERE s.creator_id=$1 AND ($2::bigint IS NULL OR s.campaign_id=$2) AND ($3::bigint[] IS NULL OR s.id=ANY($3)) ORDER BY s.submitted_at DESC,s.id DESC LIMIT 500`, [creatorId, campaignId, ids]);
}
// One post with its snapshot series and ledger lines. creatorId scopes it for creators; null is the owner.
async function postDetail(store, id, creatorId = null) {
  const s = await first(store.pool, `SELECT s.*,k.title,k.status AS campaign_status,k.brief,a.handle_enc,a.status AS account_status,c.display_name,c.code
    FROM content_submissions s JOIN content_campaigns k ON k.id=s.campaign_id JOIN content_accounts a ON a.id=s.account_id JOIN creators c ON c.id=s.creator_id
    WHERE s.id=$1 AND ($2::bigint IS NULL OR s.creator_id=$2)`, [id, creatorId]);
  if (!s) fail(404);
  const [snaps, lines, views] = await Promise.all([
    rows(store.pool, 'SELECT * FROM content_view_snapshots WHERE submission_id=$1 ORDER BY observed_at,id', [id]),
    rows(store.pool, `SELECT e.*,r.reference FROM content_earnings e LEFT JOIN payout_requests r ON r.id=e.payout_request_id AND r.status='paid' WHERE e.submission_id=$1 ORDER BY e.ts,e.id`, [id]),
    counted(store.pool, id)]);
  const windowEnds = new Date(+new Date(s.submitted_at) + s.tracking_window_days * DAY);
  const out = { ...store.decode(s), handle: creatorId ? undefined : store.privacy.decrypt(s.handle_enc, HANDLE_CTX), handle_enc: undefined, snaps, views, windowEnds,
    windowOpen: windowEnds > new Date() && s.status !== 'rejected',
    lines: lines.map(e => ({ ...e, state: LINE_STATE(e, s), available_on: new Date(+new Date(e.ts) + HOLD) })) };
  out.earned = out.lines.filter(e => e.status !== 'clawback_owed').reduce((n, e) => n + Number(e.amount) - Number(e.reversed_amount), 0);
  return out;
}
const SUB_COUNTS = `count(s.id) FILTER (WHERE s.status='pending')::int AS pending,count(s.id) FILTER (WHERE s.status='approved')::int AS approved,
  count(s.id) FILTER (WHERE s.status='rejected')::int AS rejected,count(s.id) FILTER (WHERE s.status='pending' AND s.review_due_at<now())::int AS overdue,
  COALESCE(sum(cv.n) FILTER (WHERE s.status='approved'),0)::bigint AS views`;
const CV = `LEFT JOIN LATERAL (${COUNTED.replace('$1', 's.id')}) cv ON true`;
async function performance(pool, id = null) {
  const list = await rows(pool, `SELECT k.*,${SUB_COUNTS} FROM content_campaigns k LEFT JOIN content_submissions s ON s.campaign_id=k.id ${CV}
    WHERE ($1::bigint IS NULL OR k.id=$1) GROUP BY k.id ORDER BY (k.status='draft') DESC,k.created_at DESC,k.id DESC`, [id]);
  return list.map(k => ({ ...k, status: effectiveStatus(k), views: Number(k.views), spent: Number(k.spent_cents), remaining: remaining(k), ecpm: Number(k.views) ? Math.floor(Number(k.spent_cents) * 1000 / Number(k.views)) : null }));
}
async function platformBreakdown(pool, id) {
  return (await rows(pool, `SELECT s.platform,${SUB_COUNTS},COALESCE((SELECT sum(e.amount-e.reversed_amount) FROM content_earnings e JOIN content_submissions x ON x.id=e.submission_id
    WHERE x.campaign_id=$1 AND x.platform=s.platform AND e.status<>'clawback_owed'),0)::bigint AS spent
    FROM content_submissions s ${CV} WHERE s.campaign_id=$1 GROUP BY s.platform ORDER BY s.platform`, [id]))
    .map(r => ({ ...r, views: Number(r.views), spent: Number(r.spent), ecpm: Number(r.views) ? Math.floor(Number(r.spent) * 1000 / Number(r.views)) : null }));
}
async function members(store, id) {
  return (await rows(store.pool, `SELECT m.*,c.display_name,c.code FROM content_campaign_members m JOIN creators c ON c.id=m.creator_id WHERE m.campaign_id=$1
    ORDER BY (m.status='applied') DESC,m.created_at,m.id`, [id]))
    .map(m => ({ ...store.decode(m), pitch: m.pitch_enc ? store.privacy.decrypt(m.pitch_enc, `content_members.pitch:${id}:${m.creator_id}`) : '', pitch_enc: undefined }));
}
// Review queue: pending posts and posts with snapshots waiting. Overdue first, then oldest first.
async function reviewQueue(store, filters = {}) {
  const list = await rows(store.pool, `SELECT s.id,s.campaign_id,s.creator_id,s.platform,s.url,s.status,s.submitted_at,s.posted_at,s.review_due_at,s.flagged_at,s.flag_cause,k.title,c.display_name,c.code,
    a.status AS account_status,(s.status='pending' AND s.review_due_at<now()) AS overdue,
    (SELECT count(*)::int FROM content_view_snapshots v WHERE v.submission_id=s.id AND v.status='pending') AS pending_snaps,(${COUNTED.replace('$1', 's.id')}) AS views
    FROM content_submissions s JOIN content_campaigns k ON k.id=s.campaign_id JOIN creators c ON c.id=s.creator_id JOIN content_accounts a ON a.id=s.account_id
    WHERE (s.status='pending' OR EXISTS(SELECT 1 FROM content_view_snapshots v WHERE v.submission_id=s.id AND v.status='pending'))
      AND ($1::bigint IS NULL OR s.campaign_id=$1) AND ($2::boolean IS NULL OR (s.flagged_at IS NOT NULL)=$2) AND (NOT $3::boolean OR (s.status='pending' AND s.review_due_at<now()))
    ORDER BY (s.status='pending' AND s.review_due_at<now()) DESC,s.submitted_at,s.id LIMIT 300`, [filters.campaign || null, filters.flagged ?? null, !!filters.overdue]);
  return list.map(r => ({ ...store.decode(r), views: Number(r.views) }));
}
async function attention(pool) {
  const r = await first(pool, `SELECT (SELECT count(*)::int FROM content_submissions WHERE status='pending') AS pending,
    (SELECT count(*)::int FROM content_submissions WHERE status='pending' AND review_due_at<now()) AS overdue,
    (SELECT count(*)::int FROM content_view_snapshots WHERE status='pending') AS snapshots,
    (SELECT count(*)::int FROM content_accounts WHERE status='pending' AND removed_at IS NULL) AS accounts,
    (SELECT count(*)::int FROM connectors WHERE status='error') AS connectors`);
  const n = (v, one, many) => `${v} ${v === 1 ? one : many}`;
  return [r.overdue && ['/admin/campaign-review?overdue=1', `${n(r.overdue, 'campaign post is', 'campaign posts are')} past the review deadline`, 'Review overdue posts first'],
    r.pending && ['/admin/campaign-review', `${n(r.pending, 'campaign post', 'campaign posts')} waiting for review`, 'Approve or reject'],
    r.snapshots && ['/admin/campaign-review', `${n(r.snapshots, 'view update', 'view updates')} waiting`, 'Verify the count the evidence shows'],
    r.accounts && ['/admin/accounts?status=pending', `${n(r.accounts, 'social account', 'social accounts')} to activate`, 'Check the handle belongs to the creator'],
    r.connectors && ['/admin/connectors', `${n(r.connectors, 'connector', 'connectors')} in error`, 'Open Connectors to see the message']].filter(Boolean);
}

module.exports = { PLATFORMS, PNAME, terms, settings, saveSettings, approveTerms, acceptTerms, termsVersion, parsePost, postKey, effectiveStatus, started, remaining,
  campaignForm, missing, saveCampaign, campaignAction, join, leave, memberAction, declareAccount, accounts, removeAccount, HANDLE_CTX, insertSubmission, member, uniqueViolation, cta, board,
  campaignForCreator, submit, counted, target, accrue, accrueIn, reverseIn, reportable, recordSnapshot, recordSnapshotIn, reportViews, ownerViews, snapshotAction, approveIn, rejectIn,
  postAction, creatorPosts, postDetail, performance, platformBreakdown, members, reviewQueue, attention, audit, LINE_STATE, lockCampaign };
