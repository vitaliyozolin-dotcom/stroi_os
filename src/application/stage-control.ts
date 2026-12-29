import type { Clock, IdGenerator } from './ports.ts';
import type { ConstructionSnapshot, ConstructionPatch } from '../domain/contexts.ts';
import { moduleChange, executeModule, type ModuleRepository } from './module-repository.ts';
import { stageControlFingerprint } from '../domain/construction/index.js';
import type { ActivityEvent, UserRole } from '../entities/index';
import { hasSavedObservation, planToday, validPlanDate } from '../domain/construction/index.js';
import { stageCanStart, stageGaps, stageDependencyIssue } from '../domain/construction/index.js';
import { addScheduleDays } from '../domain/construction/index.js';

import { canWaivePhoto } from '../domain/construction/stage-validation.js';
export type InspectionChoice = { id: string; expected: string; mode: 'evidence' | 'waive'; reason?: string };
export type StageAction = 'start' | 'not_started' | 'complete' | 'accept' | 'owner_accept' | 'delay' | 'rework';
export function applyStageControl(state: ConstructionSnapshot, id: string, action: StageAction, input: { inspections?: InspectionChoice[]; date: string; note: string; tasks: string[]; completionDateUnknown?: boolean; reviewedObservationOn?: string; blockerResolved?: boolean; remainingDays?: number; readyOn?: string; nextAction?: string; issueOwner?: string }, actor: string, role: UserRole, userId?: string, runtime?: { clock: Clock; ids: IdGenerator }): { snapshot: ConstructionSnapshot; event: ActivityEvent } {
  const timestamp = runtime?.clock.now() ?? new Date().toISOString();
  const todayKey = planToday(new Date(timestamp));
  const nextId = (prefix: string) => runtime?.ids.next(prefix) ?? crypto.randomUUID();
  if (role === 'client') throw new Error('Нет прав на изменение этапа.');
  const next = structuredClone(state), stage = next.stages.find((s) => s.id === id);
  if (!stage || stage.status === 'accepted') throw new Error('Этап уже принят или не найден.');
  if (['start', 'complete', 'accept', 'owner_accept'].includes(action)) {
    const issue = stageDependencyIssue(state, stage, action === 'start' ? 'start' : 'finish', input.completionDateUnknown ? todayKey : input.date);
    if (issue) throw new Error(issue);
  }

  if (action === 'owner_accept') {
    if (role !== 'management' || userId !== 'owner') throw new Error('Подтверждение по факту доступно владельцу.');
    if (stage.schedule?.kind === 'summary') throw new Error('Подтвердите вложенные работы по отдельности.');
    const gaps = stageGaps(next, id);
    if (gaps.tasks.length || gaps.checkpoints.length || stage.blocker) throw new Error('Сначала завершите задачи, примите контрольные точки и устраните препятствия.');
    const today = todayKey, now = timestamp;
    if (!validPlanDate(input.date) || input.date > today) throw new Error('Укажите дату выполнения не позже сегодня.');
    if (stage.actualStart && (input.completionDateUnknown ? today : input.date) < stage.actualStart) throw new Error('Выполнение не может быть раньше начала.');
    if (input.completionDateUnknown && stage.completedOn) throw new Error('Известная дата выполнения сохраняется.');
    if (!input.completionDateUnknown) {
      if (stage.completedOn && stage.completedOn !== input.date) throw new Error('Известная дата выполнения сохраняется.');
      if (stage.completionObservedOn && input.date > stage.completionObservedOn) throw new Error('Работа уже была готова на дату наблюдения.');
      stage.completedOn = input.date;
    } else stage.completionObservedOn ||= today;
    const note = input.note.trim() || 'Лично подтверждаю: этап выполнен.';
    if (note.length > 2000) throw new Error('Комментарий — до 2000 символов.');
    stage.ownerAcceptance = { note };
    stage.status = 'accepted'; stage.statusNote = `Подтверждение владельца: ${note}`;
    stage.completionNote ||= note; stage.blocker = undefined;
    stage.actualEnd = stage.completedOn; stage.acceptedAt = now; stage.acceptedBy = actor;
    // Subtasks and quality evidence retain their own truthful status.
    const tracking = next.tasks.find(t => t.id === `auto-stage-${id}`);
    if (tracking) { tracking.status = 'done'; tracking.completedAt = now; tracking.completionNote = note; }
    for (const candidate of next.stages) if (!candidate.schedule && candidate.status === 'not_ready' && !candidate.blocker && (candidate.dependencyId || candidate.dependency) && stageCanStart(next, candidate, today)) candidate.status = 'ready';
    return { snapshot: next, event: { id: nextId('activity'), timestamp: now, actor, text: `Владелец подтвердил этап «${stage.name}»: ${note}`, tone: 'positive' } };
  }
  if (role !== 'management' && stage.schedule && (!userId || userId !== stage.schedule.reporterId)) throw new Error('Состояние этой работы подтверждает назначенный сотрудник или управление.');
  // Starting is a dated fact, not a result or an explanation. Keep the audit protocol
  // intact with a system-generated note when no explicit funding decision was supplied.
  const statusNote = input.note.trim() || (action === 'start' ? 'Начало работ зафиксировано.' : '');
  if (!statusNote) throw new Error('Укажите результат или причину.');
  if (stage.blocker && ['start', 'complete', 'accept'].includes(action) && !input.blockerResolved) throw new Error('Подтвердите, что препятствие устранено.');
  if (!validPlanDate(input.date)) throw new Error('Укажите дату.');
  if (input.completionDateUnknown && (action !== 'complete' || role !== 'management' || stage.completedOn || input.tasks.length || stage.schedule?.kind === 'summary')) throw new Error('Наблюдение без точной даты фиксирует управление отдельно от закрытия задач и сводных этапов.');
  const observed = action === 'accept' && hasSavedObservation(stage, todayKey) && input.reviewedObservationOn === stage.completionObservedOn;
  if (action === 'accept' && !observed && !validPlanDate(stage.completedOn || stage.actualEnd)) throw new Error('Сначала подтвердите или уточните фактическую дату выполнения. Дата приёмки её не заменяет.');
  const today = todayKey, now = timestamp;
  if (action !== 'delay' && input.date > today) throw new Error('Дата факта не может быть в будущем.');
  if (action === 'delay' && (input.date < today || input.date < stage.planStart)) throw new Error('Ожидаемое окончание должно быть сегодня или позже начала этапа.');
  stage.statusNote = observed ? `Принято по готовности к ${stage.completionObservedOn}. ${statusNote}` : statusNote;
  if (action === 'not_started') {
    if (stage.actualStart || stage.completedOn || !['not_ready', 'ready', 'blocked'].includes(stage.status)) throw new Error('Начатую или выполненную работу нельзя отметить как не начатую.');
    stage.status = 'not_ready'; stage.blocker = input.note.trim();
  } else if (action === 'start') {
    stage.actualStart ||= input.date;
    stage.status = 'in_progress'; stage.blocker = undefined;
  } else if (action === 'delay') {
    stage.status = 'blocked'; stage.blocker = input.note.trim();
    stage.forecastEnd = input.date; stage.forecastReason = input.note.trim(); stage.forecastUpdatedAt = now;
  } else if (action === 'rework') {
    if (role !== 'management') throw new Error('Возвращает на доработку управление.');
    stage.status = 'rework'; stage.blocker = input.note.trim(); stage.completedOn = undefined; stage.completionObservedOn = undefined;
  } else {
    if (action === 'accept' && input.inspections?.length) {
      if (role !== 'management' || stage.status !== 'awaiting_inspection') throw new Error('Проверку выполняет управление при приёмке.');
      for (const choice of input.inspections) {
        const point = next.checkpoints.find(p => p.id === choice.id && p.stageId === id);
        if (!point || point.status === 'accepted' || JSON.stringify(point) !== choice.expected)
          throw new Error('Контрольная точка изменилась. Проверьте её ещё раз.');
        const waived = choice.mode === 'waive';
        if (waived) {
          const reason = choice.reason?.trim();
          if (!canWaivePhoto(stage, point) || !reason || reason.length > 500)
            throw new Error('Для этой работы нужны подтверждения или основание приёмки без фото.');
          point.photoWaiver = { reason, actor, at: now };
        } else {
          if (point.status === 'rework' || choice.mode !== 'evidence' || (!point.requiredShots.length && !point.measurement?.trim()) || point.photos.length < point.requiredShots.length)
            throw new Error('Добавьте обязательные кадры.');
          point.clientVisible = true;
        }
        point.status = 'accepted';
        point.acceptedAt = now;
        const request = next.tasks.find(t => t.id === 'auto-photo-' + point.id && t.stageId === id);
        if (request && !request.reviewerId && !['done','canceled'].includes(request.status)) {
          request.status = waived ? 'canceled' : 'done';
          request.updatedAt = now;
          if (!waived) request.completedAt = now;
          request.completionNote = [request.completionNote, waived ? 'Запрос снят решением руководителя без фото' : 'Фото проверены при приёмке'].filter(Boolean).join(' · ');
        }
      }
      stage.statusNote += ' · ' + input.inspections.map(c => c.mode === 'waive' ? 'Без фото: ' + c.reason?.trim() : 'Подтверждения проверены').join(' · ');
    }
    for (const task of stageGaps(next, id).tasks.filter((t) => input.tasks.includes(t.id))) {
      if (role !== 'management' && task.assigneeId !== userId) throw new Error('Подтверждайте только свои задачи.');
      task.status = role === 'management' || !task.reviewerId ? 'done' : 'review';
      task.completedAt = task.status === 'done' ? `${input.date}T12:00:00+03:00` : undefined;
      task.completionNote = input.note.trim(); task.updatedAt = now;
      task.history.unshift({ id: nextId('task-history'), timestamp: now, actor, kind: 'completed', text: `Отмечено при выполнении этапа: ${input.note.trim()}` });
    }
    if (input.completionDateUnknown) stage.completionObservedOn = input.date;
    else stage.completedOn = action === 'accept' ? stage.completedOn || stage.actualEnd! : input.date;
    if (action !== 'accept' || !stage.completionNote) stage.completionNote = input.note.trim();
    stage.blocker = undefined;
    if (stage.actualStart && (stage.completedOn || stage.completionObservedOn || '') < stage.actualStart) throw new Error('Выполнение не может быть раньше фактического начала.');
    if (action === 'accept') {
      const gaps = stageGaps(next, id);
      if (role !== 'management') throw new Error('Этап принимает управление.');
      if (gaps.checkpoints.length) throw new Error('Сначала примите контрольные точки в разделе «Качество» — ' + gaps.checkpoints.map(point => point.title).join(', '));
      if (gaps.tasks.length) throw new Error('Сначала завершите задачи этапа.');
      if (observed && input.date < stage.completionObservedOn!) throw new Error('Приёмка не может быть раньше подтверждения готовности.');
      if (!observed && input.date < stage.completedOn!) throw new Error('Приёмка не может быть раньше выполнения.');
      stage.status = 'accepted'; stage.actualEnd = stage.completedOn; stage.acceptedAt = `${input.date}T12:00:00+03:00`; stage.acceptedBy = actor;
      const tracking = next.tasks.find((t) => t.id === `auto-stage-${id}`);
      if (tracking) { tracking.status = 'done'; tracking.completedAt = now; tracking.completionNote = input.note.trim(); }
    } else stage.status = 'awaiting_inspection';
  }
  if (stage.schedule && input.remainingDays !== undefined && ['start', 'delay'].includes(action)) {
    if (!Number.isInteger(input.remainingDays) || input.remainingDays < 1 || input.remainingDays > 730) throw new Error('Остаток — от 1 до 730 рабочих дней.');
    if (!validPlanDate(input.readyOn)) throw new Error('Укажите дату доступности работ.');
    if (action === 'delay' && (!input.nextAction?.trim() || !input.issueOwner?.trim())) throw new Error('Укажите ближайшее действие и ответственного за задержку.');
    stage.siteUpdate = { asOf: today, reviewOn: addScheduleDays(today, 7), remainingDays: input.remainingDays, readyOn: input.readyOn!, acceptanceOn: '', note: statusNote, nextAction: input.nextAction?.trim() || '', issueOwner: input.issueOwner?.trim() || '', requestId: nextId('schedule-review') };
  }
  for (const candidate of next.stages) if (!candidate.schedule && candidate.status === 'not_ready' && !candidate.blocker && (candidate.dependencyId || candidate.dependency) && stageCanStart(next, candidate, today)) candidate.status = 'ready';
  return { snapshot: next, event: { id: nextId('activity'), timestamp: now, actor, text: `Этап «${stage.name}»: ${statusNote}`, tone: action === 'delay' || action === 'rework' ? 'warning' : 'positive' } };
}

