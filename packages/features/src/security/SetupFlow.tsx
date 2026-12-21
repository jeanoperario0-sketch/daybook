import { Button } from '@daybook/ui';
import { useState } from 'react';
import { ChooseBackup, type ChosenBackup } from '../backup/ChooseBackup';
import { RestoreLedger } from '../backup/RestoreLedger';
import { useServices } from '../shared/services-context';
import { CoverLayout } from './CoverLayout';
import { CreatePinSteps } from './CreatePinSteps';
import { describeUnexpectedFailure, pinProblemMessage } from './messages';
import { nextFrame } from './use-now';

/** First run: choose a PIN. The recovery key is shown next, by RecoveryKeyFlow. */
interface SetupFlowProps {
  /** Called before the vault is created, so the gate keeps this screen up until the key arrives. */
  onStart: () => void;
  onRecoveryKey: (recoveryKey: string) => void;
  /** A backup was restored (or the person chose to go on without it): open Daybook. */
  onRestored: () => void;
  onFailed: () => void;
}

export function SetupFlow({ onStart, onRecoveryKey, onRestored, onFailed }: SetupFlowProps) {
  const { lock } = useServices().app;
  const [restoring, setRestoring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async (pin: string) => {
    setBusy(true);
    setError(null);
    onStart();
    await nextFrame();
    let failure: unknown = null;
    const outcome = await lock.setupPin(pin).catch((error: unknown) => {
      failure = error;
      return null;
    });
    if (outcome?.ok) return onRecoveryKey(outcome.recoveryKey);
    setBusy(false);
    onFailed();
    if (!outcome) setError(describeUnexpectedFailure(failure));
    else if (outcome.reason === 'weak-pin') setError(pinProblemMessage[outcome.problem]);
    else setError('Daybook is open in another tab. Close it there, then try again.');
  };

  if (restoring) {
    return (
      <RestoreOnNewDevice
        onStart={onStart}
        onRestored={onRestored}
        onFailed={onFailed}
        onCancel={() => setRestoring(false)}
      />
    );
  }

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
      <Button
        variant="link"
        className="mt-6 text-sidebar-muted-foreground"
        onClick={() => setRestoring(true)}
        disabled={busy}
      >
        Restore from a backup
      </Button>
    </CoverLayout>
  );
}

type Step =
  | { readonly name: 'choose' }
  | { readonly name: 'review'; readonly chosen: ChosenBackup }
  | { readonly name: 'pin'; readonly chosen: ChosenBackup }
  | { readonly name: 'failed'; readonly chosen: ChosenBackup; readonly message: string };

/**
 * A new installation set up from a backup: the backup is opened and checked
 * with the recovery key first, then a PIN is chosen, then the backup is
 * restored. The recovery key stays the same, so the person's written copy
 * keeps working. Nothing needs a network or the old device.
 */
function RestoreOnNewDevice({
  onStart,
  onRestored,
  onFailed,
  onCancel,
}: {
  onStart: () => void;
  onRestored: () => void;
  onFailed: () => void;
  onCancel: () => void;
}) {
  const { lock, backup } = useServices().app;
  const [step, setStep] = useState<Step>({ name: 'choose' });
  const [busy, setBusy] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  const restore = async (chosen: ChosenBackup) => {
    const restored = await backup.applyRestore(chosen.preview.id).catch(() => null);
    setBusy(false);
    if (restored?.ok) return onRestored();
    setStep({
      name: 'failed',
      chosen,
      message:
        restored?.error.message ??
        'The backup could not be restored. Your new Daybook is set up and empty.',
    });
  };

  const create = async (chosen: ChosenBackup, pin: string) => {
    setBusy(true);
    setPinError(null);
    onStart();
    await nextFrame();
    let failure: unknown = null;
    const outcome = await lock
      .setupPin(pin, { recoveryKey: chosen.recoveryKey })
      .catch((error: unknown) => {
        failure = error;
        return null;
      });
    if (outcome?.ok) return restore(chosen);
    setBusy(false);
    onFailed();
    if (!outcome) setPinError(describeUnexpectedFailure(failure));
    else if (outcome.reason === 'weak-pin') setPinError(pinProblemMessage[outcome.problem]);
    else if (outcome.reason === 'busy') {
      setPinError('Daybook is open in another tab. Close it there, then try again.');
    } else setStep({ name: 'choose' });
  };

  switch (step.name) {
    case 'choose':
      return (
        <CoverLayout
          title="Restore from a backup"
          description="Choose a Daybook backup file and type the recovery key that opens it. Nothing leaves this device."
        >
          <ChooseBackup
            tone="cover"
            onChecked={(chosen) => setStep({ name: 'review', chosen })}
            onCancel={() => {
              backup.discardRestore();
              onCancel();
            }}
            cancelLabel="Start with an empty Daybook"
          />
        </CoverLayout>
      );
    case 'review':
      return (
        <CoverLayout
          title="This backup is complete"
          description="Every record and file was checked. Choose a PIN next, and Daybook restores it."
        >
          <RestoreLedger preview={step.chosen.preview} tone="cover" />
          <Button
            className="mt-8 w-full bg-sidebar-ribbon text-sidebar hover:bg-sidebar-ribbon/90"
            onClick={() => setStep({ name: 'pin', chosen: step.chosen })}
          >
            Choose a PIN
          </Button>
          <Button
            variant="link"
            className="mt-3 text-sidebar-muted-foreground"
            onClick={() => setStep({ name: 'choose' })}
          >
            Choose another backup
          </Button>
        </CoverLayout>
      );
    case 'pin':
      return (
        <CoverLayout
          title={busy ? 'Restoring your backup' : 'Choose a PIN'}
          description={
            busy
              ? 'Keep Daybook open until this finishes.'
              : 'Your PIN locks Daybook on this device. Your recovery key stays the same.'
          }
        >
          {busy ? (
            <p role="status" className="text-sidebar-muted-foreground">
              Restoring…
            </p>
          ) : (
            <>
              <CreatePinSteps
                enterLabel="Choose a six-digit PIN"
                confirmLabel="Type it again"
                busy={busy}
                externalError={pinError}
                onConfirmed={(pin) => void create(step.chosen, pin)}
              />
              <Button
                variant="link"
                className="mt-6 text-sidebar-muted-foreground"
                onClick={() => setStep({ name: 'review', chosen: step.chosen })}
              >
                Back
              </Button>
            </>
          )}
        </CoverLayout>
      );
    case 'failed':
      return (
        <CoverLayout title="The backup was not restored" description={step.message}>
          <Button
            className="w-full bg-sidebar-ribbon text-sidebar hover:bg-sidebar-ribbon/90"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void restore(step.chosen);
            }}
          >
            {busy ? 'Restoring…' : 'Try again'}
          </Button>
          <Button
            variant="link"
            className="mt-3 text-sidebar-muted-foreground"
            disabled={busy}
            onClick={onRestored}
          >
            Open the empty Daybook
          </Button>
          <p className="mt-6 text-sm text-sidebar-muted-foreground">
            You can restore a backup later from Settings.
          </p>
        </CoverLayout>
      );
  }
}
