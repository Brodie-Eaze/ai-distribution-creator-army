import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ClipboardPaste, Copy, Maximize, Minus, Move, Plus, Redo2, Trash2, Undo2, X, Zap } from 'lucide-react';
import { ENDS, LANED, duplicateAt, insert, joinOf, lanesOf, moveTo, remove, target } from './model.mjs';
import { GROUP, iconFor, summary } from './parts.jsx';
import { SettingsTab, StepForm, TriggerForm } from './forms.jsx';
import { api, ago, cn, Dialog, Sheet, toast, useData, when } from './ui.jsx';
import { WORD } from './List.jsx';

const TABS = [['build', 'Build'], ['settings', 'Settings'], ['test', 'Test'], ['history', 'History'], ['versions', 'Versions']];
const RUN = { waiting: 'Waiting', running: 'Running', done: 'Finished', stopped: 'Stopped', failed: 'Failed' };
const OUTCOME = { entered: 'Entered', ok: 'Done', skipped: 'Skipped', waiting: 'Waiting', woke: 'Moved on', retry: 'Will retry', failed: 'Failed', stopped: 'Stopped', finished: 'Finished' };

/** The canvas for one workflow. Ported from AMALA's builder onto Creator Army's engine. */
export function Builder({ id }) {
  const q = useData(`/${id}`), cat = useData('').data?.catalog;
  const [def, setDef] = useState(null), [name, setName] = useState(''), [tab, setTab] = useState('build'), [, bump] = useState(0);
  const past = useRef([]), future = useRef([]), loaded = useRef(false), timer = useRef();
  const [errors, setErrors] = useState([]), [dirty, setDirty] = useState(false), [edited, setEdited] = useState(false), [confirming, setConfirming] = useState(false);
  useEffect(() => { if (q.data && !loaded.current) { loaded.current = true; setDef(q.data.workflow.def); setName(q.data.workflow.name); setErrors(q.data.errors); } }, [q.data]);
  const save = useCallback(async (d, n) => { const r = await api(`/${id}`, { action: 'save', def: d, name: n }); setErrors(r.errors || []); setDirty(false); }, [id]);
  const later = useCallback((d, n) => { setDirty(true); setEdited(true); clearTimeout(timer.current); timer.current = setTimeout(() => save(d, n).catch(e => { setDirty(false); toast(e.message); }), 900); }, [save]);
  const commit = d => { if (!d || !def) return; past.current.push(def); future.current = []; setDef(d); later(d, name); };
  const undo = () => { const p = past.current.pop(); if (p && def) { future.current.push(def); setDef(p); later(p, name); bump(x => x + 1); } };
  const redo = () => { const n = future.current.pop(); if (n && def) { past.current.push(def); setDef(n); later(n, name); bump(x => x + 1); } };
  useEffect(() => { // Cmd or Ctrl Z, and Shift for redo, outside text boxes
    const k = e => { if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || e.target.closest('input,textarea,select')) return; e.preventDefault(); e.shiftKey ? redo() : undo(); };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });
  if (q.error) return <p className="wf-mute wf-pad">{q.error}</p>;
  if (!def || !cat || !q.data) return <p className="wf-mute wf-pad">Loading</p>;
  const touch = matchMedia('(max-width: 639px), (max-width: 1023px) and (pointer: coarse)').matches; // moving steps about needs a pointer and room: under a finger the canvas is read only
  const w = q.data.workflow, can = w.status !== 'archived' && !touch;
  const sends = Object.values(def.steps).some(s => cat.steps[s.type]?.sends);
  const publish = async () => {
    setConfirming(false); clearTimeout(timer.current);
    try { await save(def, name); const r = await api(`/${id}`, { action: 'publish', confirm: true }); if (r.errors?.length) { setErrors(r.errors); toast(`Fix ${r.errors.length} thing${r.errors.length === 1 ? '' : 's'} first`); } else { toast(`Published version ${r.version}`); setEdited(false); } }
    catch (e) { toast(e.message); }
    q.reload();
  };
  const action = async (a, ok) => { try { await api(`/${id}`, { action: a }); toast(ok); } catch (e) { toast(e.message); } q.reload(); };
  const changed = edited || q.data.changed;
  return (
    <div className="wfb">
      <header className="wfb-head">
        <a href="/admin/workflows" aria-label="Back to workflows" className="btn ghost sq"><ArrowLeft size={16} /></a>
        <input aria-label="Workflow name" value={name} disabled={!can} maxLength={120} onChange={e => { setName(e.target.value); later(def, e.target.value); }} className="wfb-name" />
        <span className="wf-mute small">{WORD[w.status]}{w.version ? `, version ${w.version}` : ''}{dirty ? ', saving' : changed && w.version ? ', changes not published' : ''}</span>
        {can && <span className="wfb-undo"><button aria-label="Undo" title="Undo" className="btn ghost sq" disabled={!past.current.length} onClick={undo}><Undo2 size={16} /></button><button aria-label="Redo" title="Redo" className="btn ghost sq" disabled={!future.current.length} onClick={redo}><Redo2 size={16} /></button></span>}
        {can && w.status === 'published' && <button className="btn outline" onClick={() => action('pause', 'Paused')}>Pause</button>}
        {can && w.status === 'paused' && <button className="btn outline" onClick={() => action('resume', 'Resumed')}>Resume</button>}
        {can && <button className="btn primary" onClick={() => sends ? setConfirming(true) : publish()}>Publish</button>}
        {touch && <p className="wf-mute small wfb-wide">Open on a larger screen to edit.</p>}
      </header>
      <nav aria-label="Workflow sections" className="wfb-tabs">{TABS.map(([k, l]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)} className={cn(tab === k && 'on')}>{l}</button>)}</nav>
      {errors.length > 0 && tab === 'build' && <p className="wfb-errs">{errors.length} thing{errors.length === 1 ? '' : 's'} to fix before publishing: {errors[0].msg}</p>}
      <div className="wfb-body">
        {tab === 'build' && <Canvas workflowId={id} def={def} cat={cat} can={can} counts={q.data.counts} errors={errors} commit={commit} />}
        {tab === 'settings' && <SettingsTab def={def} commit={commit} can={can} cat={cat} />}
        {tab === 'test' && <TestTab id={id} flush={() => { clearTimeout(timer.current); return save(def, name); }} />}
        {tab === 'history' && <History runs={q.data.runs} def={def} cat={cat} reload={q.reload} can={can} />}
        {tab === 'versions' && <Versions list={q.data.versions} can={can} restore={async v => { try { await api(`/${id}`, { action: 'restore', version: v }); toast(`Version ${v} copied to the draft`); location.reload(); } catch (e) { toast(e.message); } }} />}
      </div>
      <Dialog open={confirming} close={() => setConfirming(false)} title="Publish and start messaging people?" footer={<><button className="btn ghost" onClick={() => setConfirming(false)}>Cancel</button><button className="btn primary" onClick={publish}>Publish</button></>} />
    </div>
  );
}

/* ---------- canvas ---------- */
function Canvas({ workflowId, def, cat, can, counts, errors, commit }) {
  const [zoom, setZoom] = useState(1), [picking, setPicking] = useState(null), [open, setOpen] = useState(null), [trigger, setTrigger] = useState(false), [clip, setClip] = useState(null);
  const area = useRef(null), drag = useRef(null);
  const fit = useCallback(() => { const a = area.current, inner = a.firstElementChild; setZoom(z => Math.max(.3, +Math.min(1, (a.clientWidth - 24) / (inner.scrollWidth / z), (a.clientHeight - 24) / (inner.scrollHeight / z)).toFixed(2))); a.scrollTo(0, 0); }, []);
  useEffect(() => { const a = area.current; if (a.clientWidth < 640) fit(); else setZoom(Math.max(.75, Math.floor(100 * Math.min(1, a.clientWidth / a.scrollWidth) - (a.scrollWidth > a.clientWidth)) / 100)); }, [fit]); // a phone opens on the whole flow, a computer on its full width while the words stay readable
  useEffect(() => { const a = area.current; if (a) a.scrollLeft = (a.scrollWidth - a.clientWidth) / 2; }, [zoom]); // the flow grows both ways, so start on its middle
  const label = useCallback(sid => { const s = def.steps[sid]; return s ? s.name || cat.steps[s.type]?.label || 'Step' : 'Step'; }, [def, cat]);
  const add = ptr => {
    if (!clip) return setPicking(ptr);
    const d = clip.mode === 'move' ? moveTo(def, clip.id, ptr) : duplicateAt(def, clip.id, ptr);
    if (!d) return toast('A branching or ending step can only go at the end of a path'); commit(d); setClip(null);
  };
  const Plus2 = ({ ptr }) => can ? <div className="wf-col"><span className="wf-v" /><button aria-label={clip ? 'Put it here' : 'Add a step'} onClick={() => add(ptr)} className={cn('wf-plus', clip && 'paste')}>{clip ? <ClipboardPaste size={12} /> : <Plus size={14} />}</button><span className="wf-v" /></div> : <span className="wf-v long" />;
  // `joins` are the steps further down that this path runs into. They are drawn once, under the point where the paths meet.
  const Chain = ({ id, ptr, seen, joins }) => {
    const s = id ? def.steps[id] : null; if (id && seen.has(id)) return null;
    const on = new Set(seen); if (id) on.add(id);
    const plus = ptr ? <Plus2 ptr={ptr} /> : <span className="wf-v long" />;
    if (id && joins.has(id)) return plus;
    return <div className="wf-col">{plus}{!s ? <span aria-hidden="true" className="wf-dot" /> : <><Node s={s} /><After s={s} seen={on} joins={joins} /></>}</div>;
  };
  const After = ({ s, seen, joins }) => {
    if (ENDS.has(s.type)) return null;
    if (LANED.has(s.type)) { const join = joinOf(def, s); return <><Lanes lanes={lanesOf(s)} seen={seen} joins={join ? new Set(joins).add(join) : joins} join={join} />{join && <Chain id={join} ptr={null} seen={seen} joins={joins} />}</>; }
    return <Chain id={s.next ?? null} ptr={{ from: s.id, slot: 'next' }} seen={seen} joins={joins} />;
  };
  const Lanes = ({ lanes, seen, joins, join }) => <><span className="wf-v" /><div className={cn('wf-lanes', join && 'joined')}>{lanes.map((l, i) => (
    <div key={i} className="wf-lane">
      {lanes.length > 1 && <span className={cn('wf-h', i === 0 ? 'first' : i === lanes.length - 1 ? 'last' : '')} />}
      <span className="wf-v top" />
      <span className="wf-lane-label">{l.label}</span>
      <Chain id={target(def, l.ptr)} ptr={l.ptr} seen={seen} joins={joins} />
      {join && <><span className="wf-v fill" /><span className={cn('wf-h foot', i === 0 ? 'first' : i === lanes.length - 1 ? 'last' : '')} /></>}
    </div>))}</div></>;
  const Node = ({ s }) => {
    const T = cat.steps[s.type], Icon = iconFor(s.type), line = summary(s, cat, label), c = counts[s.id], bad = errors.filter(e => e.step === s.id);
    return (
      <div className="wf-nodewrap">
        <button onClick={() => setOpen(s.id)} aria-label={s.name || T?.label} className={cn('wf-node', bad.length > 0 && 'bad', open === s.id && 'sel')}>
          <span className="wf-node-top"><span className={cn('wf-ic', T?.group === 'Logic' && 'logic')}><Icon size={16} /></span><span className="wf-node-txt"><b>{s.name || T?.label || s.type}</b>{line && <span>{line}</span>}</span></span>
          {c?.here || c?.passed ? <span className="wf-counts"><span>{c.here || 0} here</span><span>{c.passed || 0} passed</span></span> : null}
          {bad[0] && <span className="wf-bad">{bad[0].msg}</span>}
        </button>
        {can && <span className="wf-tools-node">
          <button aria-label="Move step" title="Move" onClick={() => setClip({ mode: 'move', id: s.id })}><Move size={14} /></button>
          <button aria-label="Duplicate step" title="Duplicate" onClick={() => setClip({ mode: 'copy', id: s.id })}><Copy size={14} /></button>
          <button aria-label="Delete step" title="Delete" onClick={() => commit(remove(def, s.id))}><Trash2 size={14} /></button>
        </span>}
      </div>
    );
  };
  const onDown = e => { if (e.target.closest('button,input,select,textarea')) return; const a = area.current; drag.current = { x: e.clientX, y: e.clientY, l: a.scrollLeft, t: a.scrollTop }; };
  const onMove = e => { const d = drag.current, a = area.current; if (d && a) { a.scrollLeft = d.l - (e.clientX - d.x); a.scrollTop = d.t - (e.clientY - d.y); } };
  const T = cat.triggers[def.trigger.type], bad = errors.filter(e => e.step === null);
  return (
    <div className="wf-stage">
      <div className="wf-zoom">
        <button aria-label="Zoom out" onClick={() => setZoom(z => Math.max(.3, +(z - .1).toFixed(1)))}><Minus size={16} /></button>
        <span className="num">{Math.round(zoom * 100)}%</span>
        <button aria-label="Zoom in" onClick={() => setZoom(z => Math.min(1.4, +(z + .1).toFixed(1)))}><Plus size={16} /></button>
        <button aria-label="Fit to screen" onClick={fit}><Maximize size={16} /></button>
      </div>
      {clip && <p className="wf-clip">{clip.mode === 'move' ? 'Moving' : 'Duplicating'} {label(clip.id)}. Pick a spot.<button aria-label="Cancel" onClick={() => setClip(null)}><X size={14} /></button></p>}
      <div ref={area} role="application" aria-label="Workflow canvas" onMouseDown={onDown} onMouseMove={onMove} onMouseUp={() => { drag.current = null; }} onMouseLeave={() => { drag.current = null; }} className="wf-canvas">
        <div className="wf-flow" style={{ zoom }}>
          <div className={cn('wf-trigger', !T && bad.length && 'bad')}><p className="wf-trigger-head"><Zap size={16} className="wf-grad-ic" />When this happens</p>
            <button onClick={() => setTrigger(true)} className="wf-trigger-pick">{T ? T.label : can ? 'Add a trigger' : 'Not set'}{T && Object.keys(def.trigger.filters || {}).length ? <span>{Object.keys(def.trigger.filters).length} filter{Object.keys(def.trigger.filters).length === 1 ? '' : 's'}</span> : null}</button>
          </div>
          <Chain id={def.start} ptr={{ from: null, slot: 'start' }} seen={new Set()} joins={new Set()} />
        </div>
      </div>
      <Sheet open={!!picking} close={() => setPicking(null)} title="Add a step"><Picker cat={cat} pick={t => { const r = insert(def, picking, t); commit(r.def); setPicking(null); setOpen(r.id); }} /></Sheet>
      <Sheet open={!!open && !!def.steps[open]} close={() => setOpen(null)} title={open ? label(open) : ''}>{open && def.steps[open] && <StepForm workflowId={workflowId} key={open} s={def.steps[open]} def={def} cat={cat} can={can} stepName={label} put={p => commit({ ...def, steps: { ...def.steps, [open]: { ...def.steps[open], ...p } } })} drop={rest => { commit(remove(def, open, rest)); setOpen(null); }} />}</Sheet>
      <Sheet open={trigger} close={() => setTrigger(false)} title="Trigger"><TriggerForm def={def} cat={cat} can={can} commit={commit} done={() => setTrigger(false)} /></Sheet>
    </div>
  );
}

