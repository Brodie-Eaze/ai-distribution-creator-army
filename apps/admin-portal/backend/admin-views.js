const crypto = require('node:crypto');
const { escape, hidden, money, salesTable, dlg } = require('../../../backend/lib/portal-views');
const { markdown, pname } = require('../../creator-portal/backend/hub-views');
const { platforms } = require('../../../backend/lib/hub');
const { frame } = require('./console-shell');
const { said } = require('./console-views');
// Per request: the result line (said), and the console frame's rail data and signed in person (frame), set by server.js.
const attention = new (require('node:async_hooks').AsyncLocalStorage)();

// The older admin pages, drawn in the console frame with the console's own classes: pill buttons, hairline rows, side sheets.
// Each place's pages share one row of section links under the breadcrumb.
const SECTIONS = {
  creators: [['creators', '/admin/creators', 'Creators'], ['applications', '/admin/applications', 'Applications']],
  workshops: [['workshops', '/admin/workshops', 'Sessions'], ['funnels', '/admin/funnels', 'Funnels'], ['html-pages', '/admin/html-pages', 'HTML pages']],
  links: [['link-templates', '/admin/link-templates', 'Templates'], ['custom-values', '/admin/custom-values', 'Custom values'], ['attribution', '/admin/attribution', 'Attribution'], ['attribution/parity', '/admin/attribution/parity', 'Attribution parity']],
  content: [['content', '/admin/content', 'Content kit'], ['lesson', '/admin/training', 'Training'], ['announcement', '/admin/announcements', 'Announcements'], ['campaigns', '/admin/campaigns', 'Campaigns']],
  payouts: [['payouts', '/admin/payouts', 'Payouts'], ['unattributed', '/admin/unattributed', 'Unattributed sales']],
  settings: [['connectors/integrations', '/admin/connectors/integrations', 'Apps'], ['workflows', '/admin/workflows', 'Workflows'], ['accounts', '/admin/accounts', 'Social accounts'], ['campaign-settings', '/admin/campaign-settings', 'Advanced']]
};
// Pages that live under another section link.
const PARENT = { 'campaign-review': 'campaigns' };
const sectionOf = k => Object.keys(SECTIONS).find(g => SECTIONS[g].some(([x]) => x === (PARENT[k] || k)));
// Where each place sits in the console rail and its breadcrumb.
const PLACE = { creators: ['Creators', '/admin/creators'], workshops: ['Workshops', '/admin/workshops'], links: ['Links', '/admin/links'], content: ['Content', '/admin/content'], payouts: ['Payouts', '/admin/payouts'], settings: ['Settings', '/admin/settings'] };
const RAIL = { tasks: 'tasks', preview: 'preview' };
const NO_DATA = { creators: 0, payouts: 0, tasks: 0, workshop: null, feed: [] };

