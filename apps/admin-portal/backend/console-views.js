// Page renderers for the redesigned console: Home, Creators, the creator profile, Tasks. Workshops, Links, Payouts and Content are in console-views-more.js.
// Every figure arrives from console-data / console-pages. Where there is nothing to show the page says so plainly.
const { st, av, url, day, dm, clock, ago, plural, n0, countdown, feedText, e, money, hidden, wsPic } = require('./console-shell');

const sentence = t => { const x = String(t ?? ''); return x ? x[0].toUpperCase() + x.slice(1) : x; };
// A POST button or a link, whichever finishes the task.
const action = (a, csrf, cls) => !a ? '' : a.post
  ? `<form class="inl" action="${e(a.post)}" method="post">${hidden('csrf', csrf)}${Object.entries(a.fields || {}).map(([k, v]) => hidden(k, v)).join('')}<button class="kb ${cls}" type="submit">${e(a.label)}</button></form>`
  : `<a class="kb ${cls}" href="${e(a.href)}">${e(a.label)}</a>`;
const said = text => text ? `<p class="v-said" role="status"><span>${e(text)}</span></p>` : '<p class="v-said" role="status" hidden></p>';
// The page a creator's one link opens. The team picks it, so nothing is chosen for them; current marks the one they have.
const pagePick = (pages, current = '') => `<fieldset class="v-pick"><legend>Page their link opens</legend><div>${pages.map(p => `<label><span class="v-pkim">${p.thumb ? `<iframe src="${e(p.thumb)}" title="" sandbox="allow-scripts" loading="lazy" tabindex="-1" aria-hidden="true"></iframe>` : ''}</span><input type="radio" name="page" value="${e(p.id)}" required${p.id === current ? ' checked' : ''}><span>${e(p.name)}</span></label>`).join('')}</div></fieldset>`;
// One press makes a link for this creator and copies it (console.js data-newlink). Without script it posts and the link shows on Links.
const newLink = (csrf, id, cls = 'kb-p', label = 'New link') => `<form class="inl" method="post" action="/admin/links/new" data-newlink>${hidden('csrf', csrf)}<button class="kb ${cls}" type="submit" name="creator_id" value="${id}">${e(label)}</button></form>`;
const money0 = (m, empty = '$0.00') => Object.keys(m).length ? Object.entries(m).sort().map(([c, v]) => money(v, c)).join(' + ') : empty;

// ---- smooth curves (monotone, never overshoot) for the charts
const f1 = v => v.toFixed(1);
function mono(P) {
  const n = P.length; if (n < 2) return '';
  const dx = [], m = [], t = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = P[i + 1][0] - P[i][0]; m[i] = (P[i + 1][1] - P[i][1]) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : 3 * (dx[i - 1] + dx[i]) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
  let d = `M${f1(P[0][0])} ${f1(P[0][1])}`;
  for (let i = 0; i < n - 1; i++) { const h = dx[i] / 3; d += ` C${f1(P[i][0] + h)} ${f1(P[i][1] + h * t[i])},${f1(P[i + 1][0] - h)} ${f1(P[i + 1][1] - h * t[i + 1])},${f1(P[i + 1][0])} ${f1(P[i + 1][1])}`; }
  return d;
}
const pts = (v, max, W, H, T) => v.map((y, i) => [v.length > 1 ? i * W / (v.length - 1) : W / 2, H - 1 - (H - T - 1) * y / (max || 1)]);

