// Your plan: what the team asked this creator to make, where each piece is up to, and the one thing to do next on it.
const { shell, dm, day, e, hidden } = require('./portal-shell');
const { withAd } = require('./portal-data');
const { PNAME } = require('../../../backend/lib/content');
const plans = require('../../../backend/lib/plans');

const dueText = i => i.due && !i.posted_at ? `Due ${dm(i.due + 'T12:00:00+10:00')}` : '';
const row = (i, base) => `<a class="pl-r pl-go" href="${base}/hub/plan/${i.id}"><div class="pl-t"><b>${e(i.title)}</b><span>${[PNAME[i.platform], dueText(i)].filter(Boolean).map(e).join(' · ')}</span></div><span class="pl-s${['approved', 'declined'].includes(i.state) ? ' on' : ''}">${plans.STATE[i.state]}</span></a>`;
const DO = { make: 'Make this next', declined: 'Send a new version', approved: 'Ready to post' };
// The one next step, for Home.
const homeStep = (items, base) => { const n = plans.next(items); return n ? `<h2 class="home-h">${DO[n.state]} <a href="${base}/hub/plan">Your plan</a></h2><div class="pl">${row(n, base)}</div>` : ''; };

function list(items, x, opts) {
  const base = opts.base || '';
  return shell({ title: 'Your plan', active: 'plan', crumb: 'Your plan', x, opts,
    body: `<section class="screen" id="s-plan"><div class="wrap"><div class="ph"><div><h1>Your plan</h1></div></div><div class="pl">${items.map(i => row(i, base)).join('') || '<p class="v-more">Nothing on your plan yet. We will email you when there is.</p>'}</div></div></section>` });
}

function item(c, i, link, csrf, x, opts) {
  const base = opts.base || '', copy = (t, cls, name) => `<button class="kb ${cls}" type="button" data-copy="${e(t)}">${name}</button>`;
  const media = i.file ? `<div class="dr-m">${i.media_kind === 'video' ? `<video class="dr-v" src="/drafts/${e(i.file)}" controls playsinline preload="metadata"></video>` : `<img class="dr-v" src="/drafts/${e(i.file)}" alt="Your draft">`}</div>` : '';
  const upload = !plans.ready(c) ? `<div class="v-acts"><a class="kb kb-p" href="${base}/hub/start">Finish setup to send a draft</a></div>`
    : `<form class="dr-up" action="/hub/plan/${i.id}/draft" method="post" enctype="multipart/form-data" data-draft>${hidden('csrf', csrf)}
<label class="v-fld">Video or image<input type="file" name="media" accept="video/mp4,video/quicktime,image/png,image/jpeg,image/webp" required></label>
<label class="v-fld">Caption<textarea name="caption" rows="6" maxlength="2200" required>${e(i.caption || '')}</textarea></label>
<p class="dr-err" role="alert" hidden></p><div class="v-acts"><button class="kb kb-p" type="submit"${opts.readonly ? ' disabled' : ''}>${i.state === 'declined' ? 'Send new version' : 'Send for review'}</button></div></form>`;
  const caption = i.caption ? `<h2>Caption</h2><p class="dr-tx">${e(i.state === 'approved' ? withAd(i.caption) : i.caption)}</p>` : '';
  const now = {
    make: () => upload,
    review: () => caption,
    declined: () => upload,
    approved: () => `${caption}<p class="dr-ln">${e(link)}</p><div class="v-acts">${copy(`${withAd(i.caption)}\n\n${link}`, 'kb-p', 'Copy caption')}${copy(link, 'kb-g', 'Copy link')}${i.file ? `<a class="kb kb-g" href="/drafts/${e(i.file)}" download>Download file</a>` : ''}</div>
<form class="dr-up" action="/hub/plan/${i.id}/posted" method="post">${hidden('csrf', csrf)}<label class="v-fld">Live ${e(PNAME[i.platform])} post link<input type="url" name="url" placeholder="https://" maxlength="500" required></label><div class="v-acts"><button class="kb kb-g" type="submit"${opts.readonly ? ' disabled' : ''}>Mark as posted</button></div></form>`,
    posted: () => `<p class="dr-st">Posted ${e(day(i.posted_at))}</p><div class="v-acts"><a class="kb kb-g" href="${e(i.post_url)}" target="_blank" rel="noopener noreferrer">Open post</a></div>${caption}`
  }[i.state]();
  const why = i.state === 'declined' ? `<h2>What needs to change</h2><p class="dr-tx">${e(i.decline_reason)}</p>` : '';
  const brief = `<h2>Brief</h2><p class="dr-tx">${e(i.brief)}</p>${i.kit_live ? `<p class="dr-ln"><a href="${base}/hub/content/${i.kit_item_id}">Kit piece: ${e(i.kit_title)}</a></p>` : ''}`;
  const old = i.drafts.filter(d => d.version !== i.version && d.decline_reason);
  return shell({ title: i.title, active: 'plan', crumb: i.title, parent: ['Your plan', '/hub/plan'], x, opts,
    body: `<section class="screen" id="s-plan-item"><div class="wrap"><div class="dr${media ? '' : ' dr-1'}">${media}<div class="dr-c"><p class="v-k">${[plans.STATE[i.state], PNAME[i.platform], dueText(i)].filter(Boolean).map(e).join(' · ')}</p><h1>${e(i.title)}</h1>
${['approved', 'posted'].includes(i.state) ? now + brief : why + brief + now}
${old.length ? `<h2>Earlier versions</h2><div class="dr-h">${old.map(d => `<div><b>Version ${d.version}</b><span>Declined</span><p>${e(d.decline_reason)}</p></div>`).join('')}</div>` : ''}</div></div></div></section>` });
}
module.exports = { list, item, homeStep };
