import {
  createId,
  type CalendarEventContent,
  type CalendarEventId,
  type GoalContent,
  type GoalId,
  type GoalMilestoneId,
  type GoalUpdateId,
  type HabitContent,
  type HabitId,
  type LocalDate,
  type MoodEntryId,
  type MoodObservationId,
  type Result,
} from '@daybook/core';
import { DataKey } from '@daybook/security';
import { afterEach, describe, expect, it } from 'vitest';
import { createEventRepository } from './event-repository';
import { createGoalRepository } from './goal-repository';
import { createHabitRepository, maskToWeekdays, weekdaysToMask } from './habit-repository';
import { DatabaseManager } from './manager';
import { createMoodRepository } from './mood-repository';
import { createTestDriver, type DriverFlavor } from './testing';

const day = (value: string) => value as LocalDate;
const T0 = '2026-12-21T09:00:00.000Z';
const T1 = '2026-12-21T09:05:00.000Z';
const T2 = '2026-12-21T09:10:00.000Z';
const LATER = '2026-12-22T09:00:00.000Z';

const managers: DatabaseManager[] = [];
afterEach(async () => {
  for (const manager of managers.splice(0)) await manager.close();
});

const open = async (flavor: DriverFlavor) => {
  const driver = createTestDriver(flavor);
  const key = DataKey.generate();
  const bytes = key.exportBytes();
  const manager = new DatabaseManager(driver);
  await manager.open(key);
  managers.push(manager);
  const repos = (m: DatabaseManager) => ({
    moods: createMoodRepository(() => m.connection()),
    habits: createHabitRepository(() => m.connection()),
    goals: createGoalRepository(() => m.connection()),
    events: createEventRepository(() => m.connection()),
  });
  const reopen = async () => {
    await manager.close();
    const next = new DatabaseManager(driver);
    await next.open(DataKey.adopt(new Uint8Array(bytes)));
    managers.push(next);
    return { manager: next, ...repos(next) };
  };
  return { manager, ...repos(manager), reopen };
};

const value = <T, E>(result: Result<T, E>): T => {
  if (!result.ok) throw result.error;
  return result.value;
};

const habit = (overrides: Partial<HabitContent> = {}): HabitContent => ({
  name: 'Walk',
  description: '',
  schedule: { kind: 'days', weekdays: [1, 3, 5] },
  startDate: day('2026-12-01'),
  ...overrides,
});

const goal = (overrides: Partial<GoalContent> = {}): GoalContent => ({
  title: 'Run 100 km',
  description: '',
  kind: 'measurable',
  startDate: day('2026-12-01'),
  targetDate: day('2027-03-01'),
  measure: { unit: 'km', startMilli: 0, targetMilli: 100_000 },
  ...overrides,
});

const event = (overrides: Partial<CalendarEventContent> = {}): CalendarEventContent => ({
  title: 'Dentist',
  description: '',
  location: 'High Street',
  allDay: false,
  startDate: day('2026-12-22'),
  startTime: '09:30',
  endDate: day('2026-12-22'),
  endTime: '10:15',
  ...overrides,
});

it('stores weekdays as a bit mask and reads them back', () => {
  expect(weekdaysToMask([1, 3, 5])).toBe(0b10101);
  expect(maskToWeekdays(weekdaysToMask([7, 2]))).toEqual([2, 7]);
  expect(weekdaysToMask([1, 2, 3, 4, 5, 6, 7])).toBe(127);
});

