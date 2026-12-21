import {
  createId,
  HABIT_DESCRIPTION_MAX,
  HABIT_INTERVAL_MAX,
  HABIT_NAME_MAX,
  type Habit,
  type HabitContent,
  type HabitId,
  type HabitSchedule,
  type LocalDate,
} from '@daybook/core';
import { Button, cn } from '@daybook/ui';
import { ArrowLeft } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { today as todayDate } from '../journal/dates';
import { ErrorState, LoadingLines } from '../shared/states';
import { field, fieldLabel } from '../shared/styles';
import { useToast } from '../shared/toaster';
import { useUnsavedGuard } from '../shared/unsaved-guard';
import { useHabits, useLiveQuery } from '../shared/use-journal-query';
import { describeSchedule, weekdayName } from './format';

type Kind = HabitSchedule['kind'];

interface Draft {
  name: string;
  description: string;
  kind: Kind;
  weekdays: number[];
  times: string;
  every: string;
  startDate: string;
}

const toDraft = (habit: Habit | null, today: LocalDate): Draft => {
  const schedule = habit?.schedule;
  return {
    name: habit?.name ?? '',
    description: habit?.description ?? '',
    kind: schedule?.kind ?? 'days',
    weekdays: schedule?.kind === 'days' ? [...schedule.weekdays] : [1, 2, 3, 4, 5, 6, 7],
    times: String(schedule?.kind === 'per-week' ? schedule.times : 3),
    every: String(schedule?.kind === 'interval' ? schedule.every : 2),
    startDate: habit?.startDate ?? today,
  };
};

const toContent = (draft: Draft): HabitContent => ({
  name: draft.name,
  description: draft.description,
  schedule:
    draft.kind === 'days'
      ? { kind: 'days', weekdays: [...draft.weekdays].sort((a, b) => a - b) }
      : draft.kind === 'per-week'
        ? { kind: 'per-week', times: Number(draft.times) }
        : { kind: 'interval', every: Number(draft.every) },
  startDate: draft.startDate as LocalDate,
});

const KINDS: { kind: Kind; label: string; hint: string }[] = [
  { kind: 'days', label: 'On set days', hint: 'Choose the days of the week.' },
  { kind: 'per-week', label: 'Times a week', hint: 'Any days, as long as the week adds up.' },
  { kind: 'interval', label: 'Every few days', hint: 'Counted from the start date.' },
];

