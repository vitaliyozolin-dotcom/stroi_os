import { useState } from 'react';
import { ArrowUpRight, CalendarRange, ChevronDown, ChevronRight, ListTodo } from 'lucide-react';
import type { AppState } from '../entities/index';
import type { PageId } from '../presentation/navigation';
import { projectDisplayName } from '../domain/project-naming.js';
import { automaticSchedule } from '../domain/construction/automatic-schedule.js';
import { financeCalendarItems } from '../domain/finance-calendar';
import { effectiveBudgetLines } from '../domain/finance-totals.js';
import { isTaskClosed, isTaskOverdue } from '../domain/index';
import { overviewRoute } from '../domain/overview-route';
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
  const planned = stages.find(s=>s.schedule?.kind!=='summary' && s.status!=='accepted' && !s.actualEnd && !s.completedOn && s.planStart && s.planStart<=today && s.planEnd && s.planEnd>=today);
  const work = route.current?.kind==='work' || route.message ? undefined : planned;
  const focus = route.current ?? route.next;
  const area = project.unknownFields?.includes('area') ? 0 : project.area;
  const lines = effectiveBudgetLines(state);
  const total = lines.reduce((sum,l)=>sum+l.plan,0);
  // Only explicit acceptance or an accepted record counts. A transfer alone may be an advance.
  const entries = state.financeEntries.filter(e=>e.kind==='expense');
  const actual = (id?:string) => entries.reduce((sum,e)=>sum+(id && e.budgetLineId!==id ? 0 :
    e.acceptedAmount ?? (e.status==='accepted' ? e.amount : 0)),0);
  const per = (sum:number) => area>0 && sum>0 ? money(Math.round(sum/area)) : 'Нет данных';
  const tasks = state.tasks.filter(t=>!isTaskClosed(t.status)).sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999'));
  const due = financeCalendarItems(state,today).filter(i=>i.kind==='expense' && i.remaining>0 && !i.projectionEvent?.excluded);
  const plans = due.filter(i=>i.projectionEvent?.sourceType==='cash_plan' &&
    state.treasury?.cashPlans?.some(p=>p.id===i.projectionEvent?.sourceId && p.dateRule?.kind==='stage_start'));
  const next = plans.find(i=>i.dueDate && i.dueDate>=today);
  const late = plans.filter(i=>i.group==='overdue');
  const payment = due.find(i=>i.entry && i.dueDate);
  const forecast = automaticSchedule(state,today);
  const last = stages.map(s=>s.planEnd).filter(Boolean).sort().pop();
  const calendar = ()=>onNavigate('finance','funding-calendar');
  return <section className="oa" aria-label="Сводка проекта">
    <div className="oa-cover">
      <button onClick={onOpenProjects}>{project.code}{area>0 && ' · '+area+' м²'} <ChevronDown size={16}/></button>
      <button onClick={()=>onNavigate('project')} className="oa-name">{projectDisplayName(project)}</button>
      <button onClick={()=>onNavigate('schedule')}>{work ? (work.shortName||work.name)+' по плану · до '+day(work.planEnd) :
        route.message || focus?.title || 'График работ'} <ChevronRight size={16}/></button>
    </div>
    <div className="oa-unit">
      {work && route.current?.kind==='milestone' && <button onClick={()=>onNavigate('project')}>Этап 0 · {route.current.title}<ChevronRight size={16}/></button>}
      <button onClick={()=>onNavigate('schedule')}><span className="oa-dot"/>{work ? (work.actualStart ? 'Начало отмечено · '+day(work.actualStart) : 'Старт этапа не подтверждён') :
        route.current?.kind==='work' ? stageStatusLabel[route.current.status as keyof typeof stageStatusLabel] : focus?.status || 'Открыть график'}<ChevronRight size={16}/></button>
      <button className="oa-split" onClick={()=>setDetail(true)}><span><small>Смета за м²</small><b>{per(total)}</b></span>
        <span><small>Принято за м²</small><b>{per(actual())}</b></span><ChevronRight size={17}/></button>
    </div>
    <div className="oa-cash">
      <button onClick={calendar}><span><small>{next ? 'Нужно к старту · '+day(next.dueDate) : 'Платёжный календарь'}</small>
        {next && <b>{money(next.remaining)}</b>}{next?.title.replace(/^К старту · /,'') || 'Нет будущих сумм по этапам'}</span><ArrowUpRight size={21}/></button>
      <button onClick={calendar}>{payment ? (payment.group==='overdue'?'Просрочено':'Платёж')+' · '+day(payment.dueDate)+' · '+money(payment.remaining)+' · '+payment.title : 'Ближайший платёж не подтверждён'}</button>
      {late.length>0 && <button onClick={calendar}>{late[0].title.replace(' · весь бюджет до сверки ', ' · сверить ')}{late.length>1?' и ещё '+(late.length-1):''}</button>}
    </div>
    <div className="oa-tasks">
      <button onClick={()=>onNavigate('tasks')}><strong>Текущие задачи</strong><small>Открыто {tasks.length}</small><ChevronRight size={15}/></button>
      {tasks.slice(0,2).map(t=><button key={t.id} onClick={()=>onNavigate('tasks',t.id)}>
        {isTaskOverdue(t,today)?<CalendarRange size={19} color="var(--warning-text)"/>:<ListTodo size={19}/>}
        <span>{t.title}<small>{isTaskOverdue(t,today)?'Просрочено · ':''}{day(t.dueDate)}{t.assigneeName && ' · '+t.assigneeName}</small></span><ChevronRight size={15}/></button>)}
      {!tasks.length && <small>Все задачи закрыты или ещё не созданы</small>}
    </div>
    <div className="oa-date"><button onClick={()=>onNavigate('schedule')}><strong>Сдача дома</strong>ППР <ChevronRight size={16}/></button>
      <button onClick={()=>onNavigate('schedule')}>План · {day(last)}<span>{forecast.kind==='actual'?'Факт':'Прогноз'} · {forecast.end?day(forecast.end):'уточнить'}</span></button>
      {project.targetDate && <small>Целевой срок · {day(project.targetDate)}</small>}</div>
    {detail && <Modal title="Стоимость квадратного метра" subtitle={area>0?'Площадь дома · '+area+' м²':'Укажите площадь в карточке проекта'} onClose={()=>setDetail(false)}>
      <div className="oa-lines unit-costs"><strong>Смета · {money(total)}</strong><p>Факт учитывает только суммы с подтверждённой приёмкой в расходах. Платёж без приёмки не учитывается.</p>
      {lines.map(l=><div key={l.id}>{l.name} · {money(l.plan)}<small>Смета за м² · {per(l.plan)}　Принято за м² · {per(actual(l.id))}</small></div>)}
      {!lines.length && <p>Разделы сметы не заполнены.</p>}
      <button className="button button--primary" onClick={()=>{setDetail(false);onNavigate('finance')}}>Открыть финансы</button></div></Modal>}
  </section>;
}
