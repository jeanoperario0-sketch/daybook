import {
  createId,
  type CalendarEventContent,
  type CalendarEventId,
  type Clock,
  type GoalContent,
  type GoalId,
  type HabitContent,
  type HabitId,
  type LocalDate,
} from '@daybook/core';
import { describe, expect, it } from 'vitest';
import { createApplicationServices } from './services';
import { createTestSecurity } from './testing';

const PIN = '482915';
const day = (value: string) => value as LocalDate;
const HOUR = 3_600_000;

/** Starts at 23:30 local time on Monday 21 December 2026, half an hour before midnight. */
const unlocked = async () => {
  let now = new Date(2026, 11, 21, 23, 30).getTime();
  const clock: Clock = { now: () => new Date(now) };
  const security = createTestSecurity(clock);
  const services = createApplicationServices({ clock, security: security.support() });
  await services.lock.start();
  const setup = await services.lock.setupPin(PIN);
  if (!setup.ok) throw new Error('setup failed');
  const restart = async () => {
    await services.lock.lock();
    const next = createApplicationServices({ clock, security: security.support() });
    await next.lock.start();
    const result = await next.lock.unlock(PIN);
    if (!result.ok) throw new Error('unlock failed');
    return next;
  };
  return { services, advance: (ms: number) => (now += ms), restart };
};

const habit = (overrides: Partial<HabitContent> = {}): HabitContent => ({
  name: 'Stretch',
  description: '',
  schedule: { kind: 'days', weekdays: [1, 2, 3, 4, 5, 6, 7] },
  startDate: day('2026-12-14'),
  ...overrides,
});

describe('MoodService', () => {
  it('keeps one mood per day, edits it, and records observations', async () => {
    const { services, restart } = await unlocked();
    const first = await services.moods.log(day('2026-12-21'), 2, ' Long day ', null);
    expect(first.ok && first.value).toMatchObject({ mood: 2, note: 'Long day', version: 1 });
    const again = await services.moods.log(day('2026-12-21'), 4, '', null);
    expect(!again.ok && again.error.kind).toBe('conflict');
    const edited = await services.moods.log(day('2026-12-21'), 4, 'Better by evening', 1);
    expect(edited.ok && edited.value.mood).toBe(4);
    if (!first.ok) throw new Error('log failed');
    const note = await services.moods.addObservation(first.value.id, null, 'Walked it off');
    expect(note.ok).toBe(true);
    expect(!(await services.moods.addObservation(first.value.id, null, '  ')).ok).toBe(true);

    const next = await restart();
    expect(await next.moods.forDay(day('2026-12-21'))).toMatchObject({ mood: 4, version: 2 });
    expect(await next.moods.observations(first.value.id)).toMatchObject([
      { mood: null, note: 'Walked it off' },
    ]);
  });

  it('refuses future days and summarises primary moods', async () => {
    const { services } = await unlocked();
    const future = await services.moods.log(day('2026-12-22'), 3, '', null);
    expect(!future.ok && future.error.message).toMatch(/today or an earlier day/);
    for (const [date, mood] of [
      ['2026-12-15', 5],
      ['2026-12-16', 3],
      ['2026-12-18', 1],
    ] as const) {
      await services.moods.log(day(date), mood, '', null);
    }
    expect(await services.moods.summary(day('2026-12-14'), day('2026-12-20'))).toMatchObject({
      days: 3,
      average: 3,
      highest: 5,
      lowest: 1,
    });
  });

  it('purges removed moods after the next unlock', async () => {
    const { services, advance, restart } = await unlocked();
    const logged = await services.moods.log(day('2026-12-20'), 3, '', null);
    if (!logged.ok) throw new Error('log failed');
    await services.moods.remove(logged.value.id);
    advance(HOUR);
    const next = await restart();
    await next.moods.purgeRemoved();
    expect((await next.moods.restore(logged.value.id)).ok).toBe(false);
  });
});