// ---- HOME
function homePage(d, csrf, flash) {
  const n = d.keys.length, last = n - 1;
  const bySale = new Map(); for (const s of d.sales) (bySale.get(s.day) || bySale.set(s.day, []).get(s.day)).push(s);
  const cells = d.keys.map((key, k) => {
    const list = bySale.get(key) || [], lab = n <= 7 || k % 7 === (n - 1) % 7;
    const mk = list.map(s => {
      const c = d.people.get(s.creatorId), name = c?.display_name || 'a creator';
      return `<a class="v-smk" href="${c ? '/admin/creators/' + c.id : d.money ? '/admin/payouts' : '/admin'}">${av({ photo: c?.photo_url }, 'lg')}<span class="tx">${s.gross != null ? `<b>${e(money(s.gross, s.currency))}</b>` : ''}<span>${e(name)}</span></span><em class="v-stip">${e(s.buyer || 'A new partner')} joined as a partner through ${e(name)}, ${e(day(s.ts))}</em></a>`;
    }).join('');
    return `<div class="v-sd${k === last ? ' today' : ''}">${mk}<i></i>${lab ? `<span class="dd">${k === last ? 'Today' : e(dm(key + 'T12:00:00+10:00'))}</span>` : ''}</div>`;
  }).join('');
  const f = d.funnel, label = `New sales through creators, last ${d.days} days`;
  const o = d.money || { next: [] }, pay = o.ready; // null without Payouts: no amounts on this page
  const needs = d.tasks.slice(0, 4);
  const need = needs.map(t => `<div class="v-row v-hn"><a class="v-who" href="${e(t.href || '/admin/tasks')}">${av(t.creator, '') || '<span class="v-avs"></span>'}<span><b>${e(t.title)}</b><small>${e(t.group === t.state ? t.group : t.group + ' · ' + t.state)}</small></span></a><span class="m r">${ago(t.ts)}</span>${action(t.act?.post ? { ...t.act, fields: { ...t.act.fields, back: '/admin' } } : t.act, csrf, 'kb-g kb-s')}</div>`).join('')
    || '<p class="v-more home-empty">Nothing waiting on you.</p>';
  const w = (v, t) => (v / t * 100).toFixed(3) + '%';
  const seg = (v, c) => v ? `<i class="${c}"${st({ width: w(v, o.total) })}></i>` : '';
  const lg = (v, c, t) => v ? `<span><i class="${c}"></i>${e(money(v, 'aud'))} ${t}</span>` : '';
  const nx = o.next.map(x => { const c = d.people.get(x.creatorId); return `<span class="mo-it">${av({ photo: c?.photo_url }, 'sm')}<span>${e(day(x.on))}</span><span>${e(c?.display_name || 'Creator')}</span><b>${e(money(x.amount, 'aud'))}</b></span>`; }).join('');
  const moneyBlock = d.money && `<div class="mo-l"><p class="mo-k">Owed to creators</p><p class="mo-f">${e(money(o.total, 'aud'))}</p>
    ${o.total ? `<div class="mo-bar" role="img" aria-label="${e(money(pay, 'aud'))} ready now, ${e(money(o.hold, 'aud'))} on hold">${seg(pay, 'mo-rd')}${seg(o.hold, 'mo-oh')}</div><p class="mo-lg">${lg(pay, 'mo-rd', 'ready now')}${lg(o.hold, 'mo-oh', 'on hold')}</p>` : ''}
    ${o.review || o.owedBack ? `<p class="mo-lg">${o.review ? `<a href="/admin/commissions">${e(money(o.review, 'aud'))} held for review</a>` : ''}${o.owedBack ? `<a href="/admin/payouts?tab=hold#owed">${e(money(o.owedBack, 'aud'))} owed back by creators</a>` : ''}</p>` : ''}
    ${nx ? `<div class="mo-nx"><span class="mo-k">Next payable</span>${nx}</div>` : ''}</div>
    <div class="mo-r">${pay ? `<a class="kb kb-p" href="/admin/payouts">Pay ${e(money(pay, 'aud'))}</a><a class="mo-a" href="/admin/payouts">See payouts</a>` : `<a class="kb kb-g" href="/admin/payouts">See payouts</a><span class="mo-s">Nothing to pay today.${o.next[0] ? ' Next on ' + e(day(o.next[0].on)) : ''}</span>`}</div>`;
  const ws = d.workshop;
  const banner = ws ? `<a class="v-photo v-slim" href="/admin/workshops" aria-label="Next workshop">${wsPic()}<div class="v-pc"><div><p class="v-k">Next workshop · Free live on Zoom</p><h3 class="v-name">${e(day(ws.startsAt))}, ${e(clock(ws.startsAt))}</h3><p class="v-ln">Brisbane time${d.guests ? `<i></i><b>${d.guests}</b>&nbsp;signed up` : ''}</p></div><div class="v-cd" data-at="${e(new Date(ws.startsAt).toISOString())}" aria-label="Time until the session">${countdown(ws.startsAt)}</div></div></a>`
    : '<p class="v-more home-empty">No workshop is scheduled. Add a date in Workshops.</p>';
  const top = d.top.map(c => { const m = c.metrics, earned = Number(m.money?.aud?.earned) || 0;
    return `<a class="v-tile${url(c.photo_url) ? '' : ' v-nopic'}" href="/admin/creators/${c.id}"${st({ '--img': url(c.photo_url) || 'none' })}><div class="tb"><h3>${e(c.display_name)}</h3><p class="ts">${m.partners ? 'Partner' : m.registrations ? 'Sign-ups' : 'Posting'}</p><p class="tm">${d.money ? `<span><b>${e(money(earned, 'aud'))}</b></span>` : ''}<span><b>${n0(m.registrations)}</b> sign-ups</span></p></div></a>`; }).join('');
  const feed = d.activity.map(a => { const c = d.people.get(a.creatorId), nm = c?.display_name || '';
    return `<div class="v-fe">${av({ photo: c?.photo_url }) || '<span class="v-avs"></span>'}<span class="tx">${feedText({ ...a, name: nm })}</span><span class="amt">${a.amount != null ? e(money(a.amount, a.currency)) : ''}</span><span class="when">${ago(a.ts)}</span></div>`; }).join('');
  const body = `<section class="screen" id="s-home"><div class="wrap"><div class="ph"><div><h1>Home</h1></div></div>${said(flash)}
<div class="mh"><form class="balance" method="get" action="/admin"><div><div class="label">${label}</div>${d.figure ? `<a class="figure" href="/admin/payouts">${e(money0(d.figure))}</a>` : `<span class="figure">${n0(d.sales.length)}</span>`}
<div class="sub v-fun"><a href="/admin/links?range=${d.days}">${n0(f.clicks)} ${f.clicks === 1 ? 'click' : 'clicks'}</a> → <a href="/admin/workshops?session=all#guests">${n0(f.signups)} ${f.signups === 1 ? 'sign-up' : 'sign-ups'}</a> → ${d.ran ? `<a href="/admin/workshops?session=${e(d.ran.id)}#guests">${n0(f.attended)} attended</a>` : `<span>no session in the last ${d.days} days</span>`} → ${d.money ? '<a href="/admin/sales">' : '<span>'}${n0(f.partners)} new ${f.partners === 1 ? 'partner' : 'partners'}${d.money ? '</a>' : '</span>'}</div></div>
<div class="v-per"><nav class="range" aria-label="Period"><button type="submit" name="range" value="7"${d.days === 7 ? ' class="on"' : ''}>7 days</button><button type="submit" name="range" value="30"${d.days === 30 ? ' class="on"' : ''}>30 days</button></nav></div></form>
<section class="v-stl" aria-label="New sales through creators, by date">${d.sales.length ? '' : '<p class="v-more home-empty">No new sales through creators in this period.</p>'}<div class="v-stl-g"${st({ 'grid-template-columns': `repeat(${n},minmax(0,1fr))` })}>${cells}</div></section>
<h2 class="home-h">Needs you <a href="/admin/tasks">${d.tasks.length > 4 ? `See all ${d.tasks.length}` : 'Tasks'}</a></h2>${need}
${moneyBlock ? `<h2 class="home-h">Money</h2><div class="v-money">${moneyBlock}</div>` : ''}
<h2 class="home-h">Next workshop <a href="/admin/workshops">All sessions</a></h2>${banner}
<h2 class="home-h">Top creators <a href="/admin/creators">All creators</a></h2>${top ? `<div class="v-hct">${top}</div>` : '<p class="v-more home-empty">Creators show here once they have clicks or sign-ups.</p>'}
<h2 class="home-h">Recent activity${d.money ? ' <a href="/admin/payouts">Payouts</a>' : ''}</h2>${feed ? `<div class="v-feed">${feed}</div>` : '<p class="v-more home-empty">Sales, sign-ups and payout requests show here as they happen.</p>'}</div></div></section>`;
  return body;
}

