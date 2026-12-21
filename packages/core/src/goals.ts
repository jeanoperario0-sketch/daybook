import type { EntityId } from './id';
import type { LocalDate } from './local-date';
import { daysBetween } from './recurrence';

export type GoalId = EntityId<'goal'>;
export type GoalMilestoneId = EntityId<'goal-milestone'>;
export type GoalUpdateId = EntityId<'goal-update'>;

export const GOAL_TITLE_MAX = 120;
export const GOAL_DESCRIPTION_MAX = 5_000;
export const GOAL_UNIT_MAX = 20;
export const MILESTONE_TITLE_MAX = 120;
export const GOAL_NOTE_MAX = 500;
/** Measured values are integers in thousandths, like grocery quantities. */
export const GOAL_VALUE_MAX_MILLI = 1_000_000_000_000;

/**
 * - `measurable`: a number moves from a start value toward a target (it may go down, as when
 *   paying off a debt). Progress is how far along that line the latest value is.
 * - `milestones`: no number. Progress is the share of milestones done.
 */
export type GoalKind = 'measurable' | 'milestones';

export interface GoalMeasure {
  readonly unit: string;
  readonly startMilli: number;
  readonly targetMilli: number;
}

export interface GoalContent {
  readonly title: string;
  readonly description: string;
  readonly kind: GoalKind;
  readonly startDate: LocalDate;
  readonly targetDate: LocalDate | null;
  /** Present exactly when `kind` is `measurable`. */
  readonly measure: GoalMeasure | null;
}

export type GoalStatus = 'active' | 'completed';

export interface Goal extends GoalContent {
  readonly id: GoalId;
  /** The latest recorded value, or null before the first update. */
  readonly currentMilli: number | null;
  readonly status: GoalStatus;
  readonly completedAt: string | null;
  readonly archivedAt: string | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface GoalMilestone {
  readonly id: GoalMilestoneId;
  readonly goalId: GoalId;
  readonly title: string;
  readonly dueDate: LocalDate | null;
  readonly completedAt: string | null;
  readonly sortOrder: number;
}

/** One recorded value of a measurable goal. Updates are kept, so the history can be read back. */
export interface GoalUpdate {
  readonly id: GoalUpdateId;
  readonly goalId: GoalId;
  readonly date: LocalDate;
  readonly valueMilli: number;
  readonly note: string;
  readonly createdAt: string;
}

export const goalProblem = (content: GoalContent): string | null => {
  if (!content.title.trim()) return 'Give the goal a title.';
  if (content.title.trim().length > GOAL_TITLE_MAX) {
    return `Keep the title under ${GOAL_TITLE_MAX} characters.`;
  }
  if (content.description.length > GOAL_DESCRIPTION_MAX) return 'The description is too long.';
  if (content.targetDate !== null && content.targetDate < content.startDate) {
    return 'The target date must be on or after the start date.';
  }
  if (content.kind === 'measurable') {
    const measure = content.measure;
    if (!measure) return 'Enter where you start and where you want to get.';
    if (measure.unit.trim().length > GOAL_UNIT_MAX) {
      return `Keep the unit under ${GOAL_UNIT_MAX} characters.`;
    }
    const valid = (value: number) =>
      Number.isSafeInteger(value) && value >= 0 && value <= GOAL_VALUE_MAX_MILLI;
    if (!valid(measure.startMilli) || !valid(measure.targetMilli)) {
      return 'Enter numbers of zero or more.';
    }
    if (measure.startMilli === measure.targetMilli) {
      return 'The target must differ from the starting value.';
    }
  } else if (content.measure !== null) {
    return 'Only a measurable goal has numbers.';
  }
  return null;
};

export interface GoalProgress {
  /** Basis points, 0 to 10000. */
  readonly fraction: number;
  /** For measurable goals: the value progress is read from. */
  readonly valueMilli: number | null;
  readonly milestonesDone: number;
  readonly milestonesTotal: number;
}

/**
 * Progress of a goal. A completed goal is complete. A measurable goal is read
 * from its latest value along the line from start to target, clamped to
 * 0–100 % (overshooting counts as reached; moving the wrong way counts as
 * none). A milestone goal is the share of milestones done; with none yet, 0.
 */
export const goalProgress = (
  goal: Pick<Goal, 'kind' | 'measure' | 'currentMilli' | 'status'>,
  milestones: readonly Pick<GoalMilestone, 'completedAt'>[],
): GoalProgress => {
  const milestonesDone = milestones.filter((m) => m.completedAt !== null).length;
  const milestonesTotal = milestones.length;
  let fraction = 0;
  let valueMilli: number | null = null;
  if (goal.kind === 'measurable' && goal.measure) {
    const { startMilli, targetMilli } = goal.measure;
    valueMilli = goal.currentMilli ?? startMilli;
    const span = targetMilli - startMilli;
    const ratio = (valueMilli - startMilli) / span;
    fraction = Math.round(Math.min(1, Math.max(0, ratio)) * 10_000);
  } else if (milestonesTotal > 0) {
    fraction = Math.round((milestonesDone / milestonesTotal) * 10_000);
  }
  if (goal.status === 'completed') fraction = 10_000;
  return { fraction, valueMilli, milestonesDone, milestonesTotal };
};

/** True when a measurable goal's latest value has reached its target. */
export const targetReached = (goal: Pick<Goal, 'kind' | 'measure' | 'currentMilli'>) => {
  if (goal.kind !== 'measurable' || !goal.measure || goal.currentMilli === null) return false;
  const { startMilli, targetMilli } = goal.measure;
  return targetMilli > startMilli
    ? goal.currentMilli >= targetMilli
    : goal.currentMilli <= targetMilli;
};

/**
 * Share of the time from start date to target date that has passed by
 * `today`, in basis points, or null without a target date. Shown beside
 * progress as the pace a steady path would be at.
 */
export const timeElapsed = (
  goal: Pick<GoalContent, 'startDate' | 'targetDate'>,
  today: LocalDate,
): number | null => {
  if (!goal.targetDate) return null;
  const total = daysBetween(goal.startDate, goal.targetDate);
  if (total <= 0) return today >= goal.targetDate ? 10_000 : 0;
  const passed = Math.min(total, Math.max(0, daysBetween(goal.startDate, today)));
  return Math.round((passed / total) * 10_000);
};
