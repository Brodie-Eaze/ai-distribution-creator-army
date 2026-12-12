const { shell, h1, act, date } = require('./admin-views');
const { escape: e, hidden, toolbar, page, emptyState, dlg, copyLink } = require('./portal-views');
const workflows = require('./workflows');
const plugins = require('./plugins');
const pages = require('./html-pages');

const sections = {
  'custom-values': 'Custom values', 'link-templates': 'Link templates', workshops: 'Workshops',
  attribution: 'Attribution', funnels: 'Funnels', 'html-pages': 'HTML pages', workflows: 'Workflows',
  'connectors/integrations': 'Integrations and webhooks', unattributed: 'Unattributed sales'
};
const link = (url, label) => `<a href="${e(url)}">${e(label)}</a>`;
const field = (key, label, value = '', type = 'text') => `<label class="field">${e(label)}<input type="${type}" name="${key}" value="${e(value)}"></label>`;
const area = (key, label, value = '') => `<label class="field">${label}<textarea rows="6" name="${key}">${e(value)}</textarea></label>`;
const select = (key, label, pairs, value) => `<label class="field">${label}<select name="${key}">${pairs.map(([k,v]) => `<option value="${e(k)}"${String(k) === String(value) ? ' selected' : ''}>${e(v)}</option>`).join('')}</select></label>`;
const options = list => list.map(x => [x, x]);
const table = (heads, rows, empty = 'Nothing here yet') => rows.length ? `<div class="table-wrap"><table><thead><tr>${heads.map(x => `<th scope="col">${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${x ?? ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : emptyState(empty);
const pretty = x => JSON.stringify(x, null, 2);
const code = x => `<pre>${e(pretty(x))}</pre>`;
const heading = t => `<h2>${e(t)}</h2>`;
function owner(key, d, csrf) {
  const path = '/admin/' + key, title = sections[key];
  const form = (action, label, fields, multipart = false) => dlg(label, label, `<form class="stack" method="post" action="${path}/${action}"${multipart ? ' enctype="multipart/form-data"' : ''}>${hidden('csrf',csrf)}${fields}<button class="btn primary" type="submit">${label}</button></form>`);
  const button = (action, label, confirm = '') => act(`${path}/${action}`, label, csrf, '', confirm);
  const type = (value, optional = false) => select('workshop_type_id', 'Workshop type', [...(optional ? [['','Global']] : []), ...(d.types || []).filter(t => t.status === 'active').map(t => [t.id,t.name])],value);
  const named = r => field('name','Name',r?.name);
  const slug = () => field('slug','URL slug');
  const edit = r => hidden('id',r.id) + hidden('rev',r.rev);
  const person = () => select('creator_id','Creator',d.creators.map(c => [c.id,c.display_name]));
  let body = '', actions = '';
  if (key === 'custom-values') {
    const fields = r => (r ? edit(r) : type('',true)) + named(r) + area('value','Value',r?.value);
    actions = form('save','Add value',fields());
    body = table(['Name','Scope','Value','Actions'],d.list.map(r => [e(r.name),e(r.type_name || 'Global'),e(r.value),form('save','Edit',fields(r)) + ' ' + link(`${path}?preview=${r.id}`,'Review deletion')]));
    const customField = r => named(r) + (r ? edit(r) : select('model','Record',options(['contact','registration'])) + select('data_type','Field type',options(require('./custom-values').fields.FIELD_TYPES))) +
      field('query_key','Link parameter',r?.query_key) + field('placeholder','Placeholder',r?.placeholder) + area('options','Options, one per line',(r?.options || []).join('\n')) +
      `<label><input type="checkbox" name="capture"${r?.capture ? ' checked' : ''}> Save this link parameter on registration</label>`;
    actions += form('field','Add custom field',customField());
    body += heading('Custom fields on links') + table(['Field','Record','Parameter','Actions'],d.fields.map(f => [e(f.name),e(f.model),e(f.query_key),form('field','Edit field',customField(f)) + link(path+'?field='+f.id,'Review deletion')]));
    if (d.field) body += heading('Field usage') + code(d.fieldUses) + button(d.field.id+'/delete-field','Delete field','Delete this custom field');
    if (d.preview) body += heading('Deletion preview') + code(d.preview) + button(`${d.id}/delete`,'Delete value','Delete this value');
  }
  if (key === 'link-templates') {
    const fields = r => (r ? edit(r) : slug() + type()) + named(r) + select('destination','Destination', [['app','Workshop page'],['url','External URL']],r?.destination) + field('destination_url','External URL',r?.destination_url,'url') + area('params','Custom link parameters (JSON)',pretty(r?.params || []));
    actions = form('save','Create template',fields());
    body = table(['Template','Workshop type','Links','Status','Actions'],d.list.map(r => [e(r.name),e(r.workshop_type),r.partner_links,e(r.status),
      form('save','Edit',fields(r)) + form(`${r.id}/reassign`,'Reassign',hidden('rev',r.rev) + type(r.workshop_type_id) + select('session_id','Session',[['','Next session of this type'],...d.sessions.filter(w => !['ended','cancelled'].includes(w.status)).map(w => [w.id,w.title])],r.session_id)) +
      `<form method="get" class="inline">${hidden('override',r.id)}${person()}<button class="btn">Partner fields</button></form>` + link(`${path}?preview=${r.id}`,'Review removal')]));
    if (d.template) body += form(`${d.template}/override`,'Save partner fields',hidden('creator_id',d.creator) + hidden('rev',d.override?.rev) + area('params','Replacement parameters (JSON)',pretty(d.override?.params || [])));
    if (d.preview) body += heading('Removal preview') + code(d.usage) + code(d.preview) + (!Number(d.usage.clicks) && !Number(d.usage.touches) ? form(`${d.id}/delete`,'Delete template',hidden('rev',d.preview.rev) + '<label><input name="confirm" type="checkbox" required> Delete this template and its partner fields</label>') : '') + form(`${d.id}/archive`,'Archive template',hidden('rev',d.preview.rev) + '<p>Posted links will use the workshop page.</p>');
  }
  if (key === 'workshops') {
    const tf = r => (r ? edit(r) : slug()) + named(r) + field('display_locale','Date locale',r?.display_locale);
    const sf = w => field('title','Session title',w?.title) + select('zoom_kind','Kind',options(['meeting','webinar']),w?.zoom_kind) + type(w?.workshop_type_id) + field('date','Local date',w?.local?.slice(0,10),'date') + field('time','Local time',w?.local?.slice(11,16),'time') + field('timezone','Timezone',w?.timezone || 'Australia/Brisbane') + area('agenda','Agenda',w?.agenda) + select('confirmation_template_id','Confirmation message',[['','None'],...d.templates.map(t=>[t.id,t.name])],w?.confirmation_template_id) + field('duration_minutes','Duration in minutes',w?.duration_minutes,'number') + field('capacity','Capacity',w?.capacity,'number') + field('attended_min_minutes','Minutes required for attendance',w?.attended_min_minutes,'number') + select('zoom_sends_emails','Zoom sends emails',options(['yes','no']),w?.zoom_sends_emails === false ? 'no' : 'yes') + (w ? '<label><input type="checkbox" name="confirm">Confirm reschedule</label>' : '');
    actions = form('type','Add workshop type',tf()) + form('session','Add session',sf());
    body = (!d.zoom ? `<p>${link('/admin/connectors/integrations','Connect Zoom')} to schedule live sessions.</p>` : '') + heading('Workshop types') + table(['Name','Slug','Status','Actions'],d.types.map(r => [e(r.name),e(r.slug),e(r.status),form('type','Edit',tf(r))])) + heading('Sessions') +
      table(['Session','Starts (Brisbane)','Status','Actions'],d.sessions.map(w => [link(`${path}?session=${w.id}`,w.title),date(w.starts_at),e(w.status),['draft','scheduled'].includes(w.status) ? form(`${w.id}/save`,'Reschedule',sf(w)) + (w.status === 'draft' && d.zoom ? button(`${w.id}/schedule`,'Schedule on Zoom') : '') + (w.status === 'scheduled' ? button(`${w.id}/${w.registration_open ? 'close' : 'open'}`,w.registration_open ? 'Close registration' : 'Open registration') : '') + button(`${w.id}/cancel`,'Cancel session','Cancel this session') : '']));
    body += form('template','Add message template',named() + select('channel','Channel',options(['email','sms'])) + field('subject','Email subject') + area('body','Message'));
    if (d.w) {
      const w = d.w;
      body += form(w.id+'/replay','Set replay',field('replay_url','Replay URL',w.replay_url,'url') + field('replay_expires_date','Expiry date','','date') + field('replay_expires_time','Expiry time','','time')) +
        form(w.id+'/reminder','Add reminder',select('channel','Channel',options(['email','sms'])) + select('template_id','Template',d.templates.map(v => [v.id,v.name+' ('+v.channel+')'])) + field('minutes_before','Minutes before the session','','number')) +
        table(['Reminder','Minutes before','Actions'],w.reminders.map(r => [e(r.channel),r.minutes_before,form(w.id+'/remove-reminder','Remove reminder',hidden('reminder',r.id))]),'No reminders');
    }
    if (d.guests) body += heading('Registrants and attendance') + table(['Name','Email','Status','Minutes','Attendance'],d.guests.map(g => [e(`${g.first_name} ${g.last_name}`),e(g.email),e(g.status),g.attended_minutes,e(g.outcome)])) + (d.zoom ? button(`${d.id}/attendance`,'Import attendance') : '');
  }
  if (key === 'attribution') {
    body = `<form class="stack" method="get">${field('email','Contact email','','email')}${field('link','Tracking link ID','','number')}<button class="btn">Find attribution</button></form>`;
    if (d.linkAttribution) body += table(['Link touch','When','Source','Campaign'],d.linkAttribution.map(t => [e(t.side),date(t.ts),e(t.utm_source || t.session_source),e(t.utm_campaign)]),'No attributed clicks on this link');
    if (d.timeline) body += heading('First attribution') + code(d.timeline.first_attribution) + heading('Latest attribution') + code(d.timeline.latest_attribution) + table(['When','Event','Creator'],d.timeline.items.map(x => [date(x.at),e(x.event || x.kind || x.type),e(x.creator_code)]));
    body += table(['When','Source','Contact'],d.touches.map(x => [date(x.ts),e(x.session_source),x.contact_id ? link(`${path}?contact=${x.contact_id}`,x.contact_id) : 'Anonymous']));
  }
  if (key === 'funnels') {
    actions = form('create','Create funnel',named() + slug());
    body = table(['Funnel','Status','Steps','Views','Registrations'],d.list.map(f => [link(`${path}?id=${f.id}`,f.name),e(f.status),f.steps,f.views_30,f.registrations_30]));
    if (d.f) {
      const f = d.f;
      body += heading(f.name) + form(`${f.id}/settings`,'Funnel settings',named(f) + field('slug','URL slug',f.slug) + `<label><input type="checkbox" name="creators_can_link"${f.creators_can_link ? ' checked' : ''}> Available for creator links</label>`) + form(`${f.id}/step`,'Add step',slug() + select('kind','Kind',options(['page','thank_you']))) + button(`${f.id}/publish`,'Publish funnel') + button(`${f.id}/draft`,'Unpublish') + button(`${f.id}/default`,'Use as default destination');
      for (const s of f.steps) {
        body += heading(s.slug) + form(`${f.id}/move`,'Move step',hidden('step',s.id) + select('direction','Direction',[['up','Earlier'],['down','Later']])) + form(`${f.id}/remove-step`,'Remove step',hidden('step',s.id));
        if (s.format === 'html') { body += link(`/admin/html-pages?id=${s.id}`,'Edit HTML'); continue; }
        body += form(`${f.id}/variant`,'Add variation',hidden('step',s.id) + named()) + table(['Variation','Weight','Actions'],s.variants.filter(v => !v.archived_at).map(v => [e(v.name),v.weight,form(`${f.id}/content`,'Edit content',hidden('variant',v.id) + area('content','Page blocks (JSON)',pretty(v.draft))) + form(`${f.id}/weight`,'Set weight',hidden('variant',v.id) + field('weight','Weight',v.weight,'number'))]));
      }
      body += heading('Split results') + table(['Step','Variation','Views','Registrations','Seats'],d.stats.variants.map(v => [e(v.step_slug),e(v.name),v.views,v.registrations,v.seats]));
    }
  }
  if (key === 'html-pages') {
    actions = form('create','Create page',named() + slug() + type('',true)) + form('limits','Page settings',pages.SETTING_KEYS.map(k => field(k,pages.SETTING_LABELS[k],d.settings[k])).join(''));
    body = table(['Page','Status','Public address'],d.list.map(s => [link(`${path}?id=${s.id}`,s.funnel_name),e(s.status),link(s.url,s.url)]));
    if (d.p) {
      const {step,variants} = d.p;
      body += heading(step.funnel_name || step.slug) + form(`${step.id}/variant`,'Add variation',named()) + form(`${step.id}/settings`,'Registration form',select('form_mode','Which form collects registrations',options(pages.MODES),step.form_mode) + area('consent_text','Consent text',step.consent_text)) +
        form(`${step.id}/split`,'Traffic split',variants.filter(v => !v.archived_at).map(v => field(`weight_${v.id}`,v.name,v.weight,'number')).join('')) +
        table(['Variation','Status','Version','Actions'],variants.map(v => {
          const common = hidden('variant_id',v.id) + area('consent_text','Consent text',step.consent_text);
          return [e(v.name),e(v.status),e(v.html_version_id),(v.preview ? link(v.preview,'Preview draft') : '') + form(`${step.id}/paste`,'Paste HTML',common + area('html','HTML document'),true) + form(`${step.id}/file`,'Upload HTML or ZIP',common + field('file','Choose file','','file'),true) + (v.html_version_id ? form(`${step.id}/publish`,'Publish version',hidden('variant',v.id) + hidden('version',v.html_version_id)) : '') + (v.published_version_id ? form(`${step.id}/${v.paused_at ? 'resume' : 'pause'}`,v.paused_at ? 'Republish' : 'Unpublish',hidden('variant',v.id)) : '')];
        }));
    }
  }
  if (key === 'workflows') {
    actions = form('create','Create workflow',named());
    body = table(['Workflow','Status','Runs'],d.list.map(w => [link(`${path}?id=${w.id}`,w.name),e(w.status),w.enrolled]));
    if (d.w) {
      const w = d.w, cat = workflows.catalogue();
      const add = select('trigger','Trigger',cat.triggers.map(t => [t.type,t.label]),w.draft.trigger.type) + select('reenter','Allow repeat enrolment',options(['no','yes']),w.draft.settings.reenter ? 'yes' : 'no') +
        select('after','Add after',w.draft.start ? Object.values(w.draft.steps).filter(v => !v.next).map(v => [v.id,v.type+' ('+v.id+')']) : [['','Trigger']]) + select('step_type','Step',cat.steps.map(v => [v.type,v.label])) +
        field('amount','Wait duration','','number') + select('unit','Wait unit',options(cat.units)) + select('topic','Creator notification',options(cat.topics)) + field('tag','Contact tag') + field('subject','Email subject') + area('message','Email or SMS message') + area('config','Advanced step configuration (JSON)');
      body += heading(w.name) + form(`${w.id}/append`,'Add workflow step',add) + form(`${w.id}/save`,'Edit definition',select('trigger','Trigger',cat.triggers.map(t => [t.type,t.label]),w.draft.trigger.type) + area('def','Workflow definition (JSON)',pretty(w.draft)) + `<p class="hint">Supported steps: ${cat.steps.map(s => e(s.type)).join(', ')}</p>`) + button(`${w.id}/publish`,'Enable workflow','Enable this workflow for new events') + (w.status === 'published' ? button(`${w.id}/pause`,'Disable') : w.status === 'paused' ? button(`${w.id}/resume`,'Resume') : '') +
        heading('Execution log') + table(['Started','Version','Step','Status'],d.runs.map(r => [link(`${path}?id=${w.id}&run=${r.id}`,date(r.started_at)),r.version,e(r.step),e(r.status)]));
      if (d.run) body += code(d.run.log);
    }
  }
  if (key === 'connectors/integrations') {
    actions = form('settings','Platform settings',require('./platform').settings.KEYS.map(k => field(k,k.replaceAll('_',' '),d.settings[k])).join('')) + form('inbound','Create inbound hook',named()) + form('app','Add partner app',named()) + form('webhook','Add webhook',named() + field('url','HTTPS endpoint','','url') + select('event_types','Event',options(plugins.EVENT_TYPES)));
    body = table(['Connector','Status','Actions'],d.integrations.map(i => [e(i.label),e(i.status),form(`${i.id}/save`,'Configure',i.fields.map(f => field(f.key,f.label,f.value,f.secret ? 'password' : 'text')).join('')) + button(`${i.id}/${i.enabled ? 'disable' : 'enable'}`,i.enabled ? 'Disable' : 'Enable')])) + form('sync-date','First GHL import date',field('date','Date',d.sync.start_on,'date')) + button('sync','Run read-only GHL sync') +
      heading('Partner apps') + table(['Name','Status','Keys','Actions'],d.apps.map(a => [link(path+'?app='+a.id,a.name),e(a.status),a.active_keys,form(`${a.id}/key`,'Issue key',field('label','Label') + plugins.SCOPES.map(k => `<label><input type="checkbox" name="${k}"> ${k}</label>`).join('')) + button(`${a.id}/${a.status === 'suspended' ? 'activate' : 'suspend'}`,a.status === 'suspended' ? 'Activate' : 'Suspend')])) + heading('Webhooks') + table(['Name','Endpoint','Status','Actions'],d.endpoints.map(v => [link(path+'?webhook='+v.id,v.name),e(v.url),e(v.status),button(`${v.id}/rotate`,'Rotate secret','Replace this signing secret') + button(`${v.id}/remove`,'Delete','Delete this endpoint') + button(`${v.id}/retry`,'Retry failed deliveries') + button(`${v.id}/${v.status === 'paused' ? 'unpause' : 'pause'}`,v.status === 'paused' ? 'Resume' : 'Pause')]));
    if (d.keys) body += heading('App keys') + table(['Label','Scopes','Status','Actions'],d.keys.map(k => [e(k.label),e(k.scopes.join(', ')),k.revoked_at ? 'Revoked' : 'Active',k.revoked_at ? '' : form(`${d.app}/revoke-key`,'Revoke key',hidden('key',k.id)) + form(`${d.app}/rotate-key`,'Rotate key',hidden('key',k.id))]));
    if (d.deliveries) body += heading('Recent deliveries') + table(['Created','Status','Attempts'],d.deliveries.map(v => [date(v.created_at),e(v.status),v.attempts]));
    body += heading('Inbound hooks') + table(['Name','Path','Status','Actions'],d.inbound.map(v => [e(v.name),e('/hooks/inbound/'+v.key),e(v.status),button(`${v.id}/inbound-rotate`,'Rotate secret','Replace this signing secret') + button(`${v.id}/inbound-${v.status === 'paused' ? 'resume' : 'pause'}`,v.status === 'paused' ? 'Resume' : 'Pause') + button(`${v.id}/inbound-delete`,'Delete','Delete this inbound hook')]));
    if (d.secret) body = `<section class="panel"><h2>Copy this secret now</h2><code>${e(d.secret)}</code></section>` + body;
  }
  if (key === 'unattributed') {
    actions = form('record','Record manual sale',field('gross_cents','Sale in cents','','number') + field('fee_cents','Fee in cents','0','number') + field('sold_on','Sale date','','date') + field('note','Evidence note'));
    body = table(['Date','Sale','Fee','Net','Evidence','Credit'],d.list.map(r => [date(r.ts),e(`${r.currency} ${(r.gross/100).toFixed(2)}`),e((r.fee/100).toFixed(2)),e((r.net/100).toFixed(2)),e(r.note),form(`${r.id}/credit`,'Assign creator',person() + field('touched_on','Referral date','','date') + field('reason','Reason'))]));
  }
  return shell(title,h1(title,actions) + `<section class="sect">${toolbar('','','',{end:''})}${body}</section>`,key,csrf);
}
function workshopHub(d, csrf, nonce, opts) {
  const links = table(['Workshop','Next session','Your link'],d.links.map((l,i) => [e(l.template),e(l.next_session_date),copyLink(l.url,`workshop-link-${i}`,l.template)]),'No workshop links yet');
  const apps = table(['Partner app','Status','Action'],d.apps.map(a => [e(a.name),e(a.status),opts.readonly ? '' : (a.status === 'requested' ? act(`/hub/apps/${a.id}/approve`,'Approve',csrf) : '') + act(`/hub/apps/${a.id}/revoke`,'Revoke',csrf)]),'No partner apps');
  const upcoming = table(['Session','Starts'],d.sessions.map(w => [e(w.title),date(w.starts_at)+' Brisbane time']),'No open sessions');
  const campaigns = d.campaigns.length && !opts.readonly ? heading('Campaign link destinations') + table(['Link','Destination'],d.campaigns.map(l => [e(l.label),`<form class="inline" method="post" action="/hub/links/${l.id}/funnel">${hidden('csrf',csrf)}${select('funnel_id','Funnel',[['','Default destination'],...d.targets.map(f => [f.id,f.name])],l.funnel_id)}<button class="btn">Save</button></form>`])) : '';
  return page('Workshops',h1('Workshops') + upcoming + heading('Your workshop links') + links + campaigns + heading('Connected apps') + apps,'workshops',nonce,opts);
}
function deletionQueue(pending) {
  return pending.length ? '<section class="sect">'+heading('Account deletion requests') +
    table(['Creator','Requested'],pending.map(r=>[link('/admin/creators/'+r.id,r.code),date(r.requested_at)]))+'</section>' : '';
}
module.exports = { sections, owner, workshopHub, deletionQueue };
