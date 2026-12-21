import type { Migration } from '../migration';

const HEX = '[0-9a-f]';
const UUID_GLOB = `${HEX.repeat(8)}-${HEX.repeat(4)}-4${HEX.repeat(3)}-[89ab]${HEX.repeat(3)}-${HEX.repeat(12)}`;

/**
 * Journal module (Phase 3): categories, favorites, drafts, optimistic
 * concurrency, soft delete and full-text search.
 *
 * Search uses an FTS5 table that keeps its own copy of title and body, keyed
 * by entry id. It is not an external-content table, because those depend on
 * rowids that VACUUM may renumber for tables with a TEXT primary key.
 * Triggers keep it in step with journal_entries inside the same transaction.
 */
export const journalSchema: Migration = {
  version: 2,
  description: 'Journal: categories, favorites, drafts, versions, soft delete, full-text search',
  sql: /* sql */ `
CREATE TABLE journal_categories (
  id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB '${UUID_GLOB}'),
  name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0),
  color TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

ALTER TABLE journal_entries ADD COLUMN category_id TEXT
  CHECK (category_id IS NULL OR category_id GLOB '${UUID_GLOB}')
  REFERENCES journal_categories (id) ON DELETE SET NULL;
ALTER TABLE journal_entries ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0
  CHECK (is_favorite IN (0, 1));
ALTER TABLE journal_entries ADD COLUMN status TEXT NOT NULL DEFAULT 'saved'
  CHECK (status IN ('draft', 'saved'));
ALTER TABLE journal_entries ADD COLUMN version INTEGER NOT NULL DEFAULT 1
  CHECK (version >= 1);
-- Set when the person deletes an entry; the row is removed for good on the next unlock.
ALTER TABLE journal_entries ADD COLUMN deleted_at TEXT;

DROP INDEX journal_entries_by_date;
CREATE INDEX journal_entries_by_date ON journal_entries (entry_date DESC, created_at DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX journal_entries_by_category ON journal_entries (category_id)
  WHERE deleted_at IS NULL;
CREATE INDEX journal_entries_favorites ON journal_entries (entry_date DESC)
  WHERE is_favorite = 1 AND deleted_at IS NULL;
CREATE INDEX journal_entries_deleted ON journal_entries (deleted_at)
  WHERE deleted_at IS NOT NULL;

CREATE VIRTUAL TABLE journal_search USING fts5(
  entry_id UNINDEXED,
  title,
  body,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER journal_entries_search_insert AFTER INSERT ON journal_entries BEGIN
  INSERT INTO journal_search (entry_id, title, body)
  VALUES (new.id, coalesce(new.title, ''), new.body);
END;

CREATE TRIGGER journal_entries_search_update AFTER UPDATE OF title, body ON journal_entries BEGIN
  DELETE FROM journal_search WHERE entry_id = old.id;
  INSERT INTO journal_search (entry_id, title, body)
  VALUES (new.id, coalesce(new.title, ''), new.body);
END;

CREATE TRIGGER journal_entries_search_delete AFTER DELETE ON journal_entries BEGIN
  DELETE FROM journal_search WHERE entry_id = old.id;
END;

INSERT INTO journal_search (entry_id, title, body)
SELECT id, coalesce(title, ''), body FROM journal_entries;
`,
};
