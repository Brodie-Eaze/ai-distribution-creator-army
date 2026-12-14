// The seven redesigned creator pages: Home, Content kit (grid and item), Results, Training, Leaderboard and Earnings.
// Markup follows docs/comp/creator-comp.html. Every number comes from the database through server.js; nothing here is sample data.
// Creators never see a sale price. Commission shows as a rate of the cash collected, and a referral is "a new partner", never a sale.
const { shell, av, day, clock, plural, countdown, invite, dollars, e, hidden } = require('./portal-shell');
const { markdown, meter, pname, LIMITS } = require('./hub-views');
const { videoEmbed } = require('../../../backend/lib/hub');
const { WINDOW, RATE_BP, HOLD } = require('../../../backend/lib/rules');
const { detailsLabel } = require('../../../backend/lib/payouts');
const { mono } = require('../../admin-portal/backend/console-views');

const cap = s => s[0].toUpperCase() + s.slice(1);
const ph = (title, sub = '', acts = '') => `<div class="ph"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
const label = i => `${i.reel ? 'Reel' : cap(i.type)} · ${pname[i.platform] || i.platform}`;
const art = i => i.art ? `<img class="bg" src="${e(i.art)}" alt="" loading="lazy">` : i.video ? `<video class="bg" src="${e(i.video)}#t=0.1" preload="metadata" muted playsinline></video>` : '';
const copyBtn = (text, cls, name) => `<button class="kb ${cls}" type="button" data-copy="${e(text)}">${name}</button>`;
const dialog = (id, inner) => `<dialog class="sheet" id="${id}"><div class="shin"><button class="kp-x" type="button" data-close aria-label="Close">×</button>${inner}</div></dialog>`;
const tabs = (items, current, base, name) => `<nav class="kfil" aria-label="${name}">${items.map(([k, t, n]) => `<a href="${base}${base.includes('?') ? '&amp;' : '?'}${name === 'Show' ? 'show' : 'range'}=${k}"${k === current ? ' class="on" aria-current="true"' : ''}>${t}${n === undefined ? '' : ` <span>${n}</span>`}</a>`).join('')}</nav>`;
const rows = (head, list, cls) => `<div class="rows"><div class="r hd ${cls}">${head.map(([t, c = '']) => `<span class="${c}">${t}</span>`).join('')}</div>${list.join('')}</div>`;
const none = text => `<div class="rows"><div class="r one"><span class="m">${text}</span></div></div>`;

// ---- tiles: photo, title over it, kind and platform under it
function tile(i, base) {
  const href = `${base}/hub/content/${i.id}`, k = i.reel ? 'reel' : 'image', q = e(i.title.toLowerCase());
  const meta = `<span class="kt-m"><span><b>${e(i.reel ? 'Reel' : cap(i.type))}</b> · ${e(pname[i.platform] || i.platform)}</span><span class="ps">${i.posted ? '<span class="wdot"></span>Posted' : ''}</span></span>`;
  if (i.banner) return `<div class="kt khero kban" data-k="${k}" data-q="${q}">${art(i)}<div class="kh-copy"><p class="kp-k">Banner · ${e(label(i))}</p><h2><a class="stretch" href="${href}">${e(i.title)}</a></h2><p class="kh-cap">${e(i.body.slice(0, 140))}</p><div class="kp-a"><a class="kb kb-p kb-l" href="${href}">Open</a>${copyBtn(i.copy, 'kb-g kb-l', 'Copy caption')}</div></div></div>`;
  return `<a class="kt" href="${href}" data-k="${k}" data-q="${q}">${art(i)}<span class="kt-t">${e(i.title)}</span>${i.reel ? '<span class="kt-play" aria-hidden="true">▶</span>' : ''}${meta}</a>`;
}

// ---- Mark as posted. A plain form so it works without script; the redirect lands on a page that shows the posted state.
function postForm(i, csrf, opts, back, done) {
  const needs = i.platform === 'any';
  const where = needs ? `<select class="sel" name="platform" aria-label="Where you posted it">${['instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'x'].map(p => `<option value="${p}">${e(pname[p])}</option>`).join('')}</select>` : '';
  return `<form class="pf" action="/hub/posts" method="post">${hidden('csrf', csrf)}${hidden('item', i.id)}${hidden('back', back)}${done ? '' : where}<button class="kb kb-l ${done ? 'done' : 'kb-g'}" type="submit"${done || opts.readonly ? ' disabled' : ''}>${done ? 'Posted today' : 'Mark as posted'}</button></form>`;
}

// ---- Celebrate: the same moment the app shows when a referral joins as a partner. script/portal.js shows it once per browser.
function celebrate(cel, x) {
  if (!cel) return '';
  const step = (t, d) => `<div><i></i><b>${t}</b><span>${d ? e(day(d)) : ''}</span></div>`;
  const news = `#ad Someone I sent to the free workshop just joined as a partner. The next one is free to join: ${x.link}`;
  return `<dialog class="cele" id="cele" data-id="${e(cel.id)}"><div class="glow"></div><div class="glow2"></div><div class="conf" data-conf aria-hidden="true"></div>
<div class="cc"><svg class="ck" width="48" height="48" viewBox="0 0 52 52" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="26" cy="26" r="24" transform="rotate(-90 26 26)"/><path d="M17 26.5l6 6 12-13"/></svg>
<p class="ce">You earned</p><div class="cfig" data-to="${cel.cents}">${e(dollars(cel.cents))}</div><h3>A referral joined as a partner</h3>
<div class="cjour">${step('Clicked', cel.clicked)}${step('Workshop', cel.workshop)}${step('Joined', cel.joined)}</div>
<div class="cfine"><span class="cpill"><span class="pdot"></span>On hold until ${e(day(cel.until))}</span><p class="cnote">Through ${e(x.link.replace(/^https?:\/\/[^/]+/, ''))}<br>If it is refunded before then, it is reversed.</p></div></div>
<div class="cb"><a class="kb kb-p kb-l" href="${e(x.base)}/hub/payouts">View earnings</a><div class="crow">${copyBtn(news, 'kb-g', 'Share the news')}<button class="kb kb-t" type="button" data-close>Done</button></div></div></dialog>`;
}

// ---- HOME
function home(c, d, x, csrf, opts) {
  const base = opts.base || '', pick = d.pick, w = d.week, ws = x.workshop;
  const gate = !c.agreement_accepted_at ? ['Read and sign the creator agreement before you post.', '/start/', 'Open the agreement'] : !c.quiz_passed_at ? ['Pass the rules check to unlock your links.', base + '/hub/rules', 'Take the rules check'] : null;
  const next = d.postedToday ? 'Posted today. Nice. Come back tomorrow for the next pick.' : d.lastPosted ? `You last posted ${day(d.lastPosted + 'T12:00:00+10:00')}. Post today's pick.` : "You have not posted yet. Post today's pick.";
  const today = pick ? `<section class="today">${art(pick).replace('class="bg"', 'class="bg blur"')}<a class="kp-art" href="${base}/hub/content/${pick.id}" aria-label="Open ${e(pick.title)}">${art(pick)}<span class="kp-lb">${e(pick.reel ? 'Reel' : cap(pick.type))}</span></a>
<div class="tr2"><div><p class="next"><span class="pdot"></span>${gate ? `${e(gate[0])} <a class="lnk" href="${e(gate[1])}">${e(gate[2])}</a>` : e(next)}</p><p class="kp-k">Today's pick · ${e(label(pick))}</p><h2>${e(pick.title)}</h2><p class="kp-cap">${e(pick.body)}<span class="lnk">${e(pick.link.replace(/^https?:\/\/[^/]+/, '').replace(/\?.*/, ''))}</span></p></div>
<div class="kp-a">${copyBtn(pick.copy, 'kb-p kb-l', 'Copy caption')}${copyBtn(x.link, 'kb-g kb-l', 'Copy my link')}${postForm(pick, csrf, opts, 'home', d.postedToday)}</div></div></section>`
    : `<section class="today empty"><div class="tr2"><div><p class="next"><span class="pdot"></span>${gate ? e(gate[0]) : 'Nothing in the kit yet.'}</p><h2>Your first pick lands here</h2><p class="kp-cap">When the team adds posts to the kit, today's pick shows up here with your link already on it.</p></div></div></section>`;
  const strip = ws ? `<section class="wstrip"><img class="bg" src="/img/editorial.jpg" alt=""><div><b>Next free workshop</b><span>${e(day(ws.at))}, ${e(clock(ws.at))} Brisbane time${ws.zoom ? ', on Zoom' : ''}</span></div>${countdown(ws.at)}${copyBtn(invite(x), 'kb-g', 'Share the invite')}</section>` : '';
  const rest = d.more.length ? `<div class="sh2">More from the kit<a href="${base}/hub/content">See all</a></div><div class="krow">${d.more.map(i => tile({ ...i, banner: false }, base)).join('')}</div>` : '';
  const team = d.announcements.length ? `<div class="sh2">From the team</div>${d.announcements.slice(0, 3).map(a => `<article class="note"><h3>${e(a.title)}</h3><p class="m">${e(day(a.created_at))}</p><div class="prose">${markdown(a.body)}</div></article>`).join('')}` : '';
  const body = `<div class="wrap">${today}<p class="week">This week your link got ${plural(w.clicks, 'click')}, ${plural(w.signups, 'workshop sign-up')} and ${plural(w.partners, 'new partner')}. <a href="${base}/hub/results">See results</a></p>${strip}${rest}${team}</div>`;
  return shell({ title: 'Home', active: 'home', crumb: 'Home', body, x, opts, extra: opts.readonly ? '' : celebrate(d.celebration, { ...x, base }) });
}

// ---- CONTENT KIT
function content(c, items, q, disclosure, x, opts) {
  const base = opts.base || '', shown = items.filter(i => (!q.platform || i.platform === q.platform || i.platform === 'any') && (!q.type || i.type === q.type));
  const n = { all: shown.length, reel: shown.filter(i => i.reel).length, image: shown.filter(i => !i.reel).length };
  const rules = dialog('rules', `<p class="kp-k">Before you post</p><h2>Posting rules</h2><div class="prose">${markdown(disclosure.replace(/^# .*\n/, ''))}</div>`);
  const body = `<div class="wrap">${ph('Content kit', '', '<button class="kb kb-g" type="button" data-open="rules">Posting rules</button>')}
<div class="kbar"><nav class="kfil" id="kfil" aria-label="Show"><button class="on" type="button" data-k="all">All <span>${n.all}</span></button><button type="button" data-k="reel">Reels <span>${n.reel}</span></button><button type="button" data-k="image">Images <span>${n.image}</span></button></nav>
<label class="ksrch"><input id="kq" placeholder="Search content" aria-label="Search content" autocomplete="off"><kbd>/</kbd></label></div>
${shown.length ? `<div class="kgrid" id="kgrid">${shown.map(i => tile(i, base)).join('')}</div><p class="m" id="knone" hidden>Nothing matches that search.</p>` : '<p class="m">Nothing here for this filter yet. Try another platform or type.</p>'}</div>${rules}`;
  return shell({ title: 'Content kit', active: 'content', crumb: 'Content kit', body, x, opts });
}
function item(c, i, csrf, postedToday, x, opts) {
  const base = opts.base || '', lim = LIMITS[i.platform], len = i.copy.length;
  const media = i.video ? `<video class="bg" src="${e(i.video)}" controls playsinline preload="metadata"></video>` : art(i);
  const status = i.posted ? `<span class="wdot"></span>You posted it ${plural(i.posted, 'time')}` : 'Not posted yet';
  const body = `<div class="wrap"><div class="crumbs"><a href="${base}/hub/content">Content kit</a></div><div class="kpanel"><div class="kp-l"><div><p class="kp-k">${e(label(i))}</p><h1 class="kh">${e(i.title)}</h1>
<p class="kp-cap pre">${e(i.body)}<span class="lnk">${e(i.link)}</span></p><p class="kp-capl${lim && len > lim ? ' over' : ''}">${lim ? `${len.toLocaleString('en-AU')} of ${lim.toLocaleString('en-AU')} characters with your link${len > lim ? `. Too long for ${e(pname[i.platform])}` : ''}` : `${len.toLocaleString('en-AU')} characters with your link`} · opens with #ad so the post is disclosed</p></div>
<div><p class="kp-st">${status}</p><div class="kp-a">${copyBtn(i.copy, 'kb-p', 'Copy caption')}${copyBtn(i.link, 'kb-g', 'Copy link')}${i.download ? `<a class="kb kb-g" href="${e(i.download)}" download>Download ${i.reel ? 'video' : 'image'}</a>` : ''}${postForm(i, csrf, { ...opts }, base + '/hub/content/' + i.id, postedToday)}</div></div></div>
<div class="kp-art">${media}<span class="kt-t">${e(i.title)}</span></div></div></div>`;
  return shell({ title: i.title, active: 'content', crumb: i.title, body, x, opts });
}

// ---- RESULTS: a smooth pink area of clicks with a dot on each day someone signed up, a crosshair tooltip, and a row per link.
function trend(daily) {
  const W = 1000, H = 240, L = 30, R = 8, T = 10, B = 30, n = daily.length;
  const top = Math.max(2, Math.ceil(Math.max(...daily.map(r => r.clicks), 1) / 2) * 2);
  const X = i => n > 1 ? L + i * (W - L - R) / (n - 1) : (L + W - R) / 2, Y = v => T + (H - T - B) * (1 - v / top);
  const P = daily.map((r, i) => [X(i), Y(r.clicks)]), f = v => v.toFixed(1);
  const grid = [0, top / 2, top].map(v => `<line x1="${L}" x2="${W - R}" y1="${f(Y(v))}" y2="${f(Y(v))}"/><text x="${L - 10}" y="${f(Y(v) + 4)}" text-anchor="end">${v}</text>`).join('');
  const lab = (i, a) => `<text x="${f(X(i))}" y="${H - 8}" text-anchor="${a}">${e(new Date(daily[i].day + 'T00:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' }))}</text>`;
  const labels = n > 1 ? lab(0, 'start') + (n > 4 ? lab(Math.floor((n - 1) / 2), 'middle') : '') + lab(n - 1, 'end') : '';
  const curve = n > 1 ? mono(P) : '';
  const area = curve ? `<path class="area" d="${curve} L${f(X(n - 1))} ${f(Y(0))} L${f(X(0))} ${f(Y(0))}Z" fill="url(#pxfill)"/><path class="line" d="${curve}" fill="none"/>` : '';
  const dots = daily.map((r, i) => r.registrations ? `<circle class="sd" cx="${f(X(i))}" cy="${f(Y(r.clicks))}" r="4.5"/>` : '').join('');
  const data = { d: daily.map(r => new Date(r.day + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })), c: daily.map(r => r.clicks), s: daily.map(r => r.registrations), x: P.map(p => +(p[0] / W * 100).toFixed(2)), y: P.map(p => +(p[1] / H * 100).toFixed(2)) };
  const total = daily.reduce((a, r) => [a[0] + r.clicks, a[1] + r.registrations], [0, 0]);
  return `<div class="chart" data-series="${e(JSON.stringify(data))}"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${total[0]} clicks and ${total[1]} sign-ups, day by day"><defs><linearGradient id="pxfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff3d77" stop-opacity=".32"/><stop offset="1" stop-color="#ff3d77" stop-opacity="0"/></linearGradient></defs><g class="grid">${grid}${labels}</g>${area}${dots}</svg><i class="xh" hidden></i><i class="pt" hidden></i><div class="tp" hidden></div></div>`;
}
const EVENT = { click: () => 'A click on your link', registration: () => 'A workshop sign-up through your link', attended: () => 'A referral attended the workshop', partner: () => 'A referral joined as a partner',
  commission: ev => `Commission earned ${dollars(ev.amount)}`, reversal: () => 'A refund reversed a commission', paid: ev => `Payout marked as paid ${dollars(ev.amount)}` };
