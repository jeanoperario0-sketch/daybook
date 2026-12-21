/**
 * Phase 8 QA: adversarial edge cases for the core business rules. Each block
 * targets inputs the feature tests do not reach: month ends, leap days, year
 * boundaries, values near the configured maximums and unusual text.
 */
import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  budgetUse,
  datesBetween,
  dayOfYear,
  daysBetween,
  daysInYear,
  endOfMonth,
  eventOnDay,
  eventProblem,
  eventSpanOnDay,
  excerpt,
  formatMoney,
  formatQuantity,
  goalProgress,
  groceryTotals,
  habitDayState,
  habitProgress,
  habitStreaks,
  isDueToday,
  isOccurrence,
  isOverdue,
  isoWeekday,
  isScheduled,
  lineTotal,
  moodLabelFor,
  nextDueDate,
  nextOccurrenceAfter,
  occurrencesBetween,
  parseLocalDate,
  parseMoney,
  parseQuantity,
  parseQuickItem,
  QUANTITY_MAX_MILLI,
  recurrenceProblem,
  scaledToDecimal,
  startOfIsoWeek,
  summarizeMoods,
  targetReached,
  timeElapsed,
  toLocalDate,
  UNIT_PRICE_MAX_MINOR,
  weekStatus,
  wordCount,
  type CalendarEventContent,
  type HabitContent,
  type LocalDate,
  type MoodLevel,
  type Recurrence,
} from './index';

const d = (value: string) => value as LocalDate;
const done = (...dates: string[]) => new Set(dates.map(d));
const plainSpaces = (text: string) => text.replace(/\s/g, ' ');
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('QA: local dates', () => {
  it('accepts real leap days and refuses impossible ones', () => {
    expect(parseLocalDate('2024-02-29')).toBe('2024-02-29');
    expect(parseLocalDate('2000-02-29')).toBe('2000-02-29');
    expect(parseLocalDate('2023-02-29')).toBeUndefined();
    expect(parseLocalDate('2100-02-29')).toBeUndefined();
    expect(parseLocalDate('2026-04-31')).toBeUndefined();
    expect(parseLocalDate('2026-12-31')).toBe('2026-12-31');
  });

  it('refuses malformed text', () => {
    for (const bad of [
      '',
      '2026-1-1',
      '2026-01-1',
      ' 2026-01-01',
      '2026-01-01 ',
      '2026-01-01T00:00',
      '2026/01/01',
      '20261-01-01',
      '2026-00-10',
      '2026-13-01',
      '2026-01-00',
      '2026-01-32',
      '２０２６-01-01',
    ]) {
      expect(parseLocalDate(bad), bad).toBeUndefined();
    }
  });

  it('refuses years before 100 (design: Date maps them to 19xx, and no record is that old)', () => {
    expect(parseLocalDate('0050-01-01')).toBeUndefined();
    expect(parseLocalDate('0100-01-01')).toBe('0100-01-01');
  });

  it('reads the local calendar day at the very edges of a day and a year', () => {
    expect(toLocalDate(new Date(2026, 11, 31, 23, 59, 59, 999))).toBe('2026-12-31');
    expect(toLocalDate(new Date(2027, 0, 1, 0, 0, 0, 0))).toBe('2027-01-01');
    expect(toLocalDate(new Date(2024, 1, 29, 12))).toBe('2024-02-29');
  });

  it('counts days of the year and leap years by the Gregorian rules', () => {
    expect(dayOfYear(new Date(2024, 11, 31))).toBe(366);
    expect(dayOfYear(new Date(2026, 11, 31))).toBe(365);
    expect(dayOfYear(new Date(2024, 2, 1))).toBe(61);
    expect(daysInYear(new Date(1900, 5, 1))).toBe(365);
    expect(daysInYear(new Date(2000, 5, 1))).toBe(366);
    expect(daysInYear(new Date(2100, 5, 1))).toBe(365);
  });
});

