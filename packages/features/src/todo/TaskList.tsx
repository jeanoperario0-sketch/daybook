import type { LocalDate, Task, TaskCategory } from '@daybook/core';
import { cn } from '@daybook/ui';
import { Repeat, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { fromLocalDate } from '../journal/dates';
import { tapHaptic } from '../shared/celebrations';
import { InkTick } from '../shared/delight';
import { describeDue, describeRepeat, PRIORITY_LABELS, STATUS_LABELS } from './format';
import { useTaskActions } from './use-task-actions';

const monthShort = new Intl.DateTimeFormat(undefined, { month: 'short' });

/**
 * The status box: an inked square the person ticks. Pending is empty, in
 * progress is half-filled, completed carries a tick, cancelled a cross.
 */
function StatusBox({ task }: { task: Task }) {
  const actions = useTaskActions();
  const [busy, setBusy] = useState(false);
  const [pressed, setPressed] = useState(false);
  const done = task.status === 'completed';
  const closed = done || task.status === 'cancelled';
  const run = async () => {
    if (busy) return;
    setBusy(true);
    if (!closed) {
      setPressed(true);
      tapHaptic();
    }
    await (closed ? actions.reopen(task) : actions.complete(task));
    setBusy(false);
  };
  return (
    <button
      type="button"
      onClick={() => void run()}
      disabled={busy}
      aria-label={closed ? `Reopen “${task.title}”` : `Complete “${task.title}”`}
      className="group/box -m-2 grid size-11 shrink-0 place-items-center rounded-md"
    >
      <span
        aria-hidden
        onAnimationEnd={() => setPressed(false)}
        className={cn(
          'relative grid size-5 place-items-center rounded-[4px] border-2 border-foreground/70 transition-colors group-hover/box:border-primary',
          pressed && 'ink-press',
          done && 'border-foreground bg-foreground text-background',
          task.status === 'cancelled' && 'border-muted-foreground text-muted-foreground',
        )}
      >
        {task.status === 'in_progress' && (
          <span className="absolute inset-x-0 bottom-0 h-1/2 bg-foreground/70" />
        )}
        {task.status !== 'cancelled' && <InkTick done={done} className="size-3.5" />}
        {task.status === 'cancelled' && <X className="size-3.5" strokeWidth={3} />}
      </span>
    </button>
  );
}

interface TaskListProps {
  tasks: readonly Task[];
  today: LocalDate;
  categories?: readonly TaskCategory[] | undefined;
  /** Accessible name for the list. */
  label: string;
}

/**
 * Tasks as ledger rows: the status box, the due day in a mono column, then
 * the task. The title opens the task.
 */
export function TaskList({ tasks, today, categories = [], label }: TaskListProps) {
  const categoryName = (id: string | null) => categories.find((c) => c.id === id)?.name;
  return (
    <ul aria-label={label} className="divide-y border-y">
      {tasks.map((task) => {
        const closed = task.status === 'completed' || task.status === 'cancelled';
        const due = describeDue(task.dueDate, today);
        const date = task.dueDate ? fromLocalDate(task.dueDate) : null;
        const meta = [
          task.status === 'in_progress' || task.status === 'cancelled'
            ? STATUS_LABELS[task.status]
            : null,
          task.priority > 0 ? `${PRIORITY_LABELS[task.priority]} priority` : null,
          categoryName(task.categoryId) ?? null,
        ].filter((item): item is string => item !== null);
        return (
          <li
            key={task.id}
            className="grid grid-cols-[1.75rem_3rem_minmax(0,1fr)] items-start gap-x-3 py-3"
          >
            <span className="pt-1.5">
              <StatusBox task={task} />
            </span>
            <span
              aria-hidden
              className={cn(
                'pt-1 text-center font-mono leading-none',
                due.tone === 'overdue' && !closed ? 'text-destructive' : 'text-foreground',
              )}
            >
              {date ? (
                <>
                  <span className="block text-xl">{date.getDate()}</span>
                  <span className="mt-1 block text-[0.6875rem] tracking-widest text-muted-foreground uppercase">
                    {monthShort.format(date)}
                  </span>
                </>
              ) : (
                <span className="block pt-1 text-muted-foreground">—</span>
              )}
            </span>
            <span className="min-w-0 py-1">
              <Link
                to={`/todo/${task.id}`}
                data-struck={closed}
                className={cn(
                  'block w-fit max-w-full truncate ink-strike font-bold hover:underline hover:decoration-primary hover:underline-offset-4',
                  closed && 'font-normal text-muted-foreground',
                )}
              >
                {task.title}
              </Link>
              <span className="mt-1 flex flex-wrap items-center gap-x-2 font-mono text-xs text-muted-foreground">
                {!closed && (
                  <span
                    className={cn(
                      due.tone === 'overdue' && 'font-bold text-destructive',
                      due.tone === 'today' && 'font-bold text-foreground',
                    )}
                  >
                    {due.text}
                  </span>
                )}
                {task.repeat && (
                  <span className="inline-flex items-center gap-1">
                    <Repeat className="size-3" aria-hidden />
                    {describeRepeat(task.repeat)}
                  </span>
                )}
                {meta.map((item) => (
                  <span key={item}>{item}</span>
                ))}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
