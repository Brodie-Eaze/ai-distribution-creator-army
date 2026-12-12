// Shared setup for html-pages.test.js and html-serve.test.js: own Postgres schema (TEST_DATABASE_URL or local initdb),
// migrations up to and including 019-html-pages, and a minimal zip writer for building test archives.
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { Pool } = require('pg');
const { migrate } = require('../backend/lib/db');
const { privacy } = require('../backend/lib/security');
const { Store } = require('../backend/lib/store');
const { cleanApplication } = require('../backend/lib/input');

const hasPostgres = spawnSync('initdb', ['--version']).status === 0;
const skip = !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false;

async function setup(t) {
  let dir, config, control, pool;
  const schema = 'test_' + crypto.randomBytes(8).toString('hex');
  const mig = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-html-mig-'));
  t.after(async () => {
    try {
      if (pool) await pool.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      fs.rmSync(mig, { recursive: true, force: true });
      if (dir) {
        try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch { /* Startup may have failed. */ }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-html-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  const src = path.join(__dirname, '../database/migrations');
  for (const file of fs.readdirSync(src).filter(x => x.endsWith('.sql') && x <= '019-html-pages.sql')) fs.copyFileSync(path.join(src, file), path.join(mig, file));
  await migrate(pool, mig); await migrate(pool, mig);
  const env = { DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'html-pages-test-key-'.repeat(3), PUBLIC_URL: 'https://app.example.test', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat' };
  const p = privacy(env), store = new Store(pool, p, env), system = { pool, privacy: p, env, store, log: () => {} };
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const setting = (key, value) => pool.query('INSERT INTO platform_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=$2', [key, String(value)]);
  const approve = async (email, handle, first = 'Pat') => (await store.approve((await store.apply(cleanApplication({ first_name: first, last_name: 'Creator', email,
    phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: `https://instagram.com/${handle}`, audience: '1k to 10k' }] }), 'ip')).id)).creator;
  return { pool, env, system, store, row, setting, approve };
}

// Minimal zip writer. entry: { name, data, method = 8, flags = 0, mode (unix), madeBy, crc, usize, extra, descriptor }
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
function zip(entries, { zip64Locator = false, disk = 0 } = {}) {
  const locals = [], central = [];
  let off = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name), data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data ?? '');
    const method = e.method ?? 8, body = method === 8 ? zlib.deflateRawSync(data) : data;
    const crc = e.crc ?? zlib.crc32(data), usize = e.usize ?? data.length, flags = e.flags ?? 0, extra = e.extra || Buffer.alloc(0);
    const desc = flags & 8;
    const local = Buffer.concat([u32(0x04034b50), u16(20), u16(flags), u16(method), u16(0), u16(0), u32(desc ? 0 : crc), u32(desc ? 0 : body.length), u32(desc ? 0 : usize),
      u16(name.length), u16(0), name, body, desc ? Buffer.concat([u32(0x08074b50), u32(e.descriptorCrc ?? crc), u32(body.length), u32(usize)]) : Buffer.alloc(0)]);
    const madeBy = e.madeBy ?? (e.mode != null ? 0x0314 : 0x0014), ext = e.mode != null ? (e.mode << 16) >>> 0 : 0;
    central.push(Buffer.concat([u32(0x02014b50), u16(madeBy), u16(20), u16(flags), u16(method), u16(0), u16(0), u32(crc), u32(e.csize ?? body.length), u32(usize),
      u16(name.length), u16(extra.length), u16(0), u16(0), u16(0), u32(ext), u32(off), name, extra]));
    locals.push(local); off += local.length;
  }
  const cd = Buffer.concat(central);
  const loc = zip64Locator ? Buffer.concat([u32(0x07064b50), Buffer.alloc(16)]) : Buffer.alloc(0);
  const eocd = Buffer.concat([u32(0x06054b50), u16(disk), u16(0), u16(entries.length), u16(entries.length), u32(cd.length), u32(off), u16(0)]);
  return Buffer.concat([...locals, cd, loc, eocd]);
}

module.exports = { skip, setup, zip };
