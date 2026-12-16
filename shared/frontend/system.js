document.querySelectorAll('[data-copy]').forEach(button => {
  button.addEventListener('click', async () => {
    const input = document.getElementById(button.dataset.copy), status = button.closest('section')?.querySelector('[role=status]');
    try {
      await navigator.clipboard.writeText(input.value);
      if (status) status.textContent = 'Link copied.';
      const tick = document.querySelector('[name=link_copied]'); if (tick) tick.checked = true;
    } catch {
      input.focus(); input.select();
      if (status) status.textContent = 'Select and copy your link.';
    }
  });
});
const form = document.getElementById('registration');
if (form) form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const button = form.querySelector('[type=submit]'), status = document.getElementById('registration-status');
  const data = new FormData(form), body = Object.fromEntries(data);
  form.querySelectorAll('.qs input').forEach(x => { body[x.name] = data.getAll(x.name); });
  body.consent = form.elements.consent.checked;
  body.utm = Object.fromEntries(new URLSearchParams(location.search));
  const label = button.innerHTML; button.disabled = true; button.textContent = 'Registering...'; status.textContent = '';
  try {
    const response = await fetch('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    if (!response.ok) throw Object.assign(new Error(), { status: response.status, say: (await response.json().catch(() => ({}))).error });
    form.hidden = true; form.closest('.reg')?.firstElementChild.setAttribute('hidden', ''); document.querySelector('.stick')?.remove(); const done = document.getElementById('registered'); done.hidden = false; done.focus();
  } catch (error) {
    status.textContent = error.status === 429 ? 'Too many tries. Please wait a few minutes and try again.' : [400, 409].includes(error.status) && error.say ? error.say : 'We could not save your registration. Please try again.';
    button.disabled = false; button.innerHTML = label;
  }
});
// dashboard bars and onboarding progress
requestAnimationFrame(() => document.querySelectorAll('.track[data-w]').forEach(t => t.firstElementChild.style.width = t.dataset.w + '%'));
const onb = document.querySelector('.onb');
if (onb) {
  const sync = () => {
    const boxes = [...onb.querySelectorAll('.tick input')], done = boxes.filter(b => b.checked).length;
    onb.querySelectorAll('.ostep').forEach(s => { const b = [...s.querySelectorAll('.tick input')]; s.classList.toggle('ok', b.length > 0 && b.every(x => x.checked)); });
    document.getElementById('obar').style.width = (boxes.length ? done / boxes.length * 100 : 0) + '%';
    document.getElementById('ocount').textContent = `${done} of ${boxes.length} done`;
  };
  onb.addEventListener('change', sync); sync();
}
