const { page, escape, hidden, money, day } = require('../../../backend/lib/portal-views');
const { markdown } = require('./hub-views');
const { PASS_MARK, quizRule } = require('../../../backend/lib/hub');
const metrics = require('../../../backend/lib/metrics');

const date = d => escape(new Date(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }));

// Why a payout cannot be requested right now, or what is already on its way.
function payoutWhy(e, base) {
  const t = e.totals, aud = v => escape(money(v, 'aud'));
  return e.open ? `You asked for ${aud(Number(e.open.amount_cents))} on ${day(e.open.requested_at)}. It shows as paid here once the transfer is sent.`
    : !e.details ? ''
    : !t.available ? 'Nothing is available to pay out yet.'
    : t.owed >= t.available ? 'What you owe back from refunds is more than what is available.' : '';
}
// Running total of commission earned per day (UTC), from the ledger lines, over the chosen range.
// Running total per Brisbane day (backend/lib/metrics.js), the same days every other number uses.
function earnedSeries(lines, days) {
  const sorted = lines.map(r => [metrics.dayKey(r.date), Number(r.amount) || 0]).sort((a, b) => a[0] < b[0] ? -1 : 1), out = [];
  let k = 0, run = 0;
  for (const iso of metrics.dayKeys(days)) {
    while (k < sorted.length && sorted[k][0] <= iso) run += sorted[k++][1];
    out.push({ day: iso, earned: run });
  }
  return out;
}
const postingRules = [['Disclose every post', 'Put #ad or the platform\'s paid partnership label at the start of every post that points to your link. Your commission is a material connection, so people have to know.'],
    ['No income claims', 'No figures, earnings screenshots or lifestyle shots that suggest results. Becoming a partner is a business opportunity, so this is the biggest risk.'],
    ['No guarantees', 'Never say anyone will get clients, make money or that it is risk free.'],
    ['Speak as yourself', 'Talk from your own life. Never claim experience you do not have, and never say you are a partner unless you are.'],
    ['Approved lines only', 'Describe the product and the workshop only with the lines in this hub. Restyle them freely. Never change what they claim.'],
    ['No cold messaging', 'No mass DMs and no texts to anyone who did not choose to hear from you.'],
    ['No ads on our name', 'Do not run paid ads on AI Distribution\'s name.'],
    ['No made-up urgency', 'Never invent deadlines, spot counts or countdowns.']];
// Linear's plain settings rows: the result, the rules as one line each, the full rules folded, then the check. No numbered circles.
const screen = (id, inner) => `<section class="screen" id="${id}"><div class="wrap">${inner}</div></section>`;
const ph = title => `<div class="ph"><div><h1>${title}</h1></div></div>`;
const h2 = (title, side = '') => `<h2 class="v-h2"><span class="v-t">${title}</span>${side ? `<span>${side}</span>` : ''}</h2>`;
const empty = text => `<p class="v-more">${text}</p>`;
function rules(c, disclosure, result, csrf, quiz, nonce, opts) {
  const passed = !!c.quiz_passed_at, base = opts.base || '';
  const form = `<form class="v-quiz" action="/hub/rules" method="post">${hidden('csrf', csrf)}<div class="v-list">${quiz.map(x => `<fieldset class="v-row v-qr"><legend>${escape(x.q)}</legend><span class="v-qa"><label><input type="radio" name="q${x.i}" value="yes" required><span>Allowed</span></label><label><input type="radio" name="q${x.i}" value="no"><span>Not allowed</span></label></span></fieldset>`).join('')}</div><div class="v-acts"><button class="kb kb-p" type="submit">Check my answers</button></div></form>`;
  const res = result ? `<div class="v-sum"><div class="v-big">${result.score}<small>of ${result.total} right</small></div><p>${result.passed ? 'Passed. Your links are unlocked.' : `Not yet. You need ${PASS_MARK} right.`}</p></div>
<div class="v-list">${result.results.map(r => `<div class="v-row v-ar"><span><b class="fw5">${escape(r.q)}</b><small>${r.ok ? 'Allowed' : 'Not allowed'}. ${escape(r.why)}</small></span><span class="m">${r.right ? 'Right' : 'Wrong'}</span></div>`).join('')}</div>${result.passed ? `<div class="v-acts"><a class="kb kb-p" href="${base}/hub/links">Go to your links</a></div>` : ''}` : '';
  return page('Rules check', screen('s-rules', `${ph('Rules check')}${res}
${h2('Posting rules')}<div class="v-list">${postingRules.map(([t]) => `<div class="v-row"><span>${escape(t)}</span></div>`).join('')}</div>
<details class="v-ls v-full"><summary><span>The full disclosure rules</span></summary><div class="v-ld v-prose">${markdown(disclosure.replace(/^# .*\n/, ''))}</div></details>
${h2('Rules check', passed ? 'Passed ' + date(c.quiz_passed_at) : quizRule())}${form}`), 'rules', nonce, opts);
}

