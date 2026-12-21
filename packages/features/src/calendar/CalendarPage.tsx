import {
  addDays,
  datesBetween,
  MOOD_LABELS,
  parseLocalDate,
  type CalendarEvent,
  type LocalDate,
} from '@daybook/core';
import { Button, cn } from '@daybook/ui';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import {
  addMonths,
  dayMonth,
  daysInMonth,
  fromLocalDate,
  monthEnd,
  monthKey,
  monthStart,
  monthYear,
  parseMonthKey,
  today as todayDate,
} from '../journal/dates';
import { ErrorState } from '../shared/states';
import { MoodGlyph } from '../shared/tracking-visuals';
import {
  useEvents,
  useGoals,
  useGroceries,
  useHabits,
  useJournal,
  useLiveQuery,
  useMoods,
  useTodos,
} from '../shared/use-journal-query';
import { DayAgenda } from './DayAgenda';
import { EventSheet, type EventTarget } from './EventSheet';
import { calendarModule } from './module';
import { eventTimeText, placeRecords, type CalendarView } from './records';
import { TimeGrid } from './TimeGrid';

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
const dayHeading = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const agendaDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric' });

const VIEWS: { view: CalendarView; label: string }[] = [
  { view: 'month', label: 'Month' },
  { view: 'week', label: 'Week' },
  { view: 'day', label: 'Day' },
];

const startOfWeek = (date: LocalDate, weekStart: number) => {
  const weekday = fromLocalDate(date).getDay() || 7;
  return addDays(date, -((weekday - weekStart + 7) % 7));
};

/**
 * `/calendar`: month, week and day views of everything dated. Events are the
 * calendar's own records; journal entries, tasks, moods, habits, milestones
 * and shopping are read from their modules and linked, never copied.
 * `?view=month|week|day&date=YYYY-MM-DD` (and `month=YYYY-MM` for the month shown).
 */
