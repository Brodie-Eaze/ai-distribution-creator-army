// The builder's canvas edits (apps/admin-portal/frontend/workflows/src/model.mjs) and its screen text rules. Pure: no database.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const wf = require('../backend/lib/workflows');
const SRC = path.join(__dirname, '..', 'apps', 'admin-portal', 'frontend', 'workflows', 'src');

test('builder model: insert, branch, move, duplicate, remove and undo snapshots stay valid', async () => {
  const m = await import(path.join(SRC, 'model.mjs'));
  const ctx = { templates: {}, endpoints: {}, timezone: 'Australia/Brisbane', confirm: true };
  let d = { trigger: { type: 'registered', filters: {} }, settings: { reenter: false }, start: null, steps: {} };
  const start = { from: null, slot: 'start' };
  let r = m.insert(d, start, 'add_tag'); const tag = r.id; d = r.def; d.steps[tag].config.tag = 'one';
  const before = d;
  r = m.insert(d, start, 'if_else'); const branch = r.id; d = r.def;
  assert.equal(before.start, tag, 'edits never change the old snapshot');
  assert.equal(d.start, branch); assert.equal(d.steps[branch].elseNext, tag);
  const lane = m.lanesOf(d.steps[branch])[0].ptr;
  r = m.insert(d, lane, 'wait'); d = r.def; const wait = r.id;
  d.steps[branch].branches[0].when.rules[0].value = 'vip';
  assert.deepEqual(wf.validate(d, ctx), []);
  // Moving the wait to the end of the else lane, then copying it back, keeps every pointer real.
  d = m.moveTo(d, wait, { from: tag, slot: 'next' });
  assert.equal(d.steps[tag].next, wait); assert.equal(d.steps[branch].branches[0].next, null);
  d = m.duplicateAt(d, wait, lane);
  assert.equal(Object.keys(d.steps).length, 4); assert.deepEqual(wf.validate(d, ctx), []);
  assert.equal(m.moveTo(d, branch, { from: tag, slot: 'next' }), null, 'a branch cannot move inside itself');
  // Removing a plain step joins its neighbours; removing a branch takes what follows it.
  assert.equal(m.remove(d, tag).steps[branch].elseNext, wait);
  const gone = m.remove(d, branch);
  assert.equal(gone.start, null); assert.deepEqual(gone.steps, {});
  // Every step the picker offers starts as a shape the engine can read.
  for (const type of Object.keys(wf.STEPS)) assert.ok(wf.cleanDef(m.insert(before, start, type).def), type);
});

test('builder screen text: no dashes in copy and no green', () => {
  for (const f of [...fs.readdirSync(SRC).map(x => path.join(SRC, x)), path.join(SRC, '..', 'builder.css')]) {
    const text = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(text, /[–—]/, f);
    assert.doesNotMatch(text, /green|#0f0\b|#00ff00|#22c55e|#16a34a|#10b981/i, f);
  }
});

test('builder jump and approval pointers stay in sync when copying and deleting steps', async () => {
  const m = await import(path.join(SRC, 'model.mjs'));
  const d = { trigger: { type: 'registered', filters: {} }, settings: { reenter: false }, start: 'branch', steps: {
    branch: { id: 'branch', type: 'if_else', branches: [{ id: 'b', label: 'Yes', when: { match: 'all', rules: [m.newRule()] }, next: 'jump' }], elseNext: null },
    jump: { id: 'jump', type: 'goto', config: { target_step: 'end' }, next: 'approve' },
    approve: { id: 'approve', type: 'approval', config: { text: 'Continue?', reject_step: 'end' }, next: 'end' },
    end: { id: 'end', type: 'end', config: {} }
  } };
  assert.deepEqual([...m.laterSteps(d,d.steps.jump)],['approve','end']);
  assert.deepEqual([...wf.laterSteps(d,d.steps.jump)],['approve','end']);
  const copy = m.duplicateAt(d,'branch',{from:'branch',slot:'elseNext'});
  const copied = Object.values(copy.steps).filter(s=>!Object.hasOwn(d.steps,s.id));
  const end = copied.find(s=>s.type==='end').id;
  assert.equal(copied.find(s=>s.type==='goto').config.target_step,end);
  assert.equal(copied.find(s=>s.type==='approval').config.reject_step,end);
  const removed = m.remove(d,'end');
  assert.equal(removed.steps.jump.config.target_step,'');
  assert.equal(removed.steps.approve.config.reject_step,'');
});
