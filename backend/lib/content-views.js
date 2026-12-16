// Content rewards pages: creator board, campaign, accounts and posts; console builder, review, accounts, connectors and settings.
// Numbers go in tables, sentences or one hero figure with a chart. No stat tiles, no icons, no inline styles.
const { page, escape, hidden, dlg, emptyState, areaChart, chartCard, sheet: hubSheet } = require('./portal-views');
const { markdown, meter } = require('../../apps/creator-portal/backend/hub-views');
const { framed, h1, h2, none, pill, hubPill, act, sheet, fld, chk, submit, post: form, tbl, tabRow, date, sentence } = require('../../apps/admin-portal/backend/admin-views');
const content = require('./content');
const { REJECT_REASONS } = require('./hub');
const { HOLD } = require('./rules');

const PN = content.PNAME;
const dollars = c => '$' + new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(c) / 100);
const num = v => new Intl.NumberFormat('en-AU').format(Number(v) || 0);
const TZ = { timeZone: 'Australia/Brisbane' };
const short = d => d ? escape(new Date(d).toLocaleDateString('en-AU', { ...TZ, day: 'numeric', month: 'short' })) : '';
const longDay = d => d ? escape(new Date(d).toLocaleDateString('en-AU', { ...TZ, day: 'numeric', month: 'short', year: 'numeric' })) : '';
// datetime-local value in Brisbane time (UTC+10, no daylight saving), matching how content.when reads it.
const local = d => d ? new Date(+new Date(d) + 10 * 3600000).toISOString().slice(0, 16) : '';
const cents = v => v == null ? '' : (Number(v) / 100).toFixed(2).replace(/\.00$/, '');
const heading = (title, meta = '', actions = '') => `<header class="ph"><div><h1>${title}</h1>${meta ? `<p class="meta">${meta}</p>` : ''}</div>${actions ? `<div class="phact">${actions}</div>` : ''}</header>`;
const plats = list => (list || []).map(p => PN[p] || p).join(', ');
const STATUS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };
const rateLine = k => k.rate_cents == null ? 'Reward not set' : k.payout_type === 'cpm' ? `${dollars(k.rate_cents)} per 1,000 views` : `${dollars(k.rate_cents)} per post`;

// First requirements from the brief: numbered or bulleted lines, up to three, then "+N more".
function requirements(brief) {
  const all = String(brief || '').split('\n').map(l => l.trim()).filter(l => /^(\d+\.|-) /.test(l)).map(l => l.replace(/^(\d+\.|-) /, '').replace(/\*\*/g, ''));
  return { list: all.slice(0, 3), more: Math.max(0, all.length - 3) };
}
function cardState(k, now = Date.now()) {
  const st = content.effectiveStatus(k, now);
  if (st === 'live' && !content.started(k, now)) return ['Opens ' + short(k.starts_at), true];
  if (st !== 'live') return ['Closed', true];
  if (['joined', 'approved'].includes(k.member_status)) return ['Joined', true];
  if (k.member_status === 'applied') return ['Pending', true];
  if (['banned', 'declined'].includes(k.member_status)) return ['Closed', true];
  return [k.access === 'open' ? 'Join' : 'Apply', false];
}
const card = (k, base) => {
  const [label, ghost] = cardState(k), r = requirements(k.brief);
  const used = k.budget_cents ? 1 - content.remaining(k) / Number(k.budget_cents) : 0;
  const pillCls = label === 'Joined' ? 'ok' : ghost ? 'outline' : 'live';
  return `<a class="task ccard" href="${base}/hub/campaigns/${k.id}"><div class="thead"><h3>${escape(k.title)}</h3><span class="pill ${pillCls}">${label}</span></div>${r.list.length ? `<ol class="tsteps">${r.list.map((x, i) => `<li><span class="sn">${i + 1}</span><span>${escape(x)}</span></li>`).join('')}</ol>` : ''}${r.more ? `<p class="tmore">+${r.more} more</p>` : ''}<div class="tfoot"><span><span class="meta">You earn</span><b>${dollars(k.rate_cents)} / ${k.payout_type === 'cpm' ? '1K views' : 'post'}</b></span><span class="tright"><span class="meta">Platforms</span><b>${escape(plats(k.platforms))}</b></span></div>${k.payout_type === 'cpm' && k.max_payout_cents != null ? `<p class="csub">Up to ${dollars(k.max_payout_cents)} per post</p>` : ''}<div class="cleft">${meter(used)}<span>${dollars(content.remaining(k))} of ${dollars(k.budget_cents)} left · ends ${short(k.ends_at)}</span></div></a>`;
};

// Creator: the board.
function board(list, sort, nonce, opts) {
  const base = opts.base || '', s = sort === 'rate' ? 'rate' : 'new';
  const sorter = `<nav class="rpills" aria-label="Sort"><a href="${base}/hub/campaigns"${s === 'new' ? ' aria-current="true"' : ''}>Newest</a><a href="${base}/hub/campaigns?sort=rate"${s === 'rate' ? ' aria-current="true"' : ''}>Highest reward</a></nav>`;
  return page('Campaigns', `${heading('Campaigns', '', `${list.length > 2 ? sorter : ''}<a class="kb kb-g" href="${base}/hub/campaign-posts">My posts</a>`)}
${list.length ? `<div class="tasks cboard">${list.map(k => card(k, base)).join('')}</div>` : '<p class="v-more">No campaigns right now.</p>'}`, 'campaigns', nonce, opts);
}

