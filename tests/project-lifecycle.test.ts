import test from 'node:test';
import assert from 'node:assert/strict';
import { seedState } from '../src/seed.ts';
import { createLifecycle, createLeadProjectState, leadProjectIdentity, leadHandoffBlockers, constructionLaunchBlockers, validateLifecycleChanges, lifecycleGroupProgress, lifecycleItemBlockers, migrateLifecycle } from '../src/domain/project-lifecycle.js';
import { createLeadPreparationHandler } from '../sites/leads/preparation.js';
import { stateForRole } from '../sites/access-control.js';
import type { Lead } from '../src/entities/index';
const now = '2026-11-17T19:00:00.000Z';
const owner = { role: 'management' as const, name: 'Owner' };
const lead: Lead = { id: 'lead-1', name: 'Client', phone: '+79990000000', createdAt: now, source: 'manual', stage: 'qualified', stageEnteredAt: now, projectManager: 'Project Manager', owner: 'Lead Owner', nextAction: 'Prepare', region: 'Рощино', budget: 7000000, landStatus: 'owned', mortgageStatus: 'approved', qualification: { electricity: 'connected', technology: 'СИП', projectType: 'standard', projectModel: 'Вела', completionScope: 'Тёплый контур', financingSource: 'Ипотека', mortgageProgram: 'Семейная', downPaymentMode: 'with', plotAction: 'check', plotResult: 'verified', approvedLoan: 5600000, downPayment: 1400000, bank: 'Bank', address: 'Рощино, участок 7' } };
const fixture = () => { const s = structuredClone(seedState); s.project.id = 'source'; s.project.code = 'H-002'; s.leads = [structuredClone(lead)]; return s; };

test('lead conversion keeps client money out of internal budget, transfers qualification and creates stage0', async () => {
  const source = fixture(); const identity = await leadProjectIdentity(lead.id);
  const target = createLeadProjectState(source, lead, identity, owner.name, now);
  assert.equal(target.project.name, 'Рощино');
  assert.equal(target.project.contractValue, 0); assert.equal(target.project.targetCost, 0);
  assert.ok(target.project.unknownFields?.includes('targetCost'));
  assert.deepEqual(target.budgetLines, []); assert.deepEqual(target.financeEntries, []);
  assert.equal(target.project.lifecycle?.phase, 'preparation');
  assert.equal(target.leads[0].qualification?.approvedLoan, 5600000);
  assert.deepEqual(await leadProjectIdentity(lead.id), identity);
  assert.equal(validateLifecycleChanges(null, target, owner, now), '');
  assert.ok(constructionLaunchBlockers(target).length > 0);
});

test('qualification records the criteria and the result of a plot search before handoff', () => {
  assert.deepEqual(leadHandoffBlockers({ ...lead, landStatus: 'searching', qualification: { ...lead.qualification, plotAction: 'select', plotResult: 'selected' } }), []);
  assert.ok(leadHandoffBlockers({ ...lead, budget: undefined }).some(message => /бюджет/.test(message)));
  assert.ok(leadHandoffBlockers({ ...lead, mortgageStatus: 'unknown' }).length);
});

test('stage0 preserves its route and allows a completion mark without a note or attachment', () => {
  const before = fixture(); before.project.lifecycle = createLifecycle(now);
  let next = structuredClone(before); delete next.project.lifecycle;
  assert.match(validateLifecycleChanges(before, next, owner, now), /удалить/);
  next = structuredClone(before); next.project.lifecycle!.legacyReview = true;
  assert.match(validateLifecycleChanges(before, next, owner, now), /неизменяемы/);
  next = structuredClone(before); next.project.contractValue = 9500000; next.project.lifecycle!.primaryFunding = 'Собственные'; next.project.lifecycle!.reserveFunding = 'Кредитная линия';
  next.project.lifecycle!.items.find(item => item.key === 'estimate')!.status = 'done';
  assert.match(validateLifecycleChanges(before,next,owner,now), /внутренняя смета/);
  next.budgetMeta.estimateKind = 'internal_cost';
  next.budgetLines[0].plan = 100000;
  assert.equal(validateLifecycleChanges(before, next, owner, now), '');
  assert.equal(lifecycleGroupProgress(next).completed, 1);
  assert.equal(next.project.lifecycle!.items.find(item => item.key === 'estimate')!.confirmedBy, owner.name);
  assert.ok(constructionLaunchBlockers(next).length > 0);
  next = structuredClone(before); next.project.lifecycle!.items.find(item => item.key === 'contract')!.required = false;
  assert.match(validateLifecycleChanges(before, next, owner, now), /отключить/);
});

