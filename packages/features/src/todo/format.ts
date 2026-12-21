import {
  daysBetween,
  type LocalDate,
  type RepeatUnit,
  type TaskPriority,
  type TaskRepeat,
  type TaskStatus,
} from '@daybook/core';
import { fromLocalDate } from '../journal/dates';

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  0: 'None',
  1: 'Low',
  2: 'Medium',
  3: 'High',
};

export const STATUS_LABELS: Record<TaskStatus, string> = {
  pending: 'Pending',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const UNIT_WORDS: Record<RepeatUnit, [string, string]> = {
  day: ['day', 'days'],
  week: ['week', 'weeks'],
  month: ['month', 'months'],
  year: ['year', 'years'],
};

export const unitWord = (unit: RepeatUnit, count: number) => UNIT_WORDS[unit][count === 1 ? 0 : 1];

const shortDate = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const shortDateYear = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

export const formatShort = (date: LocalDate, today?: LocalDate) =>
  (today && date.slice(0, 4) !== today.slice(0, 4) ? shortDateYear : shortDate).format(
    fromLocalDate(date),
  );

/** "Every day", "Every 2 weeks until 31 Mar 2027". */
export const describeRepeat = (repeat: TaskRepeat) => {
  const every =
    repeat.interval === 1
      ? `Every ${unitWord(repeat.unit, 1)}`
      : `Every ${repeat.interval} ${unitWord(repeat.unit, repeat.interval)}`;
  return repeat.until ? `${every} until ${formatShort(repeat.until)}` : every;
};

export type DueTone = 'overdue' | 'today' | 'soon' | 'later' | 'none';

/** Words for a due date relative to today, and how urgent it reads. */
export const describeDue = (
  dueDate: LocalDate | null,
  today: LocalDate,
): { text: string; tone: DueTone } => {
  if (!dueDate) return { text: 'No due date', tone: 'none' };
  const days = daysBetween(today, dueDate);
  if (days < 0) {
    const late = -days;
    return {
      text: late === 1 ? 'Overdue since yesterday' : `Overdue by ${late} days`,
      tone: 'overdue',
    };
  }
  if (days === 0) return { text: 'Due today', tone: 'today' };
  if (days === 1) return { text: 'Due tomorrow', tone: 'soon' };
  if (days < 7) return { text: `Due in ${days} days`, tone: 'soon' };
  return { text: `Due ${formatShort(dueDate, today)}`, tone: 'later' };
};
