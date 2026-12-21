import { normalizeRecoveryKey } from '@daybook/security';
import { Button } from '@daybook/ui';
import { useId, useState } from 'react';
import { useServices } from '../shared/services-context';
import { CoverLayout } from './CoverLayout';
import { describeUnexpectedFailure, formatWait } from './messages';
import { PinPad } from './PinPad';
import { nextFrame } from './use-now';

interface RecoveryKeyFlowProps {
  /** Key just created at setup. When null, the flow asks for the PIN and creates a new key. */
  initialKey: string | null;
  onDone: () => void;
  /** Offered only before a new key is created. */
  onCancel?: () => void;
}

const inputClass =
  'w-full rounded-lg border border-white/20 bg-white/[0.06] px-4 py-3 text-center font-mono text-lg tracking-wider text-white uppercase placeholder:text-sidebar-muted-foreground/60 focus-visible:outline-sidebar-ribbon';

/**
 * Shows the recovery key once, then asks the person to type it back, so a
 * mistake in writing it down is caught now rather than when it is needed.
 */
export function RecoveryKeyFlow({ initialKey, onDone, onCancel }: RecoveryKeyFlowProps) {
  const { lock } = useServices().app;
  const [recoveryKey, setRecoveryKey] = useState(initialKey);
  const [step, setStep] = useState<'show' | 'verify'>('show');
  const [pin, setPin] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();

  if (!recoveryKey) {
    const create = async (value: string) => {
      setBusy(true);
      setError(null);
      await nextFrame();
      let failure: unknown = null;
      const outcome = await lock.createNewRecoveryKey(value).catch((error: unknown) => {
        failure = error;
        return null;
      });
      setPin('');
      setBusy(false);
      if (!outcome) setError(describeUnexpectedFailure(failure));
      else if (outcome.ok) setRecoveryKey(outcome.recoveryKey);
      else if (outcome.reason === 'throttled')
        setError(`Too many wrong PINs. Try again in ${formatWait(outcome.retryAt - Date.now())}.`);
      else setError('That PIN is not right.');
    };
    return (
      <CoverLayout
        title="Create a recovery key"
        description="Enter your PIN to create a new recovery key. Any earlier recovery key stops working."
      >
        <PinPad
          label="PIN"
          value={pin}
          onChange={setPin}
          onComplete={create}
          disabled={busy}
          message={busy ? 'Checking…' : error}
          tone={error ? 'error' : 'neutral'}
        />
        {onCancel && (
          <Button variant="link" className="mt-6 text-sidebar-muted-foreground" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </CoverLayout>
    );
  }

  if (step === 'show') {
    return (
      <CoverLayout
        title="Your recovery key"
        description="If you forget your PIN, this key is the only way back into your daybook. Daybook cannot show it again and no one can reset it for you."
      >
        <ol
          aria-label="Recovery key, in groups of four"
          className="grid w-full grid-cols-2 gap-2 sm:grid-cols-3"
        >
          {recoveryKey.split('-').map((group, index) => (
            <li
              key={index}
              className="rounded-md bg-white/[0.08] py-2.5 font-mono text-xl tracking-[0.2em] text-white"
            >
              {group}
            </li>
          ))}
        </ol>
        <ul className="mt-6 grid gap-2 text-left text-sm text-sidebar-muted-foreground">
          <li>Write it on paper and keep it somewhere safe, away from this device.</li>
          <li>Do not store it in a screenshot, photo or note on this device.</li>
        </ul>
        <Button
          className="mt-8 w-full bg-sidebar-ribbon text-sidebar hover:bg-sidebar-ribbon/90"
          onClick={() => setStep('verify')}
        >
          I have written it down
        </Button>
      </CoverLayout>
    );
  }

  const verify = async () => {
    if (normalizeRecoveryKey(typed) !== normalizeRecoveryKey(recoveryKey)) {
      setError('That does not match. Check each group of four and try again.');
      return;
    }
    setBusy(true);
    await lock.markRecoveryKeyVerified();
    setRecoveryKey(null);
    onDone();
  };

  return (
    <CoverLayout
      title="Check your recovery key"
      description="Type the key from your paper copy to confirm it is written down correctly."
    >
      <form
        className="flex w-full flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          void verify();
        }}
      >
        <label htmlFor={inputId} className="mb-2 text-left text-sm font-bold text-white">
          Recovery key
        </label>
        <input
          id={inputId}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setError(null);
          }}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
          aria-invalid={error ? true : undefined}
          className={inputClass}
        />
        <p role="status" aria-live="polite" className="mt-3 min-h-10 text-sm text-sidebar-ribbon">
          {error}
        </p>
        <Button
          type="submit"
          disabled={busy || typed.trim() === ''}
          className="w-full bg-sidebar-ribbon text-sidebar hover:bg-sidebar-ribbon/90"
        >
          Confirm recovery key
        </Button>
        <Button
          type="button"
          variant="link"
          className="mt-3 text-sidebar-muted-foreground"
          onClick={() => setStep('show')}
        >
          Show the key again
        </Button>
      </form>
    </CoverLayout>
  );
}
