// The upload sheet, on every page of the portal: pick videos or photos, write the caption while they go up, send them for approval.
// portal.js runs it. Files are private to the creator until Send is pressed (lib/plans.js hold and sendHeld).
const { e, hidden } = require('../../admin-portal/backend/console-shell');
const { PLATFORMS, PNAME } = require('../../../backend/lib/content');
const plans = require('../../../backend/lib/plans');

const ACCEPT = 'video/mp4,video/quicktime,image/png,image/jpeg,image/webp';
// What can take a new version now, the next one first.
const open = x => { const n = plans.next(x.plan), list = x.plan.filter(i => ['make', 'changes', 'declined'].includes(i.state)); return n && list.includes(n) ? [n, ...list.filter(i => i !== n)] : list; };
function sheet(x, opts) {
  if (!x.ready || opts.readonly || !opts.csrf) return '';
  const items = open(x), base = opts.base || '';
  const fix = i => i.state === 'changes' ? `<fieldset class="dr-fix" data-for="${i.id}" hidden disabled><legend>What to change</legend>${plans.points(i.decline_reason).map((t, n) => `<label><input type="checkbox" name="fixed_${n}" required><span>${e(t)}</span></label>`).join('')}</fieldset>` : '';
  return `<dialog class="sx" id="send" aria-labelledby="sx-h" data-most="${plans.MOST}" data-plan="${base}/hub/plan"><form method="post" action="/hub/send" novalidate>${hidden('csrf', opts.csrf)}
<header><button class="sx-x" type="button" data-sx="close">Close</button><h2 id="sx-h">Send for approval</h2></header>
<div class="sx-b"><section class="sx-m" aria-label="Your files"><label class="sx-drop"><input class="sr" type="file" multiple accept="${ACCEPT}"><b>Add videos or photos</b><span class="kb kb-p kb-l" aria-hidden="true">Choose files</span><small>Up to ${plans.MOST}, 100 MB each</small></label>
<div class="sx-view" hidden></div><div class="sx-bar" hidden><ol class="sx-th" aria-label="Order"></ol><button class="sx-add" type="button" data-sx="add">Add</button></div>
<div class="sx-tools" hidden><button type="button" data-sx="left">Move left</button><button type="button" data-sx="right">Move right</button><button type="button" data-sx="remove">Remove</button></div></section>
<section class="sx-f" aria-label="Details"><label class="v-fld">For<select name="item">${items.map(i => `<option value="${i.id}" data-caption="${e(i.caption || '')}" data-files="${e((i.files || []).map(f => f.name).join(','))}">${e(i.title)}</option>`).join('')}<option value="">Something not on my plan</option></select></label>
<label class="v-fld" data-new hidden>Where it will be posted<select name="platform">${PLATFORMS.map(p => `<option value="${p}">${e(PNAME[p])}</option>`).join('')}</select></label>${items.map(fix).join('')}
<label class="sx-each" hidden><input type="checkbox" name="each">Send as separate posts</label><label class="v-fld"><span data-cap>Caption</span><textarea name="caption" rows="6" maxlength="2200"></textarea></label><label class="v-fld">Note to the team (optional)<textarea name="note" rows="2" maxlength="1000"></textarea></label>
<p class="sx-to"><span>Goes to</span><b>Your AI Distribution team</b></p></section></div>
<footer><p class="sx-s" role="status"></p><button class="sx-try" type="button" data-sx="retry" hidden>Try again</button><button class="kb kb-p kb-l" type="submit">Send for approval</button></footer></form>
<div class="sx-done" hidden><div class="sx-dm"></div><h2 tabindex="-1">Sent for approval</h2><p>${told(x)}</p><div class="v-acts"><a class="kb kb-p kb-l" href="${base}/hub/plan">See where it is up to</a><button class="kb kb-g kb-l" type="button" data-sx="finish">Done</button></div></div></dialog>`;
}
// The button that opens it. item: a plan piece, or '' with a platform for something new.
const button = (x, opts, name, cls = 'kb-p', item = null, platform = '') => opts.readonly ? `<button class="kb ${cls}" type="button" disabled>${name}</button>`
  : !x.ready ? `<a class="kb ${cls}" href="${opts.base || ''}/hub/start">Finish setup to send a draft</a>`
  : `<button class="kb ${cls}" type="button" data-send${item === null ? '' : `="${item}"`}${platform ? ` data-platform="${platform}"` : ''}>${name}</button>`;
// Several files are a row to swipe or step through. Used by the creator's page and the team's review.
function gallery(files, alt) {
  const one = f => f.kind === 'video' ? `<video class="dr-v" src="/drafts/${e(f.name)}" controls playsinline preload="metadata"></video>` : `<img class="dr-v" src="/drafts/${e(f.name)}" alt="${alt}">`;
  return files.length < 2 ? files.map(one).join('') : slides(files.map((f, n) => `<figure>${one(f)}<figcaption>${n + 1} of ${files.length}</figcaption></figure>`), alt);
}
const slides = (list, name) => `<div class="sl" data-slides><div class="sl-p" aria-hidden="true">${list.map((_, n) => `<i${n ? '' : ' class="on"'}></i>`).join('')}</div><div class="sl-v" tabindex="0" role="group" aria-label="${e(name)}">${list.join('')}</div><div class="sl-n"><button type="button" data-sl="-1" aria-disabled="true">Back</button><button type="button" data-sl="1">Next</button></div></div>`;
// Delivery cannot be promised, so say where it will show. The email is mentioned only while an email provider is connected.
const also = x => x.emails ? ' We also send an email.' : '';
const told = x => `Your team has it. Their decision will show on your plan.${also(x)}`;
module.exports = { also, told, sheet, button, gallery, slides };
