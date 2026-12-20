import test from 'node:test';
import assert from 'node:assert/strict';
import { restrictedRoute, restrictedMerge, restrictedView } from '../sites/restricted-access.js';
import { emptyFinanceLedger } from '../src/domain/finance-ledger.js';
const payment={id:'a',kind:'payment',accountId:'bank',amountCents:1000,confirmation:'confirmed',allocations:[]};
const initial={project:{id:'p',contractValue:55555},settings:{users:[]},tasks:[{id:'task'}],leads:[{id:'lead'}],
  budgetMeta:{},budgetLines:[],financeEntries:[],treasury:{accounts:[{id:'bank'}]},financeLedger:{...emptyFinanceLedger(),operations:[payment]}};
test('sales view only provides customer details and accepts no project edits',()=>{
  const view=restrictedView(initial,'sales');
  assert.equal(view.financeLedger,undefined);
  assert.equal(view.project.contractValue,0);
  assert.deepEqual(view.tasks,[]);
  view.project.contractValue=500;
  view.leads[0].owner='Manager';
  const next=restrictedMerge(initial,view,'sales');
  assert.equal(next.project.contractValue,55555);
  assert.equal(next.leads[0].owner,'Manager');
  assert.equal(restrictedMerge(initial,{...view,leads:[]},'sales'),null);
});
test('coordinator may add payments and assign tasks but never revise historic money or add refund',()=>{
  const view=restrictedView(initial,'coordinator');
  view.tasks[0].assigneeId='a';
  view.financeLedger.operations.push({...payment,id:'b'});
  assert.equal(restrictedMerge(initial,view,'coordinator').tasks[0].assigneeId,'a');
  for(const key of ['treasury','budgetLines','financeEntries']) assert.equal(restrictedMerge(initial,{...view,[key]:null},'coordinator'),null);
  for(const change of [{kind:'refund'},{refundOfOperationId:'a'},{accountId:'unknown'},{amountCents:-1}]) {
    const bad=structuredClone(view); Object.assign(bad.financeLedger.operations[1],change);
    assert.equal(restrictedMerge(initial,bad,'coordinator'),null);
  }
  view.financeLedger.operations[0].amountCents++;
  assert.equal(restrictedMerge(initial,view,'coordinator'),null);
  view.financeLedger.operations.shift();
  assert.equal(restrictedMerge(initial,view,'coordinator'),null);
});
test('restricted API routes deny all other financial and administration endpoints',()=>{
  for(const role of ['coordinator','sales']) {
    assert.equal(restrictedRoute(role,'PUT','/api/state'),true);
    for(const path of ['/api/finance/portfolio','/api/access/users','/api/workspace/catalog','/api/audit','/api/documents/file']) assert.equal(restrictedRoute(role,'GET',path),false);
  }
  assert.equal(restrictedRoute('coordinator','GET','/api/leads'),false);
  assert.equal(restrictedRoute('sales','GET','/api/leads'),true);
});