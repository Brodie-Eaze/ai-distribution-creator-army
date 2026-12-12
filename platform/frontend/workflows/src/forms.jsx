import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import { ENDS, LANED, newRule } from './model.mjs';
import { CHANNEL, DAYS, FACT, FILTER, MERGE, TOPIC, UNIT, valuesFor } from './parts.jsx';

const rid = () => Math.random().toString(36).slice(2, 10);
export const Field = ({ label, children }) => <label className="wf-field"><span>{label}</span>{children}</label>;
const Pick = ({ value, set, pairs, none = 'Pick one', can, label }) => <select aria-label={label} disabled={!can} value={value ?? ''} onChange={e => set(e.target.value)}>{none !== null && <option value="">{none}</option>}{pairs.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>;
const Num = ({ value, set, can, label, signed }) => <input aria-label={label} disabled={!can} inputMode="numeric" value={value ?? ''} onChange={e => set(e.target.value === '' ? '' : signed && e.target.value === '-' ? '-' : +e.target.value.replace(signed ? /[^\d-]/g : /\D/g, '') || 0)} />;
const Checks = ({ on = [], set, pairs, can }) => <div className="wf-checks">{pairs.map(([k, l]) => <label key={k}><input type="checkbox" disabled={!can} checked={on.includes(k)} onChange={e => set(e.target.checked ? [...on, k] : on.filter(x => x !== k))} />{l}</label>)}</div>;

/** A message box with merge field buttons that drop {{field}} at the cursor. */
function Message({ value, set, can, label, max }) {
  const ref = useRef(null);
  const merge = k => { const t = ref.current, v = String(value ?? ''), at = t?.selectionStart ?? v.length; set(`${v.slice(0, at)}{{${k}}}${v.slice(at)}`); };
  return <Field label={label}><textarea ref={ref} aria-label={label} disabled={!can} value={value ?? ''} maxLength={max} onChange={e => set(e.target.value)} />
    <span className="wf-merge">{MERGE.map(([k, l]) => <button key={k} type="button" disabled={!can} onClick={() => merge(k)}>{l}</button>)}<span className="num">{String(value ?? '').length}</span></span></Field>;
}

export function Rules({ when, set, cat, can }) {
  const put = (i, p) => set({ ...when, rules: when.rules.map((r, n) => n === i ? { ...r, ...p } : r) });
  return (
    <div className="wf-rules">
      <label className="wf-inline">Match<select aria-label="Match" disabled={!can} value={when.match} onChange={e => set({ ...when, match: e.target.value })}><option value="all">all of these</option><option value="any">any of these</option></select></label>
      {when.rules.map((r, i) => { const opts = valuesFor(r.field, cat); return (
        <div key={i} className="wf-rule">
          <select aria-label="Field" disabled={!can} value={r.field} onChange={e => put(i, { field: e.target.value, value: '' })}>{cat.facts.map(f => <option key={f} value={f}>{FACT[f] || f}</option>)}</select>
          <select aria-label="Test" disabled={!can} value={r.op} onChange={e => put(i, { op: e.target.value })}>{Object.entries(cat.ops).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <button aria-label="Remove condition" disabled={!can} className="btn ghost sq small" onClick={() => set({ ...when, rules: when.rules.filter((_, n) => n !== i) })}><X size={14} /></button>
          {!['has_value', 'is_empty'].includes(r.op) && (opts ? <Pick label="Value" can={can} value={r.value} set={v => put(i, { value: v })} pairs={opts} /> : <input aria-label="Value" disabled={!can} value={r.value ?? ''} onChange={e => put(i, { value: e.target.value })} />)}
        </div>); })}
      {can && <button className="btn ghost small" onClick={() => set({ ...when, rules: [...when.rules, newRule()] })}>Add a condition</button>}
    </div>
  );
}

function Template({ c, setC, channel, cat, can }) {
  const list = cat.options.templates.filter(t => t.channel === channel).map(t => [t.id, t.name]);
  return <>
    <Field label="Template"><Pick label="Template" can={can} value={c.template_id} set={v => setC({ template_id: v })} pairs={list} none="Write it here" /></Field>
    {!c.template_id && <>
      {channel === 'email' && <Field label="Subject"><input aria-label="Subject" disabled={!can} value={c.subject ?? ''} maxLength={200} onChange={e => setC({ subject: e.target.value })} /></Field>}
      <Message label="Message" can={can} value={c.body} max={5000} set={v => setC({ body: v })} />
    </>}
  </>;
}

/** The settings for one step. Each step type reads the config keys backend/lib/workflows.js validates. */
function Config({ s, def, cat, can, setC, stepName }) {
  const c = s.config || {}, o = cat.options, events = cat.events, others = Object.values(def.steps).filter(x => x.id !== s.id).map(x => [x.id, stepName(x.id)]);
  switch (s.type) {
    case 'wait': {
      const off = +c.offset_minutes || 0, side = off < 0 ? 'before' : off > 0 ? 'after' : 'at';
      return <>
        <Field label="Wait"><Pick label="Wait" can={can} none={null} value={c.kind} set={v => setC({ kind: v })} pairs={[['duration', 'For a set time'], ['until_workshop', 'Until the workshop'], ['until_date', 'Until a date']]} /></Field>
        {c.kind === 'duration' && <div className="wf-two"><Field label="How long"><Num label="How long" can={can} value={c.amount} set={v => setC({ amount: v })} /></Field><Field label="Unit"><Pick label="Unit" can={can} none={null} value={c.unit} set={v => setC({ unit: v })} pairs={UNIT} /></Field></div>}
        {c.kind === 'until_workshop' && <div className="wf-two"><Field label="When"><Pick label="When" can={can} none={null} value={side} set={v => setC({ offset_minutes: v === 'at' ? 0 : (v === 'before' ? -1 : 1) * (Math.abs(off) || 60) })} pairs={[['before', 'Before it starts'], ['at', 'As it starts'], ['after', 'After it starts']]} /></Field>
          {side !== 'at' && <Field label="Minutes"><Num label="Minutes" can={can} value={Math.abs(off)} set={v => setC({ offset_minutes: (side === 'before' ? -1 : 1) * (+v || 0) })} /></Field>}</div>}
        {c.kind === 'until_date' && <Field label="Date and time"><input type="datetime-local" aria-label="Date and time" disabled={!can} value={c.at ?? ''} onChange={e => setC({ at: e.target.value })} /></Field>}
        {c.kind !== 'duration' && <Field label="If that time has passed"><Pick label="If that time has passed" can={can} value={c.if_past} set={v => setC({ if_past: v })} pairs={[['continue', 'Carry on'], ['end', 'End the workflow'], ['specific_step', 'Go to a step']]} /></Field>}
        {c.kind !== 'duration' && c.if_past === 'specific_step' && <Field label="Go to"><Pick label="Go to" can={can} value={c.target_step} set={v => setC({ target_step: v })} pairs={others} /></Field>}
      </>;
    }
    case 'wait_event': return <>
      <Field label="Wait for"><Pick label="Wait for" can={can} value={c.event_type} set={v => setC({ event_type: v })} pairs={events} /></Field>
      <div className="wf-two"><Field label="Give up after"><Num label="Give up after" can={can} value={c.timeout_amount} set={v => setC({ timeout_amount: v })} /></Field><Field label="Unit"><Pick label="Unit" can={can} none={null} value={c.timeout_unit} set={v => setC({ timeout_unit: v })} pairs={UNIT} /></Field></div>
    </>;
    case 'send_email': return <Template c={c} setC={setC} channel="email" cat={cat} can={can} />;
    case 'send_sms': return <Template c={c} setC={setC} channel="sms" cat={cat} can={can} />;
    case 'add_tag': case 'remove_tag': return <Field label="Tag"><input aria-label="Tag" disabled={!can} value={c.tag ?? ''} maxLength={40} onChange={e => setC({ tag: e.target.value.toLowerCase() })} /></Field>;
    case 'add_to_workshop': return <Field label="Workshop"><Pick label="Workshop" can={can} none={null} value={c.workshop} set={v => setC({ workshop: v })} pairs={[['next_open', 'Next open session'], ...o.workshops.map(w => [w.id, w.title])]} /></Field>;
    case 'notify_creator': return <>
      <Field label="Topic"><Pick label="Topic" can={can} value={c.topic} set={v => setC({ topic: v })} pairs={cat.topics.map(t => [t, TOPIC[t] || t])} /></Field>
      <Field label="Send by"><Checks can={can} on={c.channels} set={v => setC({ channels: v })} pairs={CHANNEL} /></Field>
      {['email', 'sms'].filter(ch => c.channels?.includes(ch)).map(ch => <Field key={ch} label={ch === 'email' ? 'Email template' : 'SMS template'}><Pick label={`${ch} template`} can={can} none="Built in" value={c.templates?.[ch]} set={v => setC({ templates: { ...c.templates, [ch]: v || undefined } })} pairs={o.templates.filter(t => t.channel === ch).map(t => [t.id, t.name])} /></Field>)}
    </>;
    case 'notify_owner': return <Message label="Alert text" can={can} value={c.text} max={300} set={v => setC({ text: v })} />;
    case 'webhook': return <>
      <Field label="Endpoint"><Pick label="Endpoint" can={can} value={c.endpoint_id} set={v => setC({ endpoint_id: v })} pairs={o.endpoints.map(x => [x.id, x.name])} /></Field>
      <Field label="Fields to send"><input aria-label="Fields to send" disabled={!can} value={(c.fields || []).join(', ')} placeholder="amount, workshop_id" onChange={e => setC({ fields: e.target.value.split(/[\s,]+/).filter(Boolean) })} /></Field>
    </>;
    case 'update_custom_value': return <>
      <Field label="Custom value"><Pick label="Custom value" can={can} value={c.custom_value_id} set={v => setC({ custom_value_id: v })} pairs={o.customValues.map(x => [x.id, x.name])} /></Field>
      <Message label="New value" can={can} value={c.value} max={5000} set={v => setC({ value: v })} />
    </>;
    case 'workflow_goal': return <>
      <Field label="Goal reached when"><Checks can={can} on={c.event_types} set={v => setC({ event_types: v })} pairs={events} /></Field>
      <Field label="If not reached"><Pick label="If not reached" can={can} value={c.fallback} set={v => setC({ fallback: v })} pairs={[['continue', 'Carry on'], ['wait', 'Wait here until it is'], ['exit', 'End the workflow']]} /></Field>
    </>;
  }
  return null;
}

export function StepForm({ s, def, cat, can, put, drop, stepName }) {
  const T = cat.steps[s.type]; if (!T) return null;
  return (
    <div className="wf-form">
      <Field label="Step name, optional"><input aria-label="Step name" disabled={!can} value={s.name || ''} maxLength={80} placeholder={T.label} onChange={e => put({ name: e.target.value })} /></Field>
      <Config s={s} def={def} cat={cat} can={can} stepName={stepName} setC={p => put({ config: { ...s.config, ...p } })} />
      {s.type === 'if_else' && <>{s.branches?.map(b => (
        <section key={b.id} className="wf-box">
          <div className="wf-row"><input aria-label="Branch name" disabled={!can} value={b.label} maxLength={50} onChange={e => put({ branches: s.branches.map(x => x.id === b.id ? { ...x, label: e.target.value } : x) })} className="wf-title-in" />{can && s.branches.length > 1 && <button className="btn ghost small" onClick={() => put({ branches: s.branches.filter(x => x.id !== b.id) })}>Remove</button>}</div>
          <Rules when={b.when} cat={cat} can={can} set={w => put({ branches: s.branches.map(x => x.id === b.id ? { ...x, when: w } : x) })} />
        </section>))}{can && <button className="btn outline" onClick={() => put({ branches: [...(s.branches || []), { id: 'b_' + rid(), label: `Branch ${(s.branches?.length || 0) + 1}`, when: { match: 'all', rules: [newRule()] }, next: null }] })}>Add a branch</button>}</>}
      {s.type === 'split' && <>{s.paths?.map(p => <div key={p.id} className="wf-split"><input aria-label="Path name" disabled={!can} value={p.label} maxLength={40} onChange={e => put({ paths: s.paths.map(x => x.id === p.id ? { ...x, label: e.target.value } : x) })} /><Num label="Percent" can={can} value={p.pct} set={v => put({ paths: s.paths.map(x => x.id === p.id ? { ...x, pct: v } : x) })} />{can && s.paths.length > 2 && !p.next && <button aria-label="Remove path" className="btn ghost sq small" onClick={() => put({ paths: s.paths.filter(x => x.id !== p.id) })}><X size={14} /></button>}</div>)}
        <p className="wf-mute small">Total {s.paths?.reduce((a, p) => a + (+p.pct || 0), 0)} of 100</p>{can && s.paths.length < 10 && <button className="btn outline" onClick={() => put({ paths: [...s.paths, { id: 'p_' + rid(), label: String.fromCharCode(65 + s.paths.length), pct: 0, next: null }] })}>Add a path</button>}</>}
      <Field label="Note for the team, optional"><textarea aria-label="Note for the team" disabled={!can} value={s.note || ''} maxLength={300} onChange={e => put({ note: e.target.value })} /></Field>
      {can && <div className="wf-row wf-foot"><button className="btn ghost danger" onClick={() => drop(false)}>Delete step</button>{!LANED.has(s.type) && !ENDS.has(s.type) && s.next && <button className="btn ghost danger" onClick={() => drop(true)}>Delete this and everything after</button>}</div>}
    </div>
  );
}

export function TriggerForm({ def, cat, can, commit, done }) {
  const [type, setType] = useState(def.trigger.type || ''), [filters, setFilters] = useState(Array.isArray(def.trigger.filters) ? {} : def.trigger.filters || {});
  const T = cat.triggers[type], o = cat.options;
  const input = k => {
    const set = v => setFilters(f => ({ ...f, [k]: v })), v = filters[k];
    if (k === 'creator') return <Pick label="Creator" can={can} none="Any creator" value={v} set={set} pairs={o.creators.map(c => [c.id, c.code])} />;
    if (k === 'workshop') return <Pick label="Workshop" can={can} none="Any workshop" value={v} set={set} pairs={o.workshops.map(w => [w.id, w.title])} />;
    if (k === 'first_only') return <Pick label="First registration only" can={can} none="No" value={v} set={set} pairs={[['yes', 'Yes']]} />;
    if (k === 'action') return <Pick label="Tag change" can={can} none="Added or removed" value={v} set={set} pairs={[['added', 'Added'], ['removed', 'Removed']]} />;
    return <input aria-label={FILTER[k] || k} disabled={!can} value={v ?? ''} maxLength={120} placeholder="Any" onChange={e => set(e.target.value)} />;
  };
  // Only the filters this trigger reads are kept, so a stale one never narrows who enters.
  const save = () => { commit({ ...def, trigger: { type, filters: Object.fromEntries(Object.entries(filters).filter(([k, v]) => T.filters.includes(k) && v !== '' && v != null)) } }); done(); };
  return (
    <div className="wf-form">
      <Field label="Starts when"><Pick label="Trigger" can={can} value={type} set={v => { setType(v); setFilters({}); }} pairs={Object.entries(cat.triggers).map(([k, t]) => [k, t.label])} none="Pick a trigger" /></Field>
      {T?.filters.map(k => <Field key={k} label={`${FILTER[k] || k}, optional`}>{input(k)}</Field>)}
      {can && <div className="wf-row wf-foot"><span /><button className="btn primary" disabled={!type} onClick={save}>Save trigger</button></div>}
    </div>
  );
}

export function SettingsTab({ def, commit, can, cat }) {
  const s = def.settings || {}, put = p => { const n = { ...s, ...p }; for (const k of Object.keys(p)) if (p[k] === undefined) delete n[k]; commit({ ...def, settings: n }); };
  const w = s.send_window, hours = Array.from({ length: 24 }, (_, h) => [String(h), `${h}:00`]);
  const win = p => put({ send_window: { ...w, ...p } });
  return (
    <div className="wf-scroll"><div className="wf-narrow">
      <section className="wf-box"><b>Entry</b>
        <Field label="Can the same person enter again"><Pick label="Can the same person enter again" can={can} value={s.reenter === undefined ? '' : String(s.reenter)} set={v => put({ reenter: v === '' ? undefined : v === 'true' })} pairs={[['false', 'No, once only'], ['true', 'Yes, every time']]} /></Field>
        <label className="wf-check"><input type="checkbox" disabled={!can} checked={!!s.stop_on_response} onChange={e => put({ stop_on_response: e.target.checked })} />Stop when the contact replies</label>
        <Field label="Most messages a day to one person, optional"><Num label="Daily cap" can={can} value={s.daily_cap} set={v => put({ daily_cap: v === '' || v === 0 ? undefined : v })} /></Field>
      </section>
      <section className="wf-box"><b>Sending window</b>
        <label className="wf-check"><input type="checkbox" disabled={!can} checked={!!w} onChange={e => put({ send_window: e.target.checked ? { start_hour: 9, end_hour: 18, weekdays: [1, 2, 3, 4, 5] } : undefined })} />Only send inside set hours</label>
        {w && <>
          <div className="wf-two"><Field label="From"><Pick label="From" can={can} none={null} value={String(w.start_hour)} set={v => win({ start_hour: +v, start_minute: 0 })} pairs={hours} /></Field><Field label="To"><Pick label="To" can={can} none={null} value={String(w.end_hour)} set={v => win({ end_hour: +v, end_minute: 0 })} pairs={hours} /></Field></div>
          <Checks can={can} on={(w.weekdays || []).map(String)} set={v => win({ weekdays: v.map(Number).sort() })} pairs={DAYS.map((d, i) => [String(i), d])} />
        </>}
      </section>
      <section className="wf-box"><b>Workflow goal</b>
        <Field label="Leaves as finished when"><Pick label="Goal" can={can} none="No goal" value={s.goal?.event_type} set={v => put({ goal: v ? { event_type: v } : undefined })} pairs={cat.events} /></Field>
      </section>
      <section className="wf-box"><b>Notes</b>
        <textarea aria-label="Notes" disabled={!can} value={s.notes ?? ''} maxLength={1000} onChange={e => put({ notes: e.target.value })} />
      </section>
    </div></div>
  );
}
