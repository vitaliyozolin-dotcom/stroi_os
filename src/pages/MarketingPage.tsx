import './marketing-funnel.css';
import { nextSalesStage, salesStages, escrowFundingBlockers } from '../domain/sales-workflow.js';
import { PersonField } from '../components/ProjectAssignments';
import type { RemoteProjectSnapshot } from '../application';
import { Link } from 'react-router';
import { LeadQualificationForm } from '../components/LeadQualificationForm';
import { LeadWebsiteConfiguration } from '../components/LeadWebsiteConfiguration';
import { readVelaLeadConfiguration } from '../domain/vela-lead-configuration';
import { leadHandoffBlockers, lifecycleItemBlockers, milestoneKeys } from '../domain/project-lifecycle.js';
import type { LeadQualification } from '../domain/marketing';
import { workspacePath } from '../presentation/navigation';
import { useModuleRepository } from '../useModuleRepository';
import { createSalesRepository } from '../infrastructure/module-project';
import { prepareWebsiteLeads, leadSnapshot, marketingStages as stageOrder, marketingStageLabels as stageLabels, marketingSourceLabels as sourceLabels } from '../domain/marketing';
import { requestApi } from '../infrastructure/api-http';
import { createMarketingUseCases } from '../application';
import { runtimeIdGenerator, systemClock } from '../infrastructure/runtime';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BadgeRussianRuble,
  CalendarClock,
  CheckCircle2,
  CircleUserRound,
  Filter,
  Globe2,
  Phone,
  Plus,
  Target,
  UsersRound,
} from 'lucide-react';
import { formatDateTime, money, shortMoney } from '../presentation/formatting';
import type { AppState, Lead, LeadSource, LeadStage, UserRole } from '../entities/index';
import { Field, MetricCard, Modal, SectionHeader, StatusBadge } from '../components/Ui';

const landLabels: Record<NonNullable<Lead['landStatus']>, string> = {
  unknown: 'Не уточнено',
  owned: 'Участок есть',
  searching: 'Подбирает участок',
  reserved: 'Участок забронирован',
};
const mortgageLabels: Record<NonNullable<Lead['mortgageStatus']>, string> = {
  unknown: 'Не уточнено',
  not_needed: 'Без ипотеки',
  needed: 'Нужна ипотека',
  approved: 'Ипотека одобрена',
};

const stageTone = (stage: LeadStage): 'neutral' | 'positive' | 'warning' | 'danger' | 'blue' => {
  if (stage === 'won' || stage === 'escrow_funded') return 'positive';
  if (stage === 'lost') return 'danger';
  if (stage === 'estimate' || stage === 'negotiation') return 'blue';
  if (stage === 'new') return 'warning';
  return 'neutral';
};

