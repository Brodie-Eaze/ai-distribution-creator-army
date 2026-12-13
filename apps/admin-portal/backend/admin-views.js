const { sheet, userMenu, figTable, escape, hidden, money, moneyList, chart, salesTable, frame, icon, railLink, areaChart, chartCard, wordmark, emptyState, dlg, rpills, initials, tabBar, toolbar, tfoot, railGroup, KBD, copyLink } = require('../../../backend/lib/portal-views');
const { markdown, pname, funnel } = require('../../creator-portal/backend/hub-views');
const { platforms, types, REJECT_REASONS } = require('../../../backend/lib/hub');
const attention = new (require('node:async_hooks').AsyncLocalStorage)();

// Rail groups, Whop style: an untitled top group, then headed groups.
// Six places in the sidebar, Settings at the foot. Everything else is a tab inside its place.
const NAV = [['overview', '/admin', 'Home', 'home'], ['creators', '/admin/creators', 'Creators', 'users'], ['workshops', '/admin/workshops', 'Workshops', 'columns'],
  ['links', '/admin/link-templates', 'Links', 'link'], ['content', '/admin/content', 'Content', 'bolt'], ['payouts', '/admin/payouts', 'Payouts', 'wallet'], ['tasks', '/admin/tasks', 'Tasks', 'check'], ['preview', '/admin/preview', 'Preview', 'eye']];
const SETTINGS = ['settings', '/admin/connectors/integrations', 'Settings', 'settings'];
const SECTIONS = {
  creators: [['creators', '/admin/creators', 'Creators'], ['applications', '/admin/applications', 'Applications']],
  workshops: [['workshops', '/admin/workshops', 'Sessions'], ['funnels', '/admin/funnels', 'Funnels'], ['html-pages', '/admin/html-pages', 'HTML pages']],
  links: [['link-templates', '/admin/link-templates', 'Templates'], ['custom-values', '/admin/custom-values', 'Custom values'], ['attribution', '/admin/attribution', 'Attribution']],
  content: [['content', '/admin/content', 'Content kit'], ['lesson', '/admin/training', 'Training'], ['announcement', '/admin/announcements', 'Announcements'], ['campaigns', '/admin/campaigns', 'Campaigns']],
  payouts: [['payouts', '/admin/payouts', 'Payouts'], ['unattributed', '/admin/unattributed', 'Unattributed sales']],
  settings: [['connectors/integrations', '/admin/connectors/integrations', 'Apps'], ['workflows', '/admin/workflows', 'Workflows'], ['accounts', '/admin/accounts', 'Social accounts'], ['campaign-settings', '/admin/campaign-settings', 'Advanced']]
};
// Pages that live under another rail item.
const PARENT = { 'campaign-review': 'campaigns' };
const sectionOf = k => Object.keys(SECTIONS).find(g => SECTIONS[g].some(([x]) => x === (PARENT[k] || k)));
// One line under each list page's title saying what the page is for. Detail pages keep their own line.
const PURPOSE = { creators: 'Everyone posting for you and what each one needs next.', applications: 'People who want to join. Interview them, then approve or decline.',
  workshops: 'The live Zoom workshops creator links send people to.', funnels: 'Pages people pass through on the way to a workshop.', 'html-pages': 'Your own HTML pages, hosted here.',
  'link-templates': 'The links creators share. Change a template and every link built from it follows.', 'custom-values': 'Values your pages and links fill in, like the workshop date.',
  attribution: 'Which creator gets the credit for each sign-up and sale.', content: 'Posts and media creators can share from the app.', lesson: 'Short lessons creators see in the app.',
  announcement: 'Messages shown on every creator\'s home screen.', campaigns: 'Paid posting campaigns creators can join.', payouts: 'Commission owed to creators. You send the transfer, then record it here.',
  unattributed: 'Seat sales with no creator attached. Assign one so they get paid.', 'connectors/integrations': 'Connect the services this platform uses.', workflows: 'Steps that run on their own when something happens.',
  accounts: 'Creator social accounts connected for tracking.', 'campaign-settings': 'Campaign terms, limits and other settings you rarely change.', tasks: 'Approvals and jobs waiting on you.', preview: 'See the app the way a creator sees it.' };
// meta is a short provenance line, never prose.
const h1 = (title, actions = '', meta = '') => `<header class="ph"><div><h1>${title}</h1>${meta ? `<p class="meta">${meta}</p>` : ''}</div>${actions ? `<div class="phact">${actions}</div>` : ''}</header>`;
// Badge variants: done states get a check, bad states are destructive, waiting states are outline. Sentence case, no green.
const OK = new Set(['approved', 'paid', 'active', 'joined', 'ok', 'ready', 'connected', 'verified']);
const sentence = t => { const x = String(t ?? ''); return /^[a-z]/.test(x) ? x[0].toUpperCase() + x.slice(1).replace(/_/g, ' ') : x; };
// Status is plain words in one of three tones: white when normal, pink when it needs you, grey when inactive.
const NEED = new Set(['pending', 'waiting', 'applied', 'not set up', 'needs creator sign-in', 'no password', 'agreement pending', 'needs agreement', 'needs password', 'error', 'refused', 'overdue', 'budget spent', 'owner not confirmed']);
const OFF = new Set(['declined', 'cancelled', 'rejected', 'banned', 'suspended', 'draft', 'not active', 'off', 'hidden', 'paused', 'archived', 'not approved', 'on hold', 'reversed', 'refunded']);
const pill = (text, cls = '') => { const k = String(text).toLowerCase().replace(/_/g, ' ');
  const tone = cls === 'danger' || NEED.has(k) || k.startsWith('flagged') ? ' st-need' : cls === 'outline' && !OK.has(k) || OFF.has(k) ? ' st-off' : '';
  return `<span class="st${tone}">${escape(sentence(text))}</span>`; };
// Query string for a list page, dropping empty values.
const qs = (path, o) => { const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString(); return escape(path + (s ? '?' + s : '')); };
// Filter tabs above a table (shadcn TabsList), each with its row count.
const ftiles = items => `<nav class="seg" aria-label="Filter">${items.map(([href, label, n, on]) => `<a href="${href}"${on ? ' aria-current="true"' : ''}>${label}<span class="count">${n}</span></a>`).join('')}</nav>`;
const fmenu = (label, cur, list) => `<details class="fmenu"><summary class="fbtn${cur ? ' on' : ''}">${label}${cur ? ': ' + escape((list.find(([v]) => v === cur) || [])[1] || '') : ''}${icon('chev', 16)}</summary><nav class="pop" aria-label="${label}"><ol>${list.map(([v, t, href]) => `<li><a href="${href}"${v === cur ? ' aria-current="true"' : ''}>${t}</a></li>`).join('')}</ol></nav></details>`;
// First tab with something in it, unless the URL names one.
const tabOf = (p, list, counts = null) => list.includes(p.get('tab')) ? p.get('tab') : counts ? list.find((t, i) => counts[i] > 0) || list[0] : list[0];
// parent: [href, label] for a detail page, so the breadcrumb leads back to its list. Group names never repeat in it.
function shell(title, body, active, csrf, parent = null) {
  const count = attention.getStore()?.count || 0;
  const right = `<a class="btn ghost bellbtn" href="/admin#attention" aria-label="Needs attention${count ? ', ' + count + ' items' : ''}" data-tip="Needs attention">${icon('bell', 16)}${count ? `<span class="count">${count}</span>` : ''}</a>`;
  const group = sectionOf(active), items = group ? SECTIONS[group] : [], cur = items.find(([k]) => k === (PARENT[active] || active));
  const place = [...NAV, SETTINGS].find(([k]) => k === (group || active));
  const up = parent || (place && place[0] !== 'overview' && place[2] !== title ? [place[1], place[2]] : null);
  const crumbs = `<a href="/admin">Console</a>${up ? `<span aria-hidden="true">/</span><a href="${up[0]}">${escape(up[1])}</a>` : ''}<span aria-hidden="true">/</span><span aria-current="page">${escape(title)}</span>`;
  const foot = '', umenu = userMenu('Owner', 'AI Distribution', `<a class="mi" href="/admin/applications?tab=questions">Application questions</a><a class="mi" href="/admin/content#add">Add content</a><hr class="sep"><form action="/admin/logout" method="post">${hidden('csrf', csrf)}<button class="mi" type="submit">Sign out</button></form>`);
  const pages = [...NAV.map(([, h, t]) => [h, t, 'Pages']), ...Object.values(SECTIONS).flat().map(([, h, t]) => [h, t, 'Pages']), ['/admin/campaigns/new', 'New campaign', 'Actions'], ['/admin/content#add', 'Add content', 'Actions'], ['/admin/payouts.csv', 'Export pending payouts', 'Actions']];
  // List pages in a place get the place's tabs under their title. Detail pages keep their own tabs.
  const purposed = !parent && PURPOSE[active] && !/<header class="ph"><div><h1>.*?<\/h1><p class="meta">/.test(body) ? body.replace(/(<header class="ph"><div><h1>.*?<\/h1>)/, `$1<p class="purpose">${PURPOSE[active]}</p>`) : body;
  const withTabs = group && !parent && cur && !purposed.includes('class="utabs"') ? purposed.replace('</header>', '</header>' + tabBar(items, cur[0], place[2])) : purposed;
  const said = attention.getStore()?.said, withSaid = !said ? withTabs : withTabs.includes('</header>') ? withTabs.replace('</header>', `</header><p class="said" role="status">${escape(said)}</p>`) : `<p class="said" role="status">${escape(said)}</p>` + withTabs;
  const link = ([k, h, t, ic]) => railLink(h, t, ic, k === (group || active));
  const card = count ? `<div class="sbcard"><p class="sbct">Needs you</p><p class="sbcd">${count} thing${count === 1 ? '' : 's'} waiting for you.</p><a class="btn wide" href="/admin#attention-list">Open</a></div>` : '';
  return frame({ cls: 'admin', title: `${title} | AI Distribution console`, home: '/admin', sub: 'Creator Army', crumbs, right: right + umenu, foot, pages, search: '/admin/search.json',
    rail: NAV.map(link).join('') + `<div class="rail-end">${link(SETTINGS)}</div>`, railFoot: card, body: withSaid });
}
// Review tabs: campaign posts and the first three posts each creator sends.
const reviewTabs = () => '';
// Plain actions post straight away. Actions that need a confirm open a modal with the confirm box and the real button.
// Destructive confirms (end, ban, suspend, remove, delete, deactivate, revoke) get the destructive button, never the blue one.
const DESTRUCTIVE = /^(End|Ban|Suspend|Remove|Delete|Deactivate|Revoke|Withdraw)/;
const act = (href, label, csrf, cls = '', confirm = '') => confirm
  ? dlg(label, label, `<form class="stack" action="${href}" method="post">${hidden('csrf', csrf)}<label class="check"><input type="checkbox" name="confirm" required> ${escape(confirm)}</label><button class="btn ${DESTRUCTIVE.test(label) ? 'destructive' : 'primary'} wide" type="submit">${label}</button></form>`, cls)
  : `<form class="inline" action="${href}" method="post">${hidden('csrf', csrf)}<button class="btn ${cls}" type="submit">${label}</button></form>`;
