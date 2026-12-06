import { ArrowUpRight, Check, Image as ImageIcon, LockKeyhole } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { StageIllustration } from './StageIllustration';
import { useScheduleToday } from './ProjectScheduleDates';
import { stageTiming } from '../domain/stage-timing';
import { StageQuickUpdate } from './StageQuickUpdate';
import { SiteProgress } from './SiteProgress';
import type { AppState, UserRole } from '../entities/index';
import type { PageId } from '../presentation/navigation';
import { constructionOverview } from '../domain/construction-overview';
import { formatDate } from '../presentation/formatting';
import { constructionLaunchBlockers, lifecycleDefinitions, lifecycleGroupProgress, stepOwner } from '../domain/project-lifecycle.js';
import { PreparationWizard } from './PreparationWizard';
import { Modal } from './Ui';
import { stageStatusLabel } from '../presentation/status-labels';

export function ConstructionNow({ state, role, actor, userId, onChange, onNavigate, preparationStep, onPreparationStep, compact = false, showNextStep = true }: { state: AppState; role: UserRole; actor: string; userId?: string; onChange: (state: AppState) => void; onNavigate: (page: PageId, entityId?: string) => void; preparationStep: string | null; onPreparationStep: (key: string | null) => void; compact?: boolean; showNextStep?: boolean }) {
  const rail = useRef<HTMLOListElement>(null);
  const today = useScheduleToday();
  const [selectedStage, setSelectedStage] = useState<string | null>(null);
  const preparing = state.project.lifecycle?.phase === 'preparation' && !state.project.lifecycle.legacyReview;
  const preparation = lifecycleGroupProgress(state);
  const nextStep = lifecycleDefinitions.find(item => item.key === preparation.pending[0]);
  const nextItem = state.project.lifecycle?.items.find(item => item.key === nextStep?.key);
  const launchLocked = preparing && constructionLaunchBlockers(state).length > 0;
  const view = constructionOverview(state, role);
  const [failedPhoto, setFailedPhoto] = useState('');
  const photoUrl = view.photo ? `/api/field-reports/file?projectId=${encodeURIComponent(state.project.id)}&key=${encodeURIComponent(view.photo.file.key)}&preview=1` : '';
  const hasPhoto = photoUrl && failedPhoto !== photoUrl;
  const allAccepted = view.stages.length > 0 && view.accepted === view.stages.length;
  const current = preparing ? 'planning' : view.current?.id;
  const prepItems = (state.project.lifecycle?.items || []).filter(item =>
    lifecycleDefinitions.some(def => def.key === item.key && def.group === 'preparation' && !(def.escrow && state.project.lifecycle?.usesEscrow === 'no')) && item.status !== 'not_applicable');
  const lastDate = (dates: (string | undefined)[]) => dates.length && dates.every(Boolean) ? dates.sort().at(-1) : undefined;
  const prepClosed = Boolean(state.project.lifecycle && !preparing && !state.project.lifecycle.legacyReview && preparation.total && !preparation.pending.length);
  const prepTiming = stageTiming(lastDate(prepItems.map(item => item.planEnd)), prepClosed, lastDate(prepItems.map(item => item.completedOn)), preparing, today);
  const timing = (stage: typeof state.stages[number]) => stageTiming(stage.planEnd, stage.status === 'accepted', stage.completedOn || stage.actualEnd, view.active.includes(stage), today);
  useEffect(() => {
    const row = rail.current;
    const point = row?.querySelector<HTMLElement>('[aria-current="step"]');
    if (row && point) row.scrollLeft += point.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - point.offsetWidth) / 2;
  }, [current, compact, state.project.id]);
  return <section className="construction-now" aria-label="Текущий этап">
    {preparing ? <div className="launch-summary">
      <span className="launch-summary__number">00</span>
      <div><h2>До стройки</h2>
        <p>{prepTiming.text}</p><p>{preparation.completed} из {preparation.total} подтверждено</p>
        {nextStep && showNextStep && <p>{nextStep.title} · {stepOwner(state, nextStep.key) || 'Назначить ответственного'}{nextItem?.planEnd ? ` · до ${formatDate(nextItem.planEnd)}` : ''}</p>}
      </div>
      <button className="button button--light" type="button" onClick={() => onPreparationStep(nextStep?.key || 'brief')}>{compact ? 'Чек-лист' : 'Открыть чек-лист'} <ArrowUpRight size={14} /></button>
      <progress value={preparation.completed} max={preparation.total || 1} aria-label="Готовность к строительству" />
    </div> : <div className={`construction-now__body${hasPhoto ? "" : " construction-now__body--no-photo"}`}>
      {hasPhoto && <button type="button" className="construction-now__photo" onClick={() => onNavigate('project')} aria-label="Открыть полевой дневник объекта">
        {hasPhoto ? <img src={photoUrl} alt={view.photoStage ? `Фото из отчёта: ${view.photoStage.name}` : 'Последнее фото объекта из полевого дневника'} onError={() => setFailedPhoto(photoUrl)} /> : <span className="construction-now__empty-photo"><ImageIcon size={30} /><span>{photoUrl ? 'Фото недоступно' : 'Фото объекта пока нет'}</span></span>}
        {hasPhoto && view.photo && <span className="construction-now__caption">{view.photoStage?.shortName || 'Последнее фото объекта'} · отчёт {formatDate(view.photo.report.createdAt.slice(0, 10))}</span>}
      </button>}
      <div className="construction-now__focus">
        <div className="construction-now__status">
        <span className="construction-now__eyebrow">{view.current ? view.active.length > 1 ? `Активных этапов: ${view.active.length}` : stageStatusLabel[view.current.status] : allAccepted ? 'Все этапы приняты' : 'Текущий этап не отмечен'}</span><button className="text-button" type="button" onClick={() => onNavigate('schedule')}>Все этапы <ArrowUpRight size={14} /></button></div>
        <h3>{view.current?.name || (allAccepted ? 'Работы приняты' : view.next ? `Далее: ${view.next.shortName}` : 'Добавьте этапы работ')}</h3>
        <p>{view.current ? `${view.current.responsible || 'Ответственный не указан'}${view.current.planEnd ? ` · план до ${formatDate(view.current.planEnd)}` : ''}` : view.next ? 'Начало работ ещё не подтверждено' : 'График появится после заполнения ППР'}</p>
        {view.current && <p>{timing(view.current).text}</p>}
        {view.current?.blocker && <p className="construction-now__blocker">{view.current.blocker}</p>}
        {role !== 'client' && <button type="button" className="construction-now__action" onClick={() => onNavigate(view.action?.page || 'schedule')}>
          <span><small>Ближайшее действие</small><strong>{view.action?.title || 'Следующий шаг не записан'}</strong><span>{view.action ? [view.action.owner, view.action.date ? `${view.action.dateLabel} ${formatDate(view.action.date)}` : 'Срок не указан'].filter(Boolean).join(' · ') : 'Уточнить в графике работ'}</span></span><ArrowUpRight size={19} />
        </button>}
        {role !== 'client' && view.stages.length > 0 && <button className="button button--primary" type="button" onClick={() => setSelectedStage((view.current || view.next || view.stages[0]).id)}>Отметить ход работ</button>}
        <SiteProgress state={state} actor={actor} role={role} onChange={onChange} compact />
      </div>
    </div>}
    {(view.stages.length > 0 || state.project.lifecycle) && <>
      <ol ref={rail} className="stage-rail" aria-label="Этапы строительства">
        {state.project.lifecycle && <li><button type="button" aria-current={preparing ? 'step' : undefined} data-tone={prepTiming.tone} title={prepTiming.text} onClick={() => onPreparationStep(nextStep?.key || 'brief')}>
          <b>{prepClosed ? <Check size={14} /> : '00'}</b><span>До стройки</span>{preparing && <small>Сейчас</small>}</button></li>}
        {view.stages.map((stage, index) => {
          const info = timing(stage);
          return <li key={stage.id}><button type="button" aria-current={current === stage.id ? 'step' : undefined} data-tone={info.tone} onClick={() => setSelectedStage(stage.id)} title={stage.name + ' · ' + stageStatusLabel[stage.status] + ' · ' + info.text} aria-label={stage.name + ' · ' + info.text}>
            <b>{stage.status === 'accepted' ? <Check size={13} /> : launchLocked && index === 0 ? <LockKeyhole size={12} /> : String(index + 1).padStart(2, '0')}</b>
            <span>{stage.shortName || stage.name}</span>{current === stage.id && <small>Сейчас</small>}
          </button></li>;
        })}
      </ol>
      {launchLocked && <p className="launch-hint">{compact ? 'Подготовка после допуска' : 'Этап 01 доступен после закрытия этапа 00'}</p>}
      <div className="construction-now__legend"><span>Начало</span><span>{view.accepted} из {view.stages.length} приняты</span><span>Завершение</span></div>
    </>}
    {preparationStep && <Modal side title="00 · До стройки" onClose={() => onPreparationStep(null)}>
      <StageIllustration id="planning" name="До стройки" /><p>{prepTiming.text}</p>
      {role === 'management' && state.project.lifecycle?.phase === 'preparation' ? <PreparationWizard state={state} actor={actor} role={role} onChange={onChange} defaultExpanded initialStep={preparationStep} embedded /> :
        <dl className="stage-facts">{lifecycleDefinitions.filter(def => def.group === 'preparation' && !(def.escrow && state.project.lifecycle?.usesEscrow === 'no')).map(def => {
          const item = state.project.lifecycle?.items.find(row => row.key === def.key);
          return <div key={def.key}><dt>{def.number} · {def.title}</dt><dd>{stepOwner(state, def.key) || 'Ответственный не назначен'} · {preparation.pending.includes(def.key) ? 'Не подтверждено' : item?.status === 'not_applicable' ? 'Не применяется' : 'Подтверждено'}</dd></div>;
        })}</dl>}
    </Modal>}
    {selectedStage && <StageQuickUpdate {...{state, role, actor, userId, onChange, onNavigate}} stageId={selectedStage} onClose={() => setSelectedStage(null)} />}
  </section>;
}
