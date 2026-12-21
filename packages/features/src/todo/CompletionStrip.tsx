import { addDays, type LocalDate } from '@daybook/core';
import type { TaskDayCount } from '@daybook/repositories';
import { cn } from '@daybook/ui';
import { dayMonth, fromLocalDate } from '../journal/dates';

const weekdayNarrow = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' });

/**
 * Completions per day for the last `days` days: one ink bar a day on a shared
 * baseline. Today is marked with the ribbon underneath. A plain table carries
 * the same numbers for screen readers.
 */
export function CompletionStrip({
  counts,
  today,
  days = 14,
}: {
  counts: readonly TaskDayCount[];
  today: LocalDate;
  days?: number;
}) {
  const byDay = new Map(counts.map((c) => [c.date, c.count]));
  const series = Array.from({ length: days }, (_, index) => {
    const date = addDays(today, index - days + 1);
    return { date, count: byDay.get(date) ?? 0 };
  });
  const max = Math.max(1, ...series.map((d) => d.count));
  const label = (d: { date: LocalDate; count: number }) =>
    `${dayMonth.format(fromLocalDate(d.date))}: ${d.count === 1 ? '1 completed' : `${d.count} completed`}`;

  return (
    <figure>
      <div aria-hidden className="grid h-24 grid-cols-[repeat(14,minmax(0,1fr))] items-end gap-0.5">
        {series.map((d) => (
          <div key={d.date} className="group relative flex h-full items-end justify-center">
            {d.count > 0 ? (
              <div
                className="w-full max-w-3 rounded-t-[4px] bg-foreground/80 transition-colors group-hover:bg-foreground"
                style={{ height: `${Math.max(8, (d.count / max) * 100)}%` }}
              />
            ) : (
              <div className="h-0.5 w-full max-w-3 rounded-full bg-border" />
            )}
            <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md border bg-popover px-2 py-1 font-mono text-xs whitespace-nowrap text-popover-foreground shadow-sm group-hover:block">
              {label(d)}
            </div>
          </div>
        ))}
      </div>
      <div
        aria-hidden
        className="mt-1 grid grid-cols-[repeat(14,minmax(0,1fr))] gap-0.5 border-t pt-1 text-center font-mono text-[0.625rem] text-muted-foreground"
      >
        {series.map((d) => (
          <span
            key={d.date}
            className={cn(
              'pb-0.5',
              d.date === today && 'border-b-2 border-primary font-bold text-foreground',
            )}
          >
            {weekdayNarrow.format(fromLocalDate(d.date))}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>Tasks completed per day, last {days} days</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Completed</th>
          </tr>
        </thead>
        <tbody>
          {series.map((d) => (
            <tr key={d.date}>
              <td>{dayMonth.format(fromLocalDate(d.date))}</td>
              <td>{d.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
