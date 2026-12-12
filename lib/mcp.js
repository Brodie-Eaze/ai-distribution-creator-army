// Owner MCP server: stateless Streamable HTTP, one JSON-RPC message per POST. Creators appear by display name and code only.
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const content = require('./content');
const accounts = require('./accounts');
const { REJECT_REASONS } = require('./hub');

const money = cents => ({ cents: Number(cents), formatted: '$' + new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(cents) / 100) + ' AUD' });
const id = { type: 'integer', minimum: 1 };
const intent = { type: 'string', minLength: 1, maxLength: 500, description: 'Why you are calling this tool. Written to the audit log.' };
const schema = (props = {}, required = []) => ({ type: 'object', properties: { intent, ...props }, required: ['intent', ...required], additionalProperties: false });
const STATUS = { type: 'string', enum: ['pending', 'approved', 'rejected'] };
const PLATFORM = { type: 'string', enum: content.PLATFORMS };
const accountOut = a => ({ id: Number(a.id), platform: a.platform, handle: a.handle, profile_url: a.profile_url, creator: { display_name: a.display_name, code: a.code }, status: a.status,
  activated_at: a.activated_at, last_sync_at: a.last_sync_at, last_sync_status: a.last_sync_status, last_sync_source: a.last_sync_source, follower_count: a.follower_count == null ? null : Number(a.follower_count) });

function campaignOut(k) {
  return { id: Number(k.id), title: k.title, status: k.status, payout_type: k.payout_type, access: k.access, platforms: k.platforms,
    rate: k.rate_cents == null ? null : money(k.rate_cents), min_payout: k.min_payout_cents == null ? null : money(k.min_payout_cents), max_payout: k.max_payout_cents == null ? null : money(k.max_payout_cents),
    min_views: k.min_views == null ? null : Number(k.min_views), max_posts_per_creator: k.max_posts_per_creator, tracking_window_days: k.tracking_window_days,
    review_deadline_days: k.review_deadline_days, submit_window_hours: k.submit_window_hours, starts_at: k.starts_at, ends_at: k.ends_at,
    budget: k.budget_cents == null ? null : money(k.budget_cents), spent: money(k.spent_cents), remaining: money(content.remaining(k)) };
}
const stats = k => ({ campaign_id: Number(k.id), spend: money(k.spent), remaining: money(k.remaining), counted_views: k.views,
  submissions: { pending: k.pending, approved: k.approved, rejected: k.rejected, overdue: k.overdue }, effective_rate_per_1000: k.ecpm == null ? null : money(k.ecpm) });
function submissionOut(d) {
  return { id: Number(d.id), campaign_id: Number(d.campaign_id), campaign: d.title, creator: { display_name: d.display_name, code: d.code }, platform: d.platform, url: d.url,
    status: d.status, reason_code: d.reason_code, flagged: !!d.flagged_at, flag_cause: d.flag_cause, posted_at: d.posted_at, submitted_at: d.submitted_at, review_due_at: d.review_due_at,
    account_active: d.account_status === 'active', counted_views: d.views, earned: money(d.earned), tracking_window_ends_at: d.windowEnds,
    terms: { payout_type: d.payout_type, rate: money(d.rate_cents), min_payout: d.min_payout_cents == null ? null : money(d.min_payout_cents), max_payout: d.max_payout_cents == null ? null : money(d.max_payout_cents), min_views: Number(d.min_views), tracking_window_days: d.tracking_window_days } };
}
const queueOut = r => ({ id: Number(r.id), campaign_id: Number(r.campaign_id), campaign: r.title, creator: { display_name: r.display_name, code: r.code }, platform: r.platform, url: r.url,
  status: r.status, overdue: r.overdue, flagged: !!r.flagged_at, flag_cause: r.flag_cause, account_active: r.account_status === 'active', submitted_at: r.submitted_at, review_due_at: r.review_due_at,
  pending_view_updates: r.pending_snaps, counted_views: r.views });

const SOURCE = s => s.source_kind === 'creator' ? 'creator reported' : s.source_kind === 'owner' ? 'owner entered' : s.connector_id;
function moderation(d) {
  const events = [{ at: d.submitted_at, event: 'submitted' },
    ...d.snaps.map(s => ({ at: s.observed_at, event: `views ${s.status}`, source: SOURCE(s), reported: Number(s.reported_views), verified: s.verified_views == null ? null : Number(s.verified_views), heuristic: s.heuristic, note: s.reject_note })),
    ...(d.approved_at ? [{ at: d.approved_at, event: 'approved' }] : []),
    ...(d.status === 'rejected' ? [{ at: d.reviewed_at, event: 'rejected', reason_code: d.reason_code, note: d.reason || null }] : []),
    ...(d.flagged_at ? [{ at: d.flagged_at, event: 'flagged', cause: d.flag_cause, note: d.flag_note }] : []),
    ...d.lines.map(l => ({ at: l.ts, event: l.status === 'clawback_owed' ? 'clawback owed' : `earning ${l.state}`, amount: money(l.amount), capped: l.capped, available_on: l.status === 'pending' ? l.available_on : null }))];
  return { submission_id: Number(d.id), status: d.status, events: events.sort((a, b) => +new Date(a.at) - +new Date(b.at)) };
}
const detail = async (store, sid) => { const d = await content.postDetail(store, sid); delete d.handle; delete d.account_id; delete d.creator_id; delete d.brief; return d; };

