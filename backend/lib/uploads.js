// Screenshot uploads for view updates. Stored on the app server under UPLOADS_DIR (D6), named by content hash so a reused image is spotted.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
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
// Returns the proof path stored on the snapshot.
async function save(env, buf) {
  if (buf.length > MAX) throw Object.assign(new Error('Too large'), { status: 413, publicMessage: 'Screenshots can be up to 5 MB.' });
  const ext = imageType(buf);
  if (!ext) throw Object.assign(new Error('Bad type'), { status: 400, publicMessage: 'Upload a PNG, JPEG or WebP screenshot.' });
  const name = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 40) + '.' + ext;
  await fs.mkdir(dir(env), { recursive: true });
  try { await fs.writeFile(path.join(dir(env), name), buf, { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  return '/uploads/' + name;
}
const NAME = /^\/uploads\/([a-f0-9]{40}\.(png|jpg|webp))$/;
async function read(env, name) {
  try { return await fs.readFile(path.join(dir(env), name)); } catch { return null; }
}
// Content kit media: reels and images the owner uploads for creators to post. Public by unguessable content hash,
// since every file is made to be posted publicly.
const MEDIA_MAX = 100 * 1024 * 1024;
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
  if (!ext) throw Object.assign(new Error('Bad type'), { status: 400, publicMessage: 'Upload an MP4 or MOV video, or a PNG, JPEG or WebP image.' });
  const name = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 40) + '.' + ext, d = path.join(dir(env), folder);
  await fs.mkdir(d, { recursive: true });
  try { await fs.writeFile(path.join(d, name), buf, { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  return { url: `/${folder}/` + name, kind: ext === 'mp4' || ext === 'mov' ? 'video' : 'image' };
}
async function removeFile(env, name, folder) {
  try { await fs.unlink(path.join(dir(env), folder, name)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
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
module.exports = { MAX, TYPES, NAME, imageType, multipart, save, read, MEDIA_MAX, MEDIA_NAME, mediaType, saveMedia, serveMedia, removeFile };
