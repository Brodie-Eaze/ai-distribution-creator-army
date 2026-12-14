// Connections page: one logo tile per real service in groups, setup in a sheet, and a link straight to the vendor to get keys.
// Layout and class names follow docs/comp/console-comp.html. Secrets are never printed: a saved key shows only "Set. Leave blank to keep it".
const { escape: e, hidden } = require('../../../backend/lib/portal-views');
const { st } = require('./console-shell');
const LOGO = require('./logos');

const MARK = { ghl: 'HL', apify: 'A', manual: 'S' };
function logo(id) {
  const g = LOGO[id], hex = g ? g.hex : '27272A';
  return `<span class="cx-lg"${st({ '--hx': '#' + hex })}>${g ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="${g.path}"/></svg>` : `<b>${e(MARK[id] || id.slice(0, 2).toUpperCase())}</b>`}</span>`;
}
const GET = { zoom: 'https://marketplace.zoom.us/develop/create', sms: 'https://console.twilio.com', ghl: 'https://app.gohighlevel.com', apify: 'https://console.apify.com/settings/integrations',
  youtube: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com', claude: 'https://claude.ai/download', stripe: 'https://dashboard.stripe.com/apikeys',
  google: 'https://console.cloud.google.com/apis/credentials', postmark: 'https://account.postmarkapp.com/servers', tiktok: 'https://developers.tiktok.com' };
const TAG = { zoom: 'Live workshops', email: 'Email to creators', sms: 'Texts via Twilio', postmark: 'Workshop email', google: 'Sign in for your team', stripe: 'Read only', ghl: 'Optional copy', claude: 'Run it from Claude' };
const GROUP_OF = { zoom: 'Workshops and messages', email: 'Workshops and messages', sms: 'Workshops and messages', postmark: 'Workshops and messages', google: 'Workshops and messages', ghl: 'Optional' };
const EVENT = { 'integration save': 'Keys saved', 'integration enable': 'Turned on', 'integration disable': 'Turned off', 'integration ok': 'Checked the connection', 'integration error': 'The check failed',
  'integration disconnect': 'Disconnected, keys removed', 'connector save': 'Keys saved', 'connector enable': 'Turned on', 'connector disable': 'Turned off', 'connector disconnect': 'Disconnected, keys removed' };
const when = d => new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Brisbane', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(d)).replace(/,/g, '');

const field = (id, f) => `<label class="v-fld"><span>${e(f.label)}${f.secret && f.set ? '<em class="cx-set">Key set</em>' : ''}</span><input name="${e(f.key)}" id="${e(id + '-' + f.key)}" ${f.secret ? `type="password" autocomplete="off" placeholder="${f.set ? 'Set. Leave blank to keep it' : ''}"` : `type="text" value="${e(f.value || '')}" autocomplete="off"`} maxlength="500"></label>`;
const clearBox = f => f.secret && f.set ? `<label class="cx-chk"><input type="checkbox" name="clear_${e(f.key)}"> Clear the saved ${e(f.label.toLowerCase())}</label>` : '';

// One tile and its sheet. c: { id, name, tag, state: 'on'|'off'|'none'|'error', group, body, soon }
const tile = c => {
  const label = c.state === 'on' ? '<i class="cx-dot"></i>Connected' : c.state === 'error' ? '<i class="cx-dot cx-bad"></i>Needs attention' : c.state === 'off' ? 'Off · keys kept' : e(c.tag);
  if (c.soon) return `<div class="cx-t" aria-label="${e(c.name)}">${logo(c.logo || c.id)}<div class="cx-tx"><b>${e(c.name)}</b><span>${e(c.tag)}</span></div><span class="cx-soon">Soon</span></div>`;
  return `<div class="cx-t go${c.state === 'on' ? ' on' : ''}${c.id === 'ghl' ? ' wide' : ''}" data-open="cx-${e(c.id)}" role="button" tabindex="0" aria-label="${e(c.name)}">${logo(c.logo || c.id)}<div class="cx-tx"><b>${e(c.name)}</b><span>${label}</span></div><span class="kb ${c.state === 'none' ? 'kb-p' : 'kb-g'}">${c.state === 'none' ? 'Connect' : 'Manage'}</span></div>`;
};
const sheet = (c, inner) => `<dialog id="cx-${e(c.id)}" class="v-sheet cx-sheet" aria-labelledby="cx-${e(c.id)}-t"><div class="v-sh"><button class="kp-x" type="button" data-close aria-label="Close">×</button>
<p class="v-k">Connections · ${e(c.group)}</p><div class="cx-hd">${logo(c.logo || c.id)}<div><h2 id="cx-${e(c.id)}-t">${e(c.name)}</h2><p class="cx-st">${c.state === 'on' ? '<i class="cx-dot"></i>Connected' : c.state === 'error' ? '<i class="cx-dot cx-bad"></i>Needs attention' : c.state === 'off' ? 'Off. Keys kept, nothing runs.' : 'Not connected'}</p></div></div>
<p class="v-shsub">${e(c.tag)}.</p>${inner}</div></dialog>`;

const events = (list = []) => list.length ? `<div class="cx-log"><p class="v-k">Recent events</p><ul>${list.slice(0, 5).map(x => `<li><span>${e(when(x.ts))}</span><span>${e(EVENT[x.action] || x.action)}</span></li>`).join('')}</ul></div>` : '';
const disconnect = (action, name, csrf) => `<details class="cx-dis"><summary class="kb kb-t">Disconnect</summary><p>Disconnect ${e(name)}? It stops now and the saved keys are removed.</p><form method="post" action="${action}">${hidden('csrf', csrf)}<button class="kb kb-red kb-s" type="submit">Disconnect</button></form></details>`;
const toggle = (base, on, csrf) => `<form class="inl" method="post" action="${base}/${on ? 'disable' : 'enable'}">${hidden('csrf', csrf)}<button class="kb kb-g" type="submit">Turn ${on ? 'off' : 'on'}</button></form>`;
const get = (id, name) => GET[id] ? `<a class="cx-get" href="${GET[id]}" target="_blank" rel="noopener noreferrer">Get your ${e(name)} keys ↗</a>` : '';

// A saved-keys connection: required fields first, the rest under More settings, then turn on or off, recent events and Disconnect.
function keyed(c, d, csrf, { base, fields, extra = '', canDisconnect = true, name }) {
  const req = fields.filter(f => f.required), more = fields.filter(f => !f.required), configured = !(c.missing || []).length, on = c.state === 'on' || c.state === 'error';
  return sheet(c, `${get(c.id, name || c.name)}${extra}<form class="cx-f" method="post" action="${base}/save">${hidden('csrf', csrf)}${req.map(f => field(c.id, f) + clearBox(f)).join('')}
