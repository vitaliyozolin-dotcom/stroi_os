import { CalendarClock, ChevronRight, ShieldCheck } from 'lucide-react';
import type { ProjectTask, Stage } from '../entities/index';
import { isTaskOverdue } from '../domain/tasks';
import { formatDate } from '../presentation/formatting';
import { taskPriorityLabel, taskStatusLabel } from '../presentation/status-labels';
import { TaskBoard } from './TaskBoard';
import { taskColumn, type TaskColumn } from '../presentation/task-board';
import './task-kanban.css';

/** The board is another view of canonical tasks. All mutations use the task card's audited commands. */
export function TaskKanban({ tasks, stages, today, onOpen, onMove, projectCode, directions }: { directions?:{id:number;name:string}[]; onMove?: (id: string, status: TaskColumn) => void; projectCode?: string; tasks: ProjectTask[]; stages: Stage[]; today: string; onOpen?: (taskId: string) => void }) {
  return <div className="task-kanban-view">
    <p className="task-kanban__hint">Откройте карточку, чтобы обновить задачу или передать результат.</p>
    <TaskBoard count={status=>tasks.filter(t=>taskColumn(t.status)===status).length}>
      {status => {
        const members = tasks.filter(task => taskColumn(task.status) === status);
        if (status === 'canceled' && !members.length) return null;
        const stageIds = [...new Set(members.map(task => task.stageId || ''))];
        return <section className={`task-kanban__column task-kanban__column--${status}`} key={status} onDragOver={e => { if(onMove) e.preventDefault(); }} onDrop={e => {
          e.preventDefault();
          const id = e.dataTransfer.getData('application/x-ikioma-task');
          if (tasks.some(t => t.id === id && taskColumn(t.status) !== status)) onMove?.(id, status);
        }} aria-label={taskStatusLabel[status]}>
          <header><h3>{taskStatusLabel[status]}</h3><span>{members.length}</span></header>
          {stageIds.map(stageId => <div key={stageId} className="task-kanban__group"><h4>{stages.find(stage => stage.id === stageId)?.name || directions?.find(d=>String(d.id)===stageId)?.name || (projectCode ? 'Без этапа' : 'Без проекта')}</h4>
            {members.filter(task => (task.stageId || '') === stageId).map(task => {
              const overdue = isTaskOverdue(task, today);
              return <button type="button" className={`task-kanban__card${overdue ? ' is-overdue' : ''}`} key={task.id} draggable={Boolean(onMove)} onDragStart={e => e.dataTransfer.setData('application/x-ikioma-task',task.id)} onClick={() => onOpen?.(task.id)} disabled={!onOpen} data-task-id={task.id}>
                <span className="task-kanban__title"><strong>{task.title}</strong><ChevronRight size={15} /></span>
                <span className={`task-kanban__priority task-kanban__priority--${task.priority}`}>{taskPriorityLabel[task.priority]}</span>
                {projectCode && <small className="task-kanban__project">{projectCode}</small>}
                <small>{task.assigneeName || 'Ответственный не назначен'}</small>
                {task.status === 'waiting' && <span className="task-kanban__blocker">На паузе{task.blockerReason && ' · ' + task.blockerReason}</span>}
                <span className="task-kanban__date"><CalendarClock size={13} /> {task.dueDate ? <>{overdue ? 'Просрочено · ' : task.dueDate === today ? 'Сегодня · ' : 'До '}{formatDate(task.dueDate, true)}</> : 'Указать срок'}</span>
                {task.reviewerId && <small className="task-kanban__reviewer"><ShieldCheck size={13} /> Проверяет {task.reviewerName || 'назначенный сотрудник'}</small>}
                {task.status === 'done' && task.completionNote && <small className="task-kanban__result">{task.completionNote}</small>}
              </button>;
            })}
          </div>)}
          {!members.length && <p className="task-kanban__empty">Нет задач</p>}
        </section>;
      }}
    </TaskBoard>
  </div>;
}
