import assert from 'node:assert/strict';
import test from 'node:test';
import { seedState } from '../src/seed.ts';
import { applyStageControl } from './support/module-project.ts';
import { stageCanStart, stageGaps, stageRadar } from '../sites/lib/stage-control.js';
import { validateStageControl } from '../sites/projects/stage-control.js';
import { validateBaselineChanges } from '../sites/projects/baseline.js';
import { createTelegramProjectStore } from '../sites/telegram/project-store.js';
import { createProjectWriteHandler } from '../sites/projects/write.js';
import { applyBattleAutomations } from '../sites/automations/battle.js';
import { previewStageControl } from '../src/application/schedule-payment-preview.ts';
import { automaticStartIssue } from '../src/domain/project-lifecycle.js';
import { stageCommandSnapshot } from '../src/application/stage-control.ts';
import { createSyncModel, reconcileSavedSnapshot } from '../src/application/project-sync.ts';
import { confirmedSiteUpdate } from '../sites/lib/schedule-forecast.js';
import { planToday } from '../sites/lib/plan-baseline.js';

const now = '2026-09-09T12:00:00.000Z', owner = { role: 'management', name: 'Виталий' }, foreman = { role: 'foreman', name: 'Прораб' };
const fixture = () => {
  const s = structuredClone(seedState);
  s.project.id = 'project-1'; s.project.status = 'active'; s.project.name = 'Тест';
  s.tasks = []; s.checkpoints = []; s.activity = [];
  s.stages = [{ id: 'a', name: 'Подготовка', shortName: 'Подготовка', order: 1, status: 'in_progress', weight: 1, progress: 0, planStart: '2026-08-10', planEnd: '2026-09-10', forecastEnd: '2026-09-10', actualStart: '2026-08-10', responsible: 'Прораб' },
    { id: 'parallel', name: 'Поставка', shortName: 'Поставка', order: 2, status: 'in_progress', weight: 1, progress: 0, planStart: '2026-08-10', planEnd: '2026-09-10', forecastEnd: '2026-09-10', responsible: 'Прораб' },
    { id: 'b', name: 'Фундамент', shortName: 'Фундамент', order: 3, status: 'not_ready', weight: 1, progress: 0, planStart: '2026-08-10', planEnd: '2026-09-10', forecastEnd: '2026-09-10', dependencyId: 'a', responsible: 'Прораб' }];
  return s;
};
const input = { date: '2026-08-15', note: 'Проверено по результату осмотра', tasks: [] };

test('quick progress saves a server-confirmed remaining duration while preserving baseline and money', () => {
  const base = fixture(), today = planToday(), stamp = new Date().toISOString();
  base.stages[0].schedule = { kind: 'work', phase: 'Подготовка', summaryOf: [], dependencies: [], calendar: 'daily', daysOff: [], crew: 'Бригада', reporterId: '', updatedAt: now, updatedBy: owner.name };
  const snapshot = structuredClone(base);
  const next = applyStageControl(base, 'a', 'start', { ...input, date: today, remainingDays: 3, readyOn: today }, owner.name, 'management');
  assert.equal(validateStageControl(base, next, owner, stamp), null);
  assert.equal(confirmedSiteUpdate(next.stages[0], today), true);
  assert.equal(next.stages[0].siteUpdate?.remainingDays, 3);
  assert.deepEqual(next.financeEntries, base.financeEntries);
  assert.deepEqual(next.stages[0].baseline, base.stages[0].baseline);
  assert.deepEqual(base, snapshot);
  assert.throws(() => applyStageControl(base, 'a', 'start', { ...input, remainingDays: 0, readyOn: today }, owner.name, 'management'));
  assert.throws(() => applyStageControl(base, 'a', 'delay', { ...input, date: today, remainingDays: 2, readyOn: today }, owner.name, 'management'));
});

