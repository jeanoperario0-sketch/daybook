import type { HabitSummary } from '@daybook/application';
import { addDays, habitDayState, habitStreaks, type LocalDate } from '@daybook/core';
import { cn } from '@daybook/ui';
import { useState } from 'react';
import {
  milestoneMessage,
  reachedMilestone,
  tapHaptic,
  useCelebrations,
} from '../shared/celebrations';
import { InkTick } from '../shared/delight';
import { DAY_STATE_WORDS } from '../shared/tracking-format';
import { TallyMark } from '../shared/tracking-visuals';
import { useHabits } from '../shared/use-journal-query';
import { useToast } from '../shared/toaster';

/** Ticks today for a habit. A day that is not due can still be ticked; it never breaks a run. */
export function HabitTick({ summary, today }: { summary: HabitSummary; today: LocalDate }) {
  const habits = useHabits();
  const toast = useToast();
  const celebrations = useCelebrations();
  const [busy, setBusy] = useState(false);
  const [pressed, setPressed] = useState(false);
  const done = summary.done.has(today);
  const due = summary.today === 'due' || summary.today === 'open';
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    if (!done) {
      setPressed(true);
      tapHaptic();
    }
    const result = await habits.setDone(summary.habit.id, today, !done);
    setBusy(false);
    if (!result.ok) {
      toast({ message: result.error.message });
      return;
    }
    if (!done && celebrations) {
      // A quiet stamp when a run reaches 7, 30, 100 or 365 (or 4, 12, 26, 52 weeks).
      const after = habitStreaks(summary.habit, new Set([...summary.done, today]), today);
      const mark = reachedMilestone(summary.streak.current, after.current, after.unit);
      if (mark) {
        toast({ message: milestoneMessage(summary.habit.name, mark, after.unit), seal: true });
      }
    }
  };
  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={busy}
      aria-pressed={done}
      aria-label={`${summary.habit.name}: done today`}
      className="group/box -m-2 grid size-11 shrink-0 place-items-center rounded-md"
    >
      <span
        aria-hidden
        onAnimationEnd={() => setPressed(false)}
        className={cn(
          'grid size-6 place-items-center rounded-[5px] border-2 transition-colors group-hover/box:border-primary',
          pressed && 'ink-press',
          done
            ? 'border-foreground bg-foreground text-background'
            : due
              ? 'border-foreground/75'
              : 'border-dashed border-foreground/35',
        )}
      >
        <InkTick done={done} className="size-4" />
      </span>
    </button>
  );
}

/**
 * The last `days` days of a habit as a row of tally marks, oldest first,
 * today last. Read-only; the habit's page ticks earlier days.
 */
export function TallyStrip({
  summary,
  today,
  days = 14,
  className,
}: {
  summary: HabitSummary;
  today: LocalDate;
  days?: number;
  className?: string | undefined;
}) {
  const dates = Array.from({ length: days }, (_, index) => addDays(today, index - days + 1));
  const states = dates.map((date) => habitDayState(summary.habit, summary.done, date, today));
  const done = states.filter((state) => state === 'done').length;
  const missed = states.filter((state) => state === 'missed').length;
  return (
    <span
      role="img"
      aria-label={`Last ${days} days: ${done} done${missed ? `, ${missed} missed` : ''}`}
      className={cn('flex items-center gap-1', className)}
    >
      {dates.map((date, index) => (
        <span key={date} title={`${date}: ${DAY_STATE_WORDS[states[index]!]}`}>
          <TallyMark state={states[index]!} today={date === today} size="sm" />
        </span>
      ))}
    </span>
  );
}
