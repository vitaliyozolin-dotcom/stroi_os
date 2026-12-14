import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { AppState } from '../entities/index';
import type { PageId } from '../presentation/navigation';
import { financeCalendarItems, validFinanceDueDate } from '../domain/finance-calendar';
import { isTaskClosed } from '../domain/index';
import { money } from '../presentation/formatting';
import './work-calendar.css';

type Row = {day:string; kind:'work'|'task'|'out'|'in'; title:string; note:string; cents?:number; open:()=>void};
const date=(key:string)=>new Date(key+'T12:00:00Z');
const label=(key:string)=>date(key).toLocaleDateString('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'});
const shift=(first:string,months:number)=>{
  const d=date(first);
  d.setUTCMonth(d.getUTCMonth()+months);
  return d.toISOString().slice(0,10);
};
const sum=(list:Row[])=>list.reduce((s,r)=>s+(r.kind==='out'?r.cents||0:0),0);
export function WorkCalendar({state,tasks,today,manager,openTask,go}:{
  state:AppState;tasks:AppState['tasks'];today:string;manager:boolean;openTask:(id:string)=>void;go:(p:PageId,id?:string)=>void
}){
  const cash=useMemo(()=>manager?financeCalendarItems(state,today).filter(i=>i.remaining>0&&!i.projectionEvent?.excluded):[],[state,today,manager]);
  const rows:Row[]=[];
  function add(row:Row){rows.push({...row,day:validFinanceDueDate(row.day)?row.day:''})}
  for(const s of state.stages){
    if(s.schedule?.kind==='summary')continue;
    const title=s.shortName||s.name;
    const open=()=>go('schedule',s.id);
    if(s.planStart)add({day:s.planStart,kind:'work',title,note:s.actualStart?'Старт по ППР · начато '+label(s.actualStart):'Старт по ППР',open});
    const done=s.actualEnd||s.completedOn;
    const status=s.status==='accepted'?'Принято':done?'Выполнено '+label(done):s.completionObservedOn?'Готовность заявлена':s.planEnd&&s.planEnd<today?'Проверить готовность':'Сдать этап';
    add({day:s.planEnd,kind:'work',title,note:'Срок по ППР · '+status,open});
  }
  for(const t of tasks){
    const stage=state.stages.find(s=>s.id===t.stageId);
    add({day:t.dueDate||'',kind:'task',title:t.title,note:[isTaskClosed(t.status)?'Закрыто':t.dueDate&&t.dueDate<today?'Просрочено':'Задача',stage?.shortName||stage?.name,t.assigneeName].filter(Boolean).join(' · '),open:()=>openTask(t.id)});
  }
  for(const i of cash){
    const out=i.kind==='expense';
    const plan=i.projectionEvent?.sourceType==='cash_plan';
    add({day:i.dueDate||'',kind:out?'out':'in',title:i.title,cents:Math.round(i.remaining*100),
      note:[out?(plan?'План финансирования':'К оплате'):'Ожидаем поступление',i.dueDate&&i.dueDate<today?'Срок прошёл':'',i.counterparty].filter(Boolean).join(' · '),
      open:()=>go('finance','funding-calendar')});
  }
  const [first,setFirst]=useState(today.slice(0,7)+'-01');
  const [pick,setPick]=useState('');
  function show(key:string,select=false){setFirst(key.slice(0,7)+'-01');setPick(select?key:'')}
  const next=shift(first,1);
  const days=Array.from({length:Math.round((+date(next)- +date(first))/86400000)},(_,i)=>first.slice(0,8)+String(i+1).padStart(2,'0'));
  const groups=new Map<string,Row[]>();
  for(const r of rows){const list=groups.get(r.day)||[];list.push(r);groups.set(r.day,list)}
  const shown=days.filter(day=>(!pick||day===pick)&&groups.has(day));
  const end=pick||days[days.length-1];
  const due=rows.filter(r=>r.day&&r.day<=end&&r.kind==='out');
  const prior=due.filter(r=>r.day<(pick||first)).sort((a,b)=>a.day.localeCompare(b.day));
  const period=due.filter(r=>r.day>=(pick||first));
  const upcoming=rows.filter(r=>r.kind==='out'&&r.day>=today).map(r=>r.day).sort()[0];
  const undated=groups.get('')||[];
  const render=(r:Row,i:number)=><button type="button" className="wc-row" key={i} onClick={r.open}>
    <i className={'wc-'+r.kind}/><span>{r.title}<small>{r.note}</small></span>
    {r.cents!==undefined&&<b>{r.kind==='in'?'+':''}{money(r.cents/100)}</b>}<ChevronRight size={15}/>
  </button>;
  return <section className="wc" aria-label="Календарь работ и платежей">
    <div className="wc-head">
      <button type="button" aria-label="Предыдущий месяц" onClick={()=>show(shift(first,-1))}><ChevronLeft size={18}/></button>
      <strong>{date(first).toLocaleDateString('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'}).replace(' г.','')}</strong>
      <button type="button" aria-label="Следующий месяц" onClick={()=>show(next)}><ChevronRight size={18}/></button>
      <button type="button" onClick={()=>show(today,true)}>Сегодня</button>
    </div>
    <div className="wc-grid">
      {['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(d=><small key={d}>{d}</small>)}
      {days.map((day,i)=>{
        const list=groups.get(day)||[];
        return <button type="button" key={day} style={i===0?{gridColumn:(date(first).getUTCDay()+6)%7+1}:undefined}
          aria-label={label(day)+' · событий '+list.length} aria-pressed={pick===day} aria-current={day===today?'date':undefined}
          onClick={()=>setPick(pick===day?'':day)}>{i+1}<span>
          {['work','task','out','in'].map(k=>list.some(r=>r.kind===k)?<i key={k} className={'wc-'+k}/>:null)}
        </span></button>
      })}
    </div>
    <div className="wc-key"><i className="wc-work"/>ППР <i className="wc-task"/>Задачи {manager&&<><i className="wc-out"/>Расходы <i className="wc-in"/>Приход</>}</div>
    {manager&&<div className="wc-cash">
      <small>Нужно {pick?'на '+label(pick):'за месяц'} · остаток по плану</small>
      <strong>{period.length?money(sum(period)/100):'Нет сумм на период'}</strong>
      <small>Всего к {label(end)} с учётом предыдущих дат · {due.length?money(sum(due)/100):'нет сумм'}</small>
      {upcoming&&<button type="button" onClick={()=>show(upcoming,true)}>Ближайший расход · {label(upcoming)}{upcoming.slice(0,4)!==first.slice(0,4)?' '+upcoming.slice(0,4):''} · {money(sum(groups.get(upcoming)||[])/100)} <ChevronRight size={14}/></button>}
    </div>}
    {manager&&<small>Учтены расходы с датой. Остаток на счетах и поступления не вычитаются.</small>}
    {prior.length>0&&<details><summary>Предыдущие даты · {money(sum(prior)/100)}</summary>{prior.map((r,i)=>render({...r,note:label(r.day)+' '+r.day.slice(0,4)+' · '+r.note},i))}</details>}
    {pick&&<button type="button" className="wc-all" onClick={()=>setPick('')}>Показать весь месяц</button>}
    {!shown.length&&<p>{pick?label(pick):'В этом месяце'} · нет событий</p>}
    {shown.map(day=><div key={day} className="wc-group">
      <strong>{label(day)}{day===today?' · Сегодня':''}</strong>
      {(groups.get(day)||[]).map(render)}
    </div>)}
    {undated.length>0&&<details><summary>Без даты · {undated.length}</summary>{undated.map(render)}</details>}
  </section>
}
