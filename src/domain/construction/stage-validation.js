import { planToday, validPlanDate, acceptedObservation } from './plan-baseline.js';
import { stageGaps, stageCanStart, stageDependencyIssue } from './stage-control.js';
import { validateScheduleReview } from './schedule-validation.js';
import { scheduleWorkDates } from './schedule-forecast.js';
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const text = (v) => typeof v === 'string' ? v.trim() : '';
export const qualityShotTemplate = stage => {
  const name = `${stage?.name ?? ''} ${stage?.shortName ?? ''}`.toLocaleLowerCase('ru');
  if (/подготовка (участка|площадки|стройплощадки)|расчистка/u.test(name))
    return ['Общий вид подготовленного участка', 'Подъезд и площадка для материалов'];
  if (/доставк|поставк|при[её]мка материалов/u.test(name) && !/сборк|монтаж|устройств/u.test(name))
    return ['Общий вид поставки', 'Маркировка и состояние материалов'];
  if (/пусконалад|испытани/u.test(name)) return ['Оборудование и маркировка', 'Результаты испытаний по проекту'];
  if (/сдача (дома|объекта)|передача ключ/u.test(name)) return ['Общий вид дома', 'Готовые помещения', 'Инженерное оборудование при передаче'];
  if (/окна|окон |оконн|двер/u.test(name) && !/сборк|фундамент/u.test(name))
    return ['Общий вид проёмов', 'Монтажные швы и примыкания', 'Откосы и отливы'];
  if (/утеплен|теплоизоляц/u.test(name)) return ['Утепление до зашивки', 'Стыки и примыкания', 'Толщина слоя с мерной шкалой'];
  if (/фундамент|сва[ийя]/u.test(name)) return ['Общий вид фундамента', 'Узлы и соединения основания', 'Контроль отметок и геометрии'];
  if (/кровл|крыш/u.test(name) && !/перекрыт/u.test(name)) return ['Общий вид кровли', 'Примыкания и проходки', 'Узлы крепления и водоотвода'];
  if (/инженер|электр|водоснаб|канализ|отоплен/u.test(name)) return ['Трассы до закрытия конструкций', 'Соединения и маркировка', 'Результат предусмотренного испытания'];
  if (/контур|перекрыт|обвяз|каркас|sip|сип/u.test(name)) return ['Общий вид конструкций', 'Узлы креплений и соединений', 'Скрываемые слои до закрытия'];
  if (/отдел|фасад/u.test(name)) return ['Общий вид результата', 'Примыкания и качество поверхности'];
  // Unknown work requires the engineer to define its own checklist, not seven invented requirements.
  return [];
};

// Derive a plan without editing the saved record. Pin it on first upload or start.
export function plannedShots(stage, point) {
  const saved = point.requiredShots ?? [];
  if (!stage || stage.status === 'accepted' || stage.id !== point.stageId || point.status === 'accepted'
      || saved.length || point.photos?.length || text(point.measurement) || point.photoWaiver) return saved;
  return qualityShotTemplate(stage);
}

export const pendingAfterAcceptance = (stage, point) =>
  stage?.status === 'accepted' && stage.id === point.stageId && point.status === 'pending';

export function inspectionHint(stage, point, mode, reason) {
  if (point.status === 'rework') return 'Откройте «Качество» и отправьте исправления на проверку.';
  if (mode === 'waive' && canWaivePhoto(stage, point)) return text(reason) ? '' : 'Укажите основание приёмки без фото.';
  const shots = plannedShots(stage, point);
  const left = shots.length - point.photos.length;
  if (left > 0) return 'Добавьте фото (осталось ' + left + ')' +
    (canWaivePhoto(stage, point) ? ' или выберите «Принять без фото».' : '. Следующий кадр — ' + shots[point.photos.length] + '.');
  if (!shots.length && !text(point.measurement)) {
    if (point.photos.length) return 'Фотографии без списка. Сверьте их с руководителем в разделе «Качество».';
    return canWaivePhoto(stage, point) ? 'Задайте список кадров или выберите приёмку без фото.' : 'Задайте список кадров и сохраните его.';
  }
  return mode === 'evidence' ? '' : 'Проверьте подтверждения и поставьте отметку «Проверил».';
}

