// The redesigned creator portal shell: menu v3, top bar, palette. Markup and class names follow docs/comp/creator-comp.html.
// CSP allows no inline script or style, so behaviour lives in /portal.js and positions ride in data-l and data-w attributes.
const crypto = require('node:crypto');
const fs = require('node:fs');
const { escape: e, hidden, icon, money } = require('../../../backend/lib/portal-views');
const paths = require('../../../backend/paths');
const { TZ } = require('./portal-data');

const asset = f => `/${f}?v=` + crypto.createHash('sha1').update(fs.readFileSync(paths.frontendFile(f))).digest('hex').slice(0, 10);
const CSS = asset('portal.css'), JS = asset('portal.js'), LEGACY = asset('portal-legacy.css'), UI = asset('ui.js');

const parts = (d, o) => Object.fromEntries(new Intl.DateTimeFormat('en-AU', { timeZone: TZ, ...o }).formatToParts(new Date(d)).map(x => [x.type, x.value]));
const dm = d => { const p = parts(d, { day: 'numeric', month: 'short' }); return `${p.day} ${p.month}`; };
const day = d => `${parts(d, { weekday: 'short' }).weekday} ${dm(d)}`;
const clock = d => { const p = parts(d, { hour: 'numeric', minute: '2-digit', hour12: true }); return `${p.hour}:${p.minute} ${p.dayPeriod.toLowerCase()}`; };
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const json = o => JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
const dollars = cents => money(cents, 'aud');

// Only creators have photos. With none, a neutral silhouette stands in: never initials.
const SILHOUETTE = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="15" r="7"/><path d="M6 37c1-8 7-12 14-12s13 4 14 12z"/></svg>';
const av = (photo, cls = '') => `<span class="av ${cls}${photo ? '' : ' none'}" aria-hidden="true">${photo ? `<img src="${e(photo)}" alt="">` : SILHOUETTE}</span>`;

const NAV = [['Grow', [['home', '/hub', 'Home', 'home'], ['content', '/hub/content', 'Content kit', 'bolt'], ['training', '/hub/training', 'Training', 'book']]],
  ['Track', [['results', '/hub/results', 'Results and links', 'link'], ['leaderboard', '/hub/leaderboard', 'Leaderboard', 'trophy'], ['payouts', '/hub/payouts', 'Earnings', 'wallet']]]];
const MORE = [['/hub/start', 'Setup'], ['/hub/workshops', 'Workshops'], ['/hub/campaigns', 'Campaigns'], ['/hub/links', 'Tracking links'], ['/hub/rules', 'Rules check'], ['/hub/drop', 'Weekly drop'], ['/hub/hooks', 'Hooks'], ['/hub/offer', 'Know the offer'], ['/hub/settings', 'Settings']];

// The invite text Share the invite copies. It carries the link, so it opens with #ad like every post.
const invite = x => x.workshop ? `#ad ${x.workshop.title}. ${day(x.workshop.at)}, ${clock(x.workshop.at)} Brisbane time${x.workshop.zoom ? ', on Zoom' : ''}. Save your spot: ${x.link}` : '';
const countdown = at => '<div class="cd" data-cd data-at="' + e(at) + '"><div><b>00</b><span>days</span></div><div><b>00</b><span>hours</span></div><div><b>00</b><span>minutes</span></div><div><b>00</b><span>seconds</span></div></div>';

// The bell says what happened in plain words. A referral that joined shows its hold date.
function updates(x) {
  const line = n => ({
    joined: [`A referral joined as a partner`, `${dollars(n.amount)} ${new Date(+new Date(n.ts) + x.holdDays * 86400000) > Date.now() ? 'on hold until ' + day(+new Date(n.ts) + x.holdDays * 86400000) : 'ready to request'}`],
    signup: ['A workshop sign-up through your link', x.link.replace(/^https?:\/\/[^/]+/, '')],
    paid: ['Your payout was marked as paid', dollars(n.amount)],
    details: ['Your payout details were changed', ''],
    note: [n.title, 'From the team'],
    kit: ['New pieces in the kit', `${plural(n.amount, 'new piece')}`],
    posted: [`You posted ${n.title}`, '']
  })[n.kind];
  return x.bell.map(n => { const [t, s] = line(n); return { t, s: [s, day(n.ts)].filter(Boolean).join(' · '), ts: new Date(n.ts).toISOString() }; });
}

