const { framed, h1, h2, none, act, sheet, fld, chk, submit, post, tbl, date, pill, hubPill, hubAct } = require('./admin-views');
const { escape: e, hidden, page, copyLink } = require('../../../backend/lib/portal-views');
const workflows = require('../../../backend/lib/workflows');
const plugins = require('../../../backend/lib/plugins');
const pages = require('../../../backend/lib/html-pages');

const sections = {
  'custom-values': 'Custom values', 'link-templates': 'Link templates', workshops: 'Workshops',
  attribution: 'Attribution', funnels: 'Funnels', 'html-pages': 'HTML pages', workflows: 'Workflows',
  'connectors/integrations': 'Apps', unattributed: 'Unattributed sales', tasks: 'Tasks'
};
const link = (url, label) => `<a href="${e(url)}">${e(label)}</a>`;
const field = (key, label, value = '', type = 'text') => fld(e(label), `<input type="${type}" name="${key}" value="${e(value)}">`);
const area = (key, label, value = '') => fld(label, `<textarea rows="6" name="${key}">${e(value)}</textarea>`);
// Platform settings: each one gets the control that can only hold a valid answer.
const HOURS = Array.from({ length: 24 }, (_, h) => [String(h), `${(h % 12) || 12}${h < 12 ? 'am' : 'pm'}`]);
const ZONES = ['Australia/Brisbane', 'Australia/Sydney', 'Australia/Melbourne', 'Australia/Adelaide', 'Australia/Perth', 'Pacific/Auckland', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'UTC'];
const platformFields = v => select('timezone', 'Timezone', [['', 'Not set'], ...ZONES.map(z => [z, z.replace('_', ' ')])], v.timezone)
  + field('owner_notify_email', 'Send owner alerts to', v.owner_notify_email, 'email') + field('business_name', 'Business name', v.business_name)
  + select('registration_host', 'Workshop sign-up page', [['', 'Not set'], ['app', 'Creator Army page'], ['ghl', 'GoHighLevel page']], v.registration_host)
  + select('creator_sees_registrant_names', 'Creators see who signed up', [['', 'Not set'], ['no', 'No, counts only'], ['yes', 'Yes, first names']], v.creator_sees_registrant_names)
  + field('privacy_url', 'Privacy policy link', v.privacy_url, 'url') + field('terms_url', 'Terms link', v.terms_url, 'url')
  + select('quiet_start_hour', 'No messages after', [['', 'Not set'], ...HOURS], v.quiet_start_hour) + select('quiet_end_hour', 'No messages before', [['', 'Not set'], ...HOURS], v.quiet_end_hour);
