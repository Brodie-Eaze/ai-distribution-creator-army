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

const CSS = `
@font-face{font-family:Inter;src:url(Inter-var.ttf) format("truetype");font-weight:100 900}
:root{${Object.entries(T).map(([k, v]) => `--${k}:${v}`).join(';')};--ff:Inter,-apple-system,system-ui,sans-serif}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:390px;height:844px;overflow:hidden;background:var(--background)}
body{color:var(--foreground);font:15px/20px var(--ff);font-feature-settings:"cv11","ss01";-webkit-font-smoothing:antialiased;position:relative}
.ic{flex:none;display:block}
.scr{position:absolute;inset:0;overflow:hidden}
.pad{padding:0 20px}
/* iOS chrome */
.sb{position:absolute;top:0;left:0;right:0;height:54px;z-index:40;display:flex;align-items:center;justify-content:space-between;padding:0 30px 0 44px;font:600 17px/22px -apple-system,var(--ff);letter-spacing:-.02em}
.sb.blur{background:rgba(9,9,11,.82);backdrop-filter:blur(12px)}
.island{position:absolute;left:50%;top:11px;width:126px;height:37px;margin-left:-63px;border-radius:20px;background:#000}
.sbr{display:flex;gap:6px;align-items:center}
.hi{position:absolute;left:50%;bottom:8px;width:139px;height:5px;margin-left:-70px;border-radius:3px;background:#fafafa;z-index:60}
/* Tab bar: desktop sidebar translated. Same icons, same blue marker on the active item. */
.tb{position:absolute;left:0;right:0;bottom:0;height:83px;z-index:30;display:grid;grid-template-columns:repeat(4,1fr);padding:0 8px;background:rgba(9,9,11,.96);backdrop-filter:blur(16px);border-top:1px solid var(--border)}
.tb a{position:relative;display:flex;flex-direction:column;align-items:center;gap:4px;padding-top:9px;color:var(--g8);font:500 10px/12px var(--ff);text-decoration:none}
.tb a.on{color:var(--foreground)}
.tb a.on::before{content:"";position:absolute;top:-1px;left:50%;width:20px;margin-left:-10px;height:2px;border-radius:0 0 2px 2px;background:var(--primary)}
/* Headers */
.nav{position:absolute;top:54px;left:0;right:0;height:52px;display:flex;align-items:center;justify-content:space-between;padding:0 12px 0 20px;z-index:20}
.brand{display:flex;align-items:center;gap:10px}
.logo{display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:#000;box-shadow:inset 0 0 0 1px var(--border)}
.btxt{display:flex;flex-direction:column;line-height:16px}.btxt b{font-weight:600;font-size:15px;line-height:19px}.btxt span{font-size:12px;color:var(--muted-foreground)}
.ibtn{position:relative;display:grid;place-items:center;width:44px;height:44px;border-radius:12px;color:var(--foreground)}
.ibtn .dotb{position:absolute;top:11px;right:12px;width:8px;height:8px;border-radius:9999px;background:var(--primary);box-shadow:0 0 0 2px var(--background)}
.avatar{display:grid;place-items:center;flex:none;width:32px;height:32px;border-radius:9999px;background:var(--secondary);font:500 12px/1 var(--ff);letter-spacing:.02em}
.lt{font:600 30px/36px var(--ff);letter-spacing:-.025em}
.ltrow{position:absolute;top:54px;left:0;right:0;display:flex;align-items:flex-end;justify-content:space-between;height:60px;padding:0 12px 6px 20px}
.inav{position:absolute;top:54px;left:0;right:0;height:48px;display:grid;grid-template-columns:44px 1fr 44px;align-items:center;padding:0 8px;z-index:20;background:rgba(9,9,11,.82);backdrop-filter:blur(12px)}
.inav .t{text-align:center;font:600 16px/20px var(--ff);letter-spacing:-.01em}
/* Hub primitives, scaled for touch */
.btn{display:flex;align-items:center;justify-content:center;gap:8px;height:52px;padding:0 20px;border-radius:12px;border:1px solid transparent;background:var(--secondary);color:var(--foreground);font:600 16px/20px var(--ff);letter-spacing:-.01em;box-shadow:var(--shadow-sm);white-space:nowrap}
.btn.primary{background:var(--primary);color:#fff;box-shadow:0 1px 2px rgba(0,0,0,.3),inset 0 1px 0 rgba(255,255,255,.12),0 8px 24px -8px rgba(59,130,246,.55)}
.btn.outline{background:rgba(255,255,255,.02);border-color:var(--input)}
.btn.ghost{background:none;box-shadow:none}
.btn.sq{width:52px;padding:0}
.btn.sm{height:36px;padding:0 14px;font-size:14px;border-radius:9px}
.card{border:1px solid var(--border);border-radius:14px;background:var(--card);box-shadow:var(--shadow-sm);overflow:hidden}
.pill{display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 8px;border-radius:6px;border:1px solid transparent;background:var(--secondary);font:500 12px/16px var(--ff);white-space:nowrap}
.pill.out{background:transparent;border-color:var(--border)}
.pill.live{background:var(--bsoft);border-color:var(--bsoftline)}
.pill .d{width:6px;height:6px;border-radius:9999px;background:var(--foreground)}.pill.live .d{background:var(--primary)}
.meta{color:var(--muted-foreground);font-size:13px;line-height:18px}
.h2{font:600 17px/22px var(--ff);letter-spacing:-.01em}
.sech{display:flex;align-items:center;justify-content:space-between;margin:0 0 4px}
.sech a{color:var(--muted-foreground);font-size:14px;text-decoration:none}
/* List rows (desktop .lrow), grouped like iOS */
.group{border:1px solid var(--border);border-radius:14px;background:var(--card);overflow:hidden}
.lrow{display:flex;align-items:center;gap:12px;min-height:60px;padding:10px 16px;border-top:1px solid var(--border)}
.lrow:first-child{border-top:0}
.plain .lrow{padding:10px 0}
.itile{display:grid;place-items:center;width:36px;height:36px;border-radius:10px;border:1px solid var(--border);background:var(--muted);color:var(--t69);flex:none}
.ltext{display:flex;flex-direction:column;min-width:0;flex:1}.ltext b{font-weight:500;font-size:15px;line-height:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ltext .meta{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.amt{font:500 15px/20px var(--ff);font-variant-numeric:tabular-nums;white-space:nowrap;text-align:right}
.chev{color:var(--g7)}
.udot{width:8px;height:8px;border-radius:9999px;background:var(--primary);flex:none}
/* Hero card + floating real app icons (desktop .herocard/.cloud) */
.herocard{position:relative;overflow:hidden;border-radius:16px;border:1px solid var(--border);background:radial-gradient(120% 140% at 100% 0%,rgba(59,130,246,.12),transparent 55%),var(--card);box-shadow:var(--shadow-sm)}
.cloud{position:absolute;inset:0 0 auto 0;pointer-events:none}
.ct{position:absolute;perspective:600px}
.ct .fl{display:block;width:100%;height:100%;border-radius:23%;transform:rotate(var(--tilt,0deg));filter:drop-shadow(0 1px 1px rgba(0,0,0,.35)) drop-shadow(0 10px 14px rgba(0,0,0,.45)) drop-shadow(0 24px 30px rgba(0,0,0,.35))}
.ct svg,.appi svg{display:block;width:100%;height:100%}
.ct.soft{filter:blur(.6px) saturate(.9)}
.appi{display:block;flex:none;border-radius:23%;overflow:hidden}
.ballabel{font:500 13px/18px var(--ff);color:var(--muted-foreground)}
.balance{font:600 48px/52px var(--ff);letter-spacing:-.035em;font-variant-numeric:tabular-nums}
.balance .cur{margin-left:8px;font-size:15px;font-weight:500;color:var(--muted-foreground);letter-spacing:0}
.balsub{margin-top:6px;color:var(--muted-foreground);font-size:15px;line-height:20px}
.balsub b{color:var(--foreground);font-weight:500}
/* Underline tabs (desktop .utabs) and segmented ranges (desktop .ranges) */
.utabs{display:flex;gap:4px;box-shadow:inset 0 -1px 0 var(--border)}
.utabs a{position:relative;display:inline-flex;align-items:center;gap:6px;height:40px;padding:0 10px;color:var(--muted-foreground);font-weight:500;font-size:15px;text-decoration:none}
.utabs a.on{color:var(--foreground)}
.utabs a.on::before{content:"";position:absolute;left:8px;right:8px;bottom:0;height:2px;border-radius:2px;background:var(--primary)}
.cnt{display:inline-grid;place-items:center;min-width:20px;height:20px;padding:0 6px;border-radius:6px;background:var(--secondary);font-size:12px;color:var(--muted-foreground)}
.ranges{display:flex;gap:2px;height:36px;padding:3px;border-radius:var(--radius);background:var(--muted)}
.ranges a{flex:1;display:grid;place-items:center;border-radius:7px;color:var(--muted-foreground);font:500 13px/1 var(--ff);border:1px solid transparent}
.ranges a.on{background:var(--background);border-color:var(--border);color:var(--foreground);box-shadow:var(--shadow-sm)}
/* Inputs (desktop input) */
.inp{display:flex;align-items:center;gap:10px;height:52px;padding:0 6px 0 14px;border-radius:12px;border:1px solid var(--input);background:rgba(255,255,255,.03);box-shadow:var(--shadow-sm);font-size:15px}
.inp .v{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.inp.focus{border-color:var(--ring);box-shadow:0 0 0 3px rgba(59,130,246,.25)}
.ph{color:var(--g8)}
/* Step segments (desktop .segs) */
.segs{display:flex;gap:4px}.segs i{display:block;width:22px;height:4px;border-radius:2px;background:var(--g4)}.segs i.on{background:var(--primary)}
/* Bottom action bar above tab bar */
.dock{position:absolute;left:0;right:0;z-index:25;padding:12px 20px;display:flex;gap:10px;background:linear-gradient(to bottom,rgba(9,9,11,0),rgba(9,9,11,.92) 28%,var(--background))}
/* Sheet (desktop dialog) */
.scrim{position:absolute;inset:0;background:rgba(0,0,0,.6);z-index:45}
.sheet{position:absolute;left:0;right:0;bottom:0;z-index:50;border-radius:22px 22px 0 0;background:var(--popover);border-top:1px solid var(--border);box-shadow:var(--shadow-lg);padding:8px 20px 34px}
.grab{width:36px;height:5px;border-radius:3px;background:var(--g5);margin:0 auto 14px}
/* Toast */
.toast{position:absolute;bottom:100px;left:50%;transform:translateX(-50%);z-index:55;display:flex;align-items:center;gap:8px;height:44px;padding:0 16px 0 12px;border-radius:14px;background:var(--popover);border:1px solid var(--border);box-shadow:var(--shadow-lg);font:500 15px/20px var(--ff);white-space:nowrap}
.toast .ok{display:grid;place-items:center;width:22px;height:22px;border-radius:9999px;background:var(--primary);color:#fff}
`;

