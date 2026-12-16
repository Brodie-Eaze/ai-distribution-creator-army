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

  // Sending a draft: the button shows how much has gone up. Without script the plain form still works.
  const draft = $('form[data-draft]'); if (draft) draft.addEventListener('submit', e => {
    e.preventDefault();
    const b = $('button[type="submit"]', draft), err = $('.dr-err', draft), label = b.textContent, file = draft.elements.media.files[0];
    const stop = t => { b.disabled = false; b.textContent = label; err.textContent = t; err.hidden = false; };
    err.hidden = true;
    if (file.size > 100 * 1024 * 1024) return stop('Files can be up to 100 MB.');
    const x = new XMLHttpRequest();
    x.upload.onprogress = p => { if (p.lengthComputable) b.textContent = p.loaded < p.total ? `Sending ${Math.floor(p.loaded / p.total * 100)}%` : 'Saving'; };
    x.onload = () => { if (x.status === 200) return location.reload(); let t; try { t = JSON.parse(x.responseText).error; } catch { /* not ours */ } stop(t || 'That did not send. Try again.'); };
    x.onerror = () => stop('The connection dropped. Try again.');
    b.disabled = true; b.textContent = 'Sending';
    x.open('POST', draft.action); x.setRequestHeader('Accept', 'application/json'); x.send(new FormData(draft));
  });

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