${more.length ? `<details class="cx-more"><summary>More settings</summary>${more.map(f => field(c.id, f) + clearBox(f)).join('')}</details>` : ''}${c.save || ''}
<div class="v-acts"><button class="kb kb-p" type="submit">Save</button></div></form>
${configured ? `<div class="v-acts">${toggle(base, on, csrf)}</div>` : ''}${c.error ? `<p class="cx-note">${e(c.error)}</p>` : ''}${events(d.events?.[c.id])}${configured && canDisconnect ? disconnect(`${base}/disconnect`, name || c.name, csrf) : ''}`);
}

// shown: a token just created, displayed once inside the console (console-controls.md 7).
function connections(d, csrf, said = '', shown = null) {
  const P = '/admin/connectors/integrations', tiles = [], sheets = [];
  const add = (c, html) => { tiles.push(c); if (html) sheets.push(html); };
  const stateOf = i => (i.missing || []).length ? 'none' : !i.enabled ? 'off' : i.status === 'error' ? 'error' : 'on';

  // AI
  const mcp = (d.mcpTokens || []).filter(t => !t.revoked_at), mcpUrl = (d.publicUrl || '') + '/mcp';
  const claude = { id: 'claude', name: 'Claude', tag: TAG.claude, group: 'AI', state: mcp.length ? 'on' : 'none' };
  add(claude, sheet(claude, `<div class="v-fld"><span>Server URL</span><div class="cx-url"><code>${e(mcpUrl)}</code><button class="kb kb-g kb-s" type="button" data-copy="${e(mcpUrl)}">Copy</button></div></div>
