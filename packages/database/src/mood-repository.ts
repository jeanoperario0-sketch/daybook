import {
  ok,
  type LocalDate,
  type MoodEntry,
  type MoodEntryId,
  type MoodLevel,
  type MoodObservation,
  type MoodObservationId,
  type Result,
} from '@daybook/core';
import type { MoodRepository, RepositoryError } from '@daybook/repositories';
import type { DatabaseConnection, SqlExecutor, SqlValue } from './driver';
import { clampLimit, failure } from './sql-helpers';

interface EntryRow {
  [column: string]: SqlValue;
  id: string;
  entry_date: string;
  mood: number;
  note: string;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ObservationRow {
  [column: string]: SqlValue;
  id: string;
  entry_id: string;
  observed_at: string;
  mood: number | null;
  note: string;
}

const COLUMNS = 'id, entry_date, mood, note, version, deleted_at, created_at, updated_at';

const toEntry = (row: EntryRow): MoodEntry => ({
  id: row.id as MoodEntryId,
  date: row.entry_date as LocalDate,
  mood: row.mood as MoodLevel,
  note: row.note,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toObservation = (row: ObservationRow): MoodObservation => ({
  id: row.id as MoodObservationId,
  entryId: row.entry_id as MoodEntryId,
  observedAt: row.observed_at,
  mood: row.mood as MoodLevel | null,
  note: row.note,
});

const activeForDay = async (db: SqlExecutor, date: string) =>
  (
    await db.query<EntryRow>(
      `SELECT ${COLUMNS} FROM mood_entries WHERE entry_date = ? AND deleted_at IS NULL`,
      [date],
    )
  )[0];

const byId = async (db: SqlExecutor, id: string) =>
  (await db.query<EntryRow>(`SELECT ${COLUMNS} FROM mood_entries WHERE id = ?`, [id]))[0];

const gone = () => failure('not-found', 'This mood was removed.');

/** Moods on the encrypted database: one primary mood per day, enforced by a unique index. */
export const createMoodRepository = (connection: () => DatabaseConnection): MoodRepository => ({
  forDay: async (date) => {
    const row = await activeForDay(connection(), date);
    return row && toEntry(row);
  },

  range: async (from, to) =>
    (
      await connection().query<EntryRow>(
        `SELECT ${COLUMNS} FROM mood_entries
          WHERE deleted_at IS NULL AND entry_date BETWEEN ? AND ? ORDER BY entry_date`,
        [from, to],
      )
    ).map(toEntry),

  history: async ({ before, limit }) =>
    (
      await connection().query<EntryRow>(
        `SELECT ${COLUMNS} FROM mood_entries
          WHERE deleted_at IS NULL AND (? IS NULL OR entry_date < ?)
          ORDER BY entry_date DESC LIMIT ?`,
        [before ?? null, before ?? null, clampLimit(limit, 31, 400)],
      )
    ).map(toEntry),

  save: (entry, now) =>
    connection().transaction(async (tx): Promise<Result<MoodEntry, RepositoryError>> => {
      const existing = await activeForDay(tx, entry.date);
      if (existing) {
        if (entry.expectedVersion !== existing.version) {
          return failure(
            'conflict',
            "This day's mood was changed elsewhere. Check it and try again.",
          );
        }
        await tx.execute(
          `UPDATE mood_entries SET mood = ?, note = ?, version = version + 1, updated_at = ?
            WHERE id = ?`,
          [entry.mood, entry.note, now, existing.id],
        );
        return ok(toEntry((await byId(tx, existing.id))!));
      }
      if (entry.expectedVersion !== null) return gone();
      if (await byId(tx, entry.id)) return gone();
      await tx.execute(
        `INSERT INTO mood_entries (id, entry_date, mood, note, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
        [entry.id, entry.date, entry.mood, entry.note, now, now],
      );
      return ok(toEntry((await byId(tx, entry.id))!));
    }),

  remove: (id, now) =>
    connection().transaction(async (tx): Promise<Result<void, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE mood_entries SET deleted_at = ?, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NULL`,
        [now, now, id],
      );
      return changes === 0 ? gone() : ok(undefined);
    }),

  restore: (id, now) =>
    connection().transaction(async (tx): Promise<Result<MoodEntry, RepositoryError>> => {
      const row = await byId(tx, id);
      if (!row || row.deleted_at === null) return gone();
      if (await activeForDay(tx, row.entry_date)) {
        return failure(
          'conflict',
          'That day already has a mood again, so the old one stays removed.',
        );
      }
      await tx.execute(
        `UPDATE mood_entries SET deleted_at = NULL, version = version + 1, updated_at = ?
          WHERE id = ?`,
        [now, id],
      );
      return ok(toEntry((await byId(tx, id))!));
    }),

  observations: async (entryId) =>
    (
      await connection().query<ObservationRow>(
        `SELECT id, entry_id, observed_at, mood, note FROM mood_observations
          WHERE entry_id = ? ORDER BY observed_at, created_at`,
        [entryId],
      )
    ).map(toObservation),

  addObservation: (observation, now) =>
    connection().transaction(async (tx): Promise<Result<MoodObservation, RepositoryError>> => {
      const entry = await byId(tx, observation.entryId);
      if (!entry || entry.deleted_at !== null) return gone();
      await tx.execute(
        `INSERT INTO mood_observations (id, entry_id, observed_at, mood, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        [
          observation.id,
          observation.entryId,
          observation.observedAt,
          observation.mood,
          observation.note,
          now,
        ],
      );
      const [row] = await tx.query<ObservationRow>(
        'SELECT id, entry_id, observed_at, mood, note FROM mood_observations WHERE id = ?',
        [observation.id],
      );
      return ok(toObservation(row!));
    }),

  removeObservation: (id) =>
    connection().transaction(async (tx): Promise<Result<void, RepositoryError>> => {
      const { changes } = await tx.execute('DELETE FROM mood_observations WHERE id = ?', [id]);
      return changes === 0 ? failure('not-found', 'This note was already removed.') : ok(undefined);
    }),

  purgeRemoved: (before) =>
    connection().transaction(async (tx) => {
      const { changes } = await tx.execute(
        'DELETE FROM mood_entries WHERE deleted_at IS NOT NULL AND deleted_at < ?',
        [before],
      );
      return changes;
    }),
});
