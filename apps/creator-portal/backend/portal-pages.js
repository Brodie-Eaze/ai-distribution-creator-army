// The creator pages: Home, Content kit (grid and one piece), Results, Training, Leaderboard and Earnings.
// Same markup and classes as the owner console (console-views.js), so type, buttons, rows and charts match it exactly.
// Every number comes from the database through server.js; nothing here is sample data.
// Creators never see a price or the commission rate. A referral is "a new partner", never a sale.
const { shell, av, day, clock, dm, plural, countdown, invite, dollars, e, hidden, st, path } = require('./portal-shell');
const { markdown, pname, LIMITS } = require('./hub-views');
const { videoEmbed } = require('../../../backend/lib/hub');
const { detailsLabel } = require('../../../backend/lib/payouts');
const { linkPath } = require('../../../backend/lib/links');
const { platforms, platformNames } = require('../../../backend/lib/portal');
const { mono, pts } = require('../../admin-portal/backend/console-views');
const send = require('./send-sheet');
const { comingUp } = require('../../admin-portal/backend/console-views-more');

const cap = s => s[0].toUpperCase() + s.slice(1);
const n0 = v => Number(v || 0).toLocaleString('en-AU');
const ph = (title, acts = '') => `<div class="ph"><div><h1>${title}</h1></div>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
const label = i => `${i.reel ? 'Reel' : cap(i.type)} · ${pname[i.platform] || i.platform}`;
const copyBtn = (text, cls, name) => `<button class="kb ${cls}" type="button" data-copy="${e(text)}">${name}</button>`;
const sheet = (id, name, inner) => `<dialog class="v-sheet" id="${id}" aria-label="${name}"><div class="v-sh"><button class="kp-x" type="button" data-close aria-label="Close">×</button>${inner}</div></dialog>`;
const screen = (id, inner) => `<section class="screen" id="${id}"><div class="wrap">${inner}</div></section>`;
const seg = (list, cur, href) => `<nav class="v-seg" aria-label="Date range">${list.map(([k, t]) => `<a class="seg${k === cur ? ' on' : ''}" href="${href}${k}"${k === cur ? ' aria-current="true"' : ''}>${t}</a>`).join('')}</nav>`;
const empty = text => `<p class="v-more">${text}</p>`;
// A creator with no photo: a neutral silhouette in the same chrome ring, never initials and never a blank gap (Strava, Higgsfield).
const SIL = '<span class="v-av v-sil" aria-hidden="true"><svg viewBox="0 0 36 36"><circle cx="18" cy="14" r="6"/><path d="M6 33c1.2-7 6-10.5 12-10.5S28.8 26 30 33z"/></svg></span>';

// Tile media: the reel itself (paused on its first frame, plays on hover) or the photo. Never an empty black card.
const media = (i, cls) => i.video ? `<video class="${cls}" src="${e(i.video)}#t=0.5"${i.art ? ` poster="${e(i.art)}"` : ''} muted loop playsinline preload="metadata" aria-hidden="true"></video>`
  : i.art ? `<img class="${cls}" src="${e(i.art)}" alt="" loading="lazy">` : '';

// ---- tiles: the owner's gallery tile, linking to the piece
function tile(i, base) {
  const href = `${base}/hub/content/${i.id}`, k = i.reel ? 'reel' : 'image', q = e(i.title.toLowerCase());
  if (i.banner) return `<div class="kt khero kban wide" data-k="${k}" data-q="${q}">${media(i, 'kt-v')}<span class="kfr" aria-hidden="true"></span><span class="kfr-tab" aria-hidden="true"><span>Featured</span></span><div class="kh-copy"><p class="kp-k">Banner · ${e(label(i))}</p><h2>${e(i.title)}</h2><p class="kh-cap">${e(i.body.slice(0, 140))}</p><div class="kp-a"><a class="kb kb-p kb-l" href="${href}">Open</a>${copyBtn(i.copy, 'kb-g kb-l', 'Copy caption')}</div></div></div>`;
  return `<a class="kt" href="${href}" data-k="${k}" data-q="${q}"><div class="kt-media${i.video || i.art ? '' : ' kt-txt'}">${media(i, 'kt-v') || `<p class="kt-q">${e((i.body || '').slice(0, 180))}</p>`}<div class="kt-top"><span class="kt-chip">${e(i.reel ? 'Reel' : cap(i.type))}</span>${i.platform !== 'any' ? `<span class="kt-chip">${e(pname[i.platform] || i.platform)}</span>` : ''}${i.posted ? '<span class="kt-chip">Posted</span>' : ''}</div>
