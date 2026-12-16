// Workshops, Links, Payouts and the Content kit gallery for the redesigned console.
const { st, av, url, day, dm, clock, plural, n0, countdown, e, money, hidden, json } = require('./console-shell');
const { mono, pts, said, newLink } = require('./console-views');
const preview = require('../../creator-portal/backend/creator-preview');
const { rate } = require('../../../backend/lib/portal');

const photoOf = p => ({ photo: p?.photo_url || p?.photo || '' });
const who = (p, cls = '') => `<span class="v-who">${av(photoOf(p), cls) || '<span class="v-avs"></span>'}<span>${e(p?.display_name || p?.name || 'Direct, no creator link')}</span></span>`;

// ---- WORKSHOPS
function workshopsPage(d, csrf, env, flash, tab, q) {
  // The hero is the session picked in the strip (the next one by default, and on "All sessions").
  const S = d.pick, H = S || (d.next ? { startsAt: d.next.startsAt, next: true, count: d.nextCount ?? d.guests.length } : null);
  const img = st({ '--img': d.photo }), soon = H && +H.startsAt > Date.now(), zoomOk = H && (S?.kind === 'zoom' || (H.next && d.next?.zoom));
  const acts = H ? [H.next && soon && env.WORKSHOP_URL ? `<button class="kb kb-p" type="button" data-copy="${e(env.WORKSHOP_URL)}">Copy join link</button>` : '',
    S?.kind === 'zoom' && soon ? `<a class="kb kb-g" href="/admin/workshops/${e(S.id)}/reschedule">Move this session</a>` : '',
    S?.kind === 'zoom' ? `<a class="kb kb-g" href="/admin/workshops/${e(S.id)}/ghl-values">Values to paste into GHL</a><a class="kb kb-t" href="/admin/workshops?view=classic&amp;session=${e(S.id)}">Registrants and Zoom</a>` : ''].join('') : '';
  const cnt = H?.count ?? 0;
  const hero = H ? `<section class="v-hero v-photo" aria-label="Selected session"${img}><span class="v-pimg"></span><div class="v-pc"><p class="v-k">${H.next ? 'Next session' : soon ? 'Upcoming session' : 'Past session'} · Free live workshop on Zoom</p><h1 class="v-name">${e(day(H.startsAt))}, ${e(clock(H.startsAt))}</h1>
    <p class="v-ln v-lnp">Brisbane time${zoomOk ? '<i></i><span>Zoom ready</span>' : ''}<i></i><span><b>${n0(cnt)}</b> ${cnt === 1 ? 'sign-up' : 'sign-ups'}</span></p>
    ${soon ? `<div class="v-cd" data-at="${e(new Date(H.startsAt).toISOString())}" aria-label="Time until the session">${countdown(H.startsAt)}</div>` : ''}
    ${acts ? `<div class="v-acts">${acts}</div>` : ''}</div></section>`
    : `<section class="v-hero v-photo" aria-label="Selected session"${img}><span class="v-pimg"></span><div class="v-pc"><p class="v-k">Next session</p><h1 class="v-name">Nothing scheduled</h1><div class="v-acts"><button class="kb kb-p" type="button" data-open="wSheet">Add a date</button></div></div></section>`;
  const tabs = [['reg', 'Registered', d.guests], ['att', 'Attended', d.guests.filter(g => g.attended)], ['ns', 'No-show', d.guests.filter(g => g.noShow)], ['bought', 'New partner', d.guests.filter(g => g.joined)]].filter((t, i) => i === 0 || t[2].length);
  const cur = tabs.find(t => t[0] === tab) || tabs[0];
  const status = g => g.joined ? 'Joined as a partner' : g.attended ? 'Attended' : g.noShow ? 'No-show' : 'Registered';
  // Every guest is in the page once; the status tabs filter in place (data-g lists the tabs a guest belongs to).
  const tags = g => ['reg', g.attended && 'att', g.noShow && 'ns', g.joined && 'bought'].filter(Boolean).join(' ');
  const row = g => { const c = d.people.get(g.creatorId); return `<div class="v-row v-gu" data-g="${tags(g)}" data-q="${e((g.name + ' ' + (c?.display_name || '')).toLowerCase())}"${cur[2].includes(g) ? '' : ' hidden'}><span class="v-who"><span><b class="fw5">${e(g.name)}</b>${(g.answers || []).map(([k, v]) => `<small class="wp-ans">${e(k)} <span>${e(v)}</span></small>`).join('')}</span></span><span class="v-who">${c ? `${av(photoOf(c), 'sm')}${e(c.display_name)}` : '<span class="f">Direct</span>'}</span><span class="m">${e(day(g.at))}</span><span>${status(g)}</span></div>`; };
  const head = d.all ? 'Guests, every session' : S ? `Guests, ${e(day(S.startsAt))}` : 'Guests';
  const guests = `<div class="v-gbox" tabindex="0" aria-label="Guest list"><div class="v-row v-gu v-hd"><span>Guest</span><span>Came through</span><span>Signed up</span><span>Status</span></div>${d.guests.map(row).join('')}<p class="v-more crs-empty" id="gNone"${cur[2].length ? ' hidden' : ''}>No guests yet.</p></div>`;
  const tot = d.guests.length, rank = d.by.map(([cid, n], k) => { const c = d.people.get(cid); return `<div class="v-rk v-rk2"><span class="k">${k + 1}</span>${who(c)}<span class="v-bar"><i${st({ width: (n / tot * 100).toFixed(1) + '%' })}></i></span><span class="r">${n}</span></div>`; }).join('');
  const mx = Math.max(1, ...d.sessions.map(() => 1));
  // Sessions as hairline date rows, as Luma lists events: date, time, Next or Past, and sign-ups. The open one is marked.
  const dtile = (href, on, at, count, tag) => `<a class="v-dt${on ? ' on' : ''}" href="${href}"${on ? ' aria-current="true"' : ''}>${at ? `<span class="w">${e(day(at))}</span><span class="tm">${e(clock(at))}</span>` : `<span class="w">All sessions</span><span class="tm">${plural(d.sessions.length, 'session')}</span>`}<span class="tg">${tag || ''}</span><span class="n"><em>${n0(count)}</em> signed up</span></a>`;
  const upcoming = d.sessions.filter(x => +x.startsAt > Date.now() - 3 * 3600e3), past = d.sessions.filter(x => !upcoming.includes(x)).reverse();
  const pills = d.sessions.length ? [...upcoming, ...past].map(x => dtile(`/admin/workshops?session=${x.id}`, !d.all && S?.id === x.id, x.startsAt, x.count, x.next ? 'Next' : upcoming.includes(x) ? '' : 'Past')).join('') + dtile('/admin/workshops?session=all', d.all, null, d.total, '') : '';
  const dates = (d.dates || []).length ? `<h2 class="v-h2"><span class="v-t">Upcoming dates</span></h2><div class="v-list">${d.dates.map(x => `<div class="v-row v-kv"><span>${e(day(x.starts_at))}, ${e(clock(x.starts_at))}</span><span class="m">${e(x.title || 'Free live workshop')}</span><form class="inl" action="/admin/workshops/dates/${x.id}/delete" method="post">${hidden('csrf', csrf)}<button class="kb kb-g kb-s" type="submit">Remove</button></form></div>`).join('')}</div>` : '';
  const sheet = `<dialog id="wSheet" class="v-sheet" aria-labelledby="wShT"><form class="v-sh" method="post" action="/admin/workshops/dates"><button class="kp-x" type="button" data-close aria-label="Close">×</button><p class="v-k">Add a date</p><h2 id="wShT" class="v-sh-h">Free live workshop on Zoom</h2><p class="v-shsub">Brisbane time.</p>${hidden('csrf', csrf)}
    <label class="v-fld">Date<input type="date" name="date" min="${new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' })}" required></label><label class="v-fld">Time, Brisbane<input type="time" name="time" required></label><label class="v-fld">Title<input name="title" maxlength="120" placeholder="Free live workshop"></label>
    <div class="v-acts"><button class="kb kb-p" type="submit">Save date</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>`;
  return `<section class="screen" id="s-workshops"><div class="wrap">${require('./workshop-page-view').tabs('/admin/workshops')}<div class="ph"><div><h1>Workshops</h1></div><div class="acts"><a class="kb kb-g" href="/admin/workshops?view=classic&amp;zoom=1">Pull in from Zoom</a><button class="kb kb-g" type="button" data-open="wSheet">Add a date</button></div></div>
${said(flash)}${hero}<h2 class="v-h2" id="guests"><span class="v-t">${head}</span>${d.all || (S && !S.next) ? '<a class="v-link" href="/admin/workshops">Back to next session</a>' : ''}</h2>
${pills ? `<nav class="v-dts" aria-label="Session">${pills}</nav>` : ''}<div class="v-tools"><nav class="v-fil" aria-label="Guest status">${tabs.map(([k, l, a]) => `<a class="fil${k === cur[0] ? ' on' : ''}" data-gf="${k}" href="/admin/workshops?${d.all ? 'session=all&' : S ? 'session=' + S.id + '&' : ''}tab=${k}">${l}<span>${a.length}</span></a>`).join('')}</nav>
<div class="v-tr2"><label class="v-srch"><input id="gQ" placeholder="Search guests" aria-label="Search guests" autocomplete="off" value="${e(q || '')}"></label></div></div><div class="v-list" id="wGuests">${guests}</div>
<h2 class="v-h2"><span class="v-t">Sign-ups by creator link</span></h2><div class="v-rks">${rank || '<p class="v-more crs-empty">No sign-ups yet.</p>'}</div>
${dates}${sheet}</div></section>`;
}

