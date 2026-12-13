// Small UI layer shared by the hub and the console (shadcn behaviours in plain JS). Loaded from 'self', so the CSP allows it.
// Runs in <head> so the saved sidebar state applies before the first paint; DOM work waits for DOMContentLoaded.
const root = document.documentElement;
try { root.classList.toggle('sb-off', localStorage.getItem('sb') === '0'); } catch { /* storage blocked: default expanded */ }
const toggleSidebar = () => { const off = root.classList.toggle('sb-off'); try { localStorage.setItem('sb', off ? '0' : '1'); } catch { /* ignore */ } };
const POPS = 'details.menu[open], details.bell[open], details.fmenu[open]';

document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && k === 'k') { e.preventDefault(); return palette.open(); }
  if ((e.metaKey || e.ctrlKey) && k === 'b' && document.querySelector('.sidebar')) { e.preventDefault(); return toggleSidebar(); }
  if (e.key === 'Escape') document.querySelectorAll(POPS).forEach(d => { d.open = false; d.querySelector('summary')?.focus(); });
  // Dropdown menus: arrow keys move between items.
  const pop = (e.key === 'ArrowDown' || e.key === 'ArrowUp') && document.activeElement?.closest('details[open]:is(.menu,.fmenu,.bell)');
  if (pop) {
    const items = [...pop.querySelectorAll('.pop a, .pop button:not([disabled])')], i = items.indexOf(document.activeElement);
    if (items.length) { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length + (i < 0 && e.key === 'ArrowUp' ? 1 : 0)) % items.length].focus(); }
  }
});
document.addEventListener('click', e => {
  if (e.target.closest('[data-sidebar]')) toggleSidebar();
  if (e.target.closest('[data-cmdk]')) palette.open();
  // Clicking outside an open dropdown closes it.
  document.querySelectorAll('details.menu[open], details.bell[open], details.fmenu[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; });
});
// Opening one popover or modal closes the others, except the ones it sits inside.
document.addEventListener('toggle', e => {
  const d = e.target;
  if (!(d instanceof HTMLDetailsElement) || !d.open || !d.matches('.menu, .bell, .fmenu')) return;
  document.querySelectorAll(POPS).forEach(o => { if (o !== d && !o.contains(d)) o.open = false; });
}, true);
// ---- Dialog and Sheet on native <dialog>: top layer, focus trap and Esc come from the browser.
let opener = null;
function openDialog(d, from = null) {
  if (d.parentElement !== document.body) document.body.append(d); // out of menus that close behind it
  // Footer: Cancel beside the form's own submit button, added once.
  const f = d.querySelector('form'), sub = f && [...f.querySelectorAll(':scope > button[type=submit]')].pop();
  if (sub && !f.querySelector('.mfoot')) {
    const foot = document.createElement('div'), c = document.createElement('button');
    foot.className = 'mfoot'; c.type = 'button'; c.className = 'btn outline'; c.dataset.close = ''; c.textContent = 'Cancel';
    sub.classList.remove('wide'); sub.after(foot); foot.append(c, sub);
  }
  opener = from; document.querySelectorAll(POPS).forEach(o => { o.open = false; });
  d.showModal(); root.classList.add('modal-open');
  d.querySelector('input:not([type=hidden]):not([readonly]), select, textarea')?.focus();
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-dialog]');
  if (t) { e.preventDefault(); const d = document.getElementById(t.dataset.dialog); if (d) openDialog(d, t); return; }
  const c = e.target.closest('[data-close]');
  if (c) return c.closest('dialog')?.close();
  if (e.target instanceof HTMLDialogElement && e.target.matches('dialog.modal')) e.target.close(); // backdrop click
  const back = e.target.closest('[data-back]');
  if (back && history.length > 1) { e.preventDefault(); history.back(); }
});
document.addEventListener('close', e => {
  if (!e.target.matches?.('dialog.modal')) return;
  if (!document.querySelector('dialog.modal[open]')) root.classList.remove('modal-open');
  opener?.focus(); opener = null;
}, true);
// Validation: the message shows under the field (not the browser bubble), linked with aria-describedby; typing clears it.
// An edit form gets .dirty on its first change, which shows its save bar.
let firstInvalid = null;
document.addEventListener('invalid', e => {
  const el = e.target; e.preventDefault(); el.setAttribute('aria-invalid', 'true');
  const id = (el.id || el.name || 'field') + '-err', anchor = el.closest('.unitin, .radios, label.check') || el;
  let p = document.getElementById(id);
  if (!p) { p = document.createElement('p'); p.className = 'error fielderr'; p.id = id; anchor.after(p); }
  p.textContent = el.validationMessage;
  el.setAttribute('aria-describedby', [...new Set([...(el.getAttribute('aria-describedby') || '').split(' ').filter(Boolean), id])].join(' '));
  if (!firstInvalid) { firstInvalid = el; el.focus(); setTimeout(() => { firstInvalid = null; }); }
}, true);
document.addEventListener('input', e => {
  const el = e.target;
  el.form?.classList.add('dirty');
  if (!el.getAttribute?.('aria-invalid')) return;
  el.removeAttribute('aria-invalid');
  const id = (el.id || el.name || 'field') + '-err';
  document.getElementById(id)?.remove();
  const rest = (el.getAttribute('aria-describedby') || '').split(' ').filter(x => x && x !== id).join(' ');
  rest ? el.setAttribute('aria-describedby', rest) : el.removeAttribute('aria-describedby');
});
document.addEventListener('change', e => e.target.form?.classList.add('dirty'));
// "Show more" on clamped post text.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-more]');
  if (!b) return;
  const body = document.getElementById(b.dataset.more);
  body.classList.toggle('open');
  b.textContent = body.classList.contains('open') ? 'Show less' : b.dataset.label || 'Show more';
});

