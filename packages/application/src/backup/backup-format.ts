import type { BackupRecipient, RecoveryEnvelope, SealedContentKey } from '@daybook/security';
import {
  DecryptionError,
  fromBase64,
  isBackupRecipient,
  isSealedContentKey,
  randomBytes,
  sha256Hex,
  toBase64,
  utf8,
} from '@daybook/security';

/**
 * The backup file (format version 2).
 *
 * ```
 * "DAYBOOK-BACKUP\n"                          15 bytes
 * header length                               4 bytes, big-endian
 * header (JSON, readable)                     format, version, createdAt, app name and version,
 *                                             schema version, recipient, sealed content key
 * records, each: [type: 1 byte][length: 4 bytes][nonce: 12 bytes][AES-256-GCM ciphertext]
 *   1 manifest  JSON: times, versions, rows per table, every file's id, size and SHA-256,
 *               files that were missing on the device
 *   4 table     JSON: one table's columns and rows
 *   2 file      36-byte file id, then the file's plain bytes
 *   3 end       JSON: number of records before it
 * ```
 *
 * Records are encrypted with a random content key made for this backup
 * alone and sealed to the recovery key's recipient (see
 * `@daybook/security` backup keys): it is unrelated to the database key.
 * Each record's additional data binds the header's digest, the record's
 * position and its type, so a record cannot be moved, swapped between
 * backups or cut off, and the header cannot be edited, without the restore
 * noticing. The header holds no personal data.
 *
 * Version 1 (Phase 6) carried the data key wrapped by the recovery key and
 * one manifest record with every table; it can still be read.
 */

const MAGIC = utf8('DAYBOOK-BACKUP\n');
const IV_BYTES = 12;
const FORMAT = 'daybook-backup';
const HEADER_LIMIT = 64 * 1024;
export const BACKUP_FORMAT_VERSION = 2;
export const BACKUP_EXTENSION = '.daybook';
export const BACKUP_MIME_TYPE = 'application/octet-stream';

export const RecordType = { Manifest: 1, File: 2, End: 3, Table: 4 } as const;
export type RecordType = (typeof RecordType)[keyof typeof RecordType];

export interface BackupHeaderV1 {
  readonly format: typeof FORMAT;
  readonly version: 1;
  readonly createdAt: string;
  readonly recovery: RecoveryEnvelope;
}

export interface BackupHeaderV2 {
  readonly format: typeof FORMAT;
  readonly version: 2;
  readonly createdAt: string;
  readonly app: { readonly name: 'Daybook'; readonly version: string };
  readonly schemaVersion: number;
  readonly recipient: BackupRecipient;
  readonly contentKey: SealedContentKey;
}

export type BackupHeader = BackupHeaderV1 | BackupHeaderV2;

export interface ParsedBackup {
  readonly header: BackupHeader;
  readonly headerDigest: string;
  readonly records: readonly { readonly type: number; readonly sealed: Uint8Array }[];
}

export type BackupFormatProblem = 'not-backup' | 'damaged' | 'newer-format';

export class BackupFormatError extends Error {
  constructor(readonly problem: BackupFormatProblem) {
    super(
      problem === 'not-backup'
        ? 'This is not a Daybook backup.'
        : problem === 'newer-format'
          ? 'This backup was made by a newer version of Daybook. Update Daybook, then restore it.'
          : 'This backup is damaged and cannot be restored.',
    );
    this.name = 'BackupFormatError';
  }
}

const recordContext = (version: number, digest: string, index: number, type: number) =>
  utf8(`daybook/backup/v${version}/${digest}/${index}/${type}`);

const writeU32 = (target: Uint8Array, offset: number, value: number) => {
  new DataView(target.buffer, target.byteOffset, target.byteLength).setUint32(offset, value);
};

/** Builds a version 2 backup file from plain records, encrypting each one. */
export const writeBackup = async (
  key: CryptoKey,
  header: Omit<BackupHeaderV2, 'format' | 'version'>,
  records: readonly { type: RecordType; plaintext: Uint8Array }[],
): Promise<Uint8Array> => {
  const headerBytes = utf8(
    JSON.stringify({ format: FORMAT, version: BACKUP_FORMAT_VERSION, ...header }),
  );
  const digest = await sha256Hex(headerBytes);
  const all = [
    ...records,
    { type: RecordType.End, plaintext: utf8(JSON.stringify({ records: records.length })) },
  ];
  const parts: Uint8Array[] = [MAGIC, new Uint8Array(4), headerBytes];
  writeU32(parts[1]!, 0, headerBytes.length);
  for (const [index, record] of all.entries()) {
    const iv = randomBytes(IV_BYTES);
    const ciphertext = new Uint8Array(
      await globalThis.crypto.subtle.encrypt(
        {
          name: 'AES-GCM',
          iv,
          additionalData: recordContext(BACKUP_FORMAT_VERSION, digest, index, record.type),
        },
        key,
        new Uint8Array(record.plaintext),
      ),
    );
    const prefix = new Uint8Array(5);
    prefix[0] = record.type;
    writeU32(prefix, 1, IV_BYTES + ciphertext.length);
    parts.push(prefix, iv, ciphertext);
  }
  const file = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    file.set(part, offset);
    offset += part.length;
  }
  return file;
};

