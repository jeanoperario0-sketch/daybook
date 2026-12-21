import { parseLocalDate, toLocalDate, type LocalDate } from '@daybook/core';

/** Local noon avoids daylight-saving edges when turning a LocalDate back into a Date. */
export const fromLocalDate = (date: LocalDate): Date => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12);
};

export const today = (): LocalDate => toLocalDate(new Date());

export const longDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
export const weekdayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
export const monthYear = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
export const dayMonth = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' });
export const timeOfDay = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export const formatLong = (date: LocalDate) => longDate.format(fromLocalDate(date));

/** `YYYY-MM` for the month that holds the date. */
export const monthKey = (date: LocalDate) => date.slice(0, 7);

export const parseMonthKey = (key: string | null): LocalDate | undefined =>
  key && /^\d{4}-\d{2}$/.test(key) ? parseLocalDate(`${key}-01`) : undefined;

export const monthStart = (date: LocalDate): LocalDate => `${monthKey(date)}-01` as LocalDate;

export const daysInMonth = (date: LocalDate): number => {
  const d = fromLocalDate(date);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
};

export const monthEnd = (date: LocalDate): LocalDate =>
  `${monthKey(date)}-${String(daysInMonth(date)).padStart(2, '0')}` as LocalDate;

export const addMonths = (date: LocalDate, months: number): LocalDate => {
  const d = fromLocalDate(monthStart(date));
  return toLocalDate(new Date(d.getFullYear(), d.getMonth() + months, 1, 12));
};

export const dayOfMonth = (date: LocalDate, day: number): LocalDate =>
  `${monthKey(date)}-${String(day).padStart(2, '0')}` as LocalDate;