// ---- Toast (sonner style) after a save. A POST that redirected succeeded; an error page renders without a redirect.
const toast = (title, desc = '') => {
  const box = document.querySelector('.toaster');
  if (!box) return;
  const t = document.createElement('div'), h = document.createElement('b');
  t.className = 'toast'; t.setAttribute('role', 'status'); h.textContent = title; t.append(h);
  if (desc) { const p = document.createElement('span'); p.textContent = desc; t.append(p); }
  const x = document.createElement('button'); x.type = 'button'; x.className = 'tclose'; x.setAttribute('aria-label', 'Close'); x.textContent = '×';
  const bye = () => { t.classList.add('out'); setTimeout(() => t.remove(), 150); };
  x.addEventListener('click', bye); t.append(x); box.append(t);
  setTimeout(bye, 4000);
};
document.addEventListener('submit', e => {
  const f = e.target;
  if (f.method !== 'post' || /\/(login|logout)$/.test(new URL(f.action).pathname)) return;
  const b = e.submitter, label = b?.dataset.toast || (b?.textContent || '').replace(/\s+/g, ' ').trim();
  try { sessionStorage.setItem('toast', label); sessionStorage.setItem('toastNamed', b?.dataset.toast ? '1' : '0'); sessionStorage.setItem('lastForm', f.getAttribute('action')); } catch { /* ignore */ }
  // Loading state: disabled after the submit event so the button's own name and value still go with the form.
  if (b) { b.setAttribute('aria-busy', 'true'); setTimeout(() => { b.disabled = true; }); }
});
// Coming back (Back button, bfcache): re-enable buttons, and show the error the server gave on the form that sent it.
window.addEventListener('pageshow', () => {
  document.querySelectorAll('button[aria-busy=true]').forEach(b => { b.removeAttribute('aria-busy'); b.disabled = false; });
  let err = null, action = null; try { err = sessionStorage.getItem('formError'); action = sessionStorage.getItem('lastForm'); } catch { /* ignore */ }
  if (!err || document.querySelector('.errbox')) return;
  try { sessionStorage.removeItem('formError'); } catch { /* ignore */ }
  const f = [...document.forms].find(x => x.getAttribute('action') === action);
  if (!f) return toast('That did not go through', err);
  f.querySelector('.formerr')?.remove();
  const p = document.createElement('p'); p.className = 'error formerr'; p.setAttribute('role', 'alert'); p.textContent = err; f.prepend(p);
  const d = f.closest('dialog.modal'); if (d && !d.open) openDialog(d);
});

