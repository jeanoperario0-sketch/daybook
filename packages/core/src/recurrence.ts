import { parseLocalDate, type LocalDate } from './local-date';

export type RepeatUnit = 'day' | 'week' | 'month' | 'year';

export const REPEAT_UNITS: readonly RepeatUnit[] = ['day', 'week', 'month', 'year'];
export const REPEAT_INTERVAL_MAX = 365;

/**
 * A repeating schedule. Occurrences are `anchor + n × interval units` for
 * n = 0, 1, 2…, always counted from the anchor, so a task due on the 31st
 * comes back on the 31st (or the month's last day) instead of drifting.
 */
export interface Recurrence {
  readonly unit: RepeatUnit;
  readonly interval: number;
  readonly anchor: LocalDate;
  /** Last day an occurrence may fall on; null repeats forever. */
  readonly until: LocalDate | null;
}

const MAX_OCCURRENCES = 1000;

const parts = (date: LocalDate) => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return { y, m, d };
};

const pad = (value: number, length = 2) => String(value).padStart(length, '0');
const format = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m)}-${pad(d)}` as LocalDate;

const epochDay = (date: LocalDate) => {
  const { y, m, d } = parts(date);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};

const fromEpochDay = (day: number) => {
  const date = new Date(day * 86_400_000);
  return format(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
};

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Adds whole days (negative to go back). */
export const addDays = (date: LocalDate, days: number): LocalDate =>
  fromEpochDay(epochDay(date) + days);

/** ISO weekday of a date: 1 is Monday, 7 is Sunday. Independent of time zones. */
export const isoWeekday = (date: LocalDate): number => ((((epochDay(date) + 3) % 7) + 7) % 7) + 1;

/** The Monday that starts the ISO week holding the date. */
export const startOfIsoWeek = (date: LocalDate): LocalDate => addDays(date, 1 - isoWeekday(date));

/** First day of the date's month. */
export const startOfMonth = (date: LocalDate): LocalDate => `${date.slice(0, 7)}-01` as LocalDate;

/** Last day of the date's month. */
export const endOfMonth = (date: LocalDate): LocalDate =>
  addDays(addMonths(startOfMonth(date), 1), -1);

/** Every date from `from` to `to`, inclusive. */
export const datesBetween = (from: LocalDate, to: LocalDate): LocalDate[] => {
  const result: LocalDate[] = [];
  for (let day = epochDay(from); day <= epochDay(to); day += 1) result.push(fromEpochDay(day));
  return result;
};

/** Days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from: LocalDate, to: LocalDate): number =>
  epochDay(to) - epochDay(from);

/** Adds months, keeping the day of the month or using the month's last day when it is shorter. */
export const addMonths = (date: LocalDate, months: number): LocalDate => {
  const { y, m, d } = parts(date);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return format(year, month, Math.min(d, daysInMonth(year, month)));
};

const stepDays = (rule: Recurrence) => (rule.unit === 'week' ? 7 : 1) * rule.interval;
const stepMonths = (rule: Recurrence) => (rule.unit === 'year' ? 12 : 1) * rule.interval;

/** The n-th occurrence (n = 0 is the anchor). */
export const occurrenceAt = (rule: Recurrence, n: number): LocalDate =>
  rule.unit === 'day' || rule.unit === 'week'
    ? addDays(rule.anchor, n * stepDays(rule))
    : addMonths(rule.anchor, n * stepMonths(rule));

const withinUntil = (rule: Recurrence, date: LocalDate) =>
  rule.until === null || date <= rule.until;

/** First occurrence strictly after `after`, or null when the schedule has ended by then. */
export const nextOccurrenceAfter = (rule: Recurrence, after: LocalDate): LocalDate | null => {
  let n: number;
  if (rule.unit === 'day' || rule.unit === 'week') {
    const diff = daysBetween(rule.anchor, after);
    n = diff < 0 ? 0 : Math.floor(diff / stepDays(rule)) + 1;
  } else {
    const a = parts(rule.anchor);
    const b = parts(after);
    const months = (b.y - a.y) * 12 + (b.m - a.m);
    n = Math.max(0, Math.floor(months / stepMonths(rule)));
    while (occurrenceAt(rule, n) <= after) n += 1;
  }
  const next = occurrenceAt(rule, n);
  return withinUntil(rule, next) ? next : null;
};

/**
 * Where a repeating task goes after one occurrence is done: the next
 * occurrence after both its due date and today. An overdue task therefore
 * catches up to the schedule instead of piling up missed occurrences.
 * Returns null when the schedule has ended.
 */
export const nextDueDate = (rule: Recurrence, due: LocalDate, today: LocalDate): LocalDate | null =>
  nextOccurrenceAfter(rule, due > today ? due : today);

/**
 * Occurrences on or after `start` (usually the current due date) that fall
 * between `from` and `to`, inclusive. Computed, never stored.
 */
export const occurrencesBetween = (
  rule: Recurrence,
  start: LocalDate,
  from: LocalDate,
  to: LocalDate,
): LocalDate[] => {
  const result: LocalDate[] = [];
  const first = from > start ? from : start;
  let next: LocalDate | null =
    withinUntil(rule, first) && isOccurrence(rule, first)
      ? first
      : nextOccurrenceAfter(rule, first);
  while (next && next <= to && result.length < MAX_OCCURRENCES) {
    result.push(next);
    next = nextOccurrenceAfter(rule, next);
  }
  return result;
};

/** True when the date is one of the schedule's occurrences. */
export const isOccurrence = (rule: Recurrence, date: LocalDate): boolean => {
  if (date < rule.anchor) return false;
  const before = addDays(date, -1);
  return nextOccurrenceAfter({ ...rule, until: null }, before) === date;
};

/** Checks a schedule's shape; returns a message for the person, or null when valid. */
export const recurrenceProblem = (rule: {
  unit: string;
  interval: number;
  anchor: string;
  until: string | null;
}): string | null => {
  if (!REPEAT_UNITS.includes(rule.unit as RepeatUnit)) return 'Choose how often it repeats.';
  if (
    !Number.isInteger(rule.interval) ||
    rule.interval < 1 ||
    rule.interval > REPEAT_INTERVAL_MAX
  ) {
    return `Repeat every 1 to ${REPEAT_INTERVAL_MAX}.`;
  }
  if (!parseLocalDate(rule.anchor)) return 'A repeating task needs a due date.';
  if (rule.until !== null) {
    if (!parseLocalDate(rule.until)) return 'Choose a valid end date.';
    if (rule.until < rule.anchor) return 'The end date must be on or after the due date.';
  }
  return null;
};
