import {
  TASK_STATUSES,
  type TaskCategoryId,
  type TaskPriority,
  type TaskStatus,
} from '@daybook/core';
import type { TaskDueWindow, TaskQuery, TaskSort } from '@daybook/repositories';
import { Button, cn } from '@daybook/ui';
import { ArrowDownWideNarrow, ArrowLeft, ArrowUpNarrowWide, Plus, Search } from 'lucide-react';
import { useId } from 'react';
import { Link, useSearchParams } from 'react-router';
import { today as todayDate } from '../journal/dates';
import { EmptyState, ErrorState, LoadingLines } from '../shared/states';
import { field, fieldLabel, plural } from '../shared/styles';
import { useTodoQuery } from '../shared/use-journal-query';
import { PRIORITY_LABELS, STATUS_LABELS } from './format';
import { TaskList } from './TaskList';

type StatusFilter = 'open' | 'all' | TaskStatus;

const STATUS_FILTERS: readonly StatusFilter[] = ['open', ...TASK_STATUSES, 'all'];
const statusFilterLabel = (value: StatusFilter) =>
  value === 'open' ? 'Open' : value === 'all' ? 'All' : STATUS_LABELS[value];

const SORTS: Record<TaskSort, string> = {
  due: 'Due date',
  priority: 'Priority',
  created: 'Date added',
  title: 'Title',
};

const DUE_WINDOWS: Record<TaskDueWindow | '', string> = {
  '': 'Any time',
  overdue: 'Overdue',
  today: 'Due today',
  upcoming: 'Next 7 days',
  none: 'No due date',
};

/** `/todo/tasks`: every task, with search, filters and sorting kept in the address. */
export default function TodoTasksPage() {
  const today = todayDate();
  const [params, setParams] = useSearchParams();
  const ids = {
    search: useId(),
    category: useId(),
    priority: useId(),
    due: useId(),
    sort: useId(),
  };

  const text = params.get('q') ?? '';
  const status = (STATUS_FILTERS as readonly string[]).includes(params.get('status') ?? '')
    ? (params.get('status') as StatusFilter)
    : 'open';
  const categoryId = (params.get('category') || undefined) as TaskCategoryId | undefined;
  const minPriority = Number(params.get('priority') ?? 0) as TaskPriority;
  const due = (params.get('due') ?? '') as TaskDueWindow | '';
  const sort = (params.get('sort') ?? 'due') as TaskSort;
  const descending = params.get('dir') === 'desc';

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const query: TaskQuery = {
    text,
    today,
    sort,
    descending,
    limit: 200,
    ...(status === 'open'
      ? { statuses: ['pending', 'in_progress'] }
      : status === 'all'
        ? {}
        : { statuses: [status] }),
    ...(categoryId ? { categoryId } : {}),
    ...(minPriority ? { minPriority } : {}),
    ...(due ? { due } : {}),
  };
  const tasks = useTodoQuery(
    (todos) => todos.search(query),
    [text, status, categoryId, minPriority, due, today, sort, descending],
  );
  const categories = useTodoQuery((todos) => todos.listCategories(), []);

  return (
    <div className="w-full max-w-3xl">
      <Button asChild variant="ghost" className="-ml-3">
        <Link to="/todo">
          <ArrowLeft aria-hidden /> To-Do
        </Link>
      </Button>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-4xl leading-tight md:text-5xl">Tasks</h1>
        <Button asChild>
          <Link to="/todo/new">
            <Plus aria-hidden /> New task
          </Link>
        </Button>
      </div>

      <div role="search" className="mt-6 grid gap-4">
        <div className="relative">
          <label htmlFor={ids.search} className="sr-only">
            Search tasks
          </label>
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground"
          />
          <input
            id={ids.search}
            type="search"
            value={text}
            onChange={(event) => set('q', event.target.value)}
            placeholder="Search titles and notes"
            className="h-12 w-full rounded-lg border bg-card pr-3 pl-11 text-base text-foreground"
          />
        </div>

        <div role="group" aria-label="Status" className="flex flex-wrap gap-2">
          {STATUS_FILTERS.map((value) => (
            <Button
              key={value}
              size="sm"
              variant="outline"
              aria-pressed={status === value}
              onClick={() => set('status', value === 'open' ? '' : value)}
              className={cn(
                'rounded-full',
                status === value &&
                  'border-foreground bg-foreground text-background hover:bg-foreground/90 hover:text-background',
              )}
            >
              {statusFilterLabel(value)}
            </Button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label htmlFor={ids.category} className={fieldLabel}>
              Category
            </label>
            <select
              id={ids.category}
              value={categoryId ?? ''}
              onChange={(event) => set('category', event.target.value)}
              className={cn(field, 'w-full')}
            >
              <option value="">All categories</option>
              {categories.data?.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={ids.priority} className={fieldLabel}>
              Priority
            </label>
            <select
              id={ids.priority}
              value={minPriority}
              onChange={(event) =>
                set('priority', event.target.value === '0' ? '' : event.target.value)
              }
              className={cn(field, 'w-full')}
            >
              <option value={0}>Any priority</option>
              <option value={1}>{PRIORITY_LABELS[1]} or higher</option>
              <option value={2}>{PRIORITY_LABELS[2]} or higher</option>
              <option value={3}>{PRIORITY_LABELS[3]} only</option>
            </select>
          </div>
          <div>
            <label htmlFor={ids.due} className={fieldLabel}>
              Due
            </label>
            <select
              id={ids.due}
              value={due}
              onChange={(event) => set('due', event.target.value)}
              className={cn(field, 'w-full')}
            >
              {Object.entries(DUE_WINDOWS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={ids.sort} className={fieldLabel}>
              Sort by
            </label>
            <div className="flex gap-1">
              <select
                id={ids.sort}
                value={sort}
                onChange={(event) =>
                  set('sort', event.target.value === 'due' ? '' : event.target.value)
                }
                className={cn(field, 'w-full min-w-0')}
              >
                {Object.entries(SORTS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <Button
                variant="outline"
                size="icon"
                className="shrink-0"
                onClick={() => set('dir', descending ? '' : 'desc')}
                aria-label={
                  descending
                    ? 'Sorted descending. Sort ascending'
                    : 'Sorted ascending. Sort descending'
                }
              >
                {descending ? (
                  <ArrowDownWideNarrow aria-hidden />
                ) : (
                  <ArrowUpNarrowWide aria-hidden />
                )}
              </Button>
            </div>
          </div>
        </div>
      </div>

      <section
        aria-labelledby="todo-results"
        className="mt-8"
        aria-busy={tasks.status === 'loading'}
      >
        <h2
          id="todo-results"
          className="font-mono text-xs tracking-widest text-muted-foreground uppercase"
          aria-live="polite"
        >
          {tasks.data ? plural(tasks.data.total, 'task', 'tasks') : 'Loading tasks'}
        </h2>
        <div className="mt-3">
          {tasks.status === 'error' ? (
            <ErrorState message="Tasks could not be loaded." onRetry={tasks.retry} />
          ) : !tasks.data ? (
            <LoadingLines />
          ) : tasks.data.tasks.length === 0 ? (
            <EmptyState title="No tasks match." art="search">
              Clear the search or choose another status to see more.
            </EmptyState>
          ) : (
            <TaskList
              tasks={tasks.data.tasks}
              today={today}
              categories={categories.data}
              label="Tasks"
            />
          )}
        </div>
      </section>
    </div>
  );
}
