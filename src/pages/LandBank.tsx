import { requestApi } from '../infrastructure/api-http';
import { useEffect, useRef, useState } from 'react';
import { MapPin, Plus } from 'lucide-react';
import { Field, Modal } from '../components/Ui';

const endpoint = '/api/workspace/land';
const fields = [
  ['title','Название'], ['location','Район, населённый пункт, адрес или ориентир'], ['map','Ссылка на карту','url'],
  ['area','Площадь, сот.','number'], ['cadastre','Кадастровый номер'], ['price','Цена предложения, ₽','number'],
  ['from','Откуда ехать'], ['transport','Вид транспорта'], ['minutes','Время в пути, мин','number'],
  ['electricity','Электричество','select','Подключено','Возможно подключение','Подключения нет'], ['power','Мощность, кВт','number'], ['electricTerms','Условия подключения'],
  ['water','Водоснабжение','select','Центральное','Скважина','Колодец','Другое','Отсутствует'],
  ['depth','Глубина существующей скважины, м','number'], ['estimatedDepth','Ориентировочная глубина бурения, м','number'],
  ['source','Кто предложил участок'], ['contact','Контакт'], ['received','Дата предложения','date'], ['notes','Внутренний комментарий'],
];
type Summary = { id: string; title: string; location: string; area: string; price: string; cover: boolean };
type Plot = { id: string; revision: number; details: Record<string,string>; photos: string[] };
const money = (s: string | number) => Number(s).toLocaleString('ru-RU',{maximumFractionDigits:0}) + ' ₽';

async function photoData(file: File) {
  if (!['image/jpeg','image/webp','image/png'].includes(file.type) || file.size > 12_000_000) throw Error('Выберите JPG, PNG или WebP до 12 МБ.');
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 960 / Math.max(bitmap.width,bitmap.height));
    canvas.width = Math.max(1,Math.round(bitmap.width*scale));
    canvas.height = Math.max(1,Math.round(bitmap.height*scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error('Не удалось обработать фото');
    ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    for (const quality of [.78,.62,.45]) {
      const data = canvas.toDataURL('image/jpeg',quality);
      if (data.length <= 480000) return data;
    }
    throw Error('Фотография слишком велика');
  } finally { bitmap.close(); }
}