const optionTags = (pairs, value) => pairs.map(([k,v]) => `<option value="${e(k)}"${String(k) === String(value) ? ' selected' : ''}>${e(v)}</option>`).join('');
const select = (key, label, pairs, value) => fld(label, `<select name="${key}">${optionTags(pairs, value)}</select>`);
const options = list => list.map(x => [x, x]);
// Empty: one short line, then the action. The icon and reason in each call site are notes for the next person, not shown.
const blank = ([, title, , cta = '']) => none(e(title) + '.', cta);
const table = (heads, rows, empty = 'Nothing here yet') => rows.length ? tbl(heads.map((x, i) => `<th${typeof rows[0][i] === 'number' ? ' class="r"' : ''}>${x}</th>`).join(''), rows.map(r => `<tr>${r.map(x => `<td${typeof x === 'number' ? ' class="r"' : ''}>${x ?? ''}</td>`).join('')}</tr>`).join('')) : blank(Array.isArray(empty) ? empty : ['dots', empty]);
// One titled block per list, with its own action on the right.
const sect = (title, inner, action = '') => h2(e(title), action) + inner;
// Money is always $6,997.00.
const aud = c => '$' + new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(c) / 100);
const pretty = x => JSON.stringify(x, null, 2);
const code = x => `<pre>${e(pretty(x))}</pre>`;
const heading = t => h2(e(t));
// Raw records stay available but folded away.
const details = (label, x) => `<details class="v-raw"><summary class="kb kb-t kb-s">${e(label)}</summary><pre>${e(pretty(x))}</pre></details>`;
// The creator portal's Workshops page keeps the portal's own table, heading and select markup.
const ltable = (heads, rows, empty) => rows.length ? `<div class="table-wrap"><table><thead><tr>${heads.map(x => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${x ?? ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : `<div class="empty"><h3>${e(empty)}</h3></div>`;
const lheading = t => `<h2 class="subh">${e(t)}</h2>`;
function owner(key, d, csrf) {
  const path = '/admin/' + key, title = sections[key];
  const form = (action, label, fields, multipart = false, cls = '') => sheet(label, label, post(`${path}/${action}`, csrf, fields + submit(label), multipart), cls);
  const button = (action, label, confirm = '') => act(`${path}/${action}`, label, csrf, '', confirm);
  const type = (value, optional = false) => select('workshop_type_id', 'Workshop type', [...(optional ? [['','Global']] : []), ...(d.types || []).filter(t => t.status === 'active').map(t => [t.id,t.name])],value);
  const named = r => field('name','Name',r?.name);
  const slug = () => field('slug','URL slug');
  const edit = r => hidden('id',r.id) + hidden('rev',r.rev);
  const person = () => select('creator_id','Creator',d.creators.map(c => [c.id,c.display_name]));
  let body = '', actions = '';
  if (key === 'tasks') {
    body = table(['Task or approval','Subject','Due',''],d.list.map(t => [
      `<b>${e(t.kind === 'approval' ? 'Approval' : 'Task')}</b><p>${e(t.title).replace(/\n/g,'<br>')}</p>` + link(`/admin/workflows/${t.workflow_id}`,t.workflow_name),
      [t.contact_id ? `Contact ${e(t.contact_id)}` : '',t.creator_id ? link(`/admin/creators/${t.creator_id}`,`Creator ${t.creator_id}`) : ''].filter(Boolean).join('<br>'),
      date(t.due_at), t.kind === 'approval' ? button(`${t.id}/approve`,'Approve') + button(`${t.id}/reject`,'Reject') : button(`${t.id}/done`,'Done')
    ]),['check','No open tasks','Tasks and approval requests from workflows appear here.']);
  }
  if (key === 'custom-values') {
    const fields = r => (r ? edit(r) : type('',true)) + named(r) + area('value','Value',r?.value);
    actions = form('save','Add value',fields(),false,'primary');
    body = sect('Values',table(['Name','Scope','Value',''],d.list.map(r => [e(r.name),e(r.type_name || 'Global'),e(r.value),form('save','Edit',fields(r),false,'ghost') + ' ' + link(`${path}?preview=${r.id}`,'Delete')]),
      ['tag','No custom values yet','Values like the workshop name or price that fill every partner link. Change one and every link updates.',form('save','Add value',fields(),false,'primary')]));
    const customField = r => named(r) + (r ? edit(r) : select('model','Record',options(['contact','registration'])) + select('data_type','Field type',options(require('../../../backend/lib/custom-values').fields.FIELD_TYPES))) +
      field('query_key','Link parameter',r?.query_key) + field('placeholder','Placeholder',r?.placeholder) + area('options','Options, one per line',(r?.options || []).join('\n')) +
      chk('capture', 'Save this link parameter on registration', r?.capture ? ' checked' : '');
    body += sect('Custom fields on links',table(['Field','Saved on','Link parameter',''],d.fields.map(f => [e(f.name),e(f.model),e(f.query_key),form('field','Edit',customField(f),false,'ghost') + link(path+'?field='+f.id,'Delete')]),
      ['columns','No custom fields yet','Add a field like a source or offer code. It rides on every partner link and is saved with each registration.']),d.fields.length ? form('field','Add custom field',customField(),false,'outline') : form('field','Add custom field',customField(),false,'outline'));
    if (d.field) body += sect('Where this field is used',details('Usage',d.fieldUses)) + button(d.field.id+'/delete-field','Delete field','Delete this custom field');
    if (d.preview) body += sect('Before you delete',details('What changes',d.preview)) + button(`${d.id}/delete`,'Delete value','Delete this value');
  }
  if (key === 'link-templates') {
    const fields = r => (r ? edit(r) : slug() + type()) + named(r) + select('destination','Destination', [['app','Workshop page'],['url','External URL']],r?.destination) + field('destination_url','External URL',r?.destination_url,'url') + area('params','Custom link parameters (JSON)',pretty(r?.params || []));
    // A template needs a workshop type to point at; with none, send the owner to make one instead of a form that can only fail.
    const noType = !(d.types || []).some(t => t.status === 'active'), create = noType ? `<a class="kb kb-p kb-s" href="/admin/workshops?view=classic">Add a workshop type first</a>` : form('save','Create template',fields(),false,'primary');
    actions = create;
    body = sect('Templates',table(['Template','Sends people to','Partner links','Status',''],d.list.map(r => [`<b class="tname">${e(r.name)}</b><span class="sub2">${e(r.workshop_type || 'Any workshop')}</span>`,r.destination === 'url' && r.destination_url ? e(String(r.destination_url).replace(/^https?:\/\//,'').slice(0,48)) : 'Workshop page',r.partner_links,pill(r.status),
      form('save','Edit',fields(r)) + form(`${r.id}/reassign`,'Reassign',hidden('rev',r.rev) + type(r.workshop_type_id) + select('session_id','Session',[['','Next session of this type'],...d.sessions.filter(w => !['ended','cancelled'].includes(w.status)).map(w => [w.id,w.title])],r.session_id)) +
      `<form class="inl" method="get">${hidden('override',r.id)}<span class="v-selw"><select class="v-sel" name="creator_id" aria-label="Creator">${optionTags(d.creators.map(c => [c.id,c.display_name]))}</select></span><button class="kb kb-g kb-s" type="submit">Partner fields</button></form>` + link(`${path}?preview=${r.id}`,'Remove')]),
      ['link','No link templates yet','A template is the link every partner gets. Point it at a workshop type and every partner link follows when dates change.',create]));
    if (d.template) body += form(`${d.template}/override`,'Save partner fields',hidden('creator_id',d.creator) + hidden('rev',d.override?.rev) + area('params','Replacement parameters (JSON)',pretty(d.override?.params || [])));
    if (d.preview) body += sect('Before you remove it',details('Usage',d.usage) + details('What changes',d.preview)) + (!Number(d.usage.clicks) && !Number(d.usage.touches) ? form(`${d.id}/delete`,'Delete template',hidden('rev',d.preview.rev) + chk('confirm', 'Delete this template and its partner fields')) : '') + form(`${d.id}/archive`,'Archive template',hidden('rev',d.preview.rev) + '<p class="muted">Posted links will use the workshop page.</p>');
  }
  if (key === 'workshops') {
    const tf = r => (r ? edit(r) : slug()) + named(r) + field('display_locale','Date locale',r?.display_locale);
    const sf = w => field('title','Session title',w?.title) + select('zoom_kind','Kind',options(['meeting','webinar']),w?.zoom_kind) + type(w?.workshop_type_id) + field('date','Local date',w?.local?.slice(0,10),'date') + field('time','Local time',w?.local?.slice(11,16),'time') + field('timezone','Timezone',w?.timezone || 'Australia/Brisbane') + area('agenda','Agenda',w?.agenda) + select('confirmation_template_id','Confirmation message',[['','None'],...d.templates.map(t=>[t.id,t.name])],w?.confirmation_template_id) + field('duration_minutes','Duration in minutes',w?.duration_minutes,'number') + field('capacity','Capacity',w?.capacity,'number') + field('attended_min_minutes','Minutes required for attendance',w?.attended_min_minutes,'number') + select('zoom_sends_emails','Zoom sends emails',options(['yes','no']),w?.zoom_sends_emails === false ? 'no' : 'yes') + select('journey','Workshop journey sends the messages',options(['no','yes']),(w ? w.journey : d.journeyOn) ? 'yes' : 'no') + (w ? chk('confirm', 'Confirm reschedule', '') : '');
    actions = form('session','Add session',sf(),false,'primary');
    body = sect('Sessions',table(['Session','Starts (Brisbane)','Status',''],d.sessions.map(w => [link(`${path}?view=classic&session=${w.id}`,w.title),date(w.starts_at),pill(w.status),['draft','scheduled'].includes(w.status) ? form(`${w.id}/save`,'Reschedule',sf(w)) + (w.status === 'draft' && d.zoom ? button(`${w.id}/schedule`,'Schedule on Zoom') : '') + (w.status === 'scheduled' ? button(`${w.id}/${w.registration_open ? 'close' : 'open'}`,w.registration_open ? 'Close registration' : 'Open registration') : '') + button(`${w.id}/cancel`,'Cancel session','Cancel this session') : '']),
      ['users','No sessions yet','Add a date for a workshop type. Partner links send people to the next open session on their own.',form('session','Add session',sf(),false,'primary')]));
    body += sect('Workshop types',table(['Name','Slug','Status',''],d.types.map(r => [e(r.name),e(r.slug),pill(r.status),form('type','Edit',tf(r),false,'ghost')]),
      ['target','No workshop types yet','']),form('type','Add workshop type',tf(),false,'outline'));
    body += sect('Message templates','',form('template','Add message template',named() + select('channel','Channel',options(['email','sms'])) + field('subject','Email subject') + area('body','Message'),false,'outline'));
    // Nothing set up yet: one first step, not three empty lists.
    if (!d.types.length && !d.sessions.length) { actions = ''; body = blank(['target','Set up your first workshop','Start with a workshop type, like a weekly intro. Then add dates, and every partner link points to the next one.',form('type','Add workshop type',tf(),false,'primary')]); }
    // Workshop link and dates first: the two things the owner changes every week. Everything below is the Zoom engine.
    const ws = d.settings || {url:'',dates:[]}, bris = v => new Date(v).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',weekday:'short',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});
    // The weekly edits sit first: the link as a settings row, the dates as a list. Each opens its own sheet; the result line says what was saved.
    const linkForm = sheet('Edit', 'Workshop link', post(`${path}/link`, csrf, fld('Where creator links send people', `<input type="url" name="url" placeholder="https://" value="${e(ws.url || ws.fallback || '')}">`) + submit('Save link')));
    const dateForm = sheet('Add date', 'Add a workshop date', post(`${path}/dates`, csrf, fld('Date', '<input type="date" name="date" required>') + fld('Time (Brisbane)', '<input type="time" name="time" required>') + fld('Title', '<input name="title" maxlength="120" placeholder="Free live workshop">') + submit('Add date')), 'primary');
    const dates = ws.dates.length ? tbl('<th>When (Brisbane)</th><th>Title</th><th></th>', ws.dates.map(r => `<tr><td>${e(bris(r.starts_at))}</td><td>${e(r.title || 'Free live workshop')}</td><td class="r">${act(`${path}/dates/${r.id}/delete`, 'Remove', csrf)}</td></tr>`).join('')) : none('No dates yet.');
    let inZoom = '';
    if (d.zoomError) inZoom = none(e(`${d.zoomError}.`),link('/admin/connectors/integrations','Open Zoom settings'));
    if (d.zoomList) { const here = new Set(d.sessions.map(w => `${w.zoom_kind}:${w.zoom_id}`)), typed = d.types.some(t => t.status === 'active');
      const use = m => { const id = hidden('zoom_kind',m.kind) + hidden('zoom_id',m.id); return typed ? form('zoom-import','Use this',id + type()) : `<form class="inl" action="${path}/zoom-import" method="post">${hidden('csrf',csrf)}${id}<button class="kb kb-p kb-s" type="submit">Use this</button></form>`; };
      const added = m => here.has(`${m.kind}:${m.id}`), right = m => m.one_off && !added(m) ? `<span class="v-hold">${use(m)}</span>` : '';
      inZoom = h2('Upcoming in Zoom') + (d.zoomList.length ? `<div class="st-b">${d.zoomList.map(m => `<div class="st-r"><span><b>${e(m.title)}</b><small>${e(bris(m.starts_at))}${added(m) ? '. Added' : m.one_off ? '' : '. Repeats, so make it a single meeting in Zoom.'}</small></span>${right(m)}</div>`).join('')}</div>` : none('No upcoming workshops in Zoom.')); }
    body = `<div class="st-b"><div class="st-r"><span><b>Workshop link</b><small>${e(ws.url || ws.fallback || 'Not set')}</small></span><span class="v-hold">${linkForm}</span></div></div>${inZoom}${h2('Upcoming dates', dateForm)}${dates}` + body;
    if (d.w) {
      const w = d.w;
      body += form(w.id+'/replay','Set replay',field('replay_url','Replay URL',w.replay_url,'url') + field('replay_expires_date','Expiry date','','date') + field('replay_expires_time','Expiry time','','time')) +
        form(w.id+'/reminder','Add reminder',select('channel','Channel',options(['email','sms'])) + select('template_id','Template',d.templates.map(v => [v.id,v.name+' ('+v.channel+')'])) + field('minutes_before','Minutes before the session','','number')) +
        table(['Reminder','Minutes before','Actions'],w.reminders.map(r => [e(r.channel),r.minutes_before,form(w.id+'/remove-reminder','Remove reminder',hidden('reminder',r.id))]),'No reminders');
    }
    if (d.guests) body += heading('Registrants and attendance') + table(['Name','Email','Status','Minutes','Attendance'],d.guests.map(g => [e(`${g.first_name} ${g.last_name}`),e(g.email),pill(g.status),g.attended_minutes,e(g.outcome)])) + (d.zoom ? button(`${d.id}/attendance`,'Import attendance') : '');
  }
  if (key === 'attribution') {
    body = `<form class="v-lcf" method="get" role="search"><label class="v-srch"><input type="email" name="email" placeholder="Contact email" aria-label="Contact email"></label><label class="v-srch"><input type="number" name="link" placeholder="Tracking link ID" aria-label="Tracking link ID"></label><button class="kb kb-p kb-s" type="submit">Look up</button></form>`;
    if (d.linkAttribution) body += table(['Link touch','When','Source','Campaign'],d.linkAttribution.map(t => [e(t.side),date(t.ts),e(t.utm_source || t.session_source),e(t.utm_campaign)]),'No attributed clicks on this link');
    if (d.timeline) body += details('First touch',d.timeline.first_attribution) + details('Latest touch',d.timeline.latest_attribution) + table(['When','Event','Creator'],d.timeline.items.map(x => [date(x.at),e(x.event || x.kind || x.type),e(x.creator_code)]));
    body += sect('Recent clicks',table(['When','Source','Contact'],d.touches.map(x => [date(x.ts),e(x.session_source),x.contact_id ? link(`${path}?contact=${x.contact_id}`,x.contact_id) : 'Anonymous']),['trend','No clicks yet','Every click on a partner link lands here with its source, so you can see who brought each registration.']));
  }
  if (key === 'funnels') {
    actions = form('create','Create funnel',named() + slug(),false,'primary');
    body = sect('Funnels',table(['Funnel','Status','Steps','Views, 30 days','Registrations, 30 days'],d.list.map(f => [link(`${path}?id=${f.id}`,f.name),pill(f.status),f.steps,f.views_30,f.registrations_30]),
      ['layers','No funnels yet','A funnel is the pages someone sees after they click a partner link. Split test each step.',form('create','Create funnel',named() + slug(),false,'primary')]));
    // The workshop page: the one page every creator link shows unless a link is pinned elsewhere.
    const m = d.master, what = h => ({'default funnel set':h.target ? 'Made the workshop page' : 'Cleared the workshop page','funnel published':'Published','funnel rolled back':'Rolled back','links moved to workshop page':'Moved pinned links','page published':'Published'})[h.action] || h.action;
    // Roll back carries what is live now, so a second press or a page left open is refused. It shows only when there is a version to go back to.
    const rollback = m?.canRollback ? sheet('Roll back','Roll back',post(`${path}/${m.id}/rollback`, csrf, hidden('live',m.live) + chk('confirm', 'Every creator link goes back to the previous version') + submit('Roll back'))) : '';
    body = sect('Workshop page',m ? table(['Page','Live since','Pinned links',''],[[link(`${path}?id=${m.id}`,m.name),date(m.live_at),m.pinned,
      rollback + (m.pinned ? button(`${m.id}/unpin`,`Move ${m.pinned} pinned ${m.pinned === 1 ? 'link' : 'links'} to it`) : '')]])
      : '<p class="v-more">Creator links open your <a class="lnk" href="/admin/workshops/page">landing page</a>.</p>') + body;
    if (d.history?.length) body += sect('Workshop page history',table(['When','What','Page','By'],d.history.map(h => [date(h.ts),e(what(h)),e(h.name || ''),e(h.by || '')])));
    if (d.f) {
      const f = d.f;
      body += heading(f.name) + form(`${f.id}/settings`,'Funnel settings',named(f) + field('slug','URL slug',f.slug) + select('workshop_type_id','Creator page template for',[['','No workshop type'],...(d.types || []).filter(t => t.status === 'active').map(t => [t.id,t.name])],f.workshop_type_id || '') + `<label><input type="checkbox" name="creators_can_link"${f.creators_can_link ? ' checked' : ''}> Available for creator links</label>`) + form(`${f.id}/step`,'Add step',slug() + select('kind','Kind',options(['page','thank_you']))) + button(`${f.id}/publish`,'Publish funnel') + button(`${f.id}/draft`,'Unpublish') + (String(m?.id) === String(f.id) ? '' : button(`${f.id}/default`,'Make this the workshop page'));
      for (const s of f.steps) {
        body += heading(s.slug) + form(`${f.id}/move`,'Move step',hidden('step',s.id) + select('direction','Direction',[['up','Earlier'],['down','Later']])) + form(`${f.id}/remove-step`,'Remove step',hidden('step',s.id));
        if (s.format === 'html') { body += link(`/admin/html-pages?id=${s.id}`,'Edit HTML'); continue; }
        body += form(`${f.id}/variant`,'Add variation',hidden('step',s.id) + named()) + table(['Variation','Weight','Actions'],s.variants.filter(v => !v.archived_at).map(v => [e(v.name),v.weight,link(`${path}/${f.id}/preview?variant=${v.id}`,'Preview') + ' ' + form(`${f.id}/content`,'Edit content',hidden('variant',v.id) + area('content','Page blocks (JSON)',pretty(v.draft))) + form(`${f.id}/weight`,'Set weight',hidden('variant',v.id) + field('weight','Weight',v.weight,'number'))]));
      }
      body += heading('Split results') + table(['Step','Variation','Views','Registrations','Seats'],d.stats.variants.map(v => [e(v.step_slug),e(v.name),v.views,v.registrations,v.seats]));
    }
  }
  if (key === 'html-pages') {
    actions = form('limits','Settings',pages.SETTING_KEYS.map(k => k === 'pages_same_origin' ? select(k, pages.SETTING_LABELS[k], [['no','No'],['yes','Yes']], d.settings[k] || 'no') : field(k, k === 'pages_host' ? 'Pages web address, like https://pages.yoursite.com' : pages.SETTING_LABELS[k], d.settings[k], k === 'pages_host' ? 'url' : /bytes|files/.test(k) ? 'number' : 'text')).join(''),false,'outline') + form('create','Upload page',named() + slug() + type('',true),false,'primary');
    body = sect('Pages',table(['Page','Status','Public address'],d.list.map(s => [link(`${path}?id=${s.id}`,s.funnel_name),pill(s.status),link(s.url,s.url)]),
      ['pen','No HTML pages yet','Bring your own landing page as HTML or a ZIP. Run variations against each other and keep the winner.',form('create','Upload page',named() + slug() + type('',true),false,'primary')]));
    if (d.p) {
      const {step,variants} = d.p;
      body += heading(step.funnel_name || step.slug) + form(`${step.id}/variant`,'Add variation',named()) + form(`${step.id}/settings`,'Registration form',select('form_mode','Which form collects registrations',options(pages.MODES),step.form_mode) + area('consent_text','Consent text',step.consent_text)) +
        form(`${step.id}/split`,'Traffic split',variants.filter(v => !v.archived_at).map(v => field(`weight_${v.id}`,v.name,v.weight,'number')).join('')) +
        table(['Variation','Status','Version','Actions'],variants.map(v => {
          const common = hidden('variant_id',v.id) + area('consent_text','Consent text',step.consent_text);
          return [e(v.name),pill(v.status),e(v.html_version_id),(v.preview ? link(v.preview,'Preview draft') : '') + form(`${step.id}/paste`,'Paste HTML',common + area('html','HTML document'),true) + form(`${step.id}/file`,'Upload HTML or ZIP',common + field('file','Choose file','','file'),true) + (v.html_version_id ? form(`${step.id}/publish`,'Publish version',hidden('variant',v.id) + hidden('version',v.html_version_id)) : '') + (v.published_version_id ? form(`${step.id}/${v.paused_at ? 'resume' : 'pause'}`,v.paused_at ? 'Republish' : 'Unpublish',hidden('variant',v.id)) : '')];
        }));
    }
  }
  if (key === 'workflows') {
    actions = form('create','Create workflow',named(),false,'primary');
    body = sect('Workflows',table(['Workflow','Status','Runs'],d.list.map(w => [link(`${path}?id=${w.id}`,w.name),pill(w.status),w.enrolled]),
      ['spark','No workflows yet','Send reminders, tag contacts or ping a creator when something happens. Each one runs on its own once enabled.',form('create','Create workflow',named(),false,'primary')]));
    if (d.w) {
      const w = d.w, cat = workflows.catalogue();
      const add = select('trigger','Trigger',cat.triggers.map(t => [t.type,t.label]),w.draft.trigger.type) + select('reenter','Allow repeat enrolment',options(['no','yes']),w.draft.settings.reenter ? 'yes' : 'no') +
        select('after','Add after',w.draft.start ? Object.values(w.draft.steps).filter(v => !v.next).map(v => [v.id,v.type+' ('+v.id+')']) : [['','Trigger']]) + select('step_type','Step',cat.steps.map(v => [v.type,v.label])) +
        field('amount','Wait duration','','number') + select('unit','Wait unit',options(cat.units)) + select('topic','Creator notification',options(cat.topics)) + field('tag','Contact tag') + field('subject','Email subject') + area('message','Email or SMS message') + area('config','Advanced step configuration (JSON)');
      body += heading(w.name) + form(`${w.id}/append`,'Add workflow step',add) + form(`${w.id}/save`,'Edit definition',select('trigger','Trigger',cat.triggers.map(t => [t.type,t.label]),w.draft.trigger.type) + area('def',`Workflow definition (JSON). Steps: ${cat.steps.map(s => e(s.type)).join(', ')}`,pretty(w.draft)) ) + button(`${w.id}/publish`,'Enable workflow','Enable this workflow for new events') + (w.status === 'published' ? button(`${w.id}/pause`,'Disable') : w.status === 'paused' ? button(`${w.id}/resume`,'Resume') : '') +
        heading('Execution log') + table(['Started','Version','Step','Status'],d.runs.map(r => [link(`${path}?id=${w.id}&run=${r.id}`,date(r.started_at)),r.version,e(r.step),pill(r.status)]));
      if (d.run) body += details('Run log',d.run.log);
    }
  }
  if (key === 'connectors/integrations') {
    const dev = form('settings','Platform settings',platformFields(d.settings) +
      `<p class="muted">Slack webhook: ${d.settings.slack_webhook_url === 'set' ? 'set' : 'not set'}</p>` + field('slack_webhook_url','Slack webhook URL, blank keeps the current one','','password') + chk('clear_slack', 'Clear Slack webhook', '')) + form('inbound','Create inbound hook',named()) + form('app','Add partner app',named()) + form('webhook','Add webhook',named() + field('url','HTTPS endpoint','','url') + select('event_types','Event',options(plugins.EVENT_TYPES)));
    body = `<div class="v-lcf">${dev}</div>` + form('sync-date','First GHL import date',field('date','Date',d.sync.start_on,'date')) + button('sync','Run read-only GHL sync') +
      heading('Partner apps') + table(['Name','Status','Keys','Actions'],d.apps.map(a => [link(path+'?app='+a.id,a.name),pill(a.status),a.active_keys,form(`${a.id}/key`,'Issue key',field('label','Label') + plugins.SCOPES.map(k => chk(k, k, '')).join('')) + button(`${a.id}/${a.status === 'suspended' ? 'activate' : 'suspend'}`,a.status === 'suspended' ? 'Activate' : 'Suspend')])) + heading('Webhooks') + table(['Name','Endpoint','Status','Actions'],d.endpoints.map(v => [link(path+'?webhook='+v.id,v.name),e(v.url),pill(v.status),button(`${v.id}/rotate`,'Rotate secret','Replace this signing secret') + button(`${v.id}/remove`,'Delete','Delete this endpoint') + button(`${v.id}/retry`,'Retry failed deliveries') + button(`${v.id}/${v.status === 'paused' ? 'unpause' : 'pause'}`,v.status === 'paused' ? 'Resume' : 'Pause')]));
    if (d.keys) body += heading('App keys') + table(['Label','Scopes','Status','Actions'],d.keys.map(k => [e(k.label),e(k.scopes.join(', ')),k.revoked_at ? 'Revoked' : 'Active',k.revoked_at ? '' : form(`${d.app}/revoke-key`,'Revoke key',hidden('key',k.id)) + form(`${d.app}/rotate-key`,'Rotate key',hidden('key',k.id))]));
    if (d.deliveries) body += heading('Recent deliveries') + table(['Created','Status','Attempts'],d.deliveries.map(v => [date(v.created_at),pill(v.status),v.attempts]));
    body += heading('Inbound hooks') + table(['Name','Path','Status','Actions'],d.inbound.map(v => [e(v.name),e('/hooks/inbound/'+v.key),pill(v.status),button(`${v.id}/inbound-rotate`,'Rotate secret','Replace this signing secret') + button(`${v.id}/inbound-${v.status === 'paused' ? 'resume' : 'pause'}`,v.status === 'paused' ? 'Resume' : 'Pause') + button(`${v.id}/inbound-delete`,'Delete','Delete this inbound hook')]));
    if (d.secret) body = h2('Copy this secret now') + `<p class="lead"><code>${e(d.secret)}</code></p>` + body;
  }
  if (key === 'unattributed') {
    actions = form('record','Record a sale',field('gross_cents','Sale in cents','','number') + field('fee_cents','Fee in cents','0','number') + field('sold_on','Sale date','','date') + field('note','Evidence note'),false,'primary');
    body = sect('Waiting for a creator',table(['Date','Sale','Fee','Net','Evidence',''],d.list.map(r => [date(r.ts),aud(r.gross),aud(r.fee),aud(r.net),e(r.note),form(`${r.id}/credit`,'Assign creator',person() + field('touched_on','Referral date','','date') + field('reason','Reason'))]),
      ['inbox','Nothing to assign','New sales that no creator link can claim land here, so you can credit the right creator by hand.']));
  }
  // A page with one section: the page title already names it, so its heading goes.
  if ((body.match(/<h2 class="v-h2">/g) || []).length === 1) body = body.replace(/^<h2 class="v-h2"><span class="v-t">[^<]*<\/span>(?:<span class="v-hold">([\s\S]*?)<\/span>)?<\/h2>/, (m, a) => a && !actions ? `<div class="v-acts">${a}</div>` : '');
  return framed(title, h1(title, actions) + body, key, csrf);
}
function workshopHub(d, csrf, nonce, opts) {
  const links = ltable(['Workshop','Next session','Your link'],d.links.map((l,i) => [e(l.template),e(l.next_session_date),copyLink(l.url,`workshop-link-${i}`,l.template)]),'No workshop links yet');
  const apps = ltable(['Partner app','Status','Action'],d.apps.map(a => [e(a.name),hubPill(a.status),opts.readonly ? '' : (a.status === 'requested' ? hubAct(`/hub/apps/${a.id}/approve`,'Approve',csrf) : '') + hubAct(`/hub/apps/${a.id}/revoke`,'Revoke',csrf)]),'No partner apps');
  const upcoming = ltable(['Session','Starts'],d.sessions.map(w => [e(w.title),date(w.starts_at)+' Brisbane time']),'No open sessions');
  // Only when there is a funnel to choose: with none, the form offers just the default it already has.
  const campaigns = d.campaigns.length && d.targets.length && !opts.readonly ? lheading('Campaign link destinations') + ltable(['Link','Destination'],d.campaigns.map(l => [e(l.label),`<form class="inline" method="post" action="/hub/links/${l.id}/funnel">${hidden('csrf',csrf)}<label class="field">Funnel<select name="funnel_id">${optionTags([['','Default destination'],...d.targets.map(f => [f.id,f.name])],l.funnel_id)}</select></label><button class="btn">Save</button></form>`])) : '';
  return page('Workshops','<header class="ph"><div><h1>Workshops</h1></div></header>' + upcoming + (d.links.length ? lheading('Your workshop links') + links : '') + campaigns + (d.apps.length ? lheading('Connected apps') + apps : ''),'workshops',nonce,opts);
}
function deletionQueue(pending) {
  return pending.length ? heading('Account deletion requests') + table(['Creator','Requested'],pending.map(r=>[link('/admin/creators/'+r.id,r.code),date(r.requested_at)])) : '';
}
module.exports = { sections, owner, workshopHub, deletionQueue };