// Creator: one campaign. Brief on the left, plain terms and the one primary action on the right.
const CTA = {
  opens: k => `<button class="btn primary" type="button" disabled>Opens ${longDay(k.starts_at)}</button>`,
  closed: () => '<button class="btn primary" type="button" disabled>Closed</button>',
  termsPending: () => '<button class="btn primary" type="button" disabled>Opens once the campaign terms are final</button>',
  pendingReview: () => '<button class="btn primary" type="button" disabled>Application pending</button>',
  notEligible: () => '<button class="btn primary" type="button" disabled>Not open to you</button>',
  postCap: () => '<button class="btn primary" type="button" disabled>Post limit reached</button>'
};
const campaignTerms = k => [['You earn', rateLine(k)], ...(k.payout_type === 'cpm' ? [['Minimum per post', dollars(k.min_payout_cents)], ['Maximum per post', dollars(k.max_payout_cents)]] : []),
    ['Minimum views', Number(k.min_views) ? num(k.min_views) : 'No minimum'], ['Tracking window', `${k.tracking_window_days} days after you submit`], ['Submit window', `Within ${k.submit_window_hours} hours of posting`],
    ['Review time', `Up to ${k.review_deadline_days} days`], ['Post limit', k.max_posts_per_creator ? `${k.max_posts_per_creator} per creator` : 'No limit'], ['Platforms', plats(k.platforms)],
    ['Dates', `${longDay(k.starts_at)} to ${longDay(k.ends_at)}`], ['Budget left', `${dollars(content.remaining(k))} of ${dollars(k.budget_cents)}`]];
