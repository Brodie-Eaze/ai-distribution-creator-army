const { platformNames, platforms, columns } = require('./portal');
// Content hash on the stylesheet link, so a deploy is seen at once despite the one day cache.
// Versioned like hub.css so a deploy never serves yesterday's cached script.
const UI_JS = '/ui.js?v=' + require('node:crypto').createHash('sha1').update(require('node:fs').readFileSync(require('../paths').frontendFile('ui.js'))).digest('hex').slice(0, 10);
const HUB_CSS = '/hub.css?v=' + require('node:crypto').createHash('sha1').update(require('node:fs').readFileSync(require('../paths').frontendFile('hub.css'))).digest('hex').slice(0, 10);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hidden = (key, value) => `<input type="hidden" name="${key}" value="${escape(value)}">`;
// One money format everywhere: AUD as $10.00 (labels say AUD once); any other currency keeps its code.
const money = (value, currency) => { const n = new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(value) / 100); return `${value < 0 ? '-' : ''}${currency.toLowerCase() === 'aud' ? '$' + n : currency.toUpperCase() + ' ' + n}`; };
const moneyList = values => Object.entries(values).sort(([a], [b]) => a.localeCompare(b)).map(([currency, value]) => escape(money(value, currency))).join('<br>') || '$0.00';
const copyScript = `document.querySelectorAll('[data-copy]').forEach(button => {
  button.addEventListener('click', async () => {
    const input = document.getElementById(button.dataset.copy);
    const box = button.closest('.copyrow, article'), status = box.matches?.('article') ? box.querySelector('.status') : box.nextElementSibling;
    const value = 'value' in input ? input.value : input.textContent + (button.dataset.append ? '\\n\\n' + button.dataset.append : '');
    try { await navigator.clipboard.writeText(value); status.textContent = 'Copied.'; }
    catch { if (input.select) { input.focus(); input.select(); } status.textContent = 'Select the text and copy it.'; }
  });
});`;
// Rail icons: our own simple line drawings, 24 grid, stroked in currentColor.
const ICONS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  analytics: 'M4 20h16M7 16v-5M12 16V6M17 16v-8',
  inbox: 'M3 13h5l1.5 3h5l1.5-3h5M5.5 4h13l2.5 9v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2.5 21a6.5 6.5 0 0 1 13 0M16 3.5a4 4 0 0 1 0 7.5M18 14.5a6 6 0 0 1 3.5 6.5',
  layers: 'M12 3 2.5 8 12 13l9.5-5zM2.5 12.5 12 17.5l9.5-5M2.5 17 12 22l9.5-5',
  book: 'M4 19V5a2 2 0 0 1 2-2h14v14H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h14v-4',
  megaphone: 'M3 10v4a1 1 0 0 0 1 1h2l6 4V5L6 9H4a1 1 0 0 0-1 1zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12',
  wallet: 'M19 7V5a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V6M16.5 14h.01',
  check: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.8 2.8L16 9.5',
  queue: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  settings: 'M20 7h-9M14 17H5M17 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM7 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  bell: 'M6 16v-5a6 6 0 1 1 12 0v5l2 2H4zM10 21h4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  trophy: 'M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0V2z',
  target: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  plug: 'M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z',
  x: 'M18 6 6 18M6 6l12 12',
  updown: 'M7 15l5 5 5-5M7 9l5-5 5 5',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  plus: 'M12 5v14M5 12h14',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  chev: 'M6 9l6 6 6-6',
  right: 'M9 6l6 6-6 6',
  dots: 'M12 5.5h.01M12 12h.01M12 18.5h.01',
  pen: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  key: 'M14.5 9.5a4 4 0 1 0-1.4 3L20 19.5M17 16.5l2-2',
  inboxtray: 'M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
  logout: 'M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h10',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  tag: 'M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM7.5 7.5h.01',
  columns: 'M4 4h16v16H4zM9.5 4v16M14.5 4v16',
  spark: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01',
  sparkle: 'M11 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z'
};
// Platform tiles: the platform's colour with our own simple line glyph, no third-party artwork.
const GLYPH = {
  instagram: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="3.8"/><path d="M17 7h.01"/>',
  tiktok: '<path d="M13.5 3.5v11a3.5 3.5 0 1 1-3.5-3.5M13.5 3.5c.6 2.6 2.4 4.3 5 4.6"/>',
  youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="m10 9.3 4.6 2.7-4.6 2.7z"/>',
  linkedin: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M8 10.5V16M8 7.8h.01M11.5 16v-5.5M11.5 13a2.5 2.5 0 0 1 5 0v3"/>',
  facebook: '<path d="M14.5 3.5H13a3.5 3.5 0 0 0-3.5 3.5v3H7.5v3.2h2V20.5h3.2v-7.3h2.4l.5-3.2h-2.9V7.6a1 1 0 0 1 1-1h1.8z"/>',
  zoom: '<rect x="2.5" y="6.5" width="13" height="11" rx="3"/><path d="m15.5 10.5 6-3.5v10l-6-3.5"/>',
  x: '<path d="M5 4.5 19 19.5M19 4.5 5 19.5"/>',
  agent: '<rect x="5" y="7" width="14" height="11" rx="3"/><path d="M12 3.5V7M9.5 12h.01M14.5 12h.01M9.5 15h5"/>',
  any: '<path d="M12 3 2.5 8 12 13l9.5-5zM2.5 12.5 12 17.5l9.5-5M2.5 17 12 22l9.5-5"/>',
  drop: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>'
};
const glyph = v => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPH[v] || GLYPH.any}</svg>`;
// 40px card logo tile (cls 'ptile') or cloud tile (cls 'ct cN'), coloured per platform.
const ptile = (v, cls = 'ptile') => `<span class="${cls} p-${GLYPH[v] ? v : 'any'}">${glyph(v)}</span>`;
// Icons whose shape reads well filled; the rail fills them when active.
const icon = (name, size = 16) => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
const initials = name => escape(String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?');
// Our own brand glyph: blue tile with an upward A stroke. Not anyone else's logo.
const MARK = '<img class="mark" src="/brand/mark-sm.svg" width="20" height="20" alt="">';
const wordmark = (href, tag = 'a') => tag === 'a' ? `<a class="word" href="${href}">${MARK}AI Distribution</a>` : `<p class="word">${MARK}AI Distribution</p>`;
// Empty state: body text is no longer shown: empty states are a light title and one action.
const emptyState = (title, body = '', cta = '') => `<div class="empty"><h3>${title}</h3>${cta}</div>`;
// Dialog (shadcn): a native <dialog> opened with showModal() by ui.js, so it sits in the top layer above sticky headers and
// stacking contexts, traps focus and closes on Escape. ui.js adds the Cancel button beside the form's submit and returns focus.
let dlgSeq = 0;
const dlg = (trigger, title, inner, cls = '', open = false, kind = '') => { const id = `dlg-${++dlgSeq}`; return `<span class="dlg"><button class="btn ${cls}" type="button" data-dialog="${id}" aria-haspopup="dialog">${trigger}</button><dialog class="modal${kind}" id="${id}" aria-labelledby="${id}-t"${open ? ' data-open' : ''}><div class="mhead"><h2 id="${id}-t">${title}</h2><button class="btn ghost sq mclose" type="button" data-close aria-label="Close">${icon('x')}</button></div>${inner}</dialog></span>`; };
// Sheet: the same dialog, sliding in from the right for side detail and longer forms.
const sheet = (trigger, title, inner, cls = '', open = false) => dlg(trigger, title, inner, cls, open, ' sheet');
// Range pills under a balance chart (24px, radius 8).
const rpills = (href, current, list) => `<nav class="rpills" aria-label="Chart range">${list.map(([v, t]) => `<a href="${href}${href.includes('?') ? '&amp;' : '?'}range=${v}"${String(current) === String(v) ? ' aria-current="true"' : ''}>${t}</a>`).join('')}</nav>`;
// Text rail, no icons (house rule). The collapsed rail shows the label's first letter; the label becomes a tooltip.
const railLink = (href, label, ic, current) => `<a class="ri" href="${href}"${current ? ' aria-current="page"' : ''}>${ic && ICONS[ic] ? `<span class="ri-g" aria-hidden="true">${icon(ic, 16)}</span>` : `<span class="ri-i" aria-hidden="true">${escape(String(label)[0])}</span>`}<span class="tip">${label}</span></a>`;
// Rail group heading: shown with the labelled rail (1280 and wider), a small gap on the icon rail.
const railGroup = label => `<p class="railgrp">${label}</p>`;
// Search pill with the Cmd+K hint. ui.js focuses the input on Cmd+K or Ctrl+K.
const KBD = '<kbd class="kbd" aria-hidden="true">⌘K</kbd>';
// List toolbar: search filters the rows or cards on screen (ui.js) unless a server search form is passed in. Export downloads the visible rows unless a CSV route exists.
const toolbar = (menus = '', exportHref = '', search = '', opt = {}) => `<div class="toolbar">${search || `<label class="searchbar">${icon('search', 16)}<input type="search" data-filter placeholder="Search" aria-label="Search this list"></label>`}${menus}${opt.end ?? `${exportHref ? `<a class="btn ghost push" href="${exportHref}">Export</a>` : '<button class="btn ghost push" type="button" data-export>Export</button>'}<details class="fmenu cols"><summary class="btn sq" aria-label="Columns">${icon('columns')}</summary><div class="pop" data-cols></div></details>`}</div>`;
// Sticky pager under a table.
// Row count only. A pager appears when a list really pages, never a dead one.
const tfoot = (n, noun) => `<div class="tfootbar"><span>${n} ${noun}${n === 1 ? '' : 's'}</span></div>`;
const tabBar = (items, active, label) => `<nav class="utabs" aria-label="${label}">${items.map(([k, h, t, extra = '']) => `<a href="${h}"${k === active ? ' aria-current="page"' : ''}>${t}${extra}</a>`).join('')}</nav>`;
// Shared <head>: fonts, brand icons, the stylesheet and ui.js (not deferred: it sets the saved sidebar state before paint).
const head = title => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="dark"><title>${escape(title)}</title><link rel="icon" href="/brand/favicon.svg" type="image/svg+xml"><link rel="icon" href="/brand/favicon-32.png" sizes="32x32" type="image/png"><link rel="apple-touch-icon" href="/brand/apple-touch-icon.png"><meta property="og:title" content="${escape(title)}"><meta property="og:image" content="/brand/og.png"><meta name="theme-color" content="#000000"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&amp;display=block"><link rel="stylesheet" href="${HUB_CSS}"><script src="${UI_JS}"></script></head>`;
// Sidebar footer user menu (shadcn NavUser): avatar, name, a line under it, and a dropdown that opens upward.
const userMenu = (name, sub, items, current = false) => `<details class="menu umenu"><summary class="ubtn"${current ? ' aria-current="page"' : ''}><span class="avatar">${initials(name)}</span><span class="utext"><b>${escape(name)}</b><span>${escape(sub)}</span></span><svg class="ic upd" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 15l5 5 5-5M7 9l5-5 5 5"/></svg></summary><div class="pop"><div class="pophead"><span class="avatar">${initials(name)}</span><span class="utext"><b>${escape(name)}</b><span>${escape(sub)}</span></span></div><hr class="sep">${items}</div></details>`;
// shadcn sidebar block: brand header, grouped menu (collapsible to icons), user footer; an inset with a header bar holding the
// sidebar trigger, breadcrumb, the Cmd+K command button and the page tools. Shared by the hub and the console.
function frame({ cls, title, home = '/', sub = '', crumbs = '', right = '', rail, railFoot = '', foot = '', banner = '', body, mainCls = '', footer = '', script = '', search = '', pages = [] }) {
  const brand = `<a class="sb-brand" href="${home}"><span class="sb-logo"><img src="/brand/mark-sm.svg" width="20" height="20" alt=""></span><span class="sb-text"><b>AI Distribution</b><span>${escape(sub)}</span></span></a>`;
  const cmd = `<button class="cmdbtn" type="button" data-cmdk${search ? ` data-search="${escape(search)}"` : ''}>${icon('search', 16)}<span>Search</span>${KBD}</button>`;
  const trigger = `<button class="btn ghost sq sb-trigger" type="button" data-sidebar aria-label="Toggle sidebar"><svg class="ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v16H4zM9 4v16"/></svg></button>`;
  return `${head(title)}<body class="app ${cls}"><a class="skip" href="#content">Skip to content</a><div class="sb-wrap"><aside class="sidebar"><div class="sb-head">${brand}</div><nav class="sb-content rail" aria-label="Main">${rail}</nav><div class="sb-foot">${railFoot}${foot}</div></aside><div class="inset"><header class="topbar">${trigger}<span class="vsep" aria-hidden="true"></span>${crumbs ? `<nav class="bcrumb" aria-label="Breadcrumb">${crumbs}</nav>` : ''}${cmd}<div class="topright">${right}</div></header>${banner}<main id="content" class="main${mainCls}"><div class="col">${body}${footer}</div></main>${require('./demo').foot()}</div></div><div class="toaster" aria-live="polite"></div><template id="cmdk-pages">${pages.map(([h, t, g]) => `<a href="${escape(h)}" data-group="${escape(g)}">${escape(t)}</a>`).join('')}</template>${script}</body></html>`;
}
// Numbers as one compact table row (label over value), never boxed tiles. items: [label, valueHtml, tooltip].
const figTable = (items, label = 'Figures') => `<div class="table-wrap figs"><table aria-label="${escape(label)}"><thead><tr>${items.map(([l, , t]) => `<th scope="col"${t ? ` title="${escape(t)}" class="hastip"` : ''}>${l}</th>`).join('')}</tr></thead><tbody><tr>${items.map(([, v]) => `<td>${v}</td>`).join('')}</tr></tbody></table></div>`;
const NAV = [['workshops','/hub/workshops','Workshops','megaphone'], ['home', '/hub', 'Home', 'home'], ['content', '/hub/content', 'Content', 'bolt'], ['campaigns', '/hub/campaigns', 'Campaigns', 'target'], ['training', '/hub/training', 'Training', 'book'], ['links', '/hub/links', 'Links', 'link'], ['results', '/hub/results', 'Results', 'trend'], ['leaderboard', '/hub/leaderboard', 'Leaderboard', 'trophy'], ['payouts', '/hub/payouts', 'Payouts', 'wallet']];
const GROUPS = { home: [['home', '/hub', 'Overview', 'start'], ['rules', '/hub/rules', 'Rules check', 'rules']],
  content: [['content', '/hub/content', 'Captions and scripts'], ['drop', '/hub/drop', 'Weekly drop'], ['hooks', '/hub/hooks', 'Hooks'], ['offer', '/hub/offer', 'Know the offer']],
  campaigns: [['campaigns', '/hub/campaigns', 'Campaigns'], ['campaign-posts', '/hub/campaign-posts', 'My posts']] };
