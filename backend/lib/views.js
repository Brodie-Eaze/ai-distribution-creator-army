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
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escape(title)} | AI Distribution</title><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Geist:wght@300..700&family=Plus+Jakarta+Sans:wght@300;400&display=swap" rel="stylesheet"><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/system.css"><script src="/system.js" defer></script></head><body class="${cls}"><div class="glow" aria-hidden="true"></div><div class="wrap"><nav class="top" aria-label="Main"><a class="word" href="/">AI <span>DISTRIBUTION</span></a>${nav}</nav><main>${body}</main><footer>AI Distribution</footer></div></body></html>`;
}
const hidden = (key, value) => `<input type="hidden" name="${key}" value="${escape(value)}">`;
const tick = (name, label, checked = false) => `<label class="tick"><input type="checkbox" name="${name}"${checked ? ' checked' : ''}><span>${label}</span></label>`;
const field = (name, label, type, auto) => `<div class="field${['email', 'phone'].includes(name) ? ' full' : ''}"><label for="${name}">${label}</label><input id="${name}" name="${name}" type="${type}" autocomplete="${auto}" maxlength="${name === 'email' ? 200 : name === 'phone' ? 40 : 80}" required></div>`;
const asset = f => `/${f}?v=` + require('node:crypto').createHash('sha1').update(fs.readFileSync(require('../paths').frontendFile(f))).digest('hex').slice(0, 10);
const WORKSHOP_CSS = asset('workshop.css'), WORKSHOP_JS = asset('workshop.js');
// The workshop page is a copy of the AI Distribution workforce page (ai-distribution-workforce.html); every call to action opens this sign-up.
// extra.copy and extra.questions are the owner's wording and questions (lib/workshop-page.js).
// extra.referral prefills the referral code (the creator's link name); extra.cid is the click id the link redirect carried (spec 7.4).
// One of the owner's own questions. The field is named by its id, so a question called Company or Email never clashes with the form's own.
function question(q) {
  const id = 'q_' + q.id, need = q.required ? ' required' : '', label = escape(q.name) + (q.required ? '' : ' (optional)');
  if (q.data_type === 'CHECKBOX') return `<fieldset class="field full qs"><legend>${label}</legend>${q.options.map(o => `<label class="tick"><input type="checkbox" name="${id}" value="${escape(o)}"><span>${escape(o)}</span></label>`).join('')}</fieldset>`;
  const box = q.data_type === 'RADIO' ? `<select id="${id}" name="${id}"${need}><option value="">Choose</option>${q.options.map(o => `<option>${escape(o)}</option>`).join('')}</select>`
    : q.data_type === 'LARGE_TEXT' ? `<textarea id="${id}" name="${id}" rows="4" maxlength="5000"${need}></textarea>`
    : `<input id="${id}" name="${id}" type="${{ NUMERICAL: 'number', DATE: 'date' }[q.data_type] || 'text'}" maxlength="200"${need}>`;
  return `<div class="field full"><label for="${id}">${label}</label>${box}</div>`;
}
function workshop(creator, env, sessionId = null, extra = {}) {
  const t = require('./workshop-page').html(extra.copy);
  const [iso, ...label] = (env.NEXT_WORKSHOP || '').split('|'), date = new Date(iso.trim());
  const when = extra.session ? `<p class="when"><span class="live" aria-hidden="true"></span>${escape(extra.session.title || 'Next live workshop')}<br><time datetime="${escape(extra.session.next_session_countdown_iso)}">${escape(extra.session.next_session_date_long)}</time><br>${escape(extra.session.next_session_times)}</p>` : env.NEXT_WORKSHOP && !Number.isNaN(+date) ? `<p class="when"><span class="live" aria-hidden="true"></span>${escape(label.join('|').trim() || 'Next live workshop')}<br><time datetime="${escape(date.toISOString())}">${escape(date.toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', dateStyle: 'full', timeStyle: 'short' }))} Brisbane time</time></p>` : '<p class="when"><span class="live" aria-hidden="true"></span>Free. Live on Zoom.</p>';
  const form = `<section class="regsec" id="register" aria-labelledby="register-title"><div class="wrap reg"><div><p class="cap">${t.form_label}</p><h2 id="register-title">${t.form_title}</h2><p class="rlead">${sessionId ? t.form_text : 'We email you when the next session is set.'}</p></div><div><form id="registration" action="/api/register" method="post"><div class="formgrid">${hidden('creator_code', creator?.code || '')}${/^[\w-]{43}$/.test(extra.cid || '') ? hidden('cid', extra.cid) : ''}${sessionId ? hidden('workshop_id', sessionId) : ''}${field('first_name', 'First name', 'text', 'given-name')}${field('last_name', 'Last name', 'text', 'family-name')}${field('email', 'Email', 'email', 'email')}${field('phone', 'Mobile', 'tel', 'tel')}<div class="trap" aria-hidden="true"><label for="company">Company</label><input id="company" name="company" tabindex="-1" autocomplete="off"></div>${(extra.questions || []).map(question).join('')}<div class="field full"><label for="referral_code">Referral code (optional)</label><input id="referral_code" name="referral_code" type="text" autocomplete="off" maxlength="60" value="${escape(extra.referral ?? creator?.slug ?? creator?.code ?? '')}"></div><div class="full"><label class="tick"><input name="consent" type="checkbox" required><span>I agree to AI Distribution contacting me about the workshop by email and text.</span></label></div><div class="full"><button class="btn solid big" type="submit">${t.main_button}</button></div></div><p class="status error" id="registration-status" role="alert"></p></form><div id="registered" class="done" tabindex="-1" role="status" hidden><h2>${t.done_title}</h2><p class="rlead">${sessionId ? t.done_text : 'We email you when the next session is set.'}</p></div></div></div></section>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>Free live workshop | AI Distribution</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@300..700&family=Plus+Jakarta+Sans:wght@300;400;500;600&display=swap">
<link rel="stylesheet" href="${WORKSHOP_CSS}"><script src="${WORKSHOP_JS}" defer></script><script src="/system.js" defer></script></head><body>
<header class="nav">
  <div class="wrap">
    <a class="brand" href="#top">AI Distribution</a>
    <a class="btn solid" href="#register">${t.nav_button}</a>
  </div>
</header>

<main id="top">
  <section class="hook">
    <div class="glow" aria-hidden="true"></div>
    <div class="wrap">
      <h1>${t.hero_title}</h1>
      <p class="say">${t.hero_text}</p>
      ${when}
      <div class="cta">
        <a class="btn solid big pulse" href="#register">${t.main_button}</a>
        <a class="btn big" href="#reveal">${t.second_button}</a>
      </div>
    </div>
  </section>

  <section class="opp" id="opportunity">
    <div class="wrap">
      <h2 class="h2 rise">${t.offer_title}</h2>
      <p class="say rise">${t.offer_text}</p>
      <ol class="given rise"><li><b>${t.offer_1_title}</b><span>${t.offer_1_text}</span></li><li><b>${t.offer_2_title}</b><span>${t.offer_2_text}</span></li><li><b>${t.offer_3_title}</b><span>${t.offer_3_text}</span></li><li><b>${t.offer_4_title}</b><span>${t.offer_4_text}</span></li></ol>
      <div class="pay rise">
        <div><div class="n g">${t.pay_1_figure}</div><div class="k">${t.pay_1_title}</div><p class="d">${t.pay_1_text}</p></div>
        <div><div class="n">Ongoing</div><div class="k">${t.pay_2_title}</div><p class="d">${t.pay_2_text}</p></div>
        <div><div class="n">Ongoing</div><div class="k">${t.pay_3_title}</div><p class="d">${t.pay_3_text}</p></div>
      </div>
      <p class="fine rise">The upfront commission comes from the software sale. Recurring revenue depends on customer usage and the applicable partner terms.</p>
      <p class="aus rise">${t.job_text}</p>
    </div>
  </section>

  <div class="rule"></div>

  <section id="owner">
    <div class="wrap">
      <h2 class="h2 rise">${t.owner_title}</h2>
      <div class="vs">
        <div class="them rise"><h3>${t.alone_title}</h3><ul>${t.alone_list}</ul></div>
        <div class="us rise"><h3>${t.team_side_title}</h3><ul>${t.team_side_list}</ul></div>
      </div>
    </div>
  </section>

  <section id="work">
    <div class="wrap">
      <h2 class="h2 rise">${t.work_title}</h2>
      <ol class="jobs" id="jobs">${t.work_list}</ol>
      <h2 class="whatif rise">${t.work_question}</h2>
    </div>
  </section>

  <section class="stage" id="reveal">
    <div class="stitle"><h2>${t.reveal_title}</h2><p>${t.reveal_text}</p></div>
    <div class="podium" id="podium">
      <div class="lineup" id="lineup"></div>
      <div class="horizon" aria-hidden="true"></div>
      <div class="mirror" id="mirror" aria-hidden="true"></div>
      <div class="names" id="names" aria-hidden="true"></div>
    </div>
    <div class="slot">
    <button class="btn solid big reveal-btn" id="revealBtn" type="button">${t.reveal_button}</button>
    <div class="after">
      <h2>${t.revealed_title}</h2>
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
        <h2 class="h2">${t.morning_title}</h2>
        <p class="say mt24">${t.morning_text}</p>
      </div>
      <div class="rise"><div class="ftag">Example morning</div><div class="feed" id="feed"><div class="flist" id="flist"></div></div></div>
    </div>
  </section>

  <div class="rule"></div>

  <section id="org">
    <div class="wrap">
      <h2 class="h2 rise">${t.org_title}</h2>
      <p class="say rise mt20">${t.org_text}</p>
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
      <h2 class="h2 rise">${t.agents_title}</h2>
      <div class="spot rise">
        <div class="roster" id="roster" role="tablist" aria-label="Agents"></div>
        <div id="detailWrap"></div>
      </div>
    </div>
  </section>

  <div class="rule"></div>

  <section id="yes">
    <div class="wrap">
      <h2 class="h2 rise">${t.yes_title}</h2>
      <p class="say rise mt22">${t.yes_text}</p>
      <div class="yes4 rise">
        <div><b>${t.yes_1_title}</b><span>${t.yes_1_text}</span><em>Waits for your yes</em></div>
        <div><b>${t.yes_2_title}</b><span>${t.yes_2_text}</span><em>Waits for your yes</em></div>
        <div><b>${t.yes_3_title}</b><span>${t.yes_3_text}</span><em>Waits for your yes</em></div>
        <div><b>${t.yes_4_title}</b><span>${t.yes_4_text}</span><em>Waits for your yes</em></div>
      </div>
    </div>
  </section>

  <section class="close-act" id="book">
    <div class="glow" aria-hidden="true"></div>
    <div class="wrap">
      <h2 class="rise">${t.close_title}</h2>
      <p class="say rise">${t.close_text}</p>
      <div class="choose rise">
        <div class="now"><b>${t.now_title}</b><p>${t.now_text}</p></div>
        <div class="later"><b>${t.later_title}</b><p>${t.later_text}</p></div>
      </div>
      <div class="cta rise mt56"><a class="btn solid huge pulse" href="#register">${t.main_button}</a></div>
      <p class="rest rise">${t.rest_text}</p>
      <p class="last rise">${t.last_text}</p>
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