// ---- CREATORS
function creatorsPage(d, csrf, flash, view) {
  const by = {}; for (const p of d.people) (by[p.stage] ||= []).push(p);
  const stack = g => g.filter(p => p.photo).slice(0, 2).map(p => av(p, 'sm')).join('');
  const pipe = d.stages.map(s => { const g = by[s] || []; return `<button class="v-stg" type="button" data-stg="${s}" aria-pressed="false">${stack(g) ? `<span class="v-stack">${stack(g)}</span>` : ''}<span class="lb">${s}<b>${g.length}</b></span></button>`; }).join('<span class="v-sep">›</span>');
  // Active creators by sign-ups then clicks, then paused creators, then applicants.
  const rank = p => p.kind === 'application' ? 2 : p.paused ? 1 : 0;
  const order = [...d.people].sort((a, b) => rank(a) - rank(b) || (b.signups || 0) - (a.signups || 0) || (b.clicks || 0) - (a.clicks || 0) || d.stages.indexOf(b.stage) - d.stages.indexOf(a.stage));
  const stOf = p => p.paused ? 'Paused' : p.stage + (p.onb ? ' · ' + p.onb : '');
  // Top three by sign-ups among active creators; nobody is marked while every count is zero.
  const top = new Set(d.people.filter(p => p.kind === 'creator' && !p.paused && p.signups > 0).sort((a, b) => b.signups - a.signups || b.clicks - a.clicks).slice(0, 3).map(p => p.id));
  const setupBar = o => { const m = /^(\d+) of (\d+)/.exec(o || ''), done = o === 'Done' || o === 'Setup complete'; if (!m && !done) return ''; const n = m ? +m[1] : 8, t = m ? +m[2] : 8;
    return `<span class="v-su" aria-label="Setup ${n} of ${t}"><span class="v-sub">${Array.from({ length: t }, (_, i) => `<i${i < n ? ' class="d"' : ''}></i>`).join('')}</span>${done || n === t ? 'Setup done' : `Setup ${n} of ${t}`}</span>`; };
  const idle = p => p.kind === 'creator' && !p.clicks && !p.signups && !p.earned;
  const tile = p => `<div class="v-tile${p.paused ? ' off' : ''}${top.has(p.id) ? ' v-lead' : ''}${url(p.photo) ? '' : ' v-nopic'}" data-p="${p.kind}-${p.id}" data-stage="${p.stage}" data-q="${e((p.name + ' ' + p.sub + ' ' + p.stage).toLowerCase())}" tabindex="0"${st({ '--img': url(p.photo) || 'none' })}>
    ${p.kind === 'creator' ? `<button class="v-tsel" type="button" data-cs="${p.id}" aria-pressed="false" aria-label="Select ${e(p.name)}">✓</button>` : ''}${p.flag ? `<span class="v-tflag${p.dot === 'pk' ? ' pk' : ''}">${e(p.flag)}</span>` : ''}${top.has(p.id) ? '<span class="kfr-tab" aria-label="Top creator"><span>Top</span></span>' : ''}
    <a class="v-cover" href="${e(p.href)}" aria-label="Open ${e(p.name)}"></a><div class="tb"><h3>${e(p.name)}</h3><p class="ts">${e(p.paused ? 'Paused' : p.stage)}${p.sub ? ' · ' + e(p.sub) : ''}</p>${p.kind === 'creator' ? setupBar(p.onb) : ''}
    <p class="tm">${p.kind === 'application' ? `<span>Applied ${ago(p.last)} ago</span>` : idle(p) ? '<span>Not started yet</span>' : `<span><b>${n0(p.clicks)}</b> clicks</span><span><b>${n0(p.signups)}</b> sign-ups</span>${d.money ? `<span><b>${e(money(p.earned, 'aud'))}</b> earned</span>` : ''}`}</p></div><span class="kfr" aria-hidden="true"></span></div>`;
  const row = p => `<div class="v-row v-cr v-crk go" data-p="${p.kind}-${p.id}" data-stage="${p.stage}" data-q="${e((p.name + ' ' + p.sub + ' ' + p.stage).toLowerCase())}"><span>${p.kind === 'creator' ? `<input type="checkbox" data-cs="${p.id}" aria-label="Select ${e(p.name)}">` : ''}</span>
    <a class="v-who" href="${e(p.href)}">${av(p)}<span><span class="v-nm"><b>${e(p.name)}</b></span><small>${e(p.sub)}</small></span></a><span>${e(stOf(p))}</span>
    ${p.kind === 'application' ? `<span></span><span></span><span></span>${d.money ? '<span></span>' : ''}` : `<span class="r">${n0(p.clicks)}</span><span class="r">${n0(p.signups)}</span><span class="r">${n0(p.partners)}</span>${d.money ? `<span class="r">${p.earned ? e(money(p.earned, 'aud')) : '<span class="f">$0.00</span>'}</span>` : ''}`}<span class="r m">${p.last ? ago(p.last) : 'Never'}</span></div>`;
  const creators = d.people.filter(p => p.kind === 'creator');
  const sum = k => creators.reduce((a, p) => a + p[k], 0);
  const list = `<div class="v-row v-cr v-crk v-hd"><span><input type="checkbox" data-csall aria-label="Select all"></span><span>Creator</span><span>Stage</span><span class="r">Clicks</span><span class="r">Sign-ups</span><span class="r">Partners</span>${d.money ? '<span class="r">Earned</span>' : ''}<span class="r">Last active</span></div>${order.map(row).join('')}
    ${creators.length ? `<div class="v-row v-cr v-crk v-tot"><span></span><span>Total, ${plural(creators.length, 'creator')}</span><span></span><span class="r">${n0(sum('clicks'))}</span><span class="r">${n0(sum('signups'))}</span><span class="r">${n0(sum('partners'))}</span>${d.money ? `<span class="r">${e(money(sum('earned'), 'aud'))}</span>` : ''}<span></span></div>` : ''}`;
  const empty = !d.people.length ? '<p class="v-more crs-empty">No creators or applications yet. Share the apply link to get the first one.</p>' : '';
  return `<section class="screen" id="s-creators"><div class="wrap"><nav class="ptabs"><a href="/admin/creators" class="on">Creators</a><a href="/admin/applications">Applications <span class="v-appn">${d.applications}</span></a></nav>
<div class="ph"><div><h1>Creators</h1></div><div class="acts"><button class="kb kb-p" type="button" data-open="sh-add">Invite creator</button></div></div>
${said(flash)}<div class="v-pipe" id="crPipe" aria-label="Pipeline">${pipe}</div>
<div class="v-tools"><label class="v-srch"><input id="crQ" placeholder="Search creators" aria-label="Search creators" autocomplete="off"></label><div class="v-tr2"><span class="v-count" id="crCount"></span>
<nav class="v-seg" id="crView" aria-label="View"><button type="button" data-v="list"${view === 'list' ? ' class="on"' : ''}>List</button><button type="button" data-v="gallery"${view !== 'list' ? ' class="on"' : ''}>Gallery</button></nav></div></div>
${empty}<p class="v-more crs-empty" id="crNone" hidden>Nobody matches that.</p><div class="v-crs" id="crGal"${view === 'list' ? ' hidden' : ''}><div class="v-gal">${order.map(tile).join('')}</div></div><div class="v-crs${d.money ? '' : ' v-noearn'}" id="crList"${view !== 'list' ? ' hidden' : ''}>${list}</div>
<form class="v-fbar" id="vbar" method="post" action="/admin/creators/bulk" role="toolbar" aria-label="Selection">${hidden('csrf', csrf)}${hidden('back', '')}<span><b id="vbarN">0 selected</b></span><input type="hidden" name="ids" id="vbarIds"><button class="kb kb-g" type="submit" name="action" value="remind">Send reminder</button><button class="kb kb-g" type="submit" name="action" value="pause">Pause</button><button class="kb kb-g" type="submit" name="action" value="resume">Resume</button><button class="v-fx" type="button" id="vbarX" aria-label="Clear selection">×</button></form>
<dialog class="v-sheet v-wide" id="sh-add" aria-label="Invite creator"><form class="v-sh" method="post" action="/admin/creators/add"><button class="kp-x" type="button" data-close aria-label="Close">×</button><h2 class="v-sh-h">Invite a creator</h2>${hidden('csrf', csrf)}
<div class="v-two"><label class="v-fld">First name<input name="first_name" maxlength="80" required autocomplete="off"></label><label class="v-fld">Last name<input name="last_name" maxlength="80" required autocomplete="off"></label></div>
<div class="v-two"><label class="v-fld">Email<input name="email" type="email" maxlength="200" required autocomplete="off"></label><label class="v-fld">Phone<input name="phone" type="tel" maxlength="40" required autocomplete="off"></label></div>
<div class="v-fld">Main platform<div class="kseg v-plat" role="radiogroup" aria-label="Main platform">${['Instagram', 'TikTok', 'YouTube', 'Facebook', 'LinkedIn', 'X'].map((x, i) => `<label><input type="radio" name="platform" value="${x}"${i ? '' : ' checked'}><span>${x}</span></label>`).join('')}</div></div>
<label class="v-fld">Profile link<input name="link" type="url" maxlength="300" required placeholder="https://"></label>
${d.pages?.length > 1 ? pagePick(d.pages) : ''}
<div class="v-acts"><button class="kb kb-p" type="submit">Invite creator</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>
</div></section>`;
}

