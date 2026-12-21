import type {
  LocalDate,
  Result,
  Task,
  TaskCategory,
  TaskCategoryId,
  TaskCompletion,
  TaskContent,
  TaskId,
  TaskOutcome,
  TaskPriority,
  TaskStatus,
} from '@daybook/core';
import type { RepositoryError } from './repository';

export type TaskSort = 'due' | 'priority' | 'created' | 'title';

/** Due-date windows, relative to `today`. */
export type TaskDueWindow = 'overdue' | 'today' | 'upcoming' | 'none';

export interface TaskQuery {
  /** Words that must all appear in the title or notes. */
  readonly text?: string;
  readonly statuses?: readonly TaskStatus[];
  readonly categoryId?: TaskCategoryId;
  /** Only tasks at or above this priority. */
  readonly minPriority?: TaskPriority;
  readonly due?: TaskDueWindow;
  /** Required with `due`: the device's current day. */
  readonly today?: LocalDate;
  /** Days after today that count as upcoming (default 7). */
  readonly upcomingDays?: number;
  readonly dueFrom?: LocalDate;
  readonly dueTo?: LocalDate;
  readonly sort?: TaskSort;
  readonly descending?: boolean;
  readonly limit?: number;
}

export interface TaskPage {
  readonly tasks: readonly Task[];
  readonly total: number;
}

export interface TaskCreate extends TaskContent {
  readonly id: TaskId;
}

export interface TaskCompletionResult {
  readonly task: Task;
  readonly completion: TaskCompletion;
}

export interface TaskStats {
  readonly open: number;
  readonly inProgress: number;
  readonly overdue: number;
  readonly dueToday: number;
  /** Completed (not skipped) in the last 7 days, today included. */
  readonly completedLast7: number;
  readonly completedLast30: number;
  /** Of the last 30 days' completions with a due date, how many were on or before it. */
  readonly onTimeLast30: number;
  readonly withDueLast30: number;
}

export interface TaskDayCount {
  readonly date: LocalDate;
  readonly count: number;
}

/** What the calendar needs for a range of days. */
export interface TaskCalendarData {
  /** Open tasks due in the range, and open repeating tasks whose schedule may reach it. */
  readonly tasks: readonly Task[];
  readonly completions: readonly TaskCompletion[];
}

export interface CompletionQuery {
  readonly from?: LocalDate;
  readonly to?: LocalDate;
  readonly taskId?: TaskId;
  readonly limit?: number;
}

/**
 * Tasks on the encrypted database. A repeating task is one row whose due
 * date moves forward when an occurrence is done; every completion or skip
 * is kept in its history.
 */
export interface TodoRepository {
  get(id: TaskId): Promise<Task | undefined>;
  /** Idempotent: an id that already exists returns the stored task. */
  create(task: TaskCreate, now: string): Promise<Result<Task, RepositoryError>>;
  update(
    id: TaskId,
    expectedVersion: number,
    content: TaskContent,
    now: string,
  ): Promise<Result<Task, RepositoryError>>;
  /** Sets pending, in progress or cancelled. Use `complete` to finish a task. */
  setStatus(
    id: TaskId,
    status: Exclude<TaskStatus, 'completed'>,
    now: string,
  ): Promise<Result<Task, RepositoryError>>;
  /**
   * Records the current occurrence as completed or skipped. A repeating task
   * moves to its next due date (or finishes when the schedule ends); any
   * other task becomes completed. Skipping needs a repeating task. The
   * version check stops a repeated tap from completing two occurrences.
   */
  complete(
    id: TaskId,
    expectedVersion: number,
    outcome: TaskOutcome,
    today: LocalDate,
    now: string,
  ): Promise<Result<TaskCompletionResult, RepositoryError>>;
  /** Undoes the most recent completion or skip, or reopens a cancelled task. */
  reopen(id: TaskId, now: string): Promise<Result<Task, RepositoryError>>;
  remove(id: TaskId, now: string): Promise<Result<void, RepositoryError>>;
  restore(id: TaskId, now: string): Promise<Result<Task, RepositoryError>>;
  purgeRemoved(before: string): Promise<number>;

  search(query: TaskQuery): Promise<TaskPage>;
  stats(today: LocalDate): Promise<TaskStats>;
  completions(query: CompletionQuery): Promise<readonly TaskCompletion[]>;
  /** Completions per day (skips not counted), for days that have any. */
  completionsByDay(from: LocalDate, to: LocalDate): Promise<readonly TaskDayCount[]>;
  calendar(from: LocalDate, to: LocalDate): Promise<TaskCalendarData>;

  listCategories(): Promise<readonly TaskCategory[]>;
  createCategory(name: string, now: string): Promise<Result<TaskCategory, RepositoryError>>;
}
