const { platformNames, platforms, statuses, columns, ledgerTotals } = require('./portal');
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hidden = (key, value) => `<input type="hidden" name="${key}" value="${escape(value)}">`;
const money = (value, currency) => `${currency.toUpperCase()} ${new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value / 100)}`;
const moneyList = values => Object.entries(values).sort(([a], [b]) => a.localeCompare(b)).map(([currency, value]) => escape(money(value, currency))).join('<br>') || '0';
const copyScript = `document.querySelectorAll('[data-copy]').forEach(button => {
  button.addEventListener('click', async () => {
    const input = document.getElementById(button.dataset.copy);
    const status = button.closest('.copyrow').nextElementSibling;
    try { await navigator.clipboard.writeText(input.value); status.textContent = 'Link copied.'; }
    catch { input.focus(); input.select(); status.textContent = 'Select and copy your link.'; }
  });
});`;
function page(title, body, active = 'console', nonce = '') {
  const nav = [['console', '/me/', 'Console'], ['start', '/start/', 'Getting started'], ['settings', '/me/#settings', 'Settings']];
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escape(title)} | AI Distribution</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&amp;display=swap" rel="stylesheet"><link rel="stylesheet" href="/portal.css">${active === 'start' ? '<script src="/system.js" defer></script>' : ''}</head><body><a class="skip" href="#content">Skip to content</a><div class="wrap"><header class="top"><a class="word" href="/me/">AI DISTRIBUTION</a><nav aria-label="Main">${nav.map(([key, href, text]) => `<a href="${href}"${key === active ? ' aria-current="page"' : ''}>${text}</a>`).join('')}</nav></header><main id="content">${body}</main><footer>AI Distribution</footer></div>${nonce ? `<script nonce="${escape(nonce)}">${copyScript}</script>` : ''}</body></html>`;
}
const copyLink = (link, id, label) => `<div class="copyrow"><input id="${id}" aria-label="${escape(label)}" value="${escape(link)}" readonly><button class="btn" type="button" data-copy="${id}">Copy link</button></div><p class="status" role="status"></p>`;
function query(data, changes = {}) {
  const values = { range: data.range.range, sort: data.sort, dir: data.dir, status: data.status, ...changes };
  return '?' + escape(new URLSearchParams(Object.entries(values).filter(([, value]) => value)).toString());
}
function trackingLinks(c, env, data, csrf) {
  const row = link => `<article class="link-row"><div class="link-heading"><h3>${escape(link.label)}</h3>${link.campaign ? `<form method="post" action="/me/links/${link.id}/${link.archived_at ? 'restore' : 'archive'}">${hidden('csrf', csrf)}${hidden('range', data.range.range)}<button class="btn" type="submit">${link.archived_at ? 'Restore' : 'Archive'}</button></form>` : ''}</div>${copyLink(`${env.PUBLIC_URL}/c/${c.code}${link.campaign ? '?' + new URLSearchParams({ utm_source: link.source, utm_campaign: link.campaign }) : ''}`, `link-${link.id || 'main'}`, link.label)}</article>`;
  return `<section class="card" aria-labelledby="tracking-title"><h2 id="tracking-title">Tracking links</h2>${data.links.filter(l => !l.archived_at).map(row).join('')}${data.links.some(l => l.archived_at) ? `<details><summary>Archived</summary>${data.links.filter(l => l.archived_at).map(row).join('')}</details>` : ''}<form class="link-form" action="/me/links" method="post">${hidden('csrf', csrf)}${hidden('range', data.range.range)}<div class="field"><label for="link-label">Label</label><input id="link-label" name="label" maxlength="60" required></div><div class="field"><label for="link-source">Platform</label><select id="link-source" name="source">${platforms.map(p => `<option value="${p}">${escape(p === 'x' ? 'X' : p[0].toUpperCase() + p.slice(1))}</option>`).join('')}</select></div><button class="btn" type="submit">Create link</button></form></section>`;
}
function headlines(data) {
  const change = (current, previous, format = String) => data.previous ? `<span class="change">${current > previous ? '+' : ''}${escape(format(current - previous))} vs previous ${data.range.range} days</span>` : '';
  const number = (label, key) => `<div><dt>${label}</dt><dd>${data.current[key]}${change(data.current[key], data.previous?.[key])}</dd></div>`;
  const currencies = [...new Set([...Object.keys(data.current.money), ...Object.keys(data.previous?.money || {})])].sort();
  const monetary = (label, key) => `<div><dt>${label}</dt>${currencies.length ? currencies.map(currency => {
    const current = data.current.money[currency]?.[key] || 0, previous = data.previous?.money[currency]?.[key] || 0;
    return `<dd>${escape(money(current, currency))}${change(current, previous, n => money(n, currency))}</dd>`;
  }).join('') : `<dd>0${change(0, 0)}</dd>`}</div>`;
  return `<section class="card" aria-labelledby="numbers-title"><h2 id="numbers-title">At a glance</h2><dl class="metrics">${number('Link clicks', 'clicks')}${number('Workshop registrations', 'registrations')}${number('Attended', 'attended')}${number('Partners started', 'partners')}${monetary('Commission earned', 'earned')}${monetary('Commission pending', 'pending')}${monetary('Commission paid', 'paid')}</dl>${Object.values(data.current.money).some(m => m.fee_pending) ? '<p>Some payment fees are awaiting confirmation. These amounts are provisional.</p>' : ''}</section>`;
}
const labels = ['Link', 'Clicks', 'Registrations', 'Attended', 'Partners', 'Commission earned', 'Conversion'];
function performance(title, id, items, data) {
  const headings = labels.map((label, i) => {
    const col = columns[i], selected = data.sort === col, direction = selected && data.dir === 'asc' ? 'desc' : 'asc';
    return `<th scope="col"${selected ? ` aria-sort="${data.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}><a href="/me/${query(data, { sort: col, dir: direction })}#${id}">${i === 0 && id === 'platforms' ? 'Platform' : label}</a></th>`;
  }).join('');
  const table = rows => `<div class="table-wrap" role="region" aria-label="${title}" tabindex="0"><table><thead><tr>${headings}</tr></thead><tbody>${rows.map(r => `<tr><th scope="row">${escape(r.label)}</th><td>${r.clicks}</td><td>${r.registrations}</td><td>${r.attended}</td><td>${r.partners}</td><td>${moneyList(r.money)}</td><td>${escape(new Intl.NumberFormat('en-AU', { maximumFractionDigits: 1 }).format(r.conversion))}%</td></tr>`).join('')}</tbody></table></div>`;
  const active = items.filter(r => !r.archived_at), archived = items.filter(r => r.archived_at);
  return `<section class="card" id="${id}" aria-labelledby="${id}-title"><h2 id="${id}-title">${title}</h2>${active.length ? table(active) : '<p>No activity in this period.</p>'}${archived.length ? `<details><summary>Archived</summary>${table(archived)}</details>` : ''}</section>`;
}
function chart(daily) {
  const max = Math.max(1, ...daily.flatMap(r => [r.clicks, r.registrations])), width = 900, height = 230, left = 48, right = 12, top = 18, bottom = 40;
  const step = (width - left - right) / daily.length, baseline = height - bottom, plot = baseline - top;
  const x = i => left + (i + .5) * step, y = value => baseline - value / max * plot;
  const bars = daily.map((r, i) => `<rect x="${(x(i) - step * .35).toFixed(2)}" y="${y(r.clicks).toFixed(2)}" width="${(step * .7).toFixed(2)}" height="${(baseline - y(r.clicks)).toFixed(2)}"><title>${r.day}: ${r.clicks} clicks</title></rect>`).join('');
  const points = daily.map((r, i) => `${x(i).toFixed(2)},${y(r.registrations).toFixed(2)}`).join(' ');
  const indices = [...new Set([0, Math.floor((daily.length - 1) / 2), daily.length - 1])];
  return `<section class="card" aria-labelledby="daily-title"><h2 id="daily-title">Daily activity</h2><p>Bars show clicks. The line shows registrations. Dates use UTC.${daily.length === 365 ? ' Showing the last 365 days.' : ''}</p><div class="chart" role="region" aria-label="Daily chart" tabindex="0"><svg viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="chart-title chart-desc"><title id="chart-title">Daily clicks and registrations</title><desc id="chart-desc">Daily values are available in the table below.</desc><path class="axis" d="M${left} ${top}V${baseline}H${width - right}"/><text x="${left - 8}" y="${top + 5}" text-anchor="end">${max}</text><text x="${left - 8}" y="${baseline}" text-anchor="end">0</text><g class="bars">${bars}</g><polyline class="registration-line" points="${points}"/>${indices.map(i => `<text x="${x(i)}" y="${height - 12}" text-anchor="${i === 0 ? 'start' : i === daily.length - 1 ? 'end' : 'middle'}">${daily[i].day}</text>`).join('')}</svg></div><details><summary>Daily activity as a table</summary><div class="table-wrap" role="region" aria-label="Daily activity" tabindex="0"><table><thead><tr><th scope="col">Date (UTC)</th><th scope="col">Clicks</th><th scope="col">Registrations</th></tr></thead><tbody>${daily.map(r => `<tr><th scope="row">${r.day}</th><td>${r.clicks}</td><td>${r.registrations}</td></tr>`).join('')}</tbody></table></div></details></section>`;
}
function ledger(data) {
  const totals = ledgerTotals(data.ledger);
  return `<section class="card" id="ledger" aria-labelledby="ledger-title"><div class="section-heading"><h2 id="ledger-title">Commission ledger</h2><a class="btn" href="/me/ledger.csv${query(data)}">Download CSV</a></div><nav class="status-filter" aria-label="Commission status">${[['', 'All statuses'], ...statuses.map(s => [s, s.replaceAll('_', ' ')])].map(([status, label]) => `<a href="/me/${query(data, { status })}#ledger"${data.status === status ? ' aria-current="true"' : ''}>${label}</a>`).join('')}</nav><p>Amounts follow the payment collection date. Payment totals count each payment once. Payouts are handled by the owner.</p>${data.ledger.some(r => r.fee_pending) ? '<p>Some fees are awaiting confirmation. Those amounts are provisional.</p>' : ''}${data.ledger.length ? `<div class="table-wrap" role="region" aria-label="Commission ledger" tabindex="0"><table><thead><tr>${['Date', 'Partner reference', 'Gross collected', 'Net after fees', 'Commission', 'Status'].map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${data.ledger.map(r => `<tr><th scope="row"><time datetime="${r.date}">${r.date.slice(0, 10)}</time></th><td>${r.reference}</td><td>${escape(money(r.gross, r.currency))}</td><td>${escape(money(r.net, r.currency))}</td><td>${escape(money(r.amount, r.currency))}</td><td>${r.status.replaceAll('_', ' ')}</td></tr>`).join('')}</tbody><tfoot>${Object.entries(totals).map(([currency, total]) => `<tr><th scope="row" colspan="2">Total (${currency.toUpperCase()})</th><td>${escape(money(total.gross, currency))}</td><td>${escape(money(total.net, currency))}</td><td>${escape(money(total.amount, currency))}</td><td></td></tr>`).join('')}</tfoot></table></div>` : '<p>No commissions in this period for this status.</p>'}</section>`;
}
function relative(date, now) {
  const seconds = Math.max(0, Math.floor((+now - +date) / 1000));
  if (seconds < 60) return 'Just now';
  const amount = seconds < 3600 ? Math.floor(seconds / 60) : seconds < 86400 ? Math.floor(seconds / 3600) : Math.floor(seconds / 86400);
  const unit = seconds < 3600 ? 'minute' : seconds < 86400 ? 'hour' : 'day';
  return `${amount} ${unit}${amount === 1 ? '' : 's'} ago`;
}
function feed(data) {
  const text = e => ({ click: `Click from ${platformNames[e.platform] || e.platform} on ${e.label}`, registration: `Workshop registration from ${e.label}`, attended: 'Attended the workshop', partner: 'Partner started', paid: 'Commission paid' })[e.kind];
  return `<section class="card" aria-labelledby="activity-title"><h2 id="activity-title">Activity</h2>${data.events.length ? `<ol class="feed">${data.events.map(e => `<li><span>${escape(text(e))}</span><time datetime="${e.ts.toISOString()}" title="${e.ts.toISOString()}">${relative(e.ts, data.range.until)}</time></li>`).join('')}</ol>` : '<p>No activity in this period.</p>'}</section>`;
}
function settings(c, csrf) {
  return `<section class="card" id="settings" aria-labelledby="settings-title"><h2 id="settings-title">Settings</h2><form action="/me/settings" method="post">${hidden('csrf', csrf)}<div class="field"><label for="display-name">Display name</label><input id="display-name" name="display_name" value="${escape(c.display_name)}" maxlength="60" required autocomplete="nickname"></div><div class="field"><label for="creator-code">Creator code</label><input id="creator-code" value="${escape(c.code)}" readonly></div><button class="btn" type="submit">Save name</button></form><form class="signout" action="/me/signout" method="post">${hidden('csrf', csrf)}<button class="btn" type="submit">Sign out on this device</button></form></section>`;
}
function dashboard(c, env, data, csrf, nonce) {
  return page('Your creator dashboard', `<header class="console-heading"><div><h1>Creator console</h1><p>${escape(c.display_name)}</p></div><nav class="ranges" aria-label="Report period">${['7', '30', '90', 'all'].map(range => `<a href="/me/${query(data, { range })}"${range === data.range.range ? ' aria-current="true"' : ''}>${range === 'all' ? 'All time' : range + ' days'}</a>`).join('')}</nav></header>${!data.current.clicks && !data.current.registrations && !data.current.partners ? '<p>No activity yet in this period.</p>' : ''}${headlines(data)}${trackingLinks(c, env, data, csrf)}${performance('Per-link performance', 'links', data.links, data)}${performance('Per-platform performance', 'platforms', data.platforms, data)}${chart(data.daily)}${ledger(data)}<div class="lower-grid">${feed(data)}${settings(c, csrf)}</div>`, 'console', nonce);
}
module.exports = { page, dashboard };
