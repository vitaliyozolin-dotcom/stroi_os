import {Link} from 'react-router';
import {workspacePath} from '../presentation/navigation';
import {requestApi} from '../infrastructure/api-http';
import {useEffect,useState,useRef} from 'react';
import './agency.css';
import {lazy, Suspense} from 'react';
const SiteVisits = lazy(() => import('./SiteVisits'));

type Version={id:string;title:string;saved:string};
type History={approvals:{report:string;item:string}[];versions:Version[];ok?:boolean;checked?:string};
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

type Entry={type:string;props:Record<string,any>};
type Picture={src:string;caption:string;label:string};
const fmt=(n:number)=>n.toLocaleString('ru-RU',{maximumFractionDigits:2});
const heading=(p:Entry['props'])=>str(p.heading||p.title||p.accent);
const tabs=['Обзор','Динамика','Карты','Рекомендации','История','Весь отчёт'];
const unpack=(d:any):Entry[]=>list(d.pages).flatMap(page=>list(page.rows).flatMap(row=>list(row.blocks)));
function metrics(blocks:Entry[]){
 const result=blocks.slice(0,blocks.findIndex(b=>b.type==='trend')<0?10:blocks.findIndex(b=>b.type==='trend'))
 .filter(b=>b.props.heading&&/^\s*\d/.test(str(b.props.accent)))
 .map(({props:p})=>({label:str(p.heading),value:str(p.accent),note:str(p.text)}));
 if(!result.length)for(const {props:p} of blocks.filter(b=>b.type==='kpi'))result.push({label:str(p.title),value:str(p.current)+' '+str(p.unit),note:str(p.currentLabel)});
 return result;
}
function Chart({p}:{p:Entry['props']}){
 const points=list(p.points);
 const series=[...(p.showBars===false?[]:[{title:str(p.barLabel),values:points.map(x=>Number(x.bar))}]),
 ...list(p.extraBars).map((b,i)=>({title:str(b.label),values:points.map(x=>Number(x.extraBars?.[i]))})),
 ...(p.showLine===false?[]:[{title:str(p.lineLabel),values:points.map(x=>Number(x.line))}])];
 const [sel,set]=useState(0),[idx,focus]=useState(points.length-1);
 const current=series[sel]||series[0];
 if(!current||!points.length)return null;
 const max=Math.max(1,...current.values.filter(Number.isFinite));
 return <section className="ar-box"><h2>{str(p.title)}</h2>
 <div className="ar-controls">{series.map((s,i)=><button type="button" key={i} aria-pressed={i===sel} onClick={()=>set(i)}>{s.title}</button>)}</div>
 <div className="ar-read" aria-live="polite">{str(points[idx]?.date)} · <b>{Number.isFinite(current.values[idx])?fmt(current.values[idx]):'—'}</b></div>
 <div className="ar-plot">{points.map((point,i)=>{
 const n=current.values[i],label=Number.isFinite(n)?fmt(n):'—';
 return <button type="button" key={i} title={str(point.date)+' · '+label} aria-pressed={idx===i} onMouseEnter={()=>focus(i)} onClick={()=>focus(i)} onFocus={()=>focus(i)}>
 <span style={{height:Math.max(1,(n||0)/max*76)+'%'}}><b>{label}</b></span><small>{str(point.date).replace('–','–​')}</small></button>})}</div>
 </section>
}
function Viewer({pictures,start,close}:{pictures:Picture[];start:number;close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null), area=useRef<HTMLDivElement>(null);
 const [i,select]=useState(start),[scale,zoom]=useState(1);
 const move=(d:number)=>{select(v=>(v+d+pictures.length)%pictures.length);zoom(1)};
 const gesture=useRef({distance:0,scale:1,x:0});
 useEffect(()=>{const dialog=ref.current!;dialog.showModal();return ()=>dialog.close()},[]);
 useEffect(()=>{
   const el=area.current!;
   const distance=(t:TouchList)=>Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY);
   const begin=(e:TouchEvent)=>{gesture.current={distance:e.touches.length===2?distance(e.touches):0,scale,x:e.touches[0].clientX}};
   const pinch=(e:TouchEvent)=>{const g=gesture.current;if(e.touches.length===2&&g.distance){e.preventDefault();zoom(Math.min(6,Math.max(1,g.scale*distance(e.touches)/g.distance)))}};
   const end=(e:TouchEvent)=>{const g=gesture.current,d=e.changedTouches[0].clientX-g.x;if(!g.distance&&scale===1&&Math.abs(d)>65)move(d<0?1:-1)};
   el.addEventListener('touchstart',begin);el.addEventListener('touchmove',pinch,{passive:false});el.addEventListener('touchend',end);
   return ()=>{el.removeEventListener('touchstart',begin);el.removeEventListener('touchmove',pinch);el.removeEventListener('touchend',end)};
 },[scale]);
 useEffect(()=>{area.current?.scrollTo(0,0)},[i]);
 const oldScale=useRef(1);
 useEffect(()=>{const el=area.current;if(el){const f=scale/oldScale.current;
 el.scrollLeft=(el.scrollLeft+el.clientWidth/2)*f-el.clientWidth/2;
 el.scrollTop=(el.scrollTop+el.clientHeight/2)*f-el.clientHeight/2;
 oldScale.current=scale}},[scale]);
 return <dialog className="ar-view" ref={ref} onCancel={close} aria-label="Просмотр карт" onKeyDown={e=>{if(e.key==='ArrowRight')move(1);if(e.key==='ArrowLeft')move(-1)}}>
 <header><strong>{pictures[i].label} · {i+1}/{pictures.length}</strong><button onClick={close}>Закрыть</button></header>
 <div ref={area} className="ar-canvas"><img src={pictures[i].src} alt={pictures[i].label} style={{width:scale*100+'%'}} onDoubleClick={()=>zoom(scale>1?1:2)}/></div>
 <footer><button aria-label="Предыдущая" onClick={()=>move(-1)}>←</button><button aria-label="Уменьшить" onClick={()=>zoom(Math.max(1,scale/1.5))}>−</button><button onClick={()=>zoom(1)}>{Math.round(scale*100)}%</button><button aria-label="Увеличить" onClick={()=>zoom(Math.min(6,scale*1.5))}>+</button><button aria-label="Следующая" onClick={()=>move(1)}>→</button></footer></dialog>
}
function analyze(blocks:Entry[]){
 const pictures:Picture[]=[],ideas:{label:string;item:string;text:string}[]=[];
 let audit=false,topic='';
 blocks.forEach(({props:p,type},i)=>{
 if(/аудит сайта|аудит конверсии/i.test(heading(p)))audit=true;
 if(type==='achievement'&&heading(p)&&!/гипотеза/i.test(heading(p)))topic=heading(p);
 if(type==='list'&&/что изменить|рекомендац/i.test(heading(p)))list(p.items).forEach((a,k)=>{if(str(a?.text))ideas.push({label:topic||heading(p),item:i+':'+k,text:str(a.text)})});
 const src=str(p.image?.src);
 if(!/^data:image\/(png|jpeg|webp);base64,/.test(src)||(!audit&&!/карт[аы] (кликов|скроллинга)/i.test(str(p.text))))return;
 const caption=str(p.text);
 const label=/горячие блоки|скроллинг/i.test(caption)?'Глубина просмотра':/усилить PDF/i.test(caption)?'Планировка и PDF':/усилить блок Объекты/i.test(caption)?'Первый экран':/реквизит/i.test(caption)?'Контакты':/кейс реального/i.test(caption)?'Этапы стройки':str(p.image.alt)||'Карта '+(pictures.length+1);
 pictures.push({src,caption,label});
 if(caption&&/нужно|усилить|надо|необходимо/i.test(caption))ideas.push({label,item:i+':0',text:caption});
 });
 return {pictures,ideas};
}

