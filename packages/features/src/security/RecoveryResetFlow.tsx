import type { RecoveryOutcome } from '@daybook/application';
import { normalizeRecoveryKey } from '@daybook/security';
import { Button } from '@daybook/ui';
import { useId, useState } from 'react';
import { useLockSnapshot, useServices } from '../shared/services-context';
import { CoverLayout } from './CoverLayout';
import { CreatePinSteps } from './CreatePinSteps';
import { describeUnexpectedFailure, formatWait, pinProblemMessage } from './messages';
import { nextFrame, useNow } from './use-now';

const failureMessage = (outcome: Exclude<RecoveryOutcome, { ok: true }>): string => {
  switch (outcome.reason) {
    case 'invalid-recovery-key':
      return outcome.detail === 'format'
        ? 'A recovery key has 28 letters and digits, in seven groups of four.'
        : 'That key has a typing mistake. Check each group of four.';
    case 'incorrect':
      return 'That recovery key does not unlock this daybook.';
    case 'throttled':
      return `Too many wrong recovery keys. Try again in ${formatWait(outcome.retryAt - Date.now())}.`;
    case 'weak-pin':
      return pinProblemMessage[outcome.problem];
    case 'busy':
      return 'Daybook is open in another tab. Close it there, then try again.';
  }
};

/** Forgotten PIN: recovery key, then a new PIN. Works offline; nothing leaves the device. */
export function RecoveryResetFlow({ onCancel }: { onCancel: () => void }) {
  const { lock } = useServices().app;
  const { recoveryRetryAt } = useLockSnapshot();
  const now = useNow(recoveryRetryAt !== null);
  const [step, setStep] = useState<'key' | 'pin'>('key');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const waiting = recoveryRetryAt !== null && now < recoveryRetryAt;

  const reset = async (pin: string) => {
    setBusy(true);
    setError(null);
    await nextFrame();
    let failure: unknown = null;
    const outcome = await lock.resetPinWithRecoveryKey(recoveryKey, pin).catch((error: unknown) => {
      failure = error;
      return null;
    });
    setBusy(false);
    if (!outcome) return setError(describeUnexpectedFailure(failure));
    if (outcome.ok) return;
    setError(failureMessage(outcome));
    if (outcome.reason !== 'weak-pin') setStep('key');
  };

  if (step === 'pin') {
    return (
      <CoverLayout
        title="Choose a new PIN"
        description="Your recovery key will unlock your daybook with this new PIN."
      >
        <CreatePinSteps busy={busy} externalError={error} onConfirmed={reset} />
        <Button
          variant="link"
          className="mt-6 text-sidebar-muted-foreground"
          onClick={() => setStep('key')}
          disabled={busy}
        >
          Back
        </Button>
      </CoverLayout>
    );
  }

  return (
    <CoverLayout
      title="Use your recovery key"
      description="Enter the recovery key you wrote down when you set up Daybook."
    >
      <form
        className="flex w-full flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          if (normalizeRecoveryKey(recoveryKey).length !== 28) {
            setError('A recovery key has 28 letters and digits, in seven groups of four.');
            return;
          }
          setError(null);
          setStep('pin');
        }}
      >
        <label htmlFor={inputId} className="mb-2 text-left text-sm font-bold text-white">
          Recovery key
        </label>
        <input
          id={inputId}
          value={recoveryKey}
          onChange={(event) => {
            setRecoveryKey(event.target.value);
            setError(null);
          }}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="characters"
          spellCheck={false}
          disabled={waiting}
          placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
          aria-invalid={error ? true : undefined}
          className="w-full rounded-lg border border-white/20 bg-white/[0.06] px-4 py-3 text-center font-mono text-lg tracking-wider text-white uppercase placeholder:text-sidebar-muted-foreground/60 focus-visible:outline-sidebar-ribbon"
        />
        <p role="status" aria-live="polite" className="mt-3 min-h-10 text-sm text-sidebar-ribbon">
          {waiting
            ? `Too many wrong recovery keys. Try again in ${formatWait(recoveryRetryAt - now)}.`
            : error}
        </p>
        <Button
          type="submit"
          disabled={waiting || recoveryKey.trim() === ''}
          className="w-full bg-sidebar-ribbon text-sidebar hover:bg-sidebar-ribbon/90"
        >
          Continue
        </Button>
        <Button
          type="button"
          variant="link"
          className="mt-3 text-sidebar-muted-foreground"
          onClick={onCancel}
        >
          Back to PIN
        </Button>
      </form>
    </CoverLayout>
  );
}
