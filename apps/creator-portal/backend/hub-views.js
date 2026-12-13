const { LOCKUP, head, figTable, page, escape, hidden, dlg } = require('../../../backend/lib/portal-views');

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
function funnel(m) {
  const steps = [['Clicks', m.clicks], ['Sign-ups', m.registrations], ['Attended', m.attended], ['Partners', m.partners]];
  return figTable(steps.map(([label, n], i) => [label, `${n}<span class="change">${i ? (steps[i - 1][1] ? pct(n, steps[i - 1][1]) + ' ' + steps[i - 1][0].toLowerCase() : '') : 'last 30 days'}</span>`]), 'Funnel');
}
function settings(c, csrf, nonce, opts = {}, accountsHtml = '', niches = []) {
  const vis = !!c.leaderboard_visible;
  // Label left, current value right, then the one action. No subtitles.
  const row = (ic, title, value, end, id = '') => `<div class="lrow"${id ? ` id="${id}"` : ''}><span class="ltext"><b>${title}</b></span>${value ? `<span class="lval">${value}</span>` : ''}${end}</div>`;
  const nameForm = `<form class="stack" action="/hub/settings" method="post">${hidden('csrf', csrf)}${vis ? hidden('leaderboard_visible', 'on') : ''}<div class="field"><label for="display-name">Display name</label><input id="display-name" name="display_name" value="${escape(c.display_name)}" maxlength="60" required autocomplete="nickname"></div><button class="btn primary wide" type="submit">Save</button></form>`;
  const toggle = `<form action="/hub/settings" method="post">${hidden('csrf', csrf)}${hidden('display_name', c.display_name)}${vis ? '' : hidden('leaderboard_visible', 'on')}<button class="switch" type="submit" role="switch" aria-checked="${vis}" aria-label="Show my name on the leaderboard"></button></form>`;
  const payoutForm = `<p class="muted">${c.payout_details_enc ? 'Saving again replaces what is on file.' : 'Add an Australian bank account, or describe another way to pay you.'}</p><form class="stack" action="/hub/payout-details" method="post" autocomplete="off">${hidden('csrf', csrf)}<div class="field"><label for="account-name">Account name</label><input id="account-name" name="account_name" maxlength="80"></div><div class="two"><div class="field"><label for="bsb">BSB</label><input id="bsb" name="bsb" inputmode="numeric" maxlength="7" pattern="\\d{3}-?\\d{3}"></div><div class="field"><label for="account-number">Account number</label><input id="account-number" name="account_number" inputmode="numeric" maxlength="10" pattern="\\d{6,10}"></div></div><div class="field"><label for="payout-other">Other method</label><textarea id="payout-other" name="other" rows="2" maxlength="300"></textarea><p class="hint">Fill this in only if you do not have an Australian bank account.</p></div>${c.password_hash ? '<div class="field"><label for="payout-current">Current password</label><input id="payout-current" name="current" type="password" required autocomplete="current-password"></div>' : ''}<button class="btn primary wide" type="submit">Save payout details</button></form><p class="hint">Stored encrypted. Only the owner can see the full details.</p>`;
  const payoutText = c.payout_details_enc ? (c.payout_method === 'bank' ? `Bank ending ${escape(c.payout_last3)}` : 'Other method') : 'Not set';
  return page('Settings', `${heading('Settings')}<section class="sect" id="profile"><h2 class="h18">Profile</h2><div class="lcard setcard">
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
module.exports = { LIMITS, meter, passwordForm, adminLogin, markdown, funnel, settings, login, pname };
