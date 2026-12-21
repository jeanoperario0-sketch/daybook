import { describe, expect, it } from 'vitest';
import {
  datesBetween,
  endOfMonth,
  eventProblem,
  eventSpanOnDay,
  goalProblem,
  goalProgress,
  habitDayState,
  habitProgress,
  habitStreaks,
  isDueToday,
  isoWeekday,
  scheduleProblem,
  startOfIsoWeek,
  summarizeMoods,
  targetReached,
  timeElapsed,
  toLocalDate,
  weekStatus,
  type CalendarEventContent,
  type HabitContent,
  type LocalDate,
} from './index';

const d = (value: string) => value as LocalDate;
const done = (...dates: string[]) => new Set(dates.map(d));

describe('calendar arithmetic', () => {
  it('finds ISO weekdays and week starts without time zones', () => {
    expect(isoWeekday(d('2026-12-21'))).toBe(1); // Monday
    expect(isoWeekday(d('2026-12-27'))).toBe(7);
    expect(isoWeekday(d('1969-12-31'))).toBe(3); // before the epoch
    expect(startOfIsoWeek(d('2027-01-03'))).toBe('2026-12-28');
    expect(endOfMonth(d('2028-02-10'))).toBe('2028-02-29');
    // A daylight-saving change (late March in Europe, early March in the US) is just another day.
    expect(datesBetween(d('2027-03-27'), d('2027-03-29'))).toEqual([
      '2027-03-27',
      '2027-03-28',
      '2027-03-29',
    ]);
  });

  it('takes the day from the device clock, so a time near midnight stays on its own day', () => {
    expect(toLocalDate(new Date(2026, 11, 21, 23, 59, 59))).toBe('2026-12-21');
    expect(toLocalDate(new Date(2026, 11, 22, 0, 0, 1))).toBe('2026-12-22');
  });
});

describe('habit streaks', () => {
  const daily: HabitContent = {
    name: 'Walk',
    description: '',
    schedule: { kind: 'days', weekdays: [1, 2, 3, 4, 5, 6, 7] },
    startDate: d('2026-12-01'),
  };

  it('counts a run of due days and keeps it while today is still open', () => {
    const log = done('2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20');
    expect(habitStreaks(daily, log, d('2026-12-21'))).toEqual({
      current: 4,
      longest: 4,
      unit: 'occurrences',
    });
    log.add(d('2026-12-21'));
    expect(habitStreaks(daily, log, d('2026-12-21')).current).toBe(5);
  });

  it('breaks the run on a missed day and remembers the longest', () => {
    const log = done('2026-12-01', '2026-12-02', '2026-12-03', '2026-12-05', '2026-12-06');
    expect(habitStreaks(daily, log, d('2026-12-06'))).toMatchObject({ current: 2, longest: 3 });
    // Yesterday missed: the current run is over even before today ends.
    expect(habitStreaks(daily, done('2026-12-19'), d('2026-12-21')).current).toBe(0);
  });

  it('skips days that are not due, and ignores extra completions on them', () => {
    const weekdays: HabitContent = { ...daily, schedule: { kind: 'days', weekdays: [1, 3, 5] } };
    // Mon 14, Wed 16, Fri 18 done; weekend not due; Mon 21 open.
    const log = done('2026-12-14', '2026-12-16', '2026-12-18', '2026-12-19');
    expect(habitStreaks(weekdays, log, d('2026-12-21'))).toMatchObject({ current: 3 });
    expect(habitDayState(weekdays, log, d('2026-12-20'), d('2026-12-21'))).toBe('off');
    expect(habitDayState(weekdays, log, d('2026-12-21'), d('2026-12-21'))).toBe('due');
    expect(habitDayState(weekdays, log, d('2026-12-11'), d('2026-12-21'))).toBe('missed');
    expect(habitDayState(weekdays, log, d('2026-12-23'), d('2026-12-21'))).toBe('upcoming');
    expect(habitDayState(weekdays, log, d('2026-11-30'), d('2026-12-21'))).toBe('not-started');
  });

  it('counts every N days from the start date', () => {
    const third: HabitContent = { ...daily, schedule: { kind: 'interval', every: 3 } };
    // Due on 1, 4, 7, 10 …
    const log = done('2026-12-01', '2026-12-04', '2026-12-07', '2026-12-10', '2026-12-11');
    expect(habitStreaks(third, log, d('2026-12-12'))).toMatchObject({ current: 4, longest: 4 });
    expect(habitStreaks(third, log, d('2026-12-14')).current).toBe(0); // 13 missed
  });

  it('counts weeks for a per-week habit, with a short first week', () => {
    // Starts Thursday 10 Dec (ISO week of Mon 7 Dec): that week asks for at most 4 days.
    const thrice: HabitContent = {
      ...daily,
      schedule: { kind: 'per-week', times: 3 },
      startDate: d('2026-12-10'),
    };
    const log = done(
      '2026-12-10',
      '2026-12-11',
      '2026-12-12', // week of 7 Dec: met
      '2026-12-14',
      '2026-12-15',
      '2026-12-20', // week of 14 Dec: met
      '2026-12-21', // week of 21 Dec: 1 of 3, still open
    );
    expect(habitStreaks(thrice, log, d('2026-12-21'))).toEqual({
      current: 2,
      longest: 2,
      unit: 'weeks',
    });
    expect(weekStatus(thrice, log, d('2026-12-21'))).toEqual({ target: 3, done: 1 });
    expect(isDueToday(thrice, log, d('2026-12-22'))).toBe(true);
    // A week that ended short breaks the run.
    expect(habitStreaks(thrice, log, d('2026-12-28')).current).toBe(0);
  });
});

