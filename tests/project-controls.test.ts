import test from 'node:test';
import assert from 'node:assert/strict';
import { seedState } from '../src/seed.ts';
import { createLifecycle, validateLifecycleChanges } from '../src/domain/project-lifecycle.js';
import { coverageCandidates, settlementIssues, stageFunding, unplannedWorks, openDefects } from '../src/domain/project-controls.js';
import { financeCalendarItems } from '../src/domain/finance-calendar.ts';
import { stateForRole } from '../sites/access-control.js';

const today='2026-12-15', now=today+'T12:00:00Z', manager={role:'management' as const,name:'Owner'};
function sample() {
  const s:any=structuredClone(seedState);
  delete s.project.lifecycle;
  s.stages=[{id:'a',status:'accepted',name:'Подготовка'},{id:'b',status:'ready',name:'Фундамент',dependencyId:'a',planStart:today}];
  s.financeEntries=[];s.documents=[];s.tasks=[];
  s.treasury={enabled:true,version:1,accounts:[{id:'bank',name:'Банк',currency:'RUB',legalEntityId:'company',isProjectDedicated:true,
    opening:{asOf:today,amountCents:10000000,confirmed:true,source:'Выписка'}}],entryPlans:[],costEstimates:[],cashPlans:[{
    id:'plan',kind:'expense',name:'Фундамент',category:'uncontracted_work',source:'ППР',amountCents:50000000,certainty:'expected',
    dateRule:{kind:'stage_start',stageId:'b',calendar:'calendar',offsetDays:0}}]};
  return s;
}
const expense={id:'e',stageId:'b',kind:'expense',status:'committed',amount:500000,paidAmount:100000,dueDate:today,date:today,description:'Счёт'};
test('stage starts distinguish available cash, shortage, unknown and management decision',()=>{
  const s=sample(), n=structuredClone(s);
  n.stages[1].status='in_progress';
  assert.match(validateLifecycleChanges(s,n,manager,now),/400.000/);
  n.stages[1].statusNote='Решение руководителя — отсрочка';
  assert.equal(validateLifecycleChanges(s,n,manager,now),'');
  assert.ok(validateLifecycleChanges(s,n,{role:'foreman',name:'Crew'},now));
  s.treasury.accounts[0].opening.amountCents=60000000;
  assert.equal(stageFunding(s,'b',today),null);
  s.treasury.accounts[0].opening.confirmed=false;
  assert.match(stageFunding(s,'b',today) || '',/не подтверждён/);
});
test('reconciliation removes only the covered plan and retains partial payment',()=>{
  const s=sample();s.financeEntries=[expense];
  const [pair]=coverageCandidates(s);
  assert.equal(pair.amountCents,50000000);
  s.treasury.cashPlans[0].coverage=[{entryId:pair.entryId,amountCents:pair.amountCents}];
  assert.deepEqual(coverageCandidates(s),[]);
  assert.deepEqual(financeCalendarItems(s,today).map(e=>e.remaining),[400000]);
  assert.match(settlementIssues(s)[0],/400.000/);
  assert.equal(expense.paidAmount,100000);
});
test('blocked predecessor makes a dependent forecast uncertain, keeping fixed obligations',()=>{
  const s=sample();s.financeEntries=[expense];s.stages[0].status='blocked';
  assert.equal(unplannedWorks(s)[0].id,'a');
  const items=financeCalendarItems(s,today);
  assert.equal(items.find(i=>i.entry)?.dueDate,today);
  assert.equal(items.find(i=>!i.entry)?.dueDate,null);
});
test('closing rechecks signed act and unpaid debt without changing an old closed record',()=>{
  const s=sample(), l=s.project.lifecycle=createLifecycle(now);
  Object.assign(l,{phase:'handover',usesEscrow:'no',primaryFunding:'Own',reserveFunding:'None'});
  for(const item of l.items) if(!['escrow','bank_release'].includes(item.key))item.status='done';
  s.stages[1].status='accepted';
  const n=structuredClone(s);n.project.lifecycle.phase='closed';
  assert.match(validateLifecycleChanges(s,n,manager,now),/акт/);
  n.documents=[{id:'act',fileKey:'signed',category:'act',status:'signed'}];
  n.project.lifecycle.items.find((i:any)=>i.key==='customer_acceptance').documentIds=['act'];
  n.financeEntries=[expense];
  assert.match(validateLifecycleChanges(s,n,manager,now),/400.000/);
  n.financeEntries=[{...expense,paidAmount:500000}];
  assert.equal(validateLifecycleChanges(s,n,manager,now),'');
  n.documents=[];
  assert.equal(validateLifecycleChanges(n,structuredClone(n),manager,now),'');
});
test('defect resolution is append-only, private and separate from acceptance',()=>{
  const s=sample(), n=structuredClone(s);
  n.project.workLog=[{id:'d',stageId:'a',kind:'defect',note:'Осмотр'}];
  assert.equal(validateLifecycleChanges(s,n,manager,now),'');
  assert.equal(openDefects(n.project).length,1);
  assert.equal(stateForRole(n,{role:'client',id:'guest'}).project.workLog,undefined);
  const x=structuredClone(n);x.project.workLog.push({id:'r',stageId:'a',kind:'resolve',ref:'d',note:'Устранено'});
  assert.equal(validateLifecycleChanges(n,x,manager,now),'');
  assert.equal(openDefects(x.project).length,0);
  assert.equal(x.stages[0].status,'accepted');
  assert.ok(validateLifecycleChanges(x,n,manager,now));
});
test('partial inspection neither unlocks dependent work nor deletes earlier volume',()=>{
  const s=sample();s.stages[0].status='in_progress';
  const n=structuredClone(s);
  n.project.workLog=[{id:'p',stageId:'a',kind:'partial',note:'8 из 10 окон'}];
  assert.equal(validateLifecycleChanges(s,n,manager,now),'');
  const x=structuredClone(n);
  x.project.workLog.push({id:'i',stageId:'a',kind:'inspect',ref:'p',note:'Осмотрены 8 окон'});
  assert.equal(validateLifecycleChanges(n,x,manager,now),'');
  assert.deepEqual(x.stages,s.stages);
  const retry=structuredClone(x);
  retry.project.workLog.push({...x.project.workLog[1],id:'repeat'});
  assert.ok(validateLifecycleChanges(x,retry,manager,now));
  const legacy=structuredClone(x);
  delete legacy.project.workLog;
  assert.equal(validateLifecycleChanges(x,legacy,manager,now),'');
  assert.deepEqual(legacy.project.workLog,x.project.workLog);
});
test('direct sale with missing receipts is not reconciled by an empty register',()=>{
  const s=sample();
  s.project.lifecycle=createLifecycle(now);
  s.project.lifecycle.usesEscrow='no';
  s.project.contractValue=7000000;
  s.project.unknownFields=[];
  assert.match(settlementIssues(s)[0],/цене договора/);
  s.financeEntries=[{...expense,kind:'income',amount:7000000,status:'paid',paidAmount:7000000}];
  assert.deepEqual(settlementIssues(s),[]);
});
