import type { LocalDate } from '@daybook/core';
import type { JournalDayActivity } from '@daybook/repositories';
import { cn } from '@daybook/ui';
import { Link } from 'react-router';
import { dayMonth, dayOfMonth, daysInMonth, fromLocalDate } from './dates';

interface ForeEdgeProps {
  /** Any day in the month to show. */
  month: LocalDate;
  activity: readonly JournalDayActivity[];
  today: LocalDate;
}

/**
 * A month as the fore-edge of a book: one page edge per day. Days with
 * writing stand up in ink, taller with more entries; today carries the
 * ribbon. Each day opens the calendar on that date.
 */
export function ForeEdge({ month, activity, today }: ForeEdgeProps) {
  const counts = new Map(activity.map((day) => [day.date, day.count]));
  const days = daysInMonth(month);
  return (
    <ol className="flex h-16 items-end gap-[3px]" aria-label="Entries per day">
      {Array.from({ length: days }, (_, index) => {
        const date = dayOfMonth(month, index + 1);
        const count = counts.get(date) ?? 0;
        const isToday = date === today;
        const label = `${dayMonth.format(fromLocalDate(date))}: ${
          count === 0 ? 'no entries' : count === 1 ? '1 entry' : `${count} entries`
        }`;
        return (
          <li key={date} className="relative flex h-full min-w-0 flex-1 flex-col justify-end">
            <Link
              to={`/calendar?date=${date}`}
              aria-label={label}
              title={label}
              className="flex h-full items-end rounded-[2px] focus-visible:outline-offset-1"
            >
              <span
                className={cn(
                  'block w-full rounded-t-[2px] transition-[height]',
                  count === 0 ? 'h-[14%] bg-border' : 'bg-foreground/80',
                  count === 1 && 'h-[55%]',
                  count === 2 && 'h-[78%]',
                  count >= 3 && 'h-full',
                  isToday && count === 0 && 'bg-primary/40',
                  isToday && count > 0 && 'bg-primary',
                )}
              />
            </Link>
            {isToday && (
              <span
                aria-hidden
                className="absolute -bottom-3 left-1/2 h-2.5 w-[5px] -translate-x-1/2 bg-primary ribbon-notch"
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
