// Creator plans in the console: the Plan tab on a creator's profile, the drafts waiting for a decision, and the page that decides one.
const { e, hidden, av, day, dm, ago } = require('./console-shell');
const { said } = require('./console-views');
const { PLATFORMS, PNAME } = require('../../../backend/lib/content');
const { STATE, overdue, VIEWS, filesOf } = require('../../../backend/lib/plans');

const { gallery } = require('../../creator-portal/backend/send-sheet');
const { withAd, copyText } = require('../../creator-portal/backend/portal-data');

const dueText = d => d ? `Due ${dm(d + 'T12:00:00+10:00')}` : '';
const post = (path, csrf, inner, cls = '') => `<form${cls ? ` class="${cls}"` : ''} action="${path}" method="post">${hidden('csrf', csrf)}${inner}</form>`;

function tab(c, items, kit, csrf, can) {
  const id = c.id, unsent = items.filter(i => !i.sent_at).length;
  const sheet = i => {
    const key = i ? i.id : 'new', kits = [{ id: '', title: 'None' }, ...kit];
    const opt = (v, t, on) => `<option value="${e(v)}"${on ? ' selected' : ''}>${e(t)}</option>`;
    return `<dialog class="v-sheet" id="sh-plan-${key}" aria-label="${i ? 'Edit plan item' : 'Add to plan'}"><form class="v-sh" method="post" action="/admin/creators/${id}/plan/${i ? i.id + '/save' : 'add'}"><button class="kp-x" type="button" data-close aria-label="Close">×</button><p class="v-k">${i ? 'Edit plan item' : 'Add to plan'}</p>${hidden('csrf', csrf)}
<label class="v-fld">Title<input name="title" value="${e(i?.title || '')}" maxlength="140" required></label>
<label class="v-fld">Brief<textarea name="brief" rows="8" maxlength="4000" required>${e(i?.brief || '')}</textarea></label>
<label class="v-fld">Platform<select name="platform">${PLATFORMS.map(p => opt(p, PNAME[p], i?.platform === p)).join('')}</select></label>
<label class="v-fld">Due date<input type="date" name="due" value="${e(i?.due || '')}"></label>
<label class="v-fld">Kit piece<select name="kit">${kits.map(k => opt(k.id, k.title, String(k.id) === String(i?.kit_item_id || ''))).join('')}</select></label>
<div class="v-acts"><button class="kb kb-p" type="submit">${i ? 'Save' : 'Add to plan'}</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>`;
  };
  const row = i => {
    const open = can.edit && !['approved', 'posted', 'closed'].includes(i.state), state = i.sent_at ? STATE[i.state] : 'Not sent';
    const link = i.state === 'posted' ? `<a class="kb kb-g kb-s" href="${e(i.post_url)}" target="_blank" rel="noopener noreferrer">Open post</a>`
      : i.draft_id && can.review ? `<a class="kb ${i.state === 'review' ? 'kb-p' : 'kb-g'} kb-s" href="/admin/drafts/${i.draft_id}">${i.state === 'review' ? 'Review draft' : 'See draft'}</a>` : '';
    return `<div class="pl-r"><div class="pl-t"><b>${e(i.title)}</b><span>${[state, PNAME[i.platform], i.posted_at ? '' : dueText(i.due)].filter(Boolean).map(e).join(' · ')}</span></div><div class="pl-a">${link}${open ? `<button class="kb kb-g kb-s" type="button" data-open="sh-plan-${i.id}">Edit</button>` : ''}${can.edit && i.state !== 'posted' ? `<button class="kb kb-t kb-s" type="button" data-conf="plan-${i.id}">Remove</button>` : ''}</div></div>
${can.edit && i.state !== 'posted' ? `<div class="v-conf" data-confirm="plan-${i.id}" hidden><span>Remove ${e(i.title)} from the plan?</span>${post(`/admin/creators/${id}/plan/${i.id}/remove`, csrf, '<button class="kb kb-p" type="submit">Remove</button>', 'inl')}<button class="kb kb-t" type="button" data-conf-no>Cancel</button></div>` : ''}`;
  };
  const acts = can.edit && c.status === 'active' ? `<div class="v-acts pl-top"><button class="kb ${unsent ? 'kb-g' : 'kb-p'}" type="button" data-open="sh-plan-new">Add to plan</button>${unsent ? post(`/admin/creators/${id}/plan/send`, csrf, `<button class="kb kb-p" type="submit">Send plan</button>`, 'inl') : ''}</div>` : '';
  return { n: items.length, html: `${acts}${mailed(can.mail, csrf, can.edit && `/admin/creators/${id}/plan/email`)}<div class="pl">${items.map(row).join('') || '<p class="v-more">Nothing on the plan yet.</p>'}</div>${can.edit ? sheet(null) + items.filter(i => !['approved', 'posted', 'closed'].includes(i.state)).map(sheet).join('') : ''}` };
}

