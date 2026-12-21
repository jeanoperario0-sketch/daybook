import { systemClock, type Clock } from '@daybook/core';
import { AppLockService, type LockServiceSupport } from './lock-service';

/** Infrastructure the application layer needs; the shell builds one instance at start-up. */
export interface ApplicationDependencies {
  readonly clock: Clock;
  readonly security: LockServiceSupport;
}

export interface ApplicationServices {
  readonly clock: Clock;
  readonly lock: AppLockService;
}

export const createApplicationServices = (
  dependencies: ApplicationDependencies,
): ApplicationServices => {
  const clock = dependencies.clock ?? systemClock;
  return { clock, lock: new AppLockService(dependencies.security, clock) };
};
