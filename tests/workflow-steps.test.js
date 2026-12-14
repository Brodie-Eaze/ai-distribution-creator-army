const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate, transaction } = require('../backend/lib/db');
const { privacy, signSession, adminBinding } = require('../backend/lib/security');
const { Store } = require('../backend/lib/store');
const { cleanApplication } = require('../backend/lib/input');
const platform = require('../backend/lib/platform'), wf = require('../backend/lib/workflows');
const builder = require('../apps/admin-portal/backend/workflow-builder'), routes = require('../backend/lib/engine-routes');
const admin = require('../apps/admin-portal/backend/admin-views');
const MIN = 60000, DAY = 86400000;
const step = (id, type, config = {}) => ({ id, type, config });
const definition = (steps, trigger = 'registered', reenter = false) => ({ trigger: { type: trigger, filters: {} }, settings: { reenter }, start: steps[0].id,
  steps: Object.fromEntries(steps.map((s, i) => [s.id, { ...s, next: s.next === undefined ? steps[i + 1]?.id || null : s.next }])) });
const configs = {
  goto: { target_step: 'end' }, add_workflow: { workflow_id: '2' }, remove_workflow: { workflow_id: 'all' },
  drip: { batch: 2, amount: 1, unit: 'minutes' }, task: { title: 'Call {{first_name}}', due_days: 2 },
  note: { text: 'Note for {{first_name}}' }, approval: { text: 'Ready for {{first_name}}?', timeout_days: 1, reject_step: 'end' },
  notify_owner: { text: 'Hello {{first_name}}' }, slack: { text: '{{workflow_name}}: {{workshop_title}}' },
  team_email: { to: 'team@example.test', subject: '{{workflow_name}}', body: 'Hello {{contact.first_name}}' },
  update_field: { field: 'first_name', value: 'Changed' }, opt_out: { channels: ['email','sms'] }
};

test('new workflow steps validate their config and privacy boundaries', () => {
  const ctx = { workflowId: '1', workflows: { 1: { status: 'published', trigger: 'registered' }, 2: { status: 'published', trigger: 'registered' } }, slackSet: true, confirm: true };
  const validate = (type, config, context = ctx) => wf.validate(definition([step('s', type, config), step('end', 'end')]), context);
  for (const [type, config] of Object.entries(configs)) {
    assert.deepEqual(validate(type, config), [], type);
    assert.ok(validate(type, {}).length, type + ' refuses missing config');
  }
  for (const type of ['add_workflow','remove_workflow']) {
    assert.ok(validate(type, { workflow_id: '1' }).length, type + ' refuses itself');
    assert.ok(validate(type, { workflow_id: '99' }).length, type + ' refuses unknown workflow');
  }
  assert.ok(validate('add_workflow', { workflow_id: '2' }, { ...ctx, workflows: { 2: { status: 'paused' } } }).length);
  assert.ok(validate('goto', { target_step: 's' }).some(e => e.msg === 'Steps cannot loop back'));
  const sibling = definition([step('s','goto',{target_step:'other'}),step('end','end'),{...step('other','end'),next:null}]);
  sibling.steps.end.next = null;
  assert.ok(wf.validate(sibling,ctx).some(e => e.msg === 'Choose a later step to go to'));
  assert.ok(validate('approval', { text: 'Approve?', reject_step: 's' }).length);
  assert.ok(validate('goto', { target_step: { toString: null } }).length);
  assert.ok(validate('approval', { text: 'Approve?', reject_step: '__proto__' }).length);
  for (const [type, config] of [['drip',{batch:0,amount:1,unit:'days'}],['drip',{batch:1,amount:1,unit:'weeks'}],
    ['task',{title:'x'.repeat(201)}],['task',{title:'x',due_days:-1}],['note',{text:'x'.repeat(2001)}],
    ['approval',{text:'x',timeout_days:0}],['team_email',{...configs.team_email,to:'{{first_name}}@example.test'}],
    ['opt_out',{channels:['push']}],['update_field',{field:'email',value:'someone@example.test'}],
    ['update_field',{field:'sms_consent_at',value:'yes'}],['note',{text:'{{unknown}}'}]]) assert.ok(validate(type,config).length,type);
  for (const field of ['first_name','contact.email','contact.first_name','registration.source','partner.code','commission_amount','join_url','hub_url'])
    assert.ok(validate('slack', { text:`Hello {{${field}}}` }).length,field);
  assert.deepEqual(validate('slack',{text:'{{creator_name}} {{workflow_name}} {{workshop_start}} {{replay_url}} {{custom_values.offer}} {{custom_values.weekly.offer | "Soon"}}'}),[]);
  assert.ok(validate('slack',{text:'Hello'},{...ctx,slackSet:false}).length);
  assert.ok(wf.validate(definition([step('s','note',configs.note)],'creator_approved'),ctx).length);
  assert.equal(wf.STEPS.remove_from_workshop.group,'Contact'); assert.equal(wf.STEPS.remove_from_workshop.label,'Remove from workshop');
  assert.deepEqual(validate('remove_from_workshop',{workshop:'trigger'}),[]); assert.deepEqual(validate('remove_from_workshop',{workshop:'12'}),[]);
  assert.deepEqual(wf.validate(definition([step('s','remove_from_workshop',{workshop:'trigger'})],'sale_made'),ctx).map(e=>e.msg),['This trigger has no workshop']);
  assert.deepEqual(validate('remove_from_workshop',{workshop:'next_open'}).map(e=>e.msg),['Choose a workshop']);
});

// The builder offers every engine step: an icon, a form (or a canvas shape for branches and the end), a canvas summary,
// and a new step that cleanDef reads.
test('every step type is in the builder bundle source', async () => {
  const src = f => fs.readFileSync(path.join(__dirname,'../apps/admin-portal/frontend/workflows/src',f),'utf8');
  const parts = src('parts.jsx'), forms = src('forms.jsx'), model = await import('../apps/admin-portal/frontend/workflows/src/model.mjs');
  const icons = /export const ICON = \{([^}]*)\}/.exec(parts)[1];
  for (const type of Object.keys(wf.STEPS)) {
    assert.match(icons,new RegExp(`\\b${type}:`),type+' icon');
    if (!['if_else','split','end'].includes(type)) assert.ok(forms.includes(`case '${type}'`),type+' form');
    if (!['end'].includes(type)) assert.ok(parts.includes(`case '${type}'`),type+' summary');
    const { def } = model.insert({ trigger:{type:'registered',filters:{}}, settings:{reenter:false}, start:null, steps:{} },{from:null,slot:'start'},type);
    assert.ok(wf.cleanDef(def),type+' new step reads');
  }
  for (const f of ['parts.jsx','forms.jsx','Builder.jsx','ui.jsx','List.jsx']) assert.doesNotMatch(src(f),/[\u2013\u2014]/,f);
});

