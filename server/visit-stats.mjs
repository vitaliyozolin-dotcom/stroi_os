import { readFile } from 'node:fs/promises'
const types=['view','click','depth','project','calc','result','open','preview','tel','chat','pdf','save','share','invalid','package','loan','start','land','error']
export function clean(d){
 const token=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{16,48}$/.test(x)?x:null
 const num=(x,max=1e7)=>Math.max(0,Math.min(max,Math.floor(+x||0)))
 const str=(s,max=60)=>typeof s==='string'&&!/@|(?:\d[ .()+-]*){10,}|https?:|[<>?&=#]/i.test(s)?s.replace(/[^\p{L}\p{N} ·_.,/⁄+–—()-]/gu,'').slice(0,max):''
 if(!d||!token(d.sid)||!token(d.uid)||!Array.isArray(d.events)||!d.events.length||d.events.length>320)throw Error()
 let events=d.events.map(e=>{
 if(!types.includes(e.k))throw Error()
 return {k:e.k,p:str(e.p,32),t:num(e.t,86400),l:str(e.l,72),x:num(e.x,100),y:num(e.y,100),v:num(e.v,1e9),h:str(e.h,18)}
 })
 const out={uid:d.uid,sid:d.sid,seq:num(d.seq),duration:num(d.duration,86400),active:num(d.active,Math.min(86400,num(d.duration))),device:str(d.device,15),width:num(d.width,10000),source:str(d.source),medium:str(d.medium),campaign:str(d.campaign),content:str(d.content),term:str(d.term),ref:str(d.ref),events}
 if(!out.seq||JSON.stringify(out).length>60000)throw Error()
 return out
}

const day=86400000, headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'}
let ready,prune=0
const buckets=new Map()
async function init(pool){
 if(!ready) ready=pool.query(`CREATE TABLE IF NOT EXISTS ikioma_web_visits(sid text primary key,started bigint NOT NULL,updated bigint NOT NULL,seq integer NOT NULL,body jsonb NOT NULL);
 CREATE INDEX IF NOT EXISTS ikioma_web_idx ON ikioma_web_visits(started DESC,sid DESC);
 CREATE TABLE IF NOT EXISTS ikioma_web_goals(sid text primary key,stamp bigint NOT NULL)`).catch(e=>{ready=null;throw e})
 await ready
 if(Date.now()>prune){prune=Date.now()+3600000
 await pool.query('DELETE FROM ikioma_web_visits WHERE started<$1',[Date.now()-day*90])
 await pool.query('DELETE FROM ikioma_web_goals WHERE stamp<$1',[Date.now()-day*90])}
}
export async function receiveVisit(pool,req,parse){
 const origin=req.headers.get('origin')
 if(!['https://ikioma.ru','https://www.ikioma.ru'].includes(origin))return new Response(null,{status:403})
 const cors={...headers,'Access-Control-Allow-Origin':origin,'Vary':'Origin','Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Max-Age':'3600'}
 const reply=status=>new Response(null,{status,headers:cors})
 if(req.method==='OPTIONS')return reply(204)
 if(req.method!=='POST'||!req.headers.get('content-type')?.startsWith('application/json'))return reply(400)
 const now=Date.now(),key=req.headers.get('oai-client-ip')
 if(buckets.size>5000)buckets.clear()
 let b=buckets.get(key);if(!b||now-b.at>60000)buckets.set(key,b={at:now,n:0})
 if(++b.n>240)return reply(429)
 let d;try{d=clean(await parse(req,90000))}catch{return reply(400)}
 try{await init(pool)
 await pool.query('INSERT INTO ikioma_web_visits(sid,started,updated,seq,body) VALUES($1,$2,$3,$4,$5) ON CONFLICT(sid) DO UPDATE SET updated=excluded.updated,seq=excluded.seq,body=excluded.body WHERE excluded.seq>ikioma_web_visits.seq',[d.sid,now-d.duration*1000,now,d.seq,JSON.stringify(d)])
 return reply(204)}catch{return reply(503)}
}
export async function conversion(pool,url,res){
 const sid=url.searchParams.get('visit')
 if(!/^[a-zA-Z0-9_-]{16,48}$/.test(sid||''))return
 const b=await res.json()
 if(!b.ok||!b.leadId||b.duplicate)return
 await init(pool)
 await pool.query('INSERT INTO ikioma_web_goals(sid,stamp) VALUES($1,$2) ON CONFLICT DO NOTHING',[sid,Date.now()])
}
export async function visitRoutes(pool,url){
 if(url.pathname!=='/api/visit-report'){
 const js=url.pathname==='/visits.js'
 return new Response(await readFile(new URL(js?'./visits.js':'./visits.html',import.meta.url)),{headers:{...headers,'Content-Type':js?'text/javascript; charset=utf-8':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}})
 }
 const now=Date.now(),before=Math.min(now+1000,Math.abs(parseInt(url.searchParams.get('before'),10))||now+1000),cursor=url.searchParams.get('cursor')||''
 await init(pool)
 const result=await pool.query('SELECT v.started,v.updated,v.body,g.stamp FROM ikioma_web_visits v LEFT JOIN ikioma_web_goals g USING(sid) WHERE v.started>=$1 AND (v.started<$2 OR (v.started=$2 AND v.sid<$3)) ORDER BY v.started DESC,v.sid DESC LIMIT 200',[now-day*90,before,cursor.slice(0,48)])
 const rows=result.rows.map(x=>{const r={...x.body,start:Number(x.started),last:Number(x.updated)}
 if(x.stamp){const t=Math.max(0,Math.round((Number(x.stamp)-r.start)/1000))
 r.events.push({k:'lead',p:r.events.filter(e=>e.t<=t).at(-1)?.p||'home',t});r.events.sort((a,b)=>a.t-b.t)}
 return r})
 return Response.json({rows,now,test:false,more:rows.length===200},{headers})
}
