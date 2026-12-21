import { parseLocalDate, toLocalDate, type LocalDate } from '@daybook/core';
import { Button, cn } from '@daybook/ui';
import { ChevronLeft, ChevronRight, PenLine } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  addMonths,
  dayMonth,
  daysInMonth,
  formatLong,
  fromLocalDate,
  monthEnd,
  monthKey,
  monthStart,
  monthYear,
  parseMonthKey,
  today as todayDate,
} from '../journal/dates';
import { EntryList } from '../journal/EntryList';
import { EmptyState, ErrorState, LoadingLines } from '../shared/states';
import { useJournalQuery } from '../shared/use-journal-query';
import { calendarModule } from './module';

/** First day of the week for the device's locale (1 = Monday … 7 = Sunday). */
const firstDayOfWeek = (): number => {
  try {
    const locale = new Intl.Locale(navigator.language) as Intl.Locale & {
      weekInfo?: { firstDay: number };
      getWeekInfo?: () => { firstDay: number };
    };
    return locale.getWeekInfo?.().firstDay ?? locale.weekInfo?.firstDay ?? 1;
  } catch {
    return 1;
  }
};

const weekdayShortFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

const shiftDays = (date: LocalDate, days: number): LocalDate => {
  const d = fromLocalDate(date);
  return toLocalDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12));
};

/**
 * `/calendar`: a month of days. The calendar has no journal records of its
 * own: it reads entry counts and entries straight from the journal.
 */
export default function CalendarPage() {
  const [params, setParams] = useSearchParams();
  const today = todayDate();
  const selected = parseLocalDate(params.get('date') ?? '') ?? today;
  const month = parseMonthKey(params.get('month')) ?? monthStart(selected);
  const grid = useRef<HTMLDivElement>(null);
  const focusAfterMove = useRef(false);

  const activity = useJournalQuery((journal) => journal.activity(month, monthEnd(month)), [month]);
  const entries = useJournalQuery(
    (journal) => journal.search({ from: selected, to: selected, sort: 'oldest' }),
    [selected],
  );
  const counts = new Map((activity.data ?? []).map((day) => [day.date, day.count]));

  const select = (date: LocalDate, moveFocus = false) => {
    focusAfterMove.current = moveFocus;
    setParams({ month: monthKey(date), date }, { replace: true });
  };
  const showMonth = (next: LocalDate) =>
    setParams({ month: monthKey(next), date: selected }, { replace: true });

  useEffect(() => {
    if (!focusAfterMove.current) return;
    focusAfterMove.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-date="${selected}"]`)?.focus();
  }, [selected]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    const delta = moves[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    select(shiftDays(selected, delta), true);
  };

  const weekStart = firstDayOfWeek();
  const first = fromLocalDate(month);
  const leading = (first.getDay() - (weekStart % 7) + 7) % 7;
  const days = daysInMonth(month);
  // 2024-01-01 was a Monday.
  const weekdays = Array.from({ length: 7 }, (_, index) =>
    weekdayShortFormat.format(new Date(2024, 0, ((weekStart - 1 + index) % 7) + 1, 12)),
  );
  const focusable = monthKey(selected) === monthKey(month) ? selected : month;

  return (
    <div className="w-full max-w-6xl">
      <header className="mb-8">
        <h1 className="font-display text-4xl leading-tight md:text-5xl">{calendarModule.title}</h1>
        <p className="mt-3 max-w-prose text-lg text-muted-foreground">
          The days you wrote in your journal, month by month.
        </p>
      </header>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-14">
        <section aria-labelledby="calendar-month">
          <div className="mb-4 flex items-center gap-2">
            <h2 id="calendar-month" className="mr-auto font-display text-2xl" aria-live="polite">
              {monthYear.format(first)}
            </h2>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => showMonth(addMonths(month, -1))}
              aria-label="Previous month"
            >
              <ChevronLeft aria-hidden />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => select(today)}
              disabled={selected === today && monthKey(month) === monthKey(today)}
            >
              Today
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => showMonth(addMonths(month, 1))}
              aria-label="Next month"
            >
              <ChevronRight aria-hidden />
            </Button>
          </div>

          {activity.status === 'error' && (
            <ErrorState
              message="Journal activity for this month could not be loaded."
              onRetry={activity.retry}
            />
          )}

          <div className="grid grid-cols-7 gap-1 text-center" aria-hidden>
            {weekdays.map((day) => (
              <span
                key={day}
                className="pb-2 font-mono text-[0.6875rem] tracking-widest text-muted-foreground uppercase"
              >
                {day}
              </span>
            ))}
          </div>
          <div
            ref={grid}
            role="group"
            aria-label={`Days in ${monthYear.format(first)}. Use the arrow keys to move between days.`}
            onKeyDown={onKeyDown}
            className="grid grid-cols-7 gap-1"
          >
            {Array.from({ length: leading }, (_, index) => (
              <span key={`blank${index}`} aria-hidden />
            ))}
            {Array.from({ length: days }, (_, index) => {
              const date = `${monthKey(month)}-${String(index + 1).padStart(2, '0')}` as LocalDate;
              const count = counts.get(date) ?? 0;
              const isSelected = date === selected;
              const isToday = date === today;
              return (
                <button
                  key={date}
                  type="button"
                  data-date={date}
                  tabIndex={date === focusable ? 0 : -1}
                  aria-pressed={isSelected}
                  aria-current={isToday ? 'date' : undefined}
                  aria-label={`${dayMonth.format(fromLocalDate(date))}${
                    count === 0
                      ? ''
                      : count === 1
                        ? ', 1 journal entry'
                        : `, ${count} journal entries`
                  }`}
                  onClick={() => select(date)}
                  className={cn(
                    'relative flex aspect-square flex-col items-center justify-center rounded-lg border border-transparent font-mono text-sm transition-colors hover:bg-accent sm:aspect-[4/3]',
                    isToday && 'border-border font-bold',
                    isSelected && 'border-primary bg-primary/10 hover:bg-primary/15',
                  )}
                >
                  {index + 1}
                  <span aria-hidden className="mt-1 flex h-1.5 gap-0.5">
                    {Array.from({ length: Math.min(count, 3) }, (_, dot) => (
                      <span
                        key={dot}
                        className={cn(
                          'size-1.5 rounded-full bg-foreground/70',
                          isSelected && 'bg-primary',
                        )}
                      />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="calendar-day" aria-busy={entries.status === 'loading'}>
          <p className="font-mono text-xs tracking-widest text-primary uppercase">Journal</p>
          <h2 id="calendar-day" className="mt-1 font-display text-2xl leading-tight">
            {formatLong(selected)}
          </h2>
          <div className="mt-4">
            {entries.status === 'error' ? (
              <ErrorState
                message="Entries for this day could not be loaded."
                onRetry={entries.retry}
              />
            ) : !entries.data ? (
              <LoadingLines lines={2} />
            ) : entries.data.entries.length === 0 ? (
              <EmptyState title="No entries on this day." />
            ) : (
              <EntryList
                entries={entries.data.entries}
                label={`Entries for ${formatLong(selected)}`}
                compact
              />
            )}
          </div>
          <Button asChild variant="outline" className="mt-4">
            <Link to={`/journal/new?date=${selected}`}>
              <PenLine aria-hidden /> Write an entry for this day
            </Link>
          </Button>
        </section>
      </div>
    </div>
  );
}
