import {
  parseLocalDate,
  recurrenceProblem,
  TASK_CATEGORY_MAX,
  TASK_NOTES_MAX,
  TASK_PRIORITIES,
  TASK_TITLE_MAX,
  type Clock,
  type LocalDate,
  type Task,
  type TaskCategory,
  type TaskCompletion,
  type TaskContent,
  type TaskId,
  type TaskOutcome,
  type TaskStatus,
} from '@daybook/core';
import type {
  CompletionQuery,
  TaskCalendarData,
  TaskCompletionResult,
  TaskDayCount,
  TaskPage,
  TaskQuery,
  TaskStats,
  TodoRepository,
} from '@daybook/repositories';
import { invalid, ModuleService, type ServiceResult } from '../service-base';

/** Checks a task before it reaches the database; returns a message, or null when valid. */
export const taskProblem = (content: TaskContent): string | null => {
  if (!content.title.trim()) return 'Give the task a title.';
  if (content.title.length > TASK_TITLE_MAX) {
    return `Keep the title under ${TASK_TITLE_MAX} characters.`;
  }
  if (content.notes.length > TASK_NOTES_MAX) return 'These notes are too long to save.';
  if (!TASK_PRIORITIES.includes(content.priority)) return 'Choose a priority.';
  if (content.dueDate !== null && !parseLocalDate(content.dueDate))
    return 'Choose a valid due date.';
  if (content.repeat) {
    if (content.dueDate === null) return 'A repeating task needs a due date.';
    return recurrenceProblem({ ...content.repeat, anchor: content.dueDate });
  }
  return null;
};

/** To-Do use cases: validation, the device's day, and change notifications. */
export class TodoService extends ModuleService {
  readonly #repository: TodoRepository;

  constructor(repository: TodoRepository, clock: Clock) {
    super(clock);
    this.#repository = repository;
  }

  get(id: TaskId): Promise<Task | undefined> {
    return this.#repository.get(id);
  }

  search(query: TaskQuery): Promise<TaskPage> {
    return this.#repository.search({ today: this.today(), ...query });
  }

  stats(): Promise<TaskStats> {
    return this.#repository.stats(this.today());
  }

  completions(query: CompletionQuery = {}): Promise<readonly TaskCompletion[]> {
    return this.#repository.completions(query);
  }

  completionsByDay(from: LocalDate, to: LocalDate): Promise<readonly TaskDayCount[]> {
    return this.#repository.completionsByDay(from, to);
  }

  calendar(from: LocalDate, to: LocalDate): Promise<TaskCalendarData> {
    return this.#repository.calendar(from, to);
  }

  listCategories(): Promise<readonly TaskCategory[]> {
    return this.#repository.listCategories();
  }

  async createCategory(name: string): Promise<ServiceResult<TaskCategory>> {
    const clean = name.replace(/\s+/g, ' ').trim();
    if (!clean) return invalid('Give the category a name.');
    if (clean.length > TASK_CATEGORY_MAX) {
      return invalid(`Keep category names under ${TASK_CATEGORY_MAX} characters.`);
    }
    return this.write(() => this.#repository.createCategory(clean, this.now()));
  }

  /** Creates the task under the caller's id. Safe to repeat. */
  async create(id: TaskId, content: TaskContent): Promise<ServiceResult<Task>> {
    const problem = taskProblem(content);
    if (problem) return invalid(problem);
    return this.write(() => this.#repository.create({ id, ...content }, this.now()));
  }

  async update(
    id: TaskId,
    expectedVersion: number,
    content: TaskContent,
  ): Promise<ServiceResult<Task>> {
    const problem = taskProblem(content);
    if (problem) return invalid(problem);
    return this.write(() => this.#repository.update(id, expectedVersion, content, this.now()));
  }

  setStatus(id: TaskId, status: Exclude<TaskStatus, 'completed'>): Promise<ServiceResult<Task>> {
    return this.write(() => this.#repository.setStatus(id, status, this.now()));
  }

  /** Completes (or skips) the task's current occurrence, as of the device's day. */
  complete(
    task: Pick<Task, 'id' | 'version'>,
    outcome: TaskOutcome = 'completed',
  ): Promise<ServiceResult<TaskCompletionResult>> {
    return this.write(() =>
      this.#repository.complete(task.id, task.version, outcome, this.today(), this.now()),
    );
  }

  /** Undoes the latest completion or skip, or reopens a cancelled task. */
  reopen(id: TaskId): Promise<ServiceResult<Task>> {
    return this.write(() => this.#repository.reopen(id, this.now()));
  }

  remove(id: TaskId): Promise<ServiceResult<void>> {
    return this.write(() => this.#repository.remove(id, this.now()));
  }

  restore(id: TaskId): Promise<ServiceResult<Task>> {
    return this.write(() => this.#repository.restore(id, this.now()));
  }

  /** Permanently deletes tasks removed before now. Run once per unlock. */
  async purgeRemoved(): Promise<number> {
    const purged = await this.#repository.purgeRemoved(this.now());
    if (purged > 0) this.changed();
    return purged;
  }
}