const statusbar = (blur) => `<div class="sb${blur ? ' blur' : ''}"><span>9:41</span><div class="island"></div><div class="sbr">
<svg width="18" height="12" viewBox="0 0 18 12"><g fill="#fafafa"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></g></svg>
<svg width="16" height="12" viewBox="0 0 16 12"><path fill="#fafafa" d="M8 2.3c2.3 0 4.4.9 6 2.4l1.1-1.1A10 10 0 0 0 8 .7 10 10 0 0 0 .9 3.6L2 4.7a8.5 8.5 0 0 1 6-2.4zm0 3.3c1.4 0 2.6.5 3.6 1.4l1.1-1.1A6.7 6.7 0 0 0 8 4a6.7 6.7 0 0 0-4.7 1.9L4.4 7c1-.9 2.2-1.4 3.6-1.4zM8 9a2 2 0 0 0-1.4.6L8 11l1.4-1.4A2 2 0 0 0 8 9z"/></svg>
<svg width="27" height="13" viewBox="0 0 27 13"><rect x=".5" y=".5" width="23" height="12" rx="3.8" fill="none" stroke="#fafafa" stroke-opacity=".35"/><rect x="2" y="2" width="20" height="9" rx="2.5" fill="#fafafa"/><path d="M25 4.5v4c.8-.3 1.3-1.1 1.3-2s-.5-1.7-1.3-2z" fill="#fafafa" fill-opacity=".4"/></svg></div></div>`;
const tabbar = (on) => `<nav class="tb">${[['home', 'Home', 'home'], ['bolt', 'Post', 'post'], ['wallet', 'Earnings', 'earn'], ['user', 'Me', 'me']].map(([i, l, k]) => `<a class="${k === on ? 'on' : ''}">${ic(i, 24, k === on ? 2 : 1.75)}${l}</a>`).join('')}</nav>`;
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=390,initial-scale=1"><title>${title}</title><style>${CSS}</style></head><body>${GLOSS}${body}<div class="hi"></div></body></html>`;
const cloud = (items) => `<div class="cloud">${items.map(([k, x, y, s, tilt, soft]) => `<span class="ct${soft ? ' soft' : ''}" style="left:${x}px;top:${y}px;width:${s}px;height:${s}px;--tilt:${tilt}deg${soft ? ';opacity:.85' : ''}"><span class="fl">${APPICON[k]}</span></span>`).join('')}</div>`;
const row = (tile, title, meta, trail = '', extra = '') => `<div class="lrow"${extra}>${tile}<div class="ltext"><b>${title}</b>${meta ? `<span class="meta">${meta}</span>` : ''}</div>${trail}</div>`;
const itile = (n) => `<span class="itile">${ic(n, 18)}</span>`;
const chev = `<span class="chev">${ic('right', 18)}</span>`;
const LINK = 'aidist.co/c/sam-k';

