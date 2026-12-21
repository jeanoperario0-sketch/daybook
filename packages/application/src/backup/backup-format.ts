import type { RecoveryEnvelope } from '@daybook/security';
import {
  DecryptionError,
  fromBase64,
  randomBytes,
  sha256Hex,
  toBase64,
  utf8,
} from '@daybook/security';

/**
 * The backup file.
 *
 * ```
 * "DAYBOOK-BACKUP\n"                          15 bytes
 * header length                               4 bytes, big-endian
 * header (JSON)                               format, version, createdAt, recovery envelope
 * records, each: [type: 1 byte][length: 4 bytes][nonce: 12 bytes][AES-GCM ciphertext]
 *   1 manifest  JSON: schema version, every backed-up table
 *   2 file      36-byte file id, then the file's plain bytes
 *   3 end       JSON: number of records before it
 * ```
 *
 * Every record is encrypted with the backup key, which is derived from the
 * data key; the header carries the data key wrapped by the recovery key, so
 * only the recovery key opens a backup. Each record's additional data binds
 * the header's digest, the record's position and its type: a record cannot be
 * moved, swapped between backups or cut off without the restore noticing.
 */

const MAGIC = utf8('DAYBOOK-BACKUP\n');
const IV_BYTES = 12;
const FORMAT = 'daybook-backup';
export const BACKUP_VERSION = 1;
export const BACKUP_EXTENSION = '.daybook';
export const BACKUP_MIME_TYPE = 'application/octet-stream';

export const RecordType = { Manifest: 1, File: 2, End: 3 } as const;
export type RecordType = (typeof RecordType)[keyof typeof RecordType];

export interface BackupHeader {
  readonly format: typeof FORMAT;
  readonly version: number;
  readonly createdAt: string;
  readonly recovery: RecoveryEnvelope;
}

export interface ParsedBackup {
  readonly header: BackupHeader;
  readonly headerDigest: string;
  readonly records: readonly { readonly type: number; readonly sealed: Uint8Array }[];
}

export class BackupFormatError extends Error {
  constructor(message = 'This is not a Daybook backup, or the file is damaged.') {
    super(message);
    this.name = 'BackupFormatError';
  }
}

const recordContext = (digest: string, index: number, type: number) =>
  utf8(`daybook/backup/v1/${digest}/${index}/${type}`);

const writeU32 = (target: Uint8Array, offset: number, value: number) => {
  new DataView(target.buffer, target.byteOffset, target.byteLength).setUint32(offset, value);
};

/** Builds a backup file from plain records, encrypting each one. */
export const writeBackup = async (
  key: CryptoKey,
  header: Omit<BackupHeader, 'format' | 'version'>,
  records: readonly { type: RecordType; plaintext: Uint8Array }[],
): Promise<Uint8Array> => {
  const headerBytes = utf8(JSON.stringify({ format: FORMAT, version: BACKUP_VERSION, ...header }));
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
        { name: 'AES-GCM', iv, additionalData: recordContext(digest, index, record.type) },
        key,
        new Uint8Array(record.plaintext),
      ),
    );
    const prefix = new Uint8Array(5);
    prefix[0] = record.type;
    writeU32(prefix, 1, IV_BYTES + ciphertext.length);
    parts.push(prefix, iv, ciphertext);
  }
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const file = new Uint8Array(total);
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

/** Reads the file's structure without decrypting anything. */
export const parseBackup = async (file: Uint8Array): Promise<ParsedBackup> => {
  if (file.length < MAGIC.length + 4 || !MAGIC.every((byte, index) => file[index] === byte)) {
    throw new BackupFormatError('This is not a Daybook backup.');
  }
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const headerLength = view.getUint32(MAGIC.length);
  const headerStart = MAGIC.length + 4;
  if (headerLength > 64 * 1024 || headerStart + headerLength > file.length) {
    throw new BackupFormatError();
  }
  const headerBytes = file.slice(headerStart, headerStart + headerLength);
  let header: BackupHeader;
  try {
    header = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(headerBytes),
    ) as BackupHeader;
  } catch {
    throw new BackupFormatError();
  }
  if (
    header?.format !== FORMAT ||
    typeof header.createdAt !== 'string' ||
    !isEnvelope(header.recovery)
  ) {
    throw new BackupFormatError();
  }
  if (header.version !== BACKUP_VERSION) {
    throw new BackupFormatError('This backup was made by a newer version of Daybook.');
  }
  const records: { type: number; sealed: Uint8Array }[] = [];
  let offset = headerStart + headerLength;
  while (offset < file.length) {
    if (offset + 5 > file.length) throw new BackupFormatError();
    const type = file[offset]!;
    const length = view.getUint32(offset + 1);
    if (length < IV_BYTES + 16 || offset + 5 + length > file.length) throw new BackupFormatError();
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
  if (!record) throw new BackupFormatError();
  try {
    const plaintext = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: record.sealed.slice(0, IV_BYTES),
        additionalData: recordContext(backup.headerDigest, index, record.type),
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
  if (plaintext.length < FILE_ID_BYTES) throw new BackupFormatError();
  return {
    fileId: new TextDecoder().decode(plaintext.subarray(0, FILE_ID_BYTES)),
    bytes: plaintext.slice(FILE_ID_BYTES),
  };
};
