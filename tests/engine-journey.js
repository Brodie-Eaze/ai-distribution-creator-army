const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID,generateKeyPairSync,sign } = require('node:crypto');
const { sections } = require('../apps/admin-portal/backend/engine-views');
const cv = require('../backend/lib/custom-values');
const creatorSession = require('./creator-session');

module.exports = async function engineJourney(t, { server,pool,request,base,cookies,adminCookie,adminCsrf,adminPost,env,registrant,logs }) {
  const owner = { Cookie:adminCookie };
  const row = async (sql,args) => (await pool.query(sql,args)).rows[0];
  const expect = async (res,status,where) => {
    const text = await res.text();
    assert.equal(res.status,status,where+' '+text.replace(/<[^>]*>/g,' ').slice(-500)+' '+logs.at(-1));
    return text;
  };
  const page = async p => expect(await request('/admin/'+p+(p.includes('?')?'&':'?')+'view=classic',undefined,owner),200,p);
  const post = async (p,b) => {
    const res = await adminPost('/admin/'+p,b);
    await expect(res,303,p);
    return res.headers.get('location');
  };
  // Sample: an active creator with two live posts. Skip fixtures whose payout reference reads "net", which the privacy scan would flag.
  const sample = await row(`SELECT s.creator_id,s.id post,s.campaign_id campaign FROM content_submissions s JOIN creators c ON c.id=s.creator_id WHERE c.status='active' AND s.status='approved' AND s.flagged_at IS NULL AND (SELECT count(*) FROM content_submissions x WHERE x.creator_id=s.creator_id)>=2 AND NOT EXISTS(SELECT 1 FROM payout_requests p WHERE p.creator_id=s.creator_id AND p.reference ILIKE '%net%') ORDER BY s.id LIMIT 1`);
  const {creator:c,data,dashboard} = await server.system.store.reissue(sample.creator_id,{signOut:true});
  const creatorCookie = await creatorSession(pool,env,dashboard);
  await t.test('engine console pages require owner authentication and CSRF',async () => {
    for (const key of Object.keys(sections)) {
      assert.equal((await request('/admin/'+key)).status,302,key);
      assert.equal((await request('/admin/'+key+'/save',{},owner)).status,403,key);
      assert.match(await page(key),new RegExp(sections[key]));
    }
    assert.equal((await request('/hub/workshops')).status,302);
  });
  await t.test('owner edits a shared value, template, workshop and sees attributed registration',async () => {
    await post('workshops/type',{name:'Engine series',slug:'engine-series'});
    const type = await row("SELECT id FROM workshop_types WHERE slug='engine-series'");
    const session = {title:'Engine session',workshop_type_id:type.id,date:'2030-03-12',time:'11:30',timezone:'Australia/Brisbane',zoom_kind:'meeting'};
    await post('workshops/session',session);
    const w = await row("SELECT id FROM workshops WHERE title='Engine session'");
    await post('workshops/'+w.id+'/save',{...session,time:'15:45'});
    assert.match(await page('workshops?session='+w.id),/Registrants and attendance/);
    assert.doesNotMatch(await page('workshops'),/Zoom off/); // no red bar: Zoom is connected from Settings, Apps
    await post('custom-values/field',{name:'Preferred city',model:'registration',data_type:'TEXT',query_key:'city',capture:'on'});
    await post('custom-values/save',{name:'Engine city',value:'Brisbane'});
    await post('link-templates/save',{name:'City workshop',slug:'city-workshop',workshop_type_id:type.id,destination:'url',destination_url:'https://example.test/register',params:JSON.stringify([{key:'city',value:'{{custom_values.engine_city}}'}])});
    let visitor = 0; // a second click from the same device inside the repeat window is not a new visit
    const journey = () => request('/w/city-workshop/'+c.code,undefined,{'x-real-ip':'192.0.2.'+(100+visitor++),'user-agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15'});
    const first = await journey(), to = first.headers.get('location');
    // Say what came back: this has failed now and then on CI only, as a bare "Invalid URL".
    if (!/^https:/.test(to || '')) assert.fail('template link went to '+to+' with status '+first.status+' '+JSON.stringify(await row('SELECT c.id,c.code,c.status,c.paused_at,(SELECT filter_reason FROM clicks k WHERE k.creator_id=c.id ORDER BY k.id DESC LIMIT 1) AS last_filter FROM creators c WHERE c.id=$1',[c.id]))+' '+logs.slice(-3).join(' | '));
    assert.equal(new URL(to).searchParams.get('city'),'Brisbane');
    const value = await row('SELECT id,'+cv.REV+" FROM custom_values WHERE key='engine_city'");
    await post('custom-values/save',{...value,name:'Engine city',value:'Sydney'});
    const click = await journey();
    assert.equal(new URL(click.headers.get('location')).searchParams.get('city'),'Sydney');
    // A template link runs the same click filters as /c/: a paused creator's click credits no one and sets no cookie.
    await pool.query('UPDATE creators SET paused_at=now() WHERE id=$1',[c.id]);
    const pausedClick = await journey();
    assert.equal(pausedClick.headers.get('location'),'/w'); assert.equal(pausedClick.headers.getSetCookie().length,0);
    assert.equal((await row('SELECT filter_reason FROM clicks WHERE creator_id=$1 ORDER BY id DESC',[c.id])).filter_reason,'creator_paused');
    await pool.query('UPDATE creators SET paused_at=NULL WHERE id=$1',[c.id]);
    await expect(await request('/api/register',{...registrant,email:'engine-reg@example.test',creator_code:c.code},{Cookie:cookies(click),'x-real-ip':'192.0.2.191'}),200,'registration');
    const reg = await row('SELECT id FROM registrations WHERE email_hmac=$1 ORDER BY id DESC',[server.system.privacy.email('engine-reg@example.test')]);
    assert.equal((await cv.fields.read(pool,server.system.privacy,'registration',reg.id)).preferred_city,'Sydney');
    assert.match(await page('attribution?email=engine-reg%40example.test'),/First touch/);
    assert.match(await page('custom-values?preview='+value.id),/Before you delete/);
    const template = await row('SELECT id,'+cv.REV+" FROM link_templates WHERE slug='city-workshop'");
    await post('link-templates/'+template.id+'/reassign',{...template,workshop_type_id:type.id,session_id:w.id});
    assert.match(await page('link-templates?override='+template.id+'&creator_id='+c.id),/Save partner fields/);
    await post('link-templates/'+template.id+'/override',{creator_id:c.id,params:JSON.stringify([{key:'when',value:'{{custom_values.next_session_time}}'}])});
    assert.match(new URL((await journey()).headers.get('location')).searchParams.get('when'),/15:45|3:45/);
    assert.match(await page('link-templates?preview='+template.id),/Before you remove it/);
    await post('workshops/'+w.id+'/cancel',{confirm:'on'});
  });
  await t.test('owner publishes block and uploaded pages, changes workflow status, creates integration and credits sale',async () => {
    const id = p => new URL(p,base).searchParams.get('id');
    const f = id(await post('funnels/create',{name:'Engine landing',slug:'engine-landing'}));
    await post('funnels/'+f+'/step',{kind:'page',slug:'start'});
    const variant = await row('SELECT v.id FROM funnel_variants v JOIN funnel_steps s ON s.id=v.step_id WHERE s.funnel_id=$1',[f]);
    await post('funnels/'+f+'/content',{variant:variant.id,content:JSON.stringify({seo:{title:'A live funnel'},blocks:[{id:'f',type:'form',button_label:'Register',success:'next_step',show_sessions:false}]})});
    await post('funnels/'+f+'/publish',{});
    assert.match(await expect(await request('/f/engine-landing'),200,'public funnel'),/A live funnel/);
    assert.match(await page('funnels?id='+f),/Split results/);
    await post('html-pages/limits',{pages_html_max_bytes:'100000'});
    const h = id(await post('html-pages/create',{name:'Engine HTML',slug:'engine-html'}));
    await post('html-pages/'+h+'/settings',{form_mode:'off'});
    const v = await row('SELECT id FROM funnel_variants WHERE step_id=$1',[h]);
    const form = new FormData();
    form.set('csrf',adminCsrf); form.set('variant_id',v.id); form.set('file',new Blob(['<!doctype html><html><head><style>h1{color:black}</style></head><body><h1>{{custom_values.engine_city}}</h1></body></html>'],{type:'text/html'}),'page.html');
    await expect(await fetch(base+'/admin/html-pages/'+h+'/file',{method:'POST',body:form,headers:owner,redirect:'manual'}),303,'HTML upload');
    const version = await row('SELECT html_version_id FROM funnel_variants WHERE id=$1',[v.id]);
    await post('html-pages/'+h+'/publish',{variant:v.id,version:version.html_version_id});
    const landing = await request('/p/engine-html');
    const nonce = /script-src 'nonce-([^']+)'/.exec(landing.headers.get('content-security-policy'))[1];
    const html = await expect(landing,200,'public HTML');
    assert.ok(html.includes('<style nonce="'+nonce+'">') && html.includes('<script nonce="'+nonce+'">'));
    assert.match(html,/<h1>Sydney<\/h1>/);
    await post('html-pages/'+h+'/variant',{name:'Alternate'});
    assert.match(await page('html-pages?id='+h),/Alternate/);
    await post('html-pages/'+h+'/pause',{variant:v.id});
    assert.equal((await request('/p/engine-html')).status,404);
    const w = id(await post('workflows/create',{name:'Engine notification'}));
    await post('workflows/'+w+'/append',{trigger:'creator_approved',step_type:'notify_creator',topic:'welcome',reenter:'no'});
    await post('workflows/'+w+'/publish',{confirm:'on'});
    await require('../backend/lib/platform').events.emit(pool,{type:'creator.approved',dedupeKey:'engine-workflow-test',creatorId:c.id});
    const worker = require('../backend/lib/workflows');
    while ((await worker.pass(server.system)).enrolled?.events === worker.ENROL_BATCH) {}
    const run = await row('SELECT id FROM workflow_runs WHERE workflow_id=$1 AND creator_id=$2',[w,c.id]);
    assert.ok(run);
    const wfApi = async (p,b) => { const res = await (b === undefined ? request('/admin/workflows/api'+p,undefined,owner) : adminPost('/admin/workflows/api'+p,b)); return {status:res.status,body:await res.json()}; };
    assert.match(await page('workflows/'+w),/id="wf-root"[^>]*data-id="\d+"/);
    const detail = (await wfApi('/'+w)).body;
    assert.equal(detail.workflow.status,'published'); assert.equal(detail.changed,false);
    assert.ok(detail.runs.some(r => r.id === String(run.id)));
    assert.equal(Object.values(detail.counts).reduce((n,c) => n + (c.passed || 0),0) >= 1,true);
    assert.ok((await wfApi('/runs/'+run.id)).body.log.length);
    assert.ok(await row("SELECT id FROM mobile_notifications WHERE creator_id=$1 AND key='welcome'",[c.id]));
    await post('workflows/'+w+'/pause',{});
    await post('connectors/integrations/app',{name:'Engine partner'});
    assert.match(await page('connectors/integrations'),/Engine partner/);
    const app = await row("SELECT id FROM partner_apps WHERE name='Engine partner'");
    const keyPage = await expect(await adminPost('/admin/connectors/integrations/'+app.id+'/key',{scope:'creators:read'}),200,'issue partner key');
    const partner = {Authorization:'Bearer '+keyPage.match(/cak_partner_[\w-]{43}/)[0]};
    const partnerCreators = async () => JSON.parse(await expect(await request('/api/v1/creators',undefined,partner),200,'approved creators'));
    assert.deepEqual(await partnerCreators(),[]);
    await expect(await request('/api/v1/creators/link-requests',{code:c.code},partner),202,'partner access request');
    const hubCookie = {Cookie:creatorCookie}, csrf = (await (await request('/hub/workshops',undefined,hubCookie)).text()).match(/name="csrf" value="([^"]+)"/)[1];
    await expect(await request('/hub/apps/'+app.id+'/approve',{csrf},hubCookie),303,'creator approval');
    assert.equal((await partnerCreators())[0].code,await require('../backend/lib/links').publicSlug(pool,c),'partners get the link name the creator sees');
    await expect(await request('/hub/apps/'+app.id+'/revoke',{csrf},hubCookie),303,'creator revocation');
    assert.deepEqual(await partnerCreators(),[]);
    await post('unattributed/record',{sold_on:'2026-01-03',gross_cents:'10000',fee_cents:'300',note:'Engine transfer'});
    const sale = await row("SELECT id FROM payments WHERE manual ORDER BY id DESC LIMIT 1");
    assert.match(await page('unattributed'),/Engine transfer/);
    await post('unattributed/'+sale.id+'/credit',{creator_id:c.id,touched_on:'2026-01-03',reason:'Verified transfer',seen:(await page('unattributed')).match(new RegExp(`unattributed/${sale.id}/credit[\\s\\S]*?name="seen" value="([^"]+)"`))[1]});
    assert.equal(Number((await row('SELECT amount FROM commissions WHERE payment_id=$1',[sale.id])).amount),485);
  });
  await t.test('workflow builder: page, JSON API, saving through validate, publishing and owner-only access',async () => {
    const wfApi = async (p,b,headers = owner) => { const res = await (b === undefined ? request('/admin/workflows/api'+p,undefined,headers) : request('/admin/workflows/api'+p,b,headers)); return {status:res.status,body:await res.json().catch(() => null)}; };
    const post = (p,b) => wfApi(p,{csrf:adminCsrf,...b});
    // Owner only, and every write needs the CSRF token.
    assert.equal((await request('/admin/workflows/api')).status,302);
    assert.equal((await request('/admin/workflows/api',{csrf:adminCsrf,name:'x'})).status,401);
    assert.equal((await wfApi('',{name:'No token'})).status,403);
    // The list page mounts the bundle; its assets are served and cache-busted.
    const html = await page('workflows');
    const js = /src="(\/workflows\/builder\.js\?v=[0-9a-f]{12})"/.exec(html)?.[1], css = /href="(\/workflows\/builder\.css\?v=[0-9a-f]{12})"/.exec(html)?.[1];
    assert.ok(js && css,'builder assets linked');
    for (const a of [js,css]) assert.equal((await request(a)).status,200,a);
    const list = await wfApi('');
    assert.equal(list.status,200);
    assert.ok(list.body.workflows.some(w => w.sys === 'workshop_reminders'));
    assert.equal(list.body.catalog.triggers.registered.label,'Registered for a workshop');
    assert.ok(list.body.catalog.steps.if_else && list.body.catalog.events.some(([k]) => k === 'sale.created'));
    // Create, save a branching definition, read it back with errors per step.
    const {body:{id}} = await post('',{name:'Builder journey',folder:'Tests'});
    assert.match(id,/^\d+$/);
    const st = (sid,type,config,extra = {}) => ({id:sid,type,config,...extra});
    const def = {trigger:{type:'registered',filters:{workshop:''}},settings:{reenter:false},start:'a',steps:{
      a:st('a','if_else',{},{branches:[{id:'b1',label:'Bought',when:{match:'all',rules:[{field:'contact.bought',op:'is',value:'true'}]},next:'t'}],elseNext:'w'}),
      t:st('t','add_tag',{tag:'buyer'}), w:st('w','wait',{kind:'duration',amount:0,unit:'days'},{next:'e'}), e:st('e','end',{})}};
    const saved = await post('/'+id,{action:'save',def,name:'Builder journey renamed'});
    assert.equal(saved.status,200);
    assert.deepEqual(saved.body.errors.map(x => x.step),['w']);
    const got = (await wfApi('/'+id)).body;
    assert.equal(got.workflow.name,'Builder journey renamed');
    assert.deepEqual(Object.keys(got.workflow.def.steps).sort(),['a','e','t','w']);
    assert.equal(got.workflow.def.steps.a.branches[0].next,'t');
    assert.equal(got.changed,true);
    // Publishing refuses until every error is fixed, then pins version 1.
    assert.equal((await post('/'+id,{action:'publish',confirm:true})).body.errors.length,1);
    def.steps.w.config.amount = 1;
    assert.deepEqual((await post('/'+id,{action:'save',def})).body.errors,[]);
    assert.equal((await post('/'+id,{action:'publish',confirm:true})).body.version,1);
    assert.equal((await wfApi('/'+id)).body.changed,false);
    // Plain messages for bad input; unreadable definitions are refused, not stored.
    const bad = await post('/'+id,{action:'save',def:{steps:[]}});
    assert.equal(bad.status,400); assert.match(bad.body.error,/could not be read/);
    assert.equal((await post('/'+id,{action:'nope'})).status,400);
    assert.equal((await wfApi('/99999999')).status,404);
    // Folder, pause, copy, archive.
    await post('/'+id,{action:'folder',folder:'Moved'});
    await post('/'+id,{action:'pause'});
    const after = (await wfApi('')).body.workflows.find(w => w.id === id);
    assert.equal(after.folder,'Moved'); assert.equal(after.status,'paused');
    const copy = (await post('',{name:'Builder copy',from:id})).body.id;
    assert.equal((await wfApi('/'+copy)).body.workflow.def.steps.a.type,'if_else');
    await post('/'+copy,{action:'archive'});
    assert.equal((await wfApi('')).body.workflows.find(w => w.id === copy).status,'archived');
    assert.match(await page('workflows/'+id),/<title>Builder journey renamed/);
  });
  await t.test('real mobile sign-in, scoped reads, idempotency, and creator-visible financial privacy',async t => {
    let mail;
    const receiver = http.createServer(async (req,res) => {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      mail = JSON.parse(Buffer.concat(chunks)); res.end();
    });
    await new Promise(resolve => receiver.listen(0,'127.0.0.1',resolve));
    env.MOBILE_AUTH_EMAIL_HOOK = 'http://127.0.0.1:'+receiver.address().port;
    t.after(async () => { delete env.MOBILE_AUTH_EMAIL_HOOK; await new Promise(resolve => receiver.close(resolve)); });
    const api = (p,b,headers) => request('/api/m/v1'+p,b,{'x-real-ip':'192.0.2.193',...headers});
    await expect(await api('/me'),401,'private mobile route');
    assert.deepEqual(Object.keys(JSON.parse(await expect(await api('/auth/agreement'),200,'public agreement'))),['text_markdown']);
    const {publicKey,privateKey} = generateKeyPairSync('rsa',{modulusLength:2048});
    const jwk = {...publicKey.export({format:'jwk'}),kid:'test-signing-key'};
    const realFetch = global.fetch;
    t.mock.method(global,'fetch',(url,...args) => ['https://appleid.apple.com/auth/keys','https://www.googleapis.com/oauth2/v3/certs'].includes(String(url)) ? Promise.resolve(Response.json({keys:[jwk]})) : realFetch(url,...args));
    env.APPLE_CLIENT_ID = env.GOOGLE_CLIENT_ID = 'test-client';
    t.after(() => { delete env.APPLE_CLIENT_ID; delete env.GOOGLE_CLIENT_ID; });
    const encoded = v => Buffer.from(JSON.stringify(v)).toString('base64url');
    for (const [provider,field,issuer] of [['apple','identity_token','https://appleid.apple.com'],['google','id_token','https://accounts.google.com']]) {
      const claims = {iss:issuer,aud:'test-client',exp:Date.now()/1000+300,sub:'test-user',email:data.email,email_verified:true,hd:'example.test'};
      const signIn = async changes => {
        const raw = encoded({kid:jwk.kid,alg:'RS256'})+'.'+encoded({...claims,...changes});
        return api('/auth/'+provider,{[field]:raw+'.'+sign('RSA-SHA256',Buffer.from(raw),privateKey).toString('base64url')},{'x-real-ip':'192.0.2.'+(provider==='apple' ? '171' : '172')});
      };
      assert.equal(JSON.parse(await expect(await signIn({}),200,provider)).creator.id,c.id);
      assert.equal(JSON.parse(await expect(await signIn({email:undefined}),200,'returning subject')).creator.id,c.id);
      await expect(await signIn({aud:'another-client'}),400,'wrong audience');
      await expect(await signIn({exp:0}),400,'expired identity');
      assert.equal(JSON.parse(await expect(await signIn({sub:'unknown',email:'nobody@example.test'}),404,'unmatched identity')).error.code,'not_a_creator');
    }
    // The first sign-in is the creator's own and gets no notice; every later device does.
    const {rows:[seen]} = await pool.query("SELECT (SELECT count(*) FROM mobile_notifications WHERE creator_id=$1 AND key='new_device')::int AS notes,(SELECT count(*) FROM mobile_sessions WHERE creator_id=$1)::int AS sessions",[c.id]);
    assert.equal(seen.notes,seen.sessions-1);
    // With no way to email, the app is told so instead of "a link is on its way".
    const hook = env.MOBILE_AUTH_EMAIL_HOOK; delete env.MOBILE_AUTH_EMAIL_HOOK;
    await expect(await api('/auth/magic-link',{email:'nobody@invalid.test'},{'x-real-ip':'192.0.2.173'}),503,'email not set up');
    env.MOBILE_AUTH_EMAIL_HOOK = hook;
    const anon = await expect(await api('/auth/magic-link',{email:'nobody@invalid.test'}),202,'unknown email');
    assert.equal(await expect(await api('/auth/magic-link',{email:data.email}),202,'known email'),anon);
    assert.ok(mail?.link);
    const cred = {token:new URL(mail.link).searchParams.get('t')};
    const login = JSON.parse(await expect(await api('/auth/exchange',cred),200,'exchange'));
    assert.match(login.session_token,/^[\w-]{43}$/);
    await expect(await api('/auth/exchange',cred),400,'single use');
    const headers = {Authorization:'Bearer '+login.session_token};
    await expect(await api('/me',undefined,{...headers,Origin:'https://other.test'}),403,'origin');
    const { QUIZ } = require('../backend/lib/hub');
    await expect(await api('/onboarding/rules',{answers:Object.fromEntries(QUIZ.map((q,i) => ['q'+i,q[1] ? 'yes' : 'no']))},headers),200,'rules');
    const payout = await row("INSERT INTO payout_requests(creator_id,amount_cents,status,paid_at,reference,paid_by) VALUES($1,485,'paid',now(),'WIRE','owner') RETURNING id",[c.id]);
    const piece = await row("INSERT INTO plan_items(creator_id,title,brief,platform,sent_at) VALUES($1,'First reel','Say hello to camera.','tiktok',now()) RETURNING id",[c.id]);
    // A paid payout always has the lines it paid: every real path links them in the same transaction.
    await pool.query("INSERT INTO content_earnings(creator_id,submission_id,campaign_id,amount,status,paid_at,payout_request_id) VALUES($1,$2,$3,485,'paid',now(),$4)",[c.id,sample.post,sample.campaign,payout.id]);
    const reviewed = await row("INSERT INTO submissions(creator_id,url,platform) VALUES($1,'https://www.tiktok.com/@x/video/9','tiktok') RETURNING id",[c.id]);
    const dynamic = {'/posts/review/{id}':reviewed.id,'/posts/campaign/{id}':sample.post,'/campaigns/{id}':sample.campaign,'/payouts/{id}':payout.id,'/plan/{id}':piece.id};
    const doc = fs.readFileSync(path.join(__dirname,'../apps/mobile/API.md'),'utf8');
    const privateMoney = /%|\b(?:percent(?:age)?|gross|net of|fees?|rates?|net|commission rate|rate of commission)\b/i;
    for (const match of doc.matchAll(/^### GET ([^\s?]+)/gm)) {
      const p = match[1].replace('{id}',dynamic[match[1]]);
      // A private file, not text: a name this creator does not hold is refused here. Reading one's own is tested in creator-plans and big-uploads.
      if (p === '/drafts/{name}') { await expect(await api('/drafts/'+'0'.repeat(40)+'.mp4',undefined,headers),404,p); continue; }
      const body = await expect(await api(p,undefined,headers),200,p);
      // The agreement is the one creator-facing text that states the commission terms, because the creator is agreeing to them.
      if (p !== '/onboarding/agreement') assert.doesNotMatch(body,privateMoney,p);
      assert.doesNotMatch(body,/"(?:gross(?:_cents)?|net(?:_cents)?|fee(?:_pending|_cents)?|(?:commission_)?rate_bp|commission_percentage)"\s*:/i,p);
      if (p === '/me') assert.equal(JSON.parse(body).id,c.id);
      if (p === '/home') assert.equal(JSON.parse(body).earnings.available.currency,'aud');
      if (p === '/links') { const l = JSON.parse(body); assert.match(l.main.url, /\/c\/[a-z0-9-]+$/); assert.ok(l.main.qr_url.endsWith('/qr.svg')); assert.ok(l.slug && l.limit === 20); }
      if (p === '/notifications') assert.ok(JSON.parse(body).items.some(n => n.key === 'new_device'));
    }
    // A reminder makes a new invite link but keeps the creator signed in to the hub and the app.
    await post('creators/bulk',{one:'remind:'+c.id});
    await expect(await request('/hub',undefined,{Cookie:creatorCookie}),200,'hub after reminder');
    await expect(await api('/me',undefined,headers),200,'app after reminder');
    for (const p of ['','/workshops','/settings','/rules','/links','/results','/payouts','/leaderboard','/training','/content','/drop','/hooks','/offer','/campaigns','/accounts','/campaign-posts','/search.json','/campaigns/'+sample.campaign,'/campaign-posts/'+sample.post]) {
      const res = await request('/hub'+p,undefined,{Cookie:creatorCookie});
      const html = await expect(res,200,'/hub'+p);
      if (!p) {
        assert.doesNotMatch(html,/class="hero-icons"/);
      }
      const visible = html.replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<[^>]*>/g,' ');
      const labels = [...html.matchAll(/(?:aria-label|alt|title|placeholder|data-tip)="([^"]*)"/gi)].map(m=>m[1]);
      // The one sentence the owner approved for Earnings: the rate wording appears nowhere else.
      const shown = [visible,...labels].join(' ').replace(p === '/payouts' ? /\d+(?:\.\d+)?% of the cash collected, net of fees/g : /^$/,'');
      assert.doesNotMatch(shown,privateMoney,'/hub'+p);
    }
    await expect(await api('/links',{label:'Mobile campaign',source:'instagram'},headers),404,'creators cannot make links');
    const link = await require('../backend/lib/links').createLink(pool,c.id,{label:'Mobile campaign',source:'instagram'});
    assert.equal(JSON.parse(await expect(await api('/links/'+link.id+'/archive',{},headers),200,'archive link')).id,link.id);
    await expect(await api('/links/'+link.id+'/restore',{},headers),200,'restore link');
    const other = await row('SELECT id FROM payout_requests WHERE creator_id<>$1 LIMIT 1',[c.id]);
    await expect(await api('/payouts/'+other.id,undefined,headers),404,'payout isolation');
    // A first-three review post opens in the app.
    const sub = await row("INSERT INTO submissions(creator_id,url,platform) VALUES($1,'https://www.tiktok.com/@x/video/1','tiktok') RETURNING id",[c.id]);
    assert.equal(JSON.parse(await expect(await api('/posts/review/'+sub.id,undefined,headers),200,'review post')).kind,'review');
    const otherSub = await row("INSERT INTO submissions(creator_id,url,platform) VALUES($1,'https://www.tiktok.com/@y/video/2','tiktok') RETURNING id",[other.creator_id || (await row('SELECT id FROM creators WHERE id<>$1 LIMIT 1',[c.id])).id]);
    await expect(await api('/posts/review/'+otherSub.id,undefined,headers),404,'review post isolation');
    const page1 = JSON.parse(await expect(await api('/posts?limit=1',undefined,headers),200,'first posts page'));
    assert.ok(page1.next_cursor);
    const page2 = JSON.parse(await expect(await api('/posts?limit=1&cursor='+page1.next_cursor,undefined,headers),200,'next posts page'));
    assert.notDeepEqual(page1.items,page2.items);
    await expect(await api('/notifications/read',{all:true},headers),200,'read inbox');
    await expect(await api('/auth/step-up',{purpose:'payout_details'},headers),202,'step up');
    const changed = await fetch(base+'/api/m/v1/payout-details',{method:'PUT',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({step_up_code:mail.code,other:'Test transfer'})});
    await expect(changed,200,'change payout details');
    const key = {...headers,'Idempotency-Key':randomUUID()};
    await pool.query("INSERT INTO platform_settings(key,value) VALUES('owner_notify_email','owner@example.test'),('notify_payouts','on') ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value");
    await pool.query("DELETE FROM messages WHERE idempotency_key LIKE 'notify:payouts:%'");
    const alerts = async () => (await row("SELECT count(*)::int n FROM messages WHERE idempotency_key LIKE 'notify:payouts:%'")).n, before = await alerts();
    const payoutRequest = await expect(await api('/payouts/request',{},key),201,'request payout');
    // An app payout request emails the owner like the web hub does.
    for (let i = 0; i < 20 && await alerts() === before; i++) await new Promise(r => setTimeout(r,25));
    assert.equal(await alerts(),before + 1,'the owner payouts alert is queued');
    await pool.query("DELETE FROM platform_settings WHERE key='owner_notify_email'");
    assert.equal(await expect(await api('/payouts/request',{},key),201,'retry payout').then(JSON.parse).then(v=>v.id),JSON.parse(payoutRequest).id);
    await expect(await api('/auth/sign-out',{},headers),204,'sign out');
    await expect(await api('/me',undefined,headers),401,'revoked');
    await expect(await api('/auth/magic-link',{email:data.email}),202,'sign back in');
    const login2 = JSON.parse(await expect(await api('/auth/exchange',{email:data.email,code:mail.code}),200,'exchange email code'));
    const session2 = {Authorization:'Bearer '+login2.session_token,'Idempotency-Key':randomUUID()};
    await expect(await api('/auth/step-up',{purpose:'delete_account'},session2),202,'confirm deletion');
    await expect(await api('/account/delete',{confirm:'DELETE',step_up_code:mail.code},session2),409,'open payout protects deletion');
    await pool.query("UPDATE payout_requests SET status='cancelled' WHERE id=$1",[JSON.parse(payoutRequest).id]);
    await expect(await api('/auth/step-up',{purpose:'delete_account'},session2),202,'new deletion code');
    await expect(await api('/account/delete',{confirm:'DELETE',step_up_code:mail.code},session2),202,'queue account deletion');
    await expect(await api('/me',undefined,session2),401,'deleted account session');
    assert.ok(await row('SELECT 1 FROM deletion_requests WHERE creator_id=$1',[c.id]));
    assert.match(await page('creators'),/Account deletion requests/);
    // The request shows on the console Creators page and profile, Resume is refused, and Erase closes it.
    const consolePage = async p => (await request('/admin/'+p,undefined,owner)).text();
    assert.match(await consolePage('creators'),/Asked to delete/);
    assert.equal((await adminPost('/admin/creators/'+c.id+'/reactivate',{})).status,409);
    assert.match(await consolePage('creators/'+c.id),/Erase their data/);
    assert.equal((await adminPost('/admin/creators/'+c.id+'/erase',{})).status,400,'needs the confirm tick');
    // Review 14 Dec, finding 8: money still owed blocks erasure, since an erased creator can never add payout details.
    assert.ok(await row("SELECT 1 FROM commissions WHERE creator_id=$1 AND status='pending'",[c.id]),'the creator is still owed commission');
    assert.equal((await adminPost('/admin/creators/'+c.id+'/erase',{confirm:'on'})).status,409,'owed money is settled first');
    assert.equal((await row('SELECT completed_at FROM deletion_requests WHERE creator_id=$1',[c.id])).completed_at,null);
    await pool.query("UPDATE commissions SET status='paid',paid_at=now() WHERE creator_id=$1 AND status='pending'",[c.id]);
    await pool.query("UPDATE content_earnings SET status='paid' WHERE creator_id=$1 AND status='pending'",[c.id]);
    // Finding 4: every identifying field tied to the creator id. Seed the ones this journey has not made yet.
    const pre = await row('SELECT code FROM creators WHERE id=$1',[c.id]);
    const slug = (await row('SELECT slug FROM creator_slugs WHERE creator_id=$1 AND retired_at IS NULL',[c.id]))?.slug
      || (await row("INSERT INTO creator_slugs(slug,creator_id,source) VALUES('erase-me-now',$1,'creator') RETURNING slug",[c.id])).slug;
    const handleKey = 'erase-hmac-'+c.id;
    const acct = await row("INSERT INTO content_accounts(creator_id,platform,handle_enc,handle_hmac) VALUES($1,'instagram','v2:handle',$2) RETURNING id",[c.id,handleKey]);
    await pool.query("INSERT INTO social_links(account_id,provider,external_user_id,token_enc) VALUES($1,'instagram','ig-user-42','v2:token')",[acct.id]);
    if (!await row('SELECT 1 FROM creator_pages WHERE creator_id=$1',[c.id])) {
      const ty = await row("INSERT INTO workshop_types(slug,name) VALUES('erase-type','Erase type') RETURNING id"), fn = await row("INSERT INTO funnels(name,slug) VALUES('Erase page','erase-page') RETURNING id");
      await pool.query(`INSERT INTO creator_pages(creator_id,workshop_type_id,template_funnel_id,fields) VALUES($1,$2,$3,'{"display_name":"Jane Smith","bio":"Hi"}')`,[c.id,ty.id,fn.id]);
    } else await pool.query(`UPDATE creator_pages SET fields='{"display_name":"Jane Smith"}' WHERE creator_id=$1`,[c.id]);
    if (!await row('SELECT 1 FROM agreement_acceptances WHERE creator_id=$1',[c.id])) {
      const v = await row('SELECT version,body_sha256 FROM agreement_versions LIMIT 1') || await row("INSERT INTO agreement_versions(version,body,body_sha256,material,effective_at) VALUES('2026-01-01','x',repeat('a',64),false,now()) RETURNING version,body_sha256");
      await pool.query("INSERT INTO agreement_acceptances(creator_id,version,body_sha256,typed_name_enc,ip_hmac,surface) VALUES($1,$2,$3,'v2:typed','ip','portal')",[c.id,v.version,v.body_sha256]);
    }
    // Review 15 Dec, findings 2 and 10: their outbox rows and post links.
    const msg = (status,key) => pool.query("INSERT INTO messages(channel,audience,creator_id,to_hmac,payload_enc,marketing,idempotency_key,source,status) VALUES('email','creator',$1,'to-erase','v2:secret',false,$2,'notification',$3)",[c.id,key,status]);
    await msg('queued','erase-q-'+c.id); await msg('sent','erase-s-'+c.id);
    // Review 15 Dec 2, finding 4: the owner's "stuck in setup" alert names them and has no creator_id.
    await pool.query("INSERT INTO messages(channel,audience,to_hmac,payload_enc,marketing,idempotency_key,source,status) VALUES('email','owner','owner-hmac','v2:stuck-name',false,'stuck:'||$1::text,'notification','queued')",[c.id]);
    await pool.query("INSERT INTO submissions(creator_id,url,platform) VALUES($1,'https://www.tiktok.com/@janesmith/video/1','tiktok')",[c.id]);
    await pool.query("INSERT INTO content_account_posts(account_id,post_key,url,found_by) VALUES($1::bigint,'instagram:erase-'||$1::text,'https://www.instagram.com/janesmith/p/1','test')",[acct.id]);
    // A live post a connector would read: approved, active account, window open.
    const live = await row("UPDATE content_submissions s SET submitted_at=now(),status='approved',approved_at=COALESCE(approved_at,now()),reason_code=NULL FROM content_accounts a WHERE a.id=s.account_id AND a.status='active' AND s.id=(SELECT id FROM content_submissions WHERE creator_id=$1 ORDER BY id LIMIT 1) RETURNING s.id,s.platform",[c.id]);
    const conn = require('../backend/lib/connectors');
    assert.ok((await conn.work(pool,[live.platform],100000)).some(w=>String(w.submission_id)===String(live.id)),'the live post is read before erasure');
    await post('creators/'+c.id+'/erase',{confirm:'on'});
    assert.ok(!(await conn.work(pool,[live.platform],100000)).some(w=>String(w.submission_id)===String(live.id)),'connectors skip erased posts');
    const ms = (await pool.query("SELECT status,payload_enc,to_hmac FROM messages WHERE idempotency_key LIKE 'erase-_-'||$1 ORDER BY idempotency_key",[c.id])).rows;
    assert.deepEqual(ms.map(m=>m.status),['cancelled','sent'],'queued messages to them are cancelled');
    assert.ok(ms.every(m=>m.payload_enc!=='v2:secret' && m.to_hmac==='erased'),'address, subject and body redacted');
    assert.equal(JSON.stringify(JSON.parse(server.system.privacy.decrypt(ms[0].payload_enc,'messages.payload_enc'))),'{}');
    assert.equal((await row("SELECT count(*)::int n FROM messages WHERE creator_id=$1 AND to_hmac<>'erased'",[c.id])).n,0,'no message still holds their address');
    assert.equal((await row("SELECT count(*)::int n FROM submissions WHERE creator_id=$1 AND url<>'erased'",[c.id])).n,0,'post links blanked');
    assert.equal((await row("SELECT url FROM content_account_posts WHERE account_id=$1",[acct.id])).url,'erased');
    // Review 15 Dec 2, findings 2 and 4: the post id rebuilds the public link, and the owner alert held their first name.
    assert.ok((await row('SELECT count(*)::int n FROM content_submissions WHERE creator_id=$1',[c.id])).n >= 2,'the sample had posts');
    assert.equal((await row("SELECT count(*)::int n FROM content_submissions WHERE creator_id=$1 AND post_key<>'erased:'||id",[c.id])).n,0,'submission post ids gone');
    assert.equal((await row("SELECT post_key FROM content_account_posts WHERE account_id=$1",[acct.id])).post_key.startsWith('erased:'),true,'found post id gone');
    const stuck = await row("SELECT status,payload_enc FROM messages WHERE idempotency_key='stuck:'||$1::text",[c.id]);
    assert.deepEqual([stuck.status,stuck.payload_enc==='v2:stuck-name'],['cancelled',false],'owner stuck alert redacted');
    const gone = await row('SELECT email_hmac,password_hash,payout_details_enc,photo_url,status FROM creators WHERE id=$1',[c.id]);
    assert.deepEqual({...gone},{email_hmac:null,password_hash:null,payout_details_enc:null,photo_url:'',status:'inactive'});
    assert.equal((await row('SELECT code FROM creators WHERE id=$1',[c.id])).code,'erased-'+c.id,'the handle-based code is gone');
    assert.notEqual(pre.code,'erased-'+c.id);
    assert.equal(await row('SELECT 1 FROM creator_slugs WHERE slug=$1 OR slug=$2',[slug,pre.code]),undefined,'their link names are renamed');
    assert.equal((await row("SELECT count(*)::int n FROM creator_slugs WHERE creator_id=$1 AND (retired_at IS NULL OR slug NOT LIKE 'erased-%')",[c.id])).n,0,'every link name retired and renamed');
    assert.equal((await request('/c/'+slug)).headers.get('location'),'/w/','the old link no longer resolves to them');
    assert.equal((await row("SELECT count(*)::int n FROM creator_links WHERE creator_id=$1 AND label<>'Erased link'",[c.id])).n,0,'link labels blanked');
    const a = await row('SELECT removed_at,handle_enc,handle_hmac FROM content_accounts WHERE id=$1',[acct.id]);
    assert.ok(a.removed_at); assert.notEqual(a.handle_enc,'v2:handle'); assert.notEqual(a.handle_hmac,handleKey);
    assert.equal((await row("SELECT count(*)::int n FROM content_accounts WHERE creator_id=$1 AND (removed_at IS NULL OR handle_hmac NOT LIKE 'erased:%')",[c.id])).n,0,'every handle removed');
    const sl = await row('SELECT status,token_enc,external_user_id FROM social_links WHERE account_id=$1',[acct.id]);
    assert.deepEqual([sl.status,sl.token_enc],['revoked',null],'OAuth tokens deleted and the link revoked');
    assert.notEqual(sl.external_user_id,'ig-user-42');
    const back = await row("INSERT INTO content_accounts(creator_id,platform,handle_enc,handle_hmac) VALUES((SELECT id FROM creators WHERE id<>$1 LIMIT 1),'instagram','v2:h','erase-relink') RETURNING id",[c.id]);
    await pool.query("INSERT INTO social_links(account_id,provider,external_user_id,token_enc) VALUES($1,'instagram','ig-user-42','v2:t')",[back.id]); // the person can link that account again
    assert.equal((await row("SELECT count(*)::int n FROM creator_pages WHERE creator_id=$1 AND (enabled OR fields<>'{}')",[c.id])).n,0,'creator page fields cleared and off');
    assert.equal((await row("SELECT count(*)::int n FROM agreement_acceptances WHERE creator_id=$1 AND typed_name_enc<>'erased'",[c.id])).n,0,'typed name blanked');
    assert.ok(await row('SELECT 1 FROM agreement_acceptances WHERE creator_id=$1',[c.id]),'the acceptance itself stays as the contract record');
    await assert.rejects(pool.query("UPDATE agreement_acceptances SET surface='app' WHERE creator_id=$1",[c.id]),/append-only/);
    assert.ok(await row("SELECT 1 FROM payout_requests WHERE creator_id=$1",[c.id]),'payout records stay');
    assert.ok((await row('SELECT completed_at FROM deletion_requests WHERE creator_id=$1',[c.id])).completed_at,'the request is closed');
    assert.ok((await row('SELECT count(*)::int n FROM mobile_sessions WHERE creator_id=$1',[c.id])).n === 0);
    assert.match(await consolePage('creators/'+c.id),/were erased on/);
  });
};
