// The creator portal shell. Same markup, classes, type and behaviour as the owner console frame (console-shell.js):
// brand, a flat rail of icon and label links, the next-workshop strip, the top bar with the breadcrumb, the search pill, the bell and
// the account menu. console.css and console.js do the styling and behaviour; creator.css and portal.js add only creator-only parts.
// CSP allows no inline script or style, so per element values ride in data-css (st) and console.js applies them.
const crypto = require('node:crypto');
const fs = require('node:fs');
const paths = require('../../../backend/paths');
const { trail, MARK, OMARK, LOADING, ASSET, st, url, json, day, dm, clock, ago, plural, countdown, e, hidden, icon, money, wsPic } = require('../../admin-portal/backend/console-shell');

const send = require('./send-sheet');
const asset = f => `/${f}?v=` + crypto.createHash('sha1').update(fs.readFileSync(paths.frontendFile(f))).digest('hex').slice(0, 10);
const CSS = asset('creator.css'), JS = asset('portal.js'), LEGACY = asset('portal-legacy.css'), UI = asset('ui.js'), START = asset('start.css');
const dollars = cents => money(cents, 'aud');
const path = link => (link || '').replace(/^https?:\/\/[^/]+/, '');

// Only creators have photos. With none there is no circle at all: never initials, never a placeholder face.
const av = (photo, cls = '') => url(photo) ? `<span class="v-av ${cls}"${st({ 'background-image': url(photo) })} aria-hidden="true"></span>` : '';

const NAV = [['home', '/hub', 'Home', 'home'], ['kit', '/hub/kit', 'For you', 'layers'], ['plan', '/hub/plan', 'Your plan', 'check'], ['content', '/hub/content', 'Content kit', 'bolt'], ['campaigns', '/hub/campaigns', 'Campaigns', 'target'], ['training', '/hub/training', 'Training', 'book'],
  ['results', '/hub/results', 'Results', 'link'], ['leaderboard', '/hub/leaderboard', 'Leaderboard', 'trophy'], ['payouts', '/hub/payouts', 'Earnings', 'wallet']];
const SETTINGS = ['settings', '/hub/settings', 'Settings', 'settings'];
const MORE = [['/hub/start', 'Setup'], ['/hub/workshops', 'Workshops'], ['/hub/campaigns', 'Campaigns'], ['/hub/campaign-posts', 'My campaign posts'], ['/hub/leaderboard', 'Leaderboard'], ['/hub/links', 'Your link'], ['/hub/rules', 'Rules check'], ['/hub/drop', 'Weekly drop'], ['/hub/hooks', 'Hooks'], ['/hub/offer', 'Know the offer'], ['/hub/settings', 'Settings']];

// The invite text Share the invite copies. It carries the link, so it opens with #ad like every post.
const invite = x => x.workshop && x.link ? `#ad ${x.workshop.title}. ${day(x.workshop.at)}, ${clock(x.workshop.at)} Brisbane time${x.workshop.zoom ? ', on Zoom' : ''}. Save your spot: ${x.link}` : '';

// The bell says what happened in plain words. A referral that joined shows its hold date. No guest names, ever.
function updates(x) {
  const line = n => ({
    joined: [`A referral joined as a partner`, `${dollars(n.amount)} ${+new Date(n.until) > Date.now() ? 'on hold until ' + day(n.until) : 'ready to request'}`],
    signup: ['A workshop sign-up through your link', path(x.link)],
    reversed: ['A commission was reversed', `${dollars(n.amount)} taken off`],
    paid: ['Your payout was marked as paid', dollars(n.amount)],
    cancelled: ['Your payout request was cancelled', n.title || dollars(n.amount)],
    details: ['Your payout details were changed', ''],
    note: [n.title, 'From the team'],
    kit: ['New pieces in the kit', plural(n.amount, 'new piece')],
    approved: [`${n.title} is approved`, 'Post it now'],
    changes: [`${n.title} needs a change`, 'See what to change'],
    declined: [`${n.title} was declined`, 'See why'],
    posted: [`You posted ${n.title}`, '']
  })[n.kind];
  return x.bell.map(n => { const [t, s] = line(n); return { t, s, ts: new Date(n.ts).toISOString(), kind: n.kind, id: n.amount, body: n.body }; });
}
// A draft's line opens that piece. A note from the team opens right there.
const HREF = { joined: '/hub/payouts', signup: '/hub/results', reversed: '/hub/payouts', paid: '/hub/payouts?show=paid', cancelled: '/hub/payouts', details: '/hub/settings#payout', kit: '/hub/content', posted: '/hub/content' };

