import {
  daysBetween,
  goalProgress,
  timeElapsed,
  type Goal,
  type GoalMilestone,
  type LocalDate,
} from '@daybook/core';
import { fromLocalDate } from '../journal/dates';
import { plural } from '../shared/styles';
import { formatMilli, percent } from '../shared/tracking-format';

const dayMonthShort = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const dayMonthYear = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

export const shortDate = (date: LocalDate, today: LocalDate) =>
  date.slice(0, 4) === today.slice(0, 4)
    ? dayMonthShort.format(fromLocalDate(date))
    : dayMonthYear.format(fromLocalDate(date));

const withUnit = (milli: number, unit: string) =>
  unit ? `${formatMilli(milli)} ${unit}` : formatMilli(milli);

/** Progress in words: "42.5 of 100 km", "2 of 5 milestones", "Completed". */
export const progressWords = (goal: Goal, milestones: readonly GoalMilestone[]) => {
  const progress = goalProgress(goal, milestones);
  if (goal.kind === 'measurable' && goal.measure) {
    const { unit, startMilli, targetMilli } = goal.measure;
    const current = goal.currentMilli ?? startMilli;
    const from =
      startMilli === 0 || targetMilli > startMilli ? '' : ` (from ${withUnit(startMilli, unit)})`;
    return `${withUnit(current, unit)} of ${withUnit(targetMilli, unit)}${from}`;
  }
  return progress.milestonesTotal === 0
    ? 'No milestones yet'
    : `${progress.milestonesDone} of ${plural(progress.milestonesTotal, 'milestone', 'milestones')}`;
};

/** "By 1 Mar · 70 days left", "Due today", "12 days past the target date". */
export const targetWords = (goal: Pick<Goal, 'targetDate' | 'status'>, today: LocalDate) => {
  if (!goal.targetDate) return 'No target date';
  const left = daysBetween(today, goal.targetDate);
  const by = `By ${shortDate(goal.targetDate, today)}`;
  if (goal.status === 'completed') return by;
  if (left > 0) return `${by} · ${plural(left, 'day', 'days')} left`;
  if (left === 0) return 'Due today';
  return `${plural(-left, 'day', 'days')} past the target date`;
};

/** The accessible description of a goal's progress rule. */
export const ruleLabel = (goal: Goal, milestones: readonly GoalMilestone[], today: LocalDate) => {
  const progress = goalProgress(goal, milestones);
  const pace = goal.status === 'completed' ? null : timeElapsed(goal, today);
  return `${percent(progress.fraction)} done${pace === null ? '' : `, ${percent(pace)} of the time to the target date has passed`}`;
};
