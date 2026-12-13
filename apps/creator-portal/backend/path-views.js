const { page, escape, hidden, trackingLinks, performance, money, day, emptyState, ptile } = require('../../../backend/lib/portal-views');
const { markdown, meter, pname } = require('./hub-views');
const { platforms, REJECT_REASONS } = require('../../../backend/lib/hub');
const metrics = require('../../../backend/lib/metrics');

const head = (title, actions = '') => `<header class="ph"><div><h1>${title}</h1></div>${actions}</header>`;
const date = d => escape(new Date(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }));

// The path: what each creator has to do, in order. Each step ticks itself from real records.
function steps(c, s) {
  return [
    ['agreement', 'Sign the creator agreement', 'Read it and accept it once.', !!c.agreement_accepted_at, '/start/', 'Open the agreement'],
    ['rules', 'Pass the rules check', 'Ten quick scenarios. Nine right to pass. Unlocks your links.', !!c.quiz_passed_at, '/hub/rules', 'Take the rules check'],
    ['password', 'Set a password', 'Sign in with your email instead of a private link.', !!c.password_hash, '/hub/settings', 'Set a password'],
    // Links unlock with the rules check, so the step only counts once both are true.
    ['links', 'Make a link for each platform', 'One tracking link per platform shows you where people come from.', !!c.quiz_passed_at && s.campaigns > 0, '/hub/links', 'Make a link']
  ];
}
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
function rules(c, disclosure, result, csrf, quiz, nonce, opts) {
  const passed = !!c.quiz_passed_at;
  const form = `<form class="quiz" action="/hub/rules" method="post">${hidden('csrf', csrf)}${quiz.map((x, n) => `<fieldset><legend><span class="qn">${n + 1}</span>${escape(x.q)}</legend><label><input type="radio" name="q${x.i}" value="yes" required> Allowed</label><label><input type="radio" name="q${x.i}" value="no"> Not allowed</label></fieldset>`).join('')}<button class="btn primary" type="submit">Check my answers</button></form>`;
  const res = result ? `<section class="block ${result.passed ? 'pass' : 'fail'}"><h2>${result.passed ? 'Passed.' : 'Not yet.'} ${result.score} of ${result.total}</h2><p>${result.passed ? 'Your links are unlocked.' : `You need ${result.total - 1} right. Read why below and try again.`}</p><ol class="answers">${result.results.map(r => `<li class="${r.right ? 'right' : 'wrong'}"><p>${escape(r.q)}</p><p class="meta">${r.ok ? 'Allowed' : 'Not allowed'}. ${escape(r.why)}</p></li>`).join('')}</ol>${result.passed ? `<a class="btn primary" href="${opts.base || ''}/hub/links">Go to your links</a>` : ''}</section>` : '';
  return page('Rules check', `${head('Rules check')}${res}
<section class="block"><ol class="rules8">${postingRules.map(([t, why], i) => `<li><span class="num">${i + 1}</span><div><h3>${escape(t)}</h3><p>${escape(why)}</p></div></li>`).join('')}</ol></section>
<section class="block"><h2>The full disclosure rules</h2><div class="prose">${markdown(disclosure.replace(/^# .*\n/, ''))}</div></section>
<section class="block"><div class="bhead"><h2>Rules check</h2><span class="meta">${passed ? 'Passed ' + date(c.quiz_passed_at) : 'Nine of ' + quiz.length + ' to pass'}</span></div><p class="muted">Is each post allowed? ${passed ? 'You have passed. Take it again any time.' : 'Pass to unlock your links.'}</p>${form}</section>`, 'rules', nonce, opts);
}

function links(c, env, data, csrf, nonce, opts) {
  if (!c.quiz_passed_at) return page('Links', `${head('Links')}${emptyState('Pass the rules check first', 'Your links unlock as soon as you pass.', `<a class="btn primary" href="${opts.base || ''}/hub/rules">Take the rules check</a>`)}`, 'links', nonce, opts);
  return page('Links', `${head('Links')}${trackingLinks(c, env, data, csrf).replace('class="card"', 'class="block"')}${performance('How each link is doing', 'links', data.links, data, (opts.base || '') + '/hub/links').replace('class="card"', 'class="block"')}`, 'links', nonce, opts);
}

function reviewPage(c, list, csrf, nonce, opts) {
  const approved = list.filter(s => s.status === 'approved').length;
  const label = { pending: 'Waiting for review', approved: 'Approved', changes: 'Needs changes', rejected: 'Not approved' };
  return page('First three posts', `${head('First three posts')}
<section class="block"><div class="bhead"><h2>${Math.min(approved, 3)} of 3 approved</h2></div>${meter(Math.min(approved, 3) / 3)}<form class="inline-form" action="/hub/review" method="post">${hidden('csrf', csrf)}<div class="field grow"><label for="url">Link to your live post</label><input id="url" name="url" type="url" placeholder="https://" required maxlength="500"></div><div class="field"><label for="platform">Platform</label><select id="platform" name="platform">${platforms.filter(p => p !== 'any').map(p => `<option value="${p}">${escape(pname[p])}</option>`).join('')}</select></div><button class="btn primary" type="submit">Send for review</button></form><p class="hint">Once a post is live, send us the link. We check it against the rules and tell you here. Your first three need a yes. If we ask for changes, take the post down within 24 hours and fix it.</p></section>
<section class="block"><h2>Your posts</h2>${list.length ? `<ol class="subs">${list.map(s => `<li class="${s.status}"><div><a href="${escape(s.url)}" target="_blank" rel="noopener noreferrer">${escape(s.url.replace(/^https:\/\/(www\.)?/, '').slice(0, 70))}</a><p class="meta">${escape(pname[s.platform] || s.platform)} · sent ${date(s.created_at)}</p>${s.reason_code ? `<p class="reason">${escape(REJECT_REASONS[s.reason_code] || '')}</p>` : ''}${s.reason ? `<p class="reason">${escape(s.reason)}</p>` : ''}</div><span class="state">${label[s.status]}</span></li>`).join('')}</ol>` : '<p class="muted">Nothing sent yet.</p>'}</section>`, 'review', nonce, opts);
}

