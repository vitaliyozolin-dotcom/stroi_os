import { financeCalendarItems } from '../domain/finance-calendar';
import { useState, type FormEvent } from 'react';
import { ArrowDownLeft, ArrowUpRight, Plus } from 'lucide-react';
import type { AppState, UserRole } from '../entities/index';
import type { StateChangeSink } from '../application';
import { projectCash } from '../domain/project-cash';
import { emptyTreasury } from '../domain/treasury.js';
import { useTreasury } from '../useTreasury';
import { useFinanceLedger } from '../useFinanceLedger';
import { financeToday } from '../presentation/finance-view';
import { money, formatDate } from '../presentation/formatting';
import { Field, Modal } from './Ui';
import { EscrowDeposit } from './EscrowDeposit';
import { requiredCents, ledgerId } from './finance-ledger-ui';
import './simple-cash.css';

type Props = {state: AppState; actor: string; role: UserRole; userId?: string; onChange: StateChangeSink};
type Kind = 'payment' | 'receipt';

export function SimpleCash(props: Props & {escrowOpen: boolean; onCloseEscrow: () => void; onCalendar?: () => void; onAdvanced: () => void}) {
  const {state, role} = props;
  const [kind, setKind] = useState<Kind | null>(null);
  const [escrow, setEscrow] = useState(false);
  const [limit, setLimit] = useState(30);
  const cash = projectCash(state);
  const todayKey=financeToday();
  const due=role==='management'?financeCalendarItems(state,todayKey).filter(i=>i.kind==='expense' && i.remaining>0 && !i.projectionEvent?.excluded):[];
  const payment=due.find(i=>i.entry && i.dueDate);
  const next=due.find(i=>i.dueDate && i.dueDate>=todayKey && !i.projectionEvent?.excluded && i.projectionEvent?.sourceType==='cash_plan' && state.treasury?.cashPlans?.some(p=>p.id===i.projectionEvent?.sourceId && p.dateRule?.kind==='stage_start'));
  const deposit = state.project.funding?.escrow?.deposited;
  const isEscrow = state.project.funding?.route === 'escrow' || state.project.lifecycle?.usesEscrow === 'yes' || props.escrowOpen;
  return <section className="simple-cash">
    <header><small>{state.project.name}</small><h1>Деньги проекта</h1></header>
    {props.onCalendar && role==='management' && <button className="a-funding" type="button" onClick={props.onCalendar}><span>Платёжный календарь <ArrowUpRight size={17}/></span>{next && <><strong>{money(next.remaining)}</strong><small>{next.title} · {formatDate(next.dueDate!,true)}</small></>}<small className="payment-state">{payment ? [payment.group==='overdue'?'Просрочено':'Платёж',formatDate(payment.dueDate!,true),money(payment.remaining),payment.title].join(' · ') : 'Ближайший платёж не подтверждён'}</small></button>}
    <div className="cash-totals"><div><span><ArrowDownLeft size={16}/> Пришло</span><strong>{money(cash.received / 100)}</strong></div>
      <div><span><ArrowUpRight size={16}/> Ушло</span><strong>{money(cash.spent / 100)}</strong></div></div>
    {role === 'management' && <div className="cash-actions"><button type="button" className="button button--primary" onClick={()=>setKind('receipt')}><Plus size={16}/>Поступление</button>
      <button type="button" className="button button--secondary" onClick={()=>setKind('payment')}><Plus size={16}/>Расход</button></div>}
    <section className="cash-list"><h2>Платежи</h2>{!cash.rows.length && <p>Платежей пока нет.</p>}
      <ul>{cash.rows.slice(0,limit).map(row=><li key={row.id}><div><strong>{row.incoming?'Поступление':'Списание'}</strong>{row.purpose && <small>Назначение · «{row.purpose}»</small>}
        <span>{row.incoming ? row.party + ' → ' + row.account : row.account + ' → ' + row.party}</span>
        <small>{row.date ? formatDate(row.date,true) : 'Дата не указана'}</small></div>
        <b data-in={row.incoming}>{row.incoming ? '+' : '−'}{money(row.cents/100)}</b></li>)}</ul>
      {limit < cash.rows.length && <button className="text-button" onClick={()=>setLimit(limit+30)}>Показать ещё</button>}
    </section>
    {isEscrow && <section className="cash-escrow"><div><strong>Эскроу заказчика</strong><small>{deposit ? 'Поступило ' + money(deposit.amountCents/100) + ' · ' + formatDate(deposit.date,true) : 'Поступление пока не подтверждено'}</small></div>
      {role === 'management' && <button type="button" className="text-button" onClick={()=>setEscrow(true)}>Указать сумму</button>}</section>}
    <button type="button" className="text-button cash-more" onClick={props.onAdvanced}>Смета и планирование <ArrowUpRight size={15}/></button>
    {kind && <CashEntry {...props} kind={kind} onClose={()=>setKind(null)}/>}
    {(escrow || props.escrowOpen) && role === 'management' && <EscrowDeposit {...props} onClose={()=>{setEscrow(false);props.onCloseEscrow();}}/>}
  </section>;
}

