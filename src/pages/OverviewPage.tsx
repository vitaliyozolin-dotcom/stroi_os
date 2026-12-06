import type { StateChangeSink } from '../application';
import { ArrowUpRight } from 'lucide-react';
import { financeWorkspaceSummary } from '../domain/finance-workspace.js';
import { useScheduleToday } from '../components/ProjectScheduleDates';
import { shortMoney } from '../presentation/formatting';
import type { AppState, UserRole } from '../entities/index';
import type { PageId } from '../presentation/navigation';
import { ConstructionNow } from '../components/ConstructionNow';
import './overview-dashboard.css';

export function OverviewPage({ state, role, actor, userId, onChange, onNavigate, onOpenProjects }: { state: AppState; role: UserRole; actor: string; userId?: string; onChange: StateChangeSink; onNavigate: (page: PageId, entityId?: string) => void; onOpenProjects?: () => void }) {
  const today = useScheduleToday();
  const finance = role === 'management' ? financeWorkspaceSummary(state, today) : null;
  const amount = (cents: number | null) => cents === null ? null : shortMoney(cents / 100);
  if (state.project.status === 'workspace') return <section className="panel home-empty">
    <h1>Проекты</h1><p>Объекты появятся здесь после создания.</p>
    {onOpenProjects && <button className="button button--primary" onClick={onOpenProjects}>Создать проект</button>}
  </section>;
  const metrics = finance ? [
    ['Цена договора', amount(finance.contractCents)],
    ['Смета себестоимости', amount(finance.internalBudgetCents)],
    ['Оплачено', amount(finance.paidCents)],
    ['Доступно сейчас', amount(finance.availableCashCents)],
    ['Прогноз затрат', amount(finance.forecastCents)],
  ].filter(([, value]) => value !== null) : [];
  return <div className="page-stack overview-page home-overview">
    <ConstructionNow {...{state, role, actor, userId, onChange, onNavigate}} />
    {finance && <details className="home-finance">
      <summary>Финансы <span>{finance.contractCents !== null ? 'Договор · ' + amount(finance.contractCents) : ''}</span></summary>
      <dl>{metrics.map(([label,value]) => <div key={label}><dt>{label}{label === 'Смета себестоимости' && !finance.internalBudgetApproved && ' · на утверждении'}</dt><dd>{value}</dd></div>)}</dl>
      <button className="text-button" onClick={() => onNavigate('finance')}>Открыть финансы <ArrowUpRight size={14}/></button>
    </details>}
    {state.activity.length > 0 && <details className="home-history"><summary>История проекта</summary>
      <ul>{state.activity.slice(0,8).map(event => <li key={event.id}>{event.text} <small>{event.actor}</small></li>)}</ul>
    </details>}
  </div>;
}
