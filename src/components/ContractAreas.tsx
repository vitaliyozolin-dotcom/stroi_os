import { useState } from 'react';
import type { AppState } from '../entities/index';
import { Field, Modal } from './Ui';
import { costArea } from '../domain/contract-area';

export function ContractAreas({state,onChange,manager,actor}:{state:AppState;onChange:(s:AppState)=>void;manager:boolean;actor:string}) {
  const [editing,setEditing]=useState(false);
  const project=state.project;
  const a=project.contractAreas;
  const fields=[['footprint','Площадь застройки'],['total','Общая площадь'],['heated','Тёплый контур']] as const;
  return <article className="panel" style={{padding:16}}>
    <h3>Площади по договору</h3>
    {fields.map(([key,label])=><div key={key} style={{display:'flex',justifyContent:'space-between',gap:8,paddingBlock:8}}>
      <span>{label}</span><strong>{a?.[key] ? a[key].toLocaleString('ru-RU')+' м²':'Уточнить'}</strong>
    </div>)}
    {manager && <><p style={{overflowWrap:'anywhere'}}>{a?.source || 'Для расчёта за м² укажите площадь застройки из договора.'}</p>
    <button className="button button--secondary" type="button" onClick={()=>setEditing(true)}>{costArea(project)?'Изменить площади':'Указать площади'}</button>
    {editing && <Modal title="Площади по договору" subtitle={project.name} onClose={()=>setEditing(false)}>
      <form className="modal-form" onSubmit={event=>{
        event.preventDefault();
        const data=new FormData(event.currentTarget);
        const source=String(data.get('source')||'').trim();
        if(!source) return;
        const contractAreas={footprint:Number(data.get('footprint')),total:Number(data.get('total'))||undefined,heated:Number(data.get('heated'))||undefined,source,updatedBy:actor,updatedAt:new Date().toISOString()};
        onChange({...state,project:{...project,contractAreas}});
        setEditing(false);
      }}>
        <p>Смету, принятые работы и прогноз делим на площадь застройки. Если терраса уже входит в неё, повторно её не прибавляйте.</p>
        {fields.map(([key,label])=><Field key={key} label={label+', м²'+(key==='footprint'?' *':'')}><input name={key} type="number" inputMode="decimal" step="any" min="0.001" required={key==='footprint'} defaultValue={a?.[key]}/></Field>)}
        <Field label="Документ и пункт *"><input name="source" required pattern={/.*\S.*/.source} maxLength={240} placeholder="Номер договора, приложение или пункт" defaultValue={a?.source}/></Field>
        <button className="button button--primary" type="submit">Сохранить площади</button>
      </form>
    </Modal>}</>}
  </article>
}