test('acceptance starts the linked stage without changing parallel work, completion or payments', () => {
  const before = fixture(), completed = applyStageControl(before, 'a', 'complete', input, owner.name, 'management');
  assert.equal(completed.stages[0].status, 'awaiting_inspection');
  assert.equal(completed.stages[2].status, 'not_ready');
  assert.deepEqual(completed.financeEntries, before.financeEntries);
  assert.equal(validateStageControl(before, completed, owner, now), null);
  assert.equal(validateBaselineChanges(before, completed, owner, now), null);
  const accepted = applyStageControl(completed, 'a', 'accept', { ...input, date: '2026-08-16' }, owner.name, 'management');
  assert.equal(validateStageControl(completed, accepted, owner, now, automaticStartIssue), null);
  assert.equal(accepted.stages[0].actualEnd, '2026-08-15');
  assert.equal(accepted.stages[1].status, 'in_progress');
  assert.equal(accepted.stages[2].status, 'in_progress');
  assert.equal(accepted.stages[2].actualStart, planToday(new Date(now)));
  assert.equal(accepted.stages[2].statusHistory?.length, 1);
  assert.match(accepted.stages[2].statusHistory?.at(-1)?.note ?? '', /автоматически.*Подготовка/);
  assert.deepEqual(accepted.stages[0].statusHistory?.at(-1)?.nextStage, { id: 'b' });
  assert.deepEqual(accepted.financeEntries, before.financeEntries);
  assert.equal(accepted.stages[0].statusHistory?.length, 2);
});

test('only explicit task confirmations count; stage tracking is not a circular acceptance condition', () => {
  const s = fixture();
  s.tasks = [{ id: 'real', title: 'Работа', status: 'todo', priority: 'normal', assigneeId: 'worker', assigneeName: 'Прораб', reviewerId: 'owner', createdBy: owner.name, createdAt: now, updatedAt: now, dueDate: '2026-09-10', originalDueDate: '2026-09-10', stageId: 'a', rescheduleCount: 0, history: [] }];
  s.tasks.push({ ...s.tasks[0], id: 'auto-stage-a' });
  assert.equal(stageGaps(s, 'a').tasks.length, 1);
  const done = applyStageControl(s, 'a', 'complete', { ...input, tasks: ['real'] }, foreman.name, 'foreman', 'worker');
  assert.equal(done.tasks[0].status, 'review');
  assert.throws(() => applyStageControl(done, 'a', 'accept', input, owner.name, 'management'));
  const accepted = applyStageControl(done, 'a', 'accept', { ...input, tasks: ['real'] }, owner.name, 'management');
  assert.equal(accepted.tasks[1].status, 'done');
});

test('blocker resolution and dates require explicit confirmation', () => {
  const s = fixture(); s.stages[0].blocker = 'Нет поставки';
  assert.throws(() => applyStageControl(s, 'a', 'complete', input, owner.name, 'management'), /Препятствие|препятствие/);
  const done = applyStageControl(s, 'a', 'complete', { ...input, blockerResolved: true }, owner.name, 'management');
  const changed = structuredClone(done); changed.stages[0].completedOn = '2026-08-14';
  assert.ok(validateStageControl(done, changed, foreman, now));
  assert.throws(() => applyStageControl(fixture(), 'a', 'complete', { ...input, date: '2099-01-01' }, owner.name, 'management'));
});

test('roles cannot spoof acceptance, bypass review, or erase accepted evidence', () => {
  const s = fixture(), spoof = structuredClone(s); spoof.stages[0].acceptedBy = 'Виталий'; spoof.stages[0].actualEnd = '2026-08-15';
  assert.ok(validateStageControl(s, spoof, foreman, now));
  s.checkpoints = [{ id: 'cp', stageId: 'a', title: 'Осмотр', zone: 'Объект', status: 'accepted', requiredShots: [], photos: [], assignee: 'Прораб', reviewer: 'Виталий', acceptedAt: now, clientVisible: false }];
  const removed = structuredClone(s); removed.checkpoints[0].acceptedAt = '2026-01-01';
  assert.ok(validateStageControl(s, removed, foreman, now));
  const moved = applyStageControl(s, 'a', 'complete', input, owner.name, 'management');
  const accepted = applyStageControl(moved, 'a', 'accept', input, owner.name, 'management');
  accepted.checkpoints[0].stageId = 'b';
  assert.ok(validateStageControl(moved, accepted, owner, now));
});

