// Reschedule preview and the read-only GHL values panel (spec 8.3, 8.5). Plain console classes, no cards.
const { e } = require('./console-shell');

const form = (csrf, action, inner) => `<form method="post" action="${action}"><input type="hidden" name="csrf" value="${e(csrf)}">${inner}</form>`;
const input = (name, value, label, extra = '') => `<label class="st-lab">${e(label)}<input class="st-in" name="${name}" value="${e(value ?? '')}" autocomplete="off"${extra}></label>`;
const btn = (text, primary = true) => `<button class="kb ${primary ? 'kb-p' : 'kb-g'}" type="submit">${e(text)}</button>`;

function reschedulePage(w, f, preview, csrf) {
  const picker = `<form method="get" action="/admin/workshops/${w.id}/reschedule">${input('date', f.date, 'New date (YYYY-MM-DD)')}${input('time', f.time, 'New time (HH:MM)')}${input('timezone', f.timezone, 'Time zone')}${btn('Preview', false)}</form>`;
  if (!preview) return `<p class="v-k">${e(w.title)}</p>${picker}`;
  const confirm = preview.changed
    ? form(csrf, `/admin/workshops/${w.id}/reschedule`, `<input type="hidden" name="date" value="${e(f.date)}"><input type="hidden" name="time" value="${e(f.time)}"><input type="hidden" name="timezone" value="${e(f.timezone)}">
      <label class="st-lab"><input type="checkbox" name="tell_registrants" value="on" checked> Tell ${preview.registrants} registrants</label>
      <label class="st-lab"><input type="checkbox" name="tell_creators" value="on" checked> Tell ${preview.creators} creators</label>${btn('Move the workshop')}`)
    : '<p>That is the time it already has. Nothing will be sent.</p>';
  return `<p class="v-k">${e(w.title)}</p>${picker}<p class="v-k">Before</p><p>${e(preview.old)}</p><p class="v-k">After</p><p>${e(preview.new)}</p><p>${e(preview.zoom_note)}</p>${confirm}`;
}

function ghlPage(w, items, ticked, csrf, moved) {
  const rows = items.map(x => `<div class="v-row"><span><b class="fw5">${e(x.key)}</b></span><span><code id="g-${e(x.key)}">${e(x.value)}</code></span><span><button class="kb kb-g" type="button" data-copy="g-${e(x.key)}">Copy</button>
    ${form(csrf, `/admin/workshops/${w.id}/ghl-values`, `<input type="hidden" name="key" value="${e(x.key)}"><label class="st-lab"><input type="checkbox" name="ticked" value="on" onchange="this.form.submit()"${ticked.has(x.key) ? ' checked' : ''}> Pasted</label>`)}</span></div>`).join('');
  return `<p class="v-k">${e(w.title)}</p>${moved ? '<p class="v-said" role="status"><span>Moved. Creator links did not change.</span></p>' : ''}<p>These are the exact values for the one workshop record. Creator Army never writes to GHL, so paste each one there yourself and tick it.</p>${rows}`;
}

module.exports = { reschedulePage, ghlPage };
