// HTML landing pages, owner side. No routes are wired here.
// An html page is a funnel step with format 'html'; variations are funnel_variants; every save is an html_versions row.
//
// Route handlers for server.js (auth, CSRF and body reading stay in server.js; every function below audits itself):
//   GET  /admin/pages                                   list(pool, range)
//   GET  /admin/pages/:stepId                           get(pool, stepId), stats(pool, stepId, range)
//   POST /admin/pages/new                               createPage(pool, { name, slug, workshopTypeId } | { funnelId, stepSlug }, 'owner')
//   POST /admin/pages/:stepId/settings                  saveSettings(pool, stepId, { form_mode }, 'owner')
//   POST /admin/pages/:stepId/upload                    upload(system, { stepId, fields, file, kind, actor: 'owner' })
//        fields from uploads.multipart: variant_id | variant_name, consent_text, html (paste). kind: 'paste' | 'file' | 'zip'
//   POST /admin/pages/:stepId/variants/new              addVariant(pool, stepId, { name }, 'owner')
//   POST /admin/pages/:stepId/variants/:id/duplicate    duplicate(pool, stepId, id, { name }, 'owner')
//   POST .../variants/:id/pause | /resume               pause / resume(pool, stepId, id, 'owner')
//   POST .../variants/:id/publish                       publish(pool, stepId, id, versionId, 'owner')
//   POST .../variants/:id/winner | /archive             funnels.declareWinner / funnels.archiveVariant (funnel id from get())
//   POST /admin/pages/:stepId/split                     setSplit(pool, stepId, { [variantId]: weight }, 'owner')
//   POST .../versions/:vid/restore                      restore(pool, stepId, variantId, vid, 'owner')
//   GET  .../versions/:vid/preview                      previewToken(env, vid) then frame /p/_preview?t=
//   POST /api/pages/:stepId/versions (token pages:write) upload(system, { stepId, fields, file, kind: 'api', actor: 'token:<id>' })
//   Owner limits: saveOwnerSettings(system, b) until lib/platform.js SETTINGS carries the six keys (OWNER_SETTINGS has the validators).
// Every function throws fail(status, publicMessage) like the rest of lib/. Nothing here reads or writes money.
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const pathLib = require('node:path');
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const { token, signSession } = require('./security');
const customValues = require('./custom-values');
const funnels = require('./funnels');
const { period } = require('./portal');

// ---------- Engineering constants (spec 11) ----------
const CONSENT_MAX = 1000, NAME_MAX = 200, PREVIEW_MS = 10 * 60000, SESSION_MS = 12 * 3600000;
const LIMIT_KEYS = ['pages_html_max_bytes', 'pages_zip_max_bytes', 'pages_zip_max_files', 'pages_zip_max_unzipped_bytes'];
const SETTING_KEYS = [...LIMIT_KEYS, 'pages_host', 'pages_same_origin'];
const ASSET_TYPES = {
  css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
  ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp4: 'video/mp4', webm: 'video/webm',
  txt: 'text/plain; charset=utf-8'
};
const SOURCES = ['paste', 'file', 'zip', 'api', 'restore', 'duplicate'];
const MODES = ['marked', 'first', 'off'];
const EXEC = [[0x7f, 0x45, 0x4c, 0x46], [0x4d, 0x5a], [0xfe, 0xed, 0xfa, 0xce], [0xfe, 0xed, 0xfa, 0xcf], [0xce, 0xfa, 0xed, 0xfe],
  [0xcf, 0xfa, 0xed, 0xfe], [0xca, 0xfe, 0xba, 0xbe], [0x23, 0x21]];

const ID = v => /^\d{1,18}$/.test(String(v ?? '')) ? String(v) : null;
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const audit = (db, action, target = '', detail = null) => db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)',
  [action, String(target).slice(0, 80), detail == null ? null : String(detail).slice(0, 500)]);
const off = what => fail(400, `${what} is off. Set the limit in Settings to turn this on.`);
const unique = async (work, message) => { try { return await work(); } catch (e) { if (e.code === '23505') fail(409, message); throw e; } };

// ---------- Owner settings (spec 9) ----------
const whole = v => /^\d{1,12}$/.test(v) && +v > 0;
const origin = v => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password && u.origin === v.replace(/\/$/, '') ? u : null; } catch { return null; } };
const OWNER_SETTINGS = {
  pages_html_max_bytes: whole, pages_zip_max_bytes: whole, pages_zip_max_files: whole, pages_zip_max_unzipped_bytes: whole,
  pages_host: (v, env) => { const u = origin(v); let app = null; try { app = new URL(env?.PUBLIC_URL).host; } catch { /* no app url */ } return !!u && u.host !== app; },
  pages_same_origin: (v, env, b) => v === 'no' || (v === 'yes' && !!b.pages_host)
};
const SETTING_LABELS = { pages_html_max_bytes: 'Page HTML size limit', pages_zip_max_bytes: 'Zip size limit', pages_zip_max_files: 'Zip file count limit',
  pages_zip_max_unzipped_bytes: 'Unzipped size limit', pages_host: 'Pages host', pages_same_origin: 'Allow same origin on the pages host' };
async function settings(db) {
  const out = {};
  for (const r of await rows(db, 'SELECT key,value FROM platform_settings WHERE key=ANY($1)', [SETTING_KEYS])) out[r.key] = r.value;
  return out;
}
const limitsOf = s => Object.fromEntries(LIMIT_KEYS.map(k => [k, s[k] ? Number(s[k]) : null]));
// Only keys present in b are touched. Blank removes a setting, which turns its method off.
async function saveOwnerSettings(system, b) {
  const cur = await settings(system.pool), next = { ...cur }, changes = [];
  for (const key of SETTING_KEYS) if (key in b) { const v = typeof b[key] === 'string' ? b[key].trim() : ''; next[key] = v; changes.push(key); }
  for (const key of changes) if (next[key] && !OWNER_SETTINGS[key](next[key], system.env, next)) fail(400, `${SETTING_LABELS[key]} is not valid.`);
  if (next.pages_same_origin === 'yes' && !next.pages_host) fail(400, 'Allow same origin needs a pages host.');
  await transaction(system.pool, async db => {
    for (const key of changes) {
      if (next[key]) await db.query('INSERT INTO platform_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=$2,updated_at=now()', [key, next[key]]);
      else await db.query('DELETE FROM platform_settings WHERE key=$1', [key]);
    }
    await audit(db, 'pages owner settings saved', '', changes.join(','));
  });
  return settings(system.pool);
}