function campaign(d, csrf, nonce, opts) {
  const base = opts.base || '', k = d.c, st = d.state, m = d.m;
  const posts = d.posts;
  const terms = campaignTerms(k);
  const termsDlg = hubSheet('Read and accept the terms', 'Campaign terms', `<div class="prose">${markdown(d.terms.text)}</div><form class="stack" action="${base}/hub/content-terms" method="post">${hidden('csrf', csrf)}${hidden('version', d.version)}${hidden('back', `/hub/campaigns/${k.id}`)}<label class="check"><input type="checkbox" name="confirm" required> I have read and accept these terms</label><button class="btn primary wide" type="submit">Accept terms</button></form>`, 'primary');
  const accounts = d.accounts.filter(a => a.status !== 'suspended' && k.platforms.includes(a.platform));
  const submitDlg = dlg('Submit a post', 'Submit a post', `<form class="stack" action="${base}/hub/campaigns/${k.id}/submit" method="post">${hidden('csrf', csrf)}
<div class="field"><label for="acct">Account</label><select id="acct" name="account_id" required>${accounts.map(a => `<option value="${a.id}">${escape(PN[a.platform])} @${escape(a.handle)}${a.status === 'active' ? '' : ' (Waiting for review)'}</option>`).join('')}</select></div>
<div class="field"><label for="url">Link to the post</label><input id="url" name="url" type="url" required maxlength="500" placeholder="https://"></div>
<div class="field"><label for="posted">When you posted it (Brisbane time)</label><input id="posted" name="posted_at" type="datetime-local" lang="en-AU" required max="${local(new Date())}" value="${local(new Date())}"></div>
<label class="check"><input type="checkbox" name="confirm" required> I've read the requirements and my post follows them</label>
<button class="btn primary wide" type="submit">Submit post</button></form>`, 'primary');
  const action = st === 'acceptTerms' ? termsDlg
    : st === 'join' ? `<form action="${base}/hub/campaigns/${k.id}/join" method="post">${hidden('csrf', csrf)}<button class="btn primary" type="submit">Join campaign</button></form>`
    : st === 'apply' ? dlg('Apply', 'Apply to this campaign', `<form class="stack" action="${base}/hub/campaigns/${k.id}/apply" method="post">${hidden('csrf', csrf)}<div class="field"><label for="pitch">Why you are a good fit</label><textarea id="pitch" name="pitch" rows="5" maxlength="1000" required></textarea></div><button class="btn primary wide" type="submit">Send application</button></form>`, 'primary')
    : st === 'addAccount' ? `<a class="btn primary" href="${base}/hub/settings#accounts">Add your ${escape(plats(k.platforms))} account</a>`
    : st === 'submit' ? submitDlg : CTA[st](k);
  const leave = m && ['joined', 'applied', 'approved'].includes(m.status) && !posts.length
    ? `<form action="${base}/hub/campaigns/${k.id}/leave" method="post">${hidden('csrf', csrf)}<button class="btn ghost" type="submit">Leave campaign</button></form>` : '';
  const declined = m?.status === 'declined' && m.decline_reason ? `<p class="hint">Application declined: ${escape(m.decline_reason)}</p>` : '';
  const table = posts.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Post</th><th scope="col">Submitted</th><th scope="col">Status</th><th scope="col" class="num">Counted views</th><th scope="col" class="num">Earned</th></tr></thead><tbody>${posts.map(p => `<tr><td><a href="${base}/hub/campaign-posts/${p.id}">${escape(PN[p.platform])} post</a></td><td>${short(p.submitted_at)}</td><td>${pill(STATUS[p.status])}${p.flagged_at ? ' ' + pill('On hold') : ''}</td><td class="num">${num(p.views)}</td><td class="num">${dollars(p.earned)}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="muted">Nothing submitted here yet.</p>';
  const used = k.budget_cents ? 1 - content.remaining(k) / Number(k.budget_cents) : 0;
  const kst = content.effectiveStatus(k);
  return page(k.title, `${heading(escape(k.title), `${hubPill(kst, kst === 'live' ? 'live' : '')}${k.ends_at ? `<span>Ends ${longDay(k.ends_at)}</span>` : ''}`, action)}
<div class="cgrid"><div class="cmain"><section class="sect prose brief">${markdown(k.brief)}</section><section class="sect"><h2>Your posts</h2>${table}</section></div>
<aside class="cside"><section class="termspanel"><h2>Payout terms</h2><dl class="kv">${terms.map(([t, v]) => `<div><dt>${t}</dt><dd>${escape(v)}</dd></div>`).join('')}</dl>${meter(used)}${declined}${leave}</section></aside></div>`, 'campaigns', nonce, { ...opts, noTabs: true });
}

// Creator: my posts, tabbed by status.
function posts(list, tab, nonce, opts) {
  const counts = s => list.filter(p => p.status === s).length, ORDER = ['pending', 'approved', 'rejected'];
  const base = opts.base || '', t = ORDER.includes(tab) ? tab : ORDER.find(s => counts(s)) || 'pending';
  const mine = list.filter(p => p.status === t);
  const tabs = `<nav class="seg sm" aria-label="Post status">${ORDER.map(s => `<a href="${base}/hub/campaign-posts?tab=${s}"${s === t ? ' aria-current="true"' : ''}>${STATUS[s]}<span class="count">${counts(s)}</span></a>`).join('')}</nav>`;
  const next = p => p.status === 'approved' && p.first_pending && !p.flagged_at ? longDay(+new Date(p.first_pending) + HOLD) : p.flagged_at && p.status === 'approved' ? 'On hold' : '';
  const body = !list.length ? emptyState('No posts yet', 'Join a campaign and submit your first post.', `<a class="btn primary" href="${base}/hub/campaigns">See campaigns</a>`)
    : mine.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Campaign</th><th scope="col">Post</th><th scope="col">Platform</th><th scope="col" class="num">Counted views</th><th scope="col" class="num">Earned</th><th scope="col">Available on</th></tr></thead><tbody>${mine.map(p => `<tr><td><a href="${base}/hub/campaign-posts/${p.id}">${escape(p.title)}</a></td><td><a href="${escape(p.url)}" target="_blank" rel="noopener noreferrer">Open post</a></td><td>${escape(PN[p.platform])}</td><td class="num">${num(p.views)}</td><td class="num">${dollars(p.earned)}</td><td>${next(p)}</td></tr>`).join('')}</tbody></table></div>`
    : emptyState(`No ${t} posts`, 'Posts move here as the team reviews them.');
  return page('My posts', `${heading('My posts')}${list.length ? tabs : ''}${body}`, 'campaign-posts', nonce, opts);
}

// One post's timeline, shared by the creator page and the console.
const SOURCE = (s, owner) => s.source_kind === 'creator' ? (owner ? 'Creator reported' : 'You reported') : s.source_kind === 'owner' ? 'Verified by the team' : ({ apify: 'Apify', youtube: 'YouTube', 'claude-mcp': 'Claude MCP skill' })[s.connector_id] || escape(s.connector_id);
const HEUR = { view_drop: 'Lower than the counted views', view_jump: 'A large jump in views', proof_reused: 'This screenshot was used before' };
const LINE = (l, owner) => l.status === 'clawback_owed' ? `${dollars(-l.amount)} owed back after a later rejection${l.settled_at ? ', settled' : ''}`
  : l.status === 'reversed' ? `${dollars(l.amount)} reversed`
  : l.status === 'paid' ? `${dollars(l.amount)} paid${l.paid_at ? ' ' + longDay(l.paid_at) : ''}${owner && l.reference ? ', ref ' + escape(l.reference) : ''}`
  : `${dollars(l.amount)} added${l.capped === 'max_payout' ? '. Capped at the max per post' : l.capped === 'budget' ? '. Capped: campaign budget spent' : ''}. ${l.state === 'available' ? 'Available now' : 'Available on ' + longDay(l.available_on)}`;
function events(d, owner = false) {
  return [[d.submitted_at, 'Submitted', `${escape(PN[d.platform])} post. Posted ${date(d.posted_at)}`],
    ...d.snaps.map(s => [s.observed_at, SOURCE(s, owner), `${s.status === 'verified' ? `${num(s.verified_views)} views verified` : s.status === 'rejected' ? `${num(s.reported_views)} views refused${s.reject_note ? ': ' + escape(s.reject_note) : ''}` : `${num(s.reported_views)} views reported, waiting for review`}${s.heuristic ? `. ${HEUR[s.heuristic]}` : ''}`]),
    ...(d.approved_at ? [[d.approved_at, 'Approved', '']] : []),
    ...(d.status === 'rejected' ? [[d.reviewed_at, 'Rejected', `${escape(REJECT_REASONS[d.reason_code] || '')}${d.reason ? ' ' + escape(d.reason) : ''}`]] : []),
    ...(d.flagged_at ? [[d.flagged_at, 'On hold', owner ? escape(d.flag_note || d.flag_cause) : 'The team is checking this post. Earnings wait until they finish.']] : []),
    ...d.lines.map(l => [l.ts, 'Earnings', LINE(l, owner)])].sort((a, b) => +new Date(a[0]) - +new Date(b[0]));
}
function timeline(d, owner = false) {
  return `<ol class="timeline">${events(d, owner).map(([at, t, x]) => `<li><time>${date(at)}</time><b>${t}</b>${x ? `<span>${x}</span>` : ''}</li>`).join('')}</ol>`;
}
// Starts from zero at submission so a single verified count still draws a line.
const series = snaps => { const v = snaps.filter(s => s.status === 'verified').map(s => ({ views: Number(s.verified_views) })); return v.length ? [{ views: 0 }, ...v] : v; };
function post(d, csrf, nonce, opts) {
  const base = opts.base || '';
  const update = d.windowOpen && d.status !== 'rejected' ? dlg('Update views', 'Update views', `<form class="stack" action="${base}/hub/campaign-posts/${d.id}/views" method="post" enctype="multipart/form-data">${hidden('csrf', csrf)}<div class="field"><label for="views">Views the post shows now</label><input id="views" name="views" inputmode="numeric" pattern="\\d{1,15}" required></div><div class="field"><label for="shot">Screenshot showing the count</label><input id="shot" name="screenshot" type="file" accept="image/png,image/jpeg,image/webp"><span class="meta">PNG, JPEG or WebP, up to 5 MB</span></div><div class="field"><label for="proof">Or a link to the screenshot</label><input id="proof" name="proof_url" type="url" maxlength="500" placeholder="https://"></div><button class="btn primary wide" type="submit">Send for review</button></form>`, 'primary') : '';
  return page('Post', `${heading(escape(d.title), `${escape(PN[d.platform])} ${hubPill(STATUS[d.status])} <span>Tracking ${d.windowOpen ? 'until ' + longDay(d.windowEnds) : 'closed'}</span>`, update)}
<section class="balhero"><p class="ballabel">Earned on this post · AUD</p><p class="balance">${dollars(d.earned)}</p><p class="balsub">${num(d.views)} counted views. <a class="link" href="${escape(d.url)}" target="_blank" rel="noopener noreferrer">Open the post</a></p>${chartCard('Verified views', areaChart(series(d.snaps), 'Verified views over time', [['views', 'Verified views']], num))}</section>
<section class="sect"><h2>Timeline</h2>${timeline(d)}</section>`, 'campaign-posts', nonce, { ...opts, noTabs: true });
}

// Console: campaigns, as a Linear project list. Status and numbers are plain text; the title opens the campaign.
const effRate = k => k.ecpm == null ? '<span class="muted">None</span>' : dollars(k.ecpm);
const perfRow = (k, first) => `<tr>${first}<td class="r">${dollars(k.spent)}</td><td class="r">${num(k.views)}</td><td class="r">${k.pending}</td><td class="r">${k.approved}</td><td class="r">${k.rejected}</td><td class="r">${effRate(k)}</td><td class="r">${k.overdue || 0}</td></tr>`;
const PERF_HEAD = first => `<thead><tr>${first}<th class="r">Spend</th><th class="r">Views</th><th class="r">Pending</th><th class="r">Approved</th><th class="r">Rejected</th><th class="r" title="Effective rate per 1,000 counted views">Rate /1k</th><th class="r">Overdue</th></tr></thead>`;
const newBtn = '<a class="kb kb-p kb-s" href="/admin/campaigns/new">New campaign</a>';
function campaigns(list, csrf) {
  const used = k => k.budget_cents == null ? '<span class="muted">Not set</span>' : `${dollars(k.spent)} of ${dollars(k.budget_cents)}`;
  const st = k => k.status === 'paused' && k.pause_reason === 'budget_exhausted' ? 'Budget spent' : k.status;
  return framed('Campaigns', `${h1('Campaigns', `<a class="kb kb-g kb-s" href="/admin/campaign-review">Review posts</a>${newBtn}`)}
${list.length ? tbl('<th>Campaign</th><th>Status</th><th>Rate</th><th>Budget used</th><th class="r">Counted views</th><th class="r">To review</th><th class="r">Overdue</th>', list.map(k => `<tr data-href="/admin/campaigns/${k.id}"><td><a class="nm" href="/admin/campaigns/${k.id}">${escape(k.title)}</a></td><td>${pill(st(k))}</td><td>${rateLine(k)}</td><td>${used(k)}</td><td class="r">${num(k.views)}</td><td class="r">${k.pending}</td><td class="r">${k.overdue ? `<a href="/admin/campaign-review?overdue=1">${k.overdue}</a>` : '0'}</td></tr>`).join(''))
    : none('No campaigns yet.')}`, 'campaigns', csrf);
}

// Console: builder, laid out like Stripe settings: a heading on the left of each section, one hairline row per setting.
// Every number starts empty with its unit in the label; fields locked after launch show as text.
function builder(k, csrf, x = {}) {
  const draft = !k || k.status === 'draft', ended = k?.status === 'ended', v = key => k ? k[key] : null;
  const ro = ended ? ' readonly' : '';
  const row = (label, control) => `<label class="st-r"><span><b>${label}</b></span>${control}</label>`;
  const numField = (name, label, unit, value, ph = '') => row(`${label} (${unit})`, `<input class="st-in" name="${name}" inputmode="decimal"${ph ? ` placeholder="${ph}"` : ''} value="${escape(value ?? '')}"${ro}>`);
  const choose = (name, list, cur) => `<select class="st-in" name="${name}" required><option value="">Choose</option>${list.map(([val, t]) => `<option value="${val}"${cur === val ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
  const sec = (title, inner) => `<section class="st-sec"><div class="st-h"><h2>${title}</h2></div><div class="st-b">${inner}</div></section>`;
  // Fields fixed at launch: one read-only list above the form, never mixed in with inputs.
  const lockedList = [];
  const locked = (label, text) => { lockedList.push([label, text]); return ''; };
  const details = sec('Details', `${fld('Title', `<input name="title" maxlength="120" required value="${escape(v('title') || '')}"${ro}>`)}${fld('Brief', `<textarea name="brief" rows="10" maxlength="10000" placeholder="## What to post&#10;1. First requirement&#10;&#10;## Disclosure&#10;1. #ad at the start"${ro}>${escape(v('brief') || '')}</textarea>`)}${v('brief') ? `<details class="v-raw"><summary class="kb kb-t kb-s">Preview</summary><div class="v-ap-notes">${markdown(v('brief'))}</div></details>` : ''}`);
  const cpm = (k?.payout_type || 'cpm') === 'cpm';
  const who = draft ? `<div class="st-r"><span><b>Platforms</b></span><span class="v-hold">${content.PLATFORMS.map(p => chk('platform_' + p, PN[p], (v('platforms') || []).includes(p) ? ' checked' : '')).join('')}</span></div>`
    + row('Access', choose('access', [['open', 'Open'], ['application', 'Application']], v('access')))
    : `${locked('Platforms', plats(k.platforms))}${locked('Access', k.access === 'open' ? 'Open' : 'Application')}${hidden('access', k.access)}${hidden('payout_type', k.payout_type)}`;
  const payout = `${draft ? row('Payout', choose('payout_type', [['cpm', 'Per 1,000 views'], ['per_post', 'Per post']], v('payout_type'))) : locked('Payout type', k.payout_type === 'cpm' ? 'Per 1,000 views' : 'Per approved post')}
${draft ? numField('budget', 'Budget', 'AUD', cents(v('budget_cents'))) : locked('Budget', dollars(k.budget_cents))}${numField('rate', draft ? 'Rate' : cpm ? 'Rate per 1,000 views' : 'Rate per post', 'AUD', cents(v('rate_cents')))}`;
  const dt = (name, label, value) => row(label, `<input class="st-in" name="${name}" type="datetime-local" value="${local(value)}"${ro}>`);
  const dates = `${draft ? dt('starts_at', 'Start, Brisbane time', v('starts_at')) : locked('Start, Brisbane time', date(k.starts_at).replace(/&amp;/g, '&'))}${dt('ends_at', 'End, Brisbane time', v('ends_at'))}`;
  const rules = `${numField('tracking_window_days', 'Views counted for', 'days', v('tracking_window_days'))}${numField('review_deadline_days', 'Review deadline', 'days', v('review_deadline_days'))}${numField('submit_window_hours', 'Submit window', 'hours', v('submit_window_hours'))}`;
  const limits = `${draft || cpm ? `${numField('min_payout', 'Minimum per post', 'AUD', cents(v('min_payout_cents')), '0')}${numField('max_payout', 'Maximum per post', 'AUD', cents(v('max_payout_cents')), 'No cap')}` : ''}${numField('min_views', 'Minimum views', 'views', v('min_views'), '0')}${numField('max_posts', 'Posts per creator', 'posts', v('max_posts_per_creator'), 'No limit')}`;
  const settings = `${who || payout ? sec('Reward', who + payout) : ''}${sec('Dates', dates)}${sec('Rules', rules)}${sec('Limits', limits)}`;
  const lockedKv = lockedList.length ? sec('Set at launch', lockedList.map(([t, x]) => `<div class="st-r"><span><b>${t}</b></span><span class="st-q">${escape(x)}</span></div>`).join('')) : '';
  const editForm = `${lockedKv}<form action="${k ? `/admin/campaigns/${k.id}/save` : '/admin/campaigns/save'}" method="post">${hidden('csrf', csrf)}${k && !draft ? hidden('from', 'settings') : ''}${details}${settings}${ended ? '' : `<div class="v-acts"><a class="kb kb-t" href="${k ? `/admin/campaigns/${k.id}${draft ? '' : '?tab=settings'}` : '/admin/campaigns'}">Cancel</a><button class="kb kb-p" type="submit">${!k ? 'Create campaign' : draft ? 'Save draft' : 'Save changes'}</button></div>`}</form>`;
  if (!k) return framed('New campaign', `${h1('New campaign')}${editForm}`, 'campaigns', csrf, ['/admin/campaigns', 'Campaigns']);
  const gaps = content.missing(k), live = k.status === 'live', paused = k.status === 'paused';
  const actions = [live && act(`/admin/campaigns/${k.id}/pause`, 'Pause', csrf, '', 'Creators stop earning until you resume'), paused && act(`/admin/campaigns/${k.id}/resume`, 'Resume', csrf),
    !draft && !ended && sheet('Top up', 'Top up the budget', form(`/admin/campaigns/${k.id}/top-up`, csrf, `${fld('Amount to add (AUD)', '<input name="amount" inputmode="decimal" required>')}<p class="muted">The budget can only grow. Posts held back by the budget are paid oldest approval first. A paused campaign stays paused until you press Resume.</p>${submit('Add to budget')}`)),
    (live || paused) && act(`/admin/campaigns/${k.id}/end`, 'End campaign', csrf, '', 'End this campaign. Posts already submitted keep tracking until their window closes.'),
    draft && act(`/admin/campaigns/${k.id}/delete`, 'Delete draft', csrf, '', 'Delete this draft')].filter(Boolean).join('');
  const launch = draft ? `${h2('Launch')}${gaps.length ? `<p class="lead">Missing: ${gaps.join(', ')}.</p>` : act(`/admin/campaigns/${k.id}/launch`, 'Launch', csrf, 'primary', 'I have checked the budget, rate and windows')}` : '';
  const p = x.perf;
  const perf = p ? `<div class="v-sum"><div class="v-big">${dollars(p.spent)}<small>spent, AUD</small></div><p>${k.budget_cents == null ? 'Budget not set' : `Of ${dollars(k.budget_cents)} budget, ${dollars(p.remaining ?? 0)} left`}. ${num(p.views)} counted views.${p.views ? ` Effective rate ${effRate(p)} per 1,000.` : ''}</p></div>
${x.platforms?.length ? `${h2('By platform')}<table class="tbl">${PERF_HEAD('<th>Platform</th>')}<tbody>${x.platforms.map(r => perfRow({ ...r, remaining: null }, `<td>${escape(PN[r.platform])}</td>`)).join('')}</tbody>${x.platforms.length > 1 ? `<tfoot>${perfRow(p, '<th scope="row">Total</th>')}</tfoot>` : ''}</table>` : ''}` : '';
  const reason = fld('Reason', `<select name="code" required><option value="">Choose a reason</option>${Object.entries(REJECT_REASONS).map(([c, t]) => `<option value="${c}">${escape(t)}</option>`).join('')}</select>`);
  const memberActs = m => [m.status === 'applied' && act(`/admin/campaigns/${k.id}/members/${m.id}/approve`, 'Approve', csrf),
    m.status === 'applied' && sheet('Decline', `Decline ${escape(m.display_name)}`, form(`/admin/campaigns/${k.id}/members/${m.id}/decline`, csrf, `${fld('Reason the creator will see', '<input name="reason" maxlength="300" required>')}${submit('Decline', true)}`)),
    m.status !== 'banned' && sheet('Ban', `Ban ${escape(m.display_name)}`, form(`/admin/campaigns/${k.id}/members/${m.id}/ban`, csrf, `${reason}${fld('Note', '<input name="details" maxlength="500">')}${chk('confirm', 'Their pending posts here are rejected. Approved posts stay until you reject them one by one.')}${submit('Ban', true)}`)),
    m.status === 'banned' && act(`/admin/campaigns/${k.id}/members/${m.id}/unban`, 'Unban', csrf)].filter(Boolean).join('');
  const pitches = x.members?.some(m => m.pitch);
  const members = x.members ? `${h2(`Members <span class="muted">${x.members.length}</span>`)}${x.members.length ? tbl(`<th>Creator</th><th>Status</th>${pitches ? '<th>Pitch</th>' : ''}<th>Since</th><th></th>`, x.members.map(m => `<tr><td><a class="nm" href="/admin/creators/${m.creator_id}">${escape(m.display_name)}</a></td><td>${pill(m.status)}${m.decline_reason ? `<span class="sub">${escape(m.decline_reason)}</span>` : ''}</td>${pitches ? `<td>${escape(m.pitch || '')}</td>` : ''}<td>${short(m.created_at)}</td><td><span class="v-hold">${memberActs(m)}</span></td></tr>`).join('')) : none('No one has joined yet.')}` : '';
  const status = k.status === 'paused' ? `Paused${k.pause_reason === 'budget_exhausted' ? ', budget spent' : ''}` : sentence(k.status);
  // Launched campaigns: Overview (numbers and members) and Settings (the edit form). Drafts are only the form.
  const tab = draft || x.tab !== 'settings' ? 'overview' : 'settings', u = t => `/admin/campaigns/${k.id}${t === 'settings' ? '?tab=settings' : ''}`;
  const tabs = draft ? '' : tabRow([['overview', u('overview'), 'Overview'], ['settings', u('settings'), 'Settings']], tab, 'Campaign sections');
  const body = draft ? editForm + launch : tab === 'overview' ? perf + members : editForm;
  return framed(k.title, `${h1(escape(k.title), actions, `${status}${k.launched_at ? ' · Launched ' + date(k.launched_at) : ''}`)}${tabs}${body}`, 'campaigns', csrf, ['/admin/campaigns', 'Campaigns']);
}

// Console: review queue, overdue first then oldest first.
function review(list, csrf, f = {}) {
  const any = f.overdue || f.flagged;
  const filt = (key, label) => { const on = key ? f[key] : !any; return `<a class="fil${on ? ' on' : ''}" href="/admin/campaign-review${key ? '?' + key + '=1' : ''}"${on ? ' aria-current="true"' : ''}>${label}</a>`; };
  const filters = list.length || any ? `<div class="v-tools"><nav class="v-fil" aria-label="Filter">${filt('', 'All, overdue first')}${filt('overdue', 'Overdue')}${filt('flagged', 'Flagged')}</nav></div>` : '';
  return framed('Review', `${h1('Review')}${filters}
${list.length ? tbl('<th>Post</th><th>Campaign</th><th>Creator</th><th>Submitted</th><th>Review by</th><th>Account</th><th class="r">Counted views</th><th>Waiting</th>', list.map(r => `<tr data-href="/admin/campaign-posts/${r.id}"><td><a class="nm" href="/admin/campaign-posts/${r.id}">${escape(PN[r.platform])} post ${r.id}</a></td><td>${escape(r.title)}</td><td>${escape(r.display_name)}</td><td>${date(r.submitted_at)}</td><td>${r.status === 'pending' ? `${r.overdue ? 'Overdue, ' : ''}${short(r.review_due_at)}` : pill(STATUS[r.status])}</td><td>${r.account_status === 'active' ? 'Active' : r.account_status === 'suspended' ? 'Suspended' : 'Not active'}</td><td class="r">${num(r.views)}</td><td>${[r.status === 'pending' && 'Decision', r.pending_snaps && `${r.pending_snaps} view update${r.pending_snaps === 1 ? '' : 's'}`, r.flagged_at && 'Flagged'].filter(Boolean).join(', ')}</td></tr>`).join(''))
    : none(any ? 'No posts match this filter.' : 'Nothing to review.', '<a class="kb kb-g kb-s" href="/admin/campaigns">Open campaigns</a>')}`, 'campaign-review', csrf);
}

// Console: one post with snapshots, ledger and decisions.
function postAdmin(d, csrf) {
  const base = `/admin/campaign-posts/${d.id}`;
  const proof = u => !u ? '' : u.startsWith('/uploads/') ? `<a href="${escape(u)}" target="_blank" rel="noopener">Screenshot</a>` : `<a href="${escape(u)}" target="_blank" rel="noopener noreferrer">View evidence</a>`;
  const note = fld('Note', '<input name="note" maxlength="300" required>');
  const snapActs = s => s.status === 'pending' ? `<form class="inl" action="/admin/view-snapshots/${s.id}/verify" method="post">${hidden('csrf', csrf)}<input class="st-in" name="verified_views" inputmode="numeric" required aria-label="Count the evidence shows" value="${Number(s.reported_views)}"><button class="kb kb-g kb-s" type="submit">Verify</button></form>${sheet('Refuse', 'Refuse this view update', form(`/admin/view-snapshots/${s.id}/reject`, csrf, note + submit('Refuse', true)))}`
    : s.status === 'verified' ? sheet('Void', 'Void this verified count', form(`/admin/view-snapshots/${s.id}/void`, csrf, `<p class="muted">The count stops counting. Earnings above what the other verified counts support come off: unpaid lines first, then any paid excess is owed back.</p>${note}${submit('Void', true)}`)) : '';
  const snapRow = s => `<tr><td>${date(s.observed_at)}</td><td>${SOURCE(s, true)}</td><td class="r">${num(s.reported_views)}</td><td class="r">${s.verified_views == null ? '' : num(s.verified_views)}</td><td>${pill(s.status)}${s.heuristic ? `<span class="sub">${HEUR[s.heuristic]}</span>` : ''}${s.reject_note ? `<span class="sub">${escape(s.reject_note)}</span>` : ''}</td><td>${proof(s.proof_url)}</td><td><span class="v-hold">${snapActs(s)}</span></td></tr>`;
  const reason = fld('Reason', `<select name="code" required><option value="">Choose a reason</option>${Object.entries(REJECT_REASONS).map(([c, t]) => `<option value="${c}">${escape(t)}</option>`).join('')}</select>`);
  const rejectDlg = (path, label) => sheet(label, `${label} this post`, form(`${base}/${path}`, csrf, `${reason}${fld('Note, required when the reason is other. The creator sees it', '<textarea name="details" rows="3" maxlength="500"></textarea>')}${path === 'ban' ? chk('confirm', 'This post and every pending post by this creator in the campaign are rejected. Approved posts stay.') : ''}${submit(label, true)}`));
  const actions = d.status === 'rejected' ? '' : [d.status === 'pending' && (d.account_status !== 'active' || d.flagged_at ? '' : act(`${base}/approve`, 'Approve', csrf, 'primary')),
    rejectDlg('reject', 'Reject'), rejectDlg('ban', 'Ban'),
    d.flagged_at ? act(`${base}/unflag`, 'Clear flag', csrf) : sheet('Flag', 'Flag this post', form(`${base}/flag`, csrf, `${fld('Note', '<input name="note" maxlength="500" required>')}<p class="muted">A flagged post cannot be approved and its earnings are held until you clear the flag.</p>${submit('Flag')}`))].filter(Boolean).join('');
  const terms = [['Payout', d.payout_type === 'cpm' ? `${dollars(d.rate_cents)} per 1,000 views, ${dollars(d.min_payout_cents)} to ${dollars(d.max_payout_cents)} per post` : `${dollars(d.rate_cents)} per post`],
    ['Minimum views', num(d.min_views)], ['Tracking window', `${d.tracking_window_days} days, ${d.windowOpen ? 'open until ' + date(d.windowEnds) : 'closed'}`]];
  const account = `<a href="/admin/accounts/${d.account_id}">${escape(PN[d.platform])} @${escape(d.handle)}</a>, ${d.account_status === 'active' ? 'active' : d.account_status === 'suspended' ? 'suspended' : 'pending'}${d.source === 'owner' ? ', added by owner' : ''}`;
  const blocked = d.status === 'pending' && (d.account_status !== 'active' || d.flagged_at) ? (d.flagged_at ? 'Clear the flag to approve' : 'Activate the account to approve') : '';
  const meta = [STATUS[d.status], d.flagged_at && 'Flagged: ' + escape((d.flag_cause || '').replace('_', ' ')), d.status === 'pending' && 'Review by ' + date(d.review_due_at), blocked].filter(Boolean).join(' · ');
  const facts = `<dl class="v-dl"><div><dt>Post</dt><dd><a href="${escape(d.url)}" target="_blank" rel="noopener noreferrer">${escape(d.url)}</a></dd></div><div><dt>Account</dt><dd>${account}</dd></div><div><dt>Submitted</dt><dd>${date(d.submitted_at)}</dd></div><div><dt>Posted, as the creator declared</dt><dd>${date(d.posted_at)}</dd></div>${d.flagged_at ? `<div><dt>Flag note</dt><dd>${escape(d.flag_note || '')}</dd></div>` : ''}${d.status === 'rejected' ? `<div><dt>Rejected</dt><dd>${escape(REJECT_REASONS[d.reason_code])} ${escape(d.reason)}</dd></div>` : ''}${terms.map(([t, x]) => `<div><dt>${t}</dt><dd>${escape(x)}</dd></div>`).join('')}</dl>`;
  const enter = d.status !== 'rejected' && d.windowOpen ? sheet('Enter a count', 'Enter a count from the evidence', form(`${base}/views`, csrf, `${fld('Views', '<input name="views" inputmode="numeric" required>')}${submit('Save as verified')}`)) : '';
  return framed(`Post ${d.id}`, `${h1(`${escape(d.title)}: ${escape(d.display_name)}`, actions, meta)}
<div class="v-sum"><div class="v-big">${dollars(d.earned)}<small>earned, AUD</small></div><p>${num(d.views)} counted views.</p></div>
${h2('Facts')}${facts}
${h2('View snapshots', enter)}${d.snaps.length ? tbl('<th>Observed</th><th>Source</th><th class="r">Reported</th><th class="r">Verified</th><th>Status</th><th>Proof</th><th></th>', d.snaps.map(snapRow).join('')) : none('No view counts yet.')}
${h2('Timeline')}${tbl('<th>When</th><th>Event</th><th>Detail</th>', events(d, true).map(([at, t, x]) => `<tr><td>${date(at)}</td><td>${t}</td><td>${x}</td></tr>`).join(''))}`, 'campaign-review', csrf, ['/admin/campaign-review', 'Review']);
}

// Console: owner settings for campaigns. Empty means the feature is off, so empty inputs read "Off".
function settingsPage(s, terms, csrf) {
  const approved = s.terms_approved_version === terms.version;
  const sec = (title, inner) => `<section class="st-sec"><div class="st-h"><h2>${title}</h2></div><div class="st-b">${inner}</div></section>`;
  const unit = (name, val, u, mode) => `<label class="st-r"><span><b>${u}</b></span><input class="st-in" name="${name}" inputmode="${mode}" placeholder="Off" value="${escape(val || '')}"></label>`;
  const read = sheet('Read terms', 'Campaign terms', `<div class="v-ap-notes">${markdown(terms.text)}</div><p class="muted">Source content/content-terms.md</p>`);
  const decide = approved ? act('/admin/campaign-settings/terms/withdraw', 'Withdraw', csrf, '', 'Withdraw. Creators cannot join new campaigns until you approve again.')
    : act('/admin/campaign-settings/terms/approve', 'Approve terms', csrf, 'primary', 'A lawyer has reviewed this exact text and it is final');
  const scope = `<select class="st-in" name="ban_scope">${[['', 'Default'], ['campaign', 'This campaign'], ['all', 'Every campaign']].map(([v, t]) => `<option value="${v}"${(s.ban_scope || '') === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
  return framed('Campaign settings', `${h1('Campaign settings')}
${sec('Campaign terms', `<div class="st-r"><span><b>${approved ? 'Approved' : 'Not approved'}</b><small>${approved ? `Version ${escape(String(terms.version).slice(0, 7))}` : 'Joining is locked'}</small></span><span class="v-hold">${read}${decide}</span></div>`)}
<form action="/admin/campaign-settings/save" method="post">${hidden('csrf', csrf)}
${sec('Campaigns', `<label class="st-r"><span><b>Ban scope</b></span>${scope}</label>${unit('sweep_minutes', s.sweep_minutes, 'Fetch views every (minutes)', 'numeric')}${unit('view_jump_multiple', s.view_jump_multiple, 'Flag view jumps over (x counted)', 'decimal')}`)}
<div class="v-acts"><a class="kb kb-t" href="/admin/campaign-settings">Cancel</a><button class="kb kb-p" type="submit">Save settings</button></div></form>`, 'campaign-settings', csrf);
}

module.exports = { campaignTerms, sourceLabel:SOURCE, rateLine, board, campaign, posts, post, campaigns, builder, review, postAdmin, settingsPage, requirements, cardState };
