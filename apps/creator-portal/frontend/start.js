// Setup page behaviour. Two small jobs, both off the page CSP's no-inline-script rule:
// a copied link counts as step 6 done, and the agreement page prints.
(() => {
  document.addEventListener('click', e => {
    const c = e.target.closest('[data-copied-post]');
    if (c) fetch(c.dataset.copiedPost, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csrf: c.dataset.csrf }) });
    if (e.target.closest('[data-print]')) window.print();
  });
})();
