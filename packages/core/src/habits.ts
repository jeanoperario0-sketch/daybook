import type { EntityId } from './id';
import { parseLocalDate, type LocalDate } from './local-date';
import { addDays, daysBetween, isoWeekday, startOfIsoWeek } from './recurrence';

export type HabitId = EntityId<'habit'>;

export const HABIT_NAME_MAX = 80;
export const HABIT_DESCRIPTION_MAX = 1_000;
export const HABIT_INTERVAL_MAX = 365;

/**
 * When a habit is due.
 * - `days`: on chosen ISO weekdays (1 Monday … 7 Sunday); every day is all seven.
 * - `per-week`: a number of times in each ISO week (Monday to Sunday), on any days.
 * - `interval`: every N days, counted from the start date.
 */
export type HabitSchedule =
  | { readonly kind: 'days'; readonly weekdays: readonly number[] }
  | { readonly kind: 'per-week'; readonly times: number }
  | { readonly kind: 'interval'; readonly every: number };

export interface HabitContent {
  readonly name: string;
  readonly description: string;
  readonly schedule: HabitSchedule;
  /** The first day the habit counts. Earlier days are never missed. */
  readonly startDate: LocalDate;
}

export interface Habit extends HabitContent {
  readonly id: HabitId;
  readonly archivedAt: string | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Days are local calendar dates, so a habit's history never moves when the time zone does. */
export type CompletionSet = ReadonlySet<LocalDate>;

export const EVERY_DAY: HabitSchedule = { kind: 'days', weekdays: [1, 2, 3, 4, 5, 6, 7] };

export const scheduleProblem = (schedule: HabitSchedule): string | null => {
  switch (schedule.kind) {
    case 'days': {
      const valid =
        schedule.weekdays.length > 0 &&
        schedule.weekdays.every((day) => Number.isInteger(day) && day >= 1 && day <= 7) &&
        new Set(schedule.weekdays).size === schedule.weekdays.length;
      return valid ? null : 'Choose at least one day of the week.';
    }
    case 'per-week':
      return Number.isInteger(schedule.times) && schedule.times >= 1 && schedule.times <= 7
        ? null
        : 'Choose from 1 to 7 times a week.';
    case 'interval':
      return Number.isInteger(schedule.every) &&
        schedule.every >= 1 &&
        schedule.every <= HABIT_INTERVAL_MAX
        ? null
        : `Repeat every 1 to ${HABIT_INTERVAL_MAX} days.`;
  }
};

export const habitProblem = (habit: HabitContent): string | null => {
  const name = habit.name.trim();
  if (!name) return 'Give the habit a name.';
  if (name.length > HABIT_NAME_MAX) return `Keep the name under ${HABIT_NAME_MAX} characters.`;
  if (habit.description.length > HABIT_DESCRIPTION_MAX) return 'The description is too long.';
  if (!parseLocalDate(habit.startDate)) return 'Choose a valid start date.';
  return scheduleProblem(habit.schedule);
};

/** True when the habit is due on that date. A per-week habit can be done on any day. */
export const isScheduled = (
  habit: Pick<HabitContent, 'schedule' | 'startDate'>,
  date: LocalDate,
) => {
  if (date < habit.startDate) return false;
  const { schedule } = habit;
  switch (schedule.kind) {
    case 'days':
      return schedule.weekdays.includes(isoWeekday(date));
    case 'per-week':
      return true;
    case 'interval':
      return daysBetween(habit.startDate, date) % schedule.every === 0;
  }
};

export type HabitDayState =
  /** Before the start date. */
  | 'not-started'
  /** Not a due day (and not done). */
  | 'off'
  | 'done'
  /** A due day in the past that was not done. */
  | 'missed'
  /** Due today and not done yet: still open, not missed. */
  | 'due'
  /** A due day after today. */
  | 'upcoming'
  /** A per-week habit's day that was not done: the week's count decides, not the day. */
  | 'open';

export const habitDayState = (
  habit: Pick<HabitContent, 'schedule' | 'startDate'>,
  done: CompletionSet,
  date: LocalDate,
  today: LocalDate,
): HabitDayState => {
  if (date < habit.startDate) return 'not-started';
  if (done.has(date)) return 'done';
  if (habit.schedule.kind === 'per-week') return 'open';
  if (!isScheduled(habit, date)) return 'off';
  if (date > today) return 'upcoming';
  return date === today ? 'due' : 'missed';
};

export interface HabitStreaks {
  /** Run of consecutive due occurrences (or, for per-week habits, weeks) completed up to today. */
  readonly current: number;
  readonly longest: number;
  readonly unit: 'occurrences' | 'weeks';
}

/** Target for one ISO week; the week the habit starts in asks only for the days left in it. */
const weekTarget = (
  habit: Pick<HabitContent, 'startDate'>,
  times: number,
  weekStart: LocalDate,
) => {
  const available = 7 - Math.max(0, daysBetween(weekStart, habit.startDate));
  return Math.min(times, available);
};

const doneInWeek = (done: CompletionSet, weekStart: LocalDate, from: LocalDate, to: LocalDate) => {
  let count = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const day = addDays(weekStart, offset);
    if (day >= from && day <= to && done.has(day)) count += 1;
  }
  return count;
};

