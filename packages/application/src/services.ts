import { systemClock, type Clock } from '@daybook/core';
import {
  createGroceryRepository,
  createJournalRepository,
  createTodoRepository,
} from '@daybook/database';
import { GroceryService } from './groceries/grocery-service';
import { JournalService } from './journal/journal-service';
import { AppLockService, type LockServiceSupport } from './lock-service';
import { TodoService } from './todo/todo-service';

/** Infrastructure the application layer needs; the shell builds one instance at start-up. */
export interface ApplicationDependencies {
  readonly clock: Clock;
  readonly security: LockServiceSupport;
}

export interface ApplicationServices {
  readonly clock: Clock;
  readonly lock: AppLockService;
  /** Journal use cases. Reads and writes need Daybook to be unlocked. */
  readonly journal: JournalService;
  readonly todos: TodoService;
  readonly groceries: GroceryService;
}

export const createApplicationServices = (
  dependencies: ApplicationDependencies,
): ApplicationServices => {
  const clock = dependencies.clock ?? systemClock;
  const lock = new AppLockService(dependencies.security, clock);
  const journal = new JournalService(
    createJournalRepository(() => lock.database()),
    clock,
  );
  const todos = new TodoService(
    createTodoRepository(() => lock.database()),
    clock,
  );
  const groceries = new GroceryService(
    createGroceryRepository(() => lock.database()),
    clock,
  );
  // Records deleted in an earlier session are removed for good once Daybook opens again.
  lock.addAfterUnlock(() => journal.purgeRemoved());
  lock.addAfterUnlock(() => todos.purgeRemoved());
  lock.addAfterUnlock(() => groceries.purgeRemoved());
  return { clock, lock, journal, todos, groceries };
};
