// The redesigned owner console shell: sidebar v2, 64px top bar with the search pill, bell and Owner menu, and the page frame.
// No inline styles (CSP): per element values ride in data-css.
const crypto = require('node:crypto');
const fs = require('node:fs');
const { escape: e, money, icon, hidden } = require('../../../backend/lib/portal-views');
const paths = require('../../../backend/paths');

const TZ = 'Australia/Brisbane';
const asset = f => `/${f}?v=` + crypto.createHash('sha1').update(fs.readFileSync(paths.frontendFile(f))).digest('hex').slice(0, 10);
const CSS = asset('console.css'), JS = asset('console.js'), ADMIN_JS = asset('console-admin.js');

// Per element style values for console.js to apply. Only known properties and plain values pass, so nothing can escape the attribute.
const CSS_KEYS = /^(--[a-z0-9-]{1,12}|width|height|left|right|top|bottom|grid-template-columns|background-image|margin-left|animation-delay)$/, CSS_VAL = /^[\w#.%/(): ,+-]{0,200}$/;
const st = o => {
  const pairs = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '');
  for (const [k, v] of pairs) if (!CSS_KEYS.test(k) || !CSS_VAL.test(String(v))) throw new Error(`unsafe style ${k}`);
  return pairs.length ? ` data-css="${e(pairs.map(([k, v]) => `${k}:${v}`).join(';'))}"` : '';
};
const url = p => /^\/media\/[a-f0-9]{40}\.(png|jpg|webp)$/.test(p || '') ? `url(${p})` : '';
// Only creators have photos. Guests and new partners never get one, and nobody gets an initials circle.
const av = (p, cls = '') => p?.photo && url(p.photo) ? `<span class="v-av ${cls}"${st({ 'background-image': url(p.photo) })} aria-hidden="true"></span>` : '';

const parts = (d, o) => Object.fromEntries(new Intl.DateTimeFormat('en-AU', { timeZone: TZ, ...o }).formatToParts(new Date(d)).map(x => [x.type, x.value]));
const dm = d => { const p = parts(d, { day: 'numeric', month: 'short' }); return `${p.day} ${p.month}`; };
const day = d => `${parts(d, { weekday: 'short' }).weekday} ${dm(d)}`;
const clock = d => { const p = parts(d, { hour: 'numeric', minute: '2-digit', hour12: true }); return `${p.hour}:${p.minute} ${p.dayPeriod.toLowerCase()}`; };
const ago = d => { if (!d) return 'Never'; const s = Math.max(0, (Date.now() - new Date(d)) / 1000); return s < 3600 ? Math.max(1, Math.round(s / 60)) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : s < 86400 * 60 ? Math.floor(s / 86400) + 'd' : Math.floor(s / 86400 / 30) + 'mo'; };
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const n0 = v => new Intl.NumberFormat('en-AU').format(v);

const MARK = '<svg width="22" height="22" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" role="img" aria-label="AI Distribution"><defs><linearGradient id="hot" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#ff8a3d"/><stop offset="0.5" stop-color="#ff3d77"/><stop offset="1" stop-color="#a855f7"/></linearGradient></defs><circle cx="24" cy="12.6" r="5.4" fill="url(#hot)"/><circle cx="17.4" cy="24" r="5.4" fill="#fafafa"/><circle cx="30.6" cy="24" r="5.4" fill="#fafafa"/><circle cx="10.8" cy="35.4" r="5.4" fill="#fafafa" fill-opacity="0.55"/><circle cx="24" cy="35.4" r="5.4" fill="#fafafa" fill-opacity="0.55"/><circle cx="37.2" cy="35.4" r="5.4" fill="#fafafa" fill-opacity="0.55"/></svg>';
const OMARK = '<svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="12.6" r="5.4" fill="#ff3d77"/><circle cx="17.4" cy="24" r="5.4" fill="#fafafa"/><circle cx="30.6" cy="24" r="5.4" fill="#fafafa"/><circle cx="10.8" cy="35.4" r="5.4" fill="#fafafa" fill-opacity="0.55"/><circle cx="24" cy="35.4" r="5.4" fill="#fafafa" fill-opacity="0.55"/><circle cx="37.2" cy="35.4" r="5.4" fill="#fafafa" fill-opacity="0.55"/></svg>';

const NAV = [['home', '/admin', 'Home', 'home'], ['creators', '/admin/creators', 'Creators', 'users'], ['workshops', '/admin/workshops', 'Workshops', 'columns'], ['links', '/admin/links', 'Links', 'link'],
  ['analytics', '/admin/analytics', 'Analytics', 'analytics'], ['content', '/admin/content', 'Content', 'bolt'], ['payouts', '/admin/payouts', 'Payouts', 'wallet'], ['tasks', '/admin/tasks', 'Tasks', 'check']];
