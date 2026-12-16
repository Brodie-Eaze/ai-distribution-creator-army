const { first,rows,fail,emptyMetrics } = require('./store');
const screens = require('../engine/attribution/screens'), attrRead = require('../engine/attribution/read');
const metrics = require('./metrics');
const hub = require('./hub'), content = require('./content'), portal = require('./portal'), payouts = require('./payouts');
const path = require('../../apps/creator-portal/backend/path-views'), views = require('./views'), cv = require('./content-views');
const { eventText } = require('./portal-views');
const { LIMITS } = require('../../apps/creator-portal/backend/hub-views'), { HOLD } = require('./rules');
const { signSession,readSession,tokenHash } = require('./security');
const money = (v,currency = 'aud') => ({cents:Number(v),currency,display:views.money(Number(v),currency)});
const counts = ({clicks,registrations,attended,partners}) => ({clicks,registrations,attended,partners});
const linkLib = require('./links'), { piece:kitPiece,withAd,copyText } = require('../../apps/creator-portal/backend/portal-data');
const label = c => payouts.detailsLabel(c) || null;
const payout = r => ({id:r.id,requested_at:r.requested_at,amount:money(r.amount_cents,r.currency),status:r.status,reference:r.reference || null});
const account = a => ({id:a.id,platform:a.platform,handle:a.handle,verified:a.status === 'active',used:a.used,created_at:a.created_at});
const linkStats = r => ({label:r.label,...counts(r),earned:Object.entries(r.money).map(([cur,n]) => money(n,cur)),conversion:r.conversion});
const plural = (n,one,many = one+'s') => `${n} ${n === 1 ? one : many}`;
const sentence = (m,range) => `${plural(m.clicks,'click')} and ${plural(m.registrations,'sign-up')}${range === 'all' ? ' since you started' : ` in the last ${range} days`}.`;
const topics = { registration:'Sign-ups on my link',attended:'Workshop attendance',sale:'New partners and commission',payout_sent:'Payouts',post_decision:'Post decisions',application_decided:'Campaign applications',new_campaign:'New campaigns',workshop_reminder:'Workshop reminders',drop:'Weekly drop',creative:'New creatives',plan:'Your content plan',announcement:'From the team',security:'Security alerts' };
async function prefs(s,c,b) {
  if (b) {
    const clean = Object.fromEntries(Object.entries(b.topics || {}).filter(([k,v]) => k !== 'security' && Object.hasOwn(topics,k) && typeof v === 'boolean'));
    if (b.show_amounts !== undefined && typeof b.show_amounts !== 'boolean') fail(400);
    await s.pool.query(`INSERT INTO mobile_preferences(creator_id,topics,show_amounts) VALUES($1,$2,COALESCE($3,false))
      ON CONFLICT(creator_id) DO UPDATE SET topics=mobile_preferences.topics || excluded.topics,show_amounts=COALESCE($3,mobile_preferences.show_amounts)`,[c.id,clean,b.show_amounts ?? null]);
  }
  const p = await first(s.pool,'SELECT * FROM mobile_preferences WHERE creator_id=$1',[c.id]);
  return {show_amounts:!!p?.show_amounts,// Post review and campaigns are not in the app, so their switches are not shown.
  topics:Object.entries(topics).filter(([key]) => !['post_decision','application_decided','new_campaign'].includes(key)).map(([key,label]) => ({key,label,enabled:p?.topics[key] !== false,locked:key === 'security'}))};
}
async function syncInbox(s,c) {
  if (c.preview) return;
  await s.pool.query(`INSERT INTO mobile_notifications(creator_id,source,key,title,body,deep_link,created_at)
    SELECT $1,n.* FROM (
      SELECT 'reg:'||id AS src,'registration' AS key,'Workshop sign-up' AS title,'Someone registered through your link.' AS body,'creatorarmy://earnings/results' AS dest,ts AS at FROM counted_registrations WHERE creator_id=$1
      UNION ALL SELECT 'att:'||id,'attended','Workshop attended','Someone you referred attended the workshop.','creatorarmy://earnings/results',attended_at FROM counted_registrations WHERE creator_id=$1 AND attended_at IS NOT NULL
      UNION ALL SELECT 'sale:'||k.id,'sale','Commission earned','Someone you referred joined as a partner.','creatorarmy://earnings',k.ts FROM commissions k JOIN payments p ON p.id=k.payment_id WHERE k.creator_id=$1 AND p.status='seat' AND k.status<>'clawback_owed'
      UNION ALL SELECT 'reversal:'||k.id||':'||(k.status='clawback_owed'),'sale',CASE WHEN k.amount>0 AND k.status='clawback_owed' THEN 'Commission returned' ELSE 'Commission reversed' END,CASE WHEN k.amount>0 AND k.status='clawback_owed' THEN 'A disputed payment was won, so your commission is back.' ELSE 'A refund reversed a commission.' END,'creatorarmy://earnings',CASE WHEN k.status='clawback_owed' THEN k.ts ELSE COALESCE(k.reversed_at,k.ts) END FROM commissions k WHERE k.creator_id=$1 AND (k.status='clawback_owed' OR k.reversed_amount>0)
      UNION ALL SELECT 'payout-cancelled:'||id,'payout_sent','Payout request cancelled',COALESCE(NULLIF(cancel_reason,''),'Open Earnings to request again.'),'creatorarmy://earnings/payouts/'||id,COALESCE(cancelled_at,requested_at) FROM payout_requests WHERE creator_id=$1 AND status='cancelled'
      UNION ALL SELECT 'payout:'||id,'payout_sent','Payout marked paid','Your payout was marked paid.','creatorarmy://earnings/payouts/'||id,paid_at FROM payout_requests WHERE creator_id=$1 AND status='paid'
      UNION ALL SELECT 'campaign-post:'||id||':'||status,'post_'||status,'Post removed','Open the post to see why.','creatorarmy://posts/campaign/'||id,reviewed_at FROM content_submissions WHERE creator_id=$1 AND status='rejected'
      UNION ALL SELECT 'membership:'||id||':'||status,'application_decided','Campaign application reviewed','Open the campaign to see the decision.','creatorarmy://campaigns/'||campaign_id,decided_at FROM content_campaign_members WHERE creator_id=$1 AND status IN ('approved','declined')
      UNION ALL SELECT 'campaign:'||id,'new_campaign','New campaign',title,'creatorarmy://campaigns/'||id,launched_at FROM content_campaigns WHERE status='live'
      UNION ALL SELECT 'details:'||payout_details_changed_at::text,'payout_details_changed','Payout details changed','If this was not you, contact the team.','creatorarmy://me/payout',payout_details_changed_at FROM creators WHERE id=$1
      UNION ALL SELECT 'item:'||id,kind,title,CASE kind WHEN 'content' THEN 'New creative ready to post.' WHEN 'drop' THEN 'This week''s drop is ready.' ELSE COALESCE(NULLIF(left(body,280),''),'From the team.') END,CASE WHEN kind='drop' THEN 'creatorarmy://content/drop/'||id WHEN kind='content' THEN 'creatorarmy://kit/'||id ELSE 'creatorarmy://home' END,created_at FROM hub_items WHERE (kind IN ('announcement','drop') OR (kind='content' AND item_type<>'hook' AND (section IN ('','Anyone') OR section=(SELECT audience FROM creators WHERE id=$1) OR (SELECT audience FROM creators WHERE id=$1)=''))) AND published AND deleted_at IS NULL
    ) n WHERE n.at >= $2 ON CONFLICT(creator_id,source) DO NOTHING`,[c.id,c.created_at]);
}
// An alert about a piece the team has since removed or hidden would open nothing, so it is not listed or counted.
const OPENS = `NOT EXISTS(SELECT 1 FROM hub_items h WHERE mobile_notifications.source='item:'||h.id AND (h.deleted_at IS NOT NULL OR NOT h.published))`;
const unread = async (s,c) => (await first(s.pool,`SELECT count(*)::int n FROM mobile_notifications WHERE creator_id=$1 AND read_at IS NULL AND ${OPENS}`,[c.id])).n;
function paging(s,c,q,scope) {
  const limit = Math.min(100,Math.max(1,parseInt(q.get('limit'),10) || 30));
  const cursor = q.has('cursor') ? readSession(q.get('cursor'),s.env.HMAC_KEY) : null;
  if (q.has('cursor') && (!cursor || cursor.role !== 'cursor' || cursor.c !== c.id || cursor.scope !== scope)) fail(400,'Invalid cursor.');
  return {limit,last:cursor?.last,cursor:last => signSession({role:'cursor',c:c.id,scope,last},s.env.HMAC_KEY)};
}
async function inbox(s,c,q) {
  await syncInbox(s,c);
  const p = paging(s,c,q,'inbox'), last = p.last || [null,null];
  const list = await rows(s.pool,`SELECT id,key,title,body,deep_link,created_at,read_at,created_at::text AS stamp FROM mobile_notifications WHERE creator_id=$1 AND ${OPENS}
    AND ($2::timestamptz IS NULL OR (created_at,id)<($2::timestamptz,$3::bigint)) ORDER BY created_at DESC,id DESC LIMIT $4`,[c.id,...last,p.limit+1]);
  const end = list[p.limit-1];
  return {unread:await unread(s,c),items:list.slice(0,p.limit).map(({stamp,...v}) => v),next_cursor:list.length>p.limit ? p.cursor([end.stamp,end.id]) : null};
}
// The path is the setup model the portal and GET /onboarding use (lib/onboarding.js), so the app never shows a different list of steps.
async function me(s,c) {
  const st = await require('./onboarding').state(s,c.id);
  const steps = st.items.map(i => ({key:i.key,title:i.title,why:i.why,done:i.done,optional:!i.required}));
  return {id:c.id,display_name:c.display_name,photo_url:c.photo_url ? new URL(c.photo_url,s.env.PUBLIC_URL).href : null,code:await linkLib.publicSlug(s.pool,c),status:c.status,main_link:await require('./onboarding').mainLink(s,c),leaderboard_visible:c.leaderboard_visible,payout_details:{on_file:!!c.payout_details_enc,label:label(c)},path:{done:st.done_count,of:st.total,steps}};
}
async function earnings(s,c,q) {
  const e = await payouts.earnings(s.pool,c), t = e.totals;
  const amounts = Object.fromEntries(['available','pending','paid','owed'].map(k => [k,money(t[k])]));
  const state = r => r.kind === 'reversal' ? 'Reversed' : r.held ? 'On hold' : r.state === 'pending' && r.available_on && !r.fee_pending ? `Pending until ${new Date(r.available_on).toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric',timeZone:'Australia/Brisbane'})}` : r.state[0].toUpperCase()+r.state.slice(1);
  const line = r => ({date:r.date,amount:money(r.amount,r.currency),state:state(r)});
  return {...amounts,can_request:e.canRequest,why_not:path.payoutWhy(e,'') || (e.details && e.short) || null,summary:`Pending ${amounts.pending.display}. Paid ${amounts.paid.display}.`,open_request:e.open ? payout(e.open) : null,destination_label:label(c),
    series:path.earnedSeries(e.lines.filter(r => r.currency === 'aud'),['7','90','365'].includes(q.get('range')) ? +q.get('range') : 30),seat_sales:e.lines.filter(r => !r.content).map(r => ({...line(r),id:r.kind+'-'+r.commission_id,partner_ref:'Partner '+tokenHash(String(r.payment_id)).slice(0,6),available_on:r.available_on || null})),
    campaign_earnings:e.lines.filter(r => r.content).map(r => ({...line(r),campaign:r.campaign,post_id:r.submission_id,reversal:r.kind === 'reversal'})),history:e.history.map(payout)};
}
async function links(s,c,q) {
  if (!c.quiz_passed_at) fail(422,'Pass the rules check to unlock your links.');
  if (!await require('./onboarding').mainLink(s,c)) fail(422,'Accept the creator agreement to unlock your links.');
  const days = ['7','90'].includes(q.get('range')) ? +q.get('range') : 30, d = await require('./links').creatorLinks(s.pool,c,s.env,{days});
  const stat = l => ({label:l.label,clicks:l.clicks,registrations:l.registrations,attended:l.attended,filtered_clicks:l.filtered});
  const [main] = d.links.filter(l => l.is_default), items = d.links.filter(l => !l.is_default).map(l => ({id:l.id,...stat(l),source:l.source,campaign:l.campaign,sub_id:l.sub_id,status:l.status,
    status_reason:l.status_reason,archived_at:l.archived_at,url:l.url,qr_url:l.qr_url}));
  return {slug:d.slug,code:d.code,paused:d.paused,can_change_slug:d.can_change_slug,main:{url:main.url,qr_url:main.qr_url,label:'Main link',clicks:main.clicks,registrations:main.registrations,attended:main.attended},
    items,active:d.active,limit:d.max_active};
}
// Each creative's link carries utm_content=k<id>. A sign-up belongs to the creator's latest tagged click on that browser before it; a sale to that sign-up.
// read (flag read_api_mobile): the same three counts per creative from read.creatorCreatives, partners as sales.
async function creativeStats(pool,creatorId,read) {
  if (await screens.on(pool,'mobile',read)) return Object.fromEntries((await attrRead.creatorCreatives(pool,creatorId,{since:new Date(0),until:new Date(8.64e15)})).map(r => [r.item_id,{clicks:r.clicks,signups:r.signups,sales:r.partners}]));
  const tagged = `SELECT DISTINCT ON (r.id) r.id,r.email_hmac,k.utm->>'utm_content' AS tag FROM counted_registrations r JOIN credit_clicks k ON k.cookie_id=r.cookie_id AND k.creator_id=r.creator_id
    AND k.ts<=r.ts AND k.utm->>'utm_content' ~ '^k[0-9]+$' WHERE r.creator_id=$1 ORDER BY r.id,k.ts DESC`;
  const [clicks,signups,sales] = await Promise.all([
    rows(pool,`SELECT utm->>'utm_content' AS tag,count(*)::int n FROM counted_clicks WHERE creator_id=$1 AND utm->>'utm_content' ~ '^k[0-9]+$' GROUP BY 1`,[creatorId]),
    rows(pool,`SELECT tag,count(*)::int n FROM (${tagged}) x GROUP BY tag`,[creatorId]),
    rows(pool,`SELECT x.tag,count(DISTINCT x.email_hmac)::int n FROM (${tagged}) x JOIN payments p ON p.email_hmac=x.email_hmac AND p.status='seat' AND p.gross>p.refunded_amount+p.disputed_amount
      JOIN commissions cm ON cm.payment_id=p.id AND cm.creator_id=$1 AND cm.status<>'clawback_owed' GROUP BY x.tag`,[creatorId])]);
  const out = {}, add = (list,key) => { for (const r of list) (out[r.tag.slice(1)] ||= {clicks:0,signups:0,sales:0})[key] = r.n; };
  add(clicks,'clicks'); add(signups,'signups'); add(sales,'sales');
  return out;
}
// Team-wide sign-ups per creative over the last 7 days: a count only, never who.
const teamStats = async (pool,read) => await screens.on(pool,'mobile',read) ? Object.fromEntries((await attrRead.adminCreatives(pool,metrics.window(7))).filter(r => r.signups).map(r => [r.item_id,r.signups])) : Object.fromEntries((await rows(pool,`SELECT tag,count(*)::int n FROM (SELECT DISTINCT ON (r.id) r.id,k.utm->>'utm_content' AS tag
  FROM counted_registrations r JOIN credit_clicks k ON k.cookie_id=r.cookie_id AND k.creator_id=r.creator_id AND k.ts<=r.ts AND k.utm->>'utm_content' ~ '^k[0-9]+$'
  WHERE r.ts>=$1 ORDER BY r.id,k.ts DESC) x GROUP BY tag`,[metrics.window(7).since])).map(r => [r.tag.slice(1),r.n]));
