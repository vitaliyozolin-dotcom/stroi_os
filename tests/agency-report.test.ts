import test from 'node:test';
import assert from 'node:assert/strict';
import {parseReport} from '../server/agency.js';
const source=(text:string)=>'<script id="report-data" type="application/json">'+JSON.stringify({
  schemaVersion:1,title:'ИКИОМА',pages:[{rows:[{blocks:[{type:'text',props:{text}}]}]}]
})+'</script>';
test('Agency history tracks JSON changes only',()=>{
  const {hash,count}=parseReport(source('A'));
  assert.equal(count,1);
  assert.equal(parseReport('changed wrapper'+source('A')).hash,hash);
  assert.notEqual(parseReport(source('B')).hash,hash);
});
test('Reject unavailable, unrelated, truncated and incompatible reports',()=>{
  for(const s of ['Unauthorized',source('A').replace('ИКИОМА','Other'),source('A').slice(0,-12),source('A').replace('Version":1','Version":2')])assert.throws(()=>parseReport(s));
});
