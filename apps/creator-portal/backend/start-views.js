// The creator's setup flow (/hub/start, also served at /start) and the agreement page (/hub/agreement), on the portal shell.
// One primary action per step. Progress is never stored: it is worked out from real records by lib/onboarding.js.
const { escape: e, hidden } = require('../../../backend/lib/portal-views');
const { shell } = require('./portal-shell');
const onboarding = require('../../../backend/lib/onboarding');
const agreement = require('../../../backend/lib/agreement');
const payouts = require('../../../backend/lib/payouts');
const getApp = require('./get-app');
const { also } = require('./send-sheet');
const LOGO = require('../../admin-portal/backend/logos');

const date = d => new Date(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Brisbane' });
const field = (id, label, input, hint = '') => `<div class="st-fld"><label for="${id}">${e(label)}</label>${input}${hint ? `<small>${e(hint)}</small>` : ''}</div>`;
const input = (id, o = {}) => `<input id="${id}" name="${o.name || id}" type="${o.type || 'text'}"${o.value != null ? ` value="${e(o.value)}"` : ''}${o.max ? ` maxlength="${o.max}"` : ''}${o.req ? ' required' : ''}${o.auto ? ` autocomplete="${o.auto}"` : ''}${o.mode ? ` inputmode="${o.mode}"` : ''}>`;
const post = (action, csrf, body, o = {}) => `<form class="st-form" action="${action}" method="post"${o.file ? ' enctype="multipart/form-data"' : ''}>${hidden('csrf', csrf)}${body}</form>`;
const go = (label, href) => `<a class="kb kb-p" href="${e(href)}">${e(label)}</a>`;
const submit = label => `<button class="kb kb-p" type="submit">${e(label)}</button>`;

// ---- Step panels. Each returns the body of the right hand panel for one step. ----
function panel(key, s, ctx) {
  const { cr, csrf, base, std, link, origin, err } = ctx, step = s.items.find(i => i.key === key);
  const head = `<h2>${e(step.title)}</h2>`;
  if (step.locked) return `${head}<p class="st-lock">${e(step.locked)}</p>`;
  const done = step.done ? '<p class="st-done">Done.</p>' : '';
  switch (key) {
    case 'agreement': {
      if (!std.published) return `${head}<p class="st-note">The creator agreement is not available yet. This step opens when it is.${also(ctx.x)}</p>`;
      const sum = agreement.parts(std.current.body).summary;
      return `${head}${std.ok && std.onCurrent ? `<p class="st-done">You accepted version ${e(std.current.version)} on ${e(date(std.accepted.accepted_at))}.</p>` : ''}
${std.pending ? `<p class="st-note">A new version takes effect on ${e(date(std.pending.effective_at))}. Accept it before then so your links keep crediting you.</p>` : ''}
<div class="st-sum">${agreement.toHtml(sum)}</div>${go(std.ok && std.onCurrent ? 'Read the agreement' : 'Read and accept', `${base}/hub/agreement`)}`;
    }
    case 'rules': return `${head}${done}${go(step.done ? 'Take it again' : 'Take the rules check', `${base}/hub/rules`)}`;
    case 'links': return `${head}${done}<div class="st-link"><code id="st-link">${e(link)}</code><button class="kb kb-g kb-s" type="button" data-copy="st-link" data-copied-post="${base}/hub/start/copied" data-csrf="${e(csrf)}">Copy</button></div>`;
    case 'payout': return `${head}${payoutPanel(s, ctx)}`;
    case 'password': return `${head}${done}${post(`${base}/hub/start/password`, csrf, `${cr.password_hash ? field('current', 'Current password', input('current', { type: 'password', auto: 'current-password', req: 1 })) : ''}${field('password', 'New password', input('password', { type: 'password', auto: 'new-password', req: 1, max: 200 }), 'At least 10 characters.')}${field('confirm', 'Repeat the password', input('confirm', { type: 'password', auto: 'new-password', req: 1, max: 200 }))}${submit(cr.password_hash ? 'Change password' : 'Set password')}`)}`;
    case 'profile': return `${head}${done}${post(`${base}/hub/profile`, csrf, `${field('photo', 'Photo', `<input id="photo" name="photo" type="file" accept="image/png,image/jpeg,image/webp"${cr.photo_url ? '' : ' required'}>`, cr.photo_url ? 'You have a photo. Choose a new one to replace it.' : 'PNG, JPEG or WebP.')}${field('display_name', 'Display name', input('display_name', { value: cr.display_name, max: 60, req: 1 }))}${field('niche', 'What you post about', input('niche', { value: cr.niche || '', max: 60, req: 1 }), 'For example: small business tips.')}${field('bio', 'Short bio', `<textarea id="bio" name="bio" maxlength="280" rows="3">${e(cr.bio || '')}</textarea>`, 'Up to 280 characters. Optional.')}${submit('Save profile')}`, { file: true })}`;
    case 'social': return `${head}${done}${go('Connect an account', `${base}/hub/settings#accounts`)}`;
    // One button to /get-app, which sends a phone to its store. On a computer the same QR sits beside it, hidden on phones by start.css.
    case 'app': return `${head}${done}<div class="st-app">${go('Download the app', '/get-app')}${getApp.stores(ctx.env).ios || getApp.stores(ctx.env).android ? `<div class="st-qr">${getApp.qr(ctx.env)}</div>` : ''}</div>`;
  }
  return head;
}
// Step 4 has two parts: tax details, then payout details. The first open part is the one action shown.
function payoutPanel(s, ctx) {
  const { cr, csrf, base, err } = ctx;
  const taxDone = !!cr.tax_details_at, payDone = !!cr.payout_details_enc;
  const tax = post(`${base}/hub/tax`, csrf, `${field('tax_residency', 'Where are you a tax resident?', `<select id="tax_residency" name="tax_residency" required><option value="AU"${cr.tax_residency !== 'other' ? ' selected' : ''}>Australia</option><option value="other"${cr.tax_residency === 'other' ? ' selected' : ''}>Somewhere else</option></select>`)}
${field('abn', 'ABN', input('abn', { mode: 'numeric', max: 14, value: '' }), cr.abn_last3 ? `On file, ending ${cr.abn_last3}. Enter it again to replace it.` : 'Australian residents. 11 digits.')}
${field('gst_registered', 'Registered for GST?', `<select id="gst_registered" name="gst_registered"><option value="">Choose</option><option value="yes">Yes</option><option value="no">No</option></select>`)}
<label class="st-tick"><input type="checkbox" name="no_abn"> I do not have an ABN</label>${submit('Save tax details')}`);
  const pay = post(`${base}/hub/start/payout`, csrf, `${cr.password_hash ? field('current', 'Your password', input('current', { type: 'password', auto: 'current-password', req: 1 }), 'Needed to change where we pay you.') : ''}${field('account_name', 'Account name', input('account_name', { max: 80, req: 1 }))}${field('bsb', 'BSB', input('bsb', { mode: 'numeric', max: 7, req: 1 }))}${field('account_number', 'Account number', input('account_number', { mode: 'numeric', max: 12, req: 1 }))}${submit('Save payout details')}`);
  const status = `<ul class="st-parts"><li><span>Tax details</span><b>${taxDone ? 'Done' : 'Open'}</b></li><li><span>Payout details</span><b>${payDone ? e(payouts.detailsLabel(cr)) : 'Open'}</b></li></ul>`;
  return `${status}${!taxDone ? tax : !payDone ? pay : '<p class="st-done">Done.</p>'}`;
}

// ---- The setup page ----
// Two groups, Required and Optional. A done step shows a quiet check and a dimmed label; an open required step keeps its number in full ink;
// muted words only when a step cannot be done yet.
function steps(s, current, base, only) {
  const cls = i => [i.key === current && 'on', i.done && 'ok', !i.done && i.required && 'req'].filter(Boolean).join(' ');
  const row = i => `<li${cls(i) ? ` class="${cls(i)}"` : ''}><a href="${base}/hub/start?step=${i.key}"${i.key === current ? ' aria-current="step"' : ''}><span class="st-n">${i.done ? '&#10003;<span class="sr"> Done:</span>' : i.n}</span><span class="st-t">${e(i.title)}</span>${!i.done && ['unavailable', 'locked'].includes(i.status) ? `<em class="st-na">${e(i.badge)}</em>` : ''}</a></li>`;
  const list = items => `<ol class="st-list">${items.map(row).join('')}</ol>`;
  if (only) return list(only);
  return `<h2 class="st-gh">Required</h2>${list(s.items.filter(i => i.required))}<h2 class="st-gh">Optional</h2>${list(s.items.filter(i => !i.required))}`;
}
// The direct action for each optional step on the completed page.
const ACTION = { password: ['Set a password', '/hub/start?step=password'], profile: ['Add your profile', '/hub/start?step=profile'], social: ['Connect', '/hub/settings#accounts'], app: ['Download the app', '/get-app'] };
const actionHref = (key, base) => key === 'app' ? ACTION.app[1] : base + ACTION[key][1];
function startPage(system, cr, s, std, csrf, opts, x, params) {
  const base = opts.base || '', origin = system.env.PUBLIC_URL, link = x.link;
  const want = params.get('step'), chosen = s.items.find(i => i.key === want);
  const current = (chosen || s.next || s.items.find(i => !i.done) || s.items[0]).key;
  const err = String(params.get('err') || '').slice(0, 200);
  const req = s.items.filter(i => i.required), reqDone = req.filter(i => i.done).length;
  // Setup ends on the first piece when the team has already sent one.
  const piece = require('../../../backend/lib/plans').next(x.plan || []);
  const home = piece ? `<a class="kb kb-p" href="${base}/hub/plan/${piece.id}">${x.plan.every(i => i.state === 'make') ? 'Start your first piece' : 'Go to your next piece'}</a><a class="kb kb-g" href="${base}/hub">Go to Home</a>` : `<a class="kb kb-p" href="${base}/hub">Go to Home</a>`;
  const alert = err ? `<p class="st-err" role="alert">${e(err)}</p>` : '';
  const grid = `<div class="st-grid"><nav class="st-side" aria-label="Setup steps">${steps(s, current, base)}</nav><section class="st-panel" aria-live="polite">${panel(current, s, { x, cr, csrf, base, std, link, origin, err, env: system.env })}</section></div>`;
  // Complete: a photo header with the two next actions, a segmented meter of all steps, then each optional step still open as a tile
  // whose visual is the thing itself (the QR code, the creator's photo, the platforms). Done steps fold under the meter.
  const open = s.items.filter(i => !i.done && ACTION[i.key]), done = s.items.filter(i => i.done);
  const first = String(x.who?.name || '').trim().split(/\s+/)[0];
  const art = {
    app: () => getApp.stores(system.env).ios || getApp.stores(system.env).android ? `<span class="fin-qr">${getApp.qr(system.env)}</span>` : '<span class="fin-store"><img src="/brand/apple-touch-icon.png" width="88" height="88" alt=""><span><b>AI Distribution</b><small>Creator Army</small><em>iPhone &middot; Android</em></span></span>',
    profile: () => x.who?.photo ? `<img class="fin-ph" src="${e(x.who.photo)}" alt="">` : `<span class="fin-word">${e(first || 'You')}</span>`,
    social: () => `<span class="fin-logos">${['instagram', 'tiktok', 'youtube'].map(k => `<span class="fin-lg fin-${k}" title="${k === 'tiktok' ? 'TikTok' : k === 'youtube' ? 'YouTube' : 'Instagram'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${LOGO[k].path}"/></svg></span>`).join('')}</span>`,
    password: () => '<span class="fin-word fin-dots" aria-hidden="true">&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;</span>',
  };
  const tiles = open.length ? `<h2 class="st-gh">Optional</h2><div class="fin-tiles">${open.map(i => `<div class="fin-tile"><div class="fin-art">${art[i.key]()}</div><div class="fin-cap"><a class="fin-t" href="${base}/hub/start?step=${i.key}">${e(i.title)}</a><a class="kb kb-g kb-s" href="${e(actionHref(i.key, base))}">${e(ACTION[i.key][0])}</a></div></div>`).join('')}</div>` : '';
  const meter = `<details class="fin-meter"><summary><span class="fin-seg" aria-hidden="true">${s.items.map(i => `<i${i.done ? ' class="on"' : ''}></i>`).join('')}</span><span>${done.length} of ${s.total} steps done</span></summary><div class="st-side">${steps(s, '', base, done)}</div></details>`;
  const body = s.complete && !chosen
    ? `<div class="wrap"><div class="st st-fin"><section class="fin-hero"><h1>${first ? `You&rsquo;re all set, ${e(first)}` : 'You&rsquo;re all set'}</h1><div class="fin-acts">${home}<button class="kb kb-g" type="button" data-copy="${e(link)}">Copy my link</button></div></section>${alert}
${meter}${tiles}</div></div>`
    : `<div class="wrap"><div class="st"><header class="ph"><div><h1>${s.complete ? 'Setup complete' : 'Set up your account'}</h1>${s.complete ? '' : `<p class="st-prog">${reqDone} of ${req.length} required</p>`}</div>${s.complete ? `<div class="st-acts">${home}</div>` : ''}</header>
${alert}${grid}</div></div>`;
  return shell({ title: 'Set up', active: '', crumb: 'Setup', body, x, opts, start: true, extra: '<script src="/start.js" defer></script>' });
}

// ---- The agreement page ----
function agreementPage(system, cr, std, history, csrf, opts, x, params) {
  const base = opts.base || '', err = String(params.get('err') || '').slice(0, 300);
  let body;
  if (!std.published) body = `<div class="wrap"><div class="st"><header class="ph"><div><h1>Creator agreement</h1></div></header><p class="st-note">The creator agreement is not available yet. You can accept it here when it is.${also(x)}</p><div class="st-acts"><a class="kb kb-g" href="${base}/hub/start">Back to setup</a></div></div></div>`;
  else {
    const v = std.current, parts = agreement.parts(v.body), accepted = std.onCurrent;
    const consents = agreement.CONSENTS.map(([k, t]) => `<label class="st-tick"><input type="checkbox" name="${k}" required> ${e(t)}</label>`).join('');
    body = `<div class="wrap"><div class="st st-ag"><header class="ph"><div><h1>${e(parts.title)}</h1></div><div class="st-acts"><a class="kb kb-g kb-s" href="/hub/agreement/print">Print or save as PDF</a></div></header>
<p class="st-meta">Version ${e(v.version)}, in force from ${e(date(v.effective_at))}</p>
${err ? `<p class="st-err" role="alert">${e(err)}</p>` : ''}
${std.accepted && !accepted ? `<p class="st-note">You accepted an earlier version. ${v.change_summary ? 'What changed: ' + e(v.change_summary) : ''}</p>` : ''}
<section class="st-sum"><h2>In short</h2>${agreement.toHtml(parts.summary)}</section>
<section class="st-full"><h2>The full agreement</h2>${agreement.toHtml(parts.clauses)}</section>
${accepted ? `<section class="st-acc"><p class="st-done">You accepted this version on ${e(date(std.accepted.accepted_at))}.</p><div class="st-acts"><a class="kb kb-p" href="${base}/hub/start">Back to setup</a></div></section>`
    : post(`${base}/hub/agreement`, csrf, `<h2>Accept the agreement</h2><input type="hidden" name="version" value="${e(v.version)}">${consents}${field('typed_name', 'Type your full name', input('typed_name', { max: 100, req: 1, auto: 'name' }), 'This is your signature. We record the time and your device with it.')}${submit('Accept the agreement')}`)}
${history.length ? `<section class="st-hist"><h2>Your acceptances</h2><ul class="st-parts">${history.map(h => `<li><span>Version ${e(h.version)}</span><b>${e(date(h.accepted_at))}</b></li>`).join('')}</ul></section>` : ''}</div></div>`;
  }
  return shell({ title: 'Creator agreement', active: '', crumb: 'Agreement', parent: ['Setup', '/hub/start'], body, x, opts, start: true, extra: '<script src="/start.js" defer></script>' });
}

// Light, print-first page for "Save as PDF". Standalone: no portal shell, no script.
// The agreement on its own page (/terms, /hub/agreement/print): the /login colours and brand, light headings and hairlines. Prints black on white (hub.css).
function printPage(std, version, name) {
  const v = version, parts = agreement.parts(v.body), { HUB_CSS } = require('../../../backend/lib/portal-views');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="dark"><meta name="theme-color" content="#09090b"><title>${e(parts.title)} | AI Distribution</title><link rel="icon" href="/brand/favicon.svg" type="image/svg+xml"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@300..700&amp;display=swap"><link rel="stylesheet" href="${HUB_CSS}"></head>
<body class="terms"><main><div class="tm-top"><p class="tm-brand"><img src="/brand/mark-sm.svg" width="28" height="28" alt=""><span><b>AI Distribution</b><small>Creator Army</small></span></p><span>${std ? '<a class="tm-btn" href="/hub/agreement">Back</a> ' : ''}<button class="tm-btn" type="button" data-print>Print or save as PDF</button></span></div><h1>${e(parts.title)}</h1><p class="tm-meta">Version ${e(v.version)}. In force from ${e(date(v.effective_at))}. Checksum ${e(v.body_sha256.slice(0, 16))}</p>
<section><h2>In short</h2>${agreement.toHtml(parts.summary)}</section><section>${agreement.toHtml(parts.clauses)}</section>
${std?.accepted && std.accepted.version === v.version ? `<p class="tm-meta">Accepted by ${e(name)} on ${e(date(std.accepted.accepted_at))}.</p>` : ''}</main><script src="/start.js" defer></script></body></html>`;
}

// /terms before the owner publishes an agreement: a plain page instead of a 404 from the landing footer.
const termsPending = () => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="dark"><title>Creator agreement | AI Distribution</title><link rel="stylesheet" href="${require('../../../backend/lib/portal-views').HUB_CSS}"></head>
<body class="terms"><main><div class="tm-top"><p class="tm-brand"><img src="/brand/mark-sm.svg" width="28" height="28" alt=""><span><b>AI Distribution</b><small>Creator Army</small></span></p></div><h1>Creator agreement</h1><p class="tm-meta">The terms are being finalised and will be published here.</p></main></body></html>`;

// The one strip above Home and Earnings: setup progress (Home only), what to do next, and one button. What to ask for is decided in onboarding.nudge.
function banner(s, hasCommission, base = '', home = false) {
  const n = s && onboarding.nudge(s, hasCommission, home);
  if (!n) return '';
  const req = s.items.filter(i => i.required);
  const progress = home ? `<b class="st-sl">${req.filter(i => i.done).length} of ${req.length} required</b>` : '';
  return `<div class="v-setup st-strip">${progress}<p>${e(n.text)}</p><a class="kb kb-p kb-s" href="${base}/hub/start?step=${n.key}">${e(n.cta)}</a></div>`;
}

module.exports = { startPage, agreementPage, printPage, termsPending, banner };
