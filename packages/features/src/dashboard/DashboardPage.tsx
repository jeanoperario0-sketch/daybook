import {
  addDays,
  compareEvents,
  dayOfYear,
  daysInYear,
  eventOnDay,
  goalProgress,
  MOOD_LABELS,
  timeElapsed,
  type LocalDate,
  type MoodLevel,
} from '@daybook/core';
import { Card, cn } from '@daybook/ui';
import { ArrowRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { eventTimeText } from '../calendar/records';
import { describeStreak, stillToDo } from '../habits/format';
import { HabitTick } from '../habits/HabitTick';
import { fromLocalDate, today as todayDate } from '../journal/dates';
import { progressWords, ruleLabel, shortDate } from '../goals/format';
import { featureModules } from '../registry';
import { InkArt } from '../shared/delight';
import { ErrorState, LoadingLines } from '../shared/states';
import { plural, sectionLabel } from '../shared/styles';
import { useToast } from '../shared/toaster';
import { percent } from '../shared/tracking-format';
import { MoodGlyph, MoodScale, ProgressRule } from '../shared/tracking-visuals';
import {
  useEvents,
  useGoals,
  useHabits,
  useJournal,
  useLiveQuery,
  useMoods,
  useTodos,
} from '../shared/use-journal-query';

const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
const dayMonth = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' });

function Panel({
  id,
  title,
  link,
  linkLabel,
  aside,
  children,
}: {
  id: string;
  title: string;
  link: string;
  linkLabel: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="rounded-xl border bg-card p-5">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id={id} className={sectionLabel}>
          {title}
        </h2>
        {aside}
      </div>
      {children}
      <Link
        to={link}
        className="mt-4 inline-flex items-center gap-1 text-sm font-bold hover:underline"
      >
        {linkLabel} <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </section>
  );
}

/** How far back "On this day" looks. */
const MEMORY_YEARS = 10;

/** The same day and month `years` years earlier; null for 29 February in a year without one. */
const sameDayYearsAgo = (today: LocalDate, years: number): LocalDate | null => {
  const [year, month, day] = today.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year - years, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return null;
  return date.toISOString().slice(0, 10) as LocalDate;
};

/**
 * Entries written on this date in earlier years, newest year first. Shown
 * only when there is something to remember, so a new daybook stays quiet.
 */
function OnThisDay({ today }: { today: LocalDate }) {
  const journal = useJournal();
  const memories = useLiveQuery(
    [journal],
    async () => {
      const found = [];
      for (let years = 1; years <= MEMORY_YEARS; years += 1) {
        const date = sameDayYearsAgo(today, years);
        if (!date) continue;
        const page = await journal.search({ from: date, to: date, status: 'saved', limit: 2 });
        for (const entry of page.entries) found.push({ years, entry });
      }
      return found.slice(0, 3);
    },
    [today],
  );
  if (!memories.data || memories.data.length === 0) return null;
  return (
    <section
      aria-labelledby="on-this-day"
      className="relative mb-10 overflow-hidden rounded-xl border bg-card p-5 pr-24 sm:pr-28"
    >
      <h2 id="on-this-day" className={sectionLabel}>
        On this day
      </h2>
      <ul className="mt-3 grid gap-4">
        {memories.data.map(({ years, entry }) => (
          <li key={entry.id}>
            <Link to={`/journal/${entry.id}`} className="group block">
              <span className="font-mono text-xs tracking-widest text-primary uppercase">
                {plural(years, 'year ago', 'years ago')}
              </span>
              <span className="mt-1 block font-display text-xl leading-snug group-hover:underline group-hover:decoration-primary group-hover:underline-offset-4">
                {entry.title || 'Untitled entry'}
              </span>
              {entry.excerpt && (
                <span className="mt-1 line-clamp-2 block text-sm text-muted-foreground">
                  {entry.excerpt}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
      <InkArt
        name="journal"
        className="absolute top-4 right-4 size-16 text-foreground/40 sm:size-20"
      />
    </section>
  );
}

function MoodPanel({ today }: { today: LocalDate }) {
  const moods = useMoods();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const entry = useLiveQuery([moods], () => moods.forDay(today).then((found) => found ?? null), [
    today,
  ]);
  const log = async (level: MoodLevel) => {
    if (busy) return;
    setBusy(true);
    const result = await moods.log(today, level, '', null);
    setBusy(false);
    toast({ message: result.ok ? `Logged “${MOOD_LABELS[level]}”.` : result.error.message });
  };
  return (
    <Panel
      id="dash-mood"
      title="Today’s mood"
      link="/mood"
      linkLabel={entry.data ? 'Notes and history' : 'Add a note'}
    >
      {entry.status === 'error' ? (
        <ErrorState message="Today’s mood could not be loaded." onRetry={entry.retry} />
      ) : entry.data === undefined ? (
        <LoadingLines lines={1} />
      ) : entry.data ? (
        <div>
          <p className="flex items-center gap-3">
            <MoodGlyph level={entry.data.mood} className="h-8 [&>span]:w-[6px]" />
            <span className="font-display text-3xl">{MOOD_LABELS[entry.data.mood]}</span>
          </p>
          {entry.data.note && (
            <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{entry.data.note}</p>
          )}
        </div>
      ) : (
        <div>
          <p className="mb-3 text-sm text-muted-foreground">How is today? One tap logs it.</p>
          <MoodScale
            value={null}
            onChange={(level) => void log(level)}
            label="Today’s mood"
            disabled={busy}
          />
        </div>
      )}
    </Panel>
  );
}

function HabitsPanel({ today }: { today: LocalDate }) {
  const habits = useHabits();
  const list = useLiveQuery([habits], () => habits.summaries(false), [today]);
  const items = (list.data ?? []).filter((summary) => summary.today !== 'not-started');
  const done = items.filter((summary) => summary.done.has(today)).length;
  const sorted = [...items].sort((a, b) => Number(stillToDo(b)) - Number(stillToDo(a)));
  return (
    <Panel
      id="dash-habits"
      title="Habits"
      link="/habits"
      linkLabel="All habits"
      aside={
        items.length > 0 && (
          <span className="font-mono text-xs text-muted-foreground">
            {done} of {items.length} done
          </span>
        )
      }
    >
      {list.status === 'error' ? (
        <ErrorState message="Habits could not be loaded." onRetry={list.retry} />
      ) : !list.data ? (
        <LoadingLines lines={2} />
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No habits in use yet.</p>
      ) : (
        <>
          <div
            role="img"
            aria-label={`${done} of ${plural(items.length, 'habit', 'habits')} done today`}
            className="mb-3 flex gap-0.5"
          >
            {items.map((summary, index) => (
              <span
                key={summary.habit.id}
                className={cn(
                  'h-1.5 flex-1 rounded-full',
                  index < done ? 'bg-foreground' : 'bg-muted',
                )}
              />
            ))}
          </div>
          <ul className="divide-y" aria-label="Habits today">
            {sorted.slice(0, 6).map((summary) => (
              <li key={summary.habit.id} className="flex items-center gap-3 py-1.5">
                <HabitTick summary={summary} today={today} />
                <Link
                  to={`/habits/${summary.habit.id}`}
                  className={cn(
                    'min-w-0 flex-1 truncate hover:underline',
                    !stillToDo(summary) && !summary.done.has(today) && 'text-muted-foreground',
                  )}
                >
                  {summary.habit.name}
                </Link>
                <span className="font-mono text-xs text-muted-foreground">
                  {describeStreak(summary.streak.current, summary.streak.unit)}
                </span>
              </li>
            ))}
          </ul>
          {sorted.length > 6 && (
            <p className="mt-1 font-mono text-xs text-muted-foreground">
              and {sorted.length - 6} more
            </p>
          )}
        </>
      )}
    </Panel>
  );
}

function CalendarPanel({ today }: { today: LocalDate }) {
  const events = useEvents();
  const todos = useTodos();
  const journal = useJournal();
  const data = useLiveQuery(
    [events, todos, journal],
    async () => {
      const [week, calendar, activity] = await Promise.all([
        events.range(today, addDays(today, 7)),
        todos.calendar(today, today),
        journal.activity(today, today),
      ]);
      return {
        todayEvents: week.filter((e) => eventOnDay(e, today)).sort(compareEvents),
        next: week.filter((e) => e.startDate > today).sort(compareEvents)[0],
        tasksDue: calendar.tasks.filter((task) => task.dueDate === today).length,
        entries: activity[0]?.count ?? 0,
      };
    },
    [today],
  );
  const summary = data.data;
  return (
    <Panel
      id="dash-calendar"
      title="Today on the calendar"
      link={`/calendar?view=day&date=${today}`}
      linkLabel="Open the day"
    >
      {data.status === 'error' ? (
        <ErrorState message="The calendar could not be loaded." onRetry={data.retry} />
      ) : !summary ? (
        <LoadingLines lines={2} />
      ) : (
        <>
          {summary.todayEvents.length === 0 ? (
            <p className="text-sm text-muted-foreground">No events today.</p>
          ) : (
            <ul className="divide-y border-y" aria-label="Events today">
              {summary.todayEvents.slice(0, 5).map((event) => (
                <li key={event.id} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 py-2">
                  <span className="font-mono text-xs">{eventTimeText(event, today)}</span>
                  <span className="truncate font-bold">{event.title}</span>
                </li>
              ))}
            </ul>
          )}
          {summary.next && (
            <p className="mt-2 text-sm text-muted-foreground">
              Next: <span className="text-foreground">{summary.next.title}</span>{' '}
              <span className="font-mono text-xs">{shortDate(summary.next.startDate, today)}</span>
            </p>
          )}
          <p className="mt-3 flex gap-4 font-mono text-xs text-muted-foreground">
            <Link to="/todo" className="hover:underline">
              {plural(summary.tasksDue, 'task', 'tasks')} due
            </Link>
            <Link to={`/calendar?date=${today}`} className="hover:underline">
              {plural(summary.entries, 'journal entry', 'journal entries')}
            </Link>
          </p>
        </>
      )}
    </Panel>
  );
}

function GoalsPanel({ today }: { today: LocalDate }) {
  const goals = useGoals();
  const data = useLiveQuery(
    [goals],
    async () => {
      const [list, upcoming] = await Promise.all([
        goals.list(false),
        goals.upcomingMilestones(14, 4),
      ]);
      return { active: list.filter((detail) => detail.goal.status === 'active'), upcoming };
    },
    [today],
  );
  return (
    <Panel
      id="dash-goals"
      title="Goals"
      link="/goals"
      linkLabel="All goals"
      aside={
        data.data &&
        data.data.active.length > 0 && (
          <span className="font-mono text-xs text-muted-foreground">
            {data.data.active.length} active
          </span>
        )
      }
    >
      {data.status === 'error' ? (
        <ErrorState message="Goals could not be loaded." onRetry={data.retry} />
      ) : !data.data ? (
        <LoadingLines lines={2} />
      ) : data.data.active.length === 0 ? (
        <p className="text-sm text-muted-foreground">No goals in progress.</p>
      ) : (
        <ul className="grid gap-4" aria-label="Active goals">
          {data.data.active.slice(0, 3).map(({ goal, milestones }) => {
            const progress = goalProgress(goal, milestones);
            return (
              <li key={goal.id}>
                <div className="flex items-baseline justify-between gap-3">
                  <Link
                    to={`/goals/${goal.id}`}
                    className="min-w-0 truncate font-bold hover:underline"
                  >
                    {goal.title}
                  </Link>
                  <span className="font-mono text-sm">{percent(progress.fraction)}</span>
                </div>
                <div className="mt-1.5">
                  <ProgressRule
                    fraction={progress.fraction}
                    pace={timeElapsed(goal, today)}
                    label={ruleLabel(goal, milestones, today)}
                    compact
                  />
                </div>
                <p className="mt-1 font-mono text-xs text-muted-foreground">
                  {progressWords(goal, milestones)}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {data.data && data.data.upcoming.length > 0 && (
        <div className="mt-5">
          <h3 className={sectionLabel}>Milestones due soon</h3>
          <ul className="mt-1 divide-y border-y" aria-label="Upcoming milestones">
            {data.data.upcoming.map(({ milestone, goalTitle }) => (
              <li key={milestone.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 py-2">
                <span
                  className={cn(
                    'font-mono text-xs',
                    milestone.dueDate! < today && 'font-bold text-destructive',
                  )}
                >
                  {milestone.dueDate! < today ? 'Overdue' : shortDate(milestone.dueDate!, today)}
                </span>
                <Link
                  to={`/goals/${milestone.goalId}`}
                  className="min-w-0 truncate text-sm hover:underline"
                >
                  {milestone.title} <span className="text-muted-foreground">· {goalTitle}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

/** `/`: today at a glance (mood, habits, calendar, goals), then every area of the daybook. */
export default function DashboardPage() {
  const today = todayDate();
  const date = fromLocalDate(today);
  const areas = featureModules.filter((module) => module.id !== 'dashboard');

  return (
    <div className="w-full max-w-5xl">
      <header className="mb-10 border-b pb-8">
        <p className="font-mono text-sm tracking-widest text-primary uppercase">
          {weekday.format(date)}
        </p>
        <h1 className="mt-2 font-display text-5xl leading-none md:text-7xl">
          {dayMonth.format(date)}
        </h1>
        <p className="mt-4 font-mono text-sm text-muted-foreground">
          Day {dayOfYear(date)} of {daysInYear(date)} · {date.getFullYear()}
        </p>
      </header>

      <OnThisDay today={today} />

      <div className="mb-12 grid gap-4 md:grid-cols-2">
        <div className="grid content-start gap-4">
          <MoodPanel today={today} />
          <HabitsPanel today={today} />
        </div>
        <div className="grid content-start gap-4">
          <CalendarPanel today={today} />
          <GoalsPanel today={today} />
        </div>
      </div>

      <h2 className="mb-4 font-mono text-xs tracking-widest text-muted-foreground uppercase">
        Your daybook
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {areas.map(({ id, path, title, summary, icon: Icon }) => (
          <li key={id}>
            <Card className="h-full transition-colors hover:border-primary/60">
              <Link
                to={path}
                className="flex h-full gap-4 rounded-xl p-5 focus-visible:outline-offset-0"
              >
                <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                <span>
                  <span className="block font-bold">{title}</span>
                  <span className="mt-1 block text-sm text-muted-foreground">{summary}</span>
                </span>
              </Link>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
