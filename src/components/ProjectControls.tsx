import { effectiveLedgerConfirmation, ledgerEntryBalance } from '../domain/finance-ledger.js';
import { useState } from 'react';
import { coverageCandidates, unplannedWorks, openDefects, settlementIssues } from '../domain/project-controls.js';
import { useTreasury } from '../useTreasury';
import type { StateChangeSink } from '../application/state-change';
import type { AppState, Stage, UserRole } from '../entities/index';
import type { PageId } from '../presentation/navigation';
import { money } from '../presentation/formatting';

export function CoverageReview({state,actor,role,userId,onChange}:{state:AppState;actor:string;role:UserRole;userId?:string;onChange:StateChangeSink}) {
  const treasury = useTreasury(state,{name:actor,role,id:userId},onChange);
  const [error,setError] = useState('');
  const matches = coverageCandidates(state);
  if (role!=='management') return null;
  const ledger = state.financeLedger;
  const claims = ledger?.operations.filter(o=>effectiveLedgerConfirmation(ledger,o)==='claimed') ?? [];
  const checks = state.financeEntries.flatMap(entry=>{
    const balance=ledgerEntryBalance(state,entry.id);
    if (!balance || balance.remainingCents===null) return ['Уточнить расчёты · '+entry.description];
    if (balance.overpaidCents) return ['Переплата · '+entry.description+' · '+money(balance.overpaidCents/100)];
    if (balance.remainingCents>0 && !entry.dueDate && !state.treasury?.entryPlans?.some(p=>p.entryId===entry.id && p.tranches?.length))
      return [(entry.kind==='income'?'Поступление':'Расход')+' без срока · '+entry.description+' · '+money(balance.remainingCents/100)];
    return [];
  });
  if (!matches.length && !checks.length && !claims.length) return null;
  const link = (pair:typeof matches[number]) => {
    const t = state.treasury;
    if (!t) return;
    const plans = t.cashPlans?.map(p=>p.id!==pair.planId ? p : {...p,coverage:[...(p.coverage??[]),{entryId:pair.entryId,amountCents:pair.amountCents}]});
    const result = treasury.save({...t,cashPlans:plans,changeReason:'Связь плана с обязательством '+pair.entryId},treasury.snapshot);
    setError(result.ok?'':result.error || 'Проверьте связь');
  };
  return <>{(checks.length>0 || claims.length>0) && <details className="finance-disclosure"><summary>Сверка расчётов · {checks.length+claims.length}</summary>
    {claims.map(o=><p key={o.id}>Требует подтверждения · {o.date} · {money(o.amountCents/100)} · {o.id}</p>)}
    {checks.map((line,i)=><p key={i}>{line}</p>)}
    <small>Проверка по реестру объекта. Для сверки с банком нужна выписка.</small>
  </details>}{matches.length>0 && <details className="finance-disclosure"><summary>Проверить возможный двойной учёт · {matches.length}</summary>
    <p>Пока связь не подтверждена, план и счёт учитываются отдельно. Сопоставьте только одну и ту же поставку. Сумма связи включает уже оплаченную часть.</p>
    {matches.map(p=><article key={JSON.stringify([p.planId,p.entryId])}>
      <strong>{p.plan} · {money(p.amountCents/100)}</strong><p>{p.party} · {p.invoice} · № {p.entryId}</p>
      <button type="button" className="button button--secondary" onClick={()=>link(p)}>Связать на {money(p.amountCents/100)}</button>
    </article>)}
    {error && <p role="alert">{error}</p>}
  </details>}</>;
}

