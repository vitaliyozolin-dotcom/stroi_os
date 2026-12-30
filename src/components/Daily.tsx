import { displayCode } from '../domain/task-coverage.js';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { CalendarRange, ChevronRight, Plus } from 'lucide-react';
import type { AppState, UserRole } from '../entities/index';
import { workspacePath, type PageId } from '../presentation/navigation';
import { isTaskClosed } from '../domain/index';
import { formatDate } from '../presentation/formatting';
import { Modal } from './Ui';
import { EntryHelp } from './EntryHelp';
import './daily.css';
import { supplyTiming } from '../domain/supply-timing';

type Row = [string,string,PageId,string?];
export function Daily({state,role,today,userId,actor,onNavigate}:{
  state:AppState;role:UserRole;today:string;userId?:string;actor:string;onNavigate:(p:PageId,id?:string)=>void
}){
  const [view,setView]=useState<'day'|'add'|'help'|null>(null);
  const redirect=useNavigate();
  if(role!=='management' && role!=='foreman') return null;
  const manager=role==='management';
  const project=displayCode(state.project)+' · '+state.project.name;
  const due:Row[]=[], gaps:Row[]=[], checks:Row[]=[];
  for(const t of state.tasks){
    if(isTaskClosed(t.status)) continue;
    const mine=!!userId && t.assigneeId===userId || !t.assigneeId && t.assigneeName===actor;
    if(!manager && !mine) continue;
    const label=mine?'Моя задача':t.assigneeName || 'Без исполнителя';
    if(t.dueDate && t.dueDate<=today) due.push([t.title,(t.dueDate<today?'Просрочено · '+formatDate(t.dueDate):'Сегодня')+' · '+label,'tasks',t.id]);
    if(!t.dueDate || !t.assigneeId) gaps.push([t.title,[!t.dueDate?'Укажите срок':'',!t.assigneeId?(t.assigneeName?.trim() ? 'Назначьте внутреннего ответственного · '+t.assigneeName : 'Уточните исполнителя'):''].filter(Boolean).join(' · '),'tasks',t.id]);
    if(manager && t.status==='review') checks.push([t.title,'Проверить результат задачи','tasks',t.id]);
  }
  for(const s of state.stages){
    if(!manager && (!userId || s.schedule?.reporterId!==userId)) continue;
    if(s.status==='accepted' || s.schedule?.kind==='summary') continue;
    if(s.status==='awaiting_inspection'){if(manager)checks.push([s.name,'Принять или вернуть этап','schedule',s.id]);continue}
    if(s.status==='blocked'||s.status==='rework') checks.push([s.name,s.status==='blocked'?'Проверить препятствие':'Требуется доработка','schedule',s.id]);
    else if(!s.actualStart && !s.actualEnd && !s.completedOn && !s.completionObservedOn && s.planStart && s.planStart<=today && (s.status==='ready'||s.status==='not_ready')) checks.push([s.name,'Уточнить старт · план '+formatDate(s.planStart),'schedule',s.id]);
    if(!s.planEnd) gaps.push([s.name,'Нет срока этапа','schedule',s.id]);
  }
  for(const x of state.procurement){
    if(['issued','accepted'].includes(x.status)||(!manager && x.owner!==actor))continue;
    const timing = supplyTiming(x,state.stages.find(s=>s.id===x.stageId));
    if(x.risk || timing || x.neededBy && x.neededBy<=today) checks.push([x.item,x.risk||timing||'Проверить поставку · '+formatDate(x.neededBy),'procurement',x.id]);
    if(!x.neededBy || !x.owner?.trim())gaps.push([x.item,[!x.neededBy?'Нет даты поставки':'',!x.owner?.trim()?'Нет ответственного':''].filter(Boolean).join(' · '),'procurement',x.id]);
  }
  const add:Row[]=[];
  if(manager)add.push(['Задача','Исполнитель, результат и срок','tasks','task']);
  add.push(['Результат работ','Выберите этап в ППР и зафиксируйте выполнение','schedule'],['Потребность','Материал, количество и дата поставки','procurement','supply'],['Документ','Договор, акт или счёт с файлом','project','document']);
  if(manager)add.push(['Оплата по счёту','Сначала найдите договорённость в календаре','finance','funding-calendar'],['Разовый расход','Если в системе ещё нет обязательства','finance','payment'],['Разовое поступление','Если нет связанной договорённости','finance','receipt']);
  function open(page:PageId,id?:string){
    setView(null);
    if(view==='add' && id && id!=='funding-calendar'){
      void redirect(workspacePath(state.project.id,page),{state:{quickEntry:id,project:state.project.id}});
    }else onNavigate(page,id);
  }
  const group=(title:string,items:Row[])=>items.length>0 && <section><h3>{title} · {items.length}</h3>{items.map(([name,detail,page,id],i)=><button type="button" key={page+id+i} onClick={()=>open(page,id)}><span>{name}<small>{detail}</small></span><ChevronRight size={17}/></button>)}</section>;
  return <>
    <div className="daily-bar"><button type="button" onClick={()=>setView('day')}><CalendarRange size={17}/>Сегодня · {due.length+checks.length}{gaps.length>0 && <small>Уточнить {gaps.length}</small>}</button><button type="button" onClick={()=>setView('add')}><Plus size={17}/>Добавить</button></div>
    {view==='help' && <EntryHelp role={role} current="overview" project={project} close={()=>setView(null)} go={onNavigate}/>}
    {(view==='day'||view==='add') && <Modal title={view==='day'?'Сегодня · '+formatDate(today):'Что добавить?'} subtitle={project} onClose={()=>setView(null)}>
      <div className="daily-list">{view==='add'?group('Действия',add):<>
        {group('Задачи на сегодня и просроченные',due)}
        {group('Проверить',checks)}
        {!checks.length && !due.length && <p>Срочных дел по этому списку нет.</p>}
        {group('Уточнить данные',gaps)}
      </>}<button type="button" className="text-button" onClick={()=>setView('help')}>Как внести данные</button></div>
    </Modal>}
  </>;
}
