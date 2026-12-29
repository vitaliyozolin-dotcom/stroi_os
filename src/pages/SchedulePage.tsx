import { plannedShots, pendingAfterAcceptance } from '../domain/construction/stage-validation.js';
import { ScheduleComparison } from '../components/ScheduleComparison';
import { WorkJournal } from '../components/ProjectControls';
import { setStageIllustration, StageIllustration } from '../components/StageIllustration';
import { useModuleRepository } from '../useModuleRepository';
import { createConstructionRepository } from '../infrastructure/module-project';
import { stagePlanSnapshot } from '../domain/schedule-planning';
import { BaselinePanel, planShiftLabel } from '../components/BaselinePanel';
import { StageControlModal, StageHandoff } from '../components/StageControlModal';
import { SiteProgress } from '../components/SiteProgress';
import { ScheduleReconciliation } from '../components/ScheduleReconciliation';
import { constructionLaunchBlockers } from '../domain/project-lifecycle.js';
import { stageDependencyIssue } from '../domain/construction/index.js';
import { automaticSchedule } from '../domain/construction/index.js';
import { useScheduleToday } from '../components/ProjectScheduleDates';
import type { StageAction } from '../application/stage-control';
import { planDays as baselineDays } from '../domain/construction/index.js';
import { planToday } from '../domain/construction/index.js';
import { createSchedulePlanningUseCases } from '../application';
import { runtimeIdGenerator, systemClock } from '../infrastructure/runtime';
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  Link2,
  ListTodo,
  LockKeyhole,
  PackageSearch,
  Pencil,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react';
import { paidAmountFor, projectProgressTotals as progressTotals, stageFinanceTotals } from '../domain/index';
import { formatDate, money } from '../presentation/formatting';
import { stageStatusLabel } from '../presentation/status-labels';
import { projectWeekRange } from '../projectWeek';
import { ScheduleTimeline, scheduleStageTitle, scheduleDisplayRow } from '../components/ScheduleTimeline';
import { schedulePaymentMarkers } from '../components/schedule-work-model';
import './schedule-page.css';
import type { AppState, ProjectTask, StageStatus, UserRole } from '../entities/index';
import { EmptyState, Field, Modal, ProgressBar, StatusBadge } from '../components/Ui';
import { CounterpartyModal } from '../components/CounterpartyModal';
import { SchedulePaymentImpact } from '../components/SchedulePaymentImpact';
import { previewStagePlan } from '../application/schedule-payment-preview';
import { OrderWorkPlanSetup } from '../components/OrderWorkPlanSetup';

const statusTone = (status: StageStatus): 'neutral' | 'positive' | 'warning' | 'danger' | 'blue' => {
  if (status === 'accepted') return 'positive';
  if (status === 'in_progress' || status === 'awaiting_inspection') return 'blue';
  if (status === 'blocked' || status === 'rework') return 'danger';
  if (status === 'ready') return 'warning';
  return 'neutral';
};

const taskDone = (task: ProjectTask) => ['done', 'canceled'].includes(task.status);

export type SchedulePageProps = { state: AppState; role: UserRole; actor: string; userId?: string; focusId?: string | null; onChange: (next: AppState) => void; embedded?: boolean; onOpenFinance?: (entryId: string) => void; onOpenTask?: (taskId: string) => void };

export function SchedulePage(props: SchedulePageProps) {
  if (!props.state.stages.length) return <div className="page-stack"><BaselinePanel state={props.state} role={props.role} actor={props.actor} onChange={props.onChange} /><OrderWorkPlanSetup {...props} /><EmptyState icon={CalendarDays} title="График пока не составлен" text="После добавления этапов здесь появятся исходные и действующие сроки." /></div>;
  return <div className="page-stack"><ScheduleWithStages key={props.state.project.id} {...props} /><OrderWorkPlanSetup {...props} /></div>;
}

