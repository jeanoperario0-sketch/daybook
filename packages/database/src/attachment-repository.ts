import {
  cleanAttachmentName,
  ok,
  type AttachmentId,
  type AttachmentKind,
  type AttachmentOwnerType,
  type Result,
  type StoredMediaType,
} from '@daybook/core';
import type {
  AttachmentRepository,
  RepositoryError,
  StoredAttachment,
} from '@daybook/repositories';
import type { DatabaseConnection, SqlExecutor, SqlValue } from './driver';
import { failure, placeholders } from './sql-helpers';

interface AttachmentRow {
  [column: string]: SqlValue;
  id: string;
  owner_type: string;
  owner_id: string;
  kind: string;
  name: string;
  mime_type: string;
  byte_size: number;
  sha256: string;
  file_id: string;
  thumbnail_id: string | null;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  sort_order: number;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

const COLUMNS = `id, owner_type, owner_id, kind, name, mime_type, byte_size, sha256, file_id,
  thumbnail_id, width, height, duration_ms, sort_order, version, deleted_at, created_at, updated_at`;

const toAttachment = (row: AttachmentRow): StoredAttachment => ({
  id: row.id as AttachmentId,
  ownerType: row.owner_type as AttachmentOwnerType,
  ownerId: row.owner_id,
  kind: row.kind as AttachmentKind,
  name: row.name,
  mimeType: row.mime_type as StoredMediaType,
  byteSize: row.byte_size,
  width: row.width,
  height: row.height,
  durationMs: row.duration_ms,
  hasThumbnail: row.thumbnail_id !== null,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  fileId: row.file_id,
  thumbnailId: row.thumbnail_id,
  sha256: row.sha256,
});

const read = async (db: SqlExecutor, id: string) =>
  (await db.query<AttachmentRow>(`SELECT ${COLUMNS} FROM attachments WHERE id = ?`, [id]))[0];

const gone = () => failure('not-found', 'This attachment no longer exists.');

/** SQL that is true when an attachment's owner row is missing, or was deleted before `?`. */
const OWNER_GONE = `(
  a.owner_type = 'journal_entry' AND NOT EXISTS (
    SELECT 1 FROM journal_entries e
     WHERE e.id = a.owner_id AND (e.deleted_at IS NULL OR e.deleted_at >= ?)
  )
)`;

/** Attachment metadata on the encrypted database. */
export const createAttachmentRepository = (
  connection: () => DatabaseConnection,
): AttachmentRepository => ({
  listForOwner: async (ownerType, ownerId) =>
    (
      await connection().query<AttachmentRow>(
        `SELECT ${COLUMNS} FROM attachments
          WHERE owner_type = ? AND owner_id = ? AND deleted_at IS NULL
          ORDER BY sort_order, created_at`,
        [ownerType, ownerId],
      )
    ).map(toAttachment),

  countForOwner: async (ownerType, ownerId) =>
    (
      await connection().query<{ count: number }>(
        `SELECT count(*) AS count FROM attachments
          WHERE owner_type = ? AND owner_id = ? AND deleted_at IS NULL`,
        [ownerType, ownerId],
      )
    )[0]?.count ?? 0,

  countsByOwner: async (ownerType, ownerIds) => {
    const counts = new Map<string, { photos: number; recordings: number }>();
    for (let start = 0; start < ownerIds.length; start += 500) {
      const batch = ownerIds.slice(start, start + 500);
      const rows = await connection().query<{
        owner_id: string;
        photos: number;
        recordings: number;
      }>(
        `SELECT owner_id, sum(kind = 'photo') AS photos, sum(kind = 'audio') AS recordings
           FROM attachments
          WHERE owner_type = ? AND deleted_at IS NULL AND owner_id IN (${placeholders(batch.length)})
          GROUP BY owner_id`,
        [ownerType, ...batch],
      );
      for (const row of rows) {
        counts.set(row.owner_id, { photos: row.photos, recordings: row.recordings });
      }
    }
    return counts;
  },

  get: async (id) => {
    const row = await read(connection(), id);
    return row && row.deleted_at === null ? toAttachment(row) : undefined;
  },

  listAll: async () =>
    (
      await connection().query<AttachmentRow>(
        `SELECT ${COLUMNS} FROM attachments WHERE deleted_at IS NULL ORDER BY created_at`,
      )
    ).map(toAttachment),

  create: (input, now) =>
    connection().transaction(async (tx): Promise<Result<StoredAttachment, RepositoryError>> => {
      const existing = await read(tx, input.id);
      if (existing) return existing.deleted_at === null ? ok(toAttachment(existing)) : gone();
      const [{ next } = { next: 0 }] = await tx.query<{ next: number }>(
        `SELECT coalesce(max(sort_order) + 1, 0) AS next FROM attachments
          WHERE owner_type = ? AND owner_id = ?`,
        [input.ownerType, input.ownerId],
      );
      await tx.execute(
        `INSERT INTO attachments (id, owner_type, owner_id, kind, name, mime_type, byte_size,
           sha256, file_id, thumbnail_id, width, height, duration_ms, sort_order, version,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          input.id,
          input.ownerType,
          input.ownerId,
          input.kind,
          cleanAttachmentName(input.name),
          input.mimeType,
          input.byteSize,
          input.sha256,
          input.fileId,
          input.thumbnailId,
          input.width,
          input.height,
          input.durationMs,
          next,
          now,
          now,
        ],
      );
      return ok(toAttachment((await read(tx, input.id))!));
    }),

  rename: (id, expectedVersion, name, now) =>
    connection().transaction(async (tx): Promise<Result<StoredAttachment, RepositoryError>> => {
      const row = await read(tx, id);
      if (!row || row.deleted_at !== null) return gone();
      if (row.version !== expectedVersion) {
        return failure('conflict', 'This attachment was changed elsewhere after you opened it.');
      }
      await tx.execute(
        `UPDATE attachments SET name = ?, version = version + 1, updated_at = ? WHERE id = ?`,
        [cleanAttachmentName(name), now, id],
      );
      return ok(toAttachment((await read(tx, id))!));
    }),

  remove: (id, now) =>
    connection().transaction(async (tx): Promise<Result<void, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE attachments SET deleted_at = ?, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NULL`,
        [now, now, id],
      );
      return changes === 0 ? gone() : ok(undefined);
    }),

  restore: (id, now) =>
    connection().transaction(async (tx): Promise<Result<StoredAttachment, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE attachments SET deleted_at = NULL, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NOT NULL`,
        [now, id],
      );
      return changes === 0 ? gone() : ok(toAttachment((await read(tx, id))!));
    }),

  removeForOwner: (ownerType, ownerId, now) =>
    connection().transaction(async (tx) => {
      const { changes } = await tx.execute(
        `UPDATE attachments SET deleted_at = ?, version = version + 1, updated_at = ?
          WHERE owner_type = ? AND owner_id = ? AND deleted_at IS NULL`,
        [now, now, ownerType, ownerId],
      );
      return changes;
    }),

  purge: (before) =>
    connection().transaction(async (tx) => {
      const rows = await tx.query<{ id: string; file_id: string; thumbnail_id: string | null }>(
        `SELECT a.id, a.file_id, a.thumbnail_id FROM attachments a
          WHERE (a.deleted_at IS NOT NULL AND a.deleted_at < ?)
             OR (a.created_at < ? AND ${OWNER_GONE})`,
        [before, before, before],
      );
      for (let start = 0; start < rows.length; start += 500) {
        const batch = rows.slice(start, start + 500);
        await tx.execute(
          `DELETE FROM attachments WHERE id IN (${placeholders(batch.length)})`,
          batch.map((row) => row.id),
        );
      }
      return rows.flatMap((row) =>
        row.thumbnail_id ? [row.file_id, row.thumbnail_id] : [row.file_id],
      );
    }),

  referencedFileIds: async () => {
    const rows = await connection().query<{ file_id: string; thumbnail_id: string | null }>(
      'SELECT file_id, thumbnail_id FROM attachments',
    );
    const ids = new Set<string>();
    for (const row of rows) {
      ids.add(row.file_id);
      if (row.thumbnail_id) ids.add(row.thumbnail_id);
    }
    return ids;
  },

  totals: async () => {
    const [row] = await connection().query<{ photos: number; recordings: number; bytes: number }>(
      `SELECT coalesce(sum(kind = 'photo'), 0) AS photos, coalesce(sum(kind = 'audio'), 0) AS recordings,
              coalesce(sum(byte_size), 0) AS bytes
         FROM attachments WHERE deleted_at IS NULL`,
    );
    return { photos: row?.photos ?? 0, recordings: row?.recordings ?? 0, bytes: row?.bytes ?? 0 };
  },
});