function HabitForm({ habit, id }: { habit: Habit | null; id: HabitId }) {
  const habits = useHabits();
  const toast = useToast();
  const navigate = useNavigate();
  const today = todayDate();
  const [initial] = useState(() => toDraft(habit, today));
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ids = {
    name: useId(),
    description: useId(),
    times: useId(),
    every: useId(),
    start: useId(),
    kind: useId(),
    days: useId(),
  };
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const guard = useUnsavedGuard(dirty, 'habit');
  const update = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((old) => ({ ...old, [key]: value }));
  const content = toContent(draft);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const result = habit
      ? await habits.update(habit.id, habit.version, content)
      : await habits.create(id, content);
    setSaving(false);
    if (!result.ok) return setError(result.error.message);
    toast({ message: `Saved “${result.value.name}”.` });
    guard.allowLeave();
    void navigate(`/habits/${result.value.id}`, { replace: true });
  };

  return (
    <form onSubmit={(event) => void save(event)} className="w-full max-w-2xl" noValidate>
      <Button asChild variant="ghost" className="-ml-3">
        <Link to={habit ? `/habits/${habit.id}` : '/habits'}>
          <ArrowLeft aria-hidden /> {habit ? habit.name : 'Habits'}
        </Link>
      </Button>
      <h1 className="mt-4 font-display text-4xl leading-tight">
        {habit ? 'Edit habit' : 'New habit'}
      </h1>

      <div className="mt-6 grid gap-6">
        <div>
          <label htmlFor={ids.name} className={fieldLabel}>
            Name
          </label>
          <input
            id={ids.name}
            value={draft.name}
            maxLength={HABIT_NAME_MAX}
            autoFocus={!habit}
            required
            placeholder="Walk after lunch"
            onChange={(event) => update('name', event.target.value)}
            className={cn(field, 'w-full text-base')}
          />
        </div>

        <fieldset>
          <legend className={fieldLabel}>How often</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {KINDS.map(({ kind, label, hint }) => (
              <label
                key={kind}
                className={cn(
                  'cursor-pointer rounded-lg border p-3 transition-colors hover:bg-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring',
                  draft.kind === kind && 'border-foreground bg-card',
                )}
              >
                <input
                  type="radio"
                  name={ids.kind}
                  value={kind}
                  checked={draft.kind === kind}
                  onChange={() => update('kind', kind)}
                  className="sr-only"
                />
                <span className="block font-bold">{label}</span>
                <span className="block text-sm text-muted-foreground">{hint}</span>
              </label>
            ))}
          </div>

          <div className="mt-4">
            {draft.kind === 'days' && (
              <div role="group" aria-labelledby={ids.days}>
                <span id={ids.days} className="sr-only">
                  Days of the week
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 3, 4, 5, 6, 7].map((weekday) => {
                    const on = draft.weekdays.includes(weekday);
                    return (
                      <button
                        key={weekday}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          update(
                            'weekdays',
                            on
                              ? draft.weekdays.filter((day) => day !== weekday)
                              : [...draft.weekdays, weekday],
                          )
                        }
                        className={cn(
                          'h-10 min-w-12 rounded-md border px-2 font-mono text-sm transition-colors hover:bg-accent',
                          on &&
                            'border-foreground bg-foreground text-background hover:bg-foreground/90',
                        )}
                      >
                        {weekdayName(weekday)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {draft.kind === 'per-week' && (
              <div className="flex items-center gap-2">
                <label htmlFor={ids.times} className="sr-only">
                  Times a week
                </label>
                <input
                  id={ids.times}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={7}
                  value={draft.times}
                  onChange={(event) => update('times', event.target.value)}
                  className={cn(field, 'w-20 font-mono')}
                />
                <span>times a week</span>
              </div>
            )}
            {draft.kind === 'interval' && (
              <div className="flex items-center gap-2">
                <span>Every</span>
                <label htmlFor={ids.every} className="sr-only">
                  Number of days
                </label>
                <input
                  id={ids.every}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={HABIT_INTERVAL_MAX}
                  value={draft.every}
                  onChange={(event) => update('every', event.target.value)}
                  className={cn(field, 'w-20 font-mono')}
                />
                <span>days</span>
              </div>
            )}
            <p className="mt-2 font-mono text-xs text-muted-foreground" aria-live="polite">
              {describeSchedule(content.schedule)}
            </p>
          </div>
        </fieldset>

        <div>
          <label htmlFor={ids.start} className={fieldLabel}>
            Starts on
          </label>
          <input
            id={ids.start}
            type="date"
            value={draft.startDate}
            onChange={(event) => update('startDate', event.target.value)}
            className={cn(field, 'font-mono')}
          />
          <p className="mt-1 text-sm text-muted-foreground">
            Days before this never count as missed.
          </p>
        </div>

        <div>
          <label htmlFor={ids.description} className={fieldLabel}>
            Why it matters <span className="normal-case">(optional)</span>
          </label>
          <textarea
            id={ids.description}
            value={draft.description}
            maxLength={HABIT_DESCRIPTION_MAX}
            rows={3}
            onChange={(event) => update('description', event.target.value)}
            className={cn(field, 'h-auto w-full resize-y py-2 leading-relaxed')}
          />
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="submit" disabled={saving}>
            {habit ? 'Save changes' : 'Create habit'}
          </Button>
          <Button asChild variant="ghost">
            <Link to={habit ? `/habits/${habit.id}` : '/habits'}>Cancel</Link>
          </Button>
        </div>
      </div>
      {guard.dialog}
    </form>
  );
}

/** `/habits/new` and `/habits/:habitId/edit`. */
export default function HabitEditorPage() {
  const { habitId } = useParams();
  const habits = useHabits();
  const [newId] = useState(() => createId<'habit'>() as HabitId);
  const id = (habitId ?? newId) as HabitId;
  const habit = useLiveQuery([habits], () => (habitId ? habits.get(id) : Promise.resolve(null)), [
    habitId,
  ]);
  if (habit.status === 'error') {
    return (
      <div className="w-full max-w-2xl">
        <ErrorState message="This habit could not be loaded." onRetry={habit.retry} />
      </div>
    );
  }
  if (habit.data === undefined) {
    if (habit.status === 'loading') return <LoadingLines className="w-full max-w-2xl" />;
    return (
      <div className="w-full max-w-2xl">
        <h1 className="font-display text-3xl">Habit not found</h1>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/habits">Back to Habits</Link>
        </Button>
      </div>
    );
  }
  return <HabitForm key={id} habit={habit.data} id={id} />;
}
