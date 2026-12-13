// Admin pages for the system emails and the creator agreement (spec sections 4 and 5), in the console's dense, no-card style.
// The "needs a lawyer's review" note lives only here. Creators never see it.
const { e, hidden } = require('./console-shell');
const { sel } = require('./links-control-views');

const when = d => d ? new Date(d).toLocaleString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Brisbane' }) : '';
const said = t => t ? `<p class="v-said" role="status"><span>${e(t)}</span></p>` : '';
const row = (label, hint, control) => `<label class="st-r"><span><b>${e(label)}</b>${hint ? `<small>${e(hint)}</small>` : ''}</span>${control}</label>`;
const inp = (name, value, label, extra = '') => `<input class="st-in" name="${name}" value="${e(value ?? '')}" aria-label="${e(label)}" autocomplete="off"${extra}>`;
// onboarding reminder keys are onb:<id>:<n>, so the log names them by their template
const nameOf = h => h.template === 'onb' ? 'onboarding reminder' : h.template;

function emailsPage({ templates, history, said: flash }) {
  const groups = [['Creator emails', 'creator'], ['Workshop registrant emails', 'registrant'], ['Owner alerts', 'owner']];
  // The whole row is the link, so a click anywhere opens the preview. The key sits under the name as secondary text.
  const list = groups.map(([title, prefix]) => `<section class="st-sec"><div class="st-h"><h2>${title}</h2></div><div class="st-b"><div class="v-list"><div class="v-row v-em v-hd"><span>Email</span><span>Kind</span><span>Subject</span></div>
${templates.filter(t => t.key.startsWith(prefix + '.')).map(t => `<a class="v-row v-em go" href="/admin/emails/${e(t.key)}"><span><b class="fw5">${e(t.name)}</b><small>${e(t.key)}</small></span><span class="m">${t.locked ? 'Account email' : 'Optional email'}</span><span class="m">${e(t.subject({ title: 'the workshop' }))}</span></a>`).join('')}</div></div></section>`).join('');
  const log = `<section class="st-sec"><div class="st-h"><h2>Recent sends</h2></div><div class="st-b">${history.length ? `<div class="v-list"><div class="v-row v-es v-hd"><span>When</span><span>Email</span><span>To</span><span>Status</span></div>${history.map(h => `<div class="v-row v-es"><span class="m">${e(when(h.created_at))}</span><span>${e(nameOf(h))}</span><span class="m">${e(h.audience)}</span><span>${e(h.status)}${h.last_error ? ' (' + e(h.last_error) + ')' : ''}</span></div>`).join('')}</div>` : '<p class="v-more">Nothing has been sent yet.</p>'}</div></section>`;
  return `<section class="screen" id="s-em"><div class="wrap"><div class="ph"><div><h1>Emails</h1><p>Every system email, with a preview. Sending a test goes only to your own address.</p></div></div>${said(flash)}${list}${log}</div></section>`;
}

function emailPage({ t, out, csrf, said: flash, businessSet, demo }) {
  return `<section class="screen" id="s-em"><div class="wrap"><div class="ph"><div><h1>${e(t.name)}</h1><p>${e(t.key)}. ${t.locked ? 'An account email. It cannot be switched off.' : 'Has an unsubscribe line. Not sent to anyone who opted out.'}</p></div>
<form method="post" action="/admin/emails/${e(t.key)}/test">${hidden('csrf', csrf)}<button class="kb kb-p" type="submit"${demo ? ' disabled' : ''}>Send test to me</button></form></div>${said(flash)}
${demo ? '<p class="v-said"><span>Test sends are switched off in the demo.</span></p>' : ''}
${businessSet ? '' : '<p class="v-said"><span>The footer has no business name, ABN or address yet. Add them under Creator agreement.</span></p>'}
<section class="st-sec"><div class="st-h"><h2>Subject</h2></div><div class="st-b"><p>${e(out.subject)}</p></div></section>
<section class="st-sec"><div class="st-h"><h2>Preview</h2><p>Filled with sample values.</p></div><div class="st-b"><iframe title="Email preview" src="/admin/emails/${e(t.key)}/preview.html" sandbox="" class="em-fr"></iframe></div></section>
<section class="st-sec"><div class="st-h"><h2>Plain text</h2><p>What mail apps that do not show HTML display.</p></div><div class="st-b"><pre class="em-tx">${e(out.text)}</pre></div></section></div></section>`;
}

