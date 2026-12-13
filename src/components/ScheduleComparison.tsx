import { useState } from 'react';
import type { AppState } from '../entities/index';
import type { AutomaticSchedule } from '../domain/construction/automatic-schedule.js';
import './schedule-comparison.css';

const stamp = (day: string) => Date.parse(day + 'T12:00:00Z');
const short = (day: string) => day.slice(8,10) + '.' + day.slice(5,7);
export function ScheduleComparison({state,forecast}: {state: AppState; forecast: AutomaticSchedule}) {
  const [mode,setMode] = useState(-1);
  const names = ['Договор','Внутренний','Факт'];
  const rows = state.stages.map(stage => {
    const base = stage.baseline;
    const contract = base?.source === 'document' && /договор/i.test(base.note) ? base : undefined;
    const observed = forecast.rows.find(r => r.id === stage.id && r.source === 'observation');
    const fact = stage.completedOn || stage.actualEnd;
    const by = stage.completionObservedOn || observed?.end;
    const tracks = [
      {start:contract?.start, end:contract?.end, prefix:''},
      {start:stage.planStart,end:stage.planEnd,prefix:''},
      {start:stage.actualStart,end:fact || by,prefix: !fact && by ? 'к ' : ''}
    ];
    return {stage,tracks};
  });
  const dates = rows.flatMap(r=>r.tracks.flatMap(t=>[t.start,t.end])).filter((x):x is string=>!!x && Number.isFinite(stamp(x))).sort();
  if (!dates.length) return null;
  const first = dates[0], last = dates[dates.length-1];
  const pos = (day:string) => 100*(stamp(day)-stamp(first))/Math.max(86400000,stamp(last)-stamp(first));
  return <section className="ppr3" aria-label="Сравнение графиков">
    <div className="ppr3-head"><strong>Три графика</strong><span>{short(first)}.{first.slice(0,4)} — {short(last)}.{last.slice(0,4)}</span></div>
    <div className="ppr3-tabs">{['Вместе',...names].map((name,i)=><button type="button" key={name} aria-pressed={mode===i-1} onClick={()=>setMode(i-1)}>{i>0 && <i className={'ppr3-c'+(i-1)}/>}{name}</button>)}</div>
    <div className="ppr3-list">{rows.map(({stage,tracks})=><div className="ppr3-row" key={stage.id}>
      <strong>{stage.shortName || stage.name}</strong>
      <div>{tracks.map(({start,end,prefix},i)=>{
        if(mode!==-1 && mode!==i) return null;
        const a=start||end,b=end||start;
        const label=end ? (start && start!==end ? short(start)+' – ' : '') + prefix + short(end) : start ? 'с '+short(start) : '—';
        return <div key={i} className="ppr3-line" aria-label={names[i]+' '+label}>
          <div>{a && b && Number.isFinite(pos(a)) && Number.isFinite(pos(b)) &&
            <i className={'ppr3-c'+i} style={{left:pos(a)+'%',width:Math.max(0,pos(b)-pos(a))+'%'}}/>}</div>
          <span>{label}</span></div>;
      })}</div>
    </div>)}</div>
    <p>«К дате» означает, что о готовности уже сообщили. Приёмка учитывается отдельно. Прочерк — нет данных.</p>
    {forecast.notes.filter(note=>note.startsWith('Ранние')).map(note=><p key={note}>{note}</p>)}
  </section>;
}
