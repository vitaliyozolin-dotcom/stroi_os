import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { Check, ChevronRight, ClipboardList, Kanban, Pencil, Plus, Search } from 'lucide-react';
import { EntryCheck, normalized } from '../components/EntryCheck';
import { Field, Modal, SectionHeader, StatusBadge } from '../components/Ui';
import { useScheduleToday } from '../components/ProjectScheduleDates';
import { TaskKanban } from '../components/TaskKanban';
import { isTaskClosed, isTaskOverdue } from '../domain/tasks';
import type { ProjectTask, TaskPriority, TaskStatus } from '../entities/index';
import { requestApi } from '../infrastructure/api-http';
import { formatDate, formatDateTime } from '../presentation/formatting';
import { taskPriorityLabel, taskStatusLabel } from '../presentation/status-labels';
import './brand-tasks.css';

type Task = ProjectTask & { directionId?:number; revision: number };
type Directory = { directions: {id:number;name:string}[]; viewerId: string; canManage: boolean; tasks: Task[]; users: { id: string; name: string }[] };
type Draft = Pick<Task, 'directionId' | 'id' | 'revision' | 'title' | 'description' | 'priority' | 'assigneeId' | 'dueDate'>;
const endpoint = '/api/workspace/brand-tasks';
const rank = { critical: 0, high: 1, normal: 2, low: 3 };
const filters = { all: 'Все', mine: 'Мои', pending: 'Активные', today:'Сегодня', overdue: 'Просроченные', unassigned: 'Без ответственного', done: 'Выполненные' };
const newDraft = (task?: Task): Draft => ({
  directionId:task?.directionId ?? 0, id: task?.id ?? crypto.randomUUID(), revision: task?.revision ?? 0, title: task?.title ?? '',
  description: task?.description ?? '', priority: task?.priority ?? 'normal',
  assigneeId: task?.assigneeId ?? '', dueDate: task?.dueDate ?? '',
});
const due = (task: Task) => task.dueDate ? formatDate(task.dueDate, true) : 'Без срока';

