import { settlementIssues, stageFunding, validateWorkLog, openDefects } from './project-controls.js';
import { qualificationBlockers, escrowFundingBlockers } from './sales-workflow.js';
import { projectDisplayName } from './project-naming.js';
import { emptyOrderRelations } from './order-relations.js';
import { planToday, validPlanDate } from './construction/plan-baseline.js';
import { resolveTreasuryDateRule } from './treasury.js';
import { effectiveBudgetLines } from './finance-totals.js';

function hasDatedExpense(state) {
  const hasStage = id => !!id && state.stages?.some(s => s.id === id);
  const dated = row => row.dateRule
    ? validPlanDate(resolveTreasuryDateRule(state, row.dateRule, planToday()))
    : validPlanDate(row.date);
  const treasury = state.treasury?.enabled ? state.treasury : null;
  const plans = new Map((treasury?.entryPlans ?? []).map(plan => [plan.entryId, plan]));
  if ((state.financeEntries ?? []).some(entry => {
    if (entry.kind !== 'expense' || !(entry.amount > 0) || !hasStage(entry.stageId)) return false;
    const tranches = plans.get(entry.id)?.tranches;
    if (!tranches?.length) return validPlanDate(entry.dueDate);
    return tranches.every(row => dated({ dateRule: row.dateRule,
      date: row.forecastDate || row.contractualDueDate || entry.dueDate }));
  })) return true;
  return (treasury?.cashPlans ?? []).some(plan => plan.kind === 'expense' && plan.amountCents > 0 &&
    (hasStage(plan.dateRule?.stageId) || state.tasks?.some(t => t.id === plan.dateRule?.taskId && hasStage(t.stageId)) ||
      state.budgetLines?.some(line => line.id === plan.budgetLineId && line.stageIds?.some(hasStage))) && dated(plan));
}