// ---------- Zip reader (spec 2.3) ----------
const NAME_BAD = n => /[\x00-\x1f\x7f]/.test(n) || n.includes('\\') || n.startsWith('/') || /^[a-zA-Z]:/.test(n) || n.length > NAME_MAX ||
  n.replace(/\/$/, '').split('/').some(s => s === '' || s === '.' || s === '..');
const extOf = p => { const b = p.split('/').pop(), i = b.lastIndexOf('.'); return i > 0 ? b.slice(i + 1).toLowerCase() : ''; };
const isExec = b => EXEC.some(sig => b.length >= sig.length && sig.every((x, i) => b[i] === x));
const utf8 = new TextDecoder('utf-8', { fatal: true });

// Returns { html: Buffer, files: [{ path, bytes, type }] } or throws 400/413 naming the file. Nothing is stored here.
function readZip(buf, { maxBytes, maxFiles, maxUnzipped } = {}) {
  if (!(maxBytes > 0 && maxFiles > 0 && maxUnzipped > 0)) off('Zip upload');
  if (buf.length > maxBytes) fail(413, `The zip is over the ${maxBytes} byte limit.`);
  const bad = m => fail(400, m), u16 = i => buf.readUInt16LE(i), u32 = i => buf.readUInt32LE(i);
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) if (u32(i) === 0x06054b50 && i + 22 + u16(i + 20) === buf.length) { e = i; break; }
  if (e < 0) bad('That file is not a zip.');
  if (e >= 20 && u32(e - 20) === 0x07064b50) bad('Zip64 archives are not accepted.');
  const n = u16(e + 10), cdSize = u32(e + 12), cdOff = u32(e + 16);
  if (u16(e + 4) || u16(e + 6) || u16(e + 8) !== n) bad('Multi-disk zips are not accepted.');
  if (n === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) bad('Zip64 archives are not accepted.');
  if (cdOff + cdSize > e) bad('The zip is damaged.');
  const entries = [];
  let p = cdOff;
  for (let k = 0; k < n; k++) {
    if (p + 46 > cdOff + cdSize || u32(p) !== 0x02014b50) bad('The zip is damaged.');
    const madeBy = u16(p + 4), flags = u16(p + 8), method = u16(p + 10), crc = u32(p + 16), csize = u32(p + 20), usize = u32(p + 24);
    const nl = u16(p + 28), xl = u16(p + 30), cl = u16(p + 32), ext = u32(p + 38), local = u32(p + 42);
    const raw = buf.subarray(p + 46, p + 46 + nl), extra = buf.subarray(p + 46 + nl, p + 46 + nl + xl);
    let name;
    try { name = utf8.decode(raw); } catch { bad('A file name in the zip is not valid UTF-8.'); }
    if (NAME_BAD(name)) bad(`${JSON.stringify(name.slice(0, NAME_MAX))} is not an allowed file name.`);
    const mode = (madeBy >> 8) === 3 ? ext >>> 16 : 0, type = mode & 0o170000;
    if (type === 0o120000) bad(`${name} is a symlink. Symlinks are not accepted.`);
    if (type && type !== 0o100000 && type !== 0o040000) bad(`${name} is not a regular file.`);
    if (flags & 0x41) bad(`${name} is encrypted. Encrypted zips are not accepted.`);
    if (csize === 0xffffffff || usize === 0xffffffff || local === 0xffffffff) bad('Zip64 archives are not accepted.');
    for (let x = 0; x + 4 <= extra.length; x += 4 + extra.readUInt16LE(x + 2)) if (extra.readUInt16LE(x) === 0x0001) bad('Zip64 archives are not accepted.');
    if (![0, 8].includes(method)) bad(`${name} uses a compression method that is not accepted.`);
    p += 46 + nl + xl + cl;
    if (name.endsWith('/') || type === 0o040000) continue;
    if (name.startsWith('__MACOSX/') || name.split('/').pop() === '.DS_Store') continue;
    entries.push({ name, raw, flags, method, crc, csize, usize, local });
  }
  if (entries.length > maxFiles) fail(413, `The zip has ${entries.length} files. The limit is ${maxFiles}.`);
  // One top folder (site/index.html) is stripped.
  const tops = new Set(entries.map(x => x.name.includes('/') ? x.name.split('/')[0] : ''));
  const strip = tops.size === 1 && !tops.has('') ? [...tops][0].length + 1 : 0;
  const seen = new Set();
  for (const x of entries) {
    x.path = x.name.slice(strip);
    const lower = x.path.toLowerCase(), ext = extOf(x.path);
    if (seen.has(lower)) bad(`${x.name} appears twice with different letter case.`);
    seen.add(lower);
    if (ext === 'html' || ext === 'htm') { if (x.path !== 'index.html') bad(`One page per zip. Upload ${x.name} as its own page.`); }
    else if (!ASSET_TYPES[ext]) bad(`${x.name} is not an allowed file type.`);
  }
  if (!seen.has('index.html') || !entries.some(x => x.path === 'index.html')) bad('The zip needs index.html at its root.');
  let remaining = maxUnzipped, html = null;
  const files = [];
  for (const x of entries) {
    const l = x.local;
    if (l + 30 > cdOff || u32(l) !== 0x04034b50) bad(`${x.name} is damaged.`);
    const lflags = u16(l + 6), ln = u16(l + 26), lx = u16(l + 28), start = l + 30 + ln + lx, end = start + x.csize;
    if (!buf.subarray(l + 30, l + 30 + ln).equals(x.raw) || u16(l + 8) !== x.method || end > cdOff) bad(`${x.name} does not match its zip header.`);
    if (lflags & 0x08) {
      let d = end;
      if (d + 4 <= cdOff && u32(d) === 0x08074b50) d += 4;
      if (d + 12 > cdOff || u32(d) !== x.crc || u32(d + 4) !== x.csize || u32(d + 8) !== x.usize) bad(`${x.name} has a data descriptor that disagrees with the zip directory.`);
    } else if (u32(l + 14) !== x.crc || u32(l + 18) !== x.csize || u32(l + 22) !== x.usize) bad(`${x.name} does not match its zip header.`);
    const data = buf.subarray(start, end);
    let out;
    if (x.method === 0) out = data;
    else {
      // Inflate stops one byte past the remaining budget, so a bomb never allocates more than the limit.
      try { out = zlib.inflateRawSync(data, { maxOutputLength: remaining + 1 }); }
      catch (err) { if (err.code === 'ERR_BUFFER_TOO_LARGE' || err instanceof RangeError) fail(413, `The zip unpacks to more than the ${maxUnzipped} byte limit.`); bad(`${x.name} is damaged.`); }
    }
    if (out.length > remaining) fail(413, `The zip unpacks to more than the ${maxUnzipped} byte limit.`);
    if (out.length !== x.usize || zlib.crc32(out) !== x.crc) bad(`${x.name} does not match its zip header.`);
    remaining -= out.length;
    if (isExec(out)) bad(`${x.name} looks like a program. Programs are not accepted.`);
    if (x.path === 'index.html') html = Buffer.from(out);
    else files.push({ path: x.path, bytes: Buffer.from(out), type: ASSET_TYPES[extOf(x.path)] });
  }
  return { html, files };
}
// Upload body told apart by content, never by name: a zip starts with a local header.
const isZip = b => Buffer.isBuffer(b) && b.length >= 4 && b.readUInt32LE(0) === 0x04034b50;

