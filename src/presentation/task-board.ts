import type { TaskStatus } from '../entities/index';

export type TaskColumn = Exclude<TaskStatus, 'waiting'>;
export const taskColumns: readonly TaskColumn[] = ['todo', 'in_progress', 'review', 'done', 'canceled'];

// Legacy records appear under active work. Display never changes saved facts or history.
export function taskColumn(status: TaskStatus): TaskColumn {
  return status === 'waiting' ? 'in_progress' : status;
}