<form class="cx-f" method="post" action="/admin/mcp-tokens/issue">${hidden('csrf', csrf)}${hidden('label', 'Claude')}<p class="v-k cx-k">What Claude can do</p>${(d.scopes || []).map(s => `<label class="cx-chk"><input type="checkbox" name="scope_${s.replace(':', '_')}"${s.endsWith('read') ? ' checked' : ''}> ${e(s.replace(':', ' '))}</label>`).join('')}
<div class="v-acts"><button class="kb kb-p" type="submit">Create token</button></div></form>
<p class="cx-note">${mcp.length ? `${mcp.length} active ${mcp.length === 1 ? 'token' : 'tokens'}. A token is shown once, when you create it.` : 'No tokens yet. A token is shown once, when you create it.'}</p>${get('claude', 'Claude')}`));

  // Workshops and messages, and Optional: the self-serve integrations
  for (const i of d.integrations || []) {
    const name = i.label.replace(/ \(Twilio\)/, ''), logoId = i.id, group = GROUP_OF[i.id] || 'Workshops and messages';
    const c = { id: i.id, name, tag: TAG[i.id] || '', group, state: stateOf(i), logo: logoId, missing: i.missing, error: i.status === 'error' && i.last_error ? i.last_error : '' };
    const extra = i.id === 'google' ? `<p class="cx-note">${d.googleEnv ? 'Sign-in is using the keys set on the server, which take priority over these.' : 'Add this redirect URI to your Google OAuth client:'}</p>${d.googleEnv ? '' : `<div class="cx-url"><code>${e(d.googleRedirect || '')}</code><button class="kb kb-g kb-s" type="button" data-copy="${e(d.googleRedirect || '')}">Copy</button></div>`}` : '';
    add(c, keyed(c, d, csrf, { base: `${P}/${i.id}`, fields: i.fields, extra, canDisconnect: i.id !== 'ghl', name }));
  }

  // Payments: Stripe is set with server settings, so the sheet reports and explains. It never takes a key here.
  const sp = d.stripe || {}, stripe = { id: 'stripe', name: 'Stripe', tag: TAG.stripe, group: 'Payments', state: sp.webhook ? 'on' : 'none' };
  add(stripe, sheet(stripe, `${get('stripe', 'Stripe')}<p class="cx-note">Stripe is set up with server settings, not here, so a key never passes through this page. Creator Army reads payments and fees. It never moves money.</p>
<ul class="cx-env"><li><span>Webhook secret</span><span>${sp.webhook ? 'Set' : 'Not set'}</span></li><li><span>Read key for fees</span><span>${sp.key ? 'Set' : 'Not set'}</span></li></ul>`));

  // View counts
  for (const c0 of (d.connectors || []).filter(x => x.kind !== 'mcp')) {
    const key = ['youtube', 'tiktok', 'instagram', 'apify'].find(k => c0.id.includes(k)) || (c0.kind === 'manual' ? 'manual' : c0.id);
    const name = c0.label.replace(/ Data API| official API/, '');
    const c = { id: c0.id, logo: key, name, tag: 'View counts', group: 'View counts', state: (c0.missing || []).length ? 'none' : !c0.enabled ? 'off' : c0.status === 'error' ? 'error' : 'on', missing: c0.missing, error: c0.status === 'error' && c0.last_error ? c0.last_error : '', soon: c0.stub };
    c.save = `<label class="cx-chk"><input type="checkbox" name="auto_verify"${c0.auto_verify ? ' checked' : ''}> Count views without review</label>`;
    add(c, c.soon ? '' : keyed(c, d, csrf, { base: `/admin/connectors/${c0.id}`, fields: c0.fields, name }));
  }

  const order = ['AI', 'Workshops and messages', 'Payments', 'View counts', 'Optional'];
  const groups = order.map(g => { const list = tiles.filter(t => t.group === g); return list.length ? `<section class="cx-sec"><h2>${e(g)}</h2><div class="cx-grid">${list.map(tile).join('')}</div></section>` : ''; }).join('');
  return `<section class="screen" id="s-connections"><div class="wrap">${require('./console-team').tabs('connections')}
<div class="ph"><div><h1>Connections</h1></div></div>
${said ? `<p class="v-said" id="cxSaid" role="status"><span>${e(said)}</span></p>` : '<p class="v-said" id="cxSaid" role="status" hidden></p>'}${shown ? `<div class="v-said" id="token" role="status"><span>New token. This is the only time it is shown.</span><div class="cx-url"><code>${e(shown)}</code><button class="kb kb-g kb-s" type="button" data-copy="${e(shown)}">Copy</button></div></div>` : ''}
${groups}<p class="cx-dev"><a href="${P}?view=classic">Developer tools</a><span>Partner apps, webhooks, inbound hooks and the GoHighLevel import.</span></p>
${sheets.join('')}</div></section>`;
}
module.exports = { connections, logo };
