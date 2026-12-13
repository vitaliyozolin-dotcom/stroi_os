import test from 'node:test';
import assert from 'node:assert/strict';
import { seedState } from '../src/seed.ts';
import { prepareRequirement } from '../src/domain/procurement.ts';
import { prepareWebsiteLeads } from '../src/domain/marketing.ts';

test('procurement requires an explicit choice when two budget lines share a stage', () => {
  const state = structuredClone(seedState);
  const stageId=state.stages[0].id;
  state.budgetLines=['tiles','plumbing'].map(id=>({...state.budgetLines[0],id,stageIds:[stageId]}));
  const draft={item:'Смеситель',stageId,quantity:1,unit:'шт',budget:5000,neededBy:'',owner:'',supplierId:''};
  const save=(budgetLineId?:string)=>prepareRequirement(state,{...draft,budgetLineId},'r','user');
  for(let i=0;i<2;i++){
    state.budgetLines.reverse();
    assert.equal(save().ok,false);
    assert.equal(save('wrong').ok,false);
    const chosen=save('plumbing');
    assert.equal(chosen.ok && chosen.item.budgetLineId,'plumbing');
  }
  state.budgetLines.length=1;
  const single=save();
  assert.equal(single.ok && single.item.budgetLineId,state.budgetLines[0].id);
});

test('CRM preserves unknown source labels and distinguishes website, Avito and Yandex', () => {
  const leads=['campaign42','avito','','website','Yandex'].map((source,id)=>({source,id:String(id),name:'Тест',phone:'000',created_at:'2026-12-13T10:00:00Z'}));
  const result=prepareWebsiteLeads({leads},[],'user');
  assert.ok(result.ok);
  assert.deepEqual(result.incoming.map(x=>x.source),['unknown','avito','unknown','website','yandex']);
  assert.match(result.incoming[0].notes || '',/campaign42/);
});