// Legacy records lack a reliable safety flag. Only allow routine, visible
// operations. Unknown work, inspection points and measurements fail closed.
function safeForException(stage, point) {
  if (!stage || !point || point.stageId !== stage.id || point.measurement?.trim()
      || ['summary','control'].includes(stage.schedule?.kind)

      || [stage,point].some(x => x.critical || x.hiddenWork || x.requiresPhoto || x.photoRequired || x.isHidden || x.isCritical)) return false;
  const scope = [stage.name, stage.shortName, stage.schedule?.phase, point.title, point.zone, ...(point.requiredShots ?? [])].join(' ');
  if (/скрыт|критич|обязател|до (?:закрытия|зашивки|заливки|засыпки)|акт освид|фундамент|сва[йия]|армир|арматур|бетон|изоляц|утепл|закладн|заземл|электропровод|кабел|опресс|труб|трасс|канализац|дренаж|стяжк|т[её]пл.*пол|несущ|перекрыт|стропил|мембран|гермет|креп[её]ж|узел|каркас|монтаж|испытан|проводк|hidden|critical/i.test(scope)) return false;
  return true;
}
export function inspectionCategory(stage, point) {
  if (!safeForException(stage, point)) return 'required';
  if (point.controlCategory) return point.controlCategory === 'visual' ? 'visual' : 'required';
  if (!/^фотофиксация(?:\s|:|$)/i.test(text(point.title))) return 'required';
  const routine = /^(?:подготовка (?:участка|площадки|стройплощадки)(?: и временн(?:ые сети|ых сетей)| под строительство)?|подготовка|организация стройплощадки|расчистка участка|доставка(?: материалов)?|при[её]мка материалов|уборка(?: .*)?|вывоз мусора|благоустройство|озеленение|покраска|окраска стен|чистовая отделка|установка мебели|передача (?:ключей|объекта|дома)|сдача объекта)$/i.test(text(stage.name))
    || stage.schedule?.kind === 'supply';
  return routine ? 'visual' : 'required';
}
export function canWaivePhoto(stage, point) {
  return point.status !== 'rework' && inspectionCategory(stage,point) === 'visual';
}
// Only a previously saved inspection record can establish readiness without a precise finish.
export function hasSavedObservation(stage, today = planToday()) {
  return stage.status === 'awaiting_inspection' && stage.schedule?.kind !== 'summary'
    && !stage.completedOn && !stage.actualEnd && validPlanDate(stage.completionObservedOn)
    && stage.completionObservedOn <= today && (!stage.actualStart || stage.actualStart <= stage.completionObservedOn)
    && Boolean(text(stage.completionNote));
}
// Follow a declared finish-to-start link first. Imported PPRs may only
// contain numbered rows: use the immediate next row, never skip a hold
// or start every parallel branch. Select against the saved plan.
function successor(stages, source) {
  const links = stages.filter(row => row.id !== source.id && (
    row.schedule ? row.schedule.dependencies?.some(d => d.stageId === source.id && (d.type ?? 'FS') === 'FS')
      : row.dependencyId ? row.dependencyId === source.id
      : row.dependency && [source.shortName, source.name].includes(row.dependency)
  ));
  const byOrder = (a, b) => a.order - b.order;
  if (links.length) return links.sort(byOrder)[0];
  const [row, following] = stages.filter(item => item.order > source.order).sort(byOrder);
  if (!row || row.order === following?.order || row.dependencyId || row.dependency || row.schedule?.dependencies?.length) return;
  if (!row.schedule && !source.schedule) return row;
  // An unlinked detailed plan is sequential only when the adjacent
  // work intervals do not overlap. A summary is never a start signal.
  if (source.schedule?.kind !== 'summary' && validPlanDate(source.planEnd)
      && validPlanDate(row.planStart) && source.planEnd <= row.planStart) return row;
}

