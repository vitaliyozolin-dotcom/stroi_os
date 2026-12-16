import { financeWorkspaceSummary } from '../domain/finance-workspace.js';
import { financeCalendarItems } from '../domain/finance-calendar';
import type { AppState } from '../entities/index';
import { money } from '../presentation/formatting';
import { ArrowUpRight } from 'lucide-react';

export function FundingBrief({state,today,summary,onOpen}:{state:AppState;today:string;summary:ReturnType<typeof financeWorkspaceSummary>;onOpen:()=>void}) {
  const due = financeCalendarItems(state,today,14).filter(i=>i.kind==='expense' && i.remaining>0 && !i.projectionEvent?.excluded);
  const late = due.filter(i=>i.group==='overdue');
  const next = due.find(i=>i.dueDate && i.dueDate>=today && i.projectionEvent?.sourceType==='cash_plan' &&
    state.treasury?.cashPlans?.some(p=>p.id===i.projectionEvent?.sourceId && p.dateRule?.kind==='stage_start'));
  const payment = due.find(i=>i.entry && i.dueDate);
  const day=(d?:string|null)=>d?new Date(d).toLocaleDateString('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'}):'Без даты';
  return <button type="button" className="a-funding owner-funding" onClick={onOpen}>
    <span>Платёжный календарь · 14 дней <ArrowUpRight size={17}/></span>
    <strong>{summary.needs14Cents===null?'Нет плана':money(summary.needs14Cents/100)}</strong>
    <small>Доступно · {summary.availableCashCents===null?'остаток неизвестен':money(summary.availableCashCents/100)}{!summary.cashComplete && ' · План неполный'}</small>
    {summary.firstDeficitDate && <small>Риск дефицита · {day(summary.firstDeficitDate)}{summary.firstDeficitCents !== null && summary.firstDeficitCents > 0 && ' · ' + money(summary.firstDeficitCents/100)}{summary.firstDeficitDate > summary.horizonEnd && ' · вне 14 дней'}</small>}
    {late.length>0 && <span className="fund-line"><span>{late[0].title.replace(' · весь бюджет до сверки ', ' · сверить ')} · срок прошёл{late.length>1?' (ещё '+(late.length-1)+')':''}</span><b>{money(late[0].remaining)}</b></span>}
    {next && <span className="fund-line"><span>{next.title.replace(/^К старту · /,'')} · к {day(next.dueDate)}{next.dueDate && next.dueDate > summary.horizonEnd?' · вне периода':''}</span><b>{money(next.remaining)}</b></span>}
    <small className="payment-state">{payment ? [payment.group==='overdue'?'Просрочено':'Платёж',day(payment.dueDate),money(payment.remaining),payment.title].join(' · ') : 'Ближайший платёж не подтверждён'}</small>
  </button>
}
