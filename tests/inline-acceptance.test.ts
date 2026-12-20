import test from 'node:test';
import assert from 'node:assert/strict';
import { applyStageControl } from '../src/application/stage-control.ts';
import { buildStages } from '../src/seed.ts';
import { validateStageControl, canWaivePhoto, plannedShots, pendingAfterAcceptance, inspectionHint } from '../src/domain/construction/stage-validation.js';
import type { ConstructionSnapshot } from '../src/domain/contexts.ts';

const now = '2026-12-16T12:00:00Z';
const owner = { role: 'management' as const, name: 'Ирина' };
const fixture = () => ({
  project: { id: 'one' }, tasks: [],
  stages: [{ id:'s', name:'Подготовка участка и временные сети', status:'awaiting_inspection', completionObservedOn:'2026-12-15', completionNote:'Осмотр', planStart:'2026-12-01', planEnd:'2026-12-20', forecastEnd:'2026-12-20' }],
  checkpoints: [{ id:'p', stageId:'s', title:'Фотофиксация: Подготовка', status:'pending', photos:[], requiredShots:['Общий вид'], clientVisible:false }]
} as unknown as ConstructionSnapshot);
const decision = (s: ConstructionSnapshot, mode: 'waive'|'evidence' = 'waive', reason = 'Проверено на месте') => ({
  date:'2026-12-16', tasks:[], note:'Принимаю', reviewedObservationOn:'2026-12-15',
  inspections:[{id:'p', expected:JSON.stringify(s.checkpoints[0]), mode, reason}]
});
const accept = (s: ConstructionSnapshot, input = decision(s)) =>
  applyStageControl(s,'s','accept',input,owner.name,owner.role).snapshot;
test('inline exception records server identity, preserves historical readiness and stays immutable', () => {
  const s = fixture(), before = structuredClone(s), next = accept(s);
  next.checkpoints[0].photoWaiver!.actor = 'Подмена';
  assert.equal(validateStageControl(s,next,owner,now),null);
  assert.deepEqual(s,before);
  assert.deepEqual(next.checkpoints[0].photoWaiver,{reason:'Проверено на месте',actor:owner.name,at:now});
  assert.equal(next.stages[0].completedOn,undefined);
  assert.equal(next.stages[0].completionObservedOn,'2026-12-15');
  assert.equal(next.stages[0].completionNote,'Осмотр');
  assert.deepEqual(next.checkpoints[0].photos,[]);
  const edited = structuredClone(next);
  delete edited.checkpoints[0].photoWaiver;
  assert.ok(validateStageControl(next,edited,owner,now));
});
test('hidden work, non-manager, stale records, missing evidence and incomplete groups cannot pass', () => {
  const s = fixture(), bad = accept(s);
  assert.ok(validateStageControl(s,structuredClone(bad),{role:'foreman',name:'Прораб'},now));
  assert.throws(()=>accept(s,decision(s,'waive','  ')));
  assert.throws(()=>accept(s,decision(s,'evidence')));
  const stale = decision(s);
  s.checkpoints[0].zone = 'Б';
  assert.throws(()=>accept(s,stale));
  s.checkpoints.push({...s.checkpoints[0],id:'second'});
  assert.throws(()=>accept(s));
  s.checkpoints.pop();
  for (const name of ['Фундамент','Акт скрытых работ','Неизвестный этап']) {
    s.stages[0].name = name;
    assert.equal(canWaivePhoto(s.stages[0],s.checkpoints[0]),false);
    assert.ok(validateStageControl(s,structuredClone(bad),owner,now));
  }
});
test('complete photos are retained, returning for corrections does not accept a checkpoint', () => {
  const s = fixture();
  s.checkpoints[0].photos.push({id:'i',name:'Фото',capturedAt:now,fileKey:'one/quality/p/photo.jpg'});
  const next = accept(s,decision(s,'evidence'));
  assert.equal(validateStageControl(s,next,owner,now),null);
  assert.deepEqual(next.checkpoints[0].photos,s.checkpoints[0].photos);
  assert.equal(next.checkpoints[0].photoWaiver,undefined);
  const reopened = applyStageControl(s,'s','rework',{date:'2026-12-16',note:'Переделать',tasks:[]},owner.name,owner.role).snapshot;
  assert.equal(validateStageControl(s,reopened,owner,now),null);
  assert.equal(reopened.stages[0].blocker,'Переделать');
  assert.deepEqual(reopened.checkpoints,s.checkpoints);
});
test('a waived request is withdrawn, never reported as a completed photo or another task', () => {
  const s = fixture();
  s.tasks.push({id:'auto-photo-p',stageId:'s',status:'open',completionNote:'Исходный текст'} as unknown as ConstructionSnapshot['tasks'][number]);
  const next = accept(s);
  assert.equal(validateStageControl(s,next,owner,now),null);
  assert.equal(next.tasks[0].status,'canceled');
  assert.match(next.tasks[0].completionNote ?? '',/Исходный текст/);
  s.tasks[0].id = 'independent';
  assert.throws(()=>accept(s));
});

