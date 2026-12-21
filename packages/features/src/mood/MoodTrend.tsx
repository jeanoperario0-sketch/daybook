import { MOOD_LABELS, MOOD_LEVELS, type LocalDate, type MoodEntry } from '@daybook/core';
import { cn } from '@daybook/ui';
import { dayMonth, fromLocalDate } from '../journal/dates';

/**
 * Primary moods across a run of days: one ink point per logged day on a
 * five-level scale, joined only between consecutive days so a gap reads as
 * "not logged", never as a slope. Levels are named on the left. Hovering a
 * day shows its mood; the same data is in a table below for screen readers.
 */
export function MoodTrend({
  days,
  entries,
  today,
  label,
}: {
  days: readonly LocalDate[];
  entries: readonly MoodEntry[];
  today: LocalDate;
  label: string;
}) {
  const byDay = new Map(entries.map((entry) => [entry.date, entry]));
  const width = 100;
  const step = width / days.length;
  const x = (index: number) => step * index + step / 2;
  const y = (level: number) => ((5 - level) / 4) * 100;

  const segments: string[] = [];
  let run: string[] = [];
  days.forEach((date, index) => {
    const entry = byDay.get(date);
    if (entry) run.push(`${x(index)},${y(entry.mood)}`);
    if (!entry || index === days.length - 1) {
      if (run.length > 1) segments.push(run.join(' '));
      run = [];
    }
  });

  return (
    <figure>
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2 sm:grid-cols-[5.5rem_minmax(0,1fr)]">
        <div aria-hidden className="relative h-40">
          {MOOD_LEVELS.map((level) => (
            <span
              key={level}
              className="absolute right-0 -translate-y-1/2 font-mono text-[0.625rem] whitespace-nowrap text-muted-foreground sm:text-[0.6875rem]"
              style={{ top: `${y(level)}%` }}
            >
              {MOOD_LABELS[level]}
            </span>
          ))}
        </div>
        <div className="relative h-40">
          <svg
            aria-hidden
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 size-full overflow-visible text-foreground"
          >
            {MOOD_LEVELS.map((level) => (
              <line
                key={level}
                x1={0}
                x2={100}
                y1={y(level)}
                y2={y(level)}
                className="stroke-border"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {segments.map((points) => (
              <polyline
                key={points}
                points={points}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          <div
            className="absolute inset-0 grid"
            style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
          >
            {days.map((date) => {
              const entry = byDay.get(date);
              return (
                <div key={date} className="group relative">
                  {date === today && (
                    <span
                      aria-hidden
                      className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-primary/50"
                    />
                  )}
                  {entry && (
                    <span
                      aria-hidden
                      className="absolute left-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground ring-2 ring-background"
                      style={{ top: `${y(entry.mood)}%` }}
                    />
                  )}
                  <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md border bg-popover px-2 py-1 font-mono text-xs whitespace-nowrap text-popover-foreground shadow-sm group-hover:block">
                    {dayMonth.format(fromLocalDate(date))}:{' '}
                    {entry ? MOOD_LABELS[entry.mood] : 'not logged'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        <span />
        <div
          aria-hidden
          className="flex justify-between border-t pt-1 font-mono text-[0.625rem] text-muted-foreground"
        >
          <span>{dayMonth.format(fromLocalDate(days[0]!))}</span>
          <span>{dayMonth.format(fromLocalDate(days[days.length - 1]!))}</span>
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-mono text-xs text-muted-foreground">
          Show as a table
        </summary>
        <table className="mt-2 w-full text-left">
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr className="font-mono text-xs text-muted-foreground">
              <th className="py-1 font-normal">Day</th>
              <th className="py-1 font-normal">Mood</th>
            </tr>
          </thead>
          <tbody>
            {days
              .filter((date) => byDay.has(date))
              .map((date) => (
                <tr key={date} className={cn('border-t', date === today && 'font-bold')}>
                  <td className="py-1 font-mono">{dayMonth.format(fromLocalDate(date))}</td>
                  <td className="py-1">{MOOD_LABELS[byDay.get(date)!.mood]}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
