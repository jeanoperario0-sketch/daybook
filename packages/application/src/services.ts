import { systemClock, type Clock } from '@daybook/core';
import { createJournalRepository } from '@daybook/database';
import { JournalService } from './journal/journal-service';
import { AppLockService, type LockServiceSupport } from './lock-service';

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
  // Entries deleted in an earlier session are removed for good once Daybook opens again.
  lock.addAfterUnlock(() => journal.purgeRemoved());
  return { clock, lock, journal };
};