const clone = value => JSON.parse(JSON.stringify(value));
const clean = (value, max = 500) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const lifecycleDefinitions = [
  { key: 'brief', number: '0.5', title: 'Проверить заявку по критериям квалификации', result: 'Параметры клиента зафиксированы, лид квалифицирован', role: 'Владелец лида', group: 'preparation', locked: true },
  { key: 'electricity', number: '0.55', title: 'Проверить наличие электроснабжения участка', result: 'Наличие, отсутствие или план подключения электроснабжения подтверждены', role: 'Владелец лида', group: 'preparation', locked: true },
  { key: 'site', number: '0.6', title: 'Подобрать или проверить земельный участок', result: 'Участок подобран или имеющийся участок проверен', role: 'Владелец лида', group: 'preparation', locked: true },
  { key: 'handoff', number: '0.7', title: 'Передать заявку руководителю проекта в расчёт', result: 'Руководитель проекта получил заявку', role: 'Менеджер проекта', group: 'preparation', locked: true },
  { key: 'estimate', number: '0.8', title: 'Подготовить внутреннюю смету и определить источники финансирования', result: 'Предложение подрядчика готово, основные и резервные источники определены', role: 'Сметчик', group: 'preparation', locked: true, documents: true },
  { key: 'funding_approval', number: '0.85', title: 'Согласовать основной и резервный источники финансирования', result: 'Источники финансирования согласованы', role: 'Финансист', group: 'preparation', locked: true },
  { key: 'commercial', number: '0.9', title: 'Собрать и отправить первое КП заказчику', result: 'Заказчику передано коммерческое предложение', role: 'Менеджер проекта', group: 'preparation', locked: true },
  { key: 'contract', number: '0.95', title: 'Подписать договор с заказчиком', result: 'Договор подряда подписан обеими сторонами', role: 'Менеджер проекта', group: 'preparation', locked: true, documents: true },
  { key: 'escrow', number: '1.0', title: 'Открыть и наполнить счёт эскроу', result: 'Вся предусмотренная сумма поступила на счёт', role: 'Банковский специалист', group: 'preparation', locked: true, documents: true, escrow: true },
  { key: 'ppr', number: '1.1', title: 'Согласован план производства работ и определены даты финансирования', result: 'Согласовать ППР и зафиксировать даты поступления средств', role: 'Менеджер проекта', group: 'preparation', locked: true },
  { key: 'customer_acceptance', number: '3.1', title: 'Передать дом заказчику и подписать акт', result: 'Дом принят заказчиком', role: 'Менеджер проекта', group: 'handover', locked: true, documents: true },
  { key: 'handover_docs', number: '3.2', title: 'Передать документы и инструкции', result: 'Заказчик получил комплект документов', role: 'Менеджер проекта', group: 'handover', locked: true },
  { key: 'registration', number: '3.3', title: 'Оформить дом и зарегистрировать право', result: 'Применимые процедуры регистрации завершены', role: 'Кадастровый специалист', group: 'handover', documents: true },
  { key: 'bank_release', number: '3.4', title: 'Подтвердить условия раскрытия эскроу', result: 'Подтверждение банка получено', role: 'Банковский специалист', group: 'handover', locked: true, documents: true, escrow: true },
  { key: 'settlement', number: '3.5', title: 'Получить деньги и сверить взаиморасчёты', result: 'Итоговые расчёты сверены', role: 'Финансист', group: 'handover', locked: true, documents: true },
];
export const lifecyclePhaseLabels = { preparation: 'Этап 00 · До стройки', construction: 'Строительство', handover: 'Сдача и расчёты', closed: 'Проект закрыт', warranty: 'Гарантийное сопровождение' };
export const createLifecycle = (now, source = {}) => ({
  version: 2, phase: 'preparation', usesEscrow: 'unknown', scope: 'unknown', startedAt: now,
  ...source, items: lifecycleDefinitions.map(def => ({ key: def.key, status: 'pending', required: true, basis: '', documentIds: [] })), history: [],
});
const addedPreparationKeys = ['electricity', 'funding_approval'];
const pendingItem = key => ({ key, status: 'pending', required: true, basis: '', documentIds: [] });
export function migrateLifecycle(route) {
  if (!route || !Array.isArray(route.items)) return route;
  if (route.version === 2) {
    const missing = addedPreparationKeys.filter(key => !route.items.some(item => item?.key === key));
    if (!missing.length) return route;
    return { ...route, reviewAddedSteps: true, items: [...route.items, ...missing.map(pendingItem)] };
  }
  if (route.version !== 1) return route;
  const previousItems = route.items;
  const items = lifecycleDefinitions.map(def => {
    const old = previousItems.find(row => row.key === def.key);
    const pending = { key: def.key, status: 'pending', required: true, basis: '', documentIds: [] };
    if (!old) return pending;
    // A legacy completion did not certify the additional conditions of the new milestone.
    if (def.group === 'preparation' && !['site', 'contract'].includes(def.key) && old.status === 'done') {
      return { ...pending, owner: old.owner, basis: old.basis, documentIds: old.documentIds, planStart: old.planStart, planEnd: old.planEnd };
    }
    return { ...old };
  });
  return { ...route, version: 2, previousItems, items };
}

