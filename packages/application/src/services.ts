import { systemClock, type Clock } from '@daybook/core';

/**
 * Infrastructure the application layer needs. Later phases add repositories
 * and security services here; the shell builds one instance at start-up.
 */
export interface ApplicationDependencies {
  readonly clock: Clock;
}

export interface ApplicationServices {
  readonly clock: Clock;
}

export const createApplicationServices = (
  dependencies: Partial<ApplicationDependencies> = {},
): ApplicationServices => ({
  clock: dependencies.clock ?? systemClock,
});
