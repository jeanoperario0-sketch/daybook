import {
  createId,
  type AttachmentId,
  type JournalEntryId,
  type LocalDate,
  type Result,
} from '@daybook/core';
import type { NewAttachment } from '@daybook/repositories';
import { DataKey } from '@daybook/security';
import { afterEach, describe, expect, it } from 'vitest';
import { createAttachmentRepository } from './attachment-repository';
import { dumpDatabase, replaceDatabase, schemaVersionOf } from './backup-data';
import { createJournalRepository } from './journal-repository';
import { DatabaseManager } from './manager';
import { createTestDriver, type DriverFlavor } from './testing';

const T0 = '2026-12-21T09:00:00.000Z';
const T1 = '2026-12-21T09:05:00.000Z';
const LATER = '2026-12-22T09:00:00.000Z';

const managers: DatabaseManager[] = [];
afterEach(async () => {
  for (const manager of managers.splice(0)) await manager.close();
});

const value = <T, E>(result: Result<T, E>): T => {
  if (!result.ok) throw result.error;
  return result.value;
};

const open = async (flavor: DriverFlavor) => {
  const manager = new DatabaseManager(createTestDriver(flavor));
  await manager.open(DataKey.generate());
  managers.push(manager);
  return {
    manager,
    attachments: createAttachmentRepository(() => manager.connection()),
    journal: createJournalRepository(() => manager.connection()),
  };
};

const entry = async (journal: ReturnType<typeof createJournalRepository>, title = 'Beach day') => {
  const id = createId<'journal-entry'>() as JournalEntryId;
  value(
    await journal.create(
      {
        id,
        entryDate: '2026-12-21' as LocalDate,
        title,
        body: 'Cold water.',
        status: 'saved',
        isFavorite: false,
        categoryId: null,
        tagNames: [],
      },
      T0,
    ),
  );
  return id;
};

const photo = (ownerId: string, overrides: Partial<NewAttachment> = {}): NewAttachment => ({
  id: createId<'attachment'>() as AttachmentId,
  ownerType: 'journal_entry',
  ownerId,
  kind: 'photo',
  name: 'Photo 09:00',
  mimeType: 'image/jpeg',
  byteSize: 182_000,
  sha256: 'a'.repeat(64),
  fileId: createId(),
  thumbnailId: createId(),
  width: 2560,
  height: 1920,
  durationMs: null,
  ...overrides,
});

const recording = (ownerId: string): NewAttachment => ({
  ...photo(ownerId),
  kind: 'audio',
  name: 'Voice note 09:00',
  mimeType: 'audio/webm',
  thumbnailId: null,
  width: null,
  height: null,
  durationMs: 61_000,
});

