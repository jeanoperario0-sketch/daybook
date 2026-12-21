import {
  occurrencesBetween,
  parseLocalDate,
  toLocalDate,
  type GroceryListSummary,
  type LocalDate,
  type Task,
  type TaskCompletion,
} from '@daybook/core';
import { Button, cn } from '@daybook/ui';
import { ChevronLeft, ChevronRight, PenLine, Plus, Repeat } from 'lucide-react';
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
import { sectionLabel } from '../shared/styles';
import { useGroceryQuery, useJournalQuery, useTodoQuery } from '../shared/use-journal-query';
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

interface TaskMark {
  readonly task: Task;
  /** True for a later occurrence of a repeating task, worked out from its schedule. */
  readonly projected: boolean;
}

const push = <T,>(map: Map<LocalDate, T[]>, date: LocalDate, value: T) => {
  const list = map.get(date);
  if (list) list.push(value);
  else map.set(date, [value]);
};

/**
 * Where tasks, completions and planned shopping lists fall in a month. Later
 * occurrences of a repeating task are computed from its schedule, not stored.
 */
function placeRecords(
  from: LocalDate,
  to: LocalDate,
  tasks: readonly Task[],
  completions: readonly TaskCompletion[],
  lists: readonly GroceryListSummary[],
) {
  const due = new Map<LocalDate, TaskMark[]>();
  const done = new Map<LocalDate, TaskCompletion[]>();
  const shopping = new Map<LocalDate, GroceryListSummary[]>();
  for (const task of tasks) {
    if (!task.dueDate) continue;
    if (task.repeat && task.repeatAnchor) {
      const rule = { ...task.repeat, anchor: task.repeatAnchor };
      for (const date of occurrencesBetween(rule, task.dueDate, from, to)) {
        push(due, date, { task, projected: date !== task.dueDate });
      }
    } else if (task.dueDate >= from && task.dueDate <= to) {
      push(due, task.dueDate, { task, projected: false });
    }
  }
  for (const completion of completions) push(done, completion.completedOn, completion);
  for (const list of lists) if (list.plannedFor) push(shopping, list.plannedFor, list);
  return { due, done, shopping };
}