type Event = NonNullable<AppState['project']['workLog']>[number];
export function WorkJournal({state,stage,onChange}:{state:AppState;stage:Stage;onChange:(next:AppState)=>void}) {
  const [note,setNote]=useState('');
  const entries = (state.project.workLog??[]).filter(r=>r.stageId===stage.id);
  const accepted = stage.status==='accepted';
  if (stage.schedule?.kind==='summary' || !accepted && !['in_progress','rework','awaiting_inspection'].includes(stage.status)) return null;
  const add = (kind:Event['kind'],ref?:string) => {
    if (!note.trim()) return;
    const event:Event={id:crypto.randomUUID(),stageId:stage.id,kind,note:note.trim(),ref};
    onChange({...state,project:{...state.project,workLog:[...(state.project.workLog??[]),event]}});
    setNote('');
  };
  const labels = {partial:'Выполнено частично',inspect:'Принята часть',defect:'Замечание',resolve:'Устранено'};
  return <details className="stage-confirm-details">
    <summary>{accepted?'Замечания после приёмки':'Частичное выполнение'} · {entries.length}</summary>
    <p>Запись сохраняется отдельно. Сроки, оплата и приёмка всего этапа остаются без изменений.</p>
    <label className="field">{accepted?'Замечание или результат проверки':'Объём, помещение и результат'}
      <textarea maxLength={600} rows={2} value={note} onChange={e=>setNote(e.target.value)} placeholder={accepted?'Что обнаружили или исправили':'Например, установлено 8 из 10 окон'}/>
    </label>
    <button className="button button--secondary" disabled={!note.trim()} type="button" onClick={()=>add(accepted?'defect':'partial')}>{accepted?'Открыть замечание':'Записать объём'}</button>
    {entries.map(r=><article key={r.id}>
      <strong>{labels[r.kind]}</strong> <small>{r.at?.slice(0,10)} · {r.by}</small>
      {r.ref && <p>По записи «{entries.find(x=>x.id===r.ref)?.note}»</p>}
      <p>{r.note}</p>
      {!entries.some(e=>e.ref===r.id) && (r.kind==='defect'||r.kind==='partial'&&!accepted) &&
        <button type="button" disabled={!note.trim()} className="text-button" onClick={()=>add(accepted?'resolve':'inspect',r.id)}>{accepted?'Подтвердить устранение':'Принять этот объём'}</button>}
    </article>)}
  </details>;
}

export function DecisionList({state,result,onNavigate}:{state:AppState;result:number|null;onNavigate:(page:PageId,id?:string)=>void}) {
  const missing=unplannedWorks(state), pairs=coverageCandidates(state), defects=openDefects(state.project);
  const due=state.project.lifecycle?.phase==='handover'?settlementIssues(state):[];
  const pending=state.stages.filter(s=>s.status==='awaiting_inspection'||s.status==='blocked');
  const count=Number(!!missing.length)+Number(!!pairs.length)+defects.length+pending.length+due.length;
  return <details className="oa-tasks"><summary>Решения руководителя · {count}{result !== null && !pairs.length && ' · Прогноз ' + money(result/100)}</summary>
    <p>{result===null || pairs.length?'Прогноз результата по договору · Нужна сверка':'Прогноз по договору — стоимость договора за вычетом ожидаемых затрат по проекту.'}</p>
    {pairs.length>0 && <button type="button" onClick={()=>onNavigate('finance')}>Возможные повторы расходов · {pairs.length}</button>}
    {missing.length>0 && <button type="button" onClick={()=>onNavigate('finance','funding-calendar')}>Работы без привязанного плана · {missing.length}</button>}
    {due.map(d=><button type="button" key={d} onClick={()=>onNavigate('finance')}>{d}</button>)}
    {defects.map(d=><button type="button" key={d.id} onClick={()=>onNavigate('schedule',d.stageId)}>Устранить · {d.note}</button>)}
    {pending.map(s=><button type="button" key={s.id} onClick={()=>onNavigate('schedule',s.id)}>{s.status==='blocked'?'Снять препятствие':'Проверить результат'} · {s.name}{s.blocker && ' · ' + s.blocker}{s.responsible && ' · ' + s.responsible}</button>)}
  </details>;
}
