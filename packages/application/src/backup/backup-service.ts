import {
  createId,
  err,
  isEntityId,
  ok,
  sniffAudioType,
  sniffImageType,
  type Clock,
} from '@daybook/core';
import {
  dumpDatabase,
  lastBackup,
  recordBackup,
  replaceDatabase,
  schemaVersionOf,
  type BackupRecord,
  type DatabaseDump,
} from '@daybook/database';
import { BACKUP_KEY_PURPOSE, openRecoveryEnvelope } from '@daybook/security';
import type { AppLockService } from '../lock-service';
import type { MediaService } from '../media/media-service';
import { ModuleService, type ServiceResult } from '../service-base';
import {
  BACKUP_EXTENSION,
  BackupFormatError,
  decodeJson,
  encodeJson,
  fileRecord,
  openRecord,
  parseBackup,
  readFileRecord,
  RecordType,
  writeBackup,
} from './backup-format';

export interface CreatedBackup {
  readonly bytes: Uint8Array;
  readonly fileName: string;
  /** Attachment files included. */
  readonly files: number;
  /** Attachment files that were missing or damaged on this device, so not included. */
  readonly missingFiles: number;
}

export interface RestoredBackup {
  readonly rows: number;
  readonly files: number;
}

interface Manifest {
  readonly schemaVersion: number;
  readonly createdAt: string;
  readonly tables: DatabaseDump;
}

const failed = (message: string) => err({ kind: 'failed' as const, message });
const damaged = (message = 'This backup is damaged and cannot be restored.') =>
  err({ kind: 'damaged' as const, message });

/** File ids and expected types, read from the dump's attachments table. */
const attachmentFiles = (dump: DatabaseDump) => {
  const table = dump['attachments'];
  const files = new Map<string, 'image/jpeg' | 'image/png' | 'audio'>();
  if (!table) return files;
  const column = (name: string) => table.columns.indexOf(name);
  const [fileAt, thumbAt, mimeAt] = [
    column('file_id'),
    column('thumbnail_id'),
    column('mime_type'),
  ];
  for (const row of table.rows) {
    const fileId = row[fileAt];
    const thumbId = row[thumbAt];
    const mime = row[mimeAt];
    if (typeof fileId === 'string') {
      files.set(fileId, mime === 'image/jpeg' || mime === 'image/png' ? mime : 'audio');
    }
    if (typeof thumbId === 'string') files.set(thumbId, 'image/jpeg');
  }
  return files;
};

/**
 * Encrypted backups of the whole diary, attachments included, and restore.
 *
 * A backup opens with the recovery key on any device, without a server. A
 * restore replaces what this Daybook holds, keeps this device's PIN and
 * security settings, and re-encrypts the attachment files under this
 * device's keys.
 */
export class BackupService extends ModuleService {
  readonly #lock: AppLockService;
  readonly #media: MediaService;

  constructor(lock: AppLockService, media: MediaService, clock: Clock) {
    super(clock);
    this.#lock = lock;
    this.#media = media;
  }

