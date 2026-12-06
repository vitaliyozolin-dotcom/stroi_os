import type { ProjectTask, TaskStatus } from '../entities/index';
import { validPlanDate } from './construction/plan-baseline.js';

export const isTaskClosed = (status: TaskStatus) => status === 'done' || status === 'canceled';

export const isTaskOverdue = (task: Pick<ProjectTask, 'dueDate' | 'status'>, today: string) =>
  !isTaskClosed(task.status) && validPlanDate(task.dueDate) && task.dueDate < today;
