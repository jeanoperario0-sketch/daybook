/** Failed-attempt record for one secret (the PIN, or the recovery key). */
export interface AttemptState {
  readonly failures: number;
  /** Epoch milliseconds of the most recent failed (or in-flight) attempt. */
  readonly lastFailureAt: number | null;
}

export const NO_ATTEMPTS: AttemptState = { failures: 0, lastFailureAt: null };

/** Attempts allowed before waiting begins. */
export const FREE_ATTEMPTS = 5;

/** Wait after the 5th, 6th, 7th, 8th and every later failure. Data is never wiped. */
export const LOCKOUT_DELAYS_MS = [30_000, 60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000] as const;

export const lockoutDelay = (failures: number): number =>
  failures < FREE_ATTEMPTS
    ? 0
    : LOCKOUT_DELAYS_MS[Math.min(failures - FREE_ATTEMPTS, LOCKOUT_DELAYS_MS.length - 1)]!;

/** When the next attempt is allowed, or null when it is allowed now regardless of time. */
export const nextAttemptAt = (state: AttemptState): number | null =>
  state.lastFailureAt === null || state.failures < FREE_ATTEMPTS
    ? null
    : state.lastFailureAt + lockoutDelay(state.failures);

export const isThrottled = (state: AttemptState, now: number): boolean => {
  const retryAt = nextAttemptAt(state);
  return retryAt !== null && now < retryAt;
};

export const attemptsBeforeLockout = (state: AttemptState): number =>
  Math.max(0, FREE_ATTEMPTS - state.failures);

export const recordFailure = (state: AttemptState, now: number): AttemptState => ({
  failures: state.failures + 1,
  lastFailureAt: now,
});