test('workflow steps with Postgres', { skip: !process.env.TEST_DATABASE_URL && spawnSync('initdb',['--version']).status !== 0 }, async t => {
  let dir, pool, pool2, control;
  const schema = 'wf_steps_' + crypto.randomBytes(6).toString('hex');
  t.after(async () => {
    try {
      if (pool) await pool.end();
      if (pool2) await pool2.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      if (dir) {
        try { execFileSync('pg_ctl',['-D',path.join(dir,'db'),'-m','immediate','-w','stop'],{stdio:'ignore'}); } catch {}
        fs.rmSync(dir,{recursive:true,force:true});
      }
    }
  });
  let config;
  if (process.env.TEST_DATABASE_URL) config = { connectionString:process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(),'ca-wf-steps-'));
    execFileSync('initdb',['-D',path.join(dir,'db'),'--auth=trust','--no-locale','--encoding=UTF8'],{stdio:'ignore'});
    execFileSync('pg_ctl',['-D',path.join(dir,'db'),'-l',path.join(dir,'postgres.log'),'-o',`-k ${dir} -h ''`,'-w','start'],{stdio:'ignore'});
    config = { host:dir,database:'postgres',user:os.userInfo().username };
  }
  control = new Pool(config); await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({...config,options:`-c search_path=${schema}`}); pool2 = new Pool({...config,options:`-c search_path=${schema}`});
  await migrate(pool); await migrate(pool);
  const env = { DATABASE_URL:'postgres://localhost/test',DATA_KEY:'ac'.repeat(32),HMAC_KEY:'workflow-step-test-key'.repeat(3),PUBLIC_URL:'http://localhost',ADMIN_PASSWORD:'test-only-password' };
  const p = privacy(env), system = {pool,env,privacy:p,log:()=>{}}, system2 = {...system,pool:pool2};
  const row = async (sql,args) => (await pool.query(sql,args)).rows[0];
  const count = async (table,key) => Number((await row(`SELECT count(*) AS n FROM ${table} WHERE idempotency_key=$1`,[key])).n);
  let n = 0;
  const contact = async () => transaction(pool,db => platform.contacts.upsert(db,system,{email:`step${++n}@example.test`,first_name:'Ana',last_name:'Person',phone:`0400${String(n).padStart(6,'0')}`,consent:true})).then(c=>c.id);
  const store = new Store(pool,p,env);
  system.store = store;
  const creator = (await store.approve((await store.apply(cleanApplication({first_name:'Wren',last_name:'Creator',email:'steps-creator@example.test',phone:'0400123456',consent:true,
    platforms:[{name:'Instagram',link:'https://instagram.com/wren',audience:'1k to 10k'}]}),'ip')).id)).creator;
  const workflow = async (steps,opts={}) => {
    const d = definition(steps,opts.trigger || 'registered',opts.reenter || false);
    if (opts.filters) d.trigger.filters = opts.filters;
    const id = await wf.create(pool,{name:'Step test'});
    await wf.saveDraft(pool,id,{def:d});
    assert.deepEqual((await wf.publish(pool,id,{confirm:true})).errors,[],JSON.stringify(d)); return id;
  };
  const enter = async (wid,opts={}) => {
    const w = await wf.get(pool,wid), d = (await row('SELECT def FROM workflow_versions WHERE workflow_id=$1 AND version=$2',[wid,w.version])).def;
    const contactId = opts.creatorOnly ? null : opts.contactId || await contact();
    const eventId = await platform.events.emit(pool,{type:wf.TRIGGERS[d.trigger.type].event,dedupeKey:crypto.randomUUID(),contactId,creatorId:opts.creatorOnly ? creator.id : null,data:opts.data || {}});
    await pool.query('UPDATE events SET workflows_done_at=now() WHERE id=$1',[eventId]);
    return row(`INSERT INTO workflow_runs(workflow_id,version,event_id,contact_id,creator_id,status,step) VALUES($1,$2,$3,$4,$5,'running',$6) RETURNING *`,[wid,w.version,eventId,contactId,opts.creatorOnly ? creator.id : null,d.start]);
  };
  const current = r => row('SELECT * FROM workflow_runs WHERE id=$1',[r.id]);
  const repeat = async (r,now=new Date()) => { await pool.query("UPDATE workflow_runs SET status='running',step=$2,waiting=NULL,wake_at=NULL,ended_at=NULL WHERE id=$1",[r.id,(await row('SELECT def FROM workflow_versions WHERE workflow_id=$1 AND version=$2',[r.workflow_id,r.version])).def.start]); await wf.advance(system,r.id,now); };
  const wake = async (r,now) => { await pool.query("UPDATE workflow_runs SET status='running' WHERE id=$1",[r.id]); await wf.advance(system,r.id,now); };

  await t.test('goto follows the forward target in the runner and simulator, including retries',async () => {
    const steps = [step('s','goto',{target_step:'last'}),step('skip','add_tag',{tag:'wrong'}),step('last','add_tag',{tag:'right'})];
    const wid = await workflow(steps), r = await enter(wid);
    await wf.advance(system,r.id,new Date()); await repeat(r);
    assert.equal((await current(r)).status,'done');
    assert.deepEqual((await pool.query('SELECT tag FROM contact_tags WHERE contact_id=$1',[r.contact_id])).rows,[{tag:'right'}]);
    const sim = await wf.simulate(system,definition(steps),r.contact_id);
    assert.deepEqual(sim.trail.map(x=>x.step),['s','last']);
    assert.ok((await wf.runDetail(system,r.id)).log.some(x=>x.step_type === 'goto'));
  });

  await t.test('add_workflow bypasses filters, preserves subjects, respects re-entry and the step key',async () => {
    const dest = await workflow([step('done','end')],{filters:{workshop:'999'}});
    const wid = await workflow([step('s','add_workflow',{workflow_id:String(dest)})]), r = await enter(wid);
    await wf.advance(system,r.id,new Date()); await repeat(r);
    assert.equal(Number((await row('SELECT count(*) AS n FROM workflow_runs WHERE workflow_id=$1',[dest])).n),1);
    const added = await row('SELECT * FROM workflow_runs WHERE workflow_id=$1',[dest]);
    assert.equal(added.contact_id,r.contact_id); assert.equal(added.event_id,r.event_id);
    const again = await enter(wid,{contactId:Number(r.contact_id)}); await wf.advance(system,again.id,new Date());
    assert.equal(Number((await row('SELECT count(*) AS n FROM workflow_runs WHERE workflow_id=$1',[dest])).n),1);
    const dest2 = await workflow([step('done','end')],{reenter:true});
    const source2 = await workflow([step('s','add_workflow',{workflow_id:String(dest2)})]);
    for (let i=0;i<2;i++) { const run = await enter(source2,{contactId:Number(r.contact_id)}); await wf.advance(system,run.id,new Date()); }
    assert.equal(Number((await row('SELECT count(*) AS n FROM workflow_runs WHERE workflow_id=$1',[dest2])).n),2);
    const dc = await workflow([step('done','end')],{trigger:'creator_approved'});
    const sc = await workflow([step('s','add_workflow',{workflow_id:String(dc)})],{trigger:'creator_approved'}), rc = await enter(sc,{creatorOnly:true});
    await wf.advance(system,rc.id,new Date());
    const addedCreator = await row('SELECT * FROM workflow_runs WHERE workflow_id=$1',[dc]);
    assert.equal(addedCreator.contact_id,null); assert.equal(addedCreator.creator_id,String(creator.id));
    await pool.query("UPDATE workflows SET status='paused' WHERE id=$1",[dest2]);
    const stopped = await enter(source2); await wf.advance(system,stopped.id,new Date());
    assert.equal((await current(stopped)).status,'failed','runtime rechecks published status');
  });

  await t.test('remove_workflow reuses stopping, isolates subjects, and replay cannot stop new runs',async () => {
    const dest = await workflow([step('hold','wait',{kind:'duration',amount:1,unit:'days'})],{reenter:true});
    const target = await enter(dest), stranger = await enter(dest);
    const wid = await workflow([step('s','remove_workflow',{workflow_id:String(dest)})]), r = await enter(wid,{contactId:Number(target.contact_id)});
    await wf.advance(system,r.id,new Date());
    assert.equal((await current(target)).status,'stopped'); assert.equal((await current(stranger)).status,'running');
    assert.ok((await wf.runDetail(system,target.id)).log.some(l=>l.outcome==='stopped'));
    const later = await enter(dest,{contactId:Number(target.contact_id)}); await repeat(r);
    assert.equal((await current(later)).status,'running');
    const all = await workflow([step('s','remove_workflow',{workflow_id:'all'})]), allRun = await enter(all,{contactId:Number(target.contact_id)});
    await wf.advance(system,allRun.id,new Date()); assert.equal((await current(later)).status,'stopped');
    const creatorTarget = await workflow([step('hold','wait',{kind:'duration',amount:1,unit:'days'})],{trigger:'creator_approved'});
    const ct = await enter(creatorTarget,{creatorOnly:true});
    const creatorSource = await workflow([step('s','remove_workflow',{workflow_id:'all'})],{trigger:'creator_approved'}), cs = await enter(creatorSource,{creatorOnly:true});
    await wf.advance(system,cs.id,new Date()); assert.equal((await current(ct)).status,'stopped');
  });

  await t.test('drip admits only a batch under concurrent runners and replay consumes no extra place',async () => {
    const wid = await workflow([step('s','drip',{batch:3,amount:1,unit:'minutes'}),step('tag','add_tag',{tag:'released'})]);
    const runs = await Promise.all(Array.from({length:19},()=>enter(wid))), now = new Date();
    await Promise.all(runs.map((r,i)=>wf.advance(i%2 ? system : system2,r.id,now)));
    let states = await Promise.all(runs.map(current));
    assert.equal(states.filter(r=>r.status==='done').length,3);
    assert.ok(states.filter(r=>r.status==='waiting').every(r=>+new Date(r.wake_at)===+now+MIN));
    await assert.rejects(wf.skipWait(pool,states.find(r=>r.status==='waiting').id),e=>e.status===409);
    await repeat(states.find(r=>r.status==='done'),now);
    assert.equal((await row('SELECT used FROM workflow_drip_windows WHERE workflow_id=$1',[wid])).used,3);
    for (let window=1;window<=6;window++) {
      const waiting = states.filter(r=>r.status==='waiting');
      await Promise.all(waiting.map(r=>wake(r,new Date(+now+window*MIN))));
      states = await Promise.all(runs.map(current));
      assert.equal(states.filter(r=>r.status==='done').length,Math.min(19,(window+1)*3));
    }
    assert.equal(Number((await row('SELECT count(*) AS n FROM workflow_step_effects WHERE run_id=ANY($1)',[runs.map(r=>r.id)])).n),19);
  });

  await t.test('task, note, alert, team email, field update and opt out really persist once',async () => {
    for (const type of ['task','note','notify_owner','team_email','update_field','opt_out']) {
      const wid = await workflow([step('s',type,configs[type])]), r = await enter(wid), key = `wf:${r.id}:s`;
      const before = await platform.contacts.profile(system,r.contact_id,{role:'owner'});
      if (type==='opt_out') for (const ch of ['email','sms']) await platform.outbox.queue(pool,system,{channel:ch,audience:'contact',contactId:Number(r.contact_id),
        to:ch==='email' ? before.email : before.phone,subject:'Queued',body:'Queued',marketing:true,idempotencyKey:`pending:${r.id}:${ch}`,source:'workflow'});
      await wf.advance(system,r.id,new Date()); assert.equal((await current(r)).status,'done',type);
      await repeat(r); assert.equal((await current(r)).status,'done',type);
      assert.ok((await wf.runDetail(system,r.id)).log.some(l=>l.step_type===type),type);
      if (type==='task') {
        assert.equal(await count('owner_tasks',key),1);
        const task = (await wf.taskList(system)).find(x=>x.run_id===r.id);
        assert.equal(task.title,'Call Ana'); assert.equal(task.contact_id,r.contact_id); assert.ok(task.due_at);
        assert.doesNotMatch((await row('SELECT title_enc FROM owner_tasks WHERE id=$1',[task.id])).title_enc,/Ana/);
        await wf.taskAction(system,task.id,'done'); await wf.taskAction(system,task.id,'done');
        assert.equal((await row('SELECT status FROM owner_tasks WHERE id=$1',[task.id])).status,'done');
      }
      if (type==='note') {
        assert.equal(await count('contact_notes',key),1);
        assert.equal((await wf.runDetail(system,r.id)).notes[0].text,'Note for Ana');
        assert.equal(p.decrypt((await row('SELECT body_enc FROM contact_notes WHERE idempotency_key=$1',[key])).body_enc,'contact_notes.body'),'Note for Ana');
      }
      if (type==='notify_owner') {
        assert.equal(await count('owner_alerts',key),1); assert.equal(await count('messages',key),0);
        const alert = (await wf.ownerAttention(system)).alerts.find(a=>a.run_id===r.id); assert.equal(alert.text,'Hello Ana');
        assert.ok(await wf.attentionCount(pool)); await wf.readAlert(pool,alert.id); await wf.readAlert(pool,alert.id);
        assert.ok(!(await wf.ownerAttention(system)).alerts.some(a=>a.id===alert.id));
      }
      if (type==='team_email') {
        assert.equal(await count('messages',key),1);
        const m = await row('SELECT * FROM messages WHERE idempotency_key=$1',[key]);
        assert.equal(m.audience,'owner'); assert.equal(m.contact_id,null); assert.equal(m.status,'queued');
        assert.deepEqual(JSON.parse(p.decrypt(m.payload_enc,'messages.payload_enc')),{to:'team@example.test',subject:'Step test',body:'Hello Ana'});
        const sent = [];
        await platform.outbox.drain(system,{email:{send:async m=>{sent.push(m);return {ref:'test'};}}});
        assert.ok(sent.some(m=>m.idempotencyKey===key));
      }
      if (type==='update_field') {
        const after = await platform.contacts.profile(system,r.contact_id,{role:'owner'});
        assert.equal(after.first_name,'Changed'); assert.equal(after.last_name,before.last_name); assert.equal(after.email,before.email); assert.equal(after.phone,before.phone);
        await pool.query('UPDATE contacts SET profile_enc=$2 WHERE id=$1',[r.contact_id,p.encrypt(JSON.stringify({...before,first_name:'Owner edit'}),'contacts.profile_enc')]);
        await repeat(r); assert.equal((await platform.contacts.profile(system,r.contact_id,{role:'owner'})).first_name,'Owner edit');
      }
      if (type==='opt_out') {
        assert.equal(Number((await row("SELECT count(*) AS n FROM messages WHERE contact_id=$1 AND status='suppressed'",[r.contact_id])).n),2);
        const hashes = await row('SELECT email_hmac,phone_hmac FROM contacts WHERE id=$1',[r.contact_id]);
        assert.ok(await row("SELECT 1 FROM suppressions WHERE channel='email' AND to_hmac=$1",[hashes.email_hmac]));
        assert.ok(await row("SELECT 1 FROM suppressions WHERE channel='sms' AND to_hmac=$1",[hashes.phone_hmac]));
        await pool.query('DELETE FROM suppressions WHERE to_hmac=ANY($1)',[[hashes.email_hmac,hashes.phone_hmac]]);
        await repeat(r); assert.equal(Number((await row('SELECT count(*) AS n FROM suppressions WHERE to_hmac=ANY($1)',[[hashes.email_hmac,hashes.phone_hmac]])).n),0);
      }
      const sim = await wf.simulate(system,definition([step('s',type,configs[type])]),r.contact_id);
      assert.equal(sim.trail[0].step,'s'); assert.match(sim.trail[0].say,/Would/);
    }
  });

  await t.test('approval parks once, approves, rejects, times out, and cannot be skipped',async () => {
    for (const decision of ['approve','reject','timeout','reject_end','stop']) {
      const steps = [step('s','approval',{text:'Approve {{first_name}}?',timeout_days:1,...(decision==='reject_end' ? {} : {reject_step:'rejected'})}),
        step('yes','add_tag',{tag:'approved'}),step('rejected','add_tag',{tag:'finished'})];
      const wid = await workflow(steps), r = await enter(wid), now = new Date();
      await wf.advance(system,r.id,now);
      assert.equal((await current(r)).status,'waiting');
      assert.ok(!(await wf.runDetail(system,r.id)).run.can_skip);
      await assert.rejects(wf.skipWait(pool,r.id),e=>e.status===409);
      await repeat(r,now); assert.equal(await count('owner_tasks',`wf:${r.id}:s`),1);
      const item = await row('SELECT * FROM owner_tasks WHERE run_id=$1',[r.id]);
      if (decision==='timeout') await wake(r,new Date(+now+DAY));
      else if (decision==='stop') { await wf.stopRun(system,r.id); await wf.taskAction(system,item.id,'approve'); assert.equal((await current(r)).status,'stopped'); }
      else await Promise.all([wf.taskAction(system,item.id,decision==='approve' ? 'approve' : 'reject'),wf.taskAction(system2,item.id,decision==='approve' ? 'approve' : 'reject')]);
      if (['waiting','running'].includes((await current(r)).status)) await wake(r,new Date(+now+DAY));
      const tags = (await pool.query('SELECT tag FROM contact_tags WHERE contact_id=$1 ORDER BY tag',[r.contact_id])).rows.map(x=>x.tag);
      assert.deepEqual(tags,decision==='approve' ? ['approved','finished'] : ['reject','timeout'].includes(decision) ? ['finished'] : []);
      assert.equal((await row('SELECT status FROM owner_tasks WHERE id=$1',[item.id])).status,decision==='approve' ? 'approved' : decision==='timeout' ? 'timed_out' : decision==='stop' ? 'cancelled' : 'rejected');
      assert.ok(!(await wf.taskList(system)).some(x=>x.id===item.id));
    }
    const wid = await workflow([step('s','approval',{text:'No timeout'})]), r = await enter(wid);
    await wf.advance(system,r.id,new Date()); assert.equal((await current(r)).wake_at,null);
  });

  await t.test('Slack setting is secret, messages queue once, delivery backs off and retries',async () => {
    const url = 'https://hooks.slack.com/services/T/B/test-secret';
    for (const bad of ['http://hooks.slack.com/services/x','https://hooks.slack.com.evil.test/x','https://hooks.slack.com@evil.test/x','https://hooks.slack.com:444/x','https://example.test/x'])
      await assert.rejects(platform.settings.saveSlack(system,{slack_webhook_url:bad}),e=>e.status===400);
    await platform.settings.saveSlack(system,{slack_webhook_url:url});
    await platform.settings.saveSlack(system,{slack_webhook_url:''});
    assert.equal((await platform.settings.get(pool)).slack_webhook_url,'set'); assert.equal(await platform.settings.readSlack(system),url);
    assert.doesNotMatch((await row("SELECT value FROM platform_settings WHERE key='slack_webhook_url'")).value,/test-secret/);
    const wid = await workflow([step('s','slack',{text:'{{workflow_name}} {{creator_name}}'})],{trigger:'creator_approved'}), r = await enter(wid,{creatorOnly:true}), now = new Date();
    await wf.advance(system,r.id,now); await repeat(r,now);
    assert.equal(await count('workflow_slack_deliveries',`wf:${r.id}:s`),1); assert.equal((await current(r)).status,'done');
    let attempts=0;
    const send = async (dest,body,headers) => { attempts++; assert.equal(dest,url); assert.equal(JSON.parse(body).text,'Step test Wren Creator'); assert.equal(headers['idempotency-key'],`wf:${r.id}:s`); return attempts===1 ? 503 : 200; };
    assert.equal((await wf.deliverSlack(system,{send,now})).retried,1);
    assert.equal((await wf.deliverSlack(system,{send,now})).delivered,0);
    await Promise.all([wf.deliverSlack(system,{send,now:new Date(+now+MIN)}),wf.deliverSlack(system2,{send,now:new Date(+now+MIN)})]);
    assert.equal(attempts,2); assert.equal((await row('SELECT status FROM workflow_slack_deliveries WHERE run_id=$1',[r.id])).status,'delivered');
    const cv = require('../backend/lib/custom-values');
    await cv.save(pool,{name:'Slack nested',value:'{{first_name}}'});
    const nested = await workflow([step('s','slack',{text:'{{custom_values.slack_nested}}'})]), privateRun = await enter(nested);
    await wf.advance(system,privateRun.id,new Date());
    assert.equal((await current(privateRun)).status,'failed','a nested contact tag cannot send a contact name');
    assert.equal(await count('workflow_slack_deliveries',`wf:${privateRun.id}:s`),0);
    const failed = await enter(wid,{creatorOnly:true}); await wf.advance(system,failed.id,now);
    let retryAt = now;
    for (let i=0;i<platform.MAX_ATTEMPTS;i++) {
      await wf.deliverSlack(system,{send:async()=>503,now:retryAt});
      retryAt = new Date((await row('SELECT next_attempt_at FROM workflow_slack_deliveries WHERE run_id=$1',[failed.id])).next_attempt_at);
    }
    assert.equal((await row('SELECT status FROM workflow_slack_deliveries WHERE run_id=$1',[failed.id])).status,'failed');
    assert.equal((await current(failed)).status,'done','delivery outage does not rerun the workflow');
    await platform.settings.saveSlack(system,{clear_slack:'on'}); assert.equal(await platform.settings.readSlack(system),null);
  });

  await t.test('effects roll back with a crashed pointer and publish rejects missing custom fields',async () => {
    const wid = await workflow([step('s','task',configs.task)]), r = await enter(wid), now = new Date();
    await wf.advance(system,r.id,now,{afterAction:()=>{throw new Error('crash');}});
    assert.equal(await count('owner_tasks',`wf:${r.id}:s`),0);
    assert.equal(Number((await row('SELECT count(*) AS n FROM workflow_step_effects WHERE run_id=$1',[r.id])).n),0);
    await wake(r,new Date(+now+MIN)); assert.equal(await count('owner_tasks',`wf:${r.id}:s`),1);
    const id = await wf.create(pool,{name:'Bad ref'});
    await wf.saveDraft(pool,id,{def:definition([step('s','note',{text:'{{custom_values.missing}}'})])});
    assert.ok((await wf.publish(pool,id,{confirm:true})).errors.length);
  });

  await t.test('owner console routes show tasks, alert counts, notes, secret status and CSRF protection',async () => {
    const wid = await workflow([step('t','task',configs.task),step('n','note',configs.note),step('a','notify_owner',configs.notify_owner)]), r = await enter(wid);
    await wf.advance(system,r.id,new Date());
    const tasks = await routes.admin(system,new URL('http://localhost/admin/tasks'),'test-csrf');
    assert.match(tasks.html,/Call Ana/); assert.match(tasks.html,/name="csrf" value="test-csrf"/); assert.match(tasks.html,/\/done/);
    assert.doesNotMatch(tasks.html,/[–—]|style=/);
    const countNow = await wf.attentionCount(pool);
    const html = admin.attention.run({frame:{data:{creators:0,payouts:0,tasks:countNow,workshop:null,feed:[]}}},()=>admin.framed('Tasks','', 'tasks','test-csrf'));
    assert.match(html,new RegExp('href="/admin/tasks"[^]*?<span class="ri-n hot">'+countNow+'</span>'));
    const cat = await builder.catalog(system);
    for (const type of Object.keys(configs)) assert.ok(cat.steps[type],type);
    assert.ok(cat.options.workflows.some(w=>w.id===String(wid)));
    const detail = await builder.api(system,`/runs/${r.id}`); assert.equal(detail.notes[0].text,'Note for Ana');
    const settings = await routes.admin(system,new URL('http://localhost/admin/connectors/integrations'),'test-csrf');
    assert.match(settings.html,/type="password" name="slack_webhook_url" value=""/); assert.match(settings.html,/Slack webhook: not set/);
    const { createServer } = require('../backend/server');
    const server = await createServer({pool,env:{...env,PORT:'0'},log:()=>{}});
    await server.system.initial; assert.equal(server.system.ready,true);
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try {
      const base = 'http://127.0.0.1:'+server.address().port;
      const session = signSession({role:'admin',binding:adminBinding(env),nonce:'test'},env.HMAC_KEY), cookie = 'ca_admin='+encodeURIComponent(session);
      const task = (await wf.taskList(system)).find(t=>t.run_id===r.id);
      assert.equal((await fetch(base+'/admin/tasks',{redirect:'manual'})).status,302);
      assert.equal((await fetch(base+`/admin/tasks/${task.id}/done`,{method:'POST',headers:{cookie,'content-type':'application/x-www-form-urlencoded'},body:'csrf=wrong'})).status,403);
      const get = await fetch(base+'/admin/tasks?view=classic',{headers:{cookie}}); assert.equal(get.status,200); assert.match(await get.text(),/Call Ana/);
      const done = await fetch(base+`/admin/tasks/${task.id}/done`,{method:'POST',redirect:'manual',headers:{cookie,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({csrf:p.csrf(session)})});
      assert.equal(done.status,303); assert.equal(done.headers.get('location'),'/admin/tasks');
      const home = await fetch(base+'/admin?view=classic',{headers:{cookie}}); assert.equal(home.status,200); assert.match(await home.text(),/Hello Ana/);
    } finally { await new Promise(resolve=>server.close(resolve)); }
    await platform.contacts.forget(system,r.contact_id);
    assert.equal(Number((await row('SELECT count(*) AS n FROM contact_notes WHERE contact_id=$1',[r.contact_id])).n),0);
    assert.equal(Number((await row('SELECT count(*) AS n FROM owner_tasks WHERE contact_id=$1',[r.contact_id])).n),0);
    assert.equal(Number((await row('SELECT count(*) AS n FROM owner_alerts WHERE contact_id=$1',[r.contact_id])).n),0);
  });

  await t.test('every step type: a short publish error, a real run, a retry or a second runner that repeats nothing, history and the Test tab',async () => {
    const fx = require('../backend/lib/workflow-fx').defaultFx(system), workshops = require('../backend/lib/workshops'), cv = require('../backend/lib/custom-values');
    await platform.settings.saveSlack(system,{slack_webhook_url:'https://hooks.slack.com/services/T/B/every-step'});
    const tpl = async (channel,body) => (await row('INSERT INTO message_templates(name,channel,subject,body) VALUES($1,$2,$3,$4) RETURNING id',[channel,channel,channel==='email' ? 'Hi' : null,body])).id;
    const email = await tpl('email','Hi {{first_name}}'), sms = await tpl('sms','Hi {{first_name}}');
    const ep = await wf.endpoints.create(system,{name:'Every step',url:'https://hooks.example.test/every'});
    const value = await cv.save(pool,{name:'Every step value',value:'before'});
    const W = String((await row(`INSERT INTO workshops(title,zoom_kind,starts_at,timezone,duration_minutes,zoom_sends_emails,registration_open,status,zoom_id)
      VALUES('Every step','meeting',$1,'Australia/Brisbane',60,false,true,'scheduled',$2) RETURNING id`,[new Date(Date.now()+7*DAY),String(Date.now())])).id);
    const dest = await workflow([step('d','end')]), held = await workflow([step('h','wait',{kind:'duration',amount:1,unit:'days'})],{reenter:true});
    const seat = async contactId => row(`INSERT INTO workshop_registrants(workshop_id,contact_id,status,zoom_registrant_id,join_url_enc) VALUES($1,$2,'registered',$3,$4) RETURNING *`,
      [W,contactId,'zr'+contactId,p.encrypt('https://zoom.example.test/j/'+contactId,'workshop_registrants.join_url')]);
    const tags = async c => (await pool.query('SELECT tag FROM contact_tags WHERE contact_id=$1 ORDER BY tag',[c])).rows.map(x=>x.tag);
    const n = async (sql,args) => Number((await row(sql,args)).n);
    const after = step('after','add_tag',{tag:'after'});
    // logic: true when the runner handles the step itself (no afterAction hook), so idempotency is two runners at once.
    // check(r,key) asserts the effect happened exactly once.
    const T = {
      if_else: { steps:[{...step('s','if_else'),next:null,branches:[{id:'b1',label:'Vip',when:{match:'all',rules:[{field:'contact.tags',op:'is',value:'vip'}]},next:'yes'}],elseNext:'no'},
          {...step('yes','add_tag',{tag:'went_yes'}),next:null},{...step('no','add_tag',{tag:'went_no'}),next:null}],
        bad:{branches:[]}, msg:'Add at least one branch', logic:true, check: async r => assert.deepEqual(await tags(r.contact_id),['went_no']) },
      wait: { config:{kind:'duration',amount:1,unit:'minutes'}, bad:{config:{kind:'duration',amount:0,unit:'minutes'}}, msg:'Wait between 1 minute and 3650 days', logic:true, parks:true },
      wait_event: { steps:[{...step('s','wait_event',{event_type:'sale.created',timeout_amount:1,timeout_unit:'minutes'}),next:'after',timeoutNext:'after'},after],
        bad:{config:{event_type:'',timeout_amount:1,timeout_unit:'minutes'}}, msg:'Choose the event to wait for', logic:true, parks:true },
      split: { steps:[{...step('s','split'),next:null,paths:[{id:'a',label:'A',pct:50,next:'after'},{id:'b',label:'B',pct:50,next:'after'}]},after],
        bad:{paths:[{id:'a',pct:60,next:'end'},{id:'b',pct:30,next:'end'}]}, msg:'Split must add up to 100', logic:true },
      goto: { steps:[step('s','goto',{target_step:'after'}),step('skipped','add_tag',{tag:'skipped'}),after], bad:{config:{}}, msg:'Choose a later step to go to', logic:true,
        check: async r => assert.deepEqual(await tags(r.contact_id),['after']) },
      add_workflow: { config:{workflow_id:String(dest)}, bad:{config:{workflow_id:'99999'}}, msg:'Choose another published workflow',
        check: async r => assert.equal(await n('SELECT count(*) AS n FROM workflow_runs WHERE workflow_id=$1 AND contact_id=$2',[dest,r.contact_id]),1) },
      remove_workflow: { config:{workflow_id:String(held)}, bad:{config:{workflow_id:''}}, msg:'Choose another workflow or all other workflows',
        setup: async r => { r.target = await enter(held,{contactId:Number(r.contact_id)}); },
        check: async r => { assert.equal((await current(r.target)).status,'stopped'); assert.equal(await n("SELECT count(*) AS n FROM workflow_log WHERE run_id=$1 AND outcome='stopped'",[r.target.id]),1); } },
      drip: { config:{batch:1000,amount:1,unit:'minutes'}, bad:{config:{batch:0,amount:1,unit:'minutes'}}, msg:'Enter a batch above 0 and a time between 1 minute and 3650 days', logic:true,
        check: async (r,key) => assert.equal(await n('SELECT count(*) AS n FROM workflow_step_effects WHERE key=$1',[key]),1) },
      end: { steps:[step('s','end'),after], bad:'orphan', msg:'Nothing leads to this step', logic:true, check: async r => assert.deepEqual(await tags(r.contact_id),[]) },
      send_email: { config:{template_id:String(email)}, bad:{config:{}}, msg:'Choose a template or write a message', check: async (r,key) => assert.equal(await n('SELECT count(*) AS n FROM messages WHERE idempotency_key=$1',[key]),1) },
      send_sms: { config:{body:'Hi {{first_name}}'}, bad:{config:{template_id:String(email)}}, msg:'Choose an SMS template', check: async (r,key) => assert.equal(await n('SELECT count(*) AS n FROM messages WHERE idempotency_key=$1',[key]),1) },
      add_tag: { config:{tag:'every'}, bad:{config:{tag:'Bad Tag!'}}, msg:'Enter a tag in lower case, up to 40 characters',
        check: async (r,key) => { assert.ok((await tags(r.contact_id)).includes('every')); assert.equal(await n('SELECT count(*) AS n FROM events WHERE dedupe_key=$1',['tag:'+key]),1); } },
      remove_tag: { config:{tag:'every'}, bad:{config:{}}, msg:'Enter a tag in lower case, up to 40 characters',
        setup: async r => pool.query("INSERT INTO contact_tags(contact_id,tag) VALUES($1,'every')",[r.contact_id]),
        check: async (r,key) => { assert.ok(!(await tags(r.contact_id)).includes('every')); assert.equal(await n('SELECT count(*) AS n FROM events WHERE dedupe_key=$1',['tag:'+key]),1); } },
      add_to_workshop: { config:{workshop:W}, bad:{config:{workshop:'soon'}}, msg:'Choose a workshop',
        check: async r => { assert.equal(await n("SELECT count(*) AS n FROM workshop_registrants WHERE workshop_id=$1 AND contact_id=$2 AND status IN ('pending','registered')",[W,r.contact_id]),1);
          assert.equal(await n("SELECT count(*) AS n FROM messages WHERE idempotency_key LIKE $1",[`ws:${W}:resend:%`]),0); } },
      remove_from_workshop: { config:{workshop:'trigger'}, data:{workshop_id:Number(W)}, bad:{config:{workshop:'trigger'}}, badTrigger:'sale_made', msg:'This trigger has no workshop',
        setup: async r => { r.seat = await seat(r.contact_id); r.before = (await workshops.get(system,W)).registered;
          await platform.outbox.queue(pool,system,{channel:'email',audience:'contact',contactId:Number(r.contact_id),to:`seat${r.contact_id}@example.test`,subject:'Soon',body:'Soon',
            marketing:false,source:'workshop',idempotencyKey:`ws:${W}:rem:1:${r.seat.id}:1`}); },
        check: async (r,key) => {
          const g = await row('SELECT * FROM workshop_registrants WHERE id=$1',[r.seat.id]);
          assert.equal(g.status,'cancelled'); assert.equal(g.join_url_enc,null);
          assert.equal((await workshops.get(system,W)).registered,r.before-1,'the count drops by one');
          assert.equal((await row('SELECT status FROM messages WHERE idempotency_key=$1',[`ws:${W}:rem:1:${r.seat.id}:1`])).status,'cancelled');
          assert.equal(await n("SELECT count(*) AS n FROM events WHERE type='registration.cancelled' AND dedupe_key=$1",['regx:'+key]),1);
          assert.equal(await n("SELECT count(*) AS n FROM jobs WHERE kind='zoom_cancel_registrant' AND key=$1",['zc:'+key]),1); } },
      update_field: { config:configs.update_field, bad:{config:{field:'email',value:'x'}}, msg:'Choose first name or last name',
        check: async r => assert.equal((await platform.contacts.profile(system,r.contact_id,{role:'owner'})).first_name,'Changed') },
      opt_out: { config:configs.opt_out, bad:{config:{channels:[]}}, msg:'Choose email and/or SMS',
        check: async r => assert.equal(await n('SELECT count(*) AS n FROM suppressions s JOIN contacts c ON s.to_hmac IN (c.email_hmac,c.phone_hmac) WHERE c.id=$1',[r.contact_id]),2) },
      notify_creator: { config:{topic:'welcome',channels:['in_app','email'],templates:{email:String(email)}}, trigger:'creator_approved', creatorOnly:true,
        bad:{config:{topic:'welcome',channels:['email'],templates:{}}}, badTrigger:'creator_approved', msg:'Choose an email template',
        check: async (r,key) => { assert.equal(await n('SELECT count(*) AS n FROM mobile_notifications WHERE source=$1',[key+':in_app']),1);
          assert.equal(await n('SELECT count(*) AS n FROM messages WHERE idempotency_key=$1',[key+':email']),1); } },
      notify_owner: { config:configs.notify_owner, bad:{config:{text:''}}, msg:'Enter the alert text, up to 300 characters', check: async (r,key) => assert.equal(await count('owner_alerts',key),1) },
      task: { config:configs.task, bad:{config:{title:''}}, msg:'Enter text with known merge fields, up to 200 characters', check: async (r,key) => assert.equal(await count('owner_tasks',key),1) },
      note: { config:configs.note, bad:{config:{text:''}}, msg:'Enter text with known merge fields, up to 2000 characters', check: async (r,key) => assert.equal(await count('contact_notes',key),1) },
      approval: { config:{text:'Approve {{first_name}}?'}, bad:{config:{text:''}}, msg:'Enter text with known merge fields, up to 2000 characters', logic:true, parks:true, approve:true,
        check: async (r,key) => assert.equal(await count('owner_tasks',key),1) },
      team_email: { config:configs.team_email, bad:{config:{...configs.team_email,to:'nobody'}}, msg:'Enter a fixed team email address', check: async (r,key) => assert.equal(await count('messages',key),1) },
      webhook: { config:{endpoint_id:String(ep.id),fields:['workshop_id']}, bad:{config:{endpoint_id:'99999',fields:[]}}, msg:'Choose an active webhook endpoint',
        check: async r => assert.equal(await n('SELECT count(*) AS n FROM webhook_deliveries WHERE run_id=$1',[r.id]),1) },
      slack: { config:{text:'{{workflow_name}}'}, bad:{config:{text:'{{first_name}}'}}, msg:'Slack allows only creator name, workflow name, workshop details and custom values',
        check: async (r,key) => assert.equal(await count('workflow_slack_deliveries',key),1) },
      update_custom_value: { config:{custom_value_id:String(value.id),value:'changed'}, bad:{config:{custom_value_id:'',value:'x'}}, msg:'Choose a custom value',
        check: async r => { assert.equal((await row('SELECT value FROM custom_values WHERE id=$1',[value.id])).value,'changed');
          assert.equal(await n('SELECT count(*) AS n FROM config_changes WHERE actor=$1',['workflow:'+r.id]),1); } },
      handover: { config:{}, bad:{config:{}}, badTrigger:'creator_approved', msg:'This trigger has no contact to act on',
        check: async (r,key) => { assert.equal(await n("SELECT count(*) AS n FROM events WHERE type='handover.ready' AND contact_id=$1",[r.contact_id]),1);
          assert.equal(await count('owner_tasks',key),1); } },
      workflow_goal: { config:{event_types:['sale.created'],fallback:'continue'}, bad:{config:{event_types:[],fallback:'continue'}}, msg:'Choose the goal events', logic:true }
    };
    assert.deepEqual(Object.keys(T).sort(),Object.keys(wf.STEPS).sort(),'every step type is covered');
    const ctx = { ...await wf.publishContext(pool), workflowId:'0', confirm:true };
    const later = ms => new Date(Date.now()+ms);
    const go = async (r,now,f=fx) => { await pool.query("UPDATE workflow_runs SET status='running' WHERE id=$1 AND status='waiting'",[r.id]); await wf.advance(system,r.id,now,f); };
    for (const [type,c] of Object.entries(T)) {
      const steps = c.steps || [step('s',type,c.config),...(c.creatorOnly ? [] : [after])];
      // 1. publish validation: one short message on the step
      const badDef = c.bad === 'orphan' ? { ...definition([step('a','add_tag',{tag:'x'}),{...step('s',type),next:null}]) } : definition([{...steps[0],...c.bad},step('end','end')],c.badTrigger || 'registered');
      if (c.bad === 'orphan') badDef.steps.a.next = null;
      const errs = wf.validate(badDef,ctx).filter(e=>e.step==='s').map(e=>e.msg);
      assert.ok(errs.includes(c.msg),`${type}: ${JSON.stringify(errs)}`);
      for (const m of errs) { assert.ok(m.length <= 90,m); assert.doesNotMatch(m,/[\u2013\u2014]/); }
      // 2. a real run
      const wid = await workflow(steps,{trigger:c.trigger}), enterOpts = { creatorOnly:c.creatorOnly, data:c.data };
      const r = await enter(wid,enterOpts), key = `wf:${r.id}:s`;
      await c.setup?.(r);
      await go(r,new Date());
      if (c.parks) {
        assert.equal((await current(r)).status,'waiting',type);
        if (c.approve) await wf.taskAction(system,(await row('SELECT id FROM owner_tasks WHERE idempotency_key=$1',[key])).id,'approve');
        await go(r,later(2*MIN));
      }
      assert.equal((await current(r)).status,'done',`${type}: ${(await current(r)).why}`);
      if (c.check) await c.check(r,key);
      if (!c.creatorOnly && !['end','if_else','goto'].includes(type)) assert.ok((await tags(r.contact_id)).includes('after'),type+' carries on');
      // 3. run history: the step's line has an outcome and a detail
      const log = (await wf.runDetail(system,r.id)).log.filter(l=>l.step==='s');
      assert.ok(log.length && log.every(l=>l.step_type===type && l.detail && !/undefined|null|NaN/.test(l.detail)),`${type} history ${JSON.stringify(log)}`);
      // 4. the Test tab names the step and says what it would do
      const sim = await wf.simulate(system,definition(steps,c.trigger || 'registered'),c.creatorOnly ? await contact() : r.contact_id);
      assert.equal(sim.trail[0].step,'s'); assert.ok(sim.trail[0].say && !/undefined|null|NaN|\[object/.test(sim.trail[0].say),`${type} test tab: ${sim.trail[0].say}`);
      // 5. retry: a crash after the action rolls it back and the retry acts once; a logic step taken by two runners at once acts once
      const r2 = await enter(wid,enterOpts), key2 = `wf:${r2.id}:s`;
      await c.setup?.(r2);
      if (c.logic) await Promise.all([wf.advance(system,r2.id,new Date(),fx),wf.advance(system2,r2.id,new Date(),fx)]);
      else {
        let crashed = false;
        await wf.advance(system,r2.id,new Date(),{...fx,afterAction:()=>{ if (!crashed) { crashed = true; throw new Error('process died'); } }});
        assert.equal((await current(r2)).status,'waiting',type+' backs off after the crash');
        await go(r2,later(10*MIN));
      }
      if (c.parks) {
        if (c.approve) await wf.taskAction(system,(await row('SELECT id FROM owner_tasks WHERE idempotency_key=$1',[key2])).id,'approve');
        await Promise.all([go(r2,later(20*MIN)),wf.advance(system2,r2.id,later(20*MIN),fx)]);
      }
      assert.equal((await current(r2)).status,'done',`${type} retry: ${(await current(r2)).why}`);
      if (c.check) await c.check(r2,key2);
      const outs = (await pool.query("SELECT outcome FROM workflow_log WHERE run_id=$1 AND step='s' AND outcome<>'retry' ORDER BY id",[r2.id])).rows.map(x=>x.outcome);
      assert.deepEqual(outs,c.parks ? ['waiting','woke'] : ['ok'],type+' acted once');
    }
  });

  await t.test('remove from workshop: not registered skips, other booking runs stop, sign up again works, Zoom is told once',async () => {
    const workshops = require('../backend/lib/workshops'), fx = require('../backend/lib/workflow-fx').defaultFx(system);
    const W = String((await row(`INSERT INTO workshops(title,zoom_kind,starts_at,timezone,duration_minutes,zoom_sends_emails,registration_open,status,zoom_id,capacity)
      VALUES('Leave test','meeting',$1,'Australia/Brisbane',60,false,true,'scheduled',$2,1) RETURNING id`,[new Date(Date.now()+7*DAY),String(Date.now()+1)])).id);
    const c = await contact(), prof = await platform.contacts.profile(system,c,{role:'owner'});
    await pool.query(`INSERT INTO workshop_registrants(workshop_id,contact_id,status,zoom_registrant_id,join_url_enc) VALUES($1,$2,'registered','zr-leave',$3)`,
      [W,c,p.encrypt('https://zoom.example.test/j/leave','workshop_registrants.join_url')]);
    assert.equal((await workshops.open(system)).some(w=>String(w.id)===W),false,'full before');
    // a reminder workflow started by this booking, and the workflow that removes the person
    const reminders = await workflow([step('w','wait',{kind:'duration',amount:1,unit:'days'})],{reenter:true});
    const reminder = await enter(reminders,{contactId:c,data:{workshop_id:Number(W)}});
    await pool.query("UPDATE events SET type='registration.created' WHERE id=$1",[reminder.event_id]);
    const leave = await workflow([step('s','remove_from_workshop',{workshop:W})],{reenter:true});
    const r = await enter(leave,{contactId:c,data:{workshop_id:Number(W)}});
    await wf.advance(system,r.id,new Date(),fx);
    assert.equal((await current(r)).status,'done');
    assert.equal((await workshops.get(system,W)).registered,0);
    assert.equal((await workshops.open(system)).some(w=>String(w.id)===W),true,'the seat is free again');
    const ev = await row("SELECT * FROM events WHERE type='registration.cancelled' AND contact_id=$1",[c]);
    assert.equal(ev.data.workshop_id,Number(W)); assert.equal(ev.data.run_id,Number(r.id)); assert.equal(ev.data.email,undefined);
    await wf.pass(system,{fx,now:new Date()});
    assert.equal((await current(reminder)).status,'stopped','the booking run stops');
    assert.equal((await current(r)).status,'done','the removing run is left alone');
    // a second removal finds nothing to cancel and says so
    const again = await enter(leave,{contactId:c,data:{workshop_id:Number(W)}});
    await wf.advance(system,again.id,new Date(),fx);
    assert.deepEqual((await wf.runDetail(system,again.id)).log.filter(l=>l.step==='s').map(l=>[l.outcome,l.detail]),[['skipped',`Not registered for workshop ${W}`]]);
    // the Zoom job cancels the registrant once and tolerates a registrant Zoom already dropped
    const calls = [];
    const zsys = { ...system, fetch: async (url,o) => { calls.push([String(url),o.method,o.body]); return String(url).includes('oauth') ? new Response(JSON.stringify({access_token:'t',expires_in:3600}),{status:200})
      : new Response(null,{status:204}); } };
    await platform.integrations.save(zsys,'zoom',{account_id:'acct',client_id:'client',client_secret:'secret',webhook_secret:'whsec',host_user:'host@example.test'});
    await platform.integrations.toggle(zsys,'zoom',true);
    const job = await row("SELECT * FROM jobs WHERE kind='zoom_cancel_registrant' AND key=$1",[`zc:wf:${r.id}:s`]);
    await workshops.jobHandlers.zoom_cancel_registrant(job,zsys);
    const put = calls.filter(x=>x[1]==='PUT');
    assert.equal(put.length,1); assert.match(put[0][0],/\/meetings\/\d+\/registrants\/status$/);
    assert.deepEqual(JSON.parse(put[0][2]),{action:'cancel',registrants:[{id:'zr-leave',email:prof.email}]});
    // signing up again through the public path brings the cancelled row back instead of a dead end
    const back = await workshops.register(zsys,{workshopId:Number(W),email:prof.email,first_name:'Ana',last_name:'Person',phone:prof.phone});
    assert.equal(back.status,'pending');
    assert.equal((await row('SELECT status FROM workshop_registrants WHERE workshop_id=$1 AND contact_id=$2',[W,c])).status,'pending');
    assert.equal((await workshops.get(system,W)).registered,1);
    await workshops.jobHandlers.zoom_cancel_registrant(job,zsys); // the person is back: Zoom is not told to cancel them
    assert.equal(calls.filter(x=>x[1]==='PUT').length,1);
    await platform.integrations.toggle(zsys,'zoom',false);
  });

  await t.test('owner 15 Dec: erasing a creator forgets and suppresses them as a contact, so a workflow cannot email them again',async () => {
    const who = {email:'erase-wf@example.test',first_name:'Ezra',last_name:'Gone',phone:'0400999888'};
    const made = (await store.approve((await store.apply(cleanApplication({...who,consent:true,platforms:[{name:'Instagram',link:'https://instagram.com/ezra',audience:'1k to 10k'}]}),'ip')).id)).creator;
    const k = await transaction(pool,db => platform.contacts.upsert(db,system,{...who,consent:true,sms_consent:true}));
    const wid = await workflow([step('s','send_email',{subject:'Hi',body:'Hi {{first_name}}',class:'transactional'})]);
    const sends = async () => { const r = await enter(wid,{contactId:k.id}); await wf.advance(system,r.id,new Date()); return Number((await row('SELECT count(*) AS n FROM messages WHERE idempotency_key LIKE $1',[`wf:${r.id}:%`])).n); };
    assert.equal(await sends(),1,'before erasure the workflow emails them');
    await pool.query('INSERT INTO deletion_requests(creator_id) VALUES($1)',[made.id]);
    await store.erase(made.id);
    const gone = await row('SELECT profile_enc,forgotten_at,email_hmac,phone_hmac FROM contacts WHERE id=$1',[k.id]);
    assert.ok(gone.forgotten_at); assert.equal(gone.phone_hmac,null); assert.deepEqual(JSON.parse(p.decrypt(gone.profile_enc,'contacts.profile_enc')),{},'name, email and phone gone');
    assert.equal(gone.email_hmac,p.email(who.email),'only the keyed hash stays');
    assert.equal(await platform.outbox.suppressionOf(pool,'email',gone.email_hmac),'owner');
    assert.equal(await platform.outbox.suppressionOf(pool,'sms',platform.phoneHmac(env,who.phone)),'owner','the phone is on the SMS suppression list');
    assert.equal(await sends(),0,'a workflow cannot email the forgotten contact');
    // They sign up for a workshop again with consent: the contact comes back, the suppression holds.
    await transaction(pool,db => platform.contacts.upsert(db,system,{...who,consent:true}));
    assert.equal(await sends(),0,'still never emailed');
  });

  await t.test('review 3 item 11: erasing a creator who was never a workshop contact still suppresses their application phone for SMS',async () => {
    const who = {email:'erase-noc@example.test',first_name:'Nora',last_name:'Nocontact',phone:'0400777666'};
    const made = (await store.approve((await store.apply(cleanApplication({...who,consent:true,platforms:[{name:'Instagram',link:'https://instagram.com/nora',audience:'1k to 10k'}]}),'ip')).id)).creator;
    assert.equal(await row('SELECT id FROM contacts WHERE email_hmac=$1',[p.email(who.email)]),undefined,'no contact row');
    await pool.query('INSERT INTO deletion_requests(creator_id) VALUES($1)',[made.id]);
    await store.erase(made.id);
    assert.equal(await platform.outbox.suppressionOf(pool,'sms',platform.phoneHmac(env,who.phone)),'owner');
  });
  await t.test('review 4 item 1: a creator whose application phone has no digits can still be erased',async () => {
    const who = {email:'erase-nophone@example.test',first_name:'Nia',last_name:'Nodigits',phone:'n/a'};
    const made = (await store.approve((await store.apply(cleanApplication({...who,consent:true,platforms:[{name:'Instagram',link:'https://instagram.com/nia',audience:'1k to 10k'}]}),'ip')).id)).creator;
    await pool.query('INSERT INTO deletion_requests(creator_id) VALUES($1)',[made.id]);
    await store.erase(made.id);
    assert.equal((await row('SELECT status FROM creators WHERE id=$1',[made.id])).status,'inactive');
  });
});
