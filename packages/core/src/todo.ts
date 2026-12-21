import type { EntityId } from './id';
import type { LocalDate } from './local-date';
import type { RepeatUnit } from './recurrence';

export type TaskId = EntityId<'task'>;
export type TaskCategoryId = EntityId<'task-category'>;
export type TaskCompletionId = EntityId<'task-completion'>;

export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';
export const TASK_STATUSES: readonly TaskStatus[] = [
  'pending',
  'in_progress',
  'completed',
  'cancelled',
];
export const OPEN_TASK_STATUSES: readonly TaskStatus[] = ['pending', 'in_progress'];

/** 0 none, 1 low, 2 medium, 3 high. */
export type TaskPriority = 0 | 1 | 2 | 3;
export const TASK_PRIORITIES: readonly TaskPriority[] = [0, 1, 2, 3];

export const TASK_TITLE_MAX = 200;
export const TASK_NOTES_MAX = 10_000;
export const TASK_CATEGORY_MAX = 40;

/** How a task repeats. The schedule counts from the due date it was set with. */
export interface TaskRepeat {
  readonly unit: RepeatUnit;
  readonly interval: number;
  readonly until: LocalDate | null;
}

/** What the person edits. */
export interface TaskContent {
  readonly title: string;
  readonly notes: string;
  readonly categoryId: TaskCategoryId | null;
  readonly priority: TaskPriority;
  readonly dueDate: LocalDate | null;
  readonly repeat: TaskRepeat | null;
}

export interface Task extends TaskContent {
  readonly id: TaskId;
  readonly status: TaskStatus;
  readonly completedAt: string | null;
  /** First due date of the repeat schedule; occurrences count from here. */
  readonly repeatAnchor: LocalDate | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TaskCategory {
  readonly id: TaskCategoryId;
  readonly name: string;
}

export type TaskOutcome = 'completed' | 'skipped';

/** One entry in the completion history. */
export interface TaskCompletion {
  readonly id: TaskCompletionId;
  readonly taskId: TaskId;
  readonly taskTitle: string;
  /** The due date that was completed (null for a task without one). */
  readonly occurrenceDate: LocalDate | null;
  readonly outcome: TaskOutcome;
  /** Day on the device when it was completed. */
  readonly completedOn: LocalDate;
  readonly completedAt: string;
}

export const isOpenTask = (task: Pick<Task, 'status'>): boolean =>
  task.status === 'pending' || task.status === 'in_progress';

export const isOverdue = (task: Pick<Task, 'status' | 'dueDate'>, today: LocalDate): boolean =>
  isOpenTask(task) && task.dueDate !== null && task.dueDate < today;