function results(c, r, x, opts) {
  const base = opts.base || '', m = r.current, range = r.range.range, name = range === 'all' ? 'All time' : `Last ${range} days`;
  const links = r.links.filter(l => !l.archived_at).map(l => ({ ...l, url: l.campaign ? `${x.link}?${new URLSearchParams({ utm_source: l.source, utm_campaign: l.campaign })}` : x.link }));
  const body = `<div class="wrap">${ph('Results and links', '', tabs([['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['all', 'All']], range, base + '/hub/results', 'Range'))}
<p class="big">${plural(m.clicks, 'click')} · ${plural(m.registrations, 'sign-up')} · ${plural(m.partners, 'new partner')} <em>${name}.</em></p>
<div class="legend"><span><i class="lg-a"></i>Clicks</span><span><i class="lg-d"></i>Sign-ups</span></div>${trend(r.daily)}
<div class="sh2">Tracking links<a href="${base}/hub/links">Make a tracking link</a></div>${rows([['Label'], ['Link', 'hm'], ['Clicks', 'n'], ['Sign-ups', 'n'], ['New partners', 'n hm'], ['', 'n']],
    links.map(l => `<div class="r lk-r"><span>${e(l.label)}</span><span class="m hm">${e(l.url.replace(/^https?:\/\/[^/]+/, ''))}</span><span class="n">${l.clicks}</span><span class="n">${l.registrations}</span><span class="n hm">${l.partners}</span><span class="n">${copyBtn(l.url, 'kb-g kb-s', 'Copy')}</span></div>`), 'lk-r')}
<div class="sh2">Activity<span class="lab">${name}</span></div>${r.events.length ? rows([['When'], ['What'], ['', 'hm']], r.events.slice(0, 12).map(ev => `<div class="r ev-r"><span class="m">${e(day(ev.ts))}</span><span>${e(EVENT[ev.kind] ? EVENT[ev.kind](ev) : ev.kind)}</span><span class="m hm">${e(ev.label || (ev.platform ? pname[ev.platform] || ev.platform : ''))}</span></div>`), 'ev-r') : none('Nothing in this period yet. Share a post from the kit to get your first click.')}</div>`;
  return shell({ title: 'Results and links', active: 'results', crumb: 'Results and links', body, x, opts });
}

