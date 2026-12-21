import type { Task } from '@daybook/core';
import { useCallback } from 'react';
import { useToast } from '../shared/toaster';
import { useTodos } from '../shared/use-journal-query';
import { formatShort } from './format';

/** Completing, skipping and reopening tasks, with a notice and Undo. */
export function useTaskActions() {
  const todos = useTodos();
  const toast = useToast();

  const reopen = useCallback(
    async (task: Pick<Task, 'id'>) => {
      const result = await todos.reopen(task.id);
      if (!result.ok) toast({ message: result.error.message });
      return result.ok;
    },
    [todos, toast],
  );

  const finish = useCallback(
    async (task: Task, outcome: 'completed' | 'skipped') => {
      const result = await todos.complete(task, outcome);
      if (!result.ok) {
        toast({ message: result.error.message });
        return false;
      }
      const next = result.value.task;
      const verb = outcome === 'skipped' ? 'Skipped' : 'Completed';
      const message =
        next.status === 'completed'
          ? `${verb} “${task.title}”.`
          : `${verb} “${task.title}”. Next due ${formatShort(next.dueDate!)}.`;
      toast({
        message,
        action: { label: 'Undo', run: () => void reopen(next) },
      });
      return true;
    },
    [todos, toast, reopen],
  );

  return {
    complete: (task: Task) => finish(task, 'completed'),
    skip: (task: Task) => finish(task, 'skipped'),
    reopen,
  };
}
