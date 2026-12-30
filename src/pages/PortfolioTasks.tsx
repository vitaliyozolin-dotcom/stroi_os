import { PortfolioGantt } from '../components/PortfolioGantt';
import { requestApi } from '../infrastructure/api-http';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { ProjectTask } from '../entities/index';
import { useScheduleToday } from '../components/ProjectScheduleDates';
import { formatDate } from '../presentation/formatting';
import { workspacePath } from '../presentation/navigation';
import { taskStatusLabel } from '../presentation/status-labels';
import { TaskCoverage } from '../components/TaskCoverage';
import { TaskBoard } from '../components/TaskBoard';
import type { Coverage } from '../domain/task-coverage.js';
import { Modal, Field } from '../components/Ui';
import { taskColumn } from '../presentation/task-board';
import { isTaskOverdue } from '../domain/tasks';
import '../components/task-kanban.css';

type Row = {priority?:ProjectTask["priority"]; createdAt?:string; mine?:boolean; directionId?:number; assigneeId?:string} & Pick<ProjectTask, 'id' | 'title' | 'status' | 'dueDate' | 'assigneeName' | 'updatedAt'>;
export type Group = { coverage?:Coverage[]; brand?: boolean; id: string; name: string; code: string; canCreate: boolean; tasks: Row[] };
export function PortfolioTasks({ revision }: { revision?: string }) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [query,setQuery]=useSearchParams();
  const view=query.get('view') || 'board';
  const [project, setProject] = useState('');
  const [scope,setScope]=useState('all');
  const [chooser,setChooser]=useState(false);
  const [adding,setAdding]=useState(false);
  const [name,setName]=useState('');
  const [busy,setBusy]=useState(false);
  const [problem,setProblem]=useState('');
  async function addDirection(){
    if(!name.trim() || busy) return;
    setBusy(true);
    try {
      const result=await requestApi('/api/workspace/brand-tasks',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'direction',name})});
      const data=await result.json();
      if(!result.ok) {setProblem(data.error||'Проверьте название');return;}
      setAdding(false);setName('');setProject('area:'+data.id);setScope('all');setReload(n=>n+1);
    } catch {setProblem('Проверьте соединение и список направлений.');}
    finally {setBusy(false);}
  }
  const [reload, setReload] = useState(0);
  const navigate = useNavigate();
  const today = useScheduleToday();
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const response = await requestApi('/api/workspace/tasks', { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw Error();
        const body = await response.json();
        if (!controller.signal.aborted) {
          const brand:Row[]=body.brand || [];
          const areas:{id:number;name:string}[]=[{id:0,name:'Без проекта'},...(body.directions||[])];
          const shared=areas.map(d=>({
            brand:true,id:'area:'+d.id,name:d.name,code:d.id?'О-'+String(d.id).padStart(3,'0'):'ИКИОМА',
            canCreate:!!body.canBrand,
            tasks:brand.filter(t=>(t.directionId||0)===d.id).map(t=>({...t,mine:t.assigneeId===body.viewerId}))
          })).filter(g=>g.canCreate || g.tasks.length);
          setGroups([...body.projects,...shared]); setReady(true);setError('');
        }
      } catch { if (!controller.signal.aborted) { setGroups([]); setError('Не удалось загрузить задачи проектов.'); } }
    }
    void read();
    window.addEventListener('focus', read);
    return () => { controller.abort(); window.removeEventListener('focus', read); };
  }, [reload, revision]);
  const selected=groups.find(g=>g.id===project);
  const displayed=groups.filter(g=>!project || g.id===project || (project==='brand' && g.brand));
  const options=[['all','Все задачи'],['mine','Мои'],['today','Сегодня'],['late','Просрочено'],['active','В работе'],['done','Выполнено'],['archive','Архив']];
  const match=(t:Row,key:string)=>{
    const open=t.status!=='done' && t.status!=='canceled';
    switch(key){
      case 'mine':return t.mine;
      case 'today':return open && !!t.dueDate && t.dueDate<=today;
      case 'late':return isTaskOverdue(t,today);
      case 'active':return taskColumn(t.status)==='in_progress';
      case 'done':return t.status==='done';
      case 'archive':return t.status==='canceled';
      default:return true;
    }
  };
  const all = displayed.flatMap(group => group.tasks.map(task => ({ group, task })))
    .sort((a,b) => (a.task.dueDate || '9999').localeCompare(b.task.dueDate || '9999'));
  const rows=all.filter(r=>match(r.task,scope));
  const underway=rows.filter(r=>taskColumn(r.task.status)==='in_progress');
  const destinations=displayed.filter(g=>g.canCreate);
  function create(g:Group){
    if(g.brand) navigate('/brand-tasks?new='+g.id.slice(5));
    else navigate(workspacePath(g.id,'tasks'),{state:{createTask:true}});
  }
  const [drag, setDrag] = useState<typeof rows[number] | null>(null);
  const card = ({group, task}: typeof rows[number]) => <Link className={'task-kanban__card' + (group.brand?' brand-card':'')+(task.status==='done'?' is-complete':'') + (isTaskOverdue(task,today) ? ' is-overdue' : '')}
    key={JSON.stringify([group.id,task.id])} to={group.brand ? '/brand-tasks?entity=' + encodeURIComponent(task.id) : workspacePath(group.id, 'tasks', task.id)}
    draggable={!group.brand} onDragStart={event => {if (group.brand) return event.preventDefault(); event.dataTransfer.setData('text/plain',task.id); setDrag({group,task});}} onDragEnd={() => setDrag(null)}>
    <strong>{task.title}</strong><small>{group.name} · {group.code}</small><small>{taskStatusLabel[task.status]} · {task.assigneeName || 'Без ответственного'}</small>
    <span className="task-kanban__date">{isTaskOverdue(task,today) ? 'Просрочено · ' : ''}{task.dueDate === today ? 'Сегодня' : task.dueDate ? formatDate(task.dueDate,true) : 'Указать срок'}</span>
  </Link>;
  return <section className="panel workspace-catalog task-hub"><header><div><h1>Все задачи</h1><Link className="text-button" to="/brand-tasks">Общие задачи ИКИОМА</Link></div>
    <div className="hub-views">{[['list','Список'],['board','Канбан'],['gantt','Гант']].map(([key,title])=>
      <button key={key} className="button button--secondary" aria-pressed={view===key} onClick={()=>setQuery(prev=>{prev.set('view',key);return prev},{replace:true})}>{title}</button>)}</div></header>
    <div className="catalog-actions">
      {view!=='gantt' && <select aria-label="Проект или направление"  value={project} onChange={e=>{setProject(e.target.value);setScope('all')}}>
        <option value="">Все проекты и направления</option>
        {groups.some(g=>g.brand) && <option value="brand">Все общие задачи</option>}
        {groups.map(g=><option key={g.id} value={g.id}>{g.code} · {g.name} ({g.tasks.length})</option>)}
      </select>}
      {destinations.length>0 && <button className="button button--primary" onClick={()=>selected?.canCreate?create(selected):setChooser(true)}>Новая задача</button>}
      {groups.some(g=>g.brand&&g.canCreate) && <button className="text-button" onClick={()=>{setProblem('');setAdding(true)}}>+ Направление</button>}
    </div>
    {chooser && <Modal title="Куда добавить задачу" onClose={()=>setChooser(false)}>
      <div className="modal-form">{destinations.map(g=><button type="button" className="button button--secondary" key={g.id} onClick={()=>create(g)}>{g.code} · {g.name}</button>)}</div>
    </Modal>}
    {adding && <Modal title="Новое направление" onClose={()=>{if(!busy)setAdding(false)}}>
      <form className="modal-form" onSubmit={e=>{e.preventDefault();void addDirection()}}>
        <Field label="Название направления"><input value={name} onChange={e=>setName(e.target.value)} required maxLength={60}/></Field>
        {problem && <p role="alert">{problem}</p>}
        <button className="button button--primary" disabled={busy||!name.trim()}>Добавить направление</button>
      </form>
    </Modal>}
    <div className={"task-scopes"+(view==='gantt'?' pg-counts':'')}>{options.map(([key,label])=><button key={key} data-kind={key} aria-pressed={scope===key} onClick={()=>setScope(key)}>{label} · {all.filter(r=>match(r.task,key)).length}</button>)}</div>
    {scope==='today' && <p>Открытые задачи со сроком сегодня и все просроченные</p>}
    {view!=='gantt' && displayed.map(g=>g.coverage && <TaskCoverage key={g.id} label={g.code+' · '+g.name} projectId={g.id} stages={g.coverage}/>)}
    {view!=='gantt' && underway.length>0 && <div className="task-focus"><strong>Сейчас в работе</strong>
      {underway.map(({group:g,task:t})=><Link key={g.id+':'+t.id} to={g.brand?'/brand-tasks?entity='+encodeURIComponent(t.id):workspacePath(g.id,'tasks',t.id)}>
        {g.name} · {t.title}<small>{t.assigneeName||'Без ответственного'} · {t.dueDate?formatDate(t.dueDate,true):'Без срока'}</small>
      </Link>)}
    </div>}
    {error ? <p role="alert">{error} <button onClick={() => setReload(n => n+1)}>Повторить</button></p> : !ready ? <p>Загружаем задачи…</p> : view==='gantt' ?
      <PortfolioGantt today={today} catalog={groups} project={project} selectProject={id=>{setProject(id);setScope('all')}} groups={displayed.map(g=>({...g,tasks:g.tasks.filter(t=>match(t,scope))})).filter(g=>scope==='all'||g.tasks.length)} />
      : !rows.length ? <p>Нет задач по выбранным условиям</p> : view==='board' && scope!=='archive' ?
      <TaskBoard key={project+scope} count={status=>rows.filter(r=>taskColumn(r.task.status)===status).length}>{status => {
        const items = rows.filter(r => taskColumn(r.task.status) === status);
        return <section key={status} className={'task-kanban__column task-kanban__column--'+status} onDragOver={e => e.preventDefault()} onDrop={e => {
          e.preventDefault(); if (drag && taskColumn(drag.task.status) !== status) navigate(workspacePath(drag.group.id,'tasks',drag.task.id), {state:{moveTask:status, observed:drag.task.updatedAt}});
          setDrag(null);
        }}><header><h3>{taskStatusLabel[status]}</h3><span>{items.length}</span></header>{items.map(card)}</section>;
      }}</TaskBoard> : <div className="portfolio-list">{rows.map(card)}</div>}
  </section>;
}