const screens = {};

screens.home = page('Home', `<div class="scr">${statusbar()}
<div class="nav"><div class="brand"><span class="logo">${mark(22)}</span><div class="btxt"><b>AI Distribution</b><span>Creator hub</span></div></div>
<div style="display:flex;align-items:center"><span class="ibtn">${ic('bell', 22)}<span class="dotb"></span></span><span class="avatar" style="margin:0 6px 0 4px">SK</span></div></div>
<div class="pad" style="position:absolute;top:114px;left:0;right:0">
 <div class="herocard" style="height:286px">
  ${cloud([['instagram', 22, 28, 54, -6], ['tiktok', 100, 92, 40, 7, 1], ['threads', 152, 20, 50, -3], ['youtube', 218, 84, 44, 6], ['zoom', 270, 22, 42, -5, 1], ['linkedin', 300, 92, 48, 4], ['snapchat', 236, 150, 30, -4, 1]])}
  <div style="position:absolute;left:20px;right:20px;bottom:20px">
   <div class="ballabel">Available to pay out</div>
   <div class="balance">$24.00<span class="cur">AUD</span></div>
   <div class="balsub"><b>$84.80</b> on the way</div>
  </div>
 </div>
 <div class="inp" style="margin-top:14px">${ic('link', 18)}<span class="v">${LINK}</span><span class="btn sm ghost" style="height:40px">${ic('copy', 18)}Copy</span></div>
 <div class="btn primary" style="margin-top:10px">${ic('share', 20, 2)}Share my link</div>
 <div class="group" style="margin-top:20px">${row(`<span class="itile" style="font:600 14px/1 var(--ff);color:var(--foreground)">4</span>`, 'Turn on notifications', '<span class="segs" style="margin-top:7px"><i class="on"></i><i class="on"></i><i class="on"></i><i></i><i></i></span>', chev)}</div>
 <div class="sech" style="margin-top:26px"><span class="h2">Activity</span><a>See all</a></div>
 <div class="plain">
  ${row(itile('wallet'), 'Sale made', 'Ready on 26 Dec', '<span class="amt">+$64.80</span>')}
  ${row(itile('users'), 'New sign-up', 'Instagram link. 2h', '')}
 </div>
</div>${tabbar('home')}</div>`);