// ---- LINKS
function spark(v, W = 160, H = 32) { const m = Math.max(...v, 1), P = pts(v, m * 1.15, W, H, 2); return `<svg class="v-spk" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path d="${mono(P)}" fill="none" stroke="#ededee" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>`; }
const RANGE_LABEL = { 1: 'Last 24 hours', 7: 'Last 7 days', 30: 'Last 30 days', all: 'Last 90 days' };
function linksPage(d, csrf, env, flash, filter) {
  const rows = d.links.filter(l => (!filter.cr || l.creatorId === filter.cr)), C = rows.reduce((a, x) => a + x.clicks, 0), S = rows.reduce((a, x) => a + x.signups, 0);
  const ser = d.keys.map((_, i) => rows.reduce((a, x) => a + x.series[i], 0)), n = ser.length;
  // Plotted as counted, so the hover dot sits on the line. The last point is today (or this hour) so far: its segment is dashed.
  const W = 1000, H = 240, P = pts(ser, Math.max(...ser, 1) * 1.6, W, H, 10), line = mono(P), full = mono(P.slice(0, -1)), [a1, a2] = P.slice(-2);
  const lab = k => k === n - 1 ? (d.hourly ? 'This hour so far' : 'Today so far') : d.hourly ? `${d.keys[k]}:00` : dm(d.keys[k] + 'T12:00:00+10:00');
  const chart = n > 1 ? `<div class="v-chart" id="lChart" data-series="${e(json({ l: d.keys.map((_, i) => lab(i)), v: ser }))}"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Clicks over time"><defs><linearGradient id="lG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff3d77" stop-opacity=".3"/><stop offset="1" stop-color="#ff3d77" stop-opacity="0"/></linearGradient><linearGradient id="lL" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${W}" y2="0"><stop offset="0" stop-color="#ff8a3d"/><stop offset=".5" stop-color="#ff3d77"/><stop offset="1" stop-color="#a855f7"/></linearGradient></defs>
    ${[0.33, 0.66].map(f => `<line x1="0" x2="${W}" y1="${H * f}" y2="${H * f}" stroke="#2a2a2e" vector-effect="non-scaling-stroke"/>`).join('')}<path d="${line} L${W} ${H} L0 ${H} Z" fill="url(#lG)"/><path id="lLine" d="${n > 2 ? full : line}" fill="none" stroke="url(#lL)" stroke-width="2" vector-effect="non-scaling-stroke" pathLength="1"/>${n > 2 ? `<path class="v-part" d="M${a1[0]} ${a1[1]} L${a2[0]} ${a2[1]}" fill="none" stroke="url(#lL)" stroke-opacity=".55" stroke-width="2" stroke-dasharray="4 5" vector-effect="non-scaling-stroke"/>` : ''}<line x1="0" x2="${W}" y1="${H - 0.5}" y2="${H - 0.5}" stroke="rgba(255,255,255,.16)" vector-effect="non-scaling-stroke"/></svg>
    <div class="v-xh"></div><div class="v-pd"></div><div class="v-tip"></div><div class="v-axis"><span>${e(lab(0))}</span><span>${e(lab(Math.floor(n / 2)))}</span><span>${e(lab(n - 1))}</span></div></div>` : '';
  const seg = ['1:24h', '7:7d', '30:30d', 'all:90d'].map(x => { const [k, t] = x.split(':'); return `<a class="seg${d.range === k ? ' on' : ''}" href="/admin/links?range=${k}${filter.cr ? '&creator=' + filter.cr : ''}">${t}</a>`; }).join('');
  const creators = [...new Map(d.links.map(l => [l.creatorId, d.people.get(l.creatorId)])).values()].filter(Boolean);
  const fpop = `<div class="pg-h">Creator</div>${creators.map(c => `<a class="mi${filter.cr === String(c.id) ? ' on' : ''}" href="/admin/links?range=${d.range}&amp;creator=${filter.cr === String(c.id) ? '' : c.id}">${e(c.display_name)}</a>`).join('') || '<p class="v-more">No creators with clicks.</p>'}`;
  // New link is always one press, and the button says whose it will be: the creator being looked at, else the last one a link was made
  // for, else the one with the most clicks. Everyone else is in the menu beside it, also one press each.
  const live = [...d.people.values()].filter(c => c.status === 'active' && !c.paused_at).sort((a, b) => a.display_name.localeCompare(b.display_name)), who = id => live.find(c => String(c.id) === String(id));
  const to = filter.cr ? who(filter.cr) : who(d.lastMade) || who(d.links.find(l => who(l.creatorId))?.creatorId) || live[0], rest = filter.cr ? [] : live.filter(c => c !== to);
  const make = !filter.edit || !to ? '' : newLink(csrf, to.id, 'kb-p', filter.cr ? 'New link' : `New link for ${to.display_name}`) + (rest.length ? `<details class="dd"><summary class="kb kb-g">Someone else</summary><form class="pop v-nlpop" method="post" action="/admin/links/new" data-newlink>${hidden('csrf', csrf)}<div class="pg-h">New link for</div>${rest.map(c => `<button class="mi" type="submit" name="creator_id" value="${c.id}">${e(c.display_name)}</button>`).join('')}</form></details>` : '');
  const sheets = [];
  const list = rows.map((l, i) => { const c = d.people.get(l.creatorId), full = `${env.PUBLIC_URL}${l.path}`, r = rate({ clicks: l.clicks, registrations: l.signups }), conv = r == null ? '' : Math.round(r) + '%';
    const split = (m, tot) => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="v-rk"><span>${e(k)}</span><span class="v-bar"><i${st({ width: (tot ? v / tot * 100 : 0).toFixed(1) + '%' })}></i></span><span class="r">${v}</span></div>`).join('') || '<p class="v-more">No clicks in this range.</p>';
    const sm = l.series.map((_, k) => (l.series[Math.max(0, k - 1)] + l.series[k] + l.series[Math.min(l.series.length - 1, k + 1)]) / 3), SW = 400, SH = 120, SP = pts(sm, Math.max(...sm, 1) * 1.3, SW, SH, 6), sl = mono(SP);
    sheets.push(`<dialog id="ls-${i}" class="v-sheet" aria-label="Link"><div class="v-sh"><button class="kp-x" type="button" data-close aria-label="Close">×</button><p class="v-k">Link</p><div class="v-stack v-shav">${av(photoOf(c), 'xl')}</div><h2>${e(l.title)}</h2><p class="v-shsub">${c ? e(c.display_name) : 'No creator'} · ${e(l.path)}${l.platform ? ' · ' + e(l.platform) : ''}</p>
      <p class="v-shtot">${n0(l.clicks)}<span>clicks</span></p><p class="v-shsub">${plural(l.signups, 'sign-up')}${conv ? `, ${conv} of clicks` : ''}. ${RANGE_LABEL[d.range]}.</p>
      ${l.series.length > 1 ? `<svg class="v-shc" viewBox="0 0 ${SW} ${SH}" preserveAspectRatio="none" aria-label="Clicks over time"><path d="${sl} L${SW} ${SH} L0 ${SH} Z" fill="rgba(255,255,255,.06)"/><path d="${sl}" fill="none" stroke="#ededee" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>` : ''}
      <p class="v-k v-shk">Where clicks came from</p>${split(l.sources, l.clicks)}<p class="v-k v-shk">Devices</p>${split(l.devices, l.clicks)}
      <div class="v-acts"><button class="kb kb-p" type="button" data-copy="${e(full)}">Copy link</button><button class="kb kb-g" type="button" data-toggle="qr-${i}" aria-expanded="false">QR code</button></div><div class="v-qr" id="qr-${i}" hidden>${preview.qrSvg(full)}<p>Scan to open this link.</p></div></div></dialog>`);
    return `<div class="v-row v-lk go" data-open="ls-${i}" tabindex="0"><span class="v-who">${av(photoOf(c)) || '<span class="v-avs"></span>'}<span><b class="fw5">${e(l.title)}</b><small>${c ? e(c.display_name) : 'No creator'} · ${e(l.path)}</small></span></span><span>${spark(l.series)}</span><span class="r">${n0(l.clicks)}</span><span class="r">${n0(l.signups)}</span><span class="r m">${conv}</span></div>`; }).join('');
  const rowsHtml = rows.length ? `<div class="v-row v-lk v-hd"><span>Link</span><span>Clicks over time</span><span class="r">Clicks</span><span class="r">Sign-ups</span><span class="r">Conversion</span></div>${list}<div class="v-row v-lk v-tot"><span>Total, ${plural(rows.length, 'link')}</span><span></span><span class="r">${n0(C)}</span><span class="r">${n0(S)}</span><span class="r">${rate({ clicks: C, registrations: S }) == null ? '' : Math.round(rate({ clicks: C, registrations: S })) + '%'}</span></div>` : '<p class="v-more crs-empty">No clicks in this range. Links show here as soon as someone clicks one.</p>';
  const ch = d.chain;
  const chain = !ch.found ? `<p class="v-more crs-empty">${ch.q ? `No new partner matches "${e(ch.q)}".` : 'No new partners yet.'}${ch.recent?.length ? ' Try ' + ch.recent.map(e).join(', ') + '.' : ''}</p>`
    : `<div class="v-cine"><div class="st"><div class="v-cph"><span class="lk">New sale</span></div><p class="v-k">New partner</p><b>${e(ch.buyer)}</b><span class="s">Joined ${e(day(ch.at))} · ${e(money(ch.gross, ch.currency))}</span></div>
      <div class="st"><div class="v-cph"><span class="lk">${ch.url ? e(ch.url.replace(/^https?:\/\/[^/]+/, '').slice(0, 40)) : 'No link'}</span></div><p class="v-k">Last creator link clicked</p><b>${ch.touchAt ? e(day(ch.touchAt)) : 'No click found'}</b><span class="s">${ch.days == null ? 'No link was clicked before buying' : ch.days ? plural(ch.days, 'day') + ' before buying' : 'Same day'}</span></div>
      <div class="st${ch.creator ? ' win' : ''}"><div class="v-cph">${ch.creator ? av(ch.creator, '') || `<span class="lk">${e(ch.creator.name)}</span>` : '<span class="lk">No creator</span>'}</div><p class="v-k">${ch.creator ? 'Gets the credit' : 'Nobody is credited yet'}</p><b>${ch.creator ? e(ch.creator.name) : 'Assign one in Tasks'}</b>
      ${ch.creator ? `<span class="com">${e(money(ch.commission, ch.currency))}</span><span class="s">${ch.status === 'paid' ? 'Paid' : ch.requested ? 'Requested' : 'On hold until ' + e(day(ch.available))}</span>` : '<a class="s" href="/admin/unattributed">Assign a creator</a>'}</div></div>
      <dl class="v-cdl"><div><dt>Referring creator</dt><dd>${ch.creator ? e(ch.creator.name) : 'None yet'}</dd></div><div><dt>Rule</dt><dd>Last creator link clicked within ${d.windowDays} days gets the credit${ch.days != null ? `. Clicked ${plural(ch.days, 'day')} before buying.` : '.'}</dd></div></dl>`;
  const sub = [['/admin/links', 'Links'], ['/admin/links/control', 'Control'], ['/admin/link-templates', 'Link templates'], ...(filter?.owner ? [['/admin/attribution/parity', 'Attribution parity']] : [])];
  return `<section class="screen" id="s-links"><div class="wrap"><nav class="ptabs" aria-label="Links sections">${sub.map(([h, t], i) => `<a href="${h}"${i ? '' : ' class="on" aria-current="page"'}>${t}</a>`).join('')}</nav><div class="ph"><div><h1>Links</h1></div>${make ? `<div class="acts">${make}</div>` : ''}</div>${said(flash)}
<div class="v-lbar"><div class="v-fl">${filter.cr && d.people.get(filter.cr) ? `<span class="v-chip">Creator is ${e(d.people.get(filter.cr).display_name)}<a href="/admin/links?range=${d.range}" aria-label="Remove filter">×</a></span>` : ''}</div>
<div class="v-fl v-lr"><details class="dd"><summary class="kb kb-g kb-s">Filter</summary><div class="pop v-fpop">${fpop}</div></details><nav class="v-seg" aria-label="Date range">${seg}</nav></div></div>
<div class="v-sum"><div class="v-big">${n0(C)}<small>${C === 1 ? 'click' : 'clicks'}</small></div><p>${plural(S, 'workshop sign-up')}, ${C ? Math.round(S / C * 100) : 0}% of clicks. ${RANGE_LABEL[d.range]}.</p></div>${chart}
<div class="v-list v-lrows" id="lRows">${rowsHtml}</div>
<h2 class="v-h2"><span class="v-t">Who gets credit</span><span>Last creator link clicked within ${d.windowDays} days wins</span></h2>
<form method="get" action="/admin/links"><input type="hidden" name="range" value="${e(d.range)}"><label class="v-srch v-qw"><input name="who" value="${e(ch.q || '')}" placeholder="Type a new partner's name or email" aria-label="Partner name or email" autocomplete="off"></label></form>${chain}
${sheets.join('')}</div></section>`;
}

// ---- PAYOUTS
// Coming up: today and the next 14 Brisbane days, built from each commission's payable date (the sale plus the hold).
// Brisbane has no daylight saving, so a day is always 24 hours. One entry per creator per day, their amounts added up.
const bizKey = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' });
function comingUp(hold, now = Date.now()) {
  const days = Array.from({ length: 15 }, (_, k) => ({ key: bizKey(+now + k * 864e5), at: +now + k * 864e5, due: [] })), at = new Map(days.map(x => [x.key, x]));
  for (const h of hold) {
    const day = h.on && at.get(bizKey(h.on)); if (!day) continue;
    const mine = day.due.find(x => x.creatorId === h.creatorId);
    if (mine) mine.amount += h.amount; else day.due.push({ creatorId: h.creatorId, name: h.name, amount: h.amount });
  }
  return days;
}
function payoutsPage(d, csrf, flash, tab, now = Date.now()) {
  const total = a => a.reduce((n, x) => n + x.amount, 0), cur = ['pay', 'hold', 'paid'].includes(tab) ? tab : 'pay';
  const names = a => a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
  // The figure and what it is made of: asked for, ready but not asked for, and blocked until bank details are added.
  const part = (list, label) => list.length ? `<span><b>${e(money(total(list), 'aud'))}</b> ${label}</span>` : '';
  const asked = d.pay.filter(p => p.type === 'request'), ready = d.pay.filter(p => p.type !== 'request' && p.bank), nobank = d.pay.filter(p => p.type !== 'request' && !p.bank);
  const fig = `<div class="v-pbig" id="pFig"><p class="v-k">To pay</p><span class="v-big">${e(money(total(d.pay), 'aud'))}</span>${d.pay.length ? `<p class="v-pbl">${part(asked, 'requested')}${part(ready, 'ready, not requested')}${part(nobank, 'waiting on bank details')}</p>` : ''}</div>`;
  const bris = (t, o) => new Date(t).toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane', ...o });
  const soon = `<section class="v-soon" aria-label="Coming up"><h2 class="v-h2">Coming up<span class="v-k">Next 14 days</span></h2><div class="v-tl14">${comingUp(d.hold, now).map((x, k) => { const sum = x.due.reduce((n, y) => n + y.amount, 0);
    const tip = x.due.map(y => `${y.name} ${money(y.amount, 'aud')}`).join(', ');
    const mk = x.due.length ? `<div class="v-mk" title="${e(tip)}"><span class="v-stack">${x.due.slice(0, 3).map(y => av(photoOf(d.people.get(y.creatorId)), 'sm') || '<span class="v-avs sm"></span>').join('')}</span><b>${e(money(sum, 'aud'))}</b>${x.due.length > 1 ? `<span>${x.due.length} creators</span>` : ''}<small>${e(x.due.map(y => y.name).join(', '))}</small></div>` : '';
    return `<div class="v-day${k ? '' : ' today'}${x.due.length ? ' has' : ''}" title="${e(day(x.at))}" data-day="${x.key}">${mk}<i></i><span class="dn">${k ? bris(x.at, { weekday: 'short' }) : 'Today'}</span><span class="dd">${bris(x.at, { day: 'numeric' })}</span></div>`; }).join('')}</div>
    ${d.hold.length ? `<p class="v-soonl">${e(money(total(d.hold), 'aud'))} on hold for ${e(names([...new Set(d.hold.map(h => h.name))]))}</p>` : ''}</section>`;
  const tb = (k, t, n) => `<a class="tab${cur === k ? ' on' : ''}" href="/admin/payouts?tab=${k}" role="tab" aria-selected="${cur === k}">${t}<span class="n">${n}</span></a>`;
  const post = p => p.type === 'request' ? `/admin/payouts/${p.id}/paid` : `/admin/creators/${p.creatorId}/pay`;
  // Request rows can be cancelled (markPaid refuses a request whose details or amounts changed and says to cancel it).
  const cancelSheet = p => `<dialog id="cx-${e(p.id)}" class="v-sheet" aria-labelledby="cxT-${e(p.id)}"><form class="v-sh" method="post" action="/admin/payouts/${e(p.id)}/cancel">${hidden('csrf', csrf)}<button class="kp-x" type="button" data-close aria-label="Close">×</button><p class="v-k">Cancel payout request</p><h2 id="cxT-${e(p.id)}">${e(p.name)}, ${e(money(p.amount, p.currency))}</h2>
    <p class="v-shnote">The commissions go back to ${e(p.name)}, who can request again.</p><label class="v-fld">Reason<input name="reason" maxlength="300" required autocomplete="off" placeholder="Shown to the creator"></label><div class="v-acts"><button class="kb kb-p" type="submit">Cancel request</button><button class="kb kb-t" type="button" data-close>Keep it</button></div></form></dialog>`;
  // A creator with no bank details cannot be selected: recording a payout for them is refused (payouts.payAll), so the row says why.
  const forSale = p => p.sale ? `${p.sale.buyer || 'New partner'}, ${day(p.sale.on)}${p.sale.more ? ` and ${plural(p.sale.more, 'more sale')}` : ''}` : '';
  const payRow = p => { const c = d.people.get(p.creatorId), ok = p.bank || p.type === 'request'; return `<label class="v-row v-po${ok ? ' go' : ' v-po-x'}" id="pay-${p.type}-${p.id}"><span><input type="checkbox" data-po="${p.type}-${p.id}" data-post="${post(p)}" data-amt="${p.amount}" data-cur="${e(p.currency)}" data-lines="${e(p.lines || '')}" data-name="${e(p.name)}" aria-label="Select ${e(p.name)} ${e(money(p.amount, p.currency))}"${ok ? '' : ' disabled'}></span>
    <span class="v-who">${av(photoOf(c)) || '<span class="v-avs"></span>'}<span><b class="fw5">${e(p.name)}</b><small>${ok ? 'Ready to pay' : 'Needs bank details'}</small></span></span><span class="m" data-l="For">${e(forSale(p))}</span><span class="m" data-l="Requested">${p.at ? e(day(p.at)) : 'Not requested'}${p.type === 'request' ? ` <button class="v-cp" type="button" data-open="cx-${e(p.id)}">Cancel</button>` : ''}</span><span class="m" data-l="Bank details">${p.bank ? 'On file' : 'None on file'}</span><span class="r">${e(money(p.amount, p.currency))}</span></label>`; };
  const belowRow = b => { const c = d.people.get(b.creatorId); return `<div class="v-row v-po v-po-x"><span></span><span class="v-who">${av(photoOf(c)) || '<span class="v-avs"></span>'}<span><b class="fw5">${e(b.name)}</b><small>Below the ${e(money(b.minimum, 'aud'))} minimum</small></span></span><span class="m"></span><span class="m">Not requested</span><span class="m"></span><span class="r">${e(money(b.amount, b.currency))}</span></div>`; };
  const holdRow = h => { const c = d.people.get(h.creatorId); return `<div class="v-row v-po"><span></span><span class="v-who">${av(photoOf(c)) || '<span class="v-avs"></span>'}<span><b class="fw5">${e(h.name)}</b><small>${h.why === 'review' ? 'Held for review' : 'On hold'}</small></span></span><span class="m" data-l="For">${e((h.buyer || 'New partner') + ', ' + day(h.soldAt))}</span><span class="m" data-l="Payable from">${h.on ? e(day(h.on)) : h.why === 'review' ? '<a href="/admin/commissions">After review</a>' : 'When Stripe confirms fees'}</span><span class="m">${h.why === 'review' ? 'Held for review' : h.why === 'fees' ? 'Waiting on Stripe fees' : h.on ? `Held ${Math.round((+new Date(h.on) - +new Date(h.soldAt)) / 864e5)} days` : 'On hold'}</span><span class="r">${e(money(h.amount, 'aud'))}</span></div>`; };
  const paidRow = p => { const c = d.people.get(p.creatorId); return `<div class="v-row v-po"><span></span><span class="v-who">${av(photoOf(c)) || '<span class="v-avs"></span>'}<span><b class="fw5">${e(p.name)}</b><small>Paid</small></span></span><span class="m" data-l="For">${p.sale ? e((p.sale.buyer || 'New partner') + ', ' + day(p.sale.on)) : ''}</span><span class="m" data-l="Paid on">${e(day(p.paidAt))}</span><span class="m" data-l="Reference">${e(p.reference || 'None')}</span><span class="r">${e(money(p.amount, p.currency))}</span></div>`; };
  const col = cur === 'pay' ? ['Requested', 'Bank details'] : cur === 'hold' ? ['Payable from', 'Bank details'] : ['Paid on', 'Reference'];
  const rows = cur === 'pay' ? d.pay : cur === 'hold' ? d.hold : d.paid;
  const lst = `<div class="v-row v-po v-hd"><span>${cur === 'pay' && rows.length ? '<input type="checkbox" id="pAll" aria-label="Select all">' : ''}</span><span>Creator</span><span>For sale</span><span>${col[0]}</span><span>${col[1]}</span><span class="r">Amount</span></div>`
    + (rows.map(cur === 'pay' ? payRow : cur === 'hold' ? holdRow : paidRow).join('') + (cur === 'pay' ? (d.below || []).map(belowRow).join('') : '') || `<p class="v-more crs-empty">${cur === 'paid' ? 'Nothing recorded yet. Payouts you record show here with their reference.' : cur === 'pay' ? 'Nothing to pay. New requests show here.' : 'Nothing on hold.'}</p>`)
    + (cur === 'hold' && d.owedBack.length ? `<h2 class="v-h2" id="owed">Owed back from refunds</h2>${d.owedBack.map(o => { const c = d.people.get(o.creatorId); return `<div class="v-row v-po"><span></span><span class="v-who">${av(photoOf(c)) || '<span class="v-avs"></span>'}<span><b class="fw5">${e(o.name)}</b><small>Owes back</small></span></span><span class="m">Comes off their next payout</span><span class="m"></span>
      <span class="m"><form class="inl" method="post" action="/admin/creators/${e(o.creatorId)}/clawbacks">${hidden('csrf', csrf)}<button class="v-cp" type="submit">Mark recovered</button></form></span><span class="r">${e(money(o.amount, 'aud'))}</span></div>`; }).join('')}` : '')
    + (rows.length ? `<div class="v-row v-po v-tot"><span></span><span>Total</span><span></span><span></span><span></span><span class="r">${e(money(total(rows), 'aud'))}</span></div>` : '');
  const sheet = `<dialog id="dlg" class="v-sheet" aria-labelledby="dlgT"><form class="v-sh" id="payForm" method="dialog"><button class="kp-x" type="button" data-close aria-label="Close">×</button><p class="v-k">Record as paid</p><div class="v-stack v-shav" id="dlgAv"></div><h2 id="dlgT"></h2><p class="v-shtot" id="dlgTot"></p><p class="v-shsub" id="dlgS"></p>
    <p class="v-shnote">Send the transfer from your bank first. This app never moves money. It only records what you sent.</p><label class="v-fld">Transfer reference<input id="ref" name="reference" maxlength="120" placeholder="As it appears on your bank statement" autocomplete="off" required></label>
    <label class="chkrow v-shchk"><input type="checkbox" id="sent"> <span id="dlgC"></span></label><p class="v-said" id="payErr" role="alert" hidden></p><div class="v-acts"><button class="kb kb-p" type="button" id="confirm" disabled>Record as paid</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>`;
  return `<section class="screen" id="s-payouts"><div class="wrap"><nav class="ptabs"><a href="/admin/payouts" class="on">Payouts</a><a href="/admin/sales">Sales</a></nav><div class="ph"><div><h1>Payouts</h1></div><div class="acts"><a class="kb kb-g" href="/admin/payouts.csv?tab=${cur}">Export CSV</a></div></div>
${said(flash)}${fig}${soon}<div class="tabs v-track" role="tablist">${tb('pay', 'To pay', d.pay.length)}${tb('hold', 'On hold', d.hold.length)}${tb('paid', 'Paid', d.paid.length)}</div><div class="v-list" id="pRows">${lst}</div>
<div class="v-fbar" id="pbar" role="toolbar" aria-label="Selection"><span><b id="pbarN"></b><span class="m" id="pbarT"></span></span><button class="kb kb-p" type="button" id="pbarGo" aria-controls="dlg">Record as paid</button><button class="v-fx" type="button" id="pbarX" aria-controls="pbar" aria-label="Clear selection">×</button></div>${sheet}${cur === 'pay' ? d.pay.filter(p => p.type === 'request').map(cancelSheet).join('') : ''}</div></section>`;
}

// ---- CONTENT: the malleable gallery. Items arrive as JSON in a data block; console.js draws, drags and edits them through /admin/kit/*.
const TYPE_NAMES = { reel: 'Reel', image: 'Image', story: 'Story', caption: 'Caption', hook: 'Hook' };
const PLATFORM_NAMES = { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', facebook: 'Facebook', any: 'Any' };
function contentPage(items, csrf, flash) {
  const data = { items, types: TYPE_NAMES, platforms: PLATFORM_NAMES };
  // Filter groups: reels, images (image or story) and text (caption or hook). The same rule is in console.js.
  const group = i => i.type === 'reel' ? 'reel' : ['image', 'story'].includes(i.type) ? 'image' : 'text', n = g => items.filter(i => i.visible && group(i) === g).length;
  const counts = { all: items.length, reel: n('reel'), image: n('image'), text: n('text'), hidden: items.filter(i => !i.visible).length };
  return `<section class="screen" id="s-content"><div class="wrap"><div class="ph"><div><h1>Content</h1></div><div class="acts"><details class="dd"><summary class="kb kb-g">Campaigns ▾</summary><div class="pop"><a class="mi" href="/admin/drafts">Creator drafts</a><a class="mi" href="/admin/campaigns">Paid campaigns</a><a class="mi" href="/admin/campaign-review">Review posts</a><a class="mi" href="/admin/accounts">Social accounts</a><a class="mi" href="/admin/campaign-settings">Campaign settings</a></div></details><details class="kaddm"><summary class="kb kb-p">Add content</summary><div class="kam">
<button type="button" data-add="banner"><b>Banner</b><span>A full-width piece you can place anywhere in the kit</span></button><button type="button" data-add="reel"><b>Reel or video</b><span>A tile creators download and post</span></button><button type="button" data-add="image"><b>Static image</b><span>A post or story image</span></button></div></details></div></div>
${said(flash)}<p class="said kp-said" id="ksaid" role="status" hidden></p>
<div class="kbar"><nav class="kfil" aria-label="Show"><button class="on" data-k="all">All <span>${counts.all}</span></button><button data-k="reel">Reels <span>${counts.reel}</span></button><button data-k="image">Images <span>${counts.image}</span></button><button data-k="text">Text <span>${counts.text}</span></button><button data-k="hidden">Hidden <span>${counts.hidden}</span></button></nav>
<label class="ksrch"><input id="kq" placeholder="Search content" aria-label="Search content" autocomplete="off"></label></div>
<div class="kgrid" id="kgrid"></div>
<p class="v-more crs-empty" id="kEmpty" hidden>Nothing here yet. Add a banner, a reel or an image and creators see it in their hub and app.</p>
<script type="application/json" id="cx-kit">${json(data)}</script></div></section>`;
}

// ---- SALES
function salesPage(d, flash) {
  const none = d.sales.filter(x => x.state === 'none'), review = d.sales.filter(x => x.state === 'review'), total = d.sales.reduce((n, x) => n + (x.currency === 'aud' ? x.amount : 0), 0);
  const cst = x => x.state === 'none' ? '' : x.state === 'review' ? `<a href="/admin/commissions">${e(money(x.commission, 'aud'))} held for review</a>` : x.state === 'hold' ? `${e(money(x.commission, 'aud'))} on hold until ${e(dm(x.payableOn))}`
    : x.state === 'payable' ? `${e(money(x.commission, 'aud'))} payable` : x.state === 'requested' ? `${e(money(x.commission, 'aud'))} requested`
    : x.state === 'paid' ? `${e(money(x.commission, 'aud'))} paid` : 'Reversed';
  const row = x => { const c = d.people.get(x.creatorId);
    return `<div class="v-row v-sl${x.state === 'none' ? ' v-sl0' : ''}"><span>${e(day(x.at))}</span><span class="fw5">${e(x.buyer || 'New partner')}</span><span class="m">${x.workshopAt ? e(day(x.workshopAt)) : ''}</span>
    <span>${x.creatorId ? `<a class="v-who" href="/admin/creators/${e(x.creatorId)}">${av(photoOf(c), 'sm') || '<span class="v-avs sm"></span>'}<span>${e(c?.display_name || 'Creator')}</span></a>` : '<a class="v-who" href="/admin/unattributed"><span>No creator</span></a>'}</span>
    <span class="m">${x.state === 'none' ? '<a class="kb kb-g kb-s" href="/admin/unattributed">Assign creator</a>' : cst(x)}</span><span class="r fw5">${e(money(x.amount, x.currency))}</span></div>`; };
  const lst = `<div class="v-row v-sl v-hd"><span>Date</span><span>New partner</span><span>Workshop</span><span>Creator credited</span><span>Commission</span><span class="r">Amount</span></div>`
    + (d.sales.map(row).join('') || '<p class="v-more crs-empty">No sales yet.</p>');
  return `<section class="screen" id="s-sales"><div class="wrap"><nav class="ptabs"><a href="/admin/payouts">Payouts</a><a href="/admin/sales" class="on">Sales</a></nav>
<div class="ph"><div><h1>Sales</h1></div><div class="acts"><a class="kb kb-g" href="/admin/sales.csv">Export CSV</a>${none.length ? '<a class="kb kb-p" href="/admin/unattributed">Assign creator</a>' : ''}</div></div>
${said(flash)}<p class="v-slsum"><b>${plural(d.sales.length, 'new partner')}, ${e(money(total, 'aud'))} in sales.</b>${none.length ? ` ${plural(none.length, 'sale')} with no creator.` : ''}${review.length ? ` <a href="/admin/commissions">${plural(review.length, 'sale')} held for review.</a>` : ''}</p><div class="v-list">${lst}</div></div></section>`;
}

// ---- PREVIEW: the creator app and the desktop portal as one creator sees them, read only.
function previewPage(list, selected, token, url, qr) {
  const pick = list.length ? `<form class="pv-pick" action="/admin/preview" method="get"><label class="v-fld">Creator<select name="creator">${list.map(c => `<option value="${e(c.id)}"${c.id === selected?.id ? ' selected' : ''}>${e(c.display_name)}</option>`).join('')}</select></label><button class="kb kb-p" type="submit">Preview</button></form>` : '';
  const body = selected ? `<p class="pv-k">Read only · 30 minutes</p><div class="pv-grid"><section><h2 class="v-h2">Creator app</h2><div class="pv-phone"><iframe title="Creator app preview" src="/app/?preview=${e(token)}"></iframe></div>
<div class="pv-share"><h2 class="v-h2">Open on your phone</h2>${qr}<button class="kb kb-g" type="button" data-copy="${e(url)}">Copy phone link</button></div></section>
<section><h2 class="v-h2">Desktop portal</h2><iframe class="pv-desk" title="Desktop portal preview" src="/hub/_preview?t=${e(token)}"></iframe></section></div>`
    : '<p class="v-more crs-empty">No approved creators yet.</p>';
  return `<section class="screen" id="s-preview"><div class="wrap"><div class="ph"><div><h1>Preview</h1></div></div>${pick}${body}</div></section>`;
}

module.exports = { comingUp, workshopsPage, linksPage, payoutsPage, salesPage, previewPage, contentPage, spark };
