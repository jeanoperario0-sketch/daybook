import type { Migration } from '../migration';

/*
 * Conventions for every table:
 * - `id` is a lowercase UUID v4 generated on the device (TEXT, checked by pattern).
 * - Timestamps are ISO 8601 UTC text (`created_at`, `updated_at`, `*_at`).
 * - Calendar days are `YYYY-MM-DD` text, checked with date().
 * - Booleans are INTEGER 0/1. Tables are STRICT, so types are enforced.
 * - Foreign keys are enforced (the connection turns them on and verifies it).
 * - Join tables use a composite primary key of the two UUIDs they join.
 */
const HEX = '[0-9a-f]';
const UUID_GLOB = `${HEX.repeat(8)}-${HEX.repeat(4)}-4${HEX.repeat(3)}-[89ab]${HEX.repeat(3)}-${HEX.repeat(12)}`;
const id = `id TEXT PRIMARY KEY NOT NULL CHECK (id GLOB '${UUID_GLOB}')`;
const uuidRef = (column: string, nullable = false) =>
  `${column} TEXT${nullable ? '' : ' NOT NULL'} CHECK (${column} IS NULL OR ${column} GLOB '${UUID_GLOB}')`;
const day = (column: string, nullable = false) =>
  `${column} TEXT${nullable ? '' : ' NOT NULL'} CHECK (${column} IS NULL OR date(${column}) = ${column})`;
const stamps = `created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL`;

