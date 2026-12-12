const { page, escape, hidden, activity, salesTable, trackingLinks, performance, money, day, icon, areaChart, chartCard, rpills, emptyState, ptile } = require('./portal-views');
const { markdown, meter, pname } = require('./hub-views');
const { platforms, REJECT_REASONS } = require('./hub');

const { APPICON, GLOSS } = require('./appicons');
const heroIcons = '<div class="hero-icons" aria-hidden="true">' + GLOSS + ['instagram','youtube','x','linkedin','facebook'].map(k => '<span>' + APPICON[k] + '</span>').join('') + '</div>';
const head = (title, actions = '') => `<header class="ph"><div><h1>${title}</h1></div>${actions}</header>`;
const date = d => escape(new Date(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }));

// The path: what each creator has to do, in order. Each step ticks itself from real records.
function steps(c, s) {
  return [
    ['agreement', 'Sign the creator agreement', 'Read it and accept it once.', !!c.agreement_accepted_at, '/start/', 'Open the agreement'],
    ['rules', 'Pass the rules check', 'Ten quick scenarios. Nine right to pass. Unlocks your links.', !!c.quiz_passed_at, '/hub/rules', 'Take the rules check'],
    ['password', 'Set a password', 'Sign in with your email instead of a private link.', !!c.password_hash, '/hub/settings', 'Set a password'],
    // Links unlock with the rules check, so the step only counts once both are true.
    ['links', 'Make a link for each platform', 'One tracking link per platform shows you where people come from.', !!c.quiz_passed_at && s.campaigns > 0, '/hub/links', 'Make a link'],
    ['review', 'Get your first three posts approved', `${s.approved} of 3 approved. Send each post for review once it is live.`, s.approved >= 3, '/hub/review', 'Send a post for review']
  ];
}
const dollars = v => '$' + new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v / 100);
// Why a payout cannot be requested right now, or what is already on its way.
function payoutWhy(e, base) {
  const t = e.totals, aud = v => escape(money(v, 'aud'));
  return e.open ? `You asked for ${aud(Number(e.open.amount_cents))} on ${day(e.open.requested_at)}. It shows as paid here once the transfer is sent.`
    : !e.details ? 'Add your payout details in Settings to request a payout.'
    : !t.available ? 'Nothing is available to pay out yet.'
    : t.owed >= t.available ? 'What you owe back from refunds is more than what is available.' : '';
}
// Why the button is off sits in its tooltip and in screen-reader text, not as a line under the buttons.
const requestForm = (e, csrf, opts, why = '') => `<form action="/hub/payouts/request" method="post">${hidden('csrf', csrf)}<button class="btn${e.canRequest && !opts.readonly ? ' primary' : ''}" type="submit"${e.canRequest && !opts.readonly ? '' : ' disabled'}${why ? ` aria-describedby="why-pay"` : ''}>Request payout</button></form>`;
// Home hero: one figure, one sentence under it, actions in the card header. The reason a payout is blocked is visible text.
function earningsCard(e, csrf, opts, extra = {}) {
  const base = opts.base || '', t = e.totals, aud = v => escape(money(v, 'aud')), why = payoutWhy(e, base);
  return `<section class="herocard earnings">${extra.home ? heroIcons : ''}<div class="hchead"><p class="ballabel">${extra.label || 'Earnings, available to pay out'}</p><div class="hcact">${extra.cta ?? `<a class="btn outline" href="${base}/hub/payouts">Payouts</a>`}${extra.noRequest ? '' : requestForm(e, csrf, opts, why)}</div></div><p class="balance">${dollars(t.available)}<span class="cur">AUD</span></p><p class="balsub">${aud(t.pending)} pending · ${aud(t.paid)} paid${t.owed ? ` · ${aud(t.owed)} owed back` : ''}${extra.after || ''}</p>${why && !extra.noRequest ? `<p class="hint" id="why-pay">${escape(why)}</p>` : ''}${extra.chart || ''}</section>`;
}
// Running total of commission earned per day (UTC), from the ledger lines, over the chosen range.
function earnedSeries(lines, days) {
  const end = new Date(new Date().toISOString().slice(0, 10)), out = [];
  const sorted = lines.map(r => [new Date(r.date).toISOString().slice(0, 10), Number(r.amount) || 0]).sort((a, b) => a[0] < b[0] ? -1 : 1);
  let k = 0, run = 0;
  for (let d = days - 1; d >= 0; d--) {
    const iso = new Date(+end - d * 86400000).toISOString().slice(0, 10);
    while (k < sorted.length && sorted[k][0] <= iso) run += sorted[k++][1];
    out.push({ day: iso, earned: run });
  }
  return out;
}
function payouts(e, csrf, nonce, opts) {
  const status = { paid: 'Paid', cancelled: 'Cancelled' }, base = opts.base || '';
  const days = +(opts.range || 30);
  const series = earnedSeries(e.lines, days), moves = new Set(series.map(r => r.earned)).size;
  // A chart only when the line has at least three different values; a flat line says nothing.
  const graph = moves >= 3 ? chartCard('Commission earned, running total', areaChart(series, 'Commission earned, running total', [['earned', 'Commission earned']], v => money(v, 'aud')), rpills(base + '/hub/payouts', String(days), [['7', '7D'], ['30', '30D'], ['90', '90D'], ['365', '1Y']])) : '';
  const sales = e.lines.filter(l => !l.content);
  // One primary: without payout details the card offers to add them, with them it offers the request.
  const cta = !e.details && !opts.readonly ? `<a class="btn primary" href="${base}/hub/settings#payout">Add payout details</a>` : '';
  return page('Payouts', `${head('Payouts')}
${earningsCard(e, csrf, opts, { label: 'Available to pay out', cta, noRequest: !e.details, after: e.open ? ` · requested ${escape(money(Number(e.open.amount_cents), 'aud'))} on ${day(e.open.requested_at)}` : '', chart: graph })}
${campaignLines(e.lines.filter(l => l.content), base)}
<section class="sect"><div class="sh"><h2>Seat sales</h2>${sales.length && !opts.readonly ? '<a class="btn outline small push" href="/me/ledger.csv">Download CSV</a>' : ''}</div>${sales.length ? `${salesTable(sales)}<p class="hint">Buyer details are never shown.</p>` : '<p class="muted">No seat sales yet.</p>'}</section>
${e.history.length ? `<section class="sect"><h2>Payout history</h2><div class="table-wrap"><table><thead><tr><th scope="col">Requested</th><th scope="col" class="num">Amount</th><th scope="col">Status</th><th scope="col">Reference</th></tr></thead><tbody>${e.history.map(r => `<tr><td>${day(r.requested_at)}</td><td class="num">${escape(money(Number(r.amount_cents), r.currency))}</td><td><span class="pill">${status[r.status]}</span>${r.paid_at ? ' <span class="meta">' + day(r.paid_at) + '</span>' : ''}</td><td>${escape(r.reference || r.cancel_reason || '')}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`, 'payouts', nonce, opts);
}
// Campaign earnings: one line per earning, labelled with the campaign. Reversals and clawbacks are their own negative lines.
function campaignLines(list, base) {
  if (!list.length) return '';
  const state = l => l.kind === 'reversal' ? (l.owed ? 'Owed back' : 'Reversed') : l.state === 'paid' ? `Paid${l.paid_at ? ' ' + day(l.paid_at) : ''}` : l.state === 'available' ? 'Available' : l.held ? 'On hold' : `Pending until ${day(l.available_on)}`;
  return `<section class="sect"><h2>Campaign earnings</h2><div class="table-wrap"><table><thead><tr><th scope="col">Date</th><th scope="col">Campaign</th><th scope="col" class="num">Amount</th><th scope="col">Status</th></tr></thead><tbody>${list.map(l => `<tr${l.kind === 'reversal' ? ' class="reversal"' : ''}><td>${day(l.date)}</td><td><a href="${base}/hub/campaign-posts/${l.submission_id}">${escape(l.campaign)}</a></td><td class="num">${escape(money(l.amount, 'aud'))}</td><td>${state(l)}</td></tr>`).join('')}</tbody></table></div></section>`;
}
// Whop task card: kind and source, title, numbered steps with "+N more", platform footer, blue Start.
function taskCard(t) {
  return `<a class="task" href="${t.href}"><div class="thead">${ptile(t.tile)}<span class="tkind"><span>${escape(t.kind)}</span><b>${escape(t.org)}</b></span></div><h3>${escape(t.title)}</h3><div class="tfoot"><span><span class="meta">Post on</span><b>${escape(t.platform)}</b></span><span class="tright"><span class="meta">Format</span><b>${escape(t.format)}</b></span></div></a>`;
}
function start(c, env, d, csrf, nonce, opts) {
  const base = opts.base || '', list = steps(c, d), done = list.filter(x => x[3]).length, next = list.find(x => !x[3]);
  const pn = { any: 'Any platform', instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', facebook: 'Facebook', linkedin: 'LinkedIn', x: 'X' };
  const kit = (d.content || []).filter(i => i.item_type !== 'hook');
  const tasks = [...(d.drop || []).map(i => ({ href: `${base}/hub/drop#drop-${i.id}`, tile: 'drop', kind: 'Weekly drop', org: i.section || 'Anyone', title: i.title, steps: ['Copy the script', 'Say it in your own words. Keep every claim as written.', 'Post it with #ad and your tracking link'], platform: 'Any platform', format: 'Script' })),
    ...kit.map(i => ({ href: `${base}/hub/content#post-${i.id}`, tile: i.platform, kind: 'Content kit', org: pn[i.platform] || i.platform, title: i.title, steps: ['Copy the post text', 'Add your tracking link', `Post it on ${pn[i.platform] || i.platform}`, 'Mark it as posted'], platform: pn[i.platform] || i.platform, format: i.item_type[0].toUpperCase() + i.item_type.slice(1) }))];
  const after = ` · ${list.length - done} open step${list.length - done === 1 ? '' : 's'}${d.rank ? ` · ranked #${d.rank} this month` : ''}`;
  const hero = d.earnings ? earningsCard(d.earnings, csrf, opts, { after, home: true }) : `<section class="herocard"><div class="hchead"><p class="ballabel">Your path</p></div><p class="balance">${done} of ${list.length}</p><p class="balsub">${after.slice(3)}</p></section>`;
  // Each path step as a Whop task card: the step number (blue tile once done), the state, the title and its action. One pill, on the next step only.
  const stepCard = ([k, t, why, ok, href, label], i) => `<a class="task step${ok ? ' done' : ''}" href="${base}${escape(href)}"><div class="thead"><span class="sn${ok ? ' done' : ''}">${i + 1}</span><span class="tkind"><b>${ok ? 'Done' : next && next[0] === k ? 'Up next' : 'To do'}</b></span>${!ok && next && next[0] === k ? '<span class="pill live">Start</span>' : ''}</div><h3>${escape(t)}</h3><div class="tfoot"><b class="plain">${escape(label)}</b><span aria-hidden="true">→</span></div></a>`;
  return page('Home', `${head('Home')}
${hero}
<section class="sect"><div class="sh"><h2>Your path</h2><span class="count">${done} of ${list.length}</span></div><div class="tasks">${list.map(stepCard).join('')}</div></section>
<section class="sect"><div class="sh"><h2>Open tasks</h2><span class="count">${tasks.length}</span><a class="tlink" href="${base}/hub/content">See all</a></div>${tasks.length ? `<div class="tasks">${tasks.slice(0, 3).map(taskCard).join('')}</div>` : emptyState('No tasks yet', 'The next drop lands on Monday.')}</section>
<div class="two below"><section class="panel list"><div class="sh"><h2>Last 30 days</h2><a class="tlink" href="${base}/hub/results">Results</a></div><dl class="statrows"><div><dt>Clicks</dt><dd>${d.month.clicks}</dd></div><div><dt>Sign-ups</dt><dd>${d.month.registrations}</dd></div><div><dt>Attended</dt><dd>${d.month.attended}</dd></div><div><dt>Partners</dt><dd>${d.month.partners}</dd></div></dl></section>
${d.announcements.length ? `<section class="panel list"><div class="sh"><h2>From the team</h2></div>${d.announcements.slice(0, 3).map(a => `<article class="note${a.pinned ? ' pinned' : ''}"><p class="meta">${date(a.created_at)}</p><h3>${escape(a.title)}</h3>${markdown(a.body)}</article>`).join('')}</section>` : ''}</div>`, 'home', nonce, opts);
}

const postingRules = [['Disclose every post', 'Put #ad or the platform\'s paid partnership label at the start of every post that points to your link. Your commission is a material connection, so people have to know.'],
    ['No income claims', 'No figures, earnings screenshots or lifestyle shots that suggest results. The partner seat is a business opportunity, so this is the biggest risk.'],
    ['No guarantees', 'Never say anyone will get clients, make money or that it is risk free.'],
    ['Speak as yourself', 'Talk from your own life. Never claim experience you do not have, and never say you are a partner unless you are.'],
    ['Approved lines only', 'Describe the product and the workshop only with the lines in this hub. Restyle them freely. Never change what they claim.'],
    ['No cold messaging', 'No mass DMs and no texts to anyone who did not choose to hear from you.'],
    ['No ads on our name', 'Do not run paid ads on AI Distribution\'s name.'],
    ['No made-up urgency', 'Never invent deadlines, seat counts or countdowns.']];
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
  const faq = [['Is the workshop free?', 'Yes. It is free and live on Zoom. People get the Zoom link and a reminder by email.'], ['What is a partner seat?', 'It is how people become AI Distribution partners and resell the products. The live workshop explains it in full.'], ['How much does it cost to become a partner?', 'Say the workshop covers it. Do not quote prices or figures in posts or replies.'], ['How much can I make?', 'Never answer with figures. Say the workshop explains how partners are paid, and nobody can promise results.'], ['Who is it for?', 'People curious about running a business with AI agents doing the legwork. Point them to the workshop to decide for themselves.']];
function offer(nonce, opts) {
  return page('Know the offer', `${head('Content')}
<section class="block"><h2>AI Distribution in one line</h2><p class="big">Partners resell established AI software like HighSale to US businesses, with a team of AI agents built on Grok doing the legwork.</p></section>
<section class="block"><h2>The model</h2><ol class="model"><li><b>Find.</b><p>The AI agents find leads, make content and book calls.</p></li><li><b>Close.</b><p>The partner talks to the business and makes the sale.</p></li><li><b>Deliver.</b><p>The team installs, onboards, trains and supports every customer.</p></li></ol><p class="muted">The workshop also covers how partners are paid on the software sale and on the payment processing and financing each business uses.</p></section>
<section class="block"><h2>The agents people will see</h2><ul class="agents">${agents.map(([a, d]) => `<li><span class="dot" aria-hidden="true"></span><b>${a}</b>${d ? `<span>${d}</span>` : ''}</li>`).join('')}</ul></section>
<section class="block"><h2>The workshop, start to finish</h2><ol class="model"><li><b>1</b><p>The AI agents working, live on screen.</p></li><li><b>2</b><p>The software partners resell and who buys it.</p></li><li><b>3</b><p>How partners get paid.</p></li><li><b>4</b><p>How to start, then open questions.</p></li></ol></section>
<section class="block"><h2>Replying to comments</h2><dl class="faq">${faq.map(([q, a]) => `<dt>${q}</dt><dd>${a}</dd>`).join('')}</dl></section>`, 'offer', nonce, opts);
}
// The chart's numbers as a table, for screen readers and anyone who wants the exact counts.
const dailyTable = daily => `<details class="disc"><summary>Daily activity as a table</summary><div class="table-wrap"><table><thead><tr><th scope="col">Date</th><th scope="col" class="num">Clicks</th><th scope="col" class="num">Sign-ups</th></tr></thead><tbody>${daily.map(r => `<tr><th scope="row">${escape(new Date(r.day + 'T00:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' }))}</th><td class="num">${r.clicks}</td><td class="num">${r.registrations}</td></tr>`).join('')}</tbody></table></div></details>`;
function dashboard(c, env, data, all, ms, nonce, opts) {
  const nextMs = ms.find(x => !x.done);
  const base = opts.base || '', keep = new URLSearchParams(Object.entries({ sort: data.sort, dir: data.dir, type: data.type }).filter(([, v]) => v)).toString();
  const m = data.current, period = data.range.range === 'all' ? 'all time' : `last ${data.range.range} days`, n = (v, one, many) => `${v} ${v === 1 ? one : many}`;
  const hero = `<section class="balhero"><p class="ballabel">Link clicks, ${period}</p><p class="balance">${m.clicks}</p><p class="balsub">${n(m.registrations, 'sign-up', 'sign-ups')}, ${m.attended} attended and ${n(m.partners, 'partner', 'partners')}. Earnings are on <a href="${base}/hub/payouts">Payouts</a>.</p>${chartCard('Day by day', areaChart(data.daily, 'Clicks and sign-ups') + dailyTable(data.daily), rpills(base + '/hub/results' + (keep ? '?' + escape(keep) : ''), data.range.range, [['7', '7D'], ['30', '30D'], ['90', '90D'], ['all', 'All']]))}</section>`;
  return page('Results', `${head('Results')}
${hero}
<section class="block"><div class="bhead"><h2>Milestones</h2><span class="meta">${ms.filter(x => x.done).length} of ${ms.length}, all time</span></div><ol class="milestones">${ms.map(x => `<li class="${x.done ? 'done' : x === nextMs ? 'next' : ''}"><span class="tickbox${x.done ? ' on' : ''}" aria-hidden="true"></span><span>${escape(x.label)}</span>${x === nextMs ? `<span class="meta">${x.target - x.have} to go</span>` : ''}</li>`).join('')}</ol></section>
${performance('By platform', 'platforms', data.platforms, data, (opts.base || '') + '/hub/results').replace('class="card"', 'class="block"')}${activity(data, (opts.base || '') + '/hub/results').replace('class="card"', 'class="block"')}`, 'results', nonce, opts);
}
module.exports = { steps, postingRules, agents, faq, earnedSeries, payoutWhy, taskCard, start, rules, links, reviewPage, drop, hooks, offer, dashboard, payouts, earningsCard };