export default function CalendarPage() {
  const [params, setParams] = useSearchParams();
  const today = todayDate();
  const view: CalendarView =
    params.get('view') === 'week' ? 'week' : params.get('view') === 'day' ? 'day' : 'month';
  const selected = parseLocalDate(params.get('date') ?? '') ?? today;
  const month = parseMonthKey(params.get('month')) ?? monthStart(selected);
  const weekStart = firstDayOfWeek();
  const grid = useRef<HTMLDivElement>(null);
  const focusAfterMove = useRef(false);
  const [sheet, setSheet] = useState<EventTarget | null>(null);

  const from =
    view === 'month' ? month : view === 'week' ? startOfWeek(selected, weekStart) : selected;
  const to = view === 'month' ? monthEnd(month) : view === 'week' ? addDays(from, 6) : selected;

  const events = useEvents();
  const journal = useJournal();
  const todos = useTodos();
  const groceries = useGroceries();
  const moods = useMoods();
  const habits = useHabits();
  const goals = useGoals();
  const sources = useLiveQuery(
    [events, journal, todos, groceries, moods, habits, goals],
    async () => {
      const [eventList, activity, calendar, lists, moodList, habitLogs, goalList] =
        await Promise.all([
          events.range(from, to),
          journal.activity(from, to),
          todos.calendar(from, to),
          groceries.listPlanned(from, to),
          moods.range(from, to),
          habits.logs(from, to),
          goals.list(false),
        ]);
      return {
        activity,
        placed: placeRecords(from, to, {
          events: eventList,
          tasks: calendar.tasks,
          completions: calendar.completions,
          lists,
          moods: moodList,
          habitLogs,
          goals: goalList,
        }),
      };
    },
    [from, to],
  );
  const habitSummaries = useLiveQuery([habits], () => habits.summaries(false), [today]);
  const placed =
    sources.data?.placed ??
    placeRecords(from, to, {
      events: [],
      tasks: [],
      completions: [],
      lists: [],
      moods: [],
      habitLogs: [],
      goals: [],
    });
  const counts = new Map((sources.data?.activity ?? []).map((day) => [day.date, day.count]));

  const navigate = (next: Record<string, string>) => setParams(next, { replace: true });
  const select = (date: LocalDate, moveFocus = false) => {
    focusAfterMove.current = moveFocus;
    navigate(view === 'month' ? { month: monthKey(date), date } : { view, date });
  };
  const showView = (next: CalendarView) =>
    navigate(next === 'month' ? { date: selected } : { view: next, date: selected });
  const step = (direction: 1 | -1) => {
    if (view === 'month')
      navigate({ month: monthKey(addMonths(month, direction)), date: selected });
    else navigate({ view, date: addDays(selected, direction * (view === 'week' ? 7 : 1)) });
  };
  const openDay = (date: LocalDate) => navigate({ view: 'day', date });
  const editEvent = (event: CalendarEvent) => setSheet({ kind: 'edit', event });
  const newEvent = (date: LocalDate, hour?: number) => setSheet({ kind: 'new', date, hour });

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
    select(addDays(selected, delta), true);
  };

  const title =
    view === 'month'
      ? monthYear.format(fromLocalDate(month))
      : view === 'week'
        ? `${dayMonth.format(fromLocalDate(from))} – ${dayMonth.format(fromLocalDate(to))}`
        : dayHeading.format(fromLocalDate(selected));
  const showingToday =
    view === 'month'
      ? monthKey(month) === monthKey(today) && selected === today
      : from <= today && to >= today && selected === today;
  const stepNoun = view === 'month' ? 'month' : view === 'week' ? 'week' : 'day';

  const first = fromLocalDate(month);
  const leading = (first.getDay() - (weekStart % 7) + 7) % 7;
  const days = daysInMonth(month);
  // 2024-01-01 was a Monday.
  const weekdays = Array.from({ length: 7 }, (_, index) =>
    weekdayShortFormat.format(new Date(2024, 0, ((weekStart - 1 + index) % 7) + 1, 12)),
  );
  const focusable = monthKey(selected) === monthKey(month) ? selected : month;
  const loading = sources.status === 'loading';

  const agenda = (
    <DayAgenda
      date={selected}
      today={today}
      placed={placed}
      loading={loading}
      habits={habitSummaries.data}
      onEditEvent={editEvent}
      onNewEvent={(date) => newEvent(date)}
    />
  );

  return (
    <div className="w-full max-w-6xl">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl leading-tight md:text-5xl">
            {calendarModule.title}
          </h1>
          <p className="mt-3 max-w-prose text-lg text-muted-foreground">
            Your events, journal, tasks, moods and habits, day by day.
          </p>
        </div>
        <Button onClick={() => newEvent(selected)}>
          <Plus aria-hidden /> New event
        </Button>
      </header>

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Calendar view" className="flex rounded-lg border p-0.5">
          {VIEWS.map((option) => (
            <button
              key={option.view}
              type="button"
              role="radio"
              aria-checked={view === option.view}
              onClick={() => showView(option.view)}
              className={cn(
                'rounded-md px-3 py-1.5 font-mono text-xs tracking-wider uppercase transition-colors hover:bg-accent',
                view === option.view && 'bg-foreground text-background hover:bg-foreground',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <h2
          id="calendar-range"
          className="order-last w-full min-w-0 font-display text-xl sm:order-none sm:mr-auto sm:w-auto sm:px-2 sm:text-2xl"
          aria-live="polite"
        >
          {title}
        </h2>
        <div className="ml-auto flex items-center gap-1 sm:ml-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => step(-1)}
            aria-label={`Previous ${stepNoun}`}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(view === 'month' ? { date: today } : { view, date: today })}
            disabled={showingToday}
          >
            Today
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => step(1)}
            aria-label={`Next ${stepNoun}`}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
      </div>

      {sources.status === 'error' && (
        <div className="mb-4">
          <ErrorState
            message="Some of this calendar could not be loaded."
            onRetry={sources.retry}
          />
        </div>
      )}

      {view === 'month' && (
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-14">
          <section aria-labelledby="calendar-range" aria-busy={loading}>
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
                const date =
                  `${monthKey(month)}-${String(index + 1).padStart(2, '0')}` as LocalDate;
                const count = counts.get(date) ?? 0;
                const tasksDue = placed.due.get(date)?.length ?? 0;
                const listsPlanned = placed.shopping.get(date)?.length ?? 0;
                const eventCount = placed.events.get(date)?.length ?? 0;
                const mood = placed.moods.get(date);
                const extra = [
                  eventCount ? (eventCount === 1 ? '1 event' : `${eventCount} events`) : null,
                  tasksDue ? (tasksDue === 1 ? '1 task due' : `${tasksDue} tasks due`) : null,
                  listsPlanned
                    ? listsPlanned === 1
                      ? '1 shopping list'
                      : `${listsPlanned} shopping lists`
                    : null,
                  mood ? `mood ${MOOD_LABELS[mood.mood]}` : null,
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
                    onDoubleClick={() => openDay(date)}
                    className={cn(
                      'relative flex aspect-square flex-col items-center justify-center rounded-lg border border-transparent font-mono text-sm transition-colors hover:bg-accent sm:aspect-[4/3]',
                      isToday && 'border-border font-bold',
                      isSelected && 'border-primary bg-primary/10 hover:bg-primary/15',
                    )}
                  >
                    {/* Above the number on small screens, in the corner on larger ones. */}
                    <span
                      aria-hidden
                      className="mb-0.5 flex h-2 items-center sm:absolute sm:top-1.5 sm:right-1.5 sm:mb-0 sm:h-2.5"
                    >
                      {mood && (
                        <MoodGlyph
                          level={mood.mood}
                          className={cn('h-full text-foreground/70', isSelected && 'text-primary')}
                        />
                      )}
                    </span>
                    {index + 1}
                    <span aria-hidden className="mt-1 flex h-1.5 items-center gap-0.5">
                      {eventCount > 0 && (
                        <span
                          className={cn(
                            'mr-0.5 h-1 w-2.5 rounded-full bg-foreground',
                            isSelected && 'bg-primary',
                          )}
                        />
                      )}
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
                <span className="h-1 w-2.5 rounded-full bg-foreground" /> Event
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-foreground/70" /> Journal entry
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-[1px] border border-foreground/80" /> Task due
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rotate-45 bg-foreground/70" /> Shopping
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MoodGlyph level={4} className="h-2.5" /> Mood
              </span>
            </p>
          </section>
          {agenda}
        </div>
      )}

      {view === 'week' && (
        <div className="grid gap-10">
          <div className="hidden md:block" aria-busy={loading}>
            <TimeGrid
              days={datesBetween(from, to)}
              placed={placed}
              today={today}
              onEdit={editEvent}
              onNew={newEvent}
              onPickDay={openDay}
            />
          </div>
          <ul
            className="divide-y border-y md:hidden"
            aria-label={`Week of ${title}`}
            aria-busy={loading}
          >
            {datesBetween(from, to).map((date) => {
              const dayEvents = placed.events.get(date) ?? [];
              const mood = placed.moods.get(date);
              const tasksDue = placed.due.get(date)?.length ?? 0;
              const entries = counts.get(date) ?? 0;
              return (
                <li key={date} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 py-3">
                  <button
                    type="button"
                    onClick={() => openDay(date)}
                    aria-label={`Open ${dayHeading.format(fromLocalDate(date))}`}
                    aria-current={date === today ? 'date' : undefined}
                    className={cn(
                      'self-start rounded-md text-left font-mono text-sm hover:underline',
                      date === today && 'font-bold text-primary',
                    )}
                  >
                    {agendaDay.format(fromLocalDate(date))}
                  </button>
                  <div className="min-w-0">
                    {dayEvents.map((event) => (
                      <button
                        key={event.id}
                        type="button"
                        onClick={() => editEvent(event)}
                        className="flex w-full items-baseline gap-2 py-0.5 text-left"
                      >
                        <span className="w-20 shrink-0 font-mono text-[0.6875rem] text-muted-foreground">
                          {eventTimeText(event, date)}
                        </span>
                        <span className="truncate font-bold">{event.title}</span>
                      </button>
                    ))}
                    <p className="flex flex-wrap items-center gap-x-3 font-mono text-xs text-muted-foreground">
                      {dayEvents.length === 0 && <span>No events</span>}
                      {mood && (
                        <span className="inline-flex items-center gap-1">
                          <MoodGlyph level={mood.mood} className="h-2.5" /> {MOOD_LABELS[mood.mood]}
                        </span>
                      )}
                      {tasksDue > 0 && (
                        <span>{tasksDue === 1 ? '1 task' : `${tasksDue} tasks`}</span>
                      )}
                      {entries > 0 && (
                        <span>{entries === 1 ? '1 entry' : `${entries} entries`}</span>
                      )}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="max-w-xl">{agenda}</div>
        </div>
      )}

      {view === 'day' && (
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-14">
          <div aria-busy={loading}>
            <TimeGrid
              days={[selected]}
              placed={placed}
              today={today}
              onEdit={editEvent}
              onNew={newEvent}
            />
          </div>
          {agenda}
        </div>
      )}

      <EventSheet target={sheet} onClose={() => setSheet(null)} />
    </div>
  );
}