export function projectLead(state) {
  return state.leads?.find(row => row.id === state.project?.lifecycle?.sourceLeadId);
}
export function stepOwner(state, key) {
  const explicit = state.project.lifecycle?.items?.find(row => row.key === key)?.owner;
  const lead = projectLead(state);
  return explicit || (['brief', 'site', 'electricity'].includes(key) ? state.project.leadOwner || lead?.owner : state.project.projectManager || lead?.projectManager) || '';
}
export const milestoneKeys = { preparation: 'handoff', estimate: 'estimate', negotiation: 'commercial', won: 'contract', escrow_funded: 'escrow' };
export function completedSalesStage(state) {
  let stage = 'qualified';
  for (const [next, key] of Object.entries(milestoneKeys)) {
    if (state.project.lifecycle?.items.find(item => item.key === key)?.status !== 'done') break;
    stage = next;
  }
  return stage;
}
const customerOnly = new Set(['brief', 'handoff', 'commercial', 'contract', 'customer_acceptance', 'handover_docs']);
export function lifecycleDefinitionApplies(lifecycle, def) {
  return !(def.escrow && lifecycle.usesEscrow === 'no') && !(lifecycle.projectKind === 'investment' && customerOnly.has(def.key));
}
export const lifecycleItemBlockers = (state, key) => {
  const lifecycle = state.project?.lifecycle;
  const def = lifecycleDefinitions.find(row => row.key === key);
  const item = lifecycle?.items?.find(row => row.key === key);
  if (!def || !item) return ['Пункт подготовки отсутствует.'];
  if (!lifecycleDefinitionApplies(lifecycle, def)) return [];
  const result = [];
  if (def.escrow && lifecycle.usesEscrow === 'unknown') result.push('Уточните, используется ли эскроу.');
  if (key === 'electricity' && !clean(item.basis) && !['connected', 'planned', 'absent'].includes(projectLead(state)?.qualification?.electricity)) result.push('Зафиксируйте результат проверки электроснабжения: есть, отсутствует или планируется.');
  if (key === 'funding_approval' && (!clean(lifecycle.primaryFunding) || !clean(lifecycle.reserveFunding) || !clean(item.basis))) result.push('Укажите согласованные основной и резервный источники и основание согласования.');
  if (key === 'site' && !clean(state.project.address)) result.push('Укажите адрес или местонахождение участка в карточке заказа.');
  if (key === 'estimate' && (state.budgetMeta?.estimateKind !== 'internal_cost' || !effectiveBudgetLines(state).some(line => line.plan > 0))) result.push('Нужна внутренняя смета себестоимости; цена договора её не заменяет.');
  if (key === 'ppr') {
    if (!(state.stages ?? []).length || state.stages.some(stage => !validPlanDate(stage.planStart) || !validPlanDate(stage.planEnd) || stage.planEnd < stage.planStart)) result.push('Заполните даты работ в ППР.');
    if (!hasDatedExpense(state)) result.push('Добавьте расходный план с суммой и датой, связанный с работами ППР.');
  }
  if (key === 'contract' && !state.documents?.some(doc => doc.fileKey && doc.status === 'signed' && doc.category === 'contract')) result.push('Укажите подписанный договор.');
  if (key === 'escrow') result.push(...escrowFundingBlockers(state));
  if (key === 'bank_release' && !state.project.funding?.escrow?.released?.documentId) result.push('Нужно подтверждение раскрытия эскроу в финансах.');
  if (key === 'settlement' && lifecycle.usesEscrow === 'yes' && !state.project.funding?.escrow?.received?.documentId) result.push('Нужно подтверждение получения средств эскроу в финансах.');
  if (key === 'settlement') result.push(...settlementIssues(state));
  if (key === 'customer_acceptance' && !(item.documentIds ?? []).some(id => state.documents?.some(doc => doc.id === id && doc.fileKey && doc.status === 'signed' && doc.category === 'act'))) result.push('Укажите подписанный акт передачи.');
  return result;
};
export const lifecycleGroupProgress = (state, group = 'preparation') => {
  const lifecycle = state.project?.lifecycle;
  if (!lifecycle) return { total: 0, completed: 0, pending: [] };
  const active = lifecycleDefinitions.filter(def => def.group === group && lifecycleDefinitionApplies(lifecycle, def)).filter(def => lifecycle.items.find(item => item.key === def.key)?.required !== false);
  const pending = active.filter(def => {
    const item = lifecycle.items.find(row => row.key === def.key);
    if (item?.status === 'not_applicable' && !def.locked && clean(item.basis)) return false;
    return item?.status !== 'done';
  });
  return { total: active.length, completed: active.length - pending.length, pending: pending.map(def => def.key) };
};
// The formal admission route and the observed construction phase are different facts.
// Planned dates, a blocked unstarted work, procurement and summary rows alone are not a start.
const factualWorkStatuses = ['in_progress', 'awaiting_inspection', 'accepted', 'rework'];
const stageConstructionFact = (stage, today) =>
  stage.schedule?.kind !== 'summary' && stage.schedule?.kind !== 'supply' && stage.schedule?.kind !== 'control' &&
  (factualWorkStatuses.includes(stage.status) ||
    [stage.actualStart, stage.completedOn, stage.actualEnd, stage.completionObservedOn].some(date => validPlanDate(date) && date <= today) ||
    (stage.statusHistory ?? []).some(row => factualWorkStatuses.includes(row.status) &&
      Number.isFinite(Date.parse(row.at)) && planToday(new Date(row.at)) <= today));
