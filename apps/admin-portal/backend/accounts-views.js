// Accounts hub pages: console list and account page, and the creator's Connected accounts section.
// Numbers go in tables, sentences or one hero figure with a chart. No stat tiles, no icons in tables, no inline styles.
const { escape, hidden, dlg } = require('../../../backend/lib/portal-views');
const { APPICON, GLOSS } = require('./appicons');
const { framed, h1, h2, none, pill, act, sheet, chk, submit, post, tbl, date, qs, hubAct } = require('./admin-views');
const { mono, pts } = require('./console-views');
const { PNAME: PN, PLATFORMS } = require('../../../backend/lib/content');
const { fits } = require('../../../backend/lib/accounts');

const num = v => new Intl.NumberFormat('en-AU').format(Number(v) || 0);
const short = d => d ? escape(new Date(d).toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', year: 'numeric' })) : '';
const SOURCE = { instagram: 'Instagram login', tiktok: 'TikTok login', apify: 'Apify', youtube: 'YouTube Data API', 'claude-mcp': 'Claude MCP skill', demo: 'Apify' };
// One empty marker everywhere: a muted word, never a lone dot.
const NONE = '<span class="muted">None</span>';
const source = s => s ? escape(SOURCE[s] || s) : NONE;
const when = d => escape(new Date(d).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }));
const STATUS = { pending: 'Pending', active: 'Active', suspended: 'Suspended' };
const change = n => n == null ? NONE : n > 0 ? `+${num(n)}` : n < 0 ? `-${num(-n)}` : '0';
const ext = (href, text) => `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
const syncCell = a => a.last_sync_at ? `${when(a.last_sync_at)}${a.last_sync_status && a.last_sync_status !== 'ok' ? `<span class="sub">${escape(a.last_sync_status)}</span>` : ''}` : '<span class="muted">Never</span>';

// Activation asks the owner to open the profile and confirm it belongs to the creator.
const activateDlg = (a, csrf) => sheet('Activate', `Activate @${escape(a.handle)}`, post(`/admin/accounts/${a.id}/activate`, csrf,
  `<p class="lead">${ext(a.profile_url, `${escape(PN[a.platform])} @${escape(a.handle)}`)}</p>${chk('confirm', `This profile belongs to ${escape(a.display_name)}`)}${submit('Activate')}`), 'primary');

// Console: every account across all creators. Filters sit in one bar, as in Linear: search, then a select per field.
function list(rows, all, f, csrf) {
  const creators = [...new Map(all.map(a => [String(a.creator_id), a.display_name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const pick = (name, label, cur, pairs) => `<span class="v-selw"><select class="v-sel" name="${name}" aria-label="${label}"><option value="">${label}: all</option>${pairs.map(([v, t]) => `<option value="${escape(v)}"${String(v) === String(cur || '') ? ' selected' : ''}>${label}: ${escape(t)}</option>`).join('')}</select></span>`;
  const bar = `<form class="v-lcf" action="/admin/accounts" method="get" role="search"><label class="v-srch"><input name="q" type="search" value="${escape(f.q || '')}" placeholder="Search handle or creator" aria-label="Search accounts"></label>${pick('platform', 'Platform', f.platform, PLATFORMS.map(p => [p, PN[p]]))}${pick('status', 'Status', f.status, Object.entries(STATUS))}${pick('creator', 'Creator', f.creator, creators)}<span class="v-count">${rows.length} of ${all.length}</span></form>`;
  // Tick rows, then pick what to do with them.
  const bulk = `<div class="v-lcf"><span class="v-selw"><select class="v-sel" name="action" required aria-label="Action for the ticked accounts"><option value="">Choose an action</option><option value="activate">Activate</option><option value="suspend">Suspend</option></select></span>${chk('confirm', 'Each profile checked', '')}<button class="kb kb-p kb-s" type="submit">Apply to ticked</button></div>`;
  const row = a => `<tr><td><input type="checkbox" name="id_${a.id}" aria-label="Select @${escape(a.handle)}"></td><td><a class="nm" href="/admin/accounts/${a.id}">@${escape(a.handle)}</a></td><td>${escape(PN[a.platform])}</td><td><a href="/admin/creators/${a.creator_id}">${escape(a.display_name)}</a></td><td>${pill(STATUS[a.status])}${a.removed_at ? '<span class="sub">Removed by creator</span>' : ''}</td><td>${syncCell(a)}</td><td>${source(a.last_sync_source)}</td><td class="r">${a.follower_count == null ? NONE : num(a.follower_count)}</td><td class="r">${a.posts}</td></tr>`;
  const body = rows.length ? `<form action="/admin/accounts/bulk" method="post">${hidden('csrf', csrf)}${tbl('<th><span class="sr">Select</span></th><th>Account</th><th>Platform</th><th>Creator</th><th>Status</th><th>Last sync</th><th>Source</th><th class="r">Followers</th><th class="r">Posts found</th>', rows.map(row).join(''))}${bulk}</form>`
    : none(all.length ? 'No accounts match these filters.' : 'No accounts yet.');
  return framed('Social accounts', `${h1('Social accounts')}${all.length ? bar : ''}${body}`, 'accounts', csrf);
}

// One hero figure and its line, as on the Links page: views over the range, nothing boxed.
function viewsChart(daily) {
  const v = daily.map(d => Number(d.views) || 0), n = v.length; if (n < 2) return '';
  const W = 1000, H = 200, P = pts(v, Math.max(...v, 1) * 1.3, W, H, 10), line = mono(P), day = d => escape(new Date(d.day || d.date || d.ts).toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short' }));
  return `<div class="v-chart"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Views across this account"><path d="${line}" fill="none" stroke="#ededee" stroke-width="1.6" vector-effect="non-scaling-stroke"/><line x1="0" x2="${W}" y1="${H - 0.5}" y2="${H - 0.5}" stroke="rgba(255,255,255,.16)" vector-effect="non-scaling-stroke"/></svg><div class="v-axis"><span>${day(daily[0])}</span><span>${day(daily[n - 1])}</span></div></div>`;
}

