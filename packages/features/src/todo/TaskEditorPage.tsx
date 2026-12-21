import {
  createId,
  parseLocalDate,
  REPEAT_UNITS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type LocalDate,
  type RepeatUnit,
  type Task,
  type TaskCategoryId,
  type TaskContent,
  type TaskId,
  type TaskPriority,
  type TaskStatus,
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
import { ArrowLeft, SkipForward, Trash2 } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router';
import { today as todayDate } from '../journal/dates';
import { CategoryPicker } from '../shared/CategoryPicker';
import { ErrorState, LoadingLines } from '../shared/states';
import { field, fieldLabel, sectionLabel } from '../shared/styles';
import { useToast } from '../shared/toaster';
import { useTodoQuery, useTodos } from '../shared/use-journal-query';
import { describeDue, formatShort, PRIORITY_LABELS, STATUS_LABELS, unitWord } from './format';
import { useTaskActions } from './use-task-actions';

interface Draft {
  title: string;
  notes: string;
  categoryId: TaskCategoryId | null;
  priority: TaskPriority;
  dueDate: string;
  repeats: boolean;
  interval: string;
  unit: RepeatUnit;
  until: string;
  status: TaskStatus;
}

const toDraft = (task: Task | null, dueDate: LocalDate | null): Draft => ({
  title: task?.title ?? '',
  notes: task?.notes ?? '',
  categoryId: task?.categoryId ?? null,
  priority: task?.priority ?? 0,
  dueDate: task ? (task.dueDate ?? '') : (dueDate ?? ''),
  repeats: task?.repeat != null,
  interval: String(task?.repeat?.interval ?? 1),
  unit: task?.repeat?.unit ?? 'week',
  until: task?.repeat?.until ?? '',
  status: task?.status ?? 'pending',
});

const toContent = (draft: Draft): TaskContent => {
  const dueDate = parseLocalDate(draft.dueDate) ?? null;
  return {
    title: draft.title,
    notes: draft.notes,
    categoryId: draft.categoryId,
    priority: draft.priority,
    dueDate,
    repeat: draft.repeats
      ? {
          unit: draft.unit,
          interval: Number(draft.interval),
          until: parseLocalDate(draft.until) ?? null,
        }
      : null,
  };
};

const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

function History({ taskId, today }: { taskId: TaskId; today: LocalDate }) {
  const history = useTodoQuery((todos) => todos.completions({ taskId, limit: 50 }), [taskId]);
  if (history.status === 'error') {
    return <ErrorState message="Completion history could not be loaded." onRetry={history.retry} />;
  }
  if (!history.data) return <LoadingLines lines={1} />;
  if (history.data.length === 0) {
    return <p className="text-sm text-muted-foreground">Not completed yet.</p>;
  }
  return (
    <ul className="divide-y border-y text-sm" aria-label="Completion history">
      {history.data.map((entry) => (
        <li key={entry.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
          <span className="font-mono">{formatShort(entry.completedOn, today)}</span>
          <span>{entry.outcome === 'skipped' ? 'Skipped' : 'Completed'}</span>
          {entry.occurrenceDate && (
            <span className="font-mono text-xs text-muted-foreground">
              {entry.occurrenceDate === entry.completedOn
                ? 'on the due day'
                : entry.completedOn < entry.occurrenceDate
                  ? `early, due ${formatShort(entry.occurrenceDate, today)}`
                  : `late, due ${formatShort(entry.occurrenceDate, today)}`}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function TaskForm({ task, id }: { task: Task | null; id: TaskId }) {
  const todos = useTodos();
  const toast = useToast();
  const actions = useTaskActions();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const today = todayDate();
  const initial = toDraft(task, parseLocalDate(params.get('date') ?? '') ?? null);
  const [baseline, setBaseline] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [current, setCurrent] = useState(task);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const leaving = useRef(false);
  const ids = {
    title: useId(),
    notes: useId(),
    status: useId(),
    due: useId(),
    interval: useId(),
    unit: useId(),
    until: useId(),
  };
  const categories = useTodoQuery((service) => service.listCategories(), []);
  const dirty = !same(draft, baseline);

  // A completion from the list or a notice's Undo changes the stored task: follow it.
  const live = useTodoQuery((service) => service.get(id), [id]);
  if (live.data && current && live.data.version > current.version) {
    const fresh = live.data;
    setCurrent(fresh);
    setBaseline((old) => ({ ...old, status: fresh.status, dueDate: fresh.dueDate ?? '' }));
    setDraft((old) => ({ ...old, status: fresh.status, dueDate: fresh.dueDate ?? '' }));
  }

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !leaving.current && dirty && currentLocation.pathname !== nextLocation.pathname,
  );

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((old) => ({ ...old, [key]: value }));

  const goBack = () => {
    leaving.current = true;
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) void navigate(-1);
    else void navigate('/todo', { replace: true });
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    const content = toContent(draft);
    let saved = current
      ? await todos.update(current.id, current.version, content)
      : await todos.create(id, content);
    if (saved.ok && saved.value.status !== draft.status) {
      saved =
        draft.status === 'completed'
          ? await todos
              .complete(saved.value)
              .then((r) => (r.ok ? { ...r, value: r.value.task } : r))
          : await todos.setStatus(saved.value.id, draft.status as Exclude<TaskStatus, 'completed'>);
    }
    setSaving(false);
    if (!saved.ok) return setError(saved.error.message);
    toast({ message: `Saved “${saved.value.title}”.` });
    if (!current) return goBack();
    const fresh = saved.value;
    const next = toDraft(fresh, null);
    setCurrent(fresh);
    setBaseline(next);
    setDraft(next);
  };

  const remove = async () => {
    if (!current) return;
    const result = await todos.remove(current.id);
    if (!result.ok) return toast({ message: result.error.message });
    toast({
      message: `Deleted “${current.title}”.`,
      action: { label: 'Undo', run: () => void todos.restore(current.id) },
    });
    leaving.current = true;
    void navigate('/todo', { replace: true });
  };

  const content = toContent(draft);
  const due = describeDue(content.dueDate, today);
  const open = current && (current.status === 'pending' || current.status === 'in_progress');

  return (
    <form onSubmit={(event) => void save(event)} className="w-full max-w-2xl" noValidate>
      <div className="flex items-center justify-between gap-2">
        <Button asChild variant="ghost" className="-ml-3">
          <Link to="/todo">
            <ArrowLeft aria-hidden /> To-Do
          </Link>
        </Button>
        {current && (
          <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)}>
            <Trash2 aria-hidden /> Delete
          </Button>
        )}
      </div>

      <h1 className="mt-4 font-display text-4xl leading-tight">
        {current ? 'Edit task' : 'New task'}
      </h1>

      <div className="mt-6 grid gap-6">
        <div>
          <label htmlFor={ids.title} className={fieldLabel}>
            Title
          </label>
          <input
            id={ids.title}
            value={draft.title}
            maxLength={200}
            autoFocus={!current}
            required
            onChange={(event) => update('title', event.target.value)}
            className="h-12 w-full rounded-md border bg-card px-3 text-lg font-bold text-foreground"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={ids.status} className={fieldLabel}>
              Status
            </label>
            <select
              id={ids.status}
              value={draft.status}
              onChange={(event) => update('status', event.target.value as TaskStatus)}
              className={cn(field, 'w-full')}
            >
              {TASK_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status === 'completed' && draft.repeats
                    ? 'Completed (this occurrence)'
                    : STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span aria-hidden className={fieldLabel}>
              Category
            </span>
            <CategoryPicker
              value={draft.categoryId}
              categories={categories.data ?? []}
              onChange={(value) => update('categoryId', value)}
              onCreate={(name) => todos.createCategory(name)}
              className="h-10 w-full rounded-md"
            />
          </div>
        </div>

        <fieldset>
          <legend className={fieldLabel}>Priority</legend>
          <div className="inline-flex rounded-md border bg-card p-0.5">
            {TASK_PRIORITIES.map((priority) => (
              <label
                key={priority}
                className={cn(
                  'cursor-pointer rounded-[5px] px-3 py-1.5 text-sm has-focus-visible:outline-2 has-focus-visible:outline-ring',
                  draft.priority === priority
                    ? 'bg-foreground text-background'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <input
                  type="radio"
                  name="priority"
                  value={priority}
                  checked={draft.priority === priority}
                  onChange={() => update('priority', priority)}
                  className="sr-only"
                />
                {PRIORITY_LABELS[priority]}
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor={ids.due} className={fieldLabel}>
            Due date
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <input
              id={ids.due}
              type="date"
              value={draft.dueDate}
              onChange={(event) => update('dueDate', event.target.value)}
              className={field}
            />
            {draft.dueDate && (
              <Button type="button" variant="ghost" size="sm" onClick={() => update('dueDate', '')}>
                Clear date
              </Button>
            )}
            <span
              className={cn(
                'font-mono text-xs text-muted-foreground',
                due.tone === 'overdue' && 'text-destructive',
              )}
            >
              {due.text}
            </span>
          </div>
        </div>

        <fieldset className="rounded-lg border p-4">
          <legend className="px-1">
            <label className="flex items-center gap-2 font-bold">
              <input
                type="checkbox"
                checked={draft.repeats}
                onChange={(event) => {
                  const repeats = event.target.checked;
                  // A schedule starts from the due date, so a repeating task gets one.
                  setDraft((old) => ({
                    ...old,
                    repeats,
                    dueDate: repeats && !old.dueDate ? today : old.dueDate,
                  }));
                }}
                className="size-4 accent-[var(--ribbon)]"
              />
              Repeats
            </label>
          </legend>
          {draft.repeats ? (
            <div className="grid gap-4 sm:grid-cols-[auto_auto_1fr] sm:items-end">
              <div>
                <label htmlFor={ids.interval} className={fieldLabel}>
                  Every
                </label>
                <input
                  id={ids.interval}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={365}
                  value={draft.interval}
                  onChange={(event) => update('interval', event.target.value)}
                  className={cn(field, 'w-20')}
                />
              </div>
              <div>
                <label htmlFor={ids.unit} className={fieldLabel}>
                  Unit
                </label>
                <select
                  id={ids.unit}
                  value={draft.unit}
                  onChange={(event) => update('unit', event.target.value as RepeatUnit)}
                  className={field}
                >
                  {REPEAT_UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {unitWord(unit, Number(draft.interval) || 1)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={ids.until} className={fieldLabel}>
                  Until (optional)
                </label>
                <input
                  id={ids.until}
                  type="date"
                  value={draft.until}
                  min={draft.dueDate || undefined}
                  onChange={(event) => update('until', event.target.value)}
                  className={field}
                />
              </div>
              <p className="text-sm text-muted-foreground sm:col-span-3">
                {draft.dueDate
                  ? 'Completing or skipping it moves the due date to the next occurrence.'
                  : 'Choose a due date: the schedule starts from it.'}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Does not repeat.</p>
          )}
        </fieldset>

        <div>
          <label htmlFor={ids.notes} className={fieldLabel}>
            Notes
          </label>
          <textarea
            id={ids.notes}
            value={draft.notes}
            rows={5}
            maxLength={10000}
            onChange={(event) => update('notes', event.target.value)}
            className="w-full rounded-md border bg-card p-3 text-base text-foreground"
          />
        </div>

        {error && (
          <p role="alert" className="rounded-md border border-destructive/40 p-3 text-destructive">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={saving || (!!current && !dirty)}>
            {saving ? 'Saving…' : 'Save task'}
          </Button>
          {open && current.repeat && !dirty && (
            <Button type="button" variant="outline" onClick={() => void actions.skip(current)}>
              <SkipForward aria-hidden /> Skip this occurrence
            </Button>
          )}
          {!current && (
            <Button type="button" variant="ghost" onClick={goBack}>
              Cancel
            </Button>
          )}
        </div>
      </div>

      {current && (
        <section aria-labelledby="task-history" className="mt-12">
          <h2 id="task-history" className={cn(sectionLabel, 'mb-3')}>
            Completion history
          </h2>
          <History taskId={current.id} today={today} />
        </section>
      )}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogTitle>Delete this task?</AlertDialogTitle>
          <AlertDialogDescription>
            “{current?.title}” and its completion history are deleted. You can undo this until
            Daybook is next unlocked.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep task</AlertDialogCancel>
            <AlertDialogAction destructive onClick={() => void remove()}>
              Delete task
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={blocker.state === 'blocked'}
        onOpenChange={(isOpen) => {
          if (!isOpen && blocker.state === 'blocked') blocker.reset();
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Discard your changes?</AlertDialogTitle>
          <AlertDialogDescription>
            This task has changes that are not saved. If you leave now, they are lost.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              destructive
              onClick={() => {
                leaving.current = true;
                if (blocker.state === 'blocked') blocker.proceed();
              }}
            >
              Discard changes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}

/** `/todo/new` and `/todo/:taskId`: one task in a form. */
export default function TaskEditorPage() {
  const { taskId } = useParams();
  const [newId] = useState(() => createId<'task'>() as TaskId);
  const id = (taskId ?? newId) as TaskId;
  const task = useTodoQuery((todos) => (taskId ? todos.get(id) : Promise.resolve(null)), [taskId]);

  if (task.status === 'error') {
    return (
      <div className="w-full max-w-2xl">
        <ErrorState message="This task could not be loaded." onRetry={task.retry} />
      </div>
    );
  }
  if (task.data === undefined) {
    if (task.status === 'loading') return <LoadingLines className="w-full max-w-2xl" />;
    return (
      <div className="w-full max-w-2xl">
        <h1 className="font-display text-3xl">Task not found</h1>
        <p className="mt-2 text-muted-foreground">It may have been deleted.</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/todo">Back to To-Do</Link>
        </Button>
      </div>
    );
  }
  return <TaskForm key={id} task={task.data} id={id} />;
}