export const hasConstructionFact = (state, today = planToday()) => (state.stages ?? []).some(stage => stageConstructionFact(stage, today));

// A pre-start blockage or standalone supply must not displace a real active construction work.
export const currentConstructionStage = (stages, today = planToday()) => {
  const active = stages.filter(s => s.schedule?.kind !== 'summary' && ['in_progress','blocked','rework','awaiting_inspection'].includes(s.status));
  const factual = active.filter(s => stageConstructionFact(s, today));
  return factual.find(s => s.status !== 'awaiting_inspection') ?? factual[0] ??
    active.find(s => s.status !== 'awaiting_inspection') ?? active[0];
};

export const projectLifecyclePosition = (state, today = planToday()) => {
  const life = state.project?.lifecycle;
  const started = hasConstructionFact(state, today);
  const phase = started && (!life || life.phase === 'preparation') ? 'construction' : life?.phase;
  const pending = life && phase === 'construction' ? lifecycleGroupProgress(state).pending.length : 0;
  // Read only: a factual start never confirms a document, funding condition or formal permission.
  const admissionReview = !!life && phase === 'construction' && (life.phase === 'preparation' || pending > 0);
  return { phase, started, admissionReview, pending };
};

export const constructionLaunchBlockers = (state, enteringConstruction = false) => {
  const lifecycle = state.project?.lifecycle;
  if (!lifecycle) return []; // Existing construction is not retroactively blocked by a new empty checklist.
  if (lifecycle.legacyReview || lifecycle.previousItems && lifecycle.phase !== 'preparation' && !enteringConstruction) return [];
  const pending = lifecycleGroupProgress(state).pending.filter(key => !(lifecycle.reviewAddedSteps && !enteringConstruction && addedPreparationKeys.includes(key) && state.stages?.some(stage => ['in_progress','awaiting_inspection','accepted','rework'].includes(stage.status))));
  const checks = lifecycle.phase === 'preparation' || enteringConstruction
    ? ['estimate', 'ppr'].filter(key => !pending.includes(key)).flatMap(key => lifecycleItemBlockers(state, key)) : [];
  return [...checks, ...(state.project.funding?.route === 'escrow' && lifecycle.usesEscrow !== 'yes' ? ['Схема финансирования требует эскроу'] : []), ...pending.map(key => lifecycleDefinitions.find(def => def.key === key).title)];
};
// Used by the server and the disposable preview. Restrict the reason
// saved in stage history to a decision, never the underlying balances.
export function automaticStartIssue(previous, candidate, id, today) {
  if (constructionLaunchBlockers(candidate).length) return 'Сначала завершите подготовку к строительству.';
  if (stageFunding(previous, id, today) || stageFunding(candidate, id, today))
    return 'Для запуска нужно решение руководителя по финансированию.';
  return null;
}
export const validateLifecycleChanges = (previous, next, identity, now = new Date().toISOString()) => {
  const before = previous?.project?.lifecycle;
  let after = next?.project?.lifecycle;
  // Older clients may omit newly introduced steps; preserve their authoritative results.
  if (before?.version === 2 && after?.version === 2 && Array.isArray(after.items)) {
    const missing = addedPreparationKeys.filter(key => !after.items.some(item => item?.key === key));
    if (missing.length) after = next.project.lifecycle = { ...after, items: [...after.items, ...missing.map(key => before.items.find(item => item.key === key) || pendingItem(key))] };
    if (after.reviewAddedSteps === undefined && before.reviewAddedSteps) after.reviewAddedSteps = true;
    if (after.projectKind === undefined && before.projectKind) after.projectKind = before.projectKind;
  }
  const logError = validateWorkLog(previous,next,identity,now);
  if (logError) return logError;
  for (const stage of next.stages ?? []) {
    const old = previous?.stages?.find(s => s.id === stage.id);
    if (!old || stage.status !== 'in_progress' || old.status === 'in_progress') continue;
    const risk = stageFunding(previous, stage.id, planToday(new Date(now))) || stageFunding(next, stage.id, planToday(new Date(now)));
    if (risk && (identity.role !== 'management' || !/^Решение руководителя — .{3,}/u.test(stage.statusNote || '')))
      return identity.role === 'management' ? risk + ' Подтвердите основание старта.' : 'Старт требует решения руководителя по финансированию.';
  }
  if (after && (!Array.isArray(after.items) || after.items.some(item => !item || typeof item.key !== 'string' || !Array.isArray(item.documentIds)))) return 'Некорректный маршрут проекта.';
  if (after && !after.legacyReview) {
    const starts = (next.stages ?? []).some(stage => { const old = previous?.stages?.find(row => row.id === stage.id); return (!old?.actualStart && stage.actualStart) || (!old?.completedOn && stage.completedOn) || (['in_progress', 'awaiting_inspection', 'accepted', 'rework'].includes(stage.status) && stage.status !== old?.status); });
    if (starts && constructionLaunchBlockers(next).length) return `Не завершён этап 0: ${constructionLaunchBlockers(next).join(', ')}.`;
  }
  if (after && previous?.project.status !== 'completed' && next.project.status === 'completed') {
    if (!['closed', 'warranty'].includes(after.phase) || lifecycleGroupProgress(next, 'handover').pending.length || !next.stages?.length || next.stages.some(stage => stage.status !== 'accepted')) return 'Закрытие заказа доступно после приёмки работ и завершения маршрута сдачи.';
  }
  if (!after) return before ? 'Нельзя удалить историю подготовки проекта.' : '';
  const deposited = after.items.find(row => row.key === 'escrow')?.status === 'done';
  if (deposited && (!same(previous?.project?.funding, next.project.funding) || previous?.project?.contractValue !== next.project.contractValue || !same(previous?.orderRelations?.mortgages, next.orderRelations?.mortgages) || !same(projectLead(previous ?? {})?.qualification, projectLead(next)?.qualification) || projectLead(previous ?? {})?.mortgageStatus !== projectLead(next)?.mortgageStatus || before?.usesEscrow !== after.usesEscrow)) {
    if (after.usesEscrow === 'no' || escrowFundingBlockers(next).length) return 'Сначала верните наполнение эскроу в работу или подтвердите все поступления.';
  }
  if (after.items.find(row => row.key === 'estimate')?.status === 'done' && (!clean(after.primaryFunding) || !clean(after.reserveFunding))) return 'Укажите основной и резервный источники финансирования. Если резерва нет, укажите это явно.';
  const closing = after.phase === 'closed' && before?.phase === 'handover' ||
    previous?.project.status !== 'completed' && next.project.status === 'completed';
  if (closing) {
    if (openDefects(next.project).length) return 'Сначала устраните открытые замечания по принятым работам.';
    const issues = ['customer_acceptance','settlement', ...(after.usesEscrow === 'yes' ? ['bank_release'] : [])]
      .flatMap(key => lifecycleItemBlockers(next, key));
    if (issues.length) return issues.join(' ');
  }
  if (same(before, after)) return '';
  if (identity.role !== 'management') return 'Подготовку и завершение проекта изменяет управление.';
  if (after.projectKind !== undefined && !['customer','investment'].includes(after.projectKind)) return 'Уточните тип проекта.';
  if (after.projectKind === 'investment' && (after.sourceLeadId || after.usesEscrow !== 'no' || next.project.funding?.route === 'escrow')) return 'Инвестиционный объект без заказчика не может использовать клиентский эскроу.';
  if (Boolean(after.reviewAddedSteps) !== Boolean(before?.reviewAddedSteps)) return 'Признак сверки прежнего маршрута неизменяем.';
  if (after.version !== 2 || !Object.hasOwn(lifecyclePhaseLabels, after.phase) || !['unknown', 'yes', 'no'].includes(after.usesEscrow) || !['unknown', 'warm_shell', 'engineering', 'turnkey', 'custom'].includes(after.scope) || !Array.isArray(after.items) || after.items.length !== lifecycleDefinitions.length) return 'Некорректный маршрут проекта.';
  if (new Set(after.items.map(item => item.key)).size !== lifecycleDefinitions.length) return 'Пункты маршрута не должны повторяться.';
  if ([after.primaryFunding, after.reserveFunding].some(value => value !== undefined && (typeof value !== 'string' || value.length > 1000))) return 'Проверьте источники финансирования.';
  if (!same(before?.previousItems, after.previousItems)) return 'История прежнего маршрута неизменяема.';
  if (before && (before.sourceLeadId !== after.sourceLeadId || before.sourceProjectId !== after.sourceProjectId || !same(before.sourceDocumentIds, after.sourceDocumentIds) || before.startedAt !== after.startedAt || Boolean(before.legacyReview) !== Boolean(after.legacyReview))) return 'Источник и история запуска неизменяемы.';
  if (!before && after.legacyReview && (!previous || !previous.stages?.some(stage => ['in_progress', 'accepted', 'awaiting_inspection', 'rework'].includes(stage.status)))) return 'Режим сверки предназначен только для уже начатых объектов.';
  if (!before && previous && previous.stages?.some(stage => ['in_progress', 'accepted', 'awaiting_inspection', 'rework'].includes(stage.status)) && !after.legacyReview) return 'Для уже начатого объекта используйте режим сверки подготовки.';
  for (const def of lifecycleDefinitions) {
    const item = after.items.find(row => row.key === def.key);
    if (!item || !['pending', 'done', 'not_applicable'].includes(item.status) || typeof item.required !== 'boolean' || !Array.isArray(item.documentIds) || item.documentIds.length > 30 || typeof item.basis !== 'string' || item.basis.length > 3000) return 'Некорректный пункт маршрута.';
    if (def.locked && !item.required) return `Нельзя отключить обязательный пункт «${def.title}».`;
    if (item.status === 'not_applicable' && (def.locked && !(def.escrow && after.usesEscrow === 'no') || !clean(item.basis))) return `Для «${def.title}» необходимо выполнение или подтверждённое основание неприменимости.`;
    if (!item.required && !clean(item.basis)) return 'Укажите основание изменения обязательности.';
    if (item.documentIds.some(id => !next.documents?.some(doc => doc.id === id))) return 'Связанный документ не найден в проекте.';
    if ([item.planStart, item.planEnd, item.completedOn].some(value => value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value))) return 'Укажите действительную календарную дату.';
    if (item.planStart && item.planEnd && item.planEnd < item.planStart) return 'Окончание подэтапа не может быть раньше начала.';
    const old = before?.items.find(row => row.key === def.key);
    if (item.owner !== undefined && (typeof item.owner !== 'string' || item.owner.length > 160)) return 'Проверьте имя ответственного.';
    if (item.status === 'done' && old?.status !== 'done') {
      if (!lifecycleDefinitionApplies(after, def)) return 'Неприменимый подэтап не отмечается выполненным.';
      if (addedPreparationKeys.includes(def.key)) { const blockers = lifecycleItemBlockers(next, def.key); if (blockers.length) return blockers.join(' '); }
      if (after.phase === 'preparation' && !after.legacyReview && ['estimate', 'ppr'].includes(def.key)) {
        const blockers = lifecycleItemBlockers(next, def.key);
        if (blockers.length) return blockers.join(' ');
      }
      if (def.key === 'contract' && after.sourceLeadId && lifecycleItemBlockers(next, 'contract').length) return 'Подтвердите подписанный договор в документах проекта.';
      if (def.key === 'escrow') {
        if (after.usesEscrow === 'no') return 'Для этого проекта выбран расчёт без эскроу.';
        const blockers = escrowFundingBlockers(next);
        if (blockers.length) return blockers.join(' ');
      }
      if (after.sourceLeadId && def.group === 'preparation') {
        const prior = lifecycleDefinitions.slice(0, lifecycleDefinitions.indexOf(def)).find(row => lifecycleDefinitionApplies(after, row) && after.items.find(i => i.key === row.key)?.status !== 'done');
        if (prior) return `Сначала завершите подэтап ${prior.number}.`;
      }
      if (def.group === 'handover') {
        const blockers = lifecycleItemBlockers(next, def.key);
        if (blockers.length) return blockers.join(' ');
      }
      if (def.group === 'handover' && !['handover', 'closed', 'warranty'].includes(after.phase) && !after.legacyReview) return 'Результаты сдачи подтверждаются после завершения строительства.';
      item.confirmedAt = now; item.confirmedBy = identity.name;
    } else if (old?.status === 'done' && item.status === 'done') {
      item.confirmedAt = old.confirmedAt; item.confirmedBy = old.confirmedBy;
    } else if (old?.status === 'done' && item.status !== 'done') {
      delete item.confirmedAt; delete item.confirmedBy; delete item.completedOn;
    }
  }
  if (before && after.sourceLeadId && after.phase === 'preparation') {
    for (const [index, def] of lifecycleDefinitions.entries()) {
      if (def.group !== 'preparation') break;
      const reopened = before.items.find(row => row.key === def.key)?.status === 'done' && after.items.find(row => row.key === def.key)?.status !== 'done';
      if (reopened && lifecycleDefinitions.slice(index + 1).some(later => later.group === 'preparation' && after.items.find(row => row.key === later.key)?.status === 'done')) return 'Сначала верните в работу последующие подэтапы.';
    }
  }
  if (before && before.phase !== after.phase) {
    const allowed = { preparation: ['construction'], construction: ['handover'], handover: ['closed'], closed: ['warranty'], warranty: [] };
    if (!allowed[before.phase]?.includes(after.phase)) return 'Переходите по последовательности маршрута проекта.';
    if (after.phase === 'construction' && constructionLaunchBlockers(next, true).length) return `Не завершён этап 0: ${constructionLaunchBlockers(next, true).join(', ')}.`;
    if (after.phase === 'handover' && (!next.stages?.length || next.stages.some(stage => stage.status !== 'accepted'))) return 'Сначала завершите и примите строительные работы.';
    if (after.phase === 'closed' && lifecycleGroupProgress(next, 'handover').pending.length) return 'Завершите применимые пункты сдачи и финансовой сверки.';
  }
  if (['closed', 'warranty'].includes(after.phase) && (lifecycleGroupProgress(next, 'handover').pending.length || !next.stages?.length || next.stages.some(stage => stage.status !== 'accepted'))) return 'Закрытый проект должен сохранять подтверждённую приёмку и результаты сдачи.';
  if (!before && after.phase !== 'preparation') return 'Новый маршрут начинается с подготовки.';
  after.history = [...(before?.history ?? []), { at: now, actor: identity.name, text: before?.phase !== after.phase ? `Маршрут: ${lifecyclePhaseLabels[after.phase]}` : 'Обновлены условия и результаты подготовки' }].slice(-300);
  return '';
};
export const leadProjectIdentity = async leadId => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`ikioma-lead:${leadId}`));
  const hash = [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, '0')).join('');
  return { id: `lead-${hash.slice(0, 32)}`, code: `H-${hash.slice(0, 8).toUpperCase()}` };
};
export const leadHandoffBlockers = lead => [
  ...(!clean(lead?.name) || !clean(lead?.phone) ? ['Укажите имя и контакт клиента.'] : []),
  ...(!clean(lead?.owner) ? ['Укажите владельца лида.'] : []),
  ...(!clean(lead?.projectManager) ? ['Назначьте менеджера проекта.'] : []),
  ...qualificationBlockers(lead),
  ...(!['connected','planned','absent'].includes(lead?.qualification?.electricity)
    ? ['0.55 · Уточните наличие электроснабжения участка.'] : []),
  ...(!(lead.qualification?.plotAction === 'select' && lead.qualification?.plotResult === 'selected' || lead.qualification?.plotAction === 'check' && lead.qualification?.plotResult === 'verified') ? ['Подтвердите результат подбора или проверки участка.'] : []),
  ...(!clean(lead?.qualification?.address) && !clean(lead?.region) ? ['Укажите местонахождение или район поиска участка.'] : []),
  ...(!lead?.budget || lead.budget <= 0 ? ['Уточните ориентир бюджета клиента.'] : []),
  ...(!lead?.landStatus || lead.landStatus === 'unknown' ? ['Уточните статус участка.'] : []),
  ...(!lead?.mortgageStatus || lead.mortgageStatus === 'unknown' ? ['Уточните способ финансирования клиента.'] : []),
];
export const createLeadProjectState = (base, lead, identity, actor, now) => {
  const address = clean(lead.qualification?.address, 500);
  const relations = base.orderRelations;
  const linkedObjectId = lead.qualification?.sourceOrderObjectId || relations?.links?.find(link => link.kind === 'lead' && link.entityId === lead.id)?.objectId;
  const linkedObject = relations?.objects?.find(object => object.id === linkedObjectId);
  const orderRelations = linkedObject ? { ...emptyOrderRelations(), customerId: relations.customerId, mode: relations.mode, plotIds: [...relations.plotIds], participants: clone(relations.participants), objects: [{ ...clone(linkedObject), status: 'planned', actualStart: undefined, actualEnd: undefined, specifications: clone(linkedObject.specifications ?? []).map(spec => ({ ...spec, status: 'draft', documentIds: [], approvedAt: undefined, approvedBy: undefined, source: `Исходный заказ ${base.project.id}; спецификация ${spec.id}` })), activeSpecificationId: linkedObject.activeSpecificationId }], links: [{ id: `source-lead:${lead.id}`, kind: 'lead', entityId: lead.id, objectId: linkedObject.id }] } : emptyOrderRelations();
  const sourceDocumentIds = linkedObject ? [...new Set([...(linkedObject.specifications ?? []).flatMap(spec => spec.documentIds ?? []), ...(relations.links ?? []).filter(link => link.kind === 'document' && link.objectId === linkedObject.id).map(link => link.entityId)])].filter(id => base.documents.some(doc => doc.id === id)) : [];
  const name = projectDisplayName({ id: identity.id, code: identity.code, address: address || clean(lead.region, 200) });
  const lifecycle = createLifecycle(now, { sourceLeadId: lead.id, sourceProjectId: base.project.id, sourceDocumentIds });
  for (const item of lifecycle.items.filter(row => ['brief', 'site', 'handoff'].includes(row.key) || row.key === 'electricity' && ['connected','planned','absent'].includes(lead.qualification?.electricity))) {
    Object.assign(item, { status: 'done', confirmedBy: actor, confirmedAt: now, ...(item.key === 'electricity' ? { basis: `Проверка электроснабжения при квалификации: ${lead.qualification.electricity}` } : {}) });
  }
  return {
    version: 1, schemaVersion: base.schemaVersion ?? 17,
    project: { ...identity, name, address, model: clean(lead.qualification?.projectModel, 200), area: Number(lead.houseArea) || 0,
      clientNames: lead.name, contractValue: 0, targetCost: 0, unknownFields: [...(!lead.houseArea ? ['area'] : []), 'contractValue', 'targetCost'],
      startDate: '', targetDate: '', forecastDate: '', foreman: '', cameraStatus: 'offline', createdAt: now, creationRequestId: `lead:${lead.id}`,
      source: `Обращение ${lead.id}`, status: 'draft', leadOwner: lead.owner, projectManager: lead.projectManager, lifecycle },
    ...(orderRelations ? { orderRelations } : {}),
    budgetMeta: { version: '—', source: 'Внутренняя смета ещё не подготовлена', estimateKind: 'unknown' },
    stages: [], budgetLines: [], financeEntries: [], procurement: [], counterparties: [], supplierQuotes: [], tasks: [], fieldReports: [], checkpoints: [], documents: [], decisions: [],
    leads: [{ ...clone(lead), projectId: identity.id, stage: 'preparation', stageEnteredAt: now, preparedAt: now }],
    settings: { ...clone(base.settings), users: base.settings.users.filter(user => user.id === 'user-owner').map(user => ({ ...user })) },
    activity: [{ id: `created:${identity.id}`, timestamp: now, actor, text: `Проект ${identity.code} создан из обращения. Начат этап 0.`, tone: 'positive' }],
  };
};

