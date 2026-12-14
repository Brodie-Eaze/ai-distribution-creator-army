// Links control (spec 9): list, one link, bulk change, settings, held commissions. Markup follows the console classes (Payouts rows, Settings rows, pill buttons); no cards, no icons.
const { e, ago, money, hidden } = require('./console-shell');

const MSG = { approved: 'Counted as a partner seat. The commission is on hold until its refund period ends.', saved: 'Saved.', undone: 'Change undone.', paused: 'Creator paused. Their links stop crediting.', resumed: 'Creator resumed.', slug: 'Link name changed. The old one keeps working.', rotated: 'Link rotated. The old name still works for a while.', bulk: 'Bulk change applied.', settings: 'Settings saved.' };
const said = k => MSG[k] ? `<p class="v-said" role="status"><span>${e(MSG[k])}</span></p>` : '';
const screen = inner => `<section class="screen" id="s-lc"><div class="wrap">${inner}</div></section>`;
const head = (title, sub, acts = '') => `<div class="ph"><div><h1>${e(title)}</h1>${sub ? `<p>${e(sub)}</p>` : ''}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
const form = (csrf, action, inner, cls = '') => `<form method="post" action="${action}"${cls ? ` class="${cls}"` : ''}>${hidden('csrf', csrf)}${inner}</form>`;
const btn = (text, primary = true, extra = '') => `<button class="kb ${primary ? 'kb-p' : 'kb-g'}" type="submit"${extra}>${e(text)}</button>`;
const sel = (name, value, options, cls = 'v-sel', wrap = 'v-selw', aria = '') => `<span class="${wrap}"><select class="${cls}" name="${name}"${aria ? ` aria-label="${e(aria)}"` : ''}>${options.map(([k, t]) => `<option value="${e(k)}"${String(k) === String(value ?? '') ? ' selected' : ''}>${e(t)}</option>`).join('')}</select></span>`;
// A Settings style row: label and hint on the left, the control on the right.
const row = (label, hint, control) => `<label class="st-r"><span><b>${e(label)}</b>${hint ? `<small>${e(hint)}</small>` : ''}</span>${control}</label>`;
const inp = (name, value, label, extra = '') => `<input class="st-in" name="${name}" value="${e(value ?? '')}" aria-label="${e(label)}" autocomplete="off"${extra}>`;
const srow = (label, hint, name, value, options) => row(label, hint, sel(name, value, options, 'st-in', 'v-selw st-selw', label));
const sec = (title, sub, inner) => `<section class="st-sec"><div class="st-h"><h2>${e(title)}</h2>${sub ? `<p>${e(sub)}</p>` : ''}</div><div class="st-b">${inner}</div></section>`;
const tabs = on => `<nav class="ptabs" aria-label="Links">${[['/admin/links', 'Performance', 'perf'], ['/admin/links/control', 'Control', 'control'], ['/admin/links/control/settings', 'Settings', 'settings']].map(([h, t, k]) => `<a href="${h}"${k === on ? ' class="on" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
const state = l => l.status === 'active' ? (l.expires_at && new Date(l.expires_at) < new Date() ? 'expired' : 'active') : l.status;
const STATE = { active: ['', 'Active'], paused: ['am', 'Paused'], archived: ['gy', 'Archived'], expired: ['gy', 'Expired'] };
const dot = k => STATE[k]?.[0] ? `<span class="v-dot ${STATE[k][0]}"></span>` : '';
const name = l => `${l.slug || ''}${l.is_default ? '' : '/' + l.campaign}`;

// last: the bulk change just applied (Undo it) or undone (how many).
function controlPage(d, q, csrf, msg, templates, last = {}) {
  const filtered = q.search || q.status || q.health || q.template;
  const filters = `<form method="get" action="/admin/links/control" class="v-lcf" role="search"><label class="v-srch"><input id="lcQ" name="search" value="${e(q.search || '')}" placeholder="Search name or campaign" aria-label="Search name or campaign" autocomplete="off"></label>
${sel('status', q.status, [['', 'Any status'], ['active', 'Active'], ['paused', 'Paused'], ['archived', 'Archived']], 'v-sel', 'v-selw', 'Status')}${sel('health', q.health, [['', 'Any health'], ['failing', 'Failing']], 'v-sel', 'v-selw', 'Health')}${sel('template', q.template, [['', 'Any template'], ...templates.map(t => [t.id, t.name])], 'v-sel', 'v-selw', 'Template')}${filtered ? '<a class="v-clr" href="/admin/links/control">Clear</a>' : ''}</form>`;
  const rows = d.rows.map(l => { const k = state(l), [, label] = STATE[k];
    return `<label class="v-row v-lc go"><span><input type="checkbox" data-lk value="${e(l.id)}" aria-label="Select ${e(name(l))}"></span><span><a class="v-lkn" href="/admin/links/control/${l.id}">${e(name(l))}</a><small>${e(l.display_name)}${l.paused_at ? ', creator paused' : ''}</small></span>
    <span>${dot(k)}${label}${l.health === 'failing' ? ', destination failing' : ''}</span><span class="r">${l.clicks_30d}</span></label>`; }).join('');
  const list = d.rows.length ? `<div class="v-list" id="lcRows"><div class="v-row v-lc v-hd"><span><input type="checkbox" id="lcAll" aria-label="Select all"></span><span>Link</span><span>Status</span><span class="r">Clicks<span class="v-xs">, 30 days</span></span></div>${rows}</div>` : '<p class="v-more crs-empty">No links match.</p>';
  const next = d.more || d.page ? `<div class="v-lcn">${d.page ? `<a class="kb kb-g kb-s" href="?${new URLSearchParams({ ...q, page: d.page - 1 })}">Previous</a>` : ''}${d.more ? `<a class="kb kb-g kb-s" href="?${new URLSearchParams({ ...q, page: d.page + 1 })}">Next</a>` : ''}</div>` : '';
  const sheet = (id, title, action, field) => `<dialog class="v-sheet" id="${id}" aria-label="${title}"><form class="v-sh" method="post" action="/admin/links/control/bulk/preview"><button class="kp-x" type="button" data-close aria-label="Close">×</button><p class="v-k">${title}</p>${hidden('csrf', csrf)}${hidden('action', action)}<input type="hidden" name="links" value="">${field}
    <p class="v-shnote">You see how many links this changes before anything is saved.</p><div class="v-acts"><button class="kb kb-p" type="submit">Preview</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>`;
  const bar = `<form class="v-fbar" id="lbar" method="post" action="/admin/links/control/bulk/preview" role="toolbar" aria-label="Selection">${hidden('csrf', csrf)}<input type="hidden" name="links" value=""><span><b id="lbarN"></b></span>
<button class="kb kb-g" type="button" data-open="lcPause">Pause</button><button class="kb kb-g" type="submit" name="action" value="resume">Resume</button><button class="kb kb-g" type="button" data-open="lcDest">Set destination</button><button class="v-fx" type="button" id="lbarX" aria-label="Clear selection">×</button></form>`;
  const undoBulk = msg === 'bulk' && last.bulk ? form(csrf, `/admin/links/control/bulk/${last.bulk}/undo`, `<div class="v-acts">${btn('Undo this change', false)}</div>`) : '';
  const undone = msg === 'bulkundo' ? `<p class="v-said" role="status"><span>${e(String(Number(last.n) || 0))} ${Number(last.n) === 1 ? 'link' : 'links'} put back.${Number(last.skipped) ? ` ${e(String(Number(last.skipped)))} changed since and were left alone.` : ''}</span></p>` : '';
  return screen(`${tabs('control')}${head('Links control', '')}${msg === 'bulkundo' ? undone : said(msg)}${undoBulk}${filters}${list}${next}${bar}
${sheet('lcPause', 'Pause links', 'pause', '<label class="v-fld">Reason, shown to the creator<input name="reason" maxlength="200" autocomplete="off"></label>')}${sheet('lcDest', 'Set destination', 'destination', '<label class="v-fld">Destination (https)<input name="destination_url" maxlength="480" autocomplete="off"></label>')}`);
}

function bulkPreviewPage(p, f, b, csrf, back) {
  const hidden_ = Object.entries({ action: b.action, reason: b.reason, destination_url: b.destination_url, template: f.template || '', creators: (f.creators || []).join(','), links: (f.links || []).join(',') }).filter(([, v]) => v).map(([k, v]) => hidden(k, v)).join('');
  const what = { pause: 'Pause', resume: 'Resume', destination: 'Set the destination of' }[b.action] || 'Change';
  const apply = p.over || !p.count ? '' : form(csrf, '/admin/links/control/bulk/apply', `${hidden_}${hidden('expected', p.count)}<div class="v-acts">${btn(`${what} ${p.count} ${p.count === 1 ? 'link' : 'links'}`)}<a class="kb kb-t" href="${back}">Back</a></div>`);
  return screen(`${tabs('control')}${head('Bulk preview', `${p.count} ${p.count === 1 ? 'link' : 'links'}${p.over ? ', too many. Narrow the selection' : ''}.`)}
<div class="v-list"><div class="v-row v-al v-hd"><span>Link</span><span>Status</span></div>${p.sample.map(l => `<div class="v-row v-al"><span>${e(l.campaign)}</span><span>${dot(l.status)}${STATE[l.status]?.[1] || e(l.status)}</span></div>`).join('')}</div>${apply || `<div class="v-acts"><a class="kb kb-g" href="${back}">Back</a></div>`}`);
}

function linkPage(x, csrf, msg, env) {
  const l = x.link, local = v => v ? new Date(v).toISOString().slice(0, 16) : '', k = state(l);
  const hist = x.history.map(h => `<div class="v-row v-hy"><span>${e(h.actor)}</span><span class="m">${e(ago ? ago(h.ts) : h.ts)}</span><span class="r">${h.before ? form(csrf, `/admin/links/control/${l.id}/undo`, `${hidden('change', h.id)}<button class="kb kb-g kb-s" type="submit">Undo</button>`, 'inl') : '<span class="m">Created</span>'}</span></div>`).join('');
  const filtered = x.filtered.map(f => `${f.n} ${e(f.reason)}`).join(', ') || 'No filtered clicks in 30 days.';
  return screen(`${tabs('control')}${head(`${l.slug || ''}/${l.campaign}`, l.display_name, '<a class="kb kb-g" href="/admin/links/control">Back to links</a>')}${said(msg)}
<p class="v-ghln">${dot(k)}${STATE[k][1]}${l.status_reason ? ': ' + e(l.status_reason) : ''}. ${filtered}</p>
${sec('Status', 'Paused and archived links stop crediting. The creator sees the reason.', form(csrf, `/admin/links/control/${l.id}/status`, `${srow('Status', '', 'status', l.status, [['active', 'Active'], ['paused', 'Paused'], ['archived', 'Archived']])}${row('Reason', 'Shown to the creator.', inp('reason', l.status_reason, 'Reason'))}${btn('Save status')}`))}
${sec('Destination', 'Empty sends people to the workshop page.', form(csrf, `/admin/links/control/${l.id}/destination`, `${row('Destination', 'An https address.', inp('destination_url', l.destination_url, 'Destination'))}${row('Expires', 'UTC.', inp('expires_at', local(l.expires_at), 'Expires', ' type="datetime-local"'))}${row('After it expires, send to', 'An https address.', inp('expired_url', l.expired_url, 'After it expires, send to'))}${btn('Save destination')}`))}
${l.is_default ? '' : sec('Campaign name', 'A new name goes live. The old one keeps crediting this link for a while.', form(csrf, `/admin/links/control/${l.id}/rotate`, btn('Rotate campaign name', false)))}
${x.aliases.length ? sec('Old names still working', '', `<div class="v-list">${x.aliases.map(a => `<div class="v-row v-al"><span>${e(a.campaign)}</span><span class="m">until ${e(new Date(a.expires_at).toISOString().slice(0, 10))}</span></div>`).join('')}</div>`) : ''}
${sec('History', 'Newest first. Undo restores what the change replaced.', `<div class="v-list">${hist}</div>`)}`);
}

function settingsPage(s, csrf, msg, templates) {
  const f = (k, label, hint) => row(label, hint, inp(k, s[k], label));
  return screen(`${tabs('settings')}${head('Links settings', '')}${said(msg)}${form(csrf, '/admin/links/control/settings', `
${sec('Counting', 'Applies to every creator.', `${f('max_active_links', 'Active links per creator', '')}${f('repeat_window_minutes', 'Repeat window, minutes', 'The same person inside this window is one click.')}${f('slug_creator_changes', 'Link name changes a creator may make', '')}${f('alias_days', 'Days an old name keeps working', '')}`)}
${sec('Credit', 'Who gets the sale.', `${srow('A typed referral code beats the cookie', '', 'code_wins', s.code_wins, [['on', 'On'], ['off', 'Off']])}${srow('A creator buying through their own link', '', 'self_referral', s.self_referral, [['hold', 'Hold for review'], ['block', 'Block']])}${srow('Credit only creators who finished onboarding', 'Off lets links work from day one.', 'require_onboarding', s.require_onboarding, [['off', 'Off'], ['on', 'On']])}`)}
${sec('Links', 'Where they point.', `${srow('A paused link goes to', '', 'paused_behaviour', s.paused_behaviour, [['workshop_page', 'The workshop page']])}${row('Link host', 'Such as https://go.example.com. Empty uses the site.', inp('link_host', s.link_host, 'Link host'))}${srow('Template every new creator gets', '', 'default_template_id', s.default_template_id, [['', 'None'], ...templates.map(t => [t.id, t.name])])}${btn('Save settings')}`)}`)}`);
}

// Commissions held for a look (self-referral, a code that beat a cookie, a flagged sign-up, a paused creator). Nothing moves until the owner decides.
// Why a commission is held, in words. Flags come from store.credit and payments.syncCommission.
const FLAG = { self_referral: 'Buyer matches the creator', same_ip_as_creator: 'Same network as the creator', creator_paused: 'Creator was paused', creator_inactive: 'Creator was inactive',
  disposable_email: 'Throwaway email address', code_cookie_conflict: 'Code and link point to different creators', no_agreement: 'Creator had not signed the agreement' };
const why = flags => (flags || []).map(f => FLAG[f] || String(f).replace(/_/g, ' ')).join('. ') || 'Held for review';
const dayOf = t => new Date(t).toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', year: 'numeric' });
// Review: payments Stripe could not match to the seat product, then commissions held for review. Both need the owner before anything is payable.
function heldPage(list, csrf, msg, pays = []) {
  const rows = list.map(c => `<div class="v-row v-hc"><span><b class="fw5">${e(c.display_name)}</b><small>Sale ${e(dayOf(c.ts))}. ${e(why(c.flags))}</small></span><span class="r">${e(money(Number(c.amount), 'aud'))}</span>
    ${form(csrf, `/admin/commissions/${c.id}/review`, `<input class="v-pin" name="reason" maxlength="200" placeholder="Reason" aria-label="Reason" autocomplete="off"><button class="kb kb-p kb-s" type="submit" name="decision" value="approve">Approve</button><button class="kb kb-g kb-s" type="submit" name="decision" value="void">Void</button>`, 'v-hold')}</div>`).join('');
  const prow = p => `<div class="v-row v-hc" id="payment-${e(p.id)}"><span><b class="fw5">${e(p.buyer || 'Unknown buyer')}</b><small>Paid ${e(dayOf(p.ts))}. Not matched to the partner seat product</small></span><span class="r">${e(money(Number(p.gross), p.currency))}</span>
    ${form(csrf, `/admin/commissions/payments/${p.id}/approve`, '<button class="kb kb-p kb-s" type="submit">Count as a partner seat</button>', 'v-hold')}</div>`;
  const payBlock = pays.length ? `<h2 class="v-h2">Payments to check</h2><div class="v-list"><div class="v-row v-hc v-hd"><span>Buyer</span><span class="r">Amount</span><span></span></div>${pays.map(prow).join('')}</div>` : '';
  const heldBlock = `<h2 class="v-h2">Held commissions</h2>${list.length ? `<div class="v-list"><div class="v-row v-hc v-hd"><span>Creator</span><span class="r">Amount</span><span></span></div>${rows}</div>` : '<p class="v-more crs-empty">Nothing is held.</p>'}`;
  return screen(`${head('Review sales', '')}${said(msg)}${payBlock}${heldBlock}`);
}

module.exports = { heldPage, controlPage, bulkPreviewPage, linkPage, settingsPage, screen, head, form, btn, row, inp, sel, sec, said };
