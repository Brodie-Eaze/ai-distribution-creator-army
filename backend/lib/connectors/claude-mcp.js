// The Claude skill fetches public counts through MCP connectors and posts them to /api/connectors/views. This validates that batch.
// Body: { snapshots: [...] } for submitted posts, and/or { accounts: [{ account_id, followers?, posts: [...] }] } for active accounts.
const bad = () => { throw Object.assign(new Error('Invalid request'), { status: 400 }); };
const text = (v, n) => typeof v === 'string' && v.length > 0 && v.length <= n;
const when = v => { const d = new Date(typeof v === 'string' ? v : NaN); if (Number.isNaN(+d)) bad(); return d; };
module.exports = {
  id: 'claude-mcp', label: 'Claude MCP skill', platforms: ['tiktok', 'instagram', 'youtube', 'x', 'facebook'], kind: 'mcp', fields: [],
  ingest(body) {
    if (!body || typeof body !== 'object' || (body.snapshots === undefined && body.accounts === undefined)) bad();
    const snaps = body.snapshots ?? [], accts = body.accounts ?? [];
    if (!Array.isArray(snaps) || !Array.isArray(accts) || snaps.length > 200 || accts.length > 50 || !(snaps.length + accts.length)) bad();
    const snapshots = snaps.map(s => {
      if (!s || typeof s !== 'object' || !text(s.external_id, 200)) bad();
      if (!Number.isSafeInteger(s.submission_id) || s.submission_id < 1 || typeof s.post_url !== 'string' || s.post_url.length > 500) bad();
      return { external_id: s.external_id, submission_id: s.submission_id, post_url: s.post_url, views: s.views, observed_at: when(s.observed_at) };
    });
    let total = 0;
    const accounts = accts.map(a => {
      if (!a || typeof a !== 'object' || !Number.isSafeInteger(a.account_id) || a.account_id < 1 || !Array.isArray(a.posts ?? [])) bad();
      if (a.followers !== undefined && (!Number.isSafeInteger(a.followers) || a.followers < 0)) bad();
      if ((total += (a.posts || []).length) > 200) bad();
      return { account_id: a.account_id, followers: a.followers, posts: (a.posts || []).map(p => {
        if (!p || typeof p !== 'object' || !text(p.external_id, 200) || !text(p.post_url, 500)) bad();
        if (p.posted_at !== undefined && p.posted_at !== null) when(p.posted_at);
        if (p.author !== undefined && p.author !== null && !text(p.author, 80)) bad();
        return { external_id: p.external_id, post_url: p.post_url, posted_at: p.posted_at || null, views: p.views, observed_at: when(p.observed_at), author: p.author || undefined };
      }) };
    });
    return { snapshots, accounts };
  }
};
