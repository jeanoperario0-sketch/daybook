import type { Migration } from '../migration';

const HEX = '[0-9a-f]';
const UUID_GLOB = `${HEX.repeat(8)}-${HEX.repeat(4)}-4${HEX.repeat(3)}-[89ab]${HEX.repeat(3)}-${HEX.repeat(12)}`;
const uuid = (column: string, nullable = false) =>
  `${column} TEXT${nullable ? '' : ' NOT NULL'} CHECK (${column} IS NULL OR ${column} GLOB '${UUID_GLOB}')`;

/**
 * Photos and voice notes (Phase 6).
 *
 * `attachments` is rebuilt to hold metadata and file references only. The
 * bytes are encrypted files outside the database, stored under random ids
 * (`file_id`, and `thumbnail_id` for a photo's thumbnail); no path, original
 * file name or device location is kept. Names are display names. Rows follow
 * the soft-delete rules of the other modules. Owners stay polymorphic (no
 * foreign key): rows whose owner is gone are purged with their files.
 *
 * No earlier version wrote attachments, so the copy below normally moves
 * nothing; it keeps any well-formed row that might exist.
 */
export const mediaSchema: Migration = {
  version: 5,
  description: 'Attachment metadata for encrypted photo and voice-note files',
  sql: /* sql */ `
CREATE TABLE attachments_v5 (
  ${uuid('id')} PRIMARY KEY,
  owner_type TEXT NOT NULL CHECK (owner_type IN ('journal_entry')),
  ${uuid('owner_id')},
  kind TEXT NOT NULL CHECK (kind IN ('photo', 'audio')),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0 AND length(name) <= 120),
  mime_type TEXT NOT NULL
    CHECK (mime_type IN ('image/jpeg', 'image/png', 'audio/webm', 'audio/ogg', 'audio/mp4')),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
  ${uuid('file_id')} UNIQUE,
  ${uuid('thumbnail_id', true)} UNIQUE,
  width INTEGER CHECK (width IS NULL OR width > 0),
  height INTEGER CHECK (height IS NULL OR height > 0),
  duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((kind = 'photo') = (mime_type GLOB 'image/*')),
  CHECK (kind = 'audio' OR (width IS NOT NULL AND height IS NOT NULL AND duration_ms IS NULL)),
  CHECK (kind = 'photo' OR (thumbnail_id IS NULL AND width IS NULL AND height IS NULL)),
  CHECK (thumbnail_id IS NULL OR thumbnail_id <> file_id)
) STRICT;

INSERT INTO attachments_v5 (id, owner_type, owner_id, kind, name, mime_type, byte_size, sha256,
  file_id, width, height, created_at, updated_at)
SELECT id, owner_type, owner_id, 'photo', substr(coalesce(nullif(trim(file_name), ''), 'Photo'), 1, 120),
       mime_type, byte_size, lower(sha256), lower(storage_ref), 1, 1, created_at, created_at
  FROM attachments
 WHERE owner_type = 'journal_entry' AND mime_type IN ('image/jpeg', 'image/png') AND byte_size > 0
   AND lower(storage_ref) GLOB '${UUID_GLOB}';
INSERT INTO attachments_v5 (id, owner_type, owner_id, kind, name, mime_type, byte_size, sha256,
  file_id, created_at, updated_at)
SELECT id, owner_type, owner_id, 'audio', substr(coalesce(nullif(trim(file_name), ''), 'Voice note'), 1, 120),
       mime_type, byte_size, lower(sha256), lower(storage_ref), created_at, created_at
  FROM attachments
 WHERE owner_type = 'journal_entry' AND mime_type IN ('audio/webm', 'audio/ogg', 'audio/mp4')
   AND byte_size > 0 AND lower(storage_ref) GLOB '${UUID_GLOB}';

DROP TABLE attachments;
ALTER TABLE attachments_v5 RENAME TO attachments;
CREATE INDEX attachments_by_owner ON attachments (owner_type, owner_id, sort_order);
`,
};
