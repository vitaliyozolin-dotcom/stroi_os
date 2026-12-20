import test from 'node:test';
import assert from 'node:assert/strict';
import { seedState } from '../src/seed.ts';
import { financeWorkspaceSummary } from '../src/domain/finance-workspace.js';
import { emptyTreasury } from '../src/domain/treasury.js';
import { supplyTiming } from '../src/domain/supply-timing.ts';
import { createLeadHandlers } from '../sites/leads/routes.js';

test('14-day gap distinguishes an unknown opening from zero and excludes later bills',()=>{
  const state=structuredClone(seedState);
  const today='2026-12-21';
  state.financeEntries=[{id:'bill',kind:'expense',status:'committed',amount:100,date:today,dueDate:'2026-12-22',description:'QA',counterparty:'QA'}];
  state.financeLedger=undefined;
  const treasury=state.treasury=emptyTreasury();
  treasury.enabled=true;
  assert.equal(financeWorkspaceSummary(state,today).gap14Cents,null);
  treasury.accounts.push({id:'cash',name:'QA',legalEntityId:'QA',currency:'RUB',isProjectDedicated:true,
    opening:{confirmed:true,amountCents:3000,asOf:today,source:'QA'}});
  const before=structuredClone(state);
  assert.equal(financeWorkspaceSummary(state,today).gap14Cents,7000);
  assert.deepEqual(state,before);
  state.financeEntries[0].dueDate='2027-01-05';
  assert.equal(financeWorkspaceSummary(state,today).gap14Cents,0);
});
test('delivery dates signal a conflict without changing completed supplies',()=>{
  const item={id:'a',stageId:'s',item:'QA',unit:'m',quantity:1,budget:100,owner:'QA',supplier:'QA',status:'ordered' as const,neededBy:'2026-12-22',expectedDeliveryDate:'2026-12-23'};
  assert.match(supplyTiming(item,{status:'ready'}),/позже/);
  assert.equal(supplyTiming({...item,status:'issued'},undefined),'');
});
test('dedicated Telegram delivery commits with the lead, even before a worker can send',async()=>{
  let failed=false;
  const batches:string[][]=[];
  const db={
    prepare(sql:string){return {bind(...args:unknown[]){return {sql,args,run:async()=>{assert.match(sql,/rate_limits/)},first:async()=>null}}}},
    async batch(rows:Array<{sql:string;args:string[]}>){
      if(failed)throw Error('offline');
      assert.equal(rows[1].args[0],'website-lead-'+rows[0].args[0]);
      batches.push(rows.map(r=>r.sql));
    }
  };
  const handlers=createLeadHandlers({ensureSchema:async()=>{},readObservedTelegramChats:async()=>[],readSnapshot:async()=>({state:{leadChat:{id:'-1',title:'QA'}}}),deepLink:()=>'/',
    resolveTelegramConnection:async()=>null,telegramSend:async()=>{throw Error('unexpected network')}});
  const send=()=>handlers.publicLead(new Request('https://example.org/',{method:'POST',headers:{origin:'https://ikioma.ru','content-type':'application/json'},body:JSON.stringify({name:'QA',phone:'0000000000'})}),{DB:db});
  assert.equal((await send()).status,201);
  assert.match(batches[0][0],/INSERT INTO lead_inbox/);
  assert.match(batches[0][1],/INSERT INTO telegram_outbox/);
  failed=true;
  assert.equal((await send()).status,500);
  assert.equal(batches.length,1);
});
