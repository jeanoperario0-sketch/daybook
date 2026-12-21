import { createId, err, ok, type Clock, type Result } from '@daybook/core';
import {
  changedSince,
  contentSummary,
  dumpDatabase,
  lastBackup,
  recordBackup,
  replaceDatabase,
  type BackupRecord,
  type ContentSummary,
} from '@daybook/database';
import { newBackupContentKey, sha256Hex } from '@daybook/security';
import type { AppLockService } from '../lock-service';
import type { MediaService } from '../media/media-service';
import { ModuleService, type ServiceResult } from '../service-base';
import { BACKUP_EXTENSION, encodeJson, fileRecord, RecordType, writeBackup } from './backup-format';
import {
  backupProblem,
  describeBackup,
  readBackup,
  type BackupInfo,
  type BackupProblem,
} from './backup-reader';
import { stageRestore, type ScratchDatabaseFactory, type StagedRestore } from './backup-staging';

export interface CreatedBackup {
  readonly bytes: Uint8Array;
  readonly fileName: string;
  /** Attachment files included. */
  readonly files: number;
  /** Attachment files that were missing or damaged on this device, so not included. */
  readonly missingFiles: number;
}

/** What a checked backup holds, and what restoring it would replace. */
export interface RestorePreview {
  /** Pass to `applyRestore`. Valid until Daybook locks or another backup is checked. */
  readonly id: string;
  readonly info: BackupInfo;
  readonly backup: ContentSummary;
  readonly files: number;
  readonly missingFiles: number;
  readonly upgradedFrom: number | null;
  /** This Daybook now; null on a new installation with nothing to replace. */
  readonly current: ContentSummary | null;
  /** Records here created or changed after the backup was made, which a restore would lose. */
  readonly changedSinceBackup: number;
}

export interface RestoredBackup {
  readonly files: number;
  readonly missingFiles: number;
}

export type BackupResult<T> = Result<T, BackupProblem>;

export interface BackupServiceOptions {
  readonly appVersion: string;
  readonly openScratch: ScratchDatabaseFactory;
  readonly onRestored?: () => void;
}

/** Room kept free beyond what a restore needs, so the device is not left completely full. */
const STORAGE_MARGIN = 5 * 1024 * 1024;

const isStorageFull = (error: unknown) =>
  error instanceof Error &&
  (error.name === 'QuotaExceededError' || error.name === 'StorageFullError');

/**
 * Encrypted backups of the whole diary, attachments included, and restore.
 *
 * A backup is encrypted with its own random key, sealed to the recovery
 * key: it never contains the database key, and opens on any device with the
 * recovery key alone. Restoring checks everything in memory and in a scratch
 * database first; the live data is replaced in one transaction only after
 * every check has passed, so a failed restore changes nothing.
 */
