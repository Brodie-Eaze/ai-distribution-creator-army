const { LOCKUP, head, figTable, page, escape, hidden, dlg } = require('../../../backend/lib/portal-views');
// Content hash, like hub.css and console.css: a fixed ?v= let browsers keep yesterday's sign-in styles for a day after a deploy.
const SIGNIN_CSS = '/signin.css?v=' + require('node:crypto').createHash('sha1').update(require('node:fs').readFileSync(require('../../../backend/paths').frontendFile('signin.css'))).digest('hex').slice(0, 10);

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
// The owner console door: a slow wall of creator faces on the right, one quiet form on the left. No inline styles (CSP).
// The brand mark's dot lattice, grown into a field: a ripple runs out from the pink apex. Classes carry the delays (CSP blocks inline styles).
const FIELD = (() => {
  const gap = 34, cols = 26, rows = 30, cx = 13 * gap, cy = 15 * gap * 0.866, out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = c * gap + (r % 2 ? gap / 2 : 0), y = r * gap * 0.866, d = Math.hypot(x - cx, y - cy) / gap;
    if (d < 0.5) continue;
    const ring = Math.min(15, Math.round(d)), pink = (r * 7 + c * 13) % 53 === 0 && d > 3;
    out.push(`<circle class="f${ring}${pink ? ' pk' : ''}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${pink ? 3.4 : 2.6}"/>`);
  }
  return `<svg class="si-field" viewBox="0 0 ${cols * gap} ${Math.round(rows * gap * 0.866)}" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><filter id="si-glow" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><g>${out.join('')}</g><circle class="si-apex" cx="${cx}" cy="${cy.toFixed(1)}" r="7" filter="url(#si-glow)"/></svg>`;
})();
const G_MARK = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
// One sign-in door for the console and the creator hub: same shell, type, fields and buttons. No inline styles (CSP).
function signin({ title, sub = '', body, foot = '' }) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="dark"><meta name="theme-color" content="#09090b"><title>${escape(title)} | AI Distribution</title><link rel="icon" href="/brand/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/brand/apple-touch-icon.png"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600&amp;display=swap"><link rel="stylesheet" href="${SIGNIN_CSS}"></head>
<body class="si"><main id="content" class="si-l">
<p class="si-brand"><img src="/brand/mark-sm.svg" width="28" height="28" alt=""><span><b>AI Distribution</b><small>Creator Army</small></span></p>
<div class="si-form"><h1>Welcome back</h1>${sub ? `<p class="si-sub">${escape(sub)}</p>` : ''}
${body}</div>
<p class="si-foot">${escape(foot)}</p></main>
<div class="si-wall" aria-hidden="true">${FIELD}</div></body></html>`;
}
const SIGN_IN = '<button class="si-btn si-p" type="submit"><span>Sign in</span><span class="si-arrow" aria-hidden="true">→</span></button>';
// google: team sign-in is set up, so staff get a way in without the owner password.
function adminLogin(error, csrf, google = false) {
  return signin({ title: 'Admin sign in', sub: 'Sign in to the Creator Army console.', foot: 'Private console for the AI Distribution team.', body:
    `${google ? `<a class="si-btn si-g" href="/auth/google/start">${G_MARK}<span>Continue with Google</span></a>` : `<button class="si-btn si-g" type="button" disabled aria-describedby="si-gnote">${G_MARK}<span>Continue with Google</span></button><p class="si-gnote" id="si-gnote">Turns on once Google sign-in is connected.</p>`}<p class="si-or"><span>Or use the owner password</span></p>
<form action="/admin/login" method="post">${hidden('csrf', csrf)}<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required autofocus${error ? ' aria-invalid="true" aria-describedby="si-err"' : ''}>${SIGN_IN}<p class="si-err" id="si-err" role="alert">${escape(error)}</p></form>` });
}
// Creator door: email and password, and behind a quiet "Forgot password?" the sign-in link by email (no script needed).
// note: the neutral reply after asking for a link (the same whether or not the email belongs to a creator).
function login(csrf, error = '', note = '') {
  const bad = error ? ' aria-invalid="true" aria-describedby="si-err"' : '';
  return signin({ title: 'Creator sign in', body:
    `<form action="/login" method="post">${hidden('csrf', csrf)}<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required autofocus${bad}><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required${bad}>${SIGN_IN}<p class="si-err" id="si-err" role="alert">${escape(error)}</p></form>
<details class="si-alt"${note ? ' open' : ''}><summary>Forgot password?</summary><form action="/login/link" method="post">${hidden('csrf', csrf)}<label for="lemail">Email</label><input id="lemail" name="email" type="email" autocomplete="email" required><button class="si-btn si-g" type="submit">Email me a sign-in link</button>${note ? `<p class="si-gnote" role="status">${escape(note)}</p>` : ''}</form></details>` });
}
module.exports = { LIMITS, meter, passwordForm, adminLogin, markdown, funnel, settings, login, pname };