const hooks = [['instagram', 'Instagram', 'Caption', 'Most people use AI like a search bar.', 'One question, one answer, close the tab. The people getting ahead use it like a team that never clocks off.'],
  ['linkedin', 'LinkedIn', 'Caption', 'The model in three lines.', 'The model I keep hearing about from AI Distribution.']];
const postCard = ([k, name, type, hook, cap], mediaH = 300) => `<div class="card">
 <div style="position:relative;height:${mediaH}px;margin:12px 12px 0;border-radius:10px;background:radial-gradient(120% 120% at 0% 0%,rgba(59,130,246,.16),transparent 55%),var(--muted);overflow:hidden">
  <div style="position:absolute;left:20px;right:20px;bottom:22px;font:600 28px/33px var(--ff);letter-spacing:-.03em">${hook}</div>
  <div style="position:absolute;left:20px;top:20px;display:flex;align-items:center;gap:8px">${mark(20)}<span class="meta" style="color:var(--t69)">AI Distribution</span></div>
 </div>
 <div style="display:flex;align-items:center;gap:12px;padding:14px 16px 0">${app(k, 36)}<div class="ltext"><span class="meta">${name}</span><b>${type}</b></div><span class="pill out">Ready</span></div>
 <p style="padding:10px 16px 0;color:var(--muted-foreground);font-size:15px;line-height:21px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${cap}</p>
 <div style="display:flex;gap:10px;padding:14px 16px 16px"><span class="btn primary" style="flex:1">${ic('copy', 20, 2)}Copy caption</span><span class="btn outline sq">${ic('share', 20)}</span></div>
</div>`;

