import test from 'node:test';
import assert from 'node:assert/strict';
import { projectTaskGroups, validatePlot } from '../server/workspace-catalog.js';
import { stageTiming } from '../src/domain/stage-timing.ts';

test('stage timing retains actual delay and treats the deadline day as on time', () => {
  const end = '2026-12-06';
  assert.equal(stageTiming(end,false,undefined,true,end).tone,'on-time');
  assert.equal(stageTiming(end,false,undefined,true,'2026-12-07').text,'Задержка 1 дн.');
  assert.equal(stageTiming(end,true,'2026-12-08',false,'2026-12-10').text,'Завершён на 2 дн. позже');
  assert.equal(stageTiming(end,true,undefined,false,end).tone,'neutral');
  assert.equal(stageTiming(undefined,false,undefined,true,end).tone,'neutral');
});
test('portfolio respects per-project role, including employees with the same name', () => {
  const state = { project:{id:'p'}, tasks:[{id:'one',assigneeId:'f',assigneeName:'Иван'},{id:'two',assigneeId:'g',assigneeName:'Иван'}] };
  const groups = projectTaskGroups([{state,user:{role:'foreman',id:'f',name:'Иван'}},{state,user:null},{state,user:{role:'client'}}]);
  assert.equal(groups.length,1);
  assert.deepEqual(groups[0].tasks.map(t=>t.id),['one']);
});
test('land intake accepts an initial landmark, preserves unknowns and rejects invalid figures', () => {
  const input = {revision:0,photos:[],details:{location:'У ручья',cadastre:' 47 : 01 : 123 : 4 '}};
  assert.equal(validatePlot(input)?.details.cadastre,'47:01:123:4');
  assert.equal(validatePlot(input)?.details.price,'');
  assert.equal(validatePlot({...input,details:{}}),null);
  assert.equal(validatePlot({...input,details:{...input.details,area:'-1'}}),null);
});

test('the task picker excludes internal records and the placeholder when sites exist', () => {
  const record = (id: string, status = 'active') => ({
    state:{project:{id,status},tasks:[]}, user:{id:'owner',role:'management'}
  });
  const workspace = record('workspace-initial','workspace');
  assert.deepEqual(projectTaskGroups([record('__int'),record(''),workspace,record('a'),record('b')]).map(p=>p.id),['a','b']);
  assert.deepEqual(projectTaskGroups([workspace]).map(p=>p.id),['workspace-initial']);
});
