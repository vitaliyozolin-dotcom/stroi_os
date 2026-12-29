import { stageFunding } from '../domain/project-controls.js';
import { useModuleRepository } from '../useModuleRepository';
import { createConstructionRepository } from '../infrastructure/module-project';
import { systemClock, runtimeIdGenerator } from '../infrastructure/runtime';
import { checkpointSnapshot, createQualityUseCases } from '../application/quality';
import { qualityUploader } from '../infrastructure/quality-upload';
import { canWaivePhoto, plannedShots, inspectionHint } from '../domain/construction/stage-validation.js';
import type { InspectionChoice } from '../application/stage-control';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AppState, Stage, UserRole } from '../entities/index';
import type { PageId } from '../presentation/navigation';
import { createStageControlUseCases, stageCommandSnapshot, type StageAction } from '../application/stage-control';
import { hasSavedObservation, planToday } from '../domain/construction/index.js';
import { stageCanStart, stageGaps } from '../domain/construction/index.js';
import { Field, Modal } from './Ui';
import { SchedulePaymentImpact } from './SchedulePaymentImpact';
import { previewStageControl } from '../application/schedule-payment-preview';
import { constructionLaunchBlockers } from '../domain/project-lifecycle.js';
import './project-lifecycle-dashboard.css';
import './stage-acceptance.css';

export function StageHandoff({ stage, stages, onOpen }: { stage: Stage; stages: Stage[]; onOpen: (id: string) => void }) {
  const handoff = stage.statusHistory?.at(-1)?.nextStage;
  const successor = handoff && stages.find(row => row.id === handoff.id);
  if (!successor || stage.status !== 'accepted') return null;
  const held = handoff.reason && ['not_ready', 'ready', 'blocked'].includes(successor.status) && !successor.actualStart;
  return <div>
    <p className="muted">{held ? `Автоматический старт отложен. ${handoff.reason}`
      : handoff.reason ? 'Следующий этап' : 'После приёмки автоматически начался этап'}</p>
    <button className="text-button" type="button" onClick={() => onOpen(successor.id)}>{successor.shortName || successor.name}</button>
  </div>;
}

