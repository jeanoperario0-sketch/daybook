import {
  ok,
  type Habit,
  type HabitContent,
  type HabitId,
  type HabitSchedule,
  type LocalDate,
  type Result,
} from '@daybook/core';
import type { HabitLog, HabitRepository, RepositoryError } from '@daybook/repositories';
import type { DatabaseConnection, SqlExecutor, SqlValue } from './driver';
import { cleanName, failure, placeholders } from './sql-helpers';

interface HabitRow {
  [column: string]: SqlValue;
  id: string;
  name: string;
  description: string;
  schedule_kind: string;
  weekdays: number | null;
  times_per_week: number | null;
  interval_days: number | null;
  start_date: string;
  archived_at: string | null;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

const COLUMNS = `id, name, description, schedule_kind, weekdays, times_per_week, interval_days,
  start_date, archived_at, version, deleted_at, created_at, updated_at`;

/** ISO weekdays (1 Monday … 7 Sunday) as a bit mask: Monday is bit 0. */
export const weekdaysToMask = (weekdays: readonly number[]) =>
  weekdays.reduce((mask, day) => mask | (1 << (day - 1)), 0);
export const maskToWeekdays = (mask: number) =>
  [1, 2, 3, 4, 5, 6, 7].filter((day) => mask & (1 << (day - 1)));

const toSchedule = (row: HabitRow): HabitSchedule => {
  switch (row.schedule_kind) {
    case 'per-week':
      return { kind: 'per-week', times: row.times_per_week! };
    case 'interval':
      return { kind: 'interval', every: row.interval_days! };
    default:
      return { kind: 'days', weekdays: maskToWeekdays(row.weekdays!) };
  }
};

const toHabit = (row: HabitRow): Habit => ({
  id: row.id as HabitId,
  name: row.name,
  description: row.description,
  schedule: toSchedule(row),
  startDate: row.start_date as LocalDate,
  archivedAt: row.archived_at,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const values = (habit: HabitContent): SqlValue[] => {
  const { schedule } = habit;
  return [
    cleanName(habit.name),
    habit.description,
    schedule.kind,
    schedule.kind === 'days' ? weekdaysToMask(schedule.weekdays) : null,
    schedule.kind === 'per-week' ? schedule.times : null,
    schedule.kind === 'interval' ? schedule.every : null,
    habit.startDate,
  ];
};

const read = async (db: SqlExecutor, id: string) =>
  (await db.query<HabitRow>(`SELECT ${COLUMNS} FROM habits WHERE id = ?`, [id]))[0];

const gone = () => failure('not-found', 'This habit no longer exists.');

/** Habits and their daily completions on the encrypted database. */
export const createHabitRepository = (connection: () => DatabaseConnection): HabitRepository => ({
  list: async (archived) =>
    (
      await connection().query<HabitRow>(
        `SELECT ${COLUMNS} FROM habits
          WHERE deleted_at IS NULL AND (archived_at IS NOT NULL) = ?
          ORDER BY sort_order, created_at`,
        [archived ? 1 : 0],
      )
    ).map(toHabit),

  get: async (id) => {
    const row = await read(connection(), id);
    return row && row.deleted_at === null ? toHabit(row) : undefined;
  },

  create: (habit, now) =>
    connection().transaction(async (tx): Promise<Result<Habit, RepositoryError>> => {
      const existing = await read(tx, habit.id);
      if (existing) return existing.deleted_at === null ? ok(toHabit(existing)) : gone();
      await tx.execute(
        `INSERT INTO habits (id, name, description, schedule_kind, weekdays, times_per_week,
           interval_days, start_date, sort_order, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?,
           (SELECT coalesce(max(sort_order), 0) + 1 FROM habits), 1, ?, ?)`,
        [habit.id, ...values(habit), now, now],
      );
      return ok(toHabit((await read(tx, habit.id))!));
    }),

  update: (id, expectedVersion, content, now) =>
    connection().transaction(async (tx): Promise<Result<Habit, RepositoryError>> => {
      const row = await read(tx, id);
      if (!row || row.deleted_at !== null) return gone();
      if (row.version !== expectedVersion) {
        return failure('conflict', 'This habit was changed elsewhere after you opened it.');
      }
      await tx.execute(
        `UPDATE habits SET name = ?, description = ?, schedule_kind = ?, weekdays = ?,
                times_per_week = ?, interval_days = ?, start_date = ?,
                version = version + 1, updated_at = ?
          WHERE id = ?`,
        [...values(content), now, id],
      );
      return ok(toHabit((await read(tx, id))!));
    }),

  setArchived: (id, archived, now) =>
    connection().transaction(async (tx): Promise<Result<Habit, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE habits
            SET archived_at = CASE WHEN ? THEN coalesce(archived_at, ?) ELSE NULL END,
                version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NULL`,
        [archived ? 1 : 0, now, now, id],
      );
      return changes === 0 ? gone() : ok(toHabit((await read(tx, id))!));
    }),

  remove: (id, now) =>
    connection().transaction(async (tx): Promise<Result<void, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE habits SET deleted_at = ?, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NULL`,
        [now, now, id],
      );
      return changes === 0 ? gone() : ok(undefined);
    }),

  restore: (id, now) =>
    connection().transaction(async (tx): Promise<Result<Habit, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE habits SET deleted_at = NULL, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NOT NULL`,
        [now, id],
      );
      return changes === 0 ? gone() : ok(toHabit((await read(tx, id))!));
    }),

  purgeRemoved: (before) =>
    connection().transaction(async (tx) => {
      // Completions go with the habit (ON DELETE CASCADE).
      const { changes } = await tx.execute(
        'DELETE FROM habits WHERE deleted_at IS NOT NULL AND deleted_at < ?',
        [before],
      );
      return changes;
    }),

  logs: async (from, to, habitIds) => {
    const filter = habitIds ? `AND l.habit_id IN (${placeholders(habitIds.length)})` : '';
    if (habitIds && habitIds.length === 0) return [];
    const rows = await connection().query<{ habit_id: string; log_date: string }>(
      `SELECT l.habit_id, l.log_date FROM habit_logs l JOIN habits h ON h.id = l.habit_id
        WHERE h.deleted_at IS NULL AND l.log_date BETWEEN ? AND ? ${filter}
        ORDER BY l.log_date`,
      [from, to, ...(habitIds ?? [])],
    );
    return rows.map((row): HabitLog => ({
      habitId: row.habit_id as HabitId,
      date: row.log_date as LocalDate,
    }));
  },

  setDone: (habitId, date, done, now) =>
    connection().transaction(async (tx): Promise<Result<void, RepositoryError>> => {
      const habit = await read(tx, habitId);
      if (!habit || habit.deleted_at !== null) return gone();
      if (done) {
        await tx.execute(
          `INSERT INTO habit_logs (id, habit_id, log_date, created_at)
           VALUES (?, ?, ?, ?) ON CONFLICT (habit_id, log_date) DO NOTHING`,
          [globalThis.crypto.randomUUID(), habitId, date, now],
        );
      } else {
        await tx.execute('DELETE FROM habit_logs WHERE habit_id = ? AND log_date = ?', [
          habitId,
          date,
        ]);
      }
      return ok(undefined);
    }),
});