screens.post = page('Post', `<div class="scr">${statusbar()}
<div class="ltrow"><span class="lt">Post</span><span class="ibtn">${ic('info', 22)}</span></div>
<div class="pad" style="position:absolute;top:118px;left:0;right:0">
 <div class="utabs"><a class="on">Ready posts</a><a>Paid <span class="cnt">2</span></a><a>Mine</a></div>
 <div style="margin-top:16px">${postCard(hooks[0], 286)}</div>
 <div style="margin-top:14px">${postCard(hooks[1], 286)}</div>
</div>
<div class="toast"><span class="ok">${ic('copy', 13, 2.4).replace(P.copy, 'M5 12.5l4.5 4.5L19 7.5')}</span>Copied with your link</div>
${tabbar('post')}</div>`);

screens['post-detail'] = page('Post detail', `<div class="scr">${statusbar(true)}
<div class="inav"><span class="ibtn">${ic('back', 24)}</span><span class="t">Instagram caption</span><span class="ibtn">${ic('share', 22)}</span></div>
<div class="pad" style="position:absolute;top:110px;left:0;right:0">
 <div style="position:relative;height:250px;border-radius:14px;border:1px solid var(--border);background:radial-gradient(120% 120% at 0% 0%,rgba(59,130,246,.16),transparent 55%),var(--muted);overflow:hidden">
  <div style="position:absolute;left:20px;top:20px;display:flex;align-items:center;gap:8px">${mark(20)}<span class="meta" style="color:var(--t69)">AI Distribution</span></div>
  <div style="position:absolute;left:20px;right:20px;bottom:22px;font:600 28px/33px var(--ff);letter-spacing:-.03em">Most people use AI like a search bar.</div>
 </div>
 <div style="margin-top:18px;font-size:16px;line-height:24px;color:var(--t69)">
  <p>Most people use AI like a search bar. One question, one answer, close the tab.</p>
  <p style="margin-top:12px">The people getting ahead use it like a team that never clocks off. Free live workshop this week. Link below.</p>
  <p style="margin-top:12px;color:var(--foreground)">${LINK}/ig</p>
 </div>
 <div class="meta" style="margin-top:14px">Uses your Instagram link</div>
</div>
<div class="scrim" style="top:470px;background:none"></div>
<div class="sheet" style="padding-bottom:30px"><div class="grab"></div>
 <div class="h2">Posted it?</div>
 <div class="inp focus" style="margin-top:12px"><span class="v ph">Paste your post link</span><span class="btn sm" style="height:40px">Paste</span></div>
 <div style="display:flex;gap:10px;margin-top:12px"><span class="btn outline" style="flex:1">${ic('copy', 20)}Copy</span><span class="btn primary" style="flex:1.4">Send for review</span></div>
</div></div>`);