describe('HabitService', () => {
  it('assigns a tick to the local day, across midnight', async () => {
    const { services, advance } = await unlocked();
    const id = createId<'habit'>() as HabitId;
    await services.habits.create(id, habit());
    // 23:30 on the 21st: today is still the 21st.
    expect(services.habits.today()).toBe('2026-12-21');
    await services.habits.setDone(id, services.habits.today(), true);
    advance(HOUR); // 00:30 on the 22nd
    expect(services.habits.today()).toBe('2026-12-22');
    const summary = await services.habits.summary(id);
    expect(summary?.today).toBe('due');
    expect([...(summary?.done ?? [])]).toEqual(['2026-12-21']);
    expect(summary?.streak.current).toBe(1);
    // Ticking the new day, then the day before, extends the run.
    await services.habits.setDone(id, day('2026-12-22'), true);
    await services.habits.setDone(id, day('2026-12-20'), true);
    expect((await services.habits.summary(id))?.streak).toMatchObject({ current: 3, longest: 3 });
  });

  it('refuses future days, days before the start, and archived habits', async () => {
    const { services, restart } = await unlocked();
    const id = createId<'habit'>() as HabitId;
    await services.habits.create(id, habit());
    expect(!(await services.habits.setDone(id, day('2026-12-22'), true)).ok).toBe(true);
    expect(!(await services.habits.setDone(id, day('2026-12-13'), true)).ok).toBe(true);
    await services.habits.setDone(id, day('2026-12-14'), true);
    await services.habits.setArchived(id, true);
    const blocked = await services.habits.setDone(id, day('2026-12-15'), true);
    expect(!blocked.ok && blocked.error.message).toMatch(/Bring this habit back/);
    expect(await services.habits.summaries()).toEqual([]);

    const next = await restart();
    const archived = await next.habits.summaries(true);
    expect([...(archived[0]?.done ?? [])]).toEqual(['2026-12-14']);
  });

  it('reports week and month progress with missed days counted', async () => {
    const { services } = await unlocked();
    const id = createId<'habit'>() as HabitId;
    await services.habits.create(id, habit({ schedule: { kind: 'days', weekdays: [1, 3, 5] } }));
    // Due Mon 14, Wed 16, Fri 18 and Mon 21 (today, still open).
    await services.habits.setDone(id, day('2026-12-14'), true);
    await services.habits.setDone(id, day('2026-12-18'), true);
    const summary = await services.habits.summary(id);
    expect(summary?.month).toMatchObject({ due: 3, completed: 2, rate: 6_667 });
    expect(summary?.week).toMatchObject({ due: 0, completed: 0, rate: null });
    expect(summary?.streak.current).toBe(1);
    expect(summary?.today).toBe('due');
  });

  it('validates habits', async () => {
    const { services } = await unlocked();
    const id = createId<'habit'>() as HabitId;
    const bad = await services.habits.create(id, habit({ name: ' ' }));
    expect(!bad.ok && bad.error.kind).toBe('invalid');
    const badSchedule = await services.habits.create(
      id,
      habit({ schedule: { kind: 'per-week', times: 9 } }),
    );
    expect(!badSchedule.ok && badSchedule.error.message).toMatch(/1 to 7/);
  });
});

describe('GoalService', () => {
  const goal = (overrides: Partial<GoalContent> = {}): GoalContent => ({
    title: 'Save for a bike',
    description: '',
    kind: 'measurable',
    startDate: day('2026-12-01'),
    targetDate: day('2027-06-01'),
    measure: { unit: 'GBP', startMilli: 0, targetMilli: 600_000 },
    ...overrides,
  });

  it('records progress, lists upcoming milestones and completes only when asked', async () => {
    const { services, restart } = await unlocked();
    const id = createId<'goal'>() as GoalId;
    await services.goals.create(id, goal());
    const recorded = await services.goals.recordValue(id, day('2026-12-21'), 600_000);
    expect(recorded.ok && recorded.value).toMatchObject({
      currentMilli: 600_000,
      status: 'active',
    });
    expect(!(await services.goals.recordValue(id, day('2026-12-22'), 1)).ok).toBe(true);
    await services.goals.addMilestone(id, { title: 'Pick a model', dueDate: day('2026-12-30') });
    await services.goals.addMilestone(id, { title: 'Test ride', dueDate: day('2027-05-01') });
    expect((await services.goals.upcomingMilestones()).map((m) => m.milestone.title)).toEqual([
      'Pick a model',
    ]);
    await services.goals.setCompleted(id, true);

    const next = await restart();
    const detail = await next.goals.get(id);
    expect(detail?.goal.status).toBe('completed');
    expect(detail?.milestones).toHaveLength(2);
    expect(await next.goals.updates(id)).toHaveLength(1);
    // Completed goals have no upcoming milestones.
    expect(await next.goals.upcomingMilestones()).toEqual([]);
  });

  it('validates goals and milestones', async () => {
    const { services } = await unlocked();
    const id = createId<'goal'>() as GoalId;
    expect(!(await services.goals.create(id, goal({ title: '' }))).ok).toBe(true);
    await services.goals.create(id, goal());
    const milestone = await services.goals.addMilestone(id, { title: ' ', dueDate: null });
    expect(!milestone.ok && milestone.error.kind).toBe('invalid');
  });
});

describe('EventService', () => {
  const event = (overrides: Partial<CalendarEventContent> = {}): CalendarEventContent => ({
    title: 'Dinner with Sam',
    description: '',
    location: '',
    allDay: false,
    startDate: day('2026-12-23'),
    startTime: '19:00',
    endDate: day('2026-12-23'),
    endTime: '21:30',
    ...overrides,
  });

  it('keeps wall-clock times and survives restart', async () => {
    const { services, restart } = await unlocked();
    const id = createId<'calendar-event'>() as CalendarEventId;
    const created = await services.events.create(id, event());
    expect(created.ok).toBe(true);
    const bad = await services.events.create(
      createId<'calendar-event'>() as CalendarEventId,
      event({ endTime: '18:00' }),
    );
    expect(!bad.ok && bad.error.kind).toBe('invalid');
    const moved = await services.events.update(id, 1, event({ startTime: '20:00' }));
    expect(moved.ok && moved.value.startTime).toBe('20:00');

    const next = await restart();
    expect(await next.events.range(day('2026-12-21'), day('2026-12-27'))).toMatchObject([
      { title: 'Dinner with Sam', startTime: '20:00', endTime: '21:30' },
    ]);
  });
});