test('radar shows concurrent and overdue stages; work forecast cannot overwrite handover promise', () => {
  const s = fixture(), before = structuredClone(s);
  const radar = stageRadar(s, '2026-09-09');
  assert.equal(radar.running.length, 2); assert.equal(radar.due.length, 3); assert.equal(radar.forecast, null);
  s.project.workForecastDate = '2026-10-10'; s.project.workForecastNote = 'Оценка оставшихся работ'; s.project.workForecastUpdatedAt = now;
  assert.equal(validateStageControl(before, s, owner, now), null);
  assert.equal(s.project.forecastDate, before.project.forecastDate);
  assert.equal(s.project.targetDate, before.project.targetDate);
  assert.equal(stageRadar(s, '2026-09-09').forecast, '2026-10-10');
  assert.equal(stageRadar(s, '2026-09-20').stale, true);
  s.stages[0].dependencyId = 'b';
  assert.ok(validateStageControl(before, s, owner, now));
  assert.equal(stageCanStart(s, s.stages[2]), false);
});

test('web and Telegram enforce acceptance before persistence', async () => {
  const before = fixture(), next = structuredClone(before); next.stages[0].status = 'accepted';
  const handler = createProjectWriteHandler({ ensureSchema: async () => {}, readSnapshot: async () => ({ state: before, revision: 1 }), changes: () => 1, applyAutomations: () => { throw Error('unexpected'); }, buildNotificationPlan: async () => { throw Error('unexpected'); }, dispatchNotifications: async () => {} });
  const response = await handler(new Request('https://app.test/api/state?projectId=project-1', { method: 'PUT', headers: { 'content-type': 'application/json', 'oai-authenticated-user-email': 'owner@example.test' }, body: JSON.stringify({ projectId: 'project-1', expectedRevision: 1, state: next }) }), { DB: {}, OWNER_EMAIL: 'owner@example.test' }, { waitUntil() {} });
  assert.equal(response.status, 422); assert.equal((await response.json()).error, 'invalid_stage_transition');
  const store = createTelegramProjectStore({ ensureSchema: async () => {}, readSnapshot: async () => ({ state: before, revision: 1 }), changes: () => 1, mutationNoop: Symbol() });
  await assert.rejects(store.mutate({ DB: {} }, 'project-1', owner.name, 'management', 'edit', 'edit', () => next), /invalid_stage_transition/);
});

test('a save acknowledgement keeps a concurrent stage edit while accepting server history', () => {
  const before = fixture(), sent = applyStageControl(before, 'a', 'complete', input, owner.name, 'management');
  const local = structuredClone(sent); local.stages[0].responsible = 'Новый ответственный';
  const remote = structuredClone(sent);
  assert.equal(validateStageControl(before, remote, owner, now), null);
  const model = reconcileSavedSnapshot({ ...createSyncModel({ state: before, revision: 1 }), state: local, dirty: true }, sent, { state: remote, revision: 2 });
  assert.equal(model.state.stages[0].responsible, local.stages[0].responsible);
  assert.deepEqual(model.state.stages[0].statusHistory, remote.stages[0].statusHistory);
  assert.equal(model.state.stages[0].statusNote, undefined);
  assert.equal(validateStageControl(remote, structuredClone(model.state), owner, now), null);
});

test('saved readiness survives acceptance without fabricating a finish or replacing evidence', () => {
  const base = fixture();
  const ready = applyStageControl(base, 'a', 'complete', { ...input, completionDateUnknown: true }, owner.name, 'management');
  assert.equal(validateStageControl(base, ready, owner, now), null);
  const saved = structuredClone(ready);
  const review = { ...input, reviewedObservationOn: input.date };
  assert.throws(() => applyStageControl(ready, 'a', 'accept', { ...review, reviewedObservationOn: '2026-08-13' }, owner.name, 'management'));
  const accepted = applyStageControl(ready, 'a', 'accept', { ...review, date: '2026-08-20', note: 'Осмотрено' }, owner.name, 'management');
  assert.equal(validateStageControl(ready, accepted, owner, now), null);
  assert.deepEqual(ready, saved);
  const stage = accepted.stages[0];
  assert.equal(stage.status, 'accepted');
  assert.equal(stage.completionObservedOn, input.date);
  assert.equal(stage.completionNote, input.note);
  assert.equal(stage.completedOn, undefined);
  assert.equal(stage.actualEnd, undefined);
  assert.equal(stage.acceptedAt?.slice(0, 10), '2026-08-20');
  assert.deepEqual(stage.statusHistory?.slice(0, -1), ready.stages[0].statusHistory);
  assert.deepEqual(accepted.financeEntries, base.financeEntries);
  assert.throws(() => applyStageControl(accepted, 'a', 'accept', input, owner.name, 'management'));
  assert.throws(() => applyStageControl(ready, 'a', 'accept', { ...review, date: '2026-08-14' }, owner.name, 'management'));
  assert.ok(validateStageControl(base, structuredClone(accepted), owner, now));
  assert.ok(validateStageControl(ready, structuredClone(accepted), foreman, now));
  const pending = structuredClone(ready);
  pending.checkpoints = [{ id: 'cp', stageId: 'a', title: 'Фотофиксация', zone: 'Объект', status: 'pending', requiredShots: [], photos: [], assignee: 'Прораб', reviewer: 'Виталий', clientVisible: false }];
  assert.throws(() => applyStageControl(pending, 'a', 'accept', review, owner.name, 'management'), /Фотофиксация/);
  const bypass = structuredClone(accepted);
  bypass.checkpoints = structuredClone(pending.checkpoints);
  assert.ok(validateStageControl(pending, bypass, owner, now));
});


