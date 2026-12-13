import type { AppState, FinanceEntry } from '../entities/index';
import { outstandingAmountFor } from './finance-totals.js';
import { treasuryProjection, type TreasuryProjectionEvent } from './treasury.js';

export type FinanceCalendarGroup = 'overdue' | 'next7' | 'later' | 'undated';
export interface FinanceCalendarItem {
  id: string;
  entry?: FinanceEntry;
  kind: 'expense' | 'income';
  title: string;
  counterparty?: string;
  remaining: number;
  /** Original scheduled date; never the overdue roll-forward used by the cash forecast. */
  dueDate: string | null;
  group: FinanceCalendarGroup;
  projectionEvent?: TreasuryProjectionEvent;
}

export const financeCalendarToday = (now = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' }).format(now);

export const validFinanceDueDate = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

// Legacy dates include today; treasury shows the seven days after its end-of-day cutoff.
export function financeCalendarItems(state: AppState | Pick<AppState, 'financeEntries'> & Partial<Pick<AppState, 'financeLedger'>>, today = financeCalendarToday(), horizonDays = 7): FinanceCalendarItem[] {
  if (!validFinanceDueDate(today)) throw new Error('Invalid calendar date');
  if (!Number.isSafeInteger(horizonDays) || horizonDays < 1 || horizonDays > 365) throw new Error('Invalid calendar horizon');
  const end = new Date(`${today}T12:00:00Z`);
  end.setUTCDate(end.getUTCDate() + ('treasury' in state && state.treasury?.enabled ? horizonDays : horizonDays - 1));
  const cutoff = end.toISOString().slice(0, 10);
  const groups: FinanceCalendarGroup[] = ['overdue', 'next7', 'later', 'undated'];
  let items: FinanceCalendarItem[];
  if ('treasury' in state && state.treasury?.enabled) {
    const byId = new Map(state.financeEntries.map(entry => [entry.id, entry]));
    // Events are unbounded; a one-day balance horizon avoids calculating unused daily totals.
    // The base scenario includes every remaining obligation, even those paid directly by a participant.
    items = treasuryProjection(state, { today, horizonDays: 1, scenario: 'base' }).events.flatMap(event => {
      const entry = byId.get(event.entryId);
      const dueDate = event.scheduledDate;
      const group: FinanceCalendarGroup = !dueDate ? 'undated' : event.overdue ? 'overdue' : dueDate <= cutoff ? 'next7' : 'later';
      return [{ id: event.id, entry, kind: event.kind, title: event.description, counterparty: entry?.counterparty, remaining: event.amountCents / 100, dueDate, group, projectionEvent: event }];
    });
  } else {
    items = state.financeEntries.flatMap(entry => {
      const remaining = outstandingAmountFor(entry, state);
      if (!Number.isFinite(remaining) || remaining <= 0) return [];
      const dueDate = validFinanceDueDate(entry.dueDate) ? entry.dueDate : null;
      const group: FinanceCalendarGroup = !dueDate ? 'undated' : dueDate < today ? 'overdue' : dueDate <= cutoff ? 'next7' : 'later';
      return [{ id: entry.id, entry, kind: entry.kind, title: entry.description, counterparty: entry.counterparty, remaining, dueDate, group }];
    });
  }
  return items.sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group)
    || (a.dueDate ?? '').localeCompare(b.dueDate ?? '')
    || a.title.localeCompare(b.title, 'ru')
    || a.id.localeCompare(b.id));
}

export const financeCalendarTotal = (items: FinanceCalendarItem[]) => items.reduce((sum, item) => sum + Math.round(item.remaining * 100), 0) / 100;

/** One reminder per outstanding PPR funding row, using the original date even after rollover. */
export function fundingAlerts(state: AppState, today: string, role: string) {
  if (role !== 'management' || !state.treasury?.enabled) return [];
  const ids = new Set((state.treasury.cashPlans ?? []).filter(p => p.kind === 'expense' &&
    p.dateRule?.kind === 'stage_start').map(p => p.id));
  if (!ids.size) return [];
  return financeCalendarItems(state, today, 14).flatMap(item => {
    const event = item.projectionEvent;
    if (item.kind !== 'expense' || !item.remaining || event?.sourceType !== 'cash_plan' ||
      !event.sourceId || !ids.has(event.sourceId) || event.excluded || item.group === 'later') return [];
    const days = item.dueDate ? Math.round((Date.parse(item.dueDate) - Date.parse(today)) / 86400000) : null;
    const label = days === null ? 'Нет даты' : days < 0 ? 'Сверить' : days === 0 ? 'Сегодня' :
      days === 1 ? 'Завтра' : 'Через ' + days + (days < 5 ? ' дня' : ' дней');
    const date = item.dueDate ? item.dueDate.split('-').reverse().join('.') : 'Указать срок';
    const amount = item.remaining.toLocaleString('ru-RU', {maximumFractionDigits:2}) + ' ₽';
    return [{ id:item.id, title:item.title, label, days, detail:date + ' · План ' + amount }];
  });
}
