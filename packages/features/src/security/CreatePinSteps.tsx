import { validatePin } from '@daybook/security';
import { useState } from 'react';
import { pinProblemMessage } from './messages';
import { PinPad } from './PinPad';

interface CreatePinStepsProps {
  /** Labels for the two steps. */
  enterLabel?: string;
  confirmLabel?: string;
  busy?: boolean | undefined;
  externalError?: string | null | undefined;
  onConfirmed: (pin: string) => void;
}

/** Choose a PIN, then type it again. Weak PINs are refused before the second step. */
export function CreatePinSteps({
  enterLabel = 'New PIN',
  confirmLabel = 'Confirm new PIN',
  busy,
  externalError,
  onConfirmed,
}: CreatePinStepsProps) {
  const [first, setFirst] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  const complete = (pin: string) => {
    if (first === null) {
      const check = validatePin(pin);
      setValue('');
      if (!check.ok) {
        setError(pinProblemMessage[check.problem]);
        return;
      }
      setError(null);
      setFirst(pin);
      return;
    }
    if (pin !== first) {
      setValue('');
      setFirst(null);
      setError('The PINs did not match. Choose your PIN again.');
      return;
    }
    onConfirmed(pin);
  };

  const shownError = error ?? externalError ?? null;
  return (
    <>
      <p className="mb-2 text-sm font-bold text-white">
        {first === null ? enterLabel : confirmLabel}
      </p>
      <PinPad
        key={first === null ? 'enter' : 'confirm'}
        label={first === null ? enterLabel : confirmLabel}
        value={value}
        onChange={(next) => {
          setValue(next);
          if (next) setError(null);
        }}
        onComplete={complete}
        disabled={busy}
        message={
          busy
            ? 'Securing your daybook…'
            : (shownError ?? (first === null ? null : 'Type the same six digits again.'))
        }
        tone={shownError && !busy ? 'error' : 'neutral'}
      />
    </>
  );
}
