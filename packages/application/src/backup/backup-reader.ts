import { err, isEntityId, ok, type Result } from '@daybook/core';
import { CURRENT_SCHEMA_VERSION, type DatabaseDump, type TableDump } from '@daybook/database';
import {
  BACKUP_KEY_PURPOSE,
  openBackupContentKey,
  openRecoveryEnvelope,
  sha256Hex,
} from '@daybook/security';
import {
  BackupFormatError,
  decodeJson,
  openRecord,
  parseBackup,
  readFileRecord,
  RecordType,
  type BackupHeader,
  type ParsedBackup,
} from './backup-format';

/** What went wrong with a backup file, in terms the person can act on. */
export type BackupProblemKind =
  | 'not-backup'
  | 'damaged'
  | 'incomplete'
  | 'newer-format'
  | 'newer-schema'
  | 'invalid-key'
  | 'wrong-key'
  | 'insufficient-storage'
  | 'locked'
  | 'expired'
  | 'failed';

export interface BackupProblem {
  readonly kind: BackupProblemKind;
  readonly message: string;
}

const MESSAGES: Record<BackupProblemKind, string> = {
  'not-backup': 'This is not a Daybook backup.',
  damaged: 'This backup is damaged and cannot be restored. Nothing in this Daybook was changed.',
  incomplete:
    'This backup is incomplete. It may have been cut short while it was copied. Nothing in this Daybook was changed.',
  'newer-format':
    'This backup was made by a newer version of Daybook. Update Daybook, then restore it.',
  'newer-schema':
    'This backup was made by a newer version of Daybook. Update Daybook, then restore it.',
  'invalid-key': 'A recovery key has 28 letters and digits, in seven groups of four.',
  'wrong-key':
    'This recovery key does not open this backup. Use the key that was current when the backup was made.',
  'insufficient-storage':
    'There is not enough free space on this device to restore this backup. Nothing in this Daybook was changed.',
  locked: 'Unlock Daybook to restore a backup.',
  expired: 'Check the backup again before restoring it.',
  failed: 'The backup could not be restored. Nothing in this Daybook was changed.',
};

export const backupProblem = (
  kind: BackupProblemKind,
  message = MESSAGES[kind],
): BackupProblem => ({
  kind,
  message,
});

/** Readable facts from the header: no key needed. */
export interface BackupInfo {
  readonly formatVersion: number;
  readonly createdAt: string;
  /** Null for format 1, which did not record it. */
  readonly appVersion: string | null;
  /** Null for format 1, which kept it inside the encrypted part. */
  readonly schemaVersion: number | null;
}

export interface BackupFile {
  readonly id: string;
  readonly bytes: Uint8Array;
}

/** A backup decrypted and checked against its own manifest, still in memory only. */
export interface OpenedBackup {
  readonly info: BackupInfo;
  readonly schemaVersion: number;
  readonly tables: DatabaseDump;
  readonly files: ReadonlyMap<string, Uint8Array>;
  /** Files that were already missing on the device the backup came from. */
  readonly missingFiles: ReadonlySet<string>;
  /**
   * True when the manifest lists every file, so a file that is neither
   * included nor listed as missing means the backup is damaged. Format 1 did
   * not list them.
   */
  readonly listsFiles: boolean;
}

interface ManifestV2 {
  readonly createdAt: string;
  readonly appVersion: string;
  readonly schemaVersion: number;
  readonly tables: Readonly<Record<string, number>>;
  readonly files: readonly {
    readonly id: string;
    readonly size: number;
    readonly sha256: string;
  }[];
  readonly missingFiles: readonly string[];
}

interface ManifestV1 {
  readonly schemaVersion: number;
  readonly createdAt: string;
  readonly tables: DatabaseDump;
}

interface TableRecord extends TableDump {
  readonly name: string;
}

export const infoOf = (header: BackupHeader): BackupInfo =>
  header.version === 1
    ? { formatVersion: 1, createdAt: header.createdAt, appVersion: null, schemaVersion: null }
    : {
        formatVersion: header.version,
        createdAt: header.createdAt,
        appVersion: header.app.version,
        schemaVersion: header.schemaVersion,
      };