test('preparation without a shot list requires an explicit decision, not a completion note', () => {
  const s = fixture();
  s.checkpoints[0].requiredShots = [];
  s.stages[0].completionNote = 'Исполнитель подтвердил выполнение работы.';
  const before = structuredClone(s);
  for (const reason of ['', '   ']) {
    assert.throws(() => accept(s, decision(s, 'waive', reason)), /основание/);
    assert.deepEqual(s, before);
  }
  for (const reason of ['Личный осмотр', 'Отчёт исполнителя', 'Проверили работы на объекте']) {
    const next = accept(s, decision(s, 'waive', reason));
    assert.equal(validateStageControl(s, next, owner, now), null);
    assert.equal(next.stages[0].status, 'accepted');
    assert.equal(next.checkpoints[0].photoWaiver?.reason, reason);
    assert.equal(next.checkpoints[0].photos.length, 0);
  }
});

test('each standard stage has a plan, the saved record and manual requirements take precedence', () => {
  for (const stage of buildStages('2026-03-01','2026-10-30')) {
    const point = {...fixture().checkpoints[0], stageId:stage.id, requiredShots:[] as string[]};
    const before = structuredClone(point);
    const plan = plannedShots(stage, point);
    assert.ok(plan.length > 0, stage.name);
    assert.equal(new Set(plan).size, plan.length);
    assert.deepEqual(point, before);
    assert.match(inspectionHint(stage, point), /Добавьте фото/);
    assert.deepEqual(plannedShots(stage, {...point,requiredShots:['По проекту']}), ['По проекту']);
    assert.deepEqual(plannedShots(stage, {...point,measurement:'Результат записан'}), []);
    const accepted = {...stage,status:'accepted' as const};
    assert.equal(pendingAfterAcceptance(accepted,point),true);
    assert.deepEqual(plannedShots(accepted,point),[]);
    assert.equal(pendingAfterAcceptance(accepted,{...point,status:'rework'}),false);
  }
});
test('automatic list is pinned with first photos, a different list cannot be imposed by foreman', () => {
  const s = fixture();
  s.checkpoints[0].requiredShots = [];
  const n = structuredClone(s);
  n.checkpoints[0].requiredShots = plannedShots(s.stages[0],s.checkpoints[0]);
  const worker = {role:'foreman' as const, name:'Прораб'};
  assert.ok(validateStageControl(s,structuredClone(n),worker,now));
  n.checkpoints[0].photos.push({id:'i',name:'Фото',capturedAt:now,fileKey:'one/quality/p/photo.jpg'});
  assert.equal(validateStageControl(s,structuredClone(n),worker,now),null);
  n.checkpoints[0].requiredShots = ['Другой кадр'];
  assert.ok(validateStageControl(s,n,worker,now));
});
test('the reason and the missing frame are explicit, waived inspection is a separate choice', () => {
  const s = fixture(), p = s.checkpoints[0], stage = s.stages[0];
  assert.match(inspectionHint(stage,p,'waive','  '),/основание/);
  assert.equal(inspectionHint(stage,p,'waive','Осмотр'),'');
  assert.match(inspectionHint({...stage,name:'Фундамент'},p), /Общий вид/);
  assert.match(inspectionHint(stage,{...p,status:'rework'}), /Качество/);
});