describe.each<DriverFlavor>(['web', 'android-bridge'])('tracking repositories (%s)', (flavor) => {
  describe('mood', () => {
    it('keeps one primary mood per day and edits it with a version check', async () => {
      const { moods, reopen } = await open(flavor);
      const date = day('2026-12-21');
      const first = value(
        await moods.save(
          {
            id: createId() as MoodEntryId,
            date,
            mood: 2,
            note: 'Slow start',
            expectedVersion: null,
          },
          T0,
        ),
      );
      // A second "new" mood for the same day from a stale screen is a conflict, not a duplicate.
      const stale = await moods.save(
        { id: createId() as MoodEntryId, date, mood: 5, note: '', expectedVersion: null },
        T1,
      );
      expect(stale.ok ? null : stale.error.kind).toBe('conflict');
      const edited = value(
        await moods.save(
          { id: createId() as MoodEntryId, date, mood: 4, note: 'Better', expectedVersion: 1 },
          T1,
        ),
      );
      expect(edited).toMatchObject({ id: first.id, mood: 4, note: 'Better', version: 2 });

      value(
        await moods.addObservation(
          {
            id: createId() as MoodObservationId,
            entryId: first.id,
            observedAt: T2,
            mood: 3,
            note: 'After lunch',
          },
          T2,
        ),
      );
      const { moods: again } = await reopen();
      expect(await again.forDay(date)).toMatchObject({ mood: 4, version: 2 });
      expect(await again.observations(first.id)).toMatchObject([{ mood: 3, note: 'After lunch' }]);
    });

    it('lists history and ranges, and restores only when the day is free', async () => {
      const { moods } = await open(flavor);
      const ids: MoodEntryId[] = [];
      for (const [date, mood] of [
        ['2026-12-18', 3],
        ['2026-12-19', 1],
        ['2026-12-20', 5],
      ] as const) {
        const entry = value(
          await moods.save(
            {
              id: createId() as MoodEntryId,
              date: day(date),
              mood,
              note: '',
              expectedVersion: null,
            },
            T0,
          ),
        );
        ids.push(entry.id);
      }
      expect((await moods.range(day('2026-12-19'), day('2026-12-31'))).map((m) => m.mood)).toEqual([
        1, 5,
      ]);
      expect((await moods.history({ limit: 2 })).map((m) => m.date)).toEqual([
        '2026-12-20',
        '2026-12-19',
      ]);
      expect((await moods.history({ before: day('2026-12-19') })).map((m) => m.date)).toEqual([
        '2026-12-18',
      ]);

      value(await moods.remove(ids[2]!, T1));
      expect(await moods.forDay(day('2026-12-20'))).toBeUndefined();
      value(
        await moods.save(
          {
            id: createId() as MoodEntryId,
            date: day('2026-12-20'),
            mood: 2,
            note: '',
            expectedVersion: null,
          },
          T1,
        ),
      );
      const blocked = await moods.restore(ids[2]!, T2);
      expect(blocked.ok ? null : blocked.error.kind).toBe('conflict');

      value(await moods.remove(ids[0]!, T1));
      value(await moods.restore(ids[0]!, T2));
      expect(await moods.forDay(day('2026-12-18'))).toMatchObject({ mood: 3 });
      expect(await moods.purgeRemoved(LATER)).toBe(1);
    });
  });

  describe('habits', () => {
    it('round-trips every schedule kind and keeps completions across reopen', async () => {
      const { habits, reopen } = await open(flavor);
      const days = value(await habits.create({ id: createId() as HabitId, ...habit() }, T0));
      const weekly = value(
        await habits.create(
          {
            id: createId() as HabitId,
            ...habit({ name: 'Swim', schedule: { kind: 'per-week', times: 2 } }),
          },
          T0,
        ),
      );
      const interval = value(
        await habits.create(
          {
            id: createId() as HabitId,
            ...habit({ name: 'Water plants', schedule: { kind: 'interval', every: 3 } }),
          },
          T0,
        ),
      );
      expect(days.schedule).toEqual({ kind: 'days', weekdays: [1, 3, 5] });
      expect(weekly.schedule).toEqual({ kind: 'per-week', times: 2 });
      expect(interval.schedule).toEqual({ kind: 'interval', every: 3 });
      // Creating again with the same id returns the same habit.
      expect(value(await habits.create({ id: days.id, ...habit() }, T1)).version).toBe(1);

      value(await habits.setDone(days.id, day('2026-12-14'), true, T0));
      value(await habits.setDone(days.id, day('2026-12-16'), true, T0));
      value(await habits.setDone(days.id, day('2026-12-16'), true, T1)); // twice is harmless
      value(await habits.setDone(weekly.id, day('2026-12-16'), true, T0));
      value(await habits.setDone(days.id, day('2026-12-14'), false, T1));

      const { habits: again } = await reopen();
      expect((await again.list(false)).map((h) => h.name)).toEqual([
        'Walk',
        'Swim',
        'Water plants',
      ]);
      expect(await again.logs(day('2026-12-01'), day('2026-12-31'), [days.id])).toEqual([
        { habitId: days.id, date: '2026-12-16' },
      ]);
      expect(await again.logs(day('2026-12-01'), day('2026-12-31'))).toHaveLength(2);
      expect(await again.logs(day('2026-12-01'), day('2026-12-31'), [])).toEqual([]);
    });

    it('edits with a version check, archives without losing history, and purges', async () => {
      const { habits } = await open(flavor);
      const walk = value(await habits.create({ id: createId() as HabitId, ...habit() }, T0));
      value(await habits.setDone(walk.id, day('2026-12-16'), true, T0));
      const edited = value(
        await habits.update(
          walk.id,
          1,
          habit({ schedule: { kind: 'days', weekdays: [6, 7] } }),
          T1,
        ),
      );
      expect(edited).toMatchObject({ version: 2, schedule: { kind: 'days', weekdays: [6, 7] } });
      const stale = await habits.update(walk.id, 1, habit(), T1);
      expect(stale.ok ? null : stale.error.kind).toBe('conflict');

      const archived = value(await habits.setArchived(walk.id, true, T1));
      expect(archived.archivedAt).toBe(T1);
      expect(await habits.list(false)).toEqual([]);
      expect((await habits.list(true)).map((h) => h.id)).toEqual([walk.id]);
      expect(await habits.logs(day('2026-12-01'), day('2026-12-31'))).toHaveLength(1);
      value(await habits.setArchived(walk.id, false, T2));
      expect(await habits.list(false)).toHaveLength(1);

      value(await habits.remove(walk.id, T1));
      expect(await habits.logs(day('2026-12-01'), day('2026-12-31'))).toEqual([]);
      value(await habits.restore(walk.id, T2));
      expect(await habits.logs(day('2026-12-01'), day('2026-12-31'))).toHaveLength(1);
      value(await habits.remove(walk.id, T2));
      expect(await habits.purgeRemoved(LATER)).toBe(1);
      expect(await habits.get(walk.id)).toBeUndefined();
    });
  });

  describe('goals', () => {
    it('records values, keeps the latest by date as current, and keeps history', async () => {
      const { goals, reopen } = await open(flavor);
      const run = value(await goals.create({ id: createId() as GoalId, ...goal() }, T0));
      expect(run.currentMilli).toBeNull();
      const record = (date: string, valueMilli: number, at: string) =>
        goals.recordValue(
          run.id,
          { id: createId() as GoalUpdateId, date: day(date), valueMilli, note: '' },
          at,
        );
      value(await record('2026-12-10', 12_000, T0));
      value(await record('2026-12-20', 30_500, T1));
      // A late entry for an earlier day does not replace the latest value.
      const late = value(await record('2026-12-15', 20_000, T2));
      expect(late.currentMilli).toBe(30_500);

      const { goals: again } = await reopen();
      const updates = await again.updates(run.id);
      expect(updates.map((u) => u.valueMilli)).toEqual([30_500, 20_000, 12_000]);
      const removed = value(await again.removeValue(updates[0]!.id, LATER));
      expect(removed.currentMilli).toBe(20_000);
    });

    it('tracks milestones, completion and archive', async () => {
      const { goals } = await open(flavor);
      const dutch = value(
        await goals.create(
          {
            id: createId() as GoalId,
            ...goal({ title: 'Learn Dutch', kind: 'milestones', measure: null }),
          },
          T0,
        ),
      );
      const refused = await goals.recordValue(
        dutch.id,
        { id: createId() as GoalUpdateId, date: day('2026-12-21'), valueMilli: 1, note: '' },
        T0,
      );
      expect(refused.ok).toBe(false);
      const a1 = value(
        await goals.addMilestone(
          dutch.id,
          createId() as GoalMilestoneId,
          { title: 'Finish A1', dueDate: day('2026-12-28') },
          T0,
        ),
      );
      const a2 = value(
        await goals.addMilestone(
          dutch.id,
          createId() as GoalMilestoneId,
          { title: 'Finish A2', dueDate: day('2027-04-01') },
          T0,
        ),
      );
      expect(a2.sortOrder).toBeGreaterThan(a1.sortOrder);
      expect(
        (await goals.upcomingMilestones(day('2026-12-21'), day('2027-01-20'))).map(
          (m) => `${m.goalTitle}: ${m.milestone.title}`,
        ),
      ).toEqual(['Learn Dutch: Finish A1']);
      value(await goals.setMilestoneDone(a1.id, true, T1));
      expect(await goals.upcomingMilestones(day('2026-12-21'), day('2027-01-20'))).toEqual([]);
      value(await goals.updateMilestone(a2.id, { title: 'Pass A2 exam', dueDate: null }, T1));

      const detail = await goals.get(dutch.id);
      expect(detail?.milestones.map((m) => [m.title, m.completedAt])).toEqual([
        ['Finish A1', T1],
        ['Pass A2 exam', null],
      ]);

      const done = value(await goals.setCompleted(dutch.id, true, T2));
      expect(done).toMatchObject({ status: 'completed', completedAt: T2 });
      value(await goals.setArchived(dutch.id, true, T2));
      expect(await goals.list(false)).toEqual([]);
      expect((await goals.list(true))[0]?.milestones).toHaveLength(2);

      value(await goals.removeMilestone(a2.id));
      value(await goals.remove(dutch.id, T2));
      expect(await goals.get(dutch.id)).toBeUndefined();
      expect(await goals.purgeRemoved(LATER)).toBe(1);
    });

    it('edits with a version check and drops the current value when a goal stops being measurable', async () => {
      const { goals } = await open(flavor);
      const run = value(await goals.create({ id: createId() as GoalId, ...goal() }, T0));
      value(
        await goals.recordValue(
          run.id,
          { id: createId() as GoalUpdateId, date: day('2026-12-20'), valueMilli: 5_000, note: '' },
          T0,
        ),
      );
      const stale = await goals.update(run.id, 1, goal({ title: 'Run 200 km' }), T1);
      expect(stale.ok ? null : stale.error.kind).toBe('conflict');
      const plain = value(
        await goals.update(run.id, 2, goal({ kind: 'milestones', measure: null }), T1),
      );
      expect(plain).toMatchObject({ kind: 'milestones', measure: null, currentMilli: null });
      // The recorded values stay, and come back when it is measurable again.
      const back = value(await goals.update(run.id, plain.version, goal(), T2));
      expect(back.currentMilli).toBe(5_000);
    });
  });

  describe('calendar events', () => {
    it('creates, edits, ranges, removes and restores events', async () => {
      const { events, reopen } = await open(flavor);
      const dentist = value(
        await events.create({ id: createId() as CalendarEventId, ...event() }, T0),
      );
      const trip = value(
        await events.create(
          {
            id: createId() as CalendarEventId,
            ...event({
              title: 'Trip',
              allDay: true,
              startTime: null,
              endTime: null,
              startDate: day('2026-12-20'),
              endDate: day('2026-12-23'),
            }),
          },
          T0,
        ),
      );
      expect(value(await events.create({ id: dentist.id, ...event() }, T1)).version).toBe(1);

      const { events: again } = await reopen();
      expect((await again.range(day('2026-12-22'), day('2026-12-22'))).map((e) => e.title)).toEqual(
        ['Trip', 'Dentist'],
      );
      expect((await again.range(day('2026-12-24'), day('2026-12-31'))).map((e) => e.title)).toEqual(
        [],
      );
      const moved = value(
        await again.update(dentist.id, 1, event({ startTime: '14:00', endTime: '14:30' }), T1),
      );
      expect(moved).toMatchObject({ startTime: '14:00', version: 2 });
      const stale = await again.update(dentist.id, 1, event(), T1);
      expect(stale.ok ? null : stale.error.kind).toBe('conflict');

      value(await again.remove(trip.id, T1));
      expect(await again.get(trip.id)).toBeUndefined();
      value(await again.restore(trip.id, T2));
      expect(await again.get(trip.id)).toMatchObject({ allDay: true, startTime: null });
      value(await again.remove(trip.id, T2));
      expect(await again.purgeRemoved(LATER)).toBe(1);
    });

    it('refuses an event that ends before it starts', async () => {
      const { events } = await open(flavor);
      await expect(
        events.create({ id: createId() as CalendarEventId, ...event({ endTime: '09:00' }) }, T0),
      ).rejects.toThrow(/CHECK/);
    });
  });
});
