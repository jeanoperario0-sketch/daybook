import type { CalendarEvent, CalendarEventId, LocalDate } from '@daybook/core';
import { describe, expect, it } from 'vitest';
import { layoutDay, placeRecords } from './records';

const day = (value: string) => value as LocalDate;
const event = (
  title: string,
  startTime: string | null,
  endTime: string | null,
  overrides: Partial<CalendarEvent> = {},
): CalendarEvent => ({
  id: title as CalendarEventId,
  title,
  description: '',
  location: '',
  allDay: startTime === null,
  startDate: day('2026-12-21'),
  startTime,
  endDate: day('2026-12-21'),
  endTime,
  version: 1,
  createdAt: '',
  updatedAt: '',
  ...overrides,
});

describe('layoutDay', () => {
  it('puts overlapping events side by side and keeps separate ones full width', () => {
    const placed = layoutDay(
      [
        event('A', '09:00', '10:00'),
        event('B', '09:30', '11:00'),
        event('C', '10:00', '10:30'),
        event('D', '12:00', '13:00'),
        event('All day', null, null),
      ],
      day('2026-12-21'),
    );
    const by = Object.fromEntries(placed.map((span) => [span.event.title, span]));
    expect(by['A']).toMatchObject({ lane: 0, lanes: 2, start: 540, end: 600 });
    expect(by['B']).toMatchObject({ lane: 1, lanes: 2 });
    // C starts when A ends, so it reuses A's lane.
    expect(by['C']).toMatchObject({ lane: 0, lanes: 2 });
    expect(by['D']).toMatchObject({ lane: 0, lanes: 1 });
    expect(by['All day']).toBeUndefined();
  });

  it('cuts an overnight event at midnight', () => {
    const overnight = event('Night shift', '22:00', '06:00', { endDate: day('2026-12-22') });
    expect(layoutDay([overnight], day('2026-12-21'))[0]).toMatchObject({ start: 1320, end: 1440 });
    expect(layoutDay([overnight], day('2026-12-22'))[0]).toMatchObject({ start: 0, end: 360 });
  });
});

describe('placeRecords', () => {
  it('places multi-day events on each day of the range only', () => {
    const trip = event('Trip', null, null, {
      startDate: day('2026-11-29'),
      endDate: day('2026-12-02'),
    });
    const placed = placeRecords(day('2026-12-01'), day('2026-12-31'), {
      events: [trip],
      tasks: [],
      completions: [],
      lists: [],
      moods: [],
      habitLogs: [],
      goals: [],
    });
    expect([...placed.events.keys()]).toEqual(['2026-12-01', '2026-12-02']);
  });
});