describe('habit progress', () => {
  const daily: HabitContent = {
    name: 'Read',
    description: '',
    schedule: { kind: 'days', weekdays: [1, 2, 3, 4, 5, 6, 7] },
    startDate: d('2026-12-10'),
  };

  it('clips to the start date and to today, and leaves an open today out', () => {
    const log = done('2026-12-10', '2026-12-11', '2026-12-13');
    // December so far: 10–13 due (14 is today and open): 3 of 4.
    expect(habitProgress(daily, log, d('2026-12-01'), d('2026-12-31'), d('2026-12-14'))).toEqual({
      due: 4,
      completed: 3,
      rate: 7_500,
      unit: 'occurrences',
    });
    log.add(d('2026-12-14'));
    expect(habitProgress(daily, log, d('2026-12-01'), d('2026-12-31'), d('2026-12-14')).rate).toBe(
      8_000,
    );
    expect(habitProgress(daily, log, d('2026-11-01'), d('2026-11-30'), d('2026-12-14')).rate).toBe(
      null,
    );
  });

  it('counts met weeks for a per-week habit', () => {
    const twice: HabitContent = {
      ...daily,
      schedule: { kind: 'per-week', times: 2 },
      startDate: d('2026-11-30'),
    };
    const log = done('2026-11-30', '2026-12-02', '2026-12-08', '2026-12-14', '2026-12-16');
    // Weeks of 30 Nov (met), 7 Dec (1 of 2), 14 Dec (met); 21 Dec open and not met: left out.
    expect(habitProgress(twice, log, d('2026-12-01'), d('2026-12-31'), d('2026-12-21'))).toEqual({
      due: 3,
      completed: 2,
      rate: 6_667,
      unit: 'weeks',
    });
  });

  it('explains invalid schedules', () => {
    expect(scheduleProblem({ kind: 'days', weekdays: [] })).toMatch(/at least one/);
    expect(scheduleProblem({ kind: 'days', weekdays: [1, 1] })).not.toBeNull();
    expect(scheduleProblem({ kind: 'per-week', times: 8 })).toMatch(/1 to 7/);
    expect(scheduleProblem({ kind: 'interval', every: 0 })).not.toBeNull();
    expect(scheduleProblem({ kind: 'interval', every: 2 })).toBeNull();
  });
});