export class BackupService extends ModuleService {
  readonly #lock: AppLockService;
  readonly #media: MediaService;
  readonly #options: BackupServiceOptions;
  #pending: {
    readonly id: string;
    readonly staged: StagedRestore;
    readonly createdAt: string;
  } | null = null;

  constructor(
    lock: AppLockService,
    media: MediaService,
    clock: Clock,
    options: BackupServiceOptions,
  ) {
    super(clock);
    this.#lock = lock;
    this.#media = media;
    this.#options = options;
    // A checked backup is plaintext in memory: it does not outlive the session.
    lock.addBeforeLock(async () => {
      this.#pending = null;
    });
  }

  last(): Promise<BackupRecord | null> {
    return lastBackup(this.#lock.database());
  }

  /** Records created or changed since the last backup (every record if there is none). Deletions leave no time stamp. */
  async changedSinceLast(): Promise<number> {
    const database = this.#lock.database();
    const last = await lastBackup(database);
    return changedSince(database, last ? last.createdAt : '');
  }

  /** False in a Daybook set up before backups had their own keys, until the recovery key is confirmed. */
  async ready(): Promise<boolean> {
    return (await this.#lock.backupRecipient()) !== null;
  }

  /** Confirms the recovery key so that backups can be made (older installations only). */
  async enable(recoveryKey: string): Promise<ServiceResult<void>> {
    const result = await this.#lock.enableBackups(recoveryKey);
    if (result.ok) {
      this.changed();
      return ok(undefined);
    }
    return err({
      kind: 'invalid',
      message:
        result.reason === 'invalid-recovery-key'
          ? 'A recovery key has 28 letters and digits, in seven groups of four.'
          : result.reason === 'throttled'
            ? 'Too many wrong recovery keys. Wait a while, then try again.'
            : 'That is not this Daybook’s recovery key.',
    });
  }

  async create(): Promise<ServiceResult<CreatedBackup>> {
    try {
      const recipient = await this.#lock.backupRecipient();
      if (!recipient) {
        return err({
          kind: 'invalid',
          message: 'Confirm your recovery key once before making the first backup.',
        });
      }
      const database = this.#lock.database();
      const { schemaVersion, tables } = await dumpDatabase(database);
      const createdAt = this.now();

      const files: { id: string; bytes: Uint8Array; sha256: string }[] = [];
      const missing: string[] = [];
      for (const fileId of referencedFiles(tables)) {
        const bytes = await this.#media.readFile(fileId);
        if (bytes)
          files.push({ id: fileId, bytes, sha256: await sha256Hex(new Uint8Array(bytes)) });
        else missing.push(fileId);
      }

      const records: { type: RecordType; plaintext: Uint8Array }[] = [
        {
          type: RecordType.Manifest,
          plaintext: encodeJson({
            createdAt,
            appVersion: this.#options.appVersion,
            schemaVersion,
            tables: Object.fromEntries(
              Object.entries(tables).map(([name, table]) => [name, table.rows.length]),
            ),
            files: files.map(({ id, bytes, sha256 }) => ({ id, size: bytes.length, sha256 })),
            missingFiles: missing,
          }),
        },
        ...Object.entries(tables).map(([name, table]) => ({
          type: RecordType.Table,
          plaintext: encodeJson({ name, columns: table.columns, rows: table.rows }),
        })),
        ...files.map(({ id, bytes }) => ({
          type: RecordType.File,
          plaintext: fileRecord(id, bytes),
        })),
      ];
      const content = await newBackupContentKey(recipient);
      const bytes = await writeBackup(
        content.key,
        {
          createdAt,
          app: { name: 'Daybook', version: this.#options.appVersion },
          schemaVersion,
          recipient,
          contentKey: content.sealed,
        },
        records,
      );
      await recordBackup(database, { id: createId(), byteSize: bytes.length, now: createdAt });
      this.changed();
      return ok({
        bytes,
        fileName: `daybook-backup-${createdAt.slice(0, 10)}${BACKUP_EXTENSION}`,
        files: files.length,
        missingFiles: missing.length,
      });
    } catch {
      return err({ kind: 'failed', message: 'The backup could not be made. Try again.' });
    }
  }

  /** When a backup file was made and by which version: read from its header, nothing decrypted. */
  describe(file: Uint8Array): Promise<BackupResult<BackupInfo>> {
    return describeBackup(file);
  }

  /**
   * Opens a backup with the recovery key, checks all of it and rebuilds it
   * in a scratch database, and says what restoring it would replace.
   * Changes nothing. Works on a new installation before any PIN is chosen.
   */
  async prepareRestore(
    file: Uint8Array,
    recoveryKey: string,
  ): Promise<BackupResult<RestorePreview>> {
    this.#pending = null;
    const opened = await readBackup(file, recoveryKey);
    if (!opened.ok) return opened;
    const staged = await stageRestore(opened.value, this.#options.openScratch);
    if (!staged.ok) return staged;

    let current: ContentSummary | null = null;
    let changed = 0;
    if (this.#lock.getSnapshot().status === 'unlocked') {
      const database = this.#lock.database();
      current = await contentSummary(database);
      changed = await changedSince(database, opened.value.info.createdAt);
    }
    const id = createId();
    this.#pending = { id, staged: staged.value, createdAt: opened.value.info.createdAt };
    return ok({
      id,
      info: opened.value.info,
      backup: staged.value.summary,
      files: staged.value.files.length,
      missingFiles: staged.value.missingFiles,
      upgradedFrom: staged.value.upgradedFrom,
      current,
      changedSinceBackup: changed,
    });
  }

  /** Forgets a checked backup without restoring it. */
  discardRestore(): void {
    this.#pending = null;
  }

  /**
   * Replaces everything in this Daybook with a backup checked by
   * `prepareRestore`. Files are written first under new ids; the data is
   * replaced in one transaction; only then are the old files removed. If
   * anything fails, the new files are removed and the old data stays.
   * Interrupted half-way, the new files are unused and removed after the
   * next unlock.
   */
  async applyRestore(id: string): Promise<BackupResult<RestoredBackup>> {
    if (this.#lock.getSnapshot().status !== 'unlocked') return err(backupProblem('locked'));
    const pending = this.#pending;
    if (!pending || pending.id !== id) return err(backupProblem('expired'));
    const { staged } = pending;

    const available = await this.#media.availableSpace().catch(() => null);
    const needed = staged.byteSize + estimateDataSize(staged) + STORAGE_MARGIN;
    if (available !== null && available < needed) {
      return err(backupProblem('insufficient-storage'));
    }

    const written: string[] = [];
    try {
      await this.#media.stageFiles(staged.files, (fileId) => written.push(fileId));
    } catch (error) {
      await this.#media.discardFiles(written);
      return err(backupProblem(isStorageFull(error) ? 'insufficient-storage' : 'failed'));
    }

    try {
      const replaced = await replaceDatabase(this.#lock.database(), staged.tables);
      if (!replaced.ok) {
        await this.#media.discardFiles(written);
        return err(backupProblem('damaged'));
      }
    } catch (error) {
      // The new files are removed only if the database does not refer to them,
      // so files the saved data may depend on are never deleted.
      await this.#media.discardUnreferenced(written);
      return err(backupProblem(isStorageFull(error) ? 'insufficient-storage' : 'failed'));
    } finally {
      this.#media.releaseStaged(written);
    }

    this.#pending = null;
    await this.#media.sweepOrphans().catch(() => 0);
    this.changed();
    this.#options.onRestored?.();
    return ok({ files: staged.files.length, missingFiles: staged.missingFiles });
  }
}

/** Every file id the attachments table refers to. */
const referencedFiles = (tables: Awaited<ReturnType<typeof dumpDatabase>>['tables']): string[] => {
  const table = tables['attachments'];
  if (!table) return [];
  const columns = [table.columns.indexOf('file_id'), table.columns.indexOf('thumbnail_id')];
  return table.rows.flatMap((row) =>
    columns
      .map((index) => row[index])
      .filter((value): value is string => typeof value === 'string'),
  );
};

/** A rough size of the rows once stored: twice their JSON size covers indexes and the search index. */
const estimateDataSize = (staged: StagedRestore): number => 2 * encodeJson(staged.tables).length;