// active: a NAV key (or 'settings'). crumb: the current page name, under parent ([name, path]) when the page sits inside a NAV page. x: portal-data.context(). opts: { base, readonly, banner, csrf }.
// legacy: an older page body (settings, rules, links...) that still needs its scoped stylesheet; wrap: false when the body is already console markup.
function shell({ title, active, crumb, parent = null, body, x, opts, extra = '', legacy = false, wrap = true, start = false }) {
  const base = opts.base || '', csrf = opts.csrf || '';
  // For you shows once the team has shared a kit.
  const nav = NAV.filter(([k]) => k !== 'kit' || x.mine);
  const week = +Date.now() - 7 * 864e5, fresh = x.kit.filter(k => +new Date(k.created) > week).length, left = x.lessons.of - x.lessons.done;
  const badge = { plan: x.plan.filter(i => ['make', 'changes', 'declined', 'approved'].includes(i.state)).length, content: fresh, training: left > 0 ? left : 0 };
  // A page with no item of its own (Setup, Agreement) sits under Home, so the menu always shows where you are.
  const lit = [...nav, SETTINGS].some(([k]) => k === active) ? active : 'home';
  const link = ([k, h, t, ic]) => `<a class="ri" href="${base}${h}"${k === lit ? ' aria-current="page"' : ''}><span class="ri-g" aria-hidden="true">${icon(ic, 16)}</span><span class="tip">${t}</span>${badge[k] ? `<span class="ri-n">${badge[k]}</span>` : ''}</a>`;
  const ws = x.workshop;
  const strip = ws ? `<a class="rws" href="${base}/hub/workshops">${wsPic()}<span><b>Next workshop</b><em class="rws-t">${e(day(ws.at))}, ${e(clock(ws.at))}</em></span></a>` : '';
  // The trail starts at the menu item that is lit, so going back never leaves the section.
  const [, top, name] = [...nav, SETTINGS].find(([k]) => k === lit), up = parent && parent[1] !== top ? [[parent[0], base + parent[1]]] : [];
  const crumbs = trail(crumb === name ? [[name]] : [[name, base + top], ...up, [crumb]]);
  const upd = updates(x), newest = upd[0] ? upd[0].ts : '';
  const feed = upd.length ? upd.map(n => { const inner = `<span class="tx"><b>${e(n.t)}</b>${n.s ? ' · ' + e(n.s) : ''}</span><span class="when">${ago(n.ts)}</span>`;
    return n.kind === 'note' ? `<button class="v-fe" type="button" data-open="note-${n.id}">${inner}</button>` : `<a class="v-fe" href="${base}${HREF[n.kind] || '/hub/plan/' + n.id}">${inner}</a>`; }).join('') : '<p class="tpe">Nothing new yet.</p>';
  const notes = upd.filter(n => n.kind === 'note').map(n => `<dialog class="v-sheet" id="note-${n.id}" aria-label="${e(n.t)}"><div class="v-sh"><button class="kp-x" type="button" data-close aria-label="Close">×</button><p class="v-k">From the team</p><h2>${e(n.t)}</h2><div class="v-prose">${require('./hub-views').markdown(n.body || '')}</div></div></dialog>`).join('');
  const out = !opts.readonly && csrf ? `<div class="sep"></div><form action="/me/signout" method="post">${hidden('csrf', csrf)}<button class="mi" type="submit">Sign out</button></form>` : '';
  const pages = [...nav, SETTINGS].map(([, h, t]) => ['Pages', t, base + h]).concat(MORE.map(([h, t]) => ['Pages', t, base + h]),
    x.kit.map(k => ['Kit', k.title, `${base}/hub/content/${k.id}`, `${k.reel ? 'Reel' : 'Post'} · ${k.platform}`]),
    x.link ? [['Actions', 'Copy my link', '#', path(x.link), x.link]] : [], ws && x.link ? [['Actions', 'Share the invite', '#', `${day(ws.at)}, ${clock(ws.at)}`, invite(x)]] : []);
  const inner = legacy && wrap ? `<div class="lg">${body}</div>` : body;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="dark"><title>${e(title)} | AI Distribution</title>
<link rel="icon" href="/brand/favicon.svg" type="image/svg+xml"><link rel="icon" href="/brand/favicon-32.png" sizes="32x32" type="image/png"><link rel="apple-touch-icon" href="/brand/apple-touch-icon.png"><meta name="theme-color" content="#000000">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@300..700&amp;display=block"><link rel="stylesheet" href="${ASSET.css}"><link rel="stylesheet" href="${CSS}">${legacy ? `<link rel="stylesheet" href="${LEGACY}">` : ''}${start ? `<link rel="stylesheet" href="${START}">` : ''}</head>
<body class="cx cxp" data-csrf="${e(csrf)}">${LOADING}<a class="skip" href="#content">Skip to content</a><div class="app">
<aside class="side" aria-label="Main"><a class="brand" href="${base}/hub">${MARK}<b>AI Distribution<small>Creator Army</small></b></a>
<nav class="rail" aria-label="Pages">${nav.map(link).join('')}</nav>${strip}
<nav class="rail rfoot" aria-label="Settings">${link(SETTINGS)}</nav></aside>
<div class="main"><header class="top"><nav class="crumb" aria-label="Breadcrumb">${crumbs}</nav>
<button class="search" id="searchBtn" type="button" aria-haspopup="dialog" aria-controls="pal">${icon('search', 14)}<span>Search or jump to…</span></button>
<div class="tright">${x.ready && !opts.readonly && csrf ? send.button(x, opts, 'Upload', 'kb-p kb-s sx-open') : ''}${x.link ? `<button class="kb kb-g kb-s" type="button" data-copy="${e(x.link)}">Copy my link</button>` : ''}<div class="tm"><button class="bell" id="bellBtn" type="button" aria-label="Updates" aria-haspopup="true" aria-expanded="false" data-newest="${e(newest)}">${icon('bell', 16)}<i class="bdot" hidden></i></button>
<div class="tpop" id="bellPop" hidden><p class="v-k">Updates</p><div>${feed}</div></div></div>
<div class="tm"><button class="owner" id="ownBtn" type="button" aria-controls="ownPop" aria-haspopup="true" aria-expanded="false">${av(x.who.photo) || `<span class="omark">${OMARK}</span>`}<b>${e(x.who.name)}</b><span class="chev">▾</span></button>
<div class="tpop tpop-s" id="ownPop" hidden><p class="v-k">${x.rank ? `Partner · #${x.rank.n} of ${x.rank.of}` : 'Partner'}</p>${x.link ? `<button class="mi" type="button" data-copy="${e(x.link)}">Copy my link</button>` : ''}${MORE.map(([h, t]) => `<a class="mi" href="${base}${h}">${t}</a>`).join('')}${out}</div></div></div></header>
${opts.banner || ''}<main id="content">${opts.readonly ? `<div class="readonly">${inner}</div>` : inner}</main>${require('../../../backend/lib/demo').foot()}</div></div>
${send.sheet(x, opts)}${notes}<dialog id="pal" aria-label="Command palette"><div class="pal"><input id="palIn" placeholder="Search or jump to…" aria-label="Search or jump to" autocomplete="off"><div class="list" id="palList"></div>
<footer><span>↑ ↓ to move</span><span>↵ to open</span><span>esc to close</span></footer></div></dialog>
<script type="application/json" id="cx-pages">${json(pages)}</script>${extra}${legacy ? `<script src="${UI}" defer></script>` : ''}<script src="${ASSET.js}" defer></script><script src="${JS}" defer></script></body></html>`;
}

module.exports = { shell, av, day, dm, clock, ago, plural, countdown, invite, dollars, json, st, wsPic, url, path, e, hidden, icon, money };
