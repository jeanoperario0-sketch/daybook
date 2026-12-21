import { createId, type JournalEntryId, type LocalDate, type TaskId } from '@daybook/core';
import {
  dumpDatabase,
  migrateTo,
  type DatabaseConnection,
  type TransactionExecutor,
} from '@daybook/database';
import { openScratchDatabase } from '@daybook/database/web';
import {
  BACKUP_KEY_PURPOSE,
  newBackupContentKey,
  openRecoveryEnvelope,
  randomBytes,
  sha256Hex,
  utf8,
} from '@daybook/security';
import { describe, expect, it } from 'vitest';
import {
  encodeJson,
  fileRecord,
  parseBackup,
  RecordType,
  writeBackup,
} from './backup/backup-format';
import type { ApplicationServices } from './services';
import {
  createTestDevice,
  createTestEntry,
  resultValue as value,
  TEST_PIN,
  testJpeg,
  testWebm,
} from './testing';

const HOUR = 3_600_000;

const latin1 = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

/** A diary with something in most areas, and one photo and one voice note. */
const fillDiary = async (services: ApplicationServices) => {
  const entry = await createTestEntry(services, 'Lighthouse');
  const photo = value(await services.media.attachPhoto(entry, testJpeg('lamp room')));
  const note = value(await services.media.attachRecording(entry, testWebm('foghorn'), 4000));
  value(
    await services.todos.create(createId() as TaskId, {
      title: 'Oil the hinges',
      notes: '',
      priority: 1,
      dueDate: null,
      categoryId: null,
      repeat: null,
    }),
  );
  return { entry, photo, note };
};

const titles = async (services: ApplicationServices) =>
  (await services.journal.search({ limit: 50 })).entries.map((entry) => entry.title);

const problem = (result: { ok: boolean; error?: { kind: string } }) =>
  result.ok ? 'ok' : result.error!.kind;

const flip = (file: Uint8Array, offsetFromEnd: number) => {
  const copy = new Uint8Array(file);
  copy[copy.length - offsetFromEnd]! ^= 1;
  return copy;
};

/** Rewrites the readable header, keeping the rest of the file as it was. */
const editHeader = (file: Uint8Array, change: (header: Record<string, unknown>) => void) => {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const length = view.getUint32(15);
  const header = JSON.parse(new TextDecoder().decode(file.subarray(19, 19 + length))) as Record<
    string,
    unknown
  >;
  change(header);
  const bytes = utf8(JSON.stringify(header));
  const out = new Uint8Array(19 + bytes.length + file.length - 19 - length);
  out.set(file.subarray(0, 15));
  new DataView(out.buffer).setUint32(15, bytes.length);
  out.set(bytes, 19);
  out.set(file.subarray(19 + length), 19 + bytes.length);
  return out;
};