describe('QA: calendar arithmetic', () => {
  it('adds days across month, leap-day and year boundaries', () => {
    expect(addDays(d('2024-02-28'), 1)).toBe('2024-02-29');
    expect(addDays(d('2024-02-29'), 1)).toBe('2024-03-01');
    expect(addDays(d('2023-02-28'), 1)).toBe('2023-03-01');
    expect(addDays(d('2026-12-31'), 1)).toBe('2027-01-01');
    expect(addDays(d('2027-01-01'), -1)).toBe('2026-12-31');
    expect(addDays(d('2026-03-29'), 1)).toBe('2026-03-30'); // EU DST change night
    expect(addDays(d('2026-11-01'), 1)).toBe('2026-11-02'); // US DST change night
    expect(addDays(d('2000-01-01'), 36_524)).toBe('2099-12-31');
  });

  it('clamps addMonths to the last day of shorter months, in both directions', () => {
    expect(addMonths(d('2024-01-31'), 1)).toBe('2024-02-29');
    expect(addMonths(d('2023-01-31'), 1)).toBe('2023-02-28');
    expect(addMonths(d('2026-03-31'), -1)).toBe('2026-02-28');
    expect(addMonths(d('2026-05-31'), 1)).toBe('2026-06-30');
    expect(addMonths(d('2026-12-31'), 1)).toBe('2027-01-31');
    expect(addMonths(d('2026-01-15'), -1)).toBe('2025-12-15');
    expect(addMonths(d('2026-01-15'), -13)).toBe('2024-12-15');
    expect(addMonths(d('2024-02-29'), 12)).toBe('2025-02-28');
    expect(addMonths(d('2024-02-29'), 48)).toBe('2028-02-29');
    expect(addMonths(d('2026-06-15'), 0)).toBe('2026-06-15');
  });

  it('finds ISO weeks that straddle a new year', () => {
    expect(isoWeekday(d('2027-01-01'))).toBe(5);
    expect(startOfIsoWeek(d('2027-01-01'))).toBe('2026-12-28');
    expect(startOfIsoWeek(d('2026-01-01'))).toBe('2025-12-29');
    expect(startOfIsoWeek(d('2027-01-03'))).toBe('2026-12-28');
    expect(startOfIsoWeek(d('2027-01-04'))).toBe('2027-01-04');
    expect(isoWeekday(d('1970-01-01'))).toBe(4);
    expect(isoWeekday(d('1969-12-28'))).toBe(7); // before the epoch
  });

  it('finds month ends, including February in leap and common years', () => {
    expect(endOfMonth(d('2024-02-10'))).toBe('2024-02-29');
    expect(endOfMonth(d('2100-02-10'))).toBe('2100-02-28');
    expect(endOfMonth(d('2026-12-05'))).toBe('2026-12-31');
    expect(endOfMonth(d('2026-04-30'))).toBe('2026-04-30');
  });

  it('lists and counts dates over long and reversed ranges', () => {
    expect(datesBetween(d('2024-02-28'), d('2024-03-01'))).toEqual([
      '2024-02-28',
      '2024-02-29',
      '2024-03-01',
    ]);
    expect(datesBetween(d('2026-12-22'), d('2026-12-21'))).toEqual([]);
    expect(datesBetween(d('2026-12-21'), d('2026-12-21'))).toEqual(['2026-12-21']);
    const century = datesBetween(d('2000-01-01'), d('2099-12-31'));
    expect(century).toHaveLength(36_525);
    expect(century.at(-1)).toBe('2099-12-31');
    expect(daysBetween(d('2024-01-01'), d('2025-01-01'))).toBe(366);
    expect(daysBetween(d('2025-01-01'), d('2024-01-01'))).toBe(-366);
  });
});

