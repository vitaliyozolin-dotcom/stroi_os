import { EntryCheck, useQuickEntry } from './EntryCheck';
import { financeWorkspaceSummary } from '../domain/finance-workspace.js';
import { FundingBrief } from './FundingBrief';
import { useState, type FormEvent } from 'react';
import { ArrowDownLeft, ArrowUpRight, Plus } from 'lucide-react';
import type { AppState, UserRole } from '../entities/index';
import type { StateChangeSink } from '../application';
import { escrowFundingBlockers } from '../domain/sales-workflow.js';
import { projectDisplayName } from '../domain/project-naming.js';
import { ledgerEffect } from '../domain/finance-ledger.js';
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
  useQuickEntry(state.project.id,action=>{if(role==='management' && (action==='receipt'||action==='payment')) setKind(action)});
  const cash = projectCash(state);
  const todayKey=financeToday();
  const reconciliation = role === 'management' ? ledgerEffect(state, {today: todayKey}).warnings : [];
  const undated = cash.rows.filter(row=>!row.date);
  const summary = role==='management' ? financeWorkspaceSummary(state,todayKey) : null;
  const openingMissing = summary?.availableCashCents == null;
  const contracts = new Map<string,{name:string; count:number; cents:number}>();
  for (const row of cash.rows) {
    if (row.incoming) continue;
    const number = row.purpose?.match(/договор[ау]?\s*№\s*([А-Яа-яЁёA-Za-z0-9./-]+)/iu)?.[1];
    if (!number || !row.party?.trim() || row.party==='Контрагент не указан') continue;
    const key = JSON.stringify([row.party,number]);
    const group = contracts.get(key) ?? {name:row.party+' · договор №'+number,count:0,cents:0};
    group.count++; group.cents+=row.cents;
    contracts.set(key,group);
  }
  const groups = [...contracts.values()].filter(group=>group.count>1);
  const reviewTasks = state.tasks.filter(t => !['done','canceled'].includes(t.status) && /свести|сверить|сверка|взаимозач[её]т/i.test(t.title));
  const deposit = state.project.funding?.escrow?.deposited;
  const isEscrow = state.project.funding?.route === 'escrow' || state.project.lifecycle?.usesEscrow === 'yes' || props.escrowOpen;
  const target = state.project.funding?.escrow?.planned?.amountCents || Math.round((state.project.contractValue || 0) * 100);
  const remaining = Math.max(0, target - (deposit?.amountCents ?? 0));
  const blockers = isEscrow && role === 'management' ? escrowFundingBlockers(state) : [];
  return <section className="simple-cash">
    <header><small>{projectDisplayName(state.project)}</small><h1>Деньги проекта</h1></header>
    {props.onCalendar && summary && <FundingBrief state={state} today={todayKey} summary={summary} onOpen={props.onCalendar}/>}
    <div className="cash-totals"><div><span><ArrowDownLeft size={16}/> Пришло</span><strong>{money(cash.received / 100)}</strong></div>
      <div><span><ArrowUpRight size={16}/> Ушло</span><strong>{money(cash.spent / 100)}</strong></div></div>
    <small>Разница поступлений и расходов · {money((cash.received-cash.spent)/100)}. Остаток по счетам считается отдельно.</small>
    {role==='coordinator' && !state.treasury?.accounts.some(a=>a.id!==state.project.funding?.escrowAccountId) && <p>Для ввода платежей руководителю нужно добавить расчётный счёт или кассу.</p>}
    {role==='coordinator' && <p>Можно вносить новые поступления и расходы. Исправления проводит руководитель.</p>}
    {(role === 'management' || (role==='coordinator' && state.treasury?.accounts.some(a=>a.id!==state.project.funding?.escrowAccountId))) && <div className="cash-actions"><button type="button" className="button button--primary" onClick={()=>setKind('receipt')}><Plus size={16}/>Поступление</button>
      <button type="button" className="button button--secondary" onClick={()=>setKind('payment')}><Plus size={16}/>Расход</button></div>}
    {role === 'management' && state.financeLedger?.receiptCorrections?.map(item =>
      <p className="ledger-note" key={item.duplicateId}>{item.reason}</p>)}
    {role === 'management' && (groups.length>0 || openingMissing || !!summary?.cashWarnings?.length || undated.length > 0 || reconciliation.length > 0 || reviewTasks.length > 0) &&
      <details className="cash-list" style={{overflowWrap:'anywhere'}}>
        <summary style={{cursor:'pointer'}}>Сверка денег{openingMissing ? ' · остаток не подтверждён' : ''}{reconciliation.length ? ' · замечаний ' + reconciliation.length : ''}</summary>
        {openingMissing && <p>«Пришло» и «Ушло» показывают движение денег. Для расчёта остатка подтвердите начальные суммы по счетам в планировании.</p>}
        {!!summary?.cashWarnings?.length && <details><summary>Что проверить в платёжном календаре · {summary.cashWarnings.length}</summary><ul>{summary.cashWarnings.map((w,i)=><li key={i}>{w}</li>)}</ul></details>}
        {undated.length>0 && <p>Операции без даты оплаты · {undated.length} на {money(undated.reduce((sum,row)=>sum+row.cents,0)/100)}. Включены в общий итог, но не в периоды календаря. Для сверки откройте «Операции» и выберите записи без даты.</p>}
        {groups.length>0 && <details><summary>Списания по совпадению поставщика и номера договора · {groups.length}</summary>
          <p>Суммы уже включены в расходы. Проверьте назначение по документам до распределения.</p>
          {groups.map(g=><p key={g.name}>{g.name} · платежей {g.count} · {money(g.cents/100)}</p>)}</details>}
        {reviewTasks.map(t => <p key={t.id}>{t.title} · {t.assigneeName || 'Ответственный не назначен'}</p>)}
        {reconciliation.length > 0 && <><p>Перед распределением проверьте, есть ли платёж в реестре. Повторно вносить его не нужно.</p>
          <ul>{reconciliation.map((warning,i) => <li key={i}>{warning}</li>)}</ul></>}
        <button type="button" className="text-button" onClick={props.onAdvanced}>Открыть смету и планирование</button>
      </details>}
    <section className="cash-list"><h2>Платежи</h2>{!cash.rows.length && <p>Платежей пока нет.</p>}
      <ul>{cash.rows.slice(0,limit).map(row=><li key={row.id}><div><strong>{row.incoming?'Поступление':'Списание'}</strong>{row.purpose && <small>Назначение · «{row.purpose}»</small>}
        <span>{row.incoming ? row.party + ' → ' + row.account : row.account + ' → ' + row.party}</span>
        <small>{row.date ? formatDate(row.date,true) : 'Дата не указана'}</small></div>
        <b data-in={row.incoming}>{row.incoming ? '+' : '−'}{money(row.cents/100)}</b></li>)}</ul>
      {limit < cash.rows.length && <button className="text-button" onClick={()=>setLimit(limit+30)}>Показать ещё</button>}
    </section>
    {isEscrow && <section className="cash-escrow"><div><strong>Эскроу заказчика</strong><small>{deposit ? 'Поступило ' + money(deposit.amountCents/100) + ' · ' + formatDate(deposit.date,true) : target > 0 ? 'Ожидается ' + money(target/100) : 'Поступление пока не подтверждено'}</small>
      {deposit && role === 'management' && <small>{remaining > 0 ? 'Осталось внести ' + money(remaining/100) : blockers.length ? blockers[0] : 'Эскроу наполнен'}</small>}</div>
      {role === 'management' && (!deposit || blockers.length > 0) && <button type="button" className="text-button" onClick={()=>setEscrow(true)}>{!deposit ? 'Указать сумму' : remaining > 0 ? 'Обновить итог' : 'Уточнить данные'}</button>}</section>}
    {role!=='coordinator' && <button type="button" className="text-button cash-more" onClick={props.onAdvanced}>Смета и планирование <ArrowUpRight size={15}/></button>}
    {kind && <CashEntry {...props} kind={kind} onClose={()=>setKind(null)}/>}
    {(escrow || props.escrowOpen) && role === 'management' && <EscrowDeposit {...props} onClose={()=>{setEscrow(false);props.onCloseEscrow();}}/>}
  </section>;
}

