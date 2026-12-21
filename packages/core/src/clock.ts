/** Source of the current time. Inject it so domain logic stays testable. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

/** A clock fixed at one instant, for tests. */
export const fixedClock = (instant: Date): Clock => ({ now: () => new Date(instant) });
