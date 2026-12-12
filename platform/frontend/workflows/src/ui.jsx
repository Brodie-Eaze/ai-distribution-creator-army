import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';

const root = document.getElementById('wf-root');
export const CSRF = root?.dataset.csrf || '';
const BASE = '/admin/workflows/api';

// One fetch for the builder API. Errors carry the server's plain message.
export async function api(path = '', body) {
  const r = await fetch(BASE + path, body === undefined ? { headers: { Accept: 'application/json' } }
    : { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ csrf: CSRF, ...body }) });
  let data = null; try { data = await r.json(); } catch { /* not JSON: a sign in page or an outage */ }
  if (r.redirected || r.status === 401 || r.status === 403) { location.href = '/admin'; throw new Error('Sign in again'); }
  if (!r.ok || !data) throw new Error(data?.error || 'That did not work. Reload and try again.');
  return data;
}
export function useData(path) {
  const [data, setData] = useState(null), [error, setError] = useState('');
  const load = useCallback(() => api(path).then(d => { setData(d); setError(''); }, e => setError(e.message)), [path]);
  useEffect(() => { load(); }, [load]);
  return { data, error, reload: load };
}

// The console's own toaster (frontend/ui.js markup), so builder messages look like every other page.
export function toast(title) {
  const box = document.querySelector('.toaster'); if (!box) return;
  const t = document.createElement('div'), b = document.createElement('b');
  t.className = 'toast'; t.setAttribute('role', 'status'); b.textContent = title; t.append(b); box.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 150); }, 4000);
}

export const cn = (...a) => a.filter(Boolean).join(' ');
export const ago = t => {
  if (!t) return ''; const s = (Date.now() - new Date(t)) / 1000;
  if (s < 60) return 'Just now'; if (s < 3600) return `${Math.floor(s / 60)} min ago`; if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};
export const when = t => t ? new Date(t).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';

function useEscape(open, close) {
  useEffect(() => { if (!open) return; const k = e => e.key === 'Escape' && close(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [open, close]);
}
export function Sheet({ open, close, title, children }) {
  useEscape(open, close);
  if (!open) return null;
  return <div className="wf-layer" onMouseDown={e => e.target === e.currentTarget && close()}>
    <aside className="wf-sheet" role="dialog" aria-modal="true" aria-label={title}>
      <header><h2>{title}</h2><button className="btn ghost sq" aria-label="Close" onClick={close}><X size={16} /></button></header>
      <div className="wf-sheet-body">{children}</div>
    </aside>
  </div>;
}
export function Dialog({ open, close, title, children, footer }) {
  useEscape(open, close);
  if (!open) return null;
  return <div className="wf-layer center" onMouseDown={e => e.target === e.currentTarget && close()}>
    <div className="wf-dialog" role="dialog" aria-modal="true" aria-label={title}>
      <header><h2>{title}</h2><button className="btn ghost sq" aria-label="Close" onClick={close}><X size={16} /></button></header>
      <div className="wf-dialog-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </div>
  </div>;
}
// Ask before anything that cannot be taken back.
export function useConfirm() {
  const [q, setQ] = useState(null);
  const ask = opts => setQ(opts);
  const dialog = <Dialog open={!!q} close={() => setQ(null)} title={q?.title || ''} footer={<><button className="btn ghost" onClick={() => setQ(null)}>Cancel</button><button className="btn primary" onClick={async () => { const r = q.run; setQ(null); await r(); }}>{q?.label}</button></>}>{q?.text && <p className="wf-mute">{q.text}</p>}</Dialog>;
  return { ask, dialog };
}
