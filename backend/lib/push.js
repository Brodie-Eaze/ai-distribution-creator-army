// Phone pushes through Expo's push service. The app registers Expo tokens (provider 'expo'); APNs-only tokens are skipped.
const { first, rows } = require('./store');
const platform = require('./platform');

const EXPO_URL = 'https://exp.host/--/api/v2/push/send';
const BATCH = 100;

// Queue the "new creative" push once per creative, the first time it is saved as published.
async function queueCreative(db, itemId) {
  const it = await first(db, "SELECT id FROM hub_items WHERE id=$1 AND kind='content' AND published AND deleted_at IS NULL", [itemId]);
  if (!it) return null;
  return platform.jobs.enqueue(db, { kind: 'push_creative', key: `pc:${it.id}`, runAt: new Date(), data: { item_id: Number(it.id) } });
}

// Devices of active creators in the creative's audience who have not turned the topic off and have not had this push yet.
const targets = (pool, item, key) => rows(pool, `SELECT d.id,d.token_enc FROM mobile_devices d
  JOIN mobile_sessions ms ON ms.id=d.session_id JOIN creators c ON c.id=ms.creator_id
  LEFT JOIN mobile_preferences p ON p.creator_id=c.id
  WHERE d.provider='expo' AND c.status='active' AND COALESCE(p.topics->>'creative','true')<>'false'
    AND ($1 IN ('','Anyone') OR COALESCE(c.audience,'') IN ('',$1))
    AND NOT EXISTS (SELECT 1 FROM push_sends s WHERE s.job_key=$2 AND s.device_id=d.id)
  ORDER BY d.id`, [item.section || '', key]);

async function send(s, fetch, key, list, msg) {
  const headers = { 'content-type': 'application/json', accept: 'application/json' };
  if (s.env.EXPO_ACCESS_TOKEN) headers.authorization = 'Bearer ' + s.env.EXPO_ACCESS_TOKEN;
  for (let i = 0; i < list.length; i += BATCH) {
    const batch = list.slice(i, i + BATCH);
    const messages = batch.map(d => ({ to: s.privacy.decrypt(d.token_enc, 'mobile_devices.token'), sound: 'default', ...msg }));
    let res;
    try { res = await fetch(EXPO_URL, { method: 'POST', headers, body: JSON.stringify(messages) }); }
    catch { throw Object.assign(new Error('Expo push unreachable'), { retryable: true }); }
    if (res.status === 429 || res.status >= 500) throw Object.assign(new Error(`Expo push ${res.status}`), { retryable: true });
    if (!res.ok) throw new Error(`Expo push ${res.status}`);
    const tickets = (await res.json()).data || [];
    const sent = [], dead = [];
    batch.forEach((d, n) => {
      const t = tickets[n];
      if (t?.status === 'ok') sent.push(d.id);
      else if (t?.details?.error === 'DeviceNotRegistered') dead.push(d.id);
    });
    if (sent.length) await s.pool.query('INSERT INTO push_sends(job_key,device_id) SELECT $1,unnest($2::bigint[]) ON CONFLICT DO NOTHING', [key, sent]);
    if (dead.length) await s.pool.query('DELETE FROM mobile_devices WHERE id=ANY($1::bigint[])', [dead]);
  }
}

function jobHandler({ fetch = globalThis.fetch } = {}) {
  return async (job, s) => {
    const item = await first(s.pool, "SELECT id,title,section FROM hub_items WHERE id=$1 AND kind='content' AND published AND deleted_at IS NULL", [job.data.item_id]);
    if (!item) return; // unpublished or deleted before the push went out
    await send(s, fetch, job.key, await targets(s.pool, item, job.key), { title: 'New creative', body: item.title, data: { deep_link: `creatorarmy://kit/${item.id}` } });
  };
}

