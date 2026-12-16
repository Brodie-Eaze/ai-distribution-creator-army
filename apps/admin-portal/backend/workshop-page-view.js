// Workshops > Landing pages: a picture of every page, the Zoom session each one is for, and the default every creator link opens.
// Behind it: an uploaded page's values, and the built-in page's wording, form questions and show-up emails.
const { e, hidden, day, clock } = require('./console-shell');
const { said } = require('./console-views');
const { BASE } = require('../../../backend/lib/workshop-page');
const { TOKENS } = require('../../../backend/lib/page-words');
const SUB = [['/admin/workshops', 'Sessions'], [BASE, 'Landing pages']];
const tabs = on => `<nav class="ptabs" aria-label="Workshops sections">${SUB.map(([h, t]) => `<a href="${h}"${h === on ? ' class="on" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;

const when = w => `${e(day(w.starts_at))}, ${e(clock(w.starts_at))}`;
const picks = (d, p) => { const first = d.sessions[0]; return `<option value="">${first && !p?.typed ? `Next session, ${when(first)}` : 'Next session'}</option>${d.sessions.map(w => `<option value="${w.id}"${p?.pick === String(w.id) ? ' selected' : ''}>${when(w)}${w.title ? `, ${e(w.title)}` : ''}</option>`).join('')}`; };
const asks = (label, inner) => `<div class="kf2"><span class="kf2-l">${label}</span>${inner}</div>`;
const who = on => asks('Who opens this page', `<div class="kseg" role="radiogroup" aria-label="Who opens this page">${[['all', 'Every partner link'], ['some', 'Only links I choose']].map(([v, t]) => `<label><input type="radio" name="opens" value="${v}" required${v === on ? ' checked' : ''}><span>${t}</span></label>`).join('')}</div>`);
// The links that open this page, shown only while "Only links I choose" is picked (console.css).
const linkLine = (l, edit) => `<label class="lp-lk"><input type="checkbox" name="l_${l.id}"${l.on ? ' checked' : ''}${l.fixed || !edit ? ' disabled' : ''}><span><b>${e(l.creator)}</b><small>${e(l.name)} · ${e(l.path)}</small></span><em>${e([l.now, l.paused && 'Paused'].filter(Boolean).join('. '))}</em></label>`;
const linkPick = d => !d.links ? '' : `<div class="lp-links">${d.editLinks ? hidden('links_on', d.links.filter(l => l.on).map(l => l.id).join(',')) : ''}${d.links.length > 8 ? '<label class="v-srch"><input type="search" data-find="lp-lk" placeholder="Search creators and links" aria-label="Search creators and links" autocomplete="off"></label>' : ''}<div class="lp-lks" role="group" aria-label="Links that open this page">${d.links.map(l => linkLine(l, d.editLinks)).join('') || '<p class="v-more">No links yet.</p>'}</div></div>`;
const FILE = 'type="file" name="file" accept=".html,.htm,.zip,text/html,application/zip"';
// The same wide panel as Content: questions on the left, the page on the right, in the middle of the screen.
const upPanel = (d, csrf) => `<dialog id="lpNew" class="v-sheet lp-dlg" aria-label="Upload a page"><form class="kpanel" method="post" action="${BASE}/upload" enctype="multipart/form-data">${hidden('csrf', csrf)}<div class="kp-l"><div><input class="kp-ti" name="name" maxlength="120" required placeholder="Name this page" aria-label="Page name" autocomplete="off">
    ${asks('Which session is it for', `<select class="lp-sel" name="workshop_id" aria-label="Which session is it for">${picks(d)}</select>`)}${who('')}${linkPick(d)}
    <details class="wp-g lp-tags"><summary><span>Tags for the session</span></summary><div class="lp-tl">${[['Day', 'next_session_weekday'], ['Date', 'next_session_date_long'], ['Time', 'next_session_times'], ['Title', 'next_session_title']].map(([n, k]) => `<span>${n}</span><code>{{custom_values.${k}}}</code>`).join('')}</div></details></div>
    <div class="kp-a"><button class="kb kb-p" type="submit">Add page</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></div>
    <label class="lp-art lp-drop"><i>+</i><span data-file>Drop your page here</span><small>HTML file, or a ZIP with its pictures</small><input ${FILE} aria-label="Page file" required></label><button class="kp-x" type="button" data-close aria-label="Close">×</button></form></dialog>`;
function list(d, csrf, flash, edit) {
  const key = hidden('csrf', csrf), act = (action, label, id, cls = 'kb-t') => `<form class="inl" method="post" action="${BASE}/${action}">${key}${hidden('id', id)}<button class="kb ${cls} kb-s" type="submit">${label}</button></form>`;
  const tile = p => {
    return `<article class="lp" aria-label="${e(p.name)}"><div class="lp-im">${p.thumb ? `<iframe src="${e(p.thumb)}" title="${e(p.name)}" sandbox="allow-scripts" loading="lazy" tabindex="-1" aria-hidden="true"></iframe>` : ''}${p.url ? `<a href="${e(p.url)}" target="_blank" rel="noopener" aria-label="Open ${e(p.name)}"></a>` : ''}</div>
      <div class="lp-h"><h2>${e(p.name)}</h2>${p.isDefault ? '<span>Default</span>' : edit && p.id ? act('remove', 'Remove', p.id) : ''}</div>
      <form method="post" action="${BASE}/session">${key}${hidden('id', p.id)}<label class="lp-s">Session<select name="workshop_id" data-autosubmit${edit ? '' : ' disabled'}>${picks(d, p)}</select></label><noscript><button class="kb kb-g kb-s" type="submit">Save</button></noscript></form>
      <div class="lp-a">${p.id ? (p.html ? `<a class="kb kb-g kb-s" href="${BASE}/${p.id}">Edit</a>` : '') : `<a class="kb kb-g kb-s" href="${BASE}/edit">Edit</a>`}${p.session ? `<a class="kb kb-g kb-s" href="/admin/workshops/${p.session.id}/reschedule">Change date</a>` : ''}${edit && !p.isDefault ? act('default', 'Make default', p.id, 'kb-g') : ''}</div></article>`;
  };
  return `<section class="screen" id="s-wpage"><div class="wrap">${tabs(BASE)}<div class="ph"><div><h1>Landing pages</h1></div><div class="acts"><a class="kb kb-g" href="/admin/workshops?view=classic&amp;zoom=1">Pull in from Zoom</a>${edit ? '<button class="kb kb-p" type="button" data-open="lpNew">Upload a page</button>' : ''}</div></div>
${said(flash)}${d.sessions.length ? '' : '<p class="v-more">No session is taking sign-ups. Pull one in from Zoom.</p>'}<div class="lps">${d.pages.map(tile).join('')}</div>${edit ? upPanel(d, csrf) : ''}</div></section>`;
}
function values(d, csrf, flash, edit) {
  const off = edit ? '' : ' disabled', again = cls => `<label class="${cls}">${d.waiting ? 'Upload it again' : 'Replace page'}<input ${FILE} form="lpFile" data-autosubmit></label>`;
  const act = (action, label, cls) => `<form class="inl" method="post" action="${BASE}/${action}">${hidden('csrf', csrf)}${hidden('id', d.id)}${d.waiting ? hidden('version', d.waiting.version) : ''}${action === 'default' ? hidden('anyway', 'on') : ''}<button class="kb ${cls}" type="submit">${label}</button></form>`;
  const lacks = (title, list, acts) => `<h2 class="v-h2"><span class="v-t">${title}</span></h2><div class="v-list">${list.map(p => `<div class="v-row wp-row"><span class="m">${p.endsWith('/') ? 'Folder' : /\.\w+$/.test(p) ? 'File' : 'Page'}</span><span>${e(p)}</span><span class="wp-act"></span></div>`).join('')}</div>${acts ? `<div class="v-acts lp-a">${acts}</div>` : ''}`;
  const field = x => `${hidden('r_' + x.id, x.rev)}<label class="kf2"><span class="kf2-l">${e(x.name)}</span><textarea class="kp-cp" name="v_${x.id}" rows="${x.value.length > 60 ? 3 : 1}" placeholder="Not filled in"${off}>${e(x.value)}</textarea></label>`;
  // Text the page came with. Lines that name a day, date or time come first; nothing is filled in until the owner puts it there.
  const put = edit ? `<span class="lp-ins">${TOKENS.map(t => `<button type="button" data-ins="${t.token}">${t.label}</button>`).join('')}</span>` : '';
  const line = w => `<div class="lp-w"><div class="lp-wh"><span class="kf2-l">${w.where || 'Text'}</span>${put}</div><textarea class="kp-cp" name="t_${w.i}" rows="${Math.min(6, Math.ceil(w.text.length / 60) || 1)}" aria-label="${w.where || 'Text'}"${off}>${e(w.text)}</textarea></div>`;
  const timed = d.words.filter(w => w.session || w.dated), rest = d.words.filter(w => !w.session && !w.dated);
  const fold = (t, list, open) => list.length ? `<details class="wp-g lp-ws"${open ? ' open' : ''}><summary><span>${t}</span><span class="m">${list.length}</span></summary>${list.map(line).join('')}</details>` : '';
  const text = `${hidden('shown', d.shown)}${fold('Dates and times on the page', timed, true)}${fold('Change the wording', rest, false)}`;
  return `<section class="screen" id="s-wpage"><div class="wrap">${tabs(BASE)}${said(flash)}
<div class="kpanel"><form class="kp-l" method="post" action="${BASE}/values">${hidden('csrf', csrf)}${hidden('id', d.id)}<div><h1 class="lp-nm"><input class="kp-ti" name="name" value="${e(d.name)}" maxlength="120" required aria-label="Page name" autocomplete="off"${off}></h1>
    ${asks('Session', `<select class="lp-sel" name="workshop_id" aria-label="Session"${off}>${picks(d, d)}</select>`)}${edit ? who(d.isDefault ? 'all' : 'some') + linkPick(d) : ''}${d.list.map(field).join('')}${text}</div>
    <div class="kp-a">${edit ? '<button class="kb kb-p" type="submit">Save</button>' : ''}${d.session ? `<a class="kb kb-g" href="/admin/workshops/${d.session.id}/reschedule">Change date</a>` : ''}<a class="kb kb-g" href="${e(d.url)}" target="_blank" rel="noopener">Open the page</a></div></form>
  <div class="lp-art"><iframe src="${e(d.thumb)}" title="${e(d.name)}" sandbox="allow-scripts" tabindex="-1" aria-hidden="true"></iframe>${edit ? again('kp-swap') : ''}</div><a class="kp-x" href="${BASE}" aria-label="Close">×</a></div>
${edit ? `<form id="lpFile" method="post" action="${BASE}/upload" enctype="multipart/form-data">${hidden('csrf', csrf)}${hidden('id', d.id)}</form>` : ''}
${d.waiting ? lacks('Your new page is not live yet. These are missing', d.waiting.gaps, edit ? `${again('kb kb-p lp-up')}${act('use', 'Go live without them', 'kb-t')}` : '') : d.gaps.length ? lacks('Missing from this page', d.gaps, edit && !d.isDefault ? act('default', 'Make default anyway', 'kb-g') : '') : ''}</div></section>`;
}
function page(d, csrf, flash, edit) {
  const key = hidden('csrf', csrf), off = edit ? '' : ' disabled';
  const button = (action, label, cls = 'kb-g', extra = '') => `<form class="inl" method="post" action="${BASE}/${action}">${key}${extra}<button class="kb ${cls} kb-s" type="submit"${off}>${e(label)}</button></form>`;
  const row = (name, value, act = '') => `<div class="v-row wp-row"><span class="m">${name}</span><span>${value}</span><span class="wp-act">${act}</span></div>`;
  const s = d.session, at = x => `${e(day(x.starts_at))}, ${e(clock(x.starts_at))}`;
  const emails = d.emails, mailLine = !emails.on ? (d.mail ? 'Off' : 'Off. No email service is connected, so nobody would get these.') : !s ? 'On. Waiting for a Zoom session.' : !d.mail ? 'On, but no email service is connected, so nothing sends yet.' : 'On';
  const state = `<div class="v-list">${row('Creator links open', d.master ? `${e(d.master.name)}` : 'This page', d.master ? button('default', 'Use this page', 'kb-p') : '')}
    ${row('Next session', s ? at(s) + (s.registration_open ? '' : '. Sign-up is closed.') : d.dated ? `${at(d.dated)}. This is only a date, so nobody gets a Zoom link or reminders.` : 'None', s ? '' : '<a class="kb kb-g kb-s" href="/admin/workshops?view=classic">Add a Zoom session</a>')}
    ${row('Show-up emails', mailLine, emails.on ? button('emails/off', 'Turn off') : d.mail ? button('emails/on', 'Turn on', 'kb-p') : '<a class="kb kb-g kb-s" href="/admin/connectors/integrations">Connect email</a>')}</div>`;
  const input = f => `<label class="v-fld">${e(f.label)}${f.list ? '<small>One per line.</small>' : ''}${f.long ? `<textarea name="${f.key}" rows="${Math.min(10, Math.max(2, f.value.split('\n').length + (f.list ? 0 : Math.floor(f.value.length / 90))))}" maxlength="1000"${off}>${e(f.value)}</textarea>` : `<input name="${f.key}" value="${e(f.value)}" maxlength="1000"${off}>`}</label>`;
  const words = `<h2 class="v-h2" id="words"><span class="v-t">Wording</span></h2><p class="v-more">Put *stars* around words to highlight them.</p><form class="wp-form" method="post" action="${BASE}/copy">${key}${hidden('rev', d.rev)}
    ${d.groups.map((g, i) => `<details class="wp-g"${i ? '' : ' open'}><summary><span>${e(g.name)}</span><span class="m">${g.changed ? `${g.changed} changed` : ''}</span></summary><div class="wp-in">${g.fields.map(input).join('')}</div></details>`).join('')}
    ${edit ? '<div class="wp-save"><button class="kb kb-p" type="submit">Save page</button></div>' : ''}</form>
    ${edit && d.groups.some(g => g.changed) ? `<div class="wp-back"><span class="m">Put the original words back in</span>${d.groups.filter(g => g.changed).map(g => button('reset', g.name, 'kb-g', hidden('rev', d.rev) + hidden('group', g.name))).join('')}</div>` : ''}`;
  const sheet = (id, title, body, action) => `<dialog id="${id}" class="v-sheet" aria-labelledby="${id}T"><form class="v-sh" method="post" action="${BASE}/${action}"><button class="kp-x" type="button" data-close aria-label="Close">×</button><h2 id="${id}T" class="v-sh-h">${title}</h2>${key}${body}<div class="v-acts"><button class="kb kb-p" type="submit">Save</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>`;
  const asks = q => `<label class="v-fld">Question<input name="name" maxlength="120" required value="${e(q?.name || '')}"></label>${q ? '' : `<label class="v-fld">How they answer<select name="data_type">${Object.entries(d.types).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>`}
    ${!q || q.options.length ? `<label class="v-fld${q ? '' : ' wp-ch'}">Choices, one per line<textarea name="options" rows="4">${e((q?.options || []).join('\n'))}</textarea></label>` : ''}<label class="st-chk"><input type="checkbox" name="required"${q?.required ? ' checked' : ''}> They must answer</label>`;
  const form = `<h2 class="v-h2" id="form"><span class="v-t">Form questions</span>${edit ? '<button class="kb kb-g kb-s" type="button" data-open="wpNew">Add a question</button>' : ''}</h2><div class="v-list">
    ${['First name', 'Last name', 'Email', 'Mobile'].map(x => row(x, 'Always asked')).join('')}
    ${d.questions.map((q, i) => row(e(q.name), `${d.types[q.data_type] || ''}${q.required ? ', required' : ''}`, edit ? `${i ? button('question/up', 'Move up', 'kb-t', hidden('id', q.id)) : ''}<button class="kb kb-g kb-s" type="button" data-open="wpQ${q.id}">Edit</button>${button('question/remove', 'Remove', 'kb-t', hidden('id', q.id))}` : '')).join('')}</div>
    ${edit ? sheet('wpNew', 'Add a question', asks(), 'question') + d.questions.map(q => sheet('wpQ' + q.id, 'Edit question', hidden('id', q.id) + asks(q), 'question')).join('') : ''}`;
  const msgs = `<h2 class="v-h2" id="emails"><span class="v-t">Show-up emails</span>${emails.id ? `<a class="v-link" href="/admin/workflows/${emails.id}">Open the full sequence</a>` : ''}</h2><div class="v-list">
    ${emails.list.map(m => row(`${m.when}${m.text ? ', by text' : ''}`, e(m.template ? 'Uses a saved template' : m.subject || m.body) + (m.text && !d.texts ? '<small class="wp-ans">Not sent. No text service is connected.</small>' : ''), edit ? `<button class="kb kb-g kb-s" type="button" data-open="wpM_${m.id}">Edit</button>` : '')).join('')}</div>
    ${edit ? emails.list.map(m => sheet('wpM_' + m.id, m.when, `${hidden('step', m.id)}${m.text ? '' : `<label class="v-fld">Subject<input name="subject" maxlength="200" required value="${e(m.subject)}"></label>`}<label class="v-fld">Message<textarea name="body" rows="9" required>${e(m.body)}</textarea><small>You can use {{first_name}}, {{workshop_title}}, {{workshop_start}} and {{${/^(?:thanks|missed)$/.test(m.id) ? 'replay_url' : 'join_url'}}}.</small></label>`, 'message')).join('') : ''}`;
  return `<section class="screen" id="s-wpage"><div class="wrap">${tabs(BASE)}<div class="ph"><div><h1>Are you our next AI millionaire?</h1></div><div class="acts"><a class="kb kb-g" href="/w" target="_blank" rel="noopener">Open the page</a></div></div>
${said(flash)}${state}${words}${form}${msgs}</div></section>`;
}
module.exports = page; Object.assign(module.exports, { tabs, list, values });
