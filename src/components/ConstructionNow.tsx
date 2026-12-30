import { displayCode } from '../domain/task-coverage.js';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check } from 'lucide-react';
import type { AppState, StageStatus, UserRole } from '../entities/index';
import type { PageId } from '../presentation/navigation';
import { overviewRoute, type OverviewStep } from '../domain/overview-route';
import { stepOwner } from '../domain/project-lifecycle.js';
import { projectDisplayName } from '../domain/project-naming.js';
import { stageStatusLabel } from '../presentation/status-labels';
import { formatDate } from '../presentation/formatting';
import { useScheduleToday } from './ProjectScheduleDates';
import { PreparationWizard } from './PreparationWizard';
import { StageQuickUpdate } from './StageQuickUpdate';
import { stageImageKey } from './StageIllustration';
import { Modal } from './Ui';

const statusLabel = (step: OverviewStep) => step.kind === 'work' ? stageStatusLabel[step.status as StageStatus] : step.status;

type Props = { state: AppState; role: UserRole; actor: string; userId?: string;
  onChange: (state: AppState) => void; onNavigate: (page: PageId, entityId?: string) => void };

export function ConstructionNow({ state, role, actor, userId, onChange, onNavigate }: Props) {
  const route = overviewRoute(state, useScheduleToday());
  const inspection = state.stages.find(s=>s.status==='awaiting_inspection' && s.schedule?.kind!=='summary');
  const focus = route.current ?? route.next;
  const rail = useRef<HTMLOListElement>(null);
  const [detail, setDetail] = useState<OverviewStep | null>(null);
  const work = focus?.kind === 'work' ? state.stages.find(s => s.id === focus.id) : undefined;
  const art = focus?.image ?? (work && stageImageKey(work.id, work.name, work.illustration));
  const photo = !art && work ? state.fieldReports?.filter(r => r.stageId === work.id && (role !== 'client' || r.clientVisible))
    .slice().sort((a,b) => b.createdAt.localeCompare(a.createdAt))
    .flatMap(r => r.attachments).find(f => /^image\//.test(f.mimeType)) : undefined;
  const src = art === 'escrow-house' ? '/brand/escrow-sketch.webp' : art ? '/stage-art/' + art + '.webp' : photo ?
    '/api/field-reports/file?projectId=' + encodeURIComponent(state.project.id) + '&key=' + encodeURIComponent(photo.key) + '&preview=1' : undefined;
  const owner = work?.responsible || (focus?.kind === 'milestone' ? stepOwner(state,focus.id) : '');
  useEffect(() => {
    const list = rail.current;
    const point = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (list && point) list.scrollLeft += point.getBoundingClientRect().left - list.getBoundingClientRect().left - (list.clientWidth - point.offsetWidth)/2;
  }, [state.project.id, route.current?.id]);
  return <section className="home-stage" aria-label="Текущий этап">
    {role !== 'management' && <header className="stage-cover"><div><h2>{projectDisplayName(state.project)}</h2><p>{displayCode(state.project)}{!state.project.unknownFields?.includes('area') && state.project.area > 0 && ` · ${state.project.area} м²`}</p>{state.project.model && <p>{state.project.model}</p>}</div>
    {src && <img className="home-stage__art" src={src} alt={focus?.label || ''} fetchPriority="high" />}
    </header>}
    <div className="home-stage__body">
      <small>{route.phase === 'construction' ? 'Строительство · ' : ''}{route.current ? 'Текущий этап' : route.message ? 'Статус проекта' : 'Следующая работа'}</small>
      <h1>{focus?.code && <span>{focus.code} · </span>}{focus?.title || route.message}</h1>
      {inspection && route.message && role==='management' && <button className="text-button" onClick={()=>onNavigate('schedule',inspection.id)}>На приёмке · {inspection.name}</button>}
      {focus && <div className="home-stage__meta"><span>{statusLabel(focus)}</span>
        {focus.date && <span data-tone={focus.timing.tone}>{focus.timing.text} · {formatDate(focus.date,true)}</span>}
        {owner && owner !== 'Не назначен' && <span>{owner}</span>}
      </div>}
      {route.current && work?.siteUpdate?.nextAction && <p>{work.siteUpdate.nextAction}</p>}
      <button type="button" className="button button--primary" onClick={() => focus ? setDetail(focus) : onNavigate(state.project.lifecycle ? 'project' : 'schedule')}>
        {focus?.kind === 'milestone' ? 'Открыть чек-лист' : focus ? 'Карточка работы' : state.project.lifecycle ? 'Открыть маршрут' : 'График строительства'} <ArrowUpRight size={15}/>
      </button>
    </div>
    {!!route.steps.length && <ol ref={rail} className="stage-rail home-stage__rail" aria-label={route.steps.some(s => s.kind === 'milestone') ? 'Подэтапы проекта' : 'Этапы ППР'}>
      {route.steps.map(s => <li key={s.id}><button type="button" aria-current={route.current?.id === s.id ? 'step' : undefined}
        data-tone={s.timing.tone} title={[s.code,s.title,statusLabel(s),s.date && s.timing.text].filter(Boolean).join(' · ')} onClick={() => setDetail(s)}>
        <b>{s.code || (s.done ? <Check size={14} aria-label="Завершено"/> : <span aria-hidden="true">•</span>)}
          {s.code && s.done && <Check className="home-stage__tick" size={11} aria-label="Подтверждено"/>}
        </b>
        <span>{s.label}</span>
      </button></li>)}
    </ol>}
    {detail?.kind === 'work' && <StageQuickUpdate {...{state, role, actor, userId, onChange, onNavigate}} stageId={detail.id} onClose={() => setDetail(null)} />}
    {detail?.kind === 'milestone' && <Modal title={detail.code + ' · ' + detail.label} onClose={() => setDetail(null)}>
      {role === 'management' ? <PreparationWizard key={detail.id} {...{state, actor, role, onChange}} initialStep={detail.id} defaultExpanded embedded /> :
        <p>{detail.title} · {detail.status}{detail.date && ' · ' + formatDate(detail.date)}</p>}
    </Modal>}
  </section>;
}
