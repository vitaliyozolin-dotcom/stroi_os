import type { AppState } from '../entities/index';
import { financeCashMovementRows } from './finance.ts';

export function projectCash(state: AppState) {
  const entries = new Map(state.financeEntries.map(row => [row.id, row]));
  const operations = new Map(state.financeLedger?.operations.map(row => [row.id, row]));
  const accounts = new Map(state.treasury?.accounts.map(row => [row.id, row.name]));
  const escrowId = state.project.funding?.escrowAccountId;
  let received = 0, spent = 0;
  const rows = financeCashMovementRows(state).flatMap(row => {
    if (escrowId && row.accountId === escrowId) return [];
    const op = row.sourceOperationId ? operations.get(row.sourceOperationId) : undefined;
    if (op?.kind === 'transfer' && !(escrowId && [op.accountId, op.toAccountId].includes(escrowId))) return [];
    const entry = row.entryId ? entries.get(row.entryId) : undefined;
    const source = op ?? entry;
    const incoming = row.inflowCents > 0;
    received += row.inflowCents;
    spent += row.outflowCents;
    return [{ id: row.id, incoming, cents: incoming ? row.inflowCents : row.outflowCents, date: row.date,
      purpose: source?.description || 'Назначение не указано',
      party: (incoming ? op?.actualPayer : op?.actualPayee) || source?.counterparty || (entry?.counterpartyId ? state.counterparties.find(p=>p.id===entry.counterpartyId)?.name : '') || 'Контрагент не указан',
      account: accounts.get(row.accountId || '') || 'Счёт не указан' }];
  }).sort((a,b) => (b.date || '').localeCompare(a.date || ''));
  return { received, spent, rows };
}