// ---- TRAINING
function training(list, csrf, x, opts) {
  const total = list.length, done = list.filter(l => l.done).length, sections = [...new Set(list.map(l => l.section || 'Lessons'))];
  const lesson = l => { const embed = videoEmbed(l.video_url); return `<details class="lesson"><summary><span class="tick${l.done ? ' on' : ''}" aria-hidden="true"></span>${e(l.title)}${l.done ? '<span class="sr"> (done)</span>' : ''}</summary>${embed ? `<div class="video"><iframe src="${e(embed)}" title="${e(l.title)}" allow="fullscreen; picture-in-picture" loading="lazy"></iframe></div>` : ''}<div class="prose">${markdown(l.body)}</div>
<form method="post" action="/hub/lessons/${l.id}/${l.done ? 'undo' : 'complete'}">${hidden('csrf', csrf)}<button class="kb ${l.done ? 'kb-g' : 'kb-p'}" type="submit"${opts.readonly ? ' disabled' : ''}>${l.done ? 'Mark as not done' : 'Mark as done'}</button></form></details>`; };
  const body = `<div class="wrap"><div class="ph"><div><h1>Training</h1>${total ? `<p>${done} of ${total} lessons done</p>${meter(done / total)}` : ''}</div></div>
${sections.map(s => { const ls = list.filter(l => (l.section || 'Lessons') === s); return `<div class="tsec">${e(s)}<span>${ls.filter(l => l.done).length} of ${ls.length}</span></div><div class="lessons">${ls.map(lesson).join('')}</div>`; }).join('') || '<p class="m">No lessons yet.</p>'}</div>`;
  return shell({ title: 'Training', active: 'training', crumb: 'Training', body, x, opts });
}