export const initialSchema: Migration = {
  version: 1,
  description:
    'Initial schema: settings, journal, to-do, groceries, tracking, calendar, reminders, backups',
  sql: /* sql */ `
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY NOT NULL,
  description TEXT NOT NULL,
  applied_at TEXT NOT NULL
) STRICT;

-- Settings -----------------------------------------------------------------

CREATE TABLE app_settings (
  ${id},
  key TEXT NOT NULL UNIQUE,
  value TEXT NOT NULL CHECK (json_valid(value)),
  ${stamps}
) STRICT;

-- Non-secret security preferences (auto-lock timeout and the like).
-- Key material never lives in the database it protects.
CREATE TABLE security_settings (
  ${id},
  key TEXT NOT NULL UNIQUE,
  value TEXT NOT NULL CHECK (json_valid(value)),
  ${stamps}
) STRICT;

-- Journal ------------------------------------------------------------------

CREATE TABLE journal_entries (
  ${id},
  ${day('entry_date')},
  title TEXT,
  body TEXT NOT NULL DEFAULT '',
  ${stamps}
) STRICT;
CREATE INDEX journal_entries_by_date ON journal_entries (entry_date DESC, created_at DESC);

CREATE TABLE journal_tags (
  ${id},
  name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0),
  color TEXT,
  ${stamps}
) STRICT;

CREATE TABLE journal_entry_tags (
  entry_id TEXT NOT NULL REFERENCES journal_entries (id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES journal_tags (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (entry_id, tag_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX journal_entry_tags_by_tag ON journal_entry_tags (tag_id);

-- To-Do --------------------------------------------------------------------

CREATE TABLE todo_categories (
  ${id},
  name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0),
  color TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  ${stamps}
) STRICT;

CREATE TABLE todos (
  ${id},
  ${uuidRef('category_id', true)} REFERENCES todo_categories (id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  notes TEXT,
  ${day('due_date', true)},
  priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 3),
  completed_at TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  ${stamps}
) STRICT;
CREATE INDEX todos_open_by_due ON todos (due_date) WHERE completed_at IS NULL;
CREATE INDEX todos_by_category ON todos (category_id);

-- Groceries ----------------------------------------------------------------

CREATE TABLE grocery_lists (
  ${id},
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  archived_at TEXT,
  ${stamps}
) STRICT;

CREATE TABLE grocery_categories (
  ${id},
  name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  ${stamps}
) STRICT;

CREATE TABLE grocery_items (
  ${id},
  list_id TEXT NOT NULL REFERENCES grocery_lists (id) ON DELETE CASCADE,
  ${uuidRef('category_id', true)} REFERENCES grocery_categories (id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  quantity REAL CHECK (quantity IS NULL OR quantity > 0),
  unit TEXT,
  checked_at TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  ${stamps}
) STRICT;
CREATE INDEX grocery_items_by_list ON grocery_items (list_id, checked_at, sort_order);
CREATE INDEX grocery_items_by_category ON grocery_items (category_id);

-- Mood ---------------------------------------------------------------------

CREATE TABLE mood_entries (
  ${id},
  ${day('entry_date')},
  logged_at TEXT NOT NULL,
  mood INTEGER NOT NULL CHECK (mood BETWEEN 1 AND 5),
  note TEXT,
  ${stamps}
) STRICT;
CREATE INDEX mood_entries_by_date ON mood_entries (entry_date);

-- Habits -------------------------------------------------------------------

CREATE TABLE habits (
  ${id},
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description TEXT,
  frequency TEXT NOT NULL DEFAULT 'daily' CHECK (frequency IN ('daily', 'weekly')),
  target_per_period INTEGER NOT NULL DEFAULT 1 CHECK (target_per_period > 0),
  archived_at TEXT,
  ${stamps}
) STRICT;

CREATE TABLE habit_logs (
  ${id},
  habit_id TEXT NOT NULL REFERENCES habits (id) ON DELETE CASCADE,
  ${day('log_date')},
  count INTEGER NOT NULL DEFAULT 1 CHECK (count > 0),
  created_at TEXT NOT NULL,
  UNIQUE (habit_id, log_date)
) STRICT;
CREATE INDEX habit_logs_by_date ON habit_logs (log_date);

-- Goals --------------------------------------------------------------------

CREATE TABLE goals (
  ${id},
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT,
  ${day('target_date', true)},
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'abandoned')),
  completed_at TEXT,
  ${stamps}
) STRICT;
CREATE INDEX goals_by_status ON goals (status, target_date);

CREATE TABLE goal_milestones (
  ${id},
  goal_id TEXT NOT NULL REFERENCES goals (id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  ${day('due_date', true)},
  completed_at TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  ${stamps}
) STRICT;
CREATE INDEX goal_milestones_by_goal ON goal_milestones (goal_id, sort_order);

-- Attachments --------------------------------------------------------------
-- Polymorphic owner (no foreign key); owners delete their attachments in the
-- same transaction. File bytes live outside the database, encrypted.

CREATE TABLE attachments (
  ${id},
  owner_type TEXT NOT NULL CHECK (owner_type IN ('journal_entry', 'todo', 'goal', 'calendar_event')),
  ${uuidRef('owner_id')},
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  storage_ref TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX attachments_by_owner ON attachments (owner_type, owner_id);

-- Calendar and reminders ---------------------------------------------------

CREATE TABLE calendar_events (
  ${id},
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description TEXT,
  location TEXT,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  all_day INTEGER NOT NULL DEFAULT 0 CHECK (all_day IN (0, 1)),
  ${stamps},
  CHECK (ends_at >= starts_at)
) STRICT;
CREATE INDEX calendar_events_by_start ON calendar_events (starts_at);

CREATE TABLE reminders (
  ${id},
  target_type TEXT NOT NULL CHECK (target_type IN ('todo', 'habit', 'goal', 'calendar_event', 'journal')),
  ${uuidRef('target_id', true)},
  remind_at TEXT NOT NULL,
  repeat_rule TEXT,
  delivered_at TEXT,
  ${stamps}
) STRICT;
CREATE INDEX reminders_due ON reminders (remind_at) WHERE delivered_at IS NULL;

-- Backups ------------------------------------------------------------------

CREATE TABLE backup_history (
  ${id},
  kind TEXT NOT NULL CHECK (kind IN ('manual', 'automatic')),
  status TEXT NOT NULL CHECK (status IN ('succeeded', 'failed')),
  byte_size INTEGER CHECK (byte_size IS NULL OR byte_size >= 0),
  location TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX backup_history_by_date ON backup_history (created_at DESC);
`,
};