function dropItem(i) {
  return `<article class="post drop" id="drop-card-${i.id}"><div class="thumb" aria-hidden="true">${ptile('drop', 'ct')}</div><div class="thead">${ptile('drop')}<span class="tkind"><span>Weekly drop</span><b>${escape(i.section || 'Anyone')}</b></span><button class="btn primary small" type="button" data-copy="drop-${i.id}" data-toast="Script copied">Copy script</button></div><h3>${escape(i.title)}</h3><pre class="script" id="drop-${i.id}">${escape(i.body)}</pre><button class="tbtn" type="button" data-more="drop-${i.id}" data-label="Show script">Show script</button><p class="status" role="status"></p><div class="posted"><span class="meta">Script</span>${i.link_url ? `<a class="btn ghost push" href="${escape(i.link_url)}" target="_blank" rel="noopener noreferrer">Open the asset</a>` : ''}</div></article>`;
}
function drop(list, nonce, opts) {
  return page('Weekly drop', `${head('Content')}${list.length ? `<div class="posts">${list.map(dropItem).join('')}</div>` : emptyState('No drop this week yet', 'The next drop lands on Monday.')}`, 'drop', nonce, opts);
}
function hooks(list, nonce, opts) {
  const groups = [...new Set(list.map(h => h.section || 'Anyone'))];
  return page('Hooks', `${head('Content')}${groups.map(g => `<section class="block"><h2>${escape(g)}</h2><ol class="hooks">${list.filter(h => (h.section || 'Anyone') === g).map(h => `<li><span id="hook-${h.id}">${escape(h.title)}</span><button class="btn small" type="button" data-copy="hook-${h.id}">Copy</button><p class="status" role="status"></p></li>`).join('')}</ol></section>`).join('')}`, 'hooks', nonce, opts);
}
  const agents = [['Prospector', 'Finds the leads.'], ['IG Setter', 'Books the calls.'], ['Content Engine', 'Writes the posts.'], ['Inbox Closer', 'Follows up.'], ['Social Media Manager', ''], ['Full-Stack Media', ''], ['Executive', ''], ['Mentor', ''], ['Sales Trainer', '']];
  const faq = [['Is the workshop free?', 'Yes. It is free and live on Zoom. People get the Zoom link and a reminder by email.'], ['What does becoming a partner mean?', 'Partners resell the AI Distribution products to their own customers. The live workshop explains it in full.'], ['How much does it cost to become a partner?', 'Say the workshop covers it. Do not quote prices or figures in posts or replies.'], ['How much can I make?', 'Never answer with figures. Say the workshop explains how partners are paid, and nobody can promise results.'], ['Who is it for?', 'People curious about running a business with AI agents doing the legwork. Point them to the workshop to decide for themselves.']];
function offer(nonce, opts) {
  return page('Know the offer', `${head('Content')}
<section class="block"><h2>AI Distribution in one line</h2><p class="big">Partners resell established AI software like HighSale to US businesses, with a team of AI agents built on Grok doing the legwork.</p></section>
<section class="block"><h2>The model</h2><ol class="model"><li><b>Find.</b><p>The AI agents find leads, make content and book calls.</p></li><li><b>Close.</b><p>The partner talks to the business and makes the sale.</p></li><li><b>Deliver.</b><p>The team installs, onboards, trains and supports every customer.</p></li></ol><p class="muted">The workshop also covers how partners are paid on the software sale and on the payment processing and financing each business uses.</p></section>
<section class="block"><h2>The agents people will see</h2><ul class="agents">${agents.map(([a, d]) => `<li><span class="dot" aria-hidden="true"></span><b>${a}</b>${d ? `<span>${d}</span>` : ''}</li>`).join('')}</ul></section>
<section class="block"><h2>The workshop, start to finish</h2><ol class="model"><li><b>1</b><p>The AI agents working, live on screen.</p></li><li><b>2</b><p>The software partners resell and who buys it.</p></li><li><b>3</b><p>How partners get paid.</p></li><li><b>4</b><p>How to start, then open questions.</p></li></ol></section>
<section class="block"><h2>Replying to comments</h2><dl class="faq">${faq.map(([q, a]) => `<dt>${q}</dt><dd>${a}</dd>`).join('')}</dl></section>`, 'offer', nonce, opts);
}
module.exports = { steps, postingRules, agents, faq, earnedSeries, payoutWhy, rules, links, reviewPage, drop, hooks, offer };
