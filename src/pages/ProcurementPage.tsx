import { displayCode } from '../domain/task-coverage.js';
import { EntryCheck, normalized, useQuickEntry } from '../components/EntryCheck';
import './operations-pages.css';
import { planToday } from '../domain/construction/index.js';
import { useModuleRepository } from '../useModuleRepository';
import { createSupplyRepository } from '../infrastructure/module-project';
import { outstandingAmountFor, paidAmountFor } from '../domain/finance-totals.js';
import { procurementSnapshot } from '../domain/procurement-workflow';
import { createProcurementUseCases } from '../application';
import { runtimeIdGenerator, systemClock } from '../infrastructure/runtime';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Check,
  ChevronRight,
  ClipboardList,
  PackageCheck,
  Plus,
  Search,
  ShoppingCart,
  Truck,
  Warehouse,
} from 'lucide-react';
import { formatDate, money } from '../presentation/formatting';
import type { AppState, ProcurementStatus, UserRole } from '../entities/index';
import { Field, MetricCard, Modal, SectionHeader, StatusBadge } from '../components/Ui';
import { CounterpartyModal } from '../components/CounterpartyModal';

const statusOrder: ProcurementStatus[] = ['need', 'rfq', 'ordered', 'in_transit', 'delivered', 'accepted', 'issued'];
import { supplyTiming } from '../domain/supply-timing';
const statusLabels: Record<ProcurementStatus, string> = {
  need: 'Потребность',
  rfq: 'Сбор цен',
  ordered: 'Заказано',
  in_transit: 'В пути',
  delivered: 'Доставлено',
  accepted: 'Принято',
  issued: 'Выдано в работу',
};

const toneForStatus = (status: ProcurementStatus): 'neutral' | 'positive' | 'warning' | 'blue' => {
  if (status === 'accepted' || status === 'issued') return 'positive';
  if (status === 'in_transit' || status === 'delivered') return 'blue';
  if (status === 'need' || status === 'rfq') return 'warning';
  return 'neutral';
};