function ScheduleWithStages({ state, role, actor, userId, focusId, onChange, embedded = false, onOpenFinance, onOpenTask }: SchedulePageProps) {
  const planning = createSchedulePlanningUseCases(useModuleRepository(createConstructionRepository, state, onChange), { name: actor, role }, systemClock, runtimeIdGenerator);
  const [planExpected, setPlanExpected] = useState('');
  const [planStageId, setPlanStageId] = useState('');
  const defaultStage = state.stages.find((stage) => ['in_progress', 'rework', 'awaiting_inspection', 'blocked'].includes(stage.status)) ?? state.stages.find((stage) => stage.status !== 'accepted') ?? state.stages[0];
  const [selectedId, setSelectedId] = useState(defaultStage?.id ?? '');
  const [expandedPlan,setExpandedPlan] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [counterpartyId, setCounterpartyId] = useState<string | null>(null);
  const [editingDates, setEditingDates] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [stageAction, setStageAction] = useState<StageAction | null>(null);
  const [dateError, setDateError] = useState('');
  const [dateForm, setDateForm] = useState({ planStart: '', planEnd: '', forecastEnd: '', dependencyId: '', responsibleId: '', reason: '' });
  const selected = state.stages.find((stage) => stage.id === selectedId) ?? defaultStage!;
  const todayKey = useScheduleToday();
  const forecast = useMemo(() => automaticSchedule(state, todayKey), [state, todayKey]);
  const deliveryPlan = state.stages.every(s=>s.planEnd) ? state.stages.map(s=>s.planEnd).sort().pop() : undefined;
  const deliveryShift = forecast.kind==='observed'?null:baselineDays(forecast.end,deliveryPlan);
  const calculated = scheduleDisplayRow(selected, forecast);
  const contractEnd = selected.baseline?.source === 'document' && /договор/i.test(selected.baseline.note) ? selected.baseline.end : null;
  const delta = calculated.end && !calculated.point ? baselineDays(calculated.end, selected.planEnd) : null;
  const preparationBlockers = constructionLaunchBlockers(state);
  const dependencyIssue = stageDependencyIssue(state, selected, selected.status === 'awaiting_inspection' ? 'finish' : 'start', todayKey);
  const contractDelay = forecast.unmappedWork.length || forecast.kind === 'observed' ? null : baselineDays(forecast.end, state.project.targetDate);
  const handledFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!focusId) { handledFocus.current = null; return; }
    if (handledFocus.current !== focusId && state.stages.some((stage) => stage.id === focusId)) { handledFocus.current = focusId; setSelectedId(focusId); setDetailOpen(true); }
  }, [focusId, state.stages]);
  const selectedCounterparty = state.counterparties.find((item) => item.id === selected.responsibleId)
    ?? state.counterparties.find((item) => item.name.trim().toLocaleLowerCase('ru') === selected.responsible.trim().toLocaleLowerCase('ru'));
  const progress = progressTotals(state);
  const checkpoints = state.checkpoints.filter(item => item.stageId === selected.id).map(item => ({ ...item, requiredShots: plannedShots(selected, item) }));
  const stageTasks = role === 'client' ? [] : state.tasks.filter((item) => item.stageId === selected.id && item.id !== `auto-stage-${selected.id}`);
  const observedBy = selected.completionObservedOn || forecast.rows.find(row => row.id === selected.id && row.source === 'observation')?.end;
  const openStageTasks = stageTasks.filter((item) => item.id !== `auto-stage-${selected.id}` && !taskDone(item));
  const unacceptedCheckpoints = checkpoints.filter((item) => item.status !== 'accepted');
  const stageFinance = role === 'management' ? state.financeEntries.filter((item) => item.stageId === selected.id) : [];
  const plannedPayments = useMemo(() => schedulePaymentMarkers(state, role, todayKey), [state, role, todayKey]);
  const stageProcurement = state.procurement.filter((item) => item.stageId === selected.id);
  const stageDocuments = state.documents.filter((item) => item.stageId === selected.id);
  const stageFinancialTotals = stageFinanceTotals(state, selected.id);
  const currentWeek = projectWeekRange(state.project.startDate, todayKey);
  const projectStarted = todayKey >= state.project.startDate;

  const review = state.stages.flatMap(stage=>{
    const issues:string[]=[];
    const fact=stage.completedOn || stage.actualEnd;
    if (stage.status==='accepted' && !fact) issues.push('Принято без даты завершения');
    if (!fact && stage.status!=='accepted' && stage.planEnd && stage.planEnd < todayKey) issues.push('Срок этапа прошёл');
    if(stage.status==='awaiting_inspection') issues.push('Ожидает приёмки');
    if(stage.status!=='accepted' && (!stage.planStart || !stage.planEnd)) issues.push('Сроки не согласованы');
    if(stage.progress>0 && stage.progress<100 && stage.status!=='accepted' &&
      state.project.siteProgressHistory?.some(r=>r.observedStageIds?.includes(stage.id)))
      issues.push('Есть отметка о выполнении, но прогресс '+stage.progress+'%. Уточните остаток работ');
    const pending = state.checkpoints.filter(c=>c.stageId===stage.id && c.status==='pending');
    if(stage.status==='accepted' && pending.length) issues.push('Открытых проверок качества · '+pending.length);
    const tasks=state.tasks.filter(t=>t.stageId===stage.id && !taskDone(t));
    const missing=tasks.filter(t=>!t.assigneeId).length, overdue=tasks.filter(t=>t.dueDate && t.dueDate<todayKey).length;
    if(missing) issues.push('Без привязки к сотруднику · '+missing);
    if(overdue) issues.push('Просрочено задач · '+overdue);
    if(stage.status==='accepted' && tasks.length) issues.push('Открыто задач · '+tasks.length);
    return issues.length ? [{stage,issues}] : [];
  });
  const openStage = (id: string) => { setSelectedId(id); setDetailOpen(true); };

  const openDateEdit = () => {
    setPlanExpected(stagePlanSnapshot(state, selected.id));
    setPlanStageId(selected.id);
    const dependencyStage = state.stages.find((stage) => stage.id === selected.dependencyId)
      ?? state.stages.find((stage) => stage.name === selected.dependency || stage.shortName === selected.dependency);
    setDateForm({ planStart: selected.planStart, planEnd: selected.planEnd, forecastEnd: selected.forecastEnd, dependencyId: dependencyStage?.id ?? '', responsibleId: selected.responsibleId ?? '', reason: '' });
    setDateError('');
    setEditingDates(true);
  };

  const planPreview = editingDates && role === 'management' && state.treasury?.enabled ? previewStagePlan(state, { stageId: planStageId, expected: planExpected, draft: dateForm }, { name: actor, role, id: userId }, systemClock.now()) : null;

  const saveDates = (event: FormEvent) => {
    event.preventDefault();
    const result = planning.editPlan({ stageId: planStageId, expected: planExpected, draft: dateForm });
    if (!result.ok) { setDateError(result.error); return; }
    setEditingDates(false);
  };

  const moveStage = (status: StageStatus, _progressValue: number, _text: string) => {
    setStageAction(status === 'in_progress' ? 'start' : status === 'accepted' ? 'accept' : status === 'rework' ? 'rework' : 'complete');
  };

  const clearBlocker = () => setStageAction('start');

  const renderActions = () => {
    if (role === 'client' || selected.status === 'accepted' || role !== 'management' && selected.schedule && selected.schedule.reporterId !== userId) return null;
    if (selected.status === 'ready' || selected.status === 'not_ready') return <button className="button button--primary" type="button" onClick={() => setStageAction('start')}><Play size={17} /> Начать этап</button>;
    if (selected.status === 'in_progress' || selected.status === 'rework') return (
      <button className="button button--primary" type="button" onClick={() => setStageAction('complete')}><Send size={17} /> Зафиксировать выполнение</button>
    );
    if (selected.status === 'blocked') return <button className="button button--primary" type="button" onClick={() => moveStage('in_progress', Math.max(selected.progress, 10), `Работы по этапу «${selected.name}» возобновлены`)}><Play size={17} /> Возобновить</button>;
    if (selected.status === 'awaiting_inspection' && role === 'management') return (
      <div className="action-pair"><button className="button button--danger-soft" type="button" onClick={() => moveStage('rework', 75, `Этап «${selected.name}» возвращён на доработку`)}><RotateCcw size={17} /> На доработку</button><button className="button button--primary" type="button" onClick={() => moveStage('accepted', 100, `Этап «${selected.name}» принят`)}><Check size={17} /> Принять этап</button></div>
    );
    return null;
  };

  return (
    <div className={`page-stack schedule-workspace${embedded ? ' schedule-workspace--embedded' : ''}`}>
      {stageAction && <StageControlModal state={state} stageId={selected.id} action={stageAction} role={role} actor={actor} userId={userId} onChange={onChange} onClose={() => setStageAction(null)} />}
      {reviewing && <ScheduleReconciliation state={state} role={role} actor={actor} userId={userId} initialId={selected.id} onChange={onChange} onClose={() => setReviewing(false)} />}
      {!embedded && role !== 'client' && <>
        <div className="a-brief">
          <div><small>{forecast.unmappedWork.length || !deliveryPlan?'План по этапам':'План сдачи'}</small><strong>{deliveryPlan ? formatDate(deliveryPlan,true) : 'Уточнить'}</strong></div>
          <div><small>{forecast.unmappedWork.length?'Сдача дома':forecast.kind==='actual'?'Факт':forecast.kind==='observed'?'Готово к':'Прогноз'}</small><strong>{forecast.unmappedWork.length?'Не все работы в ППР':forecast.end ? formatDate(forecast.end,true) : 'Уточнить'}</strong>{!forecast.unmappedWork.length && deliveryShift!==null && <small>{deliveryShift===0?'В срок':planShiftLabel(deliveryShift)+' к плану'}</small>}</div>
        </div>
        <div className="a-toolbar"><strong>Этапы · {state.stages.length}</strong><button type="button" className="text-button" aria-expanded={expandedPlan} onClick={()=>setExpandedPlan(!expandedPlan)}>{expandedPlan?'Краткий ППР':'Гант, канбан и настройки'}</button></div>
        {role==='management' && review.length>0 && <details className="compact-group">
          <summary>Этапы для сверки · {review.length}</summary>
          {review.map(({stage,issues})=><p key={stage.id}><button className="text-button" type="button" onClick={()=>openStage(stage.id)}>{stage.shortName || stage.name}</button> · {issues.join(' · ')}</p>)}
        </details>}
        {!expandedPlan && <section className="a-plan" aria-label="Сроки завершения этапов">
          {preparationBlockers.length>0 && <details><summary>Этап 0 · есть незакрытые пункты</summary>{preparationBlockers.join(' · ')}</details>}
          {(forecast.unmappedWork.length>0 || !forecast.end && forecast.issues.length>0) && <details><summary>{forecast.unmappedWork.length?'Вне графика · '+forecast.unmappedWork.length:'Требуется уточнить прогноз'}</summary>{forecast.unmappedWork.join(' · ')} {forecast.issues[0]?.message}</details>}
          <div><span>Этап</span><span>Договор</span><span>План</span><span>Факт</span></div>
          {state.stages.map(s=>{
            const base=s.baseline;
            const contract=base?.source==='document' && /договор/i.test(base.note) ? base.end : undefined;
            const fact=s.completedOn || s.actualEnd;
            const observed=s.completionObservedOn || forecast.rows.find(r=>r.id===s.id && r.source==='observation')?.end;
            const short=(d?:string|null)=>d ? d.slice(8,10)+'.'+d.slice(5,7) : '—';
            const row=scheduleDisplayRow(s,forecast);
            const estimate=!fact && !observed && !row.point ? row.end : null;
            const shift=baselineDays(fact || estimate,s.planEnd);
            const note=[estimate?'Прогноз '+short(estimate):'',shift!==null && shift!==0?planShiftLabel(shift)+' к плану':''].filter(Boolean).join(' · ');
            return <button type="button" key={s.id} onClick={()=>openStage(s.id)}
              aria-label={[s.name,contract,s.planEnd,fact||observed,note].filter(Boolean).join(' · ')}>
              <span>{s.shortName||s.name}</span><span>{short(contract)}</span><b>{short(s.planEnd)}</b>
              <span>{fact?short(fact):observed?'к '+short(observed):'—'}</span>
              {note && <small className={shift!==null && shift>0?'risk':''}>{note}</small>}
            </button>
          })}
          <details><summary>Как читать даты</summary>Указаны даты завершения. «К» означает сообщение о готовности. Приёмка учитывается отдельно. Прочерк означает отсутствие данных.</details>
        </section>}
      </>}
      {(embedded || role==='client'||expandedPlan) && <>
      {!embedded && <section className="schedule-heading">
        <div><span className="eyebrow">Производственный план</span><h1>График строительства</h1><p>Этапы, зависимости и сроки. Действия исполнителей — в задачах.</p><p>{projectStarted && currentWeek.number > 0 ? `${currentWeek.number}-я неделя · ${formatDate(currentWeek.start)} — ${formatDate(currentWeek.end)}` : `Начало проекта · ${formatDate(state.project.startDate, true)}`}</p></div>
        <div className="schedule-heading__progress"><strong>{progress.physical}%</strong><span>выполнение ППР</span></div>
      </section>}
      {!embedded && <section className="schedule-workspace-brief" aria-label="Основные сроки ППР">
        <div><span>Исходный ППР</span><strong>{forecast.baselineEnd ? formatDate(forecast.baselineEnd, true) : 'Не указан'}</strong></div>
        <div><span>{forecast.kind === 'actual' ? 'ППР выполнен' : forecast.kind === 'observed' ? 'Подтверждено к дате' : 'Прогноз по ППР'}</span><strong>{forecast.end ? formatDate(forecast.end, true) : 'Нужны сроки'}</strong><small>{forecast.kind === 'estimated' ? 'Предварительный' : forecast.kind === 'observed' ? 'Точная дата неизвестна' : forecast.kind === 'confirmed' ? 'По уточнённым остаткам' : ''}</small></div>
        <div><span>{forecast.kind === 'actual' ? 'Отклонение от договора' : 'Прогноз к договору'}</span><strong className={contractDelay !== null && contractDelay > 0 ? 'danger-text' : ''}>{contractDelay === null ? 'Нужны даты' : `${contractDelay > 0 ? '+' : ''}${contractDelay} дн.`}</strong><small>{forecast.baselineShift === null ? 'Исходный план не зафиксирован' : `К исходному ППР: ${forecast.baselineShift > 0 ? '+' : ''}${forecast.baselineShift} дн.`}</small></div>
        <div><span>Сдача по договору</span><strong>{state.project.targetDate ? formatDate(state.project.targetDate, true) : 'Не указана'}</strong></div>
      </section>}
      {preparationBlockers.length > 0 && <div className="schedule-scope" role="note"><LockKeyhole size={18} /><div><strong>До начала стройки завершите этап 0</strong><p>{preparationBlockers.join(' · ')}</p></div></div>}
      {forecast.unmappedWork.length > 0 && <div className="schedule-scope" role="note"><AlertTriangle size={18} /><div><strong>Прогноз сдачи дома пока неполный</strong><p>В сроки ППР ещё не включены: {forecast.unmappedWork.join(', ').toLocaleLowerCase('ru')}.</p></div></div>}
      {!forecast.end && forecast.issues.length > 0 && <div className="schedule-scope" role="note"><AlertTriangle size={18} /><div><strong>Для прогноза нужны уточнения</strong><p>{forecast.issues[0].message}</p></div></div>}
      {role !== 'client' && <ScheduleComparison state={state} forecast={forecast} />}
      <ScheduleTimeline state={state} today={todayKey} role={role} userId={userId} actor={actor} onSelect={openStage} onOpenFinance={onOpenFinance} onOpenTask={onOpenTask} />
      <details className="schedule-reference"><summary>Исходный план и настройки ППР</summary><div className="schedule-reference__body"><BaselinePanel state={state} role={role} actor={actor} onChange={onChange} />{role !== 'client' && <button type="button" className="button button--secondary" onClick={() => setReviewing(true)}>Сверить состав работ и зависимости</button>}<details><summary>Как рассчитан прогноз</summary><p>Прогноз учитывает внесённые этапы, их длительность и зависимости. Без свежего остатка используется полная длительность этапа из ППР; дата может сдвигаться с наступлением нового дня.</p>{forecast.notes.map(note => <p key={note}>{note}</p>)}{forecast.issues.map((issue, index) => <p key={index}>{issue.message}</p>)}</details></div></details>
      <details className="schedule-reference"><summary>Состояние объекта и история наблюдений</summary><div className="schedule-reference__body"><SiteProgress state={state} actor={actor} role={role} onChange={onChange} /></div></details>
      </>}
      {detailOpen && !stageAction && !reviewing && !editingDates && !counterpartyId && <StageDrawer title={scheduleStageTitle(selected)} onClose={() => setDetailOpen(false)}>
          <article className="panel stage-detail"><StageIllustration id={selected.id} name={selected.name} sceneId={selected.illustration} onSelect={role === 'management' ? illustration => setStageIllustration(state, selected, illustration, onChange) : undefined} />
            <div className="stage-detail__head">
              <span className="stage-detail__number">Этап {selected.order}</span>
              <StatusBadge label={stageStatusLabel[selected.status]} tone={statusTone(selected.status)} />
            </div>
            <div className="stage-detail__progress"><ProgressBar value={selected.progress} tone={selected.status === 'rework' ? 'red' : 'green'} /><strong>{selected.progress}%</strong></div>
            <div className="stage-dates">
              <div><small>Договор</small><strong>{contractEnd ? formatDate(contractEnd, true) : 'Нет даты'}</strong></div>
              <div><small>Внутренний план</small><strong>{selected.planEnd ? formatDate(selected.planEnd, true) : 'Нет даты'}</strong></div>
              <div><small>{calculated.basis}</small><strong>{calculated.end ? formatDate(calculated.end, true) : '—'}</strong></div>
              <div><small>К плану</small><strong className={delta !== null && delta > 0 ? 'danger-text' : ''}>{delta === null ? '—' : delta === 0 ? 'В срок' : planShiftLabel(delta)}</strong></div>
            </div>
            <div className="stage-facts">
              <div><UserRound size={18} /><span><small>Ответственный</small>{selectedCounterparty ? <button type="button" className="entity-link entity-link--compact" onClick={() => setCounterpartyId(selectedCounterparty.id)}>{selected.responsible}</button> : <strong>{selected.responsible}</strong>}</span></div>
            </div>

            {selected.schedule && selected.schedule.dependencies.length > 0 && <div className="dependency-note"><Link2 size={18} /><span><small>Начинается после</small><strong>{selected.schedule.dependencies.map(link => { const previous = state.stages.find(stage => stage.id === link.stageId); return `${previous ? scheduleStageTitle(previous) : 'Неизвестный этап'}${link.lagDays ? ` + ${link.lagDays} дн.` : ''}`; }).join(' · ')}</strong></span></div>}
            {!selected.schedule && selected.dependency && <div className="dependency-note"><Link2 size={18} /><span><small>Зависимость</small><strong>{selected.dependency}</strong></span></div>}
            {selected.blocker && (
              <div className="blocker-note">
                <AlertTriangle size={19} />
                <div><strong>Есть препятствие</strong><p>{selected.blocker}</p>{role !== 'client' && <button type="button" className="text-button text-button--danger" onClick={clearBlocker}>Отметить устранённым</button>}</div>
              </div>
            )}
            {role === 'management' && <StageHandoff stage={selected} stages={state.stages} onOpen={openStage} />}
            {selected.ownerAcceptance && <p className="muted">Принято владельцем: {selected.ownerAcceptance.by || selected.acceptedBy}{selected.ownerAcceptance.at ? ' · ' + formatDate(planToday(new Date(selected.ownerAcceptance.at))) : ''}.{!selected.completedOn && ' Точная дата выполнения неизвестна.'}</p>}
            {(openStageTasks.length > 0 || unacceptedCheckpoints.length > 0) && !['not_ready', 'ready', 'accepted'].includes(selected.status) && <div className="blocker-note"><LockKeyhole size={19} /><div><strong>Что проверить перед приёмкой</strong><p>{[openStageTasks.length ? `${openStageTasks.length} задач не завершено` : '', unacceptedCheckpoints.length ? `Контрольных точек для проверки · ${unacceptedCheckpoints.length}. Откройте «Качество» или форму приёмки` : ''].filter(Boolean).join(' · ')}</p></div></div>}
            {dependencyIssue && selected.status !== 'accepted' && <div className="dependency-note"><LockKeyhole size={18} /><span><small>Условие перехода</small><strong>{dependencyIssue}</strong></span></div>}
            {role==='management' && <WorkJournal key={state.project.id+selected.id} state={state} stage={selected} onChange={onChange}/>}
            <div className="stage-detail__actions">{renderActions()}</div>
            {selected.schedule && (role === 'management' || role === 'foreman' && Boolean(userId && selected.schedule.reporterId === userId)) && !['accepted', 'awaiting_inspection'].includes(selected.status) && <button type="button" className="button button--secondary stage-date-edit" onClick={() => setReviewing(true)}>Уточнить остаток и прогноз</button>}
            {role === 'management' && <button type="button" className="button button--secondary stage-date-edit" onClick={openDateEdit}><Pencil size={16} /> Изменить сроки</button>}
          </article>

            <details className="stage-disclosure"><summary>Плановые даты и переносы</summary><div className="stage-facts">
              <div><CalendarDays size={18} /><span><small>План 0 этапа</small><strong>{selected.baseline ? `${selected.baseline.start ? formatDate(selected.baseline.start) : '—'} — ${formatDate(selected.baseline.end)}` : 'Не зафиксирован'}</strong></span></div>
              <div><Clock3 size={18} /><span><small>Перенос окончания к Плану 0</small><strong>{planShiftLabel(baselineDays(selected.planEnd, selected.baseline?.end))}</strong></span></div>
              <div><CalendarDays size={18} /><span><small>Действующий план</small><strong>{formatDate(selected.planStart)} — {formatDate(selected.planEnd)}</strong></span></div>
              <div><Clock3 size={18} /><span><small>Ручная оценка окончания</small><strong>{selected.forecastEnd ? formatDate(selected.forecastEnd) : 'Не указана'}</strong></span></div>
              <div><Play size={18} /><span><small>Фактическое начало</small><strong>{selected.actualStart ? formatDate(selected.actualStart) : 'Не зафиксировано'}</strong></span></div>
              <div><CheckCircle2 size={18} /><span><small>Фактическое выполнение</small><strong>{selected.completedOn || selected.actualEnd ? formatDate(selected.completedOn || selected.actualEnd!) : observedBy ? 'Готово к ' + formatDate(observedBy) : 'Дата неизвестна'}</strong></span></div>
              <div><ShieldCheck size={18} /><span><small>Приёмка результата</small><strong>{selected.acceptedAt && Number.isFinite(Date.parse(selected.acceptedAt)) ? formatDate(planToday(new Date(selected.acceptedAt))) : 'Не зафиксирована'}</strong></span></div>
            </div></details>
          {(stageTasks.length > 0) && <details className="stage-disclosure"><summary>Задачи · {stageTasks.filter(taskDone).length}/{stageTasks.length}</summary><div className="stage-disclosure__body">
            {stageTasks.length ? <div className="gate-list">{stageTasks.map((task) => <div key={task.id}><span className={`gate-list__icon gate-list__icon--${taskDone(task) ? 'accepted' : task.status === 'waiting' ? 'rework' : 'pending'}`}>{taskDone(task) ? <CheckCircle2 size={17} /> : <ListTodo size={17} />}</span><span>{onOpenTask ? <button type="button" className="entity-link" onClick={() => { setDetailOpen(false); onOpenTask(task.id); }}>{task.title}</button> : <strong>{task.title}</strong>}<small>{task.assigneeName} · срок {formatDate(task.dueDate, true)} · {task.status === 'canceled' ? 'отменено' : task.status === 'done' ? 'выполнено' : task.status === 'in_progress' ? 'в работе' : task.status === 'review' ? 'на проверке' : task.status === 'waiting' ? 'есть препятствие' : 'запланировано'}</small></span></div>)}</div> : <div className="locked-gate"><ListTodo size={22} /><p>Задачи связываются с этапом в разделе «Задачи». При старте сохраняются существующие контрольные точки.</p></div>}
          </div></details>}

          {role === 'management' && (stageFinance.length > 0 || stageFinancialTotals.plan > 0 || stageFinancialTotals.forecast > 0) && <details className="stage-disclosure"><summary>Расходы и бюджет</summary>
            {state.budgetLines.some(line => line.stageIds.includes(selected.id) && line.stageIds.length > 1) &&
              <p>План и прогноз приблизительные. Общие статьи распределены поровну между этапами.</p>}<div className="stage-disclosure__body">
            <div className="stage-facts">
              <div><CircleDollarSign size={18} /><span><small>План затрат</small><strong>{money(stageFinancialTotals.plan)}</strong></span></div>
              <div><Clock3 size={18} /><span><small>Прогноз затрат</small><strong>{money(stageFinancialTotals.forecast)}</strong></span></div>
              <div><ListTodo size={18} /><span><small>Обязательства</small><strong>{money(stageFinancialTotals.committed)}</strong></span></div>
              <div><CheckCircle2 size={18} /><span><small>Принято / оплачено</small><strong>{money(stageFinancialTotals.accepted)} / {money(stageFinancialTotals.paid)}</strong></span></div>
            </div>
            {state.budgetLines.some(line => line.stageIds.includes(selected.id) && line.stageIds.length > 1) && <p className="muted">Общие статьи распределены между этапами поровну. Это приблизительная оценка бюджета этапа.</p>}
            {(stageFinancialTotals.billed > 0 || stageFinancialTotals.received > 0) && <div className="dependency-note"><CircleDollarSign size={18} /><span><small>Доход по этапу</small><strong>{money(stageFinancialTotals.billed)} начислено · {money(stageFinancialTotals.received)} получено</strong></span></div>}
            {stageFinance.length ? <div className="gate-list">{stageFinance.map((item) => <div key={item.id}><span className={`gate-list__icon gate-list__icon--${item.status === 'paid' ? 'accepted' : 'pending'}`}><CircleDollarSign size={17} /></span><span>{onOpenFinance ? <button type="button" className="entity-link" onClick={() => { setDetailOpen(false); onOpenFinance(item.id); }}>{item.description}</button> : <strong>{item.description}</strong>}<small>{item.kind === 'income' ? 'Поступление' : 'Расход'} · {money(item.amount)} · {item.kind === 'income' ? 'получено' : 'оплачено'} {money(paidAmountFor(item, state))}</small>{plannedPayments.filter(payment => payment.entryId === item.id).map(payment => <small key={payment.id}>{payment.source === 'treasury' ? payment.dateLabel || 'Срок транша' : 'План остатка'}: {payment.date ? formatDate(payment.date, true) : 'дата не указана'} · {money(payment.amount)}{payment.overdue ? ' · срок прошёл' : ''}{payment.forecastDate && payment.forecastDate !== payment.date ? ` · в денежном прогнозе ${formatDate(payment.forecastDate, true)}` : ''}{payment.forecastDelayDays ? ` · позже договора на ${payment.forecastDelayDays} дн.` : ''}{payment.excludedFromCash ? ' · вне счетов компании' : ''}</small>)}</span></div>)}</div> : <div className="locked-gate"><CircleDollarSign size={22} /><p>Финансовые операции этапа появятся здесь после создания обязательств или платежей.</p></div>}
          </div></details>}

          {(stageProcurement.length + stageDocuments.length > 0) && <details className="stage-disclosure"><summary>Снабжение и документы · {stageProcurement.length + stageDocuments.length}</summary><div className="stage-disclosure__body">
            <div className="gate-list">
              {stageProcurement.map((item) => <div key={item.id}><span className={`gate-list__icon gate-list__icon--${['accepted', 'issued'].includes(item.status) ? 'accepted' : item.risk ? 'rework' : 'pending'}`}><PackageSearch size={17} /></span><span><strong>{item.item.length > 90 ? 'Комплект · ' + scheduleStageTitle(selected) : item.item}</strong>
                <small>Нужно к {formatDate(item.neededBy, true)} · {supplyLabels[item.status] ?? 'Статус уточняется'}</small>
                {item.risk && <small className="danger-text">Риск · {item.risk}</small>}
                {item.item.length > 90 && <details className="supply-lines"><summary>Состав</summary><ul>{item.item.split(/;\s*/).filter(Boolean).map((part,i) => <li key={i}>{part}</li>)}</ul></details>}</span></div>)}
              {stageDocuments.map((item) => <div key={item.id}><span className={`gate-list__icon gate-list__icon--${item.status === 'signed' ? 'accepted' : 'pending'}`}><ShieldCheck size={17} /></span><span><strong>{item.name}</strong><small>{item.type} · {item.status === 'signed' ? 'подписан' : 'актуальный'}</small></span></div>)}
              {!stageProcurement.length && !stageDocuments.length && <div className="locked-gate"><PackageSearch size={22} /><p>Связанные закупки и документы появятся здесь автоматически по `stageId`.</p></div>}
            </div>
          </div></details>}

          {(checkpoints.length > 0) && <details className="stage-disclosure"><summary>Контроль качества · {checkpoints.length}</summary><div className="stage-disclosure__body">
            {checkpoints.length ? (
              <div className="gate-list">
                {checkpoints.map((item) => (
                  <div key={item.id}>
                    <span className={`gate-list__icon gate-list__icon--${item.status}`}>{item.status === 'accepted' ? <CheckCircle2 size={17} /> : item.status === 'rework' ? <AlertTriangle size={17} /> : <ShieldCheck size={17} />}</span>
                    <span><strong>{item.title}</strong><small>{item.zone} · {pendingAfterAcceptance(selected, item) ? 'Этап принят · сверка подтверждений в разделе «Качество»' : item.photoWaiver ? 'Решение руководителя · ' + item.photoWaiver.actor : item.requiredShots.length ? 'Фото · '+item.photos.length+' из '+item.requiredShots.length : item.photos.length ? 'Фото · '+item.photos.length : 'Требования к фото не заданы'}</small></span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="locked-gate"><LockKeyhole size={22} /><p>Контрольные точки будут созданы из шаблона перед началом этапа.</p></div>
            )}
          </div></details>}

          <details className="stage-disclosure"><summary>История изменений</summary><div className="stage-disclosure__body"><p>{selected.name}</p>{selected.completionNote && <p>{selected.completionNote}</p>}{selected.planHistory?.slice().reverse().map((entry, index) => <div className="change-row" key={'plan-'+index}><strong>{historyDate(entry.before)} → {historyDate(entry.after)}</strong><small>{entry.actor} · {formatDate(entry.at.slice(0, 10),true)}</small>{(entry.reason?.length??0)>100 ? <details><summary>{entry.reason?.split(/https?:|[.!?] /)[0].slice(0,72)}… · Подробнее</summary><p>{historyText(entry.reason)}</p></details> : <p>{historyText(entry.reason)}</p>}</div>)}{selected.scheduleHistory?.slice().reverse().map((entry, index) => <p key={`site-${index}`}>{historyText(entry.note)}<small>{entry.actor} · {formatDate(entry.at.slice(0, 10))}</small></p>)}</div></details>
      </StageDrawer>}
      {counterpartyId && <CounterpartyModal state={state} counterpartyId={counterpartyId} onClose={() => setCounterpartyId(null)} />}
      {editingDates && <Modal title={`График: ${selected.shortName}`} subtitle="Действующий план можно перенести с причиной. План 0 остаётся неизменным." onClose={() => setEditingDates(false)}><form className="modal-form" onSubmit={saveDates}>
        <div className="form-grid">
          <Field label="Начало"><input required type="date" value={dateForm.planStart} onChange={(event) => setDateForm({ ...dateForm, planStart: event.target.value })} /></Field>
          <Field label="Плановое окончание"><input required type="date" min={dateForm.planStart} value={dateForm.planEnd} onChange={(event) => setDateForm({ ...dateForm, planEnd: event.target.value })} /></Field>
          <Field label="Ручная оценка окончания (не расчёт)"><input required type="date" min={dateForm.planStart} value={dateForm.forecastEnd} onChange={(event) => setDateForm({ ...dateForm, forecastEnd: event.target.value })} /></Field>
          {!selected.schedule && <Field label="Предшествующий этап"><select value={dateForm.dependencyId} onChange={(event) => setDateForm({ ...dateForm, dependencyId: event.target.value })}><option value="">Нет зависимости</option>{state.stages.filter((stage) => stage.id !== selected.id && stage.order < selected.order).map((stage) => <option value={stage.id} key={stage.id}>{stage.order}. {stage.name}</option>)}</select></Field>}
          <Field label="Подрядчик / ответственный"><select value={dateForm.responsibleId} onChange={(event) => setDateForm({ ...dateForm, responsibleId: event.target.value })}><option value="">Не назначен</option>{state.counterparties.filter((item) => ['contractor', 'service'].includes(item.type) && item.status !== 'blocked').map((item) => <option value={item.id} key={item.id}>{item.name}{item.specialty ? ` · ${item.specialty}` : ''}</option>)}</select></Field>
        </div>
        {selected.schedule && <p className="muted">Связи, бригада и сотрудник, подтверждающий состояние, изменяются в «Сверить ППР и факты».</p>}
        <Field label="Причина изменения плана / оценки"><input required={dateForm.planStart !== selected.planStart || dateForm.planEnd !== selected.planEnd || dateForm.forecastEnd !== selected.forecastEnd} value={dateForm.reason} onChange={(event) => setDateForm({ ...dateForm, reason: event.target.value })} /></Field>
        <SchedulePaymentImpact before={state} preview={planPreview} role={role} today={todayKey} />
        {dateError && <p role="alert" className="danger-text">{dateError}</p>}{selected.baseline && <p className="muted">План 0: {selected.baseline.start ? formatDate(selected.baseline.start) : '—'} — {formatDate(selected.baseline.end)} · {selected.baseline.note}</p>}
        {selected.planHistory?.slice(-5).reverse().map((h, i) => <p className="baseline-history" key={i}>{h.before || '—'} → {h.after || '—'} · {h.reason}<small>{h.actor} · {formatDate(h.at.slice(0, 10))}</small></p>)}
        <div className="modal__actions"><button type="button" className="button button--ghost" onClick={() => setEditingDates(false)}>Отмена</button><button type="submit" className="button button--primary">Сохранить график</button></div>
      </form></Modal>}
    </div>
  );
}

function StageDrawer({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow = 'hidden';
    return () => { dialog?.close(); document.body.style.overflow = overflow; previous?.focus(); };
  }, []);
  return <dialog ref={ref} className="schedule-drawer" aria-label={title} onCancel={onClose} onClick={event => { if (event.target === event.currentTarget) { const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose(); } }}>
    <header className="schedule-drawer__header"><div><span className="eyebrow">Карточка этапа</span><h2>{title}</h2></div><button type="button" className="icon-button" aria-label="Закрыть карточку этапа" onClick={onClose}><X size={20} /></button></header>
    <div className="schedule-drawer__body">{children}</div>
  </dialog>;
}

const supplyLabels: Record<string,string> = {
  need:'Потребность', rfq:'Сбор цен', ordered:'Заказано', in_transit:'В пути',
  delivered:'Доставлено', accepted:'Принято', issued:'Выдано в работу',
};
function historyDate(value?: string | null) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDate(value,true) : value || '—';
}
function historyText(value?: string | null) {
  return value?.split(/(https:\/\/t\.me\/[\w/]+(?:\?[\w=&-]+)?)/g).map((part,index) =>
    index % 2 ? <a key={index} href={part} target="_blank" rel="noopener noreferrer">Открыть в Telegram</a> : part);
}