export function MarketingPage({ salesOnly, isOwner, state, actor, role, focusId, onChange, onServerSnapshot }: { salesOnly?:boolean; isOwner?: boolean; state: AppState; actor: string; role: UserRole; focusId?: string | null; onChange: (next: AppState) => void; onServerSnapshot?: (snapshot: RemoteProjectSnapshot) => void }) {
  const marketing = createMarketingUseCases(useModuleRepository(createSalesRepository, state, onChange), { name: actor, role }, systemClock, runtimeIdGenerator);
  const latest = useRef(marketing); latest.current = marketing;
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [handoffTarget, setHandoffTarget] = useState<{id:string;code:string;name:string} | null>(null);
  const [commandError, setCommandError] = useState('');
  const [importError, setImportError] = useState('');
  const [importAttempt, setImportAttempt] = useState(0);
  const [draftProjectId, setDraftProjectId] = useState(state.project.id);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [stageFilter, setStageFilter] = useState<LeadStage | 'all' | 'contracted' | 'active'>('all');
  const [form, setForm] = useState({ name: '', phone: '', email: '', source: 'manual' as LeadSource, budget: '', houseArea: '', region: '', landStatus: 'unknown' as NonNullable<Lead['landStatus']>, mortgageStatus: 'unknown' as NonNullable<Lead['mortgageStatus']>, nextAction: 'Позвонить и квалифицировать заявку', nextActionAt: '', owner: actor, projectManager: '', notes: '' });

  type LinkRef = {id:string;project:string;title:string;linked:boolean};
  const [includeTests,setIncludeTests] = useState(false);
  const scope = JSON.stringify([state.project.id,actor,!!isOwner,!!salesOnly]);
  const [loaded, setInbox] = useState<{scope:string; incoming:Lead[]; raw:unknown[]; links:LinkRef[]} | null>(null);
  const inbox = loaded?.scope === scope ? loaded : null;
  useEffect(() => {
    if (!isOwner && !salesOnly) return;
    const controller = new AbortController();
    setImportError('');
    void requestApi('/api/leads?projectId=ikioma-sales&links=1', { cache:'no-store', signal:controller.signal }).then(async response => {
      if (!response.ok) throw Error();
      const body = await response.json();
      const parsed = prepareWebsiteLeads(body, [], actor);
      if (!parsed.ok || !Array.isArray(body.links)) throw Error();
      if (!controller.signal.aborted) setInbox({scope,incoming:parsed.incoming,raw:body.leads,links:body.links});
    }).catch(() => { if (!controller.signal.aborted) setImportError('Не удалось загрузить заявки сайта.'); });
    return () => controller.abort();
  }, [state.project.id, importAttempt, isOwner, salesOnly, actor]);
  const attach = (lead:Lead) => {
    if (!inbox || inbox.links.some(row => row.id === lead.id) || state.leads.some(row => row.id === lead.id)) return;
    const leads = inbox.raw.filter(item => (item as {id:string}).id === lead.id);
    const managers = state.settings.users.filter(u=>u.status==='active' && u.role==='sales');
    const result = latest.current.execute({action:'import',projectId:state.project.id,
      manager:managers.length===1 && !isTest(lead) ? managers[0].name : undefined,
      response:{leads}});
    if (!result.ok) setImportError(result.error);
    else setSelectedId(lead.id);
  };
  const sharedIds = new Set(inbox?.incoming.map(row => row.id));
  const isTest = (lead:Lead) => /^(?:тест|test)(?:\s|$|[-_0-9])/iu.test(lead.name.trim());
  const scopedLeads = state.leads.filter(lead => !sharedIds.has(lead.id) || lead.projectId || state.project.lifecycle?.sourceLeadId === lead.id ||
    !inbox?.links.some(row => row.id === lead.id && row.project !== state.project.id));

  useEffect(() => {
    if (focusId && state.leads.some((lead) => lead.id === focusId)) setSelectedId(focusId);
  }, [focusId, state.leads]);

  const tests = scopedLeads.filter(isTest);
  const projectLeads = includeTests ? scopedLeads : scopedLeads.filter(lead=>!isTest(lead));
  const isActive = (lead: Lead) => !['won', 'escrow_funded', 'lost', 'deferred'].includes(lead.stage);
  const gaps = (lead:Lead) => isActive(lead) ? [!lead.owner?.trim() && 'Нет ответственного', !lead.projectManager?.trim() && 'Нет менеджера', !lead.nextActionAt ? 'Нет срока' : Date.parse(lead.nextActionAt)<Date.now() ? 'Срок прошёл' : ''].filter(Boolean).join(' · ') : '';
  const review = projectLeads.filter(l=>gaps(l));
  const visible = useMemo(() => projectLeads
    .filter((lead) => stageFilter === 'all' || (stageFilter === 'active' && isActive(lead)) || lead.stage === stageFilter || stageFilter === 'contracted' && ['won', 'escrow_funded'].includes(lead.stage))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [stageFilter, projectLeads]);
  const active = projectLeads.filter(isActive);
  const won = projectLeads.filter((lead) => ['won', 'escrow_funded'].includes(lead.stage));
  const pipeline = active.reduce((sum, lead) => sum + (lead.budget ?? 0), 0);
  const conversion = projectLeads.length ? Math.round(won.length / projectLeads.length * 100) : 0;
  const selected = state.leads.find((lead) => lead.id === selectedId) ?? null;

  const addLead = (event: FormEvent) => {
    event.preventDefault();
    const result = marketing.execute({ action: 'create', projectId: draftProjectId, draft: { ...form, budget: form.budget.trim() ? Number(form.budget) : undefined, houseArea: form.houseArea.trim() ? Number(form.houseArea) : undefined } });
    if (!result.ok) { setCommandError(result.error); return; }
    setCommandError('');
    setShowForm(false);
    setForm({ ...form, name: '', phone: '', email: '', budget: '', houseArea: '', region: '', owner: actor, projectManager: '', notes: '' });
  };

  const updateLead = (leadId: string, patch: LeadQualification & { stage?: LeadStage }) => {
    if (patch.stage) {
      const lead = state.leads.find(row => row.id === leadId);
      if (!lead || lead.stage === patch.stage) return;
      if (patch.stage === 'preparation' && !lead.projectId) { if(salesOnly){setCommandError('Открыть проект может руководитель.');return;} void prepareProject(lead); return; }
      if (milestoneKeys[patch.stage]) { void confirmMilestone(lead, patch.stage); return; }
    }
    const result = marketing.execute(patch.stage ? { action: 'stage', leadId, stage: patch.stage, expected: leadSnapshot(state, leadId) } : { action: 'qualify', leadId, patch, expected: leadSnapshot(state, leadId) });
    setCommandError(result.ok ? '' : result.error);
  };
  const prepareProject = async (lead: Lead) => {
    setCommandError(''); setHandoffBusy(true);
    try {
      const blockers = leadHandoffBlockers(lead);
      if (blockers.length && !lead.projectId) throw new Error(blockers.join(' '));
      const response = await requestApi('/api/leads/prepare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sourceProjectId: state.project.id, leadId: lead.id, expectedLead: JSON.stringify(lead) }) });
      const body = await response.json();
      if (!response.ok || !body.project) throw new Error(body.message || 'Не удалось передать обращение в проект.');
      setHandoffTarget(body.project);
      if (body.sourceSnapshot && onServerSnapshot) onServerSnapshot(body.sourceSnapshot);
      else if (body.sourceSnapshot) onChange(body.sourceSnapshot.state);
    } catch (error) { setCommandError(error instanceof Error ? error.message : 'Не удалось передать обращение в проект.'); }
    finally { setHandoffBusy(false); }
  };
  const confirmMilestone = async (lead: Lead, stage: LeadStage) => {
    if (!lead.projectId) { setCommandError('Сначала передайте квалифицированную заявку руководителю проекта в расчёт (0.7).'); return; }
    const expected = leadSnapshot(state, lead.id);
    setCommandError(''); setHandoffBusy(true);
    try {
      const response = await requestApi(`/api/state?projectId=${encodeURIComponent(lead.projectId)}`, { cache: 'no-store' });
      const body = await response.json();
      const target = body.snapshot?.state as AppState | undefined;
      if (!response.ok || target?.project.lifecycle?.sourceLeadId !== lead.id) throw new Error('Не удалось проверить связанный проект.');
      const item = target.project.lifecycle.items.find(row => row.key === milestoneKeys[stage]);
      if (item?.status !== 'done') throw new Error('Откройте связанный проект и подтвердите результат в этапе 00. Статус заявки обновится автоматически.');
      if (stage === 'won' && lifecycleItemBlockers(target, 'contract').length) throw new Error('Подтвердите подписанный договор в документах проекта.');
      if (stage === 'escrow_funded' && escrowFundingBlockers(target).length) throw new Error(escrowFundingBlockers(target).join(' '));
      const result = latest.current.execute({ action: 'stage', leadId: lead.id, expected, stage });
      if (!result.ok) setCommandError(result.error);
    } catch (error) { setCommandError(error instanceof Error ? error.message : 'Не удалось проверить результат.'); }
    finally { setHandoffBusy(false); }
  };
  const people = state.settings.users.filter(user => user.status === 'active' && user.role !== 'client').map(user => user.name);
  return (
    <div className="page-stack marketing-page">
      {importError && <p role="alert">{importError} <button type="button" onClick={() => setImportAttempt(value => value + 1)}>Повторить загрузку заявок</button></p>}
      {commandError && !showForm && !selected && <p role="alert">{commandError}</p>}
      <section className="page-title-row">
        <div>
          <h1>Клиенты и воронка</h1>
        </div>
        <button type="button" className="button button--primary" onClick={() => { setDraftProjectId(state.project.id); setCommandError(''); setShowForm(true); }}><Plus size={18} /> Добавить заявку</button>
      </section>

      {isOwner && <LeadChatSettings/>}
      {isOwner && <Link className="text-button" to={workspacePath(state.project.id,'agency')}>Маркетинг · Отчёты агентства →</Link>}
      {(isOwner || salesOnly) && inbox && <details className="compact-group">
        <summary>Заявки сайта · {inbox.incoming.length} · без объекта {inbox.incoming.filter(l=>!inbox.links.some(x=>x.id===l.id)&&!state.leads.some(x=>x.id===l.id)).length}</summary>
        <p>Одна строка на обращение. Прежние копии доступны по ссылкам. В показатели объекта входят его собственные и связанные заявки.</p>
        <button type="button" className="text-button" onClick={()=>setImportAttempt(n=>n+1)}>Обновить</button>
        {inbox.incoming.map(lead=>{
          const links=inbox.links.filter(x=>x.id===lead.id);
          const local=state.leads.find(x=>x.id===lead.id);
          return <div key={lead.id} className="entity-detail-card" style={{overflowWrap:'anywhere'}}>
            <strong>{lead.name} · {stageLabels[local?.stage ?? lead.stage]}{isTest(lead) && ' · Тест по имени'}</strong>
            <p>{formatDateTime(lead.createdAt)} · {lead.phone}</p>
            {!local && !links.length && <small>Для назначения ответственного выберите объект.</small>}
            {links.length>1 && <small>Есть в нескольких объектах · {links.length}. Сверьте привязку перед передачей.</small>}
            {gameEstimate(lead.notes)}
            {lead.notes && <details><summary>Что выбрал клиент</summary><p style={{whiteSpace:'pre-line'}}>{lead.notes}</p></details>}
            {local && <button className="text-button" type="button" onClick={()=>setSelectedId(lead.id)}>Открыть в этом объекте</button>}
            {links.filter(x=>x.project!==state.project.id).map(x=><p key={x.project}><Link to={workspacePath(x.project,'marketing',lead.id)}>{x.title}</Link></p>)}
            {!links.length && !local && <button type="button" className="text-button" onClick={()=>attach(lead)}>Привязать к объекту «{state.project.name}»</button>}
          </div>;
        })}
      </details>}
      {(isOwner || salesOnly) && !inbox && !importError ? <p role="status">Сверяем заявки сайта с объектами…</p> : <>
      {(isOwner || salesOnly) && !inbox && <p>Показаны только локальные данные. Возможны копии из других объектов.</p>}
      {tests.length>0 && <label className="compact-group"><input type="checkbox" checked={includeTests} onChange={event=>setIncludeTests(event.target.checked)}/> Учитывать тестовые обращения по имени · {tests.length}</label>}
      <div className="a-brief"><div><small>В работе</small><strong>{active.length}</strong></div><div><small>Договоры</small><strong>{won.length}</strong></div><div><small>Конверсия</small><strong>{conversion}%</strong></div></div>
      <details className="compact-group"><summary>Показатели продаж</summary>
      <section className="metric-grid">
        <MetricCard label="Новые заявки" value={`${projectLeads.filter((lead) => lead.stage === 'new').length}`} detail={<span>требуют первичного контакта</span>} icon={UsersRound} onClick={() => setStageFilter('new')} />
        <MetricCard label="Активная воронка" value={shortMoney(pipeline)} detail={<span>{active.length} потенциальных проектов</span>} icon={BadgeRussianRuble} onClick={() => setStageFilter('active')} />
        <MetricCard label="Договоры" value={`${won.length}`} detail={<span>Суммы договоров — в связанных проектах</span>} icon={CheckCircle2} tone="positive" onClick={() => setStageFilter('contracted')} />
        <MetricCard label="Конверсия в договор" value={`${conversion}%`} detail={<span>по всем заведённым обращениям</span>} icon={Target} tone="dark" onClick={() => setStageFilter('contracted')} />
      </section>
      </details>

      <details className="compact-group"><summary>Воронка заявок</summary>
      <section className="panel marketing-funnel-panel">
        <SectionHeader eyebrow="Сквозной путь" title="Воронка заявок" action={<button type="button" className="text-button" onClick={() => setStageFilter('all')}><Filter size={15} /> Сбросить фильтр</button>} />
        <div className="marketing-funnel">
          {salesStages.map(({ key: stage, code, label }) => {
            const leads = projectLeads.filter((lead) => lead.stage === stage);
            return (
              <button type="button" className={stageFilter === stage ? 'marketing-funnel__step marketing-funnel__step--active' : 'marketing-funnel__step'} key={stage} onClick={() => setStageFilter(stage)}>
                <span>{code}</span><div><strong>{label}</strong><small>{leads.length} · {shortMoney(leads.reduce((sum, lead) => sum + (lead.budget ?? 0), 0))}</small></div>
              </button>
            );
          })}
        </div>
      </section>
      </details>

      {!!review.length && <details className="compact-group"><summary>Заявки для контроля · {review.length}</summary>
        {review.map(lead=><p key={lead.id}><button className="text-button" type="button" onClick={()=>{setHandoffTarget(null);setSelectedId(lead.id)}}>{lead.name}</button> · {gaps(lead)}</p>)}
      </details>}
      <section className="panel leads-panel">
        <SectionHeader eyebrow="CRM" title={stageFilter === 'all' ? 'Все обращения' : stageFilter === 'active' ? 'Активная воронка' : stageFilter === 'contracted' ? 'Заключённые договоры' : stageLabels[stageFilter]} action={<span className="count-badge">{visible.length}</span>} />
        <div className="lead-list">
          {visible.map((lead) => (
            <button type="button" className="lead-row" key={lead.id} onClick={() => { setHandoffTarget(null); setSelectedId(lead.id); }}>
              <span className="lead-row__avatar"><CircleUserRound size={20} /></span>
              <div className="lead-row__main"><strong>{lead.name}</strong><small>{lead.phone} · {sourceLabels[lead.source]}{lead.region ? ` · ${lead.region}` : ''}</small><small>Поступила: {formatDateTime(lead.createdAt)}</small><small>Менеджер · {lead.projectManager?.trim() || 'Не назначен'}</small></div>
              <span><StatusBadge label={stageLabels[lead.stage]} tone={stageTone(lead.stage)} /></span>
              <div className="lead-row__next"><small>Следующее действие</small><strong>{lead.nextAction}</strong>{lead.nextActionAt && <span><CalendarClock size={13} /> {formatDateTime(lead.nextActionAt)}</span>}</div>
              <strong className="lead-row__budget">{lead.budget ? money(lead.budget) : ''}</strong>
              <ArrowRight size={18} />
            </button>
          ))}
          {!visible.length && <div className="table-empty">На этом этапе заявок пока нет.</div>}
        </div>
      </section>

      </>}
      {showForm && (
        <Modal title="Новая заявка" subtitle="Заявка сразу попадёт в общую воронку и будет сохранена в облаке." onClose={() => setShowForm(false)}>
          <form className="modal-form" onSubmit={addLead}>{commandError && <p role="alert" className="form-warning">{commandError}</p>}
            <div className="form-grid"><Field label="Имя клиента"><input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field><Field label="Телефон"><input required value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="+7 999 000-00-00" /></Field></div>
            <div className="form-grid"><Field label="Email"><input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></Field><Field label="Источник"><select value={form.source} onChange={(event) => setForm({ ...form, source: event.target.value as LeadSource })}>{Object.entries(sourceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field></div>
            <div className="form-grid form-grid--three"><Field label="Бюджет, ₽"><input type="number" min="0" value={form.budget} onChange={(event) => setForm({ ...form, budget: event.target.value })} /></Field><Field label="Площадь, м²"><input type="number" min="0" value={form.houseArea} onChange={(event) => setForm({ ...form, houseArea: event.target.value })} /></Field><Field label="Район"><input value={form.region} onChange={(event) => setForm({ ...form, region: event.target.value })} /></Field></div>
            <div className="form-grid"><Field label="Земельный участок"><select value={form.landStatus} onChange={(event) => setForm({ ...form, landStatus: event.target.value as NonNullable<Lead['landStatus']> })}>{Object.entries(landLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field><Field label="Финансирование"><select value={form.mortgageStatus} onChange={(event) => setForm({ ...form, mortgageStatus: event.target.value as NonNullable<Lead['mortgageStatus']> })}>{Object.entries(mortgageLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></Field></div>
            <div className="form-grid"><Field label="Следующее действие"><input value={form.nextAction} onChange={(event) => setForm({ ...form, nextAction: event.target.value })} /></Field><Field label="Когда"><input type="datetime-local" value={form.nextActionAt} onChange={(event) => setForm({ ...form, nextActionAt: event.target.value })} /></Field></div>
            <div className="form-grid"><PersonField label="Чей лид" value={form.owner} people={people} onChange={owner => setForm({ ...form, owner })} /><PersonField label="Менеджер проекта" value={form.projectManager} people={people} onChange={projectManager => setForm({ ...form, projectManager })} /></div>
            <Field label="Комментарий"><textarea rows={3} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></Field>
            <div className="modal__actions"><button type="button" className="button button--ghost" onClick={() => setShowForm(false)}>Отмена</button><button type="submit" className="button button--primary"><Plus size={17} /> Создать заявку</button></div>
          </form>
        </Modal>
      )}

      {selected && (
        <Modal wide title={selected.name} subtitle={`${sourceLabels[selected.source]} · создана ${formatDateTime(selected.createdAt)}`} onClose={() => setSelectedId(null)}>
          {commandError && <p role="alert" className="form-warning">{commandError}</p>}<div className="entity-detail-grid">
            <section className="entity-detail-card"><small>Контакт</small><strong><Phone size={16} /> {selected.phone}</strong><span>{selected.email ?? 'Email не указан'}</span></section>
            <section className="entity-detail-card"><small>Параметры дома</small><strong>{selected.houseArea ? `${selected.houseArea} м²` : 'Площадь не указана'}</strong><span>{selected.region ?? 'Район не указан'}</span></section>
            <section className="entity-detail-card"><small>Потенциал</small><strong>{selected.budget ? money(selected.budget) : 'Не оценён'}</strong><span>Чей лид · {selected.owner || 'Не указан'}</span></section>
            <section className="entity-detail-card entity-detail-card--editable"><small>Земельный участок</small><select aria-label="Статус земельного участка" value={selected.landStatus ?? 'unknown'} onChange={(event) => updateLead(selected.id, { landStatus: event.target.value as NonNullable<Lead['landStatus']> })}>{Object.entries(landLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select><span>Можно уточнить прямо в карточке</span></section>
            <section className="entity-detail-card entity-detail-card--editable"><small>Ипотека</small><select aria-label="Статус ипотеки" value={selected.mortgageStatus ?? 'unknown'} onChange={(event) => updateLead(selected.id, { mortgageStatus: event.target.value as NonNullable<Lead['mortgageStatus']> })}>{Object.entries(mortgageLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select><span>Нужна ли помощь с одобрением</span></section>
          </div>
          {gameEstimate(selected.notes) ?? <LeadWebsiteConfiguration configuration={readVelaLeadConfiguration(selected.notes)} notes={selected.notes} />}
          <LeadQualificationForm people={people} objects={state.orderRelations?.objects} key={selected.id} lead={selected} onSave={patch => updateLead(selected.id, { ...patch, qualification: { ...patch.qualification, updatedAt: new Date().toISOString(), updatedBy: actor } })} />
          {!salesOnly && (selected.projectId || handoffTarget) && <div className="entity-detail-section"><strong>Связанный проект</strong><p><Link to={workspacePath(selected.projectId || handoffTarget!.id, 'project')}>{handoffTarget?.code || 'Открыть'} · {handoffTarget?.name || 'Подготовка объекта'}</Link></p></div>}
          <div className="entity-detail-section"><span className="eyebrow">Статус заявки</span><h3>{stageLabels[selected.stage]}</h3>{selected.stageEnteredAt && <small>В этом статусе с {formatDateTime(selected.stageEnteredAt)}</small>}{selected.previousStage === 'site_visit' && <small>Прежний этап · Выезд</small>}{selected.stage === 'new' && <p>Через календарный месяц без смены статуса заявка перейдёт в отложенный спрос.</p>}<div className="stage-choice">{stageOrder.map((stage) => <button type="button" key={stage} disabled={handoffBusy} className={selected.stage === stage ? 'active' : ''} onClick={() => updateLead(selected.id, { stage })}>{stageLabels[stage]}</button>)}</div></div>
          <div className="entity-detail-section"><span className="eyebrow">Следующий шаг</span><h3>{selected.nextAction}</h3><p>{selected.nextActionAt ? formatDateTime(selected.nextActionAt) : 'Срок не задан'}</p></div>
          <div className="modal__actions"><button type="button" className="button button--secondary" onClick={() => window.location.href = `tel:${selected.phone.replace(/\s/g, '')}`}><Phone size={17} /> Позвонить</button>{!['escrow_funded', 'lost', 'deferred'].includes(selected.stage) && <button type="button" className="button button--primary" disabled={handoffBusy} onClick={() => updateLead(selected.id, { stage: nextSalesStage(selected.stage) })}>{handoffBusy ? 'Проверяем…' : selected.stage === 'qualified' ? 'Передать в расчёт' : 'Следующий статус'} <ArrowRight size={17} /></button>}</div>
        </Modal>
      )}
    </div>
  );
}

type LeadChat={id:string;title:string};
function LeadChatSettings(){
  const [chats,setChats]=useState<LeadChat[]>([]);
  const [current,setCurrent]=useState<LeadChat|null>(null);
  const [id,setId]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const candidate=chats.find(c=>c.id===id);
  const refresh=async(save:boolean)=>{
    if (busy || (save && !candidate)) return;
    setBusy(true);setMessage('');
    try {
      const response=await requestApi('/api/leads?destination=telegram',save?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,title:candidate?.title,previous:current?.id??''})}:{cache:'no-store'});
      const data=await response.json();
      if(!response.ok || !data.ok) throw Error();
      setChats(data.candidates);setCurrent(data.current);setId('');
      setMessage(save?'Канал новых заявок сохранён.':data.candidates.length?'':'Добавьте бота в группу и отправьте ему команду в чате. Затем обновите список.');
    }catch{setMessage('Не удалось проверить группу. Обновите список и проверьте доступ бота.');}
    finally{setBusy(false);}
  };
  return <details className="compact-group" onToggle={e=>{if(e.currentTarget.open)void refresh(false)}}>
    <summary>Telegram для новых заявок сайта</summary>
    {current && <p>Подключена группа {current.title} · {current.id}</p>}
    <button className="text-button" type="button" disabled={busy} onClick={()=>void refresh(false)}>Обновить список</button>
    {!!chats.length && <Field label="Группа за последние сутки"><select value={id} onChange={e=>setId(e.target.value)}>
      <option value="">Выберите группу</option>{chats.map(c=><option key={c.id} value={c.id}>{c.title} · {c.id}</option>)}
    </select></Field>}
    {candidate && <><p>Участники группы «{candidate.title}» будут получать имя, контакты и комментарий клиента. Другие уведомления останутся в прежнем чате.</p>
    <button className="button button--primary" type="button" disabled={busy} onClick={()=>void refresh(true)}>Подключить эту группу</button></>}
    {message && <p role="status">{message}</p>}
  </details>;
}

// Frozen "До ключей" v5 amounts in thousands of roubles. Only show itemisation
// when the amounts reconcile with the actual quote carried by the website.
function gameEstimate(notes?: string | null) {
  const match = notes?.match(/utm_source=ikioma-game · utm_campaign=(vela|kelosi) · utm_content=≈(\d+) тыс ₽\s+([^\n]{1,90}?)\s+([0-9a-z]{28})(?![0-9a-z])/);
  if (!match) return null;
  const [, campaign, amount, description, code] = match;
  const values = Array.from({length:14}, (_,i)=>parseInt(code.slice(i*2,i*2+2),36)-8);
  const [lot, preparation, project, pack, roof, facade, yard,  , , , decor, options] = values;
  if (values.some((v,i)=>v < (i===8||i===9?-8:i>=12?-4:0) || v>[3,15,2,2,2,2,2,3,8,8,2,7,4,4][i])) return null;
  if (campaign==='vela' ? project!==1 : project!==2 || pack!==2) return null;
  const title = project===1?'Вела':'Келози';
  const levels = ['Коробка','С инженерией','Под ключ'];
  const locations = ['В лесу','У озера','У города','Свой участок'];
  const land = [790,1650,2300,0][lot];
  type Line = [string,number,string?];
  const house: Line[] = project===1 ? [
    ['Домокомплект',1725],['Фундамент',228],['Монтаж',450],['Кровля',490],['Окна с ламинацией',528],['Фасад',538],
  ] : [['Коробка с монтажом',4320]];
  if (pack>=1) house.push(['Инженерия',project===1?1580:1780,'Электрика, отопление, водоснабжение, канализация, скважина и септик']);
  if (pack===2) house.push(['Отделка и сантехника',project===1?1910:1940,'Чистовая отделка и сантехника']);
  const site: Line[] = [['Земля · '+locations[lot],land]];
  const works: Line[] = [['Подключение электричества',240],['Подъезд',310],['Выравнивание',145],['Расчистка',90]];
  works.forEach((item,i)=>{if(preparation & (1<<i))site.push(item)});
  const extras: Line[] = [];
  if (facade) extras.push([facade===1?'Сливочный фасад':'Фасад «Орех»',[0,65,95][facade]]);
  if (roof) extras.push([roof===1?'Кровля «Терракота»':'Кровля «Хвоя»',[0,35,45][roof]]);
  if (pack===2 && decor) extras.push([decor===1?'Интерьер «Сканди»':'Интерьер «Графит»',[0,120,180][decor]]);
  if (yard) extras.push([yard===1?'Сад':'Детская площадка',[0,115,145][yard]]);
  if (options&1) extras.push(['Гриль с площадкой',95]);
  if (options&2) extras.push(['Навес для машины',235]);
  if (options&4) extras.push(['Баня',1290]);
  const sum = (parts:Line[])=>parts.reduce((n,item)=>n+item[1],0);
  const total = sum(house)+sum(site)+sum(extras);
  if(total!==Number(amount) || !description.includes(String(sum(house)))) return null;
  const price = (n:number)=>(n*1000).toLocaleString('ru-RU')+' ₽';
  const group = (name:string,parts:Line[])=> <section style={{minWidth:0}}>
    <div style={{display:'flex',justifyContent:'space-between',gap:8,fontWeight:700,color:'#19523a',padding:'8px 0'}}><span>{name}</span><span style={{whiteSpace:'nowrap'}}>{price(sum(parts))}</span></div>
    {parts.map(([label,value,info])=><div key={label} style={{padding:'5px 0',borderTop:'1px solid #dfe7df'}}>
      <div style={{display:'flex',justifyContent:'space-between',gap:8}}><span>{label}</span><span style={{fontWeight:600,whiteSpace:'nowrap'}}>{price(value)}</span></div>
      {info && <div style={{fontSize:13,color:'#53685c',marginTop:3}}>{info}</div>}
    </div>)}
  </section>;
  return <section aria-label="Расчёт из игры ИКИОМА" style={{gridColumn:'1 / -1',width:'100%',boxSizing:'border-box',borderRadius:16,background:'#f6f8f3',padding:16,color:'#163326',fontSize:15,lineHeight:1.4,textAlign:'left'}}>
    <div style={{color:'#456552',fontWeight:600}}>ИКИОМА · Заявка из игры «До ключей»</div>
    <div style={{display:'flex',justifyContent:'space-between',gap:8,flexWrap:'wrap',fontSize:21,fontWeight:750,margin:'4px 0'}}>
      <span>{title} · {levels[pack]} · {locations[lot]}</span><span>{price(total)}</span>
    </div>
    <div>Фасад — {['дерево','сливочный','орех'][facade]} · кровля — {['графит','терракота','хвоя'][roof]}{pack===2?' · интерьер — '+['тёплый','сканди','графит'][decor]:''} · {['лужайка','сад','детский двор'][yard]}</div>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,290px),1fr))',gap:18,marginTop:6}}>
      {group('Дом',house)}{group('Участок и работы',site)}{extras.length>0&&group('Дополнения',extras)}
    </div>
    <div style={{marginTop:12,color:'#526757',fontSize:14}}>Ориентир из игры без процентов. {pack>0?'Цены пакетов указаны целиком. ':''}Итоговую смету уточняет инженер.</div>
    <a className="text-button" href={'https://ikioma-keys.ozolin.chatgpt.site/#home='+code} target="_blank" rel="noopener noreferrer">Открыть дом в 3D</a>
  </section>;
}
