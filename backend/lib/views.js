const fs = require('node:fs');
const path = require('node:path');
const { tokenHash } = require('./security');
const { url } = require('./input');
const { page: portalPage, dashboard } = require('./portal-views');
const escape = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const content = name => fs.readFileSync(path.join(__dirname, '../../content', name + '.md'), 'utf8');
const agreement = () => { const text = content('agreement'); return { text, version: tokenHash(text) }; };
const prose = text => text.split(/\n\s*\n/).map(p => p.startsWith('# ') ? `<h3>${escape(p.slice(2).trim())}</h3>` : `<p>${escape(p.trim())}</p>`).join('');
function page(title, body, nav = '', cls = '') {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escape(title)} | AI Distribution</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Plus+Jakarta+Sans:wght@300;400&display=swap" rel="stylesheet"><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/system.css"><script src="/system.js" defer></script></head><body class="${cls}"><div class="glow" aria-hidden="true"></div><div class="wrap"><nav class="top" aria-label="Main"><a class="word" href="/">AI <span>DISTRIBUTION</span></a>${nav}</nav><main>${body}</main><footer>AI Distribution</footer></div></body></html>`;
}
const hidden = (key, value) => `<input type="hidden" name="${key}" value="${escape(value)}">`;
const tick = (name, label, checked = false) => `<label class="tick"><input type="checkbox" name="${name}"${checked ? ' checked' : ''}><span>${label}</span></label>`;
const field = (name, label, type, auto) => `<div class="field${['email', 'phone'].includes(name) ? ' full' : ''}"><label for="${name}">${label}</label><input id="${name}" name="${name}" type="${type}" autocomplete="${auto}" maxlength="${name === 'email' ? 200 : name === 'phone' ? 40 : 80}" required></div>`;
const asset = f => `/${f}?v=` + require('node:crypto').createHash('sha1').update(fs.readFileSync(require('../paths').frontendFile(f))).digest('hex').slice(0, 10);
const WORKSHOP_CSS = asset('workshop.css'), WORKSHOP_JS = asset('workshop.js');
// The workshop page is a copy of the AI Distribution workforce page (ai-distribution-workforce.html); every call to action opens this sign-up.
// extra.referral prefills the referral code (the creator's link name); extra.cid is the click id the link redirect carried (spec 7.4).
function workshop(creator, env, sessionId = null, extra = {}) {
  const [iso, ...label] = (env.NEXT_WORKSHOP || '').split('|'), date = new Date(iso.trim());
  const when = extra.session ? `<p class="when"><span class="live" aria-hidden="true"></span>${escape(extra.session.title || 'Next live workshop')}<br><time datetime="${escape(extra.session.next_session_countdown_iso)}">${escape(extra.session.next_session_date_long)}</time><br>${escape(extra.session.next_session_times)}</p>` : env.NEXT_WORKSHOP && !Number.isNaN(+date) ? `<p class="when"><span class="live" aria-hidden="true"></span>${escape(label.join('|').trim() || 'Next live workshop')}<br><time datetime="${escape(date.toISOString())}">${escape(date.toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', dateStyle: 'full', timeStyle: 'short' }))} Brisbane time</time></p>` : '<p class="when"><span class="live" aria-hidden="true"></span>Free. Live on Zoom.</p>';
  const who = creator ? `<p class="who"><span class="init" aria-hidden="true">${/^\/media\/[a-f0-9]{40}\.(?:png|jpg|webp)$/.test(creator.photo_url || '') ? `<img src="${escape(creator.photo_url)}" alt="">` : '<svg viewBox="0 0 40 40"><circle cx="20" cy="15" r="7"/><path d="M6 37c1-8 7-12 14-12s13 4 14 12z"/></svg>'}</span>Shared by ${escape(creator.display_name)}</p>` : '';
  const form = `<section class="regsec" id="register" aria-labelledby="register-title"><div class="wrap reg"><div><p class="cap">Free live workshop</p><h2 id="register-title">Save your <em>free spot.</em></h2><p class="rlead">${sessionId ? 'We email you the Zoom link and a reminder before we go live.' : 'We email you when the next session is set.'}</p></div><div><form id="registration" action="/api/register" method="post"><div class="formgrid">${hidden('creator_code', creator?.code || '')}${/^[\w-]{43}$/.test(extra.cid || '') ? hidden('cid', extra.cid) : ''}${sessionId ? hidden('workshop_id', sessionId) : ''}${field('first_name', 'First name', 'text', 'given-name')}${field('last_name', 'Last name', 'text', 'family-name')}${field('email', 'Email', 'email', 'email')}${field('phone', 'Mobile', 'tel', 'tel')}<div class="trap" aria-hidden="true"><label for="company">Company</label><input id="company" name="company" tabindex="-1" autocomplete="off"></div><div class="field full"><label for="referral_code">Referral code (optional)</label><input id="referral_code" name="referral_code" type="text" autocomplete="off" maxlength="60" value="${escape(extra.referral ?? creator?.slug ?? creator?.code ?? '')}"></div><div class="full"><label class="tick"><input name="consent" type="checkbox" required><span>I agree to AI Distribution contacting me about the workshop by email and text.</span></label></div><div class="full"><button class="btn solid big" type="submit">Save my free spot</button></div></div><p class="status error" id="registration-status" role="alert"></p></form><div id="registered" class="done" tabindex="-1" role="status" hidden><h2>You are <em>registered.</em></h2><p class="rlead">${sessionId ? 'Check your email for the Zoom link.' : 'We email you when the next session is set.'}</p></div></div></div></section>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>Free live workshop | AI Distribution</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600&family=Plus+Jakarta+Sans:wght@300;400;500;600&display=swap">
<link rel="stylesheet" href="${WORKSHOP_CSS}"><script src="${WORKSHOP_JS}" defer></script><script src="/system.js" defer></script></head><body>
<header class="nav">
  <div class="wrap">
    <a class="brand" href="#top">AI Distribution</a>
    <a class="btn solid" href="#register">Save my spot</a>
  </div>
</header>

<main id="top">
  <section class="hook">
    <div class="glow" aria-hidden="true"></div>
    <div class="wrap">
      <h1>Are you our next<br>AI <span class="mill">millionaire?</span></h1>
      <p class="say">We give you <b>the whole business.</b> The software to sell, the AI workforce that runs it and the support behind every customer. You make the sale. We handle the rest.</p>
      ${when}${who}
      <div class="cta">
        <a class="btn solid big pulse" href="#register">Save my free spot</a>
        <a class="btn big" href="#reveal">See the reveal</a>
      </div>
    </div>
  </section>

  <section class="opp" id="opportunity">
    <div class="wrap">
      <h2 class="h2 rise">We give you the whole business. <span class="dim">The team comes with it.</span></h2>
      <p class="say rise">Every US business is about to run on AI, and someone has to bring it to them. Here is everything we hand you on day one.</p>
      <ol class="given rise"><li><b>The products</b><span>EZ Check, customer finance and payment processing, ready to sell to US businesses.</span></li><li><b>The workforce</b><span>Ten AI agents set up for you. They find the businesses, warm them up and book the calls.</span></li><li><b>The back office</b><span>We handle installation, onboarding, training and support for every customer you bring in.</span></li><li><b>The pay</b><span>Three ways to get paid, all in USD.</span></li></ol>
      <div class="pay rise">
        <div><div class="n g">Up to 80%</div><div class="k">Upfront software commission</div><p class="d">Keep up to 80% of the upfront software payment on every sale.</p></div>
        <div><div class="n">Ongoing</div><div class="k">Payment processing share</div><p class="d">A share of eligible payment processing revenue as your customers process payments.</p></div>
        <div><div class="n">Ongoing</div><div class="k">Customer financing share</div><p class="d">A share of eligible financing revenue when your customers use the financing service.</p></div>
      </div>
      <p class="fine rise">The upfront commission comes from the software sale. Recurring revenue depends on customer usage and the applicable partner terms.</p>
      <p class="aus rise">Keep your job. <em>The US business day overlaps your Australian morning.</em> You approve what goes out, show up to the calls and talk to people.</p>
    </div>
  </section>

  <div class="rule"></div>

  <section id="owner">
    <div class="wrap">
      <h2 class="h2 rise">Tools make you the employee. <span class="dim">A done-for-you team makes you the owner.</span></h2>
      <div class="vs">
        <div class="them rise"><h3>Building an AI business yourself</h3><ul><li>You find the leads</li><li>You write the content and post it</li><li>You chase every message</li><li>You do the admin</li><li>Nothing moves unless you do</li></ul></div>
        <div class="us rise"><h3>Starting with the workforce in place</h3><ul><li>Businesses are found for you</li><li>They're warmed up before the call</li><li>Calls land on your calendar</li><li>Marketing and admin keep moving</li><li>You approve, show up and talk</li></ul></div>
      </div>
    </div>
  </section>

  <section id="work">
    <div class="wrap">
      <h2 class="h2 rise">A business like this needs ten people.</h2>
      <ol class="jobs" id="jobs"><li>Planning the week</li><li>Finding the businesses</li><li>Working the DMs</li><li>Chasing the email</li><li>Coaching the sales calls</li><li>Writing the content</li><li>Running the socials</li><li>Running the paid ads</li><li>Hiring for new jobs</li><li>Keeping you sharp</li></ol>
      <h2 class="whatif rise">What if all ten were <em class="nb">already hired?</em></h2>
    </div>
  </section>

  <section class="stage" id="reveal">
    <div class="stitle"><h2>Ten agents. One business.<br>Already built.</h2><p>Sound on for the best experience.</p></div>
    <div class="podium" id="podium">
      <div class="lineup" id="lineup"></div>
      <div class="horizon" aria-hidden="true"></div>
      <div class="mirror" id="mirror" aria-hidden="true"></div>
      <div class="names" id="names" aria-hidden="true"></div>
    </div>
    <div class="slot">
    <button class="btn solid big reveal-btn" id="revealBtn" type="button">Meet the workforce</button>
    <div class="after">
      <h2>Meet your AI workforce.</h2>
      <div class="cta mt2">
        <button class="btn solid big" id="playAll" type="button"><span class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="lbl">Hear the whole team</span></button>
        <a class="btn big" href="#demo">Watch them work</a>
      </div>
    </div>
    </div>
  </section>

  <div class="marquee" aria-hidden="true"><div class="track" id="track"></div></div>

  <section id="demo">
    <div class="wrap demo">
      <div class="rise">
        <h2 class="h2">You can take time off. <span class="dim">Why should your AI employees?</span></h2>
        <p class="say mt24">Have your AI workforce build your business while you sleep, and while you holiday over Christmas. Every agent knows its job and hands work to the next one. The Executive keeps it moving and reports back to you. Here's what a morning looks like.</p>
      </div>
      <div class="rise"><div class="ftag">Example morning</div><div class="feed" id="feed"><div class="flist" id="flist"></div></div></div>
    </div>
  </section>

  <div class="rule"></div>

  <section id="org">
    <div class="wrap">
      <h2 class="h2 rise">The org chart.</h2>
      <p class="say rise mt20">One Executive runs the week. A Mentor keeps you sharp. Three departments do the work. Tap any agent and they'll tell you exactly what they do for your business.</p>
      <div class="chart rise">
        <div class="tier"><div class="node you"><span class="av">You</span><span><b>You</b><small>Partner and owner</small></span></div></div>
        <div class="wire"></div>
        <div class="tier" id="tierTop"></div>
        <div class="wire"></div>
        <div class="hbar"></div>
        <div class="depts" id="depts"></div>
      </div>
    </div>
  </section>

  <div class="rule"></div>

  <section id="agents">
    <div class="wrap">
      <h2 class="h2 rise">Pick an agent. <span class="dim">Hear what they'll do for you.</span></h2>
      <div class="spot rise">
        <div class="roster" id="roster" role="tablist" aria-label="Agents"></div>
        <div id="detailWrap"></div>
      </div>
    </div>
  </section>

  <div class="rule"></div>

  <section id="yes">
    <div class="wrap">
      <h2 class="h2 rise">All of the work. <span class="dim">None of the risk.</span></h2>
      <p class="say rise mt22">The agents do the heavy lifting. You stay in control. Nothing goes out without your yes.</p>
      <div class="yes4 rise">
        <div><b>Every message</b><span>Prospector and IG Setter draft it. You approve it before it sends.</span><em>Waits for your yes</em></div>
        <div><b>Every booking</b><span>Calls only land on your calendar when you say so.</span><em>Waits for your yes</em></div>
        <div><b>Every post</b><span>Content Engine writes it. Social Media Manager posts it once you approve.</span><em>Waits for your yes</em></div>
        <div><b>Every ad</b><span>Full-Stack Media builds campaigns paused until you say go live.</span><em>Waits for your yes</em></div>
      </div>
    </div>
  </section>

  <section class="close-act" id="book">
    <div class="glow" aria-hidden="true"></div>
    <div class="wrap">
      <h2 class="rise">This is happening<br>with or without you.</h2>
      <p class="say rise">You're not behind in AI. You're just not deep enough in the game yet. <b>The business is built. The workforce is ready.</b> The ones who start now are the ones who will reap the rewards in 2027 and beyond.</p>
      <div class="choose rise">
        <div class="now"><b>IF YOU BOOK TODAY</b><p>Your AI workforce is set up for you and you start selling while everyone else is still asking what AI agents are.</p></div>
        <div class="later"><b>IF YOU WAIT</b><p>Someone else in your market books this call, takes the clients you would have had, and you hear about it later.</p></div>
      </div>
      <div class="cta rise mt56"><a class="btn solid huge pulse" href="#register">Save my free spot</a></div>
      <p class="rest rise">You can rest while your AI workforce does the rest.</p>
      <p class="last rise">Don't be the one who saw this and scrolled past.</p>
    </div>
  </section>

  ${form}
</main>

<footer><div class="wrap">AI Distribution · © 2026<br>Results vary and are not guaranteed. Your earnings depend on your own effort, skills and market. Recurring revenue depends on customer usage and the applicable partner terms. Agent activity on this page is an example using a demo business.</div></footer>

<dialog id="sheet" aria-labelledby="sName">
  <button class="xbtn" id="sClose" type="button" aria-label="Close">×</button>
  <div class="sheet" id="sBody"></div>
</dialog>
<div class="dock" id="dock" aria-live="polite"><img id="dockImg" src="/img/workforce/bot-executive.webp" alt=""><span id="dockTxt"></span><button type="button" id="dockStop">Stop</button></div>
</body></html>`;
}
// session: the sign-up was booked into a session, so a Zoom link is on its way. Without one, nothing promises a link.
const thanks = (session = true) => page('You are registered', `<h1>You are registered.</h1><p class="lead">${session ? 'Check your email for the Zoom link.' : 'We email you when the next session is set.'}</p>`);
const copyLink = link => `<div class="copyrow"><input id="creator-link" aria-label="Your creator link" value="${escape(link)}" readonly><button class="btn" type="button" data-copy="creator-link">Copy link</button></div><p class="status muted" role="status"></p>`;
function onboarding(c, env, csrf) {
  const a = agreement(), checklist = c.checklist || {}, accepted = c.agreement_version === a.version && c.agreement_accepted_at;
  const discord = url(env.DISCORD_INVITE);
  const step = (title, body) => `<section class="ostep"><div><h2>${title}</h2>${body}</div></section>`;
  return portalPage('Get started', `<header class="ohead"><h1>Your first post starts here.</h1><p class="lead">Welcome, ${escape(c.display_name)}. Work through these steps and save your progress.</p><div class="prog" aria-hidden="true"><i id="obar"></i></div><p class="count" id="ocount"></p></header><form class="onb" action="/start/" method="post">${hidden('csrf', csrf)}${hidden('agreement_version', a.version)}
${step('Your creator link.', `<p>Everyone you send through this link is tracked to you for 90 days.</p>${copyLink(`${env.PUBLIC_URL}/c/${c.code}`)}${tick('link_copied', 'I have saved my creator link.', checklist.link_copied)}`)}
${step('Your creator agreement.', `<div class="prose scroll">${prose(a.text)}</div>${tick('agreement', accepted ? 'Agreement acknowledged.' : 'I have read and acknowledge the document shown above.', !!accepted)}${accepted ? `<p class="saved">Recorded ${escape(new Date(c.agreement_accepted_at).toISOString())}</p>` : ''}`)}
${step('Make the disclosure clear.', `<div class="prose">${prose(content('disclosure'))}</div>${tick('disclosure', 'I have read the disclosure rules.', checklist.disclosure)}`)}
${discord ? step('Your creator community.', `<p>Get feedback on your posts in the private creator Discord.</p><a class="btn ghost" href="${escape(discord)}" target="_blank" rel="noopener noreferrer">Join the Discord</a>${tick('discord', 'I have joined the Discord.', checklist.discord)}`) : ''}
${step('Before your first post.', `${tick('post_voice', 'My post uses my own voice and approved product information.', checklist.post_voice)}${tick('post_disclosure', 'My paid partnership label or #ad is easy to see.', checklist.post_disclosure)}${tick('first_post', 'I have checked that my creator link works.', checklist.first_post)}`)}
<div class="actions"><button class="btn" type="submit">Save progress</button><a class="btn ghost" href="/hub">Go to your portal</a></div></form>`, 'start');
}
const money = (value, currency) => `${currency.toUpperCase()} ${new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value / 100)}`;
const login = (error = '', csrf = '') => page('Admin sign in', `<div class="login"><h1>Admin sign in.</h1><form action="/admin/login" method="post">${hidden('csrf', csrf)}<label for="password">Password</label><input id="password" type="password" name="password" autocomplete="current-password" required><button class="btn" type="submit">Sign in</button><p class="error" role="alert">${escape(error)}</p></form></div>`);
const action = (href, label, csrf) => `<form action="${href}" method="post">${hidden('csrf', csrf)}<button class="btn ghost" type="submit">${label}</button></form>`;
function reviewQueues(q, csrf) {
  return `<h2 class="period">Unverified registrations</h2>${q.unverified.length ? q.unverified.map(r => `<article class="application"><p>${escape(r.data.first_name)} ${escape(r.data.last_name)}<br>${escape(r.data.email)}<br>Suggested creator: ${escape(r.code)}</p>${action(`/admin/registrations/${r.id}/attribute`, 'Attribute', csrf)}</article>`).join('') : '<p>No unverified registrations.</p>'}
    <h2 class="period">Payments needing review</h2>${q.payments.length ? q.payments.map(p => `<article class="application"><p>${escape(p.stripe_charge_id)}<br>${escape(money(p.gross, p.currency))}</p>${action(`/admin/payments/${p.id}/approve`, 'Approve as seat', csrf)}</article>`).join('') : '<p>No payments needing review.</p>'}
    <h2 class="period">Unrelayed applications and registrations</h2>${q.unrelayed.length ? q.unrelayed.map(r => `<article class="application"><p>${escape(r.table)} #${escape(r.id)}<br>${escape(r.data.first_name)} ${escape(r.data.last_name)}<br>${escape(r.data.email)}<br>${escape(r.relay_error || 'Delivery not confirmed')}</p>${action(`/admin/${r.table}/${r.id}/resend`, 'Resend', csrf)}</article>`).join('') : '<p>No unrelayed rows.</p>'}`;
}
function admin(applications, creators, csrf, queues = { unverified: [], unrelayed: [], payments: [] }) {
  return page('Creator administration', `<h1>Creator applications.</h1><div class="actions">${action('/admin/logout', 'Sign out', csrf)}</div><h2 class="period">Applications</h2>${applications.length ? applications.map(a => `<article class="application"><h3>${escape(a.data.first_name)} ${escape(a.data.last_name)}</h3><p>${escape(a.data.email)}<br>${escape(a.data.phone)}<br>${escape(a.data.location)}</p><p class="muted">${escape(a.status)} · ${escape(new Date(a.created_at).toISOString())}</p><p>${a.data.platforms.map(p => `<a href="${escape(p.link)}" target="_blank" rel="noopener noreferrer">${escape(p.name)} (${escape(p.audience)})</a>`).join('<br>')}</p><p>${escape(a.data.niche)}<br>${escape(a.data.audience)}<br>${escape(a.data.post_frequency)}<br>${escape(a.data.on_camera)}</p>${a.data.best_posts.split('\n').filter(Boolean).map(link => `<p><a href="${escape(link)}" target="_blank" rel="noopener noreferrer">${escape(link)}</a></p>`).join('')}${a.data.media_kit ? `<p><a href="${escape(a.data.media_kit)}" target="_blank" rel="noopener noreferrer">Media kit</a></p>` : ''}<p>${escape(a.data.brand_work)}</p><p>${escape(a.data.why)}</p>${a.status === 'pending' ? `<div class="actions">${action(`/admin/applications/${a.id}/approve`, 'Approve', csrf)}${action(`/admin/applications/${a.id}/decline`, 'Decline', csrf)}</div>` : ''}</article>`).join('') : '<p class="muted">No applications yet.</p>'}${reviewQueues(queues, csrf)}<h2 class="period">Creators</h2>${creators.length ? `<div class="table-wrap"><table><thead><tr>${['Code', 'Name', 'Status', 'Clicks', 'Registrations', 'Partners', 'Commission pending', 'Commission paid', 'Clawback owed', 'Actions'].map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${creators.map(c => `<tr><td>${escape(c.code)}</td><td>${escape(c.display_name)}</td><td>${escape(c.status)}</td><td>${c.metrics.clicks}</td><td>${c.metrics.registrations}</td><td>${c.metrics.partners}</td><td>${Object.entries(c.metrics.money).map(([currency, n]) => escape(money(n.pending, currency))).join('<br>') || 'No commissions yet.'}</td><td>${Object.entries(c.metrics.money).map(([currency, n]) => escape(money(n.paid, currency))).join('<br>') || '0'}</td><td>${Object.entries(c.metrics.money).map(([currency, n]) => escape(money(n.clawback_owed, currency))).join('<br>') || '0'}</td><td>${c.status === 'active' ? action(`/admin/creators/${c.id}/reissue`, 'Reissue links', csrf) : ''}${action(`/admin/creators/${c.id}/${c.status === 'active' ? 'deactivate' : 'reactivate'}`, c.status === 'active' ? 'Deactivate' : 'Reactivate', csrf)}${action(`/admin/creators/${c.id}/pay`, 'Mark pending commissions paid', csrf)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No creators yet.</p>'}`);
}
function issued(payload) {
  return page('Creator links ready', `<div class="narrow"><h1>Creator links are ready.</h1><p class="lead">Save these links now. Only token hashes are stored. Reissuing replaces both private links.</p><div class="links"><a href="${escape(payload.link)}">${escape(payload.link)}</a>${payload.dashboard_url ? `<a href="${escape(payload.dashboard_url)}">${escape(payload.dashboard_url)}</a>` : ''}<a href="${escape(payload.onboarding_url)}">${escape(payload.onboarding_url)}</a></div><p class="hint">The welcome workflow has been attempted. If it is not connected, share these links with the creator yourself.</p><a class="btn" href="/admin">Back to admin</a></div>`);
}
module.exports = { money, content, page, escape, agreement, workshop, thanks, onboarding, dashboard, login, admin, issued };
