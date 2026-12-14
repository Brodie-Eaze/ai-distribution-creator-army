// Settings, Team, My profile and the join pages for the redesigned console. Markup and class names follow docs/comp/console-comp.html.
// Data arrives ready from team.js and console-settings.js. Staff emails only appear on pages that need Settings access.
const { json, ago, e, hidden, st, plural } = require('./console-shell');
const longDay = d => new Date(d).toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', year: 'numeric' });
const team = require('../../../backend/lib/team');

const TABS = [['settings', '/admin/settings', 'Settings'], ['team', '/admin/team', 'Team'], ['connections', '/admin/connectors/integrations', 'Connections'], ['workflows', '/admin/workflows', 'Workflows']];
const tabs = on => `<nav class="ptabs" aria-label="Settings sections">${TABS.map(([k, h, t]) => `<a href="${h}"${k === on ? ' class="on" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
const said = text => text ? `<p class="v-said" role="status"><span>${e(text)}</span></p>` : '';
const GOOGLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"/></svg>';
const sw = (name, on, label, extra = '') => `<input class="sw" type="checkbox" role="switch" name="${e(name)}" aria-label="${e(label)}" aria-checked="${on ? 'true' : 'false'}"${on ? ' checked' : ''}${extra}>`;
const usd = c => '$' + new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(c / 100);

// ---- Settings
function settingsPage(d, { csrf, flash, google }) {
  const [c, ...later] = d.commission, row = (label, hint, control) => `<label class="st-r"><span><b>${e(label)}</b>${hint ? `<small>${e(hint)}</small>` : ''}</span>${control}</label>`;
  const input = (name, value, label, extra = '') => `<input class="st-in" name="${name}" value="${e(value)}" aria-label="${e(label)}" autocomplete="off"${extra}>`;
  const zones = team.ZONES.map(([z, l]) => `<option value="${e(z)}"${z === d.timezone ? ' selected' : ''}>${e(l)}</option>`).join('');
  const body = `<section class="screen" id="s-settings"><div class="wrap">${tabs('settings')}
  <div class="ph"><div><h1>Settings</h1></div></div>
  <p class="v-said" id="stSaid" role="status"${flash ? '' : ' hidden'}>${flash ? `<span>${e(flash)}</span>` : ''}</p>
  ${google ? '' : '<p class="v-said" role="status"><span>Google sign-in is not set up yet, so no one can join your team. <a class="lnk" href="/admin/connectors/integrations">Connect Google sign-in</a></span></p>'}
  <form id="stF" novalidate data-save="/admin/settings/save">
  <section class="st-sec"><div class="st-h"><h2>Business</h2></div><div class="st-b">
    ${row('Business name', '', input('business_name', d.business_name, 'Business name', ' maxlength="200"'))}
    ${row('Program name', '', input('program_name', d.program_name, 'Program name', ' maxlength="80" placeholder="Creator Army"'))}
    ${row('Time zone', '', `<select class="st-in" name="timezone" aria-label="Time zone">${zones}</select>`)}
    ${row('Currency', '', '<span class="st-q">AUD</span>')}
    ${row('Interview booking link', '', input('interview_url', d.interview_url, 'Interview booking link', ' type="url" inputmode="url" placeholder="https://"'))}
  </div></section>
  <section class="st-sec" id="commission"><div class="st-h"><h2>Commission</h2><button class="kb kb-g kb-s" type="button" data-open="cmSheet">Change commission</button></div><div class="st-b">
    <div class="st-r"><span><b>Rate</b></span><span class="st-q">${e(c.percent)}% of net</span></div>
    <div class="st-r"><span><b>Credit window</b></span><span class="st-q">${plural(c.windowDays, 'day')}</span></div>
    <div class="st-r"><span><b>Hold</b></span><span class="st-q">${plural(c.holdDays, 'day')}</span></div>
    <div class="st-r"><span><b>In force since</b></span><span class="st-q">${+new Date(c.from) <= 0 ? 'The start' : e(longDay(c.from))} · version ${e(c.version)}</span></div>
    ${later.map(t => `<div class="st-r"><span><b>From ${e(longDay(t.from))}</b></span><span class="st-q">${e(t.percent)}% · ${plural(t.windowDays, 'day')} window · ${plural(t.holdDays, 'day')} hold · version ${e(t.version)}</span></div>`).join('')}${later.length ? '<p class="v-shnote">A scheduled day cannot take a second version. To undo one, publish the old values from a later day.</p>' : ''}
    <div class="st-r"><span><b>New partner price</b></span><span class="st-q">${e(usd(d.seatPriceCents))} AUD</span></div>
  </div></section>
  <section class="st-sec" id="apply"><div class="st-h"><h2>Apply form</h2></div><div class="st-b">
    <div id="stQ"></div><button class="kb kb-g kb-s st-add" type="button" data-qadd>Add a question</button>
  </div></section>
  <section class="st-sec"><div class="st-h"><h2>Notifications</h2></div><div class="st-b">
    ${row('Send alerts to', 'Alerts do not send until this is set.', input('owner_notify_email', d.owner_notify_email, 'Send alerts to', ' type="email" inputmode="email" placeholder="you@yourcompany.com"'))}
    <label class="st-r"><span><b>Email me when someone applies</b></span>${sw('notify_applications', d.notify.applications, 'Email me when someone applies')}</label>
    <label class="st-r"><span><b>Email me when a payout is requested</b></span>${sw('notify_payouts', d.notify.payouts, 'Email me when a payout is requested')}</label>
    <label class="st-r"><span><b>Email me when a connection fails</b></span>${sw('notify_connections', d.notify.connections, 'Email me when a connection fails')}</label>
  </div></section>
  <section class="st-sec" id="ghl"><div class="st-h"><h2>GoHighLevel</h2></div><div class="st-b">
    ${d.ghl.hookAuth === 'require' ? `<p class="v-said" role="status"><span>GoHighLevel sign-ups sent without the X-GHL-Secret header are held in Queues until you credit them. A wrong header is refused.</span></p>` : '<p class="v-said" role="status"><span>GoHighLevel sign-ups sent without the X-GHL-Secret header are credited straight away.</span></p>'}
    ${row('Sign-up hook check', '', `<select class="st-in" name="ghl_registered_auth" aria-label="Sign-up hook check"><option value="require"${d.ghl.hookAuth === 'require' ? ' selected' : ''}>Hold sign-ups without the header for review</option><option value="open"${d.ghl.hookAuth === 'open' ? ' selected' : ''}>Credit sign-ups without the header</option></select>`)}
    <label class="st-r"><span><b>Send applications, approvals and sign-ups to GoHighLevel</b></span>${sw('ghl_relays', d.ghl.relays, 'Send applications, approvals and sign-ups to GoHighLevel')}</label>
  </div></section>
  </form>
  <dialog id="cmSheet" class="v-sheet" aria-labelledby="cmT"><form class="v-sh" method="post" action="/admin/settings/commission"><input type="hidden" name="csrf" value="${e(csrf)}"><button class="kp-x" type="button" data-close aria-label="Close">×</button><p class="v-k">Commission</p><h2 id="cmT">New commission terms</h2>
    <label class="v-fld">Rate, percent of net<input name="rate" inputmode="decimal" maxlength="5" required value="${e(c.percent)}"></label><label class="v-fld">Credit window, days<input name="window_days" inputmode="numeric" maxlength="3" required value="${e(c.windowDays)}"></label>
    <label class="v-fld">Hold, days<input name="hold_days" inputmode="numeric" maxlength="3" required value="${e(c.holdDays)}"></label><label class="v-fld">Starts<input type="date" name="starts" required min="${new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' })}"></label>
    <label class="v-fld">Reason<input name="reason" maxlength="300" required autocomplete="off"></label><p class="v-shnote">Sales before the start keep the terms they were made under. A raise can start today. A lower rate, a longer hold or a shorter window starts ${e(d.cutFrom)} or later, the notice the creator agreement promises. Publish a new creator agreement if the rate or hold changes.</p>
    <div class="v-acts"><button class="kb kb-p" type="submit">Save new terms</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>
  <section class="st-sec" id="more"><div class="st-h"><h2>Agreement and emails</h2></div><div class="st-b">
    <a class="st-r" href="/admin/agreement"><span><b>Creator agreement</b></span><span class="chev">›</span></a>
    <a class="st-r" href="/admin/emails"><span><b>System emails</b></span><span class="chev">›</span></a>
  </div></section>
  <div class="st-bar" id="stBar" role="region" aria-label="Unsaved changes" hidden><span>You have unsaved changes</span><button class="kb kb-t kb-s" type="button" data-stx>Discard</button><button class="kb kb-p kb-s" type="button" data-stok>Save changes</button></div>
  <script type="application/json" id="cx-settings">${json({ questions: d.questions, csrf })}</script>
</div></section>`;
  return body;
}

// ---- Team
const STATUS = { active: 'Active', invited: 'Invited', deactivated: 'Deactivated' };
const lastSeen = r => r.status === 'invited' ? 'Not yet' : r.lastActive ? ago(r.lastActive) + ' ago' : 'Not yet';
function teamRow(r, me) {
  const who = r.status === 'invited' ? `<b>${e(r.email)}</b><small>Not joined yet</small>` : `<b>${e(r.name || r.email)}${r.id === me ? '<em>you</em>' : ''}</b>${r.name ? `<small>${e(r.email)}</small>` : ''}`;
  const photo = r.photo ? `<span class="v-av" aria-hidden="true"${st({ 'background-image': `url(${r.photo})` })}></span>` : '';
  const off = r.status === 'deactivated', roles = [...Object.entries(team.ROLES), ...(r.role === 'custom' ? [['custom', { label: 'Custom' }]] : [])];
  const B = (k, l) => `<button class="tm-b" type="button" role="menuitem" data-ta="${k}">${l}</button>`;
  const menu = r.id === me ? B('me', 'My profile') : off ? B('on', 'Reactivate') : (r.status === 'invited' ? B('resend', 'Resend invite') + B('copy', 'Copy invite link') : '') + B('edit', 'Edit access') + B('off', 'Deactivate');
  const label = r.name || r.email;
  return `<div class="tm-row${off ? ' off' : ''}" data-tm="${e(r.id)}" data-st="${r.status}" data-q="${e((r.name + ' ' + r.email + ' ' + r.role).toLowerCase())}"><div class="tm-who">${photo}<span>${who}</span></div>
<span class="tm-rw"><select class="tm-rsel" data-trole aria-label="Role for ${e(label)}"${r.id === me || off ? ' disabled' : ''}>${roles.map(([k, v]) => `<option value="${k}"${k === r.role ? ' selected' : ''}${k === 'custom' ? ' disabled' : ''}>${e(v.label)}</option>`).join('')}</select></span>
<span class="tm-st ${r.status === 'deactivated' ? 'off' : r.status}"><i></i><span>${STATUS[r.status]}${r.status === 'invited' && r.lastInvited ? `<small>sent ${ago(r.lastInvited)} ago</small>` : ''}</span></span><span class="tm-last">${e(lastSeen(r))}</span>
<div class="tm-act"><button class="tm-more" type="button" data-ta="menu" aria-haspopup="menu" aria-expanded="false" aria-label="Actions for ${e(label)}">⋯</button><div class="tm-menu" role="menu" hidden>${menu}</div></div></div>`;
}
function teamPage(d, { csrf, flash, who, google }) {
  const rowsHtml = d.staff.map(r => teamRow(r, who.staffId)).join('');
  const owner = who.staffId ? '' : `<div class="tm-row" data-tm="owner" data-st="active" data-q="owner password sign in"><div class="tm-who"><span><b>Owner<em>you</em></b><small>Signs in with the owner password</small></span></div><span class="tm-rw"><select class="tm-rsel" aria-label="Role for the owner password" disabled><option>Owner</option></select></span><span class="tm-st active"><i></i><span>Active</span></span><span class="tm-last">Now</span><div class="tm-act"></div></div>`;
  const count = k => d.staff.filter(r => r.status === k).length + (k === 'active' && !who.staffId ? 1 : 0);
  const roles = Object.entries(team.ROLES).filter(([k]) => k !== 'owner' || who.role === 'owner');
  const body = `<section class="screen" id="s-team"><div class="wrap">${tabs('team')}
  <div class="ph"><div><h1>Team</h1></div>
    <div class="acts"><button class="kb kb-p" type="button" data-tminv>Invite people</button></div></div>
  <p class="v-said" id="tmSaid" role="status"${flash ? '' : ' hidden'}>${flash ? `<span>${e(flash)}</span>` : ''}</p>
  ${google ? '' : '<p class="v-said" role="status"><span>Google sign-in is not set up yet, so invited people cannot join. <a class="lnk" href="/admin/connectors/integrations">Connect Google sign-in</a></span></p>'}
  <p class="tm-domL">People sign in with Google on <b id="tmDomV">${e(d.domain || 'no domain yet')}</b><span aria-hidden="true">·</span><button class="tm-lk" type="button" data-domed>${d.domain ? 'Change' : 'Set it'}</button><span id="tmDomE" hidden><input id="tmDom" value="${e(d.domain)}" spellcheck="false" aria-label="Work domain" placeholder="yourcompany.com"><button class="kb kb-p kb-s" type="button" data-domok>Save</button><button class="kb kb-t kb-s" type="button" data-domx>Cancel</button></span></p>
  <div class="tm-tools"><input id="tmQ" type="search" placeholder="Search team" aria-label="Search team" autocomplete="off"><div class="tm-fc" id="tmN" role="group" aria-label="Filter by status">${[['active', 'active'], ['invited', 'invited'], ['deactivated', 'deactivated']].map(([k, l]) => `<button type="button" data-tf="${k}" aria-pressed="false">${count(k)} ${l}</button>`).join('')}</div></div>
  <div class="tm-head" aria-hidden="true"><span>Person</span><span>Role</span><span>Status</span><span>Last active</span><span></span></div>
  <div id="tmList">${owner}${rowsHtml}</div><p class="tm-none" id="tmNone" hidden>No one on the team matches.</p>
</div></section>
<dialog id="tmInv" class="v-sheet" aria-labelledby="tmInvT"><form class="v-sh" id="tmInvF" novalidate>
  <button class="kp-x" type="button" data-close aria-label="Close">×</button>
  <h2 id="tmInvT">Invite people</h2>
  <p class="v-shsub">Add work emails. Paste a list to add many at once.</p>
  <p class="tm-lab" id="tmChipL">Work emails</p>
  <div class="tm-chips" id="tmChips"><input id="tmChipIn" inputmode="email" autocomplete="off" spellcheck="false" aria-labelledby="tmChipL"></div>
  <p class="tm-hint">Press Enter or paste a list</p><p class="tm-bad" id="tmBad" role="status" hidden></p>
  <p class="tm-lab">Role</p><div id="tmRoles" role="radiogroup" aria-label="Role">${roles.map(([k, v]) => `<label class="tm-ro"><input type="radio" name="role" value="${k}"${k === 'member' ? ' checked' : ''}><span><b>${e(v.label)}</b><small>${e(v.blurb)}</small></span></label>`).join('')}</div>
  <p class="tm-gl" id="tmG">${GOOGLE}<span>${d.domain ? `They join with Google on <b>${e(d.domain)}</b>. No password to set.` : 'Set your work domain first, then invite people.'}</span></p>
  <a class="tm-prev" href="/admin/team/preview" target="_blank" rel="noopener">Preview what they see</a>
  <div class="v-acts"><button class="kb kb-p" type="submit" id="tmSend" disabled>Send invites</button><button class="kb kb-t" type="button" data-close>Cancel</button></div>
</form></dialog>
<dialog id="tmEd" class="v-sheet" aria-labelledby="tmEdT"><form class="v-sh" id="tmEdF" novalidate>
  <button class="kp-x" type="button" data-close aria-label="Close">×</button>
  <p class="v-k">Edit access</p>
  <h2 id="tmEdT" class="tm-edh"></h2>
  <p class="v-shsub" id="tmEdS"></p>
  <p class="tm-lab">Role</p><div id="tmEdR"></div>
  <p class="tm-lab">What they can do</p><div id="tmEdG"></div>
  <p class="tm-sens"><i class="pd"></i><span>Record payouts is sensitive. It marks creator commission as paid, so give it only to people who move the money.</span></p>
  <div class="v-acts"><button class="kb kb-p" type="submit">Save changes</button><button class="kb kb-t" type="button" data-close>Cancel</button></div>
</form></dialog>
<script type="application/json" id="cx-team">${json({ csrf, areas: team.AREAS, roles: Object.fromEntries(Object.entries(team.ROLES).map(([k, v]) => [k, v.blurb])), labels: Object.fromEntries(Object.entries(team.ROLES).map(([k, v]) => [k, v.label])),
    presets: Object.fromEntries(Object.keys(team.ROLES).map(k => [k, team.preset(k)])), staff: Object.fromEntries(d.staff.map(r => [r.id, { name: r.name, email: r.email, role: r.role, status: r.status, perms: r.perms }])), domain: d.domain, you: who.staffId, owner: who.role === 'owner' })}</script>`;
  return body;
}

// ---- The profile form, shared by My profile and the join step
const notifyOn = (p, k) => p.notify ? !!p.notify[k] : true;
function profileForm(r, { action, csrf, submit, back = '' }) {
  const p = r.profile || {}, zone = p.tz || team.ZONES[0][0];
  const img = r.photo ? `<span class="pf-img" id="pfImg"${st({ 'background-image': `url(${r.photo})` })}></span>` : '<span class="pf-img" id="pfImg">Photo</span>';
  return `<form id="pfMe" method="post" action="${action}" enctype="multipart/form-data" novalidate>${hidden('csrf', csrf)}
  <div class="pf-ph">${img}<label class="kb kb-g pf-up">${r.photo ? 'Change photo' : 'Upload photo'}<input class="vh" type="file" name="photo" accept="image/png,image/jpeg,image/webp" id="pfFile"></label><span class="pf-note" id="pfNote"></span></div>
  <div class="pf-g"><label class="v-fld">First name<input name="first_name" value="${e(p.first_name || '')}" autocomplete="given-name" maxlength="60"></label><label class="v-fld">Last name<input name="last_name" value="${e(p.last_name || '')}" autocomplete="family-name" maxlength="60"></label>
  <label class="v-fld">Work email<input value="${e(r.email)}" readonly><small>From your Google account</small></label><label class="v-fld">Phone<input name="phone" type="tel" value="${e(p.phone || '')}" autocomplete="tel" maxlength="30"></label>
  <label class="v-fld">Job title<input name="job_title" value="${e(p.job_title || '')}" autocomplete="organization-title" maxlength="80"></label>
  <label class="v-fld">Time zone<select name="tz">${team.ZONES.map(([z, l]) => `<option value="${e(z)}"${z === zone ? ' selected' : ''}>${e(l)}</option>`).join('')}</select></label>
  <label class="v-fld pf-w">Email signature<textarea name="signature" rows="3" maxlength="500">${e(p.signature || '')}</textarea></label></div>
  <p class="pf-h">Tell me about</p><div class="pf-n">${team.NOTIFY.map(([k, l]) => `<label><span>${e(l)}</span>${sw('notify_' + k, notifyOn(p, k), l)}</label>`).join('')}</div>
  <div class="v-acts"><button class="kb kb-p" type="submit">${e(submit)}</button>${back}</div></form>`;
}
function profilePage(r, { csrf, flash }) {
  return `<section class="screen" id="s-profile"><div class="wrap">${tabs('')}
  <div class="ph"><div><h1>My profile</h1></div></div>
  ${flash ? said(flash) : '<p class="v-said" role="status" hidden></p>'}
  ${r ? profileForm(r, { action: '/admin/team/profile', csrf, submit: 'Save profile' }) : '<p class="tm-none">You sign in with the owner password, so there is no profile to edit. Invite yourself as an Owner in Team to get one.</p>'}
</div></section>`;
}

// ---- Join pages. Standalone: the person has no console session yet.
const MARK = '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="12.6" r="5.4" fill="#ff3d77"/><circle cx="17.4" cy="24" r="5.4" fill="#fafafa"/><circle cx="30.6" cy="24" r="5.4" fill="#fafafa"/><circle cx="10.8" cy="35.4" r="5.4" fill="#fafafa" fill-opacity="0.55"/><circle cx="24" cy="35.4" r="5.4" fill="#fafafa" fill-opacity="0.55"/><circle cx="37.2" cy="35.4" r="5.4" fill="#fafafa" fill-opacity="0.55"/></svg>';
function joinShell(title, inner, assets) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="color-scheme" content="dark"><title>${e(title)} | AI Distribution</title>
<link rel="icon" href="/brand/favicon.svg" type="image/svg+xml"><meta name="theme-color" content="#000000"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&amp;display=block"><link rel="stylesheet" href="${assets.css}"></head>
<body class="cx"><section class="screen" id="s-join"><div class="jn">${inner}</div></section><script src="${assets.js}" defer></script></body></html>`;
}
function joinInvite({ program, email, role, domain, google, token, preview }, assets) {
  const go = google ? `<a class="kb kb-p jn-go" href="/join/${e(token)}/google">Continue with Google</a>` : '<p class="jn-s">Google sign-in is not set up yet. Ask the owner to connect it, then open this link again.</p>';
  return joinShell("You're invited", `<span class="jn-mk">${MARK}</span><p class="v-k">Step 1 of 3</p><h1>You're invited to AI Distribution · ${e(program)}</h1>
<p class="jn-s">You've been invited to join as ${e(team.ROLES[role]?.label || 'a team member')}. Sign in with the Google work account for <b>${e(email)}</b>.</p>${preview ? '' : go}
<p class="jn-f">Only ${e(domain || 'work')} accounts can join.${preview ? ' This is a preview, so nothing is sent and your team does not change.' : ''}</p>`, assets);
}
const joinGone = (why, assets) => joinShell('Invite', `<span class="jn-mk">${MARK}</span><h1>${e(why)}</h1><p class="jn-s">Ask the owner to send you a new invite.</p>`, assets);
function joinProfile(r, csrf, assets) {
  return joinShell('Set up your profile', `<p class="v-k jn-k0">Step 2 of 3</p><h1>Set up your profile</h1><p class="jn-s">This is how the team sees you.</p><div class="jn-form">${profileForm(r, { action: '/join/profile', csrf, submit: 'Continue' })}</div>`, assets);
}
function joinDone(name, assets) {
  return joinShell("You're in", `<span class="jn-mk">${MARK}</span><p class="v-k">Step 3 of 3</p><h1>You're in</h1><p class="jn-s">Welcome${name ? ', ' + e(name) : ''}. Your profile is set up and you can start with Home.</p><div class="v-acts"><a class="kb kb-p" href="/admin">Go to Home</a></div>`, assets);
}

module.exports = { teamRow, settingsPage, teamPage, profilePage, joinInvite, joinGone, joinProfile, joinDone, tabs, sw };