// Weekly drop: one row per script that opens in place, like a Training lesson, with Copy on the row. No placeholder art.
function drop(list, nonce, opts) {
  const row = i => `<details class="v-ls"><summary><span>${escape(i.title)}</span><span class="v-lr"><span class="m">${escape(i.section || 'Anyone')}</span><button class="kb kb-g kb-s" type="button" data-copy="drop-${i.id}">Copy script</button></span></summary><div class="v-ld"><pre class="v-script" id="drop-${i.id}">${escape(i.body)}</pre>${i.link_url ? `<div class="v-acts"><a class="kb kb-g" href="${escape(i.link_url)}" target="_blank" rel="noopener noreferrer">Open the asset</a></div>` : ''}</div></details>`;
  return page('Weekly drop', screen('s-drop', `${ph('Weekly drop')}${list.length ? `<div class="v-list">${list.map(row).join('')}</div>` : empty('No drop yet this week.')}`), 'drop', nonce, opts);
}
function hooks(list, nonce, opts) {
  const groups = [...new Set(list.map(h => h.section || 'Anyone'))];
  return page('Hooks', screen('s-hooks', `${ph('Hooks')}${groups.map(g => `${h2(escape(g))}<div class="v-list">${list.filter(h => (h.section || 'Anyone') === g).map(h => `<div class="v-row v-hk"><span>${escape(h.title)}</span><button class="kb kb-g kb-s" type="button" data-copy="${escape(h.title)}">Copy</button></div>`).join('')}</div>`).join('') || empty('No hooks yet.')}`), 'hooks', nonce, opts);
}
  const agents = [['Prospector', 'Finds the leads.'], ['IG Setter', 'Books the calls.'], ['Content Engine', 'Writes the posts.'], ['Inbox Closer', 'Follows up.'], ['Social Media Manager', ''], ['Full-Stack Media', ''], ['Executive', ''], ['Mentor', ''], ['Trainer', '']];
  const faq = [['Is the workshop free?', 'Yes. It is free and live on Zoom. People get the Zoom link and a reminder by email.'], ['What does becoming a partner mean?', 'Partners resell the AI Distribution products to their own customers. The live workshop explains it in full.'], ['How much does it cost to become a partner?', 'Say the workshop covers it. Do not quote prices or figures in posts or replies.'], ['How much can I make?', 'Never answer with figures. Say the workshop explains how partners are paid, and nobody can promise results.'], ['Who is it for?', 'People curious about running a business with AI agents doing the legwork. Point them to the workshop to decide for themselves.']];
function offer(nonce, opts) {
  const rows = list => `<div class="v-list">${list.map(([a, b]) => `<div class="v-row v-of"><span class="fw5">${a}</span><span class="m">${b}</span></div>`).join('')}</div>`;
  return page('Know the offer', screen('s-offer', `${ph('Know the offer')}
<p class="v-one">Partners resell established AI software like HighSale to US businesses, with a team of AI agents built on Grok doing the legwork.</p>
${h2('The model')}${rows([['Find', 'The AI agents find leads, make content and book calls.'], ['Close', 'The partner talks to the business and closes the deal.'], ['Deliver', 'The team installs, onboards, trains and supports every customer.']])}
${h2('The agents people will see')}${rows(agents)}
${h2('The workshop, start to finish')}${rows([['1', 'The AI agents working, live on screen.'], ['2', 'The software partners resell and who buys it.'], ['3', 'How partners get paid.'], ['4', 'How to start, then open questions.']])}
${h2('Replying to comments')}<div class="v-list">${faq.map(([q, a]) => `<details class="v-ls"><summary><span>${q}</span></summary><div class="v-ld"><p>${a}</p></div></details>`).join('')}</div>`), 'offer', nonce, opts);
}
module.exports = { postingRules, agents, faq, earnedSeries, payoutWhy, rules, drop, hooks, offer };
