import { unplannedWorks } from '../domain/project-controls.js';
import { Link } from 'react-router';
import { workspacePath } from '../presentation/navigation';
import { PersonField } from './ProjectAssignments';
import { escrowFundingBlockers } from '../domain/sales-workflow.js';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, Plus, UserRound, MessageSquare } from 'lucide-react';
import type { AppState, LifecycleItem, ProjectLifecycle, UserRole } from '../entities/index';
import { constructionLaunchBlockers, createLifecycle, lifecycleDefinitions, lifecycleDefinitionApplies, lifecycleItemBlockers, stepOwner, lifecycleGroupProgress, lifecyclePhaseLabels, projectLifecyclePosition, validateLifecycleChanges } from '../domain/project-lifecycle.js';
import './preparation-wizard.css';

const phaseNext = { preparation: 'construction', construction: 'handover', handover: 'closed', closed: 'warranty' } as const;
const phaseButton = { preparation: 'Допустить к строительству', construction: 'Перейти к сдаче', handover: 'Закрыть проект', closed: 'Гарантийное сопровождение' } as const;

export function PreparationWizard({ state, actor, role, onChange, defaultExpanded = false, initialStep, embedded = false }: { state: AppState; actor: string; role: UserRole; onChange: (next: AppState) => void; defaultExpanded?: boolean; initialStep?: string; embedded?: boolean }) {
  const lifecycle = state.project.lifecycle;
  const focused = embedded && Boolean(initialStep);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const initialItem = lifecycle?.items.find(row => row.key === initialStep);
  const [openStep, setOpenStep] = useState<string | null>(initialItem?.key ?? null);
  const [assignee, setAssignee] = useState(initialItem?.owner || '');
  const [primary, setPrimary] = useState(lifecycle?.primaryFunding || '');
  const [reserve, setReserve] = useState(lifecycle?.reserveFunding || '');
  const [comment, setComment] = useState(initialItem?.basis || '');
  const selectedRow = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (embedded && initialStep) selectedRow.current?.scrollIntoView({ block: 'nearest' });
  }, [embedded, initialStep]);
  const [act, setAct] = useState('');
  const [registrationDoc, setRegistrationDoc] = useState('');
  const [error, setError] = useState('');
  if (role !== 'management') return null;

  const commit = (nextLifecycle: ProjectLifecycle) => {
    const next = { ...state, project: { ...state.project, lifecycle: structuredClone(nextLifecycle) } };
    const message = validateLifecycleChanges(state, next, { name: actor, role });
    setError(message);
    if (message) return false;
    onChange(next);
    return true;
  };
  if (!lifecycle) return <section className="panel preparation-start">
    <h2>Маршрут проекта</h2>
    <button className="button button--secondary" type="button" onClick={() => {
      const legacyReview = state.stages.some(stage => ['in_progress', 'accepted', 'awaiting_inspection', 'rework'].includes(stage.status));
      if (commit(createLifecycle(new Date().toISOString(), { legacyReview }))) setExpanded(true);
    }}><Plus size={16} /> Добавить маршрут</button>
    {error && <p role="alert">{error}</p>}
  </section>;

  const { phase } = lifecycle;
  const position = projectLifecyclePosition(state);
  const uncovered = unplannedWorks(state);
  const acts = state.documents.filter(d=>d.category==='act' && d.status==='signed' && d.fileKey);
  const registrationDocs = state.documents.filter(d=>d.fileKey && ['current','signed'].includes(d.status));
  const group = ['handover', 'closed', 'warranty'].includes(phase) ? 'handover' : 'preparation';
  const progress = lifecycleGroupProgress(state, group);
  const definitions = lifecycleDefinitions.filter(def => def.group === group && (!embedded || !initialStep || def.key === initialStep) && lifecycleDefinitionApplies(lifecycle, def));
  const nextPhase = phase === 'warranty' ? undefined : phaseNext[phase];
  const pendingReasons = phase === 'preparation' ? constructionLaunchBlockers(state, true) : [];
  const canAdvance = phase === 'preparation' ? pendingReasons.length === 0
    : phase === 'construction' ? state.stages.length > 0 && state.stages.every(stage => stage.status === 'accepted')
    : phase === 'handover' ? progress.pending.length === 0 : true;
  const canReopen = phase === 'preparation' || phase === 'handover';
  const people = state.settings.users.filter(user => user.status === 'active' && user.role !== 'client').map(user => user.name);
  const open = (item: LifecycleItem) => {
    setError(''); setAct(''); setRegistrationDoc(''); setOpenStep(item.key);
    setAssignee(item.owner || ''); setComment(item.basis);
    setPrimary(lifecycle.primaryFunding || ''); setReserve(lifecycle.reserveFunding || '');
  };
  const mark = (item: LifecycleItem, status = item.status) => {
    const editing = openStep === item.key;
    if (item.key === 'customer_acceptance' && status === 'done' && !act && lifecycleItemBlockers(state,item.key).length) {
      open(item); setError('Выберите подписанный акт передачи.'); return;
    }
    const nextItem = { ...item, status, ...(item.key==='customer_acceptance' && act ? {documentIds:[...new Set([...item.documentIds,act])]} : {}), ...(item.key==='registration' && registrationDoc ? {documentIds:[...new Set([...item.documentIds,registrationDoc])]} : {}), ...(editing ? { basis: comment.trim(), owner: assignee.trim() } : {}) };
    const usesEscrow = item.key === 'escrow' && status === 'done' && lifecycle.usesEscrow === 'unknown' ? 'yes' : lifecycle.usesEscrow;
    if (!editing && status === 'done' && (['electricity','funding_approval'].includes(item.key) && lifecycleItemBlockers(state,item.key).length || item.key === 'estimate' && (!lifecycle.primaryFunding || !lifecycle.reserveFunding) || item.key === 'escrow' && escrowFundingBlockers(state).length || item.key === 'contract' && lifecycle.sourceLeadId && lifecycleItemBlockers(state, 'contract').length)) {
      open(item); return;
    }
    if (commit({ ...lifecycle, usesEscrow, ...(editing && item.key === 'estimate' ? { primaryFunding: primary.trim(), reserveFunding: reserve.trim() } : {}), items: lifecycle.items.map(row => row.key === item.key ? nextItem : row) })) setOpenStep(focused ? item.key : null);
  };

  return <section className={embedded ? 'preparation-wizard preparation-wizard--embedded' : 'panel preparation-wizard'}>
    {!embedded && <header className="preparation-header">
      <h2>{phase === 'preparation' && position.started ? 'Строительство · сверка допуска' : lifecyclePhaseLabels[phase]}</h2>
      <span>{progress.completed} из {progress.total} выполнено</span>
      <button type="button" className="text-button" onClick={() => setExpanded(value => !value)} aria-expanded={expanded}>Подэтапы <ChevronDown size={16} /></button>
    </header>}
    {error && <p className="form-warning" role="alert">{error}</p>}
    {!embedded && position.admissionReview && <p className="form-warning">Фактические работы начаты. Допуск проверяется отдельно; неподтверждённые условия не закрываются автоматически.</p>}
    {expanded && <ul className="preparation-steps" aria-label="Подэтапы проекта">
      {definitions.map(def => {
        const item = lifecycle.items.find(row => row.key === def.key);
        if (!item) return null;
        const done = item.status === 'done';
        const editing = openStep === item.key;
        const notApplicable = item.status === 'not_applicable';
        const owner = stepOwner(state, item.key);
        const blockers = item.key === 'escrow' && !done && !notApplicable ? escrowFundingBlockers(state) : [];
        const changed = (item.key==='customer_acceptance' && !!act && !item.documentIds.includes(act)) || (item.key==='registration' && !!registrationDoc && !item.documentIds.includes(registrationDoc)) || assignee.trim() !== (item.owner || '') || comment.trim() !== (item.basis || '') ||
          (item.key === 'estimate' && (primary.trim() !== (lifecycle.primaryFunding || '') || reserve.trim() !== (lifecycle.reserveFunding || '')));
        const complete = <button type="button" className="button button--primary" aria-label={`Готово: ${def.title}`} onClick={() => mark(item, 'done')}>Отметить выполненным</button>;
        return <li ref={initialStep === item.key ? selectedRow : undefined} key={item.key} className={focused ? 'preparation-step step-card' : 'preparation-step'} data-current={initialStep === item.key && !done}>
          {focused ? <header className="step-card__heading">
            <span className={'status-badge status-badge--' + (done ? 'positive' : 'neutral')}>{done ? 'Выполнено' : notApplicable ? 'Не применяется' : 'Ожидает подтверждения'}</span>
            <h3>{def.title}</h3>
          </header> : <div className="preparation-step__row">
            <button type="button" className="preparation-step__title" aria-expanded={editing} onClick={() => editing ? setOpenStep(null) : open(item)}>
              <span>{def.number}</span><span className="preparation-step__caption"><strong>{done && def.key !== 'ppr' ? def.result : def.title}</strong>{owner && <small>{owner}</small>}</span><ChevronDown size={14} aria-hidden="true" />
            </button>
            {done || notApplicable ? <span className="preparation-step__done">{done && <Check size={16} />}{done ? 'Выполнено' : 'Не применяется'}</span>
              : <button type="button" className="button button--secondary" aria-label={`Готово: ${def.title}`} onClick={() => mark(item, 'done')}>Готово</button>}
          </div>}
          {editing && <div className="preparation-step__details modal-form">
            {(!blockers.length || !focused) && <p className="step-card__result">{focused || !done || def.key === 'ppr' ? def.result : def.title}</p>}
            {item.key === 'customer_acceptance' && <><label className="field">Акт передачи
              <select value={act || acts.find(d=>item.documentIds.includes(d.id))?.id || ''} onChange={e=>{setAct(e.target.value); setError('')}}>
                <option value="">Выберите подписанный акт</option>{acts.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
              </select></label><Link className="text-button" to={workspacePath(state.project.id,'project')+'#project-documents'}>Открыть документы</Link></>}
            {item.key === 'registration' && <><label className="field">Документ, подтверждающий регистрацию объекта
              <select value={registrationDoc || registrationDocs.find(d=>item.documentIds.includes(d.id))?.id || ''} onChange={e=>{setRegistrationDoc(e.target.value); setError('')}}>
                <option value="">Выберите подтверждение регистрации</option>{registrationDocs.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
              </select></label><p className="muted">Статус стройки 2.6 подтверждается только после отметки 3.3 и привязки документа о регистрации.</p><Link className="text-button" to={workspacePath(state.project.id,'project')+'#project-documents'}>Открыть документы</Link></>}
            {item.key === 'settlement' && <Link className="text-button" to={workspacePath(state.project.id,'finance')}>Сверить расчёты</Link>}
            {item.key === 'funding_approval' && <p className="muted">Зафиксируйте основание согласования в комментарии. Источники задаются в 0.8.</p>}
            {item.key === 'electricity' && <p className="muted">Укажите результат проверки в комментарии: электроснабжение есть, отсутствует или планируется. Проверка не означает подключение.</p>}
            {item.key === 'estimate' && <Link className="text-button" to={workspacePath(state.project.id, 'finance', 'internal-budget')}>Открыть смету</Link>}
            {item.key === 'estimate' && <div className="form-grid">
              <label className="field">Основные источники финансирования<input maxLength={1000} value={primary} onChange={event => setPrimary(event.target.value)} /></label>
              <label className="field">Резервные источники финансирования<input maxLength={1000} value={reserve} onChange={event => setReserve(event.target.value)} /></label>
            </div>}
            {item.key === 'contract' && !done && !notApplicable && state.documents?.some(doc => doc.fileKey && doc.status === 'signed' && doc.category === 'contract') && <p className="muted">Подписанный договор уже в документах проекта.</p>}
            {item.key === 'contract' && lifecycle.sourceLeadId && <Link className="text-button" to={workspacePath(state.project.id, 'project') + '#project-documents'}>Документы и подписанный договор</Link>}
            {item.key === 'ppr' && <div className="stage-quick__actions"><Link className="text-button" to={workspacePath(state.project.id, 'schedule')}>Открыть ППР</Link><Link className="text-button" to={workspacePath(state.project.id, 'finance', 'funding-calendar')}>Открыть график финансирования</Link></div>}
            {item.key === 'escrow' && <div className="step-card__funding">
              {!done && !notApplicable && !blockers.length && state.project.funding?.escrow?.deposited && <p className="muted">Наполнение подтверждено в финансах. Повторный ввод не нужен.</p>}
              {blockers.length > 0 && <ul>{blockers.map(text => <li key={text}>{text}</li>)}</ul>}
              <Link className={blockers.length ? 'button button--primary' : 'text-button'} to={workspacePath(state.project.id, 'finance', 'escrow-funding')}>{blockers.length ? state.project.funding?.escrow?.deposited ? 'Уточнить данные эскроу' : 'Указать поступление на эскроу' : 'Открыть данные эскроу'} <ArrowRight size={16} aria-hidden="true" /></Link>
            </div>}
            {focused && !done && !notApplicable && !blockers.length && complete}
            <div className="step-card__fields">
              <details><summary><UserRound size={17} /><span>Ответственный</span><small>{owner || 'Назначить'}</small><ChevronDown size={15} /></summary>
                <PersonField label="Ответственный за подэтап" value={assignee} people={people} onChange={setAssignee} />
              </details>
              <details><summary><MessageSquare size={17} /><span>Комментарий</span><small>{item.basis ? 'Посмотреть' : 'Добавить'}</small><ChevronDown size={15} /></summary>
                <label className="field">Комментарий (необязательно)<textarea rows={2} maxLength={3000} value={comment} onChange={event => setComment(event.target.value)} /></label>
              </details>
            </div>
            {changed && <button type="button" className="button button--secondary" onClick={() => mark(item)}>Сохранить изменения</button>}
            {(done || notApplicable) && canReopen && <button className="text-button" type="button" onClick={() => mark(item, 'pending')}>Вернуть в работу</button>}
          </div>}
        </li>;
      })}
    </ul>}
    {!embedded && expanded && state.project.funding?.route !== 'escrow' && phase === 'preparation' && <details className="preparation-settings">
      <summary>Настройки этапа</summary>
      {!lifecycle.sourceLeadId && <label>Тип проекта <select value={lifecycle.projectKind || 'customer'} onChange={event => {const projectKind = event.target.value as ProjectLifecycle['projectKind']; commit({ ...lifecycle, projectKind, ...(projectKind === 'investment' ? { usesEscrow: 'no' } : {}) });}}><option value="customer">Строительство для заказчика</option><option value="investment">Инвестиционный объект без заказчика</option></select></label>}
      <label>Используем эскроу? <select disabled={lifecycle.projectKind === 'investment'} value={lifecycle.usesEscrow} onChange={event => commit({ ...lifecycle, usesEscrow: event.target.value as ProjectLifecycle['usesEscrow'] })}><option value="unknown">Нужно уточнить</option><option value="yes">Да</option><option value="no">Нет</option></select></label>
    </details>}
    {!embedded && phase === 'preparation' && progress.pending.length === 0 && pendingReasons.length > 0 &&
      <p className="form-warning" role="alert">{pendingReasons.join(' ')}</p>}
    {phase==='preparation' && uncovered.length>0 && (!embedded || initialStep==='ppr') && <details className="form-warning"><summary>Без привязанного плана расходов · {uncovered.length}</summary><p>{uncovered.map(s=>s.name).join(' · ')}</p><Link to={workspacePath(state.project.id,'finance','funding-calendar')}>Проверить финансирование</Link></details>}
    {!embedded && nextPhase && canAdvance && <button type="button" className="button button--primary" onClick={() => commit({ ...lifecycle, phase: nextPhase })}>{phase === 'preparation' && position.started ? 'Подтвердить допуск' : phaseButton[phase as keyof typeof phaseButton]} <ArrowRight size={16} /></button>}
  </section>;
}