describe.each(['web', 'android-bridge'] as const)('backup and restore (%s storage)', (flavor) => {
  it('restores into an existing installation after showing what will be replaced', async () => {
    const a = await createTestDevice({ flavor });
    const { entry, photo, note } = await fillDiary(a.services);
    const backup = value(await a.services.backup.create());
    expect(backup).toMatchObject({ files: 3, missingFiles: 0 });
    expect(backup.fileName).toBe('daybook-backup-2026-12-21.daybook');
    for (const secret of ['Lighthouse', 'Oil the hinges', 'lamp room', 'foghorn', 'processed']) {
      expect(latin1(backup.bytes)).not.toContain(secret);
    }
    expect(value(await a.services.backup.describe(backup.bytes))).toEqual({
      formatVersion: 2,
      createdAt: expect.stringMatching(/^2026-12-2\dT/),
      appVersion: '7.0.0-test',
      schemaVersion: 5,
    });

    // Later changes on the same device: a new entry, and the backed-up entry deleted.
    a.advance(HOUR);
    await createTestEntry(a.services, 'Written after the backup');
    value(await a.services.journal.remove(entry));
    const oldFiles = new Set(a.files.keys());

    const preview = value(await a.services.backup.prepareRestore(backup.bytes, a.recoveryKey));
    expect(preview.backup).toMatchObject({ journalEntries: 1, tasks: 1, attachments: 2 });
    expect(preview.current).toMatchObject({ journalEntries: 1, tasks: 1 });
    expect(preview.changedSinceBackup).toBeGreaterThanOrEqual(2);
    expect(preview).toMatchObject({ files: 3, missingFiles: 0, upgradedFrom: null });
    // Checking changed nothing.
    expect(await titles(a.services)).toEqual(['Written after the backup']);

    expect(value(await a.services.backup.applyRestore(preview.id))).toEqual({
      files: 3,
      missingFiles: 0,
    });
    expect(await titles(a.services)).toEqual(['Lighthouse']);
    const restored = await a.services.media.list(entry);
    expect(restored.map((item) => item.id)).toEqual([photo.id, note.id]);
    expect(latin1(value(await a.services.media.read(note.id)).bytes)).toContain('foghorn');
    // Restored files have new ids; the old ones are gone.
    expect(a.files.size).toBe(3);
    expect([...a.files.keys()].some((id) => oldFiles.has(id))).toBe(false);

    const next = await a.restart(a.services);
    expect(await titles(next)).toEqual(['Lighthouse']);
    expect(latin1(value(await next.media.read(photo.id, 'thumbnail')).bytes)).toContain(
      'processed thumb',
    );
  });

  it('restores on a new installation with only the file and the recovery key', async () => {
    const a = await createTestDevice({ flavor });
    const { entry, note } = await fillDiary(a.services);
    const backup = value(await a.services.backup.create()).bytes;

    const b = await createTestDevice({ flavor, fresh: true });
    expect(b.services.lock.getSnapshot().status).toBe('needs-setup');
    const preview = value(await b.services.backup.prepareRestore(backup, a.recoveryKey));
    expect(preview.current).toBeNull();
    expect(preview.changedSinceBackup).toBe(0);

    // Choose a PIN; the recovery key the person typed stays their key.
    const setup = await b.services.lock.setupPin('739164', { recoveryKey: a.recoveryKey });
    expect(setup).toEqual({ ok: true, recoveryKey: a.recoveryKey });
    expect(b.services.lock.getSnapshot().recoveryKeyVerified).toBe(true);
    value(await b.services.backup.applyRestore(preview.id));
    expect(await titles(b.services)).toEqual(['Lighthouse']);
    expect(latin1(value(await b.services.media.read(note.id)).bytes)).toContain('foghorn');
    expect((await b.services.media.list(entry)).length).toBe(2);

    // The same recovery key unlocks the new device and opens its own new backups.
    await b.services.lock.lock();
    expect((await b.services.lock.resetPinWithRecoveryKey(a.recoveryKey, '582047')).ok).toBe(true);
    const again = value(await b.services.backup.create()).bytes;
    const c = await createTestDevice({ flavor, fresh: true });
    expect(problem(await c.services.backup.prepareRestore(again, a.recoveryKey))).toBe('ok');
  });
});

describe('backup encryption', () => {
  it('uses a new key for every backup, unrelated to the database key and opened only by the recovery key', async () => {
    const a = await createTestDevice();
    await fillDiary(a.services);
    const first = value(await a.services.backup.create()).bytes;
    const second = value(await a.services.backup.create()).bytes;
    const header = (file: Uint8Array) => {
      const length = new DataView(file.buffer, file.byteOffset).getUint32(15);
      return JSON.parse(new TextDecoder().decode(file.subarray(19, 19 + length))) as Record<
        string,
        { wrappedKey?: { ciphertext: string } }
      >;
    };
    expect(header(first)['contentKey']!.wrappedKey!.ciphertext).not.toBe(
      header(second)['contentKey']!.wrappedKey!.ciphertext,
    );
    // No copy of the database key travels in the file.
    expect(header(first)).not.toHaveProperty('recovery');

    // A new recovery key opens new backups; old backups still need the old key.
    const rotated = await a.services.lock.createNewRecoveryKey(TEST_PIN);
    if (!rotated.ok) throw new Error('rotate failed');
    const third = value(await a.services.backup.create()).bytes;
    const b = await createTestDevice({ fresh: true });
    expect(problem(await b.services.backup.prepareRestore(first, a.recoveryKey))).toBe('ok');
    expect(problem(await b.services.backup.prepareRestore(first, rotated.recoveryKey))).toBe(
      'wrong-key',
    );
    expect(problem(await b.services.backup.prepareRestore(third, rotated.recoveryKey))).toBe('ok');
  });
});

