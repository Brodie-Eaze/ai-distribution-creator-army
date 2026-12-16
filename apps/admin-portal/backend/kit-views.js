// The Kit tab on a creator's account: who they are to their audience, and the ideas, pieces, lines and guidelines the team picked for them.
const { e, hidden, st } = require('./console-shell');
const { PLATFORMS, PNAME } = require('../../../backend/lib/content');
const { KINDS } = require('../../../backend/lib/kits');

const ONE = { idea: 'content idea', message: 'approved line', guideline: 'guideline' };
const post = (path, csrf, label, cls, busy = '') => `<form class="inl" action="${path}" method="post">${hidden('csrf', csrf)}<button class="kb ${cls}" type="submit"${busy && ` data-busy="${busy}"`}>${label}</button></form>`;
const opt = (v, t, on) => `<option value="${e(v)}"${on ? ' selected' : ''}>${e(t)}</option>`;
const thumb = i => [i.media_kind === 'image' ? i.media_url : '', i.image_url].find(u => /^\/(media|img|kit)\/[\w./-]+$/.test(u || ''));
const pic = i => `<span class="ky-th"${thumb(i) ? st({ '--img': `url(${thumb(i)})` }) : ''} aria-hidden="true"></span>`;
const sub = i => [i.item_type ? i.item_type[0].toUpperCase() + i.item_type.slice(1) : '', i.platform && i.platform !== 'any' ? PNAME[i.platform] || i.platform : ''].filter(Boolean).join(' · ');

// ref: { pieces, audiences, application }. can: { edit, application, asCreator }.
function tab(c, { kit, items }, ref, csrf, can) {
  const base = `/admin/creators/${c.id}/kit`, a = ref.application?.data || {}, edit = can.edit && c.status === 'active', by = new Map(ref.pieces.map(p => [String(p.id), p]));
  const sheet = (id, title, path, inner, btn = 'Save') => `<dialog class="v-sheet" id="${id}" aria-label="${title}"><form class="v-sh" method="post" action="${base}/${path}"><button class="kp-x" type="button" data-close aria-label="Close">×</button><p class="v-k">${title}</p>${hidden('csrf', csrf)}${inner}<div class="v-acts"><button class="kb kb-p" type="submit">${btn}</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>`;
  const persona = sheet('sh-kit', 'Persona', 'save', `<label class="v-fld">Persona<input name="persona" value="${e(kit?.persona || a.niche?.slice(0, 80) || '')}" maxlength="80" required></label>
<label class="v-fld">Welcome note<textarea name="intro" rows="5" maxlength="600">${e(kit?.intro || '')}</textarea></label>
<label class="v-fld">Content kit niche<select name="audience">${ref.audiences.map(x => opt(x, x, x === (c.audience || 'Anyone'))).join('')}</select></label>`);
  const facts = [['Content about', a.niche], ['Audience', a.audience], ['Posts', a.post_frequency], ['On camera', a.on_camera], ['Platforms', (a.platforms || []).map(p => p.name).filter(Boolean).join(', ')]].filter(([, v]) => v);
  const about = facts.length ? `<dl class="ky-f">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${e(v)}</dd></div>`).join('')}</dl>${can.application ? `<p class="ky-ln"><a href="/admin/applications/${ref.application.id}">Open their application</a></p>` : ''}` : '';
  if (!kit) return { n: null, html: `<div class="ky"><h2 class="v-h2"><span class="v-t">No kit yet</span></h2>${about}${edit ? `<div class="v-acts">${post(`${base}/suggest`, csrf, 'Build a first version', 'kb-p', 'Building')}<button class="kb kb-g" type="button" data-open="sh-kit">Start from blank</button></div>${persona}` : ''}</div>` };

  const of = k => items.filter(i => i.kind === k && (k !== 'piece' || by.has(String(i.hub_item_id)))), waiting = items.filter(i => !i.live).length;
  const fields = (kind, i) => `${i ? '' : hidden('kind', kind)}<label class="v-fld">Title<input name="title" value="${e(i?.title || '')}" maxlength="140" required></label>${kind === 'idea' ? `<div class="ky-2"><label class="v-fld">Post type<input name="format" value="${e(i?.format || '')}" maxlength="60"></label><label class="v-fld">Platform<select name="platform">${PLATFORMS.map(p => opt(p, PNAME[p], i?.platform === p)).join('')}</select></label></div>` : ''}