const TOOLS = {
  list_campaigns: { scope: 'campaigns:read', description: 'List campaigns with budget, spend and status.', inputSchema: schema({ status: { type: 'string', enum: ['draft', 'live', 'paused', 'ended'] } }),
    run: async (s, a) => (await content.performance(s.pool)).filter(k => !a.status || k.status === a.status).map(campaignOut) },
  get_campaign: { scope: 'campaigns:read', description: 'One campaign: terms, budget, spent and remaining.', inputSchema: schema({ campaign_id: id }, ['campaign_id']), target: a => `campaign:${a.campaign_id}`,
    run: async (s, a) => { const [k] = await content.performance(s.pool, a.campaign_id); if (!k) fail(404, 'No such campaign.'); return { ...campaignOut(k), brief: k.brief }; } },
  get_campaign_stats: { scope: 'campaigns:read', description: 'Spend, counted views, submissions by status and the effective rate per 1,000 views, with a per-platform breakdown.', inputSchema: schema({ campaign_id: id }, ['campaign_id']), target: a => `campaign:${a.campaign_id}`,
    run: async (s, a) => { const [k] = await content.performance(s.pool, a.campaign_id); if (!k) fail(404, 'No such campaign.'); return { ...stats(k), platforms: (await content.platformBreakdown(s.pool, a.campaign_id)).map(p => ({ platform: p.platform, ...stats({ ...p, id: k.id, remaining: 0 }), remaining: undefined })) }; } },
  list_submissions: { scope: 'submissions:read', description: 'Posts submitted to campaigns, newest first.', inputSchema: schema({ campaign_id: id, status: STATUS, flagged: { type: 'boolean' }, overdue: { type: 'boolean' } }),
    run: async (s, a) => (await rows(s.pool, `SELECT s.id,s.campaign_id,s.platform,s.url,s.status,s.flagged_at,s.flag_cause,s.submitted_at,s.review_due_at,k.title,c.display_name,c.code,a.status AS account_status,
      (s.status='pending' AND s.review_due_at<now()) AS overdue,0 AS pending_snaps,0 AS views
      FROM content_submissions s JOIN content_campaigns k ON k.id=s.campaign_id JOIN creators c ON c.id=s.creator_id JOIN content_accounts a ON a.id=s.account_id
      WHERE ($1::bigint IS NULL OR s.campaign_id=$1) AND ($2::text IS NULL OR s.status=$2) AND ($3::boolean IS NULL OR (s.flagged_at IS NOT NULL)=$3) AND (NOT $4::boolean OR (s.status='pending' AND s.review_due_at<now()))
      ORDER BY s.submitted_at DESC,s.id DESC LIMIT 200`, [a.campaign_id || null, a.status || null, a.flagged ?? null, !!a.overdue])).map(r => { const q = queueOut(s.store.decode(r)); delete q.pending_view_updates; delete q.counted_views; return q; }) },
  get_submission: { scope: 'submissions:read', description: 'One post with the terms copied at submit, counted views and earnings.', inputSchema: schema({ submission_id: id }, ['submission_id']), target: a => `post:${a.submission_id}`,
    run: async (s, a) => submissionOut(await detail(s.store, a.submission_id)) },
  get_submission_moderation: { scope: 'submissions:read', description: 'The timeline of one post: submitted, each view snapshot with its source, decisions and earning lines.', inputSchema: schema({ submission_id: id }, ['submission_id']), target: a => `post:${a.submission_id}`,
    run: async (s, a) => moderation(await detail(s.store, a.submission_id)) },
  list_review_queue: { scope: 'submissions:read', description: 'What needs review, overdue first, then oldest first. The same order as the console.', inputSchema: schema({ campaign_id: id }),
    run: async (s, a) => (await content.reviewQueue(s.store, { campaign: a.campaign_id })).map(queueOut) },
  approve_submission: { scope: 'submissions:review', description: 'Approve a post. Refused while the account is not active or the post is flagged. Approving an approved post changes nothing.', inputSchema: schema({ submission_id: id }, ['submission_id']), target: a => `post:${a.submission_id}`,
    run: async (s, a) => { const r = await transaction(s.pool, db => content.approveIn(db, a.submission_id)); return { changed: r.changed, submission: submissionOut(await detail(s.store, a.submission_id)) }; } },
  reject_submission: { scope: 'submissions:review', description: 'Reject a post with a reason code. A note is required when the code is other. Rejecting again with the same code changes nothing.',
    inputSchema: schema({ submission_id: id, reason_code: { type: 'string', enum: Object.keys(REJECT_REASONS) }, note: { type: 'string', maxLength: 500 } }, ['submission_id', 'reason_code']), target: a => `post:${a.submission_id}`,
    run: async (s, a) => { const r = await content.postAction(s.pool, a.submission_id, 'reject', { code: a.reason_code, details: a.note || '' }); return { changed: r.changed, submission: submissionOut(await detail(s.store, a.submission_id)) }; } },
  list_active_accounts: { scope: 'accounts:read', description: 'Active accounts a view sync may read: account id, platform, handle and public profile link. No creator names.', inputSchema: schema({ platform: PLATFORM }),
    run: async (s, a) => accounts.active(s.store, a.platform ? [a.platform] : undefined) },
  list_accounts: { scope: 'accounts:read', description: 'Every creator social account with status and last sync, pending first.', inputSchema: schema({ status: { type: 'string', enum: accounts.STATUSES }, platform: PLATFORM }),
    run: async (s, a) => (await accounts.list(s.store, a)).map(accountOut) },
  get_account: { scope: 'accounts:read', description: 'One account with the posts connectors found on it and its recent sync log.', inputSchema: schema({ account_id: id }, ['account_id']), target: a => `account:${a.account_id}`,
    run: async (s, a) => { const d = await accounts.detail(s.store, a.account_id); return { ...accountOut(d),
      posts: d.posts.map(p => ({ id: Number(p.id), url: p.url, posted_at: p.posted_at, latest_views: p.latest, submission_id: p.submission_id == null ? null : Number(p.submission_id), campaign: p.campaign_title || null, ignored: !!p.ignored_at })),
      syncs: d.syncs.map(x => ({ at: x.ts, source: x.source, result: x.result, detail: x.detail })) }; } },
  activate_account: { scope: 'accounts:write', description: 'Activate an account so connectors read it. Set confirmed to true only after checking the profile belongs to the creator. Activating an active account changes nothing.',
    inputSchema: schema({ account_id: id, confirmed: { type: 'boolean' } }, ['account_id', 'confirmed']), target: a => `account:${a.account_id}`,
    run: async (s, a) => { const changed = await accounts.setStatus(s.pool, [a.account_id], 'active', { confirmed: a.confirmed === true, by: 'mcp' }); return { changed: changed > 0 }; } }
};

