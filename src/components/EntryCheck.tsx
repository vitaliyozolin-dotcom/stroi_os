import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import './entry-check.css';

export function useQuickEntry(project:string,open:(kind:string)=>void){
  const location=useLocation();
  const navigate=useNavigate();
  const seen=useRef('');
  useEffect(()=>{
    const request=location.state;
    if(!request?.quickEntry || request.project!==project || seen.current===location.key)return;
    seen.current=location.key;
    open(request.quickEntry);
    void navigate(location.pathname+location.search+location.hash,{replace:true,state:null});
  },[project,location,navigate,open]);
}

export const normalized=(value?:string|null)=>(value||'').trim().toLowerCase().replaceAll('ё','е').replace(/\s+/g,' ');
export function EntryCheck({matches,identity}:{matches:string[];identity:string}){
  if(!matches.length)return null;
  return <div className="duplicate-check" key={JSON.stringify([identity,matches])}>
    <strong role="status">Возможный повтор · {matches.length}</strong>
    {matches.slice(0,3).map((text,index)=><p key={index}>{text}</p>)}
    <label><input required type="checkbox"/>Проверил совпадения. Это отдельная запись.</label>
  </div>;
}
