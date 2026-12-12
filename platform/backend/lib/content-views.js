// Content rewards pages: creator board, campaign, accounts and posts; console builder, review, accounts, connectors and settings.
// Numbers go in tables, sentences or one hero figure with a chart. No stat tiles, no icons, no inline styles.
const { sheet, page, escape, hidden, emptyState, dlg, tabBar, areaChart, chartCard, initials, icon } = require('./portal-views');
const { markdown, meter } = require('./hub-views');
const { shell, h1, pill, act, date, reviewTabs } = require('./admin-views');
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
const reasonSelect = (id, required = true) => `<div class="field"><label for="${id}">Reason</label><select id="${id}" name="code"${required ? ' required' : ''}><option value="">Choose a reason</option>${Object.entries(REJECT_REASONS).map(([k, v]) => `<option value="${k}">${escape(v)}</option>`).join('')}</select></div>`;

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
  return page('Campaigns', `${heading('Campaigns', '', list.length > 2 ? sorter : '')}
${list.length ? `<div class="tasks cboard">${list.map(k => card(k, base)).join('')}</div>` : emptyState('No campaigns right now', 'New campaigns show up here when they open.')}`, 'campaigns', nonce, opts);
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
  const termsDlg = sheet('Read and accept the terms', 'Campaign terms', `<div class="prose">${markdown(d.terms.text)}</div><form class="stack" action="${base}/hub/content-terms" method="post">${hidden('csrf', csrf)}${hidden('version', d.version)}${hidden('back', `/hub/campaigns/${k.id}`)}<label class="check"><input type="checkbox" name="confirm" required> I have read and accept these terms</label><button class="btn primary wide" type="submit">Accept terms</button></form>`, 'primary');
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
  return page(k.title, `${heading(escape(k.title), `${pill(kst, kst === 'live' ? 'live' : '')}${k.ends_at ? `<span>Ends ${longDay(k.ends_at)}</span>` : ''}`, action)}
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
function timeline(d, owner = false) {
  const ev = [[d.submitted_at, 'Submitted', `${escape(PN[d.platform])} post. Posted ${date(d.posted_at)}`],
    ...d.snaps.map(s => [s.observed_at, SOURCE(s, owner), `${s.status === 'verified' ? `${num(s.verified_views)} views verified` : s.status === 'rejected' ? `${num(s.reported_views)} views refused${s.reject_note ? ': ' + escape(s.reject_note) : ''}` : `${num(s.reported_views)} views reported, waiting for review`}${s.heuristic ? `. ${HEUR[s.heuristic]}` : ''}`]),
    ...(d.approved_at ? [[d.approved_at, 'Approved', '']] : []),
    ...(d.status === 'rejected' ? [[d.reviewed_at, 'Rejected', `${escape(REJECT_REASONS[d.reason_code] || '')}${d.reason ? ' ' + escape(d.reason) : ''}`]] : []),
    ...(d.flagged_at ? [[d.flagged_at, 'On hold', owner ? escape(d.flag_note || d.flag_cause) : 'The team is checking this post. Earnings wait until they finish.']] : []),
    ...d.lines.map(l => [l.ts, 'Earnings', LINE(l, owner)])].sort((a, b) => +new Date(a[0]) - +new Date(b[0]));
  return `<ol class="timeline">${ev.map(([at, t, x]) => `<li><time>${date(at)}</time><b>${t}</b>${x ? `<span>${x}</span>` : ''}</li>`).join('')}</ol>`;
}
// Starts from zero at submission so a single verified count still draws a line.
const series = snaps => { const v = snaps.filter(s => s.status === 'verified').map(s => ({ views: Number(s.verified_views) })); return v.length ? [{ views: 0 }, ...v] : v; };
function post(d, csrf, nonce, opts) {
  const base = opts.base || '';
  const update = d.windowOpen && d.status !== 'rejected' ? dlg('Update views', 'Update views', `<form class="stack" action="${base}/hub/campaign-posts/${d.id}/views" method="post" enctype="multipart/form-data">${hidden('csrf', csrf)}<div class="field"><label for="views">Views the post shows now</label><input id="views" name="views" inputmode="numeric" pattern="\\d{1,15}" required></div><div class="field"><label for="shot">Screenshot showing the count</label><input id="shot" name="screenshot" type="file" accept="image/png,image/jpeg,image/webp"><span class="meta">PNG, JPEG or WebP, up to 5 MB</span></div><div class="field"><label for="proof">Or a link to the screenshot</label><input id="proof" name="proof_url" type="url" maxlength="500" placeholder="https://"></div><button class="btn primary wide" type="submit">Send for review</button></form>`, 'primary') : '';
  return page('Post', `${heading(escape(d.title), `${escape(PN[d.platform])} ${pill(STATUS[d.status])} <span>Tracking ${d.windowOpen ? 'until ' + longDay(d.windowEnds) : 'closed'}</span>`, update)}
<section class="balhero"><p class="ballabel">Earned on this post · AUD</p><p class="balance">${dollars(d.earned)}</p><p class="balsub">${num(d.views)} counted views. <a class="link" href="${escape(d.url)}" target="_blank" rel="noopener noreferrer">Open the post</a></p>${chartCard('Verified views', areaChart(series(d.snaps), 'Verified views over time', [['views', 'Verified views']], num))}</section>
<section class="sect"><h2>Timeline</h2>${timeline(d)}</section>`, 'campaign-posts', nonce, { ...opts, noTabs: true });
}

// Console: campaigns table.
const effRate = k => k.ecpm == null ? '<span class="zero">None</span>' : dollars(k.ecpm);
const perfRow = (k, first) => `<tr>${first}<td class="num">${dollars(k.spent)}</td><td class="num">${num(k.views)}</td><td class="num">${k.pending}</td><td class="num">${k.approved}</td><td class="num">${k.rejected}</td><td class="num">${effRate(k)}</td><td class="num">${k.overdue || 0}</td></tr>`;
const PERF_HEAD = first => `<thead><tr>${first}<th scope="col" class="num">Spend</th><th scope="col" class="num">Views</th><th scope="col" class="num">Pending</th><th scope="col" class="num">Approved</th><th scope="col" class="num">Rejected</th><th scope="col" class="num" title="Effective rate per 1,000 counted views">Rate /1k</th><th scope="col" class="num">Overdue</th></tr></thead>`;
function campaigns(list, csrf) {
  const used = k => k.budget_cents == null ? '<span class="zero">Not set</span>' : `<span class="bused">${dollars(k.spent)} of ${dollars(k.budget_cents)}${meter(Number(k.budget_cents) ? Number(k.spent) / Number(k.budget_cents) : 0)}</span>`;
  const st = k => k.status === 'paused' && k.pause_reason === 'budget_exhausted' ? 'Budget spent' : k.status;
  return shell('Campaigns', `${h1('Campaigns', '<a class="btn" href="/admin/campaign-review">Review posts</a><a class="btn primary" href="/admin/campaigns/new">New campaign</a>')}
${list.length ? `<div class="table-wrap"><table class="rowlinks"><thead><tr><th scope="col">Campaign</th><th scope="col">Status</th><th scope="col">Rate</th><th scope="col">Budget used</th><th scope="col" class="num">Counted views</th><th scope="col" class="num">To review</th><th scope="col" class="num">Overdue</th></tr></thead><tbody>${list.map(k => `<tr><td><a href="/admin/campaigns/${k.id}">${escape(k.title)}</a></td><td>${pill(st(k), k.status === 'live' ? 'live' : '')}</td><td>${rateLine(k)}</td><td>${used(k)}</td><td class="num">${num(k.views)}</td><td class="num">${k.pending}</td><td class="num">${k.overdue ? `<a href="/admin/campaign-review?overdue=1">${k.overdue}</a>` : '<span class="zero">0</span>'}</td></tr>`).join('')}</tbody></table></div>`
    : emptyState('No campaigns yet', 'A campaign pays creators for posts about the workshop. You set every number.', '<a class="btn primary" href="/admin/campaigns/new">New campaign</a>')}`, 'campaigns', csrf);
}

// Console: builder. Every number starts empty with its unit; fields locked after launch show as text.
function builder(k, csrf, x = {}) {
  const draft = !k || k.status === 'draft', ended = k?.status === 'ended', v = key => k ? k[key] : null;
  // Instructions sit in a hint under the input, so they stay visible while typing.
  const numField = (name, label, unit, value, opt = '') => `<div class="field"><label for="f-${name}">${label}</label><div class="unitin"><input id="f-${name}" name="${name}" inputmode="decimal" value="${escape(value ?? '')}"${opt ? ` aria-describedby="h-${name}"` : ''}${ended ? ' readonly' : ''}><span class="unit">${unit}</span></div>${opt ? `<span class="meta" id="h-${name}">${escape(opt)}</span>` : ''}</div>`;
  // Fields fixed at launch: one read-only list above the form, never mixed in with inputs.
  const lockedList = [];
  const locked = (label, text) => { lockedList.push([label, text]); return ''; };
  const radio = (name, list, cur) => `<div class="radios">${list.map(([val, t]) => `<label class="check"><input type="radio" name="${name}" value="${val}"${cur === val ? ' checked' : ''} required> ${t}</label>`).join('')}</div>`;
  const details = `<section class="fsec"><h2>Details</h2><div class="field"><label for="f-title">Title</label><input id="f-title" name="title" maxlength="120" required value="${escape(v('title') || '')}"${ended ? ' readonly' : ''}></div>
<div class="field"><label for="f-brief">Brief</label><textarea id="f-brief" name="brief" rows="12" maxlength="10000" placeholder="## What to post&#10;1. First requirement&#10;&#10;## Disclosure&#10;1. #ad at the start"${ended ? ' readonly' : ''}>${escape(v('brief') || '')}</textarea><span class="meta">Use ## for headings and 1. for requirements. The brief is the only ground for rejecting a post.</span>${v('brief') ? `<details class="disc"><summary>Preview</summary><div class="prose brief">${markdown(v('brief'))}</div></details>` : ''}</div>
${draft ? `<div class="field"><span class="flabel">Platforms</span><div class="radios">${content.PLATFORMS.map(p => `<label class="check"><input type="checkbox" name="platform_${p}"${(v('platforms') || []).includes(p) ? ' checked' : ''}> ${PN[p]}</label>`).join('')}</div></div>
<div class="field"><span class="flabel">Access</span>${radio('access', [['open', 'Open, anyone can join'], ['application', 'Application, you approve each creator']], v('access'))}</div>`
    : `${locked('Platforms', plats(k.platforms))}${locked('Access', k.access === 'open' ? 'Open' : 'Application')}${hidden('access', k.access)}${hidden('payout_type', k.payout_type)}`}</section>`;
  const cpm = (k?.payout_type || 'cpm') === 'cpm';
  const payout = `<section class="fsec"><h2>Payout</h2>${draft ? `<div class="field"><span class="flabel">Payout type</span>${radio('payout_type', [['cpm', 'Per 1,000 views'], ['per_post', 'Per approved post']], v('payout_type'))}</div>` : locked('Payout type', k.payout_type === 'cpm' ? 'Per 1,000 views' : 'Per approved post')}
<div class="two">${draft ? numField('budget', 'Budget', 'AUD', cents(v('budget_cents'))) : locked('Budget', dollars(k.budget_cents))}${numField('rate', draft ? 'Rate per 1,000 views or per post' : cpm ? 'Rate per 1,000 views' : 'Rate per post', 'AUD', cents(v('rate_cents')))}</div>
${draft || cpm ? `<div class="two">${numField('min_payout', 'Minimum payout per post', 'AUD', cents(v('min_payout_cents')), 'Per 1,000 views only, 0 allowed')}${numField('max_payout', 'Maximum payout per post', 'AUD', cents(v('max_payout_cents')), 'Per 1,000 views only')}</div>` : ''}
<div class="two">${numField('min_views', 'Minimum views', 'views', v('min_views'), '0 means no minimum')}${numField('max_posts', 'Post limit per creator', 'posts', v('max_posts_per_creator'), 'Blank means no limit')}</div></section>`;
  const rules = `<section class="fsec"><h2>Rules and windows</h2><div class="two">${numField('tracking_window_days', 'Tracking window, views counted for', 'days', v('tracking_window_days'))}${numField('review_deadline_days', 'Review deadline', 'days', v('review_deadline_days'))}</div><div class="two">${numField('submit_window_hours', 'Submit window after posting', 'hours', v('submit_window_hours'))}<div class="field"></div></div></section>`;
  const dt = (name, label, value) => `<div class="field"><label for="f-${name}">${label}</label><input id="f-${name}" name="${name}" type="datetime-local" value="${local(value)}"${ended ? ' readonly' : ''}></div>`;
  const dates = `<section class="fsec"><h2>Dates</h2><div class="two">${draft ? dt('starts_at', 'Start, Brisbane time', v('starts_at')) : locked('Start, Brisbane time', date(k.starts_at).replace(/&amp;/g, '&'))}${dt('ends_at', 'End, Brisbane time', v('ends_at'))}</div></section>`;
  const lockedKv = lockedList.length ? `<section class="locked sect"><h2>Set at launch</h2><dl class="kv">${lockedList.map(([t, x]) => `<div><dt>${t}</dt><dd>${escape(x)}</dd></div>`).join('')}</dl></section>` : '';
  // New campaigns keep the bar in view; edits show it only once something changes.
  const form = `${lockedKv}<form class="builder" action="${k ? `/admin/campaigns/${k.id}/save` : '/admin/campaigns/save'}" method="post">${hidden('csrf', csrf)}${k && !draft ? hidden('from', 'settings') : ''}${details}${payout}${rules}${dates}${ended ? '' : `<div class="formend${k ? ' savebar' : ''}"><a class="btn ghost" href="${k ? `/admin/campaigns/${k.id}${draft ? '' : '?tab=settings'}` : '/admin/campaigns'}">Cancel</a><button class="btn primary" type="submit" data-toast="Campaign saved">${!k ? 'Create campaign' : draft ? 'Save draft' : 'Save changes'}</button></div>`}</form>`;
  if (!k) return shell('New campaign', `${h1('New campaign')}${form}`, 'campaigns', csrf, ['/admin/campaigns', 'Campaigns']);
  const gaps = content.missing(k), live = k.status === 'live', paused = k.status === 'paused';
  const more = [(live || paused) && act(`/admin/campaigns/${k.id}/end`, 'End campaign', csrf, 'ghost danger', 'End this campaign. Posts already submitted keep tracking until their window closes.'),
    draft && act(`/admin/campaigns/${k.id}/delete`, 'Delete draft', csrf, 'ghost danger', 'Delete this draft')].filter(Boolean).join('');
  const actions = [live && act(`/admin/campaigns/${k.id}/pause`, 'Pause', csrf, 'outline', 'Creators stop earning until you resume'), paused && act(`/admin/campaigns/${k.id}/resume`, 'Resume', csrf),
    !draft && !ended && dlg('Top up', 'Top up the budget', `<form class="stack" action="/admin/campaigns/${k.id}/top-up" method="post">${hidden('csrf', csrf)}<div class="field"><label for="topup">Amount to add</label><div class="unitin"><input id="topup" name="amount" inputmode="decimal" required><span class="unit">AUD</span></div></div><p class="meta">The budget can only grow. Posts held back by the budget are paid oldest approval first. A paused campaign stays paused until you press Resume.</p><button class="btn primary wide" type="submit">Add to budget</button></form>`, 'outline'),
    more && `<details class="menu kebab"><summary class="btn sq" aria-label="More actions">${icon('dots')}</summary><div class="pop">${more}</div></details>`].filter(Boolean).join('');
  const launch = draft ? `<section class="fsec launch"><h2>Launch</h2>${gaps.length ? `<p>Fill in these before launch:</p><ul class="plain">${gaps.map(g => `<li>${g}</li>`).join('')}</ul><button class="btn" type="button" disabled>Launch</button>` : `<p>Every required number is set. Creators see the campaign on the board from the start date.</p>${act(`/admin/campaigns/${k.id}/launch`, 'Launch', csrf, '', 'I have checked the budget, rate and windows')}`}</section>` : '';
  const p = x.perf;
  const perf = p ? `<section class="balhero"><p class="ballabel">Spent · AUD</p><p class="balance">${dollars(p.spent)}</p><p class="balsub">${k.budget_cents == null ? 'Budget not set' : `of ${dollars(k.budget_cents)} budget, ${dollars(p.remaining ?? 0)} left`} · ${num(p.views)} counted views · rate ${effRate(p)} per 1,000</p>${k.budget_cents ? meter(Number(p.spent) / Number(k.budget_cents)) : ''}</section>
${x.platforms?.length ? `<section class="sect"><h2>By platform</h2><div class="table-wrap"><table class="fixed perf">${PERF_HEAD('<th scope="col">Platform</th>')}<tbody>${x.platforms.map(r => perfRow({ ...r, remaining: null }, `<td>${escape(PN[r.platform])}</td>`)).join('')}</tbody>${x.platforms.length > 1 ? `<tfoot>${perfRow(p, '<th scope="row">Total</th>')}</tfoot>` : ''}</table></div></section>` : ''}` : '';
  const memberActs = m => [m.status === 'applied' && act(`/admin/campaigns/${k.id}/members/${m.id}/approve`, 'Approve', csrf),
    m.status === 'applied' && dlg('Decline', `Decline ${escape(m.display_name)}`, `<form class="stack" action="/admin/campaigns/${k.id}/members/${m.id}/decline" method="post">${hidden('csrf', csrf)}<div class="field"><label for="dr-${m.id}">Reason the creator will see</label><input id="dr-${m.id}" name="reason" maxlength="300" required></div><button class="btn destructive wide" type="submit">Decline</button></form>`, 'ghost small'),
    m.status !== 'banned' && dlg('Ban', `Ban ${escape(m.display_name)}`, `<form class="stack" action="/admin/campaigns/${k.id}/members/${m.id}/ban" method="post">${hidden('csrf', csrf)}${reasonSelect('br-' + m.id)}<div class="field"><label for="bd-${m.id}">Note</label><input id="bd-${m.id}" name="details" maxlength="500"></div><p class="meta">Rejects their pending posts here. Approved posts stay until you reject them one by one.</p><label class="check"><input type="checkbox" name="confirm" required> I understand their pending posts are rejected</label><button class="btn destructive wide" type="submit">Ban</button></form>`, 'ghost danger small'),
    m.status === 'banned' && act(`/admin/campaigns/${k.id}/members/${m.id}/unban`, 'Unban', csrf, 'ghost')].filter(Boolean).join('');
  const pitches = x.members?.some(m => m.pitch);
  const members = x.members ? `<section class="sect"><div class="sh"><h2>Members</h2><span class="count">${x.members.length}</span></div>${x.members.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Creator</th><th scope="col">Status</th>${pitches ? '<th scope="col">Pitch</th>' : ''}<th scope="col">Since</th><th scope="col"></th></tr></thead><tbody>${x.members.map(m => `<tr><td><span class="av24" aria-hidden="true">${initials(m.display_name)}</span><a href="/admin/creators/${m.creator_id}">${escape(m.display_name)}</a></td><td>${pill(m.status)}${m.decline_reason ? ` <span class="meta">${escape(m.decline_reason)}</span>` : ''}</td>${pitches ? `<td class="wrapcell">${escape(m.pitch || '')}</td>` : ''}<td>${short(m.created_at)}</td><td class="acts">${memberActs(m)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No one has joined yet.</p>'}</section>` : '';
  const status = k.status === 'paused' ? `Paused${k.pause_reason === 'budget_exhausted' ? ', budget spent' : ''}` : k.status;
  // Launched campaigns: Overview (numbers and members) and Settings (the edit form) as tabs. Drafts are only the form.
  const tab = draft || x.tab !== 'settings' ? 'overview' : 'settings', u = t => `/admin/campaigns/${k.id}${t === 'settings' ? '?tab=settings' : ''}`;
  const tabsHtml = draft ? '' : tabBar([['overview', u('overview'), 'Overview'], ['settings', u('settings'), 'Settings']], tab, 'Campaign sections');
  const body = draft ? form + launch : tab === 'overview' ? perf + members : form;
  return shell(k.title, `${h1(escape(k.title), actions, `${pill(status, k.status === 'live' ? 'live' : '')}${k.launched_at ? '<span>Launched ' + date(k.launched_at) + '</span>' : ''}`)}${tabsHtml}${body}`, 'campaigns', csrf, ['/admin/campaigns', 'Campaigns']);
}

// Console: review queue, overdue first then oldest first.
function review(list, csrf, f = {}) {
  const any = f.overdue || f.flagged;
  const filt = (key, label) => `<a href="/admin/campaign-review${key ? '?' + key + '=1' : ''}"${(key ? f[key] : !any) ? ' aria-current="true"' : ''}>${label}</a>`;
  const filters = list.length || any ? `<div class="toolbar"><nav class="seg sm" aria-label="Filter">${filt('', 'All, overdue first')}${filt('overdue', 'Overdue')}${filt('flagged', 'Flagged')}</nav></div>` : '';
  return shell('Review', `${h1(`Review`)}${reviewTabs('campaign-review')}${filters}
${list.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Post</th><th scope="col">Campaign</th><th scope="col">Creator</th><th scope="col">Submitted</th><th scope="col">Review by</th><th scope="col">Account</th><th scope="col" class="num">Counted views</th><th scope="col">Waiting</th></tr></thead><tbody>${list.map(r => `<tr><td><a href="/admin/campaign-posts/${r.id}">${escape(PN[r.platform])} post ${r.id}</a></td><td>${escape(r.title)}</td><td>${escape(r.display_name)}</td><td>${date(r.submitted_at)}</td><td>${r.status === 'pending' ? `${r.overdue ? pill('Overdue') + ' ' : ''}${short(r.review_due_at)}` : pill(STATUS[r.status])}</td><td>${r.account_status === 'active' ? 'Active' : pill(r.account_status === 'suspended' ? 'Suspended' : 'Not active')}</td><td class="num">${num(r.views)}</td><td>${[r.status === 'pending' && 'Decision', r.pending_snaps && `${r.pending_snaps} view update${r.pending_snaps === 1 ? '' : 's'}`, r.flagged_at && 'Flagged'].filter(Boolean).join(', ')}</td></tr>`).join('')}</tbody></table></div>`
    : emptyState('Nothing to review', any ? 'No posts match this filter.' : '', '<a class="btn" href="/admin/campaigns">Open campaigns</a>')}`, 'campaign-review', csrf);
}

// Console: one post with snapshots, ledger and decisions.
function postAdmin(d, csrf) {
  const base = `/admin/campaign-posts/${d.id}`;
  const proof = u => !u ? '' : u.startsWith('/uploads/') ? `<a href="${escape(u)}" target="_blank" rel="noopener"><img class="shot" src="${escape(u)}" alt="Screenshot from the creator"></a>` : `<a href="${escape(u)}" target="_blank" rel="noopener noreferrer">View evidence</a>`;
  const snapRow = s => `<tr><td>${date(s.observed_at)}</td><td>${SOURCE(s, true)}</td><td class="num">${num(s.reported_views)}</td><td class="num">${s.verified_views == null ? '' : num(s.verified_views)}</td><td>${pill(s.status)}${s.heuristic ? ' ' + pill(HEUR[s.heuristic]) : ''}${s.reject_note ? ` <span class="meta">${escape(s.reject_note)}</span>` : ''}</td><td>${proof(s.proof_url)}</td><td class="acts">${s.status === 'pending' ? `<form class="inline" action="/admin/view-snapshots/${s.id}/verify" method="post">${hidden('csrf', csrf)}<input class="numin" name="verified_views" inputmode="numeric" required aria-label="Count the evidence shows" value="${Number(s.reported_views)}"><button class="btn" type="submit">Verify</button></form>${dlg('Refuse', 'Refuse this view update', `<form class="stack" action="/admin/view-snapshots/${s.id}/reject" method="post">${hidden('csrf', csrf)}<div class="field"><label for="rn-${s.id}">Note</label><input id="rn-${s.id}" name="note" maxlength="300" required></div><button class="btn destructive wide" type="submit">Refuse</button></form>`, 'ghost')}` : s.status === 'verified' ? dlg('Void', 'Void this verified count', `<form class="stack" action="/admin/view-snapshots/${s.id}/void" method="post">${hidden('csrf', csrf)}<p>The count stops counting. Earnings above what the other verified counts support come off: unpaid lines first, then any paid excess is owed back.</p><div class="field"><label for="vn-${s.id}">Note</label><input id="vn-${s.id}" name="note" maxlength="300" required></div><button class="btn destructive wide" type="submit">Void</button></form>`, 'ghost') : ''}</td></tr>`;
  const rejectDlg = (path, label) => dlg(label, `${label} this post`, `<form class="stack" action="${base}/${path}" method="post">${hidden('csrf', csrf)}${reasonSelect(path + '-code')}<div class="field"><label for="${path}-d">Note</label><textarea id="${path}-d" name="details" rows="3" maxlength="500"></textarea><span class="meta">Required when the reason is other. The creator sees it.</span></div>${path === 'ban' ? '<p class="meta">Rejects this post and every pending post by this creator in the campaign. Approved posts stay.</p><label class="check"><input type="checkbox" name="confirm" required> I understand their pending posts are rejected</label>' : ''}<button class="btn destructive wide" type="submit">${label}</button></form>`, path === 'ban' ? 'ghost danger' : 'ghost');
  const actions = d.status === 'rejected' ? '' : [d.status === 'pending' && (d.account_status !== 'active' || d.flagged_at ? `<button class="btn primary" type="button" disabled title="${d.flagged_at ? 'Clear the flag first' : 'Activate the account first'}">Approve</button>` : act(`${base}/approve`, 'Approve', csrf, 'primary')),
    rejectDlg('reject', 'Reject'), rejectDlg('ban', 'Ban'),
    d.flagged_at ? act(`${base}/unflag`, 'Clear flag', csrf, 'ghost') : dlg('Flag', 'Flag this post', `<form class="stack" action="${base}/flag" method="post">${hidden('csrf', csrf)}<div class="field"><label for="fl">Note</label><input id="fl" name="note" maxlength="500" required></div><p class="meta">A flagged post cannot be approved and its earnings are held until you clear the flag.</p><button class="btn primary wide" type="submit">Flag</button></form>`, 'ghost')].filter(Boolean).join('');
  const terms = [['Payout', d.payout_type === 'cpm' ? `${dollars(d.rate_cents)} per 1,000 views, ${dollars(d.min_payout_cents)} to ${dollars(d.max_payout_cents)} per post` : `${dollars(d.rate_cents)} per post`],
    ['Minimum views', num(d.min_views)], ['Tracking window', `${d.tracking_window_days} days, ${d.windowOpen ? 'open until ' + date(d.windowEnds) : 'closed'}`]];
  const account = `<a href="/admin/accounts/${d.account_id}">${escape(PN[d.platform])} @${escape(d.handle)}</a> ${pill(d.account_status === 'active' ? 'Active' : d.account_status === 'suspended' ? 'Suspended' : 'Pending')}${d.account_status === 'active' ? '' : ' <span class="meta">Activate it on the account page</span>'}${d.source === 'owner' ? ' <span class="meta">Added by owner</span>' : ''}`;
  return shell(`Post ${d.id}`, `${h1(`${escape(d.title)}: ${escape(d.display_name)}`, actions, `${pill(STATUS[d.status])}${d.flagged_at ? ' ' + pill('Flagged: ' + (d.flag_cause || '').replace('_', ' ')) : ''}${d.status === 'pending' ? ' · review by ' + date(d.review_due_at) : ''}`)}
<section class="sect"><dl class="kv wide"><div><dt>Post</dt><dd><a href="${escape(d.url)}" target="_blank" rel="noopener noreferrer">${escape(d.url)}</a></dd></div><div><dt>Account</dt><dd>${account}</dd></div><div><dt>Posted, as the creator declared</dt><dd>${date(d.posted_at)}</dd></div><div><dt>Submitted</dt><dd>${date(d.submitted_at)}</dd></div>${terms.map(([t, v]) => `<div><dt>${t}</dt><dd>${escape(v)}</dd></div>`).join('')}<div><dt>Counted views</dt><dd>${num(d.views)}</dd></div><div><dt>Earned</dt><dd>${dollars(d.earned)}</dd></div>${d.flagged_at ? `<div><dt>Flag note</dt><dd>${escape(d.flag_note || '')}</dd></div>` : ''}${d.status === 'rejected' ? `<div><dt>Rejected</dt><dd>${escape(REJECT_REASONS[d.reason_code])} ${escape(d.reason)}</dd></div>` : ''}</dl></section>
<section class="sect"><div class="sh"><h2>View snapshots</h2>${d.status !== 'rejected' && d.windowOpen ? dlg('Enter a count', 'Enter a count from the evidence', `<form class="stack" action="${base}/views" method="post">${hidden('csrf', csrf)}<div class="field"><label for="ov">Views</label><input id="ov" name="views" inputmode="numeric" required></div><button class="btn primary wide" type="submit">Save as verified</button></form>`, 'ghost') : ''}</div>${d.snaps.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Observed</th><th scope="col">Source</th><th scope="col" class="num">Reported</th><th scope="col" class="num">Verified</th><th scope="col">Status</th><th scope="col">Proof</th><th scope="col"></th></tr></thead><tbody>${d.snaps.map(snapRow).join('')}</tbody></table></div>` : '<p class="muted">No view counts yet.</p>'}</section>
<section class="sect"><h2>Timeline</h2>${timeline(d, true)}</section>`, 'campaign-review', csrf, ['/admin/campaign-review', 'Review']);
}

// Console: connectors. One row each; Configure opens a sheet with the settings. A new token shows once.
const CSTATUS = { unconfigured: 'Not set up', ok: 'Ready', error: 'Error', disabled: 'Off', needs_creator_oauth: 'Needs creator sign-in' };
const KIND = { api: 'API', manual: 'Manual', mcp: 'MCP' };
function connectors(data, csrf, shown = null, result = null) {
  const once = shown ? `<section class="panel tokenbox" id="token"><h2>New token</h2><p>This is the only time this token is shown.</p><input class="tokenval" aria-label="New token" value="${escape(shown)}" readonly><p class="meta">Select it and copy it now.</p></section>` : '';
  const res = result ? `<p class="note" role="status">${escape(result)}</p>` : '';
  const tokRows = (list, id) => list.length ? `<div class="table-wrap"><table class="sub"><thead><tr><th scope="col">Token</th><th scope="col">Scopes</th><th scope="col">Created</th><th scope="col">Last used</th><th scope="col"></th></tr></thead><tbody>${list.map(t => `<tr><td>${escape(t.label || 'Token ' + t.id)}</td><td>${escape(t.scopes.join(', '))}</td><td>${short(t.created_at)}</td><td>${t.last_used_at ? date(t.last_used_at) : '<span class="zero">Never</span>'}</td><td class="acts">${t.revoked_at ? `<span class="meta">Revoked ${short(t.revoked_at)}</span>` : act(`/admin/connector-tokens/${t.id}/rotate`, 'Rotate', csrf, 'ghost', 'Rotate this token. The old one stops at once.') + act(`/admin/connector-tokens/${t.id}/revoke`, 'Revoke', csrf, 'ghost', 'Revoke this token')}</td></tr>`).join('')}</tbody></table></div>` : `<p class="muted">No tokens${id ? ' for this connector' : ''} yet.</p>`;
  const field = (c, f) => `<div class="field"><label for="${c.id}-${f.key}">${escape(f.label)}</label>${f.secret ? `<input id="${c.id}-${f.key}" name="${f.key}" type="password" autocomplete="off" placeholder="${f.set ? 'Set. Leave blank to keep it' : 'Not set'}">${f.set ? `<label class="check small"><input type="checkbox" name="clear_${f.key}"> Clear the saved value</label>` : ''}` : `<input id="${c.id}-${f.key}" name="${f.key}" value="${escape(f.value)}" maxlength="500">`}</div>`;
  const anyError = data.connectors.some(c => c.last_error);
  const anyOk = data.connectors.some(c => c.last_ok_at);
  const row = c => {
    const req = c.fields.filter(f => f.required), opt = c.fields.filter(f => !f.required);
    const settings = c.stub ? '<p class="muted">Needs each creator to connect their account. Coming soon.</p>'
      : `${c.missing.length ? `<p class="subh">Still needed</p><ul class="plain">${c.missing.map(m => `<li>${escape(m)}</li>`).join('')}</ul>` : ''}<form class="stack" action="/admin/connectors/${c.id}/save" method="post">${hidden('csrf', csrf)}${req.map(f => field(c, f)).join('')}${opt.length ? `<details class="disc"><summary>${c.kind === 'api' ? 'Profile discovery (optional)' : 'Optional settings'}</summary>${opt.map(f => field(c, f)).join('')}</details>` : ''}<label class="check"><input type="checkbox" name="auto_verify"${c.auto_verify ? ' checked' : ''}> Auto-verify counts from this connector</label><span class="meta">Off sends every count to review first.</span><button class="btn primary wide" type="submit" data-toast="Connector saved">Save</button></form>
${c.kind === 'api' ? `<div class="actrow-inline">${act(`/admin/connectors/${c.id}/test`, 'Test', csrf, 'outline')}${act(`/admin/connectors/${c.id}/fetch`, 'Fetch now', csrf, 'outline')}</div>` : ''}
${c.kind === 'mcp' ? `<h3 class="subh">Ingest tokens</h3>${tokRows(c.tokens, true)}<form class="stack" action="/admin/connectors/${c.id}/tokens/issue" method="post">${hidden('csrf', csrf)}<div class="field"><label for="${c.id}-label">Label</label><input id="${c.id}-label" name="label" maxlength="80"></div><button class="btn" type="submit">Issue token</button></form>` : ''}`;
    const sw = c.stub ? `<span data-tip="Each creator has to connect their own account first"><button class="switch" type="button" role="switch" aria-checked="false" disabled aria-label="${escape(c.label)} cannot be turned on yet"></button></span>`
      : `<form class="inline" action="/admin/connectors/${c.id}/${c.enabled ? 'disable' : 'enable'}" method="post">${hidden('csrf', csrf)}<button class="switch" type="submit" role="switch" aria-checked="${c.enabled}" aria-label="${c.enabled ? 'Turn off' : 'Turn on'} ${escape(c.label)}"></button></form>`;
    const status = `<span${c.last_error ? ` data-tip="${escape(c.last_error)}"` : ''}>${pill(CSTATUS[c.status] || c.status)}</span>`;
    // Kind sits under the name; auto-verify lives in Configure; platforms truncate with the full list in the title.
    return `<tr><td>${sw}</td><td><span class="ltext"><b>${escape(c.label)}</b><span class="meta">${escape(plats(c.platforms))}</span></span></td><td>${status}</td>${anyOk ? `<td>${c.last_ok_at ? date(c.last_ok_at) : ''}</td>` : ''}${anyError ? `<td class="wrapcell">${escape(c.last_error || '')}</td>` : ''}<td class="act">${sheet('Configure', escape(c.label), settings, 'outline small')}</td></tr>`;
  };
  return shell('Connectors', `${h1('Connectors', '<a class="btn" href="/admin/connectors/integrations">Integrations and webhooks</a>')}${once}${res}
<section class="sect"><div class="table-wrap open"><table class="conn"><thead><tr><th scope="col"><span class="sr">On</span></th><th scope="col">View counts from</th><th scope="col">Status</th>${anyOk ? '<th scope="col">Last success</th>' : ''}${anyError ? '<th scope="col">Last error</th>' : ''}<th scope="col" class="act"><span class="sr">Settings</span></th></tr></thead><tbody>${data.connectors.map(row).join('')}</tbody></table></div></section>
<section class="sect"><div class="sh"><h2>Agent access</h2>${data.mcpTokens.length ? `<span class="count">${data.mcpTokens.length}</span>` : ''}<span class="grow"></span>${sheet('New token', 'New agent token', `<form class="stack" action="/admin/mcp-tokens/issue" method="post">${hidden('csrf', csrf)}<div class="field"><label for="mcp-label">Label</label><input id="mcp-label" name="label" maxlength="80" placeholder="Ops agent, read only"></div><div class="field"><span class="flabel">Scopes</span><div class="scopes">${data.scopes.map(s => `<label class="check"><input type="checkbox" name="scope_${s.replace(':', '_')}"${s.endsWith('read') ? ' checked' : ''}> ${s}</label>`).join('')}</div></div><button class="btn primary" type="submit">Issue token</button></form>`, 'outline small')}</div>${data.mcpTokens.length ? tokRows(data.mcpTokens) : ''}</section>`, 'connectors', csrf);
}

// Console: owner settings. Empty means the feature is off.
function settingsPage(s, terms, csrf) {
  const approved = s.terms_approved_version === terms.version;
  return shell('Campaign settings', `${h1('Campaign settings', '', 'Empty means off')}
<section class="sect"><h2>Campaign terms</h2><p>${approved ? `Approved. Version ${escape(terms.version)}. Creators can accept them and join campaigns.` : 'Not approved. Joining campaigns stays locked until you approve the final terms.'}</p><details class="termsbox"><summary>Read the current text</summary><div class="prose">${markdown(terms.text)}</div></details><p class="meta">Edit content/content-terms.md to change the text. Any change needs a new approval.</p>
${approved ? act('/admin/campaign-settings/terms/withdraw', 'Withdraw approval', csrf, 'ghost', 'Withdraw. Creators cannot join new campaigns until you approve again.') : act('/admin/campaign-settings/terms/approve', 'Approve these terms', csrf, 'primary', 'A lawyer has reviewed this exact text and it is final')}</section>
<form class="builder" action="/admin/campaign-settings/save" method="post">${hidden('csrf', csrf)}
<section class="fsec"><h2>Fraud checks</h2><div class="field"><label for="jump">View jump multiple</label><div class="unitin"><input id="jump" name="view_jump_multiple" inputmode="decimal" value="${escape(s.view_jump_multiple || '')}"><span class="unit">times the counted views</span></div><span class="meta">A new count above this many times the current counted views is flagged. Empty turns the check off.</span></div></section>
<section class="fsec"><h2>Connector schedule</h2><div class="field"><label for="sweep">Fetch views every</label><div class="unitin"><input id="sweep" name="sweep_minutes" inputmode="numeric" value="${escape(s.sweep_minutes || '')}"><span class="unit">minutes</span></div><span class="meta">Runs every enabled API connector. Empty means only Fetch now runs.</span></div></section>
<section class="fsec"><h2>Ban scope</h2><div class="radios"><label class="check"><input type="radio" name="ban_scope" value=""${!s.ban_scope ? ' checked' : ''}> Not set, ban from the one campaign</label><label class="check"><input type="radio" name="ban_scope" value="campaign"${s.ban_scope === 'campaign' ? ' checked' : ''}> This campaign only</label><label class="check"><input type="radio" name="ban_scope" value="all"${s.ban_scope === 'all' ? ' checked' : ''}> Every campaign</label></div></section>
<div class="formend"><button class="btn primary" type="submit">Save settings</button></div></form>`, 'campaign-settings', csrf);
}

module.exports = { campaignTerms, sourceLabel:SOURCE, rateLine, board, campaign, posts, post, campaigns, builder, review, postAdmin, connectors, settingsPage, requirements, cardState };