export const stageCommandSnapshot = (state: ConstructionSnapshot, stageId: string) => { const stage = state.stages.find(row => row.id === stageId); return JSON.stringify([state.project.id, stage ? stageControlFingerprint(stage) : null]); };
export interface StageControlInput { stageId: string; action: StageAction; input: Parameters<typeof applyStageControl>[3]; expected: string }
export const createStageControlUseCases = (repository: ModuleRepository<ConstructionSnapshot, ConstructionPatch>, identity: { name: string; role: UserRole; id?: string }, clock: Clock, ids: IdGenerator) => ({
 control: (command: StageControlInput) => executeModule(repository, state => {
  try {
   if (command.expected !== stageCommandSnapshot(state, command.stageId)) throw new Error('Этап обновился. Откройте форму заново.');
   const result = applyStageControl(state, command.stageId, command.action, command.input, identity.name, identity.role, identity.id, { clock, ids });
   const change = moduleChange(state, { stages: result.snapshot.stages, tasks: result.snapshot.tasks, ...(command.input.inspections?.length ? { checkpoints: result.snapshot.checkpoints } : {}) }, 'schedule_updated', result.event.text, { identity, clock, ids }, result.event.tone, false);
   return { ok: true as const, change: { ...change, event: result.event } };
  } catch (failure) { return { ok: false as const, error: failure instanceof Error ? failure.message : 'Не удалось изменить этап.' }; }
 }),
});