// Run only AFTER the caller's entire change passed validation. A client
// still cannot inject a start by editing a prerequisite in the same write.
function startSuccessor(previous, next, source, actor, now, today, checkStart) {
  if (['workspace', 'draft', 'archived', 'completed'].includes(next.project.status)
      || ['on_hold', 'canceled', 'completed'].includes(next.orderRelations?.status)
      || ['handover', 'closed', 'warranty'].includes(next.project.lifecycle?.phase)) return;
  const original = previous.stages.find(row => row.id === source.id);
  const old = successor(previous.stages, original);
  if (!old || old.schedule?.kind === 'summary') return;
  const target = next.stages.find(row => row.id === old.id);
  if (!target || successor(next.stages, source)?.id !== old.id) return;
  const hasFact = row => row.actualStart || row.completedOn || row.actualEnd || row.completionObservedOn || row.acceptedAt;
  if ([old, target].some(row => hasFact(row) || !['not_ready', 'ready', 'blocked'].includes(row.status))) return;

  const receipt = source.statusHistory.at(-1);
  const hold = reason => { receipt.nextStage = { id: target.id, reason }; };
  if (old.blocker || target.blocker || old.status === 'blocked' || target.status === 'blocked')
    return hold('Сначала устраните препятствие и запустите этап вручную.');
  if (old.dependencyId !== target.dependencyId || old.dependency !== target.dependency || !same(old.schedule, target.schedule))
    return hold('Изменились условия старта. Проверьте график.');
  // The newly accepted source is the sole fresh prerequisite that may
  // authorise this transition. All other gates must already be satisfied.
  const approved = { ...previous, stages: previous.stages.map(row => row.id === source.id ? source : row) };
  const issue = stageDependencyIssue(approved, old, 'start', today) || stageDependencyIssue(next, target, 'start', today);
  if (issue) return hold(issue);
  const readyOn = [today, old.siteUpdate?.readyOn, target.siteUpdate?.readyOn].filter(validPlanDate).sort().at(-1);
  const available = target.schedule ? scheduleWorkDates(readyOn, 1, target.schedule)[0] : readyOn;
  if (available > today) {
    const reason = readyOn > today ? 'Работа пока недоступна по последней сверке.' : 'Сегодня выходной по календарю этапа.';
    return hold(`${reason} Начать вручную можно с ${available.split('-').reverse().join('.')}.`);
  }
  const started = { ...target, status: 'in_progress', actualStart: today };
  const candidate = { ...next, stages: next.stages.map(row => row === target ? started : row) };
  const refusal = checkStart(previous, candidate, target.id, today);
  if (refusal) return hold(refusal);

  receipt.nextStage = { id: target.id };
  target.status = 'in_progress';
  target.actualStart = today;
  // Replace only the transient “ready” stamp from this same command.
  target.statusHistory = [...(old.statusHistory ?? []), { at: now, actor, status: target.status,
    note: `Этап начат автоматически после приёмки «${source.shortName || source.name}».`, completedOn: null }];
}

