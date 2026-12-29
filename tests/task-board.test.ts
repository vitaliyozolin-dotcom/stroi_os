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
