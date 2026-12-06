import type { StateChangeSink } from '../application';
import { ArrowUpRight } from 'lucide-react';
import { projectCash } from '../domain/project-cash';
import { money } from '../presentation/formatting';
import type { AppState, UserRole } from '../entities/index';
import type { PageId } from '../presentation/navigation';
import { ConstructionNow } from '../components/ConstructionNow';
import './overview-dashboard.css';

export function OverviewPage({ state, role, actor, userId, onChange, onNavigate, onOpenProjects }: { state: AppState; role: UserRole; actor: string; userId?: string; onChange: StateChangeSink; onNavigate: (page: PageId, entityId?: string) => void; onOpenProjects?: () => void }) {
  if (state.project.status === 'workspace') return <section className="panel home-empty">
    <h1>Проекты</h1><p>Объекты появятся здесь после создания.</p>
    {onOpenProjects && <button className="button button--primary" onClick={onOpenProjects}>Создать проект</button>}
  </section>;
  const cash = role === 'management' ? projectCash(state) : null;
  return <div className="page-stack overview-page home-overview">
    <ConstructionNow {...{state, role, actor, userId, onChange, onNavigate}} />
    {cash && <button className="cash-home" type="button" onClick={() => onNavigate('finance')}>
      <span className="cash-home__heading">Деньги проекта <ArrowUpRight size={17}/></span>
      {cash.rows.length ? <span className="cash-home__totals"><span>Пришло<strong>{money(cash.received / 100)}</strong></span>
        <span>Ушло<strong>{money(cash.spent / 100)}</strong></span></span> : <small>Платежей пока нет</small>}
    </button>}
  </div>;
}
