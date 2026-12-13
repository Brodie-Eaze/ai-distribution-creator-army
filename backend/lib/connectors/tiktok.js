// TikTok Login Kit and Display API. A creator logs in on TikTok; we read their profile stats and their public videos' counts.
// Access tokens last hours and each refresh returns a new refresh token, which replaces the old one at once.
const API = 'https://open.tiktokapis.com/v2';
const SCOPES = 'user.info.basic,user.info.profile,user.info.stats,video.list';
const at = s => Number.isFinite(s) && s > 0 ? new Date(Date.now() + s * 1000).toISOString() : null;
const count = v => Number.isSafeInteger(v) && v >= 0 ? v : undefined;
async function call(fetch, url, what, init) {
  const res = await fetch(url, { redirect: 'error', ...init, headers: { Accept: 'application/json', ...init.headers } });
  const body = await res.json().catch(() => ({}));
  // Token endpoints answer { error, error_description }; data endpoints answer { data, error: { code } } with code 'ok' on success.
  const code = typeof body.error === 'string' ? body.error : body.error?.code && body.error.code !== 'ok' ? body.error.code : null;
  if (!res.ok || code) throw Object.assign(new Error(), { safe: `TikTok answered ${res.status}${code ? ' ' + String(code).slice(0, 40) : ''} to ${what}`, auth: res.status === 401 || /invalid_grant|access_token_invalid|scope_not_authorized|invalid_token/.test(String(code)) });
  return body;
}
const form = (fetch, path, what, fields, signal) => call(fetch, `${API}${path}`, what, { method: 'POST', signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) });
const tokens = r => ({ userId: String(r.open_id || ''), access: r.access_token, refresh: r.refresh_token, accessExpiresAt: at(r.expires_in), refreshExpiresAt: at(r.refresh_expires_in), scopes: String(r.scope || '') });

module.exports = {
  id: 'tiktok', label: 'TikTok', platforms: ['tiktok'], kind: 'api', oauth: true,
  fields: [{ key: 'client_key', label: 'TikTok client key', required: true }, { key: 'client_secret', label: 'TikTok client secret', secret: true, required: true }],
  authorizeUrl(cfg, redirect, state) {
    const u = new URL('https://www.tiktok.com/v2/auth/authorize/');
    u.search = new URLSearchParams({ client_key: cfg.client_key, scope: SCOPES, response_type: 'code', redirect_uri: redirect, state }).toString();
    return u.href;
  },
  async exchange(cfg, redirect, code, { fetch, signal }) {
    const t = tokens(await form(fetch, '/oauth/token/', 'the login', { client_key: cfg.client_key, client_secret: cfg.client_secret, code, grant_type: 'authorization_code', redirect_uri: redirect }, signal));
    if (!t.access || !t.refresh || !t.userId) throw Object.assign(new Error(), { safe: 'TikTok sent no token' });
    return t;
  },
  dueForRefresh: link => !link.access_expires_at || +new Date(link.access_expires_at) - Date.now() < 5 * 60000,
  async refresh(cfg, tok, { fetch, signal }) {
    const t = tokens(await form(fetch, '/oauth/token/', 'the token refresh', { client_key: cfg.client_key, client_secret: cfg.client_secret, grant_type: 'refresh_token', refresh_token: tok.refresh }, signal));
    if (!t.access || !t.refresh) throw Object.assign(new Error(), { safe: 'TikTok sent no token', auth: true });
    return t;
  },
  async revoke(cfg, tok, { fetch, signal }) { await form(fetch, '/oauth/revoke/', 'the disconnect', { client_key: cfg.client_key, client_secret: cfg.client_secret, token: tok.access }, signal); },
  async profile(tok, { fetch, signal }) {
    const r = await call(fetch, `${API}/user/info/?fields=open_id,username,follower_count,likes_count,video_count`, 'the profile', { signal, headers: { Authorization: `Bearer ${tok.access}` } });
    const u = r.data?.user || {};
    return { username: String(u.username || '').toLowerCase(), followers: count(u.follower_count) };
  },
  canList: a => a.linked,
  // Up to 40 newest public videos. The post link is built from the handle and id, so it always matches the account.
  async listPosts(account, cfg, ctx) {
    const tok = await ctx.session(), observed = new Date().toISOString(), posts = [];
    const me = await this.profile(tok, ctx);
    let cursor;
    for (let page = 0; page < 2; page++) {
      const r = await call(ctx.fetch, `${API}/video/list/?fields=id,create_time,view_count,like_count,comment_count,share_count`, 'the video list',
        { method: 'POST', signal: ctx.signal, headers: { Authorization: `Bearer ${tok.access}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cursor ? { max_count: 20, cursor } : { max_count: 20 }) });
      for (const v of Array.isArray(r.data?.videos) ? r.data.videos : []) {
        if (!/^\d{5,30}$/.test(String(v.id))) continue;
        posts.push({ external_id: `tiktok:${v.id}:${observed}`, post_url: `https://www.tiktok.com/@${encodeURIComponent(me.username || account.handle)}/video/${v.id}`,
          posted_at: Number.isFinite(v.create_time) ? new Date(v.create_time * 1000).toISOString() : null, views: v.view_count, observed_at: observed,
          metrics: { likes: count(v.like_count), comments: count(v.comment_count), shares: count(v.share_count) } });
      }
      if (!r.data?.has_more || !r.data.cursor) break;
      cursor = r.data.cursor;
    }
    return { followers: me.followers, posts };
  },
  async fetchViews() { return []; }
};
