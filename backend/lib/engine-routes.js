const { first, rows, fail } = require('./store');
const { transaction } = require('./db');
const cv = require('./custom-values'), links = require('./link-templates');
const workshops = require('./workshops'), zoom = require('./zoom');
const tracking = require('./tracking'), funnels = require('./funnels');
const pages = require('./html-pages'), serve = require('./html-serve');
const workflows = require('./workflows'), plugins = require('./plugins');
const platform = require('./platform'), ghl = require('./ghl-sync'), sales = require('./unattributed');
const view = require('../../apps/admin-portal/backend/engine-views'), views = require('./views');
const { token, readSession } = require('./security');
const { submissionGuard, clientIp, readBody, parseBody } = require('./input');

const idOf = v => /^\d{1,18}$/.test(String(v)) ? String(v) : fail(400,'Choose a valid record.');
const json = s => { try { return JSON.parse(s); } catch { fail(400,'Check the JSON and try again.'); } };
const ownerRole = {role:'owner'};
async function ownerData(key,s,q) {
  const {pool,store} = s, id = q.has('id') ? idOf(q.get('id')) : null;
  const d = {};
  if (key === 'tasks') d.list = await workflows.taskList(s);
  if (['workshops','custom-values','html-pages','link-templates'].includes(key)) d.types = await cv.workshopTypes.list(pool);
  if (['unattributed','link-templates'].includes(key)) d.creators = await store.creators();
  if (key === 'custom-values') {
    d.fields = [...await cv.fields.list(pool,'contact'),...await cv.fields.list(pool,'registration')];
    if (q.has('field')) { d.field = d.fields.find(f => f.id === idOf(q.get('field'))) || fail(404); d.fieldUses = await cv.usages(pool,d.field.model+'.'+d.field.key); }
    d.list = await rows(pool,`SELECT c.*,t.name type_name,(extract(epoch from c.updated_at)*1000000)::bigint::text rev FROM custom_values c LEFT JOIN workshop_types t ON t.id=c.workshop_type_id ORDER BY t.name NULLS FIRST,c.name`);
    if (q.has('preview')) { d.id = idOf(q.get('preview')); d.preview = await links.preview(pool,{entity:'custom_value',id:d.id,value:null},{base:s.env.PUBLIC_URL}); }
  }
  if (key === 'link-templates') {
    d.list = await links.list(pool);
    d.sessions = await workshops.list(s);
    if (q.has('override')) { d.template = idOf(q.get('override')); d.creator = idOf(q.get('creator_id')); d.override = await first(pool,'SELECT params,'+cv.REV+' FROM link_overrides WHERE template_id=$1 AND creator_id=$2',[d.template,d.creator]); }
    if (q.has('preview')) {
      d.id = idOf(q.get('preview')); d.preview = await links.preview(pool,{entity:'link_template',id:d.id,status:'archived'},{base:s.env.PUBLIC_URL});
      d.usage = await first(pool,'SELECT (SELECT count(*) FROM clicks WHERE link_template_id=$1) AS clicks,(SELECT count(*) FROM touches WHERE link_template_id=$1) AS touches,(SELECT count(*) FROM link_overrides WHERE template_id=$1) AS overrides',[d.id]);
    }
  }
  if (key === 'workshops') {
    d.settings = {...await require('./workshop-settings').load(pool), fallback: s.env.WORKSHOP_URL, saved: q.get('saved')};
    d.templates = await rows(pool,'SELECT id,name,channel FROM message_templates WHERE deleted_at IS NULL ORDER BY name');
    d.journeyOn = !!await workflows.journeyReady(pool);
    d.sessions = (await workshops.list(s)).map(w => ({...w,local:w.starts_at && zoom.localStart(w.starts_at,w.timezone)}));
    d.zoom = (await platform.integrations.list(s)).some(i => i.id === 'zoom' && i.enabled && !i.missing.length);
    if (q.has('zoom')) { try { d.zoomList = await zoom.upcoming(s); } catch (e) { d.zoomError = e.safe || 'Zoom request failed'; } }
    if (q.has('session')) { d.id = idOf(q.get('session')); d.guests = await workshops.registrants(s,d.id,ownerRole); d.w = await workshops.get(s,d.id); }
  }
  if (key === 'attribution') {
    const contact = q.get('contact') || (q.get('email') && await platform.contacts.find(pool,s,q.get('email')));
    if (q.get('email') && !contact) { d.touches = []; return d; }
    if (contact) d.timeline = await tracking.timeline(s,idOf(contact),ownerRole);
    d.touches = await rows(pool,'SELECT ts,session_source,contact_id FROM touches WHERE ($1::bigint IS NULL OR link_id=$1) AND ($2::bigint IS NULL OR contact_id=$2) ORDER BY ts DESC,id DESC LIMIT 100',[q.get('link') ? idOf(q.get('link')) : null, contact || null]);
    if (q.get('link')) d.linkAttribution = await rows(pool,`SELECT side,ts,session_source,utm_source,utm_campaign,contact_id FROM (
      (SELECT 'First' AS side,t.* FROM touches t WHERE link_id=$1 ORDER BY ts,id LIMIT 1)
      UNION ALL (SELECT 'Latest' AS side,t.* FROM touches t WHERE link_id=$1 ORDER BY ts DESC,id DESC LIMIT 1)) a`,[idOf(q.get('link'))]);
  }
  if (key === 'funnels') { d.list = await funnels.list(pool); d.master = await funnels.master(pool); d.history = await funnels.history(pool);
    if (d.master) { d.master.pinned = await funnels.pinned(pool,d.master.id); d.master.live = await funnels.liveKey(pool,d.master.id); d.master.canRollback = (await funnels.rollbackPlan(pool,d.master.id)).length > 0; d.master.live_at = (await first(pool,`SELECT max(pv.published_at) AS t FROM funnel_versions pv JOIN funnel_variants v ON v.published_version_id=pv.id
      JOIN funnel_steps s ON s.id=v.step_id AND s.deleted_at IS NULL WHERE s.funnel_id=$1 AND v.archived_at IS NULL`,[d.master.id])).t; }
    if (id) { d.f = await funnels.get(pool,id); d.stats = await funnels.stats(pool,id,'30'); d.types = await rows(pool,'SELECT id,name,status FROM workshop_types ORDER BY name'); } }
  if (key === 'html-pages') { d.list = await pages.list(pool,'30'); d.settings = await pages.settings(pool); if (id) {
      d.p = await pages.get(pool,id);
      for (const v of d.p.variants) if (v.html_version_id) v.preview = '/p/_preview?t='+pages.previewToken(s.env,v.html_version_id);
    } }
  if (key === 'workflows') {
    d.list = await workflows.list(pool);
    if (id) { d.w = await workflows.get(pool,id); d.runs = await workflows.runs(pool,id); if (q.has('run') && d.runs.some(r => String(r.id) === q.get('run'))) d.run = await workflows.runDetail(s,q.get('run')); }
  }
  if (key === 'connectors/integrations') {
    d.integrations = await platform.integrations.list(s); d.apps = await plugins.apps.list(pool);
    d.endpoints = await plugins.endpoints.list(pool); d.sync = await ghl.state(pool); d.settings = await platform.settings.get(pool);
    d.inbound = await workflows.inbound.list(pool);
    Object.assign(d, await require('./connectors').list(store)); d.publicUrl = s.env?.PUBLIC_URL || '';
    if (q.has('app')) { d.app = idOf(q.get('app')); d.keys = await plugins.keys.list(pool,d.app); }
    if (q.has('webhook')) d.deliveries = await plugins.deliveries.list(pool,idOf(q.get('webhook')));
  }
  if (key === 'unattributed') d.list = await sales.queue(store);
  return d;
}

