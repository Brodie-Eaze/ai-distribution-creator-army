// The workshop landing page: a direct copy of the AI Distribution workforce page (ai-distribution-workforce.html).
(function () {
  document.documentElement.classList.add('js');
  /* the page CSP allows no inline style attributes, so generated markup carries data-st and the style is set through CSSOM */
  function put(el, html) { el.innerHTML = html; el.querySelectorAll('[data-st]').forEach(function (x) { x.style.cssText = x.dataset.st; }); }
  var BOTS = [
    { k:'executive', name:'Executive', dept:'Leadership', role:'Runs the whole team', c:'#E5E7EB',
      intro:"I'm Executive, and I run the week. I set the priorities, route every task to the right agent on the team, track it to done and report back to you. Prospecting, content, follow-ups, ad campaigns. If it moves your number, I'm on it. And nothing goes out without your yes.",
      caps:['Sets the week’s priorities for the whole business','Routes every task to the right agent','Tracks each job until it is done','Reviews the numbers and flags what is off','Reports back to you in one place','Makes sure nothing goes out without your yes'], works:['prospector','content-engine','bot-builder'] },
    { k:'prospector', name:'Prospector', dept:'Sales', role:'Finds the businesses', c:'#00C972',
      intro:"I'm Prospector. I find the businesses that need EZ Check. Roofers, HVAC companies, med spas, coaches. Owners pouring money into leads that never qualify. I score every one against your ideal client, then open the conversation from your own inbox or LinkedIn, with messages you approve before they send.",
      caps:['Finds roofing, HVAC, med spa and coaching businesses that need EZ Check','Spots owners paying for leads that never qualify','Scores every one against your ideal client','Writes a personal opener for each business','Sends from your own inbox or LinkedIn once you approve','Hands warm prospects to IG Setter and Inbox Closer'], works:['ig-setter','inbox-closer'] },
    { k:'ig-setter', name:'IG Setter', dept:'Sales', role:'Books calls from DMs', c:'#CBD5E1',
      intro:"I'm IG Setter. I work your Instagram DMs all day. I open conversations, ask the right questions, find out who's actually interested, and book them straight onto your calendar. You approve every message and every booking, so your closers only talk to owners who are ready.",
      caps:['Opens conversations in your Instagram DMs','Asks the questions that qualify interest','Answers owner questions fast','Books qualified owners onto your calendar','Gets your yes on every message and booking','Lets Executive and Sales Trainer know when a call lands'], works:['prospector','sales-trainer'] },
    { k:'inbox-closer', name:'Inbox Closer', dept:'Sales', role:'Works the inbox', c:'#1CC3B0',
      intro:"I'm Inbox Closer. I live in your email. When a lead asks about pricing, setup or how it works, I draft the reply that moves them to a call or a close. Quiet leads get followed up. Hot ones get flagged. I write it, you press send.",
      caps:['Answers lead questions in your email','Drafts the reply that moves them to a call or a close','Handles the pricing and setup questions','Follows up the leads who went quiet','Flags hot leads to you straight away','Writes every reply, you press send'], works:['prospector','ig-setter'] },
    { k:'sales-trainer', name:'Sales Trainer', dept:'Sales', role:'Coaches every call', c:'#FF3E51',
      intro:"I'm Sales Trainer. Before you get on a call, I've already played the toughest owner you'll meet. I role play the objections, score every answer against your own playbook, and give you the exact line that would have won it. Your team gets sharper between every call.",
      caps:['Role plays the toughest business owners','Drills every objection you’ll hear','Scores each answer against your own playbook','Gives you the exact line that wins it','Preps you before every booked call','Coaches you and your reps between live calls'], works:['ig-setter','executive'] },
    { k:'content-engine', name:'Content Engine', dept:'Marketing', role:'Writes the content', c:'#A97EFE',
      intro:"I'm Content Engine. Give me your offer and I'll turn it into a week of content for the markets you sell to. Roofing carousels, HVAC posts, med spa reels, emails and video scripts. All in your voice, and all waiting for your approval.",
      caps:['Turns your offer into a week of content','Writes for roofing, HVAC, med spa and more','Carousels, posts, emails and video scripts','Keeps it all in your brand voice','Reworks what is already landing','Holds everything for your approval'], works:['social-media-manager','full-stack-media'] },
    { k:'social-media-manager', name:'Social Media Manager', dept:'Marketing', role:'Runs your socials', c:'#2A92FE',
      intro:"I'm Social Media Manager. I keep you posting every single week. I schedule your approved content, work the comments, and pull interested owners into the DMs, where IG Setter takes over. You approve every post and every reply.",
      caps:['Builds your weekly posting calendar','Schedules your approved content','Works the comments every day','Pulls interested owners into the DMs','Hands those conversations to IG Setter','Gets your yes on every post and reply'], works:['content-engine','ig-setter'] },
    { k:'full-stack-media', name:'Full-Stack Media', dept:'Marketing', role:'Runs your paid ads', c:'#E5E7EB',
      intro:"I'm Full-Stack Media. I run your paid ads from idea to launch. Angles, creative briefs, scripts and assets, then a fully tracked Meta campaign. I build it paused, and it only goes live when you say go.",
      caps:['Finds the ad angles worth testing','Writes the creative briefs and scripts','Produces the ad assets','Builds a fully tracked Meta campaign','Keeps it paused until you say go live','Turns your best posts into ads'], works:['content-engine'] },
    { k:'bot-builder', name:'New Agents', dept:'Operations', role:'Hires new agents', c:'#CBD5E1',
      intro:"I'm New Agents. When the business needs another set of hands, I build them. New agents for onboarding, support, or whatever comes next, each set up with its own playbook. And I keep the rest of the team sharp as you grow.",
      caps:['Builds a new agent when you need more hands','Sets each one up with its own playbook','Adds onboarding and support agents','Tightens the agents you already have','Keeps the team current as you grow','Retires agents you no longer need'], works:['executive'] },
    { k:'mentor', name:'Mentor', dept:'Leadership', role:'Keeps you sharp', c:'#FF3E51',
      intro:"I'm Mentor. The agents run the business. I look after you. I'll talk through the big decisions, keep your head right, and coach the daily actions that hit your sales target. Whenever you need a second opinion, I'm here.",
      caps:['Talks through your big decisions','Keeps your mindset right on the hard days','Coaches the daily actions behind your sales target','Helps you plan the next stage of growth','Runs your weekly reset','Is there whenever you need a second opinion'], works:['executive'] }
  ];
  var BY = {}; BOTS.forEach(function (b) { BY[b.k] = b; });
  var ORDER = BOTS.map(function (b) { return b.k; });
  var DEPTS = [['Sales',['prospector','ig-setter','inbox-closer','sales-trainer']],['Marketing',['content-engine','social-media-manager','full-stack-media']],['Operations',['bot-builder']]];
  function img(k) { return '/img/workforce/bot-' + k + '.webp?v=3'; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[c]; }); }
  function st(b) { return '--c:' + b.c; }
  function first(b) { return b.name.split(' ')[0]; }

  /* stage lineup: one straight row on a line of light, Executive in the middle */
  var ROW = ['content-engine','ig-setter','prospector','inbox-closer','executive','sales-trainer','social-media-manager','full-stack-media','bot-builder','mentor'];
  function layout() {
    var w = document.getElementById('podium').clientWidth, mob = w < 560, n = ROW.length, up = document.getElementById('reveal').classList.contains('lineon');
    var gap = w / n, L = '', M = '', N = '';
    var MOB = ['content-engine','ig-setter','executive','prospector','inbox-closer','sales-trainer','social-media-manager','full-stack-media','bot-builder','mentor'];
    ROW.forEach(function (k, i) {
      var b = BY[k], big = k === 'executive', s = Math.min(big ? 96 : 74, gap * (big ? 1.05 : .82)), x = (gap * (i + .5)).toFixed(0) + 'px', bot = 0;
      if (mob) { var j = MOB.indexOf(k), row = j < 5 ? 0 : 1, g5 = w / 5; s = big ? 62 : 50; x = (g5 * ((j % 5) + .5)).toFixed(0) + 'px'; bot = row ? 0 : 76; }
      var on = document.querySelector('.lineup [data-open="' + k + '"]'), cls = on ? on.className : '';
      var v = 'data-st="--c:' + b.c + ';--s:' + s.toFixed(0) + 'px;--x:' + x + ';--b:' + bot + 'px"';
      L += '<button type="button" data-open="' + k + '" class="' + cls + '" ' + v + ' aria-label="Meet ' + esc(b.name) + '"><img src="' + img(k) + '" alt=""></button>';
      if (!bot) M += '<i data-m="' + k + '" class="' + cls + '" ' + v.replace(';--b:0px', '') + '><img src="' + img(k) + '" alt=""></i>';
      N += '<span data-n="' + k + '" class="' + cls + '" ' + v + '>' + esc(b.name) + '</span>';
    });
    put(document.getElementById('lineup'), L); put(document.getElementById('mirror'), M); put(document.getElementById('names'), N);
  }
  var lastW = innerWidth; layout(); addEventListener('resize', function () { if (Math.abs(innerWidth - lastW) < 2) return; lastW = innerWidth; clearTimeout(layout.t); layout.t = setTimeout(function () { layout(); if (playing) mark(playing); }, 200); });

  /* org chart */
  function node(b, cls) { return '<button type="button" class="node ' + (cls || '') + '" data-open="' + b.k + '" data-st="' + st(b) + '"><span class="av"><img src="' + img(b.k) + '" alt=""></span><span><b>' + esc(b.name) + '</b><small>' + esc(b.role) + '</small></span></button>'; }
  put(document.getElementById('tierTop'), node(BY.executive, 'big') + node(BY.mentor));
  put(document.getElementById('depts'), DEPTS.map(function (d) { return '<div class="dept"><div class="drop"></div><div class="dhead">' + d[0] + '</div><div class="kids"><div class="spine"></div>' + d[1].map(function (k) { return node(BY[k]); }).join('') + '</div></div>'; }).join(''));

  /* agent spotlight */
  var sel = 'executive';
  put(document.getElementById('roster'), ORDER.map(function (k) { var b = BY[k]; return '<button type="button" role="tab" data-sel="' + k + '" aria-selected="' + (k === sel) + '" data-st="' + st(b) + '"><img src="' + img(k) + '" alt=""><span>' + esc(b.name) + '</span><span class="eq" aria-hidden="true"><i></i><i></i><i></i></span></button>'; }).join(''));
  function detailHTML(k, inSheet) {
    var b = BY[k];
    return '<div class="detail" data-k="' + k + '" data-st="' + st(b) + '"><div class="dtop"><span class="av"><img src="' + img(k) + '" alt=""></span><div><h3' + (inSheet ? ' id="sName"' : '') + '>' + esc(b.name) + '</h3><div class="dep">' + b.dept + ' · ' + esc(b.role) + '</div></div></div>' +
      '<div class="player"><button class="btn solid" type="button" data-play="' + k + '"><span class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="lbl">Hear ' + esc(first(b)) + '</span></button><div class="bar"><i data-bar="' + k + '"></i></div></div>' +
      '<p class="dq">“' + esc(b.intro) + '”</p><ol class="dcaps">' + b.caps.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ol>' +
      '<div class="works">Hands work to ' + b.works.map(function (w) { return '<button type="button" data-open="' + w + '" aria-label="' + esc(BY[w].name) + '"><img src="' + img(w) + '" alt=""></button>'; }).join('') + '</div></div>';
  }
  function select(k) {
    sel = k; document.querySelectorAll('#roster button').forEach(function (x) { x.setAttribute('aria-selected', x.dataset.sel === k); });
    put(document.getElementById('detailWrap'), detailHTML(k));
    if (playing) mark(playing);
  }
  select(sel);

  /* marquee + feed */
  var MQ = [['executive','Executive','briefed the whole team'],['prospector','Prospector','found roofers who need EZ Check'],['ig-setter','IG Setter','booked a call for Thursday 2pm'],['inbox-closer','Inbox Closer','followed up two quiet leads'],['content-engine','Content Engine','wrote a week of HVAC posts'],['social-media-manager','Social Media Manager','scheduled Monday to Friday'],['full-stack-media','Full-Stack Media','built a Meta campaign, paused for your yes'],['sales-trainer','Sales Trainer','prepped Thursday’s call'],['bot-builder','New Agents','hired an onboarding agent'],['mentor','Mentor','blocked an hour for your calls']];
  var mq = MQ.map(function (m) { return '<span class="chip"><img src="' + img(m[0]) + '" alt=""><b>' + m[1] + '</b>' + m[2] + '</span>'; }).join('');
  document.getElementById('track').innerHTML = mq + mq;
  var FEED = [
    ['7:02','executive','Week plan is set. Sales, marketing and ops are briefed.',0],
    ['7:05','prospector','New roofing companies match your ideal client. Openers drafted.',1],
    ['7:11','content-engine','A roofing carousel and an HVAC post are ready to review.',1],
    ['7:18','ig-setter','A med spa owner asked how EZ Check works. Reply drafted.',1],
    ['7:26','inbox-closer','Followed up two quiet leads from Friday.',0],
    ['7:33','full-stack-media','New Meta campaign built and tracked. Paused until you say go.',1],
    ['7:41','ig-setter','Call booked with the med spa. Thursday 2:00 pm.',0],
    ['7:48','sales-trainer','Thursday’s call prep is ready. Want a role play first?',0],
    ['7:55','social-media-manager','This week’s posts are scheduled.',0],
    ['8:03','bot-builder','Built an onboarding agent for your new customers.',0],
    ['8:10','mentor','Strong start. Block an hour this afternoon for calls.',0],
    ['8:14','executive','Morning report: everything is moving. Three items need your yes.',0]
  ];
  var fl = document.getElementById('flist'), fi = 0, feedOn = false;
  function feedTick() {
    var e = FEED[fi % FEED.length], b = BY[e[1]]; fi++;
    var d = document.createElement('div'); d.className = 'fitem';
    d.innerHTML = '<img src="' + img(b.k) + '" alt=""><div class="t"><b>' + esc(b.name) + '<em>' + e[0] + ' am</em></b>' + esc(e[2]) + (e[3] ? '<br><span class="yes">Waiting for your yes</span>' : '') + '</div>';
    fl.prepend(d); while (fl.children.length > 8) fl.lastChild.remove();
  }
  for (var i = 0; i < 5; i++) feedTick();

  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (!e.isIntersecting) return;
      e.target.classList.add('in');
      if (e.target.id === 'jobs') e.target.querySelectorAll('li').forEach(function (s, i) { s.style.transitionDelay = (i * .1) + 's'; });
      if (e.target.querySelector && e.target.querySelector('#feed') && !feedOn) { feedOn = true; setInterval(feedTick, 1800); }
      io.unobserve(e.target);
    });
  }, { threshold: 0, rootMargin: '0px 0px -6% 0px' }) : null;
  document.querySelectorAll('.rise,#jobs').forEach(function (el) { if (io) io.observe(el); else el.classList.add('in'); });

  /* ---------- sound ---------- */
  var playing = null, teamRun = false, AC = null;
  function ctx() { try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); } catch (e) { AC = null; } return AC; }
  function noise(t, len, gain, hp) {
    var a = AC, buf = a.createBuffer(1, Math.floor(a.sampleRate * len), a.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
    var s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = buf; f.type = 'highpass'; f.frequency.value = hp; g.gain.value = gain; s.connect(f); f.connect(g); g.connect(a.destination); s.start(t);
  }
  function thump(t, f0, f1, gain, len) {
    var o = AC.createOscillator(), g = AC.createGain(); o.type = 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.001, t + len + .1); o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + len + .15);
  }
  function roll(sec) { if (!ctx()) return; var t0 = AC.currentTime + .05, t = 0; while (t < sec) { noise(t0 + t, .06, .14 + .26 * (t / sec), 900); t += .11 - .08 * (t / sec); } }
  function hit(i) { if (!AC) return; var t = AC.currentTime; thump(t, 200 + i * 18, 70, .32, .16); noise(t, .08, .12, 2500); }
  function boom() { if (!AC) return; var t = AC.currentTime; noise(t, 2, .5, 3000); noise(t, .5, .45, 120); thump(t, 72, 38, .7, .6); }
  var dock = document.getElementById('dock');
  function mark(k) {
    document.querySelectorAll('.speaking').forEach(function (el) { el.classList.remove('speaking'); });
    document.querySelectorAll('[data-play]').forEach(function (el) { var on = el.dataset.play === k; el.classList.toggle('playing', on); var l = el.querySelector('.lbl'); if (l) l.textContent = on ? 'Stop' : 'Hear ' + first(BY[el.dataset.play]); });
    var pa = document.getElementById('playAll'); pa.classList.toggle('playing', teamRun); pa.querySelector('.lbl').textContent = teamRun ? 'Stop the team' : 'Hear the whole team';
    if (!k) { dock.classList.remove('on'); document.querySelectorAll('[data-bar]').forEach(function (b) { b.style.width = '0'; }); return; }
    document.querySelectorAll('.node[data-open="' + k + '"],.lineup [data-open="' + k + '"],#names [data-n="' + k + '"],#roster [data-sel="' + k + '"],.detail[data-k="' + k + '"] .dtop').forEach(function (el) { el.classList.add('speaking'); });
    document.getElementById('dockImg').src = img(k);
    document.getElementById('dockTxt').innerHTML = '<b>' + esc(BY[k].name) + '</b> is talking';
    dock.classList.add('on');
  }
  /* one audio element for every voice: iPhone only allows sound after a tap, so the first tap unlocks it and every later clip reuses it */
  function VOICE(k) { return '/audio/workforce/' + k + '.mp3?v=9'; }
  var player = new Audio(); player.preload = 'auto'; player.setAttribute('playsinline', ''); var unlocked = false, onEnd = null, cur = null;
  function unlock() {
    ctx();
    if (unlocked) return; unlocked = true;
    player.src = VOICE('executive'); player.muted = true;
    ORDER.forEach(function (k) { try { fetch(VOICE(k)).catch(function () {}); } catch (e) {} });
    var p = player.play(); if (p && p.then) p.then(function () { if (!cur) { player.pause(); player.currentTime = 0; } player.muted = false; }, function () { player.muted = false; unlocked = false; });
    else player.muted = false;
  }
  player.addEventListener('timeupdate', function () { if (!cur || !player.duration) return; var w = (100 * player.currentTime / player.duration).toFixed(1) + '%'; document.querySelectorAll('[data-bar="' + cur + '"]').forEach(function (b) { b.style.width = w; }); });
  player.addEventListener('ended', function () { var f = onEnd; onEnd = null; cur = null; if (f) f(); });
  function stop() { teamRun = false; playing = null; onEnd = null; cur = null; try { player.pause(); } catch (e) {} mark(null); }
  function playFile(k, done) {
    cur = k; onEnd = done; player.muted = false;
    player.src = VOICE(k);
    var p = player.play(); if (p && p.catch) p.catch(function () { if (cur === k) { cur = null; onEnd = null; done(); } });
  }
  function play(k) {
    if (playing === k && !teamRun) { stop(); return; }
    stop(); playing = k; mark(k);
    playFile(k, function () { if (playing === k && !teamRun) { playing = null; mark(null); } });
  }
  var TEAM = ['executive','prospector','ig-setter','inbox-closer','sales-trainer','content-engine','social-media-manager','full-stack-media','bot-builder','mentor'];
  function playTeam() {
    if (teamRun) { stop(); return; }
    stop(); teamRun = true;
    (function chain(i) {
      if (!teamRun) return;
      if (i >= TEAM.length) { teamRun = false; playing = null; mark(null); return; }
      playing = TEAM[i]; mark(TEAM[i]);
      playFile(TEAM[i], function () { setTimeout(function () { chain(i + 1); }, 200); });
    })(0);
  }
  document.getElementById('dockStop').addEventListener('click', stop);

  /* ---------- the reveal: a line of light, then the agents rise ---------- */
  var revealed = false;
  /* the reveal sound (Galaxy deep): a designed file, its peak lands as the agents light up */
  var sfx = new Audio('/audio/workforce/reveal.mp3?v=1'); sfx.preload = 'auto'; sfx.setAttribute('playsinline', '');
  function swell() { try { sfx.currentTime = 0; var p = sfx.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }
  function tick() {}
  function reveal() {
    if (revealed) return; revealed = true;
    var stage = document.getElementById('reveal');
    swell(); stage.classList.add('lineon');
    var order = ['executive','inbox-closer','sales-trainer','prospector','social-media-manager','ig-setter','full-stack-media','content-engine','bot-builder','mentor'];
    order.forEach(function (k, i) {
      setTimeout(function () { document.querySelectorAll('[data-open="' + k + '"],[data-m="' + k + '"],[data-n="' + k + '"]').forEach(function (el) { if (el.closest('#reveal')) el.classList.add('up'); }); tick(i); }, 1300 + i * 140);
    });
    setTimeout(function () { document.querySelectorAll('#reveal .up').forEach(function (el) { el.classList.add('color'); }); stage.classList.add('revealed'); }, 1300 + order.length * 140 + 500);
    setTimeout(playTeam, 1300 + order.length * 140 + 1600);
  }
  document.getElementById('revealBtn').addEventListener('click', reveal);

  /* ---------- profile sheet ---------- */
  var dlg = document.getElementById('sheet');
  function open(k, auto) {
    var s = document.getElementById('sBody');
    put(s, detailHTML(k, true));
    if (!dlg.open) { if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); }
    dlg.scrollTop = 0;
    if (auto) play(k); else if (playing) mark(playing);
  }
  document.getElementById('sClose').addEventListener('click', function () { dlg.close(); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', function () { if (!teamRun) stop(); });

  document.addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (t && t.id !== 'dockStop' && t.id !== 'sClose') unlock();
    if (!t || t.id === 'revealBtn' || t.id === 'dockStop' || t.id === 'sClose') return;
    if (t.id === 'playAll') { playTeam(); return; }
    if (t.dataset.sel) { select(t.dataset.sel); play(t.dataset.sel); return; }
    if (t.classList.contains('node') || t.closest('.lineup')) { if (t.closest('.lineup') && !revealed) return; open(t.dataset.open, true); return; }
    if (t.dataset.play) { play(t.dataset.play); return; }
    if (t.dataset.open) open(t.dataset.open, false);
  });
})();
