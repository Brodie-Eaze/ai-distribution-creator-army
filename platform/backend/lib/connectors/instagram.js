// Instagram API with Instagram Login. A creator logs in on Instagram; we read their profile, recent posts and each post's insights.
// Needs a Creator or Business account. Graph calls take the token as a query param, the only form Meta documents; URLs are never logged.
const GRAPH = 'https://graph.instagram.com', V = 'v27.0';
const SCOPES = 'instagram_business_basic,instagram_business_manage_insights';
const METRICS = ['views', 'reach', 'likes', 'comments', 'shares', 'saved'];
const bad = (res, what) => Object.assign(new Error(), { safe: `Instagram answered ${res.status} to ${what}`, auth: res.status === 400 || res.status === 401 || res.status === 403 });
const at = s => Number.isFinite(s) && s > 0 ? new Date(Date.now() + s * 1000).toISOString() : null;
async function json(fetch, url, what, init = {}) {
  const res = await fetch(url, { redirect: 'error', ...init, headers: { Accept: 'application/json', ...init.headers } });
  if (!res.ok) throw bad(res, what);
  return res.json();
}
const graph = (path, params, access) => { const u = new URL(`${GRAPH}/${V}${path}`); for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v); u.searchParams.set('access_token', access); return u; };

module.exports = {
  id: 'instagram', label: 'Instagram', platforms: ['instagram'], kind: 'api', oauth: true,
  fields: [{ key: 'client_id', label: 'Instagram app ID', required: true }, { key: 'client_secret', label: 'Instagram app secret', secret: true, required: true }],
  authorizeUrl(cfg, redirect, state) {
    const u = new URL('https://www.instagram.com/oauth/authorize');
    u.search = new URLSearchParams({ client_id: cfg.client_id, redirect_uri: redirect, response_type: 'code', scope: SCOPES, state }).toString();
    return u.href;
  },
  // Code for a one-hour token, then that for the 60-day one. Instagram has no separate refresh token.
  async exchange(cfg, redirect, code, { fetch, signal }) {
    const body = new URLSearchParams({ client_id: cfg.client_id, client_secret: cfg.client_secret, grant_type: 'authorization_code', redirect_uri: redirect, code });
    const r = await json(fetch, 'https://api.instagram.com/oauth/access_token', 'the login', { method: 'POST', body, signal });
    const short = Array.isArray(r.data) ? r.data[0] : r;
    if (!short?.access_token || short.user_id == null) throw Object.assign(new Error(), { safe: 'Instagram sent no token' });
    const u = new URL(`${GRAPH}/access_token`);
    u.search = new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: cfg.client_secret, access_token: short.access_token }).toString();
    const long = await json(fetch, u, 'the token exchange', { signal });
    return { userId: String(short.user_id), access: long.access_token, refresh: null, accessExpiresAt: at(long.expires_in), refreshExpiresAt: null, scopes: String(short.permissions || SCOPES) };
  },
  // A long-lived token refreshes itself, once it is a day old, for another 60 days.
  dueForRefresh: link => !!link.access_expires_at && +new Date(link.access_expires_at) - Date.now() < 10 * 86400000 && Date.now() - +new Date(link.refreshed_at || link.linked_at) > 86400000,
  async refresh(cfg, tok, { fetch, signal }) {
    const u = new URL(`${GRAPH}/refresh_access_token`);
    u.search = new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: tok.access }).toString();
    const r = await json(fetch, u, 'the token refresh', { signal });
    return { access: r.access_token, refresh: null, accessExpiresAt: at(r.expires_in), refreshExpiresAt: null };
  },
  async revoke() {}, // Instagram has no revoke call; the creator removes the app in their Instagram settings.
  async profile(tok, { fetch, signal }) {
    const r = await json(fetch, graph('/me', { fields: 'user_id,username,followers_count,media_count' }, tok.access), 'the profile', { signal });
    return { username: String(r.username || '').toLowerCase(), followers: Number.isSafeInteger(r.followers_count) ? r.followers_count : undefined };
  },
  canList: a => a.linked,
  // The 25 newest posts and their lifetime insights. Albums have no insights, so they are skipped.
  async listPosts(account, cfg, ctx) {
    const tok = await ctx.session(), observed = new Date().toISOString();
    const [me, media] = await Promise.all([this.profile(tok, ctx),
      json(ctx.fetch, graph('/me/media', { fields: 'id,permalink,timestamp,media_type,like_count,comments_count', limit: '25' }, tok.access), 'the post list', { signal: ctx.signal })]);
    const items = (Array.isArray(media.data) ? media.data : []).filter(m => m.media_type !== 'CAROUSEL_ALBUM' && typeof m.permalink === 'string');
    const posts = await Promise.all(items.map(async m => {
      const ins = await json(ctx.fetch, graph(`/${encodeURIComponent(m.id)}/insights`, { metric: METRICS.join(',') }, tok.access), 'post insights', { signal: ctx.signal }).catch(() => null);
      const metric = n => { const v = ins?.data?.find(d => d.name === n)?.values?.[0]?.value; return Number.isSafeInteger(v) && v >= 0 ? v : undefined; };
      const metrics = { likes: metric('likes') ?? m.like_count, comments: metric('comments') ?? m.comments_count, reach: metric('reach'), shares: metric('shares'), saves: metric('saved') };
      return { external_id: `instagram:${m.id}:${observed}`, post_url: m.permalink.slice(0, 500), posted_at: m.timestamp || null, views: metric('views'), observed_at: observed, author: me.username, metrics };
    }));
    return { followers: me.followers, posts: posts.filter(p => p.views !== undefined) };
  },
  async fetchViews() { return []; } // Submitted posts get their counts from listPosts.
};
