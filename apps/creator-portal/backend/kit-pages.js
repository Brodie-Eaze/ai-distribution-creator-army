// For you: the kit the team made for this creator. Nothing here until they share one, and only what they shared.
const { shell, e } = require('./portal-shell');
const { tile } = require('./portal-pages');
const plan = require('./plan-pages'), plans = require('../../../backend/lib/plans');
const { PNAME } = require('../../../backend/lib/content');

const send = require('./send-sheet');
// A talk track is numbered shots: an opening "Label:" becomes the shot's name, and words to say aloud stand out from directions.
const shots = t => t.split(/\n\s*\n/).filter(x => x.trim()).map((x, n) => { const m = /^([^":.\n]{1,36}): (?=\S)([\s\S]+)$/.exec(x.trim());
  return `<section><b>${e(m ? m[1] : `Part ${n + 1}`)}</b><p>${e(m ? m[2] : x.trim()).replace(/&quot;([\s\S]+?)&quot;/g, '<q>$1</q>')}</p></section>`; });
const sec = (name, body, more = '', cls = '') => `<section class="kx-s${cls}"><h2 class="kx-sh2">${name}${more}</h2>${body}</section>`;
// In the order the work happens: the next piece due, its script one shot at a time, the content kit, approved lines, then the checks before posting.
// The open script is a radio button, so the arrow keys work with no script of ours.
function page(k, items, x, opts) {
  const base = opts.base || '', by = new Map(items.map(i => [String(i.id), i]));
  if (!k) return shell({ title: 'For you', active: 'kit', crumb: 'For you', x, opts, body: `<section class="screen" id="s-kit"><div class="wrap"><div class="ph"><div><h1>For you</h1></div></div><p class="v-more">Your team is still putting this together. It will show here when it is ready.${send.also(x)}</p></div></section>` });
  const pieces = k.pieces.filter(p => by.has(p.id)), art = pieces.map(p => by.get(p.id).art).find(Boolean);
  // An idea the team also put on the plan carries its due date and its next step. Matched by title, which is how the plan was filled from the kit.
  const task = new Map([...x.plan].reverse().map(t => [t.title, t])), next = plans.next(x.plan), open = Math.max(0, k.ideas.findIndex(i => next && i.title === next.title));
  const NAME = { make: 'Upload your take', changes: 'Upload a new version', declined: 'Upload a new version' };
  const act = (t, cls) => NAME[t.state] ? send.button(x, opts, NAME[t.state], cls, t.id) : `<a class="kb ${cls}" href="${base}/hub/plan/${t.id}">${t.state === 'approved' ? 'Post it' : plans.STATE[t.state]}</a>`;
  const idea = (i, n) => { const t = task.get(i.title), due = t ? plan.dueText(t) || plans.STATE[t.state] : '';
    return `<input class="kx-r" type="radio" name="kx-i" id="kx-i${n}"${n === open ? ' checked' : ''}><label class="kx-it" for="kx-i${n}"><b>${e(i.title)}</b><small>${[i.format || PNAME[i.platform], due].filter(Boolean).map(e).join(' · ')}</small></label>
<article class="kx-d" data-script><h3 class="sr">${e(i.title)}</h3>${send.slides(shots(i.body), i.title)}<footer>${t ? act(t, 'kb-p') : send.button(x, opts, 'Upload your take', 'kb-p', '', i.platform)}<button class="kx-tx" type="button" data-whole aria-pressed="false">Whole script</button><button class="kx-tx" type="button" data-copy="${e(i.body)}">Copy</button></footer></article>`; };
  // The line itself is the button. The word Copy shows only on the one being pointed at.
  const line = i => `<li><button class="kx-cp" type="button" data-copy="${e(i.body)}"><b>${e(i.title)}</b><span>${e(i.body)}</span><em data-said>Copy</em></button></li>`;
  return shell({ title: 'For you', active: 'kit', crumb: 'For you', x, opts, body: `<section class="screen" id="s-kit"><div class="wrap"><header class="kx-top"><h1>${e(k.persona)}</h1>${k.intro ? `<p>${e(k.intro)}</p>` : ''}</header>
${next ? `<section class="kx-h"${art ? '' : ' data-noart'}><div class="kx-t"><p>${[plan.DO[next.state], plan.dueText(next)].filter(Boolean).map(e).join(' · ')}</p><h2>${e(next.title)}</h2><div>${act(next, 'kb-p kb-l')}${NAME[next.state] ? `<a class="kb kb-g kb-l" href="${base}/hub/plan/${next.id}">See the brief</a>` : ''}</div></div>${art ? `<img src="${e(art)}" alt="">` : ''}</section>` : ''}
${k.ideas.length ? sec('Your scripts', `<div class="kx-md" role="radiogroup" aria-label="Your scripts" data-css="--n:${k.ideas.length}">${k.ideas.map(idea).join('')}</div>`) : ''}
${pieces.length ? sec('Content kit', `<div class="ky-g kx-rail">${pieces.map(p => `<div>${tile({ ...by.get(p.id), banner: false }, base)}${p.note ? `<p class="ky-n">${e(p.note)}</p>` : ''}</div>`).join('')}</div>`, `<a href="${base}/hub/content">See all</a>`) : ''}
<div class="kx-2">${k.messages.length ? sec('Lines you can use', `<ul class="kx-ls">${k.messages.map(line).join('')}</ul>`, '', ' kx-p') : ''}${k.guidelines.length ? sec('Before you post', `<div class="kx-ck">${k.guidelines.map(i => `<details><summary>${e(i.title)}</summary><p>${e(i.body)}</p></details>`).join('')}</div>`, '', ' kx-p') : ''}</div></div></section>` });
}
// Home: the way in, right after the kit is shared.
const homeLink = (k, base) => k ? `<a class="pl-r pl-go ky-home" href="${base}/hub/kit"><div class="pl-t"><b>For you</b><span>${e(k.persona)} · ${k.ideas.length} ${k.ideas.length === 1 ? 'idea' : 'ideas'}</span></div><span class="pl-s on">Open</span></a>` : '';
module.exports = { page, homeLink };
