// Applications in the redesigned console: the list, one application (interview, approve, decline) and the page shown after a creator is approved.
// Console Applications list and detail. Applicants are not creators yet, so they never get a photo or an initials circle.
const { day, clock, ago, e, hidden } = require('./console-shell');
const { said, pagePick } = require('./console-views');
const { INTERVIEW_MESSAGE } = require('../../../backend/lib/mail-templates');

const IV = { link_sent: 'Link sent', not_sent: 'Email not sent', booked: 'Booked', done: 'Interviewed', no_show: 'No show' };
const STAGES = ['Applied', 'Interview', 'Approved', 'Onboarding', 'Posting', 'Sign-ups', 'Partner', 'Paid'];
const SHOW = { open: ['Waiting', a => a.status === 'pending'], approved: ['Approved', a => a.status === 'approved'], declined: ['Declined', a => a.status === 'declined'], all: ['Everyone', () => true] };
const nameOf = a => [a.data.first_name, a.data.last_name].filter(Boolean).join(' ') || 'Applicant';
const stateOf = a => a.status === 'approved' ? 'Approved' : a.status === 'declined' ? 'Declined' : a.interview_status ? IV[a.interview_status] : 'Applied';
const socials = a => (a.data.platforms || []).map(p => p.name).filter(Boolean).join(', ');
const webLink = v => /^https?:\/\/[^\s"<>]+$/.test(String(v || '')) ? String(v) : '';

function listPage(all, csrf, flash, q) {
  const show = SHOW[q.get('show')] ? q.get('show') : q.get('tab') === 'decided' ? 'all' : 'open';
  const waiting = all.filter(SHOW.open[1]).length, shown = all.filter(SHOW[show][1]);
  const fil = Object.entries(SHOW).map(([k, [label, f]]) => `<a class="fil${k === show ? ' on' : ''}" href="/admin/applications${k === 'open' ? '' : '?show=' + k}">${label}<span>${all.filter(f).length}</span></a>`).join('');
  const row = a => `<div class="v-row v-ap go" data-q="${e((nameOf(a) + ' ' + (a.data.niche || '') + ' ' + socials(a) + ' ' + stateOf(a)).toLowerCase())}">
    <a class="v-who" href="/admin/applications/${a.id}"><span><b class="fw5">${e(nameOf(a))}</b><small>${e(a.data.niche || 'No niche given')}</small></span></a>
    <span class="m">${e(socials(a)) || '<span class="f">None</span>'}</span>
    <span>${stateOf(a)}${a.decline_reason ? `<small>${e(a.decline_reason)}</small>` : ''}</span><span class="r m">${ago(a.created_at)}</span></div>`;
  const empty = show === 'open' ? 'Nobody is waiting. New applications from the apply form show here.' : 'Nobody here yet.';
  const body = `<section class="screen" id="s-applications"><div class="wrap"><nav class="ptabs"><a href="/admin/creators">Creators</a><a href="/admin/applications" class="on">Applications <span class="v-appn">${waiting}</span></a></nav>
<div class="ph"><div><h1>Applications</h1></div><div class="acts"><a class="kb kb-g" href="/admin/settings#apply">Apply form questions</a><button class="kb kb-p" type="button" data-copy="/#apply">Copy apply link</button></div></div>
${said(flash)}<div class="v-tools"><nav class="v-fil" aria-label="Show">${fil}</nav><label class="v-srch"><input id="apQ" placeholder="Search applications" aria-label="Search applications" autocomplete="off"></label></div>
<div class="v-list" id="apList"><div class="v-row v-ap v-hd"><span>Applicant</span><span>Socials</span><span>Stage</span><span class="r">Applied</span></div>${shown.map(row).join('')}<p class="v-more crs-empty" id="apNone"${shown.length ? ' hidden' : ''}>${empty}</p></div></div></section>`;
  return body;
}

// Where the person is, what the one next step is, and the button that does it.
function next(a, csrf, url, can) {
  const d = a.data, first = e(d.first_name || 'them'), iv = a.interview_status;
  const form = (path, label, fields, cls = 'kb-p', busy = '') => `<form class="inl" action="${path}" method="post">${hidden('csrf', csrf)}${Object.entries(fields).map(([k, v]) => hidden(k, v)).join('')}<button class="kb ${cls}" type="submit"${busy && ` data-busy="${busy}"`}>${label}</button></form>`;
  const step = (s, label, cls) => form(`/admin/applications/${a.id}/interview`, label, { status: s }, cls);
  // With email connected, one press sends the invitation from here. Without it, the team's own mail app opens and they say when it has gone.
  const own = `<a class="kb kb-p" href="mailto:${e(d.email)}?subject=${encodeURIComponent('Book your Creator Army interview')}&amp;body=${encodeURIComponent(`Hi ${d.first_name},\n\n${INTERVIEW_MESSAGE}\n\n${url}`)}">Open in your mail app</a>`;
  const mail = label => !url ? ''
    : can.mail ? form(`/admin/applications/${a.id}/interview-email`, label, { sends: a.interview_sends }, iv === 'link_sent' ? 'kb-g' : 'kb-p', 'Sending') : own + (iv === 'link_sent' ? '' : form(`/admin/applications/${a.id}/interview`, 'Mark link sent', { status: 'link_sent' }, 'kb-g'));
  const how = !url ? can.settings ? ' Add your booking link under Interview first.' : ' The owner needs to add the interview booking link in Settings.' : can.mail ? '' : ' Email is not connected, so send it from your own mail app.';
  // One white button: the next step. Approving early is still there, quieter.
  // With more than one live page, approving asks which one their link opens.
  const lead = iv === 'done' || !url ? 'kb-p' : 'kb-g', approve = can.pages?.length > 1 ? `<button class="kb ${lead}" type="button" data-open="sh-approve">Approve ${first}</button>` : form(`/admin/applications/${a.id}/approve`, `Approve ${first}`, {}, lead);
  const decline = '<button class="kb kb-g" type="button" data-open="sh-decline">Decline</button>';
  if (a.status === 'approved') return { at: 2, text: 'Approved. Their onboarding and links are on their creator profile.', acts: `<a class="kb kb-p" href="/admin/creators/${a.creator_id}">Open profile</a>` };
  if (a.status === 'declined') return { at: iv ? 1 : 0, stopped: true, text: `Declined${a.decline_reason ? ': ' + e(a.decline_reason) + (/[.!?]$/.test(a.decline_reason) ? '' : '.') : '.'} They were not emailed.`, acts: '' };
  if (!iv) return { at: 0, text: url ? `Next: invite ${first} to an interview, or decide now.${how}` : `Next: approve ${first} or decline.`, acts: mail('Send interview invitation') + approve + decline };
  if (iv === 'not_sent') return { at: 1, text: `The invitation did not send. ${e(a.invite_error || (a.invite_status === 'sent' ? 'The address bounced' : 'It was stopped'))}. Check the address, then send it again.${how}`, acts: mail('Send again') + decline };
  if (iv === 'link_sent' && ['queued', 'sending'].includes(a.invite_status)) return { at: 1, text: `The invitation to ${first} has not gone out yet. It is tried again on its own.`, acts: step('booked', 'Mark booked') + decline };
  if (iv === 'link_sent') return { at: 1, text: `${a.invite_sent_at ? `Invitation sent ${e(day(a.invite_sent_at))}, ${e(clock(a.invite_sent_at))}.` : 'Link sent.'} Next: mark it booked once ${first} picks a time.`, acts: step('booked', 'Mark booked') + (can.mail ? mail('Send again') : '') + decline };
  if (iv === 'booked') return { at: 1, text: 'Interview booked. After the call, mark it done and add your notes.', acts: step('done', 'Mark interviewed') + step('no_show', 'No show', 'kb-g') + decline };
  if (iv === 'no_show') return { at: 1, text: `${first} missed the interview. Invite them again, or decline.${how}`, acts: mail('Invite again') + decline };
  return { at: 1, text: `Interviewed. Approve ${first} or decline.`, acts: approve + decline };
}

function detailPage(a, csrf, flash, url, can = { edit: true, settings: true, mail: false }) {
  const d = a.data, name = nameOf(a), n = next(a, csrf, url, can), ext = webLink;
  const sheet = (id, title, inner, action, btn) => `<dialog class="v-sheet${id === 'sh-approve' ? ' v-wide' : ''}" id="${id}" aria-label="${title}"><form class="v-sh" method="post" action="${action}"><button class="kp-x" type="button" data-close aria-label="Close">×</button><h2>${title}</h2>${hidden('csrf', csrf)}${inner}<div class="v-acts"><button class="kb kb-p" type="submit">${btn}</button><button class="kb kb-t" type="button" data-close>Cancel</button></div></form></dialog>`;
  const tile = f => /\.(mp4|mov)$/.test(f)
    ? `<a class="v-pf" href="/admin/portfolio/${f}" target="_blank" rel="noopener"><video src="/admin/portfolio/${f}#t=0.1" muted playsinline preload="metadata" aria-label="Portfolio video"></video></a>`
    : `<a class="v-pf" href="/admin/portfolio/${f}" target="_blank" rel="noopener"><img src="/admin/portfolio/${f}" alt="Portfolio image" loading="lazy"></a>`;
  const qa = (k, v) => v ? `<div><dt>${e(k)}</dt><dd>${e(v)}</dd></div>` : '';
  const answers = [['Why do you want to join?', d.why], ['Content about', d.niche], ['Audience', d.audience], ['How often do you post?', d.post_frequency], ['On camera', d.on_camera], ['Brand work', d.brand_work], ...(d.answers || []).map(x => [x.question, x.answer])].map(([k, v]) => qa(k, v)).join('');
  const links = [...String(d.best_posts || '').split('\n'), d.media_kit].filter(ext).map(x => `<a class="v-ln" href="${e(x)}" target="_blank" rel="noopener noreferrer">${e(x)}</a>`).join('');
  const fact = (k, v) => v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '';
  const soc = (d.platforms || []).map(p => fact(e(p.name), `${ext(p.link) ? `<a href="${e(p.link)}" target="_blank" rel="noopener noreferrer">Open profile</a>` : ''}${p.audience ? ' <span class="m">' + e(p.audience) + '</span>' : ''}`)).join('');
  const notes = a.interview_notes ? `<p class="v-ap-notes">${e(a.interview_notes)}</p>` : '';
  // The booking link is one setting for the whole team. It is asked for here only while it is missing; after that it is changed in Settings.
  const askLink = !url && can.settings && a.status === 'pending';
  const ivLine = a.interview_status ? `${IV[a.interview_status]}, updated ${e(day(a.interview_updated_at))}` : 'Not started';
  return `<section class="screen" id="s-application"><div class="wrap">
<div class="ph"><div><h1>${e(name)}</h1><p>${[d.niche, socials(a)].filter(Boolean).map(e).join(' · ')}${d.niche || socials(a) ? ' · ' : ''}${stateOf(a)}</p></div></div>
${said(flash)}<div class="v-journey"><div class="prog" aria-label="Stage ${n.at + 1} of 8, ${STAGES[n.at]}">${STAGES.map((_, i) => `<i${i < n.at ? ' class="d"' : i === n.at && !n.stopped ? ' class="c"' : ''}></i>`).join('')}</div><span>Stage ${n.at + 1} of 8 · ${STAGES[n.at]}</span></div>
<div class="v-ap-next">${n.text ? `<p>${n.text}</p>` : ''}${can.edit ? `<div class="v-acts">${n.acts}</div>` : ''}</div>
<div class="v-prof"><div>
<h2 class="v-h2"><span class="v-t">Portfolio</span></h2>${(d.portfolio || []).length ? `<div class="v-pfs">${d.portfolio.map(tile).join('')}</div>` : '<p class="v-more">No files uploaded.</p>'}${links ? `<div class="v-lns">${links}</div>` : ''}
<h2 class="v-h2"><span class="v-t">Answers</span></h2>${answers ? `<dl class="v-qa">${answers}</dl>` : '<p class="v-more">No answers given.</p>'}
<h2 class="v-h2" id="interview"><span class="v-t">Interview</span><span class="v-k">${ivLine}</span></h2>${notes}${can.edit ? `<div class="v-acts"><button class="kb kb-g" type="button" data-open="sh-notes">${a.interview_notes ? 'Edit notes' : 'Add notes'}</button>${askLink ? '<button class="kb kb-g" type="button" data-open="sh-link">Add booking link</button>' : ''}</div>` : ''}</div>
<aside class="v-facts" aria-label="Facts"><div class="v-fh"><h2>Facts</h2></div><dl class="v-dl">${fact('Applied', e(day(a.created_at)) + ', ' + e(clock(a.created_at)))}${fact('Email', d.email && `<a href="mailto:${e(d.email)}">${e(d.email)}</a>`)}${fact('Mobile', e(d.phone))}${fact('Based', e(d.location))}${soc}${fact('Found us', e(d.source && d.source !== 'Creator Army application' ? d.source : ''))}</dl></aside></div>
${can.pages?.length > 1 && a.status === 'pending' && can.edit ? sheet('sh-approve', `Approve ${e(d.first_name || 'this applicant')}`, `${d.niche ? `<p class="v-shsub">Posts about ${e(d.niche)}</p>` : ''}${pagePick(can.pages)}`, `/admin/applications/${a.id}/approve`, 'Approve') : ''}
${sheet('sh-decline', `Decline ${e(d.first_name || 'this applicant')}`, `<p class="v-shsub">They are not emailed. Your reason stays with you.</p><label class="v-fld">Reason<input name="reason" maxlength="500" required autocomplete="off" placeholder="For your records"></label>`, `/admin/applications/${a.id}/decline`, 'Decline')}
${sheet('sh-notes', 'Interview notes', `<label class="v-fld">Notes<textarea name="notes" rows="8" maxlength="5000" placeholder="Only admins see these">${e(a.interview_notes || '')}</textarea></label>`, `/admin/applications/${a.id}/interview`, 'Save notes')}
${!askLink ? '' : sheet('sh-link', 'Interview booking link', `<p class="v-shsub">The calendar link applicants book with. It is saved once and used for every application.</p>${hidden('back', `/admin/applications/${a.id}`)}<label class="v-fld">Link<input name="url" type="url" required placeholder="https://" value="${e(url)}"></label>`, '/admin/settings/interview-url', 'Save link')}
</div></section>`;
}

// Shown once after Approve, Add creator or Reissue: the private links exist only as hashes afterwards.
// Each link shows its host and path with any token cut to its last four characters; Copy carries the full link.
const masked = v => { try { const u = new URL(v), cut = x => x.length >= 16 ? '••••' + x.slice(-4) : x;
  return u.host + u.pathname.split('/').map(cut).join('/') + (u.search ? '?' + [...u.searchParams].map(([k, x]) => k + '=' + cut(x)).join('&') : ''); } catch { return '••••'; } };
function issuedPage(p, again) {
  const row = (label, v) => `<div class="v-row v-key"><span><b class="fw5">${label}</b><small class="v-mono">${e(masked(v))}</small></span><button class="kb kb-g kb-s" type="button" data-copy="${e(v)}">Copy</button></div>`;
  const body = p.signin_url ? (p.sent ? 'A one-use sign-in link is queued to email to them. The old links stopped working.' : 'Email is not connected. Copy the sign-in link and send it to them. It works once, for 30 minutes.')
    : again ? (p.sent ? 'New links issued and the welcome email is queued. The old links stopped working.' : 'New links issued. Email is not connected, so copy the invite link and send it to them.')
    : p.sent ? 'Approved. The welcome email with their portal invite is queued.' : 'Approved. Email is not connected, so nothing was sent. Copy the invite link and send it to them.';
  return `<section class="screen" id="s-issued"><div class="wrap"><div class="ph"><div><h1>${again ? 'New private links' : 'Creator approved'}</h1></div>
<div class="acts"><a class="kb kb-g" href="${again ? '/admin/creators' : '/admin/applications'}">${again ? 'Back to creators' : 'Back to applications'}</a><a class="kb kb-p" href="/admin/creators/${e(p.creatorId)}">Open their profile</a></div></div>
<p class="v-said" role="status"><span>${body}</span></p><div class="v-list">${p.signin_url ? row('Sign-in link', p.signin_url) : row('Portal invite', p.onboarding_url)}${row('Their link' + (p.page ? ', opens ' + e(p.page) : ''), p.link)}</div></div></section>`;
}

module.exports = { listPage, detailPage, issuedPage };