screens.campaign = page('Campaign', `<div class="scr">${statusbar(true)}
<div class="inav"><span class="ibtn">${ic('back', 24)}</span><span class="t"></span><span class="ibtn">${ic('info', 22)}</span></div>
<div class="pad" style="position:absolute;top:106px;left:0;right:0">
 <div style="display:flex;align-items:center;justify-content:space-between"><span class="meta">Per 1,000 views</span><span class="pill live"><span class="d"></span>Joined</span></div>
 <div class="lt" style="margin-top:4px">Summer workshop clips</div>
 <div class="herocard" style="margin-top:18px;padding:20px">
  <div class="ballabel">You earn</div>
  <div class="balance">$2.00</div>
  <div class="balsub">per 1,000 views. Up to <b>$50.00</b> a post.</div>
  <div style="display:flex;gap:8px;margin-top:18px">${app('tiktok', 32)}${app('instagram', 32)}${app('youtube', 32)}</div>
 </div>
 <div style="margin-top:20px"><div style="height:4px;border-radius:2px;background:var(--g4)"><div style="width:98%;height:4px;border-radius:2px;background:var(--primary)"></div></div>
  <div class="meta" style="margin-top:8px;display:flex;justify-content:space-between"><span>$490.00 of $500.00 left</span><span>Ends 11 Jan</span></div></div>
 <div class="group" style="margin-top:20px">${row(itile('info'), 'Rules', '3 to follow', chev)}${row(itile('bolt'), 'Clips to post', '4 ready', chev)}</div>
 <div class="sech" style="margin-top:24px"><span class="h2">Your posts</span></div>
 <div class="plain">${row(app('tiktok', 36), 'TikTok clip', 'Sent 2h ago', '<span class="pill out">In review</span>')}${row(app('instagram', 36), 'Instagram reel', '3,140 views', '<span class="amt">$6.28</span>')}</div>
</div>
<div class="dock" style="bottom:0;padding-bottom:34px"><span class="btn primary" style="flex:1">${ic('plus', 20, 2)}Submit a post</span></div></div>`);

screens.earnings = page('Earnings', `<div class="scr">${statusbar()}
<div class="ltrow"><span class="lt">Earnings</span><span class="ibtn">${ic('right', 22).replace('class="ic"', 'class="ic" style="opacity:0"')}</span></div>
<div class="pad" style="position:absolute;top:126px;left:0;right:0">
 <div class="ballabel">Available to pay out</div>
 <div class="balance">$24.00<span class="cur">AUD</span></div>
 <div class="balsub"><b>$84.80</b> on the way. <b>$24.00</b> paid so far.</div>
 <svg viewBox="0 0 350 132" width="350" height="132" style="display:block;margin-top:18px">
  <defs><linearGradient id="ar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b82f6" stop-opacity=".28"/><stop offset="1" stop-color="#3b82f6" stop-opacity="0"/></linearGradient></defs>
  <g stroke="rgba(255,255,255,.08)"><path d="M0 22H350M0 62H350M0 102H350"/></g>
  <path d="M0 122 L60 122 L95 118 L140 104 L180 104 L215 88 L255 90 L290 52 L320 46 L344 30 L344 124 L0 124Z" fill="url(#ar)"/>
  <path d="M0 122 L60 122 L95 118 L140 104 L180 104 L215 88 L255 90 L290 52 L320 46 L344 30" fill="none" stroke="#3b82f6" stroke-width="2" stroke-linejoin="round"/>
  <path d="M0 125H350" stroke="rgba(255,255,255,.18)" stroke-dasharray="1 4"/>
  <circle cx="344" cy="30" r="4" fill="#09090b" stroke="#3b82f6" stroke-width="2"/>
 </svg>
 <div class="ranges" style="margin-top:12px"><a>7D</a><a class="on">30D</a><a>90D</a><a>1Y</a></div>
 <div class="sech" style="margin-top:24px"><span class="h2">History</span></div>
 <div class="plain">
  ${row(itile('wallet'), 'Seat sale', 'Ready on 26 Dec', '<span class="amt">+$64.80</span>')}
  ${row(itile('megaphone'), 'Summer workshop clips', 'Ready on 21 Dec', '<span class="amt">+$20.00</span>')}
  ${row(itile('check'), 'Payout sent', '2 Dec', '<span class="amt" style="color:var(--muted-foreground)">$24.00</span>')}
 </div>
</div>
<div class="dock" style="bottom:83px"><span class="btn primary" style="flex:1">Request payout</span></div>
${tabbar('earn')}</div>`);