// ---- LEADERBOARD
function leaderboard(list, range, x, opts) {
  const base = opts.base || '', me = list.find(r => r.me), above = me && me.rank > 1 ? list[me.rank - 2] : null;
  const n = (v, one, many) => plural(v, one, many);
  const gap = above ? (above.partners > me.partners ? n(above.partners - me.partners, 'partner') : n(above.registrations - me.registrations + 1, 'sign-up')) : '';
  const you = me ? (me.rank === 1 ? `Number 1 of ${list.length}` : `Number ${me.rank} of ${list.length}. ${gap} more to pass ${above.name}`) : '';
  const hero = me ? `<section class="lbh"><span class="pimg">${av(me.photo, 'xl')}</span><div class="lc"><p class="kp-k">Your rank, ${range === 'all' ? 'all time' : 'last 30 days'}</p><div class="lr">#${me.rank}<small>of ${list.length} creators</small></div><p>${n(me.partners, 'new partner')}, ${n(me.registrations, 'sign-up')} and ${n(me.clicks, 'click')} from your link.</p></div><div class="stack">${list.slice(0, 5).map(r => av(r.photo)).join('')}</div></section>` : '';
  const body = `<div class="wrap">${ph('Leaderboard', `${range === 'all' ? 'All time' : 'Last 30 days'}. Ranked by partners, then sign-ups, then clicks.`, tabs([['30', '30 days'], ['all', 'All']], range, base + '/hub/leaderboard', 'Range'))}${hero}
${rows([['Rank'], ['Creator'], ['New partners', 'n'], ['Sign-ups', 'n'], ['Clicks', 'n']], list.map(r => `<div class="r lb-r${r.me ? ' me' : ''}"><span class="rk">${r.rank}</span><span class="who">${av(r.photo)}<b>${e(r.name)}${r.me ? `<span class="sr"> (you, ${e(you)})</span>` : ''}</b>${r.me ? `<span class="tag" aria-hidden="true" title="${e(you)}">You</span>` : ''}</span><span class="n">${r.partners}</span><span class="n">${r.registrations}</span><span class="n">${r.clicks}</span></div>`), 'lb-r')}
<p class="legal">Creators disclose every paid post. No results are promised or implied.</p></div>`;
  return shell({ title: 'Leaderboard', active: 'leaderboard', crumb: 'Leaderboard', body, x, opts });
}

