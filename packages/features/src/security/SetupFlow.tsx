import { useState } from 'react';
import { useServices } from '../shared/services-context';
import { CoverLayout } from './CoverLayout';
import { CreatePinSteps } from './CreatePinSteps';
import { pinProblemMessage, unexpectedFailureMessage } from './messages';
import { nextFrame } from './use-now';

/** First run: choose a PIN. The recovery key is shown next, by RecoveryKeyFlow. */
interface SetupFlowProps {
  /** Called before the vault is created, so the gate keeps this screen up until the key arrives. */
  onStart: () => void;
  onRecoveryKey: (recoveryKey: string) => void;
  onFailed: () => void;
}

export function SetupFlow({ onStart, onRecoveryKey, onFailed }: SetupFlowProps) {
  const { lock } = useServices().app;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async (pin: string) => {
    setBusy(true);
    setError(null);
    onStart();
    await nextFrame();
    const outcome = await lock.setupPin(pin).catch(() => null);
    if (outcome?.ok) return onRecoveryKey(outcome.recoveryKey);
    setBusy(false);
    onFailed();
    if (!outcome) setError(unexpectedFailureMessage);
    else if (outcome.reason === 'weak-pin') setError(pinProblemMessage[outcome.problem]);
    else setError('Daybook is open in another tab. Close it there, then try again.');
  };

  return (
    <CoverLayout
      title="Choose a PIN"
      description="Your PIN locks Daybook on this device. Everything you write is encrypted with a key that only your PIN or your recovery key can unlock."
    >
      <CreatePinSteps
        enterLabel="Choose a six-digit PIN"
        confirmLabel="Type it again"
        busy={busy}
        externalError={error}
        onConfirmed={create}
      />
    </CoverLayout>
  );
}