export function LandBank() {
  const [plots,setPlots] = useState<Summary[]>([]);
  const [loaded,setLoaded] = useState(false);
  const [plot,setPlot] = useState<Plot | null>(null);
  const [editing,setEditing] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [duplicate,setDuplicate] = useState('');
  const [reload,setReload] = useState(0);
  const detailRequest = useRef(0);
  useEffect(() => {
    const abort = new AbortController();
    requestApi(endpoint,{signal:abort.signal,cache:'no-store'}).then(async r => {
      if (!r.ok) throw Error();
      const body = await r.json();
      if (!abort.signal.aborted) {setPlots(body.plots);setLoaded(true);}
    }).catch(() => {if (!abort.signal.aborted) setError('Не удалось загрузить банк земли');});
    return () => { abort.abort(); detailRequest.current++; };
  },[reload]);
  function close() { if (busy) return; detailRequest.current++; setPlot(null);setDuplicate('');setError(''); }
  async function open(id:string) {
    const token = ++detailRequest.current;
    setError('');setDuplicate('');
    try {
      const r = await requestApi(endpoint+'?id='+encodeURIComponent(id),{cache:'no-store'});
      if (!r.ok) throw Error();
      const body = await r.json();
      if (token === detailRequest.current) {setPlot(body);setEditing(false);}
    } catch { if (token === detailRequest.current) setError('Не удалось открыть карточку участка'); }
  }
  async function save() {
    if (!plot || busy) return;
    if (!plot.details.title?.trim() && !plot.details.location?.trim()) {setError('Введите название или ориентир участка');return;}
    setBusy(true);setError('');setDuplicate('');
    try {
      const r = await requestApi(endpoint+'?id='+plot.id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(plot)});
      const body = await r.json();
      if (!r.ok) {setDuplicate(body.existing || '');throw Error(body.error || 'Не удалось сохранить участок');}
      setPlot({...plot,revision:body.revision});setEditing(false);setReload(n=>n+1);
    } catch(e) {setError(e instanceof Error ? e.message : 'Не удалось сохранить участок');}
    finally {setBusy(false);}
  }
  async function addPhotos(files: File[]) {
    if (!plot || !files.length) return;
    if (files.length+plot.photos.length>6) {setError('Можно добавить до шести фото');return;}
    setBusy(true);setError('');
    try {
      const photos = [];
      for (const file of files) photos.push(await photoData(file));
      setPlot({...plot,photos:[...plot.photos,...photos]});
    } catch(e) {setError(e instanceof Error ? e.message : 'Не удалось загрузить фото');}
    finally {setBusy(false);}
  }
  const alert = error && <p role="alert" className="danger-text">{error} {duplicate && <button type="button" onClick={()=>open(duplicate)}>Открыть найденный участок</button>}</p>;
  return <section className="panel workspace-catalog"><header><h1>Банк земли</h1><button className="button button--primary" onClick={()=>{
    detailRequest.current++; setPlot({id:crypto.randomUUID(),revision:0,details:{},photos:[]});setError('');setDuplicate('');setEditing(true);
  }}><Plus size={16}/>Добавить участок</button></header>
    {!plot && alert}{!loaded && !error ? <p>Загружаем участки…</p> : loaded && !plots.length ? <p>Предложений участков пока нет</p> : null}
    <div className="land-grid">{plots.map(p=><button type="button" key={p.id} onClick={()=>open(p.id)}>
      {p.cover ? <img loading="lazy" alt="" src={endpoint+'?cover=1&id='+p.id}/> : <span className="land-placeholder"><MapPin/></span>}
      <strong>{p.title || p.location}</strong>{p.location && p.title && <small>{p.location}</small>}<span>{p.area ? p.area+' сот.' : 'Площадь уточняется'} · {p.price ? money(p.price) : 'Цена уточняется'}</span>
    </button>)}</div>
    {plot && <Modal wide title={plot.details.title || plot.details.location || 'Новый участок'} onClose={close}>
      <form className="modal-form" onSubmit={e=>{e.preventDefault();void save();}}>
      <fieldset disabled={busy} className="land-fields">
      {!!plot.photos.length && <div className="land-photos">{plot.photos.map((src,i)=><div key={i}><img src={src} alt={i===0?'Обложка участка':'Фото участка'}/>
        {editing && <div>{i>0 && <button type="button" onClick={()=>setPlot({...plot,photos:[src,...plot.photos.filter((_,j)=>j!==i)]})}>На обложку</button>}
        <button type="button" onClick={()=>setPlot({...plot,photos:plot.photos.filter((_,j)=>j!==i)})}>Убрать</button></div>}</div>)}</div>}
      {editing && <Field label="Фотографии участка"><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={e=>{void addPhotos(Array.from(e.target.files || []));e.target.value='';}}/></Field>}
      <div className="form-grid">{fields.map(([key,label,type,...options])=>{
        const value = plot.details[key] || '';
        const change = (v:string)=>setPlot({...plot,details:{...plot.details,[key]:v}});
        if (!editing) return <div key={key} className="land-fact"><small>{label}</small>{key==='map' && value ? <a href={value} target="_blank" rel="noreferrer">Открыть на карте</a> : <strong>{value || 'Уточняется'}</strong>}</div>;
        return <Field label={label} key={key}>{type==='select' ? <select value={value} onChange={e=>change(e.target.value)}><option value="">Уточняется</option>{options.map(o=><option key={o}>{o}</option>)}</select> :
          <input type={type || 'text'} value={value} min={type==='number'?(key==='area'?'0.01':'0'):undefined} step={type==='number'?'any':undefined} maxLength={key==='notes'?4000:500} onChange={e=>change(e.target.value)}/>}</Field>;
      })}</div>
      {plot.details.price && Number(plot.details.area)>0 && <p>Цена за сотку · {money(Number(plot.details.price)/Number(plot.details.area))}</p>}
      {alert}
      {editing ? <button className="button button--primary" type="submit">{busy?'Сохраняем…':'Сохранить участок'}</button> :
        <button className="button button--secondary" type="button" onClick={e=>{e.preventDefault();setEditing(true);}}>Редактировать</button>}
      </fieldset></form>
    </Modal>}
  </section>;
}
