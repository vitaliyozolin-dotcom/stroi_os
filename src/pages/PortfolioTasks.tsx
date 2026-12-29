import { requestApi } from '../infrastructure/api-http';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { ProjectTask } from '../entities/index';
import { useScheduleToday } from '../components/ProjectScheduleDates';
import { formatDate } from '../presentation/formatting';
import { workspacePath } from '../presentation/navigation';
import { taskStatusLabel } from '../presentation/status-labels';
import { taskColumn, taskColumns } from '../presentation/task-board';
import { isTaskOverdue } from '../domain/tasks';
import '../components/task-kanban.css';

type Row = Pick<ProjectTask, 'id' | 'title' | 'status' | 'dueDate' | 'assigneeName' | 'updatedAt'>;
type Group = { brand?: boolean; id: string; name: string; code: string; canCreate: boolean; tasks: Row[] };
export function PortfolioTasks({ revision }: { revision?: string }) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [board, setBoard] = useState(true);
  const [project, setProject] = useState('');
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
        if (!controller.signal.aborted) { setGroups([...(body.brand?.length ? [{ brand: true, id: '', name: 'Общие задачи', code: 'ИКИОМА', canCreate: false, tasks: body.brand }] : []), ...body.projects]); setReady(true); setError(''); }
      } catch { if (!controller.signal.aborted) { setGroups([]); setError('Не удалось загрузить задачи проектов.'); } }
    }
    void read();
    window.addEventListener('focus', read);
    return () => { controller.abort(); window.removeEventListener('focus', read); };
  }, [reload, revision]);
  const rows = groups.flatMap(group => group.tasks.map(task => ({ group, task })))
    .sort((a,b) => (a.task.dueDate || '9999').localeCompare(b.task.dueDate || '9999'));
  const [drag, setDrag] = useState<typeof rows[number] | null>(null);
  const card = ({group, task}: typeof rows[number]) => <Link className={'task-kanban__card' + (isTaskOverdue(task,today) ? ' is-overdue' : '')}
    key={JSON.stringify([group.id,task.id])} to={group.brand ? '/brand-tasks?entity=' + encodeURIComponent(task.id) : workspacePath(group.id, 'tasks', task.id)}
    draggable={!group.brand} onDragStart={event => {if (group.brand) return event.preventDefault(); event.dataTransfer.setData('text/plain',task.id); setDrag({group,task});}} onDragEnd={() => setDrag(null)}>
    <strong>{task.title}</strong><small>{group.name} · {group.code}</small><small>{board && task.status === 'waiting' ? 'На паузе' : taskStatusLabel[task.status]} · {task.assigneeName || 'Без ответственного'}</small>
    <span className="task-kanban__date">{isTaskOverdue(task,today) ? 'Просрочено · ' : ''}{task.dueDate === today ? 'Сегодня' : task.dueDate ? formatDate(task.dueDate,true) : 'Указать срок'}</span>
  </Link>;
  return <section className="panel workspace-catalog"><header><div><h1>Все задачи</h1><Link className="text-button" to="/brand-tasks">Общие задачи ИКИОМА</Link></div>
    <div><button className="button button--secondary" aria-pressed={!board} onClick={() => setBoard(false)}>Список</button>
    <button className="button button--secondary" aria-pressed={board} onClick={() => setBoard(true)}>Канбан</button></div></header>
    {groups.some(g => g.canCreate) && <div className="catalog-actions"><select aria-label="Проект новой задачи" value={project} onChange={e => setProject(e.target.value)}>
      <option value="">Выберите проект</option>{groups.filter(g => g.canCreate).map(g => <option value={g.id} key={g.id}>{g.name} · {g.code}</option>)}</select>
      <button className="button button--primary" disabled={!project} onClick={() => navigate(workspacePath(project,'tasks'), {state:{createTask:true}})}>Новая задача</button></div>}
    {error ? <p role="alert">{error} <button onClick={() => setReload(n => n+1)}>Повторить</button></p> : !ready ? <p>Загружаем задачи…</p> : !rows.length ? <p>Задач пока нет</p> : board ?
      <div className="task-kanban">{taskColumns.map(status => {
        const items = rows.filter(r => taskColumn(r.task.status) === status);
        return <section key={status} className={'task-kanban__column task-kanban__column--'+status} onDragOver={e => e.preventDefault()} onDrop={e => {
          e.preventDefault(); if (drag && taskColumn(drag.task.status) !== status) navigate(workspacePath(drag.group.id,'tasks',drag.task.id), {state:{moveTask:status, observed:drag.task.updatedAt}});
          setDrag(null);
        }}><header><h3>{taskStatusLabel[status]}</h3><span>{items.length}</span></header>{items.map(card)}</section>;
      })}</div> : <div className="portfolio-list">{rows.map(card)}</div>}
  </section>;
}
