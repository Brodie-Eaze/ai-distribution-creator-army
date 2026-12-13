import { useState } from 'react';
import { GitBranch, Plus, Search } from 'lucide-react';
import { api, ago, cn, Dialog, toast, useConfirm, useData } from './ui.jsx';

export const WORD = { draft: 'Draft', published: 'Published', paused: 'Paused', archived: 'Archived' };
const go = id => { location.href = `/admin/workflows/${id}`; };

/** Every workflow. Ported from AMALA's Workflows screen. */
export function List() {
  const q = useData(''), { ask, dialog } = useConfirm();
  const [moving, setMoving] = useState(null), [find, setFind] = useState(''), [show, setShow] = useState('live'), [folder, setFolder] = useState(''), [making, setMaking] = useState(false), [name, setName] = useState(''), [newFolder, setNewFolder] = useState('');
  const d = q.data;
  if (q.error) return <p className="wf-mute wf-pad">{q.error}</p>;
  if (!d) return <p className="wf-mute wf-pad">Loading</p>;
  const label = t => d.catalog.triggers[t]?.label;
  const folders = [...new Set(d.workflows.map(w => w.folder).filter(Boolean))].sort();
  const list = d.workflows.filter(w => (show === 'live' ? w.status !== 'archived' : w.status === show) && (!folder || w.folder === folder) && w.name.toLowerCase().includes(find.toLowerCase()));
  const run = async (f, ok) => { try { const r = await f(); if (ok) toast(ok); return r; } catch (e) { toast(e.message); } };
  const create = () => run(async () => go((await api('', { name, folder: newFolder })).id));
  const row = (id, action, ok) => run(async () => { await api(`/${id}`, { action }); await q.reload(); }, ok);
  const actions = w => <span className="wf-acts">
    <button className="btn ghost small" onClick={() => run(async () => go((await api('', { name: `${w.name} copy`.slice(0, 120), folder: w.folder, from: w.id })).id))}>Copy</button>
    {w.status !== 'archived' && <button className="btn ghost small" onClick={() => { setNewFolder(w.folder); setMoving(w); }}>Move</button>}
    {w.status === 'published' && <button className="btn ghost small" onClick={() => row(w.id, 'pause', 'Paused')}>Pause</button>}
    {w.status === 'paused' && <button className="btn ghost small" onClick={() => row(w.id, 'resume', 'Resumed')}>Resume</button>}
    {w.status !== 'archived' && !w.sys && <button className="btn ghost small" onClick={() => ask({ title: `Archive ${w.name}?`, text: w.active ? `${w.active} ${w.active === 1 ? 'person is' : 'people are'} in it now.` : '', label: 'Archive', run: () => row(w.id, 'archive', 'Archived') })}>Archive</button>}
  </span>;
  return (
    <div className="wf-list">
      <div className="wf-tools">
        <label className="wf-search"><Search size={16} /><input aria-label="Search workflows" value={find} onChange={e => setFind(e.target.value)} placeholder="Search" /></label>
        {folders.length > 0 && <select aria-label="Folder" value={folder} onChange={e => setFolder(e.target.value)}><option value="">All folders</option>{folders.map(f => <option key={f}>{f}</option>)}</select>}
        <div className="wf-seg" role="group" aria-label="Status">{[['live', 'All'], ['published', 'Published'], ['draft', 'Draft'], ['paused', 'Paused'], ['archived', 'Archived']].map(([k, l]) => <button key={k} aria-pressed={show === k} onClick={() => setShow(k)} className={cn(show === k && 'on')}>{l}</button>)}</div>
        <button className="btn primary push" onClick={() => setMaking(true)}><Plus size={16} />New workflow</button>
      </div>
      {list.length === 0 ? <div className="wf-empty"><GitBranch size={18} /><p>{d.workflows.length ? 'Nothing matches that.' : 'No workflows yet.'}</p></div> : (
        <div className="table-wrap"><table className="wf-table">
          <thead><tr><th scope="col">Name</th><th scope="col">Starts when</th><th scope="col" className="r">In it now</th><th scope="col" className="r">Finished</th><th scope="col">Edited</th><th scope="col"><span className="sr">Actions</span></th></tr></thead>
          <tbody>{list.map(w => (
            <tr key={w.id}>
              <td><a href={`/admin/workflows/${w.id}`} className="wf-name"><b>{w.name}</b><span>{[WORD[w.status], w.version ? `version ${w.version}` : '', w.folder].filter(Boolean).join(', ')}</span></a></td>
              <td className="wf-mute">{label(w.trigger) || 'Not set'}</td>
              <td className="r num">{w.active}</td><td className="r num">{w.finished}</td>
              <td className="wf-mute">{ago(w.updated_at)}</td>
              <td className="r">{actions(w)}</td>
            </tr>))}</tbody>
        </table></div>)}
      {dialog}
      <Dialog open={!!moving} close={() => setMoving(null)} title="Move to a folder" footer={<button className="btn primary" onClick={() => run(async () => { await api(`/${moving.id}`, { action: 'folder', folder: newFolder }); setMoving(null); setNewFolder(''); await q.reload(); }, 'Moved')}>Move</button>}>
        <label className="wf-field"><span>Folder</span><input aria-label="Folder" autoFocus value={newFolder} maxLength={60} list="wf-folders" onChange={e => setNewFolder(e.target.value)} /></label>
      </Dialog>
      <Dialog open={making} close={() => setMaking(false)} title="New workflow" footer={<button className="btn primary" disabled={!name.trim()} onClick={create}>Create</button>}>
        <label className="wf-field"><span>Name</span><input aria-label="Workflow name" autoFocus value={name} maxLength={120} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && name.trim() && create()} /></label>
        <label className="wf-field"><span>Folder, optional</span><input aria-label="Folder name" value={newFolder} maxLength={60} list="wf-folders" onChange={e => setNewFolder(e.target.value)} /></label>
      </Dialog>
      <datalist id="wf-folders">{folders.map(f => <option key={f} value={f} />)}</datalist>
    </div>
  );
}
