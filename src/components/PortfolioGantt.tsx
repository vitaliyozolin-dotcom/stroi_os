import { Fragment, useState } from 'react';
import { Link } from 'react-router';
import { ChevronRight, FolderKanban } from 'lucide-react';
import type { Group } from '../pages/PortfolioTasks';
import { workspacePath } from '../presentation/navigation';
import { formatDate } from '../presentation/formatting';
import { taskPriorityLabel, taskStatusLabel } from '../presentation/status-labels';
import { taskColumn } from '../presentation/task-board';
import { isTaskOverdue } from '../domain/tasks';
import './portfolio-gantt.css';

const day = 86400000;
const dateKey = (time:number)=>new Date(time).toISOString().slice(0,10);
const created = (task:Group['tasks'][number]) => {
  const ms=Date.parse(task.createdAt || '');
  return Number.isFinite(ms) ? dateKey(ms+3*3600000) : '';
};
const startDate=(t:Group['tasks'][number])=>created(t)||t.dueDate;
const empty={person:'',priority:'',due:'',created:'',status:''};
function afterMonths(today:string,count:number){
  const date=new Date(today);
  const number=date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth()+count,1);
  const last=new Date(date);
  last.setUTCMonth(last.getUTCMonth()+1,0);
  return date.setUTCDate(Math.min(number,last.getUTCDate()));
}
type Props={groups:Group[];catalog:Group[];project:string;selectProject:(id:string)=>void;today:string};
export function PortfolioGantt({groups,catalog,project,selectProject,today}:Props) {
  const [expanded,setExpanded]=useState<string[]>([]);
  const [months,setMonths]=useState(3);
  const [first,setFirst]=useState(today);
  const [last,setLast]=useState(dateKey(afterMonths(today,3)));
  const [filters,setFilters]=useState(empty);
  const people=Array.from(new Set(catalog.flatMap(g=>g.tasks.map(t=>t.assigneeName||'Без ответственного')))).sort();
  const field=(key:keyof typeof empty)=>({value:filters[key],onChange:(e:{target:{value:string}})=>setFilters({...filters,[key]:e.target.value})});
  const items=groups.map(group=>{
    const tasks=group.tasks.filter(t=>
      (!filters.person||filters.person===(t.assigneeName||'Без ответственного')) &&
      (!filters.priority||filters.priority===(t.priority||'normal')) &&
      (!filters.status||filters.status===taskColumn(t.status)) &&
      (!filters.due||filters.due===t.dueDate) && (!filters.created||filters.created===created(t))
    ).sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999'));
    const current=(catalog.find(g=>g.id===group.id) || group).tasks.filter(t=>t.status!=='canceled' && t.dueDate);
    const end=current.map(t=>t.dueDate).sort().at(-1);
    const start=current.map(startDate).sort()[0];
    return {group,tasks,start,end};
  }).filter(i=>i.tasks.length||!Object.values(filters).some(Boolean));
  const dates=items.flatMap(i=>i.tasks.flatMap(t=>t.dueDate?[startDate(t),t.dueDate]:[])).filter(Boolean);
  dates.push(today);
  dates.sort();
  const custom=months===-1;
  const valid=!custom || (!!first && !!last && first<=last);
  const from=Date.parse(custom&&valid?first:months===0?dates[0]:today);
  const to=custom&&valid?Date.parse(last):months===0?Date.parse(dates[dates.length-1]):afterMonths(today,Math.max(months,1));
  const days=Math.round((to-from)/day)+1;
  const percent=(ms:number)=>100*(ms-from)/(days*day);
  const now=percent(Date.parse(today));
  const marker=now>=0 && now<100;
  const count=Math.min(8,days);
  function track(start?:string,end?:string){
    const right=Date.parse(end||'');
    const left=Math.min(Date.parse(start||end||''),right);
    const visible=right>=from && left<=to;
    const pos=Math.max(0,percent(left));
    const label=end?'До '+formatDate(end, !visible && end.slice(0,4)!==today.slice(0,4)):'Без срока';
    return <span className="pg-track">
      {marker && <i style={{left:now+'%'}}/>}
      {visible && <b style={{left:pos+'%',right:Math.max(0,100-percent(right+day))+'%'}}/>}
      <small style={{left:visible?'min('+pos+'%, max(0px, 100% - 88px))':0}}>
        {right<from?'← ':''}{label}{left>to?' →':''}
      </small>
    </span>;
  }
  const ids=items.filter(i=>i.tasks.length).map(i=>i.group.id);
  const openAll=ids.every(id=>expanded.includes(id));
  return <section className="pg" aria-label="Гант по задачам">
    <div className="pg-filters">
      <label>Ответственный<select {...field('person')}><option value="">Все</option>{people.map(p=><option key={p}>{p}</option>)}</select></label>
      <label>Приоритет<select {...field('priority')}><option value="">Любой</option>{Object.entries(taskPriorityLabel).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
      <label>Проект<select value={project} onChange={e=>selectProject(e.target.value)}>
        <option value="">Все проекты</option><option value="brand">Все общие задачи</option>
        {catalog.map(g=><option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}
      </select></label>
      <label>Дедлайн<input type="date" {...field('due')}/></label>
      <label>Поставлена<input type="date" {...field('created')}/></label>
      <label>Статус<select {...field('status')}><option value="">Все статусы</option>{Object.entries(taskStatusLabel).filter(([v])=>v!=='waiting').map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
      <button className="text-button" onClick={()=>{setFilters(empty);selectProject('')}}>Сбросить фильтры</button>
    </div>
    <div className="pg-frame">
      <div className="pg-tools">
        <span>Диаграмма Ганта. <strong>Проект</strong> — общая строка, <strong>задачи</strong> — от даты создания до дедлайна.</span>
        <div className="pg-periods">{[1,3,6,12,-1,0].map((m,i)=><button key={m} aria-pressed={months===m} onClick={()=>setMonths(m)}>{['1 мес.','3 мес.','6 мес.','1 год','Свой','Весь период'][i]}</button>)}</div>
        <button className="text-button" disabled={!ids.length} onClick={()=>setExpanded(openAll?[]:ids)}>{openAll?'Свернуть все':'Раскрыть все'}</button>
        {custom?<div className="pg-range"><input type="date" aria-label="Начало периода" value={first} onChange={e=>setFirst(e.target.value)}/><input type="date" aria-label="Конец периода" value={last} onChange={e=>setLast(e.target.value)}/></div>:
          <span>{formatDate(dateKey(from),true)} — {formatDate(dateKey(to),true)}</span>}
      </div>
      {!valid?<p role="alert">Укажите начало и конец периода в хронологическом порядке.</p>:<div className="pg-scroll">
        <div className="pg-row pg-axis"><span>Проект / задача</span><span className="pg-scale">
          {Array.from({length:count},(_,i)=>{const shift=Math.round(days*i/count);return <small key={i} style={{left:100*shift/days+'%'}}>{formatDate(dateKey(from+shift*day))}</small>})}
          {marker && <em style={{left:now+'%',transform:now>75?'translateX(-100%)':undefined}}>Сегодня</em>}
        </span></div>
        {items.map(({group:g,tasks,start,end})=>{
          const open=expanded.includes(g.id);
          return <Fragment key={g.id}>
            <button type="button" className={'pg-row pg-head'+(g.brand?' pg-brand':'')} disabled={!tasks.length} aria-expanded={open}
              title={g.name+(end?' · До '+formatDate(end,true):'')} onClick={()=>setExpanded(open?expanded.filter(id=>id!==g.id):[...expanded,g.id])}>
              <span><ChevronRight size={14}/><FolderKanban size={16}/><strong>{g.code} · {g.name}</strong><u>{tasks.length}</u></span>
              {tasks.length?track(start,end):<span className="pg-empty">Нет задач</span>}
            </button>
            {open && tasks.map(t=><Link className={'pg-row pg-task'+(isTaskOverdue(t,today)?' pg-late':g.brand?' pg-brand':'')} key={t.id}
              to={g.brand?'/brand-tasks?entity='+encodeURIComponent(t.id):workspacePath(g.id,'tasks',t.id)}>
              <span>{t.title}<small>{taskStatusLabel[t.status]} · {t.assigneeName||'Без ответственного'}{t.dueDate?' · '+formatDate(t.dueDate,true):''}</small></span>
              {track(startDate(t),t.dueDate)}
            </Link>)}
          </Fragment>;
        })}
        {!items.length && <p>Нет задач по выбранным условиям</p>}
      </div>}
    </div>
  </section>;
}