describe('restore failures leave the working Daybook as it was', () => {
  const setUp = async () => {
    const a = await createTestDevice();
    await fillDiary(a.services);
    const backup = value(await a.services.backup.create()).bytes;
    const b = await createTestDevice();
    await createTestEntry(b.services, 'Mine');
    const before = new Map(b.files);
    const unchanged = async () => {
      expect(await titles(b.services)).toEqual(['Mine']);
      expect(new Map(b.files)).toEqual(before);
    };
    return { a, b, backup, unchanged };
  };

  it('refuses a wrong or mistyped recovery key', async () => {
    const { a, b, backup, unchanged } = await setUp();
    expect(problem(await b.services.backup.prepareRestore(backup, b.recoveryKey))).toBe(
      'wrong-key',
    );
    expect(problem(await b.services.backup.prepareRestore(backup, 'ABCD-1234'))).toBe(
      'invalid-key',
    );
    expect(
      problem(await b.services.backup.prepareRestore(backup, a.recoveryKey.toLowerCase())),
    ).toBe('ok');
    b.services.backup.discardRestore();
    await unchanged();
  });

  it('refuses corrupt, cut-off, edited and foreign files', async () => {
    const { a, b, backup, unchanged } = await setUp();
    const attempt = async (file: Uint8Array) =>
      problem(await b.services.backup.prepareRestore(file, a.recoveryKey));
    expect(await attempt(flip(backup, 40))).toBe('damaged');
    expect(await attempt(flip(backup, Math.floor(backup.length / 2)))).toBe('damaged');
    expect(await attempt(backup.slice(0, backup.length - 50))).toBe('damaged');
    // Cut exactly at a record boundary: only the end record is missing.
    const { records } = await parseBackup(backup);
    const lastRecord = backup.length - (5 + records.at(-1)!.sealed.length);
    expect(await attempt(backup.slice(0, lastRecord))).toBe('incomplete');
    expect(
      await attempt(
        editHeader(backup, (header) => (header['createdAt'] = '2020-01-01T00:00:00.000Z')),
      ),
    ).toBe('damaged');
    expect(await attempt(utf8('PK\u0003\u0004 not a backup'))).toBe('not-backup');
    expect(await attempt(new Uint8Array())).toBe('not-backup');
    await unchanged();
  });

  it('explains backups from a newer Daybook instead of failing obscurely', async () => {
    const { a, b, backup, unchanged } = await setUp();
    const newerFormat = editHeader(backup, (header) => (header['version'] = 3));
    const newerSchema = editHeader(backup, (header) => (header['schemaVersion'] = 99));
    expect(problem(await b.services.backup.describe(newerFormat))).toBe('newer-format');
    expect(problem(await b.services.backup.prepareRestore(newerFormat, a.recoveryKey))).toBe(
      'newer-format',
    );
    expect(problem(await b.services.backup.describe(newerSchema))).toBe('newer-schema');
    expect(problem(await b.services.backup.prepareRestore(newerSchema, a.recoveryKey))).toBe(
      'newer-schema',
    );
    await unchanged();
  });

  it('stops before writing anything when the device is short of space', async () => {
    const { a, b, backup, unchanged } = await setUp();
    const preview = value(await b.services.backup.prepareRestore(backup, a.recoveryKey));
    b.setAvailableSpace(1024);
    expect(problem(await b.services.backup.applyRestore(preview.id))).toBe('insufficient-storage');
    await unchanged();
  });

  it('removes the files it wrote when storage fills up half-way', async () => {
    const { a, b, backup, unchanged } = await setUp();
    const preview = value(await b.services.backup.prepareRestore(backup, a.recoveryKey));
    const put = b.store.put.bind(b.store);
    let writes = 0;
    b.store.put = async (id, bytes) => {
      writes += 1;
      if (writes === 2) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
      return put(id, bytes);
    };
    expect(problem(await b.services.backup.applyRestore(preview.id))).toBe('insufficient-storage');
    b.store.put = put;
    await unchanged();
  });

  it('rolls back when replacing the data fails part-way', async () => {
    const { a, b, backup, unchanged } = await setUp();
    const preview = value(await b.services.backup.prepareRestore(backup, a.recoveryKey));
    const realDatabase = b.services.lock.database.bind(b.services.lock);
    // A connection that fails on the fifth insert, inside the restore's transaction.
    b.services.lock.database = () => {
      const connection = realDatabase();
      return {
        ...connection,
        query: connection.query.bind(connection),
        execute: connection.execute.bind(connection),
        close: connection.close.bind(connection),
        transaction: <T>(work: (tx: TransactionExecutor) => Promise<T>) =>
          connection.transaction((tx) => {
            let inserts = 0;
            return work({
              ...tx,
              execute: async (sql, params) => {
                if (/^\s*INSERT/i.test(sql) && ++inserts === 5) throw new Error('disk error');
                return tx.execute(sql, params);
              },
            });
          }),
      } satisfies DatabaseConnection;
    };
    expect(problem(await b.services.backup.applyRestore(preview.id))).toBe('failed');
    b.services.lock.database = realDatabase;
    await unchanged();
  });

  it('recovers from a restore interrupted after its files were written', async () => {
    const { b } = await setUp();
    // As if the app closed between writing restored files and replacing the data.
    const stray = createId();
    await b.services.media.stageFiles([{ id: stray, bytes: testWebm('half restored') }], () => {});
    expect(b.files.has(stray)).toBe(true);
    const next = await b.restart(b.services);
    expect(b.files.has(stray)).toBe(false);
    expect(await titles(next)).toEqual(['Mine']);
  });

  it('forgets a checked backup when Daybook locks', async () => {
    const { a, b, backup } = await setUp();
    const preview = value(await b.services.backup.prepareRestore(backup, a.recoveryKey));
    const next = await b.restart(b.services);
    expect(problem(await b.services.backup.applyRestore(preview.id))).toBe('locked');
    expect(problem(await next.backup.applyRestore(preview.id))).toBe('expired');
  });
});