screens.me = page('Me', `<div class="scr">${statusbar()}
<div class="ltrow"><span class="lt">Me</span></div>
<div class="pad" style="position:absolute;top:130px;left:0;right:0">
 <div style="display:flex;align-items:center;gap:14px"><span class="avatar" style="width:56px;height:56px;font-size:18px">SK</span><div class="ltext"><b style="font-size:18px;line-height:24px;font-weight:600">Sam Kelly</b><span class="meta">Creator. Code SAMK</span></div></div>
 <div class="group" style="margin-top:22px">
  ${row(itile('link'), 'My links', '6 platforms', chev)}
  ${row(itile('trend'), 'Results', '412 clicks. 38 sign-ups. 2 sales.', chev)}
  ${row(itile('wallet'), 'Payout details', 'Bank account ending 42', chev)}
 </div>
 <div class="group" style="margin-top:16px">
  ${row(itile('bell'), 'Notifications', '', chev)}
  ${row(itile('book'), 'Training', '', chev)}
  ${row(itile('info'), 'Posting rules', '', chev)}
  ${row(itile('key'), 'Password', '', chev)}
 </div>
 <div class="btn ghost" style="margin-top:14px;color:var(--muted-foreground);font-weight:500">Sign out</div>
</div>${tabbar('me')}</div>`);

// Sale celebration: full-screen moment, same herocard language turned up.
const sparks = Array.from({ length: 26 }, (_, i) => { if ((270 + Math.sin(i * 137.5 * Math.PI / 180) * (74 + (i * 37) % 90) * .7) > 330) return ''; const a = i * 137.5 * Math.PI / 180, r = 74 + (i * 37) % 90; return `<i style="position:absolute;left:${195 + Math.cos(a) * r * 1.3}px;top:${270 + Math.sin(a) * r * .7}px;width:${i % 3 ? 4 : 6}px;height:${i % 3 ? 4 : 6}px;border-radius:9999px;background:${i % 4 ? '#3b82f6' : '#fafafa'};opacity:${.35 + (i % 5) * .12}"></i>`; }).join('');
screens['sale-celebration'] = page('Sale made', `<div class="scr" style="background:radial-gradient(80% 50% at 50% 36%,rgba(59,130,246,.30),transparent 70%),var(--background)">${statusbar()}
<div style="position:absolute;right:12px;top:58px" class="ibtn">${ic('x', 22)}</div>
${sparks}
${cloud([['instagram', 34, 150, 48, -8, 1], ['tiktok', 300, 132, 44, 7, 1], ['zoom', 300, 520, 40, -5, 1], ['youtube', 46, 540, 38, 6, 1]])}
<div style="position:absolute;left:50%;top:222px;margin-left:-48px;width:96px;height:96px;border-radius:26px;background:#000;display:grid;place-items:center;box-shadow:inset 0 0 0 1px var(--border),0 20px 60px -10px rgba(59,130,246,.6)">${mark(56)}</div>
<div style="position:absolute;left:20px;right:20px;top:352px;text-align:center">
 <div class="ballabel" style="font-size:15px">You made a sale</div>
 <div class="balance" style="font-size:64px;line-height:70px;margin-top:6px">+$64.80</div>
 <div class="balsub">Ready to pay out on 26 Dec</div>
</div>
<div style="position:absolute;left:20px;right:20px;bottom:44px"><div class="btn primary">${ic('share', 20, 2)}Share my link</div><div class="btn ghost" style="margin-top:6px;color:var(--muted-foreground)">Done</div></div>
</div>`);

