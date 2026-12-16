// Screenshot uploads for view updates. Stored on the app server under UPLOADS_DIR (D6), named by content hash so a reused image is spotted.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { bodyOf } = require('./input');
const MAX = 5 * 1024 * 1024;
const TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
// The type comes from the file's own bytes, never from the name or the browser's claim.
function imageType(b) {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}
// Minimal multipart/form-data reader for the one upload form. Text fields become strings; file parts keep their bytes.
function multipart(raw, type = '') {
  const bad = () => { throw Object.assign(new Error('Invalid request'), { status: 400 }); };
  const m = /boundary=(?:"([^"]{1,70})"|([^\s;]{1,70}))/i.exec(type);
  if (!m) bad();
  const sep = Buffer.from('--' + (m[1] || m[2])), fields = Object.create(null), files = Object.create(null);
  let i = raw.indexOf(sep);
  if (i < 0) bad();
  for (let n = 0; n < 20; n++) {
    const start = i + sep.length;
    if (raw.toString('latin1', start, start + 2) === '--') return { fields, files };
    const next = raw.indexOf(sep, start);
    if (next < 0) bad();
    const part = raw.subarray(start + 2, next - 2), h = part.indexOf('\r\n\r\n');
    if (h < 0) bad();
    const head = part.toString('utf8', 0, h), body = part.subarray(h + 4), name = /name="([\w-]{1,40})"/.exec(head)?.[1];
    if (name) { if (/filename="/.test(head)) files[name] = body; else fields[name] = body.toString('utf8'); }
    i = next;
  }
  bad();
}
const dir = env => env.UPLOADS_DIR || path.join(__dirname, '..', '..', 'uploads');
// Written under a temporary name first: a full disk or a restart must never leave half a file under the real one.
async function put(d, name, buf) {
  const tmp = path.join(d, crypto.randomUUID() + '.part');
  await fs.mkdir(d, { recursive: true });
  try { await fs.writeFile(tmp, buf, { flag: 'wx' }); await fs.rename(tmp, path.join(d, name)); } catch (e) { await fs.rm(tmp, { force: true }).catch(() => {}); throw e; }
}
// Returns the proof path stored on the snapshot.
async function save(env, buf) {
  if (buf.length > MAX) throw Object.assign(new Error('Too large'), { status: 413, publicMessage: 'Screenshots can be up to 5 MB.' });
  const ext = imageType(buf);
  if (!ext) throw Object.assign(new Error('Bad type'), { status: 400, publicMessage: 'Upload a PNG, JPEG or WebP screenshot.' });
  const name = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 40) + '.' + ext;
  await put(dir(env), name, buf);
  return '/uploads/' + name;
}
const NAME = /^\/uploads\/([a-f0-9]{40}\.(png|jpg|webp))$/;
async function read(env, name) {
  try { return await fs.readFile(path.join(dir(env), name)); } catch { return null; }
}
// Content kit media: reels and images the owner uploads for creators to post. Public by unguessable content hash,
// since every file is made to be posted publicly.
const MEDIA_MAX = 100 * 1024 * 1024, WRONG = 'Upload an MP4 or MOV video, or a PNG, JPEG or WebP image.';
const MEDIA = { ...TYPES, mp4: 'video/mp4', mov: 'video/quicktime' };
function mediaType(b) {
  const img = imageType(b);
  if (img) return img;
  // ftyp also opens HEIC and AVIF photos, so only video brands pass.
  const brand = b.length > 12 && b.toString('latin1', 4, 8) === 'ftyp' ? b.toString('latin1', 8, 12) : '';
  if (brand === 'qt  ') return 'mov';
  if (/^(isom|iso\d|mp4\d|avc1|M4V |dash)$/.test(brand)) return 'mp4';
  return null;
}
async function saveMedia(env, buf, folder = 'media') {
  if (buf.length > MEDIA_MAX) throw Object.assign(new Error('Too large'), { status: 413, publicMessage: 'Files can be up to 100 MB.' });
  const ext = mediaType(buf);
  if (!ext) throw Object.assign(new Error('Bad type'), { status: 400, publicMessage: WRONG });
  const name = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 40) + '.' + ext;
  await put(path.join(dir(env), folder), name, buf);
  return { url: `/${folder}/` + name, kind: ext === 'mp4' || ext === 'mov' ? 'video' : 'image' };
}
// One big file, written to disk as it arrives, so a 100 MB video never sits in memory. Text fields come back as strings.
// The file waits under a temporary name: keep() gives it its real one, drop() clears it if it was not kept.
// Only the request that made a .part file removes it. A crash leaves it behind: its age cannot prove that no other process is still writing it.
const SMALL = 200000, RESERVE = 800 * 1024 * 1024, IDLE = 30000;
async function receive(req, env, folder, idle = IDLE) {
  const refuse = (status, publicMessage) => { throw Object.assign(new Error('Upload refused'), { status, publicMessage }); };
  const m = /boundary=(?:"([^"]{1,70})"|([^\s;]{1,70}))/i.exec(req.headers['content-type'] || '');
  if (!m) refuse(400);
  const d = path.join(dir(env), folder); await fs.mkdir(d, { recursive: true });
  const disk = await fs.statfs(d);
  if (disk.bavail * disk.bsize < RESERVE + MEDIA_MAX) refuse(503, 'We cannot take files right now. Try again later.');
  const tmp = path.join(d, crypto.randomUUID() + '.part'), drop = () => fs.rm(tmp, { force: true });
  const sep = Buffer.from('\r\n--' + (m[1] || m[2])), fields = Object.create(null), hash = crypto.createHash('sha256');
  let fh, name, file = false, seen = false, size = 0, small = 0, ext, start = Buffer.alloc(0), state = 'open', buf = Buffer.from('\r\n');
  const quiet = setTimeout(() => req.destroy(), idle);
  const part = async b => {
    if (!b.length) return;
    if (!file) { if (name) fields[name] += b.toString('latin1'); return; }
    size += b.length; if (size > MEDIA_MAX) refuse(413, 'Files can be up to 100 MB.');
    if (start.length < 16) { start = Buffer.concat([start, b.subarray(0, 16)]); if (start.length >= 16 && !mediaType(start)) refuse(400, WRONG); }
    hash.update(b); await fh.writeFile(b);
  };
  try {
    for await (const chunk of bodyOf(req)) {
      quiet.refresh();
      // Everything that is not the file: names, text and anything after the end.
      if (!file) { small += chunk.length; if (small > SMALL + 65536) refuse(413); }
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        if (state === 'done') { buf = Buffer.alloc(0); break; }
        if (state === 'head') {
          const h = buf.indexOf('\r\n\r\n'); if (h < 0) { if (buf.length > 8192) refuse(400); break; }
          const head = buf.toString('utf8', 0, h); buf = buf.subarray(h + 4); state = 'part';
          name = /name="([\w-]{1,40})"/.exec(head)?.[1]; file = /filename="/.test(head);
          if (file) { if (seen || name !== 'media') refuse(400); seen = true; fh = await fs.open(tmp, 'wx'); } else if (name) fields[name] = '';
          continue;
        }
        if (state === 'mark') {
          if (buf.length < 2) break;
          const two = buf.toString('latin1', 0, 2); if (two !== '--' && two !== '\r\n') refuse(400);
          state = two === '--' ? 'done' : 'head'; buf = buf.subarray(2); continue;
        }
        const at = buf.indexOf(sep), end = at < 0 ? Math.max(0, buf.length - sep.length + 1) : at;
        if (state === 'part') await part(buf.subarray(0, end)); else if (end) refuse(400);
        buf = buf.subarray(at < 0 ? end : end + sep.length); if (at < 0) break;
        state = 'mark'; file = false;
      }
    }
    if (state !== 'done') refuse(400);
    for (const k in fields) fields[k] = Buffer.from(fields[k], 'latin1').toString('utf8');
    if (fh) { await fh.sync(); await fh.close(); fh = null; }
    if (!size) { await drop(); return { fields, media: null, drop }; }
    ext = mediaType(start); if (!ext) refuse(400, WRONG);
    const real = hash.digest('hex').slice(0, 40) + '.' + ext;
    return { fields, drop, media: { url: `/${folder}/${real}`, kind: ext === 'mp4' || ext === 'mov' ? 'video' : 'image',
      keep: () => fs.rename(tmp, path.join(d, real)).catch(e => { throw Object.assign(e, { status: 500 }); }) } };
  } catch (e) {
    await fh?.close().catch(() => {}); await drop().catch(() => {});
    // The answer is already decided. Let the rest of the body go by for a moment so the sender can read it.
    if (!req.complete && !req.destroyed) { req.resume(); setTimeout(() => { if (!req.complete) req.destroy(); }, 15000).unref(); }
    if (e.code === 'ENOSPC') refuse(503, 'We cannot take files right now. Try again later.');
    throw e;
  } finally { clearTimeout(quiet); }
}
async function removeFile(env, name, folder) {
  try { await fs.unlink(path.join(dir(env), folder, name)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
}
// Applicant files stay in portfolio, the folder every release uses, so a roll back or forward never loses sight of one. Nothing deletes them.
// Returns the names with no file here. Any other disk error is thrown: a broken disk must not tell people to send everything again.
async function missing(env, names, folder = 'portfolio') {
  const gone = [];
  for (const n of new Set(names)) await fs.access(path.join(dir(env), folder, n)).catch(e => { if (e.code !== 'ENOENT') throw e; gone.push(n); });
  return gone;
}
const MEDIA_NAME = /^\/media\/([a-f0-9]{40}\.(png|jpg|webp|mp4|mov))$/;
// Streams with Range support so phones and browsers can play and seek video.
async function serveMedia(env, req, res, name, ext, folder = 'media') {
  const file = path.join(dir(env), folder, name);
  let size;
  try { size = (await fs.stat(file)).size; } catch { return false; }
  const head = { 'Content-Type': MEDIA[ext], 'Accept-Ranges': 'bytes', 'Cache-Control': folder === 'media' ? 'public, max-age=31536000, immutable' : 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let start = 0, end = size - 1, status = 200;
  if (m && (m[1] || m[2])) {
    start = m[1] ? +m[1] : Math.max(0, size - +m[2]); end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
    if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return true; }
    status = 206; head['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  res.writeHead(status, { ...head, 'Content-Length': end - start + 1 });
  if (req.method === 'HEAD') { res.end(); return true; }
  const stream = require('node:fs').createReadStream(file, { start, end });
  stream.on('error', () => res.destroy()); res.on('close', () => stream.destroy()); stream.pipe(res);
  return true;
}
module.exports = { MAX, TYPES, NAME, imageType, multipart, save, read, MEDIA_MAX, MEDIA_NAME, mediaType, saveMedia, receive, missing, serveMedia, removeFile };
