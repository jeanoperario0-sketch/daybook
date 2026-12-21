import type { EntityId } from './id';
import { parseLocalDate, type LocalDate } from './local-date';
import { addDays } from './recurrence';

export type CalendarEventId = EntityId<'calendar-event'>;

export const EVENT_TITLE_MAX = 120;
export const EVENT_DESCRIPTION_MAX = 5_000;
export const EVENT_LOCATION_MAX = 200;

/** A time of day, `HH:MM` on a 24-hour clock. */
export type TimeOfDay = string;

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isTimeOfDay = (value: string): value is TimeOfDay => TIME_PATTERN.test(value);

/** Minutes after midnight. */
export const minutesOf = (time: TimeOfDay): number =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/**
 * An event on the calendar. Times are wall-clock ("floating"): an event at
 * 09:00 stays at 09:00 on its day wherever the device is, like a paper diary,
 * and dates never shift across time zones or daylight-saving changes.
 * All-day events have no times.
 */
export interface CalendarEventContent {
  readonly title: string;
  readonly description: string;
  readonly location: string;
  readonly allDay: boolean;
  readonly startDate: LocalDate;
  readonly startTime: TimeOfDay | null;
  readonly endDate: LocalDate;
  readonly endTime: TimeOfDay | null;
}

export interface CalendarEvent extends CalendarEventContent {
  readonly id: CalendarEventId;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const eventProblem = (event: CalendarEventContent): string | null => {
  if (!event.title.trim()) return 'Give the event a title.';
  if (event.title.trim().length > EVENT_TITLE_MAX) {
    return `Keep the title under ${EVENT_TITLE_MAX} characters.`;
  }
  if (event.description.length > EVENT_DESCRIPTION_MAX) return 'The description is too long.';
  if (event.location.length > EVENT_LOCATION_MAX) return 'The place is too long.';
  if (!parseLocalDate(event.startDate) || !parseLocalDate(event.endDate)) {
    return 'Choose valid dates.';
  }
  if (event.allDay) {
    if (event.startTime !== null || event.endTime !== null) return 'An all-day event has no times.';
    if (event.endDate < event.startDate) return 'The event must end on or after the day it starts.';
    return null;
  }
  if (
    !event.startTime ||
    !event.endTime ||
    !isTimeOfDay(event.startTime) ||
    !isTimeOfDay(event.endTime)
  ) {
    return 'Choose a start and end time.';
  }
  if (`${event.endDate}T${event.endTime}` < `${event.startDate}T${event.startTime}`) {
    return 'The event must end after it starts.';
  }
  return null;
};

type EventDays = Pick<CalendarEventContent, 'startDate' | 'endDate'> & {
  readonly endTime?: TimeOfDay | null;
};

/**
 * The last day the event occupies. A timed event that ends exactly at
 * midnight ends on the day before: none of it falls on its end date.
 */
const lastDay = (event: EventDays): LocalDate =>
  event.endTime === '00:00' && event.endDate > event.startDate
    ? addDays(event.endDate, -1)
    : event.endDate;

/** True when any part of the event falls on the date. */
export const eventOnDay = (event: EventDays, date: LocalDate) =>
  event.startDate <= date && lastDay(event) >= date;

/**
 * The part of a timed event on one day, in minutes after midnight
 * (`end` is 1440 when it runs past midnight). Null for all-day events.
 */
export const eventSpanOnDay = (
  event: CalendarEventContent,
  date: LocalDate,
): { start: number; end: number } | null => {
  if (event.allDay || !event.startTime || !event.endTime || !eventOnDay(event, date)) return null;
  const start = event.startDate === date ? minutesOf(event.startTime) : 0;
  const end = event.endDate === date ? minutesOf(event.endTime) : 24 * 60;
  return { start, end: Math.max(end, start) };
};

/** Sort order for a day: all-day first, then by start time, then by title. */
export const compareEvents = (a: CalendarEventContent, b: CalendarEventContent) => {
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  const left = `${a.startDate}T${a.startTime ?? ''}`;
  const right = `${b.startDate}T${b.startTime ?? ''}`;
  return left < right ? -1 : left > right ? 1 : a.title.localeCompare(b.title);
};
