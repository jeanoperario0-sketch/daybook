import type { PinProblem } from '@daybook/security';

export const pinProblemMessage: Record<PinProblem, string> = {
  length: 'Enter all six digits.',
  digits: 'Use digits only.',
  'too-simple': 'Choose a PIN that is not one repeated digit or a run like 123456.',
};

/** "30 seconds", "5 minutes": the wait before the next attempt. */
export const formatWait = (ms: number): string => {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
};

/** A thrown failure, such as a part of the app that could not be fetched while offline. */
export const unexpectedFailureMessage =
  'Part of Daybook could not load. Go online once so Daybook can finish installing, then try again.';
