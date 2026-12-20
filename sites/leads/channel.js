import { telegramRequest, parseTelegramBody } from '../telegram/transport.js';
import { readJsonBodyLimited } from '../lib/request-body.js';
import { json } from '../lib/http.js';
const key='__integration__:lead-chat';
export async function savedLeadChat(db, readSnapshot) {
  const snapshot=await readSnapshot(db,key);
  if (!snapshot) return null;
  const chat=snapshot.state?.leadChat;
  if (!chat?.id || !chat?.title) throw new Error('invalid_lead_channel');
  return chat;
}
export async function configureLeadChat(request, env, owner, readSnapshot, observed) {
  if (!owner?.isOwner) return json({ok:false,error:'owner_required'},403);
  const candidates=(await observed(env.DB)).filter(chat=>['group','supergroup'].includes(chat.type) && /^-\d+$/.test(chat.id));
  const current=await savedLeadChat(env.DB,readSnapshot);
  if (request.method==='GET') return json({ok:true,candidates,current});
  if (!env.TELEGRAM_BOT_TOKEN || request.headers.get('content-type')!=='application/json') return json({ok:false,error:'invalid_configuration'},422);
  const payload=await readJsonBodyLimited(request,4096);
  const choice=candidates.find(chat=>chat.id===payload.id && chat.title===payload.title);
  if (!choice || (current?.id??'')!==payload.previous) return json({ok:false,error:'stale_channel'},409);
  const response=await telegramRequest(env.TELEGRAM_BOT_TOKEN,'getChat',{chat_id:choice.id},5000);
  const data=await parseTelegramBody(response);
  if (!response.ok || !data?.ok || String(data.result?.id)!==choice.id || data.result?.title!==choice.title || data.result?.type!==choice.type)
    return json({ok:false,error:'unverified_channel'},422);
  const now=new Date().toISOString();
  const value=JSON.stringify({version:1,project:{id:key},leadChat:choice});
  await env.DB.prepare(`INSERT INTO project_state (project_id,state_json,revision,created_at,updated_at,updated_by,updated_role)
    VALUES (?,?,1,?,?,?,'management')
    ON CONFLICT(project_id) DO UPDATE SET state_json=excluded.state_json,revision=project_state.revision+1,
    updated_at=excluded.updated_at,updated_by=excluded.updated_by`).bind(key,value,now,now,owner.name).run();
  return json({ok:true,current:choice,candidates});
}