function CashEntry({state, role, actor, userId, onChange, kind, onClose}: Props & {kind: Kind; onClose: () => void}) {
  const identity = {role, name: actor, id: userId};
  const ledger = useFinanceLedger(state, identity, onChange);
  const treasury = useTreasury(state, identity, onChange);
  const accounts = (state.treasury?.accounts || []).filter(a=>a.id!==state.project.funding?.escrowAccountId);
  const [expected, setExpected] = useState(ledger.snapshot);
  const [id] = useState(()=>ledgerId('cash'));
  const [accountId, setAccountId] = useState(accounts.length === 1 ? accounts[0].id : '');
  const [newAccount, setNewAccount] = useState(accounts.length === 0);
  const [accountName, setAccountName] = useState(''), [entity,setEntity] = useState('');
  const [shared, setShared] = useState(false), [sharedKey, setSharedKey] = useState('');
  const [opening, setOpening] = useState(''), [share, setShare] = useState('');
  const [asOf, setAsOf] = useState(financeToday), [basis, setBasis] = useState('');
  const [amount,setAmount] = useState(''), [party,setParty] = useState(''), [purpose,setPurpose] = useState('');
  const [date,setDate] = useState(financeToday);
  const [error,setError] = useState('');
  const incoming = kind === 'receipt';
  function submit(e: FormEvent) {
    e.preventDefault(); setError('');
    try {
      if (newAccount) {
        const current = state.treasury ?? emptyTreasury();
        const account = {
          id: ledgerId('account'), currency: 'RUB' as const, legalEntityId: entity.trim(), name: accountName.trim(),
          isProjectDedicated: !shared,
          ...(shared ? {
            sharedAccountKey: sharedKey.trim(),
            opening: {asOf, amountCents: requiredCents(opening, 'Остаток', true), confirmed: true, source: basis.trim()},
            projectAllocationCents: requiredCents(share, 'Деньги проекта', true),
          } : {}),
        };
        const result = treasury.save({...current, accounts: [...current.accounts, account],
          changeReason: 'Добавлен счёт для записи платежей'}, treasury.snapshot);
        if (!result.ok) throw new Error(result.error);
        setAccountId(account.id);
        setNewAccount(false);
        setExpected('');
        return;
      }
      const result = ledger.operation({id, kind, accountId, date, amountCents:requiredCents(amount), description:purpose.trim(),
        counterparty:party.trim(), confirmation:'confirmed', allocations:[], source:'Запись о платеже · ' + actor}, expected || ledger.snapshot);
      if (!result.ok) throw new Error(result.error);
      onClose();
    } catch (err) {setError(err instanceof Error ? err.message : 'Проверьте платёж.');}
  }
  return <Modal title={newAccount ? 'Добавить счёт или кассу' : incoming ? 'Поступление' : 'Расход'} onClose={onClose}>
    <form className="modal-form" onSubmit={submit}>{newAccount ? <>
      <Field label="Название счёта или кассы"><input required value={accountName} placeholder="Например, расчётный счёт" onChange={e=>setAccountName(e.target.value)}/></Field>
      <Field label="Владелец счёта"><input required value={entity} onChange={e=>setEntity(e.target.value)}/></Field>
      <label className="checkbox-field"><input type="checkbox" checked={shared} onChange={e=>setShared(e.target.checked)}/>Используем этот счёт в других проектах</label>
      {shared && <><Field label="Общий идентификатор счёта" hint="Тот же номер или код, что и в других проектах."><input required maxLength={120} pattern="[a-zA-Z0-9._:\-]+" value={sharedKey} onChange={e=>setSharedKey(e.target.value)}/></Field>
        <Field label="Дата остатка"><input type="date" required max={financeToday()} value={asOf} onChange={e=>setAsOf(e.target.value)}/></Field>
        <Field label="Остаток на всём счёте, ₽"><input required inputMode="decimal" value={opening} onChange={e=>setOpening(e.target.value)}/></Field>
        <Field label="Из них деньги проекта, ₽"><input required inputMode="decimal" value={share} onChange={e=>setShare(e.target.value)}/></Field>
        <Field label="Чем подтверждён остаток"><input required value={basis} onChange={e=>setBasis(e.target.value)}/></Field></>}
      {!!accounts.length && <button className="text-button" type="button" onClick={()=>setNewAccount(false)}>Выбрать существующий</button>}
    </> : <>
      <Field label="Сумма, ₽"><input required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></Field>
      <Field label={incoming ? 'От кого' : 'Кому'}><input required value={party} onChange={e=>setParty(e.target.value)}/></Field>
      <Field label="За что"><input required value={purpose} onChange={e=>setPurpose(e.target.value)}/></Field>
      <Field label={incoming ? 'Куда поступили' : 'Откуда оплатили'}><select required value={accountId} onChange={e=>e.target.value==='new' ? setNewAccount(true) : setAccountId(e.target.value)}>
        <option value="">Выберите счёт или кассу</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}<option value="new">Добавить счёт или кассу</option></select></Field>
      <Field label="Дата платежа"><input required type="date" max={financeToday()} value={date} onChange={e=>setDate(e.target.value)}/></Field>
    </>}{error && <p role="alert">{error}</p>}
    <button className="button button--primary">{newAccount ? 'Добавить счёт' : 'Записать платёж'}</button>
    </form></Modal>;
}
