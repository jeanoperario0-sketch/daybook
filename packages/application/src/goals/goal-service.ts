import {
  addDays,
  createId,
  GOAL_NOTE_MAX,
  GOAL_VALUE_MAX_MILLI,
  goalProblem,
  MILESTONE_TITLE_MAX,
  parseLocalDate,
  type Clock,
  type Goal,
  type GoalContent,
  type GoalId,
  type GoalMilestone,
  type GoalMilestoneId,
  type GoalUpdate,
  type GoalUpdateId,
  type LocalDate,
} from '@daybook/core';
import type {
  GoalDetail,
  GoalRepository,
  MilestoneContent,
  UpcomingMilestone,
} from '@daybook/repositories';
import { invalid, ModuleService, type ServiceResult } from '../service-base';

const milestoneProblem = (content: MilestoneContent): string | null => {
  const title = content.title.trim();
  if (!title) return 'Give the milestone a name.';
  if (title.length > MILESTONE_TITLE_MAX) {
    return `Keep the name under ${MILESTONE_TITLE_MAX} characters.`;
  }
  if (content.dueDate !== null && !parseLocalDate(content.dueDate)) return 'Choose a valid date.';
  return null;
};

/**
 * Goal use cases. A measurable goal keeps every value recorded, and its
 * current value is the latest by date. A goal is never completed by itself:
 * reaching the target or the last milestone offers completion, and the
 * person decides.
 */
export class GoalService extends ModuleService {
  readonly #repository: GoalRepository;

  constructor(repository: GoalRepository, clock: Clock) {
    super(clock);
    this.#repository = repository;
  }

  list(archived = false): Promise<readonly GoalDetail[]> {
    return this.#repository.list(archived);
  }

  get(id: GoalId): Promise<GoalDetail | undefined> {
    return this.#repository.get(id);
  }

  updates(id: GoalId): Promise<readonly GoalUpdate[]> {
    return this.#repository.updates(id);
  }

  /** Open milestones of active goals due within `days` from today (overdue ones included). */
  upcomingMilestones(days = 30, limit = 5): Promise<readonly UpcomingMilestone[]> {
    const today = this.today();
    return this.#repository.upcomingMilestones(
      '0000-01-01' as LocalDate,
      addDays(today, days),
      limit,
    );
  }

  async create(id: GoalId, content: GoalContent): Promise<ServiceResult<Goal>> {
    const problem = goalProblem(content);
    if (problem) return invalid(problem);
    return this.write(() => this.#repository.create({ id, ...content }, this.now()));
  }

  async update(
    id: GoalId,
    expectedVersion: number,
    content: GoalContent,
  ): Promise<ServiceResult<Goal>> {
    const problem = goalProblem(content);
    if (problem) return invalid(problem);
    return this.write(() => this.#repository.update(id, expectedVersion, content, this.now()));
  }

  setCompleted(id: GoalId, completed: boolean): Promise<ServiceResult<Goal>> {
    return this.write(() => this.#repository.setCompleted(id, completed, this.now()));
  }

  setArchived(id: GoalId, archived: boolean): Promise<ServiceResult<Goal>> {
    return this.write(() => this.#repository.setArchived(id, archived, this.now()));
  }

  remove(id: GoalId): Promise<ServiceResult<void>> {
    return this.write(() => this.#repository.remove(id, this.now()));
  }

  restore(id: GoalId): Promise<ServiceResult<Goal>> {
    return this.write(() => this.#repository.restore(id, this.now()));
  }

  async recordValue(
    goalId: GoalId,
    date: LocalDate,
    valueMilli: number,
    note = '',
  ): Promise<ServiceResult<Goal>> {
    if (!parseLocalDate(date)) return invalid('Choose a valid day.');
    if (date > this.today()) return invalid('Record progress for today or an earlier day.');
    if (!Number.isSafeInteger(valueMilli) || valueMilli < 0 || valueMilli > GOAL_VALUE_MAX_MILLI) {
      return invalid('Enter a number of zero or more.');
    }
    if (note.length > GOAL_NOTE_MAX) return invalid('This note is too long to save.');
    return this.write(() =>
      this.#repository.recordValue(
        goalId,
        { id: createId<'goal-update'>() as GoalUpdateId, date, valueMilli, note },
        this.now(),
      ),
    );
  }

  removeValue(id: GoalUpdateId): Promise<ServiceResult<Goal>> {
    return this.write(() => this.#repository.removeValue(id, this.now()));
  }

  async addMilestone(
    goalId: GoalId,
    content: MilestoneContent,
  ): Promise<ServiceResult<GoalMilestone>> {
    const problem = milestoneProblem(content);
    if (problem) return invalid(problem);
    return this.write(() =>
      this.#repository.addMilestone(
        goalId,
        createId<'goal-milestone'>() as GoalMilestoneId,
        content,
        this.now(),
      ),
    );
  }

  async updateMilestone(
    id: GoalMilestoneId,
    content: MilestoneContent,
  ): Promise<ServiceResult<GoalMilestone>> {
    const problem = milestoneProblem(content);
    if (problem) return invalid(problem);
    return this.write(() => this.#repository.updateMilestone(id, content, this.now()));
  }

  setMilestoneDone(id: GoalMilestoneId, done: boolean): Promise<ServiceResult<GoalMilestone>> {
    return this.write(() => this.#repository.setMilestoneDone(id, done, this.now()));
  }

  removeMilestone(id: GoalMilestoneId): Promise<ServiceResult<void>> {
    return this.write(() => this.#repository.removeMilestone(id));
  }

  async purgeRemoved(): Promise<number> {
    const purged = await this.#repository.purgeRemoved(this.now());
    if (purged > 0) this.changed();
    return purged;
  }
}
