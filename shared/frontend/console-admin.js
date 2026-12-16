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

  // ---------- Workflows ----------
  const W = $('#s-workflows') && data('cx-wf');
  if (W) {
    // Switches, on the list and in the builder. A workflow that messages people asks once before it goes live.
    document.addEventListener('change', async e => {
      const sw = e.target.closest('[data-wfsw]'); if (!sw) return;
      const id = sw.dataset.wfsw, name = sw.dataset.name, want = sw.checked;
      const apply = on => { if (W.def && String(W.id) === String(id)) W.status = on ? 'published' : 'paused'; sw.checked = on; sw.setAttribute('aria-checked', String(on)); sw.closest('.wf-r')?.classList.toggle('off', !on); if ($('#wfOnT')) $('#wfOnT').textContent = on ? 'On' : 'Off'; };
      const send = async confirm => {
        try {
          await post('/admin/workflows/' + id + '/toggle', { on: want ? 'on' : 'off', confirm: confirm ? 'on' : '' });
          apply(want);
          say('#wfSaid', want ? '"' + name + '" is on. It runs from the next trigger.' : '"' + name + '" is off. Nothing new runs until you switch it back.',
            async () => { await post('/admin/workflows/' + id + '/toggle', { on: want ? 'off' : 'on', confirm: 'on' }); apply(!want); });
        } catch (err) { apply(!want); say('#wfSaid', err.message); }
      };
      if (want && sw.dataset.sends === '1') { sw.checked = false; say('#wfSaid', '"' + name + '" sends messages to people. Turn it on?', () => send(true), 'Turn on'); return; }
      send(false);
    });

    if (W.list) {
      document.addEventListener('click', async e => {
        const r = e.target.closest('.wf-r[data-href]'); if (r && !e.target.closest('.sw')) { location.href = r.dataset.href; return; }
        if (e.target.closest('#wfNew')) { $('#wfTpl').showModal(); return; }
        const t = e.target.closest('[data-tpl]'); if (!t) return;
        t.disabled = true;
        try { const j = await post('/admin/workflows/new', { template: t.dataset.tpl }); location.href = j.url; } catch (err) { t.disabled = false; $('#wfTpl').close(); say('#wfSaid', err.message); }
      });
    }

    if (W.def) {
      const def = W.def; let sel = 'trigger', menu = -1, saveT = 0, errs = [], dirtyPub = !!W.unpublished && W.status !== 'draft', ran = null, tr = '';
      def.settings = def.settings || {}; def.steps = def.steps || {};
      const EDIT = W.editable, tmpl = ch => W.templates.filter(t => t.channel === ch);
      const chain = () => { const out = []; let at = def.start, n = 0; while (at && def.steps[at] && n++ < 60) { out.push(def.steps[at]); at = def.steps[at].next; } return out; };
      const nameOf = st => st.name || W.labels[st.type] || st.type;
      const trigName = () => (W.triggers.find(t => t[0] === def.trigger.type) || [0, 'Not set'])[1];
      const sub = st => {
        const c = st.config || {};
        if (st.type === 'wait') return c.kind === 'duration' ? c.amount + ' ' + c.unit : c.kind === 'until_workshop' ? 'Until the workshop' : 'Until a date';
        if (st.type === 'send_email' || st.type === 'send_sms') return (W.templates.find(t => t.id === String(c.template_id)) || {}).name || 'Pick a message';
        if (st.type === 'notify_owner') return c.text || '';
        if (st.type === 'add_tag' || st.type === 'remove_tag') return c.tag || 'Set a tag';
        return st.type === 'notify_creator' ? String(c.topic || '').replace(/_/g, ' ') : '';
      };
      // Autosave of the draft. A published workflow keeps running its published version until Publish changes.
      const save = () => {
        clearTimeout(saveT);
        saveT = setTimeout(async () => {
          try { const j = await post('/admin/workflows/' + W.id + '/save', { def }); errs = j.errors || []; if (W.status !== 'draft') dirtyPub = true; draw(); } catch (err) { say('#wfSaid', err.message); }
        }, 600);
      };
      const link = (a, b) => { if (a === 'start') def.start = b; else def.steps[a].next = b; };
      const prevOf = id => def.start === id ? 'start' : Object.keys(def.steps).find(k => def.steps[k].next === id);
      const uid = () => 's' + Math.random().toString(36).slice(2, 8);
      const DEF = { wait: () => ({ kind: 'duration', amount: 1, unit: 'days' }), send_email: () => ({ template_id: '' }), send_sms: () => ({ template_id: '' }),
        notify_creator: () => ({ topic: 'welcome', channels: ['in_app'], templates: {} }), notify_owner: () => ({ text: 'Something happened.', email: false }), add_tag: () => ({ tag: '' }), remove_tag: () => ({ tag: '' }) };
      const line = i => '<div class="wf-l"><button class="wf-plus" type="button" data-wfadd="' + i + '" aria-label="Add a step here">+</button></div>'
        + (menu === i ? '<div class="wf-menu">' + Object.entries(EDIT).map(([k, l]) => '<button class="wf-c" type="button" data-wfpick="' + k + '">' + esc(l) + '</button>').join('') + '</div>' : '');
      const node = (st, i) => {
        const bad = errs.find(x => x.step === st.id);
        return '<button class="wf-n' + (sel === st.id ? ' sel' : '') + (ran === st.id ? ' run' : '') + '" type="button" data-wfn="' + esc(st.id) + '"><span class="wf-i">' + (i + 1) + '</span><span class="wf-nt"><small>'
          + esc([st.name && W.labels[st.type], sub(st)].filter(Boolean).join(' · ')) + '</small><b>' + esc(nameOf(st)) + '</b></span></button>' + (bad ? '<p class="wf-hint">' + esc(bad.msg) + '</p>' : '');
      };
      // The message is written right here. Blank means a new one, saved once it has a subject and body; a system message is read only.
      const tplF = (ch, c, tags) => {
        const t = W.templates.find(x => x.id === String(c.template_id)) || {}, lk = t.locked ? ' disabled' : '';
        return '<label class="v-fld"><span>Message</span><select data-wff="template_id"><option value="">New message</option>' + tmpl(ch).map(x => '<option value="' + x.id + '"' + (String(c.template_id) === x.id ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</select></label>'
          + (ch === 'email' ? '<label class="v-fld"><span>Subject</span><input data-wfm="subject" maxlength="200" value="' + esc(t.subject || '') + '"' + lk + '></label>' : '')
          + '<label class="v-fld"><span>' + (ch === 'email' ? 'Body' : 'Text') + '</span><textarea class="wf-body" data-wfm="body" rows="8" maxlength="10000"' + lk + '>' + esc(t.body || '') + '</textarea></label>' + (t.locked ? '' : tags);
      };
      let msgT = 0, lastF = null;
      const saveMsg = () => {
        clearTimeout(msgT);
        const st = def.steps[sel], c = st.config, ch = st.type === 'send_sms' ? 'sms' : 'email', subj = $('#wfP [data-wfm="subject"]'), body = $('#wfP [data-wfm="body"]');
        const v = { subject: subj ? subj.value : '', body: body ? body.value : '' };
        if (!v.body.trim() || (ch === 'email' && !v.subject.trim())) return;
        msgT = setTimeout(async () => {
          const t = W.templates.find(x => x.id === String(c.template_id)), name = t ? t.name : (st.name || ($('#wfT') ? $('#wfT').textContent : '') || W.labels[st.type]).slice(0, 80);
          try {
            const j = await post('/admin/workflows/message', { id: t ? t.id : '', channel: ch, name, ...v });
            if (t) Object.assign(t, v); else { W.templates.push({ id: j.id, name, channel: ch, locked: false, ...v }); c.template_id = j.id; save(); }
            const nb = $('[data-wfn="' + st.id + '"]'); if (nb) nb.outerHTML = node(st, chain().indexOf(st));
            const o = $('#wfP select[data-wff="template_id"]'); if (o && !t && sel === st.id) o.outerHTML = tplF(ch, c, '').match(/<select[\s\S]*?<\/select>/)[0];
          } catch (err) { say('#wfSaid', err.message); }
        }, 700);
      };
      const BRANCHED = W.branched ? '<p class="wf-hint">This workflow has branches or jumps. Open the full builder to change them.</p>' : '';
      const panel = () => {
        const st = def.steps[sel];
        if (sel === 'trigger') return '<h3>Trigger</h3><label class="v-fld"><span>Starts when</span><select data-wft>' + W.triggers.map(t => '<option value="' + t[0] + '"' + (t[0] === def.trigger.type ? ' selected' : '') + '>' + esc(t[1]) + '</option>').join('') + '</select></label><p class="wf-hint">Changing the trigger clears its filters. Add filters in the full builder.</p>' + BRANCHED;
        if (!st) return (tr ? '' : '<h3>Pick a step to edit it</h3>') + BRANCHED + tr;
        const c = st.config || {}, tags = '<div class="wf-tags">' + W.merge.map(m => '<button type="button" data-wftag="{{' + m + '}}">{{' + m + '}}</button>').join('') + '</div>';
        const head = '<p class="v-k">Step ' + (chain().indexOf(st) + 1) + (st.name ? ' · ' + esc(W.labels[st.type] || st.type) : '') + '</p><h3>' + esc(nameOf(st)) + '</h3>';
        if (!EDIT[st.type]) return head + '<p class="wf-hint">This step is edited in the full builder.</p><a class="kb kb-g" href="/admin/workflows?id=' + W.id + '&view=classic">Open the full builder</a>';
        const tag = '<label class="v-fld"><span>Tag</span><input data-wff="tag" maxlength="40" value="' + esc(c.tag) + '"></label>';
        const f = {
          wait: '<div class="wf-row2"><label class="v-fld"><span>Wait</span><input data-wff="amount" type="number" min="1" value="' + esc(c.amount) + '"></label><label class="v-fld"><span>Unit</span><select data-wff="unit">' + ['minutes', 'hours', 'days'].map(u => '<option' + (u === c.unit ? ' selected' : '') + '>' + u + '</option>').join('') + '</select></label></div>' + (c.kind !== 'duration' ? '<p class="wf-hint">This wait runs to a date or the workshop. Change it in the full builder.</p>' : ''),
          send_email: tplF('email', c, tags), send_sms: tplF('sms', c, tags),
          notify_owner: '<label class="v-fld"><span>Message</span><textarea data-wff="text" rows="3" maxlength="300">' + esc(c.text) + '</textarea></label>' + tags + '<label class="wf-check"><input type="checkbox" data-wff="email"' + (c.email ? ' checked' : '') + '> Also email me</label>',
          notify_creator: '<label class="v-fld"><span>About</span><select data-wff="topic">' + W.topics.map(t => '<option value="' + t + '"' + (t === c.topic ? ' selected' : '') + '>' + esc(t.replace(/_/g, ' ')) + '</option>').join('') + '</select></label><p class="wf-hint">Sent in the creator app. For email or SMS, use the full builder.</p>',
          add_tag: tag, remove_tag: tag }[st.type];
        return head + '<label class="v-fld"><span>Name, optional</span><input data-wff="name" maxlength="80" value="' + esc(st.name || '') + '" placeholder="' + esc(W.labels[st.type]) + '"></label>' + f + '<div class="v-acts"><button class="kb kb-t" type="button" data-wfdel>Delete step</button></div>';
      };
      function draw() {
        const steps = chain(), trig = '<button class="wf-n trg' + (sel === 'trigger' ? ' sel' : '') + '" type="button" data-wfn="trigger"><span class="wf-i">When</span><span class="wf-nt"><b>' + esc(trigName()) + '</b></span></button>';
        $('#wfFlow').innerHTML = trig + steps.map((st, i) => line(i) + node(st, i)).join('') + line(steps.length) + (dirtyPub ? '<button class="kb kb-p" type="button" data-wfpub>Publish changes</button>' : '');
        // Keep the panel while someone is typing a message in it, so an autosave never takes their cursor.
        if (!(document.activeElement && document.activeElement.closest('#wfP [data-wfm]'))) $('#wfP').innerHTML = panel();
      }
      document.addEventListener('click', async e => {
        if (!e.target.closest('#s-workflows')) return;
        const tb = e.target.closest('[data-wftab]');
        if (tb) { e.preventDefault(); $('#wfFlowV').hidden = tb.dataset.wftab !== 'flow'; $('#wfHistV').hidden = tb.dataset.wftab !== 'hist'; $$('[data-wftab]').forEach(a => a.classList.toggle('on', a === tb)); return; }
        const n = e.target.closest('[data-wfn]'); if (n) { sel = n.dataset.wfn; menu = -1; draw(); return; }
        const a = e.target.closest('[data-wfadd]'); if (a) { menu = menu === +a.dataset.wfadd ? -1 : +a.dataset.wfadd; draw(); return; }
        const pk = e.target.closest('[data-wfpick]');
        if (pk) {
          const steps = chain(), at = menu, id = uid(), prev = at === 0 ? 'start' : steps[at - 1].id, nxt = at === 0 ? def.start : steps[at - 1].next;
          def.steps[id] = { id, type: pk.dataset.wfpick, config: DEF[pk.dataset.wfpick](), next: nxt || null }; link(prev, id); sel = id; menu = -1; draw(); save(); return;
        }
        if (e.target.closest('[data-wfdel]')) {
          const st = def.steps[sel], prev = prevOf(sel);
          link(prev, st.next || null); delete def.steps[sel]; sel = 'trigger'; draw(); save();
          say('#wfSaid', 'Deleted "' + nameOf(st) + '".', async () => { st.next = (prev === 'start' ? def.start : def.steps[prev].next) || null; def.steps[st.id] = st; link(prev, st.id); draw(); save(); });
          return;
        }
        const tg = e.target.closest('[data-wftag]');
        if (tg) { const f = lastF && lastF.isConnected && !lastF.disabled ? lastF : $('#wfP [data-wff="text"], #wfP [data-wfm="body"]'); if (!f) return; const p = f.selectionStart ?? f.value.length; f.value = f.value.slice(0, p) + tg.dataset.wftag + f.value.slice(f.selectionEnd ?? p); f.focus(); f.dispatchEvent(new Event('input', { bubbles: true })); return; }
        if (e.target.closest('[data-wfpub]')) {
          try { await post('/admin/workflows/' + W.id + '/toggle', { on: 'on', publish: 'on', confirm: 'on' }); dirtyPub = false; draw(); say('#wfSaid', 'Changes are live. New runs use them.'); } catch (err) { say('#wfSaid', err.message); }
          return;
        }
        const t = e.target.closest('[data-wftest]');
        if (t) {
          t.disabled = true; sel = null;
          try {
            const j = await post('/admin/workflows/' + W.id + '/test'), ms = matchMedia('(prefers-reduced-motion:reduce)').matches ? 60 : 420;
            for (const x of j.trail) { ran = x.step; draw(); await new Promise(r => setTimeout(r, ms)); }
            ran = null; tr = '<p class="v-k">Test run</p>' + j.trail.map(x => '<p class="wf-hint">' + esc(x.label) + ': ' + esc(x.say) + '</p>').join(''); draw();
            say('#wfSaid', 'Test run finished. ' + j.trail.length + ' steps ran on a real contact. Nothing was sent.');
          } catch (err) { ran = null; draw(); say('#wfSaid', err.message); }
          t.disabled = false;
        }
      });
      document.addEventListener('focusin', e => { if (e.target.closest('#wfP [data-wfm], #wfP [data-wff="text"]')) lastF = e.target; });
      document.addEventListener('input', e => {
        if (e.target.closest('#wfP [data-wfm]') && def.steps[sel]) { saveMsg(); return; }
        const f = e.target.closest('#wfP [data-wff]'); if (!f || !def.steps[sel]) return;
        const st = def.steps[sel], k = f.dataset.wff; st.config = st.config || {};
        const v = f.type === 'checkbox' ? f.checked : f.type === 'number' ? +f.value : f.value;
        if (k === 'name') { if (v) st.name = v; else delete st.name; } else st.config[k] = v;
        const nb = $('[data-wfn="' + sel + '"]'); if (nb) nb.outerHTML = node(st, chain().indexOf(st)); save();
      });
      document.addEventListener('change', e => {
        const t = e.target.closest('#wfP [data-wft]'); if (t) { def.trigger = { type: t.value, filters: {} }; draw(); save(); return; }
        if (e.target.closest('#wfP select[data-wff]')) { def.steps[sel].config[e.target.dataset.wff] = e.target.value; draw(); save(); }
      });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && !document.querySelector('dialog[open]') && (sel || menu >= 0)) { sel = null; menu = -1; draw(); } });
      draw();
    }
  }

  window.cxAdmin = { $, $$, esc, data, post, say };
})();