// ---- CREATOR PROFILE
const JOURNEY = ['Applied', 'Interview', 'Approved', 'Onboarding', 'Posting', 'Sign-ups', 'Partner', 'Paid'];
function profileChart(series, name) {
  const W = 760, H = 200, c = series.clicks, n = c.length, max = Math.max(...c, 1) * 1.3;
  const P = c.map((v, i) => [i * W / (n - 1), H - 1 - (H - 12) * v / max]), line = mono(P);
  const dots = series.signups.map((v, i) => v ? `<circle class="sd" cx="${f1(P[i][0])}" cy="${f1(P[i][1])}" r="${3.5 + (v - 1) * 2}"${st({ 'animation-delay': (0.9 + i * 0.02).toFixed(2) + 's' })}/>` : '').join('');
  const labels = [0, 7, 14, 21, 29].map(i => `<span>${e(dm(series.keys[i] + 'T12:00:00+10:00'))}</span>`).join('');
  return `<div class="v-mc" id="profChart" data-series="${e(JSON.stringify({ k: series.keys, c: series.clicks, s: series.signups }))}"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${e(name)}: ${series.clicks.reduce((a, b) => a + b, 0)} clicks and ${series.signups.reduce((a, b) => a + b, 0)} sign-ups, last 30 days"><defs><linearGradient id="mcG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff3d77" stop-opacity=".32"/><stop offset="1" stop-color="#ff3d77" stop-opacity="0"/></linearGradient></defs>
<line x1="0" x2="${W}" y1="${H - 0.5}" y2="${H - 0.5}" stroke="#1f1f23"/><path class="ar" d="${line} L${W} ${H} L0 ${H} Z" fill="url(#mcG)"/><path class="ln" d="${line}" fill="none" stroke="#ff7aa0" stroke-width="1.6" pathLength="1"/>${dots}</svg><div class="v-xl">${labels}</div><div class="xh"></div><div class="pt"></div><div class="tp"></div></div>`;
}
// Setup progress for one creator: the eight steps and which are done. Tax shows only the last three ABN digits.
const setup = (o, c) => !o ? '' : `<section class="v-setup" aria-label="Setup"><p><b>Setup: ${o.done_count} of ${o.total}</b>${o.label === 'Done' || o.complete ? ' · Setup complete' : o.label.startsWith('Stuck') ? ' · ' + e(o.label) : ''}</p>
<ul>${o.items.map(i => `<li>${i.done ? 'Done' : i.status === 'unavailable' ? 'Not available yet' : i.status === 'locked' ? 'Locked' : 'Open'}${i.required && i.available ? ', required' : ''}: ${e(i.title)}</li>`).join('')}</ul>${c.abn_last3 ? `<p>ABN on file, ending ${e(c.abn_last3)}.${c.gst_registered == null ? '' : c.gst_registered ? ' Registered for GST.' : ' Not registered for GST.'}</p>` : c.tax_details_at ? '<p>Tax details on file. No ABN.</p>' : ''}</section>`;
function profilePage(d, csrf, env, flash, tab) {
  const c = d.creator, id = c.id, life = d.life, m = d.report.current, earn = d.earn, onboarded = c.agreement_accepted_at && c.password_hash;
  const at = 2 + (life.paid ? 5 : life.partners ? 4 : life.registrations ? 3 : d.posts ? 2 : onboarded ? 1 : 0);
  const stage = d.deletion?.completed_at ? 'Erased' : d.deletion ? 'Asked to delete' : c.status !== 'active' ? 'Paused' : JOURNEY[Math.min(at, 7)];
  const due = Math.max(0, earn.totals.available - earn.totals.owed), owesBack = Math.max(0, earn.totals.owed - earn.totals.available), hold = earn.totals.pending, link = d.mainLink;
  const copy = (v, label = 'Copy') => `<button class="v-cp" type="button" data-copy="${e(v)}">${label}</button>`;
  const form = (path, label, cls, fields = {}) => `<form class="inl" action="${path}" method="post">${hidden('csrf', csrf)}${Object.entries(fields).map(([k, v]) => hidden(k, v)).join('')}<button class="kb ${cls}" type="submit">${label}</button></form>`;
  let next;
  const del = d.deletion;
  if (del?.completed_at) next = `<p>Their personal details were erased on ${e(day(del.completed_at))}, as they asked. Sales and payouts stay for the tax record.${del.files_left ? ' A draft video of theirs could not be deleted yet. It is tried again every hour.' : ''}</p>`;
  else if (del) next = `<p>${e(c.display_name)} asked to delete their account on ${e(day(del.requested_at))}. Erase their personal details to close the request. Sales and payouts stay for the tax record.</p>
<form class="inl" action="/admin/creators/${id}/erase" method="post">${hidden('csrf', csrf)}<label class="chkrow v-shchk"><input type="checkbox" name="confirm" required> Erase their details. This cannot be undone.</label><button class="kb kb-p" type="submit">Erase their data</button></form>`;
  else if (c.status !== 'active') next = `<p>${e(c.display_name)} is paused. Their links do not credit them until you reactivate.</p>${form(`/admin/creators/${id}/reactivate`, 'Reactivate', 'kb-p')}`;
  else if (earn.open) next = `<p>${e(c.display_name)} asked to be paid ${e(money(Number(earn.open.amount_cents), earn.open.currency))}.</p><a class="kb kb-p" href="/admin/payouts#pay-request-${earn.open.id}">Record the payout</a>`;
  else if (due > 0) next = `<p>${e(money(due, 'aud'))} is payable now. Send the transfer, then record it.</p><a class="kb kb-p" href="/admin/payouts">Open payouts</a>`;
  else if (owesBack > 0) next = `<p>${e(c.display_name)} owes back ${e(money(owesBack, 'aud'))} from refunds after a payout. It comes off their next payout, or record it once they pay it back.</p>${form(`/admin/creators/${id}/clawbacks`, 'Mark owed back recovered', 'kb-g')}`;
  else if (!c.password_hash || !c.agreement_accepted_at) next = `<p>${e(c.display_name)} has not ${!c.password_hash && !c.agreement_accepted_at ? 'set a password or signed the agreement' : !c.password_hash ? 'set a password' : 'signed the agreement'}, so they cannot see their earnings.</p>${form('/admin/creators/bulk', 'Resend invite', 'kb-p', { one: `remind:${id}`, back: '' })}`;
  else next = `<p>${!d.posts ? 'Ready to post. Waiting on a first post.' : !life.registrations ? `${plural(d.posts, 'post')} so far. Waiting on the first sign-up.` : !life.partners ? `${plural(life.registrations, 'sign-up')} so far. Waiting on a partner.` : hold ? `${e(money(hold, 'aud'))} is on its 14 day hold.` : 'Everything is up to date.'}</p>`;
  const bestLink = [...d.report.links].sort((a, b) => b.clicks - a.clicks)[0];
  const tabs = ['overview', 'kit', 'plan', 'activity', 'links', ...(d.money ? ['payouts'] : []), 'settings'].includes(tab) ? tab : 'overview';
  const tb = (k, t, n) => `<button class="tab${tabs === k ? ' on' : ''}" data-tab="pr:${k}" role="tab" aria-selected="${tabs === k}">${t}${n != null ? `<span class="n">${n}</span>` : ''}</button>`;
  const pane = (k, inner) => `<div data-pane="pr:${k}"${tabs === k ? '' : ' hidden'}>${inner}</div>`;
  const clk = d.series.clicks.reduce((a, b) => a + b, 0), reg = d.series.signups.reduce((a, b) => a + b, 0);
  // Stripe customer page: one figure, the chart under it, then a facts table.
  const fr = (k, v, more = '', href = '') => `<div class="v-row v-kv"><span>${k}</span>${href ? `<a href="${href}">${v}</a>` : `<span>${v}</span>`}<span class="m r">${more}</span></div>`;
  const overview = `${d.money ? `<div class="v-sum"><div class="v-big">${e(money(Number(m.money.aud?.earned) || 0, 'aud'))}<small>earned</small></div></div>` : ''}${profileChart(d.series, c.display_name)}
    <p class="v-mfig">${n0(clk)} ${clk === 1 ? 'click' : 'clicks'} and ${n0(reg)} ${reg === 1 ? 'sign-up' : 'sign-ups'} in the last 30 days</p>
    <div class="v-list v-pfacts">${fr('Clicks', n0(m.clicks), '', '/admin/links')}${fr('Sign-ups', n0(m.registrations), '', '/admin/workshops')}${fr('Partners', n0(m.partners), '', d.money ? '/admin/payouts' : '')}
    ${d.money ? fr('Commission on hold', e(money(hold, 'aud')), earn.totals.next ? 'Next payable ' + e(day(earn.totals.next)) : '', '/admin/payouts') : ''}
    ${fr('Best link', bestLink ? e(bestLink.label) : 'No clicks yet', bestLink ? plural(bestLink.clicks, 'click') + ', ' + plural(bestLink.registrations, 'sign-up') : '', '/admin/links')}
    ${fr('Latest post', d.latestPost ? e(d.latestPost.title || 'A post') : 'None yet', d.latestPost ? plural(d.latestPost.clicks ?? 0, 'click') + ', ' + e(day(d.latestPost.posted_at)) : '', '/admin/content')}
    ${fr('Last active', d.lastSeen ? ago(d.lastSeen) + ' ago' : 'Never')}</div>`;
  const acts = d.activity.length ? d.activity.map(a => `<div class="v-row v-ev"><span class="m">${e(day(a.ts))}</span><span>${feedText({ ...a, name: c.display_name })}</span><span class="m">${a.amount != null ? e(money(a.amount, a.currency)) : ''}</span></div>`).join('') : '<p class="v-more">No activity yet.</p>';
  const linkRows = d.report.links.map(l => `<div class="v-row v-kv"><span>${e(l.label)}</span><span class="m">${plural(l.clicks, 'click')}, ${plural(l.registrations, 'sign-up')}</span><span class="m r">${l.archived_at ? 'Archived' : l.status === 'paused' ? 'Paused' : copy(l.campaign ? `${link}/${l.campaign}` : link, 'Copy link')}</span></div>`).join('');
  const lines = earn.lines.slice(0, 20).map(l => `<div class="v-row v-kv"><span>${e(day(l.date || l.paid_at))}${l.kind === 'reversal' ? ' · reversed' : ''}</span><span class="m">${l.state === 'paid' ? 'Paid' + (l.reference ? ', reference ' + e(l.reference) : '') : l.state === 'pending' ? 'On hold' + (l.available_on ? ' until ' + e(day(l.available_on)) : '') : sentence(l.state)}</span><span class="r">${e(money(l.amount, l.currency))}</span></div>`).join('');
  const dest = c.payout_details_enc ? (c.payout_method === 'bank' ? `Bank account ending ${e(c.payout_last3)}` : 'Other method') : 'Not on file';
  const payTab = `<div class="v-row v-kv"><span>Paid to</span><span class="m">${dest}</span><span></span></div>${lines || '<p class="v-more">No commission yet.</p>'}`;
  const sheetForm = (name, title, inner) => `<dialog class="v-sheet" id="sh-${name}" aria-label="${title}"><form class="v-sh" method="post" action="/admin/creators/${id}/${name}" enctype="${name === 'photo' ? 'multipart/form-data' : 'application/x-www-form-urlencoded'}"><button class="kp-x" type="button" data-close aria-label="Close">×</button><h2>${title}</h2>${hidden('csrf', csrf)}${inner}<div class="v-acts"><button class="kb kb-p" type="submit">Save</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>`;
  const settings = `<div class="v-row v-kv"><span>Display name</span><span>${e(c.display_name)}</span><button class="kb kb-g kb-s" type="button" data-open="sh-name">Edit</button></div>
    <div class="v-row v-kv"><span>Commission rate</span><span>${c.commission_rate_bp == null ? `Standard ${e(d.rates.standard / 100)}%` : e(c.commission_rate_bp / 100) + '%'}</span><button class="kb kb-g kb-s" type="button" data-open="sh-rate">Edit</button></div>
    ${d.rates.changes.map(r => `<div class="v-row v-kv v-rate"><span>${+new Date(r.changed_at) > 0 ? 'From ' + e(day(r.changed_at)) : 'From the start'}</span><span class="m">${r.rate_bp == null ? `Standard rate` : e(r.rate_bp / 100) + '%'}</span><span></span></div>`).join('')}
    <div class="v-row v-kv"><span>Private note</span><span class="m">${d.note ? e(d.note.length > 60 ? d.note.slice(0, 60) + '…' : d.note) : 'Only you see this'}</span><button class="kb kb-g kb-s" type="button" data-open="sh-note">Edit</button></div>
    <div class="v-row v-kv"><span>Photo</span><span class="m">${c.photo_url ? 'Set' : 'None yet. Shown on tiles, the timeline and this page.'}</span><button class="kb kb-g kb-s" type="button" data-open="sh-photo">${c.photo_url ? 'Replace' : 'Add'}</button></div>
    <div class="v-row v-kv"><span>Status</span><span>${c.status === 'active' ? 'Active' : 'Paused'}</span>${c.status === 'active' ? '<button class="kb kb-g kb-s" type="button" data-conf="pause">Pause creator</button>' : form(`/admin/creators/${id}/reactivate`, 'Reactivate', 'kb-g kb-s')}</div>
    <div class="v-row v-kv"><span>Private links</span><span class="m">Hub and app sign-in links</span><button class="kb kb-g kb-s" type="button" data-conf="reissue">Reissue</button></div>
    <div class="v-row v-kv"><span>Password</span><span>${c.password_hash ? 'Set' : 'Not set'}</span><button class="kb kb-g kb-s" type="button" data-conf="reset">Reset password</button></div>`;
  const sheets = sheetForm('name', 'Display name', `<label class="v-fld">Display name<input name="display_name" value="${e(c.display_name)}" maxlength="60" required></label>`)
    + sheetForm('rate', 'Commission rate', `<label class="v-fld">Rate in percent<input name="rate" inputmode="decimal" maxlength="5" placeholder="5" value="${c.commission_rate_bp == null ? '' : e(c.commission_rate_bp / 100)}"><small>0 to 90. Empty means the standard ${e(d.rates.standard / 100)}%. Applies to new commissions only.</small></label>`)
    + sheetForm('note', 'Private note', `<label class="v-fld">Note<textarea name="note" rows="6" maxlength="4000">${e(d.note)}</textarea><small>Only you see this. Stored encrypted.</small></label>`)
    + sheetForm('photo', 'Photo', `<label class="v-fld">PNG, JPEG or WebP, up to 5 MB<input type="file" name="media" accept="image/png,image/jpeg,image/webp" required></label>`);
  const pageSheet = !d.canLink || d.pages.length < 2 ? '' : `<dialog class="v-sheet v-wide" id="sh-page" aria-label="Page their link opens"><form class="v-sh" method="post" action="/admin/links/page"><button class="kp-x" type="button" data-close aria-label="Close">×</button><h2>Page for ${e(c.display_name)}</h2>${hidden('csrf', csrf)}${hidden('creator_id', id)}${pagePick(d.pages, d.page.id)}<div class="v-acts"><button class="kb kb-p" type="submit">Save</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>`;
  const confirm = (k, text, path, btn) => `<div class="v-conf" data-confirm="${k}" hidden><span>${text}</span><form class="inl" action="${path}" method="post">${hidden('csrf', csrf)}<button class="kb kb-p" type="submit">${btn}</button></form><button class="kb kb-g" type="button" data-conf-no>Keep as is</button></div>`;
  return `<section class="screen" id="s-creator"><div class="wrap">
<section class="v-photo" id="mHero" aria-label="${e(c.display_name)}"${st({ '--img': url(c.photo_url) || 'none' })}><span class="v-pimg"></span>
<div class="v-pc"><p class="v-k">Creator</p><h1 class="v-name">${e(c.display_name)}</h1><p class="v-stage">${e(stage)}${d.niche ? `<span> · ${e(d.niche)}</span>` : ''}</p>
<div class="v-next" id="mNext">${next}</div>${c.status === 'active' ? `<div class="v-acts">${d.kit.shared ? '' : `<a class="kb kb-g" href="/admin/creators/${id}?tab=kit">${d.kit.n ? 'Finish their kit' : 'Build their kit'}</a>`}${d.money ? `<a class="kb kb-g" href="/admin/preview?creator=${id}">Preview their app</a>` : ''}</div>` : ''}</div></section>
<div class="v-journey"><div class="prog" aria-label="Stage ${at + 1} of 8, ${e(JOURNEY[Math.min(at, 7)])}">${JOURNEY.map((_, i) => `<i${i < at ? ' class="d"' : i === at ? ' class="c"' : ''}></i>`).join('')}</div><span>Stage ${at + 1} of 8</span></div>
${said(flash)}<div class="v-prof"><div><div class="tabs v-track" role="tablist">${tb('overview', 'Overview')}${tb('kit', 'Kit', d.kit.n)}${tb('plan', 'Plan', d.plan.n)}${tb('activity', 'Activity')}${tb('links', 'Links', d.report.links.length)}${d.money ? tb('payouts', 'Payouts', earn.lines.length) : ''}${tb('settings', 'Settings')}</div>
${pane('overview', overview)}${pane('kit', d.kit.html)}${pane('plan', d.plan.html)}${pane('activity', `<div class="v-list">${acts}</div>`)}${pane('links', `<div class="v-list">${linkRows || '<p class="v-more">No links yet.</p>'}</div>`)}${d.money ? pane('payouts', `<div class="v-list">${payTab}</div>`) : ''}${pane('settings', `<div class="v-list">${settings}</div>${confirm('pause', `Pause ${e(c.display_name)}? Their links stop crediting them.`, `/admin/creators/${id}/deactivate`, 'Pause')}${confirm('reissue', 'Reissue private links? The old ones stop working and they are signed out of the hub and the app.', `/admin/creators/${id}/reissue`, 'Reissue')}${confirm('reset', 'Reset their password? They sign in with an emailed link, then set a new one.', `/admin/creators/${id}/reset-password`, 'Reset')}`)}</div>
<aside class="v-facts" aria-label="Facts"><div class="v-fh"><h2>Facts</h2></div><dl class="v-dl"><div><dt>Creator code</dt><dd>${e(d.code)}</dd></div><div><dt>Their link</dt><dd>/c/${e(d.code)}${copy(link)}</dd></div>
<div><dt>Opens</dt><dd>${e(d.page.name)}${d.canLink && d.pages.length > 1 ? '<button class="v-cp" type="button" data-open="sh-page">Change</button>' : ''}</dd></div>
<div><dt>Agreement</dt><dd>${c.agreement_accepted_at ? 'Signed ' + e(day(c.agreement_accepted_at)) : 'Not signed'}</dd></div><div><dt>Password</dt><dd>${c.password_hash ? 'Set' : 'Not set'}</dd></div><div><dt>Joined</dt><dd>${e(day(c.created_at))}</dd></div></dl>${setup(d.onboarding, d.creator)}</aside></div>${sheets}${pageSheet}
</div></section>`;
}

