import type { HabitSummary } from '@daybook/application';
import type { LocalDate } from '@daybook/core';
import { Button } from '@daybook/ui';
import { Archive, Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { today as todayDate } from '../journal/dates';
import { EmptyState, ErrorState, LoadingLines } from '../shared/states';
import { plural, sectionLabel } from '../shared/styles';
import { percent } from '../shared/tracking-format';
import { useHabits, useLiveQuery } from '../shared/use-journal-query';
import { describeSchedule, describeStreak, stillToDo } from './format';
import { HabitTick, TallyStrip } from './HabitTick';
import { habitsModule } from './module';

function HabitRow({
  summary,
  today,
  archived,
}: {
  summary: HabitSummary;
  today: LocalDate;
  archived: boolean;
}) {
  const { habit, streak, week, weekStatus } = summary;
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3 md:grid-cols-[auto_minmax(0,1fr)_auto_8rem]">
      {archived ? (
        <span aria-hidden className="size-7" />
      ) : (
        <HabitTick summary={summary} today={today} />
      )}
      <span className="min-w-0">
        <Link to={`/habits/${habit.id}`} className="block truncate font-bold hover:underline">
          {habit.name}
        </Link>
        <span className="font-mono text-xs text-muted-foreground">
          {describeSchedule(habit.schedule)}
          {weekStatus && ` · ${weekStatus.done} of ${weekStatus.target} this week`}
        </span>
      </span>
      <TallyStrip
        summary={summary}
        today={today}
        className="col-span-2 col-start-2 row-start-2 md:col-span-1 md:col-start-3 md:row-start-1"
      />
      <span className="col-start-3 row-start-1 text-right font-mono text-xs md:col-start-4">
        <span className="block font-bold text-foreground">
          {describeStreak(streak.current, streak.unit)}
        </span>
        <span className="text-muted-foreground">
          {week.rate === null ? 'This week —' : `This week ${percent(week.rate)}`}
        </span>
      </span>
    </li>
  );
}

/** `/habits`: today's habits to tick, each with its last two weeks. `?view=archived` lists archived ones. */
export default function HabitsPage() {
  const habits = useHabits();
  const [params] = useSearchParams();
  const archived = params.get('view') === 'archived';
  const today = todayDate();
  const list = useLiveQuery([habits], () => habits.summaries(archived), [archived, today]);
  const items = list.data ?? [];
  const started = items.filter((s) => s.today !== 'not-started');
  const doneToday = items.filter((s) => s.done.has(today)).length;
  const remaining = items.filter(stillToDo).length;

  return (
    <div className="w-full max-w-5xl">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl leading-tight md:text-5xl">{habitsModule.title}</h1>
          <p className="mt-3 max-w-prose text-lg text-muted-foreground">
            {archived
              ? 'Habits you set aside. Their history is kept.'
              : 'Tick what you did today. Missed days stay on the card; days off never count.'}
          </p>
        </div>
        {!archived && (
          <Button asChild>
            <Link to="/habits/new">
              <Plus aria-hidden /> New habit
            </Link>
          </Button>
        )}
      </header>

      {!archived && list.data && started.length > 0 && (
        <p className="mb-6 font-mono text-sm text-muted-foreground" aria-live="polite">
          {doneToday} of {plural(started.length, 'habit', 'habits')} done today
          {remaining > 0 && ` · ${remaining} still to do`}
        </p>
      )}

      <section aria-labelledby="habits-list" aria-busy={list.status === 'loading'}>
        <div className="mb-2 flex items-baseline justify-between gap-4">
          <h2 id="habits-list" className={sectionLabel}>
            {archived ? 'Archived' : 'In use'}
          </h2>
          <span
            aria-hidden
            className="hidden font-mono text-[0.6875rem] text-muted-foreground md:block"
          >
            Last 14 days
          </span>
        </div>
        {list.status === 'error' ? (
          <ErrorState message="Habits could not be loaded." onRetry={list.retry} />
        ) : !list.data ? (
          <LoadingLines />
        ) : items.length === 0 ? (
          <EmptyState title={archived ? 'No archived habits.' : 'No habits yet.'} art="habits">
            {archived
              ? 'Archive a habit from its page to set it aside without losing its history.'
              : 'Start with something small you want to do most days.'}
          </EmptyState>
        ) : (
          <ul className="divide-y border-y" aria-label={archived ? 'Archived habits' : 'Habits'}>
            {items.map((summary) => (
              <HabitRow
                key={summary.habit.id}
                summary={summary}
                today={today}
                archived={archived}
              />
            ))}
          </ul>
        )}
      </section>

      {!archived && list.data && items.length > 0 && (
        <p
          aria-hidden
          className="mt-4 flex flex-wrap gap-x-5 gap-y-1 font-mono text-xs text-muted-foreground"
        >
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[2px] bg-foreground" /> Done
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-[2px] border-2 border-foreground/60" /> Missed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-1 rounded-full bg-foreground/40" /> Day off
          </span>
        </p>
      )}

      <Button asChild variant="ghost" size="sm" className="mt-6 -ml-3">
        <Link to={archived ? '/habits' : '/habits?view=archived'}>
          <Archive aria-hidden /> {archived ? 'Habits in use' : 'Archived habits'}
        </Link>
      </Button>
    </div>
  );
}