// parent: [href, label] for a detail page, so the breadcrumb leads back to its list.
function framed(title, body, active, csrf, parent = null) {
  const store = attention.getStore() || {}, group = sectionOf(active), items = group ? SECTIONS[group] : [], cur = items.find(([k]) => k === (PARENT[active] || active)), place = PLACE[group];
  const crumbs = [...(place && place[0] !== title ? [place] : []), ...(parent ? [[parent[1], parent[0]]] : []), [title]];
  const tabs = cur && !parent ? `<nav class="ptabs" aria-label="${place[0]} sections">${items.map(([k, h, t]) => `<a href="${h}"${k === cur[0] ? ' class="on" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>` : '';
  // Dialogs sit at the end of the page, so a button can live in a heading or a table cell.
  const dialogs = new Set(), inner = body.replace(/<dialog\b[\s\S]*?<\/dialog>/g, m => { dialogs.add(m); return ''; }); // the same sheet offered twice opens one dialog
  return frame({ title, active: group || RAIL[active] || 'home', crumbs, csrf, data: store.frame?.data || NO_DATA, who: store.frame?.who || null,
    body: `<section class="screen" id="s-lc"><div class="wrap">${tabs}${inner.includes('class="v-said"') ? '' : said(store.said)}${inner}${[...dialogs].join('')}</div></section>` });
}
// The page header. The result line of the last action sits right under it. meta is one plain status line, never prose.
const h1 = (title, actions = '', meta = '') => `<div class="ph"><div><h1>${title}</h1></div>${actions ? `<div class="acts">${actions}</div>` : ''}</div>${said(attention.getStore()?.said)}${meta ? `<p class="v-ghln">${meta}</p>` : ''}`;
// A section heading with its own actions on the right.
const h2 = (title, actions = '') => `<h2 class="v-h2"><span class="v-t">${title}</span>${actions ? `<span class="v-hold">${actions}</span>` : ''}</h2>`;
// Nothing to show: one short line, then the action if there is one.
const none = (text, action = '') => `<p class="v-more">${text}</p>${action ? `<div class="v-acts">${action}</div>` : ''}`;
const sentence = t => { const x = String(t ?? ''); return /^[a-z]/.test(x) ? x[0].toUpperCase() + x.slice(1).replace(/_/g, ' ') : x; };
// Status is a plain word in neutral text.
const pill = text => `<span class="st">${escape(sentence(text))}</span>`;
// Query string for a list page, dropping empty values.
const qs = (path, o) => { const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString(); return escape(path + (s ? '?' + s : '')); };
// Filter pills above a list, each with its row count.
const ftiles = items => `<nav class="v-fil" aria-label="Filter">${items.map(([href, label, n, on]) => `<a class="fil${on ? ' on' : ''}" href="${href}"${on ? ' aria-current="true"' : ''}>${label}<span>${n}</span></a>`).join('')}</nav>`;
const fmenu = (label, cur, list) => `<details class="dd"><summary class="kb kb-g kb-s">${label}${cur ? ': ' + escape((list.find(([v]) => v === cur) || [])[1] || '') : ''} ▾</summary><div class="pop">${list.map(([v, t, href]) => `<a class="mi" href="${href}"${v === cur ? ' aria-current="true"' : ''}>${t}</a>`).join('')}</div></details>`;
// Section links inside one page (Overview, Settings...).
const tabRow = (items, active, label) => `<nav class="ptabs" aria-label="${label}">${items.map(([k, h, t]) => `<a href="${h}"${k === active ? ' class="on" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
// One table language everywhere: hairline rows, numbers right aligned.
const tbl = (head, rows) => `<table class="tbl"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;

// Buttons: white for the one primary action, glass for the rest.
const kb = cls => `kb ${/primary/.test(cls) ? 'kb-p' : 'kb-g'} kb-s`;
const did = s => 'd' + crypto.createHash('sha1').update(s).digest('hex').slice(0, 10);
// A button that opens a side sheet holding inner (a form, or text to read).
const sheet = (trigger, title, inner, cls = '') => { const id = did(title + inner);
  return `<button class="${kb(cls)}" type="button" data-open="${id}">${trigger}</button><dialog class="v-sheet" id="${id}" aria-label="${title.replace(/<[^>]+>/g, '')}"><div class="v-sh"><button class="kp-x" type="button" data-close aria-label="Close">×</button><h2>${title}</h2>${inner}</div></dialog>`; };
// Form parts for the sheets.
const fld = (label, control) => `<label class="v-fld">${label}${control}</label>`;
const chk = (name, text, extra = ' required') => `<label class="st-chk"><input type="checkbox" name="${name}"${extra}> ${text}</label>`;
const submit = (label, danger = false) => `<div class="v-acts"><button class="kb ${danger ? 'kb-red' : 'kb-p'}" type="submit">${label}</button><button class="kb kb-t" type="button" data-close>Cancel</button></div>`;
const post = (action, csrf, inner, multipart = false) => `<form method="post" action="${action}"${multipart ? ' enctype="multipart/form-data"' : ''}>${hidden('csrf', csrf)}${inner}</form>`;
// Plain actions post straight away. Actions that need a confirm open a sheet with the confirm box and the real button.
// Destructive confirms (end, ban, suspend, remove, delete, deactivate, revoke) get the red button.
const DESTRUCTIVE = /^(End|Ban|Suspend|Remove|Delete|Deactivate|Revoke|Withdraw)/;
const act = (href, label, csrf, cls = '', confirm = '') => confirm
  ? sheet(label, label, post(href, csrf, chk('confirm', escape(confirm)) + submit(label, DESTRUCTIVE.test(label))), cls)
  : `<form class="inl" action="${href}" method="post">${hidden('csrf', csrf)}<button class="${kb(cls)}" type="submit">${label}</button></form>`;
// The creator portal's own pages (campaigns, workshops) still use its status chips and .btn buttons.
const OK = new Set(['approved', 'paid', 'active', 'joined', 'ok', 'ready', 'connected', 'verified']);
const NEED = new Set(['pending', 'waiting', 'applied', 'not set up', 'needs creator sign-in', 'no password', 'agreement pending', 'needs agreement', 'needs password', 'error', 'refused', 'overdue', 'budget spent', 'owner not confirmed']);
const OFF = new Set(['declined', 'cancelled', 'rejected', 'banned', 'suspended', 'draft', 'not active', 'off', 'hidden', 'paused', 'archived', 'not approved', 'on hold', 'reversed', 'refunded']);
const hubPill = (text, cls = '') => { const k = String(text).toLowerCase().replace(/_/g, ' ');
  const tone = cls === 'danger' || NEED.has(k) || k.startsWith('flagged') ? ' st-need' : cls === 'outline' && !OK.has(k) || OFF.has(k) ? ' st-off' : '';
  return `<span class="st${tone}">${escape(sentence(text))}</span>`; };
const hubAct = (href, label, csrf, cls = '', confirm = '') => confirm
  ? dlg(label, label, `<form class="stack" action="${href}" method="post">${hidden('csrf', csrf)}<label class="check"><input type="checkbox" name="confirm" required> ${escape(confirm)}</label><button class="btn ${DESTRUCTIVE.test(label) ? 'destructive' : 'primary'} wide" type="submit">${label}</button></form>`, cls)
  : `<form class="inline" action="${href}" method="post">${hidden('csrf', csrf)}<button class="btn ${cls}" type="submit">${label}</button></form>`;
const date = d => d ? escape(new Date(d).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })) : '';
// Table money: AUD shows as $0.00 (the column header names the currency); any other currency keeps its code.
const amt = (v, cur = 'aud') => escape(cur === 'aud' ? '$' + new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v / 100) : money(v, cur));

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
// The full change log, opened from the Owner menu.
function changeLog(log, csrf, names = {}) {
  const near = (a, b) => Math.abs(+new Date(a.ts) - +new Date(b.ts)) < 5000;
  const rows = log.filter(l => !TWIN[l.action] || !log.some(o => TWIN[l.action].some(t => o.action.startsWith(t)) && near(o, l)));
  return framed('Change log', `${h1('Change log')}${rows.length ? tbl('<th>When</th><th>Change</th><th>Record</th>', rows.map(l => `<tr><td>${date(l.ts)}</td><td>${escape(logLabel(l.action))}</td><td>${logTarget(l.target, names, l.action)}</td></tr>`).join('')) : none('No changes yet.')}`, 'overview', csrf);
}
// The eight stages every creator goes through. The bar shows where this person is; the line says what moves them on, with the one button that does it.
const STAGES = ['Applied', 'Interview', 'Approved', 'Onboarding', 'Posting', 'Sign-ups', 'Partner', 'Paid'];
const journey = (at, next, button = '', stopped = '') => `<section class="progress" aria-label="Journey"><div class="prog" aria-label="Stage ${at + 1} of 8, ${STAGES[Math.min(at, 7)]}">${STAGES.map((_, i) => `<i${i < at ? ' class="d"' : i === at && !stopped ? ' class="c"' : ''}></i>`).join('')}</div><div class="next"><p>${stopped || next}</p>${button ? `<div class="acts">${button}</div>` : ''}</div></section>`;
// Relative time: "2h ago", "3d ago"; full date sits in the title.
const ago = d => { if (!d) return ''; const s = (Date.now() - new Date(d)) / 1000;
  return s < 60 ? 'Just now' : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : s < 86400 * 30 ? `${Math.floor(s / 86400)}d ago` : new Date(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Brisbane' }); };
const stageOf = c => c.status !== 'active' ? 'Paused' : !c.agreement_accepted_at ? 'Needs agreement' : !c.password_hash ? 'Needs password' : 'Active';
const SHOW = { current: ['Active and onboarding', c => c.status === 'active'], onboarding: ['Onboarding', c => c.status === 'active' && stageOf(c) !== 'Active'], paused: ['Paused', c => c.status !== 'active'], all: ['Everyone', () => true] };
const copyBtn = (c, label = 'Copy link') => `<button class="kb kb-g kb-s" type="button" data-copy="/c/${escape(c.slug || c.code)}">${label}</button>`;
function creators(list, q, sort, dir, csrf, p = new URLSearchParams(), deletionQueue = '') {
  const show = SHOW[p.get('show')] ? p.get('show') : 'current', shown = list.filter(SHOW[show][1]);
  const owed = c => Object.values(c.metrics.money).reduce((t, v) => t + Number(v.pending || 0), 0);
  const back = c => Object.entries(c.metrics.money).filter(([, v]) => v.clawback_owed);
  const owing = shown.some(c => owed(c) > 0 || back(c).length);
  const cols = [['display_name', 'Creator'], ['stage', 'Stage'], ['clicks', 'Clicks'], ['registrations', 'Sign-ups'], ['partners', 'Partners'], ...(owing ? [['pending', 'Owed']] : []), ['last', 'Last active']];
  const link = k => qs('/admin/creators', { q, show, sort: k, dir: sort === k && dir === 'desc' ? 'asc' : 'desc' });
  const head = ([k, t]) => `<th class="${['display_name', 'stage', 'last'].includes(k) ? '' : 'r'}"${sort === k ? ` aria-sort="${dir === 'desc' ? 'descending' : 'ascending'}"` : ''}><a href="${link(k)}">${t}${sort === k ? (dir === 'desc' ? ' ↓' : ' ↑') : ''}</a></th>`;
  const search = `<form class="v-lcf" action="/admin/creators" method="get" role="search"><label class="v-srch"><input name="q" type="search" value="${escape(q)}" placeholder="Search creators" aria-label="Search creators"></label>${hidden('show', show)}${fmenu('Show', show, Object.entries(SHOW).map(([k, [label]]) => [k, escape(label), qs('/admin/creators', { q, show: k })]))}<span class="v-count">${shown.length} ${shown.length === 1 ? 'creator' : 'creators'}</span></form>`;
  const f = (name, label, type = 'text', extra = '') => fld(label, `<input name="${name}" type="${type}" required${extra}>`);
  const add = sheet('Add creator', 'Add creator', post('/admin/creators/add', csrf, `${f('first_name', 'First name', 'text', ' maxlength="80"')}${f('last_name', 'Last name', 'text', ' maxlength="80"')}${f('email', 'Email', 'email', ' maxlength="200"')}${f('phone', 'Phone', 'tel', ' maxlength="40"')}${fld('Main platform', `<select name="platform">${['Instagram', 'TikTok', 'YouTube', 'Facebook', 'LinkedIn', 'X'].map(x => `<option>${x}</option>`).join('')}</select>`)}${f('link', 'Profile link', 'url', ' placeholder="https://"')}${submit('Add creator')}`), 'primary');
  const mi = (v, label) => `<button class="kb kb-g kb-s" type="submit" form="bulk" name="one" value="${v}">${label}</button>`;
  const rowActs = c => `<span class="v-hold">${copyBtn(c)}${c.status === 'active' ? `${stageOf(c) !== 'Active' ? mi(`remind:${c.id}`, 'Send reminder') : ''}${mi(`pause:${c.id}`, 'Pause')}` : mi(`resume:${c.id}`, 'Resume')}</span>`;
  const row = c => { const o = owed(c), cur = Object.keys(c.metrics.money)[0] || 'aud';
    return `<tr data-href="/admin/creators/${c.id}"><td><a class="nm" href="/admin/creators/${c.id}">${escape(c.display_name)}</a></td><td>${stageOf(c)}</td><td class="r">${c.metrics.clicks || ''}</td><td class="r">${c.metrics.registrations || ''}</td><td class="r">${c.metrics.partners || ''}</td>${owing ? `<td class="r">${o > 0 ? amt(o, cur) : ''}${back(c).length ? `<span class="sub">${back(c).map(([k, v]) => amt(v.clawback_owed, k)).join(', ')} owed back</span>` : ''}</td>` : ''}<td title="${c.last ? date(c.last) : ''}">${c.last ? ago(c.last) : 'Never'}</td><td>${rowActs(c)}</td></tr>`; };
  // Row buttons post this form with their own one=action:id.
  const bulk = `<form id="bulk" action="/admin/creators/bulk" method="post" hidden>${hidden('csrf', csrf)}</form>`;
  const empty = q ? 'No creators match that search.' : show === 'current' ? 'No active creators yet.' : 'Nobody here.';
  return framed('Creators', `${h1('Creators', add)}${deletionQueue}${search}${bulk}${shown.length ? tbl(`${cols.map(head).join('')}<th></th>`, shown.map(row).join('')) : none(empty)}`, 'creators', csrf);
}
function creator(c, note, data, csrf, env, posts = { total: 0, week: 0, streak: 0 }, earn = null, p = new URLSearchParams()) {
  const id = c.id, m = data.current, tab = ['overview', 'links', 'payouts', 'settings'].includes(p.get('tab')) ? p.get('tab') : 'overview', u = t => `/admin/creators/${id}?${t === 'overview' ? '' : 'tab=' + t + '&amp;'}view=classic`;
  const links = data.links.filter(l => l.campaign).map(l => `<tr><td>${escape(l.label)}</td><td>${escape(pname[l.source] || l.source)}</td><td class="r">${l.clicks}</td><td class="r">${l.registrations}</td><td>${pill(l.archived_at ? 'Archived' : 'Active')}</td><td class="r">${act(`/admin/creators/${id}/links/${l.id}/${l.archived_at ? 'restore' : 'archive'}`, l.archived_at ? 'Restore' : 'Archive', csrf)}</td></tr>`).join('');
  // Settings: one row per setting, edits open in a sheet with a single Save.
  const row = (title, value, edit) => `<div class="st-r"><span><b>${title}</b><small>${value}</small></span><span class="v-hold">${edit}</span></div>`;
  const edit = (title, form) => sheet('Edit', title, form);
  const nameForm = post(`/admin/creators/${id}/name`, csrf, `${fld('Display name', `<input name="display_name" value="${escape(c.display_name)}" maxlength="60" required>`)}${submit('Save')}`);
  const rateForm = post(`/admin/creators/${id}/rate`, csrf, `${fld(`Commission rate in percent, 0 to 90. Empty is the standard ${escape(earn.terms.bp / 100)}%`, `<input name="rate" inputmode="decimal" maxlength="5" placeholder="5" value="${c.commission_rate_bp == null ? '' : escape(c.commission_rate_bp / 100)}">`)}${submit('Save')}`);
  const noteForm = post(`/admin/creators/${id}/note`, csrf, `${fld('Private note', `<textarea name="note" rows="6" maxlength="4000">${escape(note)}</textarea>`)}${submit('Save')}`);
  const evText = e => ({ click: 'Link click', registration: 'Workshop sign-up', attended: 'Attended the workshop', partner: 'Partner started', commission: 'Commission earned', reversal: 'Commission reversed', paid: 'Commission paid' })[e.kind] || e.kind;
  const recent = (data.events || []).slice(0, 12);
  const facts = `<dl class="v-dl"><div><dt>Creator code</dt><dd>${escape(c.code)}</dd></div><div><dt>Status</dt><dd>${pill(c.status === 'active' ? 'Active' : c.status)}</dd></div><div><dt>Agreement</dt><dd>${c.agreement_accepted_at ? 'Accepted ' + date(c.agreement_accepted_at) : 'Not accepted'}</dd></div><div><dt>Password</dt><dd>${c.password_hash ? 'Set' : 'Not set'}</dd></div><div><dt>Approved</dt><dd>${date(c.created_at)}</dd></div><div><dt>Main link</dt><dd>${escape(`${env.PUBLIC_URL}/c/${c.code}`)}</dd></div></dl>`;
  // Numbers as one sentence, never a tile grid. The Amount column shows only when a row has an amount.
  const n = (v, one, many = one + 's') => `${v} ${v === 1 ? one : many}`, earned = Object.entries(m.money).filter(([, v]) => v.earned).map(([cur, v]) => `${amt(v.earned, cur)} earned`);
  const summary = `<p class="lead">${[n(m.clicks, 'click'), n(m.registrations, 'sign-up'), `${m.attended} attended`, n(m.partners, 'partner'), n(posts.total, 'post'), ...earned].join(', ')} in the last 30 days.</p>`;
  const amounts = recent.some(e => e.currency);
  const panel = tab === 'overview' ? `${summary}${h2('Recent activity')}${recent.length ? tbl(`<th>When</th><th>Event</th>${amounts ? '<th class="r">Amount</th>' : ''}`, recent.map(e => `<tr><td>${date(e.ts)}</td><td>${escape(evText(e))}</td>${amounts ? `<td class="r">${e.currency ? amt(Number(e.amount), e.currency) : ''}</td>` : ''}</tr>`).join('')) : none('No activity in 30 days.')}${h2('Profile')}${facts}`
    : tab === 'links' ? (links ? tbl('<th>Label</th><th>Platform</th><th class="r">Clicks</th><th class="r">Sign-ups</th><th>Status</th><th></th>', links) : none('Only the main link so far.'))
    : tab === 'payouts' ? `<div class="st-b">${row(c.payout_details_enc ? (c.payout_method === 'bank' ? `Bank account ending ${escape(c.payout_last3)}` : 'Other method') : 'Not on file', c.payout_details_enc ? 'Viewing the full details is logged.' : 'The creator adds these in their settings.', c.payout_details_enc ? act(`/admin/creators/${id}/payout-details`, 'Show full details', csrf, '', 'This view is logged') : '')}</div>${earn ? `${h2('Seat sales')}${salesTable(earn.lines, true).replace(/<div class="empty"><h3>([^<]*)<\/h3><\/div>/, '<p class="v-more">$1.</p>').replace('<table>', '<table class="tbl">')}` : ''}`
    : `<div class="st-b">${row('Display name', escape(c.display_name), edit('Display name', nameForm))}${row('Commission rate', c.commission_rate_bp == null ? `Standard ${escape(earn.terms.bp / 100)}%` : escape(c.commission_rate_bp / 100) + '%', edit('Commission rate', rateForm))}${row('Private note', note ? escape(note.length > 80 ? note.slice(0, 80) + '…' : note) : 'Only you see this', edit('Private note', noteForm))}</div>`;
  const life = earn?.life || { registrations: 0, partners: 0, paid: 0 }, due = earn ? Math.max(0, earn.totals.available - earn.totals.owed) : 0;
  const ref = fld('Transfer reference', '<input name="reference" required maxlength="120">');
  const payBtn = earn?.open ? sheet('Pay request', 'Mark this payout paid', post(`/admin/payouts/${earn.open.id}/paid`, csrf, `${ref}${submit('Mark paid')}`), 'primary')
    : sheet(`Pay ${amt(due)}`, 'Mark all payable commission paid', post(`/admin/creators/${id}/pay`, csrf, `${hidden('amount', due)}${hidden('currency', 'aud')}${hidden('lines', earn.payKey)}${ref}${chk('confirm', 'I have sent this')}${submit('Mark paid')}`), 'primary');
  const copy = copyBtn(c, 'Copy their link').replace('kb-g', 'kb-p');
  const reinvite = act(`/admin/creators/${id}/reissue`, 'Send the invite again', csrf, 'primary', 'Their old private links stop working and they are signed out');
  // The bar shows the furthest stage reached; the line asks for what is still missing, money first.
  const onboarded = c.agreement_accepted_at && c.password_hash, at = 1 + (life.paid ? 7 : life.partners ? 6 : life.registrations ? 5 : posts.total ? 4 : onboarded ? 3 : 2);
  const missing = [!c.password_hash && 'set a password', !c.agreement_accepted_at && 'sign the agreement'].filter(Boolean).join(' and ');
  const bar = c.status !== 'active' ? journey(at, '', act(`/admin/creators/${id}/reactivate`, 'Reactivate', csrf, 'primary'), 'Paused. Their links do not credit them until you reactivate.')
    : earn?.open || due > 0 ? journey(at, earn?.open ? `They asked to be paid ${amt(Number(earn.open.amount_cents))}. Send the transfer, then record it.` : `${amt(due)} is payable now. Send the transfer, then record it.`, payBtn)
    : missing ? journey(at, `Next: they ${missing}. Send the invite again if they lost it.`, reinvite)
    : at === 4 ? journey(at, 'Ready to post. Next: their first post from the content kit.', copy)
    : at === 5 ? journey(at, `${posts.total} post${posts.total === 1 ? '' : 's'} so far. Next: the first workshop sign-up through their link.`, copy)
    : at === 6 ? journey(at, `${life.registrations} sign-up${life.registrations === 1 ? '' : 's'} so far. Next: one of them buys the partner seat.`, `<a class="kb kb-p kb-s" href="${u('links')}">See their links</a>`)
    : journey(at, life.paid ? 'Paid. New commission shows here once its hold ends.' : earn?.totals.next ? `Next commission is payable from ${date(earn.totals.next)}.` : 'Commission is on hold until its refund period ends.');
  const more = `<a class="kb kb-g kb-s" href="/admin/preview?creator=${id}">Preview their app</a>${copyBtn(c, 'Copy their link')}${c.status === 'active' ? act(`/admin/creators/${id}/deactivate`, 'Pause', csrf, '', 'Their links stop crediting them') : act(`/admin/creators/${id}/reactivate`, 'Reactivate', csrf)}`;
  // Access actions sit with the settings they change, which also keeps the header to one line on a phone.
  const access = tab === 'settings' ? `${h2('Access')}<div class="v-lcf">${act(`/admin/creators/${id}/reissue`, 'Reissue private links', csrf, '', 'Old links stop working')}${act(`/admin/creators/${id}/reset-password`, 'Reset password', csrf, '', 'Clear their password')}</div>` : '';
  return framed(c.display_name, `${h1(escape(c.display_name), more)}${bar}
${tabRow([['overview', u('overview'), 'Overview'], ['links', u('links'), 'Links'], ['payouts', u('payouts'), 'Payouts'], ['settings', u('settings'), 'Settings']], tab, 'Creator sections')}
<div id="${tab}">${panel}${access}</div>`, 'creators', csrf, ['/admin/creators', 'Creators']);
}
const kindPath = { content: '/admin/content', lesson: '/admin/training', announcement: '/admin/announcements' };
const kindName = { content: 'Content kit', lesson: 'Training', announcement: 'Announcements' };
function itemForm(kind, i, csrf, opts = {}) {
  const sel = (name, values, cur, names) => `<select name="${name}">${values.map(v => `<option value="${escape(v)}"${v === cur ? ' selected' : ''}>${escape(names ? names[v] : v)}</option>`).join('')}</select>`;
  const niches = [...new Set(['Anyone', ...(opts.niches || [])])];
  const media = i?.media_url ? `<span class="v-pfs"><span class="v-pf">${i.media_kind === 'video' ? `<video src="${escape(i.media_url)}" controls playsinline preload="metadata"></video>` : `<img src="${escape(i.media_url)}" alt="">`}</span></span>${chk('remove_media', 'Remove', '')}` : '';
  const text = (name, label, extra = '') => fld(label, `<input name="${name}" value="${escape(i?.[name])}"${extra}>`);
  return post(`/admin/items/${kind}/save`, csrf, `${i ? hidden('id', i.id) : ''}${text('title', 'Title', ' maxlength="140" required')}
${kind === 'lesson' ? `${text('section', 'Section', ' maxlength="80"')}${fld('Order', `<input name="position" type="number" min="0" max="9999" value="${escape(i?.position ?? 0)}">`)}${text('video_url', 'Video link (YouTube, Loom or Vimeo)', ' maxlength="500"')}` : ''}
${kind === 'content' ? `${fld('Platform', sel('platform', platforms, i?.platform || 'any', pname))}${fld('Order', `<input name="position" type="number" min="0" max="9999" value="${escape(i?.position ?? 0)}">`)}${fld('Niche', `<input name="section" list="niche-list" value="${escape(i?.section || 'Anyone')}" maxlength="80"><datalist id="niche-list">${niches.map(n => `<option value="${escape(n)}">`).join('')}</datalist>`)}${media}${i?.item_type ? hidden('item_type', i.item_type) : ''}${fld('Reel or image', `<input name="media" type="file" accept="video/mp4,video/quicktime,image/png,image/jpeg,image/webp"${i?.media_url ? '' : ' required'}>`)}` : ''}
${fld(kind === 'content' ? 'Caption' : 'Text, with ## for a heading, - for a list, **bold** and [text](https://link)', `<textarea name="body" rows="${kind === 'content' ? 8 : 12}" required>${escape(i?.body)}</textarea>`)}
${kind === 'announcement' ? chk('pinned', 'Pin to the top', i?.pinned ? ' checked' : '') : ''}${chk('published', 'Published', !i || i.published ? ' checked' : '')}${submit(i ? 'Save changes' : 'Add')}`, kind === 'content');
}
// Training and Announcements (and the classic Content kit): one row per item, the title opens it in a sheet.
function itemsPage(kind, list, editing, csrf, usage = null, p = new URLSearchParams()) {
  if (kind === 'content') list = list.filter(i => i.media_url); // the kit is images and reels only; text ideas stay in the Post feed
  const ST = { live: i => i.published, hidden: i => !i.published };
  const status = ST[p.get('status')] ? p.get('status') : '', plat = kind === 'content' && platforms.includes(p.get('platform')) ? p.get('platform') : '';
  const shown = list.filter(i => (!status || ST[status](i)) && (!plat || i.platform === plat));
  const u = o => qs(kindPath[kind], { status, platform: plat, ...o });
  const typeName = i => i.media_kind === 'video' ? 'Reel' : i.media_kind === 'image' ? 'Image' : sentence(i.item_type);
  const what = i => kind === 'content' ? `${escape(pname[i.platform])} · ${escape(typeName(i))}${i.section ? `<span class="sub">${escape(i.section)}</span>` : ''}` : kind === 'lesson' ? `${escape(i.section || 'Lessons')} · ${i.video_url ? 'Video' : 'Text'}` : date(i.created_at);
  const row = i => `<tr data-href="${kindPath[kind]}?edit=${i.id}"><td><a class="nm" href="${kindPath[kind]}?edit=${i.id}">${escape(i.title)}</a>${i.pinned ? '<span class="sub">Pinned</span>' : ''}</td><td>${what(i)}</td>${usage ? `<td class="r">${usage[i.id]?.n || 0}</td>` : ''}<td>${i.published ? 'Live' : 'Hidden'}</td><td class="r" title="${date(i.created_at)}">${ago(i.created_at)}</td></tr>`;
  const head = `<th>Title</th><th>${kind === 'content' ? 'Platform and type' : kind === 'lesson' ? 'Section' : 'Created'}</th>${usage ? '<th class="r">Times posted</th>' : ''}<th>Status</th><th class="r">Added</th>`;
  // ?edit=N opens the item as its own page, the way a doc opens in Linear.
  if (editing) return framed(editing.title, `${h1(escape(editing.title), act(`/admin/items/${kind}/${editing.id}/delete`, 'Delete', csrf, '', 'Delete this item'))}${itemForm(kind, editing, csrf, { niches: list.map(i => i.section).filter(Boolean) })}${kind !== 'content' ? `${h2('Preview')}<div class="v-ap-notes">${markdown(editing.body)}</div>` : ''}`, kind, csrf, [kindPath[kind], kindName[kind]]);
  const add = sheet('Add', 'Add new', itemForm(kind, null, csrf, { niches: list.map(i => i.section).filter(Boolean) }), 'primary');
  const tiles = ftiles([[u({ status: '' }), 'All', list.length, !status], [u({ status: 'live' }), 'Live', list.filter(ST.live).length, status === 'live'], [u({ status: 'hidden' }), 'Hidden', list.filter(ST.hidden).length, status === 'hidden']]);
  const menu = kind === 'content' ? fmenu('Platform', plat, [['', 'All', u({ platform: '' })], ...platforms.map(x => [x, escape(pname[x]), u({ platform: x })])]) : '';
  return framed(kindName[kind], `${h1(kindName[kind], add)}${list.length ? `<div class="v-tools">${tiles}${menu}</div>` : ''}${shown.length ? tbl(head, shown.map(row).join('')) : none(list.length ? 'Nothing matches.' : { content: 'No images or reels yet.', lesson: 'No lessons yet.', announcement: 'No announcements yet.' }[kind])}`, kind, csrf);
}
function payouts(list, csrf, requests = [], p = new URLSearchParams()) {
  const open = requests.filter(r => r.status === 'requested'), done = requests.filter(r => r.status !== 'requested');
  const counts = [open.length, list.length, done.length], tabs = ['requests', 'pending', 'history'];
  const tab = tabs.includes(p.get('tab')) ? p.get('tab') : tabs.find((t, i) => counts[i] > 0) || tabs[0], status = tab === 'history' && ['paid', 'cancelled'].includes(p.get('status')) ? p.get('status') : '';
  const u = o => qs('/admin/payouts', { view: 'classic', ...o });
  const ref = r => fld('Transfer reference', `<input name="reference" required maxlength="120" aria-label="Transfer reference for ${escape(r.display_name || r.name)}">`);
  const markPaid = r => sheet('Mark paid', 'Mark this payout paid', post(`/admin/payouts/${r.id}/paid`, csrf, `${ref(r)}${submit('Mark paid')}`), 'primary');
  const cancel = r => sheet('Cancel', 'Cancel this request', post(`/admin/payouts/${r.id}/cancel`, csrf, `${fld('Reason for cancelling', '<input name="reason" required maxlength="300">')}${submit('Cancel request')}`));
  const who = r => `<a class="nm" href="/admin/creators/${r.creator_id}">${escape(r.display_name || r.name)}</a> <span class="muted">${escape(r.code)}</span>`;
  const payAll = r => sheet('Mark paid', 'Mark all pending paid', post(`/admin/creators/${r.creator_id}/pay`, csrf, `${hidden('amount', r.payable)}${hidden('currency', r.currency)}${hidden('lines', r.lines)}${ref(r)}${chk('confirm', 'I have sent this')}${submit('Mark all pending paid')}`));
  const settle = r => act(`/admin/creators/${r.creator_id}/clawbacks`, 'Mark owed back recovered', csrf, '', 'Recovered');
  const dest = r => r.details_hash ? (r.payout_method === 'bank' ? `Bank account ending ${escape(r.payout_last3)}` : 'Other method') : '';
  const hist = done.filter(r => !status || r.status === status);
  const tiles = ftiles([[u({ tab: 'requests' }), 'Requests waiting', open.length, tab === 'requests'], [u({ tab: 'pending' }), 'Owed', list.length, tab === 'pending'], [u({ tab: 'history' }), 'History', done.length, tab === 'history']]);
  const panel = tab === 'requests' ? (open.length ? tbl('<th>Creator</th><th class="r">Amount (AUD)</th><th>Paid to</th><th>Requested</th><th></th>', open.map(r => `<tr><td>${who(r)}</td><td class="r">${amt(Number(r.amount_cents), r.currency)}</td><td>To ${dest(r)}</td><td>${date(r.requested_at)}</td><td><span class="v-hold">${markPaid(r)}${cancel(r)}</span></td></tr>`).join('')) : none('No open requests.'))
    : tab === 'pending' ? (list.length ? `<div class="v-acts"><a class="kb kb-g kb-s" href="/admin/payouts.csv">Export</a></div>${tbl('<th>Creator</th><th class="r">Commissions</th><th class="r" title="Amounts past their hold, less anything owed back">Payable now (AUD)</th><th></th>', list.map(r => `<tr><td>${who(r)}</td><td class="r">${r.n}</td><td class="r">${amt(r.payable, r.currency)}${r.waiting ? `<span class="sub">plus ${escape(money(r.waiting, r.currency))} waiting on fees</span>` : ''}${r.owed ? `<span class="sub">after ${escape(money(r.owed, r.currency))} owed back</span>` : ''}</td><td><span class="v-hold">${r.below ? `<span class="muted">Below the ${escape(money(r.minimum, 'aud'))} minimum</span>` : r.payable > 0 ? payAll(r) : ''}${r.owed ? settle(r) : ''}</span></td></tr>`).join(''))}` : none('No pending commission.'))
    : `<div class="v-acts">${fmenu('Status', status, [['', 'All', u({ tab })], ['paid', 'Paid', u({ tab, status: 'paid' })], ['cancelled', 'Cancelled', u({ tab, status: 'cancelled' })]])}</div>${hist.length ? tbl('<th>Creator</th><th class="r">Amount (AUD)</th><th>Status</th><th>Reference or reason</th>', hist.map(r => `<tr><td>${who(r)}</td><td class="r">${amt(Number(r.amount_cents), r.currency)}</td><td>${pill(r.status)}<span class="sub">${date(r.paid_at || r.requested_at)}</span></td><td>${escape(r.reference || r.cancel_reason || '')}</td></tr>`).join('')) : none('Nothing yet.')}`;
  return framed('Payouts', `${h1('Payouts')}<div class="v-tools">${tiles}</div><div id="${tab}">${panel}</div>`, 'payouts', csrf);
}
function payoutDetails(c, d, csrf) {
  const rows = !d ? none('Not on file.') : d.method === 'bank' ? `<dl class="v-dl"><div><dt>Account name</dt><dd>${escape(d.account_name)}</dd></div><div><dt>BSB</dt><dd>${escape(d.bsb)}</dd></div><div><dt>Account number</dt><dd>${escape(d.account_number)}</dd></div></dl>` : `<p class="lead">${escape(d.other)}</p>`;
  return framed('Payout details', `${h1('Payout details', '', 'This view was recorded in the change log.')}${rows}`, 'creators', csrf, [`/admin/creators/${c.id}`, c.display_name]);
}
const payoutsCsv = list => [['Creator', 'Code', 'Currency', 'Commissions', 'Payable now', 'Waiting on fees', 'Owed back'], ...list.map(r => [r.name, r.code, r.currency.toUpperCase(), r.n, (r.payable / 100).toFixed(2), (r.waiting / 100).toFixed(2), (r.owed / 100).toFixed(2)])]
  .map(r => r.map(v => '"' + String(v).replace(/"/g, '""').replace(/^[=+\-@]/, "'$&") + '"').join(',')).join('\r\n') + '\r\n';
const RECORD = { applications: 'Application', registrations: 'Workshop sign-up' };
function queues(q, csrf) {
  const sect = (title, n, table, empty, extra = '') => `${h2(`${title} <span class="muted">${n}</span>`, extra)}${n ? table : none(empty)}`;
  return framed('Sync issues', `${h1('Sync issues')}
${q.deletions?.length ? sect('Account deletion requests', q.deletions.length, tbl('<th>Creator</th><th>Requested</th>', q.deletions.map(r => `<tr><td><a href="/admin/creators/${r.creator_id}">${escape(r.code)}</a></td><td>${date(r.requested_at)}</td></tr>`).join(''))) : ''}
${sect('Sign-ups with no verified creator', q.unverified.length, tbl('<th>Person</th><th>Says they came from</th><th></th>', q.unverified.map(r => `<tr><td>${escape(r.data.first_name)} ${escape(r.data.last_name)}<span class="sub">${escape(r.data.email)}</span></td><td>${escape(r.code)}<span class="sub">${(r.flags || []).includes('click_unclear') ? `Not certain. ${escape(r.clicks || '')}` : (r.flags || []).includes('shared_click') ? 'Their page address had already signed someone else up' : 'Named by the page only, no click'}</span></td><td class="r">${act(`/admin/registrations/${r.id}/attribute`, 'Credit this creator', csrf)}${act(`/admin/registrations/${r.id}/dismiss`, 'Credit nobody', csrf)}</td></tr>`).join('')), 'No unverified sign-ups.')}
${sect('Payments needing review', q.payments.length, tbl('<th>Charge</th><th>Amount</th><th></th>', q.payments.map(p => `<tr><td>${escape(p.stripe_charge_id)}</td><td>${escape(money(p.gross, p.currency))}</td><td class="r">${act(`/admin/payments/${p.id}/approve`, 'Approve as seat', csrf)}</td></tr>`).join('')), 'No payments to review.')}
${sect('Not sent to GHL', q.unrelayed.length, tbl('<th>Record</th><th>Person</th><th>Status</th><th></th>', q.unrelayed.map(r => `<tr><td>${RECORD[r.table] || escape(r.table)} ${escape(r.id)}</td><td>${escape(r.data.first_name)} ${escape(r.data.last_name)}</td><td>${pill(r.relay_error ? 'Error' : 'Not confirmed')}${r.relay_error ? `<span class="sub">${escape(r.relay_error)}</span>` : ''}</td><td class="r">${act(`/admin/${r.table}/${r.id}/resend`, 'Resend', csrf)}</td></tr>`).join('')), 'Everything reached GHL.', q.unrelayed.length > 1 ? act('/admin/queues/resend-all', 'Resend all', csrf) : '')}`, 'queues', csrf);
}
module.exports = { attention, sentence, hubPill, hubAct, h1, h2, none, pill, act, sheet, fld, chk, submit, post, tbl, tabRow, ftiles, date, amt, qs, fmenu, framed, changeLog, creators, creator, itemsPage, payouts, payoutDetails, payoutsCsv, queues, kindPath };