function agreementPage({ settings: s, draft, filled, versions, terms, missing, csrf, said: flash }) {
  const live = versions[0];
  const form = (action, inner) => `<form method="post" action="${action}">${hidden('csrf', csrf)}${inner}</form>`;
  const dollars = (terms.payout_minimum_cents / 100).toFixed(2);
  const status = live ? `Version ${e(live.version)} is published and shown to creators. ${live.material ? 'Material.' : 'Not material.'}` : 'Nothing is published. Creators see a note that the agreement is not available yet, and cannot finish step 1.';
  return `<section class="screen" id="s-ag"><div class="wrap"><div class="ph"><div><h1>Creator agreement</h1><p>${status}</p></div></div>${said(flash)}
<p class="v-said" role="note"><span><b>Draft. Needs a lawyer's review before it is published.</b> Only you see this note. Nothing here is legal advice.</span></p>
<section class="st-sec"><div class="st-h"><h2>Business details</h2><p>Filled into the agreement and the email footers. Never invented.</p></div><div class="st-b">${form('/admin/agreement/business', `
${row('Legal entity name', '', inp('legal_entity_name', s.legal_entity_name, 'Legal entity name', ' maxlength="200"'))}
${row('ABN', '11 digits.', inp('business_abn', s.business_abn, 'ABN', ' inputmode="numeric" maxlength="14"'))}
${row('Business address', 'Postal address.', inp('business_address', s.business_address, 'Business address', ' maxlength="400"'))}
${row('Contact email', 'Where creators send notices.', inp('business_contact_email', s.business_contact_email, 'Contact email', ' type="email"'))}
${row('Payout minimum, A$', 'Default 50.00.', inp('payout_minimum', dollars, 'Payout minimum', ' inputmode="decimal"'))}
${row('Payout schedule', 'A phrase that finishes "We pay ..."', inp('payout_schedule', s.payout_schedule || '', 'Payout schedule', ' maxlength="200" placeholder="' + e(terms.payout_schedule) + '"'))}
${row('Clawback period, days', 'Default is the hold plus 120.', inp('clawback_days', s.clawback_days || '', 'Clawback days', ' inputmode="numeric" placeholder="' + e(terms.clawback_days) + '"'))}
${row('Change notice, days', 'At least 30.', inp('change_notice_days', s.change_notice_days || '', 'Notice days', ' inputmode="numeric" placeholder="30"'))}
${row('Commission and GST', '', sel('gst_treatment', s.gst_treatment === 'exclusive' ? 'exclusive' : 'inclusive', [['inclusive', 'Inclusive of GST'], ['exclusive', 'Exclusive of GST']], 'st-in', 'v-selw st-selw', 'GST'))}
${row('Days we say applications take', 'Used in the application receipt. Blank leaves the number out.', inp('review_days', s.review_days || '', 'Review days', ' inputmode="numeric"'))}
<button class="kb kb-p" type="submit">Save business details</button>`)}</div></section>
<section class="st-sec"><div class="st-h"><h2>Draft text</h2><p>Placeholders such as {{business.legal_name}} are filled when you publish.${draft.saved ? ' Saved by ' + e(draft.updated_by) + ' on ' + e(when(draft.updated_at)) + '.' : ' This is the starting text.'}</p></div><div class="st-b">${form('/admin/agreement/save', `<textarea class="st-in st-ta" name="body" rows="28" aria-label="Agreement text">${e(draft.body)}</textarea><button class="kb kb-g" type="submit">Save draft</button>`)}</div></section>
<section class="st-sec"><div class="st-h"><h2>Publish</h2><p>${missing.length ? 'Fill in first: ' + e(missing.join(', ')) + '.' : filled.unfilled.length ? 'Unknown placeholders: ' + e(filled.unfilled.join(', ')) + '.' : 'Ready to publish.'}</p></div><div class="st-b">${form('/admin/agreement/publish', `
${row('What changed', 'Creators see this. Required after the first version.', inp('change_summary', '', 'What changed', ' maxlength="2000"'))}
<label class="st-r"><span><b>Material change</b><small>Creators must accept again before their links credit them. The first version is always material.</small></span><input type="checkbox" name="material"></label>
${row('Takes effect on', 'Blank means after the notice period.', inp('effective_at', '', 'Effective date', ' type="date"'))}
<label class="st-r"><span><b>I have had this text reviewed and approve it for creators</b></span><input type="checkbox" name="approved"></label>
<button class="kb kb-p" type="submit"${missing.length || filled.unfilled.length ? ' disabled' : ''}>Publish new version</button>`)}</div></section>
<section class="st-sec"><div class="st-h"><h2>Versions</h2><p>Published text is never edited. The checksum is the hash each acceptance records.</p></div><div class="st-b">${versions.length ? `<div class="v-list"><div class="v-row v-vr v-hd"><span>Version</span><span>Published</span><span>Material</span><span>In force</span><span class="r">Accepted by</span><span>Checksum</span></div>${versions.map(v => `<div class="v-row v-vr"><span>${e(v.version)}</span><span class="m">${e(when(v.published_at))} by ${e(v.published_by)}</span><span>${v.material ? 'Yes' : 'No'}</span><span class="m">${e(when(v.effective_at))}</span><span class="r">${v.accepted}</span><span class="m">${e(v.body_sha256.slice(0, 12))}</span></div>`).join('')}</div>` : '<p class="v-more">No versions yet.</p>'}</div></section></div></section>`;
}
module.exports = { emailsPage, emailPage, agreementPage };
