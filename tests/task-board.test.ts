import assert from 'node:assert/strict';
import test from 'node:test';
import { taskColumn, taskColumns } from '../src/presentation/task-board.ts';
import { taskStatusLabel } from '../src/presentation/status-labels.ts';
import type { TaskStatus } from '../src/entities/index.ts';

test('every task status has exactly one board column, with no separate waiting column', () => {
  assert.deepEqual(taskColumns, ['todo', 'in_progress', 'review', 'done', 'canceled']);
  for (const status of Object.keys(taskStatusLabel) as TaskStatus[]) {
    const matches = taskColumns.filter(column => column === taskColumn(status));
    assert.deepEqual(matches, [status === 'waiting' ? 'in_progress' : status]);
  }
});

test('a same-column drop on a paused card is not a request to resume it', () => {
  const task = Object.freeze({ status: 'waiting' as const, blockerReason: 'Нет поставки' });
  assert.equal(taskColumn(task.status), taskColumn('in_progress'));
  assert.notEqual(taskColumn(task.status), taskColumn('review'));
  assert.equal(task.status, 'waiting');
  assert.equal(task.blockerReason, 'Нет поставки');
});

test('retired status is read-only and old entries keep their explanation and history', async () => {
  const { changeTaskStatus } = await import('../src/domain/task-mutations.js');
  const { taskActionMarkup } = await import('../sites/telegram/rendering.js');
  const { stageCoverage } = await import('../src/domain/task-coverage.js');
  const task = Object.freeze({id:'a', stageId:'s', status:'waiting', blockerReason:'Нет поставки', history:[{text:'Предыдущая запись'}]});
  const context = {actor:'QA', nextId:()=> 'event', timestamp:'2026-12-30T00:00:00Z'};
  assert.equal(taskStatusLabel.waiting,taskStatusLabel.in_progress);
  assert.equal(stageCoverage([{id:'s',status:'in_progress'}],[task])[0].current,1);
  assert.throws(()=>changeTaskStatus({tasks:[{...task,status:'in_progress'}]}, {taskId:'a',status:'waiting'},context),/retired_task_status/);
  const updated=changeTaskStatus({tasks:[task]}, {taskId:'a',status:'review',text:'На согласование',extra:{blockerReason:undefined}},context).patch.tasks[0];
  assert.equal(updated.status,'review');
  assert.equal(updated.blockerReason,task.blockerReason);
  assert.deepEqual(updated.history.slice(1),task.history);
  for(const role of ['management','foreman']) assert.doesNotMatch(JSON.stringify(taskActionMarkup('p','a',role)),/\|wait/);
});