// ---------- HTML scanning (shortcut: regex passes over masked HTML, not a parser; upgrade if owner pages trip false warnings) ----------
const blank = s => s.replace(/[^\n]/g, ' ');
// Same length as the input, with comments and script (and optionally style) contents blanked, so offsets map back.
function mask(html, { style = true } = {}) {
  return html.replace(/<!--[\s\S]*?(?:-->|$)|(<script\b(?:"[^"]*"|'[^']*'|[^'">])*>)([\s\S]*?)(<\/script\s*>|$)|(<style\b(?:"[^"]*"|'[^']*'|[^'">])*>)([\s\S]*?)(<\/style\s*>|$)/gi,
    (m, so, sb, sc, to, tb, tc) => so !== undefined ? so + blank(sb) + sc : to !== undefined ? (style ? to + blank(tb) + tc : m) : blank(m));
}
const TAG_RE = /<([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
const ATTR_RE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
// Tags of a (masked) document with attribute values and their absolute offsets.
function tags(masked) {
  const out = [];
  for (const m of masked.matchAll(TAG_RE)) {
    const base = m.index + 1 + m[1].length, attrs = [];
    for (const a of m[2].matchAll(ATTR_RE)) {
      const value = a[2] ?? a[3] ?? a[4];
      let start = null;
      if (value !== undefined) { const eq = a[0].indexOf('='); start = base + a.index + eq + 1 + a[0].slice(eq + 1).search(/\S/) + (a[4] === undefined ? 1 : 0); }
      attrs.push({ name: a[1].toLowerCase(), value: value ?? null, start, end: start == null ? null : start + value.length });
    }
    out.push({ name: m[1].toLowerCase(), start: m.index, end: m.index + m[0].length, attrs, attr: k => attrs.find(x => x.name === k) });
  }
  return out;
}
const MERGE_RE = /\{\{\s*(?:custom_values|contact|registration|opportunity|partner|url)\./;
const URL_ATTRS = ['href', 'src', 'srcset', 'action', 'formaction', 'style'];
// Forms and the register forms the page setting picks (spec 7.3). Each: { open, start, end, close } offsets in masked.
function forms(masked) {
  const list = tags(masked).filter(t => t.name === 'form');
  return list.map(f => { const c = masked.slice(f.end).search(/<\/form\s*>/i); return { open: f, close: c < 0 ? masked.length : f.end + c }; });
}
function registerForms(masked, mode) {
  if (mode === 'off') return [];
  const all = forms(masked), marked = all.filter(f => f.open.attr('data-register'));
  return marked.length || mode === 'marked' ? marked : all.slice(0, 1);
}
const hasRegisterForm = (html, mode) => registerForms(mask(html), mode).length > 0;
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };
const visibleText = html => mask(html).replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|apos|#39|nbsp);/g, (m, k) => ENT[k]).replace(/\s+/g, ' ').trim();
// Relative path into the upload, or null for anchors, absolute, root relative, data:, mailto:, tel: and the like.
function resolveRel(raw) {
  const v = String(raw).trim();
  if (!v || /^[#/?\\]/.test(v) || /^[a-z][a-z0-9+.-]*:/i.test(v)) return null;
  const cut = v.search(/[?#]/), p = cut < 0 ? v : v.slice(0, cut), suffix = cut < 0 ? '' : v.slice(cut);
  let d; try { d = decodeURIComponent(p.replace(/&amp;/g, '&')); } catch { return null; }
  const n = pathLib.posix.normalize(d);
  if (n === '.' || n.startsWith('../') || n === '..' || n.startsWith('/')) return null;
  return { path: n, suffix };
}
const srcsetUrls = v => v.split(',').map(s => s.trim().split(/\s+/)[0]).filter(Boolean);
// Every asset reference in the page: { url, start, end } with offsets into html (attributes, style attributes and style blocks).
function references(html) {
  const out = [], m = mask(html, { style: false });
  for (const t of tags(m)) for (const a of t.attrs) {
    if (a.value == null) continue;
    if (['src', 'href', 'poster'].includes(a.name)) out.push({ url: a.value, start: a.start, end: a.end });
    else if (a.name === 'srcset') { let at = 0; for (const u of srcsetUrls(a.value)) { const i = a.value.indexOf(u, at); out.push({ url: u, start: a.start + i, end: a.start + i + u.length }); at = i + u.length; } }
    else if (a.name === 'style') for (const x of a.value.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi)) { const i = x.index + x[0].indexOf(x[2], 4); out.push({ url: x[2], start: a.start + i, end: a.start + i + x[2].length }); }
  }
  for (const s of html.matchAll(/(<style\b(?:"[^"]*"|'[^']*'|[^'">])*>)([\s\S]*?)<\/style\s*>/gi)) {
    if (m.slice(s.index, s.index + 6).toLowerCase() !== '<style') continue; // inside a comment or script
    const base = s.index + s[1].length;
    for (const x of s[2].matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi)) { const i = x.index + x[0].indexOf(x[2], 4); out.push({ url: x[2], start: base + i, end: base + i + x[2].length }); }
  }
  return out.sort((a, b) => a.start - b.start);
}

// ---------- Merge tag checks (spec 2.5, 5) ----------
// Ours: {{url.param}} and {{partner.name}}; lib/custom-values does not know them yet, so they are checked and filled here.
const OWN_TAG = /\{\{\s*(url\.[a-z0-9_-]+|partner\.name)\s*(?:\|\s*"([^"{}]{0,200})"\s*)?\}\}/g;
async function checkMerge(db, html, workshopTypeId) {
  const m = mask(html, { style: false });
  for (const s of html.matchAll(/<(script|style)\b(?:"[^"]*"|'[^']*'|[^'">])*>([\s\S]*?)<\/\1\s*>/gi))
    if (m.slice(s.index, s.index + 2) === '<' + s[1][0] && MERGE_RE.test(s[2])) fail(400, `A merge tag is inside a <${s[1].toLowerCase()}> block. Put it in the page text instead.`);
  for (const t of tags(mask(html))) for (const a of t.attrs)
    if (a.value != null && (URL_ATTRS.includes(a.name) || a.name.startsWith('on')) && MERGE_RE.test(a.value)) fail(400, `A merge tag is inside the ${a.name} attribute of <${t.name}>. Merge tags only go in page text and attributes like alt or title.`);
  await customValues.checkRefs(db, html.replace(OWN_TAG, ''), { allow: ['custom_values', 'partner'], workshopTypeId, session: true });
}

// Section 2.5. Throws on errors; returns warnings [{ code, message }].
async function checkHtml(db, html, { workshopTypeId = null, formMode = 'marked', consentText = '', files = [], ourHosts = [] } = {}) {
  if (html.includes('\0')) fail(400, 'The HTML contains a NUL byte.');
  await checkMerge(db, html, workshopTypeId);
  const w = [], warn = (code, message) => w.push({ code, message }), m = mask(html), all = tags(m), ours = new Set(ourHosts.filter(Boolean));
  const hostOf = v => { try { const u = new URL(v, 'https://relative.invalid/'); return u.host === 'relative.invalid' ? null : u.host; } catch { return null; } };
  for (const t of all) {
    const src = t.attr('src')?.value;
    if (t.name === 'script' && src && hostOf(src) && !ours.has(hostOf(src))) warn('external_script', `External script from ${hostOf(src)}.`);
    if (t.name === 'iframe' && src && hostOf(src)) warn('iframe', `Iframe from ${hostOf(src)}.`);
    if (t.name === 'base') warn('base', 'The page has a <base> tag. It changes where every relative link points.');
    const eq = t.attr('http-equiv')?.value?.toLowerCase();
    if (t.name === 'meta' && eq === 'refresh') warn('meta_refresh', 'The page has a meta refresh.');
    if (t.name === 'meta' && eq === 'content-security-policy') warn('meta_csp', 'The page sets its own Content-Security-Policy, which can block the tracking script.');
  }
  const reg = registerForms(m, formMode);
  for (const f of forms(m)) {
    const action = f.open.attr('action')?.value;
    if (!reg.includes(f) && action && hostOf(action) && !ours.has(hostOf(action))) warn('form_elsewhere', `A form posts to ${hostOf(action)}.`);
  }
  if (formMode !== 'off') {
    if (!reg.length) warn('no_register_form', formMode === 'marked' ? 'No form has data-register, so nobody can sign up on this page.' : 'The page has no form, so nobody can sign up on it.');
    for (const f of reg) {
      const names = new Set(tags(m.slice(f.open.end, f.close)).filter(t => ['input', 'select', 'textarea'].includes(t.name)).map(t => t.attr('name')?.value).filter(Boolean));
      if (!names.has('email')) warn('form_email', 'The sign up form has no input named email.');
      if (!(names.has('first_name') && names.has('last_name')) && !names.has('name') && !names.has('full_name')) warn('form_name', 'The sign up form has no name inputs (first_name and last_name, or name).');
      if (!['phone', 'tel', 'mobile'].some(k => names.has(k))) warn('form_phone', 'The sign up form has no phone input (phone, tel or mobile).');
      if (!names.has('consent')) warn('form_consent', 'The sign up form has no checkbox named consent.');
    }
    const c = String(consentText || '').replace(/\s+/g, ' ').trim();
    if (!c) warn('consent_blank', 'Consent text is blank. Publishing is refused until it is set.');
    else if (!visibleText(html).includes(c)) warn('consent_missing', 'The consent text is not on the page word for word.');
  }
  const have = new Set(files);
  const missing = [...new Set(references(html).map(r => resolveRel(r.url)?.path).filter(p => p && p !== 'index.html' && !have.has(p)))];
  for (const p of missing) warn('missing_file', `${p} is linked but not in the upload.`);
  if (/document\s*\.\s*cookie|\blocalStorage\b|\bsessionStorage\b/.test(html)) warn('storage', 'The page uses cookies, localStorage or sessionStorage. They are switched off on these pages.');
  if (customValues.strayTags(html.replace(OWN_TAG, ''))) warn('stray_tag', 'There is a {{ left after the merge tags. Check the spelling of each tag.');
  if (!/^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype html/i.test(html)) warn('no_doctype', 'No <!doctype html>, so browsers render the page in quirks mode.');
  return w;
}

// HTML bytes or text to a checked string. Size uses the owner limit; blank limit switches the method off.
function decodeHtml(input, max) {
  if (!(max > 0)) off('HTML upload');
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(typeof input === 'string' ? input : '', 'utf8');
  if (typeof input === 'string' && !input.isWellFormed()) fail(400, 'The HTML is not valid UTF-8.');
  if (bytes.length > max) fail(413, `The HTML is over the ${max} byte limit.`);
  let s; try { s = utf8.decode(bytes); } catch { fail(400, 'The HTML is not valid UTF-8.'); }
  if (!s.trim()) fail(400, 'The HTML is empty.');
  return s;
}
function cleanConsent(v) {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (s.length > CONSENT_MAX) fail(400, `Consent text must be ${CONSENT_MAX} characters or fewer.`);
  customValues.refuseSecret('Consent text', s);
  return s || null;
}
const actorOf = a => { const s = String(a ?? '').trim(); if (!s || s.length > 80) fail(400, 'Unknown actor.'); return s; };
const ourHostsOf = (env, s) => [env?.PUBLIC_URL, s.pages_host].map(v => { try { return new URL(v).host; } catch { return null; } });

// ---------- Lookups ----------
async function stepOf(db, stepId, lock = '') {
  return await first(db, `SELECT s.*,f.slug AS funnel_slug,f.name AS funnel_name,f.status AS funnel_status,f.workshop_type_id FROM funnel_steps s
    JOIN funnels f ON f.id=s.funnel_id WHERE s.id=$1 AND s.format='html' AND s.deleted_at IS NULL ${lock ? 'FOR UPDATE OF s' : ''}`, [ID(stepId) || fail(404)]) || fail(404);
}
async function variantOf(db, stepId, variantId, lock = false) {
  return await first(db, `SELECT * FROM funnel_variants WHERE id=$1 AND step_id=$2 ${lock ? 'FOR UPDATE' : ''}`, [ID(variantId) || fail(404), ID(stepId) || fail(404)]) || fail(404);
}
async function nextName(db, stepId) {
  const used = new Set((await rows(db, 'SELECT name FROM funnel_variants WHERE step_id=$1', [stepId])).map(r => r.name));
  for (let i = 0; i < 26; i++) { const n = String.fromCharCode(65 + i); if (!used.has(n)) return n; }
  return fail(400, 'Name the variation.');
}
const variantName = v => { const s = typeof v === 'string' ? v.trim() : ''; if (s.length > 60) fail(400, 'Variation name must be 1 to 60 characters.'); return s; };
async function newVariant(db, stepId, name) {
  const n = variantName(name) || await nextName(db, stepId);
  if (await first(db, 'SELECT 1 AS x FROM funnel_variants WHERE step_id=$1 AND name=$2', [stepId, n])) fail(409, `There is already a variation named ${n}.`);
  return first(db, 'INSERT INTO funnel_variants(step_id,name,weight) VALUES($1,$2,0) RETURNING *', [stepId, n]);
}
// Inserts one version, its files, and moves html_version_id. Files are { path, bytes, type } or { path, sha256, content_type } (copies).
async function insertVersion(db, variantId, { html, consentText, source, actor, warnings = [], files = [], restoredFrom = null, copyFrom = null }) {
  for (const f of files) if (f.bytes) await db.query('INSERT INTO html_assets(sha256,bytes,size) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [sha(f.bytes), f.bytes, f.bytes.length]);
  const v = await first(db, `INSERT INTO html_versions(variant_id,public_key,html,html_sha256,consent_text,source,restored_from,warnings,actor)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,created_at`, [variantId, token(), html, sha(html), consentText, source, restoredFrom, JSON.stringify(warnings), actor]);
  for (const f of files) await db.query('INSERT INTO html_version_files(version_id,path,sha256,content_type) VALUES($1,$2,$3,$4)', [v.id, f.path, sha(f.bytes), f.type]);
  if (copyFrom) await db.query('INSERT INTO html_version_files(version_id,path,sha256,content_type) SELECT $1,path,sha256,content_type FROM html_version_files WHERE version_id=$2', [v.id, copyFrom]);
  await db.query('UPDATE funnel_variants SET html_version_id=$2,updated_at=now() WHERE id=$1', [variantId, v.id]);
  const n = (await first(db, 'SELECT count(*)::int AS n FROM html_versions WHERE variant_id=$1', [variantId])).n;
  return { id: Number(v.id), number: n };
}

// ---------- Pages ----------
// { name, slug, workshopTypeId }: a one-step funnel for a workshop type (or none). { funnelId, stepSlug }: an html step in a funnel.
async function createPage(pool, b, actor = 'owner') {
  actor = actorOf(actor);
  return unique(() => transaction(pool, async db => {
    let funnel;
    if (b.funnelId) funnel = await first(db, 'SELECT * FROM funnels WHERE id=$1 FOR UPDATE', [ID(b.funnelId) || fail(404)]) || fail(404);
    else {
      const name = typeof b.name === 'string' ? b.name.trim() : '';
      if (!name || name.length > 120) fail(400, 'Name must be 1 to 120 characters.');
      const slug = typeof b.slug === 'string' ? b.slug.trim().toLowerCase() : '';
      if (!funnels.SLUG.test(slug)) fail(400, 'Slug must be lowercase letters, numbers and dashes.');
      const typeId = b.workshopTypeId ? (await first(db, "SELECT id FROM workshop_types WHERE id=$1 AND status='active'", [ID(b.workshopTypeId) || fail(400)]) || fail(400, 'Pick an active workshop type.')).id : null;
      funnel = await first(db, 'INSERT INTO funnels(name,slug,workshop_type_id) VALUES($1,$2,$3) RETURNING *', [name, slug, typeId]);
    }
    const stepSlug = b.funnelId ? String(b.stepSlug ?? '').trim().toLowerCase() : 'page';
    if (!funnels.SLUG.test(stepSlug)) fail(400, 'Step slug must be lowercase letters, numbers and dashes.');
    const step = await first(db, `INSERT INTO funnel_steps(funnel_id,position,slug,kind,format,form_mode)
      VALUES($1,(SELECT COALESCE(max(position)+1,0) FROM funnel_steps WHERE funnel_id=$1),$2,'page','html','marked') RETURNING *`, [funnel.id, stepSlug]);
    const variant = await first(db, "INSERT INTO funnel_variants(step_id,name,weight) VALUES($1,'A',100) RETURNING *", [step.id]);
    await audit(db, 'page created', step.id, `funnel ${funnel.id} by ${actor}`);
    return { funnel, step, variant };
  }), 'That slug is already used.');
}
async function saveSettings(pool, stepId, b, actor = 'owner') {
  if (!MODES.includes(b.form_mode)) fail(400, 'Form setting must be marked, first or off.');
  actor = actorOf(actor);
  await transaction(pool, async db => {
    const s = await stepOf(db, stepId, true);
    await db.query('UPDATE funnel_steps SET form_mode=$2 WHERE id=$1', [s.id, b.form_mode]);
    await audit(db, 'page settings saved', s.id, `form_mode=${b.form_mode} by ${actor}`);
  });
}

// The one entry point for every upload method. input: { stepId, variantId | newVariantName, html (string or Buffer) | zip (Buffer),
// consentText, source, actor, env }. Returns { variant_id, version_id, version_number, warnings }. Never publishes.
async function saveVersion(pool, input) {
  const source = SOURCES.includes(input.source) && !['restore', 'duplicate'].includes(input.source) ? input.source : fail(400, 'Unknown upload source.');
  const actor = actorOf(input.actor), s = await settings(pool), own = limitsOf(s), lim = Object.fromEntries(LIMIT_KEYS.map(k => [k, own[k] || input.limits?.[k] || null]));
  let html = input.html, files = [];
  if (input.zip) ({ html, files } = readZip(input.zip, { maxBytes: lim.pages_zip_max_bytes, maxFiles: lim.pages_zip_max_files, maxUnzipped: lim.pages_zip_max_unzipped_bytes }));
  html = decodeHtml(html, lim.pages_html_max_bytes);
  if (input.prepare) html = input.prepare(html);
  const consentText = cleanConsent(input.consentText);
  const step = await stepOf(pool, input.stepId);
  const kept = input.copyFrom ? (await rows(pool, 'SELECT path FROM html_version_files WHERE version_id=$1', [input.copyFrom])).map(f => f.path) : [];
  const warnings = await checkHtml(pool, html, { workshopTypeId: step.workshop_type_id, formMode: step.form_mode, consentText, files: [...files.map(f => f.path), ...kept], ourHosts: ourHostsOf(input.env, s) });
  return transaction(pool, async db => {
    await stepOf(db, step.id, true);
    let v;
    if (input.variantId) { v = await variantOf(db, step.id, input.variantId, true); if (v.archived_at) fail(409, 'That variation is archived.'); }
    else { v = await newVariant(db, step.id, input.newVariantName); await audit(db, 'page variant added', step.id, `${v.id} by ${actor}`); }
    const version = await insertVersion(db, v.id, { html, consentText, source, actor, warnings, files, copyFrom: input.copyFrom });
    await audit(db, 'page version saved', step.id, `variant ${v.id} version ${version.id} ${source} ${warnings.length} warnings by ${actor}`);
    return { variant_id: Number(v.id), version_id: version.id, version_number: version.number, warnings };
  });
}
// Route helper: multipart fields and one file (or the pasted html field). kind 'api' tells zip from html by content.
async function upload(system, { stepId, fields = {}, file = null, kind, actor }) {
  const common = { stepId, variantId: fields.variant_id || null, newVariantName: fields.variant_name, consentText: fields.consent_text, actor, env: system.env };
  if (kind === 'paste') return saveVersion(system.pool, { ...common, html: typeof fields.html === 'string' ? fields.html : '', source: 'paste' });
  if (!Buffer.isBuffer(file) || !file.length) fail(400, 'Choose a file to upload.');
  if (kind === 'zip' || (kind === 'api' && isZip(file))) return saveVersion(system.pool, { ...common, zip: file, source: kind === 'api' ? 'api' : 'zip' });
  if (kind === 'file' || kind === 'api') return saveVersion(system.pool, { ...common, html: file, source: kind === 'api' ? 'api' : 'file' });
  return fail(400, 'Unknown upload method.');
}

// ---------- Variations (spec 3) ----------
async function addVariant(pool, stepId, b = {}, actor = 'owner') {
  actor = actorOf(actor);
  return transaction(pool, async db => {
    const s = await stepOf(db, stepId, true), v = await newVariant(db, s.id, b.name);
    await audit(db, 'page variant added', s.id, `${v.id} by ${actor}`);
    return v;
  });
}
async function duplicate(pool, stepId, variantId, b = {}, actor = 'owner') {
  actor = actorOf(actor);
  return transaction(pool, async db => {
    const s = await stepOf(db, stepId, true), from = await variantOf(db, s.id, variantId);
    const src = from.html_version_id ? await first(db, 'SELECT * FROM html_versions WHERE id=$1', [from.html_version_id]) : fail(409, 'That variation has no saved version to copy.');
    const v = await newVariant(db, s.id, b.name);
    const version = await insertVersion(db, v.id, { html: src.html, consentText: src.consent_text, source: 'duplicate', actor, warnings: src.warnings, copyFrom: src.id });
    await audit(db, 'page variant duplicated', s.id, `${from.id}->${v.id} version ${version.id} by ${actor}`);
    return { ...v, html_version_id: version.id };
  });
}
// Every non-archived variation of the step in one call, whole numbers 0 to 100, total exactly 100.
async function setSplit(pool, stepId, weights = {}, actor = 'owner') {
  actor = actorOf(actor);
  return transaction(pool, async db => {
    const s = await stepOf(db, stepId, true);
    const live = await rows(db, 'SELECT id FROM funnel_variants WHERE step_id=$1 AND archived_at IS NULL ORDER BY id FOR UPDATE', [s.id]);
    const ids = live.map(v => String(v.id)), given = Object.keys(weights);
    if (given.length !== ids.length || given.some(k => !ids.includes(k))) fail(400, 'Give a split for every active variation and no others.');
    const w = ids.map(id => [id, typeof weights[id] === 'number' ? weights[id] : /^\d{1,3}$/.test(String(weights[id]).trim()) ? Number(weights[id]) : NaN]);
    if (w.some(([, x]) => !Number.isInteger(x) || x < 0 || x > 100)) fail(400, 'Each split must be a whole number from 0 to 100.');
    if (w.reduce((t, [, x]) => t + x, 0) !== 100) fail(400, 'Must total 100.');
    for (const [id, x] of w) await db.query('UPDATE funnel_variants SET weight=$2,updated_at=now() WHERE id=$1', [id, x]);
    await audit(db, 'page split', s.id, `${w.map(([id, x]) => `${id}=${x}`).join(',')} by ${actor}`);
  });
}
const pauseSet = (on, action) => async (pool, stepId, variantId, actor = 'owner') => {
  actor = actorOf(actor);
  await transaction(pool, async db => {
    const s = await stepOf(db, stepId), v = await variantOf(db, s.id, variantId, true);
    if (v.archived_at) fail(409, 'That variation is archived.');
    await db.query(`UPDATE funnel_variants SET paused_at=${on ? 'COALESCE(paused_at,now())' : 'NULL'},updated_at=now() WHERE id=$1`, [v.id]);
    await audit(db, action, s.id, `${v.id} by ${actor}`);
  });
};
const pause = pauseSet(true, 'page variant paused'), resume = pauseSet(false, 'page variant resumed');

// ---------- Publish, restore, versions (spec 4) ----------
async function publish(pool, stepId, variantId, versionId, actor = 'owner') {
  actor = actorOf(actor);
  return transaction(pool, async db => {
    const s = await stepOf(db, stepId, true), v = await variantOf(db, s.id, variantId, true);
    if (v.archived_at) fail(409, 'That variation is archived.');
    const ver = await first(db, 'SELECT id,html,consent_text FROM html_versions WHERE id=$1 AND variant_id=$2', [ID(versionId) || fail(404), v.id]) || fail(404);
    if (s.form_mode !== 'off') {
      if (!hasRegisterForm(ver.html, s.form_mode)) fail(400, 'This version has no sign up form. Add data-register to the form, or set the form setting to Off.');
      if (!ver.consent_text) fail(400, 'Add the consent text before publishing.');
    }
    const fv = await first(db, 'INSERT INTO funnel_versions(variant_id,content) VALUES($1,$2) RETURNING id', [v.id, JSON.stringify({ html_version_id: Number(ver.id) })]);
    await db.query('UPDATE funnel_variants SET published_version_id=$2,updated_at=now() WHERE id=$1', [v.id, fv.id]);
    await db.query("UPDATE funnels SET status='published',updated_at=now() WHERE id=$1 AND status='draft'", [s.funnel_id]);
    await audit(db, 'page published', s.id, `${v.id}<-${ver.id} by ${actor}`);
    return { funnel_version_id: Number(fv.id) };
  });
}
async function restore(pool, stepId, variantId, versionId, actor = 'owner') {
  actor = actorOf(actor);
  return transaction(pool, async db => {
    const s = await stepOf(db, stepId), v = await variantOf(db, s.id, variantId, true);
    if (v.archived_at) fail(409, 'That variation is archived.');
    const old = await first(db, 'SELECT * FROM html_versions WHERE id=$1 AND variant_id=$2', [ID(versionId) || fail(404), v.id]) || fail(404);
    const version = await insertVersion(db, v.id, { html: old.html, consentText: old.consent_text, source: 'restore', actor, warnings: old.warnings, restoredFrom: old.id, copyFrom: old.id });
    await audit(db, 'page version restored', s.id, `${v.id}: ${old.id}->${version.id} by ${actor}`);
    return { version_id: version.id, version_number: version.number };
  });
}
const publishedVersionSql = "(SELECT (pv.content->>'html_version_id')::bigint FROM funnel_versions pv WHERE pv.id=v.published_version_id)";
async function versions(pool, stepId, variantId) {
  const s = await stepOf(pool, stepId), v = await variantOf(pool, s.id, variantId);
  return (await rows(pool, `SELECT h.id,h.created_at,h.actor,h.source,h.restored_from,jsonb_array_length(h.warnings)::int AS warnings,
      octet_length(h.html) + COALESCE((SELECT sum(a.size) FROM html_version_files f JOIN html_assets a ON a.sha256=f.sha256 WHERE f.version_id=h.id),0)::bigint AS size,
      h.id = ${publishedVersionSql} AS live
    FROM html_versions h JOIN funnel_variants v ON v.id=h.variant_id WHERE h.variant_id=$1 ORDER BY h.id DESC`, [v.id]))
    .map((r, i, all) => ({ ...r, id: Number(r.id), number: all.length - i, size: Number(r.size) }));
}
// signSession always sets 12 hours; shifting now back makes the token expire PREVIEW_MS from now (same trick as funnels JOIN_MS).
const previewToken = (env, versionId, creatorId = null, now = Date.now()) =>
  signSession({ role: 'page_preview', version: ID(versionId) || fail(404), creator: creatorId ? ID(creatorId) : null }, env.HMAC_KEY, now - SESSION_MS + PREVIEW_MS);

// ---------- Console data ----------
const urlOf = s => s.first ? `/p/${s.funnel_slug}` : `/p/${s.funnel_slug}/${s.slug}`;
async function list(pool, range, now = new Date()) {
  const p = period(range, now);
  return (await rows(pool, `SELECT s.id,s.slug,s.form_mode,f.id AS funnel_id,f.slug AS funnel_slug,f.name AS funnel_name,f.status AS funnel_status,t.name AS workshop_type,
      s.position = (SELECT min(position) FROM funnel_steps x WHERE x.funnel_id=f.id AND x.deleted_at IS NULL) AS first,
      (SELECT count(*)::int FROM funnel_variants v WHERE v.step_id=s.id AND v.archived_at IS NULL AND v.paused_at IS NULL AND v.published_version_id IS NOT NULL AND v.weight>0) AS live,
      (SELECT count(*)::int FROM funnel_variants v WHERE v.step_id=s.id AND v.archived_at IS NULL AND v.paused_at IS NOT NULL) AS paused,
      (SELECT max(h.created_at) FROM html_versions h JOIN funnel_variants v ON v.id=h.variant_id WHERE v.step_id=s.id) AS last_saved,
      (SELECT count(*)::int FROM funnel_views w WHERE w.step_id=s.id AND w.ts>=$1 AND w.ts<$2) AS views,
      (SELECT count(*)::int FROM registrations r JOIN funnel_variants v ON v.id=r.funnel_variant_id WHERE v.step_id=s.id AND r.ts>=$1 AND r.ts<$2) AS registrations
    FROM funnel_steps s JOIN funnels f ON f.id=s.funnel_id LEFT JOIN workshop_types t ON t.id=f.workshop_type_id
    WHERE s.format='html' AND s.deleted_at IS NULL AND f.status<>'archived' ORDER BY last_saved DESC NULLS LAST,s.id DESC`, [p.since, p.until]))
    .map(s => ({ ...s, id: Number(s.id), funnel_id: Number(s.funnel_id), url: urlOf(s), status: s.funnel_status === 'published' && s.live ? 'Live' : 'Draft' }));
}
async function get(pool, stepId) {
  const s = await stepOf(pool, stepId);
  const firstStep = await first(pool, 'SELECT id FROM funnel_steps WHERE funnel_id=$1 AND deleted_at IS NULL ORDER BY position LIMIT 1', [s.funnel_id]);
  const type = s.workshop_type_id ? await first(pool, 'SELECT id,slug,name FROM workshop_types WHERE id=$1', [s.workshop_type_id]) : null;
  const variants = (await rows(pool, `SELECT v.*,${publishedVersionSql} AS published_html_version_id,
      h.created_at AS latest_at,h.source AS latest_source,h.actor AS latest_actor,jsonb_array_length(h.warnings)::int AS latest_warnings,h.warnings AS latest_warning_list
    FROM funnel_variants v LEFT JOIN html_versions h ON h.id=v.html_version_id WHERE v.step_id=$1 ORDER BY v.id`, [s.id]))
    .map(v => ({ ...v, id: Number(v.id), status: v.archived_at ? 'Archived' : v.paused_at ? 'Paused' : v.published_version_id && v.weight > 0 ? 'Live' : 'Draft' }));
  return { step: { ...s, id: Number(s.id), funnel_id: Number(s.funnel_id) }, url: urlOf({ ...s, first: String(firstStep.id) === String(s.id) }), workshop_type: type, variants };
}
// funnels.stats filtered to this step, plus sale rate (seats / uniques, null with no visitors) and the event table.
async function stats(pool, stepId, range, now = new Date()) {
  const s = await stepOf(pool, stepId), all = await funnels.stats(pool, s.funnel_id, range, now);
  const variants = all.variants.filter(v => String(v.step_id) === String(s.id)).map(v => ({ ...v, sale_rate: v.uniques ? v.seats / v.uniques : null }));
  return { range: all.range, since: all.since, until: all.until, variants, events: await events(pool, stepId, range, now) };
}
async function events(pool, stepId, range, now = new Date()) {
  const s = await stepOf(pool, stepId), p = period(range, now);
  const base = await rows(pool, `WITH w AS (SELECT w.id,w.variant_id FROM funnel_views w WHERE w.step_id=$1 AND w.ts>=$2 AND w.ts<$3)
    SELECT v.id,v.name,(SELECT count(*)::int FROM w WHERE w.variant_id=v.id) AS views,
      ${[25, 50, 75, 100].map(d => `(SELECT count(*)::int FROM page_events e JOIN w ON w.id=e.view_id WHERE w.variant_id=v.id AND e.kind='scroll' AND e.depth=${d}) AS d${d}`).join(',')}
    FROM funnel_variants v WHERE v.step_id=$1 ORDER BY v.id`, [s.id, p.since, p.until]);
  const clicks = await rows(pool, `SELECT w.variant_id,e.target,count(*)::int AS n FROM page_events e JOIN funnel_views w ON w.id=e.view_id
    WHERE w.step_id=$1 AND w.ts>=$2 AND w.ts<$3 AND e.kind='click' GROUP BY 1,2 ORDER BY n DESC,e.target`, [s.id, p.since, p.until]);
  return base.map(v => ({ variant_id: Number(v.id), name: v.name, views: v.views,
    reached: Object.fromEntries([25, 50, 75, 100].map(d => [d, v.views ? v[`d${d}`] / v.views : null])),
    top_clicks: clicks.filter(c => String(c.variant_id) === String(v.id)).slice(0, 5).map(c => ({ target: c.target, count: c.n })) }));
}

module.exports = {
  LIMIT_KEYS, SETTING_KEYS, ASSET_TYPES, OWNER_SETTINGS, SETTING_LABELS, CONSENT_MAX, PREVIEW_MS, MODES,
  settings, limitsOf, saveOwnerSettings,
  readZip, isZip, checkHtml, decodeHtml,
  mask, tags, forms, registerForms, hasRegisterForm, references, resolveRel, visibleText, OWN_TAG,
  createPage, saveSettings, saveVersion, upload, addVariant, duplicate, setSplit, pause, resume,
  publish, restore, versions, previewToken, list, get, stats, events
};
