// Local demo only: fake sample creators on a throwaway database. Usage: node scripts/demo-server.js <postgres socket dir>. Never deploy.
const crypto = require('node:crypto'), fs = require('node:fs');
const { Pool } = require('pg');
const { createServer } = require('../backend/server');
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const { cleanApplication, cleanRegistration } = require('../backend/lib/input');
const hub = require('../backend/lib/hub');
const S = process.argv[2];
const env = { DATABASE_URL: 'postgresql://localhost/hubdemo', DATA_KEY: 'cd'.repeat(32), HMAC_KEY: 'demo-key-'.repeat(4), ADMIN_PASSWORD: 'demo-admin-local-only',
  STRIPE_WEBHOOK_SECRET: 'whsec_demo_local_only', STRIPE_SEAT_PRODUCT_IDS: 'prod_demo_seat',
  PUBLIC_URL: 'http://localhost:4502', NEXT_WORKSHOP: '2026-12-18T19:00:00+10:00|Free live workshop: AI Distribution partners' };
(async () => {
  const pool = new Pool({ host: S, database: 'hubdemo' });
  const server = await createServer({ pool, env, log: console.log });
  await server.system.initial;
  const store = new Store(pool, privacy(env));
  if ((await pool.query('SELECT 1 FROM creators')).rows.length) return server.listen(4502, '127.0.0.1', () => console.log('demo on 4502'));
  const people = [['Maya', 'Reid'], ['Jordan', 'Cole'], ['Sam', 'Okafor'], ['Lee', 'Tran']];
  const out = [];
  for (const [i, [first, last]] of people.entries()) {
    const app = await store.apply(cleanApplication({ first_name: first, last_name: last, email: `${first.toLowerCase()}@demo.test`, phone: '0400000000', consent: true,
      platforms: [{ name: 'Instagram', link: `https://instagram.com/${first.toLowerCase()}`, audience: '10k to 100k' }], niche: 'Business', why: 'I talk about AI tools with my audience.' }), 'ip');
    const c = await store.approve(app.id); out.push(c);
    const linkId = (await pool.query('SELECT id FROM creator_links WHERE creator_id=$1 AND is_default', [c.creator.id])).rows[0].id;
    for (let k = 0; k < [42, 18, 9, 3][i]; k++) {
      const cid = crypto.randomBytes(32).toString('base64url').slice(0, 43);
      await store.click(c.creator, cid, 'ip' + k, 'demo', { utm_source: ['instagram', 'tiktok', 'youtube'][k % 3] }, null, { linkId });
      if (k % 3 === 0) await store.register(cleanRegistration({ first_name: 'Guest', last_name: String(k), email: `g${i}-${k}@demo.test`, phone: '0400000001', consent: true }), { ca_cid: cid, ca_ref: c.creator.code }, 'ip' + k);
    }
  }
  await pool.query("INSERT INTO applications(email_hmac,payload_enc,ip_hmac) SELECT 'x', payload_enc, 'ip' FROM applications LIMIT 1");
  const lessons = (await pool.query("SELECT id FROM hub_items WHERE kind='lesson' ORDER BY section,position LIMIT 2")).rows;
  for (const l of lessons) await hub.complete(pool, out[0].creator.id, l.id);
  fs.writeFileSync(`${S}/hubdemo-links.txt`, out.map(c => `http://localhost:4502/start/${c.onboarding}`).join('\n') + '\n');
  server.listen(4502, '127.0.0.1', () => console.log('demo on 4502'));
})();
