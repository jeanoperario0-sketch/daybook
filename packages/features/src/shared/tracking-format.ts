import type { HabitDayState } from '@daybook/core';

/** Words for a habit's day, for labels and tooltips. */
export const DAY_STATE_WORDS: Record<HabitDayState, string> = {
  'not-started': 'before the habit started',
  off: 'not due',
  done: 'done',
  missed: 'missed',
  due: 'due today',
  upcoming: 'coming up',
  open: 'open',
};

/** Diagonal hatching in the current text colour, shared with the budget rule. */
export const HATCH = {
  backgroundImage: 'repeating-linear-gradient(135deg, currentColor 0 1.5px, transparent 1.5px 5px)',
};

const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });

/** A value in thousandths, for reading ("1,250.5"). */
export const formatMilli = (milli: number) => decimal.format(milli / 1000);

/** A value in thousandths, as typed into a field ("1250.5"). */
export const milliField = (milli: number | null) => {
  if (milli === null) return '';
  const text = String(milli).padStart(4, '0');
  const fraction = text.slice(-3).replace(/0+$/, '');
  return `${text.slice(0, -3)}${fraction ? `.${fraction}` : ''}`;
};

/** A percentage from basis points, rounded to a whole number. */
export const percent = (basisPoints: number) => `${Math.round(basisPoints / 100)}%`;