function Picker({ cat, pick }) {
  const [find, setFind] = useState(''), groups = useMemo(() => [...new Set(Object.values(cat.steps).map(s => s.group))], [cat]);
  return <div className="wf-form">
    <input aria-label="Search steps" autoFocus value={find} onChange={e => setFind(e.target.value)} placeholder="Search" />
    {groups.map(g => { const list = Object.entries(cat.steps).filter(([, s]) => s.group === g && s.label.toLowerCase().includes(find.toLowerCase())); return list.length ? <section key={g}><p className="wf-group">{GROUP[g] || g}</p>{list.map(([k, s]) => { const I = iconFor(k); return <button key={k} onClick={() => pick(k)} className="wf-pick"><I size={16} />{s.label}</button>; })}</section> : null; })}
  </div>;
}

/* ---------- other tabs ---------- */
function TestTab({ id, flush }) {
  const [contact, setContact] = useState(''), [res, setRes] = useState(null), [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); try { await flush(); setRes(await api(`/${id}`, { action: 'test', contact })); } catch (e) { toast(e.message); } setBusy(false); };
  return (
    <div className="wf-scroll"><div className="wf-narrow">
      <section className="wf-box"><label className="wf-field"><span>Contact number</span><input aria-label="Contact number" inputMode="numeric" value={contact} onChange={e => setContact(e.target.value.replace(/\D/g, ''))} /></label>
        <div className="wf-row"><span className="wf-mute small">Dry run</span><button className="btn primary" disabled={!contact || busy} onClick={run}>Run test</button></div></section>
      {res && <section className="wf-box flush" aria-label="Test result">{res.trail.length ? res.trail.map((t, i) => <div key={i} className="wf-line"><b>{t.label}</b><span>{t.say}</span></div>) : <p className="wf-mute wf-pad">No steps yet.</p>}</section>}
      {res && res.errors.length > 0 && <p className="wf-mute small">Before publishing: {res.errors.map(e => e.msg).join('. ')}</p>}
    </div></div>
  );
}
const who = r => r.creator ? `Creator ${r.creator}` : r.contact ? `Contact ${r.contact}` : 'Run';
function History({ runs, def, cat, reload, can }) {
  const [open, setOpen] = useState(null), [filter, setFilter] = useState('');
  const list = runs.filter(r => !filter || r.status === filter), step = (sid, type) => { const s = def.steps[sid]; return s ? s.name || cat.steps[s.type]?.label : cat.steps[type]?.label || ''; };
  return (
    <div className="wf-scroll"><div className="wf-narrow wide">
      <label className="wf-inline">Show<select aria-label="Status" value={filter} onChange={e => setFilter(e.target.value)}><option value="">Everyone</option>{Object.entries(RUN).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <div className="wf-box flush">{list.length ? list.map(r => <button key={r.id} onClick={() => setOpen(r.id)} className="wf-runrow"><span><b>{who(r)}</b><span>{[RUN[r.status], step(r.step), r.why].filter(Boolean).join(', ')}</span></span><span className="wf-mute small">{ago(r.started_at)}</span></button>) : <p className="wf-mute wf-pad">Nobody has been through this yet.</p>}</div>
      <Sheet open={!!open} close={() => setOpen(null)} title="Run">{open && <RunDetail id={open} reload={reload} can={can} step={step} />}</Sheet>
    </div></div>
  );
}
function RunDetail({ id, reload, can, step }) {
  const q = useData(`/runs/${id}`), d = q.data;
  const go = async action => { try { await api(`/runs/${id}`, { action }); toast(action === 'stop' ? 'Removed from the workflow' : 'Wait skipped'); } catch (e) { toast(e.message); } q.reload(); reload(); };
  if (!d) return <p className="wf-mute">{q.error || 'Loading'}</p>;
  return (
    <div className="wf-form">
      <p className="wf-mute">{RUN[d.run.status]}{d.run.wake_at ? `, next at ${when(d.run.wake_at)}` : ''}</p>
      {can && ['waiting', 'running'].includes(d.run.status) && <div className="wf-row">{d.run.status === 'waiting' && d.run.can_skip && <button className="btn outline" onClick={() => go('skip')}>Skip the wait</button>}<button className="btn ghost danger" onClick={() => go('stop')}>Remove from workflow</button></div>}
      {d.notes?.length > 0 && <section className="wf-box"><b>Contact notes</b>{d.notes.map(n => <p key={n.id} className="pre">{n.text}</p>)}</section>}
      <ol className="wf-box flush">{d.log.map((l, i) => <li key={i} className="wf-line"><span className="wf-row"><b>{step(l.step, l.step_type) || (l.step_type === 'goal' ? 'Goal' : 'Workflow')}</b><span className="wf-mute small">{when(l.ts)}</span></span><span>{OUTCOME[l.outcome] || l.outcome}</span>{l.detail && <span className="wf-mute small pre">{l.detail}</span>}</li>)}</ol>
    </div>
  );
}
function Versions({ list, can, restore }) {
  return <div className="wf-scroll"><div className="wf-narrow"><div className="wf-box flush">{list.length ? list.map(v => <p key={v.version} className="wf-line row"><b>Version {v.version}</b><span className="wf-mute small">{when(v.published_at)}</span>{can && <button className="btn ghost small" onClick={() => restore(v.version)}>Copy to draft</button>}</p>) : <p className="wf-mute wf-pad">Not published yet.</p>}</div></div></div>;
}
