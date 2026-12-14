// Console page "Attribution parity" (docs/attribution/DESIGN.md section 21): how the shadow engine compares with today's credit.
// Counts and ids only, no money. Server-rendered; grid columns come from console.css.
const { e, day, clock, plural } = require('./console-shell');
const PROBLEM = { 1: 'Typed code beat a real click', 2: 'GHL post trusted without a secret', 3: 'Workshop page fills in the code', 4: 'Click id in URLs, unsigned cookies',
  5: 'Screens count their own way', 6: 'Click took another sign-up\'s email', 7: 'Sale window measured from the click', 8: 'Shared IP merged two people', 9: 'Attendance on the wrong sign-up',
  10: 'One person, several sign-ups', 11: 'Sales matched by email only', 12: 'Workshop links skip click filters', 13: 'Early disputes dropped, refunds never fall',
  14: 'Window hardcoded in payments', 15: 'Hand credits and inactive creators skip holds' };
const CHECK = { 1: 'Every sale has an action or a reason', 2: 'Amounts match the refund formula', 3: 'Mirrors match legacy commissions', 4: 'Locked code and page leads were confirmed',
  5: 'One live lead per person', 6: 'Session keys point at real sessions', 7: 'Ledger checkpoints recompute', 8: 'Stripe cross-check', 9: 'No unexplained differences' };
const when = d => d ? `${day(d)} ${clock(d)}` : '';

function parityPage(d) {
  const mode = { legacy: 'Legacy only. The engine is off.', shadow: 'Shadow. Legacy decides, the engine records and compares.', engine: 'Engine decides.' }[d.mode] || e(d.mode);
  const backfill = !d.t0 ? 'Backfill not started.' : d.backfillDone ? `Backfill finished ${e(when(d.backfillDone))}.` : `Backfill running from ${e(when(d.t0))}.`;
  const run = d.last ? `Last check ${e(when(d.last.started_at))}, ${plural(d.last.failures, 'check')} failed.` : 'No check has run yet.';
  const problems = d.byProblem.filter(r => r.known_problem != null);
  const unexplained = d.unexplained.reduce((n, r) => n + r.open, 0), pending = d.byProblem.reduce((n, r) => n + r.pending, 0);
  const rowP = r => `<div class="v-row v-ap"><span>${e(r.known_problem)}</span><span>${e(PROBLEM[r.known_problem] || '')}</span><span class="r">${e(r.open)}</span><span class="r m">${e(r.resolved)}</span></div>`;
  const rowU = r => `<div class="v-row v-ap"><span>${e(r.entity)}</span><span>${e(r.diff_kind)}</span><span class="r">${e(r.open)}</span><span class="r m">${e((r.refs || []).join(' '))}</span></div>`;
  const checks = d.last ? Object.entries(d.last.checks || {}) : [];
  const rowC = ([n, c]) => `<div class="v-row v-ap"><span>${e(n)}</span><span>${e(CHECK[n] || '')}</span><span class="r">${c.skipped ? 'Skipped' : c.ok ? 'Pass' : 'Fail'}</span><span class="r m">${e(c.failures || 0)}</span></div>`;
  const c = d.counts;
  return `<section class="screen" id="s-parity"><div class="wrap"><div class="ph"><div><h1>Attribution parity</h1></div></div>
<p class="v-slsum"><b>${mode}</b> ${backfill} ${run}</p>
<p class="v-slsum">${plural(c.ledger, 'ledger row')}, ${plural(c.signups, 'sign-up')}, ${plural(c.live_leads, 'live lead')}, ${plural(c.actions, 'action')}, ${plural(c.unmatched, 'unplaced fact')}. ${plural(unexplained, 'unexplained difference')}, ${plural(pending, 'difference')} waiting on backfill.</p>
<h2 class="v-h2">Differences by known problem</h2><div class="v-list"><div class="v-row v-ap v-hd"><span>Problem</span><span></span><span class="r">Open</span><span class="r">Resolved</span></div>
${problems.map(rowP).join('') || '<p class="v-more crs-empty">No differences matched a known problem.</p>'}</div>
<h2 class="v-h2">Unexplained</h2><div class="v-list"><div class="v-row v-ap v-hd"><span>Entity</span><span>Difference</span><span class="r">Open</span><span class="r">Latest refs</span></div>
${d.unexplained.map(rowU).join('') || '<p class="v-more crs-empty">Nothing unexplained.</p>'}</div>
<h2 class="v-h2">Checks</h2><div class="v-list"><div class="v-row v-ap v-hd"><span>Check</span><span></span><span class="r">Result</span><span class="r">Failures</span></div>
${checks.map(rowC).join('') || '<p class="v-more crs-empty">No check has run yet.</p>'}</div></div></section>`;
}
module.exports = { parityPage, PROBLEM };
