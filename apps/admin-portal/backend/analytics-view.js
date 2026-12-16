// Analytics: every creator and every link, from click to cash. The figures and their rules are in backend/lib/analytics.js.
// A number that has no source says so in words. It never shows as 0.
const { e, av, day, dm, clock, n0, money, json } = require('./console-shell');
const { mono, pts } = require('./console-views');

const ROOT = '/admin/analytics';
const SPAN = { 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days', 365: 'Last 12 months' };
const PLATFORM = require('../../../backend/lib/portal').platformNames;
const pct = v => v == null ? '' : `${v > 0 && v < 10 ? v.toFixed(1) : Math.round(v)}%`;
const none = why => `<span class="an-no">${why}</span>`;
const cashOf = m => Object.entries(m).sort(([a], [b]) => a.localeCompare(b)).map(([c, v]) => e(money(v, c))).join('<br>') || e(money(0, 'aud'));
// The columns, in the order a person moves through them. A column with `pay` needs the Payouts permission.
const COLS = [
  ['clicks', 'Clicks', m => n0(m.clicks)], ['visitors', 'Visitors', m => m.visitors || !m.clicks ? n0(m.visitors) : ''],
  ['registrations', 'Registrations', m => n0(m.registrations)], ['people', 'People', m => n0(m.people)], ['regRate', 'Conversion', m => pct(m.regRate)],
  ['attended', 'Attended', m => m.attended == null ? none(m.why) : n0(m.attended)], ['showRate', 'Show rate', m => pct(m.showRate)],
  ['purchases', 'Purchases', m => n0(m.purchases)], ['buyers', 'New buyers', m => n0(m.buyers)],
  ['cash', 'Cash collected', m => cashOf(m.cash) + (Object.keys(m.back).length ? `<small>${cashOf(m.back)} taken back</small>` : ''), 'pay']];
const SALES = ['purchases', 'buyers', 'cash'];
const NAMES = Object.fromEntries(COLS.map(([k, t]) => [k, t]));

function page(d, { show, sort, cash, sessions: canSessions }) {
  const at = (o = {}) => { const p = { range: d.days, creator: d.creator ? d.creator.id : '', show, sort, ...o }; return `${ROOT}?${Object.entries(p).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}=${v}`).join('&amp;')}`; };
  const cols = COLS.filter(c => c[3] !== 'pay' || cash), cell = (c, m) => !d.sales && SALES.includes(c[0]) ? none('Not connected') : c[2](m);
  // Currencies are compared one at a time, in a fixed order, and never added together.
  const codes = [...new Set([d.total, ...d.creators].flatMap(x => Object.keys(x.cash)))].sort();
  const by = key => (a, b) => key === 'cash' ? codes.reduce((x, c) => x || (b.cash[c] || 0) - (a.cash[c] || 0), 0) : (b[key] ?? -1) - (a[key] ?? -1);
  const order = (list, name) => [...list].sort((a, b) => by(sort)(a, b) || by('clicks')(a, b) || name(a).localeCompare(name(b)));
  const table = (label, first, list, name, { total = d.total, sorted = true } = {}) => `<div class="an-box" tabindex="0" role="region" aria-label="${label}"><table class="an-t"><thead><tr><th scope="col">${first}</th>${cols.map(([k, t]) => `<th scope="col"${sorted && k === sort ? ' aria-sort="descending"' : ''}>${sorted ? `<a href="${at({ sort: k })}">${t}</a>` : t}</th>`).join('')}</tr></thead>
    <tbody>${list.map(m => `<tr><th scope="row">${name(m)}</th>${cols.map(c => `<td data-l="${c[1]}">${cell(c, m)}</td>`).join('')}</tr>`).join('')}</tbody>${total && list.length > 1 ? `<tfoot><tr><th scope="row">Total</th>${cols.map(c => `<td data-l="${c[1]}">${cell(c, total)}</td>`).join('')}</tr></tfoot>` : ''}</table></div>`;

  // ---- One line over time, for the figure picked
  const tabs = ['clicks', 'registrations', 'attended', 'purchases', ...(cash ? ['cash'] : [])], cur = codes[0] || 'aud';
  const gone = show === 'attended' ? d.total.attended == null && d.total.why : SALES.includes(show) && !d.sales && 'Not connected';
  const ser = d.daily.map(x => show === 'cash' ? (x.cash[cur] || 0) / 100 : x[show] || 0), n = ser.length, W = 1000, H = 220, P = pts(ser, Math.max(...ser, 1) * 1.6, W, H, 10), line = mono(P);
  const unit = { clicks: ['click', 'clicks'], registrations: ['registration', 'registrations'], attended: ['attended', 'attended'], purchases: ['purchase', 'purchases'], cash: [cur.toUpperCase(), cur.toUpperCase()] }[show];
  const lab = k => k === n - 1 ? 'Today so far' : dm(d.keys[k] + 'T12:00:00+10:00'), big = COLS.find(c => c[0] === show);
  const chart = gone ? '' : `<div class="v-chart" id="aChart" data-series="${e(json({ l: d.keys.map((_, i) => lab(i)), v: ser, u: unit }))}"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${NAMES[show]} by day"><defs><linearGradient id="aG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff3d77" stop-opacity=".28"/><stop offset="1" stop-color="#ff3d77" stop-opacity="0"/></linearGradient></defs>
    ${[0.33, 0.66].map(f => `<line x1="0" x2="${W}" y1="${H * f}" y2="${H * f}" stroke="#2a2a2e" vector-effect="non-scaling-stroke"/>`).join('')}<path d="${line} L${W} ${H} L0 ${H} Z" fill="url(#aG)"/><path d="${line}" fill="none" stroke="#ff3d77" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
    <div class="v-xh"></div><div class="v-pd"></div><div class="v-tip"></div><div class="v-axis"><span>${e(lab(0))}</span><span>${e(lab(Math.floor(n / 2)))}</span><span>${lab(n - 1)}</span></div></div>`;

  // ---- The tables
  const face = c => av({ photo: c?.photo_url || '' }) || '<span class="v-avs"></span>';
  const creators = d.creator ? '' : `<h2 class="v-h2"><span class="v-t">Creators</span></h2>${d.creators.length ? table('Creators', 'Creator', order(d.creators, x => x.creator), m => `<a class="an-w" href="${at({ creator: m.creatorId })}">${face(m.person)}<span>${e(m.creator)}</span></a>`) : '<p class="v-more crs-empty">No creators yet.</p>'}`;
  const linkName = m => { const t = `<span>${e(m.name)}<small>${d.creator ? '' : e(m.creator) + (m.path ? ' · ' : '')}${e(m.path)}</small></span>`; return m.id ?`<a class="an-w" href="/admin/links/control/${m.id}">${t}</a>` : `<span class="an-w">${t}</span>`; };
  const links = `<h2 class="v-h2"><span class="v-t">Links</span></h2>${d.links.length ? table('Links', 'Link', order(d.links, x => x.name), linkName, { total: d.creator ? d.total : null }) : '<p class="v-more crs-empty">No link activity in this range.</p>'}`;
  const sources = d.sources.length ? `<h2 class="v-h2"><span class="v-t">Where they came from</span></h2>${table('Where they came from', 'Source', order(d.sources, x => x.key), m => `<span class="an-w"><span>${m.key === 'none' ? 'No link recorded' : m.key === 'direct' ? 'Direct or copied link' : e(PLATFORM[m.key] || m.key)}</span></span>`, { total: null })}` : '';
  const sessions = d.sessions.length ? `<h2 class="v-h2"><span class="v-t">Sessions</span></h2><div class="an-box" tabindex="0" role="region" aria-label="Sessions"><table class="an-t"><thead><tr><th scope="col">Session</th><th scope="col">Registrations</th><th scope="col">Attended</th><th scope="col">No-show</th><th scope="col">Show rate</th></tr></thead><tbody>${d.sessions.map(x => {
    const v = k => x.recorded ? n0(x[k]) : none(x.held ? 'Not recorded' : 'Not held yet');
    return `<tr><th scope="row">${canSessions ? `<a class="an-w" href="/admin/workshops?session=${x.id}">` : '<span class="an-w">'}<span>${e(day(x.startsAt))}, ${e(clock(x.startsAt))}<small>${e(x.title || '')}</small></span>${canSessions ? '</a>' : '</span>'}</th><td data-l="Registrations">${n0(x.registrations)}</td><td data-l="Attended">${v('came')}</td><td data-l="No-show">${v('missed')}</td><td data-l="Show rate">${x.recorded ? pct(x.came / (x.came + x.missed) * 100) : ''}</td></tr>`; }).join('')}</tbody></table></div>` : '';
  const active = d.daily.filter(x => x.clicks || x.registrations || x.attended || x.purchases || Object.keys(x.cash).length).reverse();
  const days = d.creator && active.length ? `<details class="an-d"><summary class="v-h2"><span class="v-t">Day by day</span></summary>${table('Day by day', 'Day', active, m => e(day(m.day + 'T12:00:00+10:00')), { sorted: false })}</details>` : '';

  // ---- What could not be tied to a creator or a link, and what has no record at all
  const g = d.gaps, l = d.loose, gap = (t, v, href) => `<div class="v-row v-kv"><span>${t}</span><span class="m r">${href ? `<a href="${href}">${v}</a>` : v}</span></div>`;
  const gapRows = [
    !d.creator && l.registrations && gap('Registrations with no creator', n0(l.registrations)),
    !d.creator && l.purchases && gap('Purchases with no creator', n0(l.purchases) + (cash ? `, ${cashOf(l.cash)}` : ''), cash ? '/admin/unattributed' : ''),
    g.review && gap('Payments waiting for review', n0(g.review)),
    g.unrecorded && gap('Registrations with no attendance record', n0(g.unrecorded)), g.waiting && gap('Registrations for a session not held yet', n0(g.waiting)),
    g.byHand && gap('Purchases credited by hand, so no link', n0(g.byHand)), g.unlinked && gap('Purchases with a creator but no link', n0(g.unlinked)),
    g.filtered && gap('Clicks filtered out as bots or repeats', n0(g.filtered)), !d.sales && gap('Purchases and cash', 'Stripe is not connected')].filter(Boolean);
  const gaps = gapRows.length ? `<h2 class="v-h2"><span class="v-t">Not tied to a creator or link</span></h2><div class="v-list">${gapRows.join('')}</div>` : '';
  const seg = Object.keys(SPAN).map(k => `<a class="seg${+k === d.days ? ' on' : ''}"${+k === d.days ? ' aria-current="true"' : ''} href="${at({ range: k })}">${k === '365' ? '12m' : k + 'd'}</a>`).join('');
  return `<section class="screen" id="s-analytics"><div class="wrap"><div class="ph"><div><h1>${d.creator ? e(d.creator.display_name) : 'Analytics'}</h1></div>${d.creator ? `<div class="acts"><a class="kb kb-g" href="${at({ creator: '' })}">All creators</a></div>` : ''}</div>
<div class="v-lbar an-bar"><nav class="v-seg" aria-label="Figure">${tabs.map(k => `<a class="seg${k === show ? ' on' : ''}"${k === show ? ' aria-current="true"' : ''} href="${at({ show: k })}">${NAMES[k]}</a>`).join('')}</nav><nav class="v-seg" aria-label="Date range">${seg}</nav></div>
<div class="v-sum"><div class="v-big">${gone ? none(gone) : big[2]({ ...d.total, back: {} })}</div><p>${NAMES[show]}. ${SPAN[d.days]}.</p></div>${chart}
${creators}${links}${sources}${sessions}${days}${gaps}</div></section>`;
}
module.exports = { page, COLS };
