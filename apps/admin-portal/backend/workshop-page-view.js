// Workshops > Landing page: the page every creator link opens, its wording, its form questions and the emails that get people to show up.
const { e, hidden, day, clock } = require('./console-shell');
const { said } = require('./console-views');
const { BASE } = require('../../../backend/lib/workshop-page');
const SUB = [['/admin/workshops', 'Sessions'], [BASE, 'Landing page'], ['/admin/funnels', 'Funnels'], ['/admin/html-pages', 'HTML pages']];
const tabs = on => `<nav class="ptabs" aria-label="Workshops sections">${SUB.map(([h, t]) => `<a href="${h}"${h === on ? ' class="on" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;

function page(d, csrf, flash, edit) {
  const key = hidden('csrf', csrf), off = edit ? '' : ' disabled';
  const button = (action, label, cls = 'kb-g', extra = '') => `<form class="inl" method="post" action="${BASE}/${action}">${key}${extra}<button class="kb ${cls} kb-s" type="submit"${off}>${e(label)}</button></form>`;
  const row = (name, value, act = '') => `<div class="v-row wp-row"><span class="m">${name}</span><span>${value}</span><span class="wp-act">${act}</span></div>`;
  const s = d.session, at = x => `${e(day(x.starts_at))}, ${e(clock(x.starts_at))}`;
  const emails = d.emails, mailLine = !emails.on ? (d.mail ? 'Off' : 'Off. No email service is connected, so nobody would get these.') : !s ? 'On. Waiting for a Zoom session.' : !d.mail ? 'On, but no email service is connected, so nothing sends yet.' : 'On';
  const state = `<div class="v-list">${row('Creator links open', d.master ? `${e(d.master.name)}` : 'This page', d.master ? button('use', 'Use this page', 'kb-p') : '')}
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
  return `<section class="screen" id="s-wpage"><div class="wrap">${tabs(BASE)}<div class="ph"><div><h1>Landing page</h1></div><div class="acts"><a class="kb kb-g" href="/w" target="_blank" rel="noopener">Open the page</a></div></div>
${said(flash)}${state}${words}${form}${msgs}</div></section>`;
}
module.exports = page; module.exports.tabs = tabs;