// Console: one account.
function detail(a, csrf) {
  const actions = [a.status !== 'active' && !a.removed_at && activateDlg(a, csrf), a.status !== 'suspended' && act(`/admin/accounts/${a.id}/suspend`, 'Suspend', csrf, '', 'Suspend this account. Connectors stop reading it at once.'), `<a class="kb kb-g kb-s" href="${escape(a.profile_url)}" target="_blank" rel="noopener noreferrer">Open profile</a>`].filter(Boolean).join('');
  const last = a.daily.length ? a.daily[a.daily.length - 1].views : 0, first = a.daily.length ? a.daily[0].views : 0;
  const range = a.days === 365 ? 'last year' : `last ${a.days} days`;
  const seg = `<nav class="v-seg" aria-label="Chart range">${[['7', '7D'], ['30', '30D'], ['90', '90D'], ['365', '1Y']].map(([v, t]) => `<a class="seg${String(a.days) === v ? ' on' : ''}" href="/admin/accounts/${a.id}?range=${v}"${String(a.days) === v ? ' aria-current="true"' : ''}>${t}</a>`).join('')}</nav>`;
  const hero = `<div class="v-tools"><div class="v-sum"><div class="v-big">${num(last)}<small>views</small></div><p>${last - first > 0 ? `${num(last - first)} more in the ${range}` : `No new views in the ${range}`}${a.follower_count == null ? '' : `. ${num(a.follower_count)} followers on ${short(a.follower_count_at)}`}.</p></div></div><div class="v-lcf">${seg}</div>${viewsChart(a.daily)}`;
  // Only campaigns this post fits: posted after the start and inside the submit window, the same rule a creator submit follows.
  const attachDlg = p => { const ks = a.campaigns.filter(k => fits(k, p.posted_at)); return ks.length ? sheet('Attach', 'Attach to a campaign', post(`/admin/account-posts/${p.id}/attach`, csrf, `<p class="lead">${ext(p.url, 'Open the post')}</p><label class="v-fld">Campaign<select name="campaign_id" required>${ks.map(k => `<option value="${k.id}">${escape(k.title)}</option>`).join('')}</select></label>${submit('Attach')}`)) : ''; };
  // Links with no handle need the owner to confirm the post is from this account before it can be attached.
  const confirmDlg = p => sheet('Confirm owner', 'Confirm this post is from this account', post(`/admin/account-posts/${p.id}/confirm`, csrf, `<p class="lead">${ext(p.url, 'Open the post')}</p>${p.disputed_at ? '<p class="muted">Another account was also reported with this post.</p>' : ''}${chk('confirm', `@${escape(a.handle)} posted this`)}${submit('Confirm')}`));
  const flags = p => [p.flagged_at && 'Flagged', p.ignored_at && 'Ignored', p.disputed_at && 'Disputed', !p.owner_confirmed_at && 'Owner not confirmed', p.submission_source === 'owner' && 'Added by owner'].filter(Boolean).join(', ') || NONE;
  const postActs = p => p.submission_id || p.ignored_at || a.status !== 'active' ? '' : `<span class="v-hold">${p.owner_confirmed_at ? attachDlg(p) : confirmDlg(p)}${act(`/admin/account-posts/${p.id}/ignore`, 'Ignore', csrf)}</span>`;
  const mx = a.posts.some(p => p.latest_metrics);
  const posts = a.posts.length ? tbl(`<th>Post</th><th>Posted</th><th class="r">Latest views</th><th class="r">Change</th>${mx ? '<th class="r">Likes</th><th class="r">Comments</th><th class="r">Shares</th>' : ''}<th>Campaign</th><th>Flags</th><th></th>`, a.posts.map(p => `<tr><td>${ext(p.url, escape(p.url.replace(/^https:\/\/(www\.)?/, '').slice(0, 48)))}</td><td>${p.posted_at ? short(p.posted_at) : `Seen ${short(p.first_seen_at)}`}</td><td class="r">${p.latest == null ? NONE : num(p.latest)}</td><td class="r">${change(p.change)}</td>${mx ? ['likes', 'comments', 'shares'].map(k => `<td class="r">${p.latest_metrics?.[k] == null ? NONE : num(p.latest_metrics[k])}</td>`).join('') : ''}<td>${p.submission_id ? `<a href="/admin/campaign-posts/${p.submission_id}">${escape(p.campaign_title)}</a>` : '<span class="muted">Not submitted</span>'}</td><td>${flags(p)}</td><td>${postActs(p)}</td></tr>`).join(''))
    : none(a.status === 'active' ? 'No posts found yet.' : 'Connectors read this account once it is active.');
  const syncs = a.syncs.length ? tbl('<th>Time</th><th>Connector</th><th>Result</th><th>Detail</th>', a.syncs.map(x => `<tr><td>${date(x.ts)}</td><td>${source(x.source)}</td><td>${pill(x.result === 'ok' ? 'OK' : x.result)}</td><td>${escape(x.detail)}</td></tr>`).join('')) : none('No syncs yet.');
  const meta = [STATUS[a.status], escape(PN[a.platform]), `<a href="/admin/creators/${a.creator_id}">${escape(a.display_name)}</a>`, a.removed_at && 'Removed by creator', a.activated_at && 'Activated ' + short(a.activated_at), a.link_status === 'linked' ? 'Linked by the creator' : a.link_status === 'expired' && 'Link expired'].filter(Boolean).join(' · ');
  return framed(`@${a.handle}`, `${h1(`@${escape(a.handle)}`, actions, meta)}${hero}
${h2(`Posts <span class="muted">${a.posts.length}</span>`)}${posts}
${h2('Sync log')}${syncs}`, 'accounts', csrf, ['/admin/accounts', 'Social accounts']);
}

