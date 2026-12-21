import test from 'node:test';
import assert from 'node:assert/strict';
import { seedState } from '../src/seed.ts';
import { createLifecycle, hasConstructionFact, projectLifecyclePosition, constructionLaunchBlockers, validateLifecycleChanges } from '../src/domain/project-lifecycle.js';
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


test('already started construction overrides stale preparation on every object, leaving every recorded fact untouched', () => {
  for (const id of ['kelosi', 'tsvelodubovo', 'future-object']) {
    const state = project(); state.project.id = id;
    state.stages[0].status = 'blocked'; // not started; must not take precedence
    state.stages[1].status = 'in_progress'; state.stages[1].actualStart = '2026-12-01';
    const original = structuredClone(state);
    const route = overviewRoute(state, today);
    assert.equal(route.phase, 'construction');
    assert.equal(route.current?.id, state.stages[1].id);
    assert.equal(route.current?.status, 'in_progress');
    assert.equal(route.message, undefined);
    assert.equal(route.admissionReview, true);
    assert.ok(route.admissionPending! > 0);
    assert.ok(route.steps.every(s => s.kind === 'work'));
    assert.equal(state.project.lifecycle!.phase, 'preparation');
    assert.deepEqual(state, original);
    assert.ok(constructionLaunchBlockers(state,true).length > 0);
    const forgedAdmission = structuredClone(state);
    forgedAdmission.project.lifecycle!.phase = 'construction';
    assert.match(validateLifecycleChanges(state, forgedAdmission, {role:'management',name:'QA'},today+'T12:00:00Z'), /Не завершён этап 0/);
  }
});

test('completed preparation does not imply actual construction, and actual start fixes the original false waiting label', () => {
  const state = project(); state.project.lifecycle!.items.forEach(i => i.status = 'done');
  assert.equal(overviewRoute(state,today).message, 'Ожидает допуска к строительству');
  state.stages[1].status = 'in_progress'; state.stages[1].actualStart = '2026-12-01';
  const route=overviewRoute(state,today);
  assert.equal(route.phase,'construction'); assert.equal(route.current?.id, state.stages[1].id);
  assert.equal(route.admissionReview,true); assert.equal(route.admissionPending,0);
  assert.equal(state.project.lifecycle!.phase,'preparation');
});

test('planned, blocked and supply or summary facts do not invent construction; historic completion and blocked after start do count', () => {
  const state = project(); const stage = state.stages[0];
  stage.planStart = '2026-11-01'; stage.status = 'blocked'; stage.progress = 50;
  assert.equal(hasConstructionFact(state,today),false);
  assert.equal(projectLifecyclePosition(state,today).phase,'preparation');
  for(const kind of ['summary','supply','control'] as const) {
    const testState=structuredClone(state);
    testState.stages[0].schedule={kind} as typeof stage.schedule;
    testState.stages[0].status='accepted'; testState.stages[0].actualStart='2026-12-01';
    assert.equal(hasConstructionFact(testState,today),false);
  }
  stage.actualStart = '2026-12-08';
  assert.equal(hasConstructionFact(state,today),false);
  stage.actualStart = '2026-12-01';
  assert.equal(hasConstructionFact(state,today),true);
  delete stage.actualStart; stage.statusHistory = [{at:'2026-12-01T10:00:00Z',actor:'QA',status:'in_progress',note:'Начали'}];
  assert.equal(hasConstructionFact(state,today),true);
  delete stage.statusHistory; stage.status = 'accepted';
  assert.equal(hasConstructionFact(state,today),true);
  const route = overviewRoute(state,today);
  assert.equal(route.current,undefined); assert.equal(route.next?.id,state.stages[1].id);
  assert.equal(route.phase,'construction'); assert.equal(route.admissionReview,true);
});

test('formal handover, completed and archived project precedence is never overwritten by actual construction history', () => {
  const state = project(); state.stages[1].status='in_progress';
  state.project.lifecycle!.phase='construction';
  assert.equal(overviewRoute(state,today).phase,'construction');
  state.project.lifecycle!.phase='handover';
  assert.equal(overviewRoute(state,today).current?.code,'3.1');
  state.project.lifecycle!.phase='closed';
  assert.equal(overviewRoute(state,today).message,'Проект закрыт');
  state.project.status='archived';
  assert.equal(overviewRoute(state,today).message,'Проект в архиве');
});
