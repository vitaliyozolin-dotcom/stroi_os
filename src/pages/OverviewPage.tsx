import { Daily } from '../components/Daily';
import { OwnerHome } from '../components/OwnerHome';
import type { StateChangeSink } from '../application';
import { ChevronRight, ListTodo, Wallet } from 'lucide-react';
import { projectCash } from '../domain/project-cash';
import { isTaskClosed, isTaskOverdue } from '../domain/index';
import { useScheduleToday } from '../components/ProjectScheduleDates';
import { formatDate, money } from '../presentation/formatting';
import type { AppState, UserRole } from '../entities/index';
import type { PageId } from '../presentation/navigation';
import { ConstructionNow } from '../components/ConstructionNow';
import { ConstructionMilestones } from '../components/ConstructionMilestones';
import './overview-dashboard.css';

export function OverviewPage({ state, role, actor, userId, onChange, onNavigate, onOpenProjects }: { state: AppState; role: UserRole; actor: string; userId?: string; onChange: StateChangeSink; onNavigate: (page: PageId, entityId?: string) => void; onOpenProjects?: () => void }) {
  const today = useScheduleToday();
  if (state.project.status === 'workspace') return <section className="panel home-empty">
    <h1>Проекты</h1><p>Объекты появятся здесь после создания.</p>
    {onOpenProjects && <button className="button button--primary" onClick={onOpenProjects}>Создать проект</button>}
  </section>;
  const cash = role === 'management' ? projectCash(state) : null;
  const activeTasks = state.tasks.filter(task => !isTaskClosed(task.status) &&
    (role === 'management' || (userId && task.assigneeId === userId)));
  const nearest = activeTasks.sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999')).slice(0, 3);
  return <div className="page-stack overview-page home-overview">
    <Daily {...{state,role,today,userId,actor,onNavigate}}/>
    {role === 'management' && <OwnerHome {...{state,today,onNavigate,onOpenProjects}} />}
    {role === 'management' && <ConstructionMilestones key={state.project.id} {...{state,today,onNavigate}} />}
    <ConstructionNow {...{state, role, actor, userId, onChange, onNavigate}} />
    <div className="home-directory">
    {role === 'foreman' && <section className="home-tasks" aria-label="Задачи проекта">
      <button type="button" className="home-tasks__head" onClick={() => onNavigate('tasks')}>
        <ListTodo size={20}/><strong>Задачи проекта</strong><span>Открыто · {activeTasks.length} <ChevronRight size={16}/></span>
      </button>
      {nearest.map(task => <button key={task.id} type="button" className="home-tasks__row" onClick={() => onNavigate('tasks', task.id)}>
        <span>{task.title}</span><small className={isTaskOverdue(task, today) ? 'danger-text' : ''}>
          {isTaskOverdue(task, today) && 'Просрочено · '}{task.dueDate ? formatDate(task.dueDate) : 'Без срока'}
        </small>
      </button>)}
      {!nearest.length && <small className="home-tasks__empty">Открытых задач пока нет</small>}
    </section>}
    {cash && <button className="cash-home" type="button" onClick={() => onNavigate('finance')}>
      <span className="cash-home__heading"><Wallet size={20}/>Деньги проекта <ChevronRight size={17}/></span>
      {cash.rows.length ? <span className="cash-home__totals"><span>Пришло<strong>{money(cash.received / 100)}</strong></span>
        <span>Ушло<strong>{money(cash.spent / 100)}</strong></span></span> : <small>Платежей пока нет</small>}
    </button>}
    </div>
  </div>;
}
