import { createId, err, ok, sniffAudioType, sniffImageType, type Result } from '@daybook/core';
import {
  contentSummary,
  CURRENT_SCHEMA_VERSION,
  dumpDatabase,
  migrate,
  migrateTo,
  replaceDatabase,
  schemaMigrations,
  type ContentSummary,
  type DatabaseConnection,
  type DatabaseDump,
  type SqlValue,
} from '@daybook/database';
import {
  backupProblem,
  type BackupFile,
  type BackupProblem,
  type OpenedBackup,
} from './backup-reader';

/** Opens an empty database that lives in memory only. */
export type ScratchDatabaseFactory = () => Promise<DatabaseConnection>;

/** A backup rebuilt and checked in a scratch database, ready to replace the live data. */
export interface StagedRestore {
  /** Every table at this app's schema version, with fresh file ids. */
  readonly tables: DatabaseDump;
  /** Files to write, under their fresh ids. */
  readonly files: readonly BackupFile[];
  readonly summary: ContentSummary;
  /** Attachments whose file was missing when the backup was made; they restore as missing. */
  readonly missingFiles: number;
  /** The schema version the backup was made with, when older than this app's. */
  readonly upgradedFrom: number | null;
  readonly byteSize: number;
}

const AUDIO_TYPES: readonly string[] = ['audio/webm', 'audio/ogg', 'audio/mp4'];

const matchesType = (bytes: Uint8Array, mimeType: string) =>
  mimeType.startsWith('audio/')
    ? AUDIO_TYPES.includes(sniffAudioType(bytes) ?? '')
    : sniffImageType(bytes) === mimeType;

const damaged = (message?: string) => err(backupProblem('damaged', message));

/**
 * Rebuilds the backup in a scratch database before anything real is
 * touched: creates the schema the backup was made with, loads its rows,
 * upgrades it to this version, runs SQLite's integrity and foreign key
 * checks, and checks every attachment against its file. Gives every file a
 * new id, so restored files can never overwrite a file this Daybook uses.
 */
export const stageRestore = async (
  backup: OpenedBackup,
  openScratch: ScratchDatabaseFactory,
): Promise<Result<StagedRestore, BackupProblem>> => {
  const scratch = await openScratch();
  try {
    await migrateTo(scratch, backup.schemaVersion);
    const loaded = await replaceDatabase(scratch, backup.tables).catch(() => null);
    if (!loaded?.ok) {
      return damaged(
        'This backup contains records that do not fit together, so it cannot be restored. Nothing in this Daybook was changed.',
      );
    }
    if (backup.schemaVersion < CURRENT_SCHEMA_VERSION) {
      await migrate(scratch, schemaMigrations);
    }

    const integrity = await scratch.query<{ integrity_check: string }>('PRAGMA integrity_check');
    const references = await scratch.query('PRAGMA foreign_key_check');
    if (integrity.some((row) => row.integrity_check !== 'ok') || references.length > 0) {
      return damaged();
    }

    const summary = await contentSummary(scratch);
    const { tables } = await dumpDatabase(scratch);
    const attachments = tables['attachments'];
    const renamed = new Map<string, string>();
    const files: BackupFile[] = [];
    let missingFiles = 0;
    let byteSize = 0;
    let rows = attachments?.rows ?? [];
    if (attachments) {
      const at = (name: string) => attachments.columns.indexOf(name);
      const [fileAt, thumbAt, mimeAt] = [at('file_id'), at('thumbnail_id'), at('mime_type')];
      const claim = (fileId: SqlValue, mimeType: string): 'present' | 'missing' | 'wrong' => {
        if (typeof fileId !== 'string') return 'wrong';
        const bytes = backup.files.get(fileId);
        if (!bytes) {
          return backup.missingFiles.has(fileId) || !backup.listsFiles ? 'missing' : 'wrong';
        }
        if (!matchesType(bytes, mimeType)) return 'wrong';
        const fresh = createId();
        renamed.set(fileId, fresh);
        files.push({ id: fresh, bytes });
        byteSize += bytes.length;
        return 'present';
      };
      for (const row of attachments.rows) {
        const mimeType = String(row[mimeAt]);
        const original = claim(row[fileAt]!, mimeType);
        if (original === 'wrong') {
          return damaged(
            'A file in this backup is not the photo or recording it claims to be. Nothing in this Daybook was changed.',
          );
        }
        if (original === 'missing') missingFiles += 1;
        const thumbnail = row[thumbAt];
        if (thumbnail !== null && thumbnail !== undefined) {
          if (claim(thumbnail, 'image/jpeg') === 'wrong') return damaged();
        }
      }
      // Every file in the backup must belong to an attachment.
      if (renamed.size !== backup.files.size) return damaged();
      rows = attachments.rows.map((row) =>
        row.map((value, index) => {
          if (index !== fileAt && index !== thumbAt) return value;
          if (typeof value !== 'string') return value;
          // A file that was missing gets a fresh id too, so it cannot match a file kept here.
          return renamed.get(value) ?? createId();
        }),
      );
    } else if (backup.files.size > 0) {
      return damaged();
    }

    return ok({
      tables: attachments ? { ...tables, attachments: { ...attachments, rows } } : tables,
      files,
      summary,
      missingFiles,
      upgradedFrom: backup.schemaVersion < CURRENT_SCHEMA_VERSION ? backup.schemaVersion : null,
      byteSize,
    });
  } catch {
    return damaged();
  } finally {
    await scratch.close().catch(() => undefined);
  }
};
