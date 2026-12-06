import test from 'node:test';
import assert from 'node:assert/strict';
import { seedState } from '../src/seed.ts';
import { createLifecycle } from '../src/domain/project-lifecycle.js';
import { overviewRoute } from '../src/domain/overview-route.ts';

const today = '2026-12-07';
function project() {
  const state = structuredClone(seedState);
  state.project.status = 'active';
  state.project.lifecycle = createLifecycle(today,{usesEscrow:'yes'});
  return state;
}
test('7 of 8 complete opens escrow at its saved workflow code, independently of PPR dates', () => {
  const state = project();
  const life = state.project.lifecycle!;
  life.items.forEach(i => {if (i.key !== 'escrow') i.status='done';});
  life.items.find(i => i.key==='escrow')!.planEnd=today;
  const route=overviewRoute(state,today);
  assert.equal(route.current?.code,'1.0');
  assert.equal(route.current?.image,'escrow-house');
  assert.equal(route.current?.timing.tone,'on-time');
  assert.ok(route.steps.every(s=>s.kind==='milestone' && s.code!=='00'));
  life.usesEscrow='no';
  assert.ok(!overviewRoute(state,today).steps.some(s=>s.id==='escrow'));
  assert.equal(overviewRoute(state,today).current,undefined);
});
test('construction picks the actual active work and never marks a future work as current', () => {
  const state=project();state.project.lifecycle!.phase='construction';
  assert.ok(!overviewRoute(state,today).steps.some(s=>s.id==='prebuild'));
  assert.equal(overviewRoute(state,today).current,undefined);
  state.stages[1].status='in_progress';
  const route=overviewRoute(state,today);
  assert.equal(route.current?.id,state.stages[1].id);
  assert.equal(route.current?.status,'in_progress');
});
test('handover uses its own checkpoints and a closed project has no active work', () => {
  const state=project();state.project.lifecycle!.phase='handover';
  const route=overviewRoute(state,today);
  assert.equal(route.current?.code,'3.1');
  assert.ok(route.steps.every(s=>s.code?.startsWith('3.')));
  state.project.lifecycle!.phase='closed';
  assert.equal(overviewRoute(state,today).current,undefined);
});
