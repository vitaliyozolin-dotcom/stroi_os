import { useState, type ReactNode } from 'react';
import { taskStatusLabel } from '../presentation/status-labels';
import { taskColumns, type TaskColumn } from '../presentation/task-board';
import './task-board.css';

export function TaskBoard({count,children}:{count:(status:TaskColumn)=>number;children:(status:TaskColumn)=>ReactNode}) {
  const columns=taskColumns.filter(s=>s!=='canceled');
  const [picked,select]=useState<TaskColumn>();
  const current=picked ?? (count('in_progress')?'in_progress':columns.find(s=>count(s)>0)) ?? 'todo';
  return <div className="board-frame">
    <div className="board-tabs">{columns.map(s=><button type="button" key={s} onClick={()=>select(s)}
      aria-pressed={s===current}>{taskStatusLabel[s]} · {count(s)}</button>)}</div>
    <div className={'task-kanban board-'+current} aria-label="Канбан задач" tabIndex={0}>{columns.map(children)}</div>
    {!!count('canceled') && <details className="board-archive"><summary>Архив · Отменённые ({count('canceled')})</summary>{children('canceled')}</details>}
  </div>;
}