// ---- EARNINGS. Seat purchases are "new partners" here; the buyer is never shown.
function earnings(c, en, x, csrf, opts, show) {
  const base = opts.base || '', t = en.totals, aud = en.lines.filter(l => l.currency === 'aud');
  const sale = aud.filter(l => l.kind !== 'reversal'), pending = sale.filter(l => l.state === 'pending'), ready = sale.filter(l => l.state === 'available' || l.state === 'requested'), paid = sale.filter(l => l.state === 'paid');
  const reversed = aud.filter(l => l.kind === 'reversal');
  const hold = en.open ? ['Payout requested', Number(en.open.amount_cents)] : t.available > 0 ? ['Ready to request', t.available] : ['On hold', t.pending];
  const pendSale = pending.filter(l => !l.content && l.available_on);
  const from = t.next ? day(t.next) : '';
  const why = en.open ? `You asked for ${dollars(Number(en.open.amount_cents))} on ${day(en.open.requested_at)}. It shows as paid here once the transfer is sent.`
    : !en.details ? 'Add payout details to request a payout.' : t.available > 0 ? (t.owed >= t.available ? 'What you owe back from refunds is more than what is ready.' : `To your ${detailsLabel(c).toLowerCase()}.`)
    : t.pending > 0 ? (from ? `You can request this from ${from}.` : t.review ? 'A sale is being checked by the team. You can request it once that is done.' : 'You can request this once the fees are settled.') : 'Nothing to request yet.';
  let track = '';
  if (pendSale.length) {
    const start = Math.min(...pendSale.map(l => +new Date(l.date))), end = Math.max(...pendSale.map(l => +new Date(l.available_on))), at = Math.max(0, Math.min(100, (Date.now() - start) / (end - start) * 100)).toFixed(1);
    track = `<div class="track" role="img" aria-label="Held from ${e(day(start))}, payable ${e(day(end))}"><div class="ln"></div><div class="fl" data-w="${at}"></div><span class="head" data-l="${at}"></span>
<div class="mk on first"><b>${plural(pendSale.length, 'new partner')}</b><i></i>${e(day(start))}</div><div class="mk last"><b>${e(dollars(pendSale.reduce((a, l) => a + l.amount, 0)))} payable</b><i></i>${e(day(end))}</div></div>`;
  }
  const state = l => l.state === 'paid' ? `Paid${l.paid_at ? ' ' + day(l.paid_at) : ''}` : l.state === 'available' ? 'Ready now' : l.state === 'requested' ? 'Requested' : l.held ? (l.content ? 'On hold' : 'Being checked') : l.available_on ? `Ready ${day(l.available_on)}` : 'Waiting on fees';
  const line = l => `<div class="r ce-r"><span class="m">${e(day(l.date))}</span><span>${l.content ? `<a href="${base}/hub/campaign-posts/${l.submission_id}">${e(l.campaign)}</a>` : 'New partner through your link'}</span><span class="m hm">${e(state(l))}</span><span class="n">${e(dollars(l.amount))}</span></div>`;
  const view = { pending, ready, paid }[show] || pending, current = { pending, ready, paid }[show] ? show : 'pending';
  const empty = { pending: 'Nothing pending right now.', ready: 'Nothing ready to request.', paid: 'Nothing paid yet. Paid payouts show here with the transfer reference.' }[current];
  const status = { paid: 'Paid', cancelled: 'Cancelled' };
  const rate = (Number(c.commission_rate_bp ?? RATE_BP) / 100).toString();
  const sheetBody = `<h2>Request payout</h2><p class="efig">${e(dollars(t.available - t.owed))}</p><p class="esub">To your ${e(detailsLabel(c).toLowerCase() || 'payout details')}.</p><p class="shnote">The team sends payouts by bank transfer and records them here. Nothing moves automatically.</p><form action="/hub/payouts/request" method="post">${hidden('csrf', csrf)}<button class="kb kb-p kb-l wide" type="submit">Request ${e(dollars(t.available - t.owed))}</button></form>`;
  const can = en.canRequest && !opts.readonly;
  const body = `<div class="wrap"><p class="lab">${hold[0]}</p><p class="efig">${e(dollars(hold[1]))}</p>
<p class="esub"><b>${e(dollars(t.pending))}</b> on hold · <b>${e(dollars(t.available))}</b> ready · <b>${e(dollars(t.paid))}</b> paid${t.owed ? ` · <b>${e(dollars(t.owed))}</b> owed back` : ''}</p>
<div class="eacts">${can ? '<button class="kb kb-p kb-l" type="button" data-open="reqsheet">Request payout</button>' : '<button class="kb kb-p kb-l" type="button" disabled>Request payout</button>'}<span class="why">${e(why)}${!en.details && !opts.readonly ? ` <a href="${base}/hub/settings#payout">Add payout details</a>` : ''}</span></div>${track}
<div class="etabs">${tabs([['pending', 'Pending', pending.length], ['ready', 'Ready', ready.length], ['paid', 'Paid', paid.length]], current, base + '/hub/payouts', 'Show')}${paid.length || ready.length || pending.length ? (opts.readonly ? '' : '<a class="complink" href="/me/ledger.csv">Download CSV</a>') : ''}</div>
${view.length ? rows([['Date'], ['What'], ['Status', 'hm'], ['Amount', 'n']], view.map(line), 'ce-r') : none(empty)}
${reversed.length ? `<div class="sh2">Reversed by refunds</div>${rows([['Date'], ['What'], ['Status', 'hm'], ['Amount', 'n']], reversed.map(l => `<div class="r ce-r"><span class="m">${e(day(l.date))}</span><span>${l.content ? e(l.campaign) : 'A refund on a new partner'}</span><span class="m hm">${l.owed ? 'Owed back' : 'Reversed'}</span><span class="n">${e(dollars(l.amount))}</span></div>`), 'ce-r')}` : ''}
${en.history.length ? `<div class="sh2">Payout history</div>${rows([['Requested'], ['Amount', 'n'], ['Status'], ['Reference', 'hm']], en.history.map(r => `<div class="r ph-r"><span class="m">${e(day(r.requested_at))}</span><span class="n">${e(dollars(Number(r.amount_cents)))}</span><span>${status[r.status] || r.status}${r.paid_at ? ' ' + e(day(r.paid_at)) : ''}</span><span class="m hm">${e(r.reference || r.cancel_reason || '')}</span></div>`), 'ph-r')}` : ''}
<div class="sh2">Payout details</div><div class="rows"><div class="r pd-r"><span>Payout account</span><span class="m">${en.details ? e(detailsLabel(c)) + '. Stored encrypted.' : 'Not set'}</span><span class="n">${opts.readonly ? '' : `<a class="kb kb-g kb-s" href="${base}/hub/settings#payout">${en.details ? 'Replace' : 'Add'}</a>`}</span></div></div>
<div class="sh2">How commission works</div><div class="how">
<div><b>1</b><p>Someone clicks your link. For ${Math.round(WINDOW / 86400000)} days, a new partner from that click is credited to you.</p></div>
<div><b>2</b><p>If they join as a partner, you earn ${e(rate)}% of the cash collected, net of fees. We work out the split for you.</p></div>
<div><b>3</b><p>Each commission is held until the refund period ends, ${Math.round(HOLD / 86400000)} days, then it is ready to request. A refund reverses it.</p></div>
<div><b>4</b><p>You request a payout. The team pays you by bank transfer and records it here.</p></div></div></div>${can ? dialog('reqsheet', sheetBody) : ''}`;
  return shell({ title: 'Earnings', active: 'payouts', crumb: 'Earnings', body, x, opts });
}

module.exports = { home, content, item, results, training, leaderboard, earnings, trend, tile };