const groupOf = active => Object.keys(GROUPS).find(g => GROUPS[g].some(([k]) => k === active));
const HUB_GROUPS = [['Grow', ['home', 'content', 'campaigns', 'training']], ['Track', ['links', 'workshops', 'results', 'leaderboard', 'payouts']]];
function page(title, body, active = 'home', nonce = '', opts = {}) {
  if (opts.px) return opts.px(title, body, active);
  const base = opts.base || '', done = opts.done || {}, group = groupOf(active), byKey = Object.fromEntries(NAV.map(n => [n[0], n]));
  const rail = HUB_GROUPS.map(([, keys]) => keys.map(k => { const [, h, t, ic] = byKey[k]; return railLink(base + h, t, ic, k === active || k === group); }).join('')).join('');
  const tabs = group ? tabBar(GROUPS[group].map(([k, h, t, step]) => [k, base + h, t, step && done[step] ? '<span class="tick done" aria-hidden="true"></span><span class="sr"> (done)</span>' : '']), active, ({ home: 'Your path', content: 'Content kit', campaigns: 'Campaigns' })[group]) : '';
  const navName = Object.fromEntries(NAV.map(([k, , t]) => [k, t]));
  const pages = [...NAV.map(([, h, t]) => [base + h, t, 'Pages']), ...Object.values(GROUPS).flat().filter(([k]) => !navName[k]).map(([, h, t]) => [base + h, t, 'Pages']), [base + '/hub/settings', 'Settings', 'Pages']];
  const top = group ? navName[group] : navName[active];
  const crumbs = `<a href="${base}/hub">Creator Army</a>${top && top !== title ? `<span aria-hidden="true">/</span><a href="${base}${(NAV.find(n => n[0] === (group || active)) || [])[1]}">${escape(top)}</a>` : ''}<span aria-hidden="true">/</span><span aria-current="page">${escape(title)}</span>`;
  const content = group && !opts.noTabs ? body.replace('</header>', '</header>' + tabs) : body;
  const foot = userMenu(opts.who || 'You', 'Creator', `<a class="mi" href="${base}/hub/settings">Settings</a><a class="mi" href="${base}/hub/links">New link</a>${opts.csrf && !opts.readonly ? `<hr class="sep"><form action="/me/signout" method="post">${hidden('csrf', opts.csrf)}<button class="mi" type="submit">Sign out</button></form>` : ''}`, ['settings', 'accounts'].includes(active));
  return frame({ cls: 'hub', title: `${title} | AI Distribution`, home: base + '/hub', sub: 'Creator Army', crumbs, right: tools(opts, base), rail, foot, banner: opts.banner || '', pages, search: opts.readonly ? '' : '/hub/search.json',
    body: opts.readonly ? `<div class="readonly">${content}</div>` : content, script: nonce ? `<script nonce="${escape(nonce)}">${copyScript}</script>` : '' });
}
// Level chip, notifications and the How it works link. No header avatar: the sidebar footer holds the user.
// SVG attributes only: the CSP blocks inline styles.
function tools(opts, base) {
  const lv = opts.level, bell = opts.bell;
  const week = Date.now() - 7 * 86400000, fresh = (bell || []).filter(n => +new Date(n.ts) >= week).length;
  const list = bell ? `<details class="bell"><summary aria-label="Notifications">${icon('bell')}${fresh ? `<span class="badge"><span class="sr">${fresh} new</span></span>` : ''}</summary><div class="pop"><p class="pophead">Notifications</p>${bell.length ? `<ol>${bell.map(n => `<li><a href="${base}${escape(n.href)}">${escape(n.title)}</a><span class="meta">${escape(new Date(n.ts).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }))}</span></li>`).join('')}</ol>` : '<p class="meta">Nothing new in 30 days.</p>'}</div></details>` : '';
  const bar = lv ? `<svg class="lvbar" viewBox="0 0 64 4" preserveAspectRatio="none" aria-hidden="true"><rect class="track" width="64" height="4" rx="2"/>${lv.n ? `<rect class="fill" width="${Math.max(4, Math.min(64, lv.n / Math.max(1, lv.of) * 64)).toFixed(1)}" height="4" rx="2"/>` : ''}</svg>` : '';
  const capsule = lv ? `<a class="lvl" href="${base}/hub/results" aria-label="Your level and results" title="Level ${lv.n} of ${lv.of}"><span class="lvn" aria-hidden="true">${lv.n}</span><span class="level"><span class="lvtext">Level ${lv.n}<span class="sr"> of ${lv.of}</span></span>${bar}</span></a>` : '';
  const spark = `<a class="iconbtn" href="${base}/hub/offer" aria-label="How it works" data-tip="How it works">?</a>`;
  return spark + list + capsule;
}
const copyLink = (link, id, label) => `<div class="copyrow"><input id="${id}" aria-label="${escape(label)}" value="${escape(link)}" readonly><button class="btn" type="button" data-copy="${id}">Copy link</button></div><p class="status" role="status"></p>`;
function query(data, changes = {}) {
  const values = { range: data.range.range, sort: data.sort, dir: data.dir, status: data.status, type: data.type, ...changes };
  return '?' + escape(new URLSearchParams(Object.entries(values).filter(([, value]) => value)).toString());
}
// URLs use the creator's link name (spec 6.2); the old creator code keeps working but is no longer shown.
const linkUrl = (env, share, campaign, sub) => `${share.host || env.PUBLIC_URL}/c/${share.slug || ''}${campaign ? '/' + campaign : ''}${sub ? '?sub=' + encodeURIComponent(sub) : ''}`;
const qrHref = url => url.replace(/\?.*$/, '') + '/qr.svg' + (url.includes('?') ? url.slice(url.indexOf('?')) : '');
function trackingLinks(c, env, data, csrf) {
  const share = data.share;
  const row = link => { const url = linkUrl(env, share, link.campaign, link.sub_id); return `<article class="link-row"><div class="link-heading"><h3>${escape(link.label)}</h3>${link.campaign ? `<form method="post" action="/me/links/${link.id}/${link.archived_at ? 'restore' : 'archive'}">${hidden('csrf', csrf)}${hidden('range', data.range.range)}<button class="btn" type="submit">${link.archived_at ? 'Restore' : 'Archive'}</button></form>` : ''}</div>${link.status === 'paused' ? `<p class="status">Paused by the team${link.status_reason ? ': ' + escape(link.status_reason) : ''}.</p>` : ''}${copyLink(url, `link-${link.id || 'main'}`, link.label)}<a class="btn" href="${escape(qrHref(url))}" target="_blank" rel="noopener">QR code</a></article>`; };
  const slugForm = share.canChangeSlug ? `<form class="link-form" action="/me/slug" method="post">${hidden('csrf', csrf)}${hidden('range', data.range.range)}<div class="field"><label for="slug">Your link name</label><input id="slug" name="slug" value="${escape(share.slug)}" minlength="3" maxlength="30" pattern="[a-z0-9]+(-[a-z0-9]+)*" required></div><p>You can change this once. The old name keeps working.</p><button class="btn" type="submit">Change link name</button></form>` : '<p>Your link name is set. Ask the team if you need another change.</p>';
  return `<section class="card" aria-labelledby="tracking-title"><h2 id="tracking-title">Tracking links</h2><p>Your code: <strong>${escape(share.slug)}</strong>. If someone loses your link they can type it when they sign up.</p>${slugForm}${data.links.filter(l => !l.archived_at).map(row).join('')}${data.links.some(l => l.archived_at) ? `<details><summary>Archived</summary>${data.links.filter(l => l.archived_at).map(row).join('')}</details>` : ''}<form class="link-form" action="/me/links" method="post">${hidden('csrf', csrf)}${hidden('range', data.range.range)}<div class="field"><label for="link-label">Label</label><input id="link-label" name="label" maxlength="60" required></div><div class="field"><label for="link-source">Platform</label><select id="link-source" name="source">${platforms.map(p => `<option value="${p}">${escape(p === 'x' ? 'X' : p[0].toUpperCase() + p.slice(1))}</option>`).join('')}</select></div><div class="field"><label for="link-sub">Sub-ID (optional)</label><input id="link-sub" name="sub_id" maxlength="64" pattern="[A-Za-z0-9_-]*"></div><p>Use a different sub-ID for each post to see which one worked.</p><button class="btn" type="submit">Create link</button></form></section>`;
}
function headlines(data) {
  // The change against the previous period lives in the label's tooltip, so cells stay label plus number.
  const change = (current, previous, format = String) => data.previous ? `${current > previous ? '+' : ''}${format(current - previous)} vs previous ${data.range.range} days` : '';
  const conv = { registrations: ['clicks', 'clicks'], attended: ['registrations', 'sign-ups'], partners: ['attended', 'attended'] };
  const rate = key => conv[key] && data.current[conv[key][0]] ? `${data.current[key]} of ${data.current[conv[key][0]]} ${conv[key][1]}` : '';
  const number = (label, key) => [label, data.current[key], [rate(key), change(data.current[key], data.previous?.[key])].filter(Boolean).join('. ')];
  const currencies = [...new Set([...Object.keys(data.current.money), ...Object.keys(data.previous?.money || {})])].sort();
  const monetary = (label, key, full) => [label, currencies.length ? currencies.map(currency => escape(money(data.current.money[currency]?.[key] || 0, currency))).join('<br>') : '0', [full, ...currencies.map(currency => change(data.current.money[currency]?.[key] || 0, data.previous?.money[currency]?.[key] || 0, n => money(n, currency))).filter(Boolean)].join('. ')];
  return `${figTable([number('Link clicks', 'clicks'), number('Sign-ups', 'registrations'), number('Attended', 'attended'), number('Partners', 'partners'), ...data.countsOnly ? [] : [monetary('Earned', 'earned', 'Commission earned'), monetary('Pending', 'pending', 'Commission pending'), monetary('Paid', 'paid', 'Commission paid')]], 'Results')}${Object.values(data.current.money).some(m => m.fee_pending) ? '<p class="meta">Some commission amounts are awaiting confirmation. These amounts are provisional.</p>' : ''}`;
}
const labels = ['Link', 'Clicks', 'Sign-ups', 'Attended', 'Partners', 'Commission earned', 'Conversion'];
function performance(title, id, items, data, path = '/hub/results') {
  // countsOnly (read API, creator scope): no commission column (ADR-0010).
  const keep = i => !(data.countsOnly && columns[i] === 'earned');
  const headings = labels.map((label, i) => {
    if (!keep(i)) return '';
    const col = columns[i], selected = data.sort === col, direction = selected && data.dir === 'asc' ? 'desc' : 'asc';
    return `<th scope="col"${i ? ' class="num"' : ''}${selected ? ` aria-sort="${data.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}><a href="${path}${query(data, { sort: col, dir: direction })}#${id}">${i === 0 && id === 'platforms' ? 'Platform' : label}</a></th>`;
  }).join('');
  const table = rows => `<div class="table-wrap" role="region" aria-label="${title}" tabindex="0"><table><thead><tr>${headings}</tr></thead><tbody>${rows.map(r => `<tr><th scope="row">${escape(r.label)}</th><td class="num">${r.clicks}</td><td class="num">${r.registrations}</td><td class="num">${r.attended}</td><td class="num">${r.partners}</td>${data.countsOnly ? '' : `<td class="num">${moneyList(r.money)}</td>`}<td class="num">${escape(new Intl.NumberFormat('en-AU', { maximumFractionDigits: 1 }).format(r.conversion))} per 100 clicks</td></tr>`).join('')}</tbody></table></div>`;
  const active = items.filter(r => !r.archived_at), archived = items.filter(r => r.archived_at);
  return `<section class="card" id="${id}" aria-labelledby="${id}-title"><h2 id="${id}-title">${title}</h2>${active.length ? table(active) : '<p>No activity in this period.</p>'}${archived.length ? `<details><summary>Archived</summary>${table(archived)}</details>` : ''}</section>`;
}
// Analytics chart: dashed grid, y labels on the right, a blue clicks line with a soft fill and points, a blue sign-ups line, legend below.
function chart(daily) {
  const max = Math.max(1, ...daily.flatMap(r => [r.clicks, r.registrations])), width = 900, height = 230, left = 8, right = 40, top = 12, bottom = 30;
  const step = (width - left - right) / Math.max(1, daily.length), baseline = height - bottom, plot = baseline - top;
  const x = i => left + (i + .5) * step, y = value => baseline - value / max * plot;
  const grid = [1, .75, .5, .25].map(f => `<line class="grid" x1="${left}" x2="${width - right}" y1="${(baseline - f * plot).toFixed(1)}" y2="${(baseline - f * plot).toFixed(1)}"/><text x="${width - 4}" y="${(baseline - f * plot + 4).toFixed(1)}" text-anchor="end">${Math.round(max * f)}</text>`).join('');
  const pts = k => daily.map((r, i) => `${x(i).toFixed(2)},${y(r[k]).toFixed(2)}`).join(' ');
  const dots = daily.length <= 31 ? daily.map((r, i) => `<circle class="pt" cx="${x(i).toFixed(2)}" cy="${y(r.clicks).toFixed(2)}" r="3.5"><title>${r.day}: ${r.clicks} clicks</title></circle>`).join('') : '';
  const fill = daily.length ? `<polygon class="area" fill="url(#gfill)" points="${x(0).toFixed(2)},${baseline} ${pts('clicks')} ${x(daily.length - 1).toFixed(2)},${baseline}"/>` : '';
  const indices = [...new Set([0, Math.floor((daily.length - 1) / 2), daily.length - 1])].filter(i => daily[i]);
  const sum = k => daily.reduce((a, r) => a + r[k], 0);
  return `<section class="card" aria-labelledby="daily-title"><h2 id="daily-title">Daily activity</h2><div class="chart" role="region" aria-label="Daily chart" tabindex="0"><svg viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="chart-title chart-desc"><title id="chart-title">Daily clicks and registrations</title><desc id="chart-desc">The solid line shows clicks, the second line shows registrations. Daily values are in the table below. Dates use UTC.</desc><defs><linearGradient id="gfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b82f6" stop-opacity=".32"/><stop offset="1" stop-color="#3b82f6" stop-opacity="0"/></linearGradient></defs>${grid}<line class="axis" x1="${left}" x2="${width - right}" y1="${baseline}" y2="${baseline}"/><text x="${width - 4}" y="${baseline + 4}" text-anchor="end">0</text>${fill}<polyline class="line" points="${pts('clicks')}"/><polyline class="registration-line" points="${pts('registrations')}"/>${dots}${indices.map(i => `<text x="${x(i)}" y="${height - 8}" text-anchor="${i === 0 ? 'start' : i === daily.length - 1 ? 'end' : 'middle'}">${daily[i].day}</text>`).join('')}</svg></div><div class="legend"><span><i class="sw s1"></i>Clicks <b>${sum('clicks')}</b></span><span><i class="sw s2"></i>Registrations <b>${sum('registrations')}</b></span><span class="meta">${daily.length === 365 ? 'Last 365 days, UTC' : 'UTC'}</span></div><details><summary>Daily activity as a table</summary><div class="table-wrap" role="region" aria-label="Daily activity" tabindex="0"><table><thead><tr><th scope="col">Date (UTC)</th><th scope="col">Clicks</th><th scope="col">Registrations</th></tr></thead><tbody>${daily.map(r => `<tr><th scope="row">${r.day}</th><td>${r.clicks}</td><td>${r.registrations}</td></tr>`).join('')}</tbody></table></div></details></section>`;
}
// Area chart (shadcn chart): a blue line over a fading fill, y ticks on the left, first, middle and last dates below,
// a hover tooltip from ui.js. With no data it draws a flat zero line, never an invented trend.
function areaChart(daily, label = 'Clicks and sign-ups', series = [['clicks', 'Clicks'], ['registrations', 'Sign-ups']], fmt = String) {
  // Round axis: the top tick is the next even step (2, 4, 6, 8 or 10 times a power of ten) above the highest value, so the middle tick is whole too.
  const top = Math.max(2, ...series.flatMap(([k]) => daily.map(r => Number(r[k]) || 0))), step = 10 ** Math.floor(Math.log10(top));
  const w = 700, h = 200, pad = 8, n = Math.max(1, daily.length - 1), max = [2, 4, 6, 8, 10].map(f => f * step).find(v => v >= top);
  const X = i => (pad + i / n * (w - pad * 2)).toFixed(1), Y = v => (h - pad - v / max * (h - pad * 2)).toFixed(1);
  const line = key => daily.map((r, i) => `${X(i)},${Y(r[key])}`).join(' ');
  const total = key => daily.reduce((a, r) => a + r[key], 0);
  const [k1] = series[0], empty = series.every(([k]) => !daily.some(r => Number(r[k])));
  if (empty) return `<p class="cempty" role="img" aria-label="${escape(label)}, nothing yet">Nothing yet</p>`;
  const legend = series.length < 2 ? '' : `<figcaption class="legend">${series.map(([k, t], i) => `<span><i class="sw s${i + 1}"></i>${t} <b>${escape(fmt(total(k)))}</b></span>`).join('')}</figcaption>`;
  const plot = empty ? `<line class="ph-line" x1="${pad}" x2="${w - pad}" y1="${h - pad}" y2="${h - pad}"/>`
    : `<defs><linearGradient id="areafill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b82f6" stop-opacity=".32"/><stop offset="0.95" stop-color="#3b82f6" stop-opacity="0"/></linearGradient></defs><polygon class="fill" fill="url(#areafill)" points="${X(0)},${h - pad} ${line(k1)} ${X(daily.length - 1)},${h - pad}"/><polyline class="l1" points="${line(k1)}"/>${series[1] ? `<polyline class="l2" points="${line(series[1][0])}"/>` : ''}`;
  const grid = [pad, h / 2].map(y => `<line class="grid" x1="${pad}" x2="${w - pad}" y1="${y}" y2="${y}"/>`).join('');
  const ticks = empty ? '' : `<div class="ay" aria-hidden="true"><span>${escape(fmt(max))}</span><span>${escape(fmt(max / 2))}</span><span>${escape(fmt(0))}</span></div>`;
  const dayLabel = r => { const d = new Date(String(r?.day || '') + 'T00:00:00Z'); return Number.isNaN(+d) ? '' : d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' }); };
  const xs = daily.length > 1 && daily[0].day ? `<div class="ax" aria-hidden="true"><span>${escape(dayLabel(daily[0]))}</span><span>${escape(dayLabel(daily[Math.floor(n / 2)]))}</span><span>${escape(dayLabel(daily[daily.length - 1]))}</span></div>` : '';
  const tipData = empty ? '' : ` data-chart="${escape(JSON.stringify({ s: series.map(([, t]) => t), r: daily.map(r => [dayLabel(r) || String(r.day || ''), ...series.map(([k]) => fmt(r[k]))]) }))}"`;
  return `<figure class="area${ticks ? ' axes' : ''}"${tipData}><div class="aplot">${ticks}<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="${escape(label)}, last ${daily.length} days${empty ? ', nothing yet' : ''}">${grid}${plot}</svg></div>${xs}${legend}</figure>`;
}
// Chart card: the series name as the title, the range control on the right, the chart under it.
const chartCard = (title, chartHtml, nav = '', cls = '') => `<section class="chart-card${cls}"><div class="cchead"><h2>${title}</h2>${nav}</div>${chartHtml}</section>`;
// Error page inside the app: the sign-in card layout with the brand lockup, one message and the way back.
const LOCKUP = '<p class="auth-mark"><img src="/brand/lockup.svg" width="146" height="28" alt="AI Distribution"></p>';
const appError = (heading, message, home = '/hub') => `${head('Please try again | AI Distribution')}<body class="auth"><main id="content" class="login-box errbox">${LOCKUP}<h1>${escape(heading)}</h1><p>${escape(message)}</p><div class="erract"><button class="btn outline" type="button" data-back>Go back</button><a class="btn primary" href="${home}">${home === '/admin' ? 'Open the console' : 'Open the hub'}</a></div></main></body></html>`;
function relative(date, now) {
  const seconds = Math.max(0, Math.floor((+now - +date) / 1000));
  if (seconds < 60) return 'Just now';
  const amount = seconds < 3600 ? Math.floor(seconds / 60) : seconds < 86400 ? Math.floor(seconds / 3600) : Math.floor(seconds / 86400);
  const unit = seconds < 3600 ? 'minute' : seconds < 86400 ? 'hour' : 'day';
  return `${amount} ${unit}${amount === 1 ? '' : 's'} ago`;
}
const eventText = e => ({ click: `Click from ${platformNames[e.platform] || e.platform} on ${e.label}`, registration: `Workshop registration from ${e.label}`, attended: 'Attended the workshop', partner: 'Partner started', commission: 'Commission earned', reversal: 'Commission reversed', paid: 'Commission paid' })[e.kind];
const EVENT_TYPES = [['', 'All'], ['click', 'Clicks'], ['registration', 'Sign-ups'], ['attended', 'Attended'], ['partner', 'Partners'], ['commission', 'Commissions'], ['reversal', 'Reversals'], ['paid', 'Paid']];
// One chronological list of every event type, as counts and amounts only.
function activity(data, path) {
  const nav = `<nav class="ranges" aria-label="Event type">${EVENT_TYPES.map(([type, label]) => `<a href="${path}${query(data, { type })}#activity"${(data.type || '') === type ? ' aria-current="true"' : ''}>${label}</a>`).join('')}</nav>`;
  return `<section class="card" id="activity" aria-labelledby="activity-title"><div class="section-heading"><h2 id="activity-title">Activity</h2>${nav}</div>${data.events.length ? `<div class="table-wrap" role="region" aria-label="Activity" tabindex="0"><table><thead><tr><th scope="col">When</th><th scope="col">Event</th><th scope="col" class="num">Amount</th></tr></thead><tbody>${data.events.map(e => `<tr><td><time datetime="${e.ts.toISOString()}">${escape(e.ts.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }))}</time></td><td>${escape(eventText(e))}</td><td class="num">${e.currency ? escape(money(Number(e.amount), e.currency)) : ''}</td></tr>`).join('')}</tbody></table></div><p class="hint">Newest ${data.events.length} events in this period.</p>` : '<p>No activity in this period.</p>'}</section>`;
}
const STATE = { pending: 'Pending', available: 'Available', requested: 'Requested', paid: 'Paid', reversed: 'Reversed' };
const day = d => escape(new Date(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }));
// Seat sales with their commission lines. Never includes buyer identity.
// owner=true shows cash, fees and net. Creators only ever see their commission (Brodie, 12 Dec 2026).
function salesTable(lines, owner = false) {
  if (!lines.length) return emptyState('No new partners yet', 'When someone you referred joins as a partner, it shows here with your commission.', '', 'card');
  const sale = r => r.refunded >= r.gross && r.gross > 0 ? 'Refunded' : r.refunded ? 'Part refunded' : 'Collected';
  const state = r => r.state === 'pending' ? `Pending<br><span class="meta">${r.held ? 'held for review' : r.fee_pending && owner ? 'fees not confirmed' : 'until the refund period ends'}</span>`
    : r.state === 'paid' ? `Paid${r.paid_at ? ' ' + day(r.paid_at) : ''}${r.reference ? `<br><span class="meta">Ref ${escape(r.reference)}</span>` : ''}` : STATE[r.state];
  return `<div class="table-wrap" role="region" aria-label="New partners" tabindex="0"><table><thead><tr>${(owner ? ['Date', 'Cash collected', 'Fees', 'Net', 'Refunded', 'Sale', 'Commission', 'Status'] : ['Date', 'Payment', 'Commission', 'Status']).map(h => `<th scope="col"${h === 'Commission' || ['Cash collected', 'Fees', 'Net', 'Refunded'].includes(h) ? ' class="num"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${lines.map(r => r.kind === 'sale'
    ? `<tr><td>${day(r.date)}</td>${owner ? `<td class="num">${escape(money(r.gross, r.currency))}</td><td class="num">${escape(money(r.fee, r.currency))}</td><td class="num">${escape(money(r.net, r.currency))}</td><td class="num">${escape(money(r.refunded, r.currency))}</td>` : ''}<td>${sale(r)}</td><td class="num">${escape(money(r.amount, r.currency))}</td><td>${state(r)}</td></tr>`
    : `<tr class="reversal"><td>${day(r.date)}</td><td colspan="${owner ? 5 : 2}">${r.owed ? 'Refund after payout, owed back' : 'Refund reversal'}</td><td class="num">${escape(money(r.amount, r.currency))}</td><td>Reversed</td></tr>`).join('')}</tbody></table></div>`;
}
function feed(data) {
  const text = eventText;
  return `<section class="card" aria-labelledby="activity-title"><h2 id="activity-title">Activity</h2>${data.events.length ? `<ol class="feed">${data.events.map(e => `<li><span>${escape(text(e))}</span><time datetime="${e.ts.toISOString()}" title="${e.ts.toISOString()}">${relative(e.ts, data.range.until)}</time></li>`).join('')}</ol>` : '<p>No activity in this period.</p>'}</section>`;
}
function settings(c, csrf) {
  return `<section class="card" id="settings" aria-labelledby="settings-title"><h2 id="settings-title">Settings</h2><form action="/me/settings" method="post">${hidden('csrf', csrf)}<div class="field"><label for="display-name">Display name</label><input id="display-name" name="display_name" value="${escape(c.display_name)}" maxlength="60" required autocomplete="nickname"></div><div class="field"><label for="creator-code">Creator code</label><input id="creator-code" value="${escape(c.code)}" readonly></div><button class="btn" type="submit">Save name</button></form><form class="signout" action="/me/signout" method="post">${hidden('csrf', csrf)}<button class="btn" type="submit">Sign out on this device</button></form></section>`;
}
const ranges = (data, base) => `<nav class="ranges" aria-label="Report period">${['7', '30', '90', 'all'].map(range => `<a href="${base}${query(data, { range })}"${range === data.range.range ? ' aria-current="true"' : ''}>${range === 'all' ? 'All time' : range + ' days'}</a>`).join('')}</nav>`;
function dashboard(c, env, data, csrf, nonce, opts = {}) {
  return page('Results', `<header class="ph"><div><h1>Results</h1></div>${ranges(data, (opts.base || '') + '/hub/results')}</header>${!data.current.clicks && !data.current.registrations && !data.current.partners ? '<p>No activity yet in this period.</p>' : ''}${headlines(data)}${trackingLinks(c, env, data, csrf)}${performance('Per-link performance', 'links', data.links, data)}${performance('Per-platform performance', 'platforms', data.platforms, data)}${chart(data.daily)}${feed(data)}`, 'results', nonce, opts);
}
module.exports = { HUB_CSS, eventText, LOCKUP, sheet, head, userMenu, figTable, GLYPH, glyph, ptile, railGroup, KBD, toolbar, tfoot, wordmark, emptyState, dlg, rpills, areaChart, chartCard, appError, page, frame, icon, railLink, tabBar, initials, dashboard, chart, feed, activity, salesTable, query, day, trackingLinks, headlines, performance, ranges, escape, hidden, copyLink, money, moneyList, relative };