// ---- TASKS: the inbox. Every pane is rendered; console.js moves between them.
function tasksPage(list, csrf, flash) {
  if (!list.length) return `<section class="screen" id="s-tasks"><div class="wrap"><div class="ph"><div><h1>Tasks</h1></div></div>${said(flash)}
<div class="v-zero"><h2>You're clear.</h2><p class="v-zs">Nothing is waiting on you. New tasks show here when something needs you.</p></div></div></section>`;
  const groups = ['Decide', 'Pay', 'Fix'].filter(g => list.some(t => t.group === g));
  const rows = groups.map(g => `<div class="v-gh v-gh-static">${g} <span>${list.filter(t => t.group === g).length}</span></div>` + list.filter(t => t.group === g).map(t => `<div class="v-row v-tr go" data-t="${e(t.id)}" tabindex="0"><span class="v-who">${av(t.creator, 'sm') || '<span class="v-avs sm"></span>'}<span>${e(t.title)}</span></span><span class="st">${e(t.state)}</span><span class="when">${ago(t.ts)}</span></div>`).join('')).join('');
  const panes = list.map(t => `<div class="v-tp" data-tp="${e(t.id)}" hidden aria-live="polite"><p class="v-tk">${t.group} · ${e(t.state)} · ${ago(t.ts)} ago</p><h2>${e(t.title)}</h2>
    ${t.creator || t.name ? `<div class="v-tw v-tw2">${av(t.creator, 'xxl')}<div><b>${e(t.creator?.name || t.name)}</b></div></div>` : ''}<p class="v-tb">${e(t.body)}</p>
    <div class="v-acts">${action(t.act, csrf, 'kb-p')}${action(t.alt, csrf, 'kb-g')}${t.href ? `<a class="kb kb-t" href="${e(t.href)}">Open</a>` : ''}</div></div>`).join('');
  return `<section class="screen" id="s-tasks"><div class="wrap"><div class="ph"><div><h1>Tasks</h1></div></div>${said(flash)}
<div class="v-inbox"><div class="v-tl" id="tList" aria-label="Tasks">${rows}</div><div id="tPane">${panes}</div></div>
</div></section>`;
}

module.exports = { homePage, creatorsPage, profilePage, tasksPage, mono, pts, f1, said, action, sentence, money0, newLink, pagePick };