function CashEntry({state, role, actor, userId, onChange, kind, onClose}: Props & {kind: Kind; onClose: () => void}) {
  const identity = {role:role==='coordinator'?'management' as const:role, name: actor, id: userId};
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
  let entered=0;
  try { entered=requiredCents(amount) } catch { /* Input still incomplete. */ }
  const matches=entered>0 && !newAccount ? projectCash(state).rows.filter(row=>row.incoming===incoming && row.date===date && row.cents===entered):[];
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
      <Field label="Сумма, ₽" hint="Только фактическое движение денег. Если по счёту уже есть договорённость, откройте её в календаре."><input required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></Field>
      <Field label={incoming ? 'От кого' : 'Кому'}><input required value={party} onChange={e=>setParty(e.target.value)}/></Field>
      <Field label="За что"><input required value={purpose} onChange={e=>setPurpose(e.target.value)}/></Field>
      <Field label={incoming ? 'Куда поступили' : 'Откуда оплатили'}><select required value={accountId} onChange={e=>e.target.value==='new' ? setNewAccount(true) : setAccountId(e.target.value)}>
        <option value="">Выберите счёт или кассу</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}{role!=='coordinator' && <option value="new">Добавить счёт или кассу</option>}</select></Field>
      <Field label="Дата платежа"><input required type="date" max={financeToday()} value={date} onChange={e=>setDate(e.target.value)}/></Field>
      <EntryCheck identity={JSON.stringify([kind,date,amount,party,purpose,accountId])} matches={matches.map(row=>[date,money(row.cents/100),row.party,row.purpose,row.account].join(' · '))}/>
    </>}{error && <p role="alert">{error}</p>}
    <button className="button button--primary">{newAccount ? 'Добавить счёт' : 'Записать платёж'}</button>
    </form></Modal>;
}
