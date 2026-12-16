// R-90 (docs/attribution/DESIGN.md): read.js is the only module allowed to compute a creator or session number shown on a screen.
// No file may SELECT from counted_clicks, counted_registrations, commissions or attr_ outside the allowlist below (T-K4).
// Files still holding legacy selects are listed with how many they may hold and what retires them, so the count only goes down.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SELECT = /(FROM|JOIN)\s+(counted_clicks|credit_clicks|counted_registrations|commissions|attr_[a-z_]+)\b/g;
const ENGINE = /^backend\/engine\/attribution\//; // read.js, explain.js, reconcile.js, shadow.js and the engine's write modules
const ALLOW = {
  'backend/lib/payouts.js': [7, 'payouts move to attr_actions in phase H; the lines of a request whose records must be read before it is marked paid'],
  'backend/lib/payments.js': [12, 'legacy credit writer, retired when the engine decides (phase G); a sign-up reads the sale window of its own terms version; the sale order recheck lists and locks the rows it may hold; before money is approved or paid it locks the rows and reads whether their records were read'],
  'backend/lib/store.js': [8, 'legacy credit writer and groupedMetrics, retired in phase G; erase owed-money guard and held GHL click check (review 14 Dec), not screens'],
  'backend/lib/unattributed.js': [2, 'legacy credit queue, phase G'],
  'backend/lib/tracking.js': [1, 'legacy credit writer, phase G'],
  'backend/lib/mail.js': [1, 'commission email facts, phase H'],
  'backend/lib/push.js': [1, 'sale push, phase H'],
  'backend/lib/onboarding.js': [1, 'first sign-up step, phase G'],
  'backend/lib/funnels.js': [1, 'funnel step counts, phase G'],
  'backend/lib/link-templates.js': [1, 'template usage counts, phase G'],
  'backend/lib/views-report.js': [1, 'views report, phase G'],
  'backend/lib/workshop-dates.js': [2, 'date sign-up counts, phase G'],
  'backend/lib/console-links.js': [1, 'link table, phase G'],
  'backend/lib/console-links-routes.js': [1, 'link routes, phase G'],
  'backend/lib/ops.js': [1, 'integrity alert (a commission above its sale net), not a screen; same check as scripts/db-check.js'],
  'apps/admin-portal/backend/console-workflows.js': [4, 'workflow facts, phase G'],
  // Legacy branches behind a read_api flag. They go when the flag is on in production and the legacy branch is deleted.
  'backend/server.js': [3, 'read_api_home, read_api_creators'],
  'backend/lib/hub.js': [9, 'read_api_home, read_api_portal_leaderboard, commission celebration (phase H)'],
  'backend/lib/links.js': [5, 'read_api_mobile'],
  'backend/lib/portal.js': [12, 'read_api_portal_results, read_api_mobile, reversal lines'],
  'backend/lib/mobile-data.js': [10, 'read_api_mobile, earnings (phase H), reversal inbox'],
  'backend/lib/console-pages.js': [15, 'read_api_creators, read_api_workshops, read_api_links, read_api_sales, read_api_kit'],
  'backend/lib/console-data.js': [5, 'read_api_home, read_api_tasks; held review task and next payable date, phase H'],
  'apps/creator-portal/backend/portal-data.js': [7, 'read_api_portal_home, earnings (phase H), reversal bell'],
};

function files(dir, out = []) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) { if (!['node_modules', 'frontend', 'mobile'].includes(e.name)) files(rel, out); } else if (e.name.endsWith('.js')) out.push(rel);
  }
  return out;
}
// Returns a list of problems: a file outside the allowlist that selects from these tables, or an allowlisted file holding more than it may.
function lint(sources) {
  const bad = [];
  for (const [file, text] of Object.entries(sources)) {
    if (ENGINE.test(file)) continue;
    const n = (text.match(SELECT) || []).length;
    if (!n) continue;
    const allow = ALLOW[file];
    if (!allow) bad.push(`${file}: ${n} select(s) outside read.js`);
    else if (n > allow[0]) bad.push(`${file}: ${n} selects, allowed ${allow[0]} (${allow[1]})`);
  }
  return bad;
}

test('R-90: no screen selects from commissions or attr_ outside read.js and the allowlist', () => {
  const sources = Object.fromEntries([...files('backend'), ...files('apps')].map(f => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]));
  assert.deepEqual(lint(sources), []);
});

test('T-K4: the lint catches a new file selecting from commissions or attr_, and a ratchet breach', () => {
  assert.deepEqual(lint({ 'backend/lib/new-screen.js': 'rows(db, `SELECT count(*) FROM attr_signups`)' }), ['backend/lib/new-screen.js: 1 select(s) outside read.js']);
  assert.equal(lint({ 'apps/x.js': 'SELECT * FROM commissions c JOIN attr_actions a ON true' }).length, 1);
  assert.deepEqual(lint({ 'backend/engine/attribution/read.js': 'SELECT 1 FROM attr_leads' }), []);
  assert.equal(lint({ 'backend/lib/server-x.js': 'no selects here' }).length, 0);
  assert.match(lint({ 'backend/lib/links.js': 'FROM commissions '.repeat(6) })[0], /allowed 5/);
});
