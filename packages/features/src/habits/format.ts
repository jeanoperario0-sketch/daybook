import type { HabitSummary } from '@daybook/application';
import type { HabitSchedule } from '@daybook/core';
import { plural } from '../shared/styles';

const weekdayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const weekdayNarrow = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' });

/** ISO weekday (1 Monday … 7 Sunday) as a date in a week that starts on Monday 1 January 2024. */
const isoDay = (weekday: number) => new Date(2024, 0, weekday, 12);

export const weekdayName = (weekday: number) => weekdayShort.format(isoDay(weekday));
export const weekdayInitial = (weekday: number) => weekdayNarrow.format(isoDay(weekday));

/** "Every day", "Weekdays", "Mon, Wed, Fri", "3 times a week", "Every 2 days". */
export const describeSchedule = (schedule: HabitSchedule): string => {
  switch (schedule.kind) {
    case 'days': {
      const days = [...schedule.weekdays].sort((a, b) => a - b);
      const key = days.join('');
      if (key === '1234567') return 'Every day';
      if (key === '12345') return 'Weekdays';
      if (key === '67') return 'Weekends';
      return days.map(weekdayName).join(', ');
    }
    case 'per-week':
      return schedule.times === 1
        ? 'Once a week'
        : schedule.times === 7
          ? '7 times a week'
          : `${schedule.times} times a week`;
    case 'interval':
      return schedule.every === 1 ? 'Every day' : `Every ${schedule.every} days`;
  }
};

/** "5 in a row", "3 weeks in a row", "No streak yet". */
export const describeStreak = (count: number, unit: 'occurrences' | 'weeks') => {
  if (count === 0) return 'No streak';
  return unit === 'weeks' ? `${plural(count, 'week', 'weeks')} in a row` : `${count} in a row`;
};

/** Still to do today: a due day not ticked, or a per-week habit short of its target. */
export const stillToDo = (summary: HabitSummary) =>
  summary.today === 'due' ||
  (summary.weekStatus !== null &&
    summary.today === 'open' &&
    summary.weekStatus.done < summary.weekStatus.target);