describe('QA: recurrence', () => {
  const rule = (unit: Recurrence['unit'], interval: number, anchor: string, until?: string) =>
    ({ unit, interval, anchor: d(anchor), until: until ? d(until) : null }) as Recurrence;

  it('keeps an every-other-month schedule on the 31st without drifting', () => {
    expect(
      occurrencesBetween(
        rule('month', 2, '2026-08-31'),
        d('2026-08-31'),
        d('2026-08-01'),
        d('2027-04-30'),
      ),
    ).toEqual(['2026-08-31', '2026-10-31', '2026-12-31', '2027-02-28', '2027-04-30']);
  });

  it('keeps a yearly 29 February schedule on the 28th until the next leap year', () => {
    expect(
      occurrencesBetween(
        rule('year', 1, '2024-02-29'),
        d('2024-02-29'),
        d('2024-01-01'),
        d('2028-12-31'),
      ),
    ).toEqual(['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
    expect(nextOccurrenceAfter(rule('year', 1, '2024-02-29'), d('2024-02-29'))).toBe('2025-02-28');
    expect(isOccurrence(rule('year', 1, '2024-02-29'), d('2025-02-28'))).toBe(true);
    expect(isOccurrence(rule('year', 1, '2024-02-29'), d('2025-03-01'))).toBe(false);
  });

  it('treats the clamped day as the occurrence, not the day before or after', () => {
    const monthly = rule('month', 1, '2026-01-31');
    expect(isOccurrence(monthly, d('2026-02-28'))).toBe(true);
    expect(isOccurrence(monthly, d('2026-02-27'))).toBe(false);
    expect(isOccurrence(monthly, d('2026-03-28'))).toBe(false);
    expect(isOccurrence(monthly, d('2025-12-31'))).toBe(false); // before the anchor
  });

  it('steps weekly schedules across a new year', () => {
    const fortnightly = rule('week', 2, '2026-12-21');
    expect(nextOccurrenceAfter(fortnightly, d('2026-12-31'))).toBe('2027-01-04');
    expect(nextOccurrenceAfter(fortnightly, d('2026-01-01'))).toBe('2026-12-21');
  });

  it('includes an occurrence on the end date and nothing after it', () => {
    const monthly = rule('month', 1, '2026-01-31', '2026-04-29');
    expect(occurrencesBetween(monthly, d('2026-01-31'), d('2026-01-01'), d('2026-12-31'))).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
    expect(nextOccurrenceAfter(monthly, d('2026-03-31'))).toBeNull();
    const daily = rule('day', 1, '2026-12-01', '2026-12-21');
    expect(nextOccurrenceAfter(daily, d('2026-12-20'))).toBe('2026-12-21');
    expect(nextOccurrenceAfter(daily, d('2026-12-21'))).toBeNull();
  });

  it('moves a month-end task to the next month end after today', () => {
    const monthly = rule('month', 1, '2026-01-31');
    expect(nextDueDate(monthly, d('2026-02-28'), d('2026-02-28'))).toBe('2026-03-31');
    expect(nextDueDate(monthly, d('2026-02-28'), d('2026-06-15'))).toBe('2026-06-30');
    // Completing early keeps the schedule: next after the due date, not after today.
    expect(nextDueDate(monthly, d('2026-04-30'), d('2026-04-01'))).toBe('2026-05-31');
  });

  it('returns nothing for a reversed range and caps very long ones', () => {
    const daily = rule('day', 1, '2026-01-01');
    expect(occurrencesBetween(daily, d('2026-01-01'), d('2026-06-01'), d('2026-05-01'))).toEqual(
      [],
    );
    // Design: a range is capped at 1000 occurrences; the calendar asks for a month at a time.
    expect(
      occurrencesBetween(daily, d('2026-01-01'), d('2026-01-01'), d('2035-12-31')),
    ).toHaveLength(1000);
  });

  it('explains every invalid schedule shape', () => {
    const base = { unit: 'day', interval: 1, anchor: '2026-12-21', until: null };
    expect(recurrenceProblem(base)).toBeNull();
    expect(recurrenceProblem({ ...base, unit: 'fortnight' })).toMatch(/how often/);
    for (const interval of [0, -1, 1.5, 366, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(recurrenceProblem({ ...base, interval }), String(interval)).toMatch(/1 to 365/);
    }
    expect(recurrenceProblem({ ...base, interval: 365, unit: 'year' })).toBeNull();
    expect(recurrenceProblem({ ...base, anchor: '2026-02-30' })).toMatch(/due date/);
    expect(recurrenceProblem({ ...base, until: '2026-13-01' })).toMatch(/valid end date/);
    expect(recurrenceProblem({ ...base, until: '2026-12-20' })).toMatch(/on or after/);
    expect(recurrenceProblem({ ...base, until: '2026-12-21' })).toBeNull();
  });
});

describe('QA: habits', () => {
  const habit = (
    schedule: HabitContent['schedule'],
    startDate = '2026-12-21',
  ): Pick<HabitContent, 'schedule' | 'startDate'> => ({ schedule, startDate: d(startDate) });
  const daily = habit({ kind: 'days', weekdays: [1, 2, 3, 4, 5, 6, 7] });

  it('counts an every-N-days schedule across a new year', () => {
    const every3 = habit({ kind: 'interval', every: 3 }, '2026-12-30');
    expect(isScheduled(every3, d('2026-12-30'))).toBe(true);
    expect(isScheduled(every3, d('2026-12-31'))).toBe(false);
    expect(isScheduled(every3, d('2027-01-02'))).toBe(true);
    expect(isScheduled(every3, d('2026-12-27'))).toBe(false); // before the start
    const log = done('2026-12-30', '2027-01-02');
    expect(habitStreaks(every3, log, d('2027-01-04'))).toMatchObject({ current: 2, longest: 2 });
    // Today (5 January) is due and still open: the run holds.
    expect(habitStreaks(every3, log, d('2027-01-05'))).toMatchObject({ current: 2, longest: 2 });
    // The next day the 5th is missed.
    expect(habitStreaks(every3, log, d('2027-01-06'))).toMatchObject({ current: 0, longest: 2 });
  });

  it('counts chosen weekdays only, and an open today never breaks the run', () => {
    const mwf = habit({ kind: 'days', weekdays: [1, 3, 5] });
    const log = done('2026-12-21', '2026-12-23');
    expect(habitStreaks(mwf, log, d('2026-12-25'))).toMatchObject({ current: 2, longest: 2 });
    expect(habitDayState(mwf, log, d('2026-12-25'), d('2026-12-25'))).toBe('due');
    expect(habitStreaks(mwf, log, d('2026-12-26'))).toMatchObject({ current: 0, longest: 2 });
    expect(habitDayState(mwf, log, d('2026-12-25'), d('2026-12-26'))).toBe('missed');
    expect(habitDayState(mwf, log, d('2026-12-24'), d('2026-12-26'))).toBe('off');
    expect(habitDayState(mwf, log, d('2026-12-28'), d('2026-12-26'))).toBe('upcoming');
  });

  it('ignores completions logged after today in streaks', () => {
    const log = done('2026-12-21', '2026-12-22', '2026-12-23');
    expect(habitStreaks(daily, log, d('2026-12-22'))).toMatchObject({ current: 2, longest: 2 });
  });

  it('returns zero streaks before the start date and for an empty history', () => {
    expect(habitStreaks(daily, done('2026-12-20'), d('2026-12-20'))).toEqual({
      current: 0,
      longest: 0,
      unit: 'occurrences',
    });
    expect(habitStreaks(daily, done(), d('2026-12-21'))).toMatchObject({ current: 0, longest: 0 });
    expect(
      habitStreaks(habit({ kind: 'per-week', times: 2 }), done(), d('2026-12-01')),
    ).toMatchObject({ unit: 'weeks', current: 0 });
  });

  it('counts per-week streaks across an ISO week that spans the new year', () => {
    const twice = habit({ kind: 'per-week', times: 2 });
    const log = done('2026-12-21', '2026-12-22', '2026-12-31', '2027-01-01');
    // Week of 4 January is open and unmet: it does not break the run yet.
    expect(habitStreaks(twice, log, d('2027-01-04'))).toEqual({
      current: 2,
      longest: 2,
      unit: 'weeks',
    });
    // Once that week has ended unmet, the run is over.
    expect(habitStreaks(twice, log, d('2027-01-11'))).toMatchObject({ current: 0, longest: 2 });
  });

  it('asks a per-week habit that starts on a Sunday for one day in its first week', () => {
    const thrice = habit({ kind: 'per-week', times: 3 }, '2026-12-27');
    expect(weekStatus(thrice, done(), d('2026-12-27'))).toEqual({ target: 1, done: 0 });
    expect(isDueToday(thrice, done(), d('2026-12-27'))).toBe(true);
    expect(habitStreaks(thrice, done('2026-12-27'), d('2026-12-27'))).toMatchObject({
      current: 1,
    });
    expect(weekStatus(thrice, done(), d('2026-12-28'))).toEqual({ target: 3, done: 0 });
  });

  it('stops asking once a per-week target is met or today is done', () => {
    const twice = habit({ kind: 'per-week', times: 2 });
    expect(isDueToday(twice, done('2026-12-21', '2026-12-22'), d('2026-12-23'))).toBe(false);
    expect(isDueToday(twice, done('2026-12-21'), d('2026-12-23'))).toBe(true);
    expect(isDueToday(twice, done('2026-12-23'), d('2026-12-23'))).toBe(false);
    expect(isDueToday(twice, done(), d('2026-12-20'))).toBe(false);
    expect(habitDayState(twice, done(), d('2026-12-20'), d('2026-12-23'))).toBe('not-started');
    expect(habitDayState(twice, done(), d('2026-12-22'), d('2026-12-23'))).toBe('open');
  });

  it('does not ask on an interval habit’s off day', () => {
    const every2 = habit({ kind: 'interval', every: 2 });
    expect(isDueToday(every2, done(), d('2026-12-22'))).toBe(false);
    expect(isDueToday(every2, done(), d('2026-12-23'))).toBe(true);
  });

  it('counts this week’s target only from the start date', () => {
    const fromWednesday = habit({ kind: 'days', weekdays: [1, 2, 3, 4, 5, 6, 7] }, '2026-12-23');
    expect(weekStatus(fromWednesday, done('2026-12-23', '2026-12-24'), d('2026-12-25'))).toEqual({
      target: 5,
      done: 2,
    });
  });

  it('has no rate for empty, reversed or future ranges', () => {
    const none = { due: 0, completed: 0, rate: null, unit: 'occurrences' };
    expect(habitProgress(daily, done(), d('2026-12-25'), d('2026-12-22'), d('2026-12-28'))).toEqual(
      none,
    );
    expect(habitProgress(daily, done(), d('2027-01-01'), d('2027-01-31'), d('2026-12-28'))).toEqual(
      none,
    );
    expect(habitProgress(daily, done(), d('2026-12-21'), d('2026-12-21'), d('2026-12-21'))).toEqual(
      none,
    );
  });

  it('rounds the completion rate to basis points', () => {
    const log = done('2026-12-21');
    expect(habitProgress(daily, log, d('2026-12-21'), d('2026-12-23'), d('2026-12-24'))).toEqual({
      due: 3,
      completed: 1,
      rate: 3333,
      unit: 'occurrences',
    });
  });

  it('handles a ten-year daily history', () => {
    const start = '2016-12-21';
    const all = new Set(datesBetween(d(start), d('2026-12-21')));
    const long = habit({ kind: 'days', weekdays: [1, 2, 3, 4, 5, 6, 7] }, start);
    const begun = performance.now();
    const streak = habitStreaks(long, all, d('2026-12-21'));
    expect(performance.now() - begun).toBeLessThan(1_000);
    expect(streak.current).toBe(all.size);
    expect(streak.longest).toBe(all.size);
  });
});

describe('QA: money and quantities', () => {
  it('reads currencies without minor units and with three', () => {
    expect(parseMoney('1234', 'JPY')).toBe(1234);
    expect(parseMoney('1,234', 'JPY')).toBe(1234);
    expect(parseMoney('1.234', 'JPY')).toBe(1234);
    expect(parseMoney('12.5', 'JPY')).toBeUndefined();
    expect(parseMoney('1.234', 'KWD')).toBe(1234);
    expect(parseMoney('1,234.567', 'KWD')).toBe(1_234_567);
    expect(parseMoney('0.5', 'KWD')).toBe(500);
    expect(parseMoney('1.2345', 'KWD')).toBeUndefined();
  });

  it('refuses blank, signed, exponent and non-ASCII-digit input', () => {
    for (const bad of ['', '   ', '.', ',', '-5', '+5', '5e3', '$5', '1/2', '١٢٣', '１２']) {
      expect(parseMoney(bad, 'USD'), bad).toBeUndefined();
    }
  });

  it('accepts spaces, no-break spaces and apostrophes as grouping', () => {
    expect(parseMoney('1 234,50', 'EUR')).toBe(123_450);
    expect(parseMoney('1\u00a0234,50', 'EUR')).toBe(123_450);
    expect(parseMoney('1\u202f234,50', 'EUR')).toBe(123_450);
    expect(parseMoney("1'234.50", 'CHF')).toBe(123_450);
    expect(parseMoney('.5', 'USD')).toBe(50);
  });

  it('refuses a decimal mark that is also used to group the whole part', () => {
    // "1.234.5" and "12,345,67" are not numbers in any locale; reading them as
    // 1234.50 and 12345.67 would silently price an item wrongly.
    expect(parseMoney('1.234.5', 'USD')).toBeUndefined();
    expect(parseMoney('12,345,67', 'USD')).toBeUndefined();
    expect(parseQuantity('1.000.5')).toBeUndefined();
    // Mixed marks stay fine.
    expect(parseMoney('1.234.567,89', 'EUR')).toBe(123_456_789);
    expect(parseMoney('1,234,567.89', 'USD')).toBe(123_456_789);
  });

  it('reads one mark before three digits as a decimal when the currency has three (design)', () => {
    // Ambiguous by nature: in KWD and for quantities "1,500" is 1.5, not 1500.
    expect(parseMoney('1,500', 'KWD')).toBe(1500);
    expect(parseQuantity('1,500')).toBe(1500);
    expect(parseQuantity('1,000,000')).toBeUndefined(); // above the quantity maximum
  });

  it('keeps amounts near the input limit exact and refuses longer ones', () => {
    expect(parseMoney('9,999,999,999,999.99', 'USD')).toBe(999_999_999_999_999);
    expect(parseMoney('99999999999999', 'USD')).toBeUndefined();
    expect(parseMoney('999999999999999', 'JPY')).toBe(999_999_999_999_999);
    expect(parseQuantity('100000')).toBe(QUANTITY_MAX_MILLI);
    expect(parseQuantity('100000.001')).toBeUndefined();
    expect(parseQuantity('0.001')).toBe(1);
    expect(parseQuantity('0.0001')).toBeUndefined();
  });

  it('rounds line totals half up and stays exact at the maximums', () => {
    expect(lineTotal(1, 499)).toBe(0);
    expect(lineTotal(1, 500)).toBe(1);
    expect(lineTotal(0, 999)).toBe(0);
    expect(lineTotal(1000, 0)).toBe(0);
    expect(lineTotal(QUANTITY_MAX_MILLI, UNIT_PRICE_MAX_MINOR)).toBe(100_000_000_000_000);
    expect(lineTotal(QUANTITY_MAX_MILLI - 1, UNIT_PRICE_MAX_MINOR - 1)).toBe(99_999_998_900_000);
  });

  it('formats negative, tiny and very large amounts exactly', () => {
    expect(formatMoney(-1250, 'USD', 'en-US')).toBe('-$12.50');
    expect(formatMoney(5, 'USD', 'en-US')).toBe('$0.05');
    expect(formatMoney(0, 'USD', 'en-US')).toBe('$0.00');
    expect(formatMoney(999_999_999_999_999, 'USD', 'en-US')).toBe('$9,999,999,999,999.99');
    expect(formatMoney(1234, 'JPY', 'en-US')).toBe('¥1,234');
    expect(plainSpaces(formatMoney(1234, 'KWD', 'en-US'))).toBe('KWD 1.234');
    expect(plainSpaces(formatMoney(123_450, 'EUR', 'de-DE'))).toBe('1.234,50 €');
    expect(scaledToDecimal(-5, 2)).toBe('-0.05');
    expect(scaledToDecimal(7, 0)).toBe('7');
    expect(formatQuantity(1)).toBe('0.001');
    expect(formatQuantity(QUANTITY_MAX_MILLI)).toBe('100000');
  });

  it('reports budget use for zero and tiny budgets', () => {
    expect(budgetUse(0, 0)).toBe(0);
    // Design: anything over a zero budget is infinitely over it.
    expect(budgetUse(1, 0)).toBe(Number.POSITIVE_INFINITY);
    expect(budgetUse(1, 3)).toBe(3333);
    expect(budgetUse(0, 100)).toBe(0);
  });
});

describe('QA: grocery totals and quick entry', () => {
  it('totals free, unpriced and purchased items', () => {
    expect(
      groceryTotals([
        { quantityMilli: 1000, unitPriceMinor: 0, purchasedAt: null },
        { quantityMilli: 2000, unitPriceMinor: null, purchasedAt: '2026-12-21T10:00:00Z' },
        { quantityMilli: 333, unitPriceMinor: 1, purchasedAt: '2026-12-21T10:00:00Z' },
      ]),
    ).toEqual({
      itemCount: 3,
      purchasedCount: 2,
      estimatedMinor: 0,
      purchasedMinor: 0,
      remainingMinor: 0,
      unpricedCount: 1,
    });
    expect(groceryTotals([])).toEqual({
      itemCount: 0,
      purchasedCount: 0,
      estimatedMinor: 0,
      purchasedMinor: 0,
      remainingMinor: 0,
      unpricedCount: 0,
    });
  });

  it('rounds each line before adding, so the total matches the lines shown', () => {
    const totals = groceryTotals([
      { quantityMilli: 500, unitPriceMinor: 1, purchasedAt: null },
      { quantityMilli: 500, unitPriceMinor: 1, purchasedAt: null },
    ]);
    expect(totals.estimatedMinor).toBe(2); // 1 + 1, not round(0.5 + 0.5)
  });

  it('stays exact for a large list at the maximums', () => {
    const items = Array.from({ length: 50 }, () => ({
      quantityMilli: QUANTITY_MAX_MILLI,
      unitPriceMinor: UNIT_PRICE_MAX_MINOR,
      purchasedAt: null,
    }));
    const totals = groceryTotals(items);
    expect(totals.estimatedMinor).toBe(5_000_000_000_000_000);
    expect(Number.isSafeInteger(totals.estimatedMinor)).toBe(true);
  });

  it('reads units in any case and commas as decimals', () => {
    expect(parseQuickItem('2 KG Rice')).toEqual({ name: 'Rice', quantityMilli: 2000, unit: 'kg' });
    expect(parseQuickItem('1,5 l milk')).toEqual({ name: 'milk', quantityMilli: 1500, unit: 'l' });
    expect(parseQuickItem('2 dozen eggs')).toEqual({
      name: 'eggs',
      quantityMilli: 2000,
      unit: 'dozen',
    });
    expect(parseQuickItem('  eggs   X12 ')).toEqual({
      name: 'eggs',
      quantityMilli: 12_000,
      unit: '',
    });
    expect(parseQuickItem('limes ×3')).toEqual({ name: 'limes', quantityMilli: 3000, unit: '' });
  });

  it('keeps names that only look like quantities', () => {
    expect(parseQuickItem('7up')).toEqual({ name: '7up', quantityMilli: 1000, unit: '' });
    expect(parseQuickItem('0 apples')).toEqual({ name: '0 apples', quantityMilli: 1000, unit: '' });
    expect(parseQuickItem('200000 g sugar')).toEqual({
      name: '200000 g sugar',
      quantityMilli: 1000,
      unit: '',
    });
    expect(parseQuickItem('12')).toEqual({ name: '12', quantityMilli: 1000, unit: '' });
    expect(parseQuickItem('')).toBeNull();
    expect(parseQuickItem('\t\n')).toBeNull();
  });

  it('treats "2x eggs" as a quantity and a name starting with x (design: not a listed form)', () => {
    expect(parseQuickItem('2x eggs')).toEqual({ name: 'x eggs', quantityMilli: 2000, unit: '' });
  });
});

describe('QA: goals', () => {
  const measurable = (startMilli: number, targetMilli: number, currentMilli: number | null) => ({
    kind: 'measurable' as const,
    measure: { unit: 'kg', startMilli, targetMilli },
    currentMilli,
    status: 'active' as const,
  });

  it('reads a decreasing target, overshoot and the wrong direction', () => {
    expect(goalProgress(measurable(100_000, 50_000, 70_000), []).fraction).toBe(6000);
    expect(goalProgress(measurable(100_000, 50_000, 40_000), []).fraction).toBe(10_000);
    expect(goalProgress(measurable(100_000, 50_000, 120_000), []).fraction).toBe(0);
    expect(goalProgress(measurable(100_000, 50_000, null), [])).toMatchObject({
      fraction: 0,
      valueMilli: 100_000,
    });
    expect(goalProgress(measurable(0, 3_000, 1_000), []).fraction).toBe(3333);
  });

  it('reports reaching a target exactly, in either direction', () => {
    expect(targetReached(measurable(100_000, 50_000, 50_000))).toBe(true);
    expect(targetReached(measurable(100_000, 50_000, 50_001))).toBe(false);
    expect(targetReached(measurable(0, 10, 10))).toBe(true);
    expect(targetReached(measurable(0, 10, 9))).toBe(false);
    expect(targetReached(measurable(0, 10, null))).toBe(false);
    expect(targetReached({ kind: 'milestones', measure: null, currentMilli: 5 } as const)).toBe(
      false,
    );
  });

  it('keeps huge values within range', () => {
    expect(goalProgress(measurable(0, 1_000_000_000_000, 1), []).fraction).toBe(0);
    expect(goalProgress(measurable(0, 1_000_000_000_000, 999_999_999_999), []).fraction).toBe(
      10_000,
    );
  });

  it('measures elapsed time for zero-length and future periods', () => {
    const sameDay = { startDate: d('2026-12-21'), targetDate: d('2026-12-21') };
    expect(timeElapsed(sameDay, d('2026-12-20'))).toBe(0);
    expect(timeElapsed(sameDay, d('2026-12-21'))).toBe(10_000);
    const year = { startDate: d('2026-01-01'), targetDate: d('2027-01-01') };
    expect(timeElapsed(year, d('2025-06-01'))).toBe(0);
    expect(timeElapsed(year, d('2028-01-01'))).toBe(10_000);
    expect(timeElapsed(year, d('2026-07-02'))).toBe(4986); // 182 of 365 days
    expect(timeElapsed({ startDate: d('2026-01-01'), targetDate: null }, d('2026-07-02'))).toBe(
      null,
    );
  });
});

describe('QA: calendar events', () => {
  const timed = (
    startDate: string,
    startTime: string,
    endDate: string,
    endTime: string,
  ): CalendarEventContent => ({
    title: 'Event',
    description: '',
    location: '',
    allDay: false,
    startDate: d(startDate),
    startTime,
    endDate: d(endDate),
    endTime,
  });

  it('gives a three-day event the whole middle day', () => {
    const event = timed('2026-12-21', '18:00', '2026-12-23', '08:00');
    expect(eventSpanOnDay(event, d('2026-12-21'))).toEqual({ start: 1080, end: 1440 });
    expect(eventSpanOnDay(event, d('2026-12-22'))).toEqual({ start: 0, end: 1440 });
    expect(eventSpanOnDay(event, d('2026-12-23'))).toEqual({ start: 0, end: 480 });
    expect(eventSpanOnDay(event, d('2026-12-20'))).toBeNull();
  });

  it('crosses a new year', () => {
    const party = timed('2026-12-31', '21:00', '2027-01-01', '02:00');
    expect(eventOnDay(party, d('2026-12-31'))).toBe(true);
    expect(eventOnDay(party, d('2027-01-01'))).toBe(true);
    expect(eventSpanOnDay(party, d('2027-01-01'))).toEqual({ start: 0, end: 120 });
  });

  it('ends an event that stops at midnight on the day before', () => {
    // 22:00 to 00:00 the next day ends exactly at midnight: nothing of it falls
    // on the next day, so it must not appear there as a block at 00:00.
    const late = timed('2026-12-21', '22:00', '2026-12-22', '00:00');
    expect(eventOnDay(late, d('2026-12-21'))).toBe(true);
    expect(eventSpanOnDay(late, d('2026-12-21'))).toEqual({ start: 1320, end: 1440 });
    expect(eventOnDay(late, d('2026-12-22'))).toBe(false);
    expect(eventSpanOnDay(late, d('2026-12-22'))).toBeNull();

    const twoDays = timed('2026-12-21', '00:00', '2026-12-23', '00:00');
    expect(eventSpanOnDay(twoDays, d('2026-12-22'))).toEqual({ start: 0, end: 1440 });
    expect(eventOnDay(twoDays, d('2026-12-23'))).toBe(false);

    // A single-day event at midnight stays on its day.
    const instant = timed('2026-12-21', '00:00', '2026-12-21', '00:00');
    expect(eventSpanOnDay(instant, d('2026-12-21'))).toEqual({ start: 0, end: 0 });
    // One minute past midnight still reaches the next day.
    const past = timed('2026-12-21', '22:00', '2026-12-22', '00:01');
    expect(eventSpanOnDay(past, d('2026-12-22'))).toEqual({ start: 0, end: 1 });
    // All-day events keep their inclusive end date.
    const allDay: CalendarEventContent = {
      ...late,
      allDay: true,
      startTime: null,
      endTime: null,
      endDate: d('2026-12-22'),
    };
    expect(eventOnDay(allDay, d('2026-12-22'))).toBe(true);
  });

  it('accepts an event that ends when it starts (design: a reminder-like instant)', () => {
    expect(eventProblem(timed('2026-12-21', '09:00', '2026-12-21', '09:00'))).toBeNull();
    expect(eventProblem(timed('2026-12-21', '09:00', '2026-12-21', '08:59'))).toMatch(/after/);
    expect(eventProblem(timed('2026-12-21', '24:00', '2026-12-21', '24:00'))).toMatch(/time/);
    expect(eventProblem(timed('2026-02-30', '09:00', '2026-02-30', '10:00'))).toMatch(/valid/);
  });
});

describe('QA: moods, journal text and tasks', () => {
  it('summarizes one day and rounds averages to one decimal', () => {
    expect(summarizeMoods([])).toMatchObject({ days: 0, average: null, highest: null });
    expect(summarizeMoods([{ mood: 3 }])).toMatchObject({ days: 1, average: 3, highest: 3 });
    const moods = [1, 2, 2, 4].map((mood) => ({ mood: mood as MoodLevel }));
    expect(summarizeMoods(moods)).toMatchObject({ average: 2.3, lowest: 1, highest: 4 });
    const many = Array.from({ length: 50_000 }, (_, i) => ({ mood: ((i % 5) + 1) as MoodLevel }));
    expect(summarizeMoods(many)).toMatchObject({ days: 50_000, average: 3 });
    expect(moodLabelFor(2.5)).toBe('Okay');
    expect(moodLabelFor(0)).toBe('Very low');
    expect(moodLabelFor(9)).toBe('Great');
  });

  it('counts words in markup, accents, emoji and no-break spaces', () => {
    expect(wordCount('')).toBe(0);
    expect(wordCount('  \n\t ')).toBe(0);
    expect(wordCount('# Title\n\n- one\n- two\n1. three')).toBe(4);
    expect(wordCount('**Bold** and *italic*')).toBe(3);
    expect(wordCount('Ünïcödé façade naïve')).toBe(3);
    expect(wordCount('hello\u00a0world')).toBe(2);
    expect(wordCount('😀 🎉 👨‍👩‍👧')).toBe(3);
    // Design: words are split on whitespace, so unspaced scripts count as one.
    expect(wordCount('今日は良い天気です')).toBe(1);
  });

  it('never cuts an excerpt through the middle of a character', () => {
    const body = `${'a'.repeat(159)}${'😀'.repeat(5)}`;
    const cut = excerpt(body);
    expect(cut).not.toMatch(LONE_SURROGATE);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(161);
    const emojiOnly = excerpt('🎉'.repeat(200), 9);
    expect(emojiOnly).not.toMatch(LONE_SURROGATE);
    expect(emojiOnly).toBe(`${'🎉'.repeat(4)}…`);
    // Short text is returned untouched.
    expect(excerpt('😀 hi')).toBe('😀 hi');
  });

  it('cuts a long excerpt at a word boundary', () => {
    const cut = excerpt(`${'word '.repeat(60)}`, 50);
    expect(cut).toBe(`${'word '.repeat(10).trim()}…`);
  });

  it('is overdue only when open and due before today', () => {
    const today = d('2027-01-01');
    expect(isOverdue({ status: 'pending', dueDate: d('2026-12-31') }, today)).toBe(true);
    expect(isOverdue({ status: 'in_progress', dueDate: d('2026-12-31') }, today)).toBe(true);
    expect(isOverdue({ status: 'pending', dueDate: today }, today)).toBe(false);
    expect(isOverdue({ status: 'pending', dueDate: null }, today)).toBe(false);
    expect(isOverdue({ status: 'completed', dueDate: d('2020-01-01') }, today)).toBe(false);
    expect(isOverdue({ status: 'cancelled', dueDate: d('2020-01-01') }, today)).toBe(false);
  });
});
