import {
  GOAL_NOTE_MAX,
  goalProgress,
  MILESTONE_TITLE_MAX,
  parseLocalDate,
  parseScaled,
  targetReached,
  timeElapsed,
  type Goal,
  type GoalId,
  type GoalMilestone,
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
  Check,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { formatLong, today as todayDate } from '../journal/dates';
import { ErrorState, LoadingLines } from '../shared/states';
import { field, fieldLabel, plural, sectionLabel } from '../shared/styles';
import { useToast } from '../shared/toaster';
import { formatMilli, percent } from '../shared/tracking-format';
import { ProgressRule } from '../shared/tracking-visuals';
import { useGoals, useLiveQuery } from '../shared/use-journal-query';
import { progressWords, ruleLabel, shortDate, targetWords } from './format';

/** Records a value for a measurable goal, for today or an earlier day. */
function RecordValue({ goal, today }: { goal: Goal; today: LocalDate }) {
  const goals = useGoals();
  const toast = useToast();
  const [value, setValue] = useState('');
  const [date, setDate] = useState<string>(today);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const ids = { value: useId(), date: useId(), note: useId() };
  const unit = goal.measure?.unit ?? '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const milli = parseScaled(value, 3);
    if (milli === undefined) return setError('Enter a number, such as 12 or 12.5.');
    const day = parseLocalDate(date);
    if (!day) return setError('Choose a valid day.');
    const result = await goals.recordValue(goal.id, day, milli, note);
    if (!result.ok) return setError(result.error.message);
    setValue('');
    setNote('');
    setError(null);
    toast({ message: `Recorded ${formatMilli(milli)}${unit ? ` ${unit}` : ''}.` });
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-[minmax(0,9rem)_minmax(0,10rem)_minmax(0,1fr)_auto] sm:items-end"
    >
      <div>
        <label htmlFor={ids.value} className={fieldLabel}>
          Where you are{unit ? ` (${unit})` : ''}
        </label>
        <input
          id={ids.value}
          inputMode="decimal"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className={cn(field, 'w-full font-mono')}
          placeholder={goal.currentMilli === null ? '0' : formatMilli(goal.currentMilli)}
        />
      </div>
      <div>
        <label htmlFor={ids.date} className={fieldLabel}>
          On
        </label>
        <input
          id={ids.date}
          type="date"
          value={date}
          max={today}
          onChange={(event) => setDate(event.target.value)}
          className={cn(field, 'w-full font-mono')}
        />
      </div>
      <div>
        <label htmlFor={ids.note} className={fieldLabel}>
          Note <span className="normal-case">(optional)</span>
        </label>
        <input
          id={ids.note}
          value={note}
          maxLength={GOAL_NOTE_MAX}
          onChange={(event) => setNote(event.target.value)}
          className={cn(field, 'w-full')}
        />
      </div>
      <Button type="submit">Record</Button>
      {error && (
        <p role="alert" className="text-sm text-destructive sm:col-span-4">
          {error}
        </p>
      )}
    </form>
  );
}

