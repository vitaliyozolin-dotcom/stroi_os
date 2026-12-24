import {requestApi} from '../infrastructure/api-http';
import {useEffect,useState} from 'react';
import './agency.css';

type Version={id:string;title:string;saved:string};
type History={versions:Version[];ok?:boolean;checked?:string};
type Block={type:string;props:Record<string,unknown>};
const list=(x:unknown):any[]=>Array.isArray(x)?x:[];
const str=(x:unknown):string=>typeof x==='string'||typeof x==='number'?String(x):'';
const date=(v:string)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'});
function Grid({headers,rows}:{headers:unknown[];rows:unknown[][]}){
 return <div className="agency-grid"><table><thead><tr>{headers.map((h,i)=><th key={i}>{str(h)}</th>)}</tr></thead>
 <tbody>{rows.map((r,i)=><tr key={i}>{list(r).map((v,k)=><td key={k}>{str(v)}</td>)}</tr>)}</tbody></table></div>
}
function Section({block}:{block:Block}){
 const p=block.props;
 const img=p.image as {src?:string;alt?:string}|undefined;
 const [zoom,setZoom]=useState(false);
 return <section>
 {str(p.caption)&&<small>{str(p.caption)}</small>}
 {(p.title||p.heading)?<h3>{str(p.title)||str(p.heading)}</h3>:null}
 {str(p.accent)&&<strong>{str(p.accent)}</strong>}
 {str(p.text)&&<p>{str(p.text)}</p>}
 {block.type==='kpi'&&<div><strong>{str(p.current)} {str(p.unit)}</strong> · {str(p.currentLabel)}<br/><small>{str(p.previousLabel)} — {str(p.previous)} {str(p.unit)}</small></div>}
 {block.type==='list'&&<ul>{list(p.items).map((item,i)=><li key={i}>{str(item?.text??item)}</li>)}</ul>}
 {block.type==='table'&&<Grid headers={list(p.headers)} rows={list(p.rows)}/>}
 {block.type==='trend'&&<Grid headers={['Период',p.barLabel,p.lineLabel,...list(p.extraBars).map(x=>x?.label)]} rows={list(p.points).map(x=>[x?.date,x?.bar,x?.line,...list(x?.extraBars)])}/>}
 {typeof img?.src==='string'&&/^data:image\/(png|jpeg|webp);base64,/.test(img.src)&&<div className="agency-img"><button type="button" aria-label="Изменить масштаб" aria-pressed={zoom} onClick={()=>setZoom(!zoom)}><img loading="lazy" src={img.src} alt={str(img.alt)||'Иллюстрация отчёта'}/></button></div>}
 </section>
}
async function request(path:string,signal:AbortSignal){
 const r=await requestApi('/api/agency'+path,{signal,cache:'no-store'});
 if(!r.ok)throw Error();
 return r.json();
}
function Archive(){
 const [history,setHistory]=useState<History>();
 const [chosen,setChosen]=useState('');
 const [blocks,setBlocks]=useState<Block[]>();
 const [error,setError]=useState(false);
 const [attempt,retry]=useState(0);
 const id=chosen||history?.versions[0]?.id;
 useEffect(()=>{
   const c=new AbortController();
   const load=()=>request('',c.signal).then(h=>{if(!c.signal.aborted){setHistory(h);setError(false)}}).catch(()=>{if(!c.signal.aborted)setError(true)});
   void load();const timer=setInterval(load,300000);
   return ()=>{c.abort();clearInterval(timer)};
 },[attempt]);
 useEffect(()=>{
   if(!id)return;
   const c=new AbortController();
   setBlocks(undefined);
   request('?id='+encodeURIComponent(id),c.signal).then(data=>{
     if(!c.signal.aborted)setBlocks(list(data.pages).flatMap(page=>list(page.rows).flatMap(row=>list(row.blocks))));
   }).catch(()=>{if(!c.signal.aborted)setError(true)});
   return ()=>c.abort();
 },[id,attempt]);
 return <div className="agency">
 {history?.checked&&<small>Проверено {date(history.checked)} МСК · каждый час</small>}
 {history?.ok===false&&<p role="status">Источник недоступен. Сохранённые версии доступны.</p>}
 {error&&<button type="button" className="text-button" onClick={()=>retry(x=>x+1)}>Не удалось загрузить отчёт. Повторить</button>}
 {history&&!id&&<p>Ожидаем первый отчёт</p>}
 {id&&<label>Версия отчёта<select value={chosen} onChange={e=>setChosen(e.target.value)}>
 <option value="">Последняя · {date(history!.versions[0].saved)}</option>
 {history?.versions.map(v=><option key={v.id} value={v.id}>№{v.id} · {date(v.saved)} · {v.title}</option>)}</select></label>}
 {(!history||id&&!blocks)&&!error&&<p role="status">Загружаем отчёт…</p>}
 {blocks?.map((b,i)=><Section key={id+'-'+i} block={b}/>)}
 </div>
}
export function AgencyReports(){
 const [open,setOpen]=useState(false);
 return <details className="compact-group" onToggle={e=>setOpen(e.currentTarget.open)}><summary>Отчёты агентства</summary>{open&&<Archive/>}</details>
}