const reply = (rid, result) => ({ jsonrpc: '2.0', id: rid, result });
const error = (rid, code, message) => ({ jsonrpc: '2.0', id: rid ?? null, error: { code, message } });
// Light argument checks against each tool's schema: integers, enums, booleans, string lengths and no unknown keys.
function checkArgs(def, a) {
  const { properties, required } = def.inputSchema;
  if (!a || typeof a !== 'object' || Array.isArray(a)) return 'arguments must be an object';
  for (const k of Object.keys(a)) if (!properties[k]) return `unknown argument ${k}`;
  for (const k of required) if (a[k] === undefined || a[k] === '') return `${k} is required`;
  for (const [k, v] of Object.entries(a)) {
    const p = properties[k];
    if (p.type === 'integer' && (!Number.isSafeInteger(v) || v < 1)) return `${k} must be a whole number`;
    if (p.type === 'boolean' && typeof v !== 'boolean') return `${k} must be true or false`;
    if (p.type === 'string' && (typeof v !== 'string' || v.length < (p.minLength || 0) || v.length > p.maxLength || (p.enum && !p.enum.includes(v)))) return `${k} is not valid`;
  }
  if (a.intent.trim().length < 1) return 'intent is required';
  return '';
}

// Returns a JSON-RPC response object, or null for a notification (answered with 202).
async function handle(system, tok, msg) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return error(msg?.id, -32600, 'Invalid request');
  const rid = msg.id;
  if (rid === undefined) return null;
  if (msg.method === 'initialize') return reply(rid, { protocolVersion: typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'creator-army-content-rewards', version: '1.0.0' } });
  if (msg.method === 'ping') return reply(rid, {});
  if (msg.method === 'tools/list') return reply(rid, { tools: Object.entries(TOOLS).map(([name, t]) => ({ name, description: `${t.description} Needs scope ${t.scope}.`, inputSchema: t.inputSchema })) });
  if (msg.method !== 'tools/call') return error(rid, -32601, 'Method not found');
  const name = msg.params?.name, def = Object.hasOwn(TOOLS, name) ? TOOLS[name] : null, a = msg.params?.arguments ?? {};
  if (!def) return error(rid, -32602, 'Unknown tool');
  const bad = checkArgs(def, a);
  if (bad) return error(rid, -32602, bad);
  const target = `token:${tok.id}${def.target ? ' ' + def.target(a) : ''}`;
  if (!tok.scopes.includes(def.scope)) {
    await content.audit(system.pool, `mcp ${name} insufficient_scope`, target, a.intent);
    return error(rid, -32003, 'insufficient_scope');
  }
  let out;
  try { out = { ok: true, data: await def.run(system, a) }; }
  catch (e) { if (!e.status) throw e; out = { ok: false, message: e.publicMessage || (e.status === 404 ? 'Not found.' : 'That could not be completed.') }; }
  await content.audit(system.pool, `mcp ${name}`, target, a.intent);
  if (!out.ok) return reply(rid, { isError: true, content: [{ type: 'text', text: out.message }] });
  const data = Array.isArray(out.data) ? { items: out.data } : out.data;
  return reply(rid, { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
}

module.exports = { handle, TOOLS, money };
