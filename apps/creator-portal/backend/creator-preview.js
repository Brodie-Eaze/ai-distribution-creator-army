const { signSession, readSession } = require('../../../backend/lib/security');
const { first, fail } = require('../../../backend/lib/store');
const { toQR } = require('../../../backend/vendor/toqr');

const SECONDS = 30 * 60;
const MESSAGE = 'Preview only. Nothing was changed.';
// Match the short-lived session convention used by page previews.
const mint = (id, key, now = Date.now()) => signSession({ role: 'creator_preview', creator: String(id) }, key, now - 12 * 3600000 + SECONDS * 1000);
function read(value, key, now = Date.now()) {
  const s = readSession(value, key, now);
  return s?.role === 'creator_preview' && /^[1-9]\d{0,17}$/.test(s.creator) && s.exp <= now + SECONDS * 1000 ? s : null;
}
async function creator(store, value, key) {
  const s = read(value, key);
  if (!s) fail(401, 'This preview has expired. Open a new preview from the console.');
  const c = store.decode(await first(store.pool, "SELECT * FROM creators WHERE id=$1 AND status='active'", [s.creator]));
  if (!c) fail(401, 'This creator is no longer available to preview.');
  return { ...c, preview: true };
}
function qrSvg(url, label = 'Open this preview on your phone') {
  const cells = toQR(url, 0), size = Math.sqrt(cells.length), path = [];
  for (let i = 0; i < cells.length; i++) if (cells[i]) path.push(`M${i % size + 4} ${Math.floor(i / size) + 4}h1v1h-1z`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + 8} ${size + 8}" role="img" aria-label="${label}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size + 8}v${size + 8}H0z"/><path fill="#000" d="${path.join('')}"/></svg>`;
}
module.exports = { SECONDS, MESSAGE, mint, read, creator, qrSvg };
