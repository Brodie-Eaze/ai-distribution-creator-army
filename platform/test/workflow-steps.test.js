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
const builder = require('../backend/lib/workflow-builder'), routes = require('../backend/lib/engine-routes');
const admin = require('../backend/lib/admin-views');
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
  assert.equal(wf.STEPS.remove_from_workshop,undefined,'no incomplete workshop cancellation in the picker');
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
    const html = admin.attention.run({count:countNow},()=>admin.shell('Tasks','', 'tasks','test-csrf'));
    assert.match(html,new RegExp('bellbtn[^]*?<span class="count">'+countNow+'</span>'));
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
      const get = await fetch(base+'/admin/tasks',{headers:{cookie}}); assert.equal(get.status,200); assert.match(await get.text(),/Call Ana/);
      const done = await fetch(base+`/admin/tasks/${task.id}/done`,{method:'POST',redirect:'manual',headers:{cookie,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({csrf:p.csrf(session)})});
      assert.equal(done.status,303); assert.equal(done.headers.get('location'),'/admin/tasks');
      const home = await fetch(base+'/admin',{headers:{cookie}}); assert.equal(home.status,200); assert.match(await home.text(),/Hello Ana/);
    } finally { await new Promise(resolve=>server.close(resolve)); }
    await platform.contacts.forget(system,r.contact_id);
    assert.equal(Number((await row('SELECT count(*) AS n FROM contact_notes WHERE contact_id=$1',[r.contact_id])).n),0);
    assert.equal(Number((await row('SELECT count(*) AS n FROM owner_tasks WHERE contact_id=$1',[r.contact_id])).n),0);
    assert.equal(Number((await row('SELECT count(*) AS n FROM owner_alerts WHERE contact_id=$1',[r.contact_id])).n),0);
  });
});
