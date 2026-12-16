// How much space applicant files take. Reads only, and prints totals only: no file names, people or dates.
// Usage: node scripts/portfolio-storage.js   (DATABASE_URL, DATA_KEY, HMAC_KEY and UPLOADS_DIR, as the app has them)
// "Not named by a saved application" is not the same as unwanted. It includes files from forms still being filled in, from people who
// applied before, from applications passed on while the database was down, and from erased creators. Never delete from this count.
const fs = require('node:fs'), path = require('node:path'), { Pool } = require('pg');
const { poolConfig } = require('../backend/lib/db'), { privacy } = require('../backend/lib/security'), { Store } = require('../backend/lib/store');
(async () => {
  const env = process.env, folder = path.join(env.UPLOADS_DIR, 'portfolio'), pool = new Pool({ ...poolConfig(env), options: '-c default_transaction_read_only=on' });
  try {
    const files = fs.existsSync(folder) ? fs.readdirSync(folder).map(name => ({ name, size: fs.statSync(path.join(folder, name), { throwIfNoEntry: false })?.size || 0 })) : [];
    const named = new Set((await new Store(pool, privacy(env), env).applications()).flatMap(a => a.data.portfolio || []));
    const say = (label, list) => console.log(`${label}: ${list.length} files, ${(list.reduce((n, f) => n + f.size, 0) / 1048576).toFixed(1)} MB`);
    const part = f => f.name.endsWith('.part');
    say('Named by a saved application', files.filter(f => named.has(f.name))); say('Not named by a saved application', files.filter(f => !part(f) && !named.has(f.name))); say('Unfinished', files.filter(part));
  } finally { await pool.end(); }
})().catch(() => { console.error('Could not count: a file, the settings or an application could not be read.'); process.exit(1); });
