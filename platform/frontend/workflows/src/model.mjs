// The shape of a Creator Army workflow (backend/lib/workflows.js cleanDef) and the edits the canvas makes to it.
// Every edit returns a new definition, so undo is a list of them. Ported from AMALA's builder model.
const rid = p => p + Math.random().toString(36).slice(2, 10);
export const LANED = new Set(['if_else', 'split', 'wait_event']);
export const ENDS = new Set(['end']);
const copy = d => structuredClone(d);

export function target(d, p) {
  if (p.slot === 'start') return d.start;
  const s = d.steps[p.from]; if (!s) return null;
  if (p.slot === 'branch') return s.branches?.find(b => b.id === p.key)?.next ?? null;
  if (p.slot === 'path') return s.paths?.find(x => x.id === p.key)?.next ?? null;
  return s[p.slot] ?? null;
}
function point(d, p, id) {
  if (p.slot === 'start') { d.start = id; return; }
  const s = d.steps[p.from];
  if (p.slot === 'branch') s.branches.find(b => b.id === p.key).next = id;
  else if (p.slot === 'path') s.paths.find(x => x.id === p.key).next = id;
  else s[p.slot] = id;
}
export function lanesOf(s) {
  if (s.type === 'if_else') return [...(s.branches || []).map(b => ({ label: b.label || 'Branch', ptr: { from: s.id, slot: 'branch', key: b.id } })), { label: 'None of the above', ptr: { from: s.id, slot: 'elseNext' } }];
  if (s.type === 'split') return (s.paths || []).map(x => ({ label: `${x.label || 'Path'}, ${x.pct}%`, ptr: { from: s.id, slot: 'path', key: x.id } }));
  if (s.type === 'wait_event') return [{ label: 'Happened', ptr: { from: s.id, slot: 'next' } }, { label: 'Timed out', ptr: { from: s.id, slot: 'timeoutNext' } }];
  return [];
}
const nexts = (d, s) => (LANED.has(s.type) ? lanesOf(s).map(l => target(d, l.ptr)) : [s.next]).filter(Boolean);
export function subtree(d, id, seen = new Set()) { const s = d.steps[id]; if (!s || seen.has(id)) return seen; seen.add(id); nexts(d, s).forEach(n => subtree(d, n, seen)); return seen; }
function parentPtr(d, id) {
  if (d.start === id) return { from: null, slot: 'start' };
  for (const s of Object.values(d.steps)) for (const p of (LANED.has(s.type) ? lanesOf(s).map(l => l.ptr) : [{ from: s.id, slot: 'next' }])) if (target(d, p) === id) return p;
  return null;
}
export const newRule = () => ({ field: 'contact.tags', op: 'is', value: '' });
export function laterSteps(d, s) {
  const seen = new Set(), walk = id => { if (!id || seen.has(id) || !d.steps[id]) return; seen.add(id); nexts(d, d.steps[id]).forEach(walk); };
  nexts(d, s).forEach(walk); seen.delete(s.id); return seen;
}
export function make(type) {
  const s = { id: rid('s_'), type, config: {} };
  if (type === 'if_else') { s.branches = [{ id: rid('b_'), label: 'Branch 1', when: { match: 'all', rules: [newRule()] }, next: null }]; s.elseNext = null; }
  if (type === 'split') s.paths = [{ id: rid('p_'), label: 'A', pct: 50, next: null }, { id: rid('p_'), label: 'B', pct: 50, next: null }];
  if (type === 'wait') s.config = { kind: 'duration', amount: 1, unit: 'days' };
  if (type === 'drip') s.config = { batch: 1, amount: 1, unit: 'days' };
  if (type === 'remove_workflow') s.config = { workflow_id: 'all' };
  if (type === 'opt_out') s.config = { channels: ['email', 'sms'] };
  if (type === 'wait_event') { s.config = { event_type: '', timeout_amount: 2, timeout_unit: 'days' }; s.timeoutNext = null; }
  if (type === 'notify_creator') s.config = { topic: '', channels: ['in_app'], templates: {} };
  if (type === 'workflow_goal') s.config = { event_types: [], fallback: 'continue' };
  if (type === 'webhook') s.config = { endpoint_id: '', fields: [] };
  if (type === 'add_to_workshop') s.config = { workshop: 'next_open' };
  if (type === 'remove_from_workshop') s.config = { workshop: 'trigger' };
  return s;
}
function attach(d, p, s, tail) {
  d.steps[s.id] = s; point(d, p, s.id);
  if (s.type === 'if_else') s.elseNext = tail; else if (s.type === 'split') s.paths[0].next = tail; else if (!ENDS.has(s.type)) s.next = tail;
}
export function insert(d0, p, type) { const d = copy(d0), s = make(type); attach(d, p, s, target(d, p)); return { def: d, id: s.id }; }
/** Takes a step out and joins its neighbours. A branching step takes everything after it. */
export function remove(d0, id, withRest = false) {
  const d = copy(d0), s = d.steps[id]; if (!s) return d; const p = parentPtr(d, id);
  const cut = LANED.has(s.type) || withRest || ENDS.has(s.type), gone = cut ? subtree(d, id) : new Set([id]);
  if (p) point(d, p, cut ? null : s.next ?? null);
  for (const x of gone) delete d.steps[x];
  // A wait that jumped to a removed step forgets it, so nothing points at a step that does not exist.
  for (const o of Object.values(d.steps)) for (const k of ['target_step', 'reject_step']) if (o.config?.[k] && gone.has(o.config[k])) o.config = { ...o.config, [k]: '' };
  return d;
}
export function duplicateAt(d0, id, p) {
  const d = copy(d0), ids = LANED.has(d.steps[id].type) ? [...subtree(d, id)] : [id], map = new Map(ids.map(x => [x, rid('s_')])), tail = target(d, p), swap = x => (x && map.get(x)) || x || null;
  for (const x of ids) { const c = structuredClone(d.steps[x]); c.id = map.get(x); c.next = swap(c.next); c.elseNext = swap(c.elseNext); c.timeoutNext = swap(c.timeoutNext); for (const k of ['target_step','reject_step']) if (c.config?.[k]) c.config[k] = swap(c.config[k]); c.branches?.forEach(b => { b.id = rid('b_'); b.next = swap(b.next); }); c.paths?.forEach(q => { q.id = rid('p_'); q.next = swap(q.next); }); d.steps[c.id] = c; }
  const root = d.steps[map.get(id)]; point(d, p, root.id);
  if (!LANED.has(root.type)) { if (!ENDS.has(root.type)) root.next = tail; else if (tail) return null; } else if (tail) return null;
  return d;
}
export function moveTo(d0, id, p) {
  if (subtree(d0, id).has(p.from || '') || (!LANED.has(d0.steps[id].type) && p.from === id)) return null;
  const d = copy(d0), s = d.steps[id], from = parentPtr(d, id), laned = LANED.has(s.type) || ENDS.has(s.type);
  if (from) point(d, from, laned ? null : s.next ?? null);
  const tail = target(d, p); point(d, p, id);
  if (!laned) s.next = tail; else if (tail) return null;
  return d;
}
