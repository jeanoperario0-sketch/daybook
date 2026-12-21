import { systemClock, type Clock } from '@daybook/core';
import {
  createAttachmentRepository,
  createEventRepository,
  createGoalRepository,
  createGroceryRepository,
  createHabitRepository,
  createJournalRepository,
  createMoodRepository,
  createTodoRepository,
} from '@daybook/database';
import { openScratchDatabase } from '@daybook/database/web';
import { AutoBackupService, type AutoBackupOptions, type BackupFolder } from './backup/auto-backup';
import { BackupService } from './backup/backup-service';
import type { ScratchDatabaseFactory } from './backup/backup-staging';
import { EventService } from './calendar/event-service';
import { MediaService, type MediaSupport } from './media/media-service';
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
  /** File storage and image processing for attachments; null where the platform has none. */
  readonly media?: MediaSupport | null;
  /** Written into backups. */
  readonly appVersion?: string;
  /** An empty in-memory database where restores are rebuilt and checked. Defaults to SQLite WASM. */
  readonly openScratchDatabase?: ScratchDatabaseFactory;
  /** A folder outside the app for automatic backups (Android); null where there is none. */
  readonly backupFolder?: BackupFolder | null;
  /** Timing of automatic backups; tests shorten it. */
  readonly autoBackup?: AutoBackupOptions;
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
  /** Photos and voice notes. */
  readonly media: MediaService;
  /** Encrypted backup and restore. */
  readonly backup: BackupService;
  /** Automatic backups to a folder the person chose; null where the platform has no such folder. */
  readonly autoBackup: AutoBackupService | null;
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
  const media = new MediaService(
    createAttachmentRepository(() => lock.database()),
    dependencies.media ?? null,
    () => lock.contentKey('attachments'),
    clock,
  );
  const backup = new BackupService(lock, media, clock, {
    appVersion: dependencies.appVersion ?? '0.0.0',
    openScratch: dependencies.openScratchDatabase ?? (() => openScratchDatabase()),
    // After a restore every screen reloads from the replaced data.
    onRestored: () => {
      for (const service of [journal, todos, groceries, moods, habits, goals, events, media]) {
        service.refresh();
      }
    },
  });
  const autoBackup = dependencies.backupFolder
    ? new AutoBackupService(
        lock,
        backup,
        dependencies.backupFolder,
        [journal, todos, groceries, moods, habits, goals, events, media],
        clock,
        dependencies.autoBackup,
      )
    : null;
  // Records deleted in an earlier session are removed for good once Daybook opens again.
  lock.addAfterUnlock(() => journal.purgeRemoved());
  lock.addAfterUnlock(() => todos.purgeRemoved());
  lock.addAfterUnlock(() => groceries.purgeRemoved());
  lock.addAfterUnlock(() => moods.purgeRemoved());
  lock.addAfterUnlock(() => habits.purgeRemoved());
  lock.addAfterUnlock(() => goals.purgeRemoved());
  lock.addAfterUnlock(() => events.purgeRemoved());
  lock.addAfterUnlock(() => media.purgeRemoved());
  return {
    clock,
    lock,
    journal,
    todos,
    groceries,
    moods,
    habits,
    goals,
    events,
    media,
    backup,
    autoBackup,
  };
};
