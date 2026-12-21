import { describe, expect, it } from 'vitest';
import { groceryTotals, parseQuickItem } from './groceries';
import type { LocalDate } from './local-date';
import {
  budgetUse,
  formatMoney,
  formatQuantity,
  lineTotal,
  parseMoney,
  parseQuantity,
  parseScaled,
} from './money';
import {
  addMonths,
  isOccurrence,
  nextDueDate,
  nextOccurrenceAfter,
  occurrencesBetween,
  recurrenceProblem,
  type Recurrence,
} from './recurrence';

const d = (value: string) => value as LocalDate;
const rule = (overrides: Partial<Recurrence> = {}): Recurrence => ({
  unit: 'day',
  interval: 1,
  anchor: d('2026-01-31'),
  until: null,
  ...overrides,
});

describe('recurrence', () => {
  it('steps days and weeks from the anchor', () => {
    expect(nextOccurrenceAfter(rule({ anchor: d('2026-12-01') }), d('2026-12-01'))).toBe(
      '2026-12-02',
    );
    const fortnightly = rule({ unit: 'week', interval: 2, anchor: d('2026-12-07') });
    expect(nextOccurrenceAfter(fortnightly, d('2026-12-07'))).toBe('2026-12-21');
    expect(nextOccurrenceAfter(fortnightly, d('2026-12-10'))).toBe('2026-12-21');
    expect(nextOccurrenceAfter(fortnightly, d('2026-11-01'))).toBe('2026-12-07');
  });

  it('keeps the day of the month without drifting after a short month', () => {
    const monthly = rule({ unit: 'month' });
    expect(nextOccurrenceAfter(monthly, d('2026-01-31'))).toBe('2026-02-28');
    expect(nextOccurrenceAfter(monthly, d('2026-02-28'))).toBe('2026-03-31');
    expect(nextOccurrenceAfter(monthly, d('2026-04-30'))).toBe('2026-05-31');
    expect(addMonths(d('2028-01-31'), 1)).toBe('2028-02-29');
  });

  it('handles yearly schedules on 29 February', () => {
    const yearly = rule({ unit: 'year', anchor: d('2028-02-29') });
    expect(nextOccurrenceAfter(yearly, d('2028-02-29'))).toBe('2029-02-28');
    expect(nextOccurrenceAfter(yearly, d('2031-03-01'))).toBe('2032-02-29');
  });

  it('stops at the end date', () => {
    const limited = rule({ unit: 'week', anchor: d('2026-12-01'), until: d('2026-12-15') });
    expect(nextOccurrenceAfter(limited, d('2026-12-08'))).toBe('2026-12-15');
    expect(nextOccurrenceAfter(limited, d('2026-12-15'))).toBeNull();
  });

  it('moves an overdue task to the next occurrence after today', () => {
    const weekly = rule({ unit: 'week', anchor: d('2026-11-02') });
    expect(nextDueDate(weekly, d('2026-11-30'), d('2026-12-21'))).toBe('2026-12-28');
    // Completed early: the next occurrence follows the due date.
    expect(nextDueDate(weekly, d('2026-12-28'), d('2026-12-21'))).toBe('2027-01-04');
  });

  it('lists occurrences in a range without storing them', () => {
    const weekly = rule({ unit: 'week', anchor: d('2026-12-01') });
    expect(occurrencesBetween(weekly, d('2026-12-08'), d('2026-12-01'), d('2026-12-31'))).toEqual([
      '2026-12-08',
      '2026-12-15',
      '2026-12-22',
      '2026-12-29',
    ]);
    expect(isOccurrence(weekly, d('2026-12-15'))).toBe(true);
    expect(isOccurrence(weekly, d('2026-12-16'))).toBe(false);
  });

  it('explains invalid schedules', () => {
    expect(
      recurrenceProblem({ unit: 'week', interval: 0, anchor: '2026-12-01', until: null }),
    ).toMatch(/Repeat every/);
    expect(
      recurrenceProblem({ unit: 'week', interval: 1, anchor: '2026-12-01', until: '2026-11-01' }),
    ).toMatch(/end date/);
    expect(
      recurrenceProblem({ unit: 'week', interval: 2, anchor: '2026-12-01', until: null }),
    ).toBeNull();
  });
});

