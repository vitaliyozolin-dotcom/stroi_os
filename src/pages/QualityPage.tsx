import { displayCode } from '../domain/task-coverage.js';
import { plannedShots, pendingAfterAcceptance } from '../domain/construction/stage-validation.js';
import { inspectionCategory } from '../domain/construction/stage-validation.js';
import { qualityUploader } from '../infrastructure/quality-upload';
import { createQualityUseCases, checkpointSnapshot } from '../application/quality';
import { createConstructionRepository } from '../infrastructure/module-project';
import { useModuleRepository } from '../useModuleRepository';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Clock3,
  Eye,
  FileImage,
  FlaskConical,
  ImagePlus,
  Images,
  Maximize2,
  RotateCcw,
  Ruler,
  ScanLine,
  Send,
  ShieldCheck,
  Tag,
  UserRound,
  ZoomIn,
} from 'lucide-react';
import { formatDateTime } from '../presentation/formatting';
import type { StateChangeSink } from '../application';
import { runtimeIdGenerator, systemClock } from '../infrastructure/runtime';
import './operations-pages.css';
import type { AppState, CheckpointStatus, EvidencePhoto, UserRole } from '../entities/index';
import { ProgressBar, StatusBadge, Modal, Field } from '../components/Ui';

const checkpointLabels: Record<CheckpointStatus, string> = {
  pending: 'Не начат',
  in_review: 'На проверке',
  accepted: 'Принят',
  rework: 'Доработка',
};

const checkpointTone = (status: CheckpointStatus): 'neutral' | 'positive' | 'danger' | 'blue' => {
  if (status === 'accepted') return 'positive';
  if (status === 'rework') return 'danger';
  if (status === 'in_review') return 'blue';
  return 'neutral';
};

const standardIcons = [Camera, ScanLine, ZoomIn, Ruler, Tag, FlaskConical, RotateCcw];

