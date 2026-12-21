import type { HabitRate, HabitSummary } from '@daybook/application';
import {
  datesBetween,
  endOfMonth,
  habitDayState,
  habitProgress,
  isoWeekday,
  type HabitId,
  type LocalDate,
} from '@daybook/core';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
  cn,
} from '@daybook/ui';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  addMonths,
  dayMonth,
  formatLong,
  fromLocalDate,
  monthKey,
  monthStart,
  monthYear,
  parseMonthKey,
  today as todayDate,
} from '../journal/dates';
import { ErrorState, LoadingLines } from '../shared/states';
import { plural, sectionLabel } from '../shared/styles';
import { useToast } from '../shared/toaster';
import { DAY_STATE_WORDS, percent } from '../shared/tracking-format';
import { TallyMark } from '../shared/tracking-visuals';
import { useHabits, useLiveQuery } from '../shared/use-journal-query';
import { describeSchedule, describeStreak, weekdayInitial } from './format';

const rateText = (rate: HabitRate) =>
  rate.rate === null
    ? 'Nothing due yet'
    : `${rate.completed} of ${plural(rate.due, rate.unit === 'weeks' ? 'week' : 'day', rate.unit === 'weeks' ? 'weeks' : 'days')}`;

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="border-l-2 border-foreground/15 pl-3">
      <dt className={sectionLabel}>{label}</dt>
      <dd className="mt-1 font-display text-3xl leading-none">{value}</dd>
      {detail && <dd className="mt-1 font-mono text-xs text-muted-foreground">{detail}</dd>}
    </div>
  );
}

/**
 * One month as a tally card: a cell per day, Monday first. Days from the
 * habit's start to today are buttons that tick or untick that day.
 */
