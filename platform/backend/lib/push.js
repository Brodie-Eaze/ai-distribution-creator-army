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

function jobHandler({ fetch = globalThis.fetch } = {}) {
  return async (job, s) => {
    const item = await first(s.pool, "SELECT id,title,section FROM hub_items WHERE id=$1 AND kind='content' AND published AND deleted_at IS NULL", [job.data.item_id]);
    if (!item) return; // unpublished or deleted before the push went out
    const list = await targets(s.pool, item, job.key);
    const headers = { 'content-type': 'application/json', accept: 'application/json' };
    if (s.env.EXPO_ACCESS_TOKEN) headers.authorization = 'Bearer ' + s.env.EXPO_ACCESS_TOKEN;
    for (let i = 0; i < list.length; i += BATCH) {
      const batch = list.slice(i, i + BATCH);
      const messages = batch.map(d => ({ to: s.privacy.decrypt(d.token_enc, 'mobile_devices.token'), sound: 'default', title: 'New creative', body: item.title,
        data: { deep_link: `creatorarmy://kit/${item.id}` } }));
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
      if (sent.length) await s.pool.query('INSERT INTO push_sends(job_key,device_id) SELECT $1,unnest($2::bigint[]) ON CONFLICT DO NOTHING', [job.key, sent]);
      if (dead.length) await s.pool.query('DELETE FROM mobile_devices WHERE id=ANY($1::bigint[])', [dead]);
    }
  };
}

module.exports = { queueCreative, jobHandler, EXPO_URL };
