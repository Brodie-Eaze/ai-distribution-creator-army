// Settings, Team, My profile and Workflows interactions for the owner console. The pages arrive rendered from the server; this adds the behaviour.
// CSP allows no inline script or style, so every change goes through fetch to the same routes the forms use, with the page's CSRF token.
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  // A sheet opens with focus on its heading, so the close button does not light up with a focus ring.
  $$('dialog.v-sheet h2:first-of-type').forEach(h => { h.tabIndex = -1; h.autofocus = true; });
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const data = id => { try { return JSON.parse($('#' + id)?.textContent || 'null'); } catch { return null; } };
  const csrf = () => document.body.dataset.csrf || data('cx-settings')?.csrf || data('cx-team')?.csrf || '';

  // POST as a form (the server's CSRF check reads the body). Resolves with the JSON, rejects with a sentence.
  async function post(path, fields = {}) {
    const body = new URLSearchParams({ csrf: csrf() });
    for (const [k, v] of Object.entries(fields)) body.set(k, typeof v === 'string' ? v : JSON.stringify(v));
    const r = await fetch(path, { method: 'POST', body, headers: { Accept: 'application/json' }, credentials: 'same-origin' });
    let j = {}; try { j = await r.json(); } catch { /* not JSON */ }
    if (!r.ok || j.ok === false) throw new Error(j.error || 'That did not work. Try again.');
    return j;
  }
  // One status line per page. An Undo button runs fn once, then the line clears.
  function say(sel, text, undo, label = 'Undo') {
    const el = $(sel); if (!el) return;
    el.hidden = false; el.innerHTML = `<span>${esc(text)}</span>`;
    if (undo) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'lnk'; b.textContent = label;
      b.onclick = async () => { b.disabled = true; try { await undo(); el.hidden = true; } catch (err) { say(sel, err.message); } };
      el.append(' ', b);
    }
  }
  const flash = sessionStorage.getItem('cxFlash');
  if (flash) { sessionStorage.removeItem('cxFlash'); say('.v-said[id]', flash); }

  // ---------- Settings ----------
  const stF = $('#stF');
  if (stF) {
    const init = data('cx-settings');
    let Q = init.questions.map(q => ({ id: q.id, label: q.label, required: !!q.required })), drag = -1, base = '';
    const fields = () => $$('[name]', stF);
    const snap = () => JSON.stringify({ f: fields().map(i => i.type === 'checkbox' ? i.checked : i.value), q: Q });
    const dirty = () => { $('#stBar').hidden = snap() === base; };
    const draw = () => {
      $('#stQ').innerHTML = Q.map((q, i) => `<div class="st-qr" draggable="true" data-q="${i}"><span class="st-gr" aria-hidden="true" title="Drag to reorder">⋮⋮</span><span class="st-n">${i + 1}</span><input class="st-qi" value="${esc(q.label)}" maxlength="200" aria-label="Question ${i + 1}. Alt and arrow keys move it"><button class="st-rq" type="button" data-qreq aria-pressed="${q.required}">${q.required ? 'Required' : 'Optional'}</button><button class="st-qx" type="button" data-qdel aria-label="Delete question ${i + 1}">×</button></div>`).join('');
    };
    const load = s => { const o = JSON.parse(s); fields().forEach((i, k) => { if (i.type === 'checkbox') i.checked = o.f[k]; else i.value = o.f[k]; }); Q = o.q; draw(); dirty(); };
    stF.addEventListener('input', e => { const qi = e.target.closest('.st-qi'); if (qi) Q[+qi.closest('[data-q]').dataset.q].label = qi.value; dirty(); });
    stF.addEventListener('change', dirty);
    stF.addEventListener('submit', e => e.preventDefault());
    stF.addEventListener('click', e => {
      const r = e.target.closest('[data-q]'), i = r ? +r.dataset.q : -1;
      if (e.target.closest('[data-qreq]')) { Q[i].required = !Q[i].required; draw(); dirty(); $(`[data-q="${i}"] [data-qreq]`).focus(); return; }
      if (e.target.closest('[data-qdel]')) { const q = Q.splice(i, 1)[0]; draw(); dirty(); say('#stSaid', `Deleted "${q.label || 'a new question'}".`, () => { Q.splice(i, 0, q); draw(); dirty(); }); return; }
      if (e.target.closest('[data-qadd]')) { Q.push({ id: '', label: '', required: false }); draw(); dirty(); const n = $$('#stQ .st-qi').pop(); n.placeholder = 'Type the question'; n.focus(); }
    });
    $('#stQ').addEventListener('keydown', e => {
      const qi = e.target.closest('.st-qi'); if (!qi || !e.altKey || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault(); const i = +qi.closest('[data-q]').dataset.q, j = i + (e.key === 'ArrowUp' ? -1 : 1); if (j < 0 || j >= Q.length) return;
      [Q[i], Q[j]] = [Q[j], Q[i]]; draw(); dirty(); $(`[data-q="${j}"] .st-qi`).focus();
    });
    $('#stQ').addEventListener('dragstart', e => { const r = e.target.closest('[data-q]'); if (!r) return; drag = +r.dataset.q; r.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); });
    $('#stQ').addEventListener('dragover', e => { const r = e.target.closest('[data-q]'); if (drag < 0 || !r) return; e.preventDefault(); $$('#stQ .over').forEach(x => x.classList.remove('over')); r.classList.add('over'); });
    $('#stQ').addEventListener('drop', e => { const r = e.target.closest('[data-q]'); if (drag < 0 || !r) return; e.preventDefault(); const q = Q.splice(drag, 1)[0]; Q.splice(+r.dataset.q, 0, q); drag = -1; draw(); dirty(); });
    $('#stQ').addEventListener('dragend', () => { drag = -1; $$('#stQ .drag,#stQ .over').forEach(x => x.classList.remove('drag', 'over')); });
    $('#stBar').addEventListener('click', async e => {
      if (e.target.closest('[data-stx]')) { load(base); return; }
      if (!e.target.closest('[data-stok]')) return;
      const body = {};
      for (const i of fields()) body[i.name] = i.type === 'checkbox' ? (i.checked ? 'on' : 'off') : i.value;
      body.questions = Q.filter(q => q.label.trim());
      try {
        const j = await post(stF.dataset.save, body);
        Q = j.questions.map(q => ({ id: q.id, label: q.label, required: !!q.required })); draw(); base = snap(); dirty(); say('#stSaid', 'Settings saved.');
      } catch (err) { say('#stSaid', err.message); }
    });
    draw(); base = snap(); dirty();
    if (location.hash === '#apply') $('#stQ')?.scrollIntoView();
  }

  // ---------- Team ----------
  const list = $('#tmList');
  if (list) {
    const T = data('cx-team'), roleName = r => T.labels[r] || (r === 'custom' ? 'Custom access' : r);
    let filter = '';
    const rowOf = el => el.closest('[data-tm]'), nameOf = row => row.querySelector('.tm-who b')?.firstChild?.textContent || '';
    const replace = (row, html) => { const t = document.createElement('div'); t.innerHTML = html; row.replaceWith(t.firstElementChild); counts(); show(); };
    const counts = () => { for (const k of ['active', 'invited', 'deactivated']) { const b = $(`[data-tf="${k}"]`); if (b) b.textContent = `${$$(`[data-tm][data-st="${k}"]`, list).length} ${k}`; } };
    const show = () => {
      const q = $('#tmQ').value.toLowerCase().trim(); let n = 0;
      for (const r of $$('[data-tm]', list)) { const on = (!filter || r.dataset.st === filter) && (!q || r.dataset.q.includes(q)); r.hidden = !on; if (on) n++; }
      $('#tmNone').hidden = n > 0; $$('[data-tf]').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.tf === filter)); b.classList.toggle('on', b.dataset.tf === filter); });
    };
    const closeMenus = () => $$('.tm-menu', list).forEach(m => { m.hidden = true; m.previousElementSibling?.setAttribute('aria-expanded', 'false'); });
    const act = async (path, fields) => { const j = await post(path, fields); if (j.row) replace($(`[data-tm="${j.id}"]`), j.row); return j; };
    $('#tmQ').addEventListener('input', show);
    $('#tmN').addEventListener('click', e => { const b = e.target.closest('[data-tf]'); if (b) { filter = filter === b.dataset.tf ? '' : b.dataset.tf; show(); } });
    document.addEventListener('click', e => { if (!e.target.closest('.tm-menu,[data-ta="menu"]')) closeMenus(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenus(); });

    list.addEventListener('change', async e => {
      const s = e.target.closest('[data-trole]'); if (!s) return;
      const row = rowOf(s), id = row.dataset.tm, was = s.dataset.was || [...s.options].find(o => o.defaultSelected)?.value;
      try {
        await act(`/admin/team/${id}/role`, { role: s.value });
        say('#tmSaid', `${nameOf(row)} is now ${roleName(s.value)}.`, () => act(`/admin/team/${id}/role`, { role: was }));
      } catch (err) { s.value = was; say('#tmSaid', err.message); }
    });
    list.addEventListener('click', async e => {
      const b = e.target.closest('[data-ta]'); if (!b) return;
      const row = rowOf(b), id = row.dataset.tm, k = b.dataset.ta, nm = nameOf(row) || row.dataset.q.split(' ').pop();
      if (k === 'menu') { const m = b.nextElementSibling, open = m.hidden; closeMenus(); m.hidden = !open; b.setAttribute('aria-expanded', String(open)); m.querySelector('.tm-b')?.focus(); return; }
      closeMenus();
      try {
        if (k === 'me') { location.href = '/admin/profile'; return; }
        if (k === 'edit') { edit(id); return; }
        if (k === 'resend') { await post(`/admin/team/${id}/resend`); say('#tmSaid', `Sent ${nm} a new invite.`); return; }
        if (k === 'copy') {
          const j = await post(`/admin/team/${id}/copy-link`);
          try { await navigator.clipboard.writeText(j.url); say('#tmSaid', `Copied the invite link for ${nm}. It works once.`); } catch { say('#tmSaid', `Copy did not work here. The link is ${j.url}`); }
          return;
        }
        if (k === 'off') { await act(`/admin/team/${id}/deactivate`); say('#tmSaid', `${nm} can no longer sign in.`, () => act(`/admin/team/${id}/reactivate`)); return; }
        if (k === 'on') { await act(`/admin/team/${id}/reactivate`); say('#tmSaid', `${nm} can sign in again.`, () => act(`/admin/team/${id}/deactivate`)); }
      } catch (err) { say('#tmSaid', err.message); }
    });

    // Work domain
    const dom = () => { $('#tmDomE').hidden = true; $('[data-domed]').hidden = false; };
    const setDomain = async v => {
      const was = T.domain;
      try {
        const j = await post('/admin/team/domain', { domain: v }); T.domain = j.domain; $('#tmDomV').textContent = j.domain; $('#tmDom').value = j.domain;
        say('#tmSaid', `Only Google accounts on ${j.domain} can be invited now.`, was ? () => setDomain(was) : null);
      } catch (err) { $('#tmDom').value = T.domain; say('#tmSaid', err.message); }
      dom();
    };
    document.addEventListener('click', e => {
      if (e.target.closest('[data-domed]')) { $('#tmDomE').hidden = false; e.target.closest('[data-domed]').hidden = true; $('#tmDom').focus(); $('#tmDom').select(); }
      else if (e.target.closest('[data-domok]')) setDomain($('#tmDom').value);
      else if (e.target.closest('[data-domx]')) { $('#tmDom').value = T.domain; dom(); }
    });
    $('#tmDom').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); setDomain(e.target.value); } if (e.key === 'Escape') { e.preventDefault(); $('#tmDom').value = T.domain; dom(); } });

    // Invite sheet: email chips, paste a list, one role
    let chips = [];
    const chipDraw = () => {
      $$('.tm-chip', $('#tmChips')).forEach(c => c.remove());
      $('#tmChipIn').insertAdjacentHTML('beforebegin', chips.map((c, i) => `<span class="tm-chip"><span>${esc(c)}</span><button type="button" data-chip="${i}" aria-label="Remove ${esc(c)}">×</button></span>`).join(''));
      $('#tmSend').disabled = !chips.length || !T.domain; $('#tmSend').textContent = chips.length ? `Send ${chips.length} invite${chips.length > 1 ? 's' : ''}` : 'Send invites';
    };
    const chipAdd = raw => {
      const bad = [], dup = [], taken = new Set(Object.values(T.staff).map(s => s.email));
      for (const x of raw.split(/[\s,;]+/).map(v => v.trim().toLowerCase()).filter(Boolean)) {
        const m = /^[^@\s]+@([^@\s]+\.[^@\s]+)$/.exec(x);
        if (!m || m[1] !== T.domain) bad.push(x); else if (chips.includes(x) || taken.has(x)) dup.push(x); else chips.push(x);
      }
      const msg = [bad.length ? `Not added: ${bad.join(', ')}. Only ${T.domain || 'work domain'} addresses can join.` : '', dup.length ? `Already invited or on the team: ${dup.join(', ')}.` : ''].filter(Boolean).join(' ');
      $('#tmBad').textContent = msg; $('#tmBad').hidden = !msg; chipDraw();
    };
    document.addEventListener('click', e => { if (e.target.closest('[data-tminv]')) { chips = []; $('#tmChipIn').value = ''; $('#tmChipIn').placeholder = T.domain ? `name@${T.domain}` : ''; $('#tmBad').hidden = true; chipDraw(); $('#tmInv').showModal(); $('#tmChipIn').focus(); } });
    $('#tmChips').addEventListener('click', e => { const x = e.target.closest('[data-chip]'); if (x) { chips.splice(+x.dataset.chip, 1); chipDraw(); } $('#tmChipIn').focus(); });
    $('#tmChipIn').addEventListener('keydown', e => {
      const v = e.target.value;
      if (['Enter', ',', ' ', ';'].includes(e.key) || (e.key === 'Tab' && v.trim())) { e.preventDefault(); if (v.trim()) { chipAdd(v); e.target.value = ''; } return; }
      if (e.key === 'Backspace' && !v && chips.length) { chips.pop(); chipDraw(); }
    });
    $('#tmChipIn').addEventListener('paste', e => { e.preventDefault(); chipAdd(e.target.value + ' ' + e.clipboardData.getData('text')); e.target.value = ''; });
    $('#tmChipIn').addEventListener('blur', e => { if (e.target.value.trim()) { chipAdd(e.target.value); e.target.value = ''; } });
    $('#tmInvF').addEventListener('submit', async e => {
      e.preventDefault(); if ($('#tmChipIn').value.trim()) { chipAdd($('#tmChipIn').value); $('#tmChipIn').value = ''; }
      if (!chips.length) return;
      $('#tmSend').disabled = true;
      try {
        const j = await post('/admin/team/invite', { emails: chips, role: $('#tmInvF').role.value });
        const skipped = j.skipped.map(s => `${s.email} (${s.why})`).join(', ');
        sessionStorage.setItem('cxFlash', `Invited ${j.invited} ${j.invited === 1 ? 'person' : 'people'}. They get an email to join with Google.${skipped ? ' Not invited: ' + skipped : ''}`);
        location.reload();
      } catch (err) { $('#tmBad').textContent = err.message; $('#tmBad').hidden = false; chipDraw(); }
    });

    // Edit access: a role sets the toggles, and a mix that matches no role is Custom.
    let editId = '', ep = null;
    const roleOf = p => Object.keys(T.presets).find(r => JSON.stringify(T.presets[r]) === JSON.stringify(p)) || 'custom';
    const sh = (a, k) => `<input class="sw" type="checkbox" data-p="${a}.${k}" aria-label="${a} ${k === 'v' ? 'view' : 'edit'}"${ep.areas[a][k] ? ' checked' : ''}>`;
    const editDraw = () => {
      const r = roleOf(ep), names = Object.keys(T.labels).filter(k => k !== 'owner' || T.owner);
      $('#tmEdR').innerHTML = `<div class="tm-pills">${[...names, ...(r === 'custom' ? ['custom'] : [])].map(x => `<button type="button" class="tm-pill${x === r ? ' on' : ''}" data-role="${x}" aria-pressed="${x === r}">${esc(roleName(x))}</button>`).join('')}</div><p class="tm-rl">${r === 'custom' ? 'Your own mix of the toggles below.' : esc(T.roles[r])}</p>`;
      $('#tmEdG').innerHTML = '<div class="tm-gh"><span>Area</span><span>View</span><span>Edit</span><span>Record payouts</span></div>' + T.areas.map(([a, l]) => `<div class="tm-gr"><span>${esc(l)}</span>${sh(a, 'v')}${sh(a, 'e')}${a === 'payouts' ? `<span class="tm-rec"><input class="sw" type="checkbox" data-p="rec" aria-label="Record payouts"${ep.rec ? ' checked' : ''}><i class="pd" aria-hidden="true"></i></span>` : '<span></span>'}</div>`).join('');
    };
    function edit(id) {
      const s = T.staff[id]; editId = id; ep = JSON.parse(JSON.stringify(s.perms));
      $('#tmEdT').textContent = s.name || s.email; $('#tmEdS').textContent = s.status === 'invited' ? 'Invited, not joined yet' : s.email; editDraw(); $('#tmEd').showModal();
    }
    $('#tmEdR').addEventListener('click', e => { const b = e.target.closest('[data-role]'); if (b && b.dataset.role !== 'custom') { ep = JSON.parse(JSON.stringify(T.presets[b.dataset.role])); editDraw(); } });
    $('#tmEdG').addEventListener('change', e => {
      const [a, k] = e.target.dataset.p.split('.'), on = e.target.checked;
      if (a === 'rec') { ep.rec = on; if (on) ep.areas.payouts.v = true; }
      else { ep.areas[a][k] = on; if (k === 'e' && on) ep.areas[a].v = true; if (k === 'v' && !on) { ep.areas[a].e = false; if (a === 'payouts') ep.rec = false; } }
      editDraw(); $(`#tmEdG [data-p="${e.target.dataset.p}"]`)?.focus();
    });
    $('#tmEdF').addEventListener('submit', async e => {
      e.preventDefault(); const s = T.staff[editId], was = { role: s.role, perms: s.perms };
      try {
        const j = await act(`/admin/team/${editId}/role`, { role: roleOf(ep), perms: ep });
        s.role = j.role; s.perms = ep; $('#tmEd').close();
        say('#tmSaid', `${s.name || s.email} is now ${j.role === 'custom' ? 'on custom access' : roleName(j.role)}.`, async () => { await act(`/admin/team/${editId}/role`, { role: was.role, perms: was.perms }); s.role = was.role; s.perms = was.perms; });
      } catch (err) { say('#tmSaid', err.message); $('#tmEd').close(); }
    });
    show();
  }

  // ---------- Profile photo preview (My profile and the join step) ----------
  const file = $('#pfFile');
  if (file) file.addEventListener('change', () => {
    const f = file.files[0], note = $('#pfNote'); if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 5e6) { note.textContent = 'Use a JPG, PNG or WebP under 5 MB.'; file.value = ''; return; }
    const r = new FileReader(); r.onload = () => { const im = $('#pfImg'); im.style.backgroundImage = `url(${r.result})`; im.textContent = ''; note.textContent = 'Looks good. Save to keep it.'; }; r.readAsDataURL(f);
  });

  window.cxAdmin = { $, $$, esc, data, post, say };
})();
