// Links control (spec 9): list, one link, bulk change, settings. Markup follows the console classes; no cards, no icons.
const { e, ago } = require('./console-shell');

const MSG = { saved: 'Saved.', undone: 'Change undone.', paused: 'Creator paused. Their links stop crediting.', resumed: 'Creator resumed.', slug: 'Link name changed. The old one keeps working.', rotated: 'Link rotated. The old name still works for a while.', bulk: 'Bulk change applied.', settings: 'Settings saved.' };
const said = k => MSG[k] ? `<p class="v-said" role="status"><span>${e(MSG[k])}</span></p>` : '';
const form = (csrf, action, inner, cls = '') => `<form method="post" action="${action}" class="${cls}"><input type="hidden" name="csrf" value="${e(csrf)}">${inner}</form>`;
const input = (name, value, label, extra = '') => `<label class="st-lab">${e(label)}<input class="st-in" name="${name}" value="${e(value ?? '')}" autocomplete="off"${extra}></label>`;
const select = (name, value, label, options) => `<label class="st-lab">${e(label)}<select class="st-in" name="${name}">${options.map(([k, t]) => `<option value="${e(k)}"${String(k) === String(value) ? ' selected' : ''}>${e(t)}</option>`).join('')}</select></label>`;
const btn = (text, primary = true) => `<button class="kb ${primary ? 'kb-p' : 'kb-g'}" type="submit">${e(text)}</button>`;
const tabs = on => `<nav class="ptabs" aria-label="Links">${[['/admin/links', 'Performance', 'perf'], ['/admin/links/control', 'Control', 'control'], ['/admin/links/control/settings', 'Settings', 'settings']].map(([h, t, k]) => `<a href="${h}"${k === on ? ' class="on" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
const state = l => l.status === 'active' ? (l.expires_at && new Date(l.expires_at) < new Date() ? 'expired' : 'active') : l.status;

function controlPage(d, q, csrf, msg, templates) {
  const filters = `<form method="get" action="/admin/links/control" class="lk-f">${input('search', q.search, 'Search name or campaign')}${select('status', q.status, 'Status', [['', 'Any'], ['active', 'Active'], ['paused', 'Paused'], ['archived', 'Archived']])}${select('health', q.health, 'Health', [['', 'Any'], ['failing', 'Failing']])}${select('template', q.template, 'Template', [['', 'Any'], ...templates.map(t => [t.id, t.name])])}${btn('Filter', false)}</form>`;
  const rows = d.rows.map(l => `<div class="v-row v-lk"><span><a class="lnk" href="/admin/links/control/${l.id}"><b class="fw5">${e(l.slug || '')}${l.is_default ? '' : '/' + e(l.campaign)}</b></a><small>${e(l.display_name)}${l.paused_at ? ', creator paused' : ''}</small></span>
    <span>${e(state(l))}${l.health === 'failing' ? ', destination failing' : ''}</span><span class="r">${l.clicks_30d}</span></div>`).join('') || '<p class="v-more">No links match.</p>';
  const bulk = form(csrf, '/admin/links/control/bulk/preview', `<p class="v-k">Bulk change</p>${input('template', '', 'Template id')}${input('creators', '', 'Creator ids, comma separated')}${select('action', '', 'Action', [['pause', 'Pause'], ['resume', 'Resume'], ['destination', 'Set destination']])}${input('reason', '', 'Reason (pause only)')}${input('destination_url', '', 'Destination (https)')}${btn('Preview', false)}`);
  return `${tabs('control')}${said(msg)}${filters}<div class="v-row v-lk v-hd"><span>Link</span><span>Status</span><span class="r">Clicks, 30 days</span></div>${rows}
    ${d.more ? `<p class="v-more"><a class="lnk" href="?page=${d.page + 1}">Next</a></p>` : ''}${bulk}`;
}

function bulkPreviewPage(p, f, b, csrf, back) {
  const hidden = Object.entries({ action: b.action, reason: b.reason, destination_url: b.destination_url, template: f.template || '', creators: (f.creators || []).join(',') }).filter(([, v]) => v).map(([k, v]) => `<input type="hidden" name="${e(k)}" value="${e(v)}">`).join('');
  return `${tabs('control')}<p class="v-k">Bulk preview</p><p>${p.count} links${p.over ? ' (too many, narrow the filter)' : ''}.</p>
    ${p.sample.map(l => `<div class="v-row"><span>${e(l.campaign)}</span><span>${e(l.status)}</span></div>`).join('')}
    ${p.over || !p.count ? '' : form(csrf, '/admin/links/control/bulk/apply', `${hidden}<input type="hidden" name="expected" value="${p.count}">${btn('Apply to ' + p.count + ' links')}`)}<p><a class="lnk" href="${back}">Back</a></p>`;
}

function linkPage(x, csrf, msg, env) {
  const l = x.link, local = v => v ? new Date(v).toISOString().slice(0, 16) : '';
  const hist = x.history.map(h => `<div class="v-row"><span>${e(h.actor)}</span><span>${e(ago ? ago(h.ts) : h.ts)}</span><span>${h.before ? form(csrf, `/admin/links/control/${l.id}/undo`, `<input type="hidden" name="change" value="${h.id}">${btn('Undo', false)}`) : 'Created'}</span></div>`).join('');
  return `${tabs('control')}${said(msg)}<p class="v-k">${e(l.display_name)}, ${e(l.slug || '')}/${e(l.campaign)}</p><p>${e(l.status)}${l.status_reason ? ': ' + e(l.status_reason) : ''}. ${x.filtered.map(f => `${f.n} ${e(f.reason)}`).join(', ') || 'No filtered clicks in 30 days.'}</p>
    ${form(csrf, `/admin/links/control/${l.id}/status`, `${select('status', l.status, 'Status', [['active', 'Active'], ['paused', 'Paused'], ['archived', 'Archived']])}${input('reason', l.status_reason, 'Reason, shown to the creator')}${btn('Save status')}`)}
    ${form(csrf, `/admin/links/control/${l.id}/destination`, `${input('destination_url', l.destination_url, 'Destination (https), empty for the workshop page')}${input('expires_at', local(l.expires_at), 'Expires (UTC)', ' type="datetime-local"')}${input('expired_url', l.expired_url, 'After it expires, send to')}${btn('Save destination')}`)}
    ${l.is_default ? '' : form(csrf, `/admin/links/control/${l.id}/rotate`, btn('Rotate campaign name', false))}
    ${x.aliases.length ? `<p class="v-k">Old names still working</p>${x.aliases.map(a => `<div class="v-row"><span>${e(a.campaign)}</span><span>until ${e(new Date(a.expires_at).toISOString().slice(0, 10))}</span></div>`).join('')}` : ''}
    <p class="v-k">History</p>${hist}`;
}

function settingsPage(s, csrf, msg, templates) {
  const f = (k, label) => input(k, s[k], label);
  return `${tabs('settings')}${said(msg)}${form(csrf, '/admin/links/control/settings', `${f('max_active_links', 'Active links per creator')}${f('repeat_window_minutes', 'Repeat window, minutes')}${f('slug_creator_changes', 'Link name changes a creator may make')}${f('alias_days', 'Days an old name keeps working')}
    ${select('code_wins', s.code_wins, 'A typed referral code beats the cookie', [['on', 'On'], ['off', 'Off']])}${select('self_referral', s.self_referral, 'A creator buying through their own link', [['hold', 'Hold for review'], ['block', 'Block']])}
    ${select('require_onboarding', s.require_onboarding, 'Credit only creators who finished onboarding', [['off', 'Off'], ['on', 'On']])}${select('paused_behaviour', s.paused_behaviour, 'A paused link goes to', [['workshop_page', 'The workshop page']])}
    ${f('link_host', 'Link host, such as https://go.example.com (empty for the site)')}${select('default_template_id', s.default_template_id, 'Template every new creator gets', [['', 'None'], ...templates.map(t => [t.id, t.name])])}${btn('Save settings')}`)}`;
}

// Commissions held for a look (self-referral, a code that beat a cookie, a flagged sign-up, a paused creator). Nothing moves until the owner decides.
function heldPage(list, csrf, msg) {
  const rows = list.map(c => `<div class="v-row"><span><b class="fw5">${e(c.display_name)}</b><small>${e(c.slug || '')}, ${(c.flags || []).map(e).join(', ') || 'held'}</small></span><span class="r">${e((c.amount / 100).toFixed(2))}</span>
    <span>${form(csrf, `/admin/commissions/${c.id}/review`, `<input type="hidden" name="decision" value="approve">${input('reason', '', 'Reason')}${btn('Approve')}`)}${form(csrf, `/admin/commissions/${c.id}/review`, `<input type="hidden" name="decision" value="void">${input('reason', '', 'Reason')}${btn('Void', false)}`)}</span></div>`).join('');
  return `${said(msg)}<p class="v-k">Held commissions</p>${rows || '<p class="v-more">Nothing is held.</p>'}`;
}

module.exports = { heldPage, controlPage, bulkPreviewPage, linkPage, settingsPage };