function ValueHistory({ goal, today }: { goal: Goal; today: LocalDate }) {
  const goals = useGoals();
  const toast = useToast();
  const history = useLiveQuery([goals], () => goals.updates(goal.id), [goal.id]);
  const unit = goal.measure?.unit ?? '';
  if (history.status === 'error') {
    return <ErrorState message="Recorded values could not be loaded." onRetry={history.retry} />;
  }
  if (!history.data) return <LoadingLines lines={1} />;
  if (history.data.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>;
  }
  return (
    <ul className="divide-y border-y" aria-label="Recorded values">
      {history.data.map((update, index) => (
        <li
          key={update.id}
          className="grid grid-cols-[7.5rem_minmax(0,auto)_minmax(0,1fr)_auto] items-baseline gap-3 py-2"
        >
          <span className="font-mono text-sm">{shortDate(update.date, today)}</span>
          <span className={cn('font-mono text-sm', index === 0 && 'font-bold')}>
            {formatMilli(update.valueMilli)}
            {unit && ` ${unit}`}
          </span>
          <span className="truncate text-sm text-muted-foreground">{update.note}</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove the value recorded on ${formatLong(update.date)}`}
            onClick={() =>
              void goals.removeValue(update.id).then((result) => {
                if (!result.ok) toast({ message: result.error.message });
              })
            }
          >
            <Trash2 aria-hidden />
          </Button>
        </li>
      ))}
    </ul>
  );
}

function MilestoneRow({
  milestone,
  today,
  readOnly,
}: {
  milestone: GoalMilestone;
  today: LocalDate;
  readOnly: boolean;
}) {
  const goals = useGoals();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(milestone.title);
  const [due, setDue] = useState<string>(milestone.dueDate ?? '');
  const done = milestone.completedAt !== null;
  const ids = { title: useId(), due: useId() };
  const report = (result: { ok: boolean; error?: { message: string } }) => {
    if (!result.ok && result.error) toast({ message: result.error.message });
    return result.ok;
  };

  if (editing) {
    return (
      <li className="py-2">
        <form
          noValidate
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void goals
              .updateMilestone(milestone.id, {
                title,
                dueDate: parseLocalDate(due) ?? null,
              })
              .then((result) => report(result) && setEditing(false));
          }}
        >
          <div className="min-w-0 flex-1">
            <label htmlFor={ids.title} className={fieldLabel}>
              Milestone
            </label>
            <input
              id={ids.title}
              value={title}
              maxLength={MILESTONE_TITLE_MAX}
              onChange={(event) => setTitle(event.target.value)}
              className={cn(field, 'w-full')}
            />
          </div>
          <div>
            <label htmlFor={ids.due} className={fieldLabel}>
              Due
            </label>
            <input
              id={ids.due}
              type="date"
              value={due}
              onChange={(event) => setDue(event.target.value)}
              className={cn(field, 'font-mono')}
            />
          </div>
          <Button type="submit">Save</Button>
          <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </form>
      </li>
    );
  }

  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-3 py-1.5">
      <button
        type="button"
        disabled={readOnly}
        aria-pressed={done}
        aria-label={`${milestone.title}: done`}
        onClick={() => void goals.setMilestoneDone(milestone.id, !done).then(report)}
        className="group/box grid size-11 place-items-center rounded-md disabled:opacity-60"
      >
        <span
          aria-hidden
          className={cn(
            'grid size-5 place-items-center rounded-[4px] border-2 border-foreground/70 transition-colors group-hover/box:border-primary',
            done && 'border-foreground bg-foreground text-background',
          )}
        >
          {done && <Check className="size-3.5" strokeWidth={3} />}
        </span>
      </button>
      <span
        className={cn(
          'min-w-0 break-words',
          done && 'text-muted-foreground line-through decoration-1',
        )}
      >
        {milestone.title}
      </span>
      <span
        className={cn(
          'font-mono text-xs text-muted-foreground',
          !done && milestone.dueDate && milestone.dueDate < today && 'font-bold text-destructive',
        )}
      >
        {milestone.dueDate ? shortDate(milestone.dueDate, today) : ''}
      </span>
      {readOnly ? (
        <span />
      ) : (
        <span className="flex">
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Edit “${milestone.title}”`}
            onClick={() => setEditing(true)}
          >
            <Pencil aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove “${milestone.title}”`}
            onClick={() => void goals.removeMilestone(milestone.id).then(report)}
          >
            <Trash2 aria-hidden />
          </Button>
        </span>
      )}
    </li>
  );
}

function AddMilestone({ goalId }: { goalId: GoalId }) {
  const goals = useGoals();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const ids = { title: useId(), due: useId() };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const result = await goals.addMilestone(goalId, {
      title,
      dueDate: parseLocalDate(due) ?? null,
    });
    if (!result.ok) return setError(result.error.message);
    setTitle('');
    setDue('');
    setError(null);
  };
  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className="mt-3 flex flex-wrap items-end gap-2"
    >
      <div className="min-w-0 flex-1 basis-48">
        <label htmlFor={ids.title} className={fieldLabel}>
          New milestone
        </label>
        <input
          id={ids.title}
          value={title}
          maxLength={MILESTONE_TITLE_MAX}
          onChange={(event) => setTitle(event.target.value)}
          className={cn(field, 'w-full')}
        />
      </div>
      <div>
        <label htmlFor={ids.due} className={fieldLabel}>
          Due <span className="normal-case">(optional)</span>
        </label>
        <input
          id={ids.due}
          type="date"
          value={due}
          onChange={(event) => setDue(event.target.value)}
          className={cn(field, 'font-mono')}
        />
      </div>
      <Button type="submit" variant="outline">
        <Plus aria-hidden /> Add
      </Button>
      {error && (
        <p role="alert" className="w-full text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

/** `/goals/:goalId`: progress, recorded values and milestones of one goal. */
export default function GoalDetailPage() {
  const { goalId } = useParams();
  const id = goalId as GoalId;
  const goals = useGoals();
  const toast = useToast();
  const navigate = useNavigate();
  const today = todayDate();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const detail = useLiveQuery([goals], () => goals.get(id), [id]);

  if (detail.status === 'error') {
    return (
      <div className="w-full max-w-3xl">
        <ErrorState message="This goal could not be loaded." onRetry={detail.retry} />
      </div>
    );
  }
  if (!detail.data) {
    if (detail.status === 'loading') return <LoadingLines className="w-full max-w-3xl" />;
    return (
      <div className="w-full max-w-3xl">
        <h1 className="font-display text-3xl">Goal not found</h1>
        <p className="mt-2 text-muted-foreground">It may have been deleted.</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/goals">Back to Goals</Link>
        </Button>
      </div>
    );
  }

  const { goal, milestones } = detail.data;
  const progress = goalProgress(goal, milestones);
  const completed = goal.status === 'completed';
  const archived = goal.archivedAt !== null;
  const pace = completed ? null : timeElapsed(goal, today);
  const ready =
    !completed &&
    (targetReached(goal) ||
      (goal.kind === 'milestones' &&
        progress.milestonesTotal > 0 &&
        progress.milestonesDone === progress.milestonesTotal));

  const run = async (
    work: Promise<{ ok: boolean; error?: { message: string } }>,
    message: string,
  ) => {
    const result = await work;
    toast({ message: result.ok ? message : (result.error?.message ?? 'Something went wrong.') });
  };

  const remove = async () => {
    const result = await goals.remove(goal.id);
    if (!result.ok) return toast({ message: result.error.message });
    toast({
      message: `Deleted “${goal.title}”.`,
      action: { label: 'Undo', run: () => void goals.restore(goal.id) },
    });
    void navigate('/goals', { replace: true });
  };

  return (
    <div className="w-full max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" className="-ml-3">
          <Link to={archived ? '/goals?view=archived' : '/goals'}>
            <ArrowLeft aria-hidden /> Goals
          </Link>
        </Button>
        <div className="flex flex-wrap gap-1">
          <Button asChild variant="ghost">
            <Link to={`/goals/${goal.id}/edit`}>
              <Pencil aria-hidden /> Edit
            </Link>
          </Button>
          <Button
            variant="ghost"
            onClick={() =>
              void run(
                goals.setArchived(goal.id, !archived),
                archived ? `“${goal.title}” is back in use.` : `Archived “${goal.title}”.`,
              )
            }
          >
            {archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
            {archived ? 'Bring back' : 'Archive'}
          </Button>
          <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
            <Trash2 aria-hidden /> Delete
          </Button>
        </div>
      </div>

      <header className="mt-4">
        <p className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
          {[archived && 'Archived', completed ? 'Completed' : 'In progress']
            .filter(Boolean)
            .join(' · ')}
        </p>
        <h1 className="mt-1 font-display text-4xl leading-tight break-words">{goal.title}</h1>
        <p className="mt-2 font-mono text-sm text-muted-foreground">
          Since {shortDate(goal.startDate, today)} · {targetWords(goal, today)}
        </p>
        {goal.description && (
          <p className="mt-3 max-w-prose whitespace-pre-wrap">{goal.description}</p>
        )}
      </header>

      <section aria-labelledby="goal-progress" className="mt-8">
        <h2 id="goal-progress" className="sr-only">
          Progress
        </h2>
        <div className="flex items-baseline justify-between gap-4">
          <p className="font-display text-5xl leading-none">{percent(progress.fraction)}</p>
          <p className="text-right font-mono text-sm text-muted-foreground">
            {progressWords(goal, milestones)}
          </p>
        </div>
        <div className="mt-4">
          <ProgressRule
            fraction={progress.fraction}
            pace={pace}
            label={ruleLabel(goal, milestones, today)}
          />
        </div>
        {pace !== null && (
          <p className="mt-3 flex items-center gap-2 font-mono text-xs text-muted-foreground">
            <span aria-hidden className="h-3 w-0.5 rounded-full bg-primary" />
            {percent(pace)} of the time to the target date has passed
            {progress.fraction >= pace ? ' · on pace' : ' · behind a steady pace'}
          </p>
        )}

        {ready && (
          <div className="mt-6 flex flex-wrap items-center gap-3 rounded-xl border border-foreground p-4">
            <p className="flex-1">
              {goal.kind === 'measurable' ? 'You reached the target.' : 'Every milestone is done.'}{' '}
              Mark the goal complete?
            </p>
            <Button onClick={() => void run(goals.setCompleted(goal.id, true), 'Goal completed.')}>
              <Check aria-hidden /> Mark goal complete
            </Button>
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {completed ? (
            <Button
              variant="outline"
              onClick={() => void run(goals.setCompleted(goal.id, false), 'Goal reopened.')}
            >
              <RotateCcw aria-hidden /> Reopen goal
            </Button>
          ) : (
            !ready && (
              <Button
                variant="outline"
                onClick={() => void run(goals.setCompleted(goal.id, true), 'Goal completed.')}
              >
                <Check aria-hidden /> Mark complete
              </Button>
            )
          )}
        </div>
      </section>

      {goal.kind === 'measurable' && (
        <section aria-labelledby="goal-values" className="mt-10">
          <h2 id="goal-values" className={cn(sectionLabel, 'mb-3')}>
            Progress log
          </h2>
          {!archived && !completed && <RecordValue goal={goal} today={today} />}
          <div className="mt-4">
            <ValueHistory goal={goal} today={today} />
          </div>
        </section>
      )}

      <section aria-labelledby="goal-milestones" className="mt-10">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="goal-milestones" className={sectionLabel}>
            Milestones
          </h2>
          {milestones.length > 0 && (
            <span className="font-mono text-xs text-muted-foreground">
              {progress.milestonesDone} of {plural(milestones.length, 'milestone', 'milestones')}
            </span>
          )}
        </div>
        {milestones.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {goal.kind === 'milestones'
              ? 'Add the steps on the way. Progress is the share of them done.'
              : 'Optional steps on the way, with dates if you like.'}
          </p>
        ) : (
          <ul className="mt-2 divide-y border-y" aria-label="Milestones">
            {milestones.map((milestone) => (
              <MilestoneRow
                key={`${milestone.id}-${milestone.title}-${milestone.dueDate}`}
                milestone={milestone}
                today={today}
                readOnly={archived}
              />
            ))}
          </ul>
        )}
        {!archived && <AddMilestone goalId={goal.id} />}
      </section>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete this goal?</AlertDialogTitle>
          <AlertDialogDescription>
            “{goal.title}”, its milestones and its progress log will be deleted. To keep them,
            archive the goal instead.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep goal</AlertDialogCancel>
            <AlertDialogAction destructive onClick={() => void remove()}>
              Delete goal
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
