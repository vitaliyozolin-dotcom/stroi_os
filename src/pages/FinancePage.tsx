import { displayCode } from '../domain/task-coverage.js';
import { CoverageReview } from '../components/ProjectControls';
import { projectCashFacts } from '../domain/finance-totals.js';
import { SimpleCash } from '../components/SimpleCash';
import { FinanceInitialEstimate } from '../components/FinanceInitialEstimate';
import { budgetLineSnapshot } from '../domain/finance/index.js';
import { CashflowPanel } from '../components/CashflowPanel';
import { TreasuryPanel, TreasuryPlanEditor } from '../components/TreasuryPanel';
import { FinanceScheduleSync } from '../components/FinanceScheduleSync';
import { useTreasury } from '../useTreasury';
import { useFinanceLedger } from '../useFinanceLedger';
import { FinanceLedgerPanel } from '../components/FinanceLedgerPanel';
import { FinanceAutomationPanel } from '../components/FinanceAutomationPanel';
import { FinancePortfolioPanel } from '../components/FinancePortfolioPanel';
import { SharedPaymentPanel } from '../components/SharedPaymentPanel';
import { TreasuryBudgetVersions } from '../components/TreasuryPlanningPanel';
import { treasuryProjection } from '../domain/treasury.js';
import { documentUploader } from '../infrastructure/document-upload';
import { FinanceAttachmentModal } from '../components/FinanceAttachmentModal';
import type { StateChangeSink, RemoteProjectSnapshot } from '../application';
import { useFinance } from '../useFinance';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  CircleDollarSign,
  LockKeyhole,
  Plus,
  ReceiptText,
} from 'lucide-react';
import { acceptedAmountFor, financeTotals, lineTotals, lineForecast, unallocatedExpenses, unallocatedExpenseTotals, paidAmountFor, outstandingAmountFor, payableAmountFor, settledAmountFor, effectiveBudgetLines, financeMoney, needsExpenseApproval, expenseAcceptanceSources, paymentMovements } from '../domain/index';
import { formatDate, money, shortMoney } from '../presentation/formatting';
import type { AppState, FinanceEntry, UserRole } from '../entities/index';
import type { PageId } from '../presentation/navigation';
import { Field, Modal } from '../components/Ui';
import { CounterpartyModal } from '../components/CounterpartyModal';
import { HistoryImport } from '../components/HistoryImport';
import { PaymentEvidence } from '../components/PaymentEvidence';
import { PaymentHistory } from '../components/PaymentHistory';
import { paymentEvidence, financeEntryEvidenceDocuments } from '../domain/payment-evidence';
import { FinanceOperations } from '../components/FinanceOperations';
import { FinanceBudgetPanel } from '../components/FinanceBudgetPanel';
import { FinancePaymentCalendar } from '../components/FinancePaymentCalendar';
import { FinanceDrawer } from '../components/FinanceDrawer';
import { financeEntryTitle, financeToday } from '../presentation/finance-view';
import { FinanceEstimateIdentity } from '../components/FinanceEstimateIdentity';
import { FinanceFundingSources } from '../components/FinanceFundingSources';
import { financeWorkspaceSummary } from '../domain/finance-workspace.js';
import { financialRiskInbox } from '../domain/finance-automation.js';
import './finance-page.css';

type FinancePageProps = { state: AppState; actor: string; role: UserRole; userId?: string; focusId?: string | null; onChange: StateChangeSink; onNavigate: (page: PageId, entityId?: string) => void; onOpenQuestions: () => void; onServerSnapshot?: (snapshot: RemoteProjectSnapshot) => void };

export function FinancePage(props: FinancePageProps) {
  const [advanced, setAdvanced] = useState(false);
  const [dismissedFocus, setDismissedFocus] = useState<string | null>(null);
  useEffect(() => { setAdvanced(false); setDismissedFocus(null); }, [props.focusId, props.state.project.id]);
  const focus = props.focusId !== dismissedFocus ? props.focusId : null;
  if (props.role==='coordinator') return <SimpleCash key={props.state.project.id} {...props} escrowOpen={false} onCloseEscrow={()=>{}} onAdvanced={()=>{}}/>;
  if (advanced || (focus && focus !== 'escrow-funding')) return <>
    <button className="text-button" type="button" onClick={() => { setAdvanced(false); setDismissedFocus(props.focusId ?? null); if (props.focusId) props.onNavigate('finance'); }}>← Деньги проекта</button>
    {props.role==='management' && <CoverageReview {...props}/>}
    <DetailedFinance {...props} />
  </>;
  return <>{props.role==='management' && <CoverageReview {...props}/>}<SimpleCash key={props.state.project.id} {...props} escrowOpen={focus === 'escrow-funding'} onCloseEscrow={() => { setDismissedFocus(props.focusId ?? null); if (props.focusId) props.onNavigate('finance'); }} onAdvanced={() => setAdvanced(true)} onCalendar={()=>props.onNavigate('finance','funding-calendar')}/></>;
}