const date = d => d ? escape(new Date(d).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })) : '';
// Table money: AUD shows as $0.00 (the column header names the currency); any other currency keeps its code.
const amt = (v, cur = 'aud') => escape(cur === 'aud' ? '$' + new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v / 100) : money(v, cur));
const moneyCell = m => { const out = Object.entries(m || {}).filter(([, v]) => v); return out.length ? out.sort(([a], [b]) => a.localeCompare(b)).map(([c, v]) => amt(v, c)).join('<br>') : '<span class="zero">$0.00</span>'; };

// Running total of AUD commission across the range, for the single-series balance chart.
// Change log: readable labels. Route-style rows ('campaigns/#/launch') are dropped when a readable row records the same change.
const LOG_LABEL = { 'campaign-settings/save': 'Campaign settings saved', 'content settings saved': 'Campaign settings saved', 'content terms approved': 'Campaign terms approved', 'campaign-settings/terms/approve': 'Campaign terms approved' };
const isRoute = a => /\//.test(a);
// Routes whose handler also writes a readable row: the route echo is dropped when its twin is within a few seconds.
const TWIN = { 'campaigns/#/launch': ['campaign launched'], 'campaigns/save': ['campaign created'], 'campaigns/#/save': ['campaign saved', 'campaign updated'], 'campaign-posts/#/approve': ['campaign post approve'], 'campaign-posts/#/reject': ['campaign post reject'], 'campaign-posts/#/ban': ['campaign post ban'], 'campaign-posts/#/views': ['snapshot owner entered'], 'content-accounts/#/verify': ['account verify'], 'campaign-settings/terms/approve': ['content terms approved'], 'campaign-settings/save': ['content settings saved'], 'connectors/manual/enable': ['connector enable'], 'connectors/manual/disable': ['connector disable'] };
const PAST = { activate: 'activated', suspend: 'suspended', verify: 'verified', approve: 'approved', reject: 'rejected', ban: 'banned', unban: 'unbanned', enable: 'enabled', disable: 'disabled', issue: 'issued', revoke: 'revoked', rotate: 'rotated', create: 'created', save: 'saved', delete: 'deleted', attach: 'attached', confirm: 'confirmed', ignore: 'ignored', remove: 'removed', resend: 'resent', launch: 'launched', pause: 'paused', resume: 'resumed', end: 'ended' };
const past = t => t.replace(/\b([a-z]+)$/, (w, v) => PAST[v] || w);
const logLabel = a => LOG_LABEL[a] || past(isRoute(a) ? sentence(a.split('/')[0].replace(/-/g, ' ')) + ': ' + a.split('/').slice(1).filter(x => x !== '#').join(' ').replace(/-/g, ' ') : sentence(a));
// A bare id takes its record type from the action, so the column never shows a lone number.
const KIND_OF = a => /^(account declared|content terms accepted|creator|post review|payout|commission)/.test(a) ? 'creator' : /^account/.test(a) ? 'account' : /^(campaign post|snapshot)/.test(a) ? 'post' : /^campaign/.test(a) ? 'campaign' : '';
const logTarget = (t, names = {}, action = '') => {
  if (/^\d+$/.test(String(t || '')) && KIND_OF(action)) t = KIND_OF(action) + ':' + t;
  const [kind, id] = String(t || '').split(/[: ]/);
  if (/^creator$/.test(kind) && id) return `<a href="/admin/creators/${escape(id)}">${escape(names.creators?.[id] || 'Creator ' + id)}</a>`;
  if (/^account$/.test(kind) && id) return `<a href="/admin/accounts/${escape(id)}">${escape(names.accounts?.[id] ? '@' + names.accounts[id] : 'Account ' + id)}</a>`;
  if (/^campaign$/.test(kind) && id) return `<a href="/admin/campaigns/${escape(id)}">${escape(names.campaigns?.[id] || 'Campaign ' + id)}</a>`;
  if (/^post$/.test(kind) && id) return `<a href="/admin/campaign-posts/${escape(id)}">Post ${escape(id)}</a>`;
  if (/^[0-9a-f]{16}$/.test(t)) return 'Terms v' + escape(t.slice(0, 4));
  return t ? escape(t) : '';
};
function changeLog(log, all = false, names = {}) {
  const near = (a, b) => Math.abs(+new Date(a.ts) - +new Date(b.ts)) < 5000;
  const rows = log.filter(l => !TWIN[l.action] || !log.some(o => TWIN[l.action].some(t => o.action.startsWith(t)) && near(o, l)));
  const shown = all ? rows : rows.slice(0, 10);
  return rows.length ? `<div class="table-wrap flat"><table><thead><tr><th>When</th><th>Change</th><th>Record</th></tr></thead><tbody>${shown.map(l => `<tr><td>${date(l.ts)}</td><td>${escape(logLabel(l.action))}</td><td>${logTarget(l.target, names, l.action)}</td></tr>`).join('')}</tbody></table></div>${!all && rows.length > 10 ? `<p class="hint"><a class="tlink" href="/admin?log=all#log">View all ${rows.length}</a></p>` : ''}` : emptyState('No changes yet', 'Every change made in the console is recorded here.');
}
function overview(o7, o30, top, log, csrf, x = { total: { clicks: 0, registrations: 0, attended: 0, partners: 0 }, daily: [], attention: [] }) {
  const dollars = v => '$' + new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v / 100);
  // One row per job, the row is the link; creators who need a nudge are grouped by reason.
  const row = (href, title, cta) => `<a class="irow" href="${href}"><span class="itext">${title}</span><span class="istate">${cta}</span></a>`;
  const REASON = [['agreement not accepted', 'agreement', 'yet to sign the agreement'], ['no password set', 'nopassword', 'without a password'], ['no clicks yet', '', 'with no clicks yet'], ['no clicks in 7 days', '', 'with no clicks in 7 days']];
  const nudges = REASON.map(([why, st, text]) => [st, text, x.attention.filter(c => c.why.includes(why)).length]).filter(([, , n]) => n)
    // Agreement and password nudges really email the creators (a fresh welcome with new links); the rest just open the list.
    .map(([st, text, n]) => st ? `<div class="irow"><span class="itext">${n} creator${n === 1 ? '' : 's'} ${text}</span>${act(`/admin/creators/nudge/${st}`, 'Send reminder', csrf, 'ghost small', `Email ${n === 1 ? 'this creator' : 'these ' + n + ' creators'} a fresh welcome with new sign-in and agreement links. Their old links stop working.`)}</div>`
      : row('/admin/creators', `${n} creator${n === 1 ? '' : 's'} ${text}`, 'View'));
  const attention = [
    ...(x.tasks ? [row('/admin/tasks', `${x.tasks} open task${x.tasks === 1 ? '' : 's'} and approval items`, 'Open')] : []),
    ...(x.alerts || []).map(a => `<div class="irow"><span class="itext">${escape(a.text)}</span>${act(`/admin/tasks/${a.id}/read-alert`, 'Mark read', csrf, 'ghost small')}</div>`),
    ...(x.content || []).map(([href, title]) => row(href, title, 'Open')), ...(x.sync ? [row('/admin/queues', `${x.sync} record${x.sync === 1 ? '' : 's'} not sent to GHL`, 'Review and resend')] : []), ...nudges];
  // Today: one row per thing waiting on the owner, oldest first. Each row has the one button that finishes it; the row leaves when it is done.
  const td = x.today || { apps: [], payouts: [], sales: [], stuck: [] }, nm = a => escape([a.data?.first_name, a.data?.last_name].filter(Boolean).join(' ') || a.data?.name || 'Applicant');
  // Needs you: grouped by kind, oldest first inside each group. Every row is a link to the place that finishes it.
  const irow = (href, text, state, when, need = false) => ({ when: +new Date(when || 0), html: `<a class="irow" href="${href}"><span class="itext">${text}</span><span class="istate${need ? ' need' : ''}">${state}</span>${when ? `<span class="iwhen" title="${escape(new Date(when).toLocaleString('en-AU'))}">${ago(when)}</span>` : ''}</a>` });
  const sorted = list => list.sort((a, b) => a.when - b.when).map(r => r.html).join('');
  const people = sorted([
    ...td.apps.filter(a => !a.interview_status).map(a => irow(`/admin/applications/${a.id}`, nm(a), 'New', a.created_at, true)),
    ...td.apps.filter(a => a.interview_status === 'done').map(a => irow(`/admin/applications/${a.id}`, nm(a), 'Decide', a.interview_updated_at, true)),
    ...td.apps.filter(a => a.interview_status === 'booked').map(a => irow(`/admin/applications/${a.id}`, nm(a), 'Interview booked', a.interview_updated_at)),
    ...td.apps.filter(a => a.interview_status === 'no_show').map(a => irow(`/admin/applications/${a.id}`, nm(a), 'No show', a.interview_updated_at, true)),
    ...td.apps.filter(a => a.interview_status === 'link_sent').map(a => irow(`/admin/applications/${a.id}`, nm(a), 'Link sent', a.interview_updated_at))]);
  const money = sorted([
    ...td.payouts.map(r => irow(`/admin/creators/${r.creator_id}`, `${escape(x.names?.creators?.[String(r.creator_id)] || 'A creator')} asked for ${dollars(Number(r.amount_cents))}`, 'Pay', r.requested_at, true)),
    ...td.sales.map(p => irow('/admin/unattributed', `${dollars(Number(p.gross))} sale with no creator`, 'Assign', p.ts, true))]);
  const group = (label, n, body, all = '') => body ? `<div class="igroup"><div class="ihead"><span>${label}</span><span class="icount">${n}</span>${all}</div>${body}</div>` : '';
  const nApps = td.apps.length, nMoney = td.payouts.length + td.sales.length, nOther = attention.length;
  const total = nApps + nMoney + nOther;
  const todayList = total ? group('Applications', nApps, people, `<a class="iall" href="/admin/applications">All</a>`) + group('Money', nMoney, money, `<a class="iall" href="/admin/payouts">Payouts</a>`) + group('Creators and setup', nOther, attention.join(''))
    : '<p class="iempty">Nothing needs you right now. New applications, interviews, sales and payout requests land here.</p>';
  // Home is the creator scoreboard: what the army produced in the range, who produced it, what just happened, what needs you.
  const range = ['7', '30', '90', '365'].includes(String(x.range)) ? String(x.range) : '30', rangeName = range === '365' ? 'Last 12 months' : `Last ${range} days`;
  const t = x.total, n = v => new Intl.NumberFormat('en-AU').format(v), pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '';
  const plural = (v, one, many = one + 's') => `${n(v)} ${v === 1 ? one : many}`;
  const board = (x.board || []).slice().sort((p, q) => q.m.partners - p.m.partners || q.m.registrations - p.m.registrations || q.m.clicks - p.m.clicks);
  const crow = (r, k) => `<tr><td class="num" data-sort="${k + 1}">${k + 1}</td><td><span class="av24" aria-hidden="true">${initials(r.display_name)}</span><a href="/admin/creators/${r.id}">${escape(r.display_name)}</a></td><td class="num">${n(r.m.clicks)}</td><td class="num">${n(r.m.registrations)}</td><td class="num">${n(r.m.attended)}</td><td class="num">${n(r.m.partners)}</td><td class="num" data-sort="${r.m.clicks ? r.m.registrations / r.m.clicks : -1}">${pct(r.m.registrations, r.m.clicks) || '<span class="muted">-</span>'}</td></tr>`;
  const creatorsTable = board.length ? `<div class="table-wrap lwrap"><table class="ltable"><thead><tr><th class="num">#</th><th>Creator</th><th class="num">Clicks</th><th class="num">Sign-ups</th><th class="num">Attended</th><th class="num">Partners</th><th class="num">Click to sign-up</th></tr></thead><tbody>${board.map(crow).join('')}</tbody></table></div>`
    : `<p class="lempty">No active creators yet. Add one, or approve an application.</p>`;
  const tabs = [['signups', 'Sign-ups'], ['sales', 'Sales']], tab = tabs.some(([k]) => k === x.tab) ? x.tab : 'signups';
  const a = x.activity || { commissions: [], signups: [], names: {} }, who = r => escape(a.names[String(r.creator_id)] || 'Creator');
  const list = tab === 'sales' ? a.commissions : a.signups;
  const STATE = { pending: ['wait', 'Pending'], paid: ['tick', 'Paid'], reversed: ['cross', 'Refunded'], clawback_owed: ['cross', 'Owed back'], attended: ['tick', 'Attended'], registered: ['wait', 'Registered'] };
  const st = k => { const [ic, lbl] = STATE[k] || ['wait', k]; return `<span class="lst lst-${ic}">${escape(lbl)}</span>`; };
  const PER = 10, pages = Math.max(1, Math.ceil(list.length / PER)), pg = Math.min(pages, Math.max(1, +x.page || 1)), shown = list.slice((pg - 1) * PER, pg * PER);
  const pl = p => `/admin?activity=${tab}&amp;range=${range}&amp;page=${p}`;
  const pager = pages > 1 ? `<nav class="lpager" aria-label="Pages"><a href="${pl(Math.max(1, pg - 1))}" aria-label="Previous page">‹</a>${Array.from({ length: pages }, (_, k) => k + 1).map(p => `<a href="${pl(p)}"${p === pg ? ' aria-current="page"' : ''}>${p}</a>`).join('')}<a href="${pl(Math.min(pages, pg + 1))}" aria-label="Next page">›</a></nav>` : '';
  const when = r => `<td data-sort="${new Date(r.ts).getTime()}">${date(r.ts)}</td>`;
  const rows = tab === 'sales' ? shown.map(r => `<tr><td>${who(r)}</td><td>Partner seat sold</td>${when(r)}<td class="num">${dollars(Number(r.amount))}</td><td class="end">${st(r.status)}</td></tr>`)
    : shown.map(r => `<tr><td>${who(r)}</td><td>Workshop sign-up</td>${when(r)}<td class="end">${st(r.attended_at ? 'attended' : 'registered')}</td></tr>`);
  const head = tab === 'sales' ? '<th>Creator</th><th>Event</th><th>Date</th><th class="num">Commission</th><th class="end">Status</th>' : '<th>Creator</th><th>Event</th><th>Date</th><th class="end">Status</th>';
  const empty = tab === 'sales' ? 'No sales yet. A sale shows here when someone a creator sent buys a partner seat.' : 'No workshop sign-ups yet. They show here as people register through a creator link.';
  const nudged = x.nudged ? `<p class="lnote2" role="status">Reminder sent to ${plural(x.nudged, 'creator')}.</p>` : '';
  const pc = (a, b) => b ? ` <span class="fpct">${Math.round(a / b * 100)}%</span>` : '';
  const funnel = `<ol class="funnel"><li><b>${n(t.clicks)}</b> clicks</li><li><b>${n(t.registrations)}</b> sign-ups${pc(t.registrations, t.clicks)}</li><li><b>${n(t.attended)}</b> attended${pc(t.attended, t.registrations)}</li><li><b>${n(t.partners)}</b> partners${pc(t.partners, t.attended || t.registrations)}</li></ol>`;
  return shell('Home', `<header class="ph"><div><h1>Home</h1><p class="purpose">What needs you, and how your creators are doing.</p></div><div class="phact">${rpills('/admin', range, [['7', '7D'], ['30', '30D'], ['90', '90D'], ['365', '1Y']])}</div></header>${nudged}
<div class="home"><div class="hmain">
<section class="hero" data-live><p class="hlabel">Partners, ${rangeName.toLowerCase()}</p><p class="hbig">${n(t.partners)}</p>${funnel}<p class="hnote">${plural(board.length, 'active creator')}</p></section>
<section class="hsec"><h2>Clicks and sign-ups</h2>${areaChart(x.daily, `Clicks and sign-ups, ${rangeName.toLowerCase()}`)}</section>
<section class="hsec"><div class="lhead"><h2>Creators</h2><a class="tlink" href="/admin/creators">All creators</a></div>${creatorsTable}</section>
<section class="hsec"><div class="lhead"><h2>Recent activity</h2><nav class="lseg">${tabs.map(([k, lbl]) => `<a href="/admin?activity=${k}&amp;range=${range}"${k === tab ? ' aria-current="page"' : ''}>${lbl}</a>`).join('')}</nav></div>${rows.length ? `<div class="table-wrap lwrap"><table class="ltable"><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table></div>${pager}` : `<p class="lempty">${empty}</p>`}</section>
${x.logAll ? `<section class="hsec" id="log"><h2>Change log</h2>${changeLog(log, true, x.names)}</section>` : '<p class="lfoot"><a class="tlink" href="/admin?log=all#log">Change log</a></p>'}
</div><aside class="hside"><section class="inbox" id="attention-list"><div class="ibar"><h2>Needs you</h2><span class="icount">${total}</span></div>${todayList}</section></aside></div>`, 'overview', csrf);
}
const ASHOW = { open: ['Waiting and interviewing', a => a.status === 'pending'], waiting: ['Waiting', a => a.status === 'pending' && !a.interview_status], interviewing: ['Interviewing', a => a.status === 'pending' && !!a.interview_status], approved: ['Approved', a => a.status === 'approved'], declined: ['Declined', a => a.status === 'declined'], all: ['Everyone', () => true] };
function applications(list, csrf, questions = [], p = new URLSearchParams()) {
  const u = o => qs('/admin/applications', o);
  const qbtn = on => `<a class="btn ghost${on ? ' on' : ''}" href="${u(on ? {} : { tab: 'questions' })}">${on ? 'Back to applications' : 'Apply form questions'}</a>`;
  if (p.get('tab') === 'questions') {
    const addQ = dlg(`Add question`, 'Add a question', `<form class="stack" action="/admin/questions/save" method="post">${hidden('csrf', csrf)}<div class="field"><label for="q-label">Question</label><input id="q-label" name="label" maxlength="200" required></div><label class="check"><input type="checkbox" name="required"> Required</label><button class="btn primary wide" type="submit">Add question</button></form>`, 'primary');
    return shell('Applications', `${h1('Apply form questions', qbtn(true))}<div class="toolbar"><span class="meta">Asked after the standard fields</span><span class="push">${addQ}</span></div>${questions.length ? `<div class="lcard">${questions.map(q => `<div class="lrow"><span class="ltext"><b>${escape(q.label)}</b><span class="meta">${q.required ? 'Required' : 'Optional'}</span></span>${act(`/admin/questions/${q.id}/delete`, 'Remove', csrf, 'ghost', 'Remove this question from the apply form')}</div>`).join('')}</div>` : emptyState('No extra questions', 'Add one and it shows on the apply form after the standard fields.', '', 'envelope')}`, 'applications', csrf);
  }
  const show = ASHOW[p.get('show')] ? p.get('show') : p.get('tab') === 'decided' ? 'all' : 'open';
  const q = String(p.get('q') || '').trim().toLowerCase().slice(0, 80);
  const shown = list.filter(ASHOW[show][1]).filter(a => !q || `${a.data.first_name} ${a.data.last_name} ${a.data.email} ${a.data.niche || ''}`.toLowerCase().includes(q));
  const decline = a => dlg('Decline', `Decline ${escape(a.data.first_name)}`, `<form class="stack" action="/admin/applications/${a.id}/decline" method="post">${hidden('csrf', csrf)}<div class="field"><label for="reason-${a.id}">Reason for declining</label><input id="reason-${a.id}" name="reason" required maxlength="500"></div><button class="btn primary wide" type="submit">Decline</button></form>`, 'sm');
  const state = a => a.status === 'approved' ? 'Approved' : a.status === 'declined' ? 'Declined' : a.interview_status ? IV[a.interview_status] : 'Waiting';
  const row = a => `<tr data-href="/admin/applications/${a.id}"><td><a class="cname" href="/admin/applications/${a.id}">${escape(a.data.first_name)} ${escape(a.data.last_name)}</a>${a.data.niche ? `<span class="sub">${escape(a.data.niche)}</span>` : ''}</td><td class="socials">${(a.data.platforms || []).map(x => `${escape(x.name)} <span class="meta">${escape(x.audience || '')}</span>`).join('<br>')}</td><td class="num">${(a.data.portfolio || []).length || ''}</td><td class="stage s-${state(a).split(' ')[0].toLowerCase()}">${state(a)}${a.decline_reason ? `<span class="sub">${escape(a.decline_reason)}</span>` : ''}</td><td title="${date(a.created_at)}"><span class="lastwrap">${ago(a.created_at)}${a.status === 'pending' ? `<span class="racts">${act(`/admin/applications/${a.id}/approve`, 'Approve', csrf, 'sm')}${decline(a)}</span>` : ''}</span></td></tr>`;
  const search = `<form class="searchbar" action="/admin/applications" method="get" role="search">${icon('search', 16)}<input name="q" type="search" value="${escape(q)}" placeholder="Search applicants" aria-label="Search applicants">${hidden('show', show)}</form>`;
  const empty = q ? 'No applicants match that search.' : show === 'open' ? 'Nothing waiting. New applications from the apply form land here.' : 'Nobody here.';
  return shell('Applications', `${h1('Applications', qbtn(false))}<div class="ptools">${search}${showMenu('/admin/applications', show, ASHOW, { q })}<span class="pcount">${shown.length} ${shown.length === 1 ? 'applicant' : 'applicants'}</span></div>
<section class="sect"><div class="table-wrap"><table class="ptable"><thead><tr><th>Applicant</th><th>Socials</th><th class="num">Portfolio</th><th>Interview</th><th>Applied</th></tr></thead><tbody>${shown.map(row).join('') || `<tr><td colspan="5" class="lempty">${empty}</td></tr>`}</tbody></table></div></section>`, 'applications', csrf);
}
const IV = { link_sent: 'Link sent', booked: 'Booked', done: 'Interviewed', no_show: 'No show' };
function interview(a, d, csrf, url) {
  const back = `/admin/applications/${a.id}`;
  const setUrl = `<form class="ivurl" action="/admin/settings/interview-url" method="post">${hidden('csrf', csrf)}${hidden('back', back)}<div class="field"><label for="iv-url">Your interview booking link</label><input id="iv-url" name="url" type="url" required placeholder="https://" value="${escape(url)}"></div><button class="btn" type="submit">Save link</button></form>`;
  if (!url) return `<p class="meta">Add the calendar link applicants use to book an interview. It is saved once and used for every application.</p>${setUrl}`;
  const subject = encodeURIComponent('Your AI Distribution creator interview');
  const body = encodeURIComponent(`Hi ${d.first_name},\n\nThanks for applying to the AI Distribution Creator Army. We'd like to meet you. Pick a time that suits you here:\n\n${url}\n\nTalk soon.`);
  const step = s => `<form action="/admin/applications/${a.id}/interview" method="post">${hidden('csrf', csrf)}${hidden('status', s)}<button class="btn${a.interview_status === s ? ' primary' : ''}" type="submit"${a.interview_status === s ? ' aria-pressed="true"' : ''}>${IV[s]}</button></form>`;
  return `<div class="toolbar ivbar"><a class="btn primary" href="mailto:${escape(d.email)}?subject=${subject}&amp;body=${body}">Email interview link</a>${['link_sent', 'booked', 'done', 'no_show'].map(step).join('')}</div>
<p class="meta">${a.interview_status ? `${IV[a.interview_status]} · updated ${date(a.interview_updated_at)}` : 'Not started'}</p>
<form class="stack" action="/admin/applications/${a.id}/interview" method="post">${hidden('csrf', csrf)}<div class="field"><label for="iv-notes">Interview notes</label><textarea id="iv-notes" name="notes" rows="6" maxlength="5000" placeholder="Only admins see these">${escape(a.interview_notes || '')}</textarea></div><button class="btn" type="submit">Save notes</button></form>
<details class="ivchange"><summary>Change booking link</summary>${setUrl}</details>`;
}
// The eight stages every creator goes through. The bar shows where this person is; "next" says what moves them on, with the one button that does it.
const STAGES = ['Applied', 'Interview', 'Approved', 'Onboarding', 'Posting', 'Sign-ups', 'Partner', 'Paid'];
const journey = (at, next, button = '', stopped = '') => `<section class="journey" aria-label="Journey"><ol>${STAGES.map((st, i) => `<li class="${i < at ? 'done' : i === at && !stopped ? 'now' : ''}"${i === at ? ' aria-current="step"' : ''}>${st}</li>`).join('')}</ol><div class="jnext"><p>${stopped || next}</p>${button}</div></section>`;
const post = (href, label, csrf, fields = {}, cls = 'primary') => `<form action="${href}" method="post">${hidden('csrf', csrf)}${Object.entries(fields).map(([k, v]) => hidden(k, v)).join('')}<button class="btn ${cls}" type="submit">${label}</button></form>`;
// After approve or reissue: the creator's invite links, said plainly, with where to go next. Links are shown once (only hashes are kept).
function issued(csrf, p) {
  const row = (id, label, v) => `<div class="field"><label for="${id}">${label}</label><div class="copyrow"><input id="${id}" value="${escape(v)}" readonly><button class="btn" type="button" data-copy="${id}">Copy</button><a class="btn ghost" href="${escape(v)}" target="_blank" rel="noopener noreferrer">Open</a></div></div>`;
  const said = p.sent ? 'Approved. The welcome email with their portal invite was sent. Next: they set a password and finish their profile.'
    : 'Approved. The welcome email is not connected, so nothing was sent. Copy their invite link below and send it to them yourself.';
  return shell('Approved', `${h1('Creator approved')}<p class="said" role="status">${said}</p>
<section class="sect"><p class="meta">These private links are shown once. Reissue from their profile if they are lost.</p>${row('i-start', 'Portal invite (set password and profile)', p.onboarding_url)}${row('i-dash', 'Their dashboard', p.dashboard_url)}${row('i-link', 'Their tracked workshop link', p.link)}</section>
<div class="toolbar"><a class="btn primary" href="/admin/creators/${p.creatorId}">Open their profile</a><a class="btn" href="/admin/applications">Back to applications</a></div>`, 'applications', csrf);
}
// One application on one page: contact, socials, portfolio thumbnails, answers, decision.
function application(a, csrf, interviewUrl = '') {
  const d = a.data, name = `${d.first_name} ${d.last_name}`;
  const row = (k, v) => v ? `<div class="lrow"><span class="ltext"><b>${k}</b><span>${v}</span></span></div>` : '';
  const ext = /^https?:\/\//;
  const linkList = s => String(s || '').split('\n').filter(x => ext.test(x)).map(x => `<a href="${escape(x)}" target="_blank" rel="noopener noreferrer">${escape(x)}</a>`).join('<br>');
  const tile = n => /\.(mp4|mov)$/.test(n)
    ? `<a class="ptile-v" href="/admin/portfolio/${n}" target="_blank" rel="noopener"><video src="/admin/portfolio/${n}#t=0.1" muted playsinline preload="metadata" aria-label="Portfolio video"></video><span>Play</span></a>`
    : `<a href="/admin/portfolio/${n}" target="_blank" rel="noopener"><img src="/admin/portfolio/${n}" alt="Portfolio image" loading="lazy"></a>`;
  const decline = dlg('Decline', `Decline ${escape(d.first_name)}`, `<form class="stack" action="/admin/applications/${a.id}/decline" method="post">${hidden('csrf', csrf)}<div class="field"><label for="reason-${a.id}">Reason for declining</label><input id="reason-${a.id}" name="reason" required maxlength="500"></div><button class="btn primary wide" type="submit">Decline</button></form>`);
  const ivpost = st => post(`/admin/applications/${a.id}/interview`, st === 'booked' ? 'Mark booked' : 'Mark interviewed', csrf, { status: st });
  const mail = label => interviewUrl ? `<a class="btn primary" data-after="ivsent-${a.id}" href="mailto:${escape(d.email)}?subject=${encodeURIComponent('Your AI Distribution creator interview')}&amp;body=${encodeURIComponent(`Hi ${d.first_name},\n\nThanks for applying to the AI Distribution Creator Army. We'd like to meet you. Pick a time that suits you here:\n\n${interviewUrl}\n\nTalk soon.`)}">${label}</a><form id="ivsent-${a.id}" action="/admin/applications/${a.id}/interview" method="post" hidden>${hidden('csrf', csrf)}${hidden('status', 'link_sent')}</form>` : '<a class="btn primary" href="#interview">Add your booking link</a>';
  const iv = a.interview_status, bar = a.status === 'approved' ? journey(3, `Approved. Their onboarding is on their creator profile.`, `<a class="btn primary" href="/admin/creators?q=${encodeURIComponent(d.first_name)}">Open their profile</a>`)
    : a.status === 'declined' ? journey(iv ? 1 : 0, '', '', `Declined${a.decline_reason ? ': ' + escape(a.decline_reason) : '.'}`)
    : !iv ? journey(0, interviewUrl ? 'Next: email them your interview booking link.' : 'Next: add the calendar link applicants book interviews with.', mail('Email interview link'))
    : iv === 'link_sent' ? journey(1, 'Link sent. Next: mark it booked once they pick a time.', ivpost('booked'))
    : iv === 'booked' ? journey(1, 'Interview booked. Next: after the call, mark it done and add your notes.', ivpost('done'))
    : iv === 'no_show' ? journey(1, 'They missed the interview. Send the link again, or decline below.', mail('Email the link again'))
    : journey(1, 'Interviewed. Next: approve them, or decline below.', act(`/admin/applications/${a.id}/approve`, 'Approve', csrf, 'primary'));
  const decide = a.status === 'pending' ? `<div class="toolbar">${act(`/admin/applications/${a.id}/approve`, 'Approve', csrf, 'primary')}${decline}</div>` : `<p>${a.status === 'approved' ? 'Approved' : 'Declined'}${a.decline_reason ? ` <span class="meta">${escape(a.decline_reason)}</span>` : ''}</p>`;
  return shell(name, `${h1(escape(name))}${bar}
<section class="lpanel"><h2>Contact</h2>${row('Email', escape(d.email))}${row('Mobile', escape(d.phone))}${row('Based', escape(d.location || ''))}${row('Applied', date(a.created_at))}</section>
<section class="lpanel"><h2>Socials</h2>${d.platforms.map(p => row(escape(p.name), `<a href="${escape(p.link)}" target="_blank" rel="noopener noreferrer">${escape(p.link)}</a> <span class="meta">${escape(p.audience)}</span>`)).join('')}</section>
<section class="lpanel"><h2>Portfolio</h2>${(d.portfolio || []).length ? `<div class="pgrid">${d.portfolio.map(tile).join('')}</div>` : '<p class="lempty">No files uploaded.</p>'}${row('Best posts', linkList(d.best_posts))}${row('Media kit', d.media_kit && ext.test(d.media_kit) ? linkList(d.media_kit) : '')}</section>
<section class="lpanel"><h2>About them</h2>${row('Content about', escape(d.niche || ''))}${row('Audience', escape(d.audience || ''))}${row('Posts', escape(d.post_frequency || ''))}${row('On camera', escape(d.on_camera || ''))}${row('Brand work', escape(d.brand_work || ''))}${row('Why us', escape(d.why || ''))}${(d.answers || []).map(x => row(escape(x.question), escape(x.answer))).join('')}</section>
<section class="lpanel" id="interview"><h2>Interview</h2>${interview(a, d, csrf, interviewUrl)}</section>
<section class="lpanel"><h2>Decision</h2>${decide}</section>`, 'applications', csrf, ['/admin/applications', 'Applications']);
}
// Relative time: "2h ago", "3d ago"; full date sits in the title.
const ago = d => { if (!d) return ''; const s = (Date.now() - new Date(d)) / 1000;
  return s < 60 ? 'Just now' : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : s < 86400 * 30 ? `${Math.floor(s / 86400)}d ago` : new Date(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Brisbane' }); };
const stageOf = c => c.status !== 'active' ? 'Paused' : !c.agreement_accepted_at ? 'Needs agreement' : !c.password_hash ? 'Needs password' : 'Active';
const SHOW = { current: ['Active and onboarding', c => c.status === 'active'], onboarding: ['Onboarding', c => c.status === 'active' && stageOf(c) !== 'Active'], paused: ['Paused', c => c.status !== 'active'], all: ['Everyone', () => true] };
// Creators and Applications share one tab row; the waiting count is the only number in it.
const peopleTabs = (cur, waiting) => `<nav class="utabs ptabs" aria-label="Creators and applications"><a href="/admin/creators"${cur === 'creators' ? ' aria-current="page"' : ''}>Creators</a><a href="/admin/applications"${cur === 'applications' ? ' aria-current="page"' : ''}>Applications${waiting ? ` <b>${waiting}</b>` : ''}</a></nav>`;
const showMenu = (base, key, opts, keep) => `<details class="menu showmenu"><summary class="btn">Show: ${escape(opts[key][0])}</summary><div class="pop">${Object.entries(opts).map(([k, [label]]) => `<a href="${qs(base, { ...keep, show: k })}"${k === key ? ' aria-current="true"' : ''}>${escape(label)}</a>`).join('')}</div></details>`;
function creators(list, q, sort, dir, csrf, p = new URLSearchParams(), deletionQueue = '', waiting = 0) {
  const show = SHOW[p.get('show')] ? p.get('show') : 'current', shown = list.filter(SHOW[show][1]);
  const owed = c => Object.values(c.metrics.money).reduce((t, v) => t + Number(v.pending || 0), 0);
  const back = c => Object.entries(c.metrics.money).filter(([, v]) => v.clawback_owed);
  const owing = shown.some(c => owed(c) > 0 || back(c).length);
  const cols = [['display_name', 'Creator'], ['stage', 'Stage'], ['clicks', 'Clicks'], ['registrations', 'Sign-ups'], ['partners', 'Partners'], ...(owing ? [['pending', 'Owed']] : []), ['last', 'Last active']];
  const link = k => qs('/admin/creators', { q, show, sort: k, dir: sort === k && dir === 'desc' ? 'asc' : 'desc' });
  const head = ([k, t]) => `<th class="${['display_name', 'stage', 'last'].includes(k) ? '' : 'num'}"${sort === k ? ` aria-sort="${dir === 'desc' ? 'descending' : 'ascending'}"` : ''}><a href="${link(k)}">${t}${sort === k ? (dir === 'desc' ? ' ↓' : ' ↑') : ''}</a></th>`;
  const search = `<form class="searchbar" action="/admin/creators" method="get" role="search">${icon('search', 16)}<input name="q" type="search" value="${escape(q)}" placeholder="Search creators" aria-label="Search creators">${hidden('show', show)}</form>`;
  const f = (id, label, type = 'text', extra = '') => `<div class="field"><label for="${id}">${label}</label><input id="${id}" name="${id}" type="${type}" required${extra}></div>`;
  const add = sheet('Add creator', 'Add creator', `<form class="stack itemform" action="/admin/creators/add" method="post">${hidden('csrf', csrf)}<div class="two">${f('first_name', 'First name', 'text', ' maxlength="80"')}${f('last_name', 'Last name', 'text', ' maxlength="80"')}</div>${f('email', 'Email', 'email', ' maxlength="200"')}${f('phone', 'Phone', 'tel', ' maxlength="40"')}<div class="field"><label for="platform">Main platform</label><select id="platform" name="platform">${['Instagram', 'TikTok', 'YouTube', 'Facebook', 'LinkedIn', 'X'].map(x => `<option>${x}</option>`).join('')}</select></div>${f('link', 'Profile link', 'url', ' placeholder="https://"')}<button class="btn primary end" type="submit">Add creator</button></form>`, 'primary');
  const mi = (v, label) => `<button class="mi" type="submit" form="bulk" name="one" value="${v}">${label}</button>`;
  const rowActs = c => `<details class="menu racts"><summary class="btn sm">Actions</summary><div class="pop"><button class="mi" type="button" data-copylink="${escape(c.code)}">Copy link</button>${c.status === 'active' ? `${stageOf(c) !== 'Active' ? mi(`remind:${c.id}`, 'Send reminder') : ''}${mi(`pause:${c.id}`, 'Pause')}` : mi(`resume:${c.id}`, 'Resume')}</div></details>`;
  const row = c => { const o = owed(c), cur = Object.keys(c.metrics.money)[0] || 'aud';
    return `<tr data-href="/admin/creators/${c.id}"><td class="sel"><input type="checkbox" data-id="${c.id}" aria-label="Select ${escape(c.display_name)}"></td><td><a class="cname" href="/admin/creators/${c.id}">${escape(c.display_name)}</a></td><td class="stage s-${stageOf(c).split(' ')[0].toLowerCase()}">${stageOf(c)}</td><td class="num">${c.metrics.clicks || ''}</td><td class="num">${c.metrics.registrations || ''}</td><td class="num">${c.metrics.partners || ''}</td>${owing ? `<td class="num">${o > 0 ? amt(o, cur) : ''}${back(c).length ? `<span class="sub">${back(c).map(([k, v]) => amt(v.clawback_owed, k)).join(', ')} owed back</span>` : ''}</td>` : ''}<td title="${c.last ? date(c.last) : ''}"><span class="lastwrap">${c.last ? ago(c.last) : '<span class="zero">Never</span>'}${rowActs(c)}</span></td></tr>`; };
  const bulk = `<form id="bulk" class="bulkbar" action="/admin/creators/bulk" method="post" hidden>${hidden('csrf', csrf)}<input type="hidden" name="ids"><span class="bcount">0 selected</span><button class="btn sm" name="action" value="remind">Send reminder</button><button class="btn sm" name="action" value="pause">Pause</button><button class="btn sm" name="action" value="resume">Resume</button></form>`;
  const empty = q ? 'No creators match that search.' : show === 'current' ? 'No active creators yet. Approve an application to add one.' : 'Nobody here.';
  return shell('Creators', `${h1('Creators', add)}${deletionQueue}<div class="ptools">${search}${showMenu('/admin/creators', show, SHOW, { q })}<span class="pcount">${shown.length} ${shown.length === 1 ? 'creator' : 'creators'}</span></div>${bulk}
<section class="sect"><div class="table-wrap"><table class="ptable"><thead><tr><th class="sel"><input type="checkbox" data-selall aria-label="Select all"></th>${cols.map(head).join('')}</tr></thead><tbody>${shown.map(row).join('') || `<tr><td colspan="${cols.length + 1}" class="lempty">${empty}</td></tr>`}</tbody></table></div></section>`, 'creators', csrf);
}
function creator(c, note, data, csrf, env, posts = { total: 0, week: 0, streak: 0 }, earn = null, p = new URLSearchParams()) {
  const id = c.id, m = data.current, tab = tabOf(p, ['overview', 'links', 'payouts', 'settings']), u = t => `/admin/creators/${id}${t === 'overview' ? '' : '?tab=' + t}`;
  const links = data.links.filter(l => l.campaign).map(l => `<tr><td>${escape(l.label)}</td><td>${escape(pname[l.source] || l.source)}</td><td class="num">${l.clicks}</td><td class="num">${l.registrations}</td><td>${pill(l.archived_at ? 'Archived' : 'Active')}</td><td class="acts">${act(`/admin/creators/${id}/links/${l.id}/${l.archived_at ? 'restore' : 'archive'}`, l.archived_at ? 'Restore' : 'Archive', csrf)}</td></tr>`).join('');
  // Whop settings list: one row per setting, edits open in a modal with a single Save.
  const row = (ic, title, value, edit) => `<div class="lrow"><span class="ltext"><b>${title}</b><span class="meta">${value}</span></span>${edit}</div>`;
  const edit = (title, form) => sheet(`Edit`, title, form, 'ghost');
  const nameForm = `<form class="stack" action="/admin/creators/${id}/name" method="post">${hidden('csrf', csrf)}<div class="field"><label for="c-name">Display name</label><input id="c-name" name="display_name" value="${escape(c.display_name)}" maxlength="60" required></div><button class="btn primary wide" type="submit">Save</button></form>`;
  const rateForm = `<form class="stack" action="/admin/creators/${id}/rate" method="post">${hidden('csrf', csrf)}<div class="field"><label for="c-rate">Commission rate in percent</label><input id="c-rate" name="rate" inputmode="decimal" maxlength="5" placeholder="5" value="${c.commission_rate_bp == null ? '' : escape(c.commission_rate_bp / 100)}"></div><p class="hint">0 to 90. Empty means the standard 5%. Applies to new commissions only.</p><button class="btn primary wide" type="submit">Save</button></form>`;
  const noteForm = `<form class="stack" action="/admin/creators/${id}/note" method="post">${hidden('csrf', csrf)}<div class="field"><label for="c-note">Private note</label><textarea id="c-note" name="note" rows="6" maxlength="4000">${escape(note)}</textarea></div><p class="hint">Only you see this. Stored encrypted.</p><button class="btn primary wide" type="submit">Save</button></form>`;
  const evText = e => ({ click: 'Link click', registration: 'Workshop sign-up', attended: 'Attended the workshop', partner: 'Partner started', commission: 'Commission earned', reversal: 'Commission reversed', paid: 'Commission paid' })[e.kind] || e.kind;
  const recent = (data.events || []).slice(0, 12);
  const profile = `<section class="panel list seccard"><div class="sh"><h2>Profile</h2></div><dl class="statrows"><div><dt>Creator code</dt><dd class="txt">${escape(c.code)}</dd></div><div><dt>Status</dt><dd class="txt">${pill(c.status === 'active' ? 'Active' : c.status)}</dd></div><div><dt>Agreement</dt><dd class="txt">${c.agreement_accepted_at ? 'Accepted ' + date(c.agreement_accepted_at) : 'Not accepted'}</dd></div><div><dt>Password</dt><dd class="txt">${c.password_hash ? 'Set' : 'Not set'}</dd></div><div><dt>Approved</dt><dd class="txt">${date(c.created_at)}</dd></div></dl><div class="lcard mainlink"><div class="lrow"><span class="ltext"><b>Main link</b>${copyLink(`${env.PUBLIC_URL}/c/${c.code}`, 'main-link', 'Main link')}</span></div></div></section>`;
  // Numbers as one sentence, never a tile grid. The Amount column shows only when a row has an amount.
  const n = (v, one, many = one + 's') => `${v} ${v === 1 ? one : many}`, earned = Object.entries(m.money).filter(([, v]) => v.earned).map(([cur, v]) => `${amt(v.earned, cur)} earned`);
  const summary = `<p class="lead1">${[n(m.clicks, 'click'), n(m.registrations, 'sign-up'), `${m.attended} attended`, n(m.partners, 'partner'), n(posts.total, 'post'), ...earned].join(', ')} in the last 30 days.</p>`;
  const amounts = recent.some(e => e.currency);
  const panel = tab === 'overview' ? `<div class="cols"><div>${summary}
<h2 class="h18 gap">Recent activity</h2>${recent.length ? `<div class="table-wrap"><table><thead><tr><th>When</th><th>Event</th>${amounts ? '<th class="num">Amount</th>' : ''}</tr></thead><tbody>${recent.map(e => `<tr><td>${date(e.ts)}</td><td>${escape(evText(e))}</td>${amounts ? `<td class="num">${e.currency ? amt(Number(e.amount), e.currency) : ''}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : emptyState('No activity in 30 days', 'Clicks, sign-ups and commissions from this creator show here.', '', 'link')}</div>${profile}</div>`
    : tab === 'links' ? (links ? `<div class="table-wrap"><table><thead><tr><th>Label</th><th>Platform</th><th class="num">Clicks</th><th class="num">Sign-ups</th><th>Status</th><th></th></tr></thead><tbody>${links}</tbody></table></div>` : emptyState('Only the main link so far', 'Tracking links this creator makes show here.', '', 'link'))
    : tab === 'payouts' ? `<div class="lcard"><div class="lrow"><span class="ltext"><b>${c.payout_details_enc ? (c.payout_method === 'bank' ? `Bank account ending ${escape(c.payout_last3)}` : 'Other method') : 'Not on file'}</b><span class="meta">${c.payout_details_enc ? 'Full details are encrypted. Viewing them is logged.' : 'The creator adds these in their settings.'}</span></span>${c.payout_details_enc ? act(`/admin/creators/${id}/payout-details`, 'Show full details', csrf, 'ghost', 'This view is logged') : ''}</div></div>${earn ? `<h2 class="h18 gap">Seat sales</h2>${salesTable(earn.lines, true)}` : ''}`
    : `<div class="lcard">${row('user', 'Display name', escape(c.display_name), edit('Display name', nameForm))}${row('wallet', 'Commission rate', c.commission_rate_bp == null ? 'Standard 5%' : escape(c.commission_rate_bp / 100) + '%', edit('Commission rate', rateForm))}${row('pen', 'Private note', note ? escape(note.length > 80 ? note.slice(0, 80) + '…' : note) : 'Only you see this', edit('Private note', noteForm))}</div>`;
  const life = earn?.life || { registrations: 0, partners: 0, paid: 0 }, due = earn ? Math.max(0, earn.totals.available + earn.totals.owed) : 0;
  const payBtn = earn?.open ? dlg('Pay request', 'Mark this payout paid', `<form class="stack" action="/admin/payouts/${earn.open.id}/paid" method="post">${hidden('csrf', csrf)}<div class="field"><label for="jref">Transfer reference</label><input id="jref" name="reference" required maxlength="120"></div><p class="hint">Send the transfer yourself first. This only records it.</p><button class="btn primary wide" type="submit">Mark paid</button></form>`, 'primary')
    : dlg(`Pay ${amt(due)}`, 'Mark all payable commission paid', `<form class="stack" action="/admin/creators/${id}/pay" method="post">${hidden('csrf', csrf)}<div class="field"><label for="jref">Transfer reference</label><input id="jref" name="reference" required maxlength="120"></div><label class="check"><input type="checkbox" name="confirm" required> I have sent this</label><button class="btn primary wide" type="submit">Mark paid</button></form>`, 'primary');
  const copy = `<button class="btn primary" type="button" data-copylink="${escape(c.code)}">Copy their link</button>`;
  const reinvite = act(`/admin/creators/${id}/reissue`, 'Send the invite again', csrf, 'primary', 'Their old private links stop working');
  // The bar shows the furthest stage reached; the sentence asks for what is still missing, money first.
  const onboarded = c.agreement_accepted_at && c.password_hash, at = 1 + (life.paid ? 7 : life.partners ? 6 : life.registrations ? 5 : posts.total ? 4 : onboarded ? 3 : 2);
  const missing = [!c.password_hash && 'set a password', !c.agreement_accepted_at && 'sign the agreement'].filter(Boolean).join(' and ');
  const bar = c.status !== 'active' ? journey(at, '', act(`/admin/creators/${id}/reactivate`, 'Reactivate', csrf, 'primary'), 'Paused. Their links do not credit them until you reactivate.')
    : earn?.open || due > 0 ? journey(at, earn?.open ? `They asked to be paid ${amt(Number(earn.open.amount_cents))}. Send the transfer, then record it.` : `${amt(due)} is payable now. Send the transfer, then record it.`, payBtn)
    : missing ? journey(at, `Next: they ${missing}. Send the invite again if they lost it.`, reinvite)
    : at === 4 ? journey(at, 'Ready to post. Next: their first post from the content kit.', copy)
    : at === 5 ? journey(at, `${posts.total} post${posts.total === 1 ? '' : 's'} so far. Next: the first workshop sign-up through their link.`, copy)
    : at === 6 ? journey(at, `${life.registrations} sign-up${life.registrations === 1 ? '' : 's'} so far. Next: one of them buys the partner seat.`, `<a class="btn primary" href="${u('links')}">See their links</a>`)
    : journey(at, life.paid ? 'Paid. New commission shows here once its 14 day hold ends.' : earn?.totals.next ? `Next commission is payable from ${date(earn.totals.next)}.` : 'Commission is on its 14 day hold.');
  const more = `<details class="menu racts"><summary class="btn">Actions</summary><div class="pop"><a class="mi" href="/admin/preview?creator=${id}">Preview their app</a><a class="mi" href="/admin/creators/${id}/view/hub" target="_blank" rel="noopener">View their hub</a><button class="mi" type="button" data-copylink="${escape(c.code)}">Copy their link</button><hr class="sep">${c.status === 'active' ? act(`/admin/creators/${id}/deactivate`, 'Pause', csrf, 'mi', 'Their links stop crediting them') : act(`/admin/creators/${id}/reactivate`, 'Reactivate', csrf, 'mi')}${act(`/admin/creators/${id}/reissue`, 'Reissue private links', csrf, 'mi', 'Old links stop working')}${act(`/admin/creators/${id}/reset-password`, 'Reset password', csrf, 'mi', 'Clear their password')}</div></details>`;
  return shell(c.display_name, `${h1(escape(c.display_name), more)}${bar}
${tabBar([['overview', u('overview'), 'Overview'], ['links', u('links'), 'Links'], ['payouts', u('payouts'), 'Payouts'], ['settings', u('settings'), 'Settings']], tab, 'Creator sections')}
<section class="sect" id="${tab}">${panel}</section>`, 'creators', csrf, ['/admin/creators', 'Creators']);
}
const kindPath = { content: '/admin/content', lesson: '/admin/training', announcement: '/admin/announcements' };
const kindName = { content: 'Content kit', lesson: 'Training', announcement: 'Announcements' };
function itemForm(kind, i, csrf, opts = {}) {
  const sel = (name, values, cur, names) => `<select name="${name}" id="${name}">${values.map(v => `<option value="${escape(v)}"${v === cur ? ' selected' : ''}>${escape(names ? names[v] : v)}</option>`).join('')}</select>`;
  const niches = [...new Set(['Anyone', ...(opts.niches || [])])];
  const media = i?.media_url ? `<div class="mediaprev">${i.media_kind === 'video' ? `<video src="${escape(i.media_url)}" controls playsinline preload="metadata"></video>` : `<img src="${escape(i.media_url)}" alt="">`}<label class="check small"><input type="checkbox" name="remove_media"> Remove</label></div>` : '';
  if (kind === 'content') {
    // Composer: the image or reel on the left at its real 4:5 / 9:16 shape, the words on the right.
    const prev = i?.media_url ? (i.media_kind === 'video' ? `<video src="${escape(i.media_url)}" muted playsinline loop autoplay preload="metadata"></video>` : `<img src="${escape(i.media_url)}" alt="">`) : '';
    return `<form class="itemform composer" action="/admin/items/content/save" method="post" enctype="multipart/form-data">${hidden('csrf', csrf)}${i ? hidden('id', i.id) : ''}${i?.item_type ? hidden('item_type', i.item_type) : ''}${hidden('position', i?.position ?? 0)}
<label class="drop${prev ? ' has' : ''}" for="media" data-drop><span class="dropprev">${prev}</span><span class="dropempty"><b>Add an image or reel</b><span>Drag it here or click to choose</span><span class="dropfmt">JPG, PNG, WebP, MP4 or MOV, up to 100 MB</span></span><span class="dropswap">Replace</span><input id="media" name="media" type="file" aria-label="Image or reel" accept="video/mp4,video/quicktime,image/png,image/jpeg,image/webp"${prev ? '' : ' required'}></label>
<div class="cfields"><div class="field"><label for="title">Title</label><input id="title" name="title" value="${escape(i?.title)}" maxlength="140" required placeholder="What creators see on the card"></div>
<div class="field grow"><label for="body">Caption</label><textarea id="body" name="body" required placeholder="The caption creators copy with their link">${escape(i?.body)}</textarea></div>
<div class="two"><div class="field"><label for="platform">Platform</label>${sel('platform', platforms, i?.platform || 'any', pname)}</div><div class="field"><label for="section">Niche</label><input id="section" name="section" list="niche-list" value="${escape(i?.section || 'Anyone')}" maxlength="80"><datalist id="niche-list">${niches.map(n => `<option value="${escape(n)}">`).join('')}</datalist></div></div>
<label class="check"><input type="checkbox" name="published"${!i || i.published ? ' checked' : ''}> Show to creators</label><button class="btn primary end" type="submit">${i ? 'Save changes' : 'Add to kit'}</button></div></form>`;
  }
  return `<form class="stack itemform" action="/admin/items/${kind}/save" method="post"${kind === 'content' ? ' enctype="multipart/form-data"' : ''}>${hidden('csrf', csrf)}${i ? hidden('id', i.id) : ''}<div class="field"><label for="title">Title</label><input id="title" name="title" value="${escape(i?.title)}" maxlength="140" required></div>
${kind === 'lesson' ? `<div class="two"><div class="field"><label for="section">Section</label><input id="section" name="section" value="${escape(i?.section)}" maxlength="80"></div><div class="field"><label for="position">Order</label><input id="position" name="position" type="number" min="0" max="9999" value="${escape(i?.position ?? 0)}"></div></div><div class="field"><label for="video_url">Video link (YouTube, Loom or Vimeo)</label><input id="video_url" name="video_url" value="${escape(i?.video_url)}" maxlength="500"></div>` : ''}
${kind === 'content' ? `<div class="two"><div class="field"><label for="platform">Platform</label>${sel('platform', platforms, i?.platform || 'any', pname)}</div><div class="field"><label for="position">Order</label><input id="position" name="position" type="number" min="0" max="9999" value="${escape(i?.position ?? 0)}"></div></div><div class="field"><label for="section">Niche</label><input id="section" name="section" list="niche-list" value="${escape(i?.section || 'Anyone')}" maxlength="80"><datalist id="niche-list">${niches.map(n => `<option value="${escape(n)}">`).join('')}</datalist></div><div class="field"><label for="media">Reel or image</label>${media}${i?.item_type ? hidden('item_type', i.item_type) : ''}<input id="media" name="media" type="file" accept="video/mp4,video/quicktime,image/png,image/jpeg,image/webp"${i?.media_url ? '' : ' required'}></div>` : ''}
<div class="field"><label for="body">${kind === 'content' ? 'Caption' : 'Text'}</label><textarea id="body" name="body" rows="${kind === 'content' ? 8 : 12}" required>${escape(i?.body)}</textarea>${kind === 'content' ? '' : '<p class="hint">Use ## for a heading, - for a list, **bold**, and [text](https://link).</p>'}</div>
${kind === 'announcement' ? `<label class="check"><input type="checkbox" name="pinned"${i?.pinned ? ' checked' : ''}> Pin to the top</label>` : ''}<label class="check"><input type="checkbox" name="published"${!i || i.published ? ' checked' : ''}> Published</label><button class="btn primary end" type="submit">${i ? 'Save changes' : 'Add'}</button></form>`;
}
function itemsPage(kind, list, editing, csrf, usage = null, p = new URLSearchParams()) {
  if (kind === 'content') list = list.filter(i => i.media_url); // the kit is images and reels only; text ideas stay in the Post feed
  const ST = { live: i => i.published, hidden: i => !i.published, ...(usage ? { notposted: i => !usage[i.id] } : {}) };
  const status = ST[p.get('status')] ? p.get('status') : '', plat = kind === 'content' && platforms.includes(p.get('platform')) ? p.get('platform') : '';
  const shown = list.filter(i => (!status || ST[status](i)) && (!plat || i.platform === plat));
  const u = o => qs(kindPath[kind], { status, platform: plat, ...o });
  const row = i => `<tr${i.published ? '' : ' class="muted"'}><td class="wrapcell"><a href="${kindPath[kind]}?edit=${i.id}">${escape(i.title)}</a>${i.pinned ? ' <span class="meta">pinned</span>' : ''}</td>${kind === 'lesson' ? `<td>${escape(i.section)}</td>` : ''}${kind === 'content' ? `<td>${escape(i.section || 'Anyone')}</td>` : ''}<td>${kind === 'content' ? escape(pname[i.platform]) + ' · ' + escape(i.media_kind === 'video' ? 'reel' : i.media_kind === 'image' ? 'image' : i.item_type) : kind === 'lesson' ? (i.video_url ? 'Video' : 'Text') : date(i.created_at)}</td>${usage ? `<td class="num">${usage[i.id] ? `${usage[i.id].n} post${usage[i.id].n === 1 ? '' : 's'} by ${usage[i.id].creators}` : '<span class="zero">Not posted</span>'}</td>` : ''}<td>${i.published ? pill('Live', 'live') : pill('Hidden')}</td></tr>`;
  const head = `<tr><th>Title</th>${kind === 'lesson' ? '<th>Section</th>' : ''}${kind === 'content' ? '<th>Niche</th>' : ''}<th>${kind === 'content' ? 'Platform and type' : kind === 'lesson' ? 'Format' : 'Created'}</th>${usage ? '<th class="num">Posted</th>' : ''}<th>Status</th></tr>`;
  const form = `${itemForm(kind, editing, csrf, { niches: list.map(i => i.section).filter(Boolean) })}${editing ? `<div class="actions">${act(`/admin/items/${kind}/${editing.id}/delete`, 'Delete', csrf, '', 'Delete this item')}</div>` : ''}${editing && kind !== 'content' ? `<h3>Preview</h3><div class="prose">${markdown(editing.body)}</div>` : ''}`;
  const add = sheet(editing ? 'Edit' : `Add`, editing ? 'Edit' : 'Add new', form, 'primary', !!editing);
  const tiles = ftiles([[u({ status: '' }), 'All', list.length, !status], [u({ status: 'live' }), 'Live', list.filter(ST.live).length, status === 'live'], ...(usage ? [[u({ status: 'notposted' }), 'Not posted', list.filter(ST.notposted).length, status === 'notposted']] : []), [u({ status: 'hidden' }), 'Hidden', list.filter(ST.hidden).length, status === 'hidden']]);
  const menus = (kind === 'content' ? fmenu('Platform', plat, [['', 'All', u({ platform: '' })], ...platforms.map(x => [x, escape(pname[x]), u({ platform: x })])]) : '') + fmenu('Status', status, [['', 'All', u({ status: '' })], ['live', 'Live', u({ status: 'live' })], ['hidden', 'Hidden', u({ status: 'hidden' })], ...(usage ? [['notposted', 'Not posted', u({ status: 'notposted' })]] : [])]);
  // Content shows as thumbnails, the way creators see each idea in the app.
  const typeName = i => i.media_kind === 'video' ? 'Reel' : i.media_kind === 'image' ? 'Image' : i.item_type[0].toUpperCase() + i.item_type.slice(1);
  const thumb = i => `<a class="kthumb${i.published ? '' : ' off'}" href="${kindPath[kind]}?edit=${i.id}"><span class="ktile">${i.media_url ? (i.media_kind === 'video' ? `<video src="${escape(i.media_url)}" muted playsinline preload="metadata"></video>` : `<img src="${escape(i.media_url)}" alt="" loading="lazy">`) : `<span class="kttext">${escape(i.title)}</span><span class="ktline"></span>`}${i.published ? '' : '<span class="ktoff">Hidden</span>'}</span>${i.media_url ? `<span class="ktname">${escape(i.title)}</span>` : ''}<span class="ktmeta">${escape(pname[i.platform])} · ${escape(typeName(i))}${i.section ? ` · ${escape(i.section)}` : ''}</span></a>`;
  if (kind === 'content') {
    const niche = p.get('niche') || '', niches = [...new Set(list.map(i => i.section || 'Anyone'))], vis = shown.filter(i => !niche || (i.section || 'Anyone') === niche);
    const uc = o => qs(kindPath[kind], { status, platform: plat, niche, ...o });
    const cmenus = fmenu('Niche', niche, [['', 'All', uc({ niche: '' })], ...niches.map(x => [x, escape(x), uc({ niche: x })])]) + fmenu('Platform', plat, [['', 'All', uc({ platform: '' })], ...platforms.map(x => [x, escape(pname[x]), uc({ platform: x })])]) + fmenu('Status', status, [['', 'All', uc({ status: '' })], ['live', 'Live', uc({ status: 'live' })], ['hidden', 'Hidden', uc({ status: 'hidden' })]]);
    // One row per item: what it looks like, what it is, who it is for, and whether creators use it.
    const krow = i => `<tr data-href="${kindPath[kind]}?edit=${i.id}"${i.published ? '' : ' class="muted"'}><td><span class="kcell"><span class="kmini">${i.media_kind === 'video' ? `<video src="${escape(i.media_url)}#t=0.1" muted playsinline preload="metadata"></video>` : `<img src="${escape(i.media_url)}" alt="" loading="lazy">`}</span><span><a href="${kindPath[kind]}?edit=${i.id}">${escape(i.title)}</a><span class="sub2">${escape(typeName(i))} · ${escape(pname[i.platform])}</span></span></span></td><td>${escape(i.section || 'Anyone')}</td>${usage ? `<td class="num">${usage[i.id] || 0}</td>` : ''}<td>${pill(i.published ? 'Live' : 'Hidden')}</td><td class="end" title="${date(i.created_at)}">${ago(i.created_at)}</td></tr>`;
    const ktable = `<div class="table-wrap"><table class="ptable"><thead><tr><th>Item</th><th>Niche</th>${usage ? '<th class="num">Times posted</th>' : ''}<th>Status</th><th class="end">Added</th></tr></thead><tbody>${vis.map(krow).join('')}</tbody></table></div>`;
    return shell(kindName[kind], `${h1(kindName[kind], add)}${list.length ? toolbar(cmenus, '', '', { end: `<span class="rcount">${vis.length} item${vis.length === 1 ? '' : 's'}</span>` }) : ''}<section class="sect">${vis.length ? ktable : list.length ? emptyState('Nothing matches', 'Try another filter.') : emptyState('No images or reels yet', 'Add one and every creator sees it in their app.')}</section>`, kind, csrf);
  }
  return shell(kindName[kind], `${h1(kindName[kind], add)}${list.length ? tiles : ''}${list.length ? toolbar(menus) : ''}<section class="sect">${shown.length ? `<div class="table-wrap"><table><thead>${head}</thead><tbody>${shown.map(row).join('')}</tbody></table></div>${tfoot(shown.length, 'item')}` : list.length ? emptyState('Nothing matches', 'Try another filter.') : emptyState('Nothing yet', 'Add the first one with the Add button.')}</section>`, kind, csrf);
}
function payouts(list, csrf, requests = [], p = new URLSearchParams()) {
  const open = requests.filter(r => r.status === 'requested'), done = requests.filter(r => r.status !== 'requested');
  const tab = tabOf(p, ['requests', 'pending', 'history'], [open.length, list.length, done.length]), status = tab === 'history' && ['paid', 'cancelled'].includes(p.get('status')) ? p.get('status') : '';
  const u = o => qs('/admin/payouts', o);
  const markPaid = r => dlg('Mark paid', 'Mark this payout paid', `<form class="stack" action="/admin/payouts/${r.id}/paid" method="post">${hidden('csrf', csrf)}<div class="field"><label for="ref-${r.id}">Transfer reference</label><input id="ref-${r.id}" name="reference" required maxlength="120"></div><p class="hint">Send the transfer yourself first. This only records it.</p><button class="btn primary wide" type="submit">Mark paid</button></form>`, 'primary');
  const cancel = r => dlg('Cancel', 'Cancel this request', `<form class="stack" action="/admin/payouts/${r.id}/cancel" method="post">${hidden('csrf', csrf)}<div class="field"><label for="why-${r.id}">Reason for cancelling</label><input id="why-${r.id}" name="reason" required maxlength="300"></div><button class="btn primary wide" type="submit">Cancel request</button></form>`);
  const who = r => `<span class="av24" aria-hidden="true">${initials(r.display_name || r.name)}</span><a href="/admin/creators/${r.creator_id}">${escape(r.display_name || r.name)}</a> <span class="meta">${escape(r.code)}</span>`;
  const payAll = r => dlg('Mark paid', 'Mark all pending paid', `<form class="stack" action="/admin/creators/${r.creator_id}/pay" method="post">${hidden('csrf', csrf)}<div class="field"><label for="payref-${r.creator_id}-${escape(r.currency)}">Transfer reference</label><input id="payref-${r.creator_id}-${escape(r.currency)}" name="reference" required maxlength="120"></div><label class="check"><input type="checkbox" name="confirm" required> I have sent this</label><button class="btn primary wide" type="submit">Mark all pending paid</button></form>`);
  const settle = r => act(`/admin/creators/${r.creator_id}/clawbacks`, 'Mark owed back recovered', csrf, '', 'Recovered');
  const dest = r => r.details_hash ? (r.payout_method === 'bank' ? `Bank account ending ${escape(r.payout_last3)}` : 'Other method') : '';
  const hist = done.filter(r => !status || r.status === status);
  const tiles = ftiles([[u({ tab: 'requests' }), 'Requests waiting', open.length, tab === 'requests'], [u({ tab: 'pending' }), 'Owed', list.length, tab === 'pending'], [u({ tab: 'history' }), 'History', done.length, tab === 'history']]);
  const panel = tab === 'requests' ? (open.length ? `${toolbar()}<div class="table-wrap"><table><thead><tr><th>Creator</th><th class="num">Amount (AUD)</th><th>Paid to</th><th>Requested</th><th></th></tr></thead><tbody>${open.map(r => `<tr><td>${who(r)}</td><td class="num">${amt(Number(r.amount_cents), r.currency)}</td><td>To ${dest(r)}</td><td>${date(r.requested_at)}</td><td class="acts">${markPaid(r)}${cancel(r)}</td></tr>`).join('')}</tbody></table></div>${tfoot(open.length, 'request')}` : emptyState('No open requests', 'Payout requests show here with where to send them.', '<a class="btn" href="/admin/creators">View creators</a>', 'card'))
    : tab === 'pending' ? (list.length ? `${toolbar('', '/admin/payouts.csv')}<div class="table-wrap"><table><thead><tr><th>Creator</th><th class="num">Commissions</th><th class="num" title="Amounts past the 14 day hold, less anything owed back">Payable now (AUD)</th><th class="act"><span class="sr">Actions</span></th></tr></thead><tbody>${list.map(r => `<tr><td>${who(r)}</td><td class="num">${r.n}</td><td class="num">${amt(r.payable, r.currency)}${r.waiting ? ` <span class="meta">plus ${escape(money(r.waiting, r.currency))} waiting on fees</span>` : ''}${r.owed ? ` <span class="meta">after ${escape(money(r.owed, r.currency))} owed back</span>` : ''}</td><td class="act">${r.payable > 0 ? payAll(r) : ''}${r.owed ? settle(r) : ''}</td></tr>`).join('')}</tbody></table></div>${tfoot(list.length, 'creator')}` : emptyState('No pending commission', 'Commission from seat sales shows here until it is paid.', '<a class="btn" href="/admin/creators">View creators</a>', 'card'))
    : `${toolbar(fmenu('Status', status, [['', 'All', u({ tab })], ['paid', 'Paid', u({ tab, status: 'paid' })], ['cancelled', 'Cancelled', u({ tab, status: 'cancelled' })]]))}${hist.length ? `<div class="table-wrap"><table><thead><tr><th>Creator</th><th class="num">Amount (AUD)</th><th>Status</th><th>Reference or reason</th></tr></thead><tbody>${hist.map(r => `<tr><td>${who(r)}</td><td class="num">${amt(Number(r.amount_cents), r.currency)}</td><td>${pill(r.status)} <span class="meta">${date(r.paid_at || r.requested_at)}</span></td><td>${escape(r.reference || r.cancel_reason || '')}</td></tr>`).join('')}</tbody></table></div>${tfoot(hist.length, 'payout')}` : emptyState('Nothing yet', 'Paid and cancelled requests are kept here.', '', 'card')}`;
  return shell('Payouts', `${h1('Payouts')}${tiles}
<section class="sect" id="${tab}">${panel}</section>`, 'payouts', csrf);
}
function payoutDetails(c, d, csrf) {
  const rows = !d ? '<p>Not on file.</p>' : d.method === 'bank' ? `<dl class="kv"><div><dt>Account name</dt><dd>${escape(d.account_name)}</dd></div><div><dt>BSB</dt><dd>${escape(d.bsb)}</dd></div><div><dt>Account number</dt><dd>${escape(d.account_number)}</dd></div></dl>` : `<p>${escape(d.other)}</p>`;
  return shell('Payout details', `${h1('Payout details')}<section class="panel list">${rows}<p class="hint">This view was recorded in the change log.</p></section>`, 'creators', csrf, [`/admin/creators/${c.id}`, c.display_name]);
}
function review(list, csrf) {
  const label = { pending: 'Waiting', approved: 'Approved', changes: 'Needs changes', rejected: 'Not approved' };
  const reject = s => dlg('Reject', 'Reject this post', `<form class="stack" action="/admin/submissions/${s.id}/reject" method="post">${hidden('csrf', csrf)}<div class="field"><label for="code-${s.id}">Reason</label><select id="code-${s.id}" name="code" required><option value="">Choose a reason</option>${Object.keys(REJECT_REASONS).map(k => `<option value="${k}">${escape(k.replaceAll('_', ' '))}</option>`).join('')}</select></div><div class="field"><label for="details-${s.id}">Details for the creator</label><input id="details-${s.id}" name="details" maxlength="500"></div><button class="btn primary wide" type="submit">Reject</button></form>`);
  return shell('Review', `${h1('Review')}${reviewTabs('review')}<section class="sect">${list.length ? `<div class="table-wrap"><table><thead><tr><th>Creator</th><th>Post</th><th>Status</th><th></th></tr></thead><tbody>${list.map(s => `<tr><td><span class="av24" aria-hidden="true">${initials(s.display_name)}</span><a href="/admin/creators/${s.creator_id}">${escape(s.display_name)}</a> <span class="meta">${s.approved} approved</span></td><td><a href="${escape(s.url)}" target="_blank" rel="noopener noreferrer">${escape(s.url.replace(/^https:\/\/(www\.)?/, '').slice(0, 60))}</a><br><span class="meta">${escape(pname[s.platform] || s.platform)} · ${date(s.created_at)}</span></td><td>${pill(label[s.status])}${s.reason_code ? ` <span class="meta">${escape(s.reason_code.replaceAll('_', ' '))}</span>` : ''}</td><td class="acts">${act(`/admin/submissions/${s.id}/approve`, 'Approve', csrf, 'primary')}${reject(s)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('Nothing sent yet', 'First posts creators send for review show here.', '<a class="btn" href="/admin/creators">View creators</a>')}</section>`, 'review', csrf);
}
const payoutsCsv = list => [['Creator', 'Code', 'Currency', 'Commissions', 'Payable now', 'Waiting on fees', 'Owed back'], ...list.map(r => [r.name, r.code, r.currency.toUpperCase(), r.n, (r.payable / 100).toFixed(2), (r.waiting / 100).toFixed(2), (r.owed / 100).toFixed(2)])]
  .map(r => r.map(v => '"' + String(v).replace(/"/g, '""').replace(/^[=+\-@]/, "'$&") + '"').join(',')).join('\r\n') + '\r\n';
const RECORD = { applications: 'Application', registrations: 'Workshop sign-up' };
function preview(creators, selected, token, url, qr, csrf) {
  const picker = `<form class="preview-picker" action="/admin/preview" method="get"><div class="field"><label for="preview-creator">Creator</label><select id="preview-creator" name="creator">${creators.map(c => `<option value="${c.id}"${c.id === selected?.id ? ' selected' : ''}>${escape(c.display_name)}</option>`).join('')}</select></div><button class="btn primary" type="submit">Preview</button></form>`;
  const body = selected ? `<p class="hint">Read only · 30 minutes</p><div class="preview-surfaces"><section class="preview-mobile"><h2 class="h18">Creator app</h2><div class="preview-phone"><iframe title="Creator app preview" src="/app/?preview=${escape(token)}"></iframe></div><div class="preview-share"><h2 class="h18">Open on your phone</h2>${qr}${copyLink(url, 'preview-link', 'Phone preview link')}</div></section><section class="preview-desktop"><h2 class="h18">Desktop portal</h2><iframe title="Desktop portal preview" src="/hub/_preview?t=${escape(token)}"></iframe></section></div>` : emptyState('No approved creators', 'Approve a creator to preview their app and portal.', '<a class="btn" href="/admin/applications">View applications</a>');
  return shell('Preview', `${h1('Preview')}${creators.length ? picker : ''}${body}`, 'preview', csrf);
}
function queues(q, csrf) {
  const sect = (title, n, table, empty, extra = '') => `<section class="sect"><div class="sh"><h2>${title}</h2><span class="count">${n}</span>${extra}</div>${n ? table : emptyState(empty, '', '', 'envelope')}</section>`;
  const t = (head, rows) => `<div class="table-wrap"><table><thead><tr>${head.map((h, i) => `<th${i === head.length - 1 ? ' class="num"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
  return shell('Sync issues', `${h1('Sync issues')}
${q.deletions?.length ? sect('Account deletion requests',q.deletions.length,t(['Creator','Requested'],q.deletions.map(r => `<tr><td><a href="/admin/creators/${r.creator_id}">${escape(r.code)}</a></td><td>${date(r.requested_at)}</td></tr>`).join(''))) : ''}
${sect('Sign-ups with no verified creator', q.unverified.length, t(['Person', 'Says they came from', ''], q.unverified.map(r => `<tr><td>${escape(r.data.first_name)} ${escape(r.data.last_name)} <span class="meta">${escape(r.data.email)}</span></td><td>${escape(r.code)}</td><td class="acts">${act(`/admin/registrations/${r.id}/attribute`, 'Credit this creator', csrf)}</td></tr>`).join('')), 'No unverified sign-ups')}
${sect('Payments needing review', q.payments.length, t(['Charge', 'Amount', ''], q.payments.map(p => `<tr><td>${escape(p.stripe_charge_id)}</td><td>${escape(money(p.gross, p.currency))}</td><td class="acts">${act(`/admin/payments/${p.id}/approve`, 'Approve as seat', csrf)}</td></tr>`).join('')), 'No payments to review')}
${sect('Not sent to GHL', q.unrelayed.length, t(['Record', 'Person', 'Status', ''], q.unrelayed.map(r => `<tr><td>${RECORD[r.table] || escape(r.table)} ${escape(r.id)}</td><td>${escape(r.data.first_name)} ${escape(r.data.last_name)}</td><td>${pill(r.relay_error ? 'Error' : 'Not confirmed')}${r.relay_error ? ` <span class="meta">${escape(r.relay_error)}</span>` : ''}</td><td class="acts">${act(`/admin/${r.table}/${r.id}/resend`, 'Resend', csrf, 'ghost')}</td></tr>`).join('')), 'Everything reached GHL', q.unrelayed.length > 1 ? `<span class="push">${act('/admin/queues/resend-all', 'Resend all', csrf)}</span>` : '')}`, 'queues', csrf);
}
module.exports = { issued, application, attention, reviewTabs, sentence, h1, pill, act, date, amt, qs, fmenu, shell, overview, applications, creators, creator, preview, itemsPage, payouts, payoutDetails, review, payoutsCsv, queues, kindPath };
