import { createId, type JournalEntryId } from '@daybook/core';
import { describe, expect, it } from 'vitest';
import {
  changedSince,
  contentSummary,
  CURRENT_SCHEMA_VERSION,
  dumpDatabase,
  migrateTo,
  replaceDatabase,
  schemaVersionOf,
} from './backup-data';
import { migrate } from './migration';
import { schemaMigrations } from './schema';
import { openScratchDatabase } from './web/scratch-database';

const insertEntry = (title: string, at: string, deletedAt: string | null = null) =>
  [
    `INSERT INTO journal_entries (id, entry_date, title, body, status, is_favorite, version, created_at, updated_at, deleted_at)
   VALUES (?, '2026-12-21', ?, '', 'saved', 0, 1, ?, ?, ?)`,
    [createId<'journal-entry'>() as JournalEntryId, title, at, at, deletedAt],
  ] as const;

describe('scratch database', () => {
  it('lives in memory, enforces foreign keys and can be built at any schema version', async () => {
    const scratch = await openScratchDatabase();
    await migrateTo(scratch, 3);
    expect(await schemaVersionOf(scratch)).toBe(3);
    const tables = await scratch.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'mood_observations'",
    );
    expect(tables).toEqual([]);
    const [keys] = await scratch.query<{ foreign_keys: number }>('PRAGMA foreign_keys');
    expect(keys?.foreign_keys).toBe(1);
    await migrate(scratch, schemaMigrations);
    expect(await schemaVersionOf(scratch)).toBe(CURRENT_SCHEMA_VERSION);
    await scratch.close();
    await expect(
      migrateTo(await openScratchDatabase(), CURRENT_SCHEMA_VERSION + 1),
    ).rejects.toThrow();
  });

  it('dumps and reloads only the tables an older schema has', async () => {
    const older = await openScratchDatabase();
    await migrateTo(older, 3);
    await older.execute(...insertEntry('Old', '2026-01-01T00:00:00.000Z'));
    const dump = await dumpDatabase(older);
    expect(dump.schemaVersion).toBe(3);
    expect(Object.keys(dump.tables)).not.toContain('mood_observations');

    const target = await openScratchDatabase();
    await migrateTo(target, 3);
    const loaded = await replaceDatabase(target, dump.tables);
    expect(loaded.ok).toBe(true);
    // A table this schema does not have is refused, not ignored.
    const foreign = await replaceDatabase(target, {
      ...dump.tables,
      mood_observations: { columns: ['id'], rows: [] },
    });
    expect(foreign.ok).toBe(false);
    await older.close();
    await target.close();
  });

  it('counts what a person would recognise, and what changed after a time', async () => {
    const db = await openScratchDatabase();
    await migrate(db, schemaMigrations);
    // Migrations add starter rows (shopping categories) stamped with today's date.
    const seeded = await changedSince(db, '2026-12-01T12:00:00.000Z');
    await db.execute(...insertEntry('Kept', '2026-12-01T00:00:00.000Z'));
    await db.execute(
      ...insertEntry('Binned', '2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z'),
    );
    await db.execute(...insertEntry('New', '2026-12-20T00:00:00.000Z'));
    expect(await contentSummary(db)).toMatchObject({ journalEntries: 2, tasks: 0, attachments: 0 });
    expect(await changedSince(db, '2026-12-01T12:00:00.000Z')).toBe(seeded + 2);
    expect(await changedSince(db, '2099-01-01T00:00:00.000Z')).toBe(0);
    await db.close();
  });
});