// by: who pressed it ("owner" or "staff N"), kept in the audit rows the workshop page history reads.
async function ownerPost(key,action,id,s,b,file,by = 'owner') {
  const {pool,store} = s;
  const rev = { rev:b.rev };
  switch (`${key}/${action}`) {
    case 'tasks/done': case 'tasks/approve': case 'tasks/reject': await workflows.taskAction(s,id,action); break;
    case 'tasks/read-alert': await workflows.readAlert(pool,id); return {location:'/admin/tasks'};
    case 'custom-values/field': await cv.fields.save(pool,b,rev); break;
    case 'custom-values/delete-field': if (b.confirm !== 'on') fail(400); await cv.fields.remove(pool,id); break;
    case 'custom-values/save': await cv.save(pool,b,rev); break;
    case 'custom-values/delete': if (b.confirm !== 'on') fail(400); await cv.remove(pool,id); break;
    case 'link-templates/save': await links.save(pool,{...b,params:json(b.params || '[]')},rev); break;
    case 'link-templates/delete':
      if (b.confirm !== 'on') fail(400,'Confirm deletion.');
      await transaction(pool,async db => {
        await links.archive(db,id,rev);
        if (await first(db,'SELECT id FROM clicks WHERE link_template_id=$1 UNION ALL SELECT id FROM touches WHERE link_template_id=$1 LIMIT 1',[id])) fail(409,'Archive this template to preserve its attribution history.');
        await db.query('DELETE FROM link_overrides WHERE template_id=$1',[id]);
        await db.query('DELETE FROM link_templates WHERE id=$1',[id]);
        await cv.audit(db,'link template deleted',id);
      }); break;
    case 'link-templates/archive': await links.archive(pool,id,rev); break;
    case 'link-templates/reassign':
      await transaction(pool,async db => {
        await links.reassign(db,id,idOf(b.workshop_type_id),b.rev);
        if (b.session_id && !await first(db,"SELECT id FROM workshops WHERE id=$1 AND workshop_type_id=$2 AND status IN ('draft','scheduled') FOR SHARE",[idOf(b.session_id),b.workshop_type_id])) fail(400,'Choose a session of this workshop type.');
        await db.query('UPDATE link_templates SET session_id=$2 WHERE id=$1',[id,b.session_id || null]);
      });
      break;
    case 'link-templates/override': {
      await links.override(pool,id,idOf(b.creator_id),{params:json(b.params)}, {rev:b.rev || null}); break;
    }
    case 'workshops/reminder': await workshops.saveReminder(s,id,b); break;
    case 'workshops/remove-reminder': await workshops.deleteReminder(s,id,idOf(b.reminder)); break;
    case 'workshops/replay': await workshops.setReplay(s,id,b); break;
    case 'workshops/template': {
      const {name,channel,subject,body} = b;
      if (!['sms','email'].includes(channel) || !name?.trim() || name.length>80 || !body?.trim() || body.length>10000 || (channel==='email' && !subject?.trim()) || (subject?.length || 0)>200) fail(400,'Check the template name, subject and message.');
      await platform.outbox.checkTemplateRefs(pool,[subject,body].filter(Boolean).join(' '));
      await pool.query('INSERT INTO message_templates(name,channel,subject,body) VALUES($1,$2,$3,$4)',[name,channel,subject || null,body]); break;
    }
    case 'workshops/type': await cv.workshopTypes.save(pool,b,rev); break;
    case 'workshops/zoom-import':
      await transaction(pool,async db => cv.workshopTypes.assignSession(db,await workshops.importZoom({...s,pool:db},b),b.workshop_type_id ? idOf(b.workshop_type_id) : null));
      cv.invalidate(pool,'types'); break;
    case 'workshops/save':
    case 'workshops/session':
      await transaction(pool,async db => {
        const w = await workshops.save({...s,pool:db},id,b);
        await cv.workshopTypes.assignSession(db,w,idOf(b.workshop_type_id));
        await db.query('UPDATE link_templates SET session_id=NULL,updated_at=now() WHERE session_id=$1 AND workshop_type_id<>$2',[w,b.workshop_type_id]);
      });
      cv.invalidate(pool,'types'); break;
    case 'workshops/schedule': await workshops.schedule(s,id); break;
    case 'workshops/open': case 'workshops/close': await workshops.setOpen(s,id,action === 'open'); break;
    case 'workshops/cancel': await workshops.cancel(s,id,b); break;
    case 'workshops/attendance': await workshops.importAttendance(s,id); return {query:`?session=${id}`};
    case 'funnels/create': return {query:`?id=${(await funnels.create(pool,b)).id}`};
    case 'funnels/settings': await funnels.update(pool,id,{...b,creators_can_link:b.creators_can_link || false}); break;
    case 'funnels/move': await funnels.moveStep(pool,id,idOf(b.step),b.direction); break;
    case 'funnels/remove-step': await funnels.deleteStep(pool,id,idOf(b.step)); break;
    case 'funnels/step': await funnels.addStep(pool,id,b); break;
    case 'funnels/variant': await funnels.addVariant(pool,id,idOf(b.step),b); break;
    case 'funnels/content': await funnels.saveDraft(pool,id,idOf(b.variant),json(b.content)); break;
    case 'funnels/weight': await funnels.setWeight(pool,id,idOf(b.variant),b.weight); break;
    case 'funnels/publish': {
      const r = await funnels.publish(pool,id,{overrideReason:b.override_reason,by});
      return {query:`?id=${id}`,line:r.master ? 'Published. Every creator link that is not pinned shows the new version now.' : 'Published. The new version is live.'};
    }
    case 'funnels/draft': await funnels.setStatus(pool,id,'draft'); break;
    case 'funnels/default': await funnels.setDefault(pool,id,by); break;
    case 'funnels/rollback': await funnels.rollback(pool,id,{live:b.live,by}); break;
    case 'funnels/unpin': await funnels.unpin(pool,id,by); break;
    case 'html-pages/create': return {query:`?id=${(await pages.createPage(pool,{...b,workshopTypeId:b.workshop_type_id})).step.id}`};
    case 'html-pages/limits':
      if (['pages_html_max_bytes','pages_zip_max_bytes'].some(k => Number(b[k]) > 64*1024*1024)) fail(400,'Upload limits must be 64 MiB or smaller.');
      await pages.saveOwnerSettings(s,b); break;
    case 'html-pages/settings': await pages.saveSettings(pool,id,b); break;
    case 'html-pages/paste': case 'html-pages/file': await pages.upload(s,{stepId:id,fields:b,file,actor:'owner',kind:action === 'file' ? 'api' : 'paste'}); break;
    case 'html-pages/publish': {
      await pages.publish(pool,id,b.variant,b.version,by);
      const m = await funnels.master(pool), step = await first(pool,'SELECT funnel_id FROM funnel_steps WHERE id=$1',[id]);
      return {query:`?id=${id}`,line:m && String(m.id) === String(step?.funnel_id) ? 'Published. Every creator link that is not pinned shows the new version now.' : 'Published. The new version is live.'};
    }
    case 'html-pages/variant': await pages.addVariant(pool,id,b); break;
    case 'html-pages/pause': case 'html-pages/resume': await pages[action](pool,id,b.variant); break;
    case 'html-pages/split': await pages.setSplit(pool,id,Object.fromEntries(Object.entries(b).filter(([k]) => /^weight_\d+$/.test(k)).map(([k,v]) => [k.slice(7),v]))); break;
    case 'workflows/create': return {query:`?id=${await workflows.create(pool,b)}`};
    case 'workflows/append': {
      await transaction(pool,async db => {
        const w = await first(db,"SELECT draft FROM workflows WHERE id=$1 AND status<>'archived' FOR UPDATE",[id]) || fail(404);
        const def = w.draft, step = b.step_type;
        if (!Object.hasOwn(workflows.STEPS,step) || !Object.hasOwn(workflows.TRIGGERS,b.trigger)) fail(400,'Choose a trigger and step.');
        if (b.after && (!Object.hasOwn(def.steps,b.after) || def.steps[b.after].next)) fail(409,'Choose a step without a next step.');
        if (!b.after && def.start) fail(409,'Choose where to add the step.');
        const key = 's'+require('node:crypto').randomBytes(6).toString('hex');
        const config = b.config?.trim() ? json(b.config) : step === 'wait' ? {kind:'duration',amount:Number(b.amount),unit:b.unit} : step === 'notify_creator' ? {topic:b.topic,channels:['in_app']} : ['add_tag','remove_tag'].includes(step) ? {tag:b.tag} : {subject:b.subject,body:b.message};
        def.steps[key] = {id:key,type:step,config};
        if (b.after) def.steps[b.after].next = key; else def.start = key;
        def.trigger.type = b.trigger; def.settings.reenter = b.reenter === 'yes';
        await workflows.saveDraft(db,id,{def});
      }); break;
    }
    case 'workflows/save': {
      const def = json(b.def); if (!def?.trigger || !Object.hasOwn(workflows.TRIGGERS,b.trigger)) fail(400,'Choose a trigger.');
      def.trigger.type = b.trigger; await workflows.saveDraft(pool,id,{def}); break;
    }
    case 'workflows/publish': { const r = await workflows.publish(pool,id,b); if (r.errors.length) fail(400,r.errors.map(e => e.msg || e.message || e).join(' ')); break; }
    case 'workflows/resume': case 'workflows/pause': await workflows.setStatus(pool,id,action); break;
    case 'connectors/integrations/settings':
      await transaction(pool,async db => { await platform.settings.save(db,b); await platform.settings.saveSlack({...s,pool:db},b); }); break;
    case 'connectors/integrations/inbound': return workflows.inbound.create(s,b);
    case 'connectors/integrations/inbound-rotate': return workflows.inbound.rotate(s,id);
    case 'connectors/integrations/inbound-pause': case 'connectors/integrations/inbound-resume': case 'connectors/integrations/inbound-delete':
      await workflows.inbound.setStatus(pool,id,{'inbound-pause':'paused','inbound-resume':'active','inbound-delete':'deleted'}[action]); break;
    case 'connectors/integrations/revoke-key': await plugins.keys.revoke(s,id,b.key); break;
    case 'connectors/integrations/rotate-key': return {secret:(await plugins.keys.rotate(s,id,b.key)).token};
    case 'connectors/integrations/rotate': return plugins.endpoints.rotate(s,id,{owner:true});
    case 'connectors/integrations/remove': await plugins.endpoints.remove(s,id,{owner:true}); break;
    case 'connectors/integrations/save': await platform.integrations.save(s,id,b); break;
    // GoHighLevel has no Disconnect: its keys change only through Save, as before.
    case 'connectors/integrations/disconnect': if (id === 'ghl') fail(404); await platform.integrations.disconnect(s,id); break;
    case 'connectors/integrations/enable': case 'connectors/integrations/disable': await platform.integrations.toggle(s,id,action === 'enable'); break;
    case 'connectors/integrations/app': await plugins.apps.create(s,b); break;
    case 'connectors/integrations/webhook': return {secret:(await plugins.endpoints.create(s,b)).secret};
    case 'connectors/integrations/key': return {secret:(await plugins.keys.issue(s,id,plugins.SCOPES.filter(k => b[k] === 'on' || k === b.scope),b.label)).token};
    case 'connectors/integrations/suspend': case 'connectors/integrations/activate': await plugins.apps.setSuspended(s,id,action === 'suspend'); break;
    case 'connectors/integrations/pause': case 'connectors/integrations/unpause': await plugins.endpoints.setPaused(s,id,action === 'pause'); break;
    case 'connectors/integrations/retry': await plugins.deliveries.retry(s,{endpointId:id}); break;
    case 'connectors/integrations/sync-date': await ghl.setStartDate(s,b.date); break;
    // A refused token or a GHL outage is the owner's to fix, so say what GHL said instead of a blank error.
    case 'connectors/integrations/sync': try { await ghl.sync(s); } catch (e) { if (e.status) throw e; throw Object.assign(new Error('GHL sync failed'), { status: 502, publicMessage: `GoHighLevel sync stopped: ${e.safe || 'the request failed'}. Check the token in Apps, then run it again.` }); } break;
    case 'unattributed/record': await sales.recordSale(store,b); break;
    case 'unattributed/credit': await sales.credit(store,id,b); break;
    default: fail(404);
  }
  if (key === 'workshops') { await cv.notify(pool,'types'); cv.invalidate(pool,'types'); }
  return {query:id && ['workflows','funnels','html-pages'].includes(key) ? `?id=${id}` : ''};
}
async function admin(s,u,csrf,body,file,by) {
  const key = Object.keys(view.sections).find(k => u.pathname === `/admin/${k}` || u.pathname.startsWith(`/admin/${k}/`));
  if (!key) return null;
  const base = `/admin/${key}`, tail = u.pathname.slice(base.length);
  if (key === 'workflows') { const r = await require('../../apps/admin-portal/backend/workflow-builder').route(s,tail,u.searchParams,csrf,body); if (r) return r; }
  let secret, pm;
  if (body) {
    const m = /^\/(?:(\d{1,18}|zoom|email|sms|ghl|google|postmark)\/)?([a-z-]+)$/.exec(tail);
    if (!m) fail(404);
    const r = await ownerPost(key,m[2],m[1] || null,s,body,file,by);
    if (key === 'tasks' && ['/admin','/admin/tasks'].includes(body.back)) return {location:body.back}; // a task button on Home returns to Home
    if (r.location) return {location:r.location};
    // The classic Workshops screen keeps its view after a button, so its panels stay on screen (workshops-links B1).
    if (!r.secret) return {location:base + (key === 'workshops' ? (r.query ? r.query + '&' : '?') + 'view=classic' : r.query || ''),line:r.line};
    secret = r.secret;
  } else if (key === 'funnels' && (pm = /^\/(\d{1,18})\/preview$/.exec(tail))) {
    // The owner's look at a draft before it goes live, optionally as one creator sees it. Records no view.
    const q = u.searchParams;
    return {html:await funnels.preview(s,{funnelId:pm[1],variantId:idOf(q.get('variant')),creatorId:q.get('creator') ? idOf(q.get('creator')) : null})};
  } else if (tail) fail(404);
  return {html:view.owner(key,{...await ownerData(key,s,u.searchParams),secret},csrf)};
}
async function deletionQueue(s) {
  const pending = await rows(s.pool,`SELECT c.id,c.code,r.requested_at FROM deletion_requests r JOIN creators c ON c.id=r.creator_id
    WHERE r.completed_at IS NULL ORDER BY r.requested_at`);
  return view.deletionQueue(pending);
}
// The creator's Workshops page, Luma's event list: a hairline row per session with the date on the left, then workshop links,
// campaign link destinations and connected apps as plain rows. Statuses are neutral words, buttons the portal pills.
async function hubPage(s,c,csrf,nonce,opts) {
  const campaigns = c.quiz_passed_at ? await rows(s.pool,'SELECT id,label,funnel_id FROM creator_links WHERE creator_id=$1 AND archived_at IS NULL ORDER BY id',[c.id]) : [];
  const sessions = await require('./console-data').upcomingWorkshops(s), targets = campaigns.length ? await funnels.linkTargets(s.pool) : [];
  const wlinks = c.quiz_passed_at ? await links.partnerLinks(s.pool,c.id,{base:s.env.PUBLIC_URL}) : [], apps = await plugins.links.forCreator(s.pool,c.id);
  const { page, escape: e, hidden } = require('./portal-views'), ro = opts.readonly;
  const at = (d,o) => new Date(d).toLocaleString('en-AU',{timeZone:'Australia/Brisbane',...o});
  const h2 = t => `<h2 class="v-h2"><span class="v-t">${t}</span></h2>`, none = t => `<p class="v-more">${t}</p>`;
  const post = (href,label) => `<form method="post" action="${href}">${hidden('csrf',csrf)}<button class="kb kb-t kb-s" type="submit">${label}</button></form>`;
  const list = sessions.length ? `<div class="v-list">${sessions.map(w => `<div class="v-row v-wr"><span class="v-wd"><b>${e(at(w.startsAt,{day:'numeric',month:'short'}))}</b><small>${e(at(w.startsAt,{weekday:'short'}))}</small></span><span><b class="fw5">${e(w.title)}</b><small>${e(at(w.startsAt,{hour:'numeric',minute:'2-digit'}))} Brisbane time</small></span></div>`).join('')}</div>` : none('No sessions open yet.');
  const wl = wlinks.length ? h2('Your workshop links') + `<div class="v-list">${wlinks.map(l => `<div class="v-row v-wl"><span><b class="fw5">${e(l.template)}</b><small>${e(l.next_session_date)}</small></span><button class="kb kb-g kb-s" type="button" data-copy="${e(l.url)}">Copy link</button></div>`).join('')}</div>` : '';
  // Only when there is a funnel to choose: with none, the form offers just the default it already has.
  const dest = campaigns.length && targets.length && !ro ? h2('Campaign link destinations') + `<div class="v-list">${campaigns.map(l => `<div class="v-row v-wl"><span><b class="fw5">${e(l.label)}</b></span><form class="pf" method="post" action="/hub/links/${l.id}/funnel">${hidden('csrf',csrf)}<select name="funnel_id" aria-label="Destination for ${e(l.label)}">${[['','Default destination'],...targets.map(f => [f.id,f.name])].map(([v,t]) => `<option value="${e(v)}"${String(l.funnel_id ?? '') === String(v) ? ' selected' : ''}>${e(t)}</option>`).join('')}</select><button class="kb kb-g kb-s" type="submit">Save</button></form></div>`).join('')}</div>` : '';
  const ap = apps.length ? h2('Connected apps') + `<div class="v-list">${apps.map(a => `<div class="v-row v-wl"><span><b class="fw5">${e(a.name)}</b><small>${e(String(a.status || '').replace(/^./,ch => ch.toUpperCase()))}</small></span><span class="v-lr">${ro ? '' : (a.status === 'requested' ? post(`/hub/apps/${a.id}/approve`,'Approve') : '') + post(`/hub/apps/${a.id}/revoke`,'Revoke')}</span></div>`).join('')}</div>` : '';
  return page('Workshops',`<section class="screen" id="s-workshops"><div class="wrap"><div class="ph"><div><h1>Workshops</h1></div></div>${list}${wl}${dest}${ap}</div></section>`,'workshops',nonce,opts);
}
async function register(s,a,c,ip,{workshopId,answers} = {}) {
  if (!workshopId) return s.store.register(a,c,ip,{answers});
  // Reserve capacity and persist attribution together. Zoom only receives a committed reservation.
  let referral;
  await workshops.register(s,{...a,workshopId:idOf(workshopId)},async db => {
    const store = new (require('./store').Store)(db,s.privacy,s.env);
    referral = await store.register(a,c,ip,{workshopId,answers});
    return {id:referral.id,creator_id:referral.creator?.id};
  });
  return referral;
}
async function publicRoute(s,req,res,u,c,ip,{send,redirect,cookie,limited}) {
  const path = u.pathname, method = req.method, get = ['HEAD','GET'].includes(method);
  const base = s.env.PUBLIC_URL;
  if (!s.ready) { if (/^\/(?:f|p|u|j|mt|api\/v1|hooks\/zoom|hooks\/inbound|hooks\/sms|hooks\/email)(\/|$)/.test(path)) fail(503); return false; }
  if (req.headers.host !== new URL(base).host || path.startsWith('/p/')) {
    const host = serve.hostRoute(await pages.settings(s.pool),s.env,req.headers.host,path,u.search);
    if (host) { if (host.location) redirect(res,host.location,host.status); else send(res,host.status); return true; }
  }
  let m, out;
  const ctx = {query:u.searchParams,cookies:c,url:base + path + u.search,referrer:req.headers.referer,ua:req.headers['user-agent'],ip:clientIp(req),record:method !== 'HEAD' && c.ca_preview === undefined && tracking.human(req.headers)};
  const join = t => cookie('ca_join',t,funnels.JOIN_MS/1000).replace('Path=/;','Path=/f;');
  const registerFn = (...args) => register(s,...args);
  if (path.startsWith('/api/v1/')) {
    const tok = await plugins.authenticate(s.pool,req.headers.authorization);
    if (!tok) { send(res,401); return true; }
    if (plugins.rateLimit(tok.id)) { res.setHeader('Retry-After','60'); send(res,429); return true; }
    const body = async () => parseBody(await readBody(req,20000));
    let status = 200;
    if (get && path === '/api/v1/creators') out = await plugins.api.creators(s,tok);
    else if (method === 'POST' && path === '/api/v1/creators/link-requests') { await plugins.links.request(s,tok,(await body()).code); status=202; }
    else if (get && (m = /^\/api\/v1\/creators\/([a-z0-9-]+)\/stats$/.exec(path))) out = await plugins.api.stats(s,tok,m[1],u.searchParams.get('range') || '30');
    else if (get && path === '/api/v1/events') out = await plugins.api.events(s,tok,Object.fromEntries(u.searchParams));
    else if (get && path === '/api/v1/webhooks') out = await plugins.api.webhooks.list(s,tok);
    else if (method === 'POST' && path === '/api/v1/webhooks') { out = await plugins.api.webhooks.create(s,await body(),tok); status=201; }
    else if (method === 'DELETE' && (m = /^\/api\/v1\/webhooks\/(\d+)$/.exec(path))) { await plugins.api.webhooks.remove(s,m[1],tok); status=204; }
    else fail(404);
    send(res,status,JSON.stringify(out),'application/json');
  } else if (method === 'POST' && (m = /^\/hooks\/inbound\/([\w-]+)$/.exec(path))) {
    out = await workflows.inbound.receive(s,m[1],await readBody(req,20000),req.headers['x-ca-signature']); send(res,out.status);
  } else if ((get || method === 'POST') && path.startsWith('/u/')) {
    const recipient = platform.outbox.readUnsubscribe(s.env,path.slice(3)); if (!recipient) fail(404);
    if (method === 'POST') await platform.outbox.optOut(s,{...recipient,reason:'unsubscribed'});
    send(res,200,views.page('Unsubscribe',method === 'POST' ? '<h1>You have unsubscribed</h1>' : '<h1>Unsubscribe</h1><form method="post"><button>Confirm unsubscribe</button></form>'));
  } else if (method === 'POST' && ['/hooks/sms/inbound','/hooks/sms/status','/hooks/email/events'].includes(path)) {
    // Provider webhooks (WORKSHOP-FUNNEL R-F53): each checks its own signature.
    const hooks = require('../engine/messaging/webhooks'), fn = {'/hooks/sms/inbound':hooks.smsInbound,'/hooks/sms/status':hooks.smsStatus,'/hooks/email/events':hooks.emailEvents}[path];
    out = await fn(s,{raw:await readBody(req,65536),headers:req.headers}); send(res,out.status,out.body || '',out.type || 'text/plain');
  } else if (get && (m = /^\/mt\/([\w.-]{20,4000})$/.exec(path))) {
    // R-F48: a message link click. No cookies are set or read, so a forwarded email cannot move credit.
    const to = await require('../engine/messaging/webhooks').click(s,m[1]); if (!to) fail(404); redirect(res,to,302);
  } else if (get && (m = /^\/j\/([a-z0-9-]{1,100})(?:\/([a-z0-9-]{1,60}))?\/?$/.exec(path))) {
    // A creator's own workshop page (WORKSHOP-FUNNEL §3), rendered per request from the type's template.
    out = await require('../engine/funnel').render(s,{creatorRef:m[1],typeSlug:m[2] || null,query:u.searchParams,cookies:c,record:ctx.record,url:ctx.url,referrer:ctx.referrer,ip:ctx.ip,ua:ctx.ua});
    if (out.status === 404) fail(404);
    if (out.setCookie && ctx.record) res.setHeader('Set-Cookie',cookie('ca_cid',out.cookieId,7776000));
    send(res,out.status,out.html,'text/html; charset=utf-8','',{images:true,frames:true});
  } else if (method === 'POST' && (m = /^\/j\/([a-z0-9-]{1,100})\/([a-z0-9-]{1,60})\/register$/.exec(path))) {
    const body = parseBody(await readBody(req,20000),req.headers['content-type']);
    const guard = submissionGuard(body,`/j/register:${ip}`,limited);
    if (guard) send(res,guard,guard === 200 ? views.thanks() : '');
    else {
      out = await require('../engine/funnel').register(s,{creatorRef:m[1],typeSlug:m[2],body,cookies:c,ip,query:u.searchParams});
      send(res,out.status,out.html,'text/html; charset=utf-8','',{images:true,frames:true});
    }
  } else if (method === 'POST' && path === '/hooks/zoom') {
    out = await zoom.webhook(s,{headers:req.headers,raw:await readBody(req,1048576)}); send(res,out.status,out.body ? JSON.stringify(out.body) : '','application/json');
  } else if (get && (m = /^\/w\/event\/(\d{1,18})\.ics$/.exec(path))) {
    const w = await first(s.pool,"SELECT * FROM workshops WHERE id=$1 AND status IN ('scheduled','ended','cancelled')",[m[1]]); if (!w) fail(404);
    res.writeHead(200,{'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'attachment; filename="workshop.ics"','Cache-Control':'no-cache','X-Robots-Tag':'noindex'});
    res.end(require('./workshop-dates').ics(w,s.env));
  } else if (get && (m = /^\/w\/([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(path))) {
    const t = await links.bySlug(s.pool,m[1]), cr = await s.store.creator(m[2]); if (!t || !cr) fail(404);
    // The same visitor id and filters as /c/ (bot, paused, agreement, own visit): a filtered click is recorded, credits no one and goes to the plain workshop page.
    const lc = require('./link-click'), set = await require('./links').settings(s.pool), { fresh, cid } = lc.visitor(c);
    const reason = lc.filterReason({headers:req.headers,creator:cr,link:null,set,session:readSession(c.ca_creator,s.env.HMAC_KEY),previewing:c.ca_preview !== undefined,now:new Date(),
      agreementOk:set.require_onboarding === 'on' && await lc.agreementOk(s.pool,cr.id)});
    // The click is recorded first and the link carries its visitor id: on a cookie-less repeat that is the earlier click's id, as on /c.
    const incoming = Object.fromEntries(u.searchParams), resolve = clickId => links.resolve(s.pool,t,cr,{base,incoming,clickId});
    let clickId = cid;
    if (ctx.record) {
      // The click keeps the destination's resolved query (the template's utm and values, plus what the visitor brought), as /c keeps its link's.
      const captured = await resolve(null), query = Object.fromEntries(new URL(captured.url).searchParams); delete query.creator;
      const click = await s.store.click(cr,cid,ip,(ctx.ua || '').slice(0,500),query,reason ? null : {url:ctx.url,referrer:ctx.referrer,linkTemplateId:t.id,query:captured.off ? null : query},{filter:reason,cookieFresh:fresh});
      clickId = click.cookie_id || cid;
      if (click.counted || click.reason === 'repeat') res.setHeader('Set-Cookie',[cookie('ca_ref',cr.code,7776000),cookie('ca_cid',clickId,7776000)]);
    }
    redirect(res,reason ? '/w' : (await resolve(clickId)).url,302);
  } else if (get && (m = /^\/w(?:\/([a-z0-9-]*))?\/?$/.exec(path)) && (out = await funnels.master(s.pool))) {
    // Every way into the built-in workshop page (/w, /w/<slug>, /w?type=) shows the workshop page while one is set. The query
    // (creator, cid, utm) rides along. /w/<creator> opened directly goes through /c first, so the click is recorded, filtered and
    // credited exactly as a creator link; HEAD skips it (unfurlers record nothing, and /c answers HEAD with /w/<slug>).
    if (method === 'GET' && m[1] && await require('./links').resolveCreator(s.pool,m[1])) redirect(res,`/c/${m[1]}${u.search}`,302);
    else redirect(res,`/f/${out.slug}${u.search}`,302);
  } else if (get && path === '/w' && u.searchParams.has('type')) {
    const w = await first(s.pool,`SELECT w.* FROM workshops w JOIN workshop_types t ON t.id=w.workshop_type_id WHERE (t.slug=$1 OR t.id::text=$1) AND t.status='active' AND w.status='scheduled' AND w.registration_open AND w.starts_at>now() AND ($2::bigint IS NULL OR w.id=$2) ORDER BY w.starts_at LIMIT 1`,[u.searchParams.get('type'),u.searchParams.has('session') ? idOf(u.searchParams.get('session')) : null]);
    send(res,200,w ? views.workshop(await s.store.creator(c.ca_ref || ''),{...s.env,NEXT_WORKSHOP:`${w.starts_at.toISOString()}|${w.title}`},w.id,{...await require('./workshop-page').forPage(s.pool),session:{...require('./workshop-dates').values(w),title:w.title},referral:c.ca_ref ? await require('./links').liveSlug(s.pool,(await s.store.creator(c.ca_ref))?.id) || c.ca_ref : '',cid:u.searchParams.get('cid')}) : views.page('Workshops','<h1>No open sessions</h1><p>Check back for the next workshop.</p>'));
  } else if (get && path === '/m/auth') {
    send(res,200,views.page('Sign in to Creator Army','<h1>Sign in to Creator Army</h1><p>Open the app and enter the six-digit code from your email.</p><a href="/login">Open the web hub</a>'));
  } else if (get && path === '/.well-known/apple-app-site-association' && /^[A-Z0-9]{10}$/.test(s.env.APPLE_TEAM_ID || '')) {
    send(res,200,JSON.stringify({applinks:{apps:[],details:[{appID:s.env.APPLE_TEAM_ID+'.com.aidistribution.creators',paths:['/m/auth']}]}}),'application/json');
  } else if (get && path === '/f/_join') {
    const hop = serve.joinHop(s.env,u.searchParams.get('t')); if (!hop) fail(404); res.setHeader('Set-Cookie',join(hop.cookie)); redirect(res,hop.location);
  } else if (get && (m = /^\/f\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/.exec(path))) {
    const dest = await serve.redirectFromF(s.pool,m[1],m[2],u.search);
    if (dest) {
      const url = new URL(dest,base);
      if (c.ca_ref && c.ca_cid && (await pages.settings(s.pool)).pages_host) {
        url.searchParams.set('creator',c.ca_ref); url.searchParams.set('cid',c.ca_cid);
      }
      redirect(res,url.pathname+url.search,302);
    }
    else {
      const sessions = (await workshops.open(s)).map(w => ({...w,label:`${w.title}, ${require('../engine/funnel').when(w.starts_at,w.timezone)}`}));
      const reg = funnels.readJoin(s.env,c.ca_join,c);
      const guest = reg && await first(s.pool,"SELECT join_url_enc FROM workshop_registrants WHERE registration_id=$1 AND status='registered'",[reg]);
      const ownJoin = guest?.join_url_enc ? {url:s.privacy.decrypt(guest.join_url_enc,workshops.JOIN_CTX)} : null;
      out = await funnels.page(s,{...ctx,slug:m[1],step:m[2],extra:{sessions,nextWorkshop:sessions[0],join:ownJoin}});
      if (out.setCookie) res.setHeader('Set-Cookie',cookie('ca_cid',out.cookieId,7776000));
      send(res,out.status,out.html,'text/html; charset=utf-8','',{images:true,frames:true});
    }
  } else if (method === 'POST' && (m = /^\/f\/([a-z0-9-]+)\/([a-z0-9-]+)\/register$/.exec(path))) {
    const body = parseBody(await readBody(req,20000),req.headers['content-type']);
    const guard = submissionGuard(body,`/api/register:${ip}`,limited);
    if (guard) send(res,guard,guard === 200 ? views.thanks() : '');
    else {
      try { out = await funnels.register(s,{slug:m[1],step:m[2],body,cookies:c,ip,registerFn}); }
      catch (e) {
        // A mistake in the form comes back on the same page with the reason, not an error page (GAPS public-funnels).
        if (e.status !== 400 || !e.publicMessage) throw e;
        const sessions = (await workshops.open(s)).map(w => ({...w,label:`${w.title}, ${require('../engine/funnel').when(w.starts_at,w.timezone)}`}));
        const again = await funnels.page(s,{...ctx,query:{cid:body.cid || '',creator:body.creator_code || ''},record:false,slug:m[1],step:m[2],extra:{sessions,nextWorkshop:sessions[0],formError:e.publicMessage}});
        if (again.status !== 200) throw e;
        send(res,400,again.html,'text/html; charset=utf-8','',{images:true,frames:true}); return true;
      }
      res.setHeader('Set-Cookie',join(out.joinCookie));
      if (out.next) redirect(res,out.next); else send(res,200,views.thanks());
    }
  } else if (method === 'POST' && path === '/p/_register') {
    out = await serve.register(s,{body:parseBody(await readBody(req,serve.REGISTER_MAX),req.headers['content-type']),ip,registerFn});
    if (out.location) redirect(res,out.location); else send(res,out.status,out.preview ? 'Preview only. Nothing was submitted.' : views.thanks());
  } else if (method === 'POST' && path === '/p/_e') {
    out = await serve.event(s,await readBody(req,serve.EVENT_MAX),ip); send(res,out.status);
  } else if (get && path.startsWith('/p/')) {
    ctx.nonce = token();
    if ((m = /^\/p\/_a\/([\w-]+)\/(.+)$/.exec(path))) out = await serve.asset(s.pool,m[1],m[2]);
    else if (path === '/p/_preview') out = await serve.preview(s,u.searchParams.get('t'),ctx);
    else if ((m = /^\/p\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?$/.exec(path))) out = await serve.page(s,{...ctx,slug:m[1],step:m[2],error:u.searchParams.get('ca_error')});
    else fail(404);
    if (out.setCookie) res.setHeader('Set-Cookie',cookie('ca_cid',out.cookieId,7776000));
    if (out.html) out.headers['Content-Security-Policy'] += `; script-src 'nonce-${ctx.nonce}'; style-src 'nonce-${ctx.nonce}' 'self' https:; object-src 'none'; base-uri 'none'`;
    res.writeHead(out.status,out.headers || {}); res.end(out.html || out.body);
  } else return false;
  return true;
}
async function tick(s) {
  // Attribution reconcile: once a day after 03:00 Brisbane, only while attribution_mode is not 'legacy'. Never blocks the tick.
  await require('../engine/attribution/reconcile').maybeRun(s).catch(e => s.log?.(`attr.reconcile.error ${String(e?.message || e).slice(0, 200)}`));
  await ghl.schedule(s);
  await workshops.reminders(s);
  await workflows.pass(s);
  await plugins.pass(s);
  await require('./mail').tick(s).catch(() => s.log?.('mail: onboarding reminders failed'));
  await require('../engine/funnel').alertsPass(s).catch(e => s.log?.(`funnel.alerts.error ${String(e?.message || e).slice(0, 200)}`));
  await require('./ops').alertsPass(s).catch(e => s.log?.(`ops.alerts.error ${String(e?.message || e).slice(0, 200)}`));
  // Workshop and workflow messages go through Postmark / Twilio when connected, else the log adapter (WORKSHOP-FUNNEL R-F51).
  await platform.pass(s,{senders:await require('../engine/messaging/adapters').adapters(s),jobHandlers:{...workshops.jobHandlers,...require('../engine/funnel').jobHandlers,ghl_sync:ghl.jobHandler(),push_creative:require('./push').jobHandler(),push_creator:require('./push').creatorHandler()}});
}
async function pageUploadLimit(s,path) {
  const cfg = await pages.settings(s.pool);
  const bytes = Math.max(Number(cfg.pages_html_max_bytes) || 0,path.endsWith('/file') ? Number(cfg.pages_zip_max_bytes) || 0 : 0);
  return Math.min(bytes,64*1024*1024)+20000;
}
module.exports = { pageUploadLimit, admin,deletionQueue,hubPage,publicRoute,register,tick,links,plugins,cv,workflows,funnels };