const SETTINGS = ['settings', '/admin/settings', 'Settings', 'settings'];
// The permission area each rail link needs. A person only sees the pages they can open.
const AREA = { home: 'home', creators: 'creators', workshops: 'workshops', links: 'links', analytics: 'links', content: 'content', payouts: 'payouts', tasks: 'tasks', preview: 'creators', settings: 'settings' };
// Every page the owner can open, for Search. Each is filtered by what the person may see.
const PAGES = [...NAV, SETTINGS].map(([, h, t]) => ['Pages', t, h]).concat([['/admin/applications', 'Applications'], ['/admin/workshops/page', 'Landing pages'], ['/admin/links/control', 'Links control'], ['/admin/links/control/settings', 'Link settings'],
  ['/admin/link-templates', 'Link templates'], ['/admin/custom-values', 'Custom values'], ['/admin/attribution', 'Attribution'], ['/admin/attribution/parity', 'Attribution checks'], ['/admin/drafts', 'Drafts'], ['/admin/campaigns', 'Campaigns'],
  ['/admin/campaign-review', 'Campaign review'], ['/admin/training', 'Training'], ['/admin/announcements', 'Announcements'], ['/admin/sales', 'Sales'], ['/admin/unattributed', 'Unattributed sales'], ['/admin/commissions', 'Review sales'],
  ['/admin/team', 'Team'], ['/admin/connectors/integrations', 'Connections'], ['/admin/workflows', 'Workflows'], ['/admin/agreement', 'Creator agreement'], ['/admin/emails', 'System emails'], ['/admin/accounts', 'Social accounts'],
  ['/admin/campaign-settings', 'Campaign settings'], ['/admin/queues', 'Sync issues'], ['/admin/profile', 'My profile']].map(([h, t]) => ['Pages', t, h]));
// The breadcrumb. Deeper pages open with Back, which goes one level up in the same section.
const trail = list => { const up = list.at(-2); return (up ? `<a class="cb" href="${up[1]}" aria-label="Back to ${e(up[0])}">‹ Back</a>` : '') + list.map(([t, h], i) => i < list.length - 1 ? `<a href="${h}">${e(t)}</a><i>/</i>` : `<b>${e(t)}</b>`).join(''); };
// A line in the bell opens the page that deals with it.
const FEED = { sale: ['payouts', '/admin/sales'], signup: ['workshops', '/admin/workshops'], request: ['payouts', '/admin/payouts?tab=pay'], paid: ['payouts', '/admin/payouts?tab=paid'] };

// JSON for a data block: < > & are escaped so nothing in the data can close the tag.
const json = o => JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
const countdown = at => {
  const ms = new Date(at) - Date.now();
  if (!(ms > 0)) return '<div><b>Live</b><span>Started</span></div>';
  const v = [[Math.floor(ms / 864e5), 'days'], [Math.floor(ms / 36e5) % 24, 'hours'], [Math.floor(ms / 6e4) % 60, 'minutes'], [Math.floor(ms / 1e3) % 60, 'seconds']];
  return v.map(([n, l]) => `<div><b>${String(n).padStart(2, '0')}</b><span>${l}</span></div>`).join('');
};

// The workshop picture: its landing page, scaled down, so it always shows what people will see. For looking only.
const wsPic = () => '<span class="v-wpic"><iframe src="/w/_snapshot" title="Workshop landing page" sandbox="" loading="lazy" tabindex="-1" aria-hidden="true"></iframe></span>';
// The feed line used by Home and the bell. kind: sale, signup, request, paid.
const feedText = f => {
  const who = e(f.name || 'A creator');
  return f.kind === 'sale' ? `<b>New sale.</b> ${e(f.guest || 'A new partner')} joined as a partner${f.name ? ' through ' + who : ''}`
    : f.kind === 'signup' ? `<b>Workshop sign-up.</b> ${e(f.guest || 'A guest')}${f.name ? ', through ' + who : ''}`
    : f.kind === 'request' ? `<b>${who}</b> asked to be paid` : `<b>${who}</b> was paid`;
};

