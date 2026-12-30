import { displayCode } from '../domain/task-coverage.js';
import { DecisionList } from './ProjectControls';
import { costArea } from '../domain/contract-area';
import { useState } from 'react';
import { CalendarRange, ChevronDown, ChevronRight, ListTodo } from 'lucide-react';
import type { AppState } from '../entities/index';
import type { PageId } from '../presentation/navigation';
import { projectDisplayName } from '../domain/project-naming.js';
import { automaticSchedule } from '../domain/construction/automatic-schedule.js';
import { financeWorkspaceSummary } from '../domain/finance-workspace.js';
import { FundingBrief } from './FundingBrief';
import { planDays } from '../domain/construction/index.js';
import { effectiveBudgetLines } from '../domain/finance-totals.js';
import { isTaskClosed, isTaskOverdue } from '../domain/index';
import { overviewRoute } from '../domain/overview-route';
import { constructionMilestones } from '../domain/construction-milestones.js';
import { stageStatusLabel } from '../presentation/status-labels';
import { money } from '../presentation/formatting';
import { Modal } from './Ui';

const day = (s?:string|null) => s && Number.isFinite(Date.parse(s)) ?
  new Date(s).toLocaleDateString('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'}).replace(/\.$/,'') : 'Без даты';

export function OwnerHome({state,today,onNavigate,onOpenProjects}:{
  state:AppState; today:string; onNavigate:(page:PageId,id?:string)=>void; onOpenProjects?:()=>void;
}) {
  const [detail,setDetail] = useState(false);
  const {project,stages} = state;
  const route = overviewRoute(state,today);
  const focus = route.current ?? route.next;
  const construction = route.phase === 'construction';
  const milestone = constructionMilestones(state,today).current;
  const planned = route.phase === 'preparation' && stages.find(s=>s.schedule?.kind!=='summary' && s.status!=='accepted' && !s.actualStart && !s.actualEnd && !s.completedOn && s.planStart && s.planStart<=today && s.planEnd && s.planEnd>=today);
  const focusedWork = focus?.kind === 'work' ? focus : undefined;
  const workLabel = focusedWork ? `${route.current ? '' : 'Следующая работа · '}${focusedWork.title} · ${stageStatusLabel[focusedWork.status as keyof typeof stageStatusLabel]}` : route.message || 'Открыть график';
  const area = costArea(project);
  const lines = effectiveBudgetLines(state);
  const total = lines.reduce((sum,l)=>sum+l.plan,0);
  // Only explicit acceptance or an accepted record counts. A transfer alone may be an advance.
  const entries = state.financeEntries.filter(e=>e.kind==='expense');
  const actual = (id?:string) => entries.reduce((sum,e)=>sum+(id && e.budgetLineId!==id ? 0 :
    e.acceptedAmount ?? (e.status==='accepted' ? e.amount : 0)),0);
  const per = (sum:number) => !area ? 'Уточнить' : sum>0 ? money(Math.round(sum/area)) : 'Нет данных';
  const tasks = state.tasks.filter(t=>!isTaskClosed(t.status)).sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999'));
  const summary = financeWorkspaceSummary(state,today);
  const review = summary.ownerReview;
  const amount = (c:number|null) => c===null ? 'Уточнить' : money(c/100);
  const forecast = automaticSchedule(state,today);
  const last = stages.map(s=>s.planEnd).filter(Boolean).sort().pop();
  const shift = forecast.kind==='observed' ? null : planDays(forecast.end,last);
  const contract = stages.some(s=>s.baseline?.source==='document' && /договор/i.test(s.baseline.note) && s.baseline.end===project.targetDate);
  const contractDelay = contract && forecast.kind !== 'observed' && forecast.end && project.targetDate ? planDays(forecast.end, project.targetDate) : null;
  const calendar = ()=>onNavigate('finance','funding-calendar');
  return <section className="oa" aria-label="Сводка проекта">
    <div className="oa-cover">
      <button onClick={onOpenProjects}>{displayCode(project)}{area>0 ? ' · Застройка '+area.toLocaleString('ru-RU')+' м²' : ' · Уточнить площадь'} <ChevronDown size={16}/></button>
      <button onClick={()=>onNavigate('project')} className="oa-name">{projectDisplayName(project)}</button>
      <button onClick={()=>construction || focusedWork ? onNavigate('schedule',focusedWork?.id) : onNavigate('project', 'preparation')}>{construction ? (milestone ? 'Строительство · ' + milestone.code : 'Строительство') : route.message || focus?.title || 'График работ'} <ChevronRight size={16}/></button>
    </div>
    <div className="oa-unit">
      <button onClick={()=>onNavigate('schedule',focusedWork?.id)}><span className="oa-dot"/>{construction || focusedWork ? workLabel : focus?.status || 'Открыть график'}<ChevronRight size={16}/></button>
      {planned && <button onClick={()=>onNavigate('schedule',planned.id)}>По плану · {planned.shortName || planned.name} · старт не подтверждён<ChevronRight size={16}/></button>}
      {route.admissionReview && <button onClick={()=>onNavigate('project','preparation')}><span className="risk">Допуск требует сверки{route.admissionPending ? ' · условий: '+route.admissionPending : ''}</span><ChevronRight size={16}/></button>}
      <button className="oa-split" onClick={()=>setDetail(true)}><span><small>Смета за м²</small><b>{per(total)}</b></span>
        <span><small>Принято за м²</small><b>{per(actual())}</b></span>
        <span><small>Прогноз за м²</small><b>{summary.forecastCents===null || !summary.forecastComplete || review?.needsReview?'Уточнить':per(summary.forecastCents/100)}</b></span><ChevronRight size={17}/></button>
    </div>
    <div className="oa-date">
      <button onClick={()=>onNavigate('schedule')}><strong>Сдача дома</strong>{shift!==null && <span className={shift>0?'risk':''}>{shift===0?'В срок':(shift>0?'+':'')+shift+' дн. к плану'}</span>}<ChevronRight size={16}/></button>
      <button onClick={()=>onNavigate('schedule')}><span><small>Внутр. план</small>{day(last)}</span><span><small>{forecast.kind==='actual'?'Факт':forecast.kind==='observed'?'Готово к':'Прогноз'}</small>{forecast.end?day(forecast.end):'Уточнить'}</span><span><small>{contract?'Договор':'Цель'}</small>{day(project.targetDate)}</span></button>
      {contractDelay !== null && contractDelay > 0 && <small className="risk">Позже срока по договору на {contractDelay} дн.</small>}
      {forecast.unmappedWork.length>0 && <small>Прогноз неполный</small>}
    </div>
    <div className="oa-cash"><FundingBrief state={state} today={today} summary={summary} onOpen={calendar}/></div>
    {review && <details className="oa-tasks"><summary>Деньги объекта · {review.free===null?'уточнить остаток':review.free<0?'дефицит '+amount(-review.free):'свободно '+amount(review.free)}</summary>
      <button type="button" onClick={calendar}>Под обязательства · {amount(review.reserved)} <ChevronRight size={16}/></button>
      <small>Учитываются текущие платежи, суммы без дат и старт начатых работ. Ожидаемые поступления не добавляются.</small>
      <button type="button" onClick={calendar}>Платежи с датами · 7 дней {amount(review.seven)} · 14 дней {amount(summary.scheduled14Cents)} · 30 дней {amount(review.thirty)}</button>
      {summary.undatedExpenseCents>0 && <small className="risk">Без даты · {amount(summary.undatedExpenseCents)}</small>}
      <button type="button" onClick={()=>onNavigate('finance')}>Себестоимость к завершению · {amount(review.needsReview || !summary.forecastComplete ? null : summary.forecastCents)}</button>
      <small>Осталось затрат · {amount(review.remaining)}. Включая использование запасов, отдельно от платежей.</small>
      <small>Результат по договору · {amount(review.needsReview ? null : summary.forecastResultCents)}</small>
      {review.needsReview ? <small>Проверьте пересечения планов и счетов в финансах.</small> : !summary.forecastComplete && <small>{summary.costWarnings[0] || 'Нужна оценка оставшихся работ.'}</small>}
    </details>}
    <DecisionList state={state} result={summary.forecastResultCents} onNavigate={onNavigate}/>
    <div className="oa-tasks">
      <button onClick={()=>onNavigate('tasks')}><strong>Текущие задачи</strong><small>Открыто {tasks.length}{tasks.some(t=>isTaskOverdue(t,today)) && <span className="risk"> · Просрочено {tasks.filter(t=>isTaskOverdue(t,today)).length}</span>}</small><ChevronRight size={15}/></button>
      {tasks.slice(0,2).map(t=><button key={t.id} onClick={()=>onNavigate('tasks',t.id)}>
        {isTaskOverdue(t,today)?<CalendarRange size={19} color="var(--warning-text)"/>:<ListTodo size={19}/>}
        <span>{t.title}<small>{isTaskOverdue(t,today)?'Просрочено · ':''}{day(t.dueDate)}{t.assigneeName && ' · '+t.assigneeName}</small></span><ChevronRight size={15}/></button>)}
      {!tasks.length && <small>Все задачи закрыты или ещё не созданы</small>}
    </div>
    {detail && <Modal title="Стоимость квадратного метра" subtitle={area>0?'Площадь застройки · '+area.toLocaleString('ru-RU')+' м²':'Уточните площадь застройки в паспорте объекта'} onClose={()=>setDetail(false)}>
      <div className="oa-lines unit-costs"><strong>Смета · {money(total)}</strong>{area>0 && <p>{project.contractAreas?.source}</p>}<button type="button" className="button" onClick={()=>{setDetail(false);onNavigate('project','areas')}}>Площади объекта</button><p>Факт учитывает только суммы с подтверждённой приёмкой в расходах. Платёж без приёмки не учитывается.</p>
      {lines.map(l=><div key={l.id}>{l.name} · {money(l.plan)}<small>Смета за м² · {per(l.plan)}　Принято за м² · {per(actual(l.id))}</small></div>)}
      {!lines.length && <p>Разделы сметы не заполнены.</p>}
      <button className="button button--primary" onClick={()=>{setDetail(false);onNavigate('finance')}}>Открыть финансы</button></div></Modal>}
  </section>;
}
