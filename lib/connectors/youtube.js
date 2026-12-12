// YouTube Data API videos.list, part=statistics. Public view counts only. The key goes in a header, never in the URL.
const HOST = 'https://www.googleapis.com/youtube/v3/videos';
module.exports = {
  id: 'youtube', label: 'YouTube Data API', platforms: ['youtube'], kind: 'api',
  fields: [{ key: 'api_key', label: 'API key', secret: true, required: true }],
  async fetchViews(posts, config, { fetch, signal }) {
    const out = [], byId = new Map(posts.map(p => [p.post_key.slice('youtube:'.length), p]));
    const ids = [...byId.keys()];
    for (let i = 0; i < ids.length; i += 50) {
      const u = new URL(HOST);
      u.searchParams.set('part', 'statistics'); u.searchParams.set('id', ids.slice(i, i + 50).join(','));
      const res = await fetch(u, { headers: { 'X-goog-api-key': config.api_key, Accept: 'application/json' }, redirect: 'error', signal });
      if (!res.ok) throw Object.assign(new Error(), { safe: `YouTube answered ${res.status}` });
      const body = await res.json(), observed = new Date().toISOString();
      for (const item of Array.isArray(body.items) ? body.items : []) {
        const p = byId.get(item.id), raw = item.statistics?.viewCount;
        if (!p || typeof raw !== 'string' || !/^\d{1,15}$/.test(raw)) continue;
        out.push({ submission_id: p.submission_id, views: Number(raw), observed_at: observed, external_id: `youtube:${item.id}:${observed}` });
      }
    }
    return out;
  }
};
