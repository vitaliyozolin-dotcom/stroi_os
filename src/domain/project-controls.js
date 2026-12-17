import { outstandingAmountFor, settledAmountFor } from './finance-totals.js';
import { treasuryProjection } from './treasury.js';

const rub = cents => (cents / 100).toLocaleString('ru-RU') + ' ₽';

export function settlementIssues(state) {
  const issues = [];
  for (const kind of ['expense', 'income']) {
    const due = (state.financeEntries ?? []).filter(e => e.kind === kind)
      .reduce((sum, e) => sum + Math.round(outstandingAmountFor(e, state) * 100), 0);
    if (due > 0) issues.push((kind === 'expense' ? 'Не оплачено поставщикам — ' : 'Не получено по реестру — ') + rub(due));
  }
  const project = state.project;
  if (project.lifecycle?.usesEscrow==='no' && project.contractValue>0 && !project.unknownFields?.includes('contractValue')) {
    const received = (state.financeEntries ?? []).filter(e=>e.kind==='income')
      .reduce((a,e)=>a+Math.round(settledAmountFor(e,state)*100),0);
    const difference = Math.round(project.contractValue*100) - received;
    if (difference>0) issues.push('По цене договора не подтверждено поступление ' + rub(difference) + '. Сверьте входящие операции.');
  }
  return issues;
}

export function stageFunding(state, stageId, today) {
  const treasury = state.treasury;
  if (!treasury?.enabled) {
    const unpaid = (state.financeEntries ?? []).filter(e=>e.kind==='expense' && e.stageId===stageId && e.dueDate && e.dueDate<=today)
      .reduce((a,e)=>a+Math.round(outstandingAmountFor(e,state)*100),0);
    return unpaid>0 ? 'К оплате ' + rub(unpaid) + '. Остаток не подтверждён.' : null;
  }
  const cash = treasuryProjection(state, { today, horizonDays: 14 });
  const { need, reserved } = startCommitments(state, cash.events, today, stageId);
  if (!need) return null;
  const available = cash.openingKnown ? cash.openingCents - reserved : null;
  if (available !== null && available >= need) return null;
  return 'На старт требуется ' + rub(need) + '. ' + (available === null ? 'Остаток не подтверждён.' :
    (reserved ? 'Другие обязательства ' + rub(reserved) + '. ' : '') +
    'Свободно ' + rub(Math.max(0, available)) + '. Не хватает ' + rub(need - available) + '.');
}

// One pass over net events, after partial payments, allocations and exclusions.
// A forecast receipt cannot finance another start before it actually arrives.
export function startCommitments(state, events, today, stageId) {
  const starts = new Map((state.treasury?.cashPlans ?? []).filter(p => p.dateRule?.kind === 'stage_start')
    .map(p => [p.id, p.dateRule.stageId]));
  const tranches = new Map();
  for (const plan of state.treasury?.entryPlans ?? [])
    for (const t of plan.tranches ?? []) if (t.dateRule?.kind === 'stage_start')
      tranches.set(JSON.stringify([plan.entryId,t.id]), t.dateRule.stageId);
  const owners = new Map((state.financeEntries ?? []).map(e => [e.id,e.stageId]));
  const running = new Set((state.stages ?? []).filter(s => s.actualStart || ['in_progress','blocked','rework','awaiting_inspection','accepted'].includes(s.status)).map(s=>s.id));
  let need = 0, reserved = 0;
  for (const e of events) {
    if (e.excluded || e.kind !== 'expense' || !e.amountCents) continue;
    const start = e.sourceType === 'cash_plan' ? starts.get(e.sourceId) :
      tranches.get(JSON.stringify([e.entryId,e.trancheId]));
    const mine = stageId && (start === stageId || (!start && e.sourceType === 'obligation' && owners.get(e.entryId) === stageId));
    if (!(e.overdue || !e.scheduledDate || e.scheduledDate <= today || (start && (running.has(start) || mine)))) continue;
    if (mine) need += e.amountCents;
    else reserved += e.amountCents;
  }
  return { need, reserved };
}