<div class="kt-info"><p class="kt-t">${e(i.title)}</p></div><span class="kfr" aria-hidden="true"></span></div></a>`;
}

// ---- Mark as posted. A plain form so it works without script; the redirect lands on a page that shows the posted state.
function postForm(i, csrf, opts, back, done) {
  const where = i.platform === 'any' && !done ? `<select name="platform" aria-label="Where you posted it">${['instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'x'].map(p => `<option value="${p}">${e(pname[p])}</option>`).join('')}</select>` : '';
  return `<form class="pf" action="/hub/posts" method="post">${hidden('csrf', csrf)}${hidden('item', i.id)}${hidden('back', back)}${where}<button class="kb ${done ? 'done' : 'kb-g'}" type="submit"${done || opts.readonly ? ' disabled' : ''}>${done ? 'Posted today' : 'Mark as posted'}</button></form>`;
}

// ---- Celebrate: the same moment the app shows when a referral joins as a partner. portal.js shows it once per browser.
function celebrate(cel, x) {
  if (!cel) return '';
  const step = (t, d) => `<div><i></i><b>${t}</b><span>${d ? e(day(d)) : ''}</span></div>`;
  const news = `#ad Someone I sent to the free workshop just joined as a partner. The next one is free to join: ${x.link}`;
  return `<dialog class="cele" id="cele" data-id="${e(cel.id)}"><div class="glow"></div><div class="glow2"></div><div class="conf" data-conf aria-hidden="true"></div>
<div class="cc"><svg class="ck" width="48" height="48" viewBox="0 0 52 52" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="26" cy="26" r="24" transform="rotate(-90 26 26)"/><path d="M17 26.5l6 6 12-13"/></svg>
<p class="ce">You earned</p><div class="cfig" data-to="${cel.cents}">${e(dollars(cel.cents))}</div><h3>A referral joined as a partner</h3>
<div class="cjour">${step('Clicked', cel.clicked)}${step('Workshop', cel.workshop)}${step('Joined', cel.joined)}</div>
<div class="cfine"><span class="cpill">On hold until ${e(day(cel.until))}</span><p class="cnote">Through ${e(path(x.link))}<br>If it is refunded before then, it is reversed.</p></div></div>
<div class="cb"><a class="kb kb-p kb-l" href="${e(x.base)}/hub/payouts">View earnings</a><div class="crow">${copyBtn(news, 'kb-g', 'Share the news')}<button class="kb kb-t" type="button" data-close>Done</button></div></div></dialog>`;
}

// ---- The clicks chart: the owner's Links chart (area, crosshair, tooltip) with a white dot on each day someone signed up. The drawing is always H pixels high, so a dot's height is its point's.
function chart(daily) {
  const n = daily.length; if (n < 2) return '';
  const W = 1000, H = 240, v = daily.map(r => r.clicks), max = Math.max(...v, 1) * 1.6, P = pts(v, max, W, H, 10), line = mono(P);
  const lab = k => dm(daily[k].day + 'T12:00:00+10:00');
  const dots = daily.map((r, k) => r.registrations ? `<i class="v-sg"${st({ left: (P[k][0] / W * 100).toFixed(2) + '%', top: P[k][1].toFixed(1) + 'px' })}></i>` : '').join('');
  const C = v.reduce((a, b) => a + b, 0), S = daily.reduce((a, r) => a + r.registrations, 0);
  return `<div class="v-chart" id="lChart" data-series="${e(JSON.stringify({ l: daily.map((_, k) => lab(k)), v, s: daily.map(r => r.registrations) }))}"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${C} clicks and ${S} sign-ups, day by day"><defs><linearGradient id="lG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff3d77" stop-opacity=".3"/><stop offset="1" stop-color="#ff3d77" stop-opacity="0"/></linearGradient><linearGradient id="lL" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${W}" y2="0"><stop offset="0" stop-color="#ff8a3d"/><stop offset=".5" stop-color="#ff3d77"/><stop offset="1" stop-color="#a855f7"/></linearGradient></defs>
${[0.33, 0.66].map(f => `<line x1="0" x2="${W}" y1="${H * f}" y2="${H * f}" stroke="#2a2a2e" vector-effect="non-scaling-stroke"/>`).join('')}<path d="${line} L${W} ${H} L0 ${H} Z" fill="url(#lG)"/><path id="lLine" d="${line}" fill="none" stroke="url(#lL)" stroke-width="2" vector-effect="non-scaling-stroke" pathLength="1"/><line x1="0" x2="${W}" y1="${H - 0.5}" y2="${H - 0.5}" stroke="rgba(255,255,255,.16)" vector-effect="non-scaling-stroke"/></svg>
${dots}<div class="v-xh"></div><div class="v-pd"></div><div class="v-tip"></div><div class="v-axis"><span>${e(lab(0))}</span><span>${e(lab(Math.floor(n / 2)))}</span><span>${e(lab(n - 1))}</span></div></div><div class="v-lg"><span><i></i>Clicks</span><span><i class="pk"></i>Days with a workshop sign-up</span></div>`;
}

// ---- One piece, Higgsfield's detail: the media in its chrome frame on the left, the caption open on the right. No box.
// The caption already carries the link, so the address is not repeated; a count shows only when the caption is too long for the platform.
function detail(i, kind, h, art, status, buttons) {
  const lim = LIMITS[i.platform], len = i.copy.length;
  // A caption with no image or video has nothing to frame, so the caption stands alone: never an empty placeholder box.
  return `<div class="cd${i.video || i.art ? '' : ' cd-t'}">${i.video || i.art ? art(`<span class="kfr" aria-hidden="true"></span><span class="kfr-tab" aria-hidden="true"><span>${e(i.reel ? 'Reel' : cap(i.type))}</span></span>`) : ''}
<div class="cd-c"><p class="kp-k">${kind}</p><${h}>${e(i.title)}</${h}><p class="cd-cap">${e(i.body)}</p>${lim && len > lim ? `<p class="cd-n">${len.toLocaleString('en-AU')} / ${lim.toLocaleString('en-AU')}</p>` : ''}
<p class="kp-st">${e(status)}</p><div class="kp-a">${buttons}</div></div></div>`;
}

// ---- HOME
function home(c, d, x, csrf, opts) {
  const base = opts.base || '', pick = d.pick, w = d.week, ws = x.workshop, r = d.report, m = r.current, days = r.range.range;
  // Setup (agreement, rules check) is the one strip above Home from start-views.banner, so Home adds no gate of its own.
  const next = d.postedToday ? 'Posted today. Come back tomorrow for the next pick.' : d.lastPosted ? `You last posted ${day(d.lastPosted + 'T12:00:00+10:00')}.` : 'You have not posted yet.';
  const balance = `<div class="mh"><form class="balance" method="get" action="${base}/hub"><div><div class="label">Your link, last ${days} days</div><a class="figure" href="${base}/hub/results?range=${days}">${n0(m.clicks)}</a>
<div class="sub v-fun"><a href="${base}/hub/results?range=${days}">${plural(m.clicks, 'click')}</a> → <a href="${base}/hub/results?range=${days}">${plural(m.registrations, 'workshop sign-up')}</a> → <a href="${base}/hub/payouts">${plural(m.partners, 'new partner')}</a></div></div>
<div class="v-per"><nav class="range" aria-label="Period"><button type="submit" name="range" value="7"${days === '7' ? ' class="on"' : ''}>7 days</button><button type="submit" name="range" value="30"${days === '30' ? ' class="on"' : ''}>30 days</button></nav></div></form>${chart(r.daily)}</div>`;
  const week = `<p class="v-why">This week your link got ${plural(w.clicks, 'click')}, ${plural(w.signups, 'workshop sign-up')} and ${plural(w.partners, 'new partner')}. <a href="${base}/hub/results">See results</a></p>`;
  const today = pick ? `<h2 class="home-h">Today's pick <a href="${base}/hub/content">Content kit</a></h2>${detail(pick, `Today's pick · ${e(label(pick))}`, 'h2', fr => `<a class="cd-m" href="${base}/hub/content/${pick.id}" aria-label="Open ${e(pick.title)}">${media(pick, 'kp-v')}${fr}</a>`, next,
    `${copyBtn(pick.copy, 'kb-p', 'Copy caption')}${x.link ? copyBtn(x.link, 'kb-g', 'Copy my link') : ''}${postForm(pick, csrf, opts, 'home', d.postedToday)}`)}` : '';
  const banner = ws ? `<h2 class="home-h">Next workshop <a href="${base}/hub/workshops">All sessions</a></h2><a class="v-photo v-slim" href="${base}/hub/workshops" aria-label="Next workshop"${st({ '--img': 'url(/img/editorial.jpg)' })}><span class="v-pimg"></span><div class="v-pc"><div><p class="v-k">Next workshop · Free${ws.zoom ? ' live on Zoom' : ''}</p><h3 class="v-name">${e(day(ws.at))}, ${e(clock(ws.at))}</h3><p class="v-ln">Brisbane time</p></div><div class="v-cd" data-at="${e(ws.at)}" aria-label="Time until the session">${countdown(ws.at)}</div></div></a><div class="v-acts">${invite(x) ? copyBtn(invite(x), 'kb-g', 'Share the invite') : ''}</div>` : '';
  const t = x.earnings.totals, owed = t.pending + t.available, pct = v => (v / owed * 100).toFixed(3) + '%';
  const money = d.countsOnly ? '' : `<h2 class="home-h">Earnings <a href="${base}/hub/payouts">See earnings</a></h2><div class="v-money"><div class="mo-l"><p class="mo-k">Owed to you</p><p class="mo-f">${e(dollars(owed))}</p>