test('unchanged lifecycle still blocks raw stage start, and legacy projects retain operation', () => {
  const before = fixture(); before.project.lifecycle = createLifecycle(now);
  before.stages[0].status = 'ready'; delete before.stages[0].actualStart;
  const next = structuredClone(before); next.stages[0].status = 'in_progress'; next.stages[0].actualStart = '2026-11-17';
  assert.match(validateLifecycleChanges(before, next, owner, now), /Не завершён этап 0/);
  delete before.project.lifecycle; delete next.project.lifecycle;
  assert.equal(validateLifecycleChanges(before, next, owner, now), '');
});

test('escrow stays in the checklist until marked inapplicable; clients cannot read details', () => {
  const state = fixture(); state.project.lifecycle = createLifecycle(now);
  const unknown = lifecycleGroupProgress(state).total;
  state.project.lifecycle.usesEscrow = 'no';
  assert.equal(lifecycleGroupProgress(state).total, unknown - 1);
  assert.equal(stateForRole(state, {role:'client',id:'client'}).project.lifecycle, undefined);
  assert.equal(stateForRole(state, {role:'foreman',id:'foreman'}).project.lifecycle, undefined);
});

test('project cannot close from preparation, and non-management cannot modify checklist', () => {
  const before = fixture(); before.project.lifecycle = createLifecycle(now);
  let next = structuredClone(before); next.project.lifecycle!.phase = 'closed';
  assert.match(validateLifecycleChanges(before, next, owner, now), /последовательности/);
  next = structuredClone(before); next.project.lifecycle!.usesEscrow = 'no';
  assert.match(validateLifecycleChanges(before, next, { role:'foreman',name:'Foreman' }, now), /управление/);
});

function storeFixture() {
  const snapshots = new Map<string, any>([['source', { state: fixture(), revision: 1 }]]);
  const audits: any[] = [];
  const db: any = {
    prepare(sql: string) { return { sql, values: [] as any[], bind(...values: any[]) { this.values = values; return this; }, async all() {
      if (sql.includes('FROM lead_inbox')) return { results: [] };
      return {results:[...snapshots.entries()].filter(([id]) => !sql.includes('<>') || id !== this.values[0]).map(([id,row])=>({project_id:id,revision:row.revision,state_json:JSON.stringify(row.state)}))};
    } }; },
    async batch(statements: any[]) { return statements.map(statement => {
      if (/INTO project_state/.test(statement.sql)) { const [id, text] = statement.values; if(snapshots.has(id)) return {changes:0}; snapshots.set(id,{state:JSON.parse(text),revision:1}); return {changes:1}; }
      if (/UPDATE project_state/.test(statement.sql)) { const [text, revision, , , , id, expected] = statement.values; if (snapshots.get(id)?.revision !== expected) return { changes: 0 }; snapshots.set(id,{state:JSON.parse(text),revision}); return {changes:1}; }
      audits.push(statement.values); return {changes:1};
    }); },
    async financialTransaction(work: any) { return work(db); },
  };
  const handler = createLeadPreparationHandler({ ensureSchema: async()=>{}, readSnapshot: async (_db: any,id:string)=>snapshots.get(id) ?? null });
  const request = (email='owner@test.invalid', expectedLead=JSON.stringify(lead)) => new Request('https://app.test/api/leads/prepare',{method:'POST',headers:{'Content-Type':'application/json','oai-authenticated-user-email':email},body:JSON.stringify({sourceProjectId:'source',leadId:lead.id,expectedLead})});
  return {snapshots,audits,handler,request,env:{DB:db,OWNER_EMAIL:'owner@test.invalid',OWNER_NAME:'Owner'}};
}

test('handoff API creates exactly one target and audit, reuses numeric codes and survives a repeated request', async () => {
  const f = storeFixture();
  const first = await f.handler(f.request(),f.env); assert.equal(first.status,201); const body = await first.json();
  assert.equal(body.project.code,'H-003'); assert.equal(f.snapshots.size,2); assert.equal(f.audits.length,2);
  const second = await f.handler(f.request(),f.env); assert.equal(second.status,200); const again=await second.json();
  assert.equal(again.project.id,body.project.id); assert.equal(again.created,false); assert.equal(f.snapshots.size,2); assert.equal(f.audits.length,2);
  assert.equal(f.snapshots.get('source').state.leads[0].stage,'preparation');
});

