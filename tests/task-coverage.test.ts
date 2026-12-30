import test from 'node:test';
import assert from 'node:assert/strict';
import {displayCode, stageCoverage} from '../src/domain/task-coverage.js';

test('display aliases leave project identity unchanged',()=>{
  const project=Object.freeze({id:'house-1786479699798-55974321b309b',code:'H-001'});
  assert.equal(displayCode(project),'Н-000');
  assert.equal(displayCode({id:'house-1790592248072-cb10d992a77a58',code:'H-002'}),'Н-001');
  assert.equal(displayCode({id:'other',code:'H-002'}),'H-002');
});
test('unfinished stages and actual task statuses stay independent',()=>{
  const stages=['accepted','not_ready','in_progress'].map((status,i)=>Object.freeze({status,id:String(i)}));
  const tasks=[Object.freeze({stageId:'1',status:'done'}),Object.freeze({stageId:'2',status:'todo'})];
  const result=stageCoverage(stages,tasks);
  assert.deepEqual(result.map(r=>[r.id,r.missing,r.pending,r.current]),[['2',false,1,0],['1',true,0,0]]);
});
