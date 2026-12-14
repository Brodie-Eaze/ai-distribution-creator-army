// GET /get-app: the one download link everywhere. A phone goes straight to its store once the owner sets IOS_APP_URL or ANDROID_APP_URL;
// a computer, or a phone with no store link yet, gets a small page with a QR code of this address and the store buttons.
// With no store link at all, the page opens the web app at /app/ so the welcome email's app link always leads somewhere.
const { escape: e } = require('../../../backend/lib/portal-views');
const { qrSvg } = require('./creator-preview');
const { signin } = require('./hub-views');

// Only https links on the stores' own hosts count, so a typo or a stray value never sends a creator somewhere else.
const HOSTS = { ios: 'apps.apple.com', android: 'play.google.com' };
function store(value, kind) {
  try { const u = new URL(String(value || '').trim()); return u.protocol === 'https:' && u.hostname === HOSTS[kind] ? u.href : ''; } catch { return ''; }
}
const stores = env => ({ ios: store(env.IOS_APP_URL, 'ios'), android: store(env.ANDROID_APP_URL, 'android') });
const platform = ua => /iPhone|iPad|iPod/i.test(ua) || /Macintosh/i.test(ua) && /Mobile\//.test(ua) ? 'ios' : /Android/i.test(ua) ? 'android' : '';
const qr = env => qrSvg(new URL('/get-app', env.PUBLIC_URL).href, 'Scan to get the app');
const buttons = (s, cls) => [s.ios && `<a class="${cls}" href="${e(s.ios)}">App Store</a>`, s.android && `<a class="${cls}" href="${e(s.android)}">Google Play</a>`].filter(Boolean).join('');

// Returns the store URL to redirect to, or the page.
function route(env, ua) {
  const s = stores(env), to = s[platform(ua)];
  if (to) return { redirect: to };
  const any = s.ios || s.android;
  return { html: signin({ title: 'Get the app', heading: 'Get the app', body: any
    ? `<div class="si-qr">${qr(env)}</div><div class="si-stores">${buttons(s, 'si-btn si-g')}</div>`
    : '<div class="si-stores"><a class="si-btn si-g" href="/app/">Open the web app</a></div>' }) };
}
module.exports = { stores, platform, route, qr, buttons };