  last(): Promise<BackupRecord | null> {
    return lastBackup(this.#lock.database());
  }

  async create(): Promise<ServiceResult<CreatedBackup>> {
    try {
      const database = this.#lock.database();
      const { schemaVersion, tables } = await dumpDatabase(database);
      const createdAt = this.now();
      const records: { type: RecordType; plaintext: Uint8Array }[] = [
        {
          type: RecordType.Manifest,
          plaintext: encodeJson({ schemaVersion, createdAt, tables } satisfies Manifest),
        },
      ];
      let missingFiles = 0;
      for (const fileId of attachmentFiles(tables).keys()) {
        const bytes = await this.#media.readFile(fileId);
        if (bytes) records.push({ type: RecordType.File, plaintext: fileRecord(fileId, bytes) });
        else missingFiles += 1;
      }
      const bytes = await writeBackup(
        this.#lock.contentKey('backup'),
        { createdAt, recovery: await this.#lock.recoveryEnvelope() },
        records,
      );
      await recordBackup(database, { id: createId(), byteSize: bytes.length, now: createdAt });
      this.changed();
      return ok({
        bytes,
        fileName: `daybook-backup-${createdAt.slice(0, 10)}${BACKUP_EXTENSION}`,
        files: records.length - 1,
        missingFiles,
      });
    } catch {
      return failed('The backup could not be made. Try again.');
    }
  }

  /** When a backup file was made, read from its header; nothing is decrypted. */
  async describe(file: Uint8Array): Promise<ServiceResult<{ createdAt: string }>> {
    try {
      const parsed = await parseBackup(file);
      return ok({ createdAt: parsed.header.createdAt });
    } catch (error) {
      return damaged(error instanceof BackupFormatError ? error.message : undefined);
    }
  }

  /**
   * Replaces everything in this Daybook with the backup's contents. Nothing
   * changes unless the whole backup decrypts, matches this version's schema
   * and every file is what its record says it is.
   */
  async restore(file: Uint8Array, recoveryKey: string): Promise<ServiceResult<RestoredBackup>> {
    let parsed;
    try {
      parsed = await parseBackup(file);
    } catch (error) {
      return damaged(error instanceof BackupFormatError ? error.message : undefined);
    }
    const opened = await openRecoveryEnvelope(parsed.header.recovery, recoveryKey);
    if (!opened.ok) {
      return err({
        kind: 'invalid',
        message:
          opened.reason === 'incorrect'
            ? 'This recovery key does not open this backup. Use the key that was current when the backup was made.'
            : 'That is not a valid recovery key. Check each group of characters.',
      });
    }
    let key: CryptoKey;
    try {
      key = await opened.dataKey.deriveKey(BACKUP_KEY_PURPOSE);
    } finally {
      opened.dataKey.destroy();
    }

    let manifest: Manifest;
    const files: { fileId: string; bytes: Uint8Array }[] = [];
    try {
      const count = parsed.records.length;
      if (count < 2) return damaged();
      const first = await openRecord(key, parsed, 0);
      if (first.type !== RecordType.Manifest) return damaged();
      manifest = decodeJson<Manifest>(first.plaintext);
      for (let index = 1; index < count - 1; index += 1) {
        const record = await openRecord(key, parsed, index);
        if (record.type !== RecordType.File) return damaged();
        files.push(readFileRecord(record.plaintext));
      }
      const end = await openRecord(key, parsed, count - 1);
      if (
        end.type !== RecordType.End ||
        decodeJson<{ records: number }>(end.plaintext).records !== count - 1
      ) {
        return damaged('This backup is incomplete. It may have been cut short while copying.');
      }
    } catch {
      return damaged();
    }

    if (
      typeof manifest !== 'object' ||
      manifest === null ||
      typeof manifest.tables !== 'object' ||
      typeof manifest.schemaVersion !== 'number'
    ) {
      return damaged();
    }
    const database = this.#lock.database();
    const current = await schemaVersionOf(database);
    if (manifest.schemaVersion !== current) {
      return err({
        kind: 'unsupported',
        message:
          manifest.schemaVersion > current
            ? 'This backup was made by a newer version of Daybook. Update Daybook, then restore it.'
            : 'This backup was made by an older version of Daybook, which this version cannot restore yet.',
      });
    }

    // Every file must belong to an attachment and really be the type recorded for it.
    const expected = attachmentFiles(manifest.tables);
    for (const { fileId, bytes } of files) {
      const type = expected.get(fileId);
      if (!isEntityId(fileId) || !type) return damaged();
      const ok =
        type === 'audio'
          ? ['audio/webm', 'audio/ogg', 'audio/mp4'].includes(sniffAudioType(bytes) ?? '')
          : sniffImageType(bytes) === type;
      if (!ok)
        return damaged('A file in this backup is not the photo or recording it claims to be.');
    }

    try {
      for (const { fileId, bytes } of files) await this.#media.writeFile(fileId, bytes);
      const replaced = await replaceDatabase(database, manifest.tables);
      if (!replaced.ok) {
        await this.#media.sweepOrphans();
        return damaged(replaced.error.message);
      }
      await this.#media.sweepOrphans();
      this.#media.refresh();
      this.changed();
      return ok({ rows: replaced.value.rows, files: files.length });
    } catch {
      await this.#media.sweepOrphans().catch(() => 0);
      return failed('The backup could not be restored. Nothing in this Daybook was changed.');
    }
  }
}