// Creator Settings: Connected accounts. One row per account, or a Connect row per platform with none.
// Instagram and TikTok connect by logging in there when the owner has switched that on; the others by handle, which the team checks.
const NOTE = { ok: p => `${p} connected.`, cancelled: p => `${p} login cancelled.`, taken: p => `That ${p} account belongs to another creator. Contact the team if it is yours.`,
  expired: () => 'That login took too long. Try again.', failed: p => `${p} did not connect. Try again.` };
const ORDER = ['instagram', 'tiktok', 'youtube', 'x', 'facebook'];
function creatorSection(list, csrf, opts = {}) {
  const base = opts.base || '', ro = opts.readonly, logins = opts.providers || [], links = new Map((opts.links || []).map(l => [String(l.account_id), l.status]));
  const login = (p, label) => `<a class="btn conn-btn" href="${base}/hub/connect/${p}">${label}</a>`;
  const byHandle = p => dlg('Connect', `Connect ${PN[p]}`, `<form class="stack" action="${base}/hub/accounts" method="post">${hidden('csrf', csrf)}${hidden('platform', p)}<div class="field"><label for="handle-${p}">Handle</label><input id="handle-${p}" name="handle" required maxlength="51" autocomplete="off" placeholder="@yourhandle"></div><p class="meta">The team checks the handle is yours before we read it.</p><button class="btn primary wide" type="submit">Connect</button></form>`, 'conn-btn');
  const remove = a => a.used ? '' : hubAct(`${base}/hub/accounts/${a.id}/remove`, 'Remove', csrf, 'ghost small conn-off', `Remove @${a.handle}. Your past posts and earnings stay.`);
  const unlink = a => hubAct(`${base}/hub/accounts/${a.id}/disconnect`, 'Disconnect', csrf, 'ghost small conn-off', `Disconnect ${PN[a.platform]}. We stop reading your stats. Your past posts and earnings stay.`);
  const done = t => `<span class="conn-done"><span aria-hidden="true">✓</span> ${t}</span>`;
  const action = (p, a) => {
    const viaLogin = logins.includes(p), link = a && links.get(String(a.id));
    if (ro) return a ? `<span class="conn-done">${link === 'linked' || (!viaLogin && a.status === 'active') ? 'Connected' : ({ pending: 'Waiting for review', suspended: 'Paused by the team' }[a.status] || 'Not connected')}</span>` : '';
    if (a?.status === 'suspended') return `<span class="conn-done">Paused by the team</span>`;
    if (viaLogin) return link === 'linked' ? done('Connected') + unlink(a) : login(p, link === 'expired' ? 'Reconnect' : 'Connect');
    if (!a) return byHandle(p);
    return (a.status === 'active' ? done('Connected') : `<span class="conn-done">Waiting for review</span>`) + remove(a);
  };
  const row = (p, a) => `<div class="conn-row"><span class="conn-icon" aria-hidden="true">${APPICON[p] || ''}</span><span class="conn-name">${escape(PN[p])}${a ? `<small>@${escape(a.handle)}</small>` : ''}</span><span class="conn-act">${action(p, a)}</span></div>`;
  const rows = ORDER.filter(p => PLATFORMS.includes(p)).flatMap(p => { const mine = list.filter(a => a.platform === p); return mine.length ? mine.map(a => row(p, a)) : [row(p, null)]; });
  const note = NOTE[opts.notice?.result] && PN[opts.notice.platform] ? `<p class="conn-note" role="status">${escape(NOTE[opts.notice.result](PN[opts.notice.platform]))}</p>` : '';
  return `<section class="sect" id="accounts"><div class="bhead"><h2 class="h18">Connected accounts</h2></div>${note}${GLOSS}<div class="conn-grid">${rows.join('')}</div></section>`;
}

module.exports = { list, detail, creatorSection };