const isEnvelope = (value: unknown): value is RecoveryEnvelope => {
  const envelope = value as RecoveryEnvelope | null;
  return (
    typeof envelope === 'object' &&
    envelope !== null &&
    typeof envelope.salt === 'string' &&
    typeof envelope.wrappedKey?.iv === 'string' &&
    typeof envelope.wrappedKey?.ciphertext === 'string'
  );
};

const isTime = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value));

/** Checks the header's shape for its version. Throws BackupFormatError. */
const checkHeader = (header: unknown): BackupHeader => {
  const value = header as Partial<Omit<BackupHeaderV2, 'version'>> &
    Partial<Omit<BackupHeaderV1, 'version'>> & { version?: unknown };
  if (typeof value !== 'object' || value === null || value.format !== FORMAT) {
    throw new BackupFormatError('not-backup');
  }
  if (typeof value.version !== 'number' || !Number.isInteger(value.version)) {
    throw new BackupFormatError('damaged');
  }
  if (value.version > BACKUP_FORMAT_VERSION) throw new BackupFormatError('newer-format');
  if (!isTime(value.createdAt)) throw new BackupFormatError('damaged');
  if (value.version === 1) {
    if (!isEnvelope(value.recovery)) throw new BackupFormatError('damaged');
    return value as BackupHeaderV1;
  }
  if (
    value.version !== 2 ||
    value.app?.name !== 'Daybook' ||
    typeof value.app.version !== 'string' ||
    typeof value.schemaVersion !== 'number' ||
    !Number.isInteger(value.schemaVersion) ||
    value.schemaVersion < 1 ||
    !isBackupRecipient(value.recipient) ||
    !isSealedContentKey(value.contentKey)
  ) {
    throw new BackupFormatError('damaged');
  }
  return value as BackupHeaderV2;
};

/** Reads the file's structure without decrypting anything. */
export const parseBackup = async (file: Uint8Array): Promise<ParsedBackup> => {
  if (file.length < MAGIC.length + 4 || !MAGIC.every((byte, index) => file[index] === byte)) {
    throw new BackupFormatError('not-backup');
  }
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const headerLength = view.getUint32(MAGIC.length);
  const headerStart = MAGIC.length + 4;
  if (headerLength > HEADER_LIMIT || headerStart + headerLength > file.length) {
    throw new BackupFormatError('damaged');
  }
  const headerBytes = file.slice(headerStart, headerStart + headerLength);
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(headerBytes));
  } catch {
    throw new BackupFormatError('damaged');
  }
  const header = checkHeader(raw);
  const records: { type: number; sealed: Uint8Array }[] = [];
  let offset = headerStart + headerLength;
  while (offset < file.length) {
    if (offset + 5 > file.length) throw new BackupFormatError('damaged');
    const type = file[offset]!;
    const length = view.getUint32(offset + 1);
    if (length < IV_BYTES + 16 || offset + 5 + length > file.length) {
      throw new BackupFormatError('damaged');
    }
    records.push({ type, sealed: file.subarray(offset + 5, offset + 5 + length) });
    offset += 5 + length;
  }
  return { header, headerDigest: await sha256Hex(headerBytes), records };
};

/** Decrypts one record. Throws `DecryptionError` when the key is wrong or the record was altered. */
export const openRecord = async (
  key: CryptoKey,
  backup: ParsedBackup,
  index: number,
): Promise<{ type: number; plaintext: Uint8Array }> => {
  const record = backup.records[index];
  if (!record) throw new BackupFormatError('damaged');
  try {
    const plaintext = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: record.sealed.slice(0, IV_BYTES),
        additionalData: recordContext(
          backup.header.version,
          backup.headerDigest,
          index,
          record.type,
        ),
      },
      key,
      record.sealed.slice(IV_BYTES),
    );
    return { type: record.type, plaintext: new Uint8Array(plaintext) };
  } catch {
    throw new DecryptionError();
  }
};

/** JSON with binary values as `{ $base64 }`. */
export const encodeJson = (value: unknown): Uint8Array =>
  utf8(
    JSON.stringify(value, (_key, item: unknown) =>
      item instanceof Uint8Array ? { $base64: toBase64(item) } : item,
    ),
  );

export const decodeJson = <T>(bytes: Uint8Array): T =>
  JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes), (_key, item: unknown) =>
    item !== null &&
    typeof item === 'object' &&
    Object.keys(item).length === 1 &&
    typeof (item as { $base64?: unknown }).$base64 === 'string'
      ? fromBase64((item as { $base64: string }).$base64)
      : item,
  ) as T;

const FILE_ID_BYTES = 36;

export const fileRecord = (fileId: string, bytes: Uint8Array): Uint8Array => {
  const record = new Uint8Array(FILE_ID_BYTES + bytes.length);
  record.set(utf8(fileId), 0);
  record.set(bytes, FILE_ID_BYTES);
  return record;
};

export const readFileRecord = (plaintext: Uint8Array): { fileId: string; bytes: Uint8Array } => {
  if (plaintext.length < FILE_ID_BYTES) throw new BackupFormatError('damaged');
  return {
    fileId: new TextDecoder().decode(plaintext.subarray(0, FILE_ID_BYTES)),
    bytes: plaintext.slice(FILE_ID_BYTES),
  };
};