test('starting any object and stage without typed note preserves history, money and independent acceptance', () => {
  for (const projectId of ['kelosi', 'tsvelodubovo', 'future-object']) {
    for (const stageId of ['a', 'parallel']) {
      const base = fixture(); base.project.id = projectId;
      const stage = base.stages.find(row => row.id === stageId)!;
      stage.status = 'ready'; delete stage.actualStart;
      stage.statusHistory = [{ at: now, actor: 'Ранее', status: 'ready', note: 'Сохранённая история', completedOn: null }];
      const original = structuredClone(base);
      const next = applyStageControl(base, stageId, 'start', { date: input.date, note: '  ', tasks: [] }, owner.name, 'management');
      assert.equal(validateStageControl(base, next, owner, now), null);
      const saved = next.stages.find(row => row.id === stageId)!;
      assert.equal(saved.status, 'in_progress');
      assert.equal(saved.actualStart, input.date);
      assert.equal(saved.statusHistory?.length, 2);
      assert.deepEqual(saved.statusHistory?.[0], stage.statusHistory[0]);
      assert.equal(saved.statusHistory?.[1].actor, owner.name);
      assert.equal(saved.statusHistory?.[1].at, now);
      assert.equal(saved.statusHistory?.[1].note, 'Начало работ зафиксировано.');
      assert.equal(saved.completedOn, undefined);
      assert.equal(saved.acceptedAt, undefined);
      assert.deepEqual(next.financeEntries, base.financeEntries);
      assert.deepEqual(next.checkpoints, base.checkpoints);
      assert.deepEqual(next.tasks, base.tasks);
      assert.deepEqual(base, original);
      for (const action of ['complete', 'accept', 'delay', 'not_started', 'rework'] as const) {
        assert.throws(() => applyStageControl(base, stageId, action, { date: input.date, note: '', tasks: [] }, owner.name, 'management'), /результат или причину/);
      }
    }
  }
});

test('date-only start retains predecessor, blocker and date checks and permits existing funding decision', () => {
  const base = fixture(); const noNote = { ...input, note: '' };
  assert.throws(() => applyStageControl(base, 'b', 'start', noNote, owner.name, 'management'), /предыдущий/);
  base.stages[1].status = 'ready';
  assert.throws(() => applyStageControl(base, 'parallel', 'start', { ...noNote, date: '2099-01-01' }, owner.name, 'management'), /будущем/);
  base.stages[1].blocker = 'Нет поставки';
  assert.throws(() => applyStageControl(base, 'parallel', 'start', noNote, owner.name, 'management'), /препятствие/i);
  const started = applyStageControl(base, 'parallel', 'start', { ...noNote, note: 'Решение руководителя — Согласована отсрочка', blockerResolved: true }, owner.name, 'management');
  assert.equal(validateStageControl(base, started, owner, now), null);
  assert.equal(started.stages[1].statusHistory?.at(-1)?.note, 'Решение руководителя — Согласована отсрочка');
});

const pendingAcceptance = () => {
  const state = fixture();
  Object.assign(state.stages[0], { status: 'awaiting_inspection', completedOn: input.date, completionNote: input.note });
  return state;
};
const approve = (before: ReturnType<typeof fixture>, stamp = now, date = '2026-08-16') => {
  const candidate = applyStageControl(before, 'a', 'accept', { ...input, date }, owner.name, 'management');
  assert.equal(validateStageControl(before, candidate, owner, stamp, automaticStartIssue), null);
  return candidate;
};

