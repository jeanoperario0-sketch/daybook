import { addDays, createId, type LocalDate, type TaskId } from '@daybook/core';
import { Button } from '@daybook/ui';
import { ListFilter, Plus } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { today as todayDate } from '../journal/dates';
import { EmptyState, ErrorState, LoadingLines } from '../shared/states';
import { field, plural, sectionLabel } from '../shared/styles';
import { useToast } from '../shared/toaster';
import { useTodoQuery, useTodos } from '../shared/use-journal-query';
import { CompletionStrip } from './CompletionStrip';
import { formatShort } from './format';
import { todoModule } from './module';
import { TaskList } from './TaskList';

function Section({
  id,
  title,
  count,
  children,
}: {
  id: string;
  title: string;
  count?: number | undefined;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-2 flex items-baseline justify-between gap-4">
        <h2 id={id} className={sectionLabel}>
          {title}
        </h2>
        {count !== undefined && (
          <span className="font-mono text-xs text-muted-foreground">{count}</span>
        )}
      </div>
      {children}
    </section>
  );
}

type QuickDue = 'today' | 'tomorrow' | 'none';

function QuickAdd({ today }: { today: LocalDate }) {
  const todos = useTodos();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState<QuickDue>('today');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  const dueId = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const result = await todos.create(createId<'task'>() as TaskId, {
      title,
      notes: '',
      categoryId: null,
      priority: 0,
      dueDate: due === 'none' ? null : due === 'today' ? today : addDays(today, 1),
      repeat: null,
    });
    setBusy(false);
    if (!result.ok) return setError(result.error.message);
    setTitle('');
    setError(null);
    toast({ message: `Added “${result.value.title}”.` });
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="rounded-xl border bg-card p-3">
      <div className="flex flex-wrap gap-2">
        <label htmlFor={inputId} className="sr-only">
          New task
        </label>
        <input
          id={inputId}
          value={title}
          maxLength={200}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Add a task"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className="h-11 min-w-0 flex-1 basis-56 rounded-md border bg-background px-3 text-base text-foreground placeholder:text-muted-foreground"
        />
        <label htmlFor={dueId} className="sr-only">
          Due
        </label>
        <select
          id={dueId}
          value={due}
          onChange={(event) => setDue(event.target.value as QuickDue)}
          className={`${field} h-11`}
        >
          <option value="today">Due today</option>
          <option value="tomorrow">Due tomorrow</option>
          <option value="none">No due date</option>
        </select>
        <Button type="submit" className="h-11" disabled={busy || !title.trim()}>
          <Plus aria-hidden /> Add task
        </Button>
      </div>
      {error && (
        <p id={`${inputId}-error`} role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

function CompletionPanel({ today }: { today: LocalDate }) {
  const stats = useTodoQuery((todos) => todos.stats(), []);
  const counts = useTodoQuery(
    (todos) => todos.completionsByDay(addDays(today, -13), today),
    [today],
  );
  const onTime =
    stats.data && stats.data.withDueLast30 > 0
      ? Math.round((stats.data.onTimeLast30 / stats.data.withDueLast30) * 100)
      : null;
  return (
    <section aria-labelledby="todo-progress">
      <h2 id="todo-progress" className={sectionLabel}>
        Last two weeks
      </h2>
      {stats.status === 'error' || counts.status === 'error' ? (
        <ErrorState
          message="Completion statistics could not be loaded."
          onRetry={() => {
            stats.retry();
            counts.retry();
          }}
        />
      ) : (
        <>
          <dl className="mt-3 grid grid-cols-2 gap-4">
            <div>
              <dt className="text-sm text-muted-foreground">Completed this week</dt>
              <dd className="font-display text-3xl">{stats.data?.completedLast7 ?? '–'}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">On time, last 30 days</dt>
              <dd className="font-display text-3xl">{onTime === null ? '–' : `${onTime}%`}</dd>
            </div>
          </dl>
          <div className="mt-4">
            <CompletionStrip counts={counts.data ?? []} today={today} />
          </div>
          {stats.data && (
            <p className="mt-2 font-mono text-xs text-muted-foreground">
              {plural(stats.data.completedLast30, 'task', 'tasks')} completed in 30 days
              {stats.data.withDueLast30 > 0 &&
                ` · ${stats.data.onTimeLast30} of ${stats.data.withDueLast30} by the due date`}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function RecentlyCompleted({ today }: { today: LocalDate }) {
  const completions = useTodoQuery((todos) => todos.completions({ limit: 6 }), []);
  return (
    <section aria-labelledby="todo-done">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 id="todo-done" className={sectionLabel}>
          Completed
        </h2>
        <Link
          to="/todo/tasks?status=completed"
          className="text-sm font-bold text-primary hover:underline"
        >
          All completed
        </Link>
      </div>
      {completions.status === 'error' ? (
        <ErrorState message="Completed tasks could not be loaded." onRetry={completions.retry} />
      ) : !completions.data ? (
        <LoadingLines lines={2} />
      ) : completions.data.length === 0 ? (
        <EmptyState title="Nothing completed yet." art="tasks">
          Tick a task's box when it is done. It shows up here.
        </EmptyState>
      ) : (
        <ul className="divide-y border-y" aria-label="Recently completed">
          {completions.data.map((completion) => (
            <li key={completion.id} className="flex items-baseline gap-3 py-2.5 text-sm">
              <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground">
                {completion.completedOn === today
                  ? 'Today'
                  : formatShort(completion.completedOn, today)}
              </span>
              <Link
                to={`/todo/${completion.taskId}`}
                className="min-w-0 flex-1 truncate hover:underline"
              >
                {completion.taskTitle}
              </Link>
              {completion.outcome === 'skipped' && (
                <span className="font-mono text-xs text-muted-foreground">Skipped</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** `/todo`: what is overdue, due today and coming up, with recent progress. */
export default function TodoHomePage() {
  const today = todayDate();
  const stats = useTodoQuery((todos) => todos.stats(), []);
  const categories = useTodoQuery((todos) => todos.listCategories(), []);
  const open = ['pending', 'in_progress'] as const;
  const overdue = useTodoQuery(
    (todos) => todos.search({ statuses: open, due: 'overdue', today, limit: 100 }),
    [today],
  );
  const dueToday = useTodoQuery(
    (todos) => todos.search({ statuses: open, due: 'today', today, limit: 100 }),
    [today],
  );
  const upcoming = useTodoQuery(
    (todos) =>
      todos.search({ statuses: open, due: 'upcoming', today, upcomingDays: 7, limit: 100 }),
    [today],
  );
  const someday = useTodoQuery(
    (todos) =>
      todos.search({
        statuses: open,
        due: 'none',
        today,
        sort: 'priority',
        descending: true,
        limit: 8,
      }),
    [today],
  );

  const list = (query: typeof overdue, label: string, empty: ReactNode, retryMessage: string) =>
    query.status === 'error' ? (
      <ErrorState message={retryMessage} onRetry={query.retry} />
    ) : !query.data ? (
      <LoadingLines lines={2} />
    ) : query.data.tasks.length === 0 ? (
      empty
    ) : (
      <TaskList tasks={query.data.tasks} today={today} categories={categories.data} label={label} />
    );

  return (
    <div className="w-full max-w-6xl">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl leading-tight md:text-5xl">{todoModule.title}</h1>
          <p className="mt-2 font-mono text-sm text-muted-foreground" aria-live="polite">
            {stats.data
              ? [
                  plural(stats.data.open, 'open task', 'open tasks'),
                  stats.data.overdue ? `${stats.data.overdue} overdue` : null,
                  `${stats.data.dueToday} due today`,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : ' '}
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link to="/todo/tasks">
              <ListFilter aria-hidden /> All tasks
            </Link>
          </Button>
          <Button asChild>
            <Link to="/todo/new">
              <Plus aria-hidden /> New task
            </Link>
          </Button>
        </div>
      </header>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
        <div className="grid content-start gap-10">
          <QuickAdd today={today} />

          {overdue.data && overdue.data.total > 0 && (
            <Section id="todo-overdue" title="Overdue" count={overdue.data.total}>
              {list(overdue, 'Overdue tasks', null, 'Overdue tasks could not be loaded.')}
            </Section>
          )}

          <Section id="todo-today" title="Today" count={dueToday.data?.total}>
            {list(
              dueToday,
              "Today's tasks",
              <EmptyState title="Nothing due today." art="tasks">
                Add a task above, or pick one from the days ahead.
              </EmptyState>,
              "Today's tasks could not be loaded.",
            )}
          </Section>

          <Section id="todo-upcoming" title="Next 7 days" count={upcoming.data?.total}>
            {list(
              upcoming,
              'Upcoming tasks',
              <EmptyState title="Nothing due this week." />,
              'Upcoming tasks could not be loaded.',
            )}
          </Section>

          {someday.data && someday.data.total > 0 && (
            <Section id="todo-someday" title="No due date" count={someday.data.total}>
              {list(someday, 'Tasks without a due date', null, 'Tasks could not be loaded.')}
            </Section>
          )}
        </div>

        <aside className="grid content-start gap-10" aria-label="Progress">
          <CompletionPanel today={today} />
          <RecentlyCompleted today={today} />
        </aside>
      </div>
    </div>
  );
}
