import { systemClock, type Clock } from '@daybook/core';
import {
  createEventRepository,
  createGoalRepository,
  createGroceryRepository,
  createHabitRepository,
  createJournalRepository,
  createMoodRepository,
  createTodoRepository,
} from '@daybook/database';
import { EventService } from './calendar/event-service';
import { GoalService } from './goals/goal-service';
import { HabitService } from './habits/habit-service';
import { MoodService } from './mood/mood-service';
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
  readonly moods: MoodService;
  readonly habits: HabitService;
  readonly goals: GoalService;
  readonly events: EventService;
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
  const moods = new MoodService(
    createMoodRepository(() => lock.database()),
    clock,
  );
  const habits = new HabitService(
    createHabitRepository(() => lock.database()),
    clock,
  );
  const goals = new GoalService(
    createGoalRepository(() => lock.database()),
    clock,
  );
  const events = new EventService(
    createEventRepository(() => lock.database()),
    clock,
  );
  // Records deleted in an earlier session are removed for good once Daybook opens again.
  lock.addAfterUnlock(() => journal.purgeRemoved());
  lock.addAfterUnlock(() => todos.purgeRemoved());
  lock.addAfterUnlock(() => groceries.purgeRemoved());
  lock.addAfterUnlock(() => moods.purgeRemoved());
  lock.addAfterUnlock(() => habits.purgeRemoved());
  lock.addAfterUnlock(() => goals.purgeRemoved());
  lock.addAfterUnlock(() => events.purgeRemoved());
  return { clock, lock, journal, todos, groceries, moods, habits, goals, events };
};