${owed ? `<div class="mo-bar" role="img" aria-label="${e(dollars(t.available))} ready, ${e(dollars(t.pending))} on hold">${t.available ? `<i class="mo-rd"${st({ width: pct(t.available) })}></i>` : ''}${t.pending ? `<i class="mo-oh"${st({ width: pct(t.pending) })}></i>` : ''}</div>` : ''}
<p class="mo-lg">${t.available ? `<span><i class="mo-rd"></i>${e(dollars(t.available))} ready</span>` : ''}${t.pending ? `<span><i class="mo-oh"></i>${e(dollars(t.pending))} on hold</span>` : ''}<span>${e(dollars(t.paid))} paid so far</span></p></div>
<div class="mo-r">${t.available > 0 ? `<a class="kb kb-p" href="${base}/hub/payouts">Request ${e(dollars(t.available))}</a><a class="mo-a" href="${base}/hub/payouts">See earnings</a>` : `<a class="kb kb-g" href="${base}/hub/payouts">See earnings</a><span class="mo-s">${t.next ? 'Next ready on ' + e(day(t.next)) : ''}</span>`}</div></div>`;
  const rest = d.more.length ? `<h2 class="home-h">More from the kit <a href="${base}/hub/content">See all</a></h2><div class="kgrid">${d.more.map(i => tile({ ...i, banner: false }, base)).join('')}</div>` : '';
  const body = screen('s-home', `${ph('Home')}${balance}${week}${require('./kit-pages').homeLink(x.mine, base)}${require('./plan-pages').homeStep(x.plan, base)}${today}${banner}${money}${rest}`);
  return shell({ title: 'Home', active: 'home', crumb: 'Home', body, x, opts, extra: opts.readonly ? '' : celebrate(d.celebration, { ...x, base }) });
}

// ---- CONTENT KIT
function content(c, items, q, disclosure, x, opts) {
  const base = opts.base || '', shown = items.filter(i => (!q.platform || i.platform === q.platform || i.platform === 'any') && (!q.type || i.type === q.type));
  const n = { all: shown.length, reel: shown.filter(i => i.reel).length, image: shown.filter(i => !i.reel).length };
  const rules = sheet('rules', 'Posting rules', `<p class="v-k">Before you post</p><h2>Posting rules</h2><div class="v-prose">${markdown(disclosure.replace(/^# .*\n/, ''))}</div>`);
  const body = screen('s-content', `${ph('Content kit', '<button class="kb kb-g" type="button" data-open="rules">Posting rules</button>')}
<div class="kbar"><nav class="kfil" id="kfil" aria-label="Show"><button class="on" type="button" data-k="all">All <span>${n.all}</span></button><button type="button" data-k="reel">Reels <span>${n.reel}</span></button><button type="button" data-k="image">Images <span>${n.image}</span></button></nav>
<label class="ksrch"><input id="kq" placeholder="Search content" aria-label="Search content" autocomplete="off"></label></div>
${shown.length ? `<div class="kgrid" id="kgrid">${shown.map(i => tile(i, base)).join('')}</div><p class="v-more" id="knone" hidden>Nothing matches that search.</p>` : empty('Nothing here for this filter yet.')}${rules}`);
  return shell({ title: 'Content kit', active: 'content', crumb: 'Content kit', body, x, opts });
}
// The caption, split only where the team wrote a "Label:", then the creator's link without its tracking code. Copy caption still carries the whole link.
function parts(i) {
  const all = i.body.split(/\n\s*\n/).map(t => t.trim()).filter(Boolean);
  const list = all.map(t => { const m = /^([^":.\n#]{1,36}): (?=\S)([\s\S]+)$/.exec(t); return m ? [m[1], m[2]] : ['Caption', t]; });
  const out = []; for (const [k, t] of list) if (k === 'Caption' && out.at(-1)?.[0] === 'Caption') out.at(-1)[1] += '\n\n' + t; else out.push([k, t]);
  return i.link ? [...out, ['Your link', short(i.link.split('?')[0])]] : out;
}
function item(c, i, csrf, postedToday, x, opts) {
  const base = opts.base || '', lim = LIMITS[i.platform], len = i.copy.length, note = x.mine?.pieces.find(p => p.id === String(i.id))?.note;
  const art = i.video ? `<video class="kp-v" src="${e(i.video)}"${i.art ? ` poster="${e(i.art)}"` : ''} controls playsinline preload="metadata"></video>` : media(i, 'kp-v');
  const facts = [['Format', i.reel ? 'Reel' : cap(i.type)], ['Platform', i.platform === 'any' ? 'Any' : pname[i.platform] || i.platform], ...(lim && len > lim ? [['Caption', `${(len - lim).toLocaleString('en-AU')} characters too long`]] : []), ['Posted', i.posted ? plural(i.posted, 'time') : 'Not yet']];
  const body = screen('s-item', `<div class="cd cd-b${i.video || i.art ? '' : ' cd-t'}">${i.video || i.art ? `<div class="cd-m">${art}<span class="kfr" aria-hidden="true"></span></div>` : ''}<div class="cd-c"><h1>${e(i.title)}</h1><dl class="cd-f">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${e(v)}</dd></div>`).join('')}</dl>
${note ? `<section class="cd-note"><h2>Note from your team</h2><p>${e(note)}</p></section>` : ''}<div class="cd-ps">${parts(i).map(([k, t]) => `<section><h2>${e(k)}</h2><p>${e(t)}</p></section>`).join('')}</div>
<div class="kp-a">${send.button(x, opts, 'Upload your version', 'kb-p', '', i.platform === 'any' ? '' : i.platform)}${copyBtn(i.copy, 'kb-g', 'Copy caption')}${i.download ? `<a class="kb kb-g" href="${e(i.download)}" download>Download ${i.video ? 'video' : 'image'}</a>` : ''}${postForm(i, csrf, opts, base + '/hub/content/' + i.id, postedToday)}</div></div></div>`);
  return shell({ title: i.title, active: 'content', crumb: i.title, parent: ['Content kit', '/hub/content'], body, x, opts, extra: '' });
}

// ---- RESULTS: the owner's Links page for one creator. Range, big figure, chart, a row per tracking link, then activity.
const EVENT = { click: () => 'A click on your link', registration: () => 'A workshop sign-up through your link', attended: () => 'A referral attended the workshop', partner: () => 'A referral joined as a partner',
  commission: ev => `Commission earned ${dollars(ev.amount)}`, reversal: () => 'A refund reversed a commission', paid: ev => `Payout marked as paid ${dollars(ev.amount)}` };
// A link's address, the same on Results and Tracking links (links.linkPath): /c/<slug>/<campaign>, on the main link's host.
const urlOf = (r, x, l) => l.campaign ? new URL(linkPath(r.share.slug, l) + (l.sub_id ? '?sub=' + encodeURIComponent(l.sub_id) : ''), x.link).href : x.link;
const short = url => url.replace(/^https?:\/\//, '');
const qrOf = url => { const u = new URL(url); u.pathname += '/qr.svg'; return u.href; };

// ---- TRACKING LINKS: one row per link (name, short address, clicks, sign-ups, Copy; QR and Archive quiet), a one-line form to make one.
// Numbers are portal.report's, the same split Results uses. Laid out like Dub's links list.
function links(c, r, x, csrf, opts) {
  const base = opts.base || '', range = r.range.range, keep = hidden('csrf', csrf) + hidden('range', range);
  if (!c.quiz_passed_at || !x.link) return shell({ title: 'Tracking links', active: 'results', crumb: 'Tracking links', parent: ['Results', '/hub/results'], x, opts,
    body: screen('s-links', `${ph('Tracking links')}<div class="v-setup">${c.quiz_passed_at ? `<p>Accept the creator agreement to unlock your links.</p><a class="kb kb-p" href="${base}/hub/start">Open the agreement</a>` : `<p>Pass the rules check to unlock your links.</p><a class="kb kb-p" href="${base}/hub/rules">Take the rules check</a>`}</div>`) });
  const act = (l, to, name) => `<form method="post" action="/me/links/${l.id}/${to}">${keep}<button class="kb kb-t kb-s" type="submit">${name}</button></form>`;
  const row = l => { const url = urlOf(r, x, l), paused = l.status === 'paused' ? `Paused by the team${l.status_reason ? ': ' + l.status_reason : ''}` : '';
    return `<div class="v-row v-lnk"><span><b class="fw5">${e(l.label)}</b><small>${e(paused || short(url))}</small></span><span class="r">${n0(l.clicks)}</span><span class="r">${n0(l.registrations)}</span>
<span class="v-lact">${l.archived_at ? '<i></i>' : copyBtn(url, 'kb-g kb-s', 'Copy')}<a class="kb kb-t kb-s" href="${e(qrOf(url))}" target="_blank" rel="noopener">QR</a>${l.campaign ? act(l, l.archived_at ? 'restore' : 'archive', l.archived_at ? 'Restore' : 'Archive') : '<i></i>'}</span></div>`; };
  const live = r.links.filter(l => !l.archived_at), gone = r.links.filter(l => l.archived_at);
  const make = `<form class="v-lnew" action="/me/links" method="post">${keep}<label class="sr" for="link-label">New link name</label><input id="link-label" name="label" maxlength="60" placeholder="Name a new link" required>
<label class="sr" for="link-source">Platform</label><select id="link-source" name="source">${platforms.map(k => `<option value="${k}">${e(platformNames[k])}</option>`).join('')}</select>
<label class="sr" for="link-sub">Sub-ID</label><input id="link-sub" name="sub_id" maxlength="64" pattern="[A-Za-z0-9_\\-]*" placeholder="Sub-ID"><button class="kb kb-p" type="submit">Create link</button></form>`;
  const name = r.share.canChangeSlug ? `<form class="v-lnew v-lslug" action="/me/slug" method="post">${keep}<label for="slug">Your link name</label><span class="v-lpre">${e(short(new URL('/c/', x.link).href))}</span><input id="slug" name="slug" value="${e(r.share.slug)}" minlength="3" maxlength="30" pattern="[a-z0-9]+(-[a-z0-9]+)*" required><button class="kb kb-g" type="submit">Change</button></form>`
    : `<p class="v-lslug"><span class="v-k">Your link name</span> <b class="fw5">${e(r.share.slug)}</b></p>`;
  const head = `<div class="v-row v-lnk v-hd"><span>Link</span><span class="r">Clicks</span><span class="r">Sign-ups</span><span></span></div>`;
  const body = screen('s-links', `${ph('Tracking links', seg([['7', '7d'], ['30', '30d'], ['90', '90d'], ['all', 'All']], range, `${base}/hub/links?range=`))}${make}
<div class="v-list">${head}${live.map(row).join('')}</div>${gone.length ? `<details class="v-larch"><summary>Archived <span class="m">${gone.length}</span></summary><div class="v-list">${gone.map(row).join('')}</div></details>` : ''}${name}`);
  return shell({ title: 'Tracking links', active: 'results', crumb: 'Tracking links', parent: ['Results', '/hub/results'], body, x, opts });
}
function results(c, r, x, opts) {
  const base = opts.base || '', m = r.current, range = r.range.range, name = range === 'all' ? 'All time' : `Last ${range} days`;
  const links = r.links.filter(l => !l.archived_at).map(l => ({ ...l, url: urlOf(r, x, l) }));
  const rows = links.length ? `<div class="v-row v-lkc v-hd"><span>Link</span><span>Address</span><span class="r">Clicks</span><span class="r">Sign-ups</span><span class="r">New partners</span><span></span></div>${links.map(l => `<div class="v-row v-lkc"><span><b class="fw5">${e(l.label)}</b></span><span class="m">${e(path(l.url))}</span><span class="r">${n0(l.clicks)}</span><span class="r">${n0(l.registrations)}</span><span class="r">${n0(l.partners)}</span><span class="r">${copyBtn(l.url, 'kb-g kb-s', 'Copy')}</span></div>`).join('')}` : '';
  const events = r.events.slice(0, 12).map(ev => `<div class="v-row v-evr"><span class="m">${e(day(ev.ts))}</span><span>${e(EVENT[ev.kind] ? EVENT[ev.kind](ev) : ev.kind)}</span><span class="m">${e(ev.label || (ev.platform ? pname[ev.platform] || ev.platform : ''))}</span></div>`).join('');
  const body = screen('s-results', `${ph('Results', `<a class="kb kb-g" href="${base}/hub/links">Make a tracking link</a>`)}
<div class="v-lbar"><div class="v-fl"></div><div class="v-fl v-lr">${seg([['7', '7d'], ['30', '30d'], ['90', '90d'], ['all', 'All']], range, `${base}/hub/results?range=`)}</div></div>
<div class="v-sum"><div class="v-big">${n0(m.clicks)}<small>${m.clicks === 1 ? 'click' : 'clicks'}</small></div><p>${plural(m.registrations, 'workshop sign-up')} and ${plural(m.partners, 'new partner')}. ${name}.</p></div>${chart(r.daily)}
<h2 class="v-h2"><span class="v-t">Tracking links</span></h2><div class="v-list">${rows || empty('No tracking links yet.')}</div>
<h2 class="v-h2"><span class="v-t">Activity</span><span>${name}</span></h2><div class="v-list">${events || empty('Nothing in this period.')}</div>`);
  return shell({ title: 'Results', active: 'results', crumb: 'Results', body, x, opts });
}

// ---- TRAINING: a row per lesson that opens in place.
function training(list, csrf, x, opts) {
  const total = list.length, done = list.filter(l => l.done).length, sections = [...new Set(list.map(l => l.section || 'Lessons'))];
  const lesson = l => { const embed = videoEmbed(l.video_url); return `<details class="v-ls"><summary><span>${e(l.title)}</span><span class="m">${l.done ? 'Done' : 'To do'}</span></summary><div class="v-ld">${embed ? `<div class="video"><iframe src="${e(embed)}" title="${e(l.title)}" allow="fullscreen; picture-in-picture" loading="lazy"></iframe></div>` : ''}${markdown(l.body)}
<form method="post" action="/hub/lessons/${l.id}/${l.done ? 'undo' : 'complete'}">${hidden('csrf', csrf)}<button class="kb ${l.done ? 'kb-g' : 'kb-p'}" type="submit"${opts.readonly ? ' disabled' : ''}>${l.done ? 'Mark as not done' : 'Mark as done'}</button></form></div></details>`; };
  const body = screen('s-training', `${ph('Training')}${total ? `<div class="v-sum"><div class="v-big">${done}<small>of ${total} lessons done</small></div></div>` : ''}
${sections.map(s => { const ls = list.filter(l => (l.section || 'Lessons') === s); return `<h2 class="v-h2"><span class="v-t">${e(s)}</span><span>${ls.filter(l => l.done).length} of ${ls.length}</span></h2><div class="v-list">${ls.map(lesson).join('')}</div>`; }).join('') || empty('No lessons yet.')}`);
  return shell({ title: 'Training', active: 'training', crumb: 'Training', body, x, opts });
}

// ---- LEADERBOARD: names, photos and counts only. Never another creator's email or money.
function leaderboard(list, range, x, opts) {
  const base = opts.base || '', me = list.find(r => r.me), above = me && me.rank > 1 ? list[me.rank - 2] : null;
  // Partners decide the order first. Level on partners, the board breaks the tie on things a creator cannot count from here, so say level rather than a gap.
  const pass = above ? (above.partners > me.partners ? `${plural(above.partners - me.partners, 'new partner')} more to pass ${above.name}` : `Level with ${above.name} on new partners`) : '';
  const you = me ? (me.rank === 1 ? `Number 1 of ${list.length}` : `Number ${me.rank} of ${list.length}. ${pass}`) : '';
  const sum = me ? `<div class="v-sum"><div class="v-big">#${me.rank}<small>of ${list.length} creators</small></div><p>${plural(me.partners, 'new partner')}, ${plural(me.registrations, 'sign-up')} and ${plural(me.clicks, 'click')} from your link.${above ? ` ${e(pass)}.` : ''}</p></div>` : '';
  const rows = list.map(r => `<div class="v-row v-lbr${r.me ? ' mine' : ''}"><span class="k">${r.rank}</span><span class="v-who">${av(r.photo) || SIL}<span><b class="fw5">${e(r.name)}${r.me ? `<span class="sr"> (you, ${e(you)})</span>` : ''}</b>${r.me ? '<small aria-hidden="true">You</small>' : ''}</span></span><span class="r">${n0(r.partners)}</span><span class="r">${n0(r.registrations)}</span><span class="r">${n0(r.clicks)}</span></div>`).join('');
  const body = screen('s-lb', `${ph('Leaderboard', seg([['30', '30 days'], ['all', 'All time']], range, `${base}/hub/leaderboard?range=`))}${sum}
<div class="v-list">${list.length ? `<div class="v-row v-lbr v-hd"><span>Rank</span><span>Creator</span><span class="r">New partners</span><span class="r">Sign-ups</span><span class="r">Clicks</span></div>${rows}` : empty('Nobody is on the board yet.')}</div>
<p class="v-legal">Creators disclose every paid post. No results are promised or implied.</p>`);
  return shell({ title: 'Leaderboard', active: 'leaderboard', crumb: 'Leaderboard', body, x, opts });
}

// ---- EARNINGS: the owner's Payouts layout for one creator. Amounts earned are shown; the rate never is.
function earnings(c, en, x, csrf, opts, show) {
  const base = opts.base || '', t = en.totals, aud = en.lines.filter(l => l.currency === 'aud');
  const sale = aud.filter(l => l.kind !== 'reversal'), pending = sale.filter(l => l.state === 'pending'), ready = sale.filter(l => l.state === 'available' || l.state === 'requested'), paid = sale.filter(l => l.state === 'paid');
  const reversed = aud.filter(l => l.kind === 'reversal');
  const hold = en.open ? ['Payout requested', Number(en.open.amount_cents)] : t.available > 0 ? ['Ready to request', t.available] : ['On hold', t.pending];
  const from = t.next ? day(t.next) : '';
  const why = en.open ? `You asked for ${dollars(Number(en.open.amount_cents))} on ${day(en.open.requested_at)}. It shows as paid here once the transfer is sent.`
    : !en.details ? '' : t.available > 0 ? (t.owed >= t.available ? 'What you owe back from refunds is more than what is ready.' : en.short || `To your ${detailsLabel(c).toLowerCase()}.`)
    : t.pending > 0 ? (from ? `You can request this from ${from}.` : t.review ? 'A new partner is being checked by the team. You can request it once that is done.' : 'You can request this once the payment settles.') : '';
  const can = en.canRequest && !opts.readonly;
  const part = (v, l) => v ? `<span><b>${e(dollars(v))}</b> ${l}</span>` : '';
  const fig = `<div class="v-pbig"><p class="v-k">${hold[0]}</p><span class="v-big">${e(dollars(hold[1]))}</span><p class="v-pbl">${part(t.pending, 'on hold')}${part(t.available, 'ready')}${part(t.paid, 'paid')}${part(t.owed, 'owed back')}</p>
<div class="v-acts">${can ? '<button class="kb kb-p" type="button" data-open="reqsheet">Request payout</button>' : '<button class="kb kb-p" type="button" disabled>Request payout</button>'}${why ? `<span class="v-why">${e(why)}</span>` : ''}${!en.details && !opts.readonly ? `<a class="kb kb-g" href="${base}/hub/settings#payout">Add payout details</a>` : ''}</div></div>`;
  // Coming up: today and the next 14 Brisbane days, from each commission's payable date.
  const due = pending.filter(l => !l.content && l.available_on).map(l => ({ on: l.available_on, creatorId: c.id, name: '', amount: l.amount }));
  const bris = (at, o) => new Date(at).toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane', ...o });
  const soon = `<section class="v-soon" aria-label="Coming up"><h2 class="v-h2">Coming up<span class="v-k">Next 14 days</span></h2><div class="v-tl14">${comingUp(due).map((d, k) => { const sum = d.due.reduce((a, y) => a + y.amount, 0);
    return `<div class="v-day${k ? '' : ' today'}${sum ? ' has' : ''}" title="${e(day(d.at))}">${sum ? `<div class="v-mk"><b>${e(dollars(sum))}</b><span>ready</span></div>` : ''}<i></i><span class="dn">${k ? bris(d.at, { weekday: 'short' }) : 'Today'}</span><span class="dd">${bris(d.at, { day: 'numeric' })}</span></div>`; }).join('')}</div>
${due.length ? `<p class="v-soonl">${e(dollars(due.reduce((a, y) => a + y.amount, 0)))} on hold from ${plural(due.length, 'new partner')}</p>` : ''}</section>`;
  const state = l => l.state === 'paid' ? `Paid${l.paid_at ? ' ' + day(l.paid_at) : ''}` : l.state === 'available' ? 'Ready now' : l.state === 'requested' ? 'Requested' : l.held ? (l.content ? 'On hold' : 'Being checked') : l.available_on ? `Ready ${day(l.available_on)}` : 'Waiting on the payment';
  const line = l => `<div class="v-row v-cer"><span class="m">${e(day(l.date))}</span><span>${l.content ? `<a href="${base}/hub/campaign-posts/${l.submission_id}">${e(l.campaign)}</a>` : 'New partner through your link'}</span><span class="m">${e(state(l))}</span><span class="r">${e(dollars(l.amount))}</span></div>`;
  const head = `<div class="v-row v-cer v-hd"><span>Date</span><span>What</span><span>Status</span><span class="r">Amount</span></div>`;
  const tabs = { pending, ready, paid }, current = Object.hasOwn(tabs, show) ? show : 'pending', view = tabs[current];
  const none = { pending: 'Nothing pending.', ready: 'Nothing ready.', paid: 'Nothing paid yet.' }[current];
  const tb = (k, name, n) => `<a class="tab${current === k ? ' on' : ''}" href="${base}/hub/payouts?show=${k}"${current === k ? ' aria-current="true"' : ''}>${name}<span class="n">${n}</span></a>`;
  const status = { paid: 'Paid', cancelled: 'Cancelled' };
  const sheetBody = `<p class="v-k">Request payout</p><h2>${e(dollars(t.available - t.owed))}</h2><p class="v-why">To your ${e(detailsLabel(c).toLowerCase() || 'payout details')}.</p><form action="/hub/payouts/request" method="post">${hidden('csrf', csrf)}<div class="v-acts"><button class="kb kb-p" type="submit">Request ${e(dollars(t.available - t.owed))}</button><button class="kb kb-g" type="button" data-close>Cancel</button></div></form>`;
  const csv = (paid.length || ready.length || pending.length) && !opts.readonly ? '<a class="kb kb-g" href="/me/ledger.csv">Download CSV</a>' : '';
  const body = screen('s-payouts', `${ph('Earnings', csv)}${fig}${soon}
<nav class="tabs v-track" aria-label="Show">${tb('pending', 'Pending', pending.length)}${tb('ready', 'Ready', ready.length)}${tb('paid', 'Paid', paid.length)}</nav>
<div class="v-list">${view.length ? head + view.map(line).join('') : empty(none)}</div>
${reversed.length ? `<h2 class="v-h2"><span class="v-t">Reversed by refunds</span></h2><div class="v-list">${head}${reversed.map(l => `<div class="v-row v-cer"><span class="m">${e(day(l.date))}</span><span>${l.content ? e(l.campaign) : 'A refund on a new partner'}</span><span class="m">${l.owed ? 'Owed back' : 'Reversed'}</span><span class="r">${e(dollars(l.amount))}</span></div>`).join('')}</div>` : ''}
${en.history.length ? `<h2 class="v-h2"><span class="v-t">Payout history</span></h2><div class="v-list"><div class="v-row v-phr v-hd"><span>Requested</span><span class="r">Amount</span><span>Status</span><span>Reference</span></div>${en.history.map(r => `<div class="v-row v-phr"><span class="m">${e(day(r.requested_at))}</span><span class="r">${e(dollars(Number(r.amount_cents)))}</span><span>${status[r.status] || cap(r.status)}${r.paid_at ? ' ' + e(day(r.paid_at)) : ''}</span><span class="m">${e(r.reference || r.cancel_reason || '')}</span></div>`).join('')}</div>` : ''}
<h2 class="v-h2"><span class="v-t">Payout details</span></h2><div class="v-list"><div class="v-row v-pdr"><span>Payout account</span><span class="m">${en.details ? e(detailsLabel(c)) : 'Not set'}</span><span class="r">${opts.readonly ? '' : `<a class="kb kb-g kb-s" href="${base}/hub/settings#payout">${en.details ? 'Replace' : 'Add'}</a>`}</span></div></div>
${can ? sheet('reqsheet', 'Request payout', sheetBody) : ''}`);
  return shell({ title: 'Earnings', active: 'payouts', crumb: 'Earnings', body, x, opts });
}

module.exports = { parts, home, content, item, links, results, training, leaderboard, earnings, chart, tile };
