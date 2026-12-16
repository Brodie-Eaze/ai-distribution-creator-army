// Creator-only behaviour. console.js does the rest (copy, popovers, palette, sheets, countdowns, the chart tooltip), same as the owner console.
// The CSP allows no inline script or style, so widths and positions arrive as data-w / data-l and are applied here.
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const store = { get: k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
  const typing = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || document.querySelector('dialog[open]');
  const money = c => '$' + (c / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  $$('[data-w]').forEach(el => { el.style.width = el.dataset.w + '%'; });

  // Kit tiles: a reel plays while the pointer is on it, then rests on its first frame.
  $$('.kgrid').forEach(grid => {
    grid.addEventListener('mouseover', e => { const v = e.target.closest('.kt')?.querySelector('video.kt-v'); if (v && v.paused) v.play().catch(() => {}); });
    grid.addEventListener('mouseout', e => { const t = e.target.closest('.kt'); if (t && !t.contains(e.relatedTarget)) t.querySelector('video.kt-v')?.pause(); });
  });

  // Content kit: filter and search the tiles on the page.
  const grid = $('#kgrid'), q = $('#kq'); if (grid && q) {
    let kind = 'all'; const none = $('#knone');
    const filter = () => { const t = q.value.trim().toLowerCase(); let n = 0; $$('[data-q]', grid).forEach(el => { const ok = (kind === 'all' || el.dataset.k === kind) && el.dataset.q.includes(t); el.hidden = !ok; if (ok) n++; }); none.hidden = n > 0; };
    $('#kfil').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; kind = b.dataset.k; $$('#kfil button').forEach(x => x.classList.toggle('on', x === b)); filter(); });
    q.addEventListener('input', filter);
    addEventListener('keydown', e => { if (e.key === '/' && !typing() && !e.metaKey) { e.preventDefault(); q.focus(); } });
  }

  // For you: a script one shot at a time, or the whole of it.
  $$('[data-whole]').forEach(b => b.addEventListener('click', () => { const on = b.closest('[data-script]').classList.toggle('whole'); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? 'One shot at a time' : 'Whole script'; }));

  // A kit piece opens over the page on a wide screen, from its own page, so both always say the same. On a phone the link opens that page.
  const KIT = /\/hub\/content\/\d+$/; let peek, list = [], at = 0;
  const show = async () => {
    const href = list[at].href; let cd;
    try { const r = await fetch(href, { headers: { Accept: 'text/html' } }); if (!r.ok) throw 0; cd = new DOMParser().parseFromString(await r.text(), 'text/html').querySelector('#s-item .cd'); if (!cd) throw 0; } catch { location.href = href; return; }
    if (href !== list[at].href) return;
    $('.px-b', peek).replaceChildren(document.importNode(cd, true)); const h = $('.px-b h1', peek); h.id = 'px-h'; h.tabIndex = -1;
    $('.px-c', peek).textContent = `${at + 1} of ${list.length}`; $$('[data-px]', peek).forEach(b => { b.hidden = list.length < 2; });
    if (!peek.open) { peek.showModal(); if (!history.state?.peek) history.pushState({ ...history.state, peek: 1 }, ''); } $('.px-b', peek).scrollTop = 0; h.focus({ preventScroll: true });
  };
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href]'); if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button || !KIT.test(new URL(a.href).pathname) || !a.closest('.kt,.cd-m') || a.closest('.px') || !matchMedia('(min-width:901px)').matches) return;
    e.preventDefault();
    if (!peek) {
      peek = document.createElement('dialog'); peek.className = 'px'; peek.setAttribute('aria-labelledby', 'px-h');
      peek.innerHTML = '<header><span class="px-c"></span><button type="button" data-px="-1">Back</button><button type="button" data-px="1">Next</button><button type="button" data-close>Close</button></header><div class="px-b"></div>'; document.body.append(peek);
      const step = d => { at = (at + d + list.length) % list.length; void show(); };
      peek.addEventListener('click', ev => { const b = ev.target.closest('[data-px]'); if (b) step(+b.dataset.px); else if (ev.target === peek) peek.close(); });
      peek.addEventListener('keydown', ev => { if (/^Arrow(Left|Right)$/.test(ev.key) && !ev.target.closest('select,input,textarea,video')) { ev.preventDefault(); step(ev.key === 'ArrowRight' ? 1 : -1); } });
      peek.addEventListener('close', () => { if (peek.open) return; if (history.state?.peek) history.back(); $('.px-b', peek).replaceChildren(); list[at].isConnected && list[at].focus(); });
    }
    const near = a.closest('.kx-rail,.kgrid'); list = near ? $$('a[href]', near).filter(x => KIT.test(new URL(x.href).pathname) && x.offsetParent) : [a]; at = Math.max(0, list.indexOf(a)); void show();
  });
  // Back closes the piece and leaves the page as it was. Back from a page opened inside the piece passes through it.
  addEventListener('popstate', () => { if (peek?.open && !history.state?.peek) peek.close(); });
  if (history.state?.peek) history.back();

  // ---- The upload sheet. Files go up one at a time from the moment they are picked, so the wait happens while the caption is written.
  // Nothing reaches the team until Send. What is here survives a reload of the tab: names and words only, the files are on the server.
  const sx = $('#send'); if (sx) {
    const form = $('form', sx), f = Object.fromEntries(['csrf', 'item', 'platform', 'caption', 'note', 'each'].map(k => [k, $(`[name=${k}]`, form)])), pick = $('input[type=file]', sx), drop = $('.sx-drop', sx), view = $('.sx-view', sx), bar = $('.sx-bar', sx), strip = $('.sx-th', sx), tools = $('.sx-tools', sx), said = $('.sx-s', sx), go = $('button[type=submit]', sx), again = $('[data-sx=retry]', sx);
    const MOST = +sx.dataset.most, MAX = 100 * 1024 * 1024, KEY = 'sx', KIND = { mp4: 'video', mov: 'video', m4v: 'video', png: 'image', jpg: 'image', jpeg: 'image', webp: 'image' };
    let files = [], cur = 0, now = null, want = false, sent = false, from = '', msg = '', done = 0;
    // Separate posts: each file is a post with its own words. Only for work that is not a piece on the plan, which is one post.
    const each = () => f.each.checked && !f.item.value;
    const box = { get: () => { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; } }, set: v => { try { v ? sessionStorage.setItem(KEY, JSON.stringify(v)) : sessionStorage.removeItem(KEY); } catch { /* private mode */ } } };
    const save = () => { if (!sent) box.set(files.length || f.caption.value || f.note.value ? { files: files.filter(x => x.name).map(x => ({ name: x.name, kind: x.kind, old: x.old, caption: x.caption })), each: f.each.checked, caption: f.caption.value, note: f.note.value, item: f.item.value, platform: f.platform.value, from } : null); };
    const kindOf = x => /^video\//.test(x.type) ? 'video' : /^image\//.test(x.type) ? 'image' : KIND[x.name.split('.').pop().toLowerCase()] || '';
    const el = (x, cls) => { const m = document.createElement(x.kind === 'video' ? 'video' : 'img'); m.className = cls; m.src = x.url || '/drafts/' + x.name; if (x.kind === 'video') { m.muted = true; m.playsInline = true; m.preload = 'metadata'; } else m.alt = ''; return m; };
    const post = (path, body) => fetch(path, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ csrf: f.csrf.value, ...body }), signal: AbortSignal.timeout(30000) });
    // Words for the footer. Percentages go on the bars, so a screen reader hears each change of state once.
    const draw = () => {
      const x = files[cur], bad = files.filter(i => i.state === 'fail'), left = files.filter(i => i.state !== 'up' && i.state !== 'fail').length;
      drop.hidden = files.length > 0; view.hidden = bar.hidden = !files.length; tools.hidden = !files.length; $('[data-sx=add]', sx).hidden = files.length >= MOST;
      if (view.dataset.id !== String(x?.id ?? '')) { view.dataset.id = x?.id ?? ''; view.replaceChildren(); if (x) { const m = el(x, 'sx-v'); if (x.kind === 'video') m.controls = true; else m.alt = `File ${cur + 1}`; m.addEventListener('error', () => { const p = document.createElement('p'); p.textContent = 'This browser cannot show a preview. The file is fine to send.'; m.replaceWith(p); }); view.append(m); } }
      const keep = document.activeElement?.closest?.('.sx-th button') ? document.activeElement.dataset.id : '';
      while (strip.children.length > files.length) strip.lastChild.remove();
      files.forEach((i, n) => {
        let li = strip.children[n]; if (!li || li.dataset.id !== String(i.id)) { const fresh = document.createElement('li'); fresh.dataset.id = i.id; const b = document.createElement('button'); b.type = 'button'; b.dataset.id = i.id; b.append(el(i, ''), document.createElement('i')); fresh.append(b); li ? li.replaceWith(fresh) : strip.append(fresh); li = fresh; }
        const b = li.firstChild; b.classList.toggle('on', n === cur); b.classList.toggle('bad', i.state === 'fail'); b.setAttribute('aria-current', String(n === cur)); b.setAttribute('aria-label', `${i.kind === 'video' ? 'Video' : 'Image'} ${n + 1} of ${files.length}, ${{ up: 'uploaded', fail: 'did not upload', go: 'uploading', wait: 'waiting' }[i.state]}`);
        b.lastChild.style.width = i.state === 'up' ? '0' : (i.pct || 0) + '%';
      });
      if (keep) $(`.sx-th button[data-id="${keep}"]`, sx)?.focus();
      $('[data-sx=left]', sx).disabled = cur < 1; $('[data-sx=right]', sx).disabled = cur > files.length - 2; $('[data-sx=left]', sx).hidden = $('[data-sx=right]', sx).hidden = files.length < 2;
      again.hidden = !bad.length; const line = msg || (bad.length ? bad[0].err : !files.length ? '' : left ? `Uploading ${files.length - left + 1} of ${files.length}` : 'Uploaded. Only you can see this until you send it.'); if (said.textContent !== line) said.textContent = line;
      go.disabled = want; go.textContent = want ? left ? 'Sending when uploaded' : 'Sending' : 'Send for approval';
      $('.sx-each', sx).hidden = !!f.item.value || (files.length < 2 && !each()); $('[data-cap]', sx).textContent = each() && files.length > 1 ? `Caption for post ${cur + 1} of ${files.length}` : 'Caption';
      if (each() && x && f.caption.dataset.id !== String(x.id)) { f.caption.dataset.id = x.id; f.caption.value = x.caption || ''; }
      if (!want && each() && files.length > 1) go.textContent = `Send ${files.length} posts`;
      const top = $('.sx-open'); if (top) top.textContent = files.length ? 'Finish upload' : 'Upload';
    };
    const fail = (x, t) => { x.state = 'fail'; x.err = t; want = false; now = null; draw(); pump(); };
    function pump() {
      if (now) return; const x = files.find(i => i.state === 'wait');
      if (!x) { if (want && !files.some(i => i.state === 'fail')) void send(); return; }
      x.state = 'go'; now = x; draw(); const q = x.xhr = new XMLHttpRequest(), body = new FormData(); body.append('csrf', f.csrf.value); body.append('media', x.file);
      const later = (t, most = 4) => { if (!files.includes(x)) return; x.tries = (x.tries || 0) + 1; x.pct = 0; if (x.tries > most) { x.tries = 0; return fail(x, t); } setTimeout(() => { if (files.includes(x)) { x.state = 'wait'; now = null; pump(); } }, [1000, 2000, 4000, 8000][Math.min(x.tries, 4) - 1]); };
      q.upload.onprogress = p => { if (p.lengthComputable) { x.pct = p.loaded / p.total * 100; const b = $(`.sx-th button[data-id="${x.id}"] i`, sx); if (b) b.style.width = x.pct + '%'; } };
      q.onload = () => {
        if (!files.includes(x)) return; let j = {}; try { j = JSON.parse(q.responseText); } catch { /* not ours */ }
        if (q.status === 200 && j.name) {
          if (files.some(i => i !== x && i.name === j.name)) { msg = 'That file is already here.'; files.splice(files.indexOf(x), 1); cur = Math.min(cur, files.length - 1); } else Object.assign(x, { state: 'up', name: j.name, kind: j.kind, file: null });
          now = null; save(); draw(); pump(); return;
        }
        if ([409, 502, 503, 504].includes(q.status)) return later(j.error || 'That did not upload. Try again.', q.status === 503 ? 20 : 4);
        fail(x, q.status === 401 ? 'You are signed out. Sign in again in another tab, then try again.' : j.error || 'That did not upload. Try again.');
      };
      q.onerror = q.ontimeout = () => later('The connection dropped. Try again when you are back online.');
      q.open('POST', '/hub/media'); q.setRequestHeader('Accept', 'application/json'); q.send(body);
    }
    let ids = 0;
    const add = picked => {
      msg = ''; const was = files.length; if (files.length && files.every(x => x.old) && from) { files = []; cur = 0; }
      for (const file of picked) {
        if (files.length >= MOST) { msg = `Up to ${MOST} files in one post. The rest were left out.`; break; }
        const kind = kindOf(file), x = { id: ++ids, file, kind: kind || 'image', url: URL.createObjectURL(file), state: 'wait' };
        if (!kind) { msg = `${file.name} is not a video or a photo.`; continue; }
        if (file.size > MAX) { msg = `${file.name} is ${Math.ceil(file.size / 1048576)} MB. Files can be up to 100 MB.`; continue; }
        files.push(x);
      }
      if (files.length > was) cur = was && files[was] ? was : 0; from = ''; draw(); pump(); if (files.length) (f.caption.value ? go : f.caption).focus({ preventScroll: true });
    };
    const drops = x => { x.xhr?.abort(); if (x.url) URL.revokeObjectURL(x.url); if (now === x) now = null; if (x.name && !x.old) void post('/hub/media/remove', { name: x.name }).catch(() => {}); };
    // Choosing a piece brings its changes, its last caption and its last files, unless the creator has already put in their own.
    let typed = false;
    const aim = () => {
      const o = f.item.selectedOptions[0], v = f.item.value; $('[data-new]', sx).hidden = !!v; $$('fieldset[data-for]', sx).forEach(x => { x.hidden = x.disabled = x.dataset.for !== v; });
      if (!typed) f.caption.value = o.dataset.caption || '';
      if (!files.length || (from && files.every(x => x.old))) { files = (o.dataset.files || '').split(',').filter(Boolean).map(name => ({ id: ++ids, name, kind: /\.(mp4|mov)$/.test(name) ? 'video' : 'image', state: 'up', old: true })); from = files.length ? v : ''; cur = 0; }
      msg = ''; draw();
    };
    async function send() {
      want = true; msg = ''; draw(); let r, j = {};
      // One post at a time. Each that lands leaves the sheet, so what is left here is exactly what was not sent. The server takes a repeat of the same file and words as the same post.
      while (each() && files.length) {
        const x = files[0]; r = j = null;
        try { r = await post('/hub/send', { item: '', platform: f.platform.value, caption: x.caption, note: f.note.value, media: [x.name] }); j = await r.json().catch(() => ({})); } catch { /* no answer */ }
        if (!r?.ok || !j?.id) break;
        done++; if (files.length < 2) break; files.shift(); cur = 0; save(); draw();
      }
      if (each()) j = j || {}; else
      try { r = await post('/hub/send', { item: f.item.value, platform: f.platform.value, caption: f.caption.value, note: f.note.value, media: files.map(x => x.name), ...Object.fromEntries($$('fieldset[data-for]:not(:disabled) input:checked', sx).map(x => [x.name, 'on'])) }); j = await r.json().catch(() => ({})); } catch { /* no answer */ }
      want = false; const many = each() && done > 1 ? `${done} posts sent for approval` : '';
      if (r?.ok && j.id) {
        sent = true; box.set(null); $('.sx-dm', sx).replaceChildren(el(files[0], '')); $('.sx-done a', sx).href = sx.dataset.plan + (many ? '' : '/' + j.id); if (many) $('.sx-done h2', sx).textContent = many; form.hidden = true; const d = $('.sx-done', sx); d.hidden = false; $('h2', d).focus(); files = []; const top = $('.sx-open'); if (top) top.textContent = 'Upload'; return;
      }
      if (r?.status === 410 && j.files) files.forEach(x => { if (j.files.includes(x.name)) { x.state = x.file ? 'wait' : 'fail'; x.err = 'This file is gone. Remove it and add it again.'; x.name = ''; } });
      msg = r ? r.status === 401 || r.status === 403 ? 'You are signed out. Sign in again in another tab, then press Send.' : j.error || 'That did not send. Nothing is lost. Press Send again.' : 'The connection dropped. Nothing is lost. Press Send again.'; if (done && each()) msg = `${done} sent, ${files.length} not sent. ${msg}`; draw(); pump();
    }
    form.addEventListener('submit', e => {
      e.preventDefault(); if (want) return; msg = ''; const tick = $('fieldset[data-for]:not(:disabled) input:not(:checked)', sx);
      if (!files.length) { msg = 'Add a video or a photo first.'; draw(); pick.focus(); return; }
      if (files.some(x => x.state === 'fail')) { draw(); again.hidden ? tools.querySelector('[data-sx=remove]').focus() : again.focus(); return; }
      if (tick) { msg = 'Tick each change once you have made it.'; draw(); tick.focus(); return; }
      if (each()) { const n = files.findIndex(x => !(x.caption || '').trim()); if (n >= 0) { cur = n; msg = `Write a caption for post ${n + 1}.`; draw(); f.caption.focus(); return; } } else if (!f.caption.value.trim()) { msg = 'Write a caption first.'; draw(); f.caption.focus(); return; }
      want = true; draw(); pump();
    });
    pick.addEventListener('change', () => { add([...pick.files]); pick.value = ''; });
    sx.addEventListener('dragover', e => { e.preventDefault(); sx.classList.add('over'); }); sx.addEventListener('dragleave', e => { if (!sx.contains(e.relatedTarget)) sx.classList.remove('over'); });
    sx.addEventListener('drop', e => { e.preventDefault(); sx.classList.remove('over'); if (!want) add([...e.dataTransfer.files]); });
    f.item.addEventListener('change', () => { aim(); save(); }); f.platform.addEventListener('change', save); form.addEventListener('input', e => { if (e.target === f.caption) { typed = !!f.caption.value; if (each() && files[cur]) files[cur].caption = f.caption.value; } if (e.target === f.each && files[cur]) { if (each()) { files[cur].caption ||= f.caption.value; delete f.caption.dataset.id; } else f.caption.value = files[cur].caption || f.caption.value; draw(); } if (msg && !want) { msg = ''; draw(); } save(); });
    const open = b => {
      if (b?.dataset.send) f.item.value = b.dataset.send; else if (b && b.hasAttribute('data-send') && b.getAttribute('data-send') === '' && !b.classList.contains('sx-open') && b.dataset.platform) f.item.value = '';
      if (b?.dataset.platform && [...f.platform.options].some(o => o.value === b.dataset.platform)) f.platform.value = b.dataset.platform;
      aim(); $('.px')?.close(); if (!sx.open) sx.showModal();
      // On a phone the library opens on the same tap, as it does in the apps creators already use.
      if (b && !files.length && matchMedia('(pointer:coarse)').matches) pick.click();
    };
    document.addEventListener('click', e => { const b = e.target.closest('[data-send]'); if (b) { e.preventDefault(); open(b); } });
    sx.addEventListener('click', e => {
      const t = e.target.closest('.sx-th button'); if (t) { cur = files.findIndex(x => String(x.id) === t.dataset.id); draw(); return; }
      const k = e.target.closest('[data-sx]')?.dataset.sx; if (!k) return;
      if (k === 'close') sx.close(); if (k === 'finish') location.reload(); if (want) return;
      if (k === 'add') pick.click();
      if (k === 'left' || k === 'right') { const to = cur + (k === 'left' ? -1 : 1); [files[cur], files[to]] = [files[to], files[cur]]; cur = to; from = ''; save(); draw(); if (e.target.disabled) $(`[data-sx=${k === 'left' ? 'right' : 'left'}]`, sx).focus(); }
      if (k === 'remove') { const [x] = files.splice(cur, 1); drops(x); cur = Math.max(0, Math.min(cur, files.length - 1)); from = ''; msg = ''; save(); draw(); pump(); if (files.length) e.target.focus(); else pick.focus(); }
      if (k === 'retry') { msg = ''; files.forEach(x => { if (x.state === 'fail' && x.file) { x.state = 'wait'; x.tries = 0; } }); draw(); pump(); }
    });
    sx.addEventListener('close', () => { $$('video', view).forEach(v => v.pause()); if (sent) location.reload(); });
    addEventListener('online', () => { if (files.some(x => x.state === 'fail' && x.file)) $('[data-sx=retry]', sx).click(); });
    addEventListener('beforeunload', e => { if (!sent && files.some(x => x.file)) e.preventDefault(); });
    document.addEventListener('submit', e => { if (/\/signout$/.test(e.target.action || '')) box.set(null); });
    const old = box.get(); if (old) { if ([...f.item.options].some(o => o.value === old.item)) f.item.value = old.item; f.platform.value = old.platform; files = old.files.map(x => ({ ...x, id: ++ids, state: 'up' })); from = old.from || ''; f.caption.value = old.caption; f.each.checked = !!old.each; typed = !!old.caption; f.note.value = old.note; $('[data-new]', sx).hidden = !!f.item.value; }
    draw(); if (location.hash === '#send') open(null);
  }

  // Celebrate: once per browser for each new commission. The amount counts up and the confetti is built here because inline styles are blocked.
  const cele = $('#cele'); if (cele && store.get('pxCele') !== cele.dataset.id) {
    cele.showModal(); store.set('pxCele', cele.dataset.id);
    const fig = $('.cfig', cele), to = +fig.dataset.to;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const t0 = performance.now(), step = t => { const k = Math.min(1, (t - t0) / 900); fig.textContent = money(Math.round(to * (1 - (1 - k) ** 3))); if (k < 1) requestAnimationFrame(step); else { fig.classList.add('land'); } }; requestAnimationFrame(step);
      const c = $('[data-conf]', cele); for (let i = 0; i < 40; i++) { const a = (i * 137.5) % 360 * Math.PI / 180, sp = 60 + (i * 53) % 150, el = document.createElement('span'); el.className = i % 3 === 0 ? 'cf1' : i % 4 === 0 ? 'cf2' : '';
        for (const [k, v] of Object.entries({ '--dx': Math.round(Math.cos(a) * sp * 1.6) + 'px', '--up': -Math.round(80 + Math.abs(Math.sin(a)) * sp) + 'px', '--dn': Math.round(260 + (i * 31) % 240) + 'px', '--rt': ((i * 97) % 720 - 360) + 'deg', '--dl': (.62 + (i % 6) * .025).toFixed(3) + 's' })) el.style.setProperty(k, v);
        el.style.background = i % 3 ? '#fff' : '#ff3d77'; c.append(el); }
    }
  }
})();
