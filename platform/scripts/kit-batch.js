#!/usr/bin/env node
// Weekly content kit batch: uploads every image and reel in a folder to the live kit.
//   node scripts/kit-batch.js <folder>
// The folder holds the files plus manifest.json:
//   [{ "file": "reel1.mp4", "title": "...", "caption": "...", "platform": "instagram", "niche": "Anyone", "order": 0, "published": true }]
// The key is an MCP key with the kit:write scope (console: Settings, MCP keys), read from KIT_KEY or ~/.creator-army-kit-key.
// Uploaded files are recorded in <folder>/uploaded.json, so a re-run skips them.
const fs = require('fs'), path = require('path'), os = require('os');
const PLATFORMS = ['any', 'instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'x'];
const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mov': 'video/quicktime' };
const MAX = 100 * 1024 * 1024;

function check(dir, list) {
  if (!Array.isArray(list) || !list.length) throw new Error('manifest.json must be a non-empty list');
  const errs = [];
  list.forEach((m, n) => {
    const at = `item ${n + 1} (${m.file || 'no file'})`, f = path.join(dir, String(m.file || ''));
    if (!m.file || !fs.existsSync(f)) errs.push(`${at}: file not found`);
    else if (!TYPES[path.extname(f).toLowerCase()]) errs.push(`${at}: only jpg, png, webp, mp4 or mov`);
    else if (fs.statSync(f).size > MAX) errs.push(`${at}: over 100 MB`);
    if (!String(m.title || '').trim() || String(m.title).length > 140) errs.push(`${at}: title of 1 to 140 characters`);
    if (!String(m.caption || '').trim()) errs.push(`${at}: caption missing`);
    if (m.platform && !PLATFORMS.includes(m.platform)) errs.push(`${at}: platform must be one of ${PLATFORMS.join(', ')}`);
  });
  if (errs.length) throw new Error(errs.join('\n'));
}

async function main() {
  const dir = path.resolve(process.argv[2] || '');
  if (!process.argv[2] || !fs.existsSync(path.join(dir, 'manifest.json'))) throw new Error('Usage: node scripts/kit-batch.js <folder with manifest.json>');
  const list = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  check(dir, list); // nothing uploads until every item is valid
  const keyFile = path.join(os.homedir(), '.creator-army-kit-key');
  const key = (process.env.KIT_KEY || (fs.existsSync(keyFile) ? fs.readFileSync(keyFile, 'utf8') : '')).trim();
  if (!key) throw new Error(`No key. Put an MCP key with kit:write in ${keyFile}`);
  const base = (process.env.KIT_URL || 'https://creator-army-production.up.railway.app').replace(/\/$/, '');
  const doneFile = path.join(dir, 'uploaded.json'), done = fs.existsSync(doneFile) ? JSON.parse(fs.readFileSync(doneFile, 'utf8')) : {};
  let added = 0;
  for (const m of list) {
    if (done[m.file]) { console.log(`skip  ${m.file} (already id ${done[m.file]})`); continue; }
    const f = path.join(dir, m.file), form = new FormData();
    form.append('title', m.title); form.append('body', m.caption);
    form.append('platform', m.platform || 'any'); form.append('section', m.niche || 'Anyone');
    form.append('position', String(m.order ?? 0)); form.append('published', m.published === false ? 'off' : 'on');
    form.append('media', new Blob([fs.readFileSync(f)], { type: TYPES[path.extname(f).toLowerCase()] }), path.basename(f));
    const r = await fetch(`${base}/api/kit/items`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${m.file}: ${r.status} ${out.error || ''}. Stopped; re-run to continue.`);
    done[m.file] = out.id; fs.writeFileSync(doneFile, JSON.stringify(done, null, 2)); added++;
    console.log(`added ${m.file} -> id ${out.id}`);
  }
  console.log(`${added} added, ${list.length - added} skipped.`);
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1); });
module.exports = { check };
