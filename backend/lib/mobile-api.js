const { Store,first,fail } = require('./store');
const { transaction } = require('./db');
const { tokenHash } = require('./security');
const { rateLimiter,readBody,parseBody } = require('./input');
const auth = require('./mobile-auth'), data = require('./mobile-data');
const portal = require('./portal'), hub = require('./hub'), content = require('./content'), payouts = require('./payouts');
const path = require('../../apps/creator-portal/backend/path-views'), views = require('./views'), uploads = require('./uploads');
const plans = require('./plans');
const preview = require('../../apps/creator-portal/backend/creator-preview');

const errors = {400:'invalid_request',401:'unauthorized',403:'forbidden',404:'not_found',409:'conflict',410:'gone',413:'too_large',422:'locked',429:'rate_limited',503:'unavailable'};
const needIdem = /^\/(?:payouts\/request|campaigns\/\d+\/submit|account\/delete)$/;
const fresh = (s,c) => s.store.bySession({role:'creator',id:c.id,binding:c.dashboard_token_hash}).then(x => x || fail(401));
async function get(s,c,p,q) {
  const {pool} = s;
  switch (p) {
    case '/me': return data.me(s,c);
    case '/home': return data.home(s,c);
    case '/notifications': return data.inbox(s,c,q);
    case '/notification-preferences': return data.prefs(s,c);
    case '/onboarding': return data.onboarding(s,c);
    case '/onboarding/agreement': return data.agreement(s,c);
    case '/onboarding/rules': return {passed_at:c.quiz_passed_at,rules:path.postingRules.map(([title,why]) => ({title,why})),quiz:hub.quiz().sort(() => Math.random()-.5),pass_mark:hub.PASS_MARK,total:hub.QUIZ.length};
    case '/links': return data.links(s,c,q);
    case '/content/kit': return data.kit(s,c,q);
    case '/content/mine': return data.mine(s,c);
    case '/plan': return data.plan(s,c);
    case '/content/drop': return {items:(await hub.items(pool,'drop')).map(({id,section,title,body}) => ({id,section:section || 'Anyone',title,script:body,steps:['Copy the script','Say it in your own words. Keep every claim as written.','Post it with #ad and your tracking link']}))};
    case '/content/hooks': {
      const hooks = (await hub.items(pool,'content')).filter(i => i.item_type === 'hook');
      return {groups:Object.entries(Object.groupBy(hooks,i => i.section || 'Anyone')).map(([section,list]) => ({section,items:list.map(i => ({id:i.id,text:i.title}))}))};
    }
    case '/content/offer': return {one_line:'Partners resell established AI software like HighSale to US businesses, with a team of AI agents built on Grok doing the legwork.',model:['The AI agents find leads, make content and book calls.','The partner talks to the business and closes the deal.','The team installs, onboards, trains and supports every customer.'],agents:path.agents.map(([name]) => name),workshop:['The AI agents working, live on screen.','The software partners resell and who buys it.','How partners get paid.','How to start, then open questions.'],faq:path.faq.map(([q,a]) => ({q,a}))};
    case '/content/disclosure': return {markdown:views.content('disclosure')};
    case '/lessons': {
      const items = (await hub.lessons(pool,c.id)).map(l => {
        const url = hub.videoEmbed(l.video_url);
        return {id:l.id,section:l.section,title:l.title,body_markdown:l.body,done:l.done,video:url ? {provider:url.includes('youtube-nocookie.com') ? 'youtube' : url.includes('loom.com') ? 'loom' : 'vimeo',embed_url:url} : null};
      });
      return {done:items.filter(i => i.done).length,of:items.length,items};
    }
    case '/campaigns': return data.board(s,c,q);
    case '/posts': return data.posts(s,c,q);
    case '/accounts': return {items:(await content.accounts(s.store,c.id)).map(data.account),platforms:content.PLATFORMS};
    case '/results': return data.results(s,c,q);
    case '/leaderboard': return data.leaderboard(s,c,q);
    case '/earnings': return data.earnings(s,c,q);
    case '/ledger.csv': return portal.csv(await portal.ledger(pool,c.id,portal.period(q.get('range')),q.get('status')));
    case '/account/delete': {
      const e = await data.earnings(s,c,q);
      return {available:e.available,open_request:e.open_request,blocked_reason:e.open_request ? 'Wait until your open payout request is closed.' : null,explain:['Your links stop working and your hub closes.','Request anything available to pay out first.','The team reviews your request and removes personal details while retaining required financial records.']};
    }
  }
  const m = /^\/(campaigns|payouts|plan|posts\/campaign|posts\/review)\/(\d{1,18})$/.exec(p);
  if (!m) fail(404);
  // The first-three-posts review the app opens from Post (GAPS app-posts).
  if (m[1] === 'posts/review') return data.reviewPost(await first(pool,'SELECT * FROM submissions WHERE creator_id=$1 AND id=$2',[c.id,m[2]]) || fail(404));
  if (m[1] === 'plan') return data.planItem(s,c,m[2]);
  if (m[1] === 'campaigns') return data.campaign(s,c,m[2]);
  if (m[1] === 'posts/campaign') return data.postDetail(s,c,m[2]);
  return data.payout(await first(pool,'SELECT * FROM payout_requests WHERE creator_id=$1 AND id=$2',[c.id,m[2]]) || fail(404));
}
async function write(s,c,p,method,b,ip,file,limited) {
  const {pool,store} = s, q = new URLSearchParams();
  switch (`${method} ${p}`) {
    case 'POST /auth/step-up': if (limited(`step-up:${c.id}`)) fail(429); return auth.stepUp(s,c,b.purpose);
    case 'POST /auth/sign-out': await pool.query('DELETE FROM mobile_sessions WHERE id=$1',[c.session_id]); return [204];
    case 'POST /auth/sign-out-everywhere': await pool.query('DELETE FROM mobile_sessions WHERE creator_id=$1',[c.id]); return [204];
    case 'POST /devices': {
      if (!['apns','expo'].includes(b.provider) || !['ios','android'].includes(b.platform) || typeof b.push_token !== 'string' || !b.push_token || b.push_token.length>4096) fail(400,'Check the device token and provider.');
      const hash = tokenHash(b.push_token);
      const r = await transaction(pool,async db => {
        await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[hash]);
        await db.query('DELETE FROM mobile_devices WHERE token_hash=$1 AND session_id<>$2',[hash,c.session_id]);
        return first(db,`INSERT INTO mobile_devices(session_id,token_enc,token_hash,provider,platform,app_version,locale,time_zone) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
          ON CONFLICT(session_id) DO UPDATE SET token_enc=excluded.token_enc,token_hash=excluded.token_hash,provider=excluded.provider,platform=excluded.platform,app_version=excluded.app_version,locale=excluded.locale,time_zone=excluded.time_zone RETURNING id,created_at`,
        [c.session_id,s.privacy.encrypt(b.push_token,'mobile_devices.token'),hash,b.provider,b.platform,...['app_version','locale','time_zone'].map(k => String(b[k] || '').slice(0,100))]);
      });
      return [201,r];
    }
    case 'POST /notifications/read':
      if (b.all !== true && !(Array.isArray(b.ids) && b.ids.length<=100 && b.ids.every(id => /^\d{1,18}$/.test(id)))) fail(400);
      await data.syncInbox(s,c);
      await pool.query('UPDATE mobile_notifications SET read_at=now() WHERE creator_id=$1 AND read_at IS NULL AND ($2 OR id=ANY($3::bigint[]))',[c.id,b.all === true,b.ids || []]);
      return [200,{unread:await data.unread(s,c)}];
    case 'PUT /notification-preferences': return [200,await data.prefs(s,c,b)];
    case 'PATCH /me/slug': {
      if (!c.quiz_passed_at) fail(422,'Pass the rules check to unlock your links.');
      const r = await require('./links').changeSlug(pool,{creatorId:c.id,slug:b.slug,by:'creator',actor:'creator'});
      return [200,{slug:r.slug,previous:r.previous,can_change_slug:false}];
    }
    case 'PATCH /me':
      if (b.leaderboard_visible !== undefined && typeof b.leaderboard_visible !== 'boolean') fail(400);
      await hub.settings(store,c,{display_name:b.display_name ?? c.display_name,leaderboard_visible:(b.leaderboard_visible ?? c.leaderboard_visible) ? 'on' : ''});
      return [200,await data.me(s,{...await fresh(s,c),session_id:c.session_id})];
    case 'POST /onboarding/agreement': case 'POST /agreement/accept':
      await require('./agreement').accept(s,c,{version:b.version ?? b.agreement_version,typedName:b.typed_name,consents:b.consents || {},ip,ua:b.ua || '',surface:'app'});
      await require('./onboarding').refresh(s,c.id);
      return [200,await data.agreement(s,await fresh(s,c))];
    case 'PATCH /me/profile': {
      const ob = require('./onboarding'), cur = await fresh(s,c);
      await ob.saveProfile(s,cur,{display_name:b.display_name ?? cur.display_name,niche:b.niche ?? cur.niche,bio:b.bio ?? cur.bio});
      return [200,await data.onboarding(s,c)];
    }
    case 'PATCH /me/tax': await require('./onboarding').saveTax(s,c,b); return [200,await data.onboarding(s,c)];
    case 'POST /onboarding/rules': return [200,await hub.gradeQuiz(pool,c.id,b.answers || {})];
    case 'POST /links': {
      if (!c.quiz_passed_at) fail(422,'Pass the rules check to unlock your links.');
      const r = await portal.createLink(pool,c.id,b);
      return [201,(await data.links(s,c,q)).items.find(l => l.id === r.id)];
    }
    case 'POST /campaigns/terms':
      if (b.confirm !== true) fail(400,'Confirm that you accept the terms.');
      await content.acceptTerms(pool,c,b.version); return [204];
    case 'POST /campaigns/detect': {
      const post = content.parsePost(b.url); if (!post) fail(400,'Paste the full link to your post.');
      const list = await content.board(store,c), submittable = [];
      for (const k of list.filter(k => k.platforms.includes(post.platform))) {
        const d = await data.campaign(s,c,k.id), accounts = d.accounts.filter(a => a.platform === post.platform);
        if (d.cta.kind === 'submit' && accounts.length) submittable.push({campaign_id:k.id,title:k.title,accounts});
      }
      return [200,{platform:post.platform,submittable}];
    }
    case 'POST /accounts': {
      if (limited(`content-account:${c.id}`)) fail(429);
      await content.declareAccount(store,c,b);
      const a = (await content.accounts(store,c.id)).find(a => a.platform === b.platform && a.handle === b.handle.trim().replace(/^@/,'').toLowerCase());
      return [201,data.account(a)];
    }
    // The same press as the portal: safe to repeat when the answer was lost (plans.sendHeld).
    case 'POST /plan/send': return [200,{id:await plans.sendHeld(pool,s.env,c,b)}];
    case 'POST /plan/media/remove': await plans.letGo(pool,s.env,c,b.name); return [204];
    case 'POST /payouts/request': return [201,data.payout(await payouts.requestPayout(pool,c.id))];
    case 'PUT /payout-details':
      if (limited(`payout-details:${c.id}`)) fail(429);
      await payouts.saveDetails(store,c,b,{emailVerified:true});
      return [200,{on_file:true,label:payouts.detailsLabel(await fresh(s,c))}];
    case 'POST /account/delete':
      if (b.confirm !== 'DELETE') fail(400,'Type DELETE to confirm.');
      await first(pool,'SELECT id FROM creators WHERE id=$1 FOR UPDATE',[c.id]);
      if (await first(pool,"SELECT id FROM payout_requests WHERE creator_id=$1 AND status='requested'",[c.id])) fail(409,'Wait until your open payout request is closed.');
      await pool.query('INSERT INTO deletion_requests(creator_id) VALUES($1) ON CONFLICT DO NOTHING',[c.id]);
      await pool.query("UPDATE creators SET status='inactive' WHERE id=$1",[c.id]);
      await pool.query('UPDATE creator_links SET archived_at=COALESCE(archived_at,now()) WHERE creator_id=$1',[c.id]);
      await hub.audit(pool,'creator deletion requested',String(c.id));
      return [202,{status:'deletion_requested',message:'Your account deletion request has been sent to the team.'}];
  }
  let m;
  if (method === 'DELETE' && (m = /^\/(accounts|devices)\/(\d{1,18})$/.exec(p))) {
    if (m[1] === 'accounts') await content.removeAccount(pool,c,m[2]);
    else if (!(await pool.query('DELETE FROM mobile_devices WHERE id=$1 AND session_id=$2',[m[2],c.session_id])).rowCount) fail(404);
    return [204];
  }
  // Where a link goes is the team's to set. A creator may name, archive and restore their links, nothing more (spec 9.3).
  if (method === 'PATCH' && /^\/links\/\d{1,18}$/.test(p)) fail(403,'Only the team can change where a link goes.');
  if (method !== 'POST') fail(404);
  if ((m = /^\/links\/(\d{1,18})\/(archive|restore)$/.exec(p))) {
    if (!c.quiz_passed_at) fail(422,'Pass the rules check to unlock your links.');
    await portal.archiveLink(pool,c.id,m[1],m[2] === 'restore'); return [200,(await data.links(s,c,q)).items.find(l => l.id === m[1])];
  }
  if ((m = /^\/lessons\/(\d{1,18})\/(complete|undo)$/.exec(p))) { await hub.complete(pool,c.id,m[1],m[2] === 'undo'); return [200,{done:m[2] === 'complete'}]; }
  if ((m = /^\/plan\/(\d{1,18})\/posted$/.exec(p))) { await plans.posted(pool,c,m[1],b.url); return [200,await data.planItem(s,c,m[1])]; }
  if ((m = /^\/content\/kit\/(\d{1,18})\/posted$/.exec(p))) {
    await hub.logPost(pool,c.id,m[1],b.platform); return [200,{posted_count:(await hub.postStats(pool,c.id)).byItem[m[1]]}];
  }
  if ((m = /^\/campaigns\/(\d{1,18})\/(join|apply|leave|submit)$/.exec(p))) {
    if (m[2] === 'submit') {
      if (limited(`content-submit:${c.id}`)) fail(429);
      const id = String(await content.submit(store,c,m[1],b)); return [201,{post_id:id,deep_link:`creatorarmy://posts/campaign/${id}`}];
    }
    if (m[2] === 'leave') await content.leave(pool,c,m[1]); else await content.join(store,c,m[1],m[2] === 'apply',b.pitch);
    return [200,await data.campaign(s,c,m[1])];
  }
  if ((m = /^\/posts\/campaign\/(\d{1,18})\/views$/.exec(p))) {
    if (limited(`content-views:${c.id}`)) fail(429);
    const post = await content.reportable(pool,c.id,m[1]);
    // Without a screenshot the reviewer checks the live post; creator-reported views still require verification.
    await content.reportViews(pool,c,m[1],{...b,proof_url:b.proof_url || post.url},file?.length ? await uploads.save(s.env,file) : null); return [200,await data.postDetail(s,c,m[1])];
  }
  fail(404);
}
function handler(s,limited) {
  const perSession = rateLimiter({max:120,window:60000});
  return async (req,res,u,ip,previewCookie,incoming) => {
    const p = u.pathname.slice('/api/m/v1'.length), method = req.method;
    const send = ([status,obj]) => {
      const csv = typeof obj === 'string' && p === '/ledger.csv';
      res.writeHead(status,{'Content-Type':`${csv ? 'text/csv' : 'application/json'}; charset=utf-8`,'Cache-Control':'no-store','X-Min-App-Version':s.env.MIN_APP_VERSION || '1.0.0'});
      res.end(obj === undefined ? undefined : csv ? obj : JSON.stringify(obj));
    };
    try {
      if (!s.ready) fail(503);
      if (req.headers.origin && req.headers.origin !== s.env.PUBLIC_URL) fail(403);
      const header = req.headers.authorization || '', isPreview = /^Preview(?:\s|$)/i.test(header) || previewCookie !== undefined;
      const cPreview = isPreview ? await preview.creator(s.store, /^Preview /i.test(header) ? header.slice(8) : previewCookie, s.env.HMAC_KEY) : null;
      if (isPreview && method !== 'GET') fail(403,preview.MESSAGE);
      if (method === 'GET' && p === '/auth/agreement') return send([200,{text_markdown:'The creator agreement is shown after you sign in. You read it and accept it before your links switch on.'}]);
      const login = method === 'POST' && ['/auth/magic-link','/auth/exchange','/auth/apple','/auth/google'].includes(p);
      const c = cPreview || (login ? null : await auth.authenticate(s,header));
      if (c && perSession(`m:${c.preview ? 'preview:'+c.id : c.session_id}`)) throw Object.assign(new Error(),{status:429,retryAfter:60});
      // A draft's files are private: only the creator's own session opens them, never a preview.
      const own = method === 'GET' && /^\/drafts\/([a-f0-9]{40}\.(png|jpg|webp|mp4|mov))$/.exec(p);
      if (own) { if (c.preview || !await plans.ownsFile(s.pool,c.id,own[1]) || !await uploads.serveMedia(s.env,req,res,own[1],own[2],'drafts')) fail(404); return; }
      if (method === 'GET') return send([200,await get(s,c,p,u.searchParams)]);
      if (method === 'POST' && p === '/plan/media') {
        if (!/^multipart\/form-data/i.test(req.headers['content-type'] || '')) { req.resume(); fail(400); }
        return send([200,await incoming(req,c,null,f => f.media ? plans.hold(s.pool,c,f.media) : fail(400,'Choose a video or an image.'))]);
      }
      const multi = method === 'POST' && /^\/posts\/campaign\/\d+\/views$/.test(p) && req.headers['content-type']?.startsWith('multipart/form-data');
      const raw = await readBody(req,multi ? uploads.MAX+20000 : 20000);
      const form = multi ? uploads.multipart(raw,req.headers['content-type']) : null, b = form?.fields || (raw.length ? parseBody(raw) : {});
      if (login && p !== '/auth/magic-link' && limited('mobile-login:'+ip)) fail(429);
      if (login && ['/auth/apple','/auth/google'].includes(p)) return send(await auth.providerLogin(s,p.slice(6),b));
      if (login) return send(p === '/auth/magic-link' ? await auth.magic(s,b,limited,ip) : await auth.exchange(s,b));
      const purpose = ({'POST /auth/sign-out-everywhere':'sign_out_everywhere','PUT /payout-details':'payout_details','POST /account/delete':'delete_account'})[`${method} ${p}`];

      const run = sys => write(sys,c,p,method,b,ip,form?.files?.screenshot,limited);
      if (!(method === 'POST' && needIdem.test(p))) {
        if (purpose) await auth.verifyStep(s,c,purpose,b.step_up_code);
        return send(await run(s));
      }
      const key = req.headers['idempotency-key'];
      if (!/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(key || '')) fail(400,'Provide an Idempotency-Key.');
      if (purpose) await auth.verifyStep(s,c,purpose,b.step_up_code);
      const result = await transaction(s.pool,async db => {
        await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[c.id+':'+key]);
        await db.query("DELETE FROM mobile_requests WHERE creator_id=$1 AND created_at<now()-interval '24 hours'",[c.id]);
        const prior = await first(db,'SELECT path,response FROM mobile_requests WHERE creator_id=$1 AND key=$2',[c.id,key]);
        if (prior) { if (prior.path !== p) fail(409,'This key belongs to another request.'); return prior.response; }
        const response = await run({...s,pool:db,store:new Store(db,s.privacy,s.env)});
        await db.query('INSERT INTO mobile_requests(creator_id,key,path,response) VALUES($1,$2,$3,$4)',[c.id,key,p,JSON.stringify(response)]);
        return response;
      });
      // The same owner alert the web hub sends (console-controls.md 1), queued after the request commits. Its key dedupes a retry.
      if (p === '/payouts/request' && result[0] === 201) require('./team').notify(s,'payouts',c.id + ':' + new Date().toISOString().slice(0,13)).catch(() => s.log('notify: payouts alert not queued'));
      send(result);
    } catch (err) {
      const status = err.status || (/^(08|57P)|ECONN|ETIMEDOUT/.test(err.code || '') ? 503 : 500);
      if (status === 500) s.log('mobile request: '+(err.code || err.name));
      if (status === 429) res.setHeader('Retry-After',err.retryAfter || '600');
      send([status,{error:{code:err.apiCode || errors[status] || 'server_error',message:err.publicMessage || ({401:'Please sign in again.',403:'Access denied.',404:'Not found.',503:'Temporarily unavailable.'})[status] || 'The request could not be completed.',...(err.files ? {files:err.files} : {})}}]);
    }
  };
}
module.exports = {handler};
