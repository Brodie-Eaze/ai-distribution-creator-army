// v4 screens. One demo creator (Maya Reid, code maya-6a9, same as the desktop mocks) and one sample dataset:
// available $24.00 (Launch week clips), on the way $71.08 = seat sale $64.80 + Summer clips reel $6.28, 1 sale, payout sent $18.00.
// Rules: tab roots = large title + bell. Pushed screens = back button, then the large title in the content. One blue primary per screen. Toasts top.
module.exports = ({ page, statusbar, tabbar, cloud, row, ic, app, mark, P, screens }) => {
  const LINK = 'aidist.co/c/maya-6a9';
  const ri = (n) => `<span class="ricon">${ic(n, 22)}</span>`;
  const chev = `<span class="chev">${ic('right', 18)}</span>`;
  const tick = ic('copy', 13, 2.4).replace(P.copy, 'M5 12.5l4.5 4.5L19 7.5');
  const toast = (t) => `<div class="toast" style="top:60px;bottom:auto;left:20px;right:20px;transform:none;height:52px;justify-content:center">${'<span class="ok">' + tick + '</span>'}${t}</div>`;
  const bell = (unread) => `<span class="ibtn">${ic('bell', 24)}${unread ? '<span class="dotb"></span>' : ''}</span>`;
  const title = (t, unread = true) => `<div class="ltrow" style="align-items:center;height:64px;padding-top:6px"><span class="lt">${t}</span>${bell(unread)}</div>`;
  const back = `<div class="inav"><span class="ibtn">${ic('back', 24)}</span><span></span><span></span></div>`;
  const HEX = '<svg class="hex" viewBox="0 0 24 26" aria-hidden="true"><path d="M12 1.5 22 7v12l-10 5.5L2 19V7z" fill="#a0612d" stroke="#d08a4e" stroke-width="1.5"/><path d="M12 7.5l4.5 2.5v5L12 17.5 7.5 15v-5z" fill="#d08a4e"/></svg>';
  const segs = (n) => `<svg class="segs2" viewBox="0 0 104 4" aria-hidden="true">${[0, 1, 2, 3, 4].map(i => `<rect x="${i * 21}" width="17" height="4" rx="2"${i < n ? ' class="on"' : ''}/>`).join('')}</svg>`;
  const pill = (t) => `<span class="pill">${t}</span>`;

  // Hero = desktop .herocard proportions (min-height 368, art in the top ~180). Cloud stays in the top band.
  const CLOUD = [['instagram', 22, 22, 48, -6], ['threads', 104, 66, 40, 4], ['zoom', 170, 18, 36, -5], ['tiktok', 222, 74, 40, 6], ['linkedin', 268, 20, 38, 4], ['x', 160, 112, 34, -3], ['youtube', 56, 122, 34, 5], ['snapchat', 294, 104, 36, 3], ['facebook', 312, 56, 0, 0]].filter(c => c[3]);
  const hero = (inner) => `<div class="herocard" style="position:absolute;top:124px;left:20px;right:20px;height:356px">${cloud(CLOUD)}
  <div style="position:absolute;left:20px;right:20px;bottom:22px">${inner}</div></div>`;
  const money = (amt, sub, size = 44) => `<div class="ballabel">Available to pay out</div><div class="balance" style="font-size:${size}px;line-height:${size + 8}px">${amt}<span class="cur">AUD</span></div><div class="balsub">${sub}</div>`;
  const linkRow = `<div class="plain" style="position:absolute;top:492px;left:20px;right:20px">${row(ri('link'), LINK, '', `<span class="ricon" style="color:var(--muted-foreground)">${ic('copy', 20)}</span>`)}</div>`;
  const shareBtn = `<div style="position:absolute;left:20px;right:20px;bottom:99px"><div class="btn primary">${ic('share', 20, 2)}Share my link</div></div>`;
  const home = (extra = '') => page('Home', `<div class="scr">${statusbar()}${title('Home')}
${hero(money('$24.00', '<b>$71.08</b> on the way'))}
${linkRow}${shareBtn}${extra}
${tabbar('home')}</div>`);

  screens.home = home();
  screens['home-copied'] = home(toast('Link copied'));

  // New creator: the step is the hero. Desktop "Your path" list below it. No $0.00.
  const step = (n, t, state) => `<div class="lrow">${state === 'done' ? `<span class="stile done">${ic('check', 18)}</span>` : `<span class="stile">${n}</span>`}<div class="ltext"><b style="${state === 'done' ? 'color:var(--muted-foreground)' : ''}">${t}</b></div>${state === 'done' ? '<span class="meta">Done</span>' : ''}</div>`;
  screens['home-new'] = page('Home, new creator', `<div class="scr">${statusbar()}${title('Home', false)}
<div class="pad" style="position:absolute;top:128px;left:0;right:0">
 <div style="display:flex;align-items:center;justify-content:space-between"><span class="h2">Your path</span>${segs(1)}</div>
 <div class="herocard" style="margin-top:14px;padding:20px">
  <div style="display:flex;align-items:center;gap:12px"><span class="stile on">1</span><span class="meta">Up next</span></div>
  <div style="margin-top:16px;font:600 22px/28px var(--ff);letter-spacing:-.015em">Sign the creator agreement</div>
 </div>
 <div class="plain" style="margin-top:8px">
  ${step(2, 'Pass the rules check')}${step(3, 'Set a password')}${step(4, 'Make a link for each platform', 'done')}${step(5, 'Get your first three posts approved')}
 </div>
</div>
<div style="position:absolute;left:20px;right:20px;bottom:99px"><div class="btn primary">Open the agreement</div></div>
${tabbar('home')}</div>`);

  screens['home-loading'] = page('Home, loading', `<div class="scr">${statusbar()}${title('Home', false)}
<div class="herocard" style="position:absolute;top:124px;left:20px;right:20px;height:356px;background:var(--card)">
 <div style="position:absolute;left:20px;bottom:22px"><div class="skel" style="width:120px;height:14px"></div><div class="skel" style="width:190px;height:40px;margin-top:10px"></div><div class="skel" style="width:140px;height:16px;margin-top:10px"></div></div></div>
<div style="position:absolute;top:510px;left:20px;display:flex;gap:12px;align-items:center"><div class="skel" style="width:22px;height:22px;border-radius:6px"></div><div class="skel" style="width:180px;height:14px"></div></div>
<div class="skel" style="position:absolute;left:20px;right:20px;bottom:99px;height:52px;border-radius:10px"></div>
${tabbar('home')}</div>`);

  // Post: one feed. A ready post is the desktop content card (platform tile + "Instagram / Caption" + blue Copy, title, caption).
  // A paid campaign is a hero-style card with a megaphone label, so the two read differently at a glance.
  const feedPost = (k, name, t, cap) => `<div class="card" style="padding:16px">
  <div style="display:flex;align-items:center;gap:12px">${app(k, 36)}<div class="ltext"><span class="meta">${name}</span><b>Caption</b></div><span class="btn sm primary" style="height:32px;padding:0 14px">${ic('copy', 16, 2)}Copy</span><span class="ibtn" style="width:36px;height:36px">${ic('share', 20)}</span></div>
  <div class="h2" style="margin-top:14px">${t}</div>
  <p class="cap clamp" style="margin-top:6px;-webkit-line-clamp:6">${cap}</p></div>`;
  const CAP1 = 'Most people use AI like a search bar. One question, one answer, close the tab. The people getting ahead use it like a team that never clocks off. It writes, it follows up, it books the calls. Free live workshop this week. Link below.';
  const feedCampaign = `<div class="herocard" style="margin-top:12px;padding:18px 20px 20px">
  <div style="display:flex;align-items:center;gap:8px;color:var(--muted-foreground)">${ic('megaphone', 18)}<span class="meta" style="flex:1">Paid campaign</span>${pill('Joined')}${chev}</div>
  <div class="h2" style="margin-top:12px">Summer workshop clips</div>
  <div class="balance" style="font-size:36px;line-height:44px;margin-top:6px">$2.00<span class="cur">per 1,000 views</span></div>
  <div style="display:flex;align-items:center;gap:8px;margin-top:14px">${app('tiktok', 28)}${app('instagram', 28)}${app('youtube', 28)}<span class="meta" style="margin-left:auto">Ends 11 Jan</span></div></div>`;
  screens.post = page('Post', `<div class="scr">${statusbar()}${title('Post')}
<div class="pad feed" style="position:absolute;top:124px;left:0;right:0">
 ${feedPost('instagram', 'Instagram', 'Most people use AI like a search bar', CAP1)}
 ${feedCampaign}
 <div style="margin-top:12px">${feedPost('linkedin', 'LinkedIn', 'The model in three lines', 'The model I keep hearing about from AI Distribution.')}</div>
</div>
${toast('Copied with your link')}
${tabbar('post')}</div>`);

  screens['post-detail'] = page('Post detail', `<div class="scr">${statusbar(true)}${back}
<div class="pad" style="position:absolute;top:110px;left:0;right:0">
 <div style="display:flex;align-items:center;gap:12px">${app('instagram', 36)}<div class="ltext"><span class="meta">Instagram</span><b>Caption</b></div></div>
 <div class="lt" style="margin-top:16px">Most people use AI like a search bar</div>
 <div style="margin-top:16px;font-size:16px;line-height:24px">
  <p>Most people use AI like a search bar. One question, one answer, close the tab.</p>
  <p style="margin-top:12px">The people getting ahead use it like a team that never clocks off. It writes, it follows up, it books the calls.</p>
  <p style="margin-top:12px">Free live workshop this week. Link below.</p>
  <p style="margin-top:12px;text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--g5)">${LINK}/ig</p>
 </div>
</div>
<div class="dock" style="bottom:0;padding-bottom:34px"><span class="btn primary" style="flex:1">${ic('copy', 20, 2)}Copy caption</span><span class="btn sq">${ic('share', 20)}</span></div></div>`);

  const campaignBody = `${statusbar(true)}${back}
<div class="pad" style="position:absolute;top:110px;left:0;right:0">
 <div class="lt">Summer workshop clips</div>
 <div style="display:flex;align-items:center;gap:10px;margin-top:10px">${pill('Joined')}<span class="meta">Ends 11 Jan</span></div>
 <div class="herocard" style="margin-top:20px;padding:20px">
  <div class="balance">$2.00<span class="cur">per 1,000 views</span></div>
  <div class="balsub">Up to <b>$50.00</b> a post.</div>
  <div style="display:flex;gap:8px;margin-top:18px">${app('tiktok', 32)}${app('instagram', 32)}${app('youtube', 32)}</div>
 </div>
 <div class="plain" style="margin-top:8px">${row(ri('info'), 'Rules', '', chev)}</div>
 <div class="sech" style="margin-top:18px"><span class="h2">Your posts</span></div>
 <div class="plain">${row(app('tiktok', 28), 'TikTok clip', 'Sent 2h ago', pill('In review'))}${row(app('instagram', 28), 'Instagram reel', '3,140 views', '<span class="amt">+$6.28</span>')}</div>
</div>`;
  screens.campaign = page('Campaign', `<div class="scr">${campaignBody}
<div class="dock" style="bottom:0;padding-bottom:34px"><span class="btn primary" style="flex:1">${ic('plus', 20, 2)}Submit a post</span></div></div>`);
  // Submit: the field fills from the clipboard on open. One action.
  screens.submit = page('Submit a post', `<div class="scr">${campaignBody}
<div class="scrim"></div>
<div class="sheet"><div class="grab"></div>
 <div class="h2">Add your post link</div>
 <div class="inp focus" style="margin-top:14px"><span class="v">instagram.com/reel/C9xQ2mLp</span><span class="ricon" style="color:var(--muted-foreground)">${ic('x', 18)}</span></div>
 <div class="btn primary" style="margin-top:12px">Send for review</div>
</div></div>`);

  // Earnings: hero figure + the desktop Payouts blue line chart, Results row, history. Pending amounts muted.
  const pts = [0, 0, 0, 6, 6, 18, 18, 18, 24, 24, 24, 30.28, 30.28, 95.08];
  const W = 350, H = 64, mx = 100, xy = pts.map((v, i) => [i * W / (pts.length - 1), H - 2 - v / mx * (H - 6)]);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const chart = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block;margin-top:18px" aria-hidden="true"><defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b82f6" stop-opacity=".28"/><stop offset="1" stop-color="#3b82f6" stop-opacity="0"/></linearGradient></defs><path d="${line} L${W} ${H} L0 ${H}Z" fill="url(#ga)"/><path d="${line}" fill="none" stroke="#3b82f6" stroke-width="1.75" stroke-linejoin="round"/></svg>
  <div style="display:flex;justify-content:space-between;margin-top:6px;font-size:12px;line-height:16px;color:var(--muted-foreground)"><span>13 Nov</span><span>12 Dec</span></div>`;
  screens.earnings = page('Earnings', `<div class="scr">${statusbar()}${title('Earnings')}
<div class="pad" style="position:absolute;top:128px;left:0;right:0">
 ${money('$24.00', '<b>$71.08</b> on the way')}
 ${chart}
 <div class="plain" style="margin-top:14px;border-top:1px solid var(--border);border-bottom:1px solid var(--border)">${row(ri('trend'), 'Results', '412 clicks. 38 sign-ups. 1 sale.', chev)}</div>
 <div class="sech" style="margin-top:18px"><span class="h2">History</span></div>
 <div class="plain">
  ${row(ri('users'), 'Seat sale', 'Ready on 26 Dec', '<span class="amt pend">+$64.80</span>')}
  ${row(ri('megaphone'), 'Summer workshop clips', 'Ready on 31 Dec', '<span class="amt pend">+$6.28</span>')}
  ${row(ri('megaphone'), 'Launch week clips', 'Ready now', '<span class="amt">+$24.00</span>')}
  ${row(ri('wallet'), 'Payout sent', '2 Dec', '<span class="amt">−$18.00</span>')}
 </div>
</div>
<div class="dock" style="bottom:83px"><span class="btn primary" style="flex:1">Request payout</span></div>
${tabbar('earn')}</div>`);

  const trail = (t) => `<span class="meta" style="margin-right:2px">${t}</span>${chev}`;
  screens.me = page('Me', `<div class="scr">${statusbar()}${title('Me')}
<div class="pad" style="position:absolute;top:136px;left:0;right:0">
 <div style="display:flex;align-items:center;gap:14px"><span class="avatar" style="width:56px;height:56px;font-size:18px;box-shadow:inset 0 0 0 1px var(--border)">MR</span><div class="ltext"><b style="font-size:18px;line-height:24px;font-weight:600">Maya Reid</b>
  <span class="hexw" style="margin-top:6px">${HEX}<span class="lvtext">Level <b>5</b> of 8</span>${segs(3)}</span></div></div>
 <div class="plain" style="margin-top:22px">
  ${row(ri('trophy'), 'Leaderboard', '', trail('#1'))}
  ${row(ri('book'), 'Training', '', chev)}
  ${row(ri('wallet'), 'Payout details', '', chev)}
  ${row(ri('settings'), 'Settings', '', chev)}
 </div>
</div>${tabbar('me')}</div>`);

  // Sale celebration: denser blue and white confetti burst (dots, bars, streaks) around the mark. Blue primary.
  const cy = 300;
  const conf = Array.from({ length: 90 }, (_, i) => {
    const a = i * 137.5 * Math.PI / 180, r = 70 + (i * 53) % 190; const x = 195 + Math.cos(a) * r, y = cy + Math.sin(a) * r * .8;
    if (y < 70 || y > 470 || x < 6 || x > 384) return '';
    const kind = i % 3, c = i % 4 ? '#3b82f6' : i % 8 ? '#fafafa' : '#60a5fa', op = (.45 + (i % 5) * .12).toFixed(2), rot = (a * 57.3 + 90).toFixed(0);
    const sz = kind === 0 ? 'width:6px;height:6px;border-radius:9999px' : kind === 1 ? 'width:10px;height:4px;border-radius:2px' : 'width:3px;height:' + (10 + (i % 4) * 4) + 'px;border-radius:2px';
    return `<i style="position:absolute;left:${x.toFixed(0)}px;top:${y.toFixed(0)}px;${sz};background:${c};opacity:${op};transform:rotate(${rot}deg)"></i>`;
  }).join('');
  const faint = 'background:radial-gradient(120% 60% at 100% 0%,rgba(59,130,246,.07),transparent 55%),var(--background)';
  screens['sale-celebration'] = page('Sale made', `<div class="scr" style="${faint}">${statusbar()}
<div style="position:absolute;left:195px;top:${cy}px;width:420px;height:420px;margin:-210px 0 0 -210px;border-radius:9999px;background:radial-gradient(closest-side,rgba(59,130,246,.16),transparent)"></div>
${conf}
<div style="position:absolute;left:50%;top:${cy - 48}px;margin-left:-48px;width:96px;height:96px;border-radius:22px;background:#000;display:grid;place-items:center;box-shadow:inset 0 0 0 1px var(--border),var(--shadow-lg)">${mark(56)}</div>
<div style="position:absolute;left:20px;right:20px;top:${cy + 170}px;text-align:center">
 <div class="ballabel" style="font-size:15px">You made a sale</div>
 <div class="balance" style="font-size:60px;line-height:68px;margin-top:6px">+$64.80</div>
 <div class="balsub">Ready to pay out on 26 Dec</div>
</div>
<div style="position:absolute;left:20px;right:20px;bottom:44px"><div class="btn primary">${ic('share', 20, 2)}Share my link</div><div class="btn ghost" style="margin-top:6px;color:var(--muted-foreground)">Done</div></div>
</div>`);

  // Sign in: the same cloud as the Home hero.
  screens['sign-in'] = page('Sign in', `<div class="scr" style="${faint}">${statusbar()}
<div style="position:absolute;top:150px;left:20px;right:20px;height:180px">${cloud(CLOUD)}</div>
<div class="pad" style="position:absolute;left:0;right:0;top:400px">
 <span class="logo" style="width:52px;height:52px;border-radius:12px">${mark(32)}</span>
 <div class="lt" style="margin-top:18px">Creator hub</div>
 <div class="balsub" style="margin-top:4px">by AI Distribution</div>
</div>
<div class="pad" style="position:absolute;left:0;right:0;bottom:44px">
 <div class="inp"><span class="v ph">Email</span></div>
 <div class="btn primary" style="margin-top:10px">Email me a sign-in link</div>
 <div class="btn ghost" style="margin-top:6px;color:var(--muted-foreground)">Use a password</div>
</div></div>`);

  // Inbox: back + large title. Every row taps through (chevron). Time always trails. Unread = blue dot.
  const dot = '<span class="udot"></span>';
  const t = (time, unread) => `<span class="meta">${time}</span>${unread ? dot : ''}${chev}`;
  screens.inbox = page('Inbox', `<div class="scr">${statusbar(true)}${back}
<div class="pad" style="position:absolute;top:110px;left:0;right:0">
 <div class="lt">Inbox</div>
 <div class="meta" style="font-weight:500;margin-top:16px">Today</div>
 <div class="plain">
  ${row(ri('wallet'), 'You made a sale', '+$64.80', t('12m', 1))}
  ${row(ri('users'), 'New sign-up', 'From Instagram', t('2h', 1))}
  ${row(ri('plus'), 'Posted it? Add the link', 'Most people use AI like a search bar', t('4h', 1))}
  ${row(ri('check'), 'Post approved', 'Instagram reel', t('5h'))}
 </div>
 <div class="meta" style="font-weight:500;margin-top:20px">Earlier</div>
 <div class="plain">
  ${row(ri('alert'), 'Post needs a fix', 'Add #ad to the first line', t('2d'))}
  ${row(ri('wallet'), 'Payout sent', '$18.00', t('10d'))}
  ${row(ri('megaphone'), 'New paid campaign', 'Summer workshop clips', t('12d'))}
 </div>
</div></div>`);
};
