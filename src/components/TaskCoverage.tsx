import { Link } from 'react-router';
import type { Coverage } from '../domain/task-coverage.js';
import { workspacePath } from '../presentation/navigation';
import { stageStatusLabel } from '../presentation/status-labels';

export function TaskCoverage({ stages, projectId, label, create }: {
  stages: Coverage[]; projectId:string; label:string; create?:(stage:Coverage)=>void
}) {
  const missing = stages.filter(s=>s.missing);
  const started = stages.filter(s=>s.status==='in_progress');
  if (!stages.length) return null;
  return <details className="task-coverage">
    <summary>{label} · ППР · {started.length ? 'В работе — '+started.map(s=>s.name).join(', ') : 'Нет этапов в работе'}
      {missing.length>0 && ' · Без открытых задач — '+missing.length}
      {started.some(s=>!s.current && !s.missing) && ' · Проверьте статусы задач'}
    </summary>
    {stages.map(s=><div key={s.id}>
      <Link to={workspacePath(projectId,'schedule',s.id)}>{s.name}</Link>
      <span>{stageStatusLabel[s.status]} · {s.missing?'Нет открытой задачи':
        'Задач в работе — '+s.current+' · К выполнению — '+s.pending}</span>
      {s.missing && (create ? <button className="text-button" onClick={()=>create(s)}>Добавить задачу</button> :
        <Link className="text-button" to={workspacePath(projectId,'tasks')} state={{createTask:true,stageId:s.id}}>Добавить задачу</Link>)}
    </div>)}
  </details>;
}
