import test from 'node:test';
import assert from 'node:assert/strict';
import { stageFunding } from '../src/domain/project-controls.js';
import { validateLifecycleChanges } from '../src/domain/project-lifecycle.js';
import { stageDependencyIssue } from '../src/domain/construction/stage-control.js';
import { validateStageControl, canWaivePhoto } from '../src/domain/construction/stage-validation.js';
import { expenseAcceptanceSources } from '../src/domain/finance/policy.js';
const today='2026-12-17', now=today+'T09:00:00Z', manager={role:'management' as const,name:'Owner'};
function sample():any {
 const ids=['a','b'];
 return {project:{id:'proj'},financeEntries:[],tasks:[],checkpoints:[],budgetLines:[],
 stages:ids.map(id=>({id,name:id,planStart:today,planEnd:today,forecastEnd:today,status:'ready'})),
 treasury:{enabled:true,version:1,accounts:[{id:'bank',name:'Банк',currency:'RUB',legalEntityId:'company',isProjectDedicated:true,
 opening:{asOf:today,amountCents:10000000,confirmed:true,source:'Выписка'}}],entryPlans:[],costEstimates:[],cashPlans:ids.map(id=>({
 id,kind:'expense',name:id,category:'uncontracted_work',source:'ППР',amountCents:8000000,certainty:'expected',
 dateRule:{kind:'stage_start',stageId:id,calendar:'calendar',offsetDays:0}}))}};
}
test('concurrent starts share 100,000 once and show a 60,000 gap, including server check',()=>{
 const s=sample(), before=structuredClone(s);
 for (const id of ['a','b']) assert.match(stageFunding(s,id,today)||'',/60.000/);
 assert.deepEqual(s,before);
 const n=structuredClone(s);n.stages[0].status='in_progress';
 assert.match(validateLifecycleChanges(s,n,manager,now),/60.000/);
 n.stages[0].statusNote='Решение руководителя — отсрочка поставщика';
 assert.equal(validateLifecycleChanges(s,n,manager,now),'');
 s.treasury.accounts[0].opening.amountCents=16000000;
 assert.equal(stageFunding(s,'a',today),null);
 s.treasury.accounts[0].opening.confirmed=false;
 assert.match(stageFunding(s,'a',today)||'',/не подтверждён/);
});
test('future work is not reserved early and a partial payment only reserves outstanding balance',()=>{
 const s=sample();s.stages[1].planStart='2026-12-23';
 assert.equal(stageFunding(s,'a',today),null);
 s.treasury.cashPlans[1].coverage=[{entryId:'inv',amountCents:8000000}];
 s.financeEntries=[{id:'inv',stageId:'b',kind:'expense',status:'committed',description:'Счёт',amount:80000,paidAmount:30000,dueDate:today,date:today}];
 assert.match(stageFunding(s,'a',today)||'',/30.000/);
});
test('accepted observation releases completed dependency while preserving lag, acceptance and missing facts',()=>{
 const s=sample(), [a,b]=s.stages;
 Object.assign(a,{status:'accepted',completionObservedOn:'2026-12-15',completionNote:'Осмотр',acceptedAt:'2026-12-16T12:00:00Z'});
 const link={stageId:'a',gate:'completed',type:'FS',lagDays:1};
 b.schedule={kind:'work',dependencies:[link],updatedAt:now};
 assert.equal(stageDependencyIssue(s,b,'start',today),null);
 assert.match(stageDependencyIssue(s,b,'start','2026-12-16')||'',/пауз/);
 link.gate='accepted';assert.ok(stageDependencyIssue(s,b,'start',today));
 link.gate='completed';link.type='SS';assert.ok(stageDependencyIssue(s,b,'start',today));
 assert.equal(a.completedOn,undefined);
 link.type='FS';a.status='awaiting_inspection';assert.ok(stageDependencyIssue(s,b,'start',today));
});
import { financeWorkspaceSummary } from '../src/domain/finance-workspace.js';
test('dashboard shows the same shortfall as start control, missing cost is not zero',()=>{
 const s=sample(), r=financeWorkspaceSummary(s,today);
 assert.equal(r.ownerReview?.free,-6000000);
 assert.equal(r.ownerReview?.seven,16000000);
 assert.equal(r.ownerReview?.thirty,16000000);
 assert.equal(r.ownerReview?.remaining,null);
});
test('legacy preparation aliases and pinned visual policy survive a rename, critical work remains protected',()=>{
 const s=sample(), stage=s.stages[0];
 const p:any={id:'photo',stageId:'a',title:'Фотофиксация: Подготовка',photos:[],requiredShots:[],status:'pending'};
 for (const name of ['Подготовка участка и временные сети','Подготовка участка и временных сетей','Подготовка участка под строительство']){
   stage.name=name;assert.ok(canWaivePhoto(stage,p));
 }
 s.checkpoints=[p]; const n=structuredClone(s);n.stages[0].name='Площадка №1';
 assert.equal(validateStageControl(s,n,manager,now),null);
 assert.equal(n.checkpoints[0].controlCategory,'visual');
 assert.ok(canWaivePhoto(n.stages[0],n.checkpoints[0]));
 assert.equal(canWaivePhoto({...stage,name:'Фундамент'},n.checkpoints[0]),false);
 n.checkpoints[0].controlCategory='required';
 const weakened=structuredClone(n);weakened.checkpoints[0].controlCategory='visual';
 assert.ok(validateStageControl(n,weakened,manager,now));
});
test('financial source distinguishes waiver, measurement and supplied photographs',()=>{
 const s=sample(), p:any={id:'p',stageId:'a',title:'Фотофиксация: Подготовка',status:'accepted',photos:[],photoWaiver:{actor:'Owner'}};
 s.checkpoints=[p];
 const label=()=>expenseAcceptanceSources(s,{stageId:'a'} as any)[0].label;
 assert.match(label(),/Решение руководителя/);assert.doesNotMatch(label(),/Фотофиксация/);
 delete p.photoWaiver;p.measurement='10 м';assert.match(label(),/Замер/);
 p.photos=[{id:'one'}];assert.match(label(),/Фото/);
});