describe('goals', () => {
  const measure = { unit: 'km', startMilli: 0, targetMilli: 100_000 };

  it('reads progress along the line from start to target, either direction', () => {
    const goal = { kind: 'measurable' as const, measure, status: 'active' as const };
    expect(goalProgress({ ...goal, currentMilli: null }, []).fraction).toBe(0);
    expect(goalProgress({ ...goal, currentMilli: 42_500 }, []).fraction).toBe(4_250);
    expect(goalProgress({ ...goal, currentMilli: 130_000 }, []).fraction).toBe(10_000);
    const debt = { unit: 'USD', startMilli: 5_000_000, targetMilli: 0 };
    const paying = { kind: 'measurable' as const, measure: debt, status: 'active' as const };
    expect(goalProgress({ ...paying, currentMilli: 3_750_000 }, []).fraction).toBe(2_500);
    expect(goalProgress({ ...paying, currentMilli: 6_000_000 }, []).fraction).toBe(0);
    expect(targetReached({ ...paying, currentMilli: 0 })).toBe(true);
    expect(targetReached({ ...goal, currentMilli: 99_999 })).toBe(false);
  });

  it('uses milestones for goals without a number, and completion wins', () => {
    const goal = { kind: 'milestones' as const, measure: null, currentMilli: null };
    const milestones = [{ completedAt: 'x' }, { completedAt: null }, { completedAt: 'y' }];
    expect(goalProgress({ ...goal, status: 'active' }, milestones)).toEqual({
      fraction: 6_667,
      valueMilli: null,
      milestonesDone: 2,
      milestonesTotal: 3,
    });
    expect(goalProgress({ ...goal, status: 'active' }, []).fraction).toBe(0);
    expect(goalProgress({ ...goal, status: 'completed' }, []).fraction).toBe(10_000);
  });

  it('reports elapsed time toward the target date', () => {
    const span = { startDate: d('2026-01-01'), targetDate: d('2026-01-11') };
    expect(timeElapsed(span, d('2025-12-25'))).toBe(0);
    expect(timeElapsed(span, d('2026-01-05'))).toBe(4_000);
    expect(timeElapsed(span, d('2026-02-01'))).toBe(10_000);
    expect(timeElapsed({ ...span, targetDate: null }, d('2026-01-05'))).toBeNull();
  });

  it('validates goals', () => {
    const base = {
      title: 'Run 100 km',
      description: '',
      kind: 'measurable' as const,
      startDate: d('2026-12-01'),
      targetDate: d('2027-03-01'),
      measure,
    };
    expect(goalProblem(base)).toBeNull();
    expect(goalProblem({ ...base, title: ' ' })).toMatch(/title/);
    expect(goalProblem({ ...base, targetDate: d('2026-11-01') })).toMatch(/on or after/);
    expect(goalProblem({ ...base, measure: { ...measure, targetMilli: 0 } })).toMatch(/differ/);
    expect(goalProblem({ ...base, measure: null })).toMatch(/start/);
    expect(goalProblem({ ...base, kind: 'milestones' })).toMatch(/Only a measurable/);
    expect(goalProblem({ ...base, kind: 'milestones', measure: null })).toBeNull();
  });
});

describe('mood summaries', () => {
  it('averages primary moods and leaves days without a mood out', () => {
    expect(summarizeMoods([{ mood: 4 }, { mood: 2 }, { mood: 5 }])).toEqual({
      days: 3,
      average: 3.7,
      counts: { 1: 0, 2: 1, 3: 0, 4: 1, 5: 1 },
      highest: 5,
      lowest: 2,
    });
    expect(summarizeMoods([]).average).toBeNull();
  });
});

describe('calendar events', () => {
  const event: CalendarEventContent = {
    title: 'Dentist',
    description: '',
    location: '',
    allDay: false,
    startDate: d('2026-12-21'),
    startTime: '09:30',
    endDate: d('2026-12-21'),
    endTime: '10:15',
  };

  it('validates times and order', () => {
    expect(eventProblem(event)).toBeNull();
    expect(eventProblem({ ...event, endTime: '09:00' })).toMatch(/after it starts/);
    expect(eventProblem({ ...event, startTime: '25:00' })).toMatch(/start and end/);
    expect(eventProblem({ ...event, allDay: true })).toMatch(/no times/);
    expect(
      eventProblem({
        ...event,
        allDay: true,
        startTime: null,
        endTime: null,
        endDate: d('2026-12-20'),
      }),
    ).toMatch(/on or after/);
  });

  it('splits an overnight event across its days', () => {
    const overnight = { ...event, startTime: '22:00', endDate: d('2026-12-22'), endTime: '02:00' };
    expect(eventSpanOnDay(overnight, d('2026-12-21'))).toEqual({ start: 1320, end: 1440 });
    expect(eventSpanOnDay(overnight, d('2026-12-22'))).toEqual({ start: 0, end: 120 });
    expect(eventSpanOnDay(overnight, d('2026-12-23'))).toBeNull();
  });
});
