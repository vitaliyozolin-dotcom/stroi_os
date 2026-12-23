import { ChevronDown, ChevronRight } from 'lucide-react';
import type { AppState } from '../entities/index';
import type { PageId } from '../presentation/navigation';
import { constructionMilestones, type ConstructionMilestoneState } from '../domain/construction-milestones.js';
import { StatusBadge } from './Ui';
import './construction-milestones.css';

const labels: Record<ConstructionMilestoneState, string> = {
  confirmed: 'Подтверждён', in_progress: 'В работе', pending: 'Не подтверждён', review: 'Требует сверки', not_applicable: 'Не применяется'
};
const tones = { confirmed: 'positive', in_progress: 'blue', pending: 'neutral', review: 'warning', not_applicable: 'neutral' } as const;

export function ConstructionMilestones({ state, today, onNavigate }: { state: AppState; today: string; onNavigate: (page: PageId, id?: string) => void }) {
  const { rows, current, next, earlierReview } = constructionMilestones(state, today);
  return <section className="panel construction-milestones" aria-label="Статусы стройки 2.1–2.7">
    <details>
      <summary>
        <div className="construction-milestones__heading"><small>Статус стройки · последний подтверждённый</small>
          <strong>{current ? current.code + ' · ' + current.title : 'Пока нет подтверждённых статусов 2.1–2.7'}</strong>
          {next && <span>{next.status === 'in_progress' ? 'В работе' : 'Следующий статус'} · {next.code} · {next.title}</span>}
          {earlierReview.length > 0 && <span className="construction-milestones__review">Отдельно проверить: {earlierReview.map(r => r.code).join(', ')}</span>}
        </div><ChevronDown size={18} aria-hidden="true"/>
      </summary>
      <ol aria-label="Все семь статусов стройки">
        {rows.map(r => <li key={r.code}>
          <div className="construction-milestones__row"><strong className="construction-milestones__code">{r.code}</strong><div><strong>{r.title}</strong><StatusBadge label={labels[r.status]} tone={tones[r.status]}/><p>{r.reason}</p>
          <button type="button" className="text-button" onClick={()=>r.code==='2.1'?onNavigate('project','preparation'):r.code==='2.6'?onNavigate('project','preparation'):r.code==='2.7'?onNavigate('finance','escrow-funding'):onNavigate('schedule',r.stageIds.length === 1 ? r.stageIds[0] : undefined)}>
            {r.code==='2.1'?'ППР и финансирование':r.code==='2.6'?'Регистрация и документы':r.code==='2.7'?'Данные эскроу':'Связанные работы ППР'} <ChevronRight size={14} aria-hidden="true"/>
          </button></div></div>
        </li>)}
      </ol>
    </details>
  </section>;
}