test('handoff API rejects unauthorized caller and stale source without creating project', async () => {
  const f = storeFixture();
  assert.equal((await f.handler(f.request('other@test.invalid'),f.env)).status,403);
  assert.equal((await f.handler(f.request('owner@test.invalid','stale'),f.env)).status,409);
  assert.equal(f.snapshots.size,1); assert.equal(f.audits.length,0);
});

test('raw inserted stage, historical completion, acceptance and order completion cannot bypass stage0', () => {
  const before = fixture(); before.project.lifecycle = createLifecycle(now); before.stages = [];
  for (const status of ['in_progress','awaiting_inspection','accepted','rework'] as const) {
    const next = structuredClone(before); next.stages = [{ ...seedState.stages[0], id: 'new-stage', status }];
    assert.match(validateLifecycleChanges(before, next, owner, now), /Не завершён этап 0/);
  }
  const next = structuredClone(before); next.project.status = 'completed';
  assert.match(validateLifecycleChanges(before, next, owner, now), /Закрытие заказа/);
});
test('handoff rejects source collision and preserves canonical object references without duplicating files', async () => {
  const f = storeFixture(); const target = await leadProjectIdentity(lead.id);
  const foreign = createLeadProjectState({ ...fixture(), project: {...fixture().project,id:'other-source'} },lead,target,owner.name,now);
  f.snapshots.set(target.id,{state:foreign,revision:1});
  assert.equal((await f.handler(f.request(),f.env)).status,409);
  const state = createLeadProjectState(fixture(),lead,target,owner.name,now);
  assert.ok(state.orderRelations); assert.deepEqual(state.documents,[]);
});

test('complete preparation can launch construction and treats bank escrow separately from contractor cash', () => {
  const before = fixture(); before.project.lifecycle = createLifecycle(now);
  const next = structuredClone(before); const route = next.project.lifecycle!; route.usesEscrow = 'no'; route.primaryFunding = 'Собственные'; route.reserveFunding = 'Кредитная линия'; route.scope = 'turnkey'; next.project.address = 'Рощино, участок 7';
  next.budgetMeta.estimateKind = 'internal_cost';
  next.budgetLines[0].plan = 100000;
  next.documents = [{id:'estimate',name:'Смета',category:'specification',fileKey:'source/estimate',type:'PDF',status:'current',updatedAt:now,clientVisible:false},{id:'contract',name:'Договор',category:'contract',fileKey:'source/contract',type:'PDF',status:'signed',updatedAt:now,clientVisible:false}];
  next.stages = [{...next.stages[0],status:'ready',planStart:'2026-11-20',planEnd:'2026-12-20',actualStart:undefined,completedOn:undefined}];
  next.financeEntries = [{...seedState.financeEntries[0],id:'need',kind:'expense',stageId:next.stages[0].id,amount:100000,date:'2026-11-19',dueDate:'2026-11-19'}];
  next.project.funding = {route:'direct',changeReason:'Проверено',contractor:{kind:'own',confirmed:true,amountCents:10000000,date:'2026-11-19',source:'Выписка',documentId:'estimate'}};
  for(const item of route.items.filter(item=>!['customer_acceptance','handover_docs','registration','bank_release','settlement','escrow'].includes(item.key))) { item.status='done';item.basis='Результат подтверждён';item.documentIds=[item.key==='contract'?'contract':'estimate']; }
  assert.deepEqual(constructionLaunchBlockers(next),[]);
  route.phase = 'construction';
  assert.equal(validateLifecycleChanges(before,next,owner,now),'');
  next.project.funding.route='escrow';
  assert.ok(constructionLaunchBlockers(next).includes('Схема финансирования требует эскроу'));
});
test('contract demands signed contract category and PPR demands dated outgoing needs', () => {
  const state = fixture(); state.project.lifecycle = createLifecycle(now);
  const item=state.project.lifecycle.items.find(item=>item.key==='contract')!; item.basis='Подписано';item.documentIds=['invoice'];
  state.documents=[{id:'invoice',name:'Счёт',category:'invoice',fileKey:'source/invoice',type:'PDF',status:'signed',updatedAt:now,clientVisible:false}];
  assert.ok(lifecycleItemBlockers(state,'contract').some(message=>message.includes('подписанный договор')));
  state.financeEntries=[]; state.treasury={...state.treasury!,cashPlans:[{id:'income',name:'Доход',kind:'income',category:'other',amountCents:100000,date:'2026-12-01',certainty:'expected',source:'Клиент'}]};
  assert.ok(lifecycleItemBlockers(state,'ppr').some(message=>message.includes('расходный план')));
});

