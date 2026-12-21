import {
  ok,
  type CalendarEvent,
  type CalendarEventContent,
  type CalendarEventId,
  type LocalDate,
  type Result,
} from '@daybook/core';
import type { EventRepository, RepositoryError } from '@daybook/repositories';
import type { DatabaseConnection, SqlExecutor, SqlValue } from './driver';
import { failure } from './sql-helpers';

interface EventRow {
  [column: string]: SqlValue;
  id: string;
  title: string;
  description: string;
  location: string;
  all_day: number;
  start_date: string;
  start_time: string | null;
  end_date: string;
  end_time: string | null;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

const COLUMNS = `id, title, description, location, all_day, start_date, start_time, end_date,
  end_time, version, deleted_at, created_at, updated_at`;

const toEvent = (row: EventRow): CalendarEvent => ({
  id: row.id as CalendarEventId,
  title: row.title,
  description: row.description,
  location: row.location,
  allDay: row.all_day === 1,
  startDate: row.start_date as LocalDate,
  startTime: row.start_time,
  endDate: row.end_date as LocalDate,
  endTime: row.end_time,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const values = (event: CalendarEventContent): SqlValue[] => [
  event.title.trim(),
  event.description,
  event.location.trim(),
  event.allDay ? 1 : 0,
  event.startDate,
  event.allDay ? null : event.startTime,
  event.endDate,
  event.allDay ? null : event.endTime,
];

const read = async (db: SqlExecutor, id: string) =>
  (await db.query<EventRow>(`SELECT ${COLUMNS} FROM calendar_events WHERE id = ?`, [id]))[0];

const gone = () => failure('not-found', 'This event no longer exists.');

/** Calendar events on the encrypted database, with local dates and wall-clock times. */
export const createEventRepository = (connection: () => DatabaseConnection): EventRepository => ({
  range: async (from, to) =>
    (
      await connection().query<EventRow>(
        `SELECT ${COLUMNS} FROM calendar_events
          WHERE deleted_at IS NULL AND start_date <= ? AND end_date >= ?
          ORDER BY start_date, all_day DESC, start_time, title`,
        [to, from],
      )
    ).map(toEvent),

  get: async (id) => {
    const row = await read(connection(), id);
    return row && row.deleted_at === null ? toEvent(row) : undefined;
  },

  create: (event, now) =>
    connection().transaction(async (tx): Promise<Result<CalendarEvent, RepositoryError>> => {
      const existing = await read(tx, event.id);
      if (existing) return existing.deleted_at === null ? ok(toEvent(existing)) : gone();
      await tx.execute(
        `INSERT INTO calendar_events (id, title, description, location, all_day, start_date,
           start_time, end_date, end_time, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [event.id, ...values(event), now, now],
      );
      return ok(toEvent((await read(tx, event.id))!));
    }),

  update: (id, expectedVersion, content, now) =>
    connection().transaction(async (tx): Promise<Result<CalendarEvent, RepositoryError>> => {
      const row = await read(tx, id);
      if (!row || row.deleted_at !== null) return gone();
      if (row.version !== expectedVersion) {
        return failure('conflict', 'This event was changed elsewhere after you opened it.');
      }
      await tx.execute(
        `UPDATE calendar_events SET title = ?, description = ?, location = ?, all_day = ?,
                start_date = ?, start_time = ?, end_date = ?, end_time = ?,
                version = version + 1, updated_at = ?
          WHERE id = ?`,
        [...values(content), now, id],
      );
      return ok(toEvent((await read(tx, id))!));
    }),

  remove: (id, now) =>
    connection().transaction(async (tx): Promise<Result<void, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE calendar_events SET deleted_at = ?, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NULL`,
        [now, now, id],
      );
      return changes === 0 ? gone() : ok(undefined);
    }),

  restore: (id, now) =>
    connection().transaction(async (tx): Promise<Result<CalendarEvent, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE calendar_events SET deleted_at = NULL, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NOT NULL`,
        [now, id],
      );
      return changes === 0 ? gone() : ok(toEvent((await read(tx, id))!));
    }),

  purgeRemoved: (before) =>
    connection().transaction(async (tx) => {
      const { changes } = await tx.execute(
        'DELETE FROM calendar_events WHERE deleted_at IS NOT NULL AND deleted_at < ?',
        [before],
      );
      return changes;
    }),
});