/** Reads the header only. */
export const describeBackup = async (
  file: Uint8Array,
): Promise<Result<BackupInfo, BackupProblem>> => {
  try {
    const parsed = await parseBackup(file);
    const info = infoOf(parsed.header);
    if (info.schemaVersion !== null && info.schemaVersion > CURRENT_SCHEMA_VERSION) {
      return err(backupProblem('newer-schema'));
    }
    return ok(info);
  } catch (error) {
    return err(formatProblem(error));
  }
};

const formatProblem = (error: unknown): BackupProblem =>
  error instanceof BackupFormatError ? backupProblem(error.problem) : backupProblem('damaged');

class Invalid extends Error {
  constructor(readonly kind: 'damaged' | 'incomplete' | 'newer-schema') {
    super(kind);
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isSha256 = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

const isFileEntry = (value: unknown): boolean => {
  const entry = value as { id?: unknown; size?: unknown; sha256?: unknown };
  return (
    isRecord(entry) &&
    typeof entry.id === 'string' &&
    isEntityId(entry.id) &&
    typeof entry.size === 'number' &&
    Number.isInteger(entry.size) &&
    entry.size >= 0 &&
    isSha256(entry.sha256)
  );
};

const checkTable = (value: unknown): TableRecord => {
  const table = value as TableRecord;
  if (
    !isRecord(table) ||
    typeof table.name !== 'string' ||
    !Array.isArray(table.columns) ||
    table.columns.some((column) => typeof column !== 'string') ||
    !Array.isArray(table.rows) ||
    table.rows.some((row) => !Array.isArray(row) || row.length !== table.columns.length)
  ) {
    throw new Invalid('damaged');
  }
  return table;
};

const checkSchemaVersion = (version: unknown): number => {
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new Invalid('damaged');
  }
  if (version > CURRENT_SCHEMA_VERSION) throw new Invalid('newer-schema');
  return version;
};

/**
 * Decrypts the whole backup with the recovery key and checks it against
 * itself: every record authenticates, nothing is missing or extra, row
 * counts and file sizes and hashes match the manifest. Nothing is written
 * anywhere. Works without an installation: it needs only the file and the key.
 */
export const readBackup = async (
  file: Uint8Array,
  recoveryKey: string,
): Promise<Result<OpenedBackup, BackupProblem>> => {
  let parsed: ParsedBackup;
  try {
    parsed = await parseBackup(file);
  } catch (error) {
    return err(formatProblem(error));
  }
  const info = infoOf(parsed.header);
  if (info.schemaVersion !== null && info.schemaVersion > CURRENT_SCHEMA_VERSION) {
    return err(backupProblem('newer-schema'));
  }

  let key: CryptoKey;
  const header = parsed.header;
  if (header.version === 1) {
    const opened = await openRecoveryEnvelope(header.recovery, recoveryKey);
    if (!opened.ok) {
      return err(backupProblem(opened.reason === 'incorrect' ? 'wrong-key' : 'invalid-key'));
    }
    try {
      key = await opened.dataKey.deriveKey(BACKUP_KEY_PURPOSE);
    } finally {
      opened.dataKey.destroy();
    }
  } else {
    const opened = await openBackupContentKey(header.recipient, header.contentKey, recoveryKey);
    if (!opened.ok) {
      return err(
        backupProblem(
          opened.reason === 'incorrect'
            ? 'wrong-key'
            : opened.reason === 'damaged'
              ? 'damaged'
              : 'invalid-key',
        ),
      );
    }
    key = opened.key;
  }

  try {
    return ok(
      header.version === 1
        ? await readVersion1(parsed, key, info)
        : await readVersion2(parsed, key, info),
    );
  } catch (error) {
    if (error instanceof Invalid) return err(backupProblem(error.kind));
    return err(backupProblem('damaged'));
  }
};

/** The last record must be the end record, counting every record before it. */
const checkEnd = async (parsed: ParsedBackup, key: CryptoKey) => {
  const count = parsed.records.length;
  if (count < 2) throw new Invalid('incomplete');
  const last = parsed.records[count - 1]!;
  if (last.type !== RecordType.End) throw new Invalid('incomplete');
  const end = await openRecord(key, parsed, count - 1);
  if (decodeJson<{ records: number }>(end.plaintext).records !== count - 1) {
    throw new Invalid('incomplete');
  }
};

const readVersion2 = async (
  parsed: ParsedBackup,
  key: CryptoKey,
  info: BackupInfo,
): Promise<OpenedBackup> => {
  const first = await openRecord(key, parsed, 0);
  if (first.type !== RecordType.Manifest) throw new Invalid('damaged');
  const manifest = decodeJson<ManifestV2>(first.plaintext);
  if (
    !isRecord(manifest) ||
    manifest.createdAt !== info.createdAt ||
    manifest.appVersion !== info.appVersion ||
    manifest.schemaVersion !== info.schemaVersion ||
    !isRecord(manifest.tables) ||
    Object.values(manifest.tables).some((rows) => !Number.isInteger(rows) || rows < 0) ||
    !Array.isArray(manifest.files) ||
    manifest.files.some((entry) => !isFileEntry(entry)) ||
    !Array.isArray(manifest.missingFiles) ||
    manifest.missingFiles.some((id) => !isEntityId(id))
  ) {
    throw new Invalid('damaged');
  }
  const schemaVersion = checkSchemaVersion(manifest.schemaVersion);
  // The end record is checked before the rest, so a cut-off file is reported as such.
  await checkEnd(parsed, key);

  const expectedFiles = new Map(manifest.files.map((entry) => [entry.id, entry]));
  if (expectedFiles.size !== manifest.files.length) throw new Invalid('damaged');
  const tables: Record<string, TableDump> = {};
  const files = new Map<string, Uint8Array>();
  for (let index = 1; index < parsed.records.length - 1; index += 1) {
    const record = await openRecord(key, parsed, index);
    if (record.type === RecordType.Table) {
      const table = checkTable(decodeJson<unknown>(record.plaintext));
      if (tables[table.name] || manifest.tables[table.name] !== table.rows.length) {
        throw new Invalid('damaged');
      }
      tables[table.name] = { columns: table.columns, rows: table.rows };
    } else if (record.type === RecordType.File) {
      const { fileId, bytes } = readFileRecord(record.plaintext);
      const expected = expectedFiles.get(fileId);
      if (
        !expected ||
        files.has(fileId) ||
        expected.size !== bytes.length ||
        expected.sha256 !== (await sha256Hex(new Uint8Array(bytes)))
      ) {
        throw new Invalid('damaged');
      }
      files.set(fileId, bytes);
    } else {
      throw new Invalid('damaged');
    }
  }
  if (
    Object.keys(tables).length !== Object.keys(manifest.tables).length ||
    files.size !== expectedFiles.size
  ) {
    throw new Invalid('incomplete');
  }
  return {
    info,
    schemaVersion,
    tables,
    files,
    missingFiles: new Set(manifest.missingFiles),
    listsFiles: true,
  };
};

const readVersion1 = async (
  parsed: ParsedBackup,
  key: CryptoKey,
  info: BackupInfo,
): Promise<OpenedBackup> => {
  await checkEnd(parsed, key);
  const first = await openRecord(key, parsed, 0);
  if (first.type !== RecordType.Manifest) throw new Invalid('damaged');
  const manifest = decodeJson<ManifestV1>(first.plaintext);
  if (!isRecord(manifest) || !isRecord(manifest.tables)) throw new Invalid('damaged');
  const schemaVersion = checkSchemaVersion(manifest.schemaVersion);
  const tables: Record<string, TableDump> = {};
  for (const [name, table] of Object.entries(manifest.tables)) {
    const checked = checkTable({ ...(table as object), name });
    tables[name] = { columns: checked.columns, rows: checked.rows };
  }
  const files = new Map<string, Uint8Array>();
  for (let index = 1; index < parsed.records.length - 1; index += 1) {
    const record = await openRecord(key, parsed, index);
    if (record.type !== RecordType.File) throw new Invalid('damaged');
    const { fileId, bytes } = readFileRecord(record.plaintext);
    if (!isEntityId(fileId) || files.has(fileId)) throw new Invalid('damaged');
    files.set(fileId, bytes);
  }
  // Version 1 did not list missing files; any referenced file not present counts as missing.
  return {
    info: { ...info, schemaVersion },
    schemaVersion,
    tables,
    files,
    missingFiles: new Set(),
    listsFiles: false,
  };
};
