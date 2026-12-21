import { cn } from '@daybook/ui';
import { Delete } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { PIN_LENGTH } from '@daybook/security';

interface PinPadProps {
  /** Accessible name of the PIN field, e.g. "PIN" or "New PIN". */
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Called once all six digits are entered. */
  onComplete: (pin: string) => void;
  disabled?: boolean | undefined;
  /** Message shown under the dots, announced to screen readers. */
  message?: string | null | undefined;
  tone?: 'neutral' | 'error';
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/**
 * Six-dot PIN entry with an on-screen keypad. A real (masked) input underneath
 * accepts the hardware keyboard and paste, and is what assistive tech reads.
 */
export function PinPad({
  label,
  value,
  onChange,
  onComplete,
  disabled,
  message,
  tone = 'neutral',
}: PinPadProps) {
  const input = useRef<HTMLInputElement>(null);
  const messageId = useId();

  useEffect(() => {
    if (!disabled) input.current?.focus({ preventScroll: true });
  }, [disabled]);

  const update = (next: string) => {
    const digits = next.replace(/\D/g, '').slice(0, PIN_LENGTH);
    onChange(digits);
    if (digits.length === PIN_LENGTH) onComplete(digits);
  };

  return (
    <div className="flex w-full flex-col items-center">
      <label
        className="relative flex cursor-text gap-4 rounded-full px-4 py-2 outline-offset-4 outline-sidebar-ribbon has-[input:focus-visible]:outline-2"
        onClick={() => input.current?.focus()}
      >
        <span className="sr-only">{label}</span>
        {Array.from({ length: PIN_LENGTH }, (_, index) => (
          <span
            key={index}
            aria-hidden
            className={cn(
              'size-3.5 rounded-full border-2 border-sidebar-muted-foreground transition-colors',
              index < value.length && 'border-white bg-white',
              tone === 'error' && 'border-sidebar-ribbon',
            )}
          />
        ))}
        <input
          ref={input}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9]*"
          maxLength={PIN_LENGTH}
          value={value}
          disabled={disabled}
          aria-describedby={message ? messageId : undefined}
          aria-invalid={tone === 'error' || undefined}
          onChange={(event) => update(event.target.value)}
          className="absolute inset-0 cursor-text opacity-0"
        />
      </label>

      <p
        id={messageId}
        role="status"
        aria-live="polite"
        className={cn(
          'mt-3 min-h-12 text-sm',
          tone === 'error' ? 'text-sidebar-ribbon' : 'text-sidebar-muted-foreground',
        )}
      >
        {message}
      </p>

      <div
        className="mt-4 grid w-full max-w-72 grid-cols-3 gap-3"
        aria-hidden={disabled || undefined}
      >
        {KEYS.map((key) => (
          <PadButton
            key={key}
            label={key}
            disabled={disabled}
            onPress={() => update(value + key)}
          />
        ))}
        <span />
        <PadButton label="0" disabled={disabled} onPress={() => update(value + '0')} />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled || value.length === 0}
          onClick={() => onChange(value.slice(0, -1))}
          className="grid h-16 place-items-center rounded-full text-sidebar-muted-foreground transition-colors hover:text-white disabled:opacity-30"
        >
          <Delete className="size-6" aria-hidden />
          <span className="sr-only">Delete last digit</span>
        </button>
      </div>
    </div>
  );
}

function PadButton({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled?: boolean | undefined;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      disabled={disabled}
      onClick={onPress}
      className="h-16 rounded-full bg-white/[0.06] font-mono text-2xl text-white transition-colors hover:bg-white/[0.12] active:bg-white/[0.18] disabled:opacity-40"
    >
      {label}
    </button>
  );
}
