import {
  createId,
  GOAL_DESCRIPTION_MAX,
  GOAL_TITLE_MAX,
  GOAL_UNIT_MAX,
  parseLocalDate,
  parseScaled,
  type Goal,
  type GoalContent,
  type GoalId,
  type GoalKind,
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
import { milliField } from '../shared/tracking-format';
import { useUnsavedGuard } from '../shared/unsaved-guard';
import { useGoals, useLiveQuery } from '../shared/use-journal-query';

interface Draft {
  title: string;
  description: string;
  kind: GoalKind;
  unit: string;
  start: string;
  target: string;
  startDate: string;
  targetDate: string;
}

const toDraft = (goal: Goal | null, today: LocalDate): Draft => ({
  title: goal?.title ?? '',
  description: goal?.description ?? '',
  kind: goal?.kind ?? 'measurable',
  unit: goal?.measure?.unit ?? '',
  start: goal?.measure ? milliField(goal.measure.startMilli) : '0',
  target: goal?.measure ? milliField(goal.measure.targetMilli) : '',
  startDate: goal?.startDate ?? today,
  targetDate: goal?.targetDate ?? '',
});

const KINDS: { kind: GoalKind; label: string; hint: string }[] = [
  { kind: 'measurable', label: 'A number to reach', hint: 'Kilometres, pages, savings, kilos.' },
  { kind: 'milestones', label: 'Steps to finish', hint: 'Progress is the milestones done.' },
];

function GoalForm({ goal, id }: { goal: Goal | null; id: GoalId }) {
  const goals = useGoals();
  const toast = useToast();
  const navigate = useNavigate();
  const today = todayDate();
  const [initial] = useState(() => toDraft(goal, today));
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ids = {
    title: useId(),
    description: useId(),
    kind: useId(),
    unit: useId(),
    start: useId(),
    target: useId(),
    startDate: useId(),
    targetDate: useId(),
  };
  const guard = useUnsavedGuard(JSON.stringify(draft) !== JSON.stringify(initial), 'goal');
  const update = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((old) => ({ ...old, [key]: value }));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    let measure: GoalContent['measure'] = null;
    if (draft.kind === 'measurable') {
      const startMilli = parseScaled(draft.start || '0', 3);
      const targetMilli = parseScaled(draft.target, 3);
      if (startMilli === undefined || targetMilli === undefined) {
        return setError('Enter the start and target as numbers, such as 0 and 100.');
      }
      measure = { unit: draft.unit, startMilli, targetMilli };
    }
    const content: GoalContent = {
      title: draft.title,
      description: draft.description,
      kind: draft.kind,
      startDate: (parseLocalDate(draft.startDate) ?? draft.startDate) as LocalDate,
      targetDate: parseLocalDate(draft.targetDate) ?? null,
      measure,
    };
    setSaving(true);
    const result = goal
      ? await goals.update(goal.id, goal.version, content)
      : await goals.create(id, content);
    setSaving(false);
    if (!result.ok) return setError(result.error.message);
    toast({ message: `Saved “${result.value.title}”.` });
    guard.allowLeave();
    void navigate(`/goals/${result.value.id}`, { replace: true });
  };

  return (
    <form onSubmit={(event) => void save(event)} className="w-full max-w-2xl" noValidate>
      <Button asChild variant="ghost" className="-ml-3">
        <Link to={goal ? `/goals/${goal.id}` : '/goals'}>
          <ArrowLeft aria-hidden /> {goal ? goal.title : 'Goals'}
        </Link>
      </Button>
      <h1 className="mt-4 font-display text-4xl leading-tight">
        {goal ? 'Edit goal' : 'New goal'}
      </h1>

      <div className="mt-6 grid gap-6">
        <div>
          <label htmlFor={ids.title} className={fieldLabel}>
            Goal
          </label>
          <input
            id={ids.title}
            value={draft.title}
            maxLength={GOAL_TITLE_MAX}
            autoFocus={!goal}
            required
            placeholder="Run 100 km this winter"
            onChange={(event) => update('title', event.target.value)}
            className={cn(field, 'w-full text-base')}
          />
        </div>

        <fieldset>
          <legend className={fieldLabel}>Measured by</legend>
          <div className="grid gap-2 sm:grid-cols-2">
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
          {goal?.kind === 'measurable' && draft.kind === 'milestones' && (
            <p className="mt-2 text-sm text-muted-foreground">
              The progress log is kept and comes back if you switch to a number again.
            </p>
          )}
        </fieldset>

        {draft.kind === 'measurable' && (
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor={ids.start} className={fieldLabel}>
                Starting at
              </label>
              <input
                id={ids.start}
                inputMode="decimal"
                value={draft.start}
                onChange={(event) => update('start', event.target.value)}
                className={cn(field, 'w-full font-mono')}
              />
            </div>
            <div>
              <label htmlFor={ids.target} className={fieldLabel}>
                Target
              </label>
              <input
                id={ids.target}
                inputMode="decimal"
                value={draft.target}
                placeholder="100"
                onChange={(event) => update('target', event.target.value)}
                className={cn(field, 'w-full font-mono')}
              />
            </div>
            <div>
              <label htmlFor={ids.unit} className={fieldLabel}>
                Unit <span className="normal-case">(optional)</span>
              </label>
              <input
                id={ids.unit}
                value={draft.unit}
                maxLength={GOAL_UNIT_MAX}
                placeholder="km"
                onChange={(event) => update('unit', event.target.value)}
                className={cn(field, 'w-full')}
              />
            </div>
            <p className="text-sm text-muted-foreground sm:col-span-3">
              A target below the start works too, for paying something down or cutting back.
            </p>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={ids.startDate} className={fieldLabel}>
              Start date
            </label>
            <input
              id={ids.startDate}
              type="date"
              value={draft.startDate}
              onChange={(event) => update('startDate', event.target.value)}
              className={cn(field, 'w-full font-mono')}
            />
          </div>
          <div>
            <label htmlFor={ids.targetDate} className={fieldLabel}>
              Target date <span className="normal-case">(optional)</span>
            </label>
            <input
              id={ids.targetDate}
              type="date"
              value={draft.targetDate}
              min={draft.startDate}
              onChange={(event) => update('targetDate', event.target.value)}
              className={cn(field, 'w-full font-mono')}
            />
          </div>
        </div>

        <div>
          <label htmlFor={ids.description} className={fieldLabel}>
            Description <span className="normal-case">(optional)</span>
          </label>
          <textarea
            id={ids.description}
            value={draft.description}
            maxLength={GOAL_DESCRIPTION_MAX}
            rows={4}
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
            {goal ? 'Save changes' : 'Create goal'}
          </Button>
          <Button asChild variant="ghost">
            <Link to={goal ? `/goals/${goal.id}` : '/goals'}>Cancel</Link>
          </Button>
        </div>
      </div>
      {guard.dialog}
    </form>
  );
}

/** `/goals/new` and `/goals/:goalId/edit`. */
export default function GoalEditorPage() {
  const { goalId } = useParams();
  const goals = useGoals();
  const [newId] = useState(() => createId<'goal'>() as GoalId);
  const id = (goalId ?? newId) as GoalId;
  const goal = useLiveQuery(
    [goals],
    () => (goalId ? goals.get(id).then((detail) => detail?.goal) : Promise.resolve(null)),
    [goalId],
  );
  if (goal.status === 'error') {
    return (
      <div className="w-full max-w-2xl">
        <ErrorState message="This goal could not be loaded." onRetry={goal.retry} />
      </div>
    );
  }
  if (goal.data === undefined) {
    if (goal.status === 'loading') return <LoadingLines className="w-full max-w-2xl" />;
    return (
      <div className="w-full max-w-2xl">
        <h1 className="font-display text-3xl">Goal not found</h1>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/goals">Back to Goals</Link>
        </Button>
      </div>
    );
  }
  return <GoalForm key={id} goal={goal.data} id={id} />;
}
