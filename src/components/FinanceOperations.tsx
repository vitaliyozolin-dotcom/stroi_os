import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Search } from 'lucide-react';
import type { AppState } from '../entities/index';
import { paymentEvidence } from '../domain/payment-evidence';
import { financeEntryTitle, financeToday } from '../presentation/finance-view';
import { projectCashFacts } from '../domain/finance-totals.js';
import { formatDate, money } from '../presentation/formatting';

export function FinanceOperations({ state, onOpenEntry, onJournal }: { state: AppState; onJournal: () => void; onOpenEntry: (id: string) => void }) {
  const [kind, setKind] = useState<'all' | 'expense' | 'income'>('all');
  const [query, setQuery] = useState('');
  const [period, setPeriod] = useState('all');
  const [limit, setLimit] = useState(20);
  const movements = useMemo(() => projectCashFacts(state).rows.map(row => ({
    ...row, amount:row.cents/100, entry:state.financeEntries.find(e=>e.id===row.entryId),
    operation:state.financeLedger?.operations.find(o=>o.id===row.operationId)
  })), [state]);
  const today = financeToday();
  const cutoff = new Date(`${today}T12:00:00Z`);
  cutoff.setUTCDate(cutoff.getUTCDate() - 29);
  const from = cutoff.toISOString().slice(0, 10);
  const rows = movements.filter(row => {
    if (kind !== 'all' && (row.incoming ? 'income' : 'expense') !== kind) return false;
    if (query && !`${row.purpose} ${row.party} ${row.entry?.document ?? ''} ${row.amount}`.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'))) return false;
    if (period === 'undated') return !row.date;
    if (period === 'month') return Boolean(row.date && row.date.slice(0, 7) === today.slice(0, 7) && row.date <= today);
    if (period === '30') return Boolean(row.date && row.date >= from && row.date <= today);
    return true;
  });
  const income = rows.filter(row => row.incoming).reduce((sum, row) => sum + row.amount, 0);
  const expense = rows.filter(row => !row.incoming).reduce((sum, row) => sum + row.amount, 0);
  const undated = movements.filter(row => !row.date && (kind === 'all' || (row.incoming ? 'income' : 'expense') === kind)).length;
  const reset = () => setLimit(20);
  return <section className="finance-operations" aria-label="Записанные денежные операции" data-tour="finance-flow">
    <div className="finance-operations__toolbar">
      <div className="finance-segments" role="group" aria-label="Вид операций">{([['all', 'Все'], ['expense', 'Расходы'], ['income', 'Поступления']] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={kind === value} onClick={() => { setKind(value); reset(); }}>{label}</button>)}</div>
      <div className="finance-operations__filters"><label className="finance-search"><Search size={17} /><input aria-label="Поиск операций" placeholder="Найти операцию" value={query} onChange={event => { setQuery(event.target.value); reset(); }} /></label><select aria-label="Период операций" value={period} onChange={event => { setPeriod(event.target.value); reset(); }}><option value="all">За всё время</option><option value="month">Этот месяц</option><option value="30">Последние 30 дней</option><option value="undated">Без даты оплаты</option></select></div>
    </div>
    <div className="finance-operations__caption"><span>{rows.length} записей</span><span>{kind !== 'expense' && `Поступило ${money(income)}`}{kind === 'all' && ' · '}{kind !== 'income' && `Оплачено ${money(expense)}`}</span></div>
    {period !== 'all' && period !== 'undated' && undated > 0 && <p className="finance-inline-note">В этот период не включены оплаты без даты. <button type="button" onClick={() => { setPeriod('undated'); reset(); }}>Посмотреть {undated}</button></p>}
    <div className="finance-operation-list">{rows.slice(0, limit).map(row => {
      const entry = row.entry;
      const label = entry ? paymentEvidence(entry, state.documents, state).paymentLabel
        : row.operation?.kind === 'supplier_refund' || row.operation?.kind === 'customer_refund' ? 'Возврат' : 'Журнал';
      return <button className="finance-operation" type="button" key={row.id} onClick={() => entry ? onOpenEntry(entry.id) : onJournal()}>
        <span className={'finance-operation__icon finance-operation__icon--' + (row.incoming ? 'income' : 'expense')}>{row.incoming ? <ArrowDownLeft size={19} /> : <ArrowUpRight size={19} />}</span>
        <span className="finance-operation__description"><strong>{entry ? financeEntryTitle(entry) : row.purpose}</strong><span>{row.party.startsWith('Не указан в смете') ? 'Контрагент не уточнён' : row.party}</span></span>
        <span className="finance-operation__date">{row.date ? formatDate(row.date, true) : 'Дата оплаты неизвестна'}</span>
        <span className="finance-operation__amount"><strong>{row.incoming ? '+' : '−'}{money(row.amount)}</strong><small>{label}</small></span>
      </button>;
    })}</div>
    {!rows.length && <div className="finance-empty"><strong>{movements.length ? 'Ничего не найдено' : 'Записанных оплат пока нет'}</strong><p>{movements.length ? 'Измените поиск или период.' : 'Будущие расходы и поступления находятся в платёжном календаре.'}</p></div>}
    {rows.length > limit && <button className="finance-load-more" type="button" onClick={() => setLimit(value => value + 20)}>Показать ещё · {rows.length - limit}</button>}
  </section>;
}
