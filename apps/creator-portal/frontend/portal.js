// Creator portal behaviour. The CSP allows no inline script or style, so positions arrive as data-l / data-w and are applied here.
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const store = { get: k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
  const data = JSON.parse($('#px-data')?.textContent || '{}');
  const typing = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || document.querySelector('dialog[open]');
  const money = c => '$' + (c / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  $$('[data-l]').forEach(el => { el.style.left = el.dataset.l + '%'; });
  $$('[data-w]').forEach(el => { el.style.width = el.dataset.w + '%'; });

  // Copy: the button says Copied for a moment, then goes back.
  const copy = async text => {
    try { await navigator.clipboard.writeText(text); return true; }
    catch { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); const ok = document.execCommand?.('copy'); t.remove(); return !!ok; }
  };
  const flip = el => { const t = el.matches('.plink') ? $('em', el) : el, was = t.textContent; if (el._t) return; el.classList.add('ok'); t.textContent = 'Copied'; el._t = setTimeout(() => { t.textContent = was; el.classList.remove('ok'); el._t = 0; }, 1500); };
  document.addEventListener('click', async e => {
    const cp = e.target.closest('[data-copy]');
    // Older pages point data-copy at the id of the element holding the text; newer ones carry the text itself.
    if (cp) { const src = document.getElementById(cp.dataset.copy); if (await copy(src ? (src.value ?? src.textContent).trim() : cp.dataset.copy)) flip(cp); else toast('Copy is blocked here. Select the text and copy it.'); return; }
    const op = e.target.closest('[data-open]'); if (op) { document.getElementById(op.dataset.open)?.showModal(); return; }
    if (e.target.closest('[data-close]')) { e.target.closest('dialog')?.close(); return; }
    if (e.target.matches('dialog')) e.target.close();
    if (e.target.closest('[data-menu]')) document.body.classList.toggle('menu-open');
    if (!e.target.closest('.tact')) closePops();
  });
  const toast = t => { const el = $('.toaster'); if (!el) return; el.textContent = t; el.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('on'), 2500); };

  // Top bar: the bell and the photo menu. The pink dot shows while the newest update is newer than the last one seen in this browser.
  const closePops = () => { $$('.tdrop').forEach(d => { d.hidden = true; }); $$('[data-pop]').forEach(b => { b.classList.remove('on'); b.setAttribute('aria-expanded', 'false'); }); };
  $$('[data-pop]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation(); const d = document.getElementById(b.dataset.pop), open = d.hidden; closePops(); d.hidden = !open; b.classList.toggle('on', open); b.setAttribute('aria-expanded', String(open));
    if (open && b.dataset.newest) { store.set('pxSeen', b.dataset.newest); $('.pdot', b).hidden = true; }
  }));
  const bell = $('.tbell'); if (bell?.dataset.newest && bell.dataset.newest > store.get('pxSeen')) $('.pdot', bell).hidden = false;
  const kd = $('.ndot'); if (kd?.dataset.newest) { if (/\/hub\/content\/?$/.test(location.pathname)) store.set('pxKit', kd.dataset.newest); else if (kd.dataset.newest > store.get('pxKit')) kd.hidden = false; }

  // Command palette: pages, kit pieces and two actions. Enter or click runs the highlighted row.
  const pal = $('#pal'), palIn = $('#palIn'), palList = $('#palList'); let sel = 0, shown = [];
  const all = () => [...(data.pages || []).map(([h, t]) => ['Pages', t, h, '']), ...(data.kit || []).map(([h, t, p, k]) => ['Kit', t, h, `${k} · ${p}`]),
    ['Actions', 'Copy my link', '', '', data.link], ['Actions', 'Share the invite', '', '', data.invite]].filter(i => i[2] || i[4]);
  const draw = () => {
    const q = palIn.value.trim().toLowerCase(); shown = all().filter(i => !q || (i[1] + ' ' + i[3]).toLowerCase().includes(q)).slice(0, 40); sel = Math.min(sel, Math.max(0, shown.length - 1));
    let last = ''; palList.innerHTML = shown.map((i, k) => (i[0] !== last ? `<h5>${esc(last = i[0])}</h5>` : '') + `<button type="button" class="co${k === sel ? ' sel' : ''}" data-i="${k}">${esc(i[1])}<em>${esc(i[3])}</em></button>`).join('') || '<p class="cnone">Nothing matches that.</p>';
  };
  const run = async i => { const a = shown[i]; if (!a) return; if (a[2]) { location.href = a[2]; return; } if (await copy(a[4])) { const em = $(`[data-i="${i}"] em`, palList); if (em) em.textContent = 'Copied'; setTimeout(() => pal.close(), 600); } };
  const openPal = () => { closePops(); document.body.classList.remove('menu-open'); pal.showModal(); palIn.value = ''; sel = 0; draw(); palIn.focus(); };
  $$('[data-pal]').forEach(b => b.addEventListener('click', openPal));
  palIn?.addEventListener('input', () => { sel = 0; draw(); });
  palList?.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) run(+b.dataset.i); });
  pal?.addEventListener('keydown', e => { const n = shown.length; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + n) % (n || 1); draw(); $('.sel', palList)?.scrollIntoView({ block: 'nearest' }); } else if (e.key === 'Enter') run(sel); });
  addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPal(); } if (e.key === 'Escape') closePops(); });

  // Content kit: filter and search tiles on the page.
  const grid = $('#kgrid'); if (grid) {
    let kind = 'all'; const q = $('#kq'), none = $('#knone');
    const filter = () => { const t = q.value.trim().toLowerCase(); let n = 0; $$('[data-q]', grid).forEach(el => { const ok = (kind === 'all' || el.dataset.k === kind) && el.dataset.q.includes(t); el.hidden = !ok; if (ok) n++; }); none.hidden = n > 0; };
    $('#kfil').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; kind = b.dataset.k; $$('#kfil button').forEach(x => x.classList.toggle('on', x === b)); filter(); });
    q.addEventListener('input', filter);
    addEventListener('keydown', e => { if (e.key === '/' && !typing() && !e.metaKey) { e.preventDefault(); q.focus(); } });
  }

  // Results chart: crosshair, point and tooltip follow the pointer.
  $$('.chart[data-series]').forEach(box => {
    const s = JSON.parse(box.dataset.series), xh = $('.xh', box), pt = $('.pt', box), tp = $('.tp', box), n = s.c.length; if (n < 2) return;
    box.addEventListener('pointermove', e => {
      const r = box.getBoundingClientRect(), i = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width * 100 - s.x[0]) / (s.x[n - 1] - s.x[0]) * (n - 1))));
      xh.style.left = pt.style.left = tp.style.left = s.x[i] + '%'; pt.style.top = s.y[i] + '%'; xh.hidden = pt.hidden = tp.hidden = false; tp.classList.toggle('flip', s.x[i] > 70);
      tp.innerHTML = `<b>${esc(s.d[i])}</b>${s.c[i]} ${s.c[i] === 1 ? 'click' : 'clicks'}<br>${s.s[i]} ${s.s[i] === 1 ? 'sign-up' : 'sign-ups'}`;
    });
    box.addEventListener('pointerleave', () => { xh.hidden = pt.hidden = tp.hidden = true; });
  });

  // Countdowns.
  const tick = () => { $$('[data-cd]').forEach(el => { const ms = new Date(el.dataset.at) - Date.now(), v = ms > 0 ? [Math.floor(ms / 864e5), Math.floor(ms / 36e5) % 24, Math.floor(ms / 6e4) % 60, Math.floor(ms / 1e3) % 60] : null, b = $$('b', el); if (v) b.forEach((x, i) => { x.textContent = String(v[i]).padStart(2, '0'); }); else if (b[0]) b[0].textContent = 'Live'; });
    $$('[data-cdshort]').forEach(el => { const ms = new Date(el.dataset.at) - Date.now(); el.textContent = ms > 0 ? `in ${Math.floor(ms / 864e5)}d ${Math.floor(ms / 36e5) % 24}h` : 'Live'; }); };
  tick(); setInterval(tick, 1000);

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
