// Console page "Attribution parity" (docs/attribution/DESIGN.md section 21): how the shadow engine compares with today's credit,
// and the phase E screens, each with today's numbers beside the read API's and the owner's switch. Counts and ids only, except the
// Sales screen's commission total, which is admin money. Server-rendered; grids come from console.css (.v-par*).
const { e, day, clock, plural, n0, hidden } = require('./console-shell');
const PROBLEM = { 1: 'Typed code beat a real click', 2: 'GHL post trusted without a secret', 3: 'Workshop page fills in the code', 4: 'Click id in URLs, unsigned cookies',
  5: 'Screens count their own way', 6: 'Click took another sign-up\'s email', 7: 'Sale window measured from the click', 8: 'Shared IP merged two people', 9: 'Attendance on the wrong sign-up',
  10: 'One person, several sign-ups', 11: 'Sales matched by email only', 12: 'Workshop links skip click filters', 13: 'Early disputes dropped, refunds never fall',
  14: 'Window hardcoded in payments', 15: 'Hand credits and inactive creators skip holds' };
const CHECK = { 1: 'Every sale has an action or a reason', 2: 'Amounts match the refund formula', 3: 'Mirrors match legacy commissions', 4: 'Locked code and page leads were confirmed',
  5: 'One live lead per person', 6: 'Session keys point at real sessions', 7: 'Ledger checkpoints recompute', 8: 'Stripe cross-check', 9: 'No unexplained differences' };
const SCOPE = { admin: 'Console', creator: 'Creators see it', partner: 'Partner apps' };
const when = d => d ? `${day(d)} ${clock(d)}` : '';
const said = t => t ? `<p class="v-said" role="status"><span>${e(t)}</span></p>` : '';
const signed = v => v > 0 ? '+' + n0(v) : n0(v);
const fig = (v, cents) => cents ? '$' + n0(Math.round(v / 100)) : n0(v);

// One screen: name, where it shows, its switch, then each figure as Legacy, Read API, Difference.
function screenBlock(x, csrf) {
  const moved = x.rows.filter(r => r.new !== r.old).length;
  const sw = `<form class="v-par-sw" action="/admin/attribution/read-api" method="post">${hidden('csrf', csrf)}${hidden('screen', x.key)}${hidden('value', x.on ? 'off' : 'on')}
<label><span>${x.on ? 'Read API' : 'Legacy'}</span><input class="sw" type="checkbox" role="switch" data-autosubmit aria-checked="${x.on}" aria-label="Read ${e(x.label)} from the read API"${x.on ? ' checked' : ''}></label>
<noscript><button class="kb kb-g kb-s" type="submit">${x.on ? 'Back to legacy' : 'Use read API'}</button></noscript></form>`;
  const row = r => { const d = r.new - r.old;
    return `<div class="v-row v-par-f"><span>${e(r.label)}</span><span class="r m">${fig(r.old, r.cents)}</span><span class="r">${fig(r.new, r.cents)}</span><span class="r${d ? '' : ' f'}">${d ? `<span class="v-dot am"></span>${r.cents ? (d > 0 ? '+$' : '-$') + n0(Math.abs(Math.round(d / 100))) : signed(d)}` : 'Same'}</span></div>`; };
  return `<div class="v-par-s" id="read-${e(x.key)}"><div class="v-par-h"><div><b>${e(x.label)}</b><small>${e(SCOPE[x.scope])} · ${moved === 1 ? 'One figure differs' : moved ? plural(moved, 'figure') + ' differ' : 'All figures agree'} · flag read_api_${e(x.key)}</small></div>${sw}</div>
<div class="v-row v-par-f v-hd"><span>${e(x.window)}</span><span class="r">Legacy</span><span class="r">Read API</span><span class="r">Difference</span></div>${x.rows.map(row).join('')}</div>`;
}

function parityPage(d, csrf = '', flash = '') {
  const mode = { legacy: 'Legacy only. The engine is off.', shadow: 'Shadow. Legacy decides, the engine records and compares.', engine: 'Engine decides.' }[d.mode] || e(d.mode);
  const backfill = !d.t0 ? 'Backfill not started.' : d.backfillDone ? `Backfill finished ${e(when(d.backfillDone))}.` : `Backfill running from ${e(when(d.t0))}.`;
  const run = d.last ? `Last check ${e(when(d.last.started_at))}, ${plural(d.last.failures, 'check')} failed.` : 'No check has run yet.';
  const problems = d.byProblem.filter(r => r.known_problem != null);
  const unexplained = d.unexplained.reduce((n, r) => n + r.open, 0), pending = d.byProblem.reduce((n, r) => n + r.pending, 0);
  const rowP = r => `<div class="v-row v-par"><span class="m">${e(r.known_problem)}</span><span>${e(PROBLEM[r.known_problem] || '')}</span><span class="r">${e(r.open)}</span><span class="r m">${e(r.resolved)}</span></div>`;
  const rowU = r => `<div class="v-row v-par"><span class="m">${e(r.entity)}</span><span>${e(r.diff_kind)}</span><span class="r">${e(r.open)}</span><span class="r m">${e((r.refs || []).join(' '))}</span></div>`;
  const checks = d.last ? Object.entries(d.last.checks || {}) : [];
  const rowC = ([n, c]) => `<div class="v-row v-par"><span class="m">${e(n)}</span><span>${e(CHECK[n] || '')}</span><span class="r">${c.skipped ? 'Skipped' : c.ok ? 'Pass' : '<span class="v-dot"></span>Fail'}</span><span class="r m">${e(c.failures || 0)}</span></div>`;
  const c = d.counts, screens = d.screens || [], live = screens.filter(x => x.on).length;
  const empty = t => `<p class="v-more crs-empty">${t}</p>`;
  return `<section class="screen" id="s-parity"><div class="wrap"><div class="ph"><div><h1>Attribution parity</h1></div></div>
${said(flash)}<p class="v-slsum"><b>${mode}</b> ${backfill} ${run}</p>
<p class="v-slsum">${plural(c.ledger, 'ledger row')}, ${plural(c.signups, 'sign-up')}, ${plural(c.live_leads, 'live lead')}, ${plural(c.actions, 'action')}, ${plural(c.unmatched, 'unplaced fact')}. ${plural(unexplained, 'unexplained difference')}, ${plural(pending, 'difference')} waiting on backfill.</p>
${screens.length ? `<h2 class="v-h2">Screens<span>${live} of ${screens.length} on the read API</span></h2><div class="v-par-list">${screens.map(x => screenBlock(x, csrf)).join('')}</div>` : ''}
<h2 class="v-h2">Differences by known problem</h2><div class="v-list"><div class="v-row v-par v-hd"><span>Problem</span><span></span><span class="r">Open</span><span class="r">Resolved</span></div>
${problems.map(rowP).join('') || empty('No differences matched a known problem.')}</div>
<h2 class="v-h2">Unexplained</h2><div class="v-list"><div class="v-row v-par v-hd"><span>Entity</span><span>Difference</span><span class="r">Open</span><span class="r">Latest refs</span></div>
${d.unexplained.map(rowU).join('') || empty('Nothing unexplained.')}</div>
<h2 class="v-h2">Checks</h2><div class="v-list"><div class="v-row v-par v-hd"><span>Check</span><span></span><span class="r">Result</span><span class="r">Failures</span></div>
${checks.map(rowC).join('') || empty('No check has run yet.')}</div></div></section>`;
}
module.exports = { parityPage, PROBLEM };
