// Owner console interactions. CSP allows no inline script or style attributes, so per element values arrive as data-css and are applied here.
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const csrf = document.body.dataset.csrf || '';
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const typing = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || document.querySelector('dialog[open]');
  const applyCss = root => $$('[data-css]', root).forEach(el => { for (const d of el.dataset.css.split(';')) { const i = d.indexOf(':'); if (i > 0) el.style.setProperty(d.slice(0, i), d.slice(i + 1)); } el.removeAttribute('data-css'); });
  // A form that posts and leaves the page: the button reads as working at once and cannot be pressed twice. Back brings it round again.
  document.addEventListener('submit', e => { const b = e.submitter; setTimeout(() => { if (e.defaultPrevented || e.target.method !== 'post' || !b) return; b.setAttribute('aria-busy', 'true'); if (b.dataset.busy) b.textContent = b.dataset.busy; }); });
  window.addEventListener('pageshow', e => { if (e.persisted && $('[aria-busy=true]')) location.reload(); });
  // Leaving for another page: the loading screen goes up at once, over any open sheet. A file, a new tab or a link within this page leaves nothing.
  const ld = $('.ld'), rest = () => { ld.classList.remove('on'); if (ld.popover) { ld.hidePopover(); ld.popover = null; } };
  const leave = () => { try { ld.popover = 'manual'; ld.showPopover(); } catch { ld.popover = null; } ld.classList.add('on'); setTimeout(rest, 10000); };
  const page = (href, target) => { const u = new URL(href, location.href); return (!target || target === '_self') && u.origin === location.origin && !/\.\w+$/.test(u.pathname) && !(u.hash && u.pathname + u.search === location.pathname + location.search); };
  if (ld) {
    addEventListener('click', e => { const a = e.target.closest?.('a[href]'); if (a && !e.defaultPrevented && !e.button && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) && !a.hasAttribute('download') && page(a.href, a.target)) { carry(a); leave(); } });
    addEventListener('submit', e => { const f = e.target, b = e.submitter; if (!e.defaultPrevented && f.method !== 'dialog' && page(b?.hasAttribute('formaction') ? b.formAction : f.action, b?.formTarget || f.target)) { carry(f); leave(); } });
    addEventListener('pageshow', e => { if (e.persisted) rest(); });
    addEventListener('beforeunload', e => setTimeout(() => { if (e.defaultPrevented) rest(); })); // they chose to stay
  }
  // Going deeper keeps your place. A link in the page opens inside the section you came from: its menu item stays lit and the trail gains a level.
  // Only the menu, search and the top bar change section. The place travels with the click, and lives in this history entry for Back and Reload.
  const rail = $$('.side .ri'), crumb = $('.crumb'), own = rail.find(a => a.hasAttribute('aria-current'));
  const here = location.pathname + location.search, samePath = (a, b) => a.split('?')[0] === b.split('?')[0];
  let place = own && crumb ? { at: own.pathname, trail: $$('a:not(.cb),b', crumb).map(x => [x.textContent, x.tagName === 'A' ? x.getAttribute('href') : here]) } : null;
  if (place) {
    let go = null; try { go = JSON.parse(sessionStorage.getItem('cxGo')); sessionStorage.removeItem('cxGo'); } catch { /* private mode: the page keeps its own section */ }
    if (!go || Date.now() - go.ts > 30000) go = performance.getEntriesByType('navigation')[0]?.type === 'navigate' ? null : history.state?.cxGo;
    const home = go && rail.find(a => a.pathname === go.at);
    const draw = () => {
      const all = place.trail, up = all.at(-2), el = (tag, text, href) => { const x = document.createElement(tag); x.textContent = text; if (href) x.href = href; return x; };
      const cb = up && el('a', '‹ Back', up[1]); if (cb) { cb.className = 'cb'; cb.setAttribute('aria-label', 'Back to ' + up[0]); }
      crumb.replaceChildren(...(cb ? [cb] : []), ...all.flatMap(([l, h], k) => k === all.length - 1 ? [el('b', l)] : [el('a', l, h), el('i', '/')]));
      history.replaceState({ ...history.state, cxGo: { at: go.at, trail: go.trail } }, '');
    };
    if (home && go.at !== place.at) {
      const title = place.trail.at(-1)[0], i = go.trail.findIndex(([l, h]) => h === here || (l === title && samePath(h, here)));
      place = { at: go.at, trail: [...(i < 0 ? go.trail : go.trail.slice(0, i)), [title, here]] };
      own.removeAttribute('aria-current'); home.setAttribute('aria-current', 'page');
      draw();
    } else if (home) {
      // Same section: the levels above keep the tab or filter they were left on.
      let kept = false; place.trail.slice(0, -1).forEach(t => { const was = go.trail.find(g => samePath(g[1], t[1])); if (was && was[1] !== t[1]) { t[1] = was[1]; kept = true; } }); if (kept) draw();
    }
  }
  // from: what was pressed. A tab swaps the last level, a breadcrumb goes back up to its own, anything else in the page goes one deeper.
  const carry = from => {
    try { sessionStorage.removeItem('cxGo'); } catch { /* private mode */ } // a click that never arrived must not place this one
    if (!place || from.closest('.side,#pal') || (from.closest('.top') && !from.closest('.crumb'))) return;
    const up = from.matches('.cb') ? place.trail.length - 2 : from.closest('.crumb') ? $$('a:not(.cb)', crumb).indexOf(from) : from.closest('nav') ? place.trail.length - 1 : place.trail.length;
    try { sessionStorage.setItem('cxGo', JSON.stringify({ at: place.at, trail: place.trail.slice(0, up), ts: Date.now() })); } catch { /* private mode */ }
  };
  const say = text => { const el = $('.v-said'); if (!el) return; el.textContent = text; el.hidden = false; };
  const post = async (path, fields, multipart) => {
    const body = multipart || new URLSearchParams({ csrf, ...fields });
    if (multipart) multipart.set('csrf', csrf);
    const r = await fetch(path, { method: 'POST', body, headers: { Accept: 'application/json' }, credentials: 'same-origin' });
    let j = {}; try { j = await r.json(); } catch { /* redirect or HTML */ }
    if (!r.ok || j.ok === false) throw new Error(j.error || 'That did not save. Try again.');
    return j;
  };
  applyCss(document);
  // New link: one press makes the link and puts it on the clipboard. The clipboard is asked inside the press (Safari needs that) and
  // given the address when it arrives. The line under the title always shows the link, with Copy if the browser refused.
  document.addEventListener('submit', async e => {
    const f = e.target.closest('[data-newlink]'), b = e.submitter; if (!f) return; e.preventDefault(); if (f.dataset.going) return; f.dataset.going = '1'; b.setAttribute('aria-busy', 'true');
    const made = post('/admin/links/new', { creator_id: b.value, page: f.elements.page?.value || '', json: '1' }), text = made.then(r => new Blob([r.url], { type: 'text/plain' }));
    let copied = false; text.catch(() => {});
    try { if (window.ClipboardItem) { await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })]); copied = true; } } catch { /* shown with Copy below */ }
    try { const r = await made; say(''); $('.v-said').innerHTML = `<span>${copied ? 'New link copied.' : 'New link made.'}</span> <code>${esc(r.url)}</code> <button class="kb kb-g kb-s" type="button" data-copy="${esc(r.url)}">${copied ? 'Copy again' : 'Copy link'}</button>`; }
    catch (x) { say(x.message === 'Failed to fetch' ? 'No connection. Press New link again.' : x.message); }
    delete f.dataset.going; b.removeAttribute('aria-busy'); const d = f.closest('details'); if (d) d.open = false; $('.v-said').scrollIntoView({ block: 'nearest' });
  });

  // Popovers: bell and Owner menu. One open at a time; outside click or Esc closes.
  const pops = [['bellBtn', 'bellPop'], ['ownBtn', 'ownPop']];
  const closePops = () => pops.forEach(([b, p]) => { $('#' + p).hidden = true; $('#' + b).setAttribute('aria-expanded', 'false'); });
  pops.forEach(([b, p]) => $('#' + b)?.addEventListener('click', e => { e.stopPropagation(); const open = $('#' + p).hidden; closePops(); $('#' + p).hidden = !open; $('#' + b).setAttribute('aria-expanded', String(open)); if (open && b === 'bellBtn') { localStorage.setItem('cxSeen', $('#bellBtn').dataset.newest); $('.bdot').hidden = true; } }));
  const nw = $('#bellBtn')?.dataset.newest; if (nw && nw > (localStorage.getItem('cxSeen') || '')) $('.bdot').hidden = false;
  document.addEventListener('click', e => { if (!e.target.closest('.tm')) closePops(); $$('details.dd[open],details.kaddm[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; }); });

  // Command palette. Pages come from the page, people and records from /admin/search.json (names and handles only).
  const pal = $('#pal'), palIn = $('#palIn'), palList = $('#palList'); let items = [], sel = 0, loaded = false;
  const drawPal = () => {
    const q = palIn.value.trim().toLowerCase(), shown = items.filter(i => !q || (i[1] + ' ' + (i[3] || '')).toLowerCase().includes(q)).slice(0, 40); sel = Math.min(sel, Math.max(0, shown.length - 1));
    // A fifth field makes the row an action: it copies that text instead of opening a page (the creator portal's Copy my link).
    let last = ''; palList.innerHTML = shown.map((i, k) => (i[0] !== last ? `<p class="pg-h">${esc(last = i[0])}</p>` : '') + `<a class="pi${k === sel ? ' on' : ''}" href="${esc(i[2])}"${i[4] ? ` data-copy="${esc(i[4])}"` : ''}><b>${esc(i[1])}</b><span>${esc(i[3] || '')}</span></a>`).join('') || '<p class="pg-h">No matches</p>';
  };
  const openPal = async () => { closePops(); pal.showModal(); palIn.value = ''; sel = 0; items = JSON.parse($('#cx-pages').textContent); drawPal();
    const more = $('#cx-pages').dataset.search; if (more && !loaded) { loaded = true; try { items = items.concat(await (await fetch(more, { credentials: 'same-origin' })).json()); drawPal(); } catch { /* pages still work */ } } palIn.focus(); };
  $('#searchBtn')?.addEventListener('click', openPal);
  palIn?.addEventListener('input', () => { sel = 0; drawPal(); });
  pal?.addEventListener('keydown', e => { const n = $$('.pi', palList).length; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + n) % (n || 1); drawPal(); } else if (e.key === 'Enter') { const a = $$('.pi', palList)[sel]; if (a?.dataset.copy) { e.preventDefault(); a.click(); } else if (a) location.href = a.getAttribute('href'); } });
  pal?.addEventListener('click', e => { if (e.target === pal) pal.close(); });
  addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPal(); } if (e.key === 'Escape') { closePops(); const d = e.target.closest?.('details.dd[open]'); if (d) { d.open = false; d.querySelector('summary').focus(); } } });

  // Countdowns.
  const tick = () => $$('.v-cd[data-at]').forEach(el => { const ms = new Date(el.dataset.at) - Date.now(), v = ms > 0 ? [Math.floor(ms / 864e5), Math.floor(ms / 36e5) % 24, Math.floor(ms / 6e4) % 60, Math.floor(ms / 1e3) % 60] : null, b = $$('b', el); if (v) b.forEach((x, i) => { x.textContent = String(v[i]).padStart(2, '0'); }); else if (b[0]) b[0].textContent = 'Live'; });
  tick(); setInterval(tick, 1000);

  // Generic: copy, dialogs, toggles, tabs, inline confirms.
  document.addEventListener('click', async e => {
    // data-copy holds the text, or on the older creator pages the id of the input that holds it.
    const ins = e.target.closest('[data-ins]'), box = ins?.closest('.lp-w')?.querySelector('textarea'); if (box) { box.setRangeText(ins.dataset.ins, box.selectionStart, box.selectionEnd, 'end'); box.focus(); return; }
    const cp = e.target.closest('[data-copy]'); if (cp) { e.preventDefault(); const src = document.getElementById(cp.dataset.copy), v = src ? (src.value ?? src.textContent).trim() : cp.dataset.copy.startsWith('/') ? location.origin + cp.dataset.copy : cp.dataset.copy; try { await navigator.clipboard.writeText(v); if (!cp.closest('.v-said')) say('Copied.'); if (cp.closest('#pal')) setTimeout(() => pal.close(), 600); const el = cp.querySelector('[data-said]') || cp; if (el.textContent !== 'Copied') { const t = el.textContent; el.textContent = 'Copied'; cp.classList.add('said'); setTimeout(() => { el.textContent = t; cp.classList.remove('said'); }, 1500); } } catch { say('Copy is blocked here. Select the text and copy it.'); } return; }
    const op = e.target.closest('[data-open]'); if (op && !op.closest('.kt,.khero')) { const d = document.getElementById(op.dataset.open); if (d?.showModal) { d.showModal(); return; } }
    if (e.target.closest('[data-close]')) { e.target.closest('dialog')?.close(); return; }
    if (e.target.matches('dialog.v-sheet')) { e.target.close(); return; }
    const tg = e.target.closest('[data-toggle]'); if (tg) { const t = document.getElementById(tg.dataset.toggle); t.hidden = !t.hidden; tg.setAttribute('aria-expanded', String(!t.hidden)); return; }
    const tb = e.target.closest('[data-tab]'); if (tb) { const [g, k] = tb.dataset.tab.split(':'); $$(`[data-tab^="${g}:"]`).forEach(x => { x.classList.toggle('on', x === tb); x.setAttribute('aria-selected', String(x === tb)); }); $$(`[data-pane^="${g}:"]`).forEach(x => { x.hidden = x.dataset.pane !== `${g}:${k}`; }); history.replaceState(null, '', `?tab=${k}`); return; }
    const cf = e.target.closest('[data-conf]'); if (cf) { $$('[data-confirm]').forEach(x => { x.hidden = x.dataset.confirm !== cf.dataset.conf; }); cf.closest('details')?.removeAttribute('open'); return; }
    if (e.target.closest('[data-conf-no]')) $$('[data-confirm]').forEach(x => { x.hidden = true; });
  });
  // Slides: swipe, the Back and Next buttons, or the arrow keys. Used for a script's shots and a draft with several files.
  $$('[data-slides]').forEach(box => {
    const v = $('.sl-v', box), at = () => Math.round(v.scrollLeft / (v.clientWidth || 1)), [back, next] = $$('[data-sl]', box), marks = $$('.sl-p i', box);
    const go = n => v.scrollTo({ left: Math.max(0, Math.min(v.children.length - 1, n)) * v.clientWidth, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    const draw = () => { const n = at(); marks.forEach((m, i) => m.classList.toggle('on', i <= n)); back.setAttribute('aria-disabled', String(n === 0)); next.setAttribute('aria-disabled', String(n >= v.children.length - 1)); [...v.children].forEach((c, i) => { if (i !== n) c.querySelector('video')?.pause(); }); };
    v.addEventListener('scroll', draw, { passive: true });
    box.addEventListener('click', e => { const b = e.target.closest('[data-sl]'); if (b) { go(at() + +b.dataset.sl); } });
    v.addEventListener('keydown', e => { if (e.target === v && /^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); go(at() + (e.key === 'ArrowRight' ? 1 : -1)); } });
  });
  document.addEventListener('keydown', e => { const r = e.target.closest?.('[data-open].go'); if (r && e.key === 'Enter') r.click(); });

  // Links control: tick links, the sticky bar offers Pause, Resume and Set destination for the ticked ones. Selects in the filter row apply at once.
  const lcRows = $('#lcRows'); if (lcRows) {
    const bar = $('#lbar'), boxes = () => $$('input[data-lk]', lcRows), picked = () => boxes().filter(b => b.checked);
    const sync = () => { const p = picked(); bar.classList.toggle('on', p.length > 0); $('#lbarN').textContent = p.length + ' selected'; $$('input[name=links]').forEach(i => { i.value = p.map(b => b.value).join(','); }); $('#lcAll').checked = p.length > 0 && p.length === boxes().length; };
    lcRows.addEventListener('change', e => { if (e.target.id === 'lcAll') boxes().forEach(b => { b.checked = e.target.checked; }); if (e.target.matches('input')) sync(); });
    $('#lbarX').addEventListener('click', () => { boxes().forEach(b => { b.checked = false; }); sync(); });
  }
  $$('.v-lcf select').forEach(s => s.addEventListener('change', () => s.form.requestSubmit()));
  document.addEventListener('change', e => { if (e.target.matches('[data-autosubmit]')) e.target.form.requestSubmit(); const n = e.target.type === 'file' && e.target.closest('label')?.querySelector('[data-file]'); if (n && e.target.files[0]) n.textContent = e.target.files[0].name; });
  if ($('#lcQ')) addEventListener('keydown', e => { if (e.key === '/' && !typing() && !e.metaKey) { e.preventDefault(); $('#lcQ').focus(); } });

  // Creators: pipeline filter, search, list or gallery, selection bar.
  const gal = $('#crGal'); if (gal) {
    let stg = '', q = '';
    const rowsAll = () => $$('[data-p]', $('#s-creators'));
    const filter = () => { let n = 0; rowsAll().forEach(el => { const ok = (!stg || el.dataset.stage === stg) && (!q || el.dataset.q.includes(q)); el.hidden = !ok; if (ok && el.closest('#crGal,#crList') && !el.closest('#crList[hidden]') && !el.closest('#crGal[hidden]')) n++; }); $('#crCount').textContent = n + (n === 1 ? ' person' : ' people'); $('#crNone').hidden = n > 0 || !rowsAll().length; };
    $$('.v-stg').forEach(b => b.addEventListener('click', () => { stg = stg === b.dataset.stg ? '' : b.dataset.stg; $$('.v-stg').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.stg === stg))); filter(); }));
    $('#crQ').addEventListener('input', e => { q = e.target.value.trim().toLowerCase(); filter(); });
    const setView = v => { $('#crGal').hidden = v === 'list'; $('#crList').hidden = v !== 'list'; $$('#crView button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); localStorage.setItem('cxCreators', v); filter(); };
    $$('#crView button').forEach(b => b.addEventListener('click', () => setView(b.dataset.v)));
    const saved = localStorage.getItem('cxCreators'); if (saved && !new URLSearchParams(location.search).get('v')) setView(saved); else filter();
    const picked = new Set(), bar = $('#vbar');
    const sync = () => { bar.classList.toggle('on', picked.size > 0); $('#vbarN').textContent = picked.size + ' selected'; $('#vbarIds').value = [...picked].join(','); $$('[data-cs]').forEach(x => { const on = picked.has(x.dataset.cs); if (x.type === 'checkbox') x.checked = on; else { x.setAttribute('aria-pressed', String(on)); x.closest('.v-tile').classList.toggle('picked', on); } }); };
    document.addEventListener('click', e => { const c = e.target.closest('[data-cs]'); if (c && c.tagName === 'BUTTON') { picked.has(c.dataset.cs) ? picked.delete(c.dataset.cs) : picked.add(c.dataset.cs); sync(); } });
    document.addEventListener('change', e => { const c = e.target.closest('[data-cs]'); if (c?.type === 'checkbox') { c.checked ? picked.add(c.dataset.cs) : picked.delete(c.dataset.cs); sync(); } if (e.target.matches('[data-csall]')) { $$('#crList input[data-cs]').forEach(x => { if (!x.closest('[hidden]')) e.target.checked ? picked.add(x.dataset.cs) : picked.delete(x.dataset.cs); }); sync(); } });
    $('#vbarX').addEventListener('click', () => { picked.clear(); sync(); });
    bar.elements.back.value = '';
    addEventListener('keydown', e => { if (e.key === '/' && !typing() && !e.metaKey) { e.preventDefault(); $('#crQ').focus(); } });
  }

  // Tasks inbox.
  const tl = $('#tList'); if (tl) {
    const rows = $$('.v-tr', tl), show = id => { rows.forEach(r => r.classList.toggle('on', r.dataset.t === id)); $$('[data-tp]').forEach(p => { p.hidden = p.dataset.tp !== id; }); };
    rows.forEach(r => r.addEventListener('click', () => show(r.dataset.t))); if (rows[0]) show(rows[0].dataset.t);
    addEventListener('keydown', e => { if (typing() || e.metaKey) return; const i = rows.findIndex(r => r.classList.contains('on')); if (e.key === 'j' || e.key === 'k') { const n = rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'j' ? 1 : -1)))]; show(n.dataset.t); n.scrollIntoView({ block: 'nearest' }); } });
  }

  // Applications: search the list.
  $('#apQ')?.addEventListener('input', e => { const q = e.target.value.trim().toLowerCase(); let n = 0; $$('#apList .v-ap[data-q]').forEach(r => { r.hidden = !!q && !r.dataset.q.includes(q); if (!r.hidden) n++; }); $('#apNone').hidden = n > 0; $('#apNone').textContent = q ? 'No applications match that search.' : 'Nobody here yet.'; });
  addEventListener('keydown', e => { if (e.key === '/' && !typing() && $('#apQ')) { e.preventDefault(); $('#apQ').focus(); } });

  // Workshops guest search.
  // Guest status tabs and search filter the rows already on the page, so switching tabs never reloads.
  const gFilter = () => { const on = $('.v-fil a.on[data-gf]')?.dataset.gf || 'reg', q = ($('#gQ')?.value || '').trim().toLowerCase(); let n = 0;
    $$('#wGuests .v-gu[data-g]').forEach(r => { r.hidden = !r.dataset.g.split(' ').includes(on) || (!!q && !r.dataset.q.includes(q)); if (!r.hidden) n++; });
    const none = $('#gNone'); if (none) none.hidden = n > 0; };
  $('#gQ')?.addEventListener('input', gFilter); if ($('#gQ')?.value) gFilter();
  document.addEventListener('click', e => { const a = e.target.closest('.v-fil a[data-gf]'); if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault();
    $$('.v-fil a[data-gf]').forEach(x => x.classList.toggle('on', x === a)); history.replaceState(history.state, '', a.href); gFilter(); });
  addEventListener('keydown', e => { if (e.key === '/' && !typing() && $('#gQ')) { e.preventDefault(); $('#gQ').focus(); } });

  // Strips and tables that scroll sideways: fade the edge that has more, and let the keyboard scroll one that holds nothing to tab to.
  for (const el of $$('.wrap :is(.v-pipe,.v-fil,.v-seg,.tabs,.ptabs,.kfil,.tbl,.v-list)')) {
    const edge = () => { const room = el.scrollWidth - el.clientWidth, on = room > 4 && getComputedStyle(el).overflowX !== 'visible';
      el.classList.toggle('more-l', on && el.scrollLeft > 4); el.classList.toggle('more-r', on && el.scrollLeft < room - 4); if (on && !el.querySelector('a,button,input')) el.tabIndex = 0; };
    el.addEventListener('scroll', edge, { passive: true }); new ResizeObserver(edge).observe(el);
    // A control the keyboard reaches is brought clear of the fade.
    el.addEventListener('focusin', e => { if (e.target !== el) requestAnimationFrame(() => { const a = e.target.getBoundingClientRect(), b = el.getBoundingClientRect(); if (a.right > b.right - 40) el.scrollLeft += a.right - b.right + 40; else if (a.left < b.left + 40) el.scrollLeft -= b.left + 40 - a.left; }); });
  }

  // Home sales timeline. Labels are placed from their real widths: each takes the lowest row where it is clear of every label already there,
  // with as many rows as that needs, so none overlap or go missing at any width. It reads leftwards when it would run past the right edge.
  const seats = (xs, ws, width, half) => { const rows = []; return xs.map((x, i) => { const rt = x - half + ws[i] > width && x > width / 2, a = rt ? x + half - ws[i] : x - half, b = a + ws[i];
    let row = rows.findIndex(r => r.every(([c, d]) => b + 14 <= c || a >= d + 14)); if (row < 0) row = rows.push([]) - 1; rows[row].push([a, b]); return { rt, row }; }); };
  const stl = $('.v-stl-g'), ms = stl ? $$('.v-smk', stl) : [];
  if (ms.length) {
    const put = () => { const xs = ms.map(m => m.parentNode.offsetLeft + m.parentNode.offsetWidth / 2), W = stl.clientWidth, half = $('.v-av,.v-avs', stl).offsetWidth / 2, s = seats(xs, ms.map(m => m.offsetWidth), W, half);
      // --tip: the room its hover text has before the panel edge, so the text wraps instead of widening the page.
      ms.forEach((m, i) => { m.classList.toggle('rt', s[i].rt); m.style.setProperty('--r', s[i].row); m.style.setProperty('--tip', (s[i].rt ? xs[i] + half : W - xs[i] + half) + 'px'); }); return Math.max(...s.map(x => x.row)); };
    const lay = () => { stl.classList.remove('v-tight'); let top = put(); if (top > 3) { stl.classList.add('v-tight'); top = put(); } stl.style.setProperty('--top', top); };
    let was = 0; new ResizeObserver(() => { if (stl.clientWidth !== was) { was = stl.clientWidth; lay(); } }).observe(stl); document.fonts?.ready.then(lay);
  }

  // A search box over rows already on the page.
  document.addEventListener('input', e => { const f = e.target.dataset?.find; if (f) for (const x of e.target.closest('form').querySelectorAll('.' + f)) x.hidden = !x.textContent.toLowerCase().includes(e.target.value.trim().toLowerCase()); });

  // Links keyboard ranges and chart hover. Profile chart hover.
  addEventListener('keydown', e => { const m = { d: '1', w: '7', t: '30', a: 'all' }[e.key]; if (m && $('#s-links') && !typing() && !e.metaKey) { const u = new URL(location); u.searchParams.set('range', m); location.href = u; } if (e.key === 'f' && $('#s-links') && !typing()) { e.preventDefault(); $('#s-links details.dd summary').click(); } });
  const hover = (box, line) => {
    if (!box) return; const data = JSON.parse(box.dataset.series), l = data.l || data.k, v = data.v || data.c, xh = $('.xh,.v-xh', box), tip = $('.tp,.v-tip', box), pt = $('.pt,.v-pd', box), max = Math.max(...v, 1);
    box.addEventListener('pointermove', e => { const r = box.getBoundingClientRect(), i = Math.max(0, Math.min(v.length - 1, Math.round((e.clientX - r.left) / r.width * (v.length - 1))));
      xh.style.left = pt.style.left = tip.style.left = (i / (v.length - 1) * 100) + '%'; xh.hidden = pt.hidden = tip.hidden = false; xh.style.opacity = pt.style.opacity = tip.style.opacity = 1;
      tip.textContent = `${l[i]}: ${v[i].toLocaleString('en-AU')} ${(data.u || ['click', 'clicks'])[v[i] === 1 ? 0 : 1]}${data.s ? `, ${data.s[i]} sign-ups` : ''}`; const svg = $('svg', box), H = svg.viewBox.baseVal.height; pt.style.top = (H - 1 - (H - 11) * v[i] / (max * (line || 1.3))) / H * svg.getBoundingClientRect().height + 'px'; });
    box.addEventListener('pointerleave', () => { xh.style.opacity = pt.style.opacity = tip.style.opacity = 0; });
  };
  hover($('#profChart'), 1.3); hover($('#lChart'), 1.6); hover($('#aChart'), 1.6);

  // Payouts: select, then record each as paid with the transfer reference. The app never moves money.
  const pr = $('#pRows'); if (pr) {
    const paid = sessionStorage.getItem('cxPaid'); if (paid) { sessionStorage.removeItem('cxPaid'); const el = $('.v-said'); if (el) { el.hidden = false; el.innerHTML = '<span></span>'; el.firstChild.textContent = paid; } }
    const dlg = $('#dlg'), bar = $('#pbar'), boxes = () => $$('input[data-po]', pr), picked = () => boxes().filter(b => b.checked);
    const money = c => (c / 100).toLocaleString('en-AU', { style: 'currency', currency: 'AUD' });
    const sync = () => { const p = picked(); bar.classList.toggle('on', p.length > 0); $('#pbarN').textContent = p.length + ' selected'; $('#pbarT').textContent = ' · ' + money(p.reduce((n, b) => n + +b.dataset.amt, 0)); };
    pr.addEventListener('change', e => { if (e.target.id === 'pAll') boxes().forEach(b => { b.checked = e.target.checked; }); sync(); });
    $('#pbarX').addEventListener('click', () => { boxes().forEach(b => { b.checked = false; }); if ($('#pAll')) $('#pAll').checked = false; sync(); });
    const open = list => { dlg._list = list; const t = list.reduce((n, b) => n + +b.dataset.amt, 0); $('#dlgT').textContent = list.length === 1 ? list[0].dataset.name : list.length + ' payouts'; $('#dlgTot').textContent = money(t); $('#dlgS').textContent = list.length === 1 ? 'Payout' : list.map(b => b.dataset.name).join(', ');
      $('#dlgC').textContent = `I sent ${money(t)} from my bank`; $('#ref').value = ''; $('#sent').checked = false; $('#confirm').disabled = true; $('#payErr').hidden = true; dlg.showModal(); $('#ref').focus(); };
    $('#pbarGo').addEventListener('click', () => open(picked()));
    pr.addEventListener('click', e => { const row = e.target.closest('.v-po[id^="pay-"]'); if (row && !e.target.closest('input,button,a,form')) { const b = $('input[data-po]', row); boxes().forEach(x => { x.checked = x === b; }); sync(); open([b]); e.preventDefault(); } });
    const ok = () => { $('#confirm').disabled = !($('#sent').checked && $('#ref').value.trim()); };
    $('#sent').addEventListener('change', ok); $('#ref').addEventListener('input', ok);
    $('#confirm').addEventListener('click', async () => {
      $('#confirm').disabled = true; const err = $('#payErr');
      const list = dlg._list, ref = $('#ref').value.trim(), done = [];
      try { for (const x of list) { await post(x.dataset.post, { reference: ref, amount: x.dataset.amt, currency: x.dataset.cur, lines: x.dataset.lines }); done.push(x); } sessionStorage.setItem('cxPaid', `Recorded ${list.length === 1 ? list[0].dataset.name : list.length + ' payouts'}, ${money(list.reduce((n, x) => n + +x.dataset.amt, 0))}, reference ${ref}. The app moved no money.`); location.href = '/admin/payouts?tab=paid'; }
      catch (x) {
        // Some rows may already be recorded. Say which, so nobody records them twice.
        const left = list.slice(done.length), failed = left[0];
        if (!done.length) { err.textContent = x.message; err.hidden = false; ok(); return; }
        err.textContent = `Recorded ${done.map(b => b.dataset.name).join(', ')}. ${failed.dataset.name} was not recorded: ${x.message}${left.length > 1 ? ` ${left.slice(1).map(b => b.dataset.name).join(', ')} not tried.` : ''} Reload to see what is left.`;
        err.hidden = false; done.forEach(b => { b.checked = false; b.disabled = true; }); dlg._list = left; ok();
      }
    });
    if (/^#pay-(request|payable)-\d+$/.test(location.hash)) { const b = $(`${location.hash} input[data-po]`); if (b) { b.checked = true; sync(); open([b]); } }
  }

  // Content kit: the malleable gallery. Every edit is saved to the server straight away.
  const kd = $('#cx-kit'); if (kd) {
    const data = JSON.parse(kd.textContent), KIT = data.items, grid = $('#kgrid'), cache = new WeakMap(); let filt = 'all', open = -1, editing = false, undo = null, dragId = null, saidT;
    const label = x => `${data.types[x.type] || 'Post'} · ${data.platforms[x.platform] || 'Any'}`, img = x => x.kind === 'image' ? x.media : x.image;
    const ksay = (t, html) => { const el = $('#ksaid'); if (html) el.innerHTML = html; else el.textContent = t; el.hidden = false; clearTimeout(saidT); saidT = setTimeout(() => { el.hidden = true; }, 8000); };
    const fail = x => ksay(x.message || 'That did not save.');
    const css = (el, x) => { const u = img(x); if (u) el.style.setProperty('--img', `url(${u})`); };
    const tile = (x, i) => {
      const el = document.createElement('div'), ban = x.banner && x.visible; el.draggable = true; el.dataset.i = i; el.dataset.id = x.id;
      el.className = 'kt' + (ban ? ' khero kban wide' : '') + (!x.visible ? ' hid' : '') + (i === open ? ' on' : ''); css(el, x);
      if (!ban) { el.tabIndex = 0; el.setAttribute('role', 'button'); el.setAttribute('aria-label', x.title || 'Untitled'); }
      el.innerHTML = ban ? `<span class="kfr" aria-hidden="true"></span><span class="kfr-tab" aria-hidden="true"><span>Featured</span></span><span class="kf-play"></span><div class="kh-copy"><p class="kp-k">Banner · ${esc(label(x))}</p><h2>${esc(x.title || 'Untitled banner')}</h2><p class="kh-cap">${esc(x.caption)}</p><div class="kp-a"><button class="kb kb-p kb-l" type="button" data-kopen="${i}">Open</button><button class="kb kb-g kb-l" type="button" data-kedit="${i}">Edit</button></div></div>`
        : `<div class="kt-media">${x.kind === 'video' && /^\/media\/[a-f0-9]{40}\.(mp4|mov)$/.test(x.media || '') ? `<video class="kt-v" src="${x.media}#t=0.5" muted loop playsinline preload="metadata" aria-hidden="true"></video>` : ''}
<div class="kt-top"><span class="kt-chip">${esc(data.types[x.type] || 'Post')}</span>${x.platform && x.platform !== 'any' ? `<span class="kt-chip">${esc(data.platforms[x.platform] || x.platform)}</span>` : ''}${x.visible ? '' : '<span class="kt-chip">Hidden</span>'}</div>
<div class="kt-info"><p class="kt-t">${esc(x.title || 'Untitled')}</p><p class="kt-m"><span class="kt-by">${(x.faces || []).length ? `<span class="kt-fs">${x.faces.map(f => `<img src="${esc(f.photo)}" alt="" title="${esc(f.name)}">`).join('')}</span>` : ''}${x.creators ? `<b>${x.creators}</b> posted` : 'Not posted yet'}</span>${x.creators ? `<span class="kt-n"><span><b>${x.clicks}</b> clicks</span><i></i><span><b>${x.signups || 0}</b> sign-ups</span></span>` : ''}</p></div><span class="kfr" aria-hidden="true"></span></div>`;
      return el;
    };
    const panel = (x, i) => {
      const p = document.createElement('div'); p.className = 'kpanel'; css(p, x); const sel = (name, map, cur) => `<div class="kseg" role="radiogroup" aria-label="${name}">${Object.entries(map).map(([k, v]) => `<label><input type="radio" name="${name}" value="${k}"${k === cur ? ' checked' : ''}><span>${esc(v)}</span></label>`).join('')}</div>`;
      const vid = x.kind === 'video' && /^\/media\/[a-f0-9]{40}\.(mp4|mov)$/.test(x.media || '') ? x.media : '';
      const art = `<div class="kp-art">${vid && !x.isNew ? `<video class="kp-v" src="${vid}" autoplay muted loop playsinline aria-hidden="true"></video>` : ''}${x.isNew ? '<label class="kp-drop"><i>+</i>Drop a video or image<small>or click to choose a file</small><input type="file" name="media" form="kform" accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime" hidden></label>' : '<span class="kf-play"></span>'}<span class="kp-lb">${esc(label(x))}</span>${x.isNew ? '' : '<label class="kp-swap">Replace photo or video<input type="file" name="kswap" accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime" hidden></label>'}<span class="kfr" aria-hidden="true"></span></div>`;
      p.innerHTML = `<div class="kp-bg">${vid ? `<video src="${vid}#t=0.5" muted playsinline preload="metadata" aria-hidden="true"></video>` : ''}</div>` + (editing ? `<form class="kp-l kp-ed" id="kform"><div><input class="kp-ti" name="title" value="${esc(x.title)}" maxlength="140" placeholder="Give it a title" aria-label="Title" autocomplete="off">
        <div class="kf2"><span class="kf2-l">Caption creators copy</span><textarea class="kp-cp" name="body" rows="2" maxlength="2200" placeholder="Write the caption creators paste with their link">${esc(x.caption)}</textarea><span class="kp-cc">${x.caption.length} of 2200</span></div>
        <div class="kf2"><span class="kf2-l">Type</span>${sel('item_type', data.types, x.type)}</div><div class="kf2"><span class="kf2-l">Platform</span>${sel('platform', data.platforms, x.platform)}</div>
        <div class="kp-tg"><label><input type="checkbox" name="published"${x.visible ? ' checked' : ''}><span></span>Visible to creators</label><label><input type="checkbox" name="banner"${x.banner ? ' checked' : ''}><span></span>Show as a banner</label></div></div>
        <div class="kp-a"><button class="kb kb-p" type="submit">${x.isNew ? 'Add to the kit' : 'Save and publish'}</button><button class="kb kb-t" type="button" id="kcancel">Cancel</button></div></form>` :
        `<div class="kp-l"><div><p class="kp-k">${esc(label(x))}${x.visible ? '' : ' · Hidden from creators'}</p><h3>${esc(x.title)}</h3><p class="kp-cap">${esc(x.caption)}</p></div>
        <div><p class="kp-st"><b>${x.creators}</b> ${x.creators === 1 ? 'creator' : 'creators'} posted it<i></i><b>${x.clicks}</b> clicks<i></i><b>${x.signups || 0}</b> sign-ups</p><div class="kp-a" id="kacts"><button class="kb kb-p" type="button" id="kedit">Edit</button>${x.media ? `<a class="kb kb-g" href="${esc(x.media)}" download>Download</a>` : ''}<button class="kb kb-g" type="button" id="kban">${x.banner ? 'Make it a tile' : 'Make it a banner'}</button><button class="kb kb-g" type="button" id="khide">${x.visible ? 'Hide from creators' : 'Show to creators'}</button><button class="kb kb-d" type="button" id="kdel">Delete</button></div>
        <div class="kp-conf" id="kconf" hidden><span>Delete “${esc(x.title)}”? Creators lose it from their hub and app.</span><button class="kb kb-red" type="button" id="kdelyes">Delete</button><button class="kb kb-g" type="button" id="kdelno">Keep it</button></div></div></div>`) + art + '<button class="kp-x" type="button" aria-label="Close">×</button>';
      return p;
    };
    const draw = () => {
      // Same groups as contentPage: reels, images (image or story), text (caption or hook).
      const group = x => x.type === 'reel' ? 'reel' : ['image', 'story'].includes(x.type) ? 'image' : 'text', n = g => KIT.filter(x => x.visible && group(x) === g).length;
      const q = $('#kq').value.toLowerCase(), cnt = { all: KIT.filter(x => !x.isNew).length, reel: n('reel'), image: n('image'), text: n('text'), hidden: KIT.filter(x => !x.visible).length };
      $$('.kfil button').forEach(b => { b.querySelector('span').textContent = cnt[b.dataset.k]; });
      const list = KIT.map((x, i) => [x, i]).filter(([x]) => (filt === 'all' || (filt === 'hidden' ? !x.visible : x.visible && group(x) === filt)) && x.title.toLowerCase().includes(q));
      // Reuse a tile while its content is unchanged, so opening a piece never reloads every reel on the page.
      const reuse = ([x, i]) => { const key = JSON.stringify([i, x.id, x.title, x.type, x.platform, x.visible, x.banner, x.creators, x.image, x.media, x.caption, x.clicks, x.signups]), c = cache.get(x);
        const el = c && c.key === key ? c.el : tile(x, i); cache.set(x, { key, el }); el.classList.toggle('on', i === open); if (el.tabIndex === 0) el.setAttribute('aria-expanded', i === open); return el; };
      const els = list.map(reuse);
      $$('.kpanel', grid).forEach(p => p.remove());
      if (els.length !== grid.children.length || els.some((el, j) => grid.children[j] !== el)) grid.replaceChildren(...els);
      $('#kEmpty').hidden = list.length > 0;
      if (open < 0) return; const tiles = $$('.kt', grid), at = tiles.findIndex(e => +e.dataset.i === open); if (at < 0) return;
      const top = tiles[at].offsetTop, end = tiles.reduce((m, e, j) => e.offsetTop === top ? j : m, at); tiles[end].after(panel(KIT[open], open));
    };
    // A video with no cover gets one from its own first second, so the app and every grid show the video, never an empty tile.
    // shortcut: the browser takes the frame, so a file it cannot play keeps the play mark. Take it on the server if that happens often.
    const frame = src => new Promise((ok, no) => { const v = document.createElement('video'), stop = setTimeout(no, 15000); v.muted = true; v.preload = 'auto'; v.onerror = no;
      v.onloadeddata = () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); };
      v.onseeked = () => { clearTimeout(stop); const c = document.createElement('canvas'), k = Math.min(1, 720 / v.videoWidth); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); c.toBlob(b => b ? ok(b) : no(), 'image/jpeg', 0.82); v.removeAttribute('src'); }; v.src = src; });
    const covers = async () => { for (const x of KIT.filter(y => y.kind === 'video' && !y.image && /^\/media\/[a-f0-9]{40}\.(mp4|mov)$/.test(y.media || ''))) {
      try { const of = x.media, fd = new FormData(); fd.set('of', of); fd.set('media', await frame(of), 'cover.jpg'); const r = await post(`/admin/kit/${x.id}/cover`, {}, fd); if (r.image && x.media === of) x.image = r.image; } catch { /* the video still shows its own frame here */ } } };
    covers();
    const close = () => { if (open < 0) return; if (KIT[open]?.isNew) KIT.splice(open, 1); open = -1; editing = false; draw(); };
    const scroll = () => setTimeout(() => $('.kpanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 30);
    const patch = async (x, fields, msg) => { try { const r = await post(`/admin/kit/${x.id}/save`, fields); const it = r.item; Object.assign(x, { title: it.title, caption: it.body, type: it.item_type, platform: it.platform, visible: it.published, banner: it.banner }); draw(); ksay(msg(x)); } catch (e) { fail(e); } };
    const saveOrder = async () => { try { await post('/admin/kit/reorder', { ids: KIT.filter(x => !x.isNew).map(x => x.id).join(',') }); } catch (e) { fail(e); } };
    // A reel plays while the pointer is on it and rests on its frame when the pointer leaves.
    if (!matchMedia('(prefers-reduced-motion:reduce)').matches) {
      grid.addEventListener('mouseover', e => { const v = e.target.closest('.kt')?.querySelector('.kt-v'); if (v && v.paused) v.play().catch(() => {}); });
      grid.addEventListener('mouseout', e => { const t = e.target.closest('.kt'); if (t && !t.contains(e.relatedTarget)) t.querySelector('.kt-v')?.pause(); });
    }
    // Enter or Space opens a tile as a click does. The grid is drawn again, so focus goes back to the same tile and Tab moves on into what opened.
    grid.addEventListener('keydown', e => { if (!e.target.matches('.kt[role=button]') || (e.key !== 'Enter' && e.key !== ' ')) return; e.preventDefault(); const i = e.target.dataset.i; e.target.click(); $(`.kt[data-i="${i}"]`, grid)?.focus({ preventScroll: true }); });
    grid.addEventListener('click', e => { const b = e.target.closest('[data-kedit]'); if (b) { e.stopPropagation(); open = +b.dataset.kedit; editing = true; draw(); scroll(); return; } const t = e.target.closest('.kt,[data-kopen]'); if (!t) return; const i = +(t.dataset.kopen ?? t.dataset.i); open = open === i && t.classList.contains('kt') ? -1 : i; editing = false; draw(); if (open >= 0) scroll(); });
    document.addEventListener('click', async e => {
      if (!$('#s-content')) return; const x = KIT[open];
      const f = e.target.closest('.kfil button'); if (f) { filt = f.dataset.k; $$('.kfil button').forEach(b => b.classList.toggle('on', b === f));
        // Tiles glide to their new places instead of popping, where the browser supports it and motion is allowed.
        if (document.startViewTransition && !matchMedia('(prefers-reduced-motion:reduce)').matches) { $$('.kt', grid).forEach((t, j) => { t.style.viewTransitionName = 'kt' + t.dataset.id.replace(/\W/g, ''); }); document.startViewTransition(draw); } else draw(); return; }
      if (e.target.closest('.kp-x')) { close(); return; }
      if (e.target.closest('#kedit')) { editing = true; draw(); scroll(); return; }
      if (e.target.closest('#kcancel')) { if (x?.isNew) { KIT.splice(open, 1); open = -1; } editing = false; draw(); return; }
      if (e.target.closest('#khide')) { patch(x, { published: x.visible ? '0' : '1' }, y => y.visible ? `Visible. Creators see “${y.title}” in their hub and app now.` : `Hidden. Creators no longer see “${y.title}”.`); return; }
      if (e.target.closest('#kban')) { patch(x, { banner: x.banner ? '0' : '1' }, y => y.banner ? `“${y.title}” is now a banner. Drag it anywhere on the page.` : `“${y.title}” is a tile again.`); return; }
      if (e.target.closest('#kdel')) { $('#kconf').hidden = false; $('#kacts').hidden = true; return; }
      if (e.target.closest('#kdelno')) { $('#kconf').hidden = true; $('#kacts').hidden = false; return; }
      if (e.target.closest('#kdelyes')) { try { await post(`/admin/kit/${x.id}/delete`, {}); undo = { x, at: open }; KIT.splice(open, 1); open = -1; editing = false; draw(); ksay('', `Deleted “${esc(x.title)}”. Creators no longer see it. <button class="kb kb-t" type="button" id="kundo">Undo</button>`); } catch (er) { fail(er); } return; }
      if (e.target.closest('#kundo') && undo) { try { await post(`/admin/kit/${undo.x.id}/restore`, {}); KIT.splice(undo.at, 0, undo.x); undo = null; draw(); saveOrder(); ksay('Restored. Creators see it again.'); } catch (er) { fail(er); } return; }
      const ad = e.target.closest('[data-add]'); if (ad) { ad.closest('details').open = false; const k = ad.dataset.add; KIT.unshift({ id: 'new', isNew: true, title: '', caption: '', type: k === 'image' ? 'image' : 'reel', platform: 'any', visible: true, banner: k === 'banner', media: '', kind: '', image: '', creators: 0, clicks: 0, newKind: k }); filt = 'all'; $$('.kfil button').forEach(b => b.classList.toggle('on', b.dataset.k === 'all')); open = 0; editing = true; draw(); scroll(); return; }
      if (!e.target.closest('.kpanel,.kt,.kaddm') && open >= 0) close();
    });
    document.addEventListener('input', e => { if (e.target.classList.contains('kp-cp')) e.target.parentNode.querySelector('.kp-cc').textContent = e.target.value.length + ' of 2200'; });
    // Replace an existing piece's photo or video: pick a file or drop one on the preview. It saves straight away.
    const swap = async file => { const x = KIT[open]; if (!x || x.isNew || !file) return; const art = $('.kpanel .kp-art'); art?.classList.add('busy');
      try { const fd = new FormData(); fd.set('media', file); const it = (await post(`/admin/kit/${x.id}/media`, {}, fd)).item;
        Object.assign(x, { media: it.media_url, kind: it.media_kind, image: it.image_url, type: it.item_type }); draw(); covers(); ksay(`Updated. “${esc(x.title)}” now uses ${it.media_kind === 'video' ? 'the new video' : 'the new photo'}.`);
      } catch (er) { art?.classList.remove('busy'); fail(er); } };
    document.addEventListener('change', e => { if (e.target.name === 'kswap') swap(e.target.files[0]); });
    grid.addEventListener('dragover', e => { const a = e.target.closest('.kpanel .kp-art'); if (a && !dragId && e.dataTransfer.types.includes('Files')) { e.preventDefault(); a.classList.add('over'); } });
    grid.addEventListener('dragleave', e => e.target.closest('.kp-art')?.classList.remove('over'));
    grid.addEventListener('drop', e => { const a = e.target.closest('.kpanel .kp-art'); if (!a || dragId || !e.dataTransfer.files.length) return; e.preventDefault(); e.stopPropagation(); a.classList.remove('over');
      const inp = a.querySelector('input[name=media]'); if (inp) { inp.files = e.dataTransfer.files; inp.dispatchEvent(new Event('change', { bubbles: true })); } else swap(e.dataTransfer.files[0]); }, true);
    document.addEventListener('change', e => { if (e.target.name === 'media') { const f = e.target.files[0], pic = e.target.closest('.kp-art'); if (f) { pic.querySelector('.kp-drop small').textContent = f.name; if (f.type.startsWith('image/')) pic.style.setProperty('--img', `url(${URL.createObjectURL(f)})`); } } });
    document.addEventListener('submit', async e => {
      if (e.target.id !== 'kform') return; e.preventDefault(); const x = KIT[open], f = new FormData(e.target), p = e.target.closest('.kpanel');
      const flag = k => f.get(k) ? '1' : '0';
      try {
        if (x.isNew) {
          const file = $('input[name=media]', p)?.files[0]; if (!file) { ksay('Choose a photo or video first.'); return; }
          const fd = new FormData(); fd.set('type', x.newKind); fd.set('title', f.get('title')); fd.set('body', f.get('body')); fd.set('media', file);
          await post('/admin/kit/new', {}, fd); sessionStorage.setItem('kmsg', `Added. “${f.get('title') || 'Untitled'}” is live in every creator’s hub and app.`); location.reload(); return;
        }
        await patch(x, { title: f.get('title'), body: f.get('body'), item_type: f.get('item_type'), platform: f.get('platform'), published: flag('published'), banner: flag('banner') }, y => `Saved. “${y.title}” is ${y.visible ? 'live in every creator’s hub and app' : 'hidden from creators'}${y.banner ? ', shown as a banner' : ''}.`);
        open = -1; editing = false; draw();
      } catch (er) { fail(er); }
    });
    addEventListener('keydown', e => { if (e.key === 'Escape' && open >= 0) close(); if (e.key === '/' && !typing() && !e.metaKey) { e.preventDefault(); $('#kq').focus(); } });
    $('#kq').addEventListener('input', draw);
    // Drag to reorder. Banners drag like tiles. The order is saved on drop.
    grid.addEventListener('dragstart', e => { const t = e.target.closest('.kt'); if (!t) return; dragId = t.dataset.id; open = -1; editing = false; $$('.kpanel', grid).forEach(p => p.remove()); t.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
    grid.addEventListener('dragend', () => { $$('.drag,.dl,.dr', grid).forEach(x => x.classList.remove('drag', 'dl', 'dr')); dragId = null; });
    grid.addEventListener('dragover', e => { const t = e.target.closest('.kt'); if (!dragId || !t) return; e.preventDefault(); const r = t.getBoundingClientRect(), after = t.classList.contains('kban') ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2; $$('.dl,.dr', grid).forEach(x => x !== t && x.classList.remove('dl', 'dr')); t.classList.toggle('dr', after); t.classList.toggle('dl', !after); });
    grid.addEventListener('drop', e => { const t = e.target.closest('.kt'); if (!dragId || !t) return; e.preventDefault(); const from = KIT.findIndex(x => x.id === dragId); let to = +t.dataset.i + (t.classList.contains('dr') ? 1 : 0); const x = KIT[from]; if (to > from) to--; KIT.splice(from, 1); KIT.splice(to, 0, x); dragId = null; draw(); saveOrder().then(() => ksay(`Moved “${x.title}”. Creators see the new order in their hub and app.`)); });
    draw(); const m = sessionStorage.getItem('kmsg'); if (m) { sessionStorage.removeItem('kmsg'); ksay(m); }
  }

  // ---- Drafts waiting: tick several and approve them together. A cover plays while it is pointed at.
  const dq = $('[data-pick]'); if (dq) {
    const boxes = $$('.dq-k input', dq), all = $('[data-pick-all]', dq), go = $('button[type=submit]', dq), n = $('[data-pick-n]', dq);
    const draw = () => { const on = boxes.filter(b => b.checked).length; all.checked = on === boxes.length; all.indeterminate = on > 0 && on < boxes.length; go.disabled = !on; go.textContent = on ? `Approve ${on}` : 'Approve selected'; n.textContent = on ? `${on} selected` : ''; };
    all.addEventListener('change', () => { boxes.forEach(b => { b.checked = all.checked; }); draw(); });
    dq.addEventListener('change', draw); dq.addEventListener('submit', () => { setTimeout(() => { go.disabled = true; }); }); addEventListener('pageshow', draw); draw();
  }
  if (matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches) $$('.dq-t a').forEach(a => { const v = $('video', a); if (!v) return; a.addEventListener('mouseenter', () => { v.play().catch(() => {}); }); a.addEventListener('mouseleave', () => v.pause()); });
})();
