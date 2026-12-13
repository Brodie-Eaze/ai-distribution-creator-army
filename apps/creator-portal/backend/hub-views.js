const { LOCKUP, sheet, head, figTable, page, escape, hidden, copyLink, chart, feed, icon, wordmark, emptyState, dlg, initials, ptile, toolbar, tfoot, rpills } = require('../../../backend/lib/portal-views');
const { platforms, types, videoEmbed } = require('../../../backend/lib/hub');

// Safe markdown subset: ## headings, paragraphs, - and 1. lists, **bold**, [text](https://link). Everything else is escaped.
function markdown(src) {
  const inline = t => escape(t).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, (_, label, href) => `<a href="${href.replace(/&amp;/g, '&').replace(/"/g, '%22')}" target="_blank" rel="noopener noreferrer">${label}</a>`);
  return String(src || '').split(/\n\s*\n/).map(block => {
    const lines = block.trim().split('\n');
    if (/^#{1,3} /.test(lines[0]) && lines.length === 1) return `<h3>${inline(lines[0].replace(/^#{1,3} /, ''))}</h3>`;
    if (lines.every(l => /^- /.test(l))) return `<ul>${lines.map(l => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`;
    if (lines.every(l => /^\d+\. /.test(l))) return `<ol>${lines.map(l => `<li>${inline(l.replace(/^\d+\. /, ''))}</li>`).join('')}</ol>`;
    return `<p>${lines.map(inline).join('<br>')}</p>`;
  }).join('');
}
const pname = { any: 'Any platform', instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', facebook: 'Facebook', linkedin: 'LinkedIn', x: 'X' };
// meta is a short provenance line under the title, never prose.
const heading = (title, meta = '', actions = '') => `<header class="ph"><div><h1>${title}</h1>${meta ? `<p class="meta">${meta}</p>` : ''}</div>${actions}</header>`;
const passwordForm = (csrf, first, stack = false) => `<form class="${first && !stack ? 'inline-form' : 'stack'}" action="/hub/password" method="post">${hidden('csrf', csrf)}${first ? '' : '<div class="field"><label for="current">Current password</label><input id="current" name="current" type="password" autocomplete="current-password" required></div>'}<div class="field"><label for="password">${first ? 'Password' : 'New password'}</label><input id="password" name="password" type="password" minlength="10" autocomplete="new-password" required></div><div class="field"><label for="confirm">Type it again</label><input id="confirm" name="confirm" type="password" minlength="10" autocomplete="new-password" required></div><button class="btn primary" type="submit">${first ? 'Set password' : 'Change password'}</button></form>`;

// Inline style attributes are blocked by the CSP, so bars are SVG with attribute widths.
const meter = f => `<svg class="meter" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect class="track" width="100" height="8" rx="4"/>${f > 0 ? `<rect class="fill" width="${Math.max(2, Math.min(100, f * 100)).toFixed(1)}" height="8" rx="4"/>` : ''}</svg>`;
const LIMITS = { x: 280, instagram: 2200, tiktok: 2200, linkedin: 3000, youtube: 5000, facebook: 63206 };
const pct = (a, b) => b ? a + ' of ' + b : '';
function nextMove(c, d, base) {
  if (!c.agreement_accepted_at) return ['Accept the creator agreement', 'Read and accept it before you start posting.', '/start/', 'Open the agreement'];
  const startHere = d.lessons.filter(l => l.section === 'Start here');
  if (startHere.some(l => !l.done)) return ['Finish the Start here lessons', `${startHere.filter(l => l.done).length} of ${startHere.length} done. They cover your link, the rules and the workshop.`, base + '/hub/training', 'Go to training'];
  if (!d.stats.total) return ['Make your first post', `Today's pick is ready to copy below. Mark it as posted when it is live.`, base + '/hub/content', 'Open the content kit'];
  if (!d.hasCampaign) return ['Give each post its own link', 'A tracking link per post shows you which ones bring people in.', base + '/hub/results', 'Make a tracking link'];
  if (!d.stats.week) return ['Post again this week', 'You have not marked a post in 7 days. A fresh post keeps your link moving.', base + '/hub/content', 'Pick a post'];
  return ['Keep the streak going', `${d.stats.week} post${d.stats.week === 1 ? '' : 's'} this week. Check which links bring the most sign-ups.`, base + '/hub/results', 'See your results'];
}
function funnel(m) {
  const steps = [['Clicks', m.clicks], ['Sign-ups', m.registrations], ['Attended', m.attended], ['Partners', m.partners]];
  return figTable(steps.map(([label, n], i) => [label, `${n}<span class="change">${i ? (steps[i - 1][1] ? pct(n, steps[i - 1][1]) + ' ' + steps[i - 1][0].toLowerCase() : '') : 'last 30 days'}</span>`]), 'Funnel');
}
function postCard(i, c, env, csrf, stats, links, opts = {}) {
  // utm_content=k<id> credits clicks and sign-ups to this post, same as the app.
  const linkFor = p => `${env.PUBLIC_URL}/c/${c.code}?${new URLSearchParams({ ...(links[p] ? { utm_source: p, utm_campaign: links[p] } : {}), utm_content: 'k' + i.id })}`;
  // Every post that carries the link must be disclosed, so the copied caption opens with #ad unless the body already discloses (same as the app).
  const body = /#ad\b|paid partnership/i.test(i.body) ? i.body : '#ad ' + i.body;
  const link = linkFor(i.platform), limit = LIMITS[i.platform], len = body.length + 2 + link.length, n = stats.byItem[i.id] || 0;
  const more = i.body.split('\n').length > 2 || i.body.length > 120;
  // Whop task card: header with one blue pill, clamped body, hairline footer. Blue is used once per card.
  // 16:9 cover slot on top: the post image when there is one, otherwise the platform tile.
  const media = i.media_kind === 'video' ? `<video src="${escape(i.media_url)}" controls playsinline preload="metadata"></video>` : i.media_url ? `<img src="${escape(i.media_url)}" alt="" loading="lazy">` : '';
  const thumb = `<div class="thumb">${media || (i.image_url ? `<img src="${escape(i.image_url)}" alt="" loading="lazy">` : ptile(i.platform, 'ct'))}${i.media_url ? `<a class="btn small dl" href="${escape(i.media_url)}" download>Download ${i.media_kind === 'video' ? 'video' : 'image'}</a>` : ''}</div>`;
  return `<article class="post${opts.feature ? ' feature' : ''}${i.banner ? ' banner' : ''}" id="card-${i.id}">${thumb}<div class="thead">${ptile(i.platform)}<span class="tkind"><span>${escape(pname[i.platform] || i.platform)}</span><b>${escape(i.item_type[0].toUpperCase() + i.item_type.slice(1))}</b></span><button class="btn primary small" type="button" data-copy="post-${i.id}" data-append="${escape(link)}" data-toast="Copied with your link">Copy with link</button></div><h3>${escape(i.title)}</h3>
<pre class="post-body" id="post-${i.id}">${escape(body)}</pre><p class="post-link">${escape(link)}</p>${more ? `<button class="tbtn" type="button" data-more="post-${i.id}">Show more</button>` : ''}
<p class="meta charcount${limit && len > limit ? ' over' : ''}">${limit ? `${len} of ${limit} characters with your link${len > limit ? '. Too long for ' + escape(pname[i.platform]) : ''}` : `${len} characters with your link`}${links[i.platform] ? ' · uses your ' + escape(pname[i.platform]) + ' tracking link' : ''}</p><p class="status" role="status"></p>
<form class="posted" action="/hub/posts" method="post">${hidden('csrf', csrf)}${hidden('item', i.id)}${opts.feature ? hidden('back', 'home') : ''}<span class="meta">${n ? `Posted ${n} time${n === 1 ? '' : 's'}` : 'Not posted yet'}</span>${i.platform === 'any' ? `<select class="push" name="platform" aria-label="Where you posted it">${platforms.filter(p => p !== 'any').map(p => `<option value="${p}">${escape(pname[p])}</option>`).join('')}</select>` : ''}<button class="btn outline small${i.platform === 'any' ? '' : ' push'}" type="submit" data-toast="Marked as posted">I posted this</button></form></article>`;
}
function home(c, env, d, csrf, nonce, opts = {}) {
  const base = opts.base || '', m = d.report.current, [title, why, href, cta] = nextMove(c, d, base);
  const [iso, ...label] = (env.NEXT_WORKSHOP || '').split('|'), when = new Date((iso || '').trim());
  const next = env.NEXT_WORKSHOP && !Number.isNaN(+when) && +when > Date.now() ? `<section class="card"><h2>Next live workshop</h2><p class="big-line">${escape(label.join('|').trim() || 'Free live workshop')}</p><p>${escape(when.toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }))} Brisbane time. Point people to your link before then.</p></section>` : '';
  const pw = !c.password_hash ? `<section class="card accent"><h2>Set a password</h2><p>So you can sign in at ${escape(env.PUBLIC_URL)}/login with your email, without your private link.</p>${passwordForm(csrf, true)}</section>` : '';
  const ms = d.milestones, nextMs = ms.find(x => !x.done);
  const ann = d.announcements.length ? d.announcements.slice(0, 3).map(a => `<article class="announce${a.pinned ? ' pinned' : ''}"><h3>${escape(a.title)}</h3><p class="when">${escape(new Date(a.created_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' }))}</p>${markdown(a.body)}</article>`).join('') : '<p>No announcements yet.</p>';
  return page('Home', `<header class="hero"><div><p class="eyebrow">Creator Army</p><h1>Welcome back, <span class="v">${escape(c.display_name)}.</span></h1></div>
<dl class="hero-stats"><div><dt>Rank this month</dt><dd>${d.rank ? `#${d.rank.rank}<small> of ${d.rank.of}</small>` : 'None'}</dd></div><div><dt>Posting streak</dt><dd>${d.stats.streak}<small> day${d.stats.streak === 1 ? '' : 's'}</small></dd></div><div><dt>Posts this week</dt><dd>${d.stats.week}</dd></div></dl></header>
${pw}<section class="card accent move"><div><p class="eyebrow">Your next move</p><h2>${escape(title)}</h2><p>${escape(why)}</p></div><a class="btn primary" href="${escape(href)}">${escape(cta)}</a></section>
<section class="card"><div class="section-heading"><h2>Your funnel</h2><a class="btn" href="${base}/hub/results">Full results</a></div>${funnel(m)}${d.rank && d.rank.gap ? `<p class="hint">${escape(d.rank.gap)}</p>` : ''}</section>
<div class="two"><section class="card chart-card"><h2>Clicks and sign-ups, 30 days</h2>${chart(d.report.daily).replace(/^<section[^>]*>(?:<h2[^>]*>.*?<\/h2>)?/, '').replace(/<\/section>$/, '')}</section>${feed({ ...d.report, events: d.report.events.slice(0, 7) })}</div>
${d.post ? `<p class="eyebrow">Today's post</p>${postCard(d.post, c, env, csrf, d.stats, d.links, { feature: true })}` : ''}
<section class="card"><div class="section-heading"><h2>Milestones</h2><span class="meta">${ms.filter(x => x.done).length} of ${ms.length}</span></div><ol class="milestones">${ms.map(x => `<li class="${x.done ? 'done' : x === nextMs ? 'next' : ''}"><span class="tickbox${x.done ? ' on' : ''}" aria-hidden="true"></span><span>${escape(x.label)}</span>${x === nextMs ? `<span class="meta">${x.target - x.have} to go</span>` : ''}</li>`).join('')}</ol></section>
<div class="two"><section class="card"><h2>Your main link</h2>${copyLink(`${env.PUBLIC_URL}/c/${c.code}`, 'main-link', 'Your main link')}<p class="hint">Use a tracking link per post to see which posts work.</p></section>${next || `<section class="card"><h2>Training</h2>${meter(d.lessons.filter(l => l.done).length / Math.max(1, d.lessons.length))}<p>${d.lessons.filter(l => l.done).length} of ${d.lessons.length} lessons done.</p><a class="btn" href="${base}/hub/training">Open training</a></section>`}</div>
<section class="card"><h2>Announcements</h2>${ann}</section>`, 'home', nonce, opts);
}
function content(c, env, list, q, disclosure, nonce, opts = {}, extra = {}) {
  const shown = list.filter(i => (!q.platform || i.platform === q.platform || i.platform === 'any') && (!q.type || i.item_type === q.type));
  const nm = (v, names) => escape(names ? names[v] : v[0].toUpperCase() + v.slice(1));
  const filter = (key, label, values, names) => `<details class="fmenu"><summary class="fbtn${q[key] ? ' on' : ''}">${label}${q[key] ? `: ${nm(q[key], names)}` : ''}${icon('chev', 16)}</summary><nav class="pop" aria-label="Filter by ${key}"><ol><li><a href="${opts.base || ''}/hub/content?${escape(new URLSearchParams({ ...q, [key]: '' }).toString())}"${!q[key] ? ' aria-current="true"' : ''}>All</a></li>${values.map(v => `<li><a href="${opts.base || ''}/hub/content?${escape(new URLSearchParams({ ...q, [key]: v }).toString())}"${q[key] === v ? ' aria-current="true"' : ''}>${nm(v, names)}</a></li>`).join('')}</ol></nav></details>`;
  const rulesBtn = `<span class="push">${sheet(`Posting rules`, 'Before you post', `<div class="prose">${markdown(disclosure.replace(/^# .*\n/, ''))}</div>`, 'ghost')}</span>`;
  return page('Content', `${heading('Content')}${toolbar(`${filter('platform', 'Platform', platforms.filter(p => p !== 'any'), pname)}${filter('type', 'Type', types)}${q.platform || q.type ? `<a class="btn ghost" href="${opts.base || ''}/hub/content">Clear</a>` : ''}`, '', '', { end: rulesBtn })}${shown.length ? `<div class="posts">${shown.map(i => postCard(i, c, env, extra.csrf || '', extra.stats || { byItem: {} }, extra.links || {})).join('')}</div>` : emptyState('Nothing here for this filter yet', 'Try another platform or type.')}`, 'content', nonce, opts);
}
function training(list, csrf, nonce, opts = {}) {
  const sections = [...new Set(list.map(l => l.section || 'Lessons'))];
  const lesson = l => { const embed = videoEmbed(l.video_url); return `<details class="lesson"${l.done ? '' : ''}><summary><span class="tickbox${l.done ? ' on' : ''}" aria-hidden="true"></span>${escape(l.title)}${l.done ? '<span class="sr"> (done)</span>' : ''}</summary>${embed ? `<div class="video"><iframe src="${escape(embed)}" title="${escape(l.title)}" allow="fullscreen; picture-in-picture" loading="lazy"></iframe></div>` : ''}<div class="prose">${markdown(l.body)}</div><form method="post" action="/hub/lessons/${l.id}/${l.done ? 'undo' : 'complete'}">${hidden('csrf', csrf)}<button class="btn${l.done ? '' : ' primary'}" type="submit">${l.done ? 'Mark as not done' : 'Mark as done'}</button></form></details>`; };
  const total = list.length, done = list.filter(l => l.done).length;
  return page('Training', `${heading('Training', total ? `${done} of ${total} lessons done` : '')}${total ? meter(done / total) : ''}${sections.map(s => { const ls = list.filter(l => (l.section || 'Lessons') === s); return `<section class="card"><div class="section-heading"><h2>${escape(s)}</h2><span class="meta">${ls.filter(l => l.done).length} of ${ls.length}</span></div>${ls.map(lesson).join('')}</section>`; }).join('') || '<p>No lessons yet.</p>'}`, 'training', nonce, opts);
}
function leaderboard(list, range, nonce, opts = {}) {
  const me = list.find(r => r.me), base = opts.base || '';
  const above = me && me.rank > 1 ? list[me.rank - 2] : null;
  const gap = above ? (above.partners > me.partners ? `${above.partners - me.partners} partner${above.partners - me.partners === 1 ? '' : 's'}` : `${above.registrations - me.registrations + 1} sign-up${above.registrations - me.registrations + 1 === 1 ? '' : 's'}`) : '';
  const you = me ? (me.rank === 1 ? `Number 1 of ${list.length}` : `Number ${me.rank} of ${list.length}. ${gap} more to pass ${above.name}`) : '';
  const period = rpills(base + '/hub/leaderboard', range === 'all' ? 'all' : '30', [['30', '30D'], ['all', 'All']]).replace('aria-label="Chart range"', 'aria-label="Period"');
  return page('Leaderboard', `${heading('Leaderboard')}
<section class="sect leader"><h2>All creators</h2>${toolbar(period)}<div class="table-wrap"><table><thead><tr><th scope="col">Rank</th><th scope="col">Creator</th><th scope="col" class="num" aria-sort="descending"><a href="${base}/hub/leaderboard?range=${range === 'all' ? 'all' : '30'}" title="Ranked by partners, then campaign earnings, then sign-ups, then clicks">Partners ↓</a></th><th scope="col" class="num">Campaign earnings</th><th scope="col" class="num">Sign-ups</th><th scope="col" class="num">Clicks</th></tr></thead><tbody>${list.map(r => `<tr${r.me ? ' class="me"' : ''}><td class="rank${r.rank <= 3 ? ' top' : ''}">${r.rank}</td><td><span class="av24" aria-hidden="true">${initials(r.name)}</span>${escape(r.name)}${r.me ? `<span class="sr"> (you, ${escape(you)})</span> <span class="pill" aria-hidden="true" title="${escape(you)}">You</span>` : ''}</td><td class="num">${r.partners}</td><td class="num">$${(r.content / 100).toFixed(2)}</td><td class="num">${r.registrations}</td><td class="num">${r.clicks}</td></tr>`).join('')}</tbody></table></div>${tfoot(list.length, 'creator')}</section><p class="meta legal">Ranked by partners, then sign-ups, then clicks. Creators disclose every paid post. No results are promised or implied.</p>`, 'leaderboard', nonce, opts);
}
// Whop settings list: one row per setting, edits open in a modal.
function settings(c, csrf, nonce, opts = {}, accountsHtml = '', niches = []) {
  const vis = !!c.leaderboard_visible;
  // Label left, current value right, then the one action. No subtitles.
  const row = (ic, title, value, end, id = '') => `<div class="lrow"${id ? ` id="${id}"` : ''}><span class="ltext"><b>${title}</b></span>${value ? `<span class="lval">${value}</span>` : ''}${end}</div>`;
  const nameForm = `<form class="stack" action="/hub/settings" method="post">${hidden('csrf', csrf)}${vis ? hidden('leaderboard_visible', 'on') : ''}<div class="field"><label for="display-name">Display name</label><input id="display-name" name="display_name" value="${escape(c.display_name)}" maxlength="60" required autocomplete="nickname"></div><button class="btn primary wide" type="submit">Save</button></form>`;
  const toggle = `<form action="/hub/settings" method="post">${hidden('csrf', csrf)}${hidden('display_name', c.display_name)}${vis ? '' : hidden('leaderboard_visible', 'on')}<button class="switch" type="submit" role="switch" aria-checked="${vis}" aria-label="Show my name on the leaderboard"></button></form>`;
  const payoutForm = `<p class="muted">${c.payout_details_enc ? 'Saving again replaces what is on file.' : 'Add an Australian bank account, or describe another way to pay you.'}</p><form class="stack" action="/hub/payout-details" method="post" autocomplete="off">${hidden('csrf', csrf)}<div class="field"><label for="account-name">Account name</label><input id="account-name" name="account_name" maxlength="80"></div><div class="two"><div class="field"><label for="bsb">BSB</label><input id="bsb" name="bsb" inputmode="numeric" maxlength="7" pattern="\\d{3}-?\\d{3}"></div><div class="field"><label for="account-number">Account number</label><input id="account-number" name="account_number" inputmode="numeric" maxlength="10" pattern="\\d{6,10}"></div></div><div class="field"><label for="payout-other">Other method</label><textarea id="payout-other" name="other" rows="2" maxlength="300"></textarea><p class="hint">Fill this in only if you do not have an Australian bank account.</p></div>${c.password_hash ? '<div class="field"><label for="payout-current">Current password</label><input id="payout-current" name="current" type="password" required autocomplete="current-password"></div>' : ''}<button class="btn primary wide" type="submit">Save payout details</button></form><p class="hint">Stored encrypted. Only the owner can see the full details.</p>`;
  const payoutText = c.payout_details_enc ? (c.payout_method === 'bank' ? `Bank ending ${escape(c.payout_last3)}` : 'Other method') : 'Not set';
  return page('Settings', `${heading('Settings')}<section class="sect"><h2 class="h18">Profile</h2><div class="lcard setcard">
${row('user', 'Display name', escape(c.display_name), dlg(`Edit`, 'Display name', nameForm, 'ghost'))}
${row('trophy', 'Show my name on the leaderboard', vis ? 'Shown' : 'Hidden', toggle)}
${row('tag', 'Creator code', escape(c.code), '')}
${niches.length > 1 ? row('tag', 'Your niche', '', `<form class="inline" action="/hub/niche" method="post">${hidden('csrf', csrf)}<select name="audience" aria-label="Your niche" data-autosubmit>${niches.map(n => `<option value="${escape(n)}"${(c.audience || 'Anyone') === n ? ' selected' : ''}>${escape(n === 'Anyone' ? 'Everything' : n)}</option>`).join('')}</select><button class="btn small" type="submit">Save</button></form>`) : ''}
</div></section>${accountsHtml}<section class="sect"><h2 class="h18">Payouts and security</h2><div class="lcard setcard">
${row('wallet', 'Payout details', payoutText, dlg(`${c.payout_details_enc ? 'Replace' : 'Add'}`, 'Payout details', payoutForm, 'ghost'), 'payout')}
${row('key', 'Password', c.password_hash ? 'Set' : 'Not set', dlg(`${c.password_hash ? 'Change' : 'Set a password'}`, c.password_hash ? 'Change password' : 'Set a password', passwordForm(csrf, !c.password_hash, true), 'ghost'))}
</div></section>`, 'settings', nonce, opts);
}
function login(csrf, error = '') {
  return `${head('Creator sign in | AI Distribution')}<body class="auth"><main id="content" class="login-box">${LOCKUP}<h1>Creator sign in</h1><form class="stack" action="/login" method="post">${hidden('csrf', csrf)}<div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required></div><div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required></div><button class="btn primary" type="submit">Sign in</button><p class="error" role="alert">${escape(error)}</p></form><p class="hint">No password yet? Open the dashboard link from your welcome email and set one in Settings.</p></main></body></html>`;
}
// google: team sign-in is set up, so staff get a way in without the owner password.
function adminLogin(error, csrf, google = false) {
  return `${head('Admin sign in | AI Distribution')}<body class="auth"><main id="content" class="login-box">${LOCKUP}<h1>Console sign in</h1><form class="stack" action="/admin/login" method="post">${hidden('csrf', csrf)}<div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required autofocus></div><button class="btn primary" type="submit">Sign in</button><p class="error" role="alert">${escape(error)}</p></form>${google ? '<p class="hint"><a href="/auth/google/start">Team member? Sign in with Google</a></p>' : ''}</main></body></html>`;
}
module.exports = { LIMITS, meter, passwordForm, adminLogin, markdown, home, content, postCard, funnel, training, leaderboard, settings, login, pname };
