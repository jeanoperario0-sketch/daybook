import { AUTO_LOCK_CHOICES, type PinChangeOutcome } from '@daybook/application';
import { validatePin } from '@daybook/security';
import { Button, Card } from '@daybook/ui';
import {
  KeyRound,
  Lock,
  Monitor,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
  Timer,
  type LucideIcon,
} from 'lucide-react';
import { useId, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { formatWait, pinProblemMessage } from '../security/messages';
import { useRequestNewRecoveryKey } from '../security/SecurityGate';
import { celebrationsSetting, useCelebrations } from '../shared/celebrations';
import { useLockSnapshot, useServices, type Appearance } from '../shared/services-context';
import { settingsModule } from './module';
import { AboutDaybook } from './AboutDaybook';
import { StorageSettings } from './StorageSettings';

function Row({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 border-b p-5 last:border-b-0 sm:flex-row sm:items-start">
      <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <h3 className="font-bold">{title}</h3>
        <div className="mt-1 text-sm text-muted-foreground">{description}</div>
      </div>
      {children && <div className="sm:shrink-0">{children}</div>}
    </div>
  );
}

const changeMessage = (outcome: Exclude<PinChangeOutcome, { ok: true }>): string => {
  switch (outcome.reason) {
    case 'incorrect':
      return 'Your current PIN is not right.';
    case 'throttled':
      return `Too many wrong PINs. Try again in ${formatWait(outcome.retryAt - Date.now())}.`;
    case 'weak-pin':
      return pinProblemMessage[outcome.problem];
  }
};

function PinField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-bold text-foreground">
        {label}
      </label>
      <input
        id={id}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={6}
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, ''))}
        className="h-10 w-40 rounded-md border bg-card px-3 font-mono tracking-[0.4em] text-foreground"
      />
    </div>
  );
}

function ChangePinForm({ onDone }: { onDone: (message: string) => void }) {
  const { lock } = useServices().app;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const check = validatePin(next);
    if (!check.ok) return setError(pinProblemMessage[check.problem]);
    if (next !== confirm) return setError('The new PINs do not match.');
    setBusy(true);
    setError(null);
    await new Promise((resolve) => setTimeout(resolve, 16));
    const outcome = await lock.changePin(current, next);
    setBusy(false);
    if (outcome.ok) onDone('PIN changed. Use your new PIN next time you unlock.');
    else setError(changeMessage(outcome));
  };

  return (
    <form
      onSubmit={submit}
      className="mt-4 grid gap-4 rounded-lg bg-muted p-4"
      aria-label="Change PIN"
    >
      <PinField label="Current PIN" value={current} onChange={setCurrent} />
      <PinField label="New PIN" value={next} onChange={setNext} />
      <PinField label="New PIN again" value={confirm} onChange={setConfirm} />
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-destructive">
        {busy ? <span className="text-muted-foreground">Changing PIN…</span> : error}
      </p>
      <div className="flex gap-2">
        <Button
          type="submit"
          disabled={busy || current.length !== 6 || next.length !== 6 || confirm.length !== 6}
        >
          Save new PIN
        </Button>
        <Button type="button" variant="ghost" onClick={() => onDone('')} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

const APPEARANCES: readonly { value: Appearance; label: string; icon: LucideIcon }[] = [
  { value: 'system', label: 'Match device', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
];

function CelebrationsSwitch() {
  const on = useCelebrations();
  return (
    <Button
      variant="outline"
      role="switch"
      aria-checked={on}
      aria-label="Celebrations"
      onClick={() => celebrationsSetting.set(!on)}
    >
      {on ? 'On' : 'Off'}
    </Button>
  );
}

function AppearancePicker() {
  const { appearance } = useServices();
  const current = useSyncExternalStore(appearance.subscribe, appearance.get);
  return (
    <fieldset>
      <legend className="sr-only">Theme</legend>
      <div className="inline-flex rounded-lg border bg-card p-1">
        {APPEARANCES.map(({ value, label, icon: Icon }) => (
          <label
            key={value}
            className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:outline-2 has-focus-visible:outline-ring"
          >
            <input
              type="radio"
              name="appearance"
              value={value}
              checked={current === value}
              onChange={() => appearance.set(value)}
              className="sr-only"
            />
            <Icon className="size-4" aria-hidden />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function SettingsPage() {
  const { lock } = useServices().app;
  const snapshot = useLockSnapshot();
  const requestNewRecoveryKey = useRequestNewRecoveryKey();
  const [changingPin, setChangingPin] = useState(false);
  const [notice, setNotice] = useState('');
  const autoLockId = useId();

  return (
    <div className="w-full max-w-3xl">
      <header className="mb-8">
        <h1 className="font-display text-4xl leading-tight md:text-5xl">{settingsModule.title}</h1>
        <p className="mt-3 max-w-prose text-lg text-muted-foreground">{settingsModule.summary}</p>
      </header>

      <h2 className="mb-3 font-mono text-xs tracking-widest text-muted-foreground uppercase">
        Security
      </h2>
      <Card>
        <Row
          icon={Lock}
          title="Lock Daybook"
          description="Close your daybook now. Your PIN opens it again."
        >
          <Button variant="outline" onClick={() => void lock.lock('manual')}>
            Lock now
          </Button>
        </Row>

        <Row
          icon={Timer}
          title="Lock automatically"
          description={
            <label htmlFor={autoLockId}>
              Lock when Daybook has not been used for this long, including time in the background.
            </label>
          }
        >
          <select
            id={autoLockId}
            value={snapshot.autoLockMinutes}
            onChange={(event) => void lock.setAutoLockMinutes(Number(event.target.value))}
            className="h-10 rounded-md border bg-card px-3"
          >
            {AUTO_LOCK_CHOICES.map((minutes) => (
              <option key={minutes} value={minutes}>
                After {minutes} minute{minutes === 1 ? '' : 's'}
              </option>
            ))}
          </select>
        </Row>

        <Row
          icon={KeyRound}
          title="PIN"
          description={
            <>
              Six digits that unlock Daybook on this device.
              {notice && (
                <span role="status" className="mt-2 block font-bold text-foreground">
                  {notice}
                </span>
              )}
              {changingPin && (
                <ChangePinForm
                  onDone={(message) => {
                    setChangingPin(false);
                    setNotice(message);
                  }}
                />
              )}
            </>
          }
        >
          {!changingPin && (
            <Button
              variant="outline"
              onClick={() => {
                setNotice('');
                setChangingPin(true);
              }}
            >
              Change PIN
            </Button>
          )}
        </Row>

        <Row
          icon={ShieldCheck}
          title="Recovery key"
          description="Opens Daybook if you forget your PIN. A new key replaces the current one, which then stops working."
        >
          <Button variant="outline" onClick={requestNewRecoveryKey}>
            Create a new recovery key
          </Button>
        </Row>
      </Card>

      <h2 className="mt-10 mb-3 font-mono text-xs tracking-widest text-muted-foreground uppercase">
        Appearance
      </h2>
      <Card>
        <Row
          icon={Sun}
          title="Theme"
          description="Light, dark, or the same as your device. Applies on this device, including the lock screen."
        >
          <AppearancePicker />
        </Row>
        <Row
          icon={Sparkles}
          title="Celebrations"
          description="Ticks drawn in ink, a pen stroke through finished things, a short vibration, and a stamp when a habit reaches 7, 30 or 100. Your device’s reduce-motion setting is always respected."
        >
          <CelebrationsSwitch />
        </Row>
      </Card>

      <StorageSettings />

      <AboutDaybook />
    </div>
  );
}