<label class="v-fld">${kind === 'idea' ? 'Talk track' : 'Words'}<textarea name="body" rows="${kind === 'idea' ? 14 : 6}" maxlength="4000" required>${e(i?.body || '')}</textarea></label>`;
  const row = i => {
    const p = i.kind === 'piece' ? by.get(String(i.hub_item_id)) : null, title = p ? p.title : i.title;
    const line = [i.live ? '' : 'Not shared', ...(p ? [sub(p), i.body] : i.kind === 'idea' ? [i.format, PNAME[i.platform]] : [i.body])].filter(Boolean).join(' · ');
    return `<div class="pl-r${p ? ' ky-p' : ''}">${p ? pic(p) : ''}<div class="pl-t"><b>${e(title)}</b><span>${e(line)}</span></div>${edit ? `<div class="pl-a"><button class="kb kb-g kb-s" type="button" data-open="sh-kit-${i.id}">${p ? i.body ? 'Edit note' : 'Add note' : 'Edit'}</button><button class="kb kb-t kb-s" type="button" data-conf="kit-${i.id}">Remove</button></div>` : ''}</div>
${edit ? `<div class="v-conf" data-confirm="kit-${i.id}" hidden><span>Remove ${e(title)} from the kit?</span>${post(`${base}/${i.id}/remove`, csrf, 'Remove', 'kb-p')}<button class="kb kb-t" type="button" data-conf-no>Cancel</button></div>${sheet(`sh-kit-${i.id}`, p ? 'Note on this piece' : `Edit ${ONE[i.kind]}`, `${i.id}/save`, p ? `<label class="v-fld">How to make it their own<textarea name="body" rows="6" maxlength="600">${e(i.body)}</textarea></label>` : fields(i.kind, i))}` : ''}`;
  };
  const section = k => { const list = of(k);
    return `<h2 class="v-h2"><span class="v-t">${KINDS[k]}</span>${edit ? `<button class="kb kb-g kb-s" type="button" data-open="sh-kit-add-${k}">${k === 'piece' ? 'Choose pieces' : 'Add'}</button>` : ''}</h2><div class="pl">${list.map(row).join('') || '<p class="v-more">None yet.</p>'}</div>`; };
  const on = new Set(of('piece').map(i => String(i.hub_item_id)));
  const chooser = sheet('sh-kit-add-piece', 'Library', 'pieces', `<div class="ky-c">${ref.pieces.map(p => `<label>${pic(p)}<span><b>${e(p.title)}</b><small>${e([sub(p), p.section && p.section !== 'Anyone' ? p.section : ''].filter(Boolean).join(' · '))}</small></span><input type="checkbox" name="piece_${p.id}" value="1"${on.has(String(p.id)) ? ' checked' : ''}></label>`).join('') || '<p class="v-more">The content library is empty.</p>'}</div>`);
  const adds = Object.keys(ONE).map(k => sheet(`sh-kit-add-${k}`, `Add ${ONE[k]}`, 'add', fields(k), 'Add')).join('');
  const share = waiting ? post(`${base}/share`, csrf, kit.shared_at ? `Share ${waiting} new` : 'Share kit', 'kb-p', 'Sharing') : '';
  return { n: items.length, shared: !!kit.shared_at, html: `<div class="ky"><div class="ky-h"><div><h2>${e(kit.persona)}</h2>${kit.intro ? `<p>${e(kit.intro)}</p>` : ''}</div>
<div class="v-acts">${edit ? `${share}<button class="kb kb-g" type="button" data-open="sh-kit">Edit persona</button>${post(`${base}/suggest`, csrf, 'Suggest more', 'kb-g', 'Looking')}` : ''}${kit.shared_at && can.asCreator ? `<a class="kb kb-g" href="/admin/creators/${c.id}/view/hub/kit">See it as they do</a>` : ''}</div></div>${about}
${['idea', 'piece', 'message', 'guideline'].map(section).join('')}${edit ? persona + chooser + adds : ''}</div>` };
}
module.exports = { tab };