screens['sign-in'] = page('Sign in', `<div class="scr" style="background:radial-gradient(120% 60% at 100% 0%,rgba(59,130,246,.12),transparent 55%),var(--background)">${statusbar()}
${cloud([['instagram', 28, 96, 58, -6], ['threads', 120, 160, 44, 5, 1], ['tiktok', 196, 84, 54, -3], ['youtube', 292, 140, 50, 6], ['zoom', 62, 236, 40, -5, 1], ['linkedin', 250, 250, 46, 4, 1], ['snapchat', 170, 262, 36, -4, 1]])}
<div class="pad" style="position:absolute;left:0;right:0;top:372px">
 <span class="logo" style="width:52px;height:52px;border-radius:14px">${mark(32)}</span>
 <div class="lt" style="margin-top:18px">Share. Get paid.</div>
 <div class="balsub" style="margin-top:6px">Creator hub by AI Distribution</div>
</div>
<div class="pad" style="position:absolute;left:0;right:0;bottom:44px">
 <div class="inp focus"><span class="v">sam@example.com</span></div>
 <div class="btn primary" style="margin-top:10px">Email me a sign-in link</div>
 <div class="btn ghost" style="margin-top:6px;color:var(--muted-foreground);font-weight:500">Use a password</div>
</div></div>`);

screens.inbox = page('Inbox', `<div class="scr">${statusbar(true)}
<div class="inav"><span class="ibtn">${ic('back', 24)}</span><span class="t">Inbox</span><span class="ibtn"></span></div>
<div class="pad" style="position:absolute;top:114px;left:0;right:0">
 <div class="meta" style="font-weight:500">Today</div>
 <div class="plain">
  ${row(itile('wallet'), 'Sale made. +$64.80', '12m', '<span class="udot"></span>')}
  ${row(itile('users'), 'New sign-up from Instagram', '2h', '<span class="udot"></span>')}
  ${row(itile('check'), 'Post approved', 'Most people use AI like a search bar. 5h', '<span class="udot"></span>')}
 </div>
 <div class="meta" style="font-weight:500;margin-top:20px">Earlier</div>
 <div class="plain">
  ${row(itile('x'), 'Post not approved', 'Add #ad to the first line. Tap to fix. 2d')}
  ${row(itile('check'), 'Payout sent. $24.00', '2 Dec')}
  ${row(itile('users'), '3 new sign-ups from TikTok', '1 Dec')}
  ${row(itile('megaphone'), 'New paid campaign', 'Summer workshop clips. 30 Nov')}
 </div>
</div></div>`);

fs.mkdirSync(OUT, { recursive: true });
for (const [n, html] of Object.entries(screens)) {
  if (/[–—]/.test(html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<svg[\s\S]*?<\/svg>/g, ''))) throw new Error('dash in ' + n);
  fs.writeFileSync(path.join(OUT, n + '.html'), html);
}
fs.writeFileSync(path.join(OUT, 'tokens.json'), JSON.stringify({ source: ROOT + '/hub.css :root', colors: T, font: { family: 'Inter', features: ['cv11', 'ss01'] },
  type: { largeTitle: '600 30/36 -0.025em', hero: '600 48/52 -0.035em tabular', title: '600 17/22 -0.01em (desktop h2 16/24)', body: '400 15/20', meta: '400 13/18 muted-foreground', tab: '500 10/12', button: '600 16/20 -0.01em' },
  radius: { base: '10px (hub --radius .625rem)', button: 12, card: 14, hero: 16, sheet: 22, tile: 10, pill: 6 },
  size: { button: 52, buttonSmall: 36, row: 60, iconTile: 36, tabBar: 83, sideMargin: 20, hitTarget: 44 },
  shadow: { sm: T['shadow-sm'], lg: T['shadow-lg'], primaryGlow: '0 8px 24px -8px rgba(59,130,246,.55)' },
  icons: 'lib/portal-views.js ICONS, 24 grid, stroke 1.75 (2 when active), round caps' }, null, 2));
console.log('built', Object.keys(screens).length);
