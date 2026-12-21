import type { UnlockOutcome } from '@daybook/application';
import { useState } from 'react';
import { useLockSnapshot, useServices } from '../shared/services-context';
import { CoverLayout } from './CoverLayout';
import { describeUnexpectedFailure, formatWait } from './messages';
import { PinPad } from './PinPad';
import { RecoveryResetFlow } from './RecoveryResetFlow';
import { nextFrame, useNow } from './use-now';

const outcomeMessage = (outcome: Exclude<UnlockOutcome, { ok: true }>): string => {
  switch (outcome.reason) {
    case 'incorrect':
      return outcome.attemptsRemaining > 0
        ? `That PIN is not right. ${outcome.attemptsRemaining} ${outcome.attemptsRemaining === 1 ? 'try' : 'tries'} left before a wait.`
        : 'That PIN is not right.';
    case 'throttled':
      return 'Too many wrong PINs.';
    case 'busy':
      return 'Daybook is open in another tab. Close it there, then try again.';
  }
};

/** Shown at start-up and after every lock. */
export function LockScreen() {
  const { lock } = useServices().app;
  const snapshot = useLockSnapshot();
  const [pin, setPin] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recovering, setRecovering] = useState(false);

  const retryAt = snapshot.pinAttempts.retryAt;
  const now = useNow(retryAt !== null);
  const waiting = retryAt !== null && now < retryAt;

  if (recovering) return <RecoveryResetFlow onCancel={() => setRecovering(false)} />;

  const submit = async (value: string) => {
    setChecking(true);
    setError(null);
    await nextFrame();
    let failure: unknown = null;
    const outcome = await lock.unlock(value).catch((error: unknown) => {
      failure = error;
      return null;
    });
    setPin('');
    setChecking(false);
    if (!outcome) setError(describeUnexpectedFailure(failure));
    else if (!outcome.ok) setError(outcomeMessage(outcome));
  };

  const description =
    snapshot.lockReason === 'idle'
      ? 'Locked after a period without use. Enter your PIN to continue.'
      : 'Enter your PIN to open your daybook.';

  const message = checking
    ? 'Checking…'
    : waiting
      ? `${error ?? 'Too many wrong PINs.'} Try again in ${formatWait(retryAt - now)}.`
      : error;

  return (
    <CoverLayout title="Daybook is locked" description={description}>
      <PinPad
        label="PIN"
        value={pin}
        onChange={(value) => {
          setPin(value);
          if (value) setError(null);
        }}
        onComplete={submit}
        disabled={checking || waiting}
        message={message}
        tone={error && !checking ? 'error' : 'neutral'}
      />
      <button
        type="button"
        onClick={() => setRecovering(true)}
        className="mt-8 rounded-md px-3 py-2 text-sm text-sidebar-muted-foreground underline-offset-4 hover:text-white hover:underline"
      >
        Forgot your PIN?
      </button>
    </CoverLayout>
  );
}
