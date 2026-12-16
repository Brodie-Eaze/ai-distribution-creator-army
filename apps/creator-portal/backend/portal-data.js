// Data for the redesigned creator portal: the shell (profile, badges, bell, palette) and the pieces Home needs.
// Every query is scoped to the session creator. Nothing here returns another creator's name, email or amounts.
const { first, rows, emptyMetrics } = require('../../../backend/lib/store');
const screens = require('../../../backend/engine/attribution/screens');
const metrics = require('../../../backend/lib/metrics');
const hub = require('../../../backend/lib/hub');
const payouts = require('../../../backend/lib/payouts');
const linkLib = require('../../../backend/lib/links');
const { nextWorkshop } = require('../../../backend/lib/console-data');

const TZ = 'Australia/Brisbane';
// Uploaded files live at /media/<sha1>.<ext>. Images and videos are checked apart, so a reel is never used as a photo and the reverse.
const mediaPath = p => /^\/media\/[a-f0-9]{40}\.(png|jpg|webp)$/.test(p || '') ? p : '';
const videoPath = p => /^\/media\/[a-f0-9]{40}\.(mp4|mov)$/.test(p || '') ? p : '';
// The creator agreement: a post that carries the link says it is an ad at the start, clear without tapping "more". So a copied caption
// opens with #ad unless it already opens with it or with the paid partnership label. One further down does not count. The saved words are not changed.
// When #ad goes on the front, a lone #ad closing the caption is the same one said twice, so it is left off what is copied. One that ends a sentence ("this is an #ad") stays.
const withAd = body => /^\s*(#ad(?![\w-])|paid partnership)/i.test(body) ? body : '#ad ' + String(body).replace(/(^|[.!?\u2026)"'\u2019\u201d]|#[\w-]+|\n)\s*#ad\s*$/i, '$1').trimEnd();
// What Copy caption puts on the clipboard. The team's review shows this same text.
const copyText = (body, link) => withAd(body) + (link ? `\n\n${link}` : '');

// A kit piece as the portal and the app show it: the tracked link for its platform, and the exact text Copy caption puts on the clipboard.
// main: the creator's main link (onboarding.mainLink), null while it is locked.
function piece(i, main, links, stats) {
  const link = main && main + '?' + new URLSearchParams({ ...(links[i.platform] ? { utm_source: i.platform, utm_campaign: links[i.platform] } : {}), utm_content: 'k' + i.id });
  const art = mediaPath(i.image_url) || (i.media_kind === 'image' ? mediaPath(i.media_url) : '') || (/^https:\/\//.test(i.image_url || '') ? i.image_url : '');
  return { id: i.id, title: i.title, platform: i.platform, type: i.item_type, banner: !!i.banner, body: withAd(i.body), link, copy: copyText(i.body, link),
    art, video: i.media_kind === 'video' ? videoPath(i.media_url) : '', download: mediaPath(i.media_url) || videoPath(i.media_url), reel: i.media_kind === 'video' || i.item_type === 'reel',
    posted: stats.byItem[i.id] || 0, created: i.created_at };
}
// The owner's gallery order (kit_position) and visibility come straight from hub.kit, the one list of kit pieces.
async function kit(system, c, stats) {
  const { pool, env } = system;
  const [list, links, main] = await Promise.all([require('../../../backend/lib/kits').library(pool, c), hub.campaignLinks(pool, c.id), require('../../../backend/lib/onboarding').mainLink(system, c)]);
  return list.map(i => piece(i, main, links, stats));
}

// The bell: the latest eight things that happened, in plain words. For a draft or a note, amt is its id, so the line can open it. No guest names, ever.
// A referral that joined shows only while some of its commission stands; a refund or void shows as its own reversed line.
// The kit line counts the same pieces the kit page and the app show (items), never hooks or another niche's pieces.
async function bell(pool, c, items = []) {
  const list = await rows(pool, `SELECT * FROM (
    SELECT cm.ts,'joined' AS k,cm.amount-cm.reversed_amount AS amt,'' AS t,cm.payable_at AS pa,p.ts AS pt FROM commissions cm JOIN payments p ON p.id=cm.payment_id
      WHERE cm.creator_id=$1 AND cm.status IN ('pending','paid') AND cm.amount>cm.reversed_amount AND p.status='seat' AND p.currency='aud'
    UNION ALL SELECT COALESCE(cm.reversed_at,cm.ts),'reversed',cm.reversed_amount,'',NULL::timestamptz,NULL::timestamptz FROM commissions cm JOIN payments p ON p.id=cm.payment_id
      WHERE cm.creator_id=$1 AND cm.status<>'clawback_owed' AND cm.reversed_amount>0 AND p.currency='aud'
    UNION ALL SELECT cm.ts,'reversed',-cm.amount,'',NULL,NULL FROM commissions cm JOIN payments p ON p.id=cm.payment_id WHERE cm.creator_id=$1 AND cm.status='clawback_owed' AND p.currency='aud'
    UNION ALL SELECT ts,'signup',0,'',NULL,NULL FROM counted_registrations WHERE creator_id=$1
    UNION ALL SELECT paid_at,'paid',amount_cents,'',NULL,NULL FROM payout_requests WHERE creator_id=$1 AND status='paid' AND paid_at IS NOT NULL AND currency='aud'
    UNION ALL SELECT COALESCE(cancelled_at,requested_at),'cancelled',amount_cents,COALESCE(cancel_reason,''),NULL,NULL FROM payout_requests WHERE creator_id=$1 AND status='cancelled' AND currency='aud'
    UNION ALL SELECT payout_details_changed_at,'details',0,'',NULL,NULL FROM creators WHERE id=$1
    UNION ALL SELECT d.reviewed_at,d.status,i.id,i.title,NULL,NULL FROM plan_drafts d JOIN plan_items i ON i.id=d.plan_item_id WHERE d.creator_id=$1 AND d.status IN ('approved','changes','declined') AND i.removed_at IS NULL
      AND i.posted_at IS NULL AND NOT EXISTS (SELECT 1 FROM plan_drafts n WHERE n.plan_item_id=i.id AND n.version>d.version)
    UNION ALL SELECT created_at,'note',id,title,NULL,NULL FROM hub_items WHERE kind='announcement' AND published AND deleted_at IS NULL
    UNION ALL SELECT p.posted_at,'posted',0,i.title,NULL,NULL FROM creator_posts p JOIN hub_items i ON i.id=p.item_id WHERE p.creator_id=$1
  ) n WHERE ts IS NOT NULL AND ts>now()-interval '60 days' ORDER BY ts DESC LIMIT 8`, [c.id]);
  const notes = list.filter(n => n.k === 'note'), text = notes.length ? await rows(pool, 'SELECT id,body FROM hub_items WHERE id=ANY($1::bigint[])', [notes.map(n => n.amt)]) : [];
  const fresh = items.filter(i => +new Date(i.created) > Date.now() - 7 * 864e5);
  if (fresh.length) list.push({ ts: new Date(Math.max(...fresh.map(i => +new Date(i.created)))), k: 'kit', amt: fresh.length, t: '' });
  return list.sort((a, b) => +new Date(b.ts) - +new Date(a.ts)).slice(0, 8)
    .map(n => ({ ts: n.ts, kind: n.k, amount: Number(n.amt), title: n.t, body: n.k === 'note' ? text.find(t => String(t.id) === String(n.amt))?.body : undefined, until: n.k === 'joined' ? payouts.availableOn({ payable_at: n.pa, payment_ts: n.pt }) : null }));
}

// Context for the shell on every redesigned page.
async function context(system, c, items) {
  const { pool, store, env } = system;
  const [board, lessons, earnings, ws, notes, link, plan, mine, mailer] = await Promise.all([hub.leaderboard(store, c.id, '30'), hub.lessons(pool, c.id), payouts.earnings(pool, c), nextWorkshop(system), bell(pool, c, items), require('../../../backend/lib/onboarding').mainLink(system, c), require('../../../backend/lib/plans').forCreator(pool, c.id), require('../../../backend/lib/kits').forCreator(pool, c.id), require('../../../backend/lib/mail').senders(system).catch(() => ({}))]);
  const me = board.find(r => r.me);
  const newest = items.reduce((m, i) => +new Date(i.created) > m ? +new Date(i.created) : m, 0);
  return { who: { name: c.display_name, photo: mediaPath(c.photo_url) }, rank: me ? { n: me.rank, of: board.length } : null, link, plan, mine, emails: !!mailer.email, ready: require('../../../backend/lib/plans').ready(c),
    kit: items.map(i => ({ id: i.id, title: i.title, platform: i.platform, reel: i.reel, created: i.created })), newest: newest ? new Date(newest).toISOString() : '',
    lessons: { done: lessons.filter(l => l.done).length, of: lessons.length }, hold: earnings.totals.pending, earnings,
    workshop: ws ? { at: ws.startsAt.toISOString(), title: ws.title, zoom: ws.zoom } : null, bell: notes };
}

// Home: today's pick, when the creator last posted, and the week sentence.
async function today(pool, c, items) {
  // Banners are for the top of the gallery, not a post to copy, so the daily pick skips them.
  const posts = items.filter(i => !i.banner), withArt = posts.filter(i => i.art || i.video);
  const pick = hub.postOfDay(withArt.length ? withArt : posts.length ? posts : items);
  const week = (await screens.grouped(pool, 'portal_home', c.id, metrics.window(7).since, metrics.window(7).until))[c.id] || emptyMetrics();
  const seen = await first(pool, `SELECT to_char(max((posted_at AT TIME ZONE '${TZ}')::date),'YYYY-MM-DD') AS last,
    COALESCE(bool_or(item_id=$2 AND (posted_at AT TIME ZONE '${TZ}')::date=(now() AT TIME ZONE '${TZ}')::date),false) AS pick_today FROM creator_posts WHERE creator_id=$1`, [c.id, pick?.id ?? 0]);
  return { pick, week: { clicks: week.clicks, signups: week.registrations, partners: week.partners }, lastPosted: seen.last, postedToday: seen.pick_today };
}

// The newest commission from the last three days, with the dates the referral clicked, signed up and joined.
// The page shows it once per browser; there is no seen flag in the database.
// On the read API (read_api_portal_home) there is none: it names an amount and the day a referral bought (R-92, R-95).
async function celebration(pool, c) {
  if (await screens.on(pool, 'portal_home')) return null;
  const r = await first(pool, `SELECT cm.id,cm.amount-cm.reversed_amount AS amount,p.ts AS joined_at,cm.payable_at,
    (SELECT min(g.ts) FROM counted_registrations g WHERE g.email_hmac=p.email_hmac AND g.creator_id=cm.creator_id) AS workshop_at,
    (SELECT min(k.ts) FROM counted_clicks k WHERE k.creator_id=cm.creator_id AND k.cookie_id IN (SELECT g.cookie_id FROM registrations g WHERE g.email_hmac=p.email_hmac AND g.creator_id=cm.creator_id)) AS clicked_at
    FROM commissions cm JOIN payments p ON p.id=cm.payment_id
    WHERE cm.creator_id=$1 AND cm.status IN ('pending','paid') AND cm.amount>cm.reversed_amount AND p.status='seat' AND p.currency='aud' AND cm.ts>now()-interval '3 days' ORDER BY cm.ts DESC LIMIT 1`, [c.id]);
  return r ? { id: String(r.id), cents: Number(r.amount), clicked: r.clicked_at, workshop: r.workshop_at, joined: r.joined_at, until: payouts.availableOn({ payable_at: r.payable_at, payment_ts: r.joined_at }) } : null;
}

module.exports = { TZ, withAd, copyText, kit, piece, context, today, celebration, mediaPath, videoPath };
