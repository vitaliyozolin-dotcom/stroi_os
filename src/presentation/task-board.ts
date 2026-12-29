import type { TaskStatus } from '../entities/index';

export type TaskColumn = Exclude<TaskStatus, 'waiting'>;
export const taskColumns: readonly TaskColumn[] = ['todo', 'in_progress', 'review', 'done', 'canceled'];

// A pause belongs to the task. Grouping it on the board must not resume it.
export function taskColumn(status: TaskStatus): TaskColumn {
  return status === 'waiting' ? 'in_progress' : status;
}