function DetailedFinance({ state, actor, role, userId, focusId, onChange, onNavigate, onOpenQuestions, onServerSnapshot }: FinancePageProps) {
  const finance = useFinance(state, { name: actor, role }, onChange);
  const treasury = useTreasury(state, { name: actor, role, id: userId }, onChange);
  const ledger = useFinanceLedger(state, { name: actor, role, id: userId }, onChange);
  const budgetLines = effectiveBudgetLines(state);
  const stageIds = new Set(state.stages.map(stage => stage.id));
  const unassignedPlan = budgetLines.reduce((sum, line) =>
    sum + (line.stageIds.some(id => stageIds.has(id)) ? 0 : line.plan), 0);
  const versionedBudget = Boolean(state.treasury?.activeBudgetVersionId);
  const cash = treasuryProjection(state, { today: financeToday(), horizonDays: 91 });
  const summary = financeWorkspaceSummary(state, financeToday());
  const quickActions = financialRiskInbox(state, { today: financeToday(), role }).filter(row => (row.state === 'active' || row.state === 'acknowledged') && (row.kind !== 'budget_overrun' || summary.estimateKind === 'internal_cost')).slice(0, 3);
  const [approvalError, setApprovalError] = useState('');
  const journal = projectCashFacts(state);
  const totals = { ...financeTotals(state), received:journal.received / 100, paid:journal.spent / 100 };
  const showJournal = () => { setSummaryOpen(null); setView('payments'); setPaymentView('settlements'); };

  const unallocated = unallocatedExpenseTotals(state);
  const unallocatedEntries = unallocatedExpenses(state);
  const [showUnallocated, setShowUnallocated] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [showHistoryImport, setShowHistoryImport] = useState(false);
  const [formKind, setFormKind] = useState<'expense' | 'income'>('expense');
  const [view, setView] = useState<'payments' | 'budget' | 'forecast'>(() => {
    try { const saved = localStorage.getItem(`ikioma-finance-view:${state.project.id}`); return saved === 'budget' || saved === 'forecast' ? saved : 'payments'; } catch { return 'payments'; }
  });
  const [paymentView, setPaymentView] = useState<'calendar' | 'operations' | 'settlements'>('calendar');
  useEffect(() => { try { localStorage.setItem(`ikioma-finance-view:${state.project.id}`, view); } catch { /* Display preference is optional. */ } }, [state.project.id, view]);
  const [formError, setFormError] = useState('');
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [planEntryId, setPlanEntryId] = useState<string | null>(null);
  const openPaymentPlan = (entryId: string) => { setSelectedEntryId(null); setPlanEntryId(entryId); };
  const [attachmentEntryId, setAttachmentEntryId] = useState<string | null>(null);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [counterpartyId, setCounterpartyId] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState<'paid' | 'received' | 'balance' | null>(null);
  const [actionEntryId, setActionEntryId] = useState<string | null>(null);
  const [actionKind, setActionKind] = useState<'accept' | 'pay' | 'receive'>('accept');
  const [actionForm, setActionForm] = useState({ amount: '', date: financeToday(), document: '', source: '' });
  const [actionError, setActionError] = useState('');
  const [actionFile, setActionFile] = useState<File | null>(null);
  const [actionDocumentId, setActionDocumentId] = useState('');
  const [actionUploadedFile, setActionUploadedFile] = useState<Awaited<ReturnType<typeof documentUploader.upload>> | undefined>();
  const [actionSaving, setActionSaving] = useState(false);
  const actionUploadController = useRef<AbortController | null>(null);
  const actionBusy = useRef(false);
  useEffect(() => () => actionUploadController.current?.abort(), [state.project.id]);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [lineError, setLineError] = useState('');
  const [lineForm, setLineForm] = useState({ plan: '', forecast: '', version: state.budgetMeta.version, source: state.budgetMeta.source, expected: '' });
  const firstLine = state.budgetLines[0];
  const [form, setForm] = useState({
    budgetLineId: firstLine?.id ?? '',
    stageId: firstLine?.stageIds[0] ?? '',
    amount: '',
    counterpartyId: '',
    description: '',
    date: financeToday(),
  });
  useEffect(() => { setApprovalError(''); }, [selectedEntryId]);
  const handledFocus = useRef<string | null>(null);
  useEffect(() => {
    if (!focusId) { handledFocus.current = null; return; }
    if (handledFocus.current === focusId) return;
    if (focusId === 'internal-budget') {
      handledFocus.current = focusId;
      setView('budget');
      return;
    }
    if (focusId === 'escrow-funding' || focusId === 'funding-calendar') {
      handledFocus.current = focusId;
      setView(focusId === 'escrow-funding' ? 'forecast' : 'payments');
      if (focusId === 'funding-calendar') setPaymentView('calendar');
      requestAnimationFrame(() => document.getElementById(focusId === 'escrow-funding' ? 'finance-view-forecast' : 'finance-view-payments')?.scrollIntoView({ block: 'start' }));
      return;
    }
    if (state.financeEntries.some(entry => entry.id === focusId)) {
      handledFocus.current = focusId;
      setSelectedEntryId(focusId);
    }
  }, [focusId, state.financeEntries]);

  const possiblePlans = formKind==='expense' && state.treasury?.enabled && Number(form.amount)>0
    ? (state.treasury.cashPlans??[]).filter(p=>p.kind==='expense'
      && (!p.dateRule?.stageId || p.dateRule.stageId===form.stageId)
      && (!p.budgetLineId || p.budgetLineId===form.budgetLineId)
      && (p.budgetLineId || p.dateRule?.stageId)
      && p.amountCents>(p.coverage??[]).reduce((a,c)=>a+c.amountCents,0)) : [];
  const addOperation = (event: FormEvent) => {
    event.preventDefault();
    const result = finance.createCommitment({
      kind: formKind, amount: Number(form.amount), date: form.date,
      counterpartyId: form.counterpartyId, description: form.description,
      budgetLineId: formKind === 'expense' ? form.budgetLineId : undefined,
      stageId: formKind === 'expense' ? form.stageId : undefined,
    });
    if (!result.ok) { setFormError(result.error); return; }
    setShowForm(false);
    setSelectedEntryId(result.entryId);
    setForm({ ...form, amount: '', counterpartyId: '', description: '' });
  };

  const selectedEntry = state.financeEntries.find((entry) => entry.id === selectedEntryId) ?? null;
  const selectedCounterparty = state.counterparties.find(item => item.id === selectedEntry?.counterpartyId);
  const selectedLine = budgetLines.find((line) => line.id === selectedLineId) ?? null;
  const balance = totals.received - totals.paid;
  const hasJournalHistory = selectedEntry && [...(state.financeLedger?.operations ?? []), ...(state.financeLedger?.allocationEvents ?? [])].some(row => row.allocations.some(allocation => allocation.entryId === selectedEntry.id));

  const canAcceptEntry = (entry: FinanceEntry) => !needsExpenseApproval(entry) && expenseAcceptanceSources(state, entry).length > 0;
  const usesJournalSettlement = (entry: FinanceEntry) => Boolean(entry.historicalPayment || state.financeLedger?.loans.some(loan => loan.status !== 'draft' && loan.schedule.some(item => item.kind === 'interest' && item.entryId === entry.id)));
  const approveExpense = (entry: FinanceEntry) => {
    const result = finance.approveExpense(entry.id);
    setApprovalError(result.ok ? '' : result.error);
  };

  const openAction = (entry: FinanceEntry, kind: 'accept' | 'pay' | 'receive') => {
    if (kind !== 'accept' && usesJournalSettlement(entry)) {
      setSelectedEntryId(null); setView('payments'); setPaymentView('settlements'); return;
    }
    const remaining = financeMoney(kind === 'accept' ? entry.amount - acceptedAmountFor(entry) : payableAmountFor(entry, state));
    setActionEntryId(entry.id);
    setSelectedEntryId(null);
    setActionError('');
    setActionKind(kind);
    setActionFile(null); setActionUploadedFile(undefined); setActionDocumentId('');
    setActionForm({ amount: String(Math.max(0, remaining)), date: financeToday(), document: '', source: '' });
  };

  const saveAction = async (event: FormEvent) => {
    event.preventDefault();
    if (!actionEntryId || actionBusy.current) return;
    actionBusy.current = true;
    setActionSaving(true); setActionError('');
    try {
      let uploadedFile = actionUploadedFile;
      if (actionFile && actionFile.size > 20 * 1024 * 1024) throw new Error('Файл больше 20 МБ.');
      if (actionFile && !uploadedFile) {
        const controller = new AbortController(); actionUploadController.current = controller;
        uploadedFile = await documentUploader.upload(state.project.id, actionFile, controller.signal);
        if (controller.signal.aborted) return;
        setActionUploadedFile(uploadedFile);
      }
      const input = { entryId: actionEntryId, amount: Number(actionForm.amount), date: actionForm.date, document: actionForm.document, source: actionForm.source, uploadedFile, documentId: actionDocumentId || undefined };
      const result = actionKind === 'accept' ? finance.acceptExpense(input)
        : actionKind === 'pay' ? finance.recordPayment(input) : finance.recordReceipt(input);
      if (!result.ok) { setActionError(result.error); return; }
      setActionEntryId(null);
    } catch (error) { setActionError(error instanceof Error ? error.message : 'Не удалось загрузить документ. Попробуйте ещё раз.'); }
    finally { actionBusy.current = false; setActionSaving(false); actionUploadController.current = null; }
  };

  const openLineEdit = (line: AppState['budgetLines'][number]) => {
    setSelectedLineId(null);
    const legacyLine = state.budgetLines.find(item => item.id === line.id);
    if (!legacyLine) { setView('budget'); return; }
    setEditingLineId(line.id);
    setLineError('');
    setLineForm({ plan: String(line.plan), forecast: String(line.forecast), version: state.budgetMeta.version, source: state.budgetMeta.source, expected: budgetLineSnapshot(state, line.id) });
  };

  const saveLine = (event: FormEvent) => {
    event.preventDefault();
    if (!editingLineId) return;
    const result = finance.updateBudgetLine({ ...lineForm, lineId: editingLineId, plan: versionedBudget ? state.budgetLines.find(line => line.id === editingLineId)!.plan : Number(lineForm.plan), forecast: Number(lineForm.forecast) });
    if (!result.ok) { setLineError(result.error); return; }
    setEditingLineId(null);
  };

  const tabs = [
    { id: 'payments', label: 'Календарь и оплаты' },
    { id: 'budget', label: 'Смета' },
    { id: 'forecast', label: 'Финансирование' },
  ] as const;
  const openNew = (kind: 'expense' | 'income') => {
    setFormKind(kind);
    setFormError('');
    setForm(current => {
      const line = state.budgetLines.find(item => item.id === current.budgetLineId) ?? firstLine;
      return { ...current, date: financeToday(), budgetLineId: line?.id ?? '', stageId: line?.stageIds.includes(current.stageId) ? current.stageId : line?.stageIds[0] ?? '' };
    });
    setShowForm(true);
  };

  return (
    <div className="finance-page">
      <header className="finance-page__heading">
        <div><span className="finance-eyebrow">{state.project.name} · {displayCode(state.project)}</span><h1>Финансы</h1></div>
        <div className="finance-page__actions"><button type="button" className="button button--secondary" onClick={() => openNew('income')}><Plus size={17} /> Запланировать поступление</button><button type="button" data-tour="finance-add" className="button button--primary" onClick={() => openNew('expense')}><Plus size={17} /> Запланировать расход</button></div>
      </header>
      <section className="finance-commercial-strip" aria-label="Цена и себестоимость">
        <button type="button" onClick={() => onNavigate('customers')}><span>Цена договора</span><strong>{summary.contractCents === null ? 'Не определена' : money(summary.contractCents / 100)}</strong></button>
        <button type="button" onClick={() => setView('budget')}><span>Смета заказчику</span><strong>{summary.commercialEstimateCents === null ? 'Не указана' : money(summary.commercialEstimateCents / 100)}</strong></button>
        <button type="button" onClick={() => setView('budget')}><span>Внутренняя себестоимость</span><strong>{summary.internalBudgetCents === null ? 'Не подтверждена' : money(summary.internalBudgetCents / 100)}</strong><small>{summary.internalBudgetCents !== null ? summary.internalBudgetApproved ? 'Утверждённый бюджет' : 'Смета · ожидает утверждения' : 'Нужна внутренняя смета'}</small></button>
        <button type="button" onClick={() => setView('forecast')}><span>Договор − прогноз затрат</span><strong>{summary.forecastResultCents === null ? 'Нет полной оценки' : money(summary.forecastResultCents / 100)}</strong><small>Состав затрат — в оценке завершения</small></button>
      </section>
      <section className="finance-money finance-money--workspace finance-money--lifecycle" aria-label="Деньги проекта">
        <button type="button" className="finance-money__available" onClick={() => setView('forecast')}><span>Доступно сейчас</span><strong>{summary.availableCashCents === null ? 'Неизвестно' : shortMoney(summary.availableCashCents / 100)}</strong><small>{summary.availableCashCents === null ? 'Уточнить остатки и долю объекта' : 'Подтверждённый остаток проекта'} <ArrowUpRight size={14} /></small></button>
        <button type="button" onClick={() => { setView('payments'); setPaymentView('calendar'); }}><span>Нужно на 14 дней</span><strong>{summary.needs14Cents === null ? 'Нет плана' : shortMoney(summary.needs14Cents / 100)}</strong><small>{summary.undatedExpenseCents > 0 ? `Ещё ${money(summary.undatedExpenseCents / 100)} без даты` : summary.cashComplete ? `До ${formatDate(summary.horizonEnd)}` : 'По внесённым платежам · план неполный'}</small></button>
        <button type="button" className={summary.firstDeficitDate ? 'finance-money__risk' : ''} onClick={() => setView('forecast')}><span>Ближайший дефицит</span><strong>{summary.firstDeficitCents !== null ? shortMoney(summary.firstDeficitCents / 100) : summary.cashComplete && cash.openingKnown ? 'Не ожидается' : 'Не определён'}</strong><small>{summary.firstDeficitDate ? formatDate(summary.firstDeficitDate, true) : summary.cashComplete && cash.openingKnown ? 'Прогноз на 13 недель' : 'Нужны остатки и полный план'}</small></button>
        <button type="button" onClick={() => setSummaryOpen('paid')}><span>Оплачено по объекту</span><strong>{summary.paidCents === null ? 'Нет записей' : shortMoney(summary.paidCents / 100)}</strong><small>Все записанные оплаты <ArrowUpRight size={14} /></small></button>
      </section>
      {quickActions.length > 0 && <section className="finance-priority-actions" aria-label="Ближайшие финансовые действия"><h2>Сейчас нужно</h2>{quickActions.map(row => { const entry = state.financeEntries.find(item => item.id === row.entryId); return <button type="button" key={row.id} onClick={() => row.entryId ? setSelectedEntryId(row.entryId) : setView(row.kind === 'budget_overrun' ? 'budget' : 'forecast')}><span><strong>{entry ? financeEntryTitle(entry) : row.title}</strong><small>{row.action}</small></span><span>{row.date ? formatDate(row.date, true) : 'Срок уточнить'}<small>{row.responsible}</small></span><ArrowUpRight size={16} /></button>; })}</section>}
      {unallocatedEntries.length > 0 && <button type="button" className="finance-attention" onClick={() => setShowUnallocated(true)}><span><strong>{unallocatedEntries.length} расходов без статьи</strong><span> · {money(unallocated.paid)} оплачено</span></span><span>Посмотреть <ArrowUpRight size={16} /></span></button>}
      <nav className="finance-tabs" role="tablist" aria-label="Разделы финансов" onKeyDown={event => {
        const current = tabs.findIndex(tab => tab.id === view);
        const next = event.key === 'ArrowRight' ? (current + 1) % tabs.length : event.key === 'ArrowLeft' ? (current + tabs.length - 1) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
        if (next < 0) return;
        event.preventDefault(); setView(tabs[next].id);
        event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
      }}>{tabs.map(tab => <button key={tab.id} type="button" id={`finance-tab-${tab.id}`} role="tab" aria-selected={view === tab.id} tabIndex={view === tab.id ? 0 : -1} aria-controls={`finance-view-${tab.id}`} onClick={() => setView(tab.id)}>{tab.label}</button>)}</nav>
      <div id="finance-view-payments" role="tabpanel" aria-labelledby="finance-tab-payments" hidden={view !== 'payments'}>
        <div className="finance-workspace-toolbar"><div><h2>Ближайшие расчёты</h2><p>Что, когда и кому нужно оплатить</p></div><div className="finance-segments" aria-label="Вид платежей"><button type="button" aria-pressed={paymentView === 'calendar'} onClick={() => setPaymentView('calendar')}>Календарь</button><button type="button" aria-pressed={paymentView === 'operations'} onClick={() => setPaymentView('operations')}>Оплаты</button><button type="button" aria-pressed={paymentView === 'settlements'} onClick={() => setPaymentView('settlements')}>Расчёты и сверка</button></div></div>
        <div hidden={paymentView !== 'calendar'}><div className="finance-ppr-link"><span>Потребность в деньгах связана с графиком работ</span><button type="button" className="text-button" onClick={() => onNavigate('schedule')}>Открыть ППР →</button></div><details className="finance-disclosure"><summary>Настроить связь платежей с ППР</summary><FinanceScheduleSync state={state} role={role} onEditPlan={openPaymentPlan} onOpenSchedule={() => onNavigate('schedule')} /></details><FinancePaymentCalendar state={state} onSetDueDate={finance.setDueDate} onOpenEntry={setSelectedEntryId} onAddEntry={openNew} onEditPlan={openPaymentPlan} onOpenForecast={() => setView('forecast')} onOpenLedger={() => setPaymentView('settlements')} /></div>
        <div hidden={paymentView !== 'operations'}><div className="finance-ledger-totals"><button type="button" onClick={() => setSummaryOpen('received')}>Поступило <strong>{money(totals.received)}</strong></button><button type="button" onClick={() => setSummaryOpen('paid')}>Оплачено <strong>{money(totals.paid)}</strong></button></div><FinanceOperations onJournal={showJournal} state={state} onOpenEntry={setSelectedEntryId} /><CashflowPanel state={state} /></div>
        {paymentView === 'settlements' && <FinanceLedgerPanel state={state} role={role} snapshot={ledger.snapshot} onSave={ledger.save} onOpenEntry={setSelectedEntryId} />}
        {view === 'payments' && role === 'management' && <details className="finance-disclosure"><summary>Распределить общий платёж между объектами</summary><SharedPaymentPanel state={state} role={role} onServerSnapshot={onServerSnapshot} /></details>}
        <details className="finance-disclosure"><summary>Все финансовые вопросы и история контроля</summary><FinanceAutomationPanel state={state} role={role} actor={actor} userId={userId} onChange={onChange} onOpenEntry={setSelectedEntryId} onOpenForecast={() => setView('forecast')} onOpenBudget={() => setView('budget')} /></details>
      </div>
      <div id="finance-view-budget" role="tabpanel" aria-labelledby="finance-tab-budget" hidden={view !== 'budget'}>{unassignedPlan > 0 && <p className="finance-muted">Смета без привязки к этапам · {money(unassignedPlan)}. Сумма входит в общий план проекта.</p>}<FinanceInitialEstimate state={state} role={role} onChange={onChange} /><FinanceEstimateIdentity state={state} role={role} onChange={onChange} /><details className="finance-disclosure"><summary>Версии и утверждение внутреннего бюджета</summary><TreasuryBudgetVersions state={state} snapshot={treasury.snapshot} onSave={treasury.save} /></details><FinanceBudgetPanel state={state} onClassify={finance.classifyCosts} onOpenLine={setSelectedLineId} onOpenUnallocated={() => setShowUnallocated(true)} onImport={() => setShowHistoryImport(true)} /></div>
      <div id="finance-view-forecast" role="tabpanel" aria-labelledby="finance-tab-forecast" hidden={view !== 'forecast'}><FinanceFundingSources state={state} role={role} onChange={onChange} onOpenCustomer={() => onNavigate('customers')} onOpenLedger={() => { setView('payments'); setPaymentView('settlements'); }} /><TreasuryPanel state={state} role={role} snapshot={treasury.snapshot} onSave={treasury.save} onOpenEntry={setSelectedEntryId} /><details className="finance-disclosure"><summary>Деньги по всем доступным объектам</summary><FinancePortfolioPanel key={state.project.id} role={role} projectId={state.project.id} onServerSnapshot={onServerSnapshot} /></details></div>
      <footer className="finance-page__footer"><button type="button" onClick={onOpenQuestions}>Как вести учёт</button><button type="button" onClick={() => setShowHistoryImport(true)}>Импорт прошлых оплат</button></footer>
      {planEntryId !== null && role === 'management' && <TreasuryPlanEditor key={`${state.project.id}:${planEntryId}`} state={state} snapshot={treasury.snapshot} entryId={planEntryId || undefined} onSave={treasury.save} onClose={() => setPlanEntryId(null)} />}
      {showUnallocated && <FinanceDrawer title="Расходы без статьи" subtitle="Уже включены в общие суммы" onClose={() => setShowUnallocated(false)}><p className="finance-muted">Откройте расход, чтобы посмотреть его источник и связи со сметой.</p><div className="finance-linked-list">{unallocatedEntries.map(entry => <button type="button" key={entry.id} onClick={() => { setShowUnallocated(false); setSelectedEntryId(entry.id); }}><span><strong>{financeEntryTitle(entry)}</strong><small>{entry.counterparty}</small></span><strong>{money(paidAmountFor(entry, state))}<small>оплачено</small></strong></button>)}</div></FinanceDrawer>}

      {showForm && (
        <Modal title="Новая операция" subtitle="Сначала запишите договорённость. Фактическую оплату можно внести в её карточке." onClose={() => setShowForm(false)}>
          <form className="modal-form" onSubmit={addOperation}>{formError && <p role="alert" className="form-warning">{formError}</p>}
            {!state.counterparties.length && <div className="form-warning"><ReceiptText size={18} /><span>Сначала добавьте подрядчика, поставщика или заказчика в справочник.</span><button type="button" className="text-button" onClick={() => { setShowForm(false); onNavigate('counterparties'); }}>Открыть справочник</button></div>}
            <div className="segmented-control segmented-control--wide"><button type="button" className={formKind === 'expense' ? 'active' : ''} onClick={() => setFormKind('expense')}>Расход</button><button type="button" className={formKind === 'income' ? 'active' : ''} onClick={() => setFormKind('income')}>Поступление</button></div>
            {formKind === 'expense' && <>
            <div className="form-grid">
              <Field label="Статья бюджета">
                <select value={form.budgetLineId} onChange={(event) => {
                  const line = state.budgetLines.find((item) => item.id === event.target.value) ?? firstLine;
                  setForm({ ...form, budgetLineId: line?.id ?? '', stageId: line?.stageIds[0] ?? '' });
                }}>
                  {state.budgetLines.map((line) => <option value={line.id} key={line.id}>{line.name}</option>)}
                </select>
              </Field>
              <Field label="Этап">
                <select value={form.stageId} onChange={(event) => setForm({ ...form, stageId: event.target.value })}>
                  {state.stages.filter((stage) => (state.budgetLines.find((line) => line.id === form.budgetLineId)?.stageIds ?? []).includes(stage.id)).map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
                </select>
              </Field>
              <Field label="Сумма, ₽"><input required min="0.01" step="0.01" inputMode="decimal" type="number" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} placeholder="350000" /></Field>
              <Field label="Статус"><div className="locked-field"><LockKeyhole size={15} /> Обязательство</div></Field>
            </div>
            </>}
            {formKind === 'income' && <div className="form-grid"><Field label="Сумма, ₽"><input required min="0.01" step="0.01" inputMode="decimal" type="number" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} placeholder="1400000" /></Field><Field label="Статус"><div className="locked-field"><LockKeyhole size={15} /> Запланировано</div></Field></div>}
            {possiblePlans.length>0 && <div className="form-warning" role="status">
              <strong>Проверьте план до добавления счёта</strong>
              <p>{possiblePlans.map(p=>p.name).join(' · ')}</p>
              <label className="stage-check" key={JSON.stringify([form.stageId,form.budgetLineId,form.amount,form.description,possiblePlans.map(p=>p.id)])}>
                <input type="checkbox" required/>Проверил. Если это тот же расход, после сохранения свяжу счёт с планом в разделе «Деньги проекта».</label>
            </div>}
            <Field label="За что"  hint="Короткое название покупки или поступления"><textarea required maxLength={500} rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="За что платим или какое поступление ожидаем" /></Field>
            <div className="form-grid"><Field label={formKind === 'expense' ? 'Контрагент' : 'Плательщик'} hint="Выбор из единого справочника"><select required value={form.counterpartyId} onChange={(event) => setForm({ ...form, counterpartyId: event.target.value })}><option value="">Выберите контрагента</option>{state.counterparties.filter((item) => item.status !== 'blocked').map((item) => <option value={item.id} key={item.id}>{item.name}{item.specialty ? ` · ${item.specialty}` : ''}</option>)}</select></Field><Field label="Дата"><input type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></Field></div>
            {formKind === 'expense' && <div className="form-warning"><ReceiptText size={18} /><span>После сохранения откройте расход: там доступны утверждение, приёмка и запись оплаты.</span></div>}
            <div className="modal__actions"><button className="button button--ghost" type="button" onClick={() => setShowForm(false)}>Отмена</button><button className="button button--primary" type="submit" disabled={!state.counterparties.length}><CircleDollarSign size={18} /> Сохранить договорённость</button></div>
          </form>
        </Modal>
      )}
      {showHistoryImport && <HistoryImport state={state} onImport={finance.importHistory} onClose={() => setShowHistoryImport(false)} />}

      {summaryOpen && <FinanceDrawer title={summaryOpen === 'paid' ? 'Оплачено по проекту' : summaryOpen === 'received' ? 'Поступило в проект' : 'Доступные деньги'} subtitle="По записанным операциям" onClose={() => setSummaryOpen(null)}>
        {summaryOpen === 'balance' ? <><div className="finance-drawer__total"><span>Остаток на счетах</span><strong>{cash.openingCents === null ? 'Пока не установлен' : money(cash.openingCents / 100)}</strong></div><p className="finance-muted">{cash.openingKnown ? 'Средства, отнесённые к проекту, с учётом заданных счетов и ограничений.' : 'Для доступного остатка нужно сверить счета, кассу и оплаты участников из своих средств.'}</p><button type="button" className="button button--secondary" onClick={() => { setSummaryOpen(null); setView('forecast'); }}>Открыть остатки и прогноз</button><dl className="finance-definition-list"><div><dt>Записано поступлений</dt><dd>{money(totals.received)}</dd></div><div><dt>Записано выплат</dt><dd>{money(totals.paid)}</dd></div><div><dt>Разность по учёту</dt><dd>{money(balance)}</dd></div></dl><p className="finance-inline-note">Эта разность не является подтверждённым остатком банка или долгом участнику.</p><details className="finance-disclosure"><summary>Прогноз экономики</summary><dl className="finance-definition-list"><div><dt>Внутренняя смета</dt><dd>{summary.internalBudgetCents === null ? 'Не подтверждена' : money(summary.internalBudgetCents / 100)}</dd></div><div><dt>Прогноз итоговой себестоимости</dt><dd>{summary.forecastCents === null ? 'Нет оценки' : money(summary.forecastCents / 100)}</dd></div><div><dt>Договор − прогноз затрат</dt><dd>{summary.forecastResultCents === null ? 'Нет полной оценки' : money(summary.forecastResultCents / 100)}</dd></div></dl><p className="finance-muted">Прогноз предварительный. Полнота стоимости достройки ещё не подтверждена.</p></details></> : <><div className="finance-drawer__total"><span>{summaryOpen === 'paid' ? 'Оплачено' : 'Получено'}</span><strong>{money(summaryOpen === 'paid' ? totals.paid : totals.received)}</strong></div><div className="finance-linked-list">{journal.rows.filter(row => row.incoming === (summaryOpen === 'received')).map(row => <button type="button" key={row.id} onClick={() => { if (!row.entryId) return showJournal(); setSummaryOpen(null); setSelectedEntryId(row.entryId); }}><span><strong>{row.purpose}</strong><small>{row.party} · {row.date ? formatDate(row.date, true) : 'Дата оплаты неизвестна'}</small></span><strong>{money(row.cents/100)}</strong></button>)}</div>{!(summaryOpen === 'paid' ? totals.paid : totals.received) && <p className="finance-muted">Записей пока нет.</p>}</>}
      </FinanceDrawer>}

      {selectedEntry && !attachmentEntryId && <FinanceDrawer title={financeEntryTitle(selectedEntry)} subtitle={selectedEntry.kind === 'expense' ? 'Расход' : 'Поступление'} onClose={() => setSelectedEntryId(null)} footer={<>
        {(needsExpenseApproval(selectedEntry) || selectedEntry.kind === 'expense' && !selectedEntry.historicalPayment && acceptedAmountFor(selectedEntry) < selectedEntry.amount || selectedEntry.kind === 'expense' && payableAmountFor(selectedEntry, state) > 0 || selectedEntry.kind === 'income' && payableAmountFor(selectedEntry, state) > 0) && <section className="finance-next-action">
          {needsExpenseApproval(selectedEntry) ? <button type="button" className="button button--primary" onClick={() => approveExpense(selectedEntry)}>Утвердить расход</button> : selectedEntry.kind === 'income' ? <button type="button" className="button button--primary" onClick={() => openAction(selectedEntry, 'receive')}>{usesJournalSettlement(selectedEntry) ? 'Открыть расчёты' : 'Записать поступление'}</button> : payableAmountFor(selectedEntry, state) > 0 ? <button type="button" className="button button--primary" onClick={() => openAction(selectedEntry, 'pay')}>{usesJournalSettlement(selectedEntry) ? 'Открыть расчёты' : 'Записать оплату'}</button> : canAcceptEntry(selectedEntry) ? <button type="button" className="button button--primary" onClick={() => openAction(selectedEntry, 'accept')}>Зафиксировать приёмку</button> : <><p>Для записи приёмки сначала подтвердите работу или поставку.</p><button type="button" className="button button--secondary" onClick={() => { setSelectedEntryId(null); onNavigate(selectedEntry.procurementItemId ? 'procurement' : 'schedule', selectedEntry.procurementItemId ?? selectedEntry.stageId); }}>Открыть {selectedEntry.procurementItemId ? 'поставку' : 'этап'}</button></>}
          {selectedEntry.kind === 'expense' && !selectedEntry.historicalPayment
            && payableAmountFor(selectedEntry, state) > 0
            && acceptedAmountFor(selectedEntry) < selectedEntry.amount && canAcceptEntry(selectedEntry)
            && <button type="button" className="button button--secondary" onClick={() => openAction(selectedEntry, 'accept')}>Принять ещё</button>}
        </section>}
        <button type="button" className="button button--secondary" onClick={() => setAttachmentEntryId(selectedEntry.id)}><ReceiptText size={16} /> Прикрепить счёт</button>
      </>}>
        {approvalError && <p role="alert" className="form-warning">{approvalError}</p>}
        <div className="finance-drawer__total"><span>{selectedEntry.kind === 'expense' ? 'Оплачено' : 'Получено'}</span><strong>{money(paidAmountFor(selectedEntry, state))}</strong><small>{selectedEntry.kind === 'expense' && paidAmountFor(selectedEntry, state) > 0 ? paymentEvidence(selectedEntry, state.documents, state).sourceLabel : ''}</small></div>
        <dl className="finance-definition-list"><div><dt>{selectedEntry.kind === 'expense' ? 'Получатель' : 'Плательщик'}</dt><dd>{selectedCounterparty ? <button type="button" onClick={() => { setSelectedEntryId(null); setCounterpartyId(selectedCounterparty.id); }}>{selectedEntry.counterparty} <ArrowUpRight size={14} /></button> : selectedEntry.counterparty}</dd></div><div><dt>Сумма договорённости</dt><dd>{money(selectedEntry.amount)}</dd></div>{settledAmountFor(selectedEntry, state) !== paidAmountFor(selectedEntry, state) && <div><dt>Погашено зачётом</dt><dd>{money(settledAmountFor(selectedEntry, state) - paidAmountFor(selectedEntry, state))}</dd></div>}{outstandingAmountFor(selectedEntry, state) > 0 && <div><dt>{selectedEntry.kind === 'expense' ? 'Осталось оплатить' : 'Ожидается'}</dt><dd>{money(outstandingAmountFor(selectedEntry, state))}</dd></div>}{outstandingAmountFor(selectedEntry, state) > payableAmountFor(selectedEntry, state) && <div><dt>Удержано до освобождения</dt><dd>{money(outstandingAmountFor(selectedEntry, state) - payableAmountFor(selectedEntry, state))}</dd></div>}<div><dt>Дата документа / записи</dt><dd>{formatDate(selectedEntry.date, true)}</dd></div>{hasJournalHistory ? <div><dt>Даты расчётов</dt><dd>В истории платежей ниже</dd></div> : !selectedEntry.payments?.length && <div><dt>Дата оплаты</dt><dd>{selectedEntry.paidAt ? formatDate(selectedEntry.paidAt, true) : 'Не установлена'}</dd></div>}</dl>
        <FinanceScheduleSync state={state} role={role} entryId={selectedEntry.id} onEditPlan={openPaymentPlan} onOpenSchedule={() => { setSelectedEntryId(null); onNavigate('schedule'); }} />
        <details className="finance-disclosure"><summary>Документы и источник</summary><p className="finance-original-description">{selectedEntry.description}</p>{selectedEntry.document && <p className="finance-muted">{selectedEntry.document}</p>}{selectedEntry.kind === 'expense' && <PaymentEvidence entry={selectedEntry} documents={state.documents} state={state} />}{selectedEntry.historicalPayment && <><p className="finance-muted">{selectedEntry.historicalPayment.confirmation}</p><button type="button" className="button button--secondary" onClick={() => { setSelectedEntryId(null); onNavigate('project', selectedEntry.historicalPayment!.sourceDocumentId); }}>Открыть исходный документ</button></>}{!selectedEntry.historicalPayment && selectedEntry.paymentDocument && <p>{selectedEntry.paymentDocument}</p>}<div className="finance-linked-list">{financeEntryEvidenceDocuments(selectedEntry, state.documents, state).map(document => <button type="button" key={document.id} onClick={() => { setSelectedEntryId(null); onNavigate('project', document.id); }}><span><strong>{document.name}</strong><small>Оригинал документа · {document.fileName}</small></span><ArrowUpRight size={16} /></button>)}</div></details>
        <details className="finance-disclosure"><summary>История платежей</summary><PaymentHistory entry={selectedEntry} state={state} />{!paymentMovements(selectedEntry, state).some(movement => movement.amount !== 0) && <p className="finance-muted">Денежных оплат и возвратов пока нет.</p>}</details>
        <details className="finance-disclosure"><summary>Смета, этап и приёмка</summary>
          {selectedEntry.acceptanceSource && <p>{expenseAcceptanceSources(state,selectedEntry).find(item=>item.id===selectedEntry.acceptanceSource)?.label ?? 'Проверить прежнее основание приёмки'}</p>}
          {selectedEntry.acceptanceDocumentId && state.documents.filter(doc=>doc.id===selectedEntry.acceptanceDocumentId).map(doc=><p key={doc.id}>{doc.category==='act'?'Акт':'Документ'} · {doc.name} · {doc.status==='signed'?'подписан':doc.status==='draft'?'черновик':'в реестре'}</p>)}<dl className="finance-definition-list"><div><dt>Статья</dt><dd>{state.budgetLines.find(line => line.id === selectedEntry.budgetLineId)?.name ?? 'Не распределено'}</dd></div><div><dt>Этап</dt><dd>{state.stages.find(stage => stage.id === selectedEntry.stageId)?.shortName ?? 'Не указан'}</dd></div>{selectedEntry.kind === 'expense' && <div><dt>Финансовая приёмка</dt><dd>{acceptedAmountFor(selectedEntry) ? money(acceptedAmountFor(selectedEntry)) : 'Не записана'}</dd></div>}</dl>{selectedEntry.createdBy && <p className="finance-muted">Добавил: {selectedEntry.createdBy}</p>}{selectedEntry.approvedBy && <p className="finance-muted">Утвердил: {selectedEntry.approvedBy}</p>}</details>
      </FinanceDrawer>}

      {selectedLine && <Modal wide title={selectedLine.name} subtitle="Статья сметы и все связанные обязательства." onClose={() => setSelectedLineId(null)}>{selectedLine.sourceRow && <section className="entity-detail-card"><small>Исходная смета · строка {selectedLine.sourceRow}</small>{selectedLine.outsideSourceTotal && <p>В файле: {money(selectedLine.sourcePlan ?? 0)}. Строка не включена в итог исходной формулы; её включение в бюджет требует решения.</p>}<p>Колонка «Факт»: {selectedLine.sourceFact === undefined ? "не заполнена" : money(selectedLine.sourceFact)}. Это значение для сверки, отдельно от реестра оплат.</p>{Object.entries(selectedLine.sourceParticipantAmounts ?? {}).filter(([, amount]) => amount !== null).map(([name, amount]) => <span key={name}>{name}: {money(amount!)} · из исходной таблицы</span>)}</section>}<div className="finance-drilldown"><div><small>План</small><strong>{money(selectedLine.plan)}</strong></div><div><small>Прогноз затрат</small><strong>{summary.estimateKind === 'internal_cost' ? money(lineForecast(state, selectedLine)) : 'Нужна внутренняя смета'}</strong></div><div><small>Обязательства</small><strong>{money(lineTotals(state, selectedLine).committed)}</strong></div><div><small>Принято</small><strong>{money(lineTotals(state, selectedLine).accepted)}</strong></div><div><small>Оплачено</small><strong>{money(lineTotals(state, selectedLine).paid)}</strong></div></div><div className="entity-related-list">{state.financeEntries.filter((entry) => entry.budgetLineId === selectedLine.id).map((entry) => <button type="button" key={entry.id} onClick={() => { setSelectedLineId(null); setSelectedEntryId(entry.id); }}><span><strong>{entry.description}</strong><small>{entry.counterparty} · {formatDate(entry.date, true)}</small></span><strong>{money(entry.amount)}</strong></button>)}{!state.financeEntries.some((entry) => entry.budgetLineId === selectedLine.id) && <div className="table-empty">По статье ещё нет обязательств и оплат.</div>}</div><div className="modal__actions"><button type="button" className="button button--secondary" disabled={!state.budgetLines.some(line => line.id === selectedLine.id)} onClick={() => openLineEdit(selectedLine)}>{versionedBudget ? 'Изменить прогноз' : 'Изменить план и прогноз'}</button><button type="button" className="button button--primary" onClick={() => { setSelectedLineId(null); setFormKind('expense'); setFormError(''); setForm({ ...form, budgetLineId: selectedLine.id, stageId: selectedLine.stageIds[0], date: financeToday() }); setShowForm(true); }}>Добавить обязательство</button></div></Modal>}

      {counterpartyId && <CounterpartyModal state={state} counterpartyId={counterpartyId} onClose={() => setCounterpartyId(null)} onOpenFinanceEntry={(id) => { setCounterpartyId(null); setSelectedEntryId(id); }} />}

      {attachmentEntryId && state.financeEntries.find(entry => entry.id === attachmentEntryId) && <FinanceAttachmentModal state={state} role={role} entry={state.financeEntries.find(entry => entry.id === attachmentEntryId)!} onAttach={finance.attachDocument} onClose={() => setAttachmentEntryId(null)} />}

      {actionEntryId && (() => {
        const entry = state.financeEntries.find(item => item.id === actionEntryId);
        if (!entry) return null;
        const title = actionKind === 'accept' ? 'Фактическая приёмка' : actionKind === 'pay' ? 'Записать оплату' : 'Записать поступление';
        const documents = state.documents.filter(document => document.fileKey && !document.clientVisible && (document.financeEntryId === entry.id || document.counterpartyId === entry.counterpartyId));
        const close = () => { actionUploadController.current?.abort(); setActionEntryId(null); };
        return <Modal title={title} subtitle={`${financeEntryTitle(entry)} · ${entry.counterparty}`} onClose={close}><form className="modal-form" onSubmit={saveAction}>
          {actionError && <p role="alert" className="form-warning">{actionError}</p>}
          <fieldset className="finance-action-fields" disabled={actionSaving}>
            {actionKind === 'accept' && <Field label="Принятая работа или поставка" hint="Выберите конкретное основание, к которому относится эта сумма"><select required value={actionForm.source} onChange={event => setActionForm({ ...actionForm, source: event.target.value })}><option value="">Выберите основание</option>{expenseAcceptanceSources(state, entry).map(source => <option key={source.id} value={source.id}>{source.label}</option>)}</select></Field>}
            <div className="finance-action-context"><div><small>Обязательство</small><strong>{money(entry.amount)}</strong></div><div><small>{actionKind === 'accept' ? 'Уже принято' : actionKind === 'receive' ? 'Уже получено' : 'Уже оплачено'}</small><strong>{money(actionKind === 'accept' ? acceptedAmountFor(entry) : paidAmountFor(entry, state))}</strong></div></div>
            <div className="form-grid"><Field label="Фактическая сумма, ₽"><input required min="0.01" step="0.01" max={financeMoney(actionKind === 'accept' ? entry.amount - acceptedAmountFor(entry) : payableAmountFor(entry, state))} type="number" inputMode="decimal" value={actionForm.amount} onChange={event => setActionForm({ ...actionForm, amount: event.target.value })} /></Field><Field label="Фактическая дата"><input required type="date" max={financeToday()} value={actionForm.date} onChange={event => setActionForm({ ...actionForm, date: event.target.value })} /></Field></div>
            {actionKind === 'pay' && acceptedAmountFor(entry) < paidAmountFor(entry, state) + Number(actionForm.amount || 0) && <p className="finance-inline-note">Оплата включает аванс. Выполнение и приёмка работ от этого не изменятся.</p>}
            <Field label={actionKind === 'accept' ? 'Акт / УПД / ТН или основание' : 'ПП / чек или основание оплаты'} hint="Если файла пока нет, запись сохранится как текстовое основание."><input required value={actionForm.document} onChange={event => setActionForm({ ...actionForm, document: event.target.value })} placeholder={actionKind === 'accept' ? 'Акт №…' : 'Платёжное поручение №… / подтверждение ответственного'} /></Field>
            <Field label="Приложить оригинал" hint="PDF, изображения или офисный документ · до 20 МБ"><input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.heic,.doc,.docx,.xls,.xlsx,.csv,.txt" onChange={event => { const file = event.target.files?.[0] ?? null; setActionFile(file); setActionUploadedFile(undefined); setActionDocumentId(''); if (file && !actionForm.document.trim()) setActionForm({ ...actionForm, document: file.name }); }} /></Field>
            {documents.length > 0 && <Field label="Или выбрать загруженный документ"><select value={actionDocumentId} onChange={event => { setActionDocumentId(event.target.value); setActionFile(null); setActionUploadedFile(undefined); const document = documents.find(item => item.id === event.target.value); if (document) setActionForm({ ...actionForm, document: document.name }); }}><option value="">Не выбран</option>{documents.map(document => <option key={document.id} value={document.id}>{document.name}</option>)}</select></Field>}
          </fieldset>
          {actionSaving && <p role="status" className="finance-muted">{actionFile && !actionUploadedFile ? 'Загружаем оригинал документа…' : 'Сохраняем запись…'}</p>}
          {actionUploadedFile && !actionSaving && <p className="finance-muted">Файл загружен. При повторном сохранении новая копия не создаётся.</p>}
          <div className="modal__actions"><button type="button" className="button button--ghost" onClick={close}>{actionSaving ? 'Отменить' : 'Закрыть'}</button><button type="submit" className="button button--primary" disabled={actionSaving}>{actionSaving ? 'Сохраняем…' : 'Сохранить факт'}</button></div>
        </form></Modal>;
      })()}


      {editingLineId && <Modal title="Изменить статью сметы" subtitle={state.budgetLines.find((item) => item.id === editingLineId)?.name} onClose={() => setEditingLineId(null)}><form className="modal-form" onSubmit={saveLine}>{lineError && <p role="alert" className="form-warning">{lineError}</p>}<div className="form-grid"><Field label="План, ₽" hint={versionedBudget ? 'Утверждённый план меняется новой версией бюджета' : 'Утверждённая базовая сумма'}><input disabled={versionedBudget} required min="0" step="0.01" type="number" inputMode="decimal" value={lineForm.plan} onChange={(event) => setLineForm({ ...lineForm, plan: event.target.value })} /></Field><Field label="Прогноз, ₽" hint="Ожидаемый итог с учётом изменений"><input required min="0" step="0.01" type="number" inputMode="decimal" value={lineForm.forecast} onChange={(event) => setLineForm({ ...lineForm, forecast: event.target.value })} /></Field><Field label="Версия сметы"><input value={lineForm.version} onChange={(event) => setLineForm({ ...lineForm, version: event.target.value })} /></Field></div><Field label="Источник плана"><input required value={lineForm.source} onChange={(event) => setLineForm({ ...lineForm, source: event.target.value })} /></Field><div className="modal__actions"><button type="button" className="button button--ghost" onClick={() => setEditingLineId(null)}>Отмена</button><button type="submit" className="button button--primary">Сохранить статью</button></div></form></Modal>}
    </div>
  );
}