describe('restoring what the backup could not include', () => {
  it('keeps attachments whose files were already missing, and shows them as missing', async () => {
    const a = await createTestDevice();
    const { entry, photo, note } = await fillDiary(a.services);
    // Lose the voice note's file before backing up.
    const noteFile = [...a.files.keys()].at(-1)!;
    await a.store.delete(noteFile);
    const backup = value(await a.services.backup.create());
    expect(backup).toMatchObject({ files: 2, missingFiles: 1 });

    const b = await createTestDevice();
    const preview = value(await b.services.backup.prepareRestore(backup.bytes, a.recoveryKey));
    expect(preview).toMatchObject({ files: 2, missingFiles: 1 });
    value(await b.services.backup.applyRestore(preview.id));
    expect((await b.services.media.list(entry)).map((item) => item.id)).toEqual([
      photo.id,
      note.id,
    ]);
    expect(problem(await b.services.media.read(note.id))).toBe('missing');
    expect(problem(await b.services.media.read(photo.id))).toBe('ok');
  });
});

describe('compatibility', () => {
  it('upgrades a backup made with an older schema in the scratch database', async () => {
    const a = await createTestDevice();
    // Build what an older Daybook (schema 4) would have backed up.
    const scratch = await openScratchDatabase();
    await migrateTo(scratch, 4);
    const id = createId<'journal-entry'>() as JournalEntryId;
    await scratch.execute(
      `INSERT INTO journal_entries (id, entry_date, title, body, status, is_favorite, version, created_at, updated_at)
       VALUES (?, ?, 'From schema 4', 'Old words.', 'saved', 0, 1, ?, ?)`,
      [id, '2026-01-05' as LocalDate, '2026-01-05T09:00:00.000Z', '2026-01-05T09:00:00.000Z'],
    );
    const { tables } = await dumpDatabase(scratch);
    await scratch.close();
    const recipient = (await a.services.lock.backupRecipient())!;
    const content = await newBackupContentKey(recipient);
    const createdAt = '2026-01-06T09:00:00.000Z';
    const file = await writeBackup(
      content.key,
      {
        createdAt,
        app: { name: 'Daybook', version: '4.0.0' },
        schemaVersion: 4,
        recipient,
        contentKey: content.sealed,
      },
      [
        {
          type: RecordType.Manifest,
          plaintext: encodeJson({
            createdAt,
            appVersion: '4.0.0',
            schemaVersion: 4,
            tables: Object.fromEntries(Object.entries(tables).map(([n, t]) => [n, t.rows.length])),
            files: [],
            missingFiles: [],
          }),
        },
        ...Object.entries(tables).map(([name, table]) => ({
          type: RecordType.Table,
          plaintext: encodeJson({ name, ...table }),
        })),
      ],
    );

    const b = await createTestDevice();
    const preview = value(await b.services.backup.prepareRestore(file, a.recoveryKey));
    expect(preview.upgradedFrom).toBe(4);
    expect(preview.info.appVersion).toBe('4.0.0');
    value(await b.services.backup.applyRestore(preview.id));
    expect((await b.services.journal.get(id))?.title).toBe('From schema 4');
  });

  it('still restores a version 1 backup from the previous release', async () => {
    const a = await createTestDevice();
    const entry = await createTestEntry(a.services, 'Version one');
    value(await a.services.media.attachRecording(entry, testWebm('v1 sound'), 1000));
    const { schemaVersion, tables } = await dumpDatabase(a.services.lock.database());
    const vault = a.security.support();
    if (!vault.supported) throw new Error('unsupported');
    const envelope = await vault.adapters.vault.recoveryEnvelope();
    const opened = await openRecoveryEnvelope(envelope, a.recoveryKey);
    if (!opened.ok) throw new Error('envelope');
    const key = await opened.dataKey.deriveKey(BACKUP_KEY_PURPOSE);
    opened.dataKey.destroy();
    const fileId = tables['attachments']!.rows[0]![
      tables['attachments']!.columns.indexOf('file_id')
    ] as string;
    const sound = (await a.services.media.readFile(fileId))!;
    const createdAt = '2026-12-21T08:00:00.000Z';
    const file = await versionOneBackup(
      key,
      { format: 'daybook-backup', version: 1, createdAt, recovery: envelope },
      [
        { type: 1, plaintext: encodeJson({ schemaVersion, createdAt, tables }) },
        { type: 2, plaintext: fileRecord(fileId, sound) },
      ],
    );

    const b = await createTestDevice();
    expect(value(await b.services.backup.describe(file))).toMatchObject({
      formatVersion: 1,
      appVersion: null,
    });
    const preview = value(await b.services.backup.prepareRestore(file, a.recoveryKey));
    value(await b.services.backup.applyRestore(preview.id));
    expect(await titles(b.services)).toEqual(['Version one']);
    const [note] = await b.services.media.list(entry);
    expect(latin1(value(await b.services.media.read(note!.id)).bytes)).toContain('v1 sound');
  });
});

/** The Phase 6 file layout, written here as that release wrote it. */
const versionOneBackup = async (
  key: CryptoKey,
  header: object,
  records: { type: number; plaintext: Uint8Array }[],
) => {
  const headerBytes = utf8(JSON.stringify(header));
  const digest = await sha256Hex(headerBytes);
  const all = [
    ...records,
    { type: 3, plaintext: utf8(JSON.stringify({ records: records.length })) },
  ];
  const parts: Uint8Array[] = [utf8('DAYBOOK-BACKUP\n'), new Uint8Array(4), headerBytes];
  new DataView(parts[1]!.buffer).setUint32(0, headerBytes.length);
  for (const [index, record] of all.entries()) {
    const iv = randomBytes(12);
    const ciphertext = new Uint8Array(
      await crypto.subtle.encrypt(
        {
          name: 'AES-GCM',
          iv,
          additionalData: utf8(`daybook/backup/v1/${digest}/${index}/${record.type}`),
        },
        key,
        new Uint8Array(record.plaintext),
      ),
    );
    const prefix = new Uint8Array(5);
    prefix[0] = record.type;
    new DataView(prefix.buffer).setUint32(1, 12 + ciphertext.length);
    parts.push(prefix, iv, ciphertext);
  }
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};
