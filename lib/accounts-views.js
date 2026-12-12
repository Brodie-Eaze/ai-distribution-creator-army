// Accounts hub pages: console list and account page, and the creator's Connected accounts section.
// Numbers go in tables, sentences or one hero figure with a chart. No stat tiles, no icons in tables, no inline styles.
const { escape, hidden, emptyState, dlg, areaChart, chartCard, rpills, initials, toolbar, tfoot, icon } = require('./portal-views');
const { APPICON, GLOSS } = require('./appicons');
const { shell, h1, pill, act, date, fmenu, qs } = require('./admin-views');
const { PNAME: PN, PLATFORMS } = require('./content');
const { fits } = require('./accounts');

const num = v => new Intl.NumberFormat('en-AU').format(Number(v) || 0);
const short = d => d ? escape(new Date(d).toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', year: 'numeric' })) : '';
const SOURCE = { apify: 'Apify', youtube: 'YouTube Data API', 'claude-mcp': 'Claude MCP skill', demo: 'Apify' };
// One empty marker everywhere: a muted word, never a lone dot.
const NONE = '<span class="zero">None</span>';
const source = s => s ? escape(SOURCE[s] || s) : NONE;
// 16px platform mark before an account name.
const plat = p => APPICON[p] ? `<span class="pmark" aria-hidden="true">${APPICON[p]}</span>` : '';
const when = d => escape(new Date(d).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }));
const STATUS = { pending: 'Pending', active: 'Active', suspended: 'Suspended' };
const change = n => n == null ? NONE : n > 0 ? `<span class="trend"><span aria-hidden="true">▲</span>${num(n)}</span>` : n < 0 ? `-${num(-n)}` : '0';
const ext = (href, text) => `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
const syncCell = a => a.last_sync_at ? `<span title="${escape(a.last_sync_status === 'ok' ? 'Last sync worked' : a.last_sync_status || '')}"${a.last_sync_status && a.last_sync_status !== 'ok' ? ' class="syncbad"' : ''}>${when(a.last_sync_at)}</span>` : '<span class="zero">Never</span>';

// Activation asks the owner to open the profile and confirm it belongs to the creator.
const activateDlg = (a, csrf) => dlg('Activate', `Activate @${escape(a.handle)}`, `<form class="stack" action="/admin/accounts/${a.id}/activate" method="post">${hidden('csrf', csrf)}
<p>Open the profile and check it belongs to ${escape(a.display_name)}.</p><p>${ext(a.profile_url, `${escape(PN[a.platform])} @${escape(a.handle)}`)}</p>
<label class="check"><input type="checkbox" name="confirm" required> This profile belongs to ${escape(a.display_name)}</label>
<p class="meta">Once active, enabled connectors read its public posts and view counts.</p><button class="btn primary wide" type="submit">Activate</button></form>`, 'primary');

// Console: every account across all creators.
function list(rows, all, f, csrf) {
  const u = o => qs('/admin/accounts', { ...f, ...o });
  const creators = [...new Map(all.map(a => [String(a.creator_id), a.display_name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const menus = fmenu('Platform', f.platform, [['', 'All', u({ platform: '' })], ...PLATFORMS.map(p => [p, PN[p], u({ platform: p })])])
    + fmenu('Status', f.status, [['', 'All', u({ status: '' })], ...Object.entries(STATUS).map(([k, t]) => [k, t, u({ status: k })])])
    + fmenu('Creator', f.creator, [['', 'All', u({ creator: '' })], ...creators.map(([id, n]) => [id, escape(n), u({ creator: id })])]);
  const search = `<form class="searchbar" action="/admin/accounts" method="get" role="search">${icon('search', 16)}<input name="q" type="search" value="${escape(f.q || '')}" placeholder="Search handle or creator" aria-label="Search accounts">${['platform', 'status', 'creator'].filter(k => f[k]).map(k => hidden(k, f[k])).join('')}</form>`;
  // Shown by ui.js only while one or more rows are ticked (shadcn data table selection bar).
  const bulk = `<div class="bulkbar" hidden><span class="bcount" data-bulk-count>0 selected</span><select id="bulk-action" name="action" required aria-label="Action for the selected accounts"><option value="">Choose an action</option><option value="activate">Activate</option><option value="suspend">Suspend</option></select><label class="check"><input type="checkbox" name="confirm"> Each profile checked</label><button class="btn primary" type="submit">Apply</button></div>`;
  const body = rows.length ? `<form action="/admin/accounts/bulk" method="post" data-bulk>${hidden('csrf', csrf)}<div class="table-wrap"><table><thead><tr><th scope="col" class="cbox"><input type="checkbox" data-selall aria-label="Select all accounts"></th><th scope="col">Account</th><th scope="col">Platform</th><th scope="col">Creator</th><th scope="col">Status</th><th scope="col">Last sync</th><th scope="col" class="srccol col-source">Source</th><th scope="col" class="num">Followers</th><th scope="col" class="num col-posts">Posts found</th></tr></thead><tbody>${rows.map(a => `<tr><td class="cbox"><input type="checkbox" name="id_${a.id}" aria-label="Select @${escape(a.handle)}"></td><td><a href="/admin/accounts/${a.id}">@${escape(a.handle)}</a></td><td><span class="pname">${plat(a.platform)}${escape(PN[a.platform])}</span></td><td><span class="av24" aria-hidden="true">${initials(a.display_name)}</span><a href="/admin/creators/${a.creator_id}">${escape(a.display_name)}</a></td><td>${pill(STATUS[a.status])}${a.removed_at ? ' <span class="meta">Removed by creator</span>' : ''}</td><td>${syncCell(a)}</td><td class="srccol col-source">${source(a.last_sync_source)}</td><td class="num">${a.follower_count == null ? NONE : num(a.follower_count)}</td><td class="num col-posts">${a.posts}</td></tr>`).join('')}</tbody></table></div>${bulk}</form>${tfoot(rows.length, 'account')}${GLOSS}`
    : all.length ? '<p class="muted">No accounts match these filters.</p>' : emptyState('No accounts yet', 'Creators add the accounts they post from. They show here for you to activate.');
  return shell('Accounts', `${h1(`Accounts <span class="count">${all.length}</span>`)}${toolbar(menus, '', search, { end: '' })}<section class="sect">${body}</section>`, 'accounts', csrf);
}

// Console: one account.
function detail(a, csrf) {
  const actions = [a.status !== 'active' && !a.removed_at && activateDlg(a, csrf), a.status !== 'suspended' && act(`/admin/accounts/${a.id}/suspend`, 'Suspend', csrf, 'outline', 'Suspend this account. Connectors stop reading it at once.')].filter(Boolean).join('');
  const last = a.daily.length ? a.daily[a.daily.length - 1].views : 0, first = a.daily.length ? a.daily[0].views : 0;
  const range = a.days === 365 ? 'last year' : `last ${a.days} days`;
  const hero = `<section class="balhero"><p class="ballabel">Views on this account · seen by connectors</p><p class="balance">${num(last)}</p><p class="balsub">${last - first > 0 ? `<span class="trend"><span aria-hidden="true">▲</span>${num(last - first)}</span> in the ${range}` : `No new views in the ${range}`}${a.follower_count == null ? '' : `. ${num(a.follower_count)} followers on ${short(a.follower_count_at)}`}</p>${chartCard('Views', areaChart(a.daily, 'Views across this account', [['views', 'Views']], num), rpills(`/admin/accounts/${a.id}`, a.days, [['7', '7D'], ['30', '30D'], ['90', '90D'], ['365', '1Y']]))}</section>`;
  // Only campaigns this post fits: posted after the start and inside the submit window, the same rule a creator submit follows.
  const attachDlg = p => { const ks = a.campaigns.filter(k => fits(k, p.posted_at)); return ks.length ? dlg('Attach', 'Attach to a campaign', `<form class="stack" action="/admin/account-posts/${p.id}/attach" method="post">${hidden('csrf', csrf)}<p>${ext(p.url, 'Open the post')}</p><div class="field"><label for="ac-${p.id}">Campaign</label><select id="ac-${p.id}" name="campaign_id" required>${ks.map(k => `<option value="${k.id}">${escape(k.title)}</option>`).join('')}</select></div><p class="meta">Submits this post for ${escape(a.display_name)}, marked as added by you. It goes to review like any other post.</p><button class="btn primary wide" type="submit">Attach</button></form>`, 'ghost small') : ''; };
  // Links with no handle need the owner to confirm the post is from this account before it can be attached.
  const confirmDlg = p => dlg('Confirm owner', 'Confirm this post is from this account', `<form class="stack" action="/admin/account-posts/${p.id}/confirm" method="post">${hidden('csrf', csrf)}<p>${ext(p.url, 'Open the post')}</p>${p.disputed_at ? '<p>Another account was also reported with this post. Check who posted it.</p>' : ''}<label class="check"><input type="checkbox" name="confirm" required> @${escape(a.handle)} posted this</label><button class="btn primary wide" type="submit">Confirm</button></form>`, 'ghost small');
  const flags = p => [p.flagged_at && pill('Flagged'), p.ignored_at && pill('Ignored'), p.disputed_at && pill('Disputed'), !p.owner_confirmed_at && pill('Owner not confirmed', 'outline'), p.submission_source === 'owner' && pill('Added by owner', 'outline')].filter(Boolean).join(' ') || NONE;
  const postActs = p => p.submission_id || p.ignored_at || a.status !== 'active' ? '' : `<span class="hov actrow-btns">${p.owner_confirmed_at ? attachDlg(p) : confirmDlg(p)}${act(`/admin/account-posts/${p.id}/ignore`, 'Ignore', csrf, 'ghost small')}</span>`;
  const posts = a.posts.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Post</th><th scope="col">Posted</th><th scope="col" class="num">Latest views</th><th scope="col" class="num">Change</th><th scope="col">Campaign</th><th scope="col">Flags</th><th scope="col" class="act"><span class="sr">Actions</span></th></tr></thead><tbody>${a.posts.map(p => `<tr><td class="url">${ext(p.url, escape(p.url.replace(/^https:\/\/(www\.)?/, '')))}</td><td>${p.posted_at ? short(p.posted_at) : `<span class="meta">Seen ${short(p.first_seen_at)}</span>`}</td><td class="num">${p.latest == null ? NONE : num(p.latest)}</td><td class="num">${change(p.change)}</td><td>${p.submission_id ? `<a href="/admin/campaign-posts/${p.submission_id}">${escape(p.campaign_title)}</a>` : '<span class="zero">Not submitted</span>'}</td><td>${flags(p)}</td><td class="act">${postActs(p)}</td></tr>`).join('')}</tbody></table></div>`
    : `<p class="muted">${a.status === 'active' ? 'No posts found yet. They show here after the next connector pass.' : 'Connectors read this account once it is active.'}</p>`;
  const syncs = a.syncs.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Time</th><th scope="col">Connector</th><th scope="col">Result</th><th scope="col">Detail</th></tr></thead><tbody>${a.syncs.map(x => `<tr><td>${date(x.ts)}</td><td>${source(x.source)}</td><td>${pill(x.result === 'ok' ? 'OK' : x.result, x.result === 'ok' ? 'outline' : 'danger')}</td><td class="wrapcell">${escape(x.detail)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No syncs yet.</p>';
  const meta = `${pill(STATUS[a.status])}<span class="pname">${plat(a.platform)}${escape(PN[a.platform])}</span><span>· <a href="/admin/creators/${a.creator_id}">${escape(a.display_name)}</a>${a.removed_at ? ' · removed by creator' : ''}${a.activated_at ? ' · activated ' + short(a.activated_at) : ''} · ${ext(a.profile_url, 'Open profile')}</span>`;
  return shell(`@${a.handle}`, `${GLOSS}${h1(`@${escape(a.handle)}`, actions, meta)}${hero}
<section class="sect"><div class="sh"><h2>Posts</h2><span class="count">${a.posts.length}</span></div>${posts}</section>
<section class="sect"><div class="sh"><h2>Sync log</h2></div>${syncs}</section>`, 'accounts', csrf, ['/admin/accounts', 'Accounts']);
}

// Creator Settings: Connected accounts, with status in plain words.
const PLAIN = { pending: ['Waiting for review', 'outline', 'The team checks the handle is yours'], active: ['Connected', 'ok', 'We read its public posts and views'], suspended: ['Paused', 'danger', 'Paused by the team'] };
function creatorSection(list, csrf, opts = {}) {
  const base = opts.base || '';
  const add = opts.readonly ? '' : dlg('Add an account', 'Add a social account', `<form class="stack" action="${base}/hub/accounts" method="post">${hidden('csrf', csrf)}<div class="field"><label for="platform">Platform</label><select id="platform" name="platform" required>${PLATFORMS.map(p => `<option value="${p}">${PN[p]}</option>`).join('')}</select></div><div class="field"><label for="handle">Handle</label><input id="handle" name="handle" required maxlength="51" autocomplete="off" placeholder="@yourhandle"></div><p class="meta">The team checks the handle is yours before we read it.</p><button class="btn primary wide" type="submit">Add account</button></form>`, 'outline small');
  const remove = a => opts.readonly ? '' : a.used ? `<span data-tip="Used in a campaign, so it stays"><button class="btn ghost small" type="button" disabled>Remove</button></span>` : act(`${base}/hub/accounts/${a.id}/remove`, 'Remove', csrf, 'ghost small', `Remove @${a.handle}. Your past posts and earnings stay.`);
  const st = a => { const [t, v, tip] = PLAIN[a.status] || [a.status, '', '']; return `<span data-tip="${escape(tip)}">${pill(t, v)}</span>`; };
  return `<section class="sect" id="accounts"><div class="bhead"><h2 class="h18">Connected accounts</h2>${add}</div>${list.length ? `${GLOSS}<div class="table-wrap"><table class="setrows"><thead><tr><th scope="col">Account</th><th scope="col">Status</th><th scope="col" class="act">Added</th><th scope="col" class="act"><span class="sr">Actions</span></th></tr></thead><tbody>${list.map(a => `<tr><td class="trunc"><span class="pname">${plat(a.platform)}${escape(PN[a.platform])} @${escape(a.handle)}</span></td><td>${st(a)}</td><td class="act">${short(a.created_at)}</td><td class="act">${remove(a)}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="muted">No accounts yet. Add the account you post from. You need one on a campaign platform before you can submit.</p>'}</section>`;
}

module.exports = { list, detail, creatorSection };
