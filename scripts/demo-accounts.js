// Local demo only: fake social accounts, posts and view counts on the throwaway hubdemo database. Source is labelled demo.
// Run once after .demo.js has created the demo creators: node scripts/demo-accounts.js <postgres socket dir>
const { Pool } = require('pg');
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const content = require('../backend/lib/content');
const accounts = require('../backend/lib/accounts');
const env = { DATA_KEY: 'cd'.repeat(32), HMAC_KEY: 'demo-key-'.repeat(4) };
const DAY = 86400000;
// [creator id, platform, handle, status]. Handles are made up.
const PLAN = [[1, 'instagram', 'maya.reid.demo', 'active'], [1, 'youtube', 'mayareiddemo', 'pending'], [2, 'tiktok', 'jordancole.demo', 'active'], [2, 'x', 'jordan_demo', 'pending'],
  [3, 'youtube', 'samokafordemo', 'active'], [3, 'instagram', 'sam.okafor.demo', 'suspended'], [4, 'facebook', 'lee.tran.demo', 'pending'], [4, 'tiktok', 'leetran.demo', 'suspended']];
const postUrl = (platform, handle, n) => ({ tiktok: `https://www.tiktok.com/@${handle}/video/73100000000${n}`, instagram: `https://www.instagram.com/reel/Demo${n}Reel/`,
  youtube: `https://www.youtube.com/shorts/demo${n}clip`, x: `https://x.com/${handle}/status/18600000000${n}`, facebook: `https://www.facebook.com/reel/90000000${n}` })[platform];
let seed = 7;
const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;

(async () => {
  const pool = new Pool({ host: process.argv[2], database: 'hubdemo' }), store = new Store(pool, privacy(env));
  if ((await pool.query('SELECT 1 FROM content_account_posts LIMIT 1')).rows.length) { console.log('demo accounts already seeded'); return pool.end(); }
  for (const [creatorId, platform, handle, status] of PLAN) {
    await content.declareAccount(store, { id: creatorId }, { platform, handle });
    const id = (await pool.query('SELECT id FROM content_accounts WHERE creator_id=$1 AND platform=$2 AND removed_at IS NULL ORDER BY id DESC LIMIT 1', [creatorId, platform])).rows[0].id;
    // Suspended accounts were active once, so they carry history.
    if (status !== 'pending') await accounts.setStatus(pool, [id], 'active', { confirmed: true, by: 'demo seed' });
  }
  let n = 100;
  const active = (await pool.query("SELECT a.id,a.platform,a.handle_enc,a.status FROM content_accounts a WHERE a.status='active' ORDER BY a.id")).rows;
  for (const a of active) {
    const handle = store.privacy.decrypt(a.handle_enc, content.HANDLE_CTX);
    const sub = (await pool.query('SELECT url FROM content_submissions WHERE account_id=$1 LIMIT 1', [a.id])).rows[0];
    const urls = [...(sub ? [sub.url] : []), ...Array.from({ length: 3 + Math.floor(rnd() * 3) }, () => postUrl(a.platform, handle, n++))];
    for (const [i, url] of urls.entries()) {
      const posted = new Date(Date.now() - (4 + Math.floor(rnd() * 24)) * DAY), key = content.postKey(url);
      const p = (await pool.query("INSERT INTO content_account_posts(account_id,post_key,url,posted_at,found_by,first_seen_at,ignored_at) VALUES($1,$2,$3,$4,'demo',$4,$5) RETURNING id",
        [a.id, key, url, posted, i === urls.length - 1 && !sub ? new Date() : null])).rows[0];
      const top = 2000 + Math.floor(rnd() * 60000);
      for (let t = +posted + DAY / 2, k = 1; t < Date.now(); t += DAY, k++)
        await pool.query("INSERT INTO content_account_post_views(post_id,source,external_id,views,observed_at) VALUES($1,'demo',$2,$3,$4)", [p.id, `demo:${p.id}:${k}`, Math.round(top * (1 - Math.exp(-k / 4))), new Date(t)]);
    }
    for (let d = 6; d >= 0; d--) await pool.query("INSERT INTO content_account_syncs(account_id,source,result,detail,ts) VALUES($1,'demo',$2,$3,$4)",
      [a.id, d === 3 ? 'error' : 'ok', d === 3 ? 'Demo: the actor timed out' : `${urls.length} of ${urls.length} counts stored`, new Date(Date.now() - d * DAY)]);
    await pool.query("UPDATE content_accounts SET last_sync_at=now(),last_sync_status='ok',last_sync_source='demo',follower_count=$2,follower_count_at=now() WHERE id=$1", [a.id, 1000 + Math.floor(rnd() * 40000)]);
  }
  for (const [creatorId, platform, , status] of PLAN.filter(p => p[3] === 'suspended')) {
    const id = (await pool.query('SELECT id FROM content_accounts WHERE creator_id=$1 AND platform=$2 ORDER BY id DESC LIMIT 1', [creatorId, platform])).rows[0].id;
    await accounts.setStatus(pool, [id], status, { by: 'demo seed' });
    await pool.query("INSERT INTO content_account_syncs(account_id,source,result,detail) VALUES($1,'demo','refused','Account is suspended')", [id]);
  }
  console.log('demo accounts seeded');
  await pool.end();
})();