/**
 * Streaks, counted in due occurrences: a missed due day ends a run, days that
 * are not due neither add nor break, and today does not break a run until it
 * is over. For per-week habits a run is weeks that met the target; the
 * current week counts once it is met and never breaks the run before it ends.
 */
export const habitStreaks = (
  habit: Pick<HabitContent, 'schedule' | 'startDate'>,
  done: CompletionSet,
  today: LocalDate,
): HabitStreaks => {
  let run = 0;
  let longest = 0;
  const { schedule } = habit;
  if (today < habit.startDate) {
    return { current: 0, longest: 0, unit: schedule.kind === 'per-week' ? 'weeks' : 'occurrences' };
  }
  if (schedule.kind === 'per-week') {
    const lastWeek = startOfIsoWeek(today);
    for (let week = startOfIsoWeek(habit.startDate); week <= lastWeek; week = addDays(week, 7)) {
      const met =
        doneInWeek(done, week, habit.startDate, today) >= weekTarget(habit, schedule.times, week);
      if (met) run += 1;
      else if (week !== lastWeek) run = 0;
      longest = Math.max(longest, run);
    }
    return { current: run, longest, unit: 'weeks' };
  }
  for (let day = habit.startDate; day <= today; day = addDays(day, 1)) {
    if (!isScheduled(habit, day)) continue;
    if (done.has(day)) run += 1;
    else if (day !== today) run = 0;
    longest = Math.max(longest, run);
  }
  return { current: run, longest, unit: 'occurrences' };
};

export interface HabitProgress {
  /** Due occurrences (or weeks) that have ended or are already done. */
  readonly due: number;
  readonly completed: number;
  /** Completed share in basis points (0–10000), or null when nothing was due yet. */
  readonly rate: number | null;
  readonly unit: 'occurrences' | 'weeks';
}

/**
 * Completion over a date range, clipped to the habit's start and to today.
 * Today counts only once done, so an open day never lowers the rate. For
 * per-week habits each ISO week that overlaps the range is one unit (so a
 * week that spans two months counts in both), and the current week counts
 * only once its target is met.
 */
export const habitProgress = (
  habit: Pick<HabitContent, 'schedule' | 'startDate'>,
  done: CompletionSet,
  from: LocalDate,
  to: LocalDate,
  today: LocalDate,
): HabitProgress => {
  const start = from > habit.startDate ? from : habit.startDate;
  const end = to < today ? to : today;
  let due = 0;
  let completed = 0;
  const { schedule } = habit;
  if (schedule.kind === 'per-week') {
    const currentWeek = startOfIsoWeek(today);
    for (let week = startOfIsoWeek(start); week <= end; week = addDays(week, 7)) {
      const met =
        doneInWeek(done, week, habit.startDate, today) >= weekTarget(habit, schedule.times, week);
      if (week === currentWeek && !met) continue;
      if (week > currentWeek) break;
      due += 1;
      if (met) completed += 1;
    }
    return {
      due,
      completed,
      rate: due ? Math.round((completed / due) * 10_000) : null,
      unit: 'weeks',
    };
  }
  for (let day = start; day <= end; day = addDays(day, 1)) {
    if (!isScheduled(habit, day)) continue;
    const isDone = done.has(day);
    if (day === today && !isDone) continue;
    due += 1;
    if (isDone) completed += 1;
  }
  return {
    due,
    completed,
    rate: due ? Math.round((completed / due) * 10_000) : null,
    unit: 'occurrences',
  };
};

/** This ISO week for a habit: how many times it is due in the whole week and how many are done. */
export const weekStatus = (
  habit: Pick<HabitContent, 'schedule' | 'startDate'>,
  done: CompletionSet,
  today: LocalDate,
): { readonly target: number; readonly done: number } => {
  const week = startOfIsoWeek(today);
  const days = Array.from({ length: 7 }, (_, offset) => addDays(week, offset)).filter(
    (day) => day >= habit.startDate,
  );
  const completed = days.filter((day) => done.has(day)).length;
  if (habit.schedule.kind === 'per-week') {
    return { target: weekTarget(habit, habit.schedule.times, week), done: completed };
  }
  const due = days.filter((day) => isScheduled(habit, day));
  return { target: due.length, done: due.filter((day) => done.has(day)).length };
};

/** True when the habit still asks for something today. */
export const isDueToday = (
  habit: Pick<HabitContent, 'schedule' | 'startDate'>,
  done: CompletionSet,
  today: LocalDate,
) => {
  if (done.has(today) || today < habit.startDate) return false;
  if (habit.schedule.kind !== 'per-week') return isScheduled(habit, today);
  const week = weekStatus(habit, done, today);
  return week.done < week.target;
};