export function validateStageControl(previous, next, identity, now = new Date().toISOString(), checkStart) {
  const reviewError = validateScheduleReview(previous, next, identity, now);
  if (reviewError) return reviewError;
  if (!previous) for (const point of next.checkpoints ?? []) {
    const stage = next.stages?.find(s => s.id === point.stageId);
    point.controlCategory = inspectionCategory(stage, {...point, controlCategory: undefined});
  }
  if (!previous && next.checkpoints?.some(p => p.photoWaiver)) return 'Решение без фото требует существующей контрольной точки.';
  if (!previous) return next.stages?.some(s => s.ownerAcceptance) ? 'Подтверждение владельца записывается в существующий этап.' : null;
  const manager = identity.role === 'management', today = planToday(new Date(now));
  const oldProgress = previous.project.siteProgressHistory ?? [], progress = next.project.siteProgressHistory ?? [];
  if (!Array.isArray(progress) || progress.length < oldProgress.length || progress.length > oldProgress.length + 1
    || oldProgress.some((row, i) => !same(row, progress[i]))) return 'История состояния объекта сохраняется; добавьте новую запись.';
  if (progress.length > oldProgress.length) {
    const row = progress.at(-1);
    if (!manager || !row || !text(row.id) || oldProgress.some(old => old.id === row.id)
      || !validPlanDate(row.asOf) || row.asOf > today || oldProgress.at(-1)?.asOf > row.asOf
      || !text(row.source) || row.source.length > 500
      || ![row.completed, row.remaining].every(list => Array.isArray(list) && list.length <= 50 && list.every(item => text(item) && item.length <= 250))
      || !row.completed.length && !row.remaining.length) return 'Управление записывает актуальное состояние с датой, источником и списком работ.';
    if (row.observedStageIds !== undefined) {
      const ids = row.observedStageIds;
      if (!Array.isArray(ids) || !ids.length || ids.length > row.completed.length || new Set(ids).size !== ids.length ||
        ids.some(id => {
          const stage = previous.stages?.find(item => item.id === id);
          return !stage || !next.stages?.some(item => item.id === id) || stage.schedule?.kind === 'summary'
            || !row.completed.includes(stage.name) || stage.actualStart && stage.actualStart > row.asOf;
        })) return 'Укажите существующий этап и его название в выполненных работах.';
    }
    row.recordedAt = now; row.recordedBy = identity.name;
  }
  const oldStages = new Map((previous.stages ?? []).map((s) => [s.id, s]));
  const accepted = [];
  const project = next.project, oldProject = previous.project;
  const newForecast = project.workForecastDate !== oldProject.workForecastDate || project.workForecastUpdatedAt !== oldProject.workForecastUpdatedAt;
  if (newForecast) {
    if (!manager || !validPlanDate(project.workForecastDate) || project.workForecastDate < today || !text(project.workForecastNote)) return 'Прогноз работ подтверждает управление: нужны дата и основание.';
    project.workForecastUpdatedAt = now; project.workForecastUpdatedBy = identity.name;
  } else { project.workForecastUpdatedAt = oldProject.workForecastUpdatedAt; project.workForecastUpdatedBy = oldProject.workForecastUpdatedBy; }
  for (const stage of next.stages ?? []) {
    const before = oldStages.get(stage.id);
    if (before?.siteChecks && stage.siteChecks === undefined) stage.siteChecks = before.siteChecks;
    if (!same(before?.siteChecks, stage.siteChecks)) {
      const checks = stage.siteChecks;
      if (!checks || typeof checks !== 'object' || Array.isArray(checks) || Object.keys(checks).some(key => !['power','housing','crew','access','storage'].includes(key))) return 'Проверьте подэтапы подготовки площадки.';
      for (const key of new Set([...Object.keys(before?.siteChecks ?? {}), ...Object.keys(checks)])) {
        const item = checks[key], old = before?.siteChecks?.[key];
        if (!item || typeof item !== 'object' || Array.isArray(item) || item.owner !== undefined && (typeof item.owner !== 'string' || item.owner.length > 160) || item.done !== undefined && typeof item.done !== 'boolean') return 'Проверьте ответственного и результат подэтапа.';
        if (!manager && (identity.role !== 'foreman' || stage.schedule && stage.schedule.reporterId !== identity.id || item.owner !== old?.owner)) return 'Ответственного назначает управление.';
        if (before?.status === 'accepted' && item.done !== old?.done) return 'Подэтап уже принят.';
      }
    }
    if (!before) { if (!manager || !['ready', 'not_ready'].includes(stage.status) || stage.actualStart || stage.completedOn || stage.ownerAcceptance) return 'Новый этап добавляет управление без подстановки приёмки.'; continue; }
    const statusChanged = stage.status !== before.status;
    const ownerAccepts = Boolean(stage.ownerAcceptance && !before.ownerAcceptance);
    const acceptsObservation = manager && statusChanged && stage.status === 'accepted'
      && hasSavedObservation(before, today) && !stage.completedOn && !stage.actualEnd
      && stage.schedule?.kind !== 'summary' && stage.completionObservedOn === before.completionObservedOn
      && stage.completionNote === before.completionNote
      && text(stage.statusNote).startsWith(`Принято по готовности к ${before.completionObservedOn}. `);
    const starting = (!before.actualStart && stage.actualStart) || statusChanged && stage.status === 'in_progress';
    const finishing = statusChanged && ['awaiting_inspection', 'accepted'].includes(stage.status);
    if ((starting || finishing) && (stage.dependencyId !== before.dependencyId || stage.dependency !== before.dependency || !same(stage.schedule?.dependencies, before.schedule?.dependencies))) return 'Сначала отдельно сохраните изменения зависимостей, затем подтвердите работу.';
    if (starting || finishing) {
      // Read predecessor facts from the previous persisted snapshot: one bulk write cannot
      // simultaneously invent its own prerequisite and use it to unlock another stage.
      const issue = stageDependencyIssue(previous, stage, starting ? 'start' : 'finish', starting ? stage.actualStart || today : stage.completedOn || stage.completionObservedOn || today);
      if (issue) return issue;
    }

    if (before.ownerAcceptance && !same(stage.ownerAcceptance, before.ownerAcceptance)) return 'Сохранённое подтверждение владельца нельзя переписать.';
    if (ownerAccepts) {
      if (!manager || identity.isOwner !== true || !statusChanged || stage.status !== 'accepted' || stage.schedule?.kind === 'summary'
        || !text(stage.ownerAcceptance.note) || stage.ownerAcceptance.note.length > 2000) return 'Владелец лично подтверждает выполнение отдельного этапа.';
      const gaps = stageGaps(next, stage.id);
      stage.ownerAcceptance = { note: text(stage.ownerAcceptance.note), at: now, by: identity.name,
        pendingTaskIds: gaps.tasks.map(t => t.id), pendingCheckpointIds: gaps.checkpoints.map(p => p.id) };
      stage.acceptedAt = now;
      stage.statusNote = `Подтверждение владельца: ${stage.ownerAcceptance.note}`;
    }
    if (!same(stage.completionObservedOn, before.completionObservedOn)) {
      if (stage.status === 'rework' && !stage.completionObservedOn && manager) { /* explicit reopening retains the earlier status history */ }
      else if (!manager || before.completionObservedOn || before.completedOn || stage.completedOn || !statusChanged || !(stage.status === 'awaiting_inspection' || ownerAccepts)
        || !validPlanDate(stage.completionObservedOn) || stage.completionObservedOn > today
        || stage.actualStart && stage.completionObservedOn < stage.actualStart || !text(stage.completionNote)
        || stage.schedule?.kind === 'summary') return 'Для готовности без точной даты нужны дата наблюдения и подтверждение управления.';
    }
    const recovering = manager && text(stage.factRecoveryNote) && ['accepted', 'awaiting_inspection'].includes(before.status) && !statusChanged;
    const fillingFact = (key) => recovering && ['completedOn', 'actualEnd', 'acceptedAt'].includes(key) && !before[key];
    if (stage.factRecoveryNote && (!recovering || typeof stage.factRecoveryNote !== 'string' || stage.factRecoveryNote.length > 2000)) return 'Неизвестные фактические даты выполненной работы уточняет управление с основанием до 2000 символов.';
    if (!statusChanged && ['accepted', 'awaiting_inspection'].includes(before.status) && !before.completedOn && stage.completedOn && !recovering) return 'Неизвестную дату уже выполненной работы уточняет управление с указанием источника.';
    if (recovering && !same(stage.completionNote, before.completionNote)) return 'Уточнение даты не переписывает уже сохранённое подтверждение выполнения.';
    if (before.schedule && ['dependency', 'dependencyId'].some((key) => !same(stage[key], before[key]))) return 'Связи сверенного ППР изменяются в структуре, а не в старом поле предшественника.';
    if (statusChanged && stage.status === 'not_ready' && (before.actualStart || before.completedOn)) return 'Работу с зафиксированным началом или выполнением нельзя отметить как не начатую.';
    if (!manager && statusChanged && stage.status === 'rework') return 'Возвращает этап на доработку управление.';
    if (!manager && ['actualEnd', 'acceptedAt', 'acceptedBy', 'dependency', 'dependencyId', 'responsibleId'].some((key) => !same(stage[key], before[key]))) return 'Приёмку и зависимости изменяет управление.';
    if (before.status === 'accepted' && ['status', 'actualEnd', 'actualStart', 'completedOn', 'completionNote', 'acceptedAt', 'acceptedBy'].some((key) => !same(stage[key], before[key]) && !fillingFact(key))) return 'Сохранённую приёмку нельзя переписать.';
    if (stage.status !== 'accepted' && ['actualEnd', 'acceptedAt', 'acceptedBy'].some((key) => !same(stage[key], before[key]))) return 'Факт приёмки записывается только при принятии этапа.';
    for (const key of ['actualStart', 'completedOn', 'actualEnd']) if (!same(stage[key], before[key]) && stage[key] && (!validPlanDate(stage[key]) || stage[key] > today)) return 'Фактическая дата должна существовать и не быть в будущем.';
    if (before.actualStart && stage.actualStart !== before.actualStart) return 'Зафиксированное начало нельзя удалить или переписать.';
    if (before.completedOn && !stage.completedOn && stage.status !== 'rework') return 'Дата выполнения сохраняется; для повторной работы верните этап на доработку.';
    if (before.completedOn && stage.completedOn && stage.completedOn !== before.completedOn) return 'Дата выполнения уже зафиксирована. Повторную работу оформите через доработку.';
    if (ownerAccepts && stage.completionObservedOn && stage.completedOn && stage.completedOn > stage.completionObservedOn) return 'Работа уже была готова на дату наблюдения; точное завершение не может быть позже.';
    if (recovering) {
      if (!validPlanDate(stage.completedOn) || stage.completedOn > today || stage.actualEnd && stage.actualEnd !== stage.completedOn) return 'Дата выполнения должна существовать, не быть в будущем и совпадать с уже известным фактом.';
      if (stage.completionObservedOn && stage.completedOn > stage.completionObservedOn) return 'Работа уже была готова на дату наблюдения; точное завершение не может быть позже.';
      if (stage.acceptedAt) {
        const acceptedOn = Number.isFinite(Date.parse(stage.acceptedAt)) ? planToday(new Date(stage.acceptedAt)) : '';
        if (!validPlanDate(acceptedOn) || acceptedOn < stage.completedOn || acceptedOn > today) return 'Уточнённая дата приёмки — между выполнением и сегодняшним днём.';
      }
      stage.statusNote = `Уточнение неизвестного факта: ${text(stage.factRecoveryNote)}`;
    }
    if (stage.dependencyId && stage.dependencyId !== before.dependencyId) {
      const visited = new Set([stage.id]); let current = stage;
      while (current.dependencyId) {
        if (visited.has(current.dependencyId)) return 'В зависимостях этапов обнаружен круг.';
        visited.add(current.dependencyId); current = (next.stages ?? []).find((s) => s.id === current.dependencyId);
        if (!current) return 'Предшествующий этап не найден.';
      }
    }
    if (stage.actualStart && stage.completedOn && stage.completedOn < stage.actualStart) return 'Выполнение не может быть раньше начала.';
    if (statusChanged && !(stage.status === 'ready' && stageCanStart(next, stage)) && !text(stage.statusNote)) return 'Укажите результат или причину изменения этапа.';
    if (statusChanged && !['not_ready', 'ready', 'in_progress', 'blocked', 'awaiting_inspection', 'accepted', 'rework'].includes(stage.status)) return 'Неизвестный статус этапа.';
    if (statusChanged && ['awaiting_inspection', 'accepted'].includes(stage.status) && (!(validPlanDate(stage.completedOn) || (stage.status === 'awaiting_inspection' || ownerAccepts || acceptsObservation) && manager && validPlanDate(stage.completionObservedOn)) || !text(stage.completionNote))) return 'Для завершения нужны фактическая дата или наблюдение управления и подтверждённый результат.';
    if ((statusChanged || recovering) && ['awaiting_inspection', 'accepted'].includes(stage.status) && stage.schedule?.kind === 'summary') {
      if (stage.schedule.summaryOf.some((id) => {
        const child = (next.stages ?? []).find((s) => s.id === id), end = child?.completedOn || child?.actualEnd || acceptedObservation(child);
        return !child || !['accepted', 'awaiting_inspection'].includes(child.status) || !validPlanDate(end) || end > stage.completedOn || stage.status === 'accepted' && child.status !== 'accepted';
      })) return 'Сначала подтвердите выполнение вложенных работ; для приёмки сводной строки должны быть приняты все вложенные работы.';
    }
    if (stage.forecastEnd !== before.forecastEnd || stage.forecastUpdatedAt !== before.forecastUpdatedAt) {
      if (!validPlanDate(stage.forecastEnd) || stage.forecastEnd < today || stage.forecastEnd < stage.planStart || !text(stage.forecastReason || stage.planChangeReason)) return 'Для прогноза этапа нужны актуальная дата и причина.';
      stage.forecastUpdatedAt = now; stage.forecastUpdatedBy = identity.name;
    } else { stage.forecastUpdatedAt = before.forecastUpdatedAt; stage.forecastUpdatedBy = before.forecastUpdatedBy; }
    if (statusChanged && stage.status === 'accepted') {
      if (!ownerAccepts && !acceptsObservation && !validPlanDate(before.completedOn || before.actualEnd)) return 'До приёмки должна быть отдельно подтверждена фактическая дата выполнения.';
      const gaps = stageGaps(next, stage.id);
      if (!manager || gaps.tasks.length || gaps.checkpoints.length || stage.blocker) return 'Принять этап можно после завершения задач и приёмки всех контрольных точек. Личное подтверждение не отменяет обязательные проверки.';
      for (const collection of ['tasks', 'checkpoints']) if ((previous[collection] ?? []).some((item) => item.stageId === stage.id && !(next[collection] ?? []).some((n) => n.id === item.id && n.stageId === stage.id))) return 'Нельзя убрать условия приёмки из этапа при его закрытии.';
      const acceptedOn = Number.isFinite(Date.parse(stage.acceptedAt || '')) ? planToday(new Date(stage.acceptedAt)) : '';
      if (!validPlanDate(acceptedOn) || acceptedOn > today || acceptedOn < (stage.completedOn || stage.completionObservedOn)) return 'Дата приёмки должна быть между выполнением и сегодняшним днём.';
      stage.acceptedBy = identity.name; stage.actualEnd = stage.completedOn;
      accepted.push(stage);
    }
    const recordedChange = statusChanged || ['blocker', 'forecastEnd', 'actualStart', 'actualEnd', 'acceptedAt', 'completedOn', 'completionNote'].some((key) => !same(stage[key], before[key]));
    stage.statusHistory = [...(before.statusHistory ?? []), ...(recordedChange ? [{ at: now, actor: identity.name, status: stage.status, note: text(stage.statusNote || stage.forecastReason || stage.planChangeReason) || (stage.status === 'ready' ? 'Готов к началу по зависимости' : 'Уточнение этапа'), completedOn: stage.completedOn || before.completedOn || null, ...(stage.completionObservedOn ? { completionObservedOn: stage.completionObservedOn } : {}),
      ...(statusChanged && stage.status === 'rework' ? { previousCompletionNote: before.completionNote, previousObservation: before.completionObservedOn } : {}), ...(ownerAccepts ? { ownerAcceptance: structuredClone(stage.ownerAcceptance) } : {}) }] : [])];
    delete stage.statusNote;
    delete stage.factRecoveryNote;
  }
  for (const before of oldStages.values()) if (before.status === 'accepted' && !(next.stages ?? []).some((s) => s.id === before.id)) return 'Принятый этап нельзя удалить.';
  for (const saved of previous.checkpoints ?? []) {
    if (!saved.photoWaiver) continue;
    const current = next.checkpoints?.find(p => p.id === saved.id);
    if (!current || current.status !== 'accepted' || current.stageId !== saved.stageId || !same(saved.photoWaiver, current.photoWaiver))
      return 'Сохранённое решение о приёмке без фото нельзя переписать.';
  }
  for (const point of next.checkpoints ?? []) {
    const before = (previous.checkpoints ?? []).find((p) => p.id === point.id);
    // Pin policy at creation and before renaming legacy work. Never weaken a saved requirement.
    const host = next.stages?.find(s => s.id === point.stageId);
    const original = before && oldStages.get(before.stageId);
    if (!before) {
      point.controlCategory = inspectionCategory(host, {...point, controlCategory: undefined});
    } else {
      const was = inspectionCategory(original, before);
      const changed = point.controlCategory !== before.controlCategory && point.controlCategory !== undefined;
      if (changed && (!manager || before.status === 'accepted' || point.status === 'accepted'
          || !['visual','required'].includes(point.controlCategory) || (point.controlCategory === 'visual' && was !== 'visual')))
        return 'Нельзя ослабить обязательную проверку или изменить категорию при приёмке.';
      if (before.controlCategory && !point.controlCategory) point.controlCategory = before.controlCategory;
      if (before.status !== 'accepted' && (original?.name !== host?.name || point.title !== before.title ||
          point.stageId !== before.stageId || !same(point.requiredShots, before.requiredShots) || changed)) {
        const picked = point.controlCategory || was;
        point.controlCategory = was === 'required' || point.stageId !== before.stageId ? 'required' :
          inspectionCategory(host, {...point,controlCategory:picked});
      }
    }
    if (point.photoWaiver && !before?.photoWaiver) {
      const stage = next.stages.find(s => s.id === point.stageId);
      const old = oldStages.get(point.stageId);
      const reason = text(point.photoWaiver.reason);
      if (!manager || !before || before.status === 'accepted' || point.status !== 'accepted'
          || stage?.status !== 'accepted' || old?.status !== 'awaiting_inspection'
          || !canWaivePhoto(old, before) || !canWaivePhoto(stage, point)
          || ['stageId','title','zone','requiredShots','photos','measurement','clientVisible'].some(k => !same(before[k],point[k]))
          || !reason || reason.length > 500 || !text(identity.name))
        return 'Приёмка без фото недоступна. Проверьте основание и обязательные подтверждения.';
      point.photoWaiver = { reason, actor: identity.name, at: now };
      point.acceptedAt = now;
    } else if (point.status === 'accepted' && before?.status !== 'accepted') {
      if (!manager || (!(before?.requiredShots ?? point.requiredShots ?? []).length && !text(point.measurement)) || (point.photos ?? []).length < (before?.requiredShots ?? point.requiredShots ?? []).length) return 'Контрольную точку принимает управление после получения обязательных подтверждений.';
      point.acceptedAt = now;
    }
    if (before?.status === 'accepted' && point.status === 'accepted' && ['acceptedAt', 'photos', 'requiredShots', 'measurement'].some((k) => !same(before[k], point[k]))) return 'Принятые подтверждения нельзя переписывать.';
  }
  if (!manager) {
    for (const task of next.tasks ?? []) {
      const before = (previous.tasks ?? []).find((t) => t.id === task.id);
      if (before && (task.reviewerId !== before.reviewerId || task.stageId !== before.stageId || before.reviewerId && task.status === 'done' && before.status !== 'done')) return 'Отдельную проверку задачи нельзя обходить.';
      if (before && task.status === 'canceled' && before.status !== 'canceled') return 'Отмену задачи подтверждает управление.';
    }
    for (const before of previous.checkpoints ?? []) {
      const point = (next.checkpoints ?? []).find((p) => p.id === before.id);
      const automatic = identity.role === 'foreman' && before.status === 'pending' && !before.requiredShots?.length
        && !before.photos?.length && point?.photos?.length > 0 && point.status === before.status
        && point.photos.length <= (point.requiredShots?.length ?? 0)
        && same(point.requiredShots, plannedShots(oldStages.get(before.stageId), before));
      if (!point || point.stageId !== before.stageId || (!automatic && !same(point.requiredShots, before.requiredShots)) || point.status === 'accepted' && before.status !== 'accepted') return 'Условия контроля и приёмку изменяет управление.';
    }
  }
  // Only callers with access to the full project can check manual-start
  // requirements. A construction-only snapshot never authorises a start.
  if (checkStart) for (const stage of accepted) startSuccessor(previous, next, stage, identity.name, now, today, checkStart);
  return null;
}
