// Creator plans in the console: the Plan tab on a creator's profile, the drafts waiting for a decision, and the page that decides one.
const { e, hidden, av, day, dm, ago } = require('./console-shell');
const { said } = require('./console-views');
const { PLATFORMS, PNAME } = require('../../../backend/lib/content');
const { STATE } = require('../../../backend/lib/plans');

const dueText = d => d ? `Due ${dm(d + 'T12:00:00+10:00')}` : '';
const media = (file, kind) => kind === 'video' ? `<video class="dr-v" src="/drafts/${e(file)}" controls playsinline preload="metadata"></video>` : `<img class="dr-v" src="/drafts/${e(file)}" alt="The draft">`;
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
    const open = can.edit && !['approved', 'posted'].includes(i.state), state = i.sent_at ? STATE[i.state] : 'Not sent';
    const link = i.state === 'posted' ? `<a class="kb kb-g kb-s" href="${e(i.post_url)}" target="_blank" rel="noopener noreferrer">Open post</a>`
      : i.draft_id && can.review ? `<a class="kb ${i.state === 'review' ? 'kb-p' : 'kb-g'} kb-s" href="/admin/drafts/${i.draft_id}">${i.state === 'review' ? 'Review draft' : 'See draft'}</a>` : '';
    return `<div class="pl-r"><div class="pl-t"><b>${e(i.title)}</b><span>${[state, PNAME[i.platform], i.posted_at ? '' : dueText(i.due)].filter(Boolean).map(e).join(' · ')}</span></div><div class="pl-a">${link}${open ? `<button class="kb kb-g kb-s" type="button" data-open="sh-plan-${i.id}">Edit</button>` : ''}${can.edit && i.state !== 'posted' ? `<button class="kb kb-t kb-s" type="button" data-conf="plan-${i.id}">Remove</button>` : ''}</div></div>
${can.edit && i.state !== 'posted' ? `<div class="v-conf" data-confirm="plan-${i.id}" hidden><span>Remove ${e(i.title)} from the plan?</span>${post(`/admin/creators/${id}/plan/${i.id}/remove`, csrf, '<button class="kb kb-p" type="submit">Remove</button>', 'inl')}<button class="kb kb-t" type="button" data-conf-no>Cancel</button></div>` : ''}`;
  };
  const acts = can.edit && c.status === 'active' ? `<div class="v-acts pl-top"><button class="kb ${unsent ? 'kb-g' : 'kb-p'}" type="button" data-open="sh-plan-new">Add to plan</button>${unsent ? post(`/admin/creators/${id}/plan/send`, csrf, `<button class="kb kb-p" type="submit">Send plan</button>`, 'inl') : ''}</div>` : '';
  return { n: items.length, html: `${acts}<div class="pl">${items.map(row).join('') || '<p class="v-more">Nothing on the plan yet.</p>'}</div>${can.edit ? sheet(null) + items.filter(i => !['approved', 'posted'].includes(i.state)).map(sheet).join('') : ''}` };
}

function queue(list, people, flash) {
  const row = x => { const c = people.get(String(x.creator_id));
    return `<a class="pl-r pl-go" href="/admin/drafts/${x.id}"><div class="pl-t"><b>${e(x.title)}</b><span>${e(c?.display_name || '')} · ${e(PNAME[x.platform])}${x.version > 1 ? ` · Version ${x.version}` : ''}</span></div><span class="pl-s">${ago(x.created_at)} ago</span></a>`; };
  return `<section class="screen" id="s-drafts"><div class="wrap"><div class="ph"><div><h1>Drafts</h1></div></div>${said(flash)}<div class="pl">${list.map(row).join('') || '<p class="v-more">No drafts are waiting.</p>'}</div></div></section>`;
}

function review(d, c, csrf, flash, edit) {
  const decide = d.status !== 'pending' ? `<p class="dr-st">${d.status === 'approved' ? 'Approved' : 'Declined'} ${e(day(d.reviewed_at))}</p>${d.decline_reason ? `<p class="dr-tx">${e(d.decline_reason)}</p>` : ''}${d.post_url ? `<div class="v-acts"><a class="kb kb-g" href="${e(d.post_url)}" target="_blank" rel="noopener noreferrer">Open post</a></div>` : ''}`
    : d.removed_at ? '<p class="dr-st">This item was removed from the plan.</p>'
    : !edit ? '<p class="dr-st">Waiting for a decision</p>'
    : `<div class="v-acts">${post(`/admin/drafts/${d.id}/approve`, csrf, '<button class="kb kb-p" type="submit">Approve</button>', 'inl')}<button class="kb kb-g" type="button" data-open="sh-decline">Decline</button></div>
<dialog class="v-sheet" id="sh-decline" aria-label="Decline draft"><form class="v-sh" method="post" action="/admin/drafts/${d.id}/decline"><button class="kp-x" type="button" data-close aria-label="Close">×</button><p class="v-k">Decline draft</p>${hidden('csrf', csrf)}<label class="v-fld">What needs to change<textarea name="reason" rows="6" maxlength="1000" required></textarea></label><div class="v-acts"><button class="kb kb-p" type="submit">Decline</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>`;
  const others = d.versions.filter(v => String(v.id) !== String(d.id));
  return `<section class="screen" id="s-draft"><div class="wrap">${said(flash)}<div class="dr${d.file ? '' : ' dr-1'}">${d.file ? `<div class="dr-m">${media(d.file, d.media_kind)}</div>` : ''}<div class="dr-c">
<p class="v-k">${[PNAME[d.platform], `Version ${d.version}`, dueText(d.due)].filter(Boolean).map(e).join(' · ')}</p><h1>${e(d.title)}</h1><p class="dr-who">${av({ photo: c.photo_url }, 'sm')}<a href="/admin/creators/${c.id}?tab=plan">${e(c.display_name)}</a></p>${decide}
<h2>Caption</h2><p class="dr-tx">${e(d.caption)}</p><h2>Brief</h2><p class="dr-tx">${e(d.brief)}</p>
${others.length ? `<h2>Other versions</h2><div class="dr-h">${others.map(v => `<div><a href="/admin/drafts/${v.id}">Version ${v.version}</a><span>${v.status === 'pending' ? 'In review' : v.status === 'approved' ? 'Approved' : 'Declined'}</span>${v.decline_reason ? `<p>${e(v.decline_reason)}</p>` : ''}</div>`).join('')}</div>` : ''}
${d.file ? `<div class="v-acts"><a class="kb kb-g" href="/drafts/${e(d.file)}" download>Download file</a></div>` : `<p class="dr-ln">This ${d.media_kind} was deleted after 90 days.</p>`}</div></div></div></section>`;
}
module.exports = { tab, queue, review };