async function kit(s,c,q) {
  const [list,links,stats,perf,team,main] = await Promise.all([require('./kits').library(s.pool,c),hub.campaignLinks(s.pool,c.id),hub.postStats(s.pool,c.id),creativeStats(s.pool,c.id),teamStats(s.pool),require('./onboarding').mainLink(s,c)]);
  const hot = new Set(Object.entries(team).sort((a,b) => b[1]-a[1]).slice(0,3).map(([id]) => id));
  // The feed follows the owner's gallery order in the console, then the old Order number, oldest first on a tie.
  // The same pieces, link and caption as the web kit (hub.kit, portal-data.piece); text-only pieces included.
  const items = list.sort((a,b) => (a.kit_position ?? 1e9)-(b.kit_position ?? 1e9) || a.position-b.position || a.id-b.id).filter(i => (!q.get('platform') || ['any',q.get('platform')].includes(i.platform)) && (!q.get('type') || i.item_type === q.get('type'))).map(i => {
    const piece = kitPiece(i,main,links,stats), copy_text = piece.copy, char_limit = LIMITS[i.platform] || 2200;
    return {id:i.id,platform:i.platform,type:i.item_type,title:i.title,body:i.body,caption:piece.body,link:piece.link,parts:require('../../apps/creator-portal/backend/portal-pages').parts(piece).map(([label,text]) => ({label,text})),image_url:i.image_url ? new URL(i.image_url,s.env.PUBLIC_URL).href : null,media_url:i.media_url ? new URL(i.media_url,s.env.PUBLIC_URL).href : null,media_kind:i.media_kind || null,niche:i.section || 'Anyone',copy_text,char_count:copy_text.length,char_limit,over_limit:copy_text.length>char_limit,banner:!!i.banner,posted_count:stats.byItem[i.id] || 0,results:perf[i.id] || {clicks:0,signups:0,sales:0},team_signups_7d:team[i.id] || 0,hot:hot.has(String(i.id))};
  });
  return {items,platforms:hub.platforms.filter(p => p !== 'any'),types:hub.types};
}
// The kit the team made for this creator, and their plan. kit is null until the team shares one.
async function mine(s,c) {
  const kits = require('./kits'), plans = require('./plans');
  const [k,feed,plan] = await Promise.all([kits.forCreator(s.pool,c.id),kit(s,c,new URLSearchParams()),plans.forCreator(s.pool,c.id)]), by = new Map(feed.items.map(i => [String(i.id),i]));
  return {kit:k && {...k,pieces:k.pieces.filter(x => by.has(x.id)).map(x => ({note:x.note,item:by.get(x.id)}))},
    plan:plan.map(planRow)};
}
const planRow = i => { const plans = require('./plans'); return {id:String(i.id),title:i.title,brief:i.brief,platform:i.platform,due:i.due,state:i.state,label:plans.STATE[i.state],file:i.files[0] || null,count:i.files.length}; };
// What the upload screen needs: whether this creator may send yet, where a draft can go, and the limits.
async function plan(s,c) {
  const plans = require('./plans'), list = await plans.forCreator(s.pool,c.id), next = plans.next(list);
  return {ready:plans.ready(c),emails:!!(await require('./mail').senders(s).catch(() => ({}))).email,most:plans.MOST,next:next ? next.id : null,platforms:content.PLATFORMS.map(id => ({id,name:content.PNAME[id]})),items:list.map(planRow)};
}
// One piece in full. The caption is the words exactly as sent until it is approved, then the words the creator copies.
async function planItem(s,c,id) {
  const plans = require('./plans'), i = await plans.item(s.pool,c.id,id), live = ['approved','posted'].includes(i.state), link = live ? await plans.linkFor(s,c,i) : null;
  return {...planRow(i),ready:plans.ready(c),files:i.files,sent_at:i.draft_at || null,version:i.version || 0,caption:i.caption ? (live ? withAd(i.caption) : i.caption) : '',submitted:i.caption || '',
    link,copy_text:live && i.caption ? copyText(i.caption,link) : null,changes:i.state === 'changes' ? plans.points(i.decline_reason) : [],reason:['closed','declined'].includes(i.state) ? i.decline_reason : null,
    post_url:i.post_url || null,posted_at:i.posted_at || null,kit:i.kit_live ? {id:String(i.kit_item_id),title:i.kit_title} : null,
    earlier:i.drafts.filter(d => d.version !== i.version && d.decline_reason).map(d => ({version:d.version,label:d.status === 'changes' ? 'Changes needed' : 'Declined',reason:d.decline_reason}))};
}
async function leaderboard(s,c,q) {
  const all = await hub.leaderboard(s.store,c.id,q.get('range'),'mobile'), viewer = all.find(r => r.me);
  return {me:{rank:viewer?.rank || null,of:all.length || null},items:all.filter(r => r.rank <= 50 || r.me).map(({rank,name,me,partners,registrations,clicks}) => ({rank,name,me,partners,registrations,clicks}))};
}
// Streak and last post day for the Home line. Days are Brisbane days, the same as hub.postStats.
async function posting(s,c) {
  const st = await hub.postStats(s.pool,c.id), last = (await first(s.pool,"SELECT to_char(max((posted_at AT TIME ZONE 'Australia/Brisbane')::date),'YYYY-MM-DD') d FROM creator_posts WHERE creator_id=$1",[c.id]))?.d || null;
  return {streak:st.streak,week:st.week,last_posted_on:last,posted_today:last === new Date().toLocaleDateString('en-CA',{timeZone:'Australia/Brisbane'})};
}
async function home(s,c) {
  const q = new URLSearchParams(), [e,k,m,board,ann,drop,open] = await Promise.all([earnings(s,c,q),kit(s,c,q),screens.grouped(s.pool,'mobile',c.id,metrics.window(30).since,metrics.window(30).until),leaderboard(s,c,q),hub.items(s.pool,'announcement'),hub.items(s.pool,'drop'),require('./workshops').open(s)]);
  const month = counts(m[c.id] || emptyMetrics());
  const [iso,txt] = (s.env.NEXT_WORKSHOP || '').split('|'), date = new Date(open[0]?.starts_at || iso);
  const next = date > new Date() ? {starts_at:date.toISOString(),label:open[0]?.title || txt || 'Free live workshop',display:date.toLocaleString('en-AU',{timeZone:'Australia/Brisbane',dateStyle:'full',timeStyle:'short'}) + ' Brisbane time'} : null;
  await syncInbox(s,c);
  const pick = hub.postOfDay(k.items);
  return {greeting_name:c.display_name.split(' ')[0],next_move:c.quiz_passed_at && pick ? {title:'Make your next post',why:"Today's pick is ready to copy.",action:'creatorarmy://content/kit'} : null,
    earnings:{available:e.available,pending:e.pending,paid:e.paid,owed:e.owed,can_request:e.can_request,why_not:e.why_not},post_of_day:c.quiz_passed_at ? pick : null,open_tasks:(c.quiz_passed_at ? drop : []).map(({id,title}) => ({id,title,kind:'drop'})),
    month:{...month,sentence:sentence(month,'30')},rank:board.me,announcements:ann.map(({id,title,body,pinned,created_at}) => ({id,title,body_markdown:body,pinned,created_at})),next_workshop:next,unread_notifications:await unread(s,c),posting:await posting(s,c)};
}
async function results(s,c,q) {
  const r = await portal.report(s.pool,c.id,new URLSearchParams({range:q.get('range') || '',type:'outcomes'}),{key:'mobile'});
  const ms = hub.milestones((await screens.grouped(s.pool,'mobile',c.id,new Date(0)))[c.id] || emptyMetrics()), next = ms.find(x => !x.done);
  const perf = await creativeStats(s.pool,c.id), score = x => [x.sales,x.signups,x.clicks];
  const abs = u => u ? new URL(u,s.env.PUBLIC_URL).href : null, live = new Map((await hub.items(s.pool,'content')).filter(i => i.published).map(i => [String(i.id),i]));
  // The post that brought the creator the most: sales, then sign-ups, then clicks.
  const ranked = Object.entries(perf).filter(([id]) => live.has(id)).sort(([,a],[,b]) => { const x = score(b), y = score(a); return x[0]-y[0] || x[1]-y[1] || x[2]-y[2]; });
  const topPosts = ranked.slice(0,1).map(([id,st]) => { const i = live.get(id);
    return {id:i.id,title:i.title,platform:i.platform,image_url:abs(i.image_url || (i.media_kind === 'image' ? i.media_url : null)),video:i.media_kind === 'video',...st}; });
  // On the read API (read_api_mobile) the results carry counts only: no earned column and no amounts (R-92).
  const read = await screens.on(s.pool,'mobile'), stats = read ? l => ({label:l.label,...counts(l),conversion:l.conversion}) : linkStats;
  return {range:r.range.range,current:counts(r.current),previous:r.previous && counts(r.previous),sentence:sentence(r.current,r.range.range),daily:r.daily,
    by_link:r.links.map(stats),by_platform:r.platforms.map(stats),events:r.events.map(e => ({ts:e.ts,kind:e.kind,text:e.kind === 'registration' ? `Sign-up from ${e.label}` : e.kind === 'commission' ? 'Someone you referred joined as a partner' : eventText(e),...(read ? {} : {amount:e.currency ? money(e.amount,e.currency) : null})})),milestones:ms.map(x => ({...x,next:x===next})),best_creative:topPosts[0] || null};
}
const reviewPost = r => ({id:r.id,kind:'review',campaign_title:null,platform:r.platform,url:r.url,status:r.status === 'changes' ? 'rejected' : r.status,reason:hub.REJECT_REASONS[r.reason_code] || null,note:r.reason || null,submitted_at:r.created_at});
const campaignPost = r => ({id:r.id,kind:'campaign',campaign_title:r.title,platform:r.platform,url:r.url,status:r.status,on_hold:!!r.flagged_at,views:Number(r.views),earned:money(r.earned),available_on:r.first_pending && new Date(+r.first_pending + HOLD),submitted_at:r.submitted_at});
async function posts(s,c,q) {
  const filter = q.get('status') || '', p = paging(s,c,q,'posts:'+filter);
  const source = `WITH all_posts AS (
    SELECT id,submitted_at,'campaign' AS kind,status FROM content_submissions WHERE creator_id=$1
    UNION ALL SELECT id,created_at,'review',CASE WHEN status='changes' THEN 'rejected' ELSE status END FROM submissions WHERE creator_id=$1)`;
  const list = await rows(s.pool,source+` SELECT *,submitted_at::text AS stamp FROM all_posts WHERE ($2='' OR status=$2)
    AND ($3::timestamptz IS NULL OR (submitted_at,kind,id)<($3::timestamptz,$4,$5::bigint)) ORDER BY submitted_at DESC,kind DESC,id DESC LIMIT $6`,[c.id,filter,...(p.last || [null,null,null]),p.limit+1]);
  const page = list.slice(0,p.limit), ids = kind => page.filter(x => x.kind === kind).map(x => x.id);
  const [a,b,totals] = await Promise.all([
    content.creatorPosts(s.pool,c.id,null,ids('campaign')),rows(s.pool,'SELECT * FROM submissions WHERE creator_id=$1 AND id=ANY($2::bigint[])',[c.id,ids('review')]),
    rows(s.pool,source+' SELECT status,count(*)::int n FROM all_posts GROUP BY status',[c.id])]);
  const byId = new Map([...a.map(campaignPost),...b.map(reviewPost)].map(r => [r.kind+r.id,r]));
  const last = page.at(-1);
  return {counts:{pending:0,approved:0,rejected:0,...Object.fromEntries(totals.map(t => [t.status,t.n]))},items:page.map(x => byId.get(x.kind+x.id)),next_cursor:list.length>p.limit ? p.cursor([last.stamp,last.kind,last.id]) : null};
}
const board = async (s,c,q) => ({items:(await content.board(s.store,c,q.get('sort'))).map(k => {
  const [label] = cv.cardState(k), req = cv.requirements(k.brief);
  return {id:k.id,title:k.title,payout_type:k.payout_type,payout_label:k.payout_type === 'cpm' ? 'Per 1,000 views' : 'Per post',rate_line:cv.rateLine(k),requirements:req.list,more_requirements:req.more,platforms:k.platforms,state:{label,enabled:['Joined','Apply','Join'].includes(label)}};
})});
const actionLabels = {acceptTerms:'Read and accept the terms',join:'Join campaign',apply:'Apply',addAccount:'Add an account',submit:'Submit a post',opens:'Opens soon',closed:'Closed',termsPending:'Opens once the campaign terms are final',pendingReview:'Application pending',notEligible:'Not open to you',postCap:'Post limit reached'};
async function campaign(s,c,id) {
  const {c:k,m,accounts,posts,version,terms,state} = await content.campaignForCreator(s.store,c,id);
  const enabled = ['acceptTerms','join','apply','addAccount','submit'].includes(state);
  return {id:k.id,title:k.title,brief_markdown:k.brief,terms:cv.campaignTerms(k).map(([label,value]) => ({label,value})),
    cta:{kind:state.replace(/[A-Z]/g,x => '_'+x.toLowerCase()),label:actionLabels[state],enabled,reason:enabled ? null : actionLabels[state]},
    can_leave:!!m && ['joined','applied','approved'].includes(m.status) && !posts.length,declined_reason:m?.decline_reason || null,accounts:accounts.filter(a => a.status !== 'suspended' && k.platforms.includes(a.platform)).map(account),
    terms_doc:{version:version || terms.version,markdown:terms.text},posts:posts.map(campaignPost)};
}
async function postDetail(s,c,id) {
  const d = await content.postDetail(s.store,id,c.id);
  const timeline = [{at:d.submitted_at,kind:'submitted',text:'Submitted'},...d.snaps.map(x => ({at:x.observed_at,kind:'snapshot',text:`${x.status === 'verified' ? x.verified_views : x.reported_views} views ${x.status === 'verified' ? 'verified' : 'reported'}`,source:cv.sourceLabel(x,false),status:x.status})),...d.lines.map(l => ({at:l.ts,kind:'earning',text:`Commission ${money(l.amount-l.reversed_amount,l.currency).display}`}))];
  if (d.reviewed_at) timeline.push({at:d.reviewed_at,kind:d.status,text:d.status});
  return {...campaignPost(d),campaign:{id:d.campaign_id,title:d.title},window_open:d.windowOpen,window_closes_at:d.windowEnds,timeline:timeline.sort((a,b) => a.at-b.at),series:d.snaps.filter(x => x.status === 'verified').map(x => ({views:Number(x.verified_views)}))};
}
// The agreement as the app shows it: the published text (never the unpublished draft), its plain summary, the separate consent ticks, and what this creator has accepted.
async function agreement(s,c) {
  const ag = require('./agreement'), std = await ag.standing(s.pool,c.id), v = std.current;
  if (!v) return {published:false,version:null,text_markdown:'',summary_markdown:'',accepted:false,accepted_at:null,consents:[],message:'The creator agreement is not available yet.',disclosure_markdown:views.content('disclosure')};
  const p = ag.parts(v.body);
  return {published:true,version:v.version,sha256:v.body_sha256,effective_at:v.effective_at,change_summary:v.change_summary,text_markdown:p.clauses,summary_markdown:p.summary,accepted:std.ok && std.onCurrent,
    accepted_at:std.accepted?.accepted_at || null,accepted_version:std.accepted?.version || null,consents:ag.CONSENTS.map(([key,label]) => ({key,label})),disclosure_markdown:views.content('disclosure')};
}
// GET /onboarding: the same eight steps and progress as the portal, from the same records.
async function onboarding(s,c) {
  const ob = require('./onboarding'), st = await ob.refresh(s,c.id);
  return {done:st.done_count,total:st.total,complete:st.complete,completed_at:st.row.onboarding_completed_at,next:st.next?.key || null,
    steps:st.items.map(i => ({key:i.key,number:i.n,title:i.title,why:i.why,required:i.required,done:i.done,locked:i.locked || null,available:i.available,status:i.status,badge:i.badge}))};
}
module.exports = {mine,plan,planItem,sentence,teamStats,creativeStats,me,earnings,links,kit,leaderboard,home,posting,results,inbox,prefs,topics,unread,syncInbox,posts,reviewPost,campaignPost,board,campaign,postDetail,agreement,onboarding,account,payout};
