import { planDays } from './construction/plan-baseline.js';

export function stageTiming(end: string | undefined, closed: boolean, actual: string | undefined, active: boolean, today: string) {
  if (!end) return { tone: 'neutral', text: 'Срок не задан' };
  const delay = planDays(closed ? actual || '' : today, end);
  if (delay === null) return { tone: 'neutral', text: closed ? 'Дата завершения не указана' : 'Срок не задан' };
  if (delay > 0) return { tone: 'late', text: closed ? `Завершён на ${delay} дн. позже` : `Задержка ${delay} дн.` };
  if (closed || active) return { tone: 'on-time', text: closed ? 'Завершён в срок' : 'В сроке' };
  return { tone: 'neutral', text: 'Предстоит' };
}