describe('money', () => {
  it('parses typed amounts into integer minor units', () => {
    expect(parseMoney('12.50', 'USD')).toBe(1250);
    expect(parseMoney('12,5', 'EUR')).toBe(1250);
    expect(parseMoney('1,234.56', 'USD')).toBe(123456);
    expect(parseMoney('1.234,56', 'EUR')).toBe(123456);
    expect(parseMoney('1,234', 'USD')).toBe(123400);
    expect(parseMoney('0.1', 'USD')).toBe(10);
    expect(parseMoney('500', 'JPY')).toBe(500);
    // One mark followed by exactly three digits groups thousands.
    expect(parseMoney('1.005', 'USD')).toBe(100500);
    expect(parseMoney('1.0055', 'USD')).toBeUndefined();
    // A first group with a leading zero is a mistyped decimal, never grouping.
    expect(parseMoney('0.019', 'USD')).toBeUndefined();
    expect(parseMoney('0,019', 'EUR')).toBeUndefined();
    expect(parseMoney('1234.567', 'USD')).toBeUndefined();
    expect(parseMoney('12,345,678.90', 'USD')).toBe(1_234_567_890);
    expect(parseQuantity('0.019')).toBe(19);
    expect(parseMoney('-3', 'USD')).toBeUndefined();
    expect(parseMoney('abc', 'USD')).toBeUndefined();
    expect(parseScaled('1,2,3', 2)).toBeUndefined();
  });

  it('avoids floating-point drift', () => {
    // 0.1 + 0.2 as money: 10 + 20 minor units, exactly 30.
    expect(parseMoney('0.1', 'USD')! + parseMoney('0.2', 'USD')!).toBe(30);
    expect(lineTotal(3000, 333)).toBe(999);
    expect(lineTotal(1500, 199)).toBe(299); // 298.5 rounds half up
    expect(lineTotal(333, 100)).toBe(33);
    expect(lineTotal(100_000_000, 1_000_000_000)).toBe(100_000_000_000_000);
  });

  it('formats minor units for display', () => {
    expect(formatMoney(1250, 'USD', 'en-US')).toBe('$12.50');
    expect(formatMoney(500, 'JPY', 'en-US')).toBe('¥500');
    expect(formatQuantity(1500)).toBe('1.5');
    expect(formatQuantity(2000)).toBe('2');
    expect(parseQuantity('0')).toBeUndefined();
    expect(parseQuantity('0.25')).toBe(250);
  });

  it('reports budget use in basis points', () => {
    expect(budgetUse(7500, 10000)).toBe(7500);
    expect(budgetUse(12000, 10000)).toBe(12000);
    expect(budgetUse(100, null)).toBeNull();
  });
});

describe('groceries', () => {
  it('totals estimated, purchased and remaining cost', () => {
    const totals = groceryTotals([
      { quantityMilli: 2000, unitPriceMinor: 150, purchasedAt: '2026-12-21T10:00:00Z' },
      { quantityMilli: 1500, unitPriceMinor: 199, purchasedAt: null },
      { quantityMilli: 1000, unitPriceMinor: null, purchasedAt: null },
    ]);
    expect(totals).toEqual({
      itemCount: 3,
      purchasedCount: 1,
      estimatedMinor: 599,
      purchasedMinor: 300,
      remainingMinor: 299,
      unpricedCount: 1,
    });
  });

  it('reads quick entries', () => {
    expect(parseQuickItem('2 kg apples')).toEqual({
      name: 'apples',
      quantityMilli: 2000,
      unit: 'kg',
    });
    expect(parseQuickItem('1.5l milk')).toEqual({ name: 'milk', quantityMilli: 1500, unit: 'l' });
    expect(parseQuickItem('3 red onions')).toEqual({
      name: 'red onions',
      quantityMilli: 3000,
      unit: '',
    });
    expect(parseQuickItem('eggs x12')).toEqual({ name: 'eggs', quantityMilli: 12000, unit: '' });
    expect(parseQuickItem('  bread ')).toEqual({ name: 'bread', quantityMilli: 1000, unit: '' });
    expect(parseQuickItem('   ')).toBeNull();
  });
});