// ---- Tables: search filter, client sort, pagination, export, columns.
const tableFor = el => el.closest('.toolbar').parentElement.querySelector('.table-wrap table');
const rowsOf = t => [...t.tBodies[0].rows].filter(r => !r.hidden);
const pagers = new Map();
document.addEventListener('input', e => {
  if (!e.target.matches('[data-filter]')) return;
  const t = tableFor(e.target), v = e.target.value.trim().toLowerCase(), hide = r => { r.hidden = !!v && !r.textContent.toLowerCase().includes(v); };
  if (t) { [...t.tBodies[0].rows].forEach(hide); pagers.get(t)?.(1); }
  // Card pages (content kit): the same box narrows the cards.
  else e.target.closest('.toolbar').parentElement.querySelectorAll('.posts > article').forEach(hide);
});
// Export downloads the visible rows as CSV. Cells that could run as a spreadsheet formula get a leading quote.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-export]'), t = b && tableFor(b);
  if (!t) return;
  const heads = [...t.tHead.rows[0].cells].map(c => c.textContent.trim()), keep = heads.map((h, i) => h ? i : -1).filter(i => i >= 0);
  const cell = c => { const x = c.cloneNode(true); x.querySelectorAll('.sr,.av24,.hov,details,form').forEach(n => n.remove()); return x.textContent.replace(/\s+/g, ' ').trim(); };
  const csv = [keep.map(i => heads[i]), ...rowsOf(t).map(r => keep.map(i => r.cells[i] ? cell(r.cells[i]) : ''))]
    .map(r => r.map(v => '"' + v.replace(/"/g, '""').replace(/^[=+\-@]/, "'$&") + '"').join(',')).join('\r\n') + '\r\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = (document.querySelector('h1')?.textContent.trim().toLowerCase().replace(/\W+/g, '-') || 'export') + '.csv';
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
const sortValue = c => { if (c?.dataset.sort) return +c.dataset.sort; const s = (c?.textContent || '').replace(/\s+/g, ' ').trim(), n = s.replace(/^[A-Z]{3} /, '').replace(/[$,%]/g, ''); return n !== '' && !isNaN(n) ? +n : s.toLowerCase(); };
function sortable(t) {
  const body = t.tBodies[0];
  if (!t.tHead || !body || body.rows.length < 2 || t.closest('.figs') || body.querySelector('tr.expand') || t.tHead.querySelector('a')) return;
  [...t.tHead.rows[0].cells].forEach((th, i) => {
    if (!th.textContent.trim()) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'sortbtn'; b.append(...th.childNodes); th.append(b);
    b.insertAdjacentHTML('beforeend', '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 15l5 5 5-5M7 9l5-5 5 5"/></svg>');
    b.addEventListener('click', () => {
      const dir = th.getAttribute('aria-sort') === 'ascending' ? -1 : 1;
      t.tHead.querySelectorAll('[aria-sort]').forEach(x => x.removeAttribute('aria-sort'));
      th.setAttribute('aria-sort', dir === 1 ? 'ascending' : 'descending');
      [...body.rows].sort((a, z) => { const x = sortValue(a.cells[i]), y = sortValue(z.cells[i]); return (x > y ? 1 : x < y ? -1 : 0) * dir; }).forEach(r => body.append(r));
      pagers.get(t)?.(1);
    });
  });
}
// The pager bar under a table: rows per page and previous/next, over the rows the search box leaves.
function pager(bar) {
  const wrap = bar.previousElementSibling?.matches('.table-wrap') ? bar.previousElementSibling : bar.parentElement.querySelector('.table-wrap'), t = wrap?.querySelector('table');
  if (!t) return;
  // A list that fits on one page needs no pager.
  if (t.tBodies[0].rows.length <= 25) { bar.hidden = true; return; }
  const sel = bar.querySelector('.rpp select'), [prev, next] = bar.querySelectorAll('.pgb'), label = bar.querySelector('.pg');
  sel.innerHTML = '';
  for (const n of [25, 50, 100, 0]) sel.add(new Option(n ? String(n) : 'All', String(n)));
  let page = 1;
  const draw = p => {
    const rows = [...t.tBodies[0].rows].filter(r => !r.hidden), size = +sel.value || rows.length || 1, pages = Math.max(1, Math.ceil(rows.length / size));
    page = Math.min(Math.max(1, p ?? page), pages);
    [...t.tBodies[0].rows].forEach(r => r.classList.remove('pg-off'));
    rows.forEach((r, i) => r.classList.toggle('pg-off', i < (page - 1) * size || i >= page * size));
    prev.disabled = page <= 1; next.disabled = page >= pages;
    label.childNodes.forEach(n => { if (n.nodeType === 3) n.textContent = `Page ${page} of ${pages}`; });
  };
  sel.addEventListener('change', () => draw(1)); prev.addEventListener('click', () => draw(page - 1)); next.addEventListener('click', () => draw(page + 1));
  pagers.set(t, draw); draw(1);
}

// ---- Area chart tooltip: a hairline at the hovered day and a small card with each series.
function chartTip(fig) {
  let data; try { data = JSON.parse(fig.dataset.chart); } catch { return; }
  if (!data.r.length) return;
  const tip = document.createElement('div'), cursor = document.createElement('div');
  tip.className = 'ctip'; cursor.className = 'ccursor'; tip.hidden = cursor.hidden = true; fig.append(cursor, tip);
  const svg = fig.querySelector('svg');
  svg.addEventListener('mousemove', e => {
    const box = svg.getBoundingClientRect(), i = Math.round((e.clientX - box.left) / box.width * (data.r.length - 1)), row = data.r[Math.max(0, Math.min(data.r.length - 1, i))];
    const x = (data.r.length > 1 ? i / (data.r.length - 1) : 0) * box.width;
    tip.replaceChildren();
    const d = document.createElement('b'); d.textContent = row[0]; tip.append(d);
    data.s.forEach((name, k) => { const l = document.createElement('span'); l.className = 's' + (k + 1); l.textContent = name; const v = document.createElement('em'); v.textContent = row[k + 1]; l.append(v); tip.append(l); });
    tip.hidden = cursor.hidden = false;
    cursor.style.left = x + 'px';
    tip.style.left = Math.min(Math.max(0, x - tip.offsetWidth / 2), box.width - tip.offsetWidth) + 'px';
  });
  svg.addEventListener('mouseleave', () => { tip.hidden = cursor.hidden = true; });
}

// ---- Command palette (shadcn Command in a Dialog): pages from the sidebar and the page list, plus records from the search endpoint.
const palette = (() => {
  let dlg, input, list, items = [], sel = 0, fetched = false;
  const build = () => {
    dlg = document.createElement('dialog'); dlg.className = 'cmdk'; dlg.setAttribute('aria-label', 'Command menu');
    dlg.innerHTML = '<div class="cmdk-in"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4"/></svg><input type="text" placeholder="Type a page, creator, campaign or account" aria-label="Search" autocomplete="off" spellcheck="false"><kbd class="kbd">Esc</kbd></div><div class="cmdk-list" role="listbox"></div><div class="cmdk-foot"><span><kbd class="kbd">↑</kbd><kbd class="kbd">↓</kbd> to move</span><span><kbd class="kbd">↵</kbd> to open</span></div>';
    document.body.append(dlg);
    input = dlg.querySelector('input'); list = dlg.querySelector('.cmdk-list');
    const seen = new Set(), add = (group, title, href, meta = '') => { if (seen.has(href + title)) return; seen.add(href + title); items.push({ group, title, href, meta }); };
    document.querySelectorAll('#cmdk-pages').forEach(tp => tp.content.querySelectorAll('a').forEach(a => add(a.dataset.group || 'Pages', a.textContent, a.getAttribute('href'))));
    document.querySelectorAll('.sidebar a.ri').forEach(a => add('Pages', (a.querySelector('.tip') || a).textContent.trim(), a.getAttribute('href')));
    input.addEventListener('input', () => { sel = 0; render(); });
    input.addEventListener('keydown', e => {
      const shown = list.querySelectorAll('[role=option]');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % Math.max(1, shown.length); mark(); }
      if (e.key === 'Enter' && shown[sel]) { e.preventDefault(); location.href = shown[sel].dataset.href; }
    });
    list.addEventListener('mousemove', e => { const o = e.target.closest('[role=option]'); if (o) { sel = +o.dataset.i; mark(); } });
    list.addEventListener('click', e => { const o = e.target.closest('[role=option]'); if (o) location.href = o.dataset.href; });
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  };
  const mark = () => list.querySelectorAll('[role=option]').forEach((o, i) => { o.setAttribute('aria-selected', String(i === sel)); if (i === sel) o.scrollIntoView({ block: 'nearest' }); });
  const render = () => {
    const q = input.value.trim().toLowerCase(), groups = new Map();
    for (const it of items) if (!q || (it.title + ' ' + it.meta).toLowerCase().includes(q)) { if (!groups.has(it.group)) groups.set(it.group, []); if (groups.get(it.group).length < 8) groups.get(it.group).push(it); }
    list.replaceChildren(); let i = 0;
    for (const [g, its] of groups) {
      const h = document.createElement('p'); h.className = 'cmdk-group'; h.textContent = g; list.append(h);
      for (const it of its) {
        const o = document.createElement('div'); o.setAttribute('role', 'option'); o.dataset.href = it.href; o.dataset.i = i++;
        const t = document.createElement('span'); t.textContent = it.title; o.append(t);
        if (it.meta) { const m = document.createElement('span'); m.className = 'cmdk-meta'; m.textContent = it.meta; o.append(m); }
        list.append(o);
      }
    }
    if (!fetched && document.querySelector('[data-search]')) for (let k = 0; k < 3; k++) { const s = document.createElement('div'); s.className = 'skeleton cmdk-skel'; list.append(s); }
    if (!list.children.length) { const e = document.createElement('p'); e.className = 'cmdk-empty'; e.textContent = 'No results found.'; list.append(e); }
    mark();
  };
  const load = async () => {
    const src = document.querySelector('[data-search]')?.dataset.search;
    if (fetched || !src) { fetched = true; return; }
    try { const r = await fetch(src, { credentials: 'same-origin' }); if (r.ok) for (const [group, title, href, meta] of await r.json()) items.push({ group, title, href, meta: meta || '' }); } catch { /* offline: pages only */ }
    fetched = true; render();
  };
  return { open() { if (!document.querySelector('.sidebar')) return; if (!dlg) build(); if (dlg.open) return dlg.close(); input.value = ''; sel = 0; render(); dlg.showModal(); input.focus(); load(); } };
})();

document.addEventListener('DOMContentLoaded', () => {
  // Columns menu: one checkbox per named column, hides that column's cells.
  document.querySelectorAll('[data-cols]').forEach(pop => {
    const t = tableFor(pop);
    if (!t) return pop.closest('details').remove();
    [...t.tHead.rows[0].cells].forEach((th, i) => {
      const name = th.textContent.replace(/[↑↓]/g, '').trim();
      if (!name) return;
      const l = document.createElement('label'), box = document.createElement('input');
      l.className = 'check'; box.type = 'checkbox'; box.checked = true;
      box.addEventListener('change', () => [...t.rows].forEach(r => { if (r.cells[i]) r.cells[i].hidden = !box.checked; }));
      l.append(box, ' ' + name); pop.append(l);
    });
  });
  document.querySelectorAll('.table-wrap table').forEach(sortable);
  document.querySelectorAll('.tfootbar').forEach(pager);
  document.querySelectorAll('figure.area[data-chart]').forEach(chartTip);
  // The menu's Add content link opens the Add dialog; a dialog the server marks open opens at once.
  if (location.hash === '#add') document.querySelector('.phact [data-dialog]')?.click();
  document.querySelector('dialog.modal[data-open]') && openDialog(document.querySelector('dialog.modal[data-open]'));
  // Error page: keep the message so the form shows it after Go back.
  const eb = document.querySelector('.errbox p'); if (eb) try { sessionStorage.setItem('formError', eb.textContent); } catch { /* ignore */ }
  // Bulk selection: the floating bar shows while rows are ticked; the header box ticks every visible row.
  document.querySelectorAll('form[data-bulk]').forEach(f => {
    const bar = f.querySelector('.bulkbar'), boxes = () => [...f.querySelectorAll('tbody input[type=checkbox]')], all = f.querySelector('[data-selall]');
    const sync = () => { const n = boxes().filter(b => b.checked).length; bar.hidden = !n; bar.querySelector('[data-bulk-count]').textContent = `${n} selected`; if (all) { all.checked = n && n === boxes().length; all.indeterminate = n > 0 && n < boxes().length; } };
    all?.addEventListener('change', () => { boxes().forEach(b => { if (!b.closest('tr').hidden) b.checked = all.checked; }); sync(); });
    f.addEventListener('change', e => { if (e.target !== all && e.target.matches('tbody input[type=checkbox]')) sync(); });
    sync();
  });
  // Toast for the POST that brought us here.
  let label = null; try { label = sessionStorage.getItem('toast'); sessionStorage.removeItem('toast'); } catch { /* ignore */ }
  const nav = performance.getEntriesByType('navigation')[0];
  // The button's data-toast is the whole message; otherwise a plain Saved or Done.
  let named = null; try { named = sessionStorage.getItem('toastNamed'); sessionStorage.removeItem('toastNamed'); } catch { /* ignore */ }
  if (label !== null && nav && nav.redirectCount > 0 && !document.querySelector('.said')) toast(named === '1' ? label : /save|update|set|change|add|replace/i.test(label) ? 'Saved' : 'Done');
  // Console copy buttons (the hub page carries its own copy script).
  if (document.body.classList.contains('admin')) document.addEventListener('click', async e => {
    const b = e.target.closest('[data-copy]'), input = b && document.getElementById(b.dataset.copy);
    if (!input) return;
    const status = b.closest('.copyrow')?.nextElementSibling;
    try { await navigator.clipboard.writeText(input.value); if (status) status.textContent = 'Copied.'; toast('Copied'); } catch { input.select(); if (status) status.textContent = 'Select the text and copy it.'; }
  });
});
// Content composer: show the chosen image or reel at once, and take a file dropped on the tile.
document.addEventListener('DOMContentLoaded', () => {
  for (const drop of document.querySelectorAll('[data-drop]')) {
    const input = drop.querySelector('input[type=file]'), prev = drop.querySelector('.dropprev');
    const show = () => {
      const f = input.files[0]; if (!f) return;
      const el = document.createElement(f.type.startsWith('video/') ? 'video' : 'img');
      el.src = URL.createObjectURL(f); if (el.tagName === 'VIDEO') Object.assign(el, { muted: true, loop: true, autoplay: true, playsInline: true });
      prev.replaceChildren(el); drop.classList.add('has');
    };
    input.addEventListener('change', show);
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files.length) { input.files = e.dataTransfer.files; show(); } });
  }
});
// Kit reels play on hover.
document.addEventListener('DOMContentLoaded', () => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelectorAll('figure.area').forEach(f => f.classList.add('drawn'));
  for (const v of document.querySelectorAll('.kthumb video')) { const a = v.closest('.kthumb'); a.addEventListener('mouseenter', () => v.play().catch(() => {})); a.addEventListener('mouseleave', () => { v.pause(); v.currentTime = 0; }); }
});
// Live Home: refetch the page every 10s while it is open and visible, then fold in what changed.
// New rows slide in with a pink flash, the big number ticks to its new value, the chart redraws.
// Skips a round while a dialog is open or someone is typing, so nothing moves under them.
document.addEventListener('DOMContentLoaded', () => {
  const root = document.querySelector('[data-live]'); if (!root) return;
  const still = true, dot = root.querySelector('.live');
  const tick = (el, to) => {
    const from = Number(el.textContent.replace(/[^\d.-]/g, '')) || 0, end = Number(to.replace(/[^\d.-]/g, ''));
    if (still || !Number.isFinite(end) || from === end) { el.textContent = to; return; }
    const t0 = performance.now(), step = t => { const p = Math.min(1, (t - t0) / 700); el.textContent = p < 1 ? Math.round(from + (end - from) * (1 - Math.pow(1 - p, 3))).toLocaleString('en-AU') : to; if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
  };
  const swap = (sel, doc, fn) => { const a = document.querySelectorAll(sel), b = doc.querySelectorAll(sel); if (a.length === b.length) a.forEach((el, i) => fn(el, b[i])); };
  const poll = async () => {
    if (document.hidden || document.querySelector('dialog[open]') || document.activeElement?.matches('input,textarea,select')) return;
    try {
      const r = await fetch(location.href, { credentials: 'same-origin', headers: { 'x-live': '1' } });
      if (!r.ok || r.redirected) throw new Error(String(r.status));
      const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
      if (!doc.querySelector('[data-live]')) throw new Error('signed out');
      swap('.lbig', doc, (a, b) => { if (a.textContent !== b.textContent) tick(a, b.textContent); });
      swap('.lsub, .legend', doc, (a, b) => { if (a.innerHTML !== b.innerHTML) a.innerHTML = b.innerHTML; });
      swap('figure.area, .cempty', doc, (a, b) => { if (a.outerHTML.replace(/ class="[^"]*drawn[^"]*"/, '') !== b.outerHTML) { const n = b.cloneNode(true); n.classList.add('drawn'); a.replaceWith(n); if (n.matches('[data-chart]') && typeof chartTip === 'function') chartTip(n); } });
      swap('main tbody, main .rows', doc, (a, b) => {
        if (a.innerHTML === b.innerHTML) return;
        const seen = new Set([...a.children].map(x => x.textContent));
        a.innerHTML = b.innerHTML;
        for (const row of a.children) if (!seen.has(row.textContent)) row.classList.add('fresh');
      });
      swap('.lempty', doc, (a, b) => { if (a.textContent !== b.textContent) a.replaceWith(b.cloneNode(true)); });
      if (!document.querySelector('.lempty') !== !doc.querySelector('.lempty')) location.reload();
      dot?.classList.remove('off');
    } catch { dot?.classList.add('off'); }
  };
  setInterval(poll, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
});
// People lists: whole row opens the profile, Copy link, tick boxes drive the bulk bar.
document.addEventListener('DOMContentLoaded', () => {
  const t = document.querySelector('table.ptable'); if (!t) return;
  t.addEventListener('click', e => {
    if (e.target.closest('[data-copylink]')) return;
    const tr = e.target.closest('tr[data-href]');
    if (tr && !e.target.closest('a,button,input,label,form,details')) location.href = tr.dataset.href;
  });
  const bar = document.getElementById('bulk'), boxes = [...t.querySelectorAll('input[data-id]')], all = t.querySelector('[data-selall]');
  if (!bar) return;
  const sync = () => { const n = boxes.filter(b => b.checked); bar.hidden = !n.length; bar.querySelector('.bcount').textContent = `${n.length} selected`; bar.elements.ids.value = n.map(b => b.dataset.id).join(','); if (all) all.checked = n.length === boxes.length && n.length > 0; };
  boxes.forEach(b => b.addEventListener('change', sync)); all?.addEventListener('change', () => { boxes.forEach(b => { b.checked = all.checked; }); sync(); });
  bar.addEventListener('submit', e => { const a = e.submitter?.value; if (!e.submitter?.name || e.submitter.name === 'one') return; if (!confirm(`${e.submitter.textContent} for ${bar.querySelector('.bcount').textContent.replace(' selected', '')} creators?`)) e.preventDefault(); });
});

// Copy a creator's tracked link from anywhere. data-after: a mailto link that also records the step (the hidden form posts once the mail app opens).
document.addEventListener('click', e => {
  const c = e.target.closest('[data-copylink]');
  if (c) { navigator.clipboard.writeText(location.origin + '/c/' + c.dataset.copylink).then(() => typeof toast === 'function' && toast('Link copied')).catch(() => {}); return; }
  const m = e.target.closest('a[data-after]');
  if (m) setTimeout(() => document.getElementById(m.dataset.after)?.submit(), 400);
});
// One plain button per row: a table cell with several actions keeps the first and folds the rest into an Actions menu.
// Dialogs move to the body first, so a dialog opened from the menu is not hidden inside the closed menu.
document.addEventListener('DOMContentLoaded', () => {
  if (!document.body.classList.contains('admin')) return;
  for (const td of document.querySelectorAll('td')) {
    const items = [...td.children].filter(x => !x.matches('dialog'));
    if (items.length < 2 || !items.every(x => x.matches('form,.dlg,a,button'))) continue;
    const menu = document.createElement('details');
    menu.className = 'menu racts';
    menu.innerHTML = '<summary class="btn sm">Actions</summary><div class="pop"></div>';
    for (const x of items.slice(1)) { x.querySelectorAll('dialog').forEach(d => document.body.append(d)); x.querySelectorAll('.btn').forEach(b => b.classList.add('mi')); if (x.matches('a,button')) x.classList.add('mi'); menu.lastChild.append(x); }
    td.classList.add('rowacts');
    td.append(menu);
  }
});
