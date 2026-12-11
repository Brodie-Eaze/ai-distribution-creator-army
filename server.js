// Creator Army site: static files + one relay that sends applications to a GHL inbound webhook.
// The hook URL lives in the GHL_HOOK env var so it is never shipped to the browser.
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = __dirname, PORT = process.env.PORT || 3000, HOOK = process.env.GHL_HOOK || '';
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const PUBLIC = /^\/(index\.html|base\.css|base\.js|apps\.css|apps\.js|img\/[\w\/.-]+|vid\/[\w\/.-]+)?$/;

const str = (v, n = 300) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const url = v => { const s = str(v, 500); return /^https?:\/\/\S+\.\S+$/.test(s) ? s : ''; };
// Only these fields leave the server, each length-capped.
function clean(b) {
  const platforms = (Array.isArray(b.platforms) ? b.platforms : []).slice(0, 8)
    .map(p => ({ name: str(p.name, 40), link: url(p.link), audience: str(p.audience, 40) })).filter(p => p.name && p.link);
  return {
    first_name: str(b.first_name, 80), last_name: str(b.last_name, 80), email: str(b.email, 200), phone: str(b.phone, 40),
    location: str(b.location, 120), platforms, platform_list: platforms.map(p => p.name).join(', '),
    platform_links: platforms.map(p => `${p.name}: ${p.link} (${p.audience})`).join('\n'),
    niche: str(b.niche), audience: str(b.audience), post_frequency: str(b.post_frequency, 60), on_camera: str(b.on_camera, 60),
    best_posts: [b.post1, b.post2, b.post3].map(url).filter(Boolean).join('\n'), media_kit: url(b.media_kit),
    brand_work: str(b.brand_work, 500), why: str(b.why, 1500),
    consent: b.consent === true, consent_text: str(b.consent_text, 400), consent_at: new Date().toISOString(),
    source: 'Creator Army application', utm: Object.fromEntries(Object.entries(b.utm || {}).slice(0, 8).map(([k, v]) => [str(k, 30), str(v, 200)])),
    page: str(b.page, 300),
  };
}
const ok = a => a.first_name && a.last_name && /^\S+@\S+\.\S+$/.test(a.email) && a.phone && a.platforms.length && a.consent;

const hits = new Map(); // shortcut: in-memory rate limit, resets on deploy; move to a store if spam gets real
const limited = ip => { const now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < 6e5); h.push(now); hits.set(ip, h); return h.length > 5; };

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'POST' && u.pathname === '/api/apply') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 2e4) req.destroy(); });
    req.on('end', async () => {
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      let b; try { b = JSON.parse(body); } catch { return res.writeHead(400).end(); }
      if (b.company) return res.writeHead(200).end(); // honeypot: bots fill it, people never see it
      if (limited(ip)) return res.writeHead(429).end();
      const a = clean(b);
      if (!ok(a)) return res.writeHead(400).end();
      if (!HOOK) { console.error('apply: GHL_HOOK not set'); return res.writeHead(503).end(); }
      try {
        const r = await fetch(HOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(a) });
        if (!r.ok) console.error('apply: GHL HTTP', r.status); // never log the applicant's details
        res.writeHead(r.ok ? 200 : 502).end();
      } catch (e) { console.error('apply: relay failed', e.message); res.writeHead(502).end(); }
    });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
  if (!PUBLIC.test(u.pathname) || u.pathname.includes('..')) { res.writeHead(302, { Location: '/' }); return res.end(); }
  const file = path.join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname);
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(302, { Location: '/' }); return res.end(); }
    const ext = path.extname(file), html = ext === '.html';
    const h = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': html ? 'no-cache' : 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' };
    // iPhone Safari will not play video without byte ranges
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let start = 0, end = st.size - 1, code = 200;
    if (m && (m[1] || m[2])) {
      start = m[1] ? +m[1] : Math.max(0, st.size - +m[2]); end = m[1] && m[2] ? Math.min(+m[2], end) : end;
      if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      code = 206; h['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
    }
    h['Content-Length'] = end - start + 1;
    res.writeHead(code, h);
    req.method === 'HEAD' ? res.end() : fs.createReadStream(file, { start, end }).pipe(res);
  });
}).listen(PORT, () => console.log('creator army on', PORT));