export default function BrandTasks() {
  const [params, setParams] = useSearchParams();
  const id = params.get('entity');
  const today = useScheduleToday();
  const [data, setData] = useState<Directory>();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [scope, setScope] = useState<keyof typeof filters>('all');
  const [search, setSearch] = useState('');
  const [board, setBoard] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [loadError, setLoadError] = useState('');
  const [conflict, setConflict] = useState(false);
  const pending = useRef(false);
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    if (pending.current) return;
    const seq = ++generation.current;
    try {
      const response = await requestApi(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      const result = await response.json();
      if (seq !== generation.current) return;
      if (!response.ok) {
        if ([401,403].includes(response.status)) { setData(undefined); setDraft(null); setNote(''); }
        throw Error();
      }
      setData(result);
      setLoadError('');
    } catch {
      if (seq === generation.current) setLoadError('Не удалось обновить общие задачи.');
    }
  }, []);
  useEffect(() => {
    void refresh();
    const update = () => { if (!document.hidden) void refresh(); };
    window.addEventListener('focus', update);
    window.addEventListener('online', update);
    const timer = window.setInterval(update, 45000);
    return () => {
      generation.current++;
      window.removeEventListener('focus', update);
      window.removeEventListener('online', update);
      window.clearInterval(timer);
    };
  }, [refresh]);
  useEffect(() => { setNote(''); setProblem(''); setConflict(false); setDraft(null); }, [id]);

  const [direction,setDirection]=useState('');
  useEffect(()=>{
    if (data?.canManage && params.has('new') && !id) {
      const value=Number(params.get('new'));
      setDraft({...newDraft(),directionId:data.directions.some(d=>d.id===value)?value:0});
      setParams({}, {replace:true});
    }
  },[params,data?.canManage,id]);
  function open(taskId?: string) {
    if (pending.current) return;
    setParams(taskId ? { entity: taskId } : {}, { replace: !taskId, preventScrollReset: true });
  }
  async function submit(command: object) {
    if (pending.current) return;
    pending.current = true;
    generation.current++;
    setBusy(true); setProblem(''); setConflict(false);
    try {
      const response = await requestApi(endpoint, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(command), signal: AbortSignal.timeout(20000),
      });
      const result = await response.json();
      if (!response.ok) {
        setProblem(result.error && /[а-я]/i.test(result.error) ? result.error : 'Не удалось сохранить задачу.');
        setConflict([404,409].includes(response.status));
        if ([401,403].includes(response.status)) { setData(undefined); setDraft(null); setLoadError('Проверьте доступ к общим задачам.'); }
        return;
      }
      const updated: Task = result.task;
      setData(current => current && { ...current, tasks: [updated, ...current.tasks.filter(t => t.id !== updated.id)] });
      if (draft && !draft.revision) { setScope('all'); setSearch(''); setDirection(''); }
      setDraft(null);
      if ('text' in command) setNote('');
      setLoadError('');
    } catch {
      setProblem('Сервер не подтвердил сохранение. Проверьте соединение и обновите список.');
      setConflict(true);
    } finally { pending.current = false; setBusy(false); }
  }
  const reset = () => {
    if (pending.current) return;
    setDraft(null); setProblem(''); setConflict(false);
  };
  const error = problem && <p className="danger-text" role="alert">{problem} {conflict &&
    <button className="text-button" type="button" onClick={() => { reset(); void refresh(); }}>Обновить список</button>}</p>;
  const retry = loadError && <p className="task-empty" role="alert">{loadError} <button type="button" className="text-button" onClick={refresh}>Повторить</button></p>;
  if (!data) return retry || <p role="status">Загружаем общие задачи…</p>;

  const { tasks, canManage, users, viewerId } = data;
  const selected = tasks.find(t => t.id === id);
  const matches = (task: Task) => {
    switch (scope) {
      case 'mine': return task.assigneeId === viewerId;
      case 'today': return !isTaskClosed(task.status) && !!task.dueDate && task.dueDate <= today;
      case 'pending': return !isTaskClosed(task.status);
      case 'overdue': return isTaskOverdue(task, today);
      case 'unassigned': return !task.assigneeId && !isTaskClosed(task.status);
      case 'done': return task.status === 'done';
      default: return true;
    }
  };
  const filterOptions = (Object.keys(filters) as (keyof typeof filters)[]).filter(key => canManage || !['mine','unassigned'].includes(key));
  const query = normalized(search);
  const visible = tasks.filter(task => (!direction || String(task.directionId||0)===direction) && matches(task) && (!query || normalized([task.title, task.description, task.assigneeName].join(' ')).includes(query)))
    .sort((a,b) => Number(isTaskClosed(a.status)) - Number(isTaskClosed(b.status))
      || Number(isTaskOverdue(b,today)) - Number(isTaskOverdue(a,today))
      || rank[a.priority] - rank[b.priority] || (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
  const save = (event: FormEvent) => { event.preventDefault(); if (draft) void submit({ action: 'save', ...draft }); };
  const change = (status: TaskStatus) => selected && void submit({ action: 'status', id: selected.id, revision: selected.revision, status });

  return <div className="page-stack tasks-page brand-tasks">
    <section className="page-title-row">
      <div><h1>Общие задачи</h1><p>{canManage ? 'Дела ИКИОМА без привязки к объекту' : 'Задачи ИКИОМА, назначенные вам'}</p></div>
      {canManage && <button className="button button--primary" onClick={() => setDraft({...newDraft(),directionId:Number(direction)})}><Plus size={17}/>Новая задача</button>}
    </section>
    {retry}
    <section className="panel task-workspace">
      {tasks.length > 0 && <>
      <div className="task-workspace__head">
        <div className="task-view-switch work-modes">
          <button type="button" aria-pressed={!board} className={!board ? 'active' : ''} onClick={() => setBoard(false)}><ClipboardList size={16}/>Список</button>
          <button type="button" aria-pressed={board} className={board ? 'active' : ''} onClick={() => setBoard(true)}><Kanban size={16}/>Канбан</button>
        </div>
        <label className="task-search"><Search size={16}/><input aria-label="Поиск общих задач" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Задача или ответственный"/></label>
      </div>
      <div className="task-filters">
        <select className="brand-filter" aria-label="Фильтр задач" value={scope} onChange={e => setScope(e.target.value as keyof typeof filters)}>
          {filterOptions.map(key =>
            <option key={key} value={key}>{key === 'all' ? 'Все задачи' : filters[key]}</option>)}
        </select>
        <select aria-label="Направление задач" value={direction} onChange={e=>setDirection(e.target.value)}>
          <option value="">Все направления</option><option value="0">Без проекта</option>
          {data.directions.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <span className="brand-count">{visible.length} из {tasks.length}</span>
        <div className="task-filter-chips">
        {filterOptions.map(key =>
          <button key={key} className={scope === key ? 'active' : ''} aria-pressed={scope === key} onClick={() => setScope(key)}>{filters[key]}{key === 'all' && <span>{tasks.length}</span>}</button>)}
      </div></div>
      </>}
      {!visible.length ? <div className="task-empty"><ClipboardList size={26}/>
        <strong>{tasks.length ? 'По этому запросу задач нет' : 'Общих задач пока нет'}</strong>
        {tasks.length ? <button className="text-button" onClick={() => { setScope('all'); setSearch(''); setDirection(''); }}>Сбросить фильтры</button>
          : canManage && <p>Для начала достаточно указать название.</p>}
      </div> : board ? <TaskKanban tasks={visible.map(t=>({...t,stageId:String(t.directionId||0)}))} directions={data.directions} stages={[]} today={today} onOpen={open}/> :
        <div className="task-list">{visible.map(task => {
          const late = isTaskOverdue(task, today);
          return <button type="button" key={task.id} className={'task-row' + (late ? ' task-row--overdue' : '')} onClick={() => open(task.id)}>
            <span className={'task-row__state task-row__state--' + task.status}>{task.status === 'done' ? <Check size={17}/> : <ClipboardList size={16}/>}</span>
            <span className="task-row__main"><strong>{task.title}</strong><small>{data.directions.find(d=>d.id===task.directionId)?.name || 'Без проекта'} · {task.createdBy} · {formatDate(task.createdAt)}</small></span>
            <StatusBadge label={taskPriorityLabel[task.priority]} tone={task.priority === 'critical' ? 'danger' : task.priority === 'high' ? 'warning' : 'neutral'}/>
            <span className="task-row__person"><span><small>Ответственный</small><strong>{task.assigneeName || 'Не назначен'}</strong></span></span>
            <span className={'task-row__date' + (late ? ' task-row__date--danger' : '')}><small>{late ? 'Просрочено' : task.dueDate === today ? 'Сегодня' : 'Срок'}</small><strong>{due(task)}</strong></span>
            <StatusBadge label={taskStatusLabel[task.status]} tone={task.status === 'done' ? 'positive' : task.status === 'in_progress' ? 'blue' : 'neutral'}/>
            <ChevronRight size={17}/>
          </button>;
        })}</div>}
    </section>

    {canManage && draft ? <Modal title={draft.revision ? 'Изменить общую задачу' : 'Новая общая задача'} subtitle="ИКИОМА · без привязки к объекту" onClose={reset}>
      <form className="modal-form" onSubmit={save}>
        <Field label="Направление"><select value={draft.directionId} onChange={e=>setDraft({...draft,directionId:Number(e.target.value)})}>
          <option value="0">Без проекта</option>
          {data.directions.map(d=><option key={d.id} value={d.id}>О-{String(d.id).padStart(3,'0')} · {d.name}</option>)}
        </select></Field>
        <Field label="Задача"><input required maxLength={180} value={draft.title} placeholder="Что нужно сделать" onChange={e => setDraft({ ...draft, title: e.target.value })}/></Field>
        {!draft.revision && normalized(draft.title) && <EntryCheck identity={draft.title} matches={tasks.filter(t => normalized(t.title) === normalized(draft.title)).map(t => [t.title, t.assigneeName, due(t)].filter(Boolean).join(' · '))}/>}
        <Field label="Описание"><textarea rows={3} maxLength={4000} value={draft.description} placeholder="Детали и ожидаемый результат" onChange={e => setDraft({ ...draft, description: e.target.value })}/></Field>
        <div className="form-grid">
          <Field label="Ответственный"><select value={draft.assigneeId} onChange={e => setDraft({ ...draft, assigneeId: e.target.value })}>
            <option value="">Не назначен</option>
            {draft.assigneeId && !users.some(u => u.id === draft.assigneeId) && <option value={draft.assigneeId} disabled>Сотрудник недоступен</option>}
            {users.map(user => <option value={user.id} key={user.id}>{user.name}</option>)}
          </select></Field>
          <Field label="Срок"><input type="date" value={draft.dueDate} onChange={e => setDraft({ ...draft, dueDate: e.target.value })}/></Field>
          <Field label="Приоритет"><select value={draft.priority} onChange={e => setDraft({ ...draft, priority: e.target.value as TaskPriority })}>
            {Object.entries(taskPriorityLabel).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
          </select></Field>
        </div>
        {error}
        <div className="modal__actions">
          <button className="button button--ghost" disabled={busy} type="button" onClick={reset}>Отмена</button>
          <button className="button button--primary" disabled={busy || conflict || !draft.title.trim()} type="submit">{busy ? 'Сохраняем…' : draft.revision ? 'Сохранить' : 'Создать задачу'}</button>
        </div>
      </form>
    </Modal> : selected ? <Modal wide title={selected.title} subtitle={'ИКИОМА · '+(data.directions.find(d=>d.id===selected.directionId)?.name||'Без проекта')} onClose={() => open()}>
      <div className="task-detail brand-task-detail">
        <div className="task-detail__summary">
          <div><small>Статус</small><strong>{taskStatusLabel[selected.status]}</strong></div>
          <div><small>Ответственный</small><strong>{selected.assigneeName || 'Не назначен'}</strong></div>
          <div><small>Срок</small><strong className={isTaskOverdue(selected,today) ? 'danger-text' : ''}>{due(selected)}</strong></div>
          <div><small>Приоритет</small><strong>{taskPriorityLabel[selected.priority]}</strong></div>
        </div>
        {selected.description && <div className="task-detail__description"><p>{selected.description}</p></div>}
        {error}
        <div className="task-detail__actions">
          {canManage && <button className="button button--secondary" disabled={busy || conflict} onClick={() => setDraft(newDraft(selected))}><Pencil size={15}/>Изменить</button>}
          {!isTaskClosed(selected.status) && (canManage || selected.status !== 'review') && <>
            {selected.status !== 'in_progress' && <button className="button button--primary" disabled={busy || conflict} onClick={() => change('in_progress')}>{selected.status === 'todo' ? 'Начать' : 'В работу'}</button>}
            {selected.status === 'in_progress' && <button className="button button--secondary" disabled={busy || conflict} onClick={() => change('waiting')}>В ожидание</button>}
            {selected.status !== 'review' && <button className="button button--secondary" disabled={busy || conflict} onClick={() => change('review')}>На согласование</button>}
            {canManage && <button className="button button--primary" disabled={busy || conflict} onClick={() => change('done')}><Check size={16}/>Завершить</button>}
            {canManage && <button className="button button--ghost" disabled={busy || conflict} onClick={() => change('canceled')}>Отменить задачу</button>}
          </>}
          {canManage && isTaskClosed(selected.status) && <button className="button button--secondary" disabled={busy || conflict} onClick={() => change('in_progress')}>Открыть снова</button>}
        </div>
        <div className="task-history-layout">
          <section><SectionHeader title="История задачи"/><div className="task-history">
            {selected.history.map(event => <article key={event.id}><span className={'task-history__marker task-history__marker--' + event.kind}/><div><strong>{event.text}</strong><p>{event.actor} · {formatDateTime(event.timestamp)}</p></div></article>)}
          </div></section>
          <section><SectionHeader title="Комментарий"/>
            <form className="task-comment-form" onSubmit={e => { e.preventDefault(); void submit({ action: 'comment', id: selected.id, revision: selected.revision, text: note }); }}>
              <textarea aria-label="Комментарий" rows={3} maxLength={3000} placeholder="Что важно учесть" disabled={busy} value={note} onChange={e => setNote(e.target.value)}/>
              <button type="submit" className="button button--secondary" disabled={busy || conflict || !note.trim()}>Добавить комментарий</button>
            </form>
          </section>
        </div>
      </div>
    </Modal> : id && <Modal title="Задача недоступна" onClose={() => open()}><p>Проверьте ссылку и доступ к задаче.</p></Modal>}
  </div>;
}