test('legacy handoff follows order without relying on array position, never runs twice or past the last row', () => {
  const before = pendingAcceptance(), [source, parallel, target] = before.stages;
  delete target.dependencyId;
  target.order = 2;
  parallel.order = 3;
  parallel.status = 'not_ready';
  before.stages = [parallel, target, source];
  const saved = approve(before, '2026-09-09T22:00:00Z');
  assert.equal(saved.stages[1].actualStart, '2026-09-10');
  assert.equal(saved.stages[0].status, 'not_ready');
  assert.equal(target.status, 'not_ready');
  const again = structuredClone(saved);
  assert.equal(validateStageControl(saved, again, owner, now, automaticStartIssue), null);
  assert.deepEqual(again.stages, saved.stages);
  source.order = 4;
  assert.equal(approve(before).stages.some(row => row.status === 'in_progress'), false);
});

test('one direct branch starts and an existing start or blocker is never overwritten', () => {
  const before = pendingAcceptance();
  before.stages.unshift({ ...before.stages[2], id: 'later', order: 4 });
  const result = approve(before);
  assert.equal(result.stages[3].status, 'in_progress');
  assert.equal(result.stages[0].status, 'ready');
  Object.assign(before.stages[3], { status: 'in_progress', actualStart: '2026-08-17' });
  assert.equal(approve(before).stages[3].actualStart, '2026-08-17');
  Object.assign(before.stages[3], { status: 'blocked', actualStart: undefined, blocker: 'Ждём поставку' });
  const held = approve(before);
  assert.equal(held.stages[3].blocker, 'Ждём поставку');
  assert.equal(held.stages[3].status, 'blocked');
  assert.equal(held.stages[0].actualStart, undefined);
  assert.match(held.stages[1].statusHistory?.at(-1)?.nextStage?.reason ?? '', /препятствие/);
});

test('scheduled handoff respects all gates, lag and work calendar', () => {
  const before = pendingAcceptance(), target = before.stages[2];
  delete target.dependencyId;
  target.schedule = { kind: 'work', phase: 'Стройка', summaryOf: [], calendar: 'daily', daysOff: [], crew: '', reporterId: '', updatedAt: now,
    dependencies: [{ stageId: 'a', gate: 'accepted', lagDays: 0 }] };
  const sameDay = approve(before, now, '2026-09-09');
  assert.equal(sameDay.stages[2].actualStart, undefined);
  assert.match(sameDay.stages[0].statusHistory?.at(-1)?.nextStage?.reason ?? '', /пауза.*10\.09\.2026/);
  assert.equal(approve(before).stages[2].actualStart, '2026-09-09');
  target.schedule.daysOff = ['2026-09-10'];
  assert.match(approve(before, now, '2026-09-09').stages[0].statusHistory?.at(-1)?.nextStage?.reason ?? '', /пауза.*11\.09\.2026/);
  target.schedule.daysOff = ['2026-09-09'];
  assert.equal(approve(before).stages[2].actualStart, undefined);
  target.schedule.daysOff = [];
  target.schedule.dependencies.push({ stageId: 'parallel', gate: 'completed', lagDays: 0 });
  assert.equal(approve(before).stages[2].actualStart, undefined);
});

test('unlinked detailed PPR starts only an unambiguous consecutive row', () => {
  const before = pendingAcceptance();
  before.stages.splice(1,1);
  delete before.stages[1].dependencyId;
  before.stages[1].schedule = { kind: 'work', phase: 'Стройка', summaryOf: [], calendar: 'daily', daysOff: [], crew: '', reporterId: '', updatedAt: now, dependencies: [] };
  assert.equal(approve(before).stages[1].actualStart, undefined);
  before.stages[0].planEnd = '2026-08-15';
  before.stages[1].planStart = '2026-08-16';
  assert.equal(approve(before).stages[1].actualStart, '2026-09-09');
  before.stages.push({ ...before.stages[1], id: 'alternate' });
  assert.equal(approve(before).stages[1].actualStart, undefined);
});

