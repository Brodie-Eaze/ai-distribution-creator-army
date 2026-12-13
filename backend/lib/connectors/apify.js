// Apify REST: run an actor the owner picked and read its dataset. Only public post URLs are sent. The token goes in the Authorization header.
const { postKey } = require('../content');
const HOST = 'https://api.apify.com';
const PLATFORMS = ['tiktok', 'instagram', 'youtube', 'x', 'facebook'];
const NAME = { tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube', x: 'X', facebook: 'Facebook' };
const actorOk = (actor, platform) => { if (!/^[\w.~-]{1,100}$/.test(actor)) throw Object.assign(new Error(), { safe: `The ${platform} actor id is not valid` }); };
const runActor = async (actor, input, config, { fetch, signal }) => {
  const res = await fetch(`${HOST}/v2/acts/${encodeURIComponent(actor)}/run-sync-get-dataset-items`, { method: 'POST', redirect: 'error', signal,
    headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(input) });
  if (!res.ok) throw Object.assign(new Error(), { safe: `Apify answered ${res.status}` });
  const items = await res.json();
  return Array.isArray(items) ? items : [];
};
module.exports = {
  // fetchViews(posts): counts for submitted posts. listPosts(account): posts and counts on one active account.
  id: 'apify', label: 'Apify', platforms: PLATFORMS, kind: 'api',
  fields: [{ key: 'token', label: 'API token', secret: true, required: true },
    ...PLATFORMS.map(p => ({ key: 'actor_' + p, label: `${{ tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube', x: 'X', facebook: 'Facebook' }[p]} actor id` })),
    { key: 'input_field', label: 'Actor input field that takes the list of post URLs', required: true },
    { key: 'url_field', label: 'Dataset field holding the post URL', required: true },
    { key: 'views_field', label: 'Dataset field holding the view count', required: true },
    // Account listing: optional. A platform with no profile actor is not listed.
    ...PLATFORMS.map(p => ({ key: 'profile_actor_' + p, label: `${NAME[p]} profile actor id, lists an account's posts` })),
    { key: 'profile_input_field', label: 'Profile actor input field that takes the list of profile links' },
    { key: 'posted_field', label: 'Dataset field holding when the post went up' },
    { key: 'followers_field', label: 'Dataset field holding the follower count' },
    { key: 'author_field', label: 'Dataset field holding the post author handle, confirms Instagram, YouTube and Facebook posts' }],
  canList: (a, config) => !!(config['profile_actor_' + a.platform] && config.profile_input_field),
  // One active account: its public profile link goes to the actor; the creator's name never does.
  async listPosts(account, config, ctx) {
    const actor = config['profile_actor_' + account.platform];
    actorOk(actor, account.platform);
    const items = await runActor(actor, { [config.profile_input_field]: [account.profile_url] }, config, ctx), observed = new Date().toISOString();
    let followers;
    const posts = [];
    for (const item of items) {
      const f = config.followers_field && item?.[config.followers_field];
      if (Number.isSafeInteger(f) && f >= 0) followers = f;
      const url = item?.[config.url_field], v = item?.[config.views_field];
      // Items with a link are passed on even when unreadable, so the sync log counts them as refused instead of dropping them silently.
      if (typeof url !== 'string' || !url) continue;
      const posted = config.posted_field && typeof item[config.posted_field] === 'string' && !Number.isNaN(+new Date(item[config.posted_field])) ? item[config.posted_field] : null;
      const author = config.author_field && typeof item[config.author_field] === 'string' ? item[config.author_field] : undefined;
      posts.push({ external_id: `apify:${postKey(url, account.platform) || 'unread:' + posts.length}:${observed}`, post_url: url.slice(0, 600), posted_at: posted, views: v, observed_at: observed, author });
    }
    return { followers, posts };
  },
  async fetchViews(posts, config, { fetch, signal }) {
    const out = [];
    let errors = 0;
    for (const platform of PLATFORMS) {
      const mine = posts.filter(p => p.platform === platform), actor = config['actor_' + platform];
      if (!mine.length || !actor) continue;
      actorOk(actor, platform);
      const byKey = new Map(mine.map(p => [p.post_key, p]));
      const items = await runActor(actor, { [config.input_field]: mine.map(p => p.post_url) }, config, { fetch, signal }), observed = new Date().toISOString();
      for (const item of items) {
        const key = typeof item?.[config.url_field] === 'string' ? postKey(item[config.url_field], platform) : null, p = key && byKey.get(key), v = item?.[config.views_field];
        if (!p) continue;
        if (!Number.isSafeInteger(v) || v < 0) { errors++; continue; }
        out.push({ submission_id: p.submission_id, views: v, observed_at: observed, external_id: `apify:${p.submission_id}:${observed}` });
      }
    }
    out.errors = errors;
    return out;
  }
};