function MonthCard({
  summary,
  month,
  today,
}: {
  summary: HabitSummary;
  month: LocalDate;
  today: LocalDate;
}) {
  const habits = useHabits();
  const toast = useToast();
  const { habit, done } = summary;
  const archived = habit.archivedAt !== null;
  const days = datesBetween(month, endOfMonth(month));
  const leading = isoWeekday(month) - 1;
  const toggle = async (date: LocalDate) => {
    const result = await habits.setDone(habit.id, date, !done.has(date));
    if (!result.ok) toast({ message: result.error.message });
  };
  return (
    <div>
      <div aria-hidden className="grid grid-cols-7 gap-1 text-center">
        {[1, 2, 3, 4, 5, 6, 7].map((weekday) => (
          <span key={weekday} className="pb-1 font-mono text-[0.6875rem] text-muted-foreground">
            {weekdayInitial(weekday)}
          </span>
        ))}
      </div>
      <div
        role="group"
        aria-label={`${habit.name} in ${monthYear.format(fromLocalDate(month))}`}
        className="grid grid-cols-7 gap-1"
      >
        {Array.from({ length: leading }, (_, index) => (
          <span key={`blank${index}`} aria-hidden />
        ))}
        {days.map((date) => {
          const state = habitDayState(habit, done, date, today);
          const editable = !archived && date <= today && date >= habit.startDate;
          const label = `${dayMonth.format(fromLocalDate(date))}: ${DAY_STATE_WORDS[state]}`;
          const body = (
            <>
              <span className="font-mono text-[0.6875rem] text-muted-foreground">
                {Number(date.slice(8))}
              </span>
              <TallyMark state={state} today={date === today} />
            </>
          );
          const cell =
            'flex aspect-square flex-col items-center justify-center gap-1 rounded-md sm:aspect-[4/3]';
          return editable ? (
            <button
              key={date}
              type="button"
              aria-pressed={done.has(date)}
              aria-label={label}
              onClick={() => void toggle(date)}
              className={cn(cell, 'hover:bg-accent')}
            >
              {body}
            </button>
          ) : (
            <span key={date} role="img" aria-label={label} className={cn(cell, 'opacity-80')}>
              {body}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** `/habits/:habitId`: one habit's streaks, progress and history, with days to tick. */
export default function HabitDetailPage() {
  const { habitId } = useParams();
  const id = habitId as HabitId;
  const habits = useHabits();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const today = todayDate();
  const month = parseMonthKey(params.get('month')) ?? monthStart(today);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const summary = useLiveQuery([habits], () => habits.summary(id), [id, today]);

  if (summary.status === 'error') {
    return (
      <div className="w-full max-w-3xl">
        <ErrorState message="This habit could not be loaded." onRetry={summary.retry} />
      </div>
    );
  }
  if (!summary.data) {
    if (summary.status === 'loading') return <LoadingLines className="w-full max-w-3xl" />;
    return (
      <div className="w-full max-w-3xl">
        <h1 className="font-display text-3xl">Habit not found</h1>
        <p className="mt-2 text-muted-foreground">It may have been deleted.</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/habits">Back to Habits</Link>
        </Button>
      </div>
    );
  }

  const data = summary.data;
  const { habit, streak, week } = data;
  const archived = habit.archivedAt !== null;
  const shownMonth = habitProgress(habit, data.done, month, endOfMonth(month), today);
  const isCurrentMonth = monthKey(month) === monthKey(today);
  const recent = [...data.done].sort().reverse().slice(0, 12);

  const setArchived = async (value: boolean) => {
    const result = await habits.setArchived(habit.id, value);
    toast({
      message: result.ok
        ? value
          ? `Archived “${habit.name}”. Its history is kept.`
          : `“${habit.name}” is back in use.`
        : result.error.message,
    });
  };

  const remove = async () => {
    const result = await habits.remove(habit.id);
    if (!result.ok) return toast({ message: result.error.message });
    toast({
      message: `Deleted “${habit.name}”.`,
      action: { label: 'Undo', run: () => void habits.restore(habit.id) },
    });
    void navigate('/habits', { replace: true });
  };

  return (
    <div className="w-full max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" className="-ml-3">
          <Link to={archived ? '/habits?view=archived' : '/habits'}>
            <ArrowLeft aria-hidden /> Habits
          </Link>
        </Button>
        <div className="flex flex-wrap gap-1">
          <Button asChild variant="ghost">
            <Link to={`/habits/${habit.id}/edit`}>
              <Pencil aria-hidden /> Edit
            </Link>
          </Button>
          <Button variant="ghost" onClick={() => void setArchived(!archived)}>
            {archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
            {archived ? 'Bring back' : 'Archive'}
          </Button>
          <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
            <Trash2 aria-hidden /> Delete
          </Button>
        </div>
      </div>

      <header className="mt-4">
        {archived && (
          <p className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
            Archived
          </p>
        )}
        <h1 className="font-display text-4xl leading-tight break-words">{habit.name}</h1>
        <p className="mt-2 font-mono text-sm text-muted-foreground">
          {describeSchedule(habit.schedule)} · since {formatLong(habit.startDate)}
        </p>
        {habit.description && (
          <p className="mt-3 max-w-prose whitespace-pre-wrap">{habit.description}</p>
        )}
      </header>

      <dl className="mt-8 grid grid-cols-2 gap-6 sm:grid-cols-4">
        <Stat
          label="Current run"
          value={String(streak.current)}
          detail={describeStreak(streak.current, streak.unit)}
        />
        <Stat
          label="Longest run"
          value={String(streak.longest)}
          detail={streak.unit === 'weeks' ? 'weeks in a row' : 'times in a row'}
        />
        <Stat
          label="This week"
          value={week.rate === null ? '—' : percent(week.rate)}
          detail={rateText(week)}
        />
        <Stat
          label={isCurrentMonth ? 'This month' : monthYear.format(fromLocalDate(month))}
          value={shownMonth.rate === null ? '—' : percent(shownMonth.rate)}
          detail={rateText(shownMonth)}
        />
      </dl>
      <p className="mt-3 text-sm text-muted-foreground">
        {habit.schedule.kind === 'per-week'
          ? 'A week counts once it reaches its target. The current week never breaks a run.'
          : 'Today counts once ticked and never breaks a run before it ends.'}
      </p>

      <section aria-labelledby="habit-month" className="mt-10">
        <div className="mb-3 flex items-center gap-2">
          <h2 id="habit-month" className="mr-auto font-display text-2xl" aria-live="polite">
            {monthYear.format(fromLocalDate(month))}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous month"
            onClick={() => setParams({ month: monthKey(addMonths(month, -1)) }, { replace: true })}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={isCurrentMonth}
            onClick={() => setParams({}, { replace: true })}
          >
            This month
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next month"
            disabled={isCurrentMonth}
            onClick={() => setParams({ month: monthKey(addMonths(month, 1)) }, { replace: true })}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
        <MonthCard summary={data} month={month} today={today} />
        {!archived && (
          <p className="mt-3 text-sm text-muted-foreground">
            Tap a day to tick or untick it. Days after today stay closed.
          </p>
        )}
      </section>

      <section aria-labelledby="habit-history" className="mt-10">
        <h2 id="habit-history" className={sectionLabel}>
          Recently done
        </h2>
        {recent.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Not ticked yet.</p>
        ) : (
          <ul className="mt-2 divide-y border-y font-mono text-sm" aria-label="Days done">
            {recent.map((date) => (
              <li key={date} className="py-2">
                {formatLong(date)}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 font-mono text-xs text-muted-foreground">
          {plural(data.done.size, 'day', 'days')} done in all
        </p>
      </section>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete this habit?</AlertDialogTitle>
          <AlertDialogDescription>
            “{habit.name}” and its {plural(data.done.size, 'ticked day', 'ticked days')} will be
            deleted. To keep the history, archive it instead.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep habit</AlertDialogCancel>
            <AlertDialogAction destructive onClick={() => void remove()}>
              Delete habit
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