describe.each<DriverFlavor>(['web', 'android-bridge'])('attachment repository (%s)', (flavor) => {
  it('adds attachments in order, renames with versions, and counts them', async () => {
    const { attachments, journal } = await open(flavor);
    const owner = await entry(journal);
    const first = value(await attachments.create(photo(owner), T0));
    const second = value(await attachments.create(recording(owner), T1));
    // Creating again with the same id is harmless.
    expect(value(await attachments.create(photo(owner, { id: first.id }), T1)).id).toBe(first.id);

    expect((await attachments.listForOwner('journal_entry', owner)).map((a) => a.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(first).toMatchObject({ kind: 'photo', hasThumbnail: true, width: 2560, version: 1 });
    expect(second).toMatchObject({ kind: 'audio', hasThumbnail: false, durationMs: 61_000 });

    const renamed = value(await attachments.rename(second.id, 1, '  Waves  ', T1));
    expect(renamed).toMatchObject({ name: 'Waves', version: 2 });
    const stale = await attachments.rename(second.id, 1, 'Again', T1);
    expect(!stale.ok && stale.error.kind).toBe('conflict');

    expect(await attachments.countForOwner('journal_entry', owner)).toBe(2);
    expect(await attachments.countsByOwner('journal_entry', [owner, createId()])).toEqual(
      new Map([[owner, { photos: 1, recordings: 1 }]]),
    );
    expect(await attachments.totals()).toEqual({ photos: 1, recordings: 1, bytes: 364_000 });
  });

  it('refuses rows the schema does not allow', async () => {
    const { attachments, journal } = await open(flavor);
    const owner = await entry(journal);
    await expect(
      attachments.create(photo(owner, { mimeType: 'image/svg+xml' as never }), T0),
    ).rejects.toThrow();
    await expect(attachments.create(photo(owner, { width: null }), T0)).rejects.toThrow();
    const shared = createId();
    value(await attachments.create(photo(owner, { fileId: shared }), T0));
    // Two attachments can never share a file.
    await expect(attachments.create(photo(owner, { fileId: shared }), T0)).rejects.toThrow();
  });

  it('hides removed attachments, restores them, and purges them with their file ids', async () => {
    const { attachments, journal } = await open(flavor);
    const owner = await entry(journal);
    const kept = value(await attachments.create(photo(owner), T0));
    const removed = value(await attachments.create(recording(owner), T0));
    value(await attachments.remove(removed.id, T1));
    expect(await attachments.get(removed.id)).toBeUndefined();
    expect((await attachments.referencedFileIds()).has(removed.fileId)).toBe(true);

    value(await attachments.restore(removed.id, T1));
    expect(await attachments.get(removed.id)).toBeDefined();
    value(await attachments.remove(removed.id, T1));

    // Not yet: purging only takes what was removed before the cut-off.
    expect(await attachments.purge(T0)).toEqual([]);
    expect(await attachments.purge(LATER)).toEqual([removed.fileId]);
    expect((await attachments.referencedFileIds()).has(removed.fileId)).toBe(false);
    expect(await attachments.get(kept.id)).toBeDefined();
  });

  it('purges attachments whose entry was never saved, was purged, or was deleted earlier', async () => {
    const { attachments, journal } = await open(flavor);
    const live = await entry(journal, 'Kept');
    const deleted = await entry(journal, 'Deleted');
    const neverSaved = createId();
    const a = value(await attachments.create(photo(live), T0));
    const b = value(await attachments.create(photo(deleted), T0));
    const c = value(await attachments.create(recording(neverSaved), T0));
    value(await journal.remove(deleted, T1));

    // An entry deleted after the cut-off may still be restored: its attachments stay.
    expect(await attachments.purge(T1)).toEqual([c.fileId]);
    expect((await attachments.purge(LATER)).sort()).toEqual([b.fileId, b.thumbnailId].sort());
    expect(await attachments.get(a.id)).toBeDefined();
  });

  it('soft-deletes every attachment of a discarded entry', async () => {
    const { attachments } = await open(flavor);
    const owner = createId();
    value(await attachments.create(photo(owner), T0));
    value(await attachments.create(recording(owner), T0));
    expect(await attachments.removeForOwner('journal_entry', owner, T1)).toBe(2);
    expect(await attachments.listForOwner('journal_entry', owner)).toEqual([]);
  });
});

describe.each<DriverFlavor>(['web', 'android-bridge'])('backup data (%s)', (flavor) => {
  it('dumps and replaces the diary in one transaction', async () => {
    const source = await open(flavor);
    const owner = await entry(source.journal, 'Lighthouse');
    const attachment = value(await source.attachments.create(photo(owner), T0));
    const dump = await dumpDatabase(source.manager.connection());
    expect(dump.schemaVersion).toBe(await schemaVersionOf(source.manager.connection()));
    expect(Object.keys(dump.tables)).not.toContain('security_settings');
    expect(Object.keys(dump.tables)).not.toContain('backup_history');

    const target = await open(flavor);
    await entry(target.journal, 'Replaced');
    const result = value(await replaceDatabase(target.manager.connection(), dump.tables));
    expect(result.rows).toBeGreaterThan(2);
    const entries = await target.manager
      .connection()
      .query<{ title: string }>('SELECT title FROM journal_entries');
    expect(entries).toEqual([{ title: 'Lighthouse' }]);
    expect(await target.attachments.get(attachment.id)).toMatchObject({
      fileId: attachment.fileId,
    });
    // The search index follows the restored entries.
    const found = await target.manager
      .connection()
      .query("SELECT entry_id FROM journal_search WHERE journal_search MATCH 'Lighthouse'");
    expect(found).toHaveLength(1);
  });

  it('refuses unknown tables, unknown columns and broken references, and changes nothing', async () => {
    const { manager, journal } = await open(flavor);
    await entry(journal, 'Still here');
    const db = manager.connection();
    const { tables } = await dumpDatabase(db);

    const unknownTable = await replaceDatabase(db, {
      ...tables,
      sqlite_master: { columns: ['name'], rows: [] },
    });
    expect(!unknownTable.ok && unknownTable.error.kind).toBe('corrupted');

    const injected = await replaceDatabase(db, {
      ...tables,
      journal_tags: { columns: ['id); DROP TABLE journal_entries; --'], rows: [] },
    });
    expect(!injected.ok && injected.error.kind).toBe('corrupted');

    const entries = tables['journal_entries']!;
    const tagLinks = {
      columns: ['entry_id', 'tag_id', 'created_at'],
      rows: [[entries.rows[0]![0]!, createId(), T0]],
    };
    await expect(
      replaceDatabase(db, { ...tables, journal_entry_tags: tagLinks }),
    ).rejects.toThrow();

    const titles = await db.query<{ title: string }>('SELECT title FROM journal_entries');
    expect(titles).toEqual([{ title: 'Still here' }]);
    expect(await db.query('PRAGMA foreign_key_check')).toEqual([]);
  });
});
