// Reschedule preview (spec 8.3). Console rows and pill buttons, no cards.
const { e, hidden } = require('./console-shell');
const { screen, head, form, btn, row, inp, sec } = require('./links-control-views');

const said = t => t ? `<p class="v-said" role="status"><span>${e(t)}</span></p>` : '';
const tick = (name, checked, text) => `<label class="st-chk"><input type="checkbox" name="${name}" value="on"${checked ? ' checked' : ''}> ${e(text)}</label>`;

function reschedulePage(w, f, preview, csrf, same = false) {
  const picker = `<form method="get" action="/admin/workshops/${w.id}/reschedule">${row('New date', inp('date', f.date, 'New date', ' type="date"'))}${row('New time, 24 hour', inp('time', f.time, 'New time', ' type="time"'))}${row('Time zone', inp('timezone', f.timezone, 'Time zone', ' placeholder="Australia/Brisbane"'))}${btn('Preview', false)}</form>`;
  let after = '';
  if (preview) {
    const confirm = preview.changed
      ? form(csrf, `/admin/workshops/${w.id}/reschedule`, `${hidden('date', f.date)}${hidden('time', f.time)}${hidden('timezone', f.timezone)}${hidden('tell_form', '1')}${tick('tell_registrants', true, `Tell ${preview.registrants} registrants`)}${tick('tell_creators', true, `Tell ${preview.creators} creators`)}${btn('Move the workshop')}`)
      : '<p class="v-hintn">That is the time it already has. Nothing will be sent.</p>';
    // The Zoom note is a fact about what happens next, so it stays as one plain line above the confirm.
    after = sec('Before and after', `<div class="v-list"><div class="v-row v-ba"><span class="m">Before</span><span>${e(preview.old)}</span></div><div class="v-row v-ba"><span class="m">After</span><span>${e(preview.new)}</span></div></div>${preview.changed && preview.zoom_note ? `<p class="v-hintn">${e(preview.zoom_note)}</p>` : ''}${confirm}`);
  }
  return screen(`${head('Reschedule', w.title)}${said(same ? 'That is the time it already has. Nothing was sent.' : '')}${sec('New time', picker)}${after}`);
}

module.exports = { reschedulePage };