// active: a NAV key. crumb: the current page name. x: portal-data.context(). opts: { base, readonly, banner, csrf }.
function shell({ title, active, crumb, body, x, opts, extra = '', legacy = false }) {
  const base = opts.base || '', csrf = opts.csrf || '';
  const badge = { content: '<i class="ndot" data-newest="' + e(x.newest) + '" hidden></i>', training: x.lessons.of ? `<em class="nb">${x.lessons.done} of ${x.lessons.of}</em>` : '', payouts: x.hold > 0 ? `<em class="nb">${e(dollars(x.hold))} on hold</em>` : '' };
  const nav = NAV.map(([group, list]) => `<div class="grp">${group}</div><nav class="nav" aria-label="${group}">${list.map(([k, h, t, ic]) => `<a href="${base}${h}"${k === active ? ' class="on" aria-current="page"' : ''}><span class="ng">${icon(ic, 16)}</span><span class="nl">${t}</span>${badge[k] || ''}</a>`).join('')}</nav>`).join('');
  const upd = updates(x), ws = x.workshop;
  const hot = upd[0] ? upd[0].ts : '';
  const me = `<a class="pme" href="${base}/hub/leaderboard"><span class="pring">${av(x.who.photo)}</span><span><b>${e(x.who.name)}</b><small>${x.rank ? `Partner · #${x.rank.n} of ${x.rank.of}` : 'Partner'}</small></span></a>
<button class="plink" type="button" data-copy="${e(x.link)}"><span>Your link <b>${e(x.link.replace(/^https?:\/\/[^/]+/, ''))}</b></span><em>Copy</em></button>`;
  const strip = ws && active !== 'home' ? `<div class="pws"><img class="bg" src="/img/editorial.jpg" alt=""><span><b>Next workshop</b><em>${e(day(ws.at))}, ${e(clock(ws.at))}</em></span><div class="pwa"><b data-cdshort data-at="${e(ws.at)}"></b><button type="button" data-copy="${e(invite(x))}">Share invite</button></div></div>` : '';
  const pages = [...NAV.flatMap(([, l]) => l.map(([, h, t]) => [base + h, t])), ...MORE.map(([h, t]) => [base + h, t])];
  const data = { pages, kit: x.kit.map(k => [`${base}/hub/content/${k.id}`, k.title, k.platform, k.reel ? 'Reel' : 'Post']), link: x.link, invite: invite(x) };
  const trail = active === 'home' ? `<b>Home</b>` : `<a href="${base}/hub">Home</a><i>/</i><b>${e(crumb)}</b>`;
  const out = !opts.readonly && csrf ? `<form action="/me/signout" method="post">${hidden('csrf', csrf)}<button type="submit">Sign out</button></form>` : '';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="dark"><title>${e(title)} | AI Distribution</title>
<link rel="icon" href="/brand/favicon.svg" type="image/svg+xml"><link rel="icon" href="/brand/favicon-32.png" sizes="32x32" type="image/png"><link rel="apple-touch-icon" href="/brand/apple-touch-icon.png"><meta name="theme-color" content="#000000">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600&amp;display=block"><link rel="stylesheet" href="${CSS}">${legacy ? `<link rel="stylesheet" href="${LEGACY}">` : ''}</head>
<body class="px"><a class="skip" href="#content">Skip to content</a><div class="app"><aside class="side" id="side" aria-label="Main">
<a class="brand" href="${base}/hub"><img src="/brand/mark-sm.svg" width="22" height="22" alt=""><b>Creator Army<small>AI Distribution</small></b></a>${me}${nav}${strip}</aside><div class="scrim" data-menu></div>
<div class="main"><header class="top"><button class="tmb" type="button" data-menu aria-label="Menu" aria-controls="side">${icon('queue', 18)}</button><span class="tl"><nav class="crumb" aria-label="Breadcrumb">${trail}</nav></span>
<button class="tsrch" type="button" data-pal aria-haspopup="dialog">${icon('search', 15)}<span>Search the kit or jump to…</span><kbd>⌘K</kbd></button>
<div class="tact"><button class="tbell" type="button" data-pop="tnote" aria-label="Updates" aria-expanded="false" data-newest="${e(hot)}">${icon('bell', 17)}<span class="pdot" hidden></span></button>
<button class="tme" type="button" data-pop="tmenu" aria-label="Your account" aria-expanded="false">${av(x.who.photo)}</button>
<div class="tdrop tnote" id="tnote" hidden><h4>Updates</h4>${upd.length ? upd.map((n, i) => `<div><span${i === 0 ? ' class="pdot"' : ''}></span><span><b>${e(n.t)}</b><small>${e(n.s)}</small></span></div>`).join('') : '<p class="none">Nothing new yet.</p>'}</div>
<div class="tdrop tmenu" id="tmenu" hidden><p>${e(x.who.name)}<small>${e(x.link.replace(/^https?:\/\/[^/]+/, ''))}</small></p>${MORE.map(([h, t]) => `<a href="${base}${h}">${t}</a>`).join('')}${out}</div></div></header>
${opts.banner || ''}<main id="content" class="screen">${(content => opts.readonly ? `<div class="readonly">${content}</div>` : content)(legacy ? `<div class="lg">${body}</div>` : body)}</main>${require('../../../backend/lib/demo').foot()}</div></div>
<dialog class="cmdk" id="pal" aria-label="Command palette"><div class="cp"><div class="ci">${icon('search', 18)}<input id="palIn" placeholder="Search the kit or jump to…" aria-label="Search the kit or jump to" autocomplete="off"></div><div class="cl" id="palList"></div></div></dialog>
<div class="toaster" role="status" aria-live="polite"></div><script type="application/json" id="px-data">${json(data)}</script>${extra}${legacy ? `<script src="${UI}" defer></script>` : ''}<script src="${JS}" defer></script></body></html>`;
}

module.exports = { shell, av, day, dm, clock, plural, countdown, invite, dollars, json, e, hidden, icon, money };
