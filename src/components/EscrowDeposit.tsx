import { useState, type FormEvent } from 'react';
import { Field, Modal } from './Ui';
import type { AppState, ProjectFunding, UserRole } from '../entities/index';
import type { StateChangeSink } from '../application';
import { validateProjectFundingChanges } from '../domain/project-funding.js';
import { escrowFundingBlockers } from '../domain/sales-workflow.js';
import { financeToday } from '../presentation/finance-view';
import { requiredCents, moneyInput } from './finance-ledger-ui';

export function EscrowDeposit({state, actor, role, onChange, onClose}: {
  state: AppState; actor: string; role: UserRole; onChange: StateChangeSink; onClose: () => void;
}) {
  const [original] = useState(state.project.funding);
  const existing = original?.escrow?.deposited;
  const [amount, setAmount] = useState(moneyInput(existing?.amountCents));
  const [bank, setBank] = useState(original?.bank || '');
  const [reference, setReference] = useState(original?.escrowAccountReference || '');
  const [date, setDate] = useState(existing?.date || financeToday());
  const [source, setSource] = useState(existing?.source || '');
  const [bankPart, setBankPart] = useState(moneyInput(existing?.bankAmountCents));
  const [maternity, setMaternity] = useState(moneyInput(existing?.maternityAmountCents));
  const [error, setError] = useState('');
  function save(event: FormEvent) {
    event.preventDefault();
    if (JSON.stringify(original) !== JSON.stringify(state.project.funding)) { setError('Данные эскроу обновились. Откройте форму заново.'); return; }
    try {
      const deposited = { ...existing, amountCents: requiredCents(amount), date, source: source.trim(),
        bankAmountCents: bankPart.trim() ? requiredCents(bankPart, 'Средства банка', true) : undefined,
        maternityAmountCents: maternity.trim() ? requiredCents(maternity, 'Маткапитал', true) : undefined };
      const funding: ProjectFunding = { ...original, route: 'escrow', bank: bank.trim(), escrowAccountReference: reference.trim(),
        escrow: { ...original?.escrow, deposited }, changeReason: 'Поступление на эскроу · ' + source.trim() };
      const next = { ...state, project: { ...state.project, funding } };
      const validation = validateProjectFundingChanges(state, structuredClone(next), {name: actor, role}, new Date().toISOString());
      if (validation) throw new Error(validation);
      onChange(next, {action:'project_funding_updated', summary: funding.changeReason!}); onClose();
    } catch (e) { setError(e instanceof Error ? e.message : 'Проверьте данные.'); }
  }
  const split = escrowFundingBlockers(state).some(text => /кредитных|маткапитала/.test(text)) || Boolean(bankPart || maternity);
  return <Modal title="Поступление на эскроу" onClose={onClose}><form className="modal-form" onSubmit={save}>
    <Field label="Всего поступило на эскроу, ₽" hint="Укажите общий итог по выписке, включая предыдущие поступления."><input required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></Field>
    <Field label="Дата выписки"><input required type="date" max={financeToday()} value={date} onChange={e=>setDate(e.target.value)}/></Field>
    <Field label="Чем подтверждено"><input required value={source} placeholder="Например, выписка банка № 12" onChange={e=>setSource(e.target.value)}/></Field>
    <details className="finance-disclosure" open={!original?.bank || !(original.escrowAccountId || original.escrowAccountReference) || undefined}><summary>Банк и счёт</summary>
      <Field label="Банк"><input required value={bank} onChange={e=>setBank(e.target.value)}/></Field>
      <Field label="Счёт эскроу"><input required={!original?.escrowAccountId} value={reference} placeholder={state.treasury?.accounts.find(a=>a.id===original?.escrowAccountId)?.name} onChange={e=>setReference(e.target.value)}/></Field>
    </details>
    <details className="finance-disclosure" open={split || undefined}><summary>Кредит и маткапитал</summary>
      <Field label="Из общей суммы — деньги банка, ₽"><input inputMode="decimal" value={bankPart} onChange={e=>setBankPart(e.target.value)}/></Field>
      <Field label="Из общей суммы — маткапитал, ₽"><input inputMode="decimal" value={maternity} onChange={e=>setMaternity(e.target.value)}/></Field>
    </details>
    {error && <p role="alert">{error}</p>}
    <button className="button button--primary">Сохранить</button>
  </form></Modal>;
}