export function QualityPage({ state, role, actor, focusId, onChange }: { state: AppState; role: UserRole; actor: string; focusId?: string | null; onChange: StateChangeSink }) {
  const quality = createQualityUseCases(useModuleRepository(createConstructionRepository, state, onChange), { identity: { name: actor, role }, clock: systemClock, ids: runtimeIdGenerator });
  const uploadAbort = useRef<AbortController | null>(null);
  useEffect(() => () => { uploadAbort.current?.abort(); }, [state.project.id]);
  const records = useMemo(() => state.checkpoints.map(point => {
    const stage = state.stages.find(row => row.id === point.stageId);
    return { ...point, requiredShots: plannedShots(stage, point), reconciliation: pendingAfterAcceptance(stage, point) };
  }), [state.checkpoints, state.stages]);
  const active = records.filter(p => !p.reconciliation);
  const defaultCheckpoint = active.find(p => p.status === 'in_review') ?? active[0] ?? records[0];
  const [selectedId, setSelectedId] = useState(defaultCheckpoint?.id ?? '');
  const [filter, setFilter] = useState<'all' | CheckpointStatus>('all');
  const [requirePhotos, setRequirePhotos] = useState(false);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [checklistText, setChecklistText] = useState('');
  const [checklistError, setChecklistError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState('');
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const previewUrlsRef = useRef(previewUrls);
  previewUrlsRef.current = previewUrls;
  useEffect(() => {
    if (focusId && state.checkpoints.some((item) => item.id === focusId)) setSelectedId(focusId);
  }, [focusId, state.checkpoints]);
  useEffect(() => {
    if (!state.checkpoints.some((item) => item.id === selectedId) && defaultCheckpoint) setSelectedId(defaultCheckpoint.id);
  }, [defaultCheckpoint, selectedId, state.checkpoints]);
  useEffect(() => () => {
    Object.values(previewUrlsRef.current).forEach((url) => URL.revokeObjectURL(url));
  }, []);
  const selected = records.find((item) => item.id === selectedId) ?? defaultCheckpoint;
  const visible = records.filter(item => filter === 'all' || item.status === filter);

  if (!selected) {
    return (
      <div className="page-stack operations-page">
        <section className="page-title-row">
          <div>
            <span className="eyebrow">{displayCode(state.project)} · Приёмка работ</span>
            <h1>Контроль качества</h1>
            <p>Здесь появятся фотофиксация, замеры, замечания и результаты независимой приёмки.</p>
          </div>
        </section>
        <section className="panel">
          <div className="task-empty">
            <ShieldCheck size={30} />
            <strong>Контрольных точек пока нет</strong>
            <p>Они создаются автоматически при переводе этапа в работу. Сначала откройте график и запустите первый этап.</p>
          </div>
        </section>
      </div>
    );
  }

  const selectedStage = state.stages.find((stage) => stage.id === selected.stageId);

  const updateCheckpoint = (patch: Partial<AppState['checkpoints'][number]>, activityText?: string, tone: 'neutral' | 'positive' | 'warning' = 'neutral') => {
    const result = quality.update({ checkpointId: selected.id, expected: checkpointSnapshot(state, selected.id), patch, summary: activityText, tone });
    if (!result.ok) setUploadMessage(result.error);
  };

  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    setUploadMessage('');
    const remaining = Math.max(0, selected.requiredShots.length - selected.photos.length);
    const replacingRework = remaining === 0 && selected.status === 'rework';
    const slots = replacingRework ? selected.requiredShots.length : remaining;
    const selectedFiles = Array.from(files).filter((file) => ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)).slice(0, slots);
    try {
      if (!selectedFiles.length) { setUploadMessage('Все обязательные кадры уже загружены'); return; }
      const controller = new AbortController(); uploadAbort.current = controller;
      const result = await quality.upload({ checkpointId: selected.id, expected: checkpointSnapshot(state, selected.id), files: selectedFiles }, qualityUploader, controller.signal);
      if (!result.ok) { setUploadMessage(result.error); return; }
      const photos = result.photos;
      const nextPreviews = Object.fromEntries(photos.map((photo, index) => [photo.id, URL.createObjectURL(selectedFiles[index])]));
      setPreviewUrls((current) => ({ ...current, ...nextPreviews }));
      setUploadMessage(photos.length ? (replacingRework ? 'Предыдущий комплект заменён повторной фиксацией' : `Добавлено фото: ${photos.length}`) : 'Все обязательные кадры уже загружены');
    } catch {
      setUploadMessage('Не удалось загрузить фото. Допустимы JPG, PNG или WebP до 12 МБ.');
    } finally {
      setUploading(false);
    }
  };

  const submitForReview = () => {
    updateCheckpoint({ status: 'in_review', submittedAt: new Date().toISOString() }, `Отчёт «${selected.title}» отправлен на проверку`);
  };

  const accept = () => {
    updateCheckpoint({ status: 'accepted', acceptedAt: new Date().toISOString(), clientVisible: true }, `Контрольная точка «${selected.title}» принята`, 'positive');
  };

  const returnForRework = () => {
    updateCheckpoint({ status: 'rework', note: selected.note || 'Требуется устранить замечание и повторить фотофиксацию' }, `Контрольная точка «${selected.title}» возвращена на доработку`, 'warning');
  };

  const completedShots = Math.min(selected.photos.length, selected.requiredShots.length);
  const canSubmit = (selected.requiredShots.length > 0 || Boolean(selected.measurement?.trim())) && completedShots >= selected.requiredShots.length;
  const completionPercent = selected.requiredShots.length ? completedShots / selected.requiredShots.length * 100 : 0;
  const photoUrl = (photo: EvidencePhoto) => previewUrls[photo.id]
    || (photo.fileKey ? `/api/quality/file?projectId=${encodeURIComponent(state.project.id)}&key=${encodeURIComponent(photo.fileKey)}` : '')
    || (/^data:image\/(?:jpeg|png|webp);base64,/i.test(photo.dataUrl ?? '') ? photo.dataUrl ?? '' : '');

  return (
    <div className="page-stack operations-page">
      <section className="page-title-row">
        <div>
          <span className="eyebrow">{displayCode(state.project)} · Приёмка работ</span>
          <h1>Контроль качества</h1>
          <p>Фото по текущим работам запрашиваются у ответственного. Здесь — проверка результата и замечания.</p>
        </div>
        <div className="quality-head-stat"><ShieldCheck size={21} /><span><small>Принято контрольных точек</small><strong>{active.filter(item => item.status === 'accepted').length}{active.length > 0 && ' из ' + active.length}</strong></span></div>
      </section>

      {records.length > active.length && <div className="operations-context" role="status"><span>Сверка по принятым этапам · {records.length - active.length}. Эти точки сохранены отдельно от текущих проверок. Повторно принимать работы не нужно.</span></div>}
      <section className="operations-summary">
        <article><small>Ожидают фото</small><strong>{active.filter(point => point.status !== 'accepted' && point.photos.length < point.requiredShots.length).length}</strong><span>По списку конкретной работы</span></article>
        <article><small>На приёмке</small><strong>{state.checkpoints.filter(point => point.status === 'in_review').length}</strong><span>Нужно решение проверяющего</span></article>
        <article><small>Замечания</small><strong>{state.checkpoints.filter(point => point.status === 'rework').length}</strong><span>Исправление и повторная проверка</span></article>
      </section>

      <section className="quality-layout">
        <article className="panel checkpoint-register">
          <div className="checkpoint-register__head">
            <div><span className="eyebrow">Реестр</span><h2>Контрольные точки</h2></div>
            <div className="segmented-control segmented-control--wrap">
              {(['all', 'in_review', 'rework', 'accepted'] as const).map((value) => <button key={value} className={filter === value ? 'active' : ''} onClick={() => setFilter(value)}>{value === 'all' ? 'Все' : checkpointLabels[value]}</button>)}
            </div>
          </div>
          <div className="checkpoint-list">
            {visible.map((checkpoint) => {
              const stage = state.stages.find((item) => item.id === checkpoint.stageId);
              const completeness = checkpoint.requiredShots.length ? checkpoint.photos.length / checkpoint.requiredShots.length * 100 : 0;
              return (
                <button type="button" className={`checkpoint-row ${checkpoint.id === selected.id ? 'checkpoint-row--selected' : ''}`} key={checkpoint.id} onClick={() => { setSelectedId(checkpoint.id); setUploadMessage(''); }}>
                  <span className={`checkpoint-row__icon checkpoint-row__icon--${checkpoint.status}`}>{checkpoint.status === 'accepted' ? <CheckCircle2 size={19} /> : checkpoint.status === 'rework' ? <AlertTriangle size={19} /> : checkpoint.status === 'in_review' ? <Eye size={19} /> : <Camera size={19} />}</span>
                  <span className="checkpoint-row__body">
                    <span className="checkpoint-row__title"><strong>{checkpoint.title}</strong><StatusBadge label={checkpoint.reconciliation ? 'Сверка' : checkpointLabels[checkpoint.status]} tone={checkpointTone(checkpoint.status)} /></span>
                    <small>{stage?.shortName} · {checkpoint.zone}</small>
                    <span className="checkpoint-row__progress">{checkpoint.reconciliation ? <em>Этап принят · фото в архиве {checkpoint.photos.length}</em> : checkpoint.photoWaiver ? <em>Решение руководителя</em> : checkpoint.requiredShots.length > 0 ? <><ProgressBar value={completeness} tone={checkpoint.status === 'rework' ? 'red' : 'green'} /><em>{checkpoint.photos.length}/{checkpoint.requiredShots.length}</em></> : <em>{checkpoint.photos.length ? "Загружено фото · "+checkpoint.photos.length : "Список кадров не задан"}</em>}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </article>

        <article className="panel checkpoint-detail">
          <div className="checkpoint-detail__head">
            <div><span className="eyebrow">{selectedStage?.name} · {selected.zone}</span><h2>{selected.title}</h2></div>
            <StatusBadge label={selected.reconciliation ? 'Сверка' : checkpointLabels[selected.status]} tone={checkpointTone(selected.status)} />
          </div>
          <div className="checkpoint-detail__people">
            <span><UserRound size={16} /><small>Исполнитель</small><strong>{selected.assignee || 'Не назначен'}</strong></span>
            <span><ShieldCheck size={16} /><small>Проверяет</small><strong>{selected.reviewer || 'Не назначен'}</strong></span>
          </div>

          {selected.photoWaiver && <div className="operations-context"><span>Принято без полного комплекта фото · {selected.photoWaiver.actor} · {formatDateTime(selected.photoWaiver.at)}<br/>{selected.photoWaiver.reason}</span></div>}
          {selected.status === 'rework' && <div className="quality-warning"><AlertTriangle size={19} /><div><strong>Возвращено на доработку</strong><p>{selected.note}</p></div></div>}
          {selected.measurement && <div className="measurement-card"><Ruler size={19} /><div><small>Контрольный замер</small><strong>{selected.measurement}</strong>{selected.status === 'accepted' && <span><Check size={14} /> подтверждено</span>}</div></div>}

          {selected.reconciliation && <div className="operations-context"><span>Этап уже принят. Подтверждение этой точки не зафиксировано. Сохранено фото · {selected.photos.length}. Не учитывается как новая заявка.</span></div>}
          {!selected.reconciliation && !selected.photoWaiver && !selected.measurement?.trim() && selected.requiredShots.length === 0 && <div className="quality-warning"><AlertTriangle size={19} /><div><strong>Нужен список проверки</strong><p>Руководитель определяет нужные кадры для этой работы. Пустой список не означает, что контроль пройден.</p></div></div>}
          {role === 'management' && !selected.reconciliation && selected.status !== 'accepted' && selected.photos.length === 0 && <button type="button" className="button button--secondary" onClick={() => { setRequirePhotos(inspectionCategory(selectedStage,selected) === 'required'); setChecklistText(selected.requiredShots.join('\n')); setChecklistError(''); setChecklistOpen(true); }}>Настроить список кадров</button>}
          {!selected.reconciliation && state.tasks.some(task => task.id === `auto-photo-${selected.id}` && !['done', 'canceled'].includes(task.status)) && <div className="operations-context"><Camera size={18} /><span>Задача собрать фото создана для ответственного. Доставка запроса зависит от подключённого канала.</span></div>}
          {!selected.reconciliation && !selected.photoWaiver && selected.requiredShots.length > 0 && <>
          <div className="evidence-head">
            <div><strong>Фотофиксация</strong><span>{selected.requiredShots.length ? completedShots + ' из ' + selected.requiredShots.length + ' обязательных кадров' : 'Список кадров не задан'}</span></div>
            {!selected.photoWaiver && <strong>{Math.round(completionPercent)}%</strong>}
          </div>
          <ProgressBar value={completionPercent} tone={selected.status === 'rework' ? 'red' : 'green'} />

          </>}
          <div className="evidence-grid">
            {selected.requiredShots.map((shot, index) => {
              const photo = selected.photos[index];
              if (!photo && (selected.reconciliation || selected.photoWaiver)) return null;
              const source = photo ? photoUrl(photo) : '';
              return (
                <div className={`evidence-tile ${photo ? 'evidence-tile--filled' : ''}`} key={`${selected.id}-${shot}`}>
                  {source ? <img src={source} alt={shot} /> : photo ? <div className={`evidence-placeholder evidence-placeholder--${(index % 4) + 1}`}><FileImage size={23} /><span>{String(index + 1).padStart(2, '0')}</span></div> : <div className="evidence-empty"><ImagePlus size={21} /><span>{String(index + 1).padStart(2, '0')}</span></div>}
                  <div><strong>{shot}</strong>{photo && <small>{formatDateTime(photo.capturedAt)}</small>}</div>
                  {source && <button type="button" aria-label="Открыть фото" onClick={() => window.open(source, '_blank', 'noopener,noreferrer')}><Maximize2 size={15} /></button>}
                </div>
              );
            })}
          </div>

          {selected.submittedAt && <div className="submission-meta"><Clock3 size={15} /> Отправлено {formatDateTime(selected.submittedAt)}{selected.acceptedAt ? ` · принято ${formatDateTime(selected.acceptedAt)}` : ''}</div>}

          {role !== 'client' && !selected.reconciliation && selected.status !== 'accepted' && (
            <div className="quality-actions">
              {!canSubmit && selected.requiredShots.length > 0 && <small role="status">Для проверки добавьте ещё {selected.requiredShots.length - completedShots} фото. Следующий кадр — {selected.requiredShots[completedShots]}.</small>}
              {selectedStage?.status === 'awaiting_inspection' && role === 'management' && !canSubmit && inspectionCategory(selectedStage,selected) === 'visual' && <small>Для решения без фото откройте «График строительства» → этап → «Принять этап».</small>}
              {role === 'foreman' && selected.status === 'in_review' && <small>Отчёт уже отправлен. Дождитесь решения проверяющего.</small>}
              {selected.requiredShots.length > 0 && (!canSubmit || selected.status === 'rework') && <label className={`button button--secondary ${uploading ? 'button--disabled' : ''}`}><Images size={17} /> {uploading ? 'Загружаем…' : 'Добавить фото'}<input hidden disabled={uploading} type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => { void uploadFiles(event.target.files); event.target.value = ''; }} /></label>}
              {uploadMessage && <span className="upload-message" role="status" aria-live="polite">{uploadMessage}</span>}
              {role === 'foreman' && <button className="button button--primary" type="button" disabled={!canSubmit || selected.status === 'in_review'} onClick={submitForReview}><Send size={17} /> {selected.status === 'in_review' ? 'Отчёт на проверке' : 'Отправить на проверку'}</button>}
              {role === 'management' && selected.status === 'in_review' && <div className="action-pair"><button className="button button--danger-soft" type="button" onClick={returnForRework}><RotateCcw size={17} /> Вернуть</button><button className="button button--primary" type="button" disabled={!canSubmit} onClick={accept}><Check size={17} /> Принять</button></div>}
              {role === 'management' && selected.status !== 'in_review' && <button className="button button--primary" type="button" disabled={!canSubmit} onClick={submitForReview}><Send size={17} /> Отправить на проверку</button>}
            </div>
          )}

          <div className="client-visibility"><Eye size={17} /><div><strong>{selected.clientVisible ? 'Будет в кабинете клиента' : 'Пока скрыто от клиента'}</strong><p>Клиент увидит только принятый отчёт, без внутренних замечаний.</p></div></div>
        </article>
      </section>

      <div className="operations-context"><ShieldCheck size={18} /><span>Фото, замеры и документы подтверждают результат. Приёмка и оплата учитываются отдельно.</span></div>
      {checklistOpen && <Modal title="Фото для приёмки" subtitle={selected.title} onClose={() => setChecklistOpen(false)}><form className="modal-form" onSubmit={event => { event.preventDefault(); const result = quality.update({ checkpointId: selected.id, expected: checkpointSnapshot(state, selected.id), patch: { controlCategory: requirePhotos ? 'required' : 'visual', requiredShots: checklistText.split('\n') }, summary: `Уточнены требования фото: ${selected.title}` }); if (!result.ok) { setChecklistError(result.error); return; } setChecklistOpen(false); }}><Field label="Вид контроля"><select value={requirePhotos ? 'required' : 'visual'} onChange={e => setRequirePhotos(e.target.value === 'required')}>
        {inspectionCategory(selectedStage,selected)==='visual' && <option value="visual">Визуальный · допускается решение руководителя</option>}
        <option value="required">Обязательные подтверждения · без отмены</option>
      </select></Field><Field label="Один необходимый кадр — одна строка"><textarea rows={7} value={checklistText} onChange={event => setChecklistText(event.target.value)} placeholder={"Общий вид результата\nУзел крепления\nКонтрольный замер"} /></Field>{checklistError && <p role="alert" className="form-warning">{checklistError}</p>}<div className="modal__actions"><button type="button" className="button button--ghost" onClick={() => setChecklistOpen(false)}>Отмена</button><button type="submit" className="button button--primary">Сохранить</button></div></form></Modal>}
    </div>
  );
}