const dateAfterDays = (days: number) => {
  const value = new Date(planToday() + 'T12:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};

export function ProcurementPage({ state, role, actor, focusId, onChange }: { state: AppState; role: UserRole; actor: string; focusId?: string | null; onChange: (next: AppState) => void }) {
  const procurement = createProcurementUseCases(useModuleRepository(createSupplyRepository, state, onChange), { name: actor, role }, systemClock, runtimeIdGenerator);
  const [requirementProjectId, setRequirementProjectId] = useState(state.project.id);
  const [requirementError, setRequirementError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [filter, setFilter] = useState<'active' | 'all' | 'risk' | 'soon'>('soon');
  const [statusFilter, setStatusFilter] = useState<ProcurementStatus | null>(null);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [counterpartyId, setCounterpartyId] = useState<string | null>(null);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [receiptForm, setReceiptForm] = useState({ received: '', accepted: '', expected: '', note: '' });
  const [workflowError, setWorkflowError] = useState('');
  const [quoteExpected, setQuoteExpected] = useState('');
  const [quoteForId, setQuoteForId] = useState<string | null>(null);
  const [quoteForm, setQuoteForm] = useState({ supplierId: '', amount: '', deliveryDays: '', paymentTerms: '', source: 'Коммерческое предложение', comment: '' });
  const [form, setForm] = useState({ budgetLineId: '', stageId: state.stages[0]?.id ?? '', item: '', quantity: '', unit: 'шт', neededBy: dateAfterDays(14), budget: '', supplierId: '', owner: state.project.foreman || actor });
  useEffect(() => {
    if (focusId && state.procurement.some((item) => item.id === focusId)) setSelectedId(focusId);
  }, [focusId, state.procurement]);

  useQuickEntry(state.project.id,kind=>{if(kind==='supply' && role!=='client'){setRequirementProjectId(state.project.id);setShowForm(true)}});
  const choices = state.budgetLines.filter(line => line.stageIds.includes(form.stageId));
  const today = planToday();
  const alerts = useMemo(() => {
    const rows = new Map<string, Set<string>>();
    const sources = (item:AppState['procurement'][number]) => item.sourceDocumentId && Array.isArray(item.sourceRows)
      ? item.sourceRows.map(row=>JSON.stringify([item.sourceDocumentId,row])) : [];
    for (const item of state.procurement) for (const key of sources(item)) {
      const ids = rows.get(key) ?? new Set<string>();
      ids.add(item.id); rows.set(key,ids);
    }
    const result = new Map<string,string>();
    for (const item of state.procurement) {
      const issues = ['accepted','issued'].includes(item.status) ? [] :
        [item.risk, supplyTiming(item,state.stages.find(s=>s.id===item.stageId))];
      if (!['accepted','issued'].includes(item.status)) {
        if(item.neededBy && item.neededBy<today && item.status!=='delivered') issues.push('Срок поставки прошёл');
        if(item.quantityKnown===false || !item.quantity) issues.push('Уточнить количество');
        if(role==='management' && (item.budgetKnown===false || !item.budget && !item.budgetKnown)) issues.push('Уточнить бюджет');
        if(sources(item).some(key=>(rows.get(key)?.size||0)>1)) issues.push('Одна строка сметы в нескольких заявках. Сверьте состав до заказа');
      }
      const message = issues.filter(Boolean).join(' · ');
      if (message) result.set(item.id,message);
    }
    return result;
  }, [state.procurement, state.stages, today, role]);
  const visibleItems = useMemo(() => state.procurement.filter((item) => {
    if (filter === 'soon' && (['accepted', 'issued'].includes(item.status) || item.neededBy && item.neededBy > dateAfterDays(14))) return false;
    if (statusFilter && item.status !== statusFilter) return false;
    if (filter === 'active' && ['accepted', 'issued'].includes(item.status)) return false;
    if (filter === 'risk' && !alerts.has(item.id)) return false;
    return `${item.item} ${item.supplier}`.toLocaleLowerCase('ru').includes(search.toLocaleLowerCase('ru'));
  }), [filter, search, state.procurement, statusFilter, alerts]);

  const metrics = {
    active: state.procurement.filter((item) => !['accepted', 'issued'].includes(item.status)).length,
    transit: state.procurement.filter((item) => item.status === 'in_transit').length,
    risks: alerts.size,
    accepted: state.procurement.filter((item) => ['accepted', 'issued'].includes(item.status)).length,
  };

  const addRequirement = (event: FormEvent) => {
    event.preventDefault();
    const result = procurement.createRequirement({ projectId: requirementProjectId, draft: { ...form, quantity: Number(form.quantity), budget: Number(form.budget), budgetKnown: form.budget.trim() !== '' } });
    if (!result.ok) { setRequirementError(result.error); return; }
    setShowForm(false);
    setForm({ ...form, budgetLineId: '', item: '', quantity: '', budget: '', supplierId: '' });
  };

  const moveNext = (id: string) => {
    const item = state.procurement.find(row => row.id === id);
    if (item && ['in_transit', 'delivered'].includes(item.status)) {
      setReceiptId(id); setReceiptForm({ received: String(item.receivedQuantity ?? 0), accepted: String(item.acceptedQuantity ?? 0), expected: item.expectedDeliveryDate ?? '', note: item.receiptNote ?? '' }); setSelectedId(null); return;
    }
    const result = procurement.change({ action: 'advance', itemId: id, expected: procurementSnapshot(state, id) });
    setWorkflowError(result.ok ? '' : result.error);
  };
  const selected = state.procurement.find(item => item.id === selectedId) ?? null;
  const selectQuote = (quoteId: string) => {
    if (!selected) return;
    const result = procurement.change({ action: 'select', itemId: selected.id, quoteId, expected: procurementSnapshot(state, selected.id, true) });
    setWorkflowError(result.ok ? '' : result.error);
  };
  const addQuote = (event: FormEvent) => {
    event.preventDefault();
    if (!quoteForId) return;
    const result = procurement.change({ action: 'quote', itemId: quoteForId, expected: quoteExpected, ...quoteForm, amount: Number(quoteForm.amount), deliveryDays: Number(quoteForm.deliveryDays) });
    if (!result.ok) { setWorkflowError(result.error); return; }
    setWorkflowError('');
    setQuoteForId(null); setSelectedId(quoteForId);
    setQuoteForm({ supplierId: '', amount: '', deliveryDays: '', paymentTerms: '', source: 'Коммерческое предложение', comment: '' });
  };

  return (
    <div className="page-stack operations-page">
      {workflowError && !quoteForId && !selected && <p role="alert" className="form-warning">{workflowError}</p>}
      <section className="page-title-row">
        <div>
          <span className="eyebrow">{displayCode(state.project)} · Материалы к началу работ</span>
          <h1>Снабжение и материалы</h1>
          <p>Что нужно заказать, когда материал приедет и кто отвечает за поставку.</p>
        </div>
        {role !== 'client' && <button type="button" data-tour="procurement-add" className="button button--primary" onClick={() => { setRequirementProjectId(state.project.id); setRequirementError(''); setShowForm(true); }}><Plus size={18} /> Создать потребность</button>}
      </section>

      <div className="a-brief"><div><small>Активные</small><strong>{metrics.active}</strong></div><div><small>В пути</small><strong>{metrics.transit}</strong></div><div><small>С риском</small><strong>{metrics.risks}</strong></div></div>
      <details className="compact-group"><summary>Показатели поставок</summary><section className="metric-grid">
        <MetricCard label="Активные позиции" value={String(metrics.active)} detail="Потребности и открытые поставки" icon={ClipboardList} onClick={() => { setFilter('active'); setStatusFilter(null); }} />
        <MetricCard label="Сейчас в пути" value={String(metrics.transit)} detail="Ожидаем доставку на объект" icon={Truck} onClick={() => { setFilter('all'); setStatusFilter('in_transit'); }} />
        <MetricCard label="Риски поставки" value={String(metrics.risks)} detail="Требуют решения ответственного" icon={AlertTriangle} tone={metrics.risks ? 'warning' : 'default'} onClick={() => { setFilter('risk'); setStatusFilter(null); }} />
        <MetricCard label="Принято позиций" value={String(metrics.accepted)} detail="Поставка проверена на объекте" icon={PackageCheck} onClick={() => { setFilter('all'); setStatusFilter('accepted'); }} />
      </section></details><details className="panel supply-pipeline-panel">
        <summary>Все статусы поставок</summary>
        <div className="supply-pipeline">
          {statusOrder.map((status, index) => (
            <button type="button" className={statusFilter === status ? 'supply-pipeline__step supply-pipeline__step--active' : 'supply-pipeline__step'} key={status} onClick={() => { setFilter('all'); setStatusFilter(statusFilter === status ? null : status); }}>
              <span>{index + 1}</span>
              <div><strong>{statusLabels[status]}</strong><small>{state.procurement.filter((item) => item.status === status).length} поз.</small></div>
              {index < statusOrder.length - 1 && <ChevronRight size={15} />}
            </button>
          ))}
        </div>
      </details>

      <section className="panel supply-register">
        <div className="supply-register__header">
          <div><span className="eyebrow">Реестр</span><h2>{filter === 'soon' ? 'Нужно в ближайшие 14 дней' : 'Позиции проекта'}</h2></div>
          <div className="supply-register__tools">
            <label className="search-field"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Материал или поставщик" /></label>
            <div className="segmented-control segmented-control--wrap"><button className={filter === 'soon' ? 'active' : ''} onClick={() => { setFilter('soon'); setStatusFilter(null); }}>14 дней</button><button className={filter === 'active' ? 'active' : ''} onClick={() => { setFilter('active'); setStatusFilter(null); }}>Активные</button><button className={filter === 'risk' ? 'active' : ''} onClick={() => { setFilter('risk'); setStatusFilter(null); }}>Риски</button><button className={filter === 'all' ? 'active' : ''} onClick={() => { setFilter('all'); setStatusFilter(null); }}>Все</button></div>
          </div>
        </div>
        <div className="supply-table">
          <div className="supply-table__head"><span>Позиция</span><span>Этап</span><span>Нужно к</span><span>Поставщик</span><span>Бюджет</span><span>Статус</span><span /></div>
          {visibleItems.map((item) => {
            const stage = state.stages.find((stageItem) => stageItem.id === item.stageId);
            const isFinal = item.status === 'issued';
            return (
              <div className={`supply-table__row supply-table__row--clickable ${alerts.has(item.id) ? 'supply-table__row--risk' : ''}`} role="button" tabIndex={0} key={item.id} onClick={() => setSelectedId(item.id)} onKeyDown={(event) => { if (event.key === 'Enter') setSelectedId(item.id); }}>
                <div className="supply-item-name"><span className="supply-item-name__icon">{item.status === 'in_transit' ? <Truck size={18} /> : item.status === 'issued' ? <Warehouse size={18} /> : <Boxes size={18} />}</span><span><strong>{supplyTitle(item.item)}</strong><small>{item.quantityKnown === false ? 'Количество уточняется' : `${item.quantity} ${item.unit}`} · {item.owner}</small>{alerts.has(item.id) && <em><AlertTriangle size={13} /> {alerts.get(item.id)}</em>}</span></div>
                <span data-label="Этап">{stage?.shortName ?? '—'}</span>
                <span data-label="Нужно к">{formatDate(item.neededBy)}</span>
                <span data-label="Поставщик">{item.supplier}</span>
                <strong data-label="Бюджет">{item.budgetKnown === false || item.budget === 0 && item.budgetKnown !== true ? 'Уточняется' : money(item.budget)}</strong>
                <span data-label="Статус"><StatusBadge label={statusLabels[item.status]} tone={toneForStatus(item.status)} /></span>
                <span>{role !== 'client' && !isFinal && <button type="button" className="advance-button" onClick={(event) => { event.stopPropagation(); moveNext(item.id); }} title={`Перевести в статус «${statusLabels[statusOrder[statusOrder.indexOf(item.status) + 1]]}»`}>{item.status === 'delivered' ? <Check size={16} /> : <ArrowRight size={16} />}</button>}</span>
              </div>
            );
          })}
          {!visibleItems.length && <div className="table-empty">По выбранному фильтру позиций нет.</div>}
        </div>
      </section>

      <div className="operations-context"><Truck size={19} /><span><strong>Кто ведёт:</strong> руководитель строительства задаёт потребность; ответственный за закупку организует поставку; принимающий фиксирует количество и замечания. Оплата учитывается отдельно.</span></div>

      {showForm && (
        <Modal title="Новая потребность" subtitle="Создаётся до запроса цен — с привязкой к этапу и дате потребности." onClose={() => setShowForm(false)}>
          <form className="modal-form" onSubmit={addRequirement}>
            {requirementError && <p role="alert" className="form-warning">{requirementError}</p>}
            <Field label="Материал или комплект"><input required value={form.item} onChange={(event) => setForm({ ...form, item: event.target.value })} placeholder="Например: пароизоляционная мембрана" /></Field>
            <div className="form-grid form-grid--three">
              {normalized(form.item) && <EntryCheck identity={JSON.stringify([form.item,form.quantity,form.stageId,form.neededBy])}
              matches={state.procurement.filter(x=>normalized(x.item)===normalized(form.item) && x.stageId===form.stageId).map(x=>[x.item,x.quantity+' '+x.unit,formatDate(x.neededBy),statusLabels[x.status]].join(' · '))}/>}
            <Field label="Количество"><input required min="0.01" step="0.01" type="number" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} /></Field>
              <Field label="Единица"><select value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })}><option>шт</option><option>м²</option><option>м³</option><option>м.п.</option><option>компл</option><option>кор</option></select></Field>
              <Field label="Нужно на объекте" hint="Когда материал должен быть на стройке. Дату оплаты укажите в финансах."><input type="date" value={form.neededBy} onChange={(event) => setForm({ ...form, neededBy: event.target.value })} /></Field>
            </div>
            <Field label="Этап работ"><select value={form.stageId} onChange={(event) => setForm({ ...form, stageId: event.target.value, budgetLineId: '' })}>{state.stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.order}. {stage.name}</option>)}</select></Field>
            {choices.length > 1 ? <Field label="Статья сметы"><select required value={form.budgetLineId} onChange={event => setForm({ ...form, budgetLineId: event.target.value })}>
              <option value="">Выберите статью</option>{choices.map(line => <option key={line.id} value={line.id}>{line.name}</option>)}
            </select></Field> : <small>{choices[0]?.name ?? 'Без статьи бюджета'}</small>}
            <div className="form-grid">
              <Field label="Ориентир бюджета, ₽"><input min="0" type="number" value={form.budget} onChange={(event) => setForm({ ...form, budget: event.target.value })} placeholder="Пока неизвестен" /></Field>
              <Field label="Предпочтительный поставщик"><select value={form.supplierId} onChange={(event) => setForm({ ...form, supplierId: event.target.value })}><option value="">Будет выбран после сравнения</option>{state.counterparties.filter((item) => (item.type === 'supplier' || item.type === 'contractor') && item.status !== 'blocked').map((item) => <option value={item.id} key={item.id}>{item.name}{item.specialty ? ` · ${item.specialty}` : ''}</option>)}</select></Field>
            </div>
            <Field label="Ответственный"><input value={form.owner} onChange={(event) => setForm({ ...form, owner: event.target.value })} /></Field>
            <div className="modal__actions"><button className="button button--ghost" type="button" onClick={() => setShowForm(false)}>Отмена</button><button className="button button--primary" type="submit"><Plus size={17} /> Создать потребность</button></div>
          </form>
        </Modal>
      )}

      {selected && (
        <Modal wide title={supplyTitle(selected.item)} subtitle={`${statusLabels[selected.status]} · нужно к ${formatDate(selected.neededBy, true)}`} onClose={() => setSelectedId(null)}>
          {selected.item.length > 85 && <details className="supply-composition"><summary>Полный состав потребности</summary>
            <ul>{selected.item.split(/;\s*/).filter(Boolean).map((part,i) => <li key={i}>{part}</li>)}</ul>
          </details>}
          {workflowError && <p role="alert" className="form-warning">{workflowError}</p>}
          <div className="entity-detail-grid">
            <section className="entity-detail-card"><small>Потребность</small><strong>{selected.quantityKnown === false ? 'Количество уточняется' : `${selected.quantity} ${selected.unit}`}</strong><span>{selected.reason ?? 'Основание не заполнено'}</span></section>
            <section className="entity-detail-card"><small>Проект и этап</small><strong>{state.stages.find((item) => item.id === selected.stageId)?.name ?? 'Этап не найден'}</strong><span>{state.budgetLines.find((item) => item.id === selected.budgetLineId)?.name ?? 'Без статьи бюджета'}</span></section>
            <section className="entity-detail-card"><small>Поставщик</small><button type="button" className="entity-link" disabled={!selected.supplierId} onClick={() => { setSelectedId(null); setCounterpartyId(selected.supplierId ?? null); }}>{selected.supplier}</button><span>{selected.budgetKnown === false || selected.budget === 0 && selected.budgetKnown !== true ? 'Стоимость уточняется' : money(selected.budget)}</span></section>
            <section className="entity-detail-card"><small>Ответственный</small><strong>{selected.owner}</strong><span>{selected.deliveryAddress ?? `Объект ${displayCode(state.project)}`}</span></section>
          </div>
          {role === 'management' && state.financeEntries.filter(entry => entry.kind === 'expense' && entry.procurementItemId === selected.id).map(entry =>
            <div className="supply-next-action" key={entry.id}>{entry.description} · Оплачено {money(paidAmountFor(entry, state))} · Остаток {money(outstandingAmountFor(entry, state))}</div>)}
          {selected.receivedQuantity !== undefined && <div className="supply-next-action">Получено {selected.receivedQuantity} из {selected.quantityKnown === false ? 'Количество уточняется' : `${selected.quantity} ${selected.unit}`} · принято {selected.acceptedQuantity ?? 0}{selected.expectedDeliveryDate ? ` · ожидаем ${formatDate(selected.expectedDeliveryDate)}` : ''}{selected.receiptNote ? ` · ${selected.receiptNote}` : ''}</div>}
          {role !== 'client' && ['ordered', 'in_transit', 'delivered', 'accepted'].includes(selected.status) && <button type="button" className="button button--secondary" onClick={() => { setReceiptId(selected.id); setReceiptForm({ received: String(selected.receivedQuantity ?? 0), accepted: String(selected.acceptedQuantity ?? 0), expected: selected.expectedDeliveryDate ?? '', note: selected.receiptNote ?? '' }); setSelectedId(null); }}>Уточнить получение и приёмку</button>}
          {alerts.has(selected.id) && <div className="entity-alert"><AlertTriangle size={18} /><span><strong>Риск поставки</strong>{alerts.get(selected.id)}</span></div>}
          <div className="entity-detail-section"><SectionHeader eyebrow="Сравнение" title="Предложения поставщиков" action={<div className="section-action-row"><span className="count-badge">{state.supplierQuotes.filter((item) => item.procurementItemId === selected.id).length}</span>{role !== 'client' && <button type="button" className="button button--secondary button--compact" onClick={() => { setQuoteExpected(procurementSnapshot(state, selected.id)); setWorkflowError(''); setQuoteForId(selected.id); setSelectedId(null); }}><Plus size={15} /> Добавить КП</button>}</div>} />
            <div className="quote-list">{state.supplierQuotes.filter((item) => item.procurementItemId === selected.id).map((quote) => <article key={quote.id} className={quote.status === 'selected' ? 'quote-card quote-card--selected' : 'quote-card'}><div><button type="button" className="entity-link entity-link--compact" disabled={!quote.supplierId} onClick={() => { setSelectedId(null); setCounterpartyId(quote.supplierId ?? null); }}>{quote.supplier}</button><small>{quote.source} · {quote.deliveryDays} дн.</small></div><strong>{money(quote.amount)}</strong><p>{quote.paymentTerms}{quote.comment ? ` · ${quote.comment}` : ''}</p>{quote.status === 'selected' ? <StatusBadge label="Выбрано" tone="positive" /> : role !== 'client' ? <button type="button" className="button button--secondary button--compact" onClick={() => selectQuote(quote.id)}>Выбрать</button> : <StatusBadge label="Предложение" />}</article>)}</div>
            {!state.supplierQuotes.some((item) => item.procurementItemId === selected.id) && <div className="table-empty">Предложения ещё не заведены. Они появятся на этапе сбора цен.</div>}
          </div>
          <div className="entity-detail-section"><SectionHeader eyebrow="Связи" title="Финансы и документы" /><div className="entity-related-list">{state.financeEntries.filter((entry) => entry.procurementItemId === selected.id || (selected.supplierId && entry.stageId === selected.stageId && entry.counterpartyId === selected.supplierId)).map((entry) => <div key={entry.id}><span><strong>{entry.description}</strong><small>{entry.document ?? 'Без документа'} · {entry.counterparty}</small></span><strong>{money(entry.amount)}</strong></div>)}{!state.financeEntries.some((entry) => entry.procurementItemId === selected.id || (selected.supplierId && entry.stageId === selected.stageId && entry.counterpartyId === selected.supplierId)) && <div className="table-empty">Связанных финансовых операций пока нет.</div>}</div></div>
          <div className="modal__actions"><button type="button" className="button button--ghost" onClick={() => setSelectedId(null)}>Закрыть</button>{role !== 'client' && selected.status !== 'issued' && <button type="button" className="button button--primary" onClick={() => moveNext(selected.id)}>Перевести: {statusLabels[statusOrder[Math.min(statusOrder.indexOf(selected.status) + 1, statusOrder.length - 1)]]} <ArrowRight size={17} /></button>}</div>
        </Modal>
      )}
      {quoteForId && <Modal title="Добавить коммерческое предложение" subtitle={supplyTitle(state.procurement.find((item) => item.id === quoteForId)?.item ?? '')} onClose={() => setQuoteForId(null)}><form className="modal-form" onSubmit={addQuote}>{workflowError && <p role="alert" className="form-warning">{workflowError}</p>}{!state.counterparties.some((item) => (item.type === 'supplier' || item.type === 'contractor') && item.status !== 'blocked') && <div className="form-warning"><AlertTriangle size={18} /><span>Сначала добавьте поставщика в единый справочник.</span></div>}<Field label="Поставщик"><select required value={quoteForm.supplierId} onChange={(event) => setQuoteForm({ ...quoteForm, supplierId: event.target.value })}><option value="">Выберите поставщика</option>{state.counterparties.filter((item) => (item.type === 'supplier' || item.type === 'contractor') && item.status !== 'blocked').map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field><div className="form-grid"><Field label="Цена, ₽"><input required min="1" type="number" inputMode="numeric" value={quoteForm.amount} onChange={(event) => setQuoteForm({ ...quoteForm, amount: event.target.value })} /></Field><Field label="Срок поставки, дней"><input required min="0" type="number" inputMode="numeric" value={quoteForm.deliveryDays} onChange={(event) => setQuoteForm({ ...quoteForm, deliveryDays: event.target.value })} /></Field></div><Field label="Условия оплаты"><input required value={quoteForm.paymentTerms} onChange={(event) => setQuoteForm({ ...quoteForm, paymentTerms: event.target.value })} placeholder="Аванс / постоплата / отсрочка" /></Field><div className="form-grid"><Field label="Источник"><input value={quoteForm.source} onChange={(event) => setQuoteForm({ ...quoteForm, source: event.target.value })} /></Field><Field label="Комментарий"><input value={quoteForm.comment} onChange={(event) => setQuoteForm({ ...quoteForm, comment: event.target.value })} /></Field></div><div className="modal__actions"><button type="button" className="button button--ghost" onClick={() => setQuoteForId(null)}>Отмена</button><button type="submit" className="button button--primary" disabled={!quoteForm.supplierId}>Сохранить предложение</button></div></form></Modal>}
      {receiptId && <Modal title="Получение материалов" subtitle={supplyTitle(state.procurement.find(item => item.id === receiptId)?.item ?? '')} onClose={() => setReceiptId(null)}><form className="modal-form" onSubmit={event => { event.preventDefault(); const result = procurement.change({ action: 'receipt', itemId: receiptId, expected: procurementSnapshot(state, receiptId), receivedQuantity: Number(receiptForm.received), acceptedQuantity: Number(receiptForm.accepted), expectedDeliveryDate: receiptForm.expected, note: receiptForm.note }); if (!result.ok) { setWorkflowError(result.error); return; } setWorkflowError(''); setSelectedId(receiptId); setReceiptId(null); }}><div className="form-grid"><Field label="Получено всего"><input required type="number" min="0" step="0.01" value={receiptForm.received} onChange={event => setReceiptForm({ ...receiptForm, received: event.target.value })} /></Field><Field label="Принято без замечаний"><input required type="number" min="0" step="0.01" value={receiptForm.accepted} onChange={event => setReceiptForm({ ...receiptForm, accepted: event.target.value })} /></Field></div><Field label="Ожидаем следующую поставку"><input type="date" value={receiptForm.expected} onChange={event => setReceiptForm({ ...receiptForm, expected: event.target.value })} /></Field><Field label="Недопоставка, брак или возврат"><textarea value={receiptForm.note} onChange={event => setReceiptForm({ ...receiptForm, note: event.target.value })} /></Field>{workflowError && <p role="alert" className="form-warning">{workflowError}</p>}<div className="modal__actions"><button type="button" className="button button--ghost" onClick={() => setReceiptId(null)}>Отмена</button><button type="submit" className="button button--primary">Сохранить получение</button></div></form></Modal>}
      {counterpartyId && <CounterpartyModal state={state} counterpartyId={counterpartyId} onClose={() => setCounterpartyId(null)} />}
    </div>
  );
}

function supplyTitle(name: string) {
  if (name.length <= 85) return name;
  const first = name.split(/;|\s+\//, 1)[0].trim();
  return (first.length >= 12 && first.length <= 80 ? first : name.slice(0,76).replace(/\s+\S*$/, '') || name.slice(0,76)) + '…';
}