const LOADING = `<div class="ld" aria-hidden="true">${MARK.replaceAll('hot', 'ld-hot')}</div>`; // its own gradient id: the rail carries the same mark
// active: one of the NAV keys. crumbs: [[label, href?]...] ending in the current page. data: console-data.shell().
// who: the signed in person (team.principal) or null. It limits the rail to their areas and names the Owner menu.
function frame({ title, active, crumbs, body, csrf, data, extra = '', who = null }) {
  const may = k => !who || !!who.perms.areas[AREA[k]]?.v;
  const badge = (k, n, hot) => n ? `<span class="ri-n${hot ? ' hot' : ''}">${n0(n)}</span>` : '';
  const counts = { creators: [data.creators, 0], payouts: [data.payouts, 0], tasks: [data.tasks, 1] };
  const link = ([k, h, t, ic]) => `<a class="ri" href="${h}"${k === active ? ' aria-current="page"' : ''}><span class="ri-g" aria-hidden="true">${icon(ic, 16)}</span><span class="tip">${t}</span>${counts[k] ? badge(k, counts[k][0], counts[k][1]) : ''}</a>`;
  const ws = data.workshop;
  const strip = ws ? `<a class="rws" href="/admin/workshops">${wsPic()}<span><b>Next workshop</b><em class="rws-t" data-at="${e(new Date(ws.startsAt).toISOString())}">${e(day(ws.startsAt))}, ${e(clock(ws.startsAt))}</em></span></a>` : '';
  const open = f => { const [area, h] = FEED[f.kind] || []; return h && may(area) ? h : '/admin'; }, sees = h => !who || require('../../../backend/lib/team').sees(who, h);
  const feed = data.feed.length ? data.feed.map(f => `<a class="v-fe" href="${open(f)}"><span class="tx">${feedText(f)}${f.amount != null ? ' · ' + e(money(f.amount, f.currency)) : ''}</span><span class="when">${ago(f.ts)}</span></a>`).join('') : '<p class="tpe">Nothing has happened yet.</p>';
  const newest = data.feed[0] ? new Date(data.feed[0].ts).toISOString() : '';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="dark"><title>${e(title)} | AI Distribution console</title>
<link rel="icon" href="/brand/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/brand/apple-touch-icon.png"><meta name="theme-color" content="#000000">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@300..700&amp;display=block"><link rel="stylesheet" href="${CSS}"></head>
<body class="cx" data-csrf="${e(csrf)}">${LOADING}<div class="app">
<aside class="side" aria-label="Main"><div class="brand">${MARK}<b>AI Distribution<small>Creator Army</small></b></div>
<nav class="rail" aria-label="Pages">${NAV.filter(n => may(n[0])).map(link).join('')}</nav>${strip}
<nav class="rail rfoot" aria-label="Settings">${may('settings') ? link(SETTINGS) : ''}</nav></aside>
<div class="main"><header class="top"><nav class="crumb" aria-label="Breadcrumb">${trail(crumbs || [])}</nav>
<button class="search" id="searchBtn" type="button" aria-haspopup="dialog" aria-controls="pal">${icon('search', 14)}<span>Search or jump to…</span></button>
<div class="tright">${require('../../../backend/lib/demo').tag()}<div class="tm"><button class="bell" id="bellBtn" type="button" aria-label="Recent activity" aria-haspopup="true" aria-expanded="false" data-newest="${e(newest)}">${icon('bell', 16)}<i class="bdot" hidden></i></button>
<div class="tpop" id="bellPop" hidden><p class="v-k">Recent activity</p><div>${feed}</div><a class="tpl" href="/admin">See all on Home</a></div></div>
<div class="tm"><button class="owner" id="ownBtn" type="button" aria-controls="ownPop" aria-haspopup="true" aria-expanded="false"><span class="omark"${who?.photo ? st({ 'background-image': url(who.photo) }) : ''}>${who?.photo ? '' : OMARK}</span><b>${e(who?.kind === 'staff' ? who.name || 'Team' : 'Owner')}</b><span class="chev">▾</span></button>
<div class="tpop tpop-s" id="ownPop" hidden><p class="v-k">AI Distribution</p>${may('settings') ? '<a class="mi" href="/admin/settings">Settings</a><a class="mi" href="/admin/settings#apply">Application questions</a>' : ''}<a class="mi" href="/admin/profile">My profile</a><a class="mi" href="/admin?log=all">Change log</a><div class="sep"></div>
<form action="/admin/logout" method="post">${hidden('csrf', csrf)}<button class="mi" type="submit">Sign out</button></form></div></div></div></header>
<main id="content">${body}</main></div></div>
<dialog id="pal" aria-label="Command palette"><div class="pal"><input id="palIn" placeholder="Search or jump to…" aria-label="Search or jump to" autocomplete="off"><div class="list" id="palList"></div>
<footer><span>↑ ↓ to move</span><span>↵ to open</span><span>esc to close</span></footer></div></dialog>
<script type="application/json" id="cx-pages" data-search="/admin/search.json">${json(PAGES.filter(p => sees(p[2])))}</script>${extra}<script src="${ADMIN_JS}" defer></script><script src="${JS}" defer></script></body></html>`;
}

module.exports = { frame, trail, MARK, OMARK, LOADING, ASSET: { css: CSS, js: JS, admin: ADMIN_JS }, json, st, av, url, day, dm, clock, ago, plural, n0, countdown, feedText, e, money, hidden, icon, parts, TZ, wsPic };