/**
 * `/calendar`: a month of days. The calendar has no records of its own: it
 * reads journal entries, tasks and planned shopping lists from their modules.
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
  const calendarTasks = useTodoQuery((todos) => todos.calendar(month, monthEnd(month)), [month]);
  const plannedLists = useGroceryQuery(
    (groceries) => groceries.listPlanned(month, monthEnd(month)),
    [month],
  );
  const placed = placeRecords(
    month,
    monthEnd(month),
    calendarTasks.data?.tasks ?? [],
    calendarTasks.data?.completions ?? [],
    plannedLists.data ?? [],
  );
  const dayTasks = placed.due.get(selected) ?? [];
  const dayDone = placed.done.get(selected) ?? [];
  const dayLists = placed.shopping.get(selected) ?? [];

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
          Your journal, tasks and shopping, day by day.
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
          {(calendarTasks.status === 'error' || plannedLists.status === 'error') && (
            <ErrorState
              message="Tasks or shopping lists for this month could not be loaded."
              onRetry={() => {
                calendarTasks.retry();
                plannedLists.retry();
              }}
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
              const tasksDue = placed.due.get(date)?.length ?? 0;
              const listsPlanned = placed.shopping.get(date)?.length ?? 0;
              const extra = [
                tasksDue ? (tasksDue === 1 ? '1 task due' : `${tasksDue} tasks due`) : null,
                listsPlanned
                  ? listsPlanned === 1
                    ? '1 shopping list'
                    : `${listsPlanned} shopping lists`
                  : null,
              ]
                .filter(Boolean)
                .map((text) => `, ${text}`)
                .join('');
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
                  }${extra}`}
                  onClick={() => select(date)}
                  className={cn(
                    'relative flex aspect-square flex-col items-center justify-center rounded-lg border border-transparent font-mono text-sm transition-colors hover:bg-accent sm:aspect-[4/3]',
                    isToday && 'border-border font-bold',
                    isSelected && 'border-primary bg-primary/10 hover:bg-primary/15',
                  )}
                >
                  {index + 1}
                  <span aria-hidden className="mt-1 flex h-1.5 items-center gap-0.5">
                    {Array.from({ length: Math.min(count, 3) }, (_, dot) => (
                      <span
                        key={dot}
                        className={cn(
                          'size-1.5 rounded-full bg-foreground/70',
                          isSelected && 'bg-primary',
                        )}
                      />
                    ))}
                    {tasksDue > 0 && (
                      <span
                        className={cn(
                          'ml-0.5 size-1.5 rounded-[1px] border border-foreground/80',
                          isSelected && 'border-primary',
                        )}
                      />
                    )}
                    {listsPlanned > 0 && (
                      <span
                        className={cn(
                          'ml-0.5 size-1.5 rotate-45 bg-foreground/70',
                          isSelected && 'bg-primary',
                        )}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          <p
            aria-hidden
            className="mt-4 flex flex-wrap gap-x-5 gap-y-1 font-mono text-xs text-muted-foreground"
          >
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-foreground/70" /> Journal entry
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-[1px] border border-foreground/80" /> Task due
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rotate-45 bg-foreground/70" /> Shopping
            </span>
          </p>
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

          <div className="mt-10" aria-busy={calendarTasks.status === 'loading'}>
            <h3 className={sectionLabel}>Tasks</h3>
            {dayTasks.length === 0 && dayDone.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">No tasks due on this day.</p>
            ) : (
              <ul
                className="mt-2 divide-y border-y"
                aria-label={`Tasks for ${formatLong(selected)}`}
              >
                {dayTasks.map(({ task, projected }) => (
                  <li key={`due-${task.id}`} className="flex items-baseline gap-3 py-2.5">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 translate-y-0.5 rounded-[2px] border-2 border-foreground/70"
                    />
                    <Link
                      to={`/todo/${task.id}`}
                      className="min-w-0 flex-1 truncate hover:underline"
                    >
                      {task.title}
                    </Link>
                    {projected ? (
                      <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
                        <Repeat className="size-3" aria-hidden /> Repeats
                      </span>
                    ) : (
                      <span className="font-mono text-xs text-muted-foreground">Due</span>
                    )}
                  </li>
                ))}
                {dayDone.map((completion) => (
                  <li key={`done-${completion.id}`} className="flex items-baseline gap-3 py-2.5">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 translate-y-0.5 rounded-[2px] bg-foreground/70"
                    />
                    <Link
                      to={`/todo/${completion.taskId}`}
                      className="min-w-0 flex-1 truncate text-muted-foreground line-through decoration-1 hover:underline"
                    >
                      {completion.taskTitle}
                    </Link>
                    <span className="font-mono text-xs text-muted-foreground">
                      {completion.outcome === 'skipped' ? 'Skipped' : 'Done'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Button asChild variant="outline" className="mt-4">
              <Link to={`/todo/new?date=${selected}`}>
                <Plus aria-hidden /> Add a task for this day
              </Link>
            </Button>
          </div>

          <div className="mt-10" aria-busy={plannedLists.status === 'loading'}>
            <h3 className={sectionLabel}>Groceries</h3>
            {dayLists.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                No shopping planned. Set a shopping day in a list's settings.
              </p>
            ) : (
              <ul
                className="mt-2 divide-y border-y"
                aria-label={`Shopping for ${formatLong(selected)}`}
              >
                {dayLists.map((list) => (
                  <li key={list.id} className="flex items-baseline gap-3 py-2.5">
                    <span aria-hidden className="size-2 shrink-0 rotate-45 bg-foreground/70" />
                    <Link
                      to={`/groceries/${list.id}`}
                      className="min-w-0 flex-1 truncate hover:underline"
                    >
                      {list.name}
                    </Link>
                    <span className="font-mono text-xs text-muted-foreground">
                      {list.purchasedCount}/{list.itemCount} bought
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
