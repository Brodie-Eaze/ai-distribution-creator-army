// Links control (spec 9): list, one link, bulk change, settings, held commissions. Markup follows the console classes (Payouts rows, Settings rows, pill buttons); no cards, no icons.
const { e, ago, money, hidden } = require('./console-shell');

// Every action here lands with the console's shared result line (results.js, ca_said); the pages only show it.
const said = text => text ? `<p class="v-said" role="status"><span>${e(text)}</span></p>` : '';
const screen = inner => `<section class="screen" id="s-lc"><div class="wrap">${inner}</div></section>`;
const head = (title, sub, acts = '') => `<div class="ph"><div><h1>${e(title)}</h1>${sub ? `<p>${e(sub)}</p>` : ''}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
const form = (csrf, action, inner, cls = '') => `<form method="post" action="${action}"${cls ? ` class="${cls}"` : ''}>${hidden('csrf', csrf)}${inner}</form>`;
const btn = (text, primary = true, extra = '') => `<button class="kb ${primary ? 'kb-p' : 'kb-g'}" type="submit"${extra}>${e(text)}</button>`;
const sel = (name, value, options, cls = 'v-sel', wrap = 'v-selw', aria = '') => `<span class="${wrap}"><select class="${cls}" name="${name}"${aria ? ` aria-label="${e(aria)}"` : ''}>${options.map(([k, t]) => `<option value="${e(k)}"${String(k) === String(value ?? '') ? ' selected' : ''}>${e(t)}</option>`).join('')}</select></span>`;
// A Settings style row, modelled on Vercel's settings rows: the label on the left, the control on the right, no helper line.
const row = (label, control) => `<label class="st-r"><span><b>${e(label)}</b></span>${control}</label>`;
const inp = (name, value, label, extra = '') => `<input class="st-in" name="${name}" value="${e(value ?? '')}" aria-label="${e(label)}" autocomplete="off"${extra}>`;
const srow = (label, name, value, options) => row(label, sel(name, value, options, 'st-in', 'v-selw st-selw', label));
const sec = (title, inner) => `<section class="st-sec"><div class="st-h"><h2>${e(title)}</h2></div><div class="st-b">${inner}</div></section>`;
const tabs = on => `<nav class="ptabs" aria-label="Links">${[['/admin/links', 'Performance', 'perf'], ['/admin/links/control', 'Control', 'control'], ['/admin/links/control/settings', 'Settings', 'settings']].map(([h, t, k]) => `<a href="${h}"${k === on ? ' class="on" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
const state = l => l.status === 'active' ? (l.expires_at && new Date(l.expires_at) < new Date() ? 'expired' : 'active') : l.status;
// Status is neutral text, never a coloured dot.
const STATE = { active: 'Active', paused: 'Paused', archived: 'Archived', expired: 'Expired' };
const name = l => `${l.slug || ''}${l.is_default ? '' : '/' + l.campaign}`;

// last.bulk: the bulk change just applied, so it can be undone.
function controlPage(d, q, csrf, msg, templates, last = {}) {
  const filtered = q.search || q.status || q.health || q.template;
  const filters = `<form method="get" action="/admin/links/control" class="v-lcf" role="search"><label class="v-srch"><input id="lcQ" name="search" value="${e(q.search || '')}" placeholder="Search name or campaign" aria-label="Search name or campaign" autocomplete="off"></label>
${sel('status', q.status, [['', 'Any status'], ['active', 'Active'], ['paused', 'Paused'], ['archived', 'Archived']], 'v-sel', 'v-selw', 'Status')}${sel('health', q.health, [['', 'Any health'], ['failing', 'Failing']], 'v-sel', 'v-selw', 'Health')}${sel('template', q.template, [['', 'Any template'], ...templates.map(t => [t.id, t.name])], 'v-sel', 'v-selw', 'Template')}${filtered ? '<a class="v-clr" href="/admin/links/control">Clear</a>' : ''}</form>`;
  const rows = d.rows.map(l => { const label = STATE[state(l)];
    return `<label class="v-row v-lc go"><span><input type="checkbox" data-lk value="${e(l.id)}" aria-label="Select ${e(name(l))}"></span><span><a class="v-lkn" href="/admin/links/control/${l.id}">${e(name(l))}</a><small>${e(l.display_name)}${l.paused_at ? ', creator paused' : ''}</small></span>
    <span>${label}${l.health === 'failing' ? ', destination failing' : ''}</span><span class="r">${l.clicks_30d}</span></label>`; }).join('');
  const list = d.rows.length ? `<div class="v-list" id="lcRows"><div class="v-row v-lc v-hd"><span><input type="checkbox" id="lcAll" aria-label="Select all"></span><span>Link</span><span>Status</span><span class="r">Clicks<span class="v-xs">, 30 days</span></span></div>${rows}</div>` : '<p class="v-more crs-empty">No links match.</p>';
  const next = d.more || d.page ? `<div class="v-lcn">${d.page ? `<a class="kb kb-g kb-s" href="?${new URLSearchParams({ ...q, page: d.page - 1 })}">Previous</a>` : ''}${d.more ? `<a class="kb kb-g kb-s" href="?${new URLSearchParams({ ...q, page: d.page + 1 })}">Next</a>` : ''}</div>` : '';
  const sheet = (id, title, action, field) => `<dialog class="v-sheet" id="${id}" aria-label="${title}"><form class="v-sh" method="post" action="/admin/links/control/bulk/preview"><button class="kp-x" type="button" data-close aria-label="Close">×</button><p class="v-k">${title}</p>${hidden('csrf', csrf)}${hidden('action', action)}<input type="hidden" name="links" value="">${field}
    <p class="v-shnote">You see how many links this changes before anything is saved.</p><div class="v-acts"><button class="kb kb-p" type="submit">Preview</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>`;
  const bar = `<form class="v-fbar" id="lbar" method="post" action="/admin/links/control/bulk/preview" role="toolbar" aria-label="Selection">${hidden('csrf', csrf)}<input type="hidden" name="links" value=""><span><b id="lbarN"></b></span>
<button class="kb kb-g" type="button" data-open="lcPause">Pause</button><button class="kb kb-g" type="submit" name="action" value="resume">Resume</button><button class="kb kb-g" type="button" data-open="lcDest">Set destination</button><button class="v-fx" type="button" id="lbarX" aria-label="Clear selection">×</button></form>`;
  const undoBulk = last.bulk ? form(csrf, `/admin/links/control/bulk/${last.bulk}/undo`, `<div class="v-acts">${btn('Undo this change', false)}</div>`) : '';
  return screen(`${tabs('control')}${head('Links control', '')}${said(msg)}${undoBulk}${filters}${list}${next}${bar}
${sheet('lcPause', 'Pause links', 'pause', '<label class="v-fld">Reason, shown to the creator<input name="reason" maxlength="200" autocomplete="off"></label>')}${sheet('lcDest', 'Set destination', 'destination', '<label class="v-fld">Destination (https)<input name="destination_url" maxlength="480" autocomplete="off"></label>')}`);
}

function bulkPreviewPage(p, f, b, csrf, back, msg = '') {
  const hidden_ = Object.entries({ action: b.action, reason: b.reason, destination_url: b.destination_url, template: f.template || '', creators: (f.creators || []).join(','), links: (f.links || []).join(',') }).filter(([, v]) => v).map(([k, v]) => hidden(k, v)).join('');
  const what = { pause: 'Pause', resume: 'Resume', destination: 'Set the destination of' }[b.action] || 'Change';
  const apply = p.over || !p.count ? '' : form(csrf, '/admin/links/control/bulk/apply', `${hidden_}${hidden('expected', p.count)}<div class="v-acts">${btn(`${what} ${p.count} ${p.count === 1 ? 'link' : 'links'}`)}<a class="kb kb-t" href="${back}">Back</a></div>`);
  return screen(`${tabs('control')}${head('Bulk preview', `${p.count} ${p.count === 1 ? 'link' : 'links'}${p.over ? ', too many. Narrow the selection' : ''}.`)}${said(msg)}
<div class="v-list"><div class="v-row v-al v-hd"><span>Link</span><span>Status</span></div>${p.sample.map(l => `<div class="v-row v-al"><span>${e(l.campaign)}</span><span>${STATE[l.status] || e(l.status)}</span></div>`).join('')}</div>${apply || `<div class="v-acts"><a class="kb kb-g" href="${back}">Back</a></div>`}`);
}

function linkPage(x, csrf, msg, env) {
  const l = x.link, local = v => v ? new Date(v).toISOString().slice(0, 16) : '', k = state(l);
  const hist = x.history.map(h => `<div class="v-row v-hy"><span>${e(h.actor)}</span><span class="m">${e(ago ? ago(h.ts) : h.ts)}</span><span class="r">${h.before ? form(csrf, `/admin/links/control/${l.id}/undo`, `${hidden('change', h.id)}<button class="kb kb-g kb-s" type="submit">Undo</button>`, 'inl') : '<span class="m">Created</span>'}</span></div>`).join('');
  const filtered = x.filtered.map(f => `${f.n} ${e(f.reason)}`).join(', ') || 'No filtered clicks in 30 days.';
  return screen(`${tabs('control')}${head(`${l.slug || ''}/${l.campaign}`, l.display_name, '<a class="kb kb-g" href="/admin/links/control">Back to links</a>')}${said(msg)}
<p class="v-ghln">${STATE[k]}${l.status_reason ? ': ' + e(l.status_reason) : ''}. ${filtered}</p>
${sec('Status', form(csrf, `/admin/links/control/${l.id}/status`, `${srow('Status', 'status', l.status, [['active', 'Active'], ['paused', 'Paused'], ['archived', 'Archived']])}${row('Reason, shown to the creator', inp('reason', l.status_reason, 'Reason'))}${btn('Save status')}`))}
${sec('Destination', form(csrf, `/admin/links/control/${l.id}/destination`, `${row('Destination', inp('destination_url', l.destination_url, 'Destination', ' type="url" inputmode="url" placeholder="The workshop page"'))}${row('Expires, UTC', inp('expires_at', local(l.expires_at), 'Expires', ' type="datetime-local"'))}${row('After it expires, send to', inp('expired_url', l.expired_url, 'After it expires, send to', ' type="url" inputmode="url" placeholder="https://"'))}${btn('Save destination')}`))}
${l.is_default ? '' : sec('Campaign name', form(csrf, `/admin/links/control/${l.id}/rotate`, btn('Rotate campaign name', false)))}
${x.aliases.length ? sec('Old names still working', `<div class="v-list">${x.aliases.map(a => `<div class="v-row v-al"><span>${e(a.campaign)}</span><span class="m">until ${e(new Date(a.expires_at).toISOString().slice(0, 10))}</span></div>`).join('')}</div>`) : ''}
${sec('History', `<div class="v-list">${hist}</div>`)}`);
}

function settingsPage(s, csrf, msg, templates) {
  const f = (k, label, extra = '') => row(label, inp(k, s[k], label, extra));
  return screen(`${tabs('settings')}${head('Links settings', '')}${said(msg)}${form(csrf, '/admin/links/control/settings', `
${sec('Counting', `${f('max_active_links', 'Active links per creator')}${f('repeat_window_minutes', 'Repeat window, minutes')}${f('slug_creator_changes', 'Link name changes a creator may make')}${f('alias_days', 'Days an old name keeps working')}`)}
${sec('Credit', `${srow('A typed referral code beats the cookie', 'code_wins', s.code_wins, [['on', 'On'], ['off', 'Off']])}${srow('A creator buying through their own link', 'self_referral', s.self_referral, [['hold', 'Hold for review'], ['block', 'Block']])}${srow('A sale whose click cannot be proven to come first', 'unproven_order', s.unproven_order, [['hold', 'Hold for review'], ['accept', 'Credit by recorded time']])}${srow('Credit only creators who finished onboarding', 'require_onboarding', s.require_onboarding, [['off', 'Off'], ['on', 'On']])}`)}
${sec('Links', `${srow('A paused link goes to', 'paused_behaviour', s.paused_behaviour, [['workshop_page', 'The workshop page']])}${f('link_host', 'Link host', ' placeholder="https://go.example.com"')}${srow('Template every new creator gets', 'default_template_id', s.default_template_id, [['', 'None'], ...templates.map(t => [t.id, t.name])])}${btn('Save settings')}`)}`)}`);
}

// Commissions held for a look (self-referral, a code that beat a cookie, a flagged sign-up, a paused creator). Nothing moves until the owner decides.
// Why a commission is held, in words. Flags come from store.credit and payments.syncCommission.
const FLAG = { self_referral: 'Buyer matches the creator', same_ip_as_creator: 'Same network as the creator', creator_paused: 'Creator was paused', creator_inactive: 'Creator was inactive',
  disposable_email: 'Throwaway email address', code_cookie_conflict: 'Code and link point to different creators', no_agreement: 'Creator had not signed the agreement',
  click_unclear: 'Their browser also clicked another creator, and who made that click is not certain',
  unclear_order: 'The records cannot prove the click came before the payment' };
const why = flags => (flags || []).map(f => FLAG[f] || String(f).replace(/_/g, ' ')).join('. ') || 'Held for review';
const dayOf = t => new Date(t).toLocaleDateString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', year: 'numeric' });
// Review: payments Stripe could not match to the seat product, then commissions held for review. Both need the owner before anything is payable.
const pager = p => p && (p.at || p.more) ? `<div class="v-lcn">${p.at ? `<a class="kb kb-g kb-s" href="?page=${p.at - 1}">Previous</a>` : ''}${p.more ? `<a class="kb kb-g kb-s" href="?page=${p.at + 1}">Next</a>` : ''}</div>` : '';
// The newest record on the page goes with the answer, so one that arrives in between is not taken as read.
const seen = c => `<input type="hidden" name="seen" value="${e(c.seen || 0)}">`;
function heldPage(list, csrf, msg, pays = [], late = [], pages = null) {
  const rows = list.map(c => `<div class="v-row v-hc"><span><b class="fw5">${e(c.display_name)}</b><small>Sale ${e(dayOf(c.ts))}. ${e(why(c.flags))}</small>${c.evidence ? `<small>${e(c.evidence)}</small>` : ''}</span><span class="r">${e(money(Number(c.amount), 'aud'))}</span>
    ${form(csrf, `/admin/commissions/${c.id}/review`, `${seen(c)}<input class="v-pin" name="reason" maxlength="200" placeholder="Reason" aria-label="Reason" autocomplete="off"><button class="kb kb-p kb-s" type="submit" name="decision" value="approve">Approve</button><button class="kb kb-g kb-s" type="submit" name="decision" value="void">Void</button>`, 'v-hold')}</div>`).join('');
  const prow = p => `<div class="v-row v-hc" id="payment-${e(p.id)}"><span><b class="fw5">${e(p.buyer || 'Unknown buyer')}</b><small>Paid ${e(dayOf(p.ts))}. Not matched to the partner seat product</small></span><span class="r">${e(money(Number(p.gross), p.currency))}</span>
    ${form(csrf, `/admin/commissions/payments/${p.id}/approve`, '<button class="kb kb-p kb-s" type="submit">Count as a partner seat</button>', 'v-hold')}</div>`;
  const payBlock = pays.length ? `<h2 class="v-h2">Payments to check</h2><div class="v-list"><div class="v-row v-hc v-hd"><span>Buyer</span><span class="r">Amount</span><span></span></div>${pays.map(prow).join('')}</div>` : '';
  const heldBlock = `<h2 class="v-h2">Held commissions</h2>${list.length ? `<div class="v-list"><div class="v-row v-hc v-hd"><span>Creator</span><span class="r">Amount</span><span></span></div>${rows}</div>` : `<p class="v-more crs-empty">${pages?.at || pages?.held ? 'No held commissions on this page.' : 'Nothing is held.'}</p>`}`;
  const lrow = c => `<div class="v-row v-hc"><span><b class="fw5">${e(c.display_name)}</b><small>Sale ${e(dayOf(c.ts))}. ${c.status === 'paid' ? 'Already paid' : 'Already decided'}. New records since</small><small>${e(c.evidence)}</small></span><span class="r">${e(money(Number(c.amount), 'aud'))}</span>
    ${form(csrf, `/admin/commissions/${c.id}/review`, seen(c) + '<input class="v-pin" name="reason" maxlength="200" placeholder="Reason" aria-label="Reason" autocomplete="off"><button class="kb kb-p kb-s" type="submit" name="decision" value="keep">Keep as it is</button>', 'v-hold')}</div>`;
  const lateBlock = late.length ? `<h2 class="v-h2">Decided sales with new records</h2><div class="v-list"><div class="v-row v-hc v-hd"><span>Creator</span><span class="r">Amount</span><span></span></div>${late.map(lrow).join('')}</div>` : '';
  return screen(`${head('Review sales', '')}${said(msg)}${payBlock}${lateBlock}${heldBlock}${pager(pages)}`);
}

module.exports = { pager, heldPage, controlPage, bulkPreviewPage, linkPage, settingsPage, screen, head, form, btn, row, inp, sel, sec, said };
