import { get } from 'node:https';
import { rootCertificates } from 'node:tls';
import { createHash,randomBytes,createCipheriv,createDecipheriv } from 'node:crypto';

// Source omits its GlobalSign intermediate. Keep normal hostname and chain verification.
const ca=[...rootCertificates,`-----BEGIN CERTIFICATE-----
MIIFjTCCA3WgAwIBAgIRAIN9TriekS/nLK07x2kt3CAwDQYJKoZIhvcNAQELBQAw
TDEgMB4GA1UECxMXR2xvYmFsU2lnbiBSb290IENBIC0gUjYxEzARBgNVBAoTCkds
b2JhbFNpZ24xEzARBgNVBAMTCkdsb2JhbFNpZ24wHhcNMjUwNTIxMDIzNjUyWhcN
MjcwNTIxMDAwMDAwWjBVMQswCQYDVQQGEwJCRTEZMBcGA1UEChMQR2xvYmFsU2ln
biBudi1zYTErMCkGA1UEAxMiR2xvYmFsU2lnbiBHQ0MgUjYgQWxwaGFTU0wgQ0Eg
MjAyNTCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAJ/oiu0Bviq52UUE
ADbFWmgu3rC7KDSMoorLN1Wd03McG3Z1aP71DlPCE33838r72Dfuj5M9LXfiQLJp
Au6MwNExmKOzothw4x0zGf5oBYyrCMGm3fBpLPafwYQ3MchBOWMTbf83rKUPLH48
KCJ0MnU8GUl8oA/J81wIvbbKPuNrFf6hvJDccjzc4NyxLz3A89zjV2g5whCg5O0u
9YX4Zxk9JHuc/LvllOJO4waAYLjbWBJkz3rV3ts1SmSYnJqmyRTIjXwQgRvhEYqt
DbRskt0W7M6cPwCze3GTBN2UHNpHkMs3YmVxku68I0aOQn5+uz//fDROP3z1Z/7I
APteRtECAwEAAaOCAV8wggFbMA4GA1UdDwEB/wQEAwIBhjAdBgNVHSUEFjAUBggr
BgEFBQcDAQYIKwYBBQUHAwIwEgYDVR0TAQH/BAgwBgEB/wIBADAdBgNVHQ4EFgQU
xbSTj28r3B5Iv7cQMIXO0bK7SC0wHwYDVR0jBBgwFoAUrmwFo5MT4qLn4tcc1sfw
f8hnU6AwewYIKwYBBQUHAQEEbzBtMC4GCCsGAQUFBzABhiJodHRwOi8vb2NzcDIu
Z2xvYmFsc2lnbi5jb20vcm9vdHI2MDsGCCsGAQUFBzAChi9odHRwOi8vc2VjdXJl
Lmdsb2JhbHNpZ24uY29tL2NhY2VydC9yb290LXI2LmNydDA2BgNVHR8ELzAtMCug
KaAnhiVodHRwOi8vY3JsLmdsb2JhbHNpZ24uY29tL3Jvb3QtcjYuY3JsMCEGA1Ud
IAQaMBgwCAYGZ4EMAQIBMAwGCisGAQQBoDIKAQMwDQYJKoZIhvcNAQELBQADggIB
AB/uvBuZf4CiuSahwiXn4geF52roAH+6jxsEPTXTfb7bbeMDXsYgRRsOTNA70ruZ
Tnz5DfFMuBhNoFhIFb0qR1izdy6VkdKOqFPNF2dOFI1EcnY9l2ory9mrzHqVbrL4
vzUd17FLUVyjTVU7PAv4nxyhnO1GTeT83YlrdRF31NyR6bvZVTEERHmpbWSgeveJ
LRtaMzlGWiLZ8IwkH7o6GH3jp/KPtDW4Npu8w64HrRZdN2pqQhi7+YKwfHM7H+2U
dM1BGN0sjOWMVbMSB9MtCsleS2Mb7TRZEbOHxECJLLIluQypZr7Pol3+hAqrhyKI
k+6y+Da0NeDuWxW59Ku4NvClqW1UFX1SpfNGhzVfp/CH+vPM1tySomx2jE0EnYZu
GwVucXPBsp5nUWqUV9+143glVuS7GTg9hFPjNBInn17HbCoIIQIOzj5Vd9bK3A9U
GxXNpwenDHEalCsD/4eQYDHPhFE7sNe0D/OXu+FAM02VZkARx37Jp4bDdujvgL9P
vZPR3wThvDN1CTU8Bc3xea3yKFAraKcPZLkhReQUAm2VpR+HSJRPlUpYizlF9WkL
h3KcAVCBJWvnOkVwxyU5QJMcnwW95JlOtx+9100GL99jHE5rs3gXp7F4bg8H01QT
9jVOhBBmQ7nQoXuwI0tqal2QUqZz3eeu62CU7xBwtfYR
-----END CERTIFICATE-----`];
const digest=x=>createHash('sha256').update(x).digest('hex');
const max=24000000;
export function parseReport(html){
  const m=html.match(/<script\b[^>]*\bid=["']report-data["'][^>]*>([\s\S]*?)<\/script>/i);
  if(!m) throw Error('missing report');
  const data=JSON.parse(m[1]);
  if(data.schemaVersion!==1 || typeof data.title!=='string'|| !/икиома|ikioma/i.test(data.title)||!Array.isArray(data.pages)) throw Error('invalid source');
  const blocks=data.pages.flatMap(p=>p.rows.flatMap(r=>r.blocks));
  if(!blocks.length || !blocks.every(b=>b?.props && typeof b.type==='string')) throw Error('empty');
  const body=JSON.stringify(data);
  return {body,title:data.title,hash:digest(body),count:blocks.length};
}
export function download(auth){
  return new Promise((resolve,reject)=>{
    const req=get('https://appi.website/ikioma-reports/',{ca,headers:{Authorization:'Basic '+auth},signal:AbortSignal.timeout(35000)},res=>{
      if(res.statusCode!==200){res.destroy();reject(Error('source unavailable'));return}
      let size=0; const chunks=[];
      res.on('error',reject);
      res.on('data',c=>{size+=c.length;if(size>max)res.destroy(Error('too large'));else chunks.push(c)});
      res.on('end',()=>{try{resolve(parseReport(Buffer.concat(chunks).toString()))}catch(e){reject(e)}});
    });
    req.on('error',reject);
  });
}
export function agency(pool,secret){
 const key=createHash('sha256').update('ikioma-agency-v1:'+secret).digest();
 function seal(s){
   const iv=randomBytes(12), c=createCipheriv('aes-256-gcm',key,iv);
   const payload=Buffer.concat([c.update(s),c.final()]);
   return Buffer.concat([iv,c.getAuthTag(),payload]);
 }
 function open(buf){
   const c=createDecipheriv('aes-256-gcm',key,buf.subarray(0,12));
   c.setAuthTag(buf.subarray(12,28));
   return Buffer.concat([c.update(buf.subarray(28)),c.final()]).toString();
 }
 const init=()=>pool.query(`CREATE TABLE IF NOT EXISTS agency_source_v1 (
   id int PRIMARY KEY CHECK(id=1), protected bytea NOT NULL, checked timestamptz, ok boolean);
   CREATE TABLE IF NOT EXISTS agency_history_v1 (
   id bigserial PRIMARY KEY, saved timestamptz DEFAULT now(), title text NOT NULL, hash text NOT NULL, body text NOT NULL);
   CREATE TABLE IF NOT EXISTS agency_approval_v1(report bigint REFERENCES agency_history_v1(id), item text, approved timestamptz DEFAULT now(), PRIMARY KEY(report,item))`);
 async function save(r,credential){
   const c=await pool.connect();
   try{
    await c.query('BEGIN');
    if(credential)await c.query('INSERT INTO agency_source_v1(id,protected) VALUES(1,$1)',[seal(credential)]);
    await c.query('UPDATE agency_source_v1 SET checked=now(),ok=true WHERE id=1');
    const result=await c.query('INSERT INTO agency_history_v1(title,hash,body) SELECT $1,$2,$3 WHERE (SELECT hash FROM agency_history_v1 ORDER BY id DESC LIMIT 1) IS DISTINCT FROM $2::text',[r.title,r.hash,r.body]);
    await c.query('COMMIT');
    return result.rowCount;
   }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
 }
 async function refresh(){
   await init();
   const s=(await pool.query('SELECT protected FROM agency_source_v1 WHERE id=1')).rows[0];
   if(!s)return;
   try{
     const r=await download(open(s.protected));
     return {added:await save(r),count:r.count};
   }catch{
     await pool.query('UPDATE agency_source_v1 SET checked=now(),ok=false WHERE id=1');
     throw Error('agency unavailable');
   }
 }
 async function read(id){
   if(id!==null){
     if(!/^[1-9]\d{0,17}$/.test(id))return null;
     const r=(await pool.query('SELECT body FROM agency_history_v1 WHERE id=$1',[id])).rows[0];
     return r?JSON.parse(r.body):null;
   }
   const state=(await pool.query('SELECT checked,ok FROM agency_source_v1')).rows[0];
   return {...state,approvals:(await pool.query('SELECT report,item FROM agency_approval_v1')).rows,versions:(await pool.query('SELECT id,title,saved FROM agency_history_v1 ORDER BY id DESC')).rows};
 }
 async function decide({id,item,approve}){
   if(!/^[1-9]\d{0,17}$/.test(id)||typeof item!=='string'||!/^\d{1,5}:\d{1,5}$/.test(item)||typeof approve!=='boolean')return false;
   const data=await read(id);
   const [index,pos]=item.split(':').map(Number);
   const block=data?.pages.flatMap(p=>p.rows.flatMap(r=>r.blocks))[index];
   if(!block || !(block.type==='list'?block.props.items?.[pos]?.text:pos===0&&block.props.text))return false;
   await pool.query(approve?'INSERT INTO agency_approval_v1(report,item) VALUES($1,$2) ON CONFLICT DO NOTHING':'DELETE FROM agency_approval_v1 WHERE report=$1 AND item=$2',[id,item]);
   return true;
 }
 return {refresh,read,decide};
}