test('0.55 requires an explicit electricity result, including a confirmed absence', () => {
  for (const electricity of [undefined, 'unknown', 'absent', 'connected', 'planned'] as const) {
    const issues = leadHandoffBlockers({...lead, qualification:{...lead.qualification, electricity}});
    assert.equal(issues.some(issue => issue.includes('0.55')), !electricity || electricity === 'unknown');
  }
});

test('a document date does not schedule an expense and the launch rechecks completed work', () => {
  const state = fixture();
  const life = state.project.lifecycle = createLifecycle(now);
  life.usesEscrow = 'no';
  for (const row of life.items) if (row.key !== 'escrow') row.status = 'done';
  state.budgetMeta.estimateKind='internal_cost';
  state.budgetLines[0].plan=50000;
  state.stages=[{...state.stages[0],planStart:'2026-12-14',planEnd:'2026-12-16'}];
  state.financeEntries=[{id:'bill',kind:'expense',amount:50000,status:'committed',date:'2026-12-12',description:'Материалы',counterparty:'Завод',stageId:state.stages[0].id}];
  assert.match(constructionLaunchBlockers(state).join(' '),/расходный план/);
  state.financeEntries[0].dueDate='2026-12-14';
  assert.deepEqual(constructionLaunchBlockers(state),[]);
  state.budgetLines=[];
  assert.match(constructionLaunchBlockers(state).join(' '),/внутренняя смета/);
  life.phase='construction';
  assert.deepEqual(constructionLaunchBlockers(state),[]);
});


test('legacy preparation gains two open reviews, without changing completed facts or blocking ongoing construction', () => {
  const state = fixture();
  const old = createLifecycle(now, {phase:'construction', usesEscrow:'no', primaryFunding:'Собственные', reserveFunding:'Партнёр'});
  old.items = old.items.filter(row => !['electricity','funding_approval'].includes(row.key));
  for (const row of old.items.filter(row => ['brief','site','handoff','estimate','commercial','contract','ppr'].includes(row.key))) {
    row.status='done'; row.confirmedAt=now; row.confirmedBy='Owner';
  }
  state.stages[0].status = 'accepted';
  const migrated = migrateLifecycle(old)!;
  assert.equal(migrated.reviewAddedSteps,true);
  assert.deepEqual(migrated.items.slice(0,old.items.length),old.items);
  for (const key of ['electricity','funding_approval']) assert.equal(migrated.items.find(row => row.key===key)?.status,'pending');
  assert.equal(migrateLifecycle(migrated),migrated);
  state.project.lifecycle=migrated;
  assert.deepEqual(constructionLaunchBlockers(state),[]);
  assert.equal(lifecycleGroupProgress(state).pending.length,2);
  const oldClient = structuredClone(state);
  oldClient.project.lifecycle!.items=oldClient.project.lifecycle!.items.filter(row=>row.key!=='electricity');
  assert.equal(validateLifecycleChanges(state,oldClient,owner,now),'');
  assert.equal(oldClient.project.lifecycle!.items.find(row=>row.key==='electricity')?.status,'pending');
});

test('investment preparation excludes client-only milestones but never completes them', () => {
  const before=fixture();
  before.project.lifecycle=createLifecycle(now);
  const state=structuredClone(before);
  state.project.lifecycle!.projectKind='investment';
  state.project.lifecycle!.usesEscrow='no';
  assert.equal(validateLifecycleChanges(before,state,owner,now),'');
  const pending=lifecycleGroupProgress(state).pending;
  assert.deepEqual(pending,['electricity','site','estimate','funding_approval','ppr']);
  assert.equal(state.project.lifecycle!.items.find(row=>row.key==='contract')?.status,'pending');
  const attempted=structuredClone(state);
  attempted.project.lifecycle!.items.find(row=>row.key==='electricity')!.status='done';
  assert.match(validateLifecycleChanges(state,attempted,owner,now),/электроснабжения/);
  const invalid=structuredClone(state);
  invalid.project.lifecycle!.usesEscrow='yes';
  assert.match(validateLifecycleChanges(state,invalid,owner,now),/эскроу/);
});
