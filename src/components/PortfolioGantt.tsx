import { Fragment, useState } from 'react';
import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';
import type { Group } from '../pages/PortfolioTasks';
import { workspacePath } from '../presentation/navigation';
import { formatDate } from '../presentation/formatting';
import { taskStatusLabel } from '../presentation/status-labels';
import { isTaskOverdue } from '../domain/tasks';
import './portfolio-gantt.css';

const day = 86400000;
function tick(ms:number,long:boolean){
  const key=dateKey(ms);
  return long ? key.slice(5,7)+'.'+key.slice(2,4) : key.slice(8)+'.'+key.slice(5,7);
}
const dateKey = (time:number)=>new Date(time).toISOString().slice(0,10);
const startDate = (task:Group['tasks'][number]) => {
  const ms=Date.parse(task.createdAt || '');
  return Number.isFinite(ms) ? dateKey(ms+3*3600000) : task.dueDate;
};
export function PortfolioGantt({groups,today}:{groups:Group[];today:string}) {
  const [expanded,setExpanded]=useState<string[]>([]);
  const [months,setMonths]=useState(0);
  const items=groups.map(group=>{
    const tasks=[...group.tasks].sort((a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999'));
    const current=tasks.filter(t=>t.status!=='canceled' && t.dueDate);
    const end=current.at(-1)?.dueDate;
    const start=current.map(startDate).sort()[0];
    return {group,tasks,start,end};
  });
  const dates=items.flatMap(i=>i.tasks.flatMap(t=>t.dueDate?[startDate(t),t.dueDate]:[])).filter(Boolean);
  dates.push(today);
  dates.sort();
  const from=Date.parse(months?today:dates[0]);
  const limit=new Date(from);
  limit.setUTCMonth(limit.getUTCMonth()+months);
  const to=months?limit.getTime():Math.max(from+day*6,Date.parse(dates[dates.length-1]));
  const percent=(ms:number)=>100*(ms-from)/(to-from+day);
  function track(start?:string,end?:string){
    const right=Date.parse(end||'');
    const left=Math.min(Date.parse(start||end||''),right);
    return <span className="pg-track">
      <i title="Сегодня" style={{left:percent(Date.parse(today))+'%'}} />
      {right>=from && left<=to && <b style={{left:Math.max(0,percent(left))+'%',right:Math.max(0,100-percent(right+day))+'%'}}/>}
    </span>;
  }
  const ids=items.filter(i=>i.tasks.length).map(i=>i.group.id);
  const openAll=ids.every(id=>expanded.includes(id));
  return <section className="pg" aria-label="Гант по задачам">
    <div className="pg-tools">
      <button className="text-button" disabled={!ids.length} onClick={()=>setExpanded(openAll?[]:ids)}>{openAll?'Свернуть все':'Раскрыть все'}</button>
      <select aria-label="Период диаграммы" value={months} onChange={e=>setMonths(Number(e.target.value))}>
        <option value="0">Весь период</option>{[1,3,6,12].map(m=><option key={m} value={m}>{m===12?'Год':m+' мес.'}</option>)}
      </select>
      <small>{formatDate(dateKey(from),true)} — {formatDate(dateKey(to),true)}</small>
    </div>
    <div className="pg-scroll">
      <div className="pg-row pg-axis"><span>Проект / задача</span><span>{Array.from({length:6},(_,i)=><small key={i}>{tick(from+Math.round((to-from)*i/6/day)*day,to-from>365*day)}</small>)}</span></div>
      {items.map(({group:g,tasks,start,end})=>{
        const open=expanded.includes(g.id);
        return <Fragment key={g.id}>
          <button type="button" className={'pg-row pg-head'+(g.brand?' pg-brand':'')} disabled={!tasks.length} aria-expanded={open}
            onClick={()=>setExpanded(open?expanded.filter(id=>id!==g.id):[...expanded,g.id])}>
            <span><ChevronRight size={16}/><span>{g.code} · {g.name} ({tasks.length})
              <small>{end?'До '+formatDate(end,true):tasks.length?'Без срока':'Нет задач'}</small></span></span>
            {track(start,end)}
          </button>
          {open && tasks.map(t=><Link className={'pg-row pg-task'+(isTaskOverdue(t,today)?' pg-late':g.brand?' pg-brand':'')} key={t.id}
            to={g.brand?'/brand-tasks?entity='+encodeURIComponent(t.id):workspacePath(g.id,'tasks',t.id)}>
            <span>{t.title}<small>{taskStatusLabel[t.status]} · {t.assigneeName||'Без ответственного'}</small>
              <small>{t.dueDate?'До '+formatDate(t.dueDate,true):'Без срока'}</small></span>
            {track(startDate(t),t.dueDate)}
          </Link>)}
        </Fragment>;
      })}
    </div>
    {!items.length && <p>Нет задач по выбранным условиям</p>}
  </section>;
}