test('insufficient funding preserves acceptance and all financial records, shows why a manual decision is needed', () => {
  const before = pendingAcceptance();
  before.financeEntries.push({ id: 'expense', stageId: 'b', kind: 'expense', status: 'committed', description: 'Счёт',
    amount: 500000, paidAmount: 100000, dueDate: '2026-08-17', date: input.date, counterparty: 'Поставщик' });
  const saved = approve(before);
  assert.equal(saved.stages[0].status, 'accepted');
  assert.equal(saved.stages[2].actualStart, undefined);
  assert.match(saved.stages[0].statusHistory?.at(-1)?.nextStage?.reason ?? '', /финансированию/);
  assert.deepEqual(saved.financeEntries, before.financeEntries);
  assert.deepEqual(saved.treasury, before.treasury);
});

test('personal acceptance starts the next stage, but recorded observations and historical data do not start anything on load', () => {
  const before = fixture(), at = '2026-09-09T13:00:00Z';
  const next = applyStageControl(before, 'a', 'owner_accept', { ...input, completionDateUnknown: true }, owner.name, 'management', 'owner',
    { clock: { now: () => at }, ids: { next: key => key } });
  assert.equal(validateStageControl(before, next, { ...owner, isOwner: true }, at, automaticStartIssue), null);
  assert.equal(next.stages[2].actualStart, '2026-09-09');
  assert.equal(next.stages[0].actualEnd, undefined);
  const old = structuredClone(next);
  old.stages[2] = before.stages[2];
  const changed = structuredClone(old);
  changed.project.name = 'Другая запись';
  assert.equal(validateStageControl(old, changed, owner, at, automaticStartIssue), null);
  assert.equal(changed.stages[2].status, 'not_ready');
});

test('acceptance preview, HTTP transaction, automatic tasks and acknowledgement use the same successor', async () => {
  const before = pendingAcceptance();
  const preview = previewStageControl(before, { stageId: 'a', action: 'accept', input, expected: stageCommandSnapshot(before, 'a') },
    { name: owner.name, role: 'management' }, now);
  assert.ok(preview.ok);
  assert.equal(preview.state.stages[2].status, 'in_progress');
  assert.equal(before.stages[2].status, 'not_ready');
  const sent = applyStageControl(before, 'a', 'accept', input, owner.name, 'management');
  const writes: string[] = [];
  const db = {
    prepare: () => ({ bind: (...args: unknown[]) => Object.assign(args, { all: async () => ({ results: [] }) }) }),
    batch: async (statements: string[][]) => { writes.push(statements[0][0]); return [{ meta: { changes: 1 } }]; },
  };
  const handler = createProjectWriteHandler({
    ensureSchema: async () => {}, readSnapshot: async () => ({ state: before, revision: 1 }), changes: () => 1,
    applyAutomations: applyBattleAutomations, buildNotificationPlan: async () => ({ deliveries: [] }), dispatchNotifications: async () => {},
  });
  const response = await handler(new Request('https://app.test/api/state?projectId=project-1', { method: 'PUT',
    headers: { 'content-type': 'application/json', 'oai-authenticated-user-email': 'owner@example.test' },
    body: JSON.stringify({ projectId: 'project-1', expectedRevision: 1, state: sent }) }),
    { DB: db, OWNER_EMAIL: 'owner@example.test' }, { waitUntil() {} });
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  assert.equal(writes.length, 1);
  const saved = JSON.parse(writes[0]);
  assert.equal(saved.stages[0].status, 'accepted');
  assert.equal(saved.stages[2].status, 'in_progress');
  assert.equal(saved.tasks.filter(t => t.id === 'auto-stage-b').length, 1);
  assert.equal(saved.checkpoints.filter(point => point.stageId === 'b' && point.status === 'pending').length, 1);
  assert.deepEqual(saved.financeEntries, before.financeEntries);
  assert.deepEqual(result.snapshot.state.stages, saved.stages);
  const local = structuredClone(sent);
  local.project.name = 'Обновлённое название';
  const sync = reconcileSavedSnapshot({ ...createSyncModel({ state: before, revision: 1 }), state: local, dirty: true }, sent, result.snapshot);
  assert.equal(sync.state.project.name, local.project.name);
  assert.equal(sync.state.stages[2].status, 'in_progress');
  assert.equal(sync.state.stages[2].actualStart, saved.stages[2].actualStart);
});