// The creator's own sign-ups and sales. No amounts: the push only says it happened.
const CREATOR_PUSH = {
  'registration.created': { topic: 'registration', title: 'New sign-up', body: 'Someone signed up through your link.', deep_link: 'creatorarmy://home' },
  'sale.created': { topic: 'sale', title: 'New partner', body: 'Someone joined as a partner through your link.', held: 'Someone joined as a partner. We are checking the details before it counts.', deep_link: 'creatorarmy://earnings' },
};
for (const type of Object.keys(CREATOR_PUSH)) platform.events.on(type, (e, db) => e.creator_id
  ? platform.jobs.enqueue(db, { kind: 'push_creator', key: `pe:${e.id}`, runAt: new Date(), data: { creator_id: Number(e.creator_id), type, ref: e.dedupe_key, held: !!e.data?.held } }) : null);
// Setup reminders are queued by lib/mail.js with their own job key, not by a domain event.
CREATOR_PUSH['onboarding.reminder'] = { topic: 'setup', title: 'Finish your setup', body: 'A few steps are open before your link works.', deep_link: 'creatorarmy://onboarding' };

CREATOR_PUSH['kit.ready'] = { topic: 'plan', title: 'Your kit is ready', body: 'Ideas, scripts and content picked for you.', deep_link: 'creatorarmy://content/for-you' };
// Plan alerts, queued by lib/plans.js. A draft's alert opens its piece: the job's ref is the draft, so the link is filled in when it sends.
CREATOR_PUSH['plan.ready'] = { topic: 'plan', title: 'Your plan is ready', body: 'See what to make next.', deep_link: 'creatorarmy://content/for-you' };
CREATOR_PUSH['draft.approved'] = { topic: 'plan', title: 'Draft approved', body: 'You can post it now. Your caption and link are ready to copy.', deep_link: 'creatorarmy://plan' };
CREATOR_PUSH['draft.declined'] = { topic: 'plan', title: 'Your draft needs a change', body: 'See what to change, then send a new version.', deep_link: 'creatorarmy://plan' };
CREATOR_PUSH['draft.closed'] = { topic: 'plan', title: 'Draft declined', body: 'Please do not post it. Open it to see why.', deep_link: 'creatorarmy://plan' };

function creatorHandler({ fetch = globalThis.fetch } = {}) {
  return async (job, s) => {
    const m = CREATOR_PUSH[job.data.type];
    const list = await rows(s.pool, `SELECT d.id,d.token_enc FROM mobile_devices d JOIN mobile_sessions ms ON ms.id=d.session_id JOIN creators c ON c.id=ms.creator_id
      LEFT JOIN mobile_preferences p ON p.creator_id=c.id
      WHERE c.id=$1 AND d.provider='expo' AND c.status='active' AND COALESCE(p.topics->>$2,'true')<>'false'
        AND NOT EXISTS (SELECT 1 FROM push_sends s WHERE s.job_key=$3 AND s.device_id=d.id) ORDER BY d.id`, [job.data.creator_id, m.topic, job.key]);
    // A sign-up through a tagged creative link names that creative, so the creator knows which post is working.
    const reg = job.data.type === 'registration.created' && /^reg:(\d+)$/.exec(job.data.ref || '');
    const post = reg && list.length ? await first(s.pool, `SELECT h.title FROM registrations r JOIN credit_clicks k ON k.cookie_id=r.cookie_id AND k.creator_id=r.creator_id
      AND k.ts<=r.ts AND k.utm->>'utm_content' ~ '^k[0-9]+$' JOIN hub_items h ON h.id=substr(k.utm->>'utm_content',2)::bigint
      WHERE r.id=$1 ORDER BY k.ts DESC LIMIT 1`, [reg[1]]) : null;
    const body = post ? `Someone signed up from your post "${post.title.slice(0, 80)}".` : job.data.held && m.held || m.body;
    const piece = m.deep_link === 'creatorarmy://plan' && list.length ? await first(s.pool, 'SELECT plan_item_id AS id FROM plan_drafts WHERE id=$1', [job.data.ref]) : null;
    await send(s, fetch, job.key, list, { title: m.title, body, data: { deep_link: piece ? `${m.deep_link}/${piece.id}` : m.deep_link } });
  };
}

module.exports = { queueCreative, jobHandler, creatorHandler, EXPO_URL };