// Drafts to a page. Every video on it loads its first frame, so this stays small.
const PER = 24;
// What became of a group approval: how many went through, and by name the ones that did not.
const approvedLine = ({ done, missed }) => `${done.length} approved.${missed.length ? ` ${missed.length} not approved: ${missed.slice(0, 3).map(m => `${[...m.title].slice(0, 40).join('')} ${m.why}`).join('. ')}.${missed.length > 3 ? ` And ${missed.length - 3} more.` : ''}` : ''}`;
// One piece as its own cover: the first file, whose it is, and how long it has waited. The tick is its own control beside the link.
function queue(list, people, flash, view = 'pending', o = {}) {
  const pages = Math.max(1, Math.ceil(list.length / PER)), at = Math.min(pages, Math.max(1, Math.trunc(o.page) || 1)), shown = list.slice((at - 1) * PER, at * PER), pick = view === 'pending' && o.edit;
  const cover = f => !f ? '' : f.kind === 'video' ? `<video src="/drafts/${e(f.name)}#t=0.1" muted playsinline loop preload="metadata" tabindex="-1" aria-hidden="true"></video>` : `<img src="/drafts/${e(f.name)}" alt="" loading="lazy">`;
  const tile = x => { const c = people.get(String(x.creator_id)), files = filesOf(x), late = view === 'pending' && overdue(x.created_at);
    return `<li class="dq-t">${pick ? `<label class="dq-k"><input type="checkbox" name="id_${x.id}" aria-label="Select ${e(x.title)}, ${e(c?.display_name || '')}"><i aria-hidden="true"></i></label>` : ''}<a href="/admin/drafts/${x.id}"><span class="dq-m">${cover(files[0])}<em>${[PNAME[x.platform], files.length > 1 ? `${files.length} files` : '', x.version > 1 ? `Version ${x.version}` : ''].filter(Boolean).map(e).join(' · ')}</em></span><b>${e(c?.display_name || '')}</b><span class="dq-l">${e(x.title)}</span><small${late ? ' class="on"' : ''}>${view === 'pending' ? `${late ? 'Overdue · ' : ''}${ago(x.created_at)} ago` : e(day(x.reviewed_at))}</small></a></li>`; };
  const grid = `<ul class="dq">${shown.map(tile).join('')}</ul>`, href = n => `/admin/drafts?${[view === 'pending' ? '' : 'v=' + view, 'p=' + n].filter(Boolean).join('&amp;')}`;
  const body = !shown.length ? `<p class="v-more">${view === 'pending' ? 'No drafts are waiting.' : 'None yet.'}</p>`
    : pick ? `<form class="dq-f" method="post" action="/admin/drafts/approve" data-pick>${hidden('csrf', o.csrf)}${grid}<div class="dq-b"><label><input type="checkbox" data-pick-all><span>${pages > 1 ? 'Select this page' : 'Select all'}</span></label><span role="status" data-pick-n></span><button class="kb kb-p" type="submit">Approve selected</button></div></form>` : grid;
  return `<section class="screen" id="s-drafts"><div class="wrap">${require('./admin-views').sectionTabs('content', 'drafts')}<div class="ph"><div><h1>Drafts</h1></div>${view === 'pending' && shown.length ? `<div class="acts"><a class="kb kb-p" href="/admin/drafts/${list[0].id}">Start reviewing</a></div>` : ''}</div>${said(flash)}<div class="v-tools"><nav class="v-fil" aria-label="Drafts by status">${Object.entries(VIEWS).map(([k, t]) => `<a href="/admin/drafts${k === 'pending' ? '' : '?v=' + k}"${k === view ? ' class="fil on" aria-current="true"' : ' class="fil"'}>${t}${k === view && list.length ? `<span>${list.length}</span>` : ''}</a>`).join('')}</nav></div>${body}${pages > 1 ? `<nav class="dq-p" aria-label="Pages">${at > 1 ? `<a class="kb kb-g" href="${href(at - 1)}">Back</a>` : ''}<span>${at} of ${pages}</span>${at < pages ? `<a class="kb kb-g" href="${href(at + 1)}">Next</a>` : ''}</nav>` : ''}</div></section>`;
}

const DECIDED = { pending: 'In review', approved: 'Approved', changes: 'Changes asked for', declined: 'Declined' };
// Whether an email reached the creator. No row: it was before these emails existed.
const MAILED = { queued: 'Email to the creator is waiting to send', sending: 'Email to the creator is waiting to send', sent: 'Email sent, delivery not confirmed', delivered: 'Email delivered to the creator',
  sent_unsure: 'Email sent. The provider did not answer an earlier try, so it may arrive twice' };