function numberOf(s:string){return Number(s.replace(/[\s₽%]/g,'').replace(',','.'))}
export function AgencyReports({projectId,projectName,canApprove}:{canApprove?:boolean;projectId:string;projectName:string}){
 const [visits,showVisits]=useState(false);
 const [history,H]=useState<History>(),[chosen,C]=useState(''),[base,B]=useState('');
 const [blocks,D]=useState<Entry[]>(),[prior,P]=useState<Entry[]>();
 const [tab,T]=useState(0),[pic,V]=useState(-1),[error,E]=useState(''),[busy,S]=useState(false),[attempt,R]=useState(0);
 const versions=history?.versions||[],id=chosen||versions[0]?.id;
 const against=base||versions[versions.findIndex(v=>v.id===id)+1]?.id;
 useEffect(()=>{
   const c=new AbortController();
   const load=()=>request('',c.signal).then(h=>{if(!c.signal.aborted)H(h)}).catch(()=>{if(!c.signal.aborted)E('Не удалось получить историю')});
   void load();const timer=setInterval(load,300000);
   return ()=>{c.abort();clearInterval(timer)};
 },[attempt]);
 useEffect(()=>{
   D(undefined);V(-1);
   if(!id)return;
   const c=new AbortController();
   request('?id='+encodeURIComponent(id),c.signal).then(d=>{if(!c.signal.aborted)D(unpack(d))}).catch(()=>{if(!c.signal.aborted)E('Версия недоступна')});
   return ()=>c.abort();
 },[id,attempt]);
 useEffect(()=>{
   P(undefined);
   if(tab!==4||!against)return;
   const c=new AbortController();
   request('?id='+encodeURIComponent(against),c.signal).then(d=>{if(!c.signal.aborted)P(unpack(d))}).catch(()=>{if(!c.signal.aborted)E('Не удалось загрузить сравнение')});
   return ()=>c.abort();
 },[tab,against,attempt]);
 const approve=async(item:string,approve:boolean)=>{
   if(!id||busy)return;
   S(true);
   try{
    const r=await requestApi('/api/agency',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,item,approve})});
    if(!r.ok||!(await r.json()).ok)throw Error();
    H(h=>h&&({...h,approvals:[...h.approvals.filter(a=>a.report!==id||a.item!==item),...(approve?[{report:id,item}]:[])]}));
   }catch{E('Изменение не сохранено')}finally{S(false)}
 };
 const all=blocks||[],cards=metrics(all),old=metrics(prior||[]);
 const {pictures,ideas}=analyze(all);
 const trends=all.filter(b=>b.type==='trend');
 const contacts=all.find(b=>/взаимодействия на сайт/i.test(heading(b.props)));
 const summary=all.find(b=>/главное за весь период/i.test(heading(b.props)));
 const sales=str(contacts?.props.text).match(/из рекламы\s*[—–-]\s*(\d+) визит[^,]*,\s*(\d+) целевых визит/i);
 const sourceCount=Number(cards.find(c=>/визиты на сайт/i.test(c.label))?.note.match(/(\d+) визитов из рекламы/i)?.[1]);
 const version=(v:Version)=>'№'+v.id+' · '+date(v.saved);
 return <div className="ar page-stack">
 <section className="page-title-row"><div><h1>Маркетинг</h1><small>ИКИОМА · {canApprove && visits ? 'Посещаемость сайта' : 'Отчёты агентства'}</small></div>
 {!(canApprove && visits)&&id&&<select aria-label="Версия отчёта" value={chosen} onChange={e=>{C(e.target.value);B('')}}><option value="">Последняя версия · №{versions[0].id}</option>{versions.map(v=><option key={v.id} value={v.id}>{version(v)}</option>)}</select>}</section>
 {canApprove&&<nav className="ar-controls ar-switch" aria-label="Разделы маркетинга">
  <button type="button" aria-pressed={!visits} onClick={()=>showVisits(false)}>Отчёты агентства</button>
  <button type="button" aria-pressed={visits} onClick={()=>showVisits(true)}>Посещаемость</button>
 </nav>}
 {canApprove&&visits ? <Suspense fallback={<p role="status">Загружаем посещаемость…</p>}><SiteVisits/></Suspense> : <>
 <nav className="ar-controls" aria-label="Разделы отчёта">{tabs.map((t,i)=><button type="button" key={t} aria-pressed={tab===i} onClick={()=>T(i)}>{t}</button>)}</nav>
 {error&&<button className="text-button" onClick={()=>{E('');R(x=>x+1)}}>{error} · Повторить</button>}
 {history?.ok===false&&<p role="status">Источник недоступен. Показаны сохранённые версии.</p>}
 {history&&!id?<p>Ожидаем первый отчёт</p>:!blocks&&!error&&<p>Загружаем отчёт…</p>}
 {blocks&&<>
 <div className="ar-meta"><strong>{versions.find(v=>v.id===id)?.title}</strong><small>{str(all[0]?.props.text)}</small></div>
 {tab===0&&<>
 <div className="ar-cards">{cards.map((v,i)=><article key={i}><span>{v.label}</span><b>{v.value}</b><small>{v.note}</small></article>)}</div>
 {sales&&sourceCount>0&&<div className="ar-box"><h2>Конверсии из рекламы</h2><p>Скачивания — {sales[1]} из {sourceCount} визитов ({fmt(Number(sales[1])/sourceCount*100)}%). Контактные действия — {sales[2]} ({fmt(Number(sales[2])/sourceCount*100)}%).</p><small>Стоимость обращения — {Number(sales[2])===0?'нет целевых визитов':'требуется подтверждение источника заявки'}</small></div>}
 {trends[0]&&<Chart p={trends[0].props}/>}
 {contacts&&<div className="ar-box"><Section block={contacts}/></div>}
 {summary&&<div className="ar-box"><Section block={summary}/></div>}
 </>}
 {tab===1&&<>{!trends.length&&<p>В этой версии нет недельных рядов.</p>}{trends.map((v,i)=><Chart key={i} p={v.props}/>)}{all.filter(b=>b.type==='table').map((b,i)=><div className="ar-box" key={i}><Section block={b}/></div>)}</>}
 {tab===2&&<><h2>Карты кликов и скроллинга</h2>{pictures.length===0&&<p>В этой версии карты отсутствуют.</p>}<div className="ar-pics">{pictures.map((p,i)=><article key={i}><button type="button" onClick={()=>V(i)}><img alt={p.label} src={p.src}/><strong>{p.label} ↗</strong></button><p>{p.caption}</p></article>)}</div>
 {pic>=0&&pictures[pic]&&<Viewer pictures={pictures} start={pic} close={()=>V(-1)}/>}</>}
 {tab===3&&<><small>Согласовано {ideas.filter(t=>history?.approvals.some(a=>a.report===id&&a.item===t.item)).length} из {ideas.length} · Проект для задач — {projectName}</small>
 {ideas.map(t=>{
 const yes=history?.approvals.some(a=>a.report===id&&a.item===t.item);
 return <article className="ar-box" key={t.item}><small>{yes?'Согласовано':'На рассмотрении'}</small><h2>{t.label}</h2><p>{t.text}</p>
 {canApprove&&<div className="ar-controls"><button disabled={busy} aria-pressed={!!yes} onClick={()=>approve(t.item,!yes)}>{yes?'Отменить согласование':'Согласовать'}</button>
 {yes&&<Link className="button button--primary" to={workspacePath(projectId,'tasks')} state={{createTask:true,agencyDraft:{projectId,title:t.text.split('.')[0].slice(0,115),description:t.text+'\nМаркетинг · Версия №'+id+' · '+t.label}}}>Создать задачу</Link>}</div>}</article>})}</>}
 {tab===4&&<>
 <section className="ar-box"><h2>Сравнение версий</h2>
 {versions.length<2?<p>Сохранена первая версия. Сравнение появится после изменения отчёта.</p>:<>
 <label>Сравнить №{id} с версией <select value={against||''} onChange={e=>B(e.target.value)}><option value="">Выберите версию</option>{versions.filter(v=>v.id!==id).map(v=><option key={v.id} value={v.id}>{version(v)}</option>)}</select></label>
 {against&&prior&&<><p>{versions.find(v=>v.id===against)?.title}</p><small>Разница итогов двух отчётов. Периоды могут отличаться.</small><Grid headers={['Показатель','№'+against,'№'+id,'Изменение']} rows={cards.map(c=>{const before=old.find(o=>o.label===c.label)?.value;const d=numberOf(c.value)-numberOf(before||'');return [c.label,before||'—',c.value,before&&Number.isFinite(d)?(d>0?'+':'')+fmt(d):'—']})}/></>}
 </>}</section>
 {versions.map(v=><article key={v.id} className="ar-box"><small>{version(v)} МСК</small><h2>{v.title}</h2><button className="text-button" onClick={()=>{C(v.id);B('');T(0)}}>Открыть версию</button></article>)}</>}
 {tab===5&&<div className="agency ar-box">{all.map((b,i)=><Section key={id+'-'+i} block={b}/>)}</div>}
 </>}
 {history?.checked&&<small>Проверено {date(history.checked)} МСК · обновление каждый час</small>}
 </>}
 </div>
}
