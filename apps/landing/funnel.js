// Creator workshop pages (/j/): fills the visitor's time zone into the form and adds each session time in it (WORKSHOP-FUNNEL R-F13).
(() => {
  let zone = '';
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return; }
  const field = document.getElementById('fn-tz');
  if (field && !field.value) field.value = zone;
  const fmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  for (const el of document.querySelectorAll('.fn-local[data-at]')) {
    const at = new Date(el.dataset.at);
    if (!isNaN(at)) el.textContent = ` (${fmt.format(at)} your time)`;
  }
})();
