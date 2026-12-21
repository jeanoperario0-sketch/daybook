import { MOOD_LABELS, MOOD_LEVELS, type HabitDayState, type MoodLevel } from '@daybook/core';
import { cn } from '@daybook/ui';
import { Check } from 'lucide-react';
import { useId, type KeyboardEvent } from 'react';
import { HATCH } from './tracking-format';

/**
 * A mood level drawn as five rising steps with the first `level` filled, like
 * a level gauge. The level is read from how many steps are inked, never from
 * colour, so it holds in dark mode, print and for colour-blind readers.
 */
export function MoodGlyph({
  level,
  className,
}: {
  level: MoodLevel | null;
  className?: string | undefined;
}) {
  return (
    <span aria-hidden className={cn('inline-flex h-4 items-end gap-[2px]', className)}>
      {MOOD_LEVELS.map((step) => (
        <span
          key={step}
          className={cn(
            'w-[3px] rounded-[1px]',
            level !== null && step <= level ? 'bg-current' : 'bg-current opacity-20',
          )}
          style={{ height: `${step * 20}%` }}
        />
      ))}
    </span>
  );
}

/**
 * Picks one of the five mood levels. A radio group: arrow keys move between
 * levels, and each option is named in words.
 */
export function MoodScale({
  value,
  onChange,
  label,
  disabled = false,
}: {
  value: MoodLevel | null;
  onChange: (level: MoodLevel) => void;
  label: string;
  disabled?: boolean;
}) {
  const labelId = useId();
  const focusLevel = value ?? 3;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = Math.min(5, Math.max(1, (value ?? 3) + step)) as MoodLevel;
    onChange(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-level="${next}"]`)?.focus();
  };
  return (
    <div>
      <span id={labelId} className="sr-only">
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        onKeyDown={onKeyDown}
        className="grid grid-cols-5 items-end gap-1.5 sm:gap-2"
      >
        {MOOD_LEVELS.map((level) => {
          const checked = value === level;
          return (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={checked}
              data-level={level}
              tabIndex={level === focusLevel ? 0 : -1}
              disabled={disabled}
              onClick={() => onChange(level)}
              className={cn(
                'group flex flex-col items-center gap-2 rounded-lg border border-transparent px-1 pt-3 pb-2 transition-colors hover:bg-accent disabled:opacity-50',
                checked && 'border-foreground bg-card',
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'w-full max-w-12 rounded-t-[4px] border-2 border-b-0 border-foreground/60 transition-colors group-hover:border-foreground',
                  checked && 'border-foreground bg-foreground',
                )}
                style={{ height: `${0.75 + level * 0.625}rem` }}
              />
              <span
                className={cn(
                  'w-full border-t-2 border-transparent pt-1.5 text-center text-xs leading-tight sm:text-sm',
                  checked ? 'border-primary font-bold' : 'text-muted-foreground',
                )}
              >
                {MOOD_LABELS[level]}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * One day on a habit's tally card. Done is a ticked box, missed an empty box
 * with a slash, a day off a small dot, a day before the start or still to
 * come a faint outline. Today wears the ribbon underline.
 */
export function TallyMark({
  state,
  today = false,
  size = 'md',
}: {
  state: HabitDayState;
  today?: boolean;
  size?: 'sm' | 'md';
}) {
  const box = size === 'sm' ? 'size-3.5' : 'size-5';
  return (
    <span
      aria-hidden
      className={cn(
        'relative grid place-items-center',
        box,
        today &&
          'after:absolute after:inset-x-0 after:-bottom-1.5 after:h-0.5 after:rounded-full after:bg-primary',
      )}
    >
      {state === 'done' ? (
        <span
          className={cn('grid place-items-center rounded-[3px] bg-foreground text-background', box)}
        >
          <Check className={size === 'sm' ? 'size-2.5' : 'size-3.5'} strokeWidth={3} />
        </span>
      ) : state === 'missed' ? (
        <span
          className={cn(
            'rounded-[3px] border-2 border-foreground/60',
            box,
            'bg-[linear-gradient(to_top_right,transparent_calc(50%-1px),currentColor_calc(50%-1px),currentColor_calc(50%+1px),transparent_calc(50%+1px))] text-foreground/45',
          )}
        />
      ) : state === 'off' ? (
        <span className="size-1 rounded-full bg-foreground/40" />
      ) : state === 'due' || (state === 'open' && today) ? (
        <span className={cn('rounded-[3px] border-2 border-foreground/70', box)} />
      ) : (
        <span className={cn('rounded-[3px] border border-dashed border-foreground/25', box)} />
      )}
    </span>
  );
}

/**
 * The progress rule: solid ink for progress made, hatching for what is left,
 * and an optional tick for pace (the share of the time to the target date
 * that has passed). Ahead of the tick is ahead of a steady pace.
 */
export function ProgressRule({
  fraction,
  pace = null,
  label,
  compact = false,
}: {
  /** Basis points. */
  fraction: number;
  /** Basis points, or null without a target date. */
  pace?: number | null;
  label: string;
  compact?: boolean;
}) {
  const pct = (value: number) => `${Math.min(100, Math.max(0, value / 100))}%`;
  return (
    <div role="img" aria-label={label} className={cn('relative', compact ? 'h-2' : 'h-3')}>
      <div className="absolute inset-0 flex overflow-hidden rounded-full bg-muted">
        {fraction > 0 && (
          <div className="h-full shrink-0 bg-foreground" style={{ width: pct(fraction) }} />
        )}
        {fraction < 10_000 && (
          <div
            className={cn('h-full flex-1 text-foreground/35', fraction > 0 && 'ml-0.5')}
            style={HATCH}
          />
        )}
      </div>
      {pace !== null && pace > 0 && pace < 10_000 && (
        <div
          aria-hidden
          className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded-full bg-primary"
          style={{ left: pct(pace) }}
        />
      )}
    </div>
  );
}