MAILED.queued_unsure = MAILED.sending_unsure = 'The email provider did not answer, so the creator may already have this email. It is tried again and could arrive twice';
const AGAIN = ['logged', 'failed', 'failed_unsure'];
// again: where to send a failed one again, when this person may. A bounced or blocked address would only fail again, so it gets no button.
const mailed = (m, csrf, again) => !m ? '' : MAILED[m] ? `<p class="dr-ln">${MAILED[m]}</p>` : `<p class="dr-err" role="status">${m === 'logged' ? 'No email went out, because email was not connected.' : m === 'failed_unsure' ? 'The email provider did not answer. The creator may or may not have this email.' : 'The email did not reach the creator.'}${AGAIN.includes(m) ? '' : ' Tell them yourself.'}</p>${again && AGAIN.includes(m) ? `<div class="v-acts">${post(again, csrf, '<button class="kb kb-g" type="submit">Send the email again</button>', 'inl')}</div>` : ''}`;
// The exact text the creator copies once this is approved. Their own words show too whenever the disclosure was added to them.
const captions = (d, link) => !['pending', 'approved'].includes(d.status) ? `<h2>Caption</h2><p class="dr-tx">${e(d.caption)}</p>`
  : `<h2>${d.status === 'pending' ? 'Caption the creator gets if approved' : 'Caption the creator gets'}</h2><p class="dr-tx" id="dr-final">${e(copyText(d.caption, link))}</p>${withAd(d.caption) === d.caption ? '' : `<h2>Caption as submitted, #ad added above</h2><p class="dr-tx" id="dr-sent">${e(d.caption)}</p>`}`;
function review(d, c, csrf, flash, edit, link) {
  const decide = d.status !== 'pending' ? `<p class="dr-st">${DECIDED[d.status]} ${e(day(d.reviewed_at))}${d.reviewed_by ? ` by ${e(d.reviewed_by)}` : ''}</p>${d.decline_reason ? `<p class="dr-tx">${e(d.decline_reason)}</p>` : ''}${d.post_url ? `<div class="v-acts"><a class="kb kb-g" href="${e(d.post_url)}" target="_blank" rel="noopener noreferrer">Open post</a></div>` : ''}${mailed(d.mail, csrf, edit && `/admin/drafts/${d.id}/email`)}`
    : d.removed_at ? '<p class="dr-st">This item was removed from the plan.</p>'
    : !edit ? '<p class="dr-st">Waiting for a decision</p>'
    : `<div class="v-acts">${post(`/admin/drafts/${d.id}/approve`, csrf, '<button class="kb kb-p" type="submit">Approve</button>', 'inl')}<button class="kb kb-g" type="button" data-open="sh-changes">Ask for changes</button><button class="kb kb-t" type="button" data-open="sh-decline">Decline</button></div>
<dialog class="v-sheet" id="sh-changes" aria-label="Ask for changes"><form class="v-sh" method="post" action="/admin/drafts/${d.id}/changes"><button class="kp-x" type="button" data-close aria-label="Close">×</button><p class="v-k">Ask for changes</p>${hidden('csrf', csrf)}<label class="v-fld">What to change, one per line<textarea name="reason" rows="6" maxlength="1000" required></textarea></label><div class="v-acts"><button class="kb kb-p" type="submit">Ask for changes</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>
<dialog class="v-sheet" id="sh-decline" aria-label="Decline draft"><form class="v-sh" method="post" action="/admin/drafts/${d.id}/decline"><button class="kp-x" type="button" data-close aria-label="Close">×</button><p class="v-k">Decline draft</p>${hidden('csrf', csrf)}<label class="v-fld">Why it is declined<textarea name="reason" rows="6" maxlength="1000" required></textarea></label><div class="v-acts"><button class="kb kb-p" type="submit">Decline</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>`;
  const others = d.versions.filter(v => String(v.id) !== String(d.id));
  return `<section class="screen" id="s-draft"><div class="wrap">${said(flash)}<div class="dr${d.files.length ? '' : ' dr-1'}">${d.files.length ? `<div class="dr-m">${gallery(d.files, 'The draft')}</div>` : ''}<div class="dr-c">
<p class="v-k">${[PNAME[d.platform], `Version ${d.version}`, dueText(d.due)].filter(Boolean).map(e).join(' · ')}</p><h1>${e(d.title)}</h1><p class="dr-who">${av({ photo: c.photo_url }, 'sm')}<a href="/admin/creators/${c.id}?tab=plan">${e(c.display_name)}</a></p>${decide}
${d.note ? `<h2>Note from the creator</h2><p class="dr-tx">${e(d.note)}</p>` : ''}${captions(d, link)}<h2>Brief</h2><p class="dr-tx">${e(d.brief)}</p>
${others.length ? `<h2>Other versions</h2><div class="dr-h">${others.map(v => `<div><a href="/admin/drafts/${v.id}">Version ${v.version}</a><span>${DECIDED[v.status]}</span>${v.decline_reason ? `<p>${e(v.decline_reason)}</p>` : ''}</div>`).join('')}</div>` : ''}
${d.files.length ? `<div class="v-acts">${d.files.map((f, n) => `<a class="kb kb-g" href="/drafts/${e(f.name)}" download>Download${d.files.length > 1 ? ' ' + (n + 1) : ' file'}</a>`).join('')}</div>` : `<p class="dr-ln">This ${d.media_kind} was deleted after 90 days.</p>`}</div></div></div></section>`;
}
module.exports = { tab, queue, review, approvedLine, PER };
