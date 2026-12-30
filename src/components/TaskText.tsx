import { Fragment } from 'react';

function LinkedText({text}:{text:string}) {
  return <>{text.split(/(https?:\/\/[^\s<>"']+)/gi).map((part,i)=>{
    if(i%2===0) return part;
    const href=part.replace(/[.,;!]+$/,'');
    try {
      const host=new URL(href).hostname;
      return <Fragment key={i}><a href={href} target="_blank" rel="noopener noreferrer" title={href}>{host==='docs.google.com'?'Открыть документ':host}</a>{part.slice(href.length)}</Fragment>;
    } catch { return part; }
  })}</>;
}

export function TaskDescription({text}:{text:string}){
  // Keep the entire contractual record available. Only extract the result from a known import format.
  const match=text.match(/^Основание:[\s\S]+?Ожидаемый результат:\s*([\s\S]+?)\s+Договорные стороны:/u);
  return <section className="task-detail__description">
    <small>{match?'Ожидаемый результат':'Описание'}</small>
    <p><LinkedText text={match?.[1]||text}/></p>
    {match && <details><summary>Основание и полное описание</summary><p><LinkedText text={text}/></p></details>}
  </section>;
}

export function TaskEventText({text,kind}:{text:string;kind:string}){
  if(kind!=='comment' && text.length>165)
    return <details><summary>{text.slice(0,125).replace(/\s+\S*$/,'')}…</summary><p><LinkedText text={text}/></p></details>;
  return <strong><LinkedText text={text}/></strong>;
}
