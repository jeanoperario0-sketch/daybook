import type { Brand } from './id';

/**
 * A calendar date with no time or time zone, in ISO form `YYYY-MM-DD`.
 * Daybook organizes most records by the day they belong to, so this is a core value type.
 */
export type LocalDate = Brand<string, 'LocalDate'>;

const LOCAL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (value: number, length = 2): string => String(value).padStart(length, '0');

/** Converts a JavaScript Date to the LocalDate it falls on in the device's time zone. */
export const toLocalDate = (date: Date): LocalDate =>
  `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` as LocalDate;

/** Parses `YYYY-MM-DD`; returns undefined for malformed or impossible dates such as 2026-02-30. */
export const parseLocalDate = (value: string): LocalDate | undefined => {
  const match = LOCAL_DATE_PATTERN.exec(value);
  if (!match) return undefined;
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  const date = new Date(y, m - 1, d);
  const valid = date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
  return valid ? (value as LocalDate) : undefined;
};

/** Day of the year, 1 for January 1. */
export const dayOfYear = (date: Date): number => {
  const start = Date.UTC(date.getFullYear(), 0, 1);
  const current = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor((current - start) / 86_400_000) + 1;
};

/** Number of days in the year that contains the date (365 or 366). */
export const daysInYear = (date: Date): number => {
  const year = date.getFullYear();
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return leap ? 366 : 365;
};