export function unplannedWorks(state) {
  const planned = new Set();
  for (const e of state.financeEntries ?? []) if (e.kind === 'expense' && e.amount > 0 && e.dueDate) planned.add(e.stageId);
  if (state.treasury?.enabled) {
    for (const p of state.treasury.cashPlans ?? []) if (p.kind === 'expense' && p.amountCents > 0) {
      planned.add(p.dateRule?.stageId ?? state.tasks?.find(t => t.id === p.dateRule?.taskId)?.stageId);
    }
    for (const p of state.treasury.entryPlans ?? []) if (p.tranches?.some(t => t.dateRule || t.forecastDate || t.contractualDueDate))
      planned.add(state.financeEntries?.find(e => e.id === p.entryId && e.kind === 'expense')?.stageId);
  }
  return (state.stages ?? []).filter(s => s.status !== 'accepted' && !['control','summary'].includes(s.schedule?.kind) && !planned.has(s.id));
}

// Never infer a payment from a matching amount. Propose an explicit allocation only.
export function coverageCandidates(state) {
  const t = state.treasury;
  if (!t?.enabled) return [];
  const used = new Map();
  for (const p of [...(t.cashPlans ?? []), ...(t.delayRates ?? [])])
    for (const c of p.coverage ?? []) used.set(c.entryId,(used.get(c.entryId) ?? 0) + c.amountCents);
  const pairs = [];
  for (const p of t.cashPlans ?? []) {
    if (p.kind !== 'expense') continue;
    const remaining = p.amountCents - (p.coverage ?? []).reduce((a,c)=>a+c.amountCents,0);
    if (remaining <= 0) continue;
    for (const e of state.financeEntries ?? []) {
      if (e.kind !== 'expense' || p.coverage?.some(c=>c.entryId===e.id)) continue;
      if (p.budgetLineId && e.budgetLineId && p.budgetLineId !== e.budgetLineId) continue;
      if (p.dateRule?.stageId && e.stageId && e.stageId !== p.dateRule.stageId) continue;
      if (!(e.stageId && e.stageId === p.dateRule?.stageId || e.budgetLineId && e.budgetLineId === p.budgetLineId)) continue;
      const amountCents = Math.min(remaining, Math.round(e.amount*100) - (used.get(e.id) ?? 0));
      if (amountCents > 0) pairs.push({planId:p.id,entryId:e.id,amountCents,plan:p.name,invoice:e.description,party:e.counterparty});
    }
  }
  return pairs;
}

export function openDefects(project) {
  const events = project.workLog ?? [];
  const resolved = new Set(events.filter(e=>e.kind==='resolve').map(e=>e.ref));
  return events.filter(e=>e.kind==='defect' && !resolved.has(e.id));
}

export function validateWorkLog(previous,next,identity,now) {
  const old = previous?.project?.workLog ?? [];
  if (old.length && next.project.workLog === undefined) next.project.workLog = structuredClone(old);
  const rows = next.project.workLog ?? [];
  if (!Array.isArray(rows) || rows.length < old.length || rows.length > old.length+1 ||
      old.some((r,i)=>JSON.stringify(rows[i])!==JSON.stringify(r))) return 'Нельзя перезаписать журнал работ.';
  if (old.some(e=>!next.stages?.some(s=>s.id===e.stageId))) return 'Нельзя удалять этап с записями журнала.';
  if (rows.length === old.length) return '';
  const row = rows.at(-1), stage = previous?.stages?.find(s=>s.id===row?.stageId);
  if (!row || !stage || stage.schedule?.kind==='summary' || identity.role!=='management' ||
      !next.stages?.some(s=>s.id===stage.id && s.status===stage.status) ||
      typeof row.id!=='string' || !row.id || old.some(e=>e.id===row.id) ||
      typeof row.note!=='string' || !row.note.trim() || row.note.length>600) return 'Проверьте этап и описание работы.';
  const ref = old.find(e=>e.id===row.ref && e.stageId===row.stageId);
  if (row.kind==='defect') {
    if (stage.status!=='accepted') return 'Замечание после приёмки доступно только по принятой работе.';
  } else if (row.kind==='resolve') {
    if (!ref || !openDefects(previous.project).some(e=>e.id===ref.id)) return 'Замечание уже устранено или не найдено.';
  } else if (row.kind==='partial' || row.kind==='inspect') {
    if (!['in_progress','awaiting_inspection','rework'].includes(stage.status)) return 'Сначала начните работы.';
    if (row.kind==='inspect' && (ref?.kind!=='partial' || old.some(e=>e.kind==='inspect' && e.ref===ref.id))) return 'Выберите непринятый объём работ.';
  } else return 'Неизвестная запись журнала.';
  rows[rows.length-1] = {id:row.id,stageId:stage.id,kind:row.kind,note:row.note.trim(),
    ...(['inspect','resolve'].includes(row.kind)?{ref:row.ref}:{}),at:now,by:identity.name};
  return '';
}
