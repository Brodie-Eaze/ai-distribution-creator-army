// The Workflows pages: the list, the canvas for one workflow, and the two money rules.
// The list and canvas are the builder bundle (frontend/workflows) on the JSON API in workflow-builder.js.
// The money rules (commission hold and payouts) are built into the system, so they are drawn fixed, with nothing to edit or switch off.
const { first } = require('../../../backend/lib/store');
const rules = require('../../../backend/lib/rules');
const { e, day, plural } = require('./console-shell');
const { tabs } = require('./console-team');
const { ASSETS } = require('./workflow-builder');

const css = `<link rel="stylesheet" href="${ASSETS.css}">`;
const mount = (csrf, id = '') => `${css}<div id="wf-root" data-csrf="${e(csrf)}"${id ? ` data-id="${e(id)}"` : ''}></div><div class="toaster" aria-live="polite"></div><script type="module" src="${ASSETS.js}"></script>`;

// When a commission clears its hold: its own payable_at (the hold in force at the sale); rows from before versioned terms used the fixed hold.
const DUE = `COALESCE(c.payable_at, p.ts + interval '${rules.COMMISSION_HOLD_DAYS} days')`;
async function moneyRules(s) {
  const [sale, hold, t] = await Promise.all([
    first(s.pool, `SELECT count(*) FILTER (WHERE p.ts>now()-interval '30 days')::int n, max(p.ts) AS at FROM commissions c JOIN payments p ON p.id=c.payment_id`),
    first(s.pool, `SELECT count(*) FILTER (WHERE ${DUE} BETWEEN now()-interval '30 days' AND now())::int n,
      max(${DUE}) FILTER (WHERE ${DUE} <= now()) AS at FROM commissions c JOIN payments p ON p.id=c.payment_id`),
    require('../../../backend/engine/attribution/terms').at(s.pool)
  ]);
  const days = `${t.holdMs / 864e5} days`;
  return [
    { id: 'sale', name: 'Credit the creator', when: 'A sale is made through a creator link', ...sale,
      steps: [['Credit the creator', `${t.bp / 100}% of the cash collected, net of Stripe fees`], ['Hold the commission', days], ['Tell you', 'A commission is held for this creator']] },
    { id: 'hold', name: 'Release the commission', when: 'The hold ends', ...hold,
      steps: [['Mark commission payable', 'The hold has passed'], ['Tell you', 'A commission is ready to pay']] }
  ];
}

async function listPage(s, csrf) {
  const money = await moneyRules(s);
  return `<section class="screen" id="s-workflows"><div class="wrap">${tabs('workflows')}<div class="ph"><div><h1>Workflows</h1></div></div>${mount(csrf)}
<h2 class="wf-h2">Money rules</h2><div class="wf-panel"><table class="wf-table wf-money"><thead><tr><th scope="col">Name</th><th scope="col">Starts when</th><th scope="col" class="r">Last 30 days</th><th scope="col">Last run</th></tr></thead>
<tbody>${money.map(r => `<tr><td><a class="wf-name" href="/admin/workflows/rule-${r.id}"><b>${e(r.name)}</b><span>Always on, fixed</span></a></td><td>${e(r.when)}</td><td class="r num">${r.n}</td><td>${r.at ? e(day(r.at)) : 'Never'}</td></tr>`).join('')}</tbody></table></div></div></section>`;
}

const canvasPage = (w, csrf) => `<section class="screen" id="s-workflows">${mount(csrf, w.id)}</section>`;

async function rulePage(s, kind) {
  const r = (await moneyRules(s)).find(x => x.id === kind);
  return `<section class="screen" id="s-workflows">${css}<div id="wf-root"><div class="wfb"><header class="wfb-head"><a class="btn outline" href="/admin/workflows">Back</a><h1 class="wfb-name">${e(r.name)}</h1>
<span class="wf-mute small">Always on, fixed. ${plural(r.n, 'run')} in 30 days</span></header>
<div class="wfb-body"><div class="wf-canvas"><div class="wf-flow"><div class="wf-trigger"><p class="wf-trigger-head">When this happens</p><p class="wf-trigger-pick">${e(r.when)}</p></div>
${r.steps.map(([t, sub]) => `<span class="wf-v long"></span><div class="wf-node"><span class="wf-node-txt"><b>${e(t)}</b><span>${e(sub)}</span></span></div>`).join('')}</div></div></div></div></div></section>`;
}

module.exports = { listPage, canvasPage, rulePage, moneyRules };
