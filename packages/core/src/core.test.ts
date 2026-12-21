import { describe, expect, it } from 'vitest';
import {
  createId,
  dayOfYear,
  daysInYear,
  err,
  fixedClock,
  isEntityId,
  isErr,
  isOk,
  ok,
  parseLocalDate,
  toLocalDate,
} from './index';

describe('Result', () => {
  it('distinguishes success from failure', () => {
    expect(isOk(ok(1))).toBe(true);
    expect(isErr(err(new Error('x')))).toBe(true);
  });
});

describe('EntityId', () => {
  it('creates unique, well-formed identifiers', () => {
    const a = createId<'test'>();
    const b = createId<'test'>();
    expect(a).not.toBe(b);
    expect(isEntityId(a)).toBe(true);
    expect(isEntityId('not-an-id')).toBe(false);
  });
});

describe('LocalDate', () => {
  it('formats a Date in local time', () => {
    expect(toLocalDate(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('rejects malformed and impossible dates', () => {
    expect(parseLocalDate('2026-12-21')).toBe('2026-12-21');
    expect(parseLocalDate('2026-02-30')).toBeUndefined();
    expect(parseLocalDate('21/12/2026')).toBeUndefined();
  });

  it('counts the day of the year, including leap years', () => {
    expect(dayOfYear(new Date(2026, 0, 1))).toBe(1);
    expect(dayOfYear(new Date(2026, 11, 21))).toBe(355);
    expect(daysInYear(new Date(2028, 5, 1))).toBe(366);
    expect(daysInYear(new Date(2100, 5, 1))).toBe(365);
  });
});

describe('Clock', () => {
  it('returns a fixed instant for tests', () => {
    const instant = new Date('2026-12-21T09:00:00Z');
    expect(fixedClock(instant).now().toISOString()).toBe(instant.toISOString());
  });
});
