// Builds the dir-hub mobile mockups (390x844) from the desktop hub tokens. Run: node build.js
const fs = require('fs'), path = require('path');
const ROOT = '/Users/Brodie/ai-distribution-creator-army/creator-portal-build';
const { APPICON, GLOSS } = require(ROOT + '/lib/appicons.js');
const OUT = path.join(__dirname, 'dir-hub');

// Same line icon paths as the desktop rail (lib/portal-views.js ICONS), plus share/copy/back drawn in the same style.
const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  wallet: 'M19 7V5a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V6M16.5 14h.01',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  bell: 'M6 16v-5a6 6 0 1 1 12 0v5l2 2H4zM10 21h4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  check: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.8 2.8L16 9.5',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2.5 21a6.5 6.5 0 0 1 13 0M16 3.5a4 4 0 0 1 0 7.5M18 14.5a6 6 0 0 1 3.5 6.5',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  megaphone: 'M3 10v4a1 1 0 0 0 1 1h2l6 4V5L6 9H4a1 1 0 0 0-1 1zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12',
  book: 'M4 19V5a2 2 0 0 1 2-2h14v14H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h14v-4',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01',
  right: 'M9 6l6 6-6 6',
  back: 'M15 6l-6 6 6 6',
  key: 'M14.5 9.5a4 4 0 1 0-1.4 3L20 19.5M17 16.5l2-2',
  logout: 'M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h10',
  x: 'M18 6 6 18M6 6l12 12',
  share: 'M12 15V3M7.5 7.5 12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  plus: 'M12 5v14M5 12h14',
  alert: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v5M12 16h.01',
  trophy: 'M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22M18 2H6v7a6 6 0 0 0 12 0V2z',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68 1.65 1.65 0 0 0 10 3.17V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
};
const ic = (n, s = 20, sw = 1.75) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[n]}"/></svg>`;
const app = (k, s) => `<span class="appi" style="width:${s}px;height:${s}px">${APPICON[k]}</span>`;
const mark = (s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 48 48" fill="none" aria-hidden="true"><circle cx="24" cy="24" r="5.5" fill="#3b82f6"/><g stroke="#fafafa" stroke-width="4" stroke-linecap="round"><path d="M32.34 32.63A12 12 0 0 1 15.66 32.63"/><path d="M12.36 26.90A12 12 0 0 1 20.69 12.46"/><path d="M27.31 12.46A12 12 0 0 1 35.64 26.90"/></g><g fill="#fafafa"><circle cx="41.32" cy="34" r="3.6"/><circle cx="6.68" cy="34" r="3.6"/><circle cx="24" cy="4" r="3.6"/></g></svg>`;

// Exact hub.css :root tokens.
const T = {
  background: '#09090b', foreground: '#fafafa', card: '#0c0c0e', popover: '#111113', primary: '#3b82f6', 'primary-hover': '#2f74e8',
  secondary: '#27272a', muted: '#18181b', 'muted-foreground': '#a1a1aa', accent: '#1f1f23', destructive: '#e5484d',
  border: 'rgba(255,255,255,.08)', input: 'rgba(255,255,255,.12)', ring: '#3b82f6', radius: '.625rem', sidebar: '#0c0c0e', 'sidebar-accent': '#1c1c20',
  'chart-1': '#3b82f6', 'chart-2': '#a1a1aa', g2: '#131316', g3: '#1c1c20', g4: '#27272a', g5: '#3f3f46', g7: '#52525b', g8: '#71717a',
  t69: '#d4d4d8', bsoft: 'rgba(59,130,246,.14)', bsoftline: 'rgba(59,130,246,.4)', blue11: '#60a5fa', a2: 'rgba(255,255,255,.025)', a3: 'rgba(255,255,255,.055)', a6: 'rgba(255,255,255,.18)',
  'shadow-sm': '0 1px 2px rgba(0,0,0,.3)', 'shadow-lg': '0 10px 38px -10px rgba(0,0,0,.6),0 10px 20px -15px rgba(0,0,0,.4)',
};

const CSS = require('./css-v3.js').split("${Object.entries(T).map(([k, v]) => `--${k}:${v}`).join(';')}").join(Object.entries(T).map(([k, v]) => `--${k}:${v}`).join(';')) + require('./css-v4.js');

const statusbar = (blur) => `<div class="sb${blur ? ' blur' : ''}"><span>9:41</span><div class="island"></div><div class="sbr">
<svg width="18" height="12" viewBox="0 0 18 12"><g fill="#fafafa"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></g></svg>
<svg width="16" height="12" viewBox="0 0 16 12"><path fill="#fafafa" d="M8 2.3c2.3 0 4.4.9 6 2.4l1.1-1.1A10 10 0 0 0 8 .7 10 10 0 0 0 .9 3.6L2 4.7a8.5 8.5 0 0 1 6-2.4zm0 3.3c1.4 0 2.6.5 3.6 1.4l1.1-1.1A6.7 6.7 0 0 0 8 4a6.7 6.7 0 0 0-4.7 1.9L4.4 7c1-.9 2.2-1.4 3.6-1.4zM8 9a2 2 0 0 0-1.4.6L8 11l1.4-1.4A2 2 0 0 0 8 9z"/></svg>
<svg width="27" height="13" viewBox="0 0 27 13"><rect x=".5" y=".5" width="23" height="12" rx="3.8" fill="none" stroke="#fafafa" stroke-opacity=".35"/><rect x="2" y="2" width="20" height="9" rx="2.5" fill="#fafafa"/><path d="M25 4.5v4c.8-.3 1.3-1.1 1.3-2s-.5-1.7-1.3-2z" fill="#fafafa" fill-opacity=".4"/></svg></div></div>`;
const tabbar = (on) => `<nav class="tb">${[['home', 'Home', 'home'], ['bolt', 'Post', 'post'], ['wallet', 'Earnings', 'earn'], ['user', 'Me', 'me']].map(([i, l, k]) => `<a class="${k === on ? 'on' : ''}">${ic(i, 24, k === on ? 2 : 1.75)}${l}</a>`).join('')}</nav>`;
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=390,initial-scale=1"><title>${title}</title><style>${CSS}</style></head><body>${GLOSS}${body}<div class="hi"></div></body></html>`;
const cloud = (items) => `<div class="cloud">${items.map(([k, x, y, s, tilt, soft]) => `<span class="ct${soft ? ' soft' : ''}" style="left:${x}px;top:${y}px;width:${s}px;height:${s}px;--tilt:${tilt}deg${soft ? ';opacity:.85' : ''}"><span class="fl">${APPICON[k]}</span></span>`).join('')}</div>`;
const row = (tile, title, meta, trail = '', extra = '') => `<div class="lrow"${extra}>${tile}<div class="ltext"><b>${title}</b>${meta ? `<span class="meta">${meta}</span>` : ''}</div>${trail}</div>`;
require('./screens-v3.js')({ page, statusbar, tabbar, cloud, row, ic, app, mark, P, APPICON, screens: (global.SCREENS = {}) });
const screens = global.SCREENS;
fs.mkdirSync(OUT, { recursive: true });
for (const [n, html] of Object.entries(screens)) {
  if (/[–—]/.test(html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<svg[\s\S]*?<\/svg>/g, ''))) throw new Error('dash in ' + n);
  fs.writeFileSync(path.join(OUT, n + '.html'), html);
}
fs.writeFileSync(path.join(OUT, 'tokens.json'), JSON.stringify({ source: ROOT + '/hub.css :root', colors: T, font: { family: 'Inter', features: ['cv11', 'ss01'] },
  type: { largeTitle: '600 28/34 -0.015em', hero: '600 48/52 -0.035em tabular', title: '600 17/22 -0.01em (desktop h2 16/24)', body: '400 15/20', meta: '400 13/18 muted-foreground', tab: '500 10/12', button: '500 16/20' },
  radius: { base: '10px (hub --radius .625rem)', button: 10, input: 10, card: 10, hero: 12, sheet: 14, pill: 6 },
  size: { button: 52, buttonSmall: 36, row: 56, rowIcon: 22, tabBar: 83, sideMargin: 20, hitTarget: 44 },
  shadow: { sm: T['shadow-sm'], lg: T['shadow-lg'], primaryButton: '0 1px 2px rgba(0,0,0,.3), inset 0 1px 0 rgba(255,255,255,.12) (no glow)' },
  icons: 'lib/portal-views.js ICONS, 24 grid, stroke 1.75 (2 when active), round caps' }, null, 2));
console.log('built', Object.keys(screens).length);