export function StageControlModal(props: { state: AppState; stageId: string; action: StageAction; actor: string; role: UserRole; userId?: string; onChange: (s: AppState) => void; onClose: () => void; onNavigate?: (p: PageId) => void }) {
  const stage = props.state.stages.find((s) => s.id === props.stageId);
  if (!stage) return null;
  if (stage.status === 'accepted' && ['complete', 'accept', 'owner_accept'].includes(props.action)) return <Modal title="Этап уже принят" subtitle={stage.name} onClose={props.onClose}><p>Повторное подтверждение не требуется.</p><button className="button button--primary" type="button" onClick={props.onClose}>Готово</button></Modal>;
  const action = props.action === 'owner_accept' ? stage.status === 'awaiting_inspection' ? 'accept' : 'complete' : props.action;
  return <StageForm key={`${props.state.project.id}-${stage.id}-${action}`} {...props} action={action} />;
}
function StageForm({ state, stageId, action, actor, role, userId, onChange, onClose, onNavigate }: Parameters<typeof StageControlModal>[0]) {
  const repository = useModuleRepository(createConstructionRepository, state, onChange);
  const quality = createQualityUseCases(repository, { identity: { name: actor, role, id: userId }, clock: systemClock, ids: runtimeIdGenerator });
  const commands = createStageControlUseCases(repository, { name: actor, role, id: userId }, systemClock, runtimeIdGenerator);
  const stage = state.stages.find((s) => s.id === stageId)!;
  const [date, setDate] = useState(action === 'delay' ? (stage.forecastEnd >= planToday() ? stage.forecastEnd : '') : action === 'complete' ? stage.completedOn || planToday() : action === 'start' ? stage.actualStart || planToday() : planToday());
  const [note, setNote] = useState(action === 'accept' ? stage.completionNote || 'Результат проверен и принят.' : action === 'complete' ? 'Исполнитель подтвердил выполнение работы.' : '');
  const risk = action==='start' && role==='management' ? stageFunding(state, stageId, planToday()) : null;
  const [decision,setDecision] = useState('');
  const [unknownDate, setUnknownDate] = useState(false);
  const [tasks, setTasks] = useState<string[]>([]), [error, setError] = useState(''), [resolved, setResolved] = useState(false);
  const [remaining, setRemaining] = useState('');
  const [readyOn, setReadyOn] = useState(planToday());
  const [nextAction, setNextAction] = useState('');
  const [issueOwner, setIssueOwner] = useState(stage.responsible || '');
  const [openedState] = useState(() => stageCommandSnapshot(state, stageId));
  const hasRemaining = Boolean(stage.schedule && ['start', 'delay'].includes(action));
  const gaps = stageGaps(state, stageId);
  const reviewing = action === 'accept' && role === 'management' && stage.status === 'awaiting_inspection';
  const [shotLists, setShotLists] = useState<Record<string,string>>({});
  const [choices, setChoices] = useState<InspectionChoice[]>([]);
  const [returnNote, setReturnNote] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const inspections = reviewing ? choices.filter(c => gaps.checkpoints.some(p => p.id === c.id && JSON.stringify(p) === c.expected)) : [];
  const pending = reviewing && gaps.checkpoints.find(point => {
    const choice = inspections.find(c => c.id === point.id);
    return !choice || (choice.mode === 'waive' && !choice.reason?.trim());
  });

  const pendingChoice = pending ? inspections.find(c => c.id === pending.id) : undefined;
  const visibleTasks = gaps.tasks.filter(t => t.reviewerId || !reviewing || !gaps.checkpoints.some(p => t.id === 'auto-photo-' + p.id));
  const upload = async (id: string, files: File[]) => {
    if (!files.length || controller.current) return;
    const token = new AbortController();
    controller.current = token;
    setBusy(id); setError('');
    try {
      const result = await quality.upload({ checkpointId: id, expected: checkpointSnapshot(state, id), files }, qualityUploader, token.signal);
      if (!result.ok) setError(result.error);
    } finally { controller.current = null; setBusy(''); }
  };
  const commandNote = risk && decision.trim() ? 'Решение руководителя — ' + decision.trim().replace(/\s+/g, ' ') : note;
  const reviewedObservationOn = action === 'accept' && hasSavedObservation(stage) ? stage.completionObservedOn : undefined;
  const preview = role === 'management' && (state.treasury?.enabled || reviewing) ? previewStageControl(state, { stageId, action, input: { inspections, date, note: commandNote, reviewedObservationOn, tasks: unknownDate ? [] : tasks, completionDateUnknown: unknownDate, blockerResolved: resolved, ...(hasRemaining ? { remainingDays: Number(remaining), readyOn, nextAction, issueOwner } : {}) }, expected: openedState }, { name: actor, role, id: userId }, systemClock.now()) : null;
  const handoff = reviewing && preview?.ok ? preview.state.stages.find(row => row.id === stageId)?.statusHistory?.at(-1)?.nextStage : undefined;
  const successor = handoff && state.stages.find(row => row.id === handoff.id);
  const unfinished = visibleTasks.filter(task => !tasks.includes(task.id));
  const reviewHint = !reviewing ? '' : busy ? 'Дождитесь загрузки фото.' :
    stageCommandSnapshot(state, stageId) !== openedState ? 'Этап изменился. Закройте форму и проверьте его заново.' :
    !date || date > planToday() ? 'Откройте дату приёмки и выберите день не позже сегодняшнего.' :
    !note.trim() ? 'Откройте дату приёмки и заполните результат работы.' :
    stage.blocker && !resolved ? 'Подтвердите устранение препятствия или верните этап на доработку.' :
    pending ? (gaps.checkpoints.length > 1 ? pending.title + ' · ' : '') +
      inspectionHint(stage, pending, pendingChoice?.mode, pendingChoice?.reason) :
    unfinished.length ? 'Проверьте и отметьте выполненные задачи. Осталось ' + unfinished.length + ' · ' + unfinished[0].title :
    preview && !preview.ok ? preview.error : '';
  const waiting = Boolean(reviewHint || pending);
  const dateField = <Field label={unknownDate ? 'Дата наблюдения — к этому дню уже сделано' : action === 'delay' ? 'Ожидаемое окончание этапа' : action === 'accept' ? 'Дата приёмки' : action === 'start' ? 'Фактическое начало' : 'Дата факта'}><input required type="date" min={action === 'delay' ? planToday() : undefined} max={action !== 'delay' ? planToday() : undefined} value={date} onChange={(e) => setDate(e.target.value)} /></Field>;
  const remainingFields = hasRemaining && <><Field label="Осталось рабочих дней"><input required type="number" min={1} max={730} step={1} value={remaining} onChange={event => setRemaining(event.target.value)} /><small>Остаток на конец сегодня. Общий прогноз учитывает связи и бригады.</small></Field>
      {action === 'delay' && <><Field label="С какого дня можем продолжить"><input required type="date" min={planToday()} value={readyOn} onChange={event => setReadyOn(event.target.value)} /></Field><Field label="Ближайшее действие"><input required maxLength={1000} value={nextAction} onChange={event => setNextAction(event.target.value)} /></Field><Field label="Кто решает"><input required maxLength={120} value={issueOwner} onChange={event => setIssueOwner(event.target.value)} /></Field></>}
    </>;
  const labels = { start: 'Работы начались', not_started: 'Работы ещё не начались', complete: 'Подтверждаешь выполнение?', accept: 'Приёмка этапа', owner_accept: 'Подтвердить выполнение', delay: 'Что задерживает этап?', rework: 'Вернуть на доработку' };
  const submit = (event: FormEvent) => { event.preventDefault(); try {
    if (busy || waiting) return;
    if (stageCommandSnapshot(state, stageId) !== openedState) throw new Error('Этап обновился, пока форма была открыта. Откройте его заново перед сохранением.');
    if (action === 'start') { const launch = constructionLaunchBlockers(state); if (launch.length) throw new Error(`Сначала завершите подготовку: ${launch.join('; ')}`); }
    if (risk && decision.trim().length<3) throw new Error('Укажите основание старта или отложите работу.');
    const result = commands.control({ stageId, action, input: { inspections, date, note: commandNote, reviewedObservationOn, tasks: unknownDate ? [] : tasks, completionDateUnknown: unknownDate, blockerResolved: resolved, ...(hasRemaining ? { remainingDays: Number(remaining), readyOn, nextAction, issueOwner } : {}) }, expected: openedState });
    if (!result.ok) throw new Error(result.error);
    onClose();
  } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось сохранить'); } };
  const open = (p: PageId) => { onClose(); onNavigate?.(p); };
  if (reviewing && returnNote !== null) return <Modal title="Вернуть на доработку" subtitle={stage.name} onClose={onClose}>
    <form className="modal-form" onSubmit={e => {
      e.preventDefault();
      const result = commands.control({ stageId, action: 'rework', expected: openedState, input: { date: planToday(), tasks: [], note: returnNote } });
      if (!result.ok) setError(result.error); else onClose();
    }}>
      <Field label="Что нужно исправить (заполните для возврата)"><textarea required rows={3} maxLength={1000} value={returnNote} onChange={e => setReturnNote(e.target.value)}/></Field>
      {error && <p role="alert" className="danger-text">{error}</p>}
      <div className="modal__actions"><button type="button" className="button button--ghost" onClick={() => { setError(''); setReturnNote(null); }}>Назад</button>
      <button type="submit" className="button button--danger-soft" disabled={!returnNote.trim()}>Вернуть на доработку</button></div>
    </form></Modal>;
  return <Modal title={labels[action]} subtitle={stage.name} onClose={onClose}><form className="modal-form stage-control-form" data-review={reviewing || undefined} onSubmit={submit}>
    {action === 'start' && !stageCanStart(state, stage) && <p className="blocker-note">Начало заблокировано: сначала выполните обязательные условия предыдущих работ.</p>}
    {risk && <div className="form-warning" role="alert"><strong>Проверить финансирование</strong><p>{risk}</p>
      <Field label="Основание старта без покрытия"><select required value={decision} onChange={e=>setDecision(e.target.value)}>
        <option value="">Выберите основание</option>
        <option>Согласована отсрочка</option><option>Материалы уже на объекте</option>
        <option>Есть резервный источник</option><option>Разрешаю старт под свою ответственность</option>
      </select></Field>
      <small>Решение попадёт в историю этапа. Для переноса нажмите «Отмена».</small></div>}
    {action === 'not_started' && <p className="muted">Дата ниже — дата наблюдения, а не начало работ. Ожидаемый старт и остаток укажите в сверке. Факты выполнения и расходы не создаются.</p>}
    {action === 'complete' && <p className="stage-confirm-question">{stage.name}</p>}
    {reviewedObservationOn && <p className="muted">Выполнение уже подтверждено к {reviewedObservationOn.split('-').reverse().join('.')}. Точная дата окончания неизвестна. Приёмку запишем отдельно.</p>}
    {action === 'start' ? <>{dateField}{remainingFields}</> : <details className="stage-confirm-details" open={!['complete', 'accept'].includes(action)}><summary>{unknownDate ? 'Дата наблюдения' : action === 'accept' ? 'Дата приёмки' : 'Дата факта'}: {date ? date.split('-').reverse().join('.') : 'не указана'} · изменить</summary>
    {action === 'complete' && role === 'management' && !stage.completedOn && stage.schedule?.kind !== 'summary' && <label className="stage-check"><input type="checkbox" checked={unknownDate} onChange={e => setUnknownDate(e.target.checked)} /><span>Работа выполнена, точная дата окончания неизвестна</span></label>}
    {dateField}
    {unknownDate && <p className="muted">Запишем готовность на дату наблюдения. Точная дата выполнения, задачи и приёмка остаются неподтверждёнными.</p>}
    {remainingFields}
    <Field label={action === 'delay' ? 'Причина · кто решает · ближайшее действие' : reviewing ? 'Результат работы' : 'Результат / основание'}><textarea required rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Что сделано или что мешает; акт, замер, ссылка на подтверждение" /></Field>
    </details>}
    {stage.blocker && ['start', 'complete', 'accept'].includes(action) && <label className="stage-check"><input type="checkbox" checked={resolved} onChange={(e) => setResolved(e.target.checked)} /><span>Препятствие устранено: {stage.blocker}</span></label>}
    {['complete', 'accept'].includes(action) && <>
      {role === 'management' && state.procurement.filter(item => item.stageId === stageId && !['accepted','issued'].includes(item.status)).map(item =>
        <p className="muted" key={item.id}>Поставка без приёмки · {item.item} · {item.owner}</p>)}
      {!unknownDate && visibleTasks.length > 0 && <div className="stage-control-list"><strong>Отметьте действительно выполненные задачи</strong>{visibleTasks.map((t) => <label className="stage-check" key={t.id}><input type="checkbox" disabled={role !== 'management' && t.assigneeId !== userId} checked={tasks.includes(t.id)} onChange={(e) => setTasks(e.target.checked ? [...tasks, t.id] : tasks.filter((id) => id !== t.id))} /><span>{t.title}<small>{t.assigneeName}{t.reviewerId ? ' · с отдельной проверкой' : ''}</small></span></label>)}</div>}
       {reviewing && gaps.checkpoints.map(point => {
        const expected = JSON.stringify(point);
        const choice = inspections.find(c => c.id === point.id);
        const choose = (mode: InspectionChoice['mode'], reason?: string) => {
          setError('');
          setChoices(prev => [...prev.filter(c => c.id !== point.id), { id: point.id, expected, mode, reason }]);
        };
        const shots = plannedShots(stage, point);
        const missing = shots.length - point.photos.length;
        const ready = point.status !== 'rework' && missing <= 0 && (shots.length > 0 || Boolean(point.measurement?.trim()));
        const waiver = canWaivePhoto(stage, point) && !ready;
        return <section className="stage-control-list" key={point.id} style={{display:'grid',gap:10,minWidth:0}}>
          <strong>{point.title}</strong>
          {point.status === 'rework' && <small>Точка на доработке. Проверьте исправления в разделе «Качество».</small>}
          {point.note && <p>{point.note}</p>}
          {point.measurement && <p>Замер · {point.measurement}</p>}
          {choice?.mode !== 'waive' && shots.map((shot, i) => <small key={i}>{point.photos[i] ? '✓' : '○'} {shot}</small>)}
          {!!point.photos.length && <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>{point.photos.map(photo => {
            const url = photo.fileKey ? '/api/quality/file?projectId=' + encodeURIComponent(state.project.id) + '&key=' + encodeURIComponent(photo.fileKey)
              : /^data:image\/(?:jpeg|png|webp);base64,/i.test(photo.dataUrl ?? '') ? photo.dataUrl : '';
            return url ? <a key={photo.id} href={url} target="_blank" rel="noreferrer"><img style={{objectFit:'cover',borderRadius:10}} width={76} height={76} src={url} alt={photo.name}/></a> : <small key={photo.id}>{photo.name}</small>;
          })}</div>}
          {choice?.mode !== 'waive' && missing > 0 && <label className="button button--secondary">{busy === point.id ? 'Загрузка…' : 'Добавить фото · осталось ' + missing}
            <input hidden disabled={!!busy} type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={e => { void upload(point.id, Array.from(e.target.files ?? [])); e.target.value = ''; }}/></label>}
          {choice?.mode !== 'waive' && !point.requiredShots.length && !point.measurement?.trim() && !point.photos.length && <details className="shot-settings">
            <summary>{shots.length ? 'Уточнить список кадров' : 'Задать список кадров'}</summary>
            <Field label="Каждый кадр с новой строки"><textarea rows={3} value={shotLists[point.id] ?? shots.join('\n')} onChange={e => setShotLists({...shotLists, [point.id]:e.target.value})}/></Field>
            <button className="button button--secondary" type="button" disabled={!!busy} onClick={() => {
            const result = quality.update({ checkpointId: point.id, expected: checkpointSnapshot(state, point.id), patch: { requiredShots: (shotLists[point.id] ?? shots.join('\n')).split('\n') }, summary: 'Задан список кадров для проверки · ' + point.title });
            setError(result.ok ? '' : result.error);
          }}>Сохранить список</button></details>}
          {ready && <label className="stage-check"><input type="checkbox" checked={choice?.mode === 'evidence'} onChange={e => e.target.checked ? choose('evidence') : setChoices(prev => prev.filter(c => c.id !== point.id))}/><span>Проверил, принять {point.photos.length ? 'с фото' : 'по замеру'}<small>Результат будет доступен заказчику</small></span></label>}
          {waiver && <><label className="stage-check"><input type="checkbox" checked={choice?.mode === 'waive'} onChange={e => e.target.checked ? choose('waive','') : setChoices(prev => prev.filter(c => c.id !== point.id))}/><span>{point.photos.length ? 'Принять без остальных фото' : 'Принять без фото'}</span></label>
            {choice?.mode === 'waive' && <div className="waiver-reason">
              <strong>Основание приёмки без фото</strong>
              <small>Выберите основание или напишите своё. Оно сохранится в истории этапа.</small>
              <div className="waiver-options">
                {['Личный осмотр', 'Отчёт исполнителя'].map(reason =>
                  <button type="button" className="button button--secondary" key={reason}
                    aria-pressed={choice.reason === reason}
                    onClick={() => choose('waive', reason)}>{reason}</button>)}
              </div>
              <Field label="Основание (обязательно)"><textarea required rows={2} maxLength={500}
                placeholder="Как проверили результат?" value={choice.reason ?? ''}
                onChange={e => choose('waive', e.target.value)}/></Field>
            </div>}</>}
          {point.status === 'rework' && onNavigate && <button className="text-button" type="button" onClick={() => open('quality')}>Открыть качество</button>}
          {!ready && !shots.length && !waiver && point.status !== 'rework' && <small>{inspectionHint(stage, point)}</small>}
        </section>;
      })}
      {reviewing && <button type="button" className="button button--ghost review-return" disabled={!!busy} onClick={() => { setError(''); setReturnNote(''); }}>Вернуть на доработку</button>}
      {!reviewing && gaps.checkpoints.length > 0 && <div className="stage-control-list"><strong>Осталось принять контрольные точки</strong>{gaps.checkpoints.map((p) => <p key={p.id}>{p.title}</p>)}{onNavigate && <button type="button" className="text-button" onClick={() => open('quality')}>Открыть качество</button>}</div>}
      {role === 'foreman' && <p className="muted">Здесь показаны доступные вам задачи. Полную готовность этапа проверяет сервер; принимает управление.</p>}
      {action === 'complete' && <p className="muted">Передадим работу на проверку. Следующий этап запустится после приёмки, если выполнены условия старта.</p>}
      {successor && <p className="muted" role="status">{handoff.reason
        ? `Этап «${successor.shortName || successor.name}» не начнётся автоматически. ${handoff.reason}`
        : `После приёмки автоматически начнётся этап «${successor.shortName || successor.name}». Дата начала — сегодня.`}</p>}

    </>}
    <SchedulePaymentImpact before={state} preview={state.treasury?.enabled ? preview : null} role={role} />
    {error && <p className="danger-text" role="alert">{error}</p>}
    <div className="modal__actions">
      {reviewHint && <small className="review-hint" role="status">{reviewHint}</small>}
      <button type="button" className="button button--ghost" onClick={onClose}>{action === 'complete' ? 'Не выполнено' : 'Отмена'}</button><button className="button button--primary" type="submit" disabled={!!busy || waiting}>{reviewedObservationOn ? 'Принять без точной даты' : reviewing ? 'Принять этап' : action === 'complete' ? 'Подтверждаю' : 'Сохранить'}</button></div>
  </form></Modal>;
}
