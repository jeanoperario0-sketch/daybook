import type { Migration } from '../migration';

const HEX = '[0-9a-f]';
const UUID_GLOB = `${HEX.repeat(8)}-${HEX.repeat(4)}-4${HEX.repeat(3)}-[89ab]${HEX.repeat(3)}-${HEX.repeat(12)}`;
const uuid = (column: string, nullable = false) =>
  `${column} TEXT${nullable ? '' : ' NOT NULL'} CHECK (${column} IS NULL OR ${column} GLOB '${UUID_GLOB}')`;
const day = (column: string, nullable = false) =>
  `${column} TEXT${nullable ? '' : ' NOT NULL'} CHECK (${column} IS NULL OR date(${column}) = ${column})`;
const time = (column: string) =>
  `${column} TEXT CHECK (${column} IS NULL OR (${column} GLOB '[0-2][0-9]:[0-5][0-9]' AND ${column} < '24:00'))`;
const stamps = `version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL`;

/** A random UUID v4 generated inside SQLite, for backfilled rows. */
const SQL_UUID = `lower(
  hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' ||
  substr('89ab', 1 + abs(random()) % 4, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))
)`;

/**
 * Calendar events, mood, habits and goals (Phase 5).
 *
 * The four Phase 1 tables are rebuilt for rules that need table-level CHECK
 * constraints, and existing rows are copied:
 * - `mood_entries`: one primary mood per day (a partial unique index that
 *   ignores deleted rows). Older extra rows for a day become
 *   `mood_observations` of the latest one.
 * - `habits`: a schedule (chosen weekdays, times per week, or every N days)
 *   and a start date. `habit_logs` keeps one row per habit and local day.
 * - `goals`: measurable (start, target and latest value in thousandths) or
 *   milestone-based; `goal_updates` keeps every recorded value. Abandoned
 *   goals become archived.
 * - `calendar_events`: local dates and wall-clock times instead of
 *   timestamps, so events do not move between days across time zones.
 *
 * A child table is rebuilt with its parent, and the old child is dropped
 * before the old parent, so dropping a parent never cascades into rows that
 * are being kept. Renaming a new table updates references to it.
 */
export const trackingSchema: Migration = {
  version: 4,
  description: 'Calendar events, one mood per day, habit schedules, goal measures and history',
  sql: /* sql */ `
-- Mood ---------------------------------------------------------------------

CREATE TABLE mood_entries_v4 (
  ${uuid('id')} PRIMARY KEY,
  ${day('entry_date')},
  mood INTEGER NOT NULL CHECK (mood BETWEEN 1 AND 5),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  ${stamps}
) STRICT;

INSERT INTO mood_entries_v4 (id, entry_date, mood, note, created_at, updated_at)
SELECT m.id, m.entry_date, m.mood, coalesce(m.note, ''), m.created_at, m.updated_at
  FROM mood_entries m
 WHERE NOT EXISTS (
   SELECT 1 FROM mood_entries o
    WHERE o.entry_date = m.entry_date
      AND (o.logged_at > m.logged_at OR (o.logged_at = m.logged_at AND o.id > m.id)));

CREATE TABLE mood_observations (
  ${uuid('id')} PRIMARY KEY,
  ${uuid('entry_id')} REFERENCES mood_entries_v4 (id) ON DELETE CASCADE,
  observed_at TEXT NOT NULL,
  mood INTEGER CHECK (mood IS NULL OR mood BETWEEN 1 AND 5),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  created_at TEXT NOT NULL
) STRICT;

INSERT INTO mood_observations (id, entry_id, observed_at, mood, note, created_at)
SELECT ${SQL_UUID}, p.id, m.logged_at, m.mood, coalesce(m.note, ''), m.created_at
  FROM mood_entries m JOIN mood_entries_v4 p ON p.entry_date = m.entry_date
 WHERE m.id <> p.id;

DROP TABLE mood_entries;
ALTER TABLE mood_entries_v4 RENAME TO mood_entries;
CREATE UNIQUE INDEX mood_entries_one_per_day ON mood_entries (entry_date) WHERE deleted_at IS NULL;
CREATE INDEX mood_observations_by_entry ON mood_observations (entry_id, observed_at);

-- Habits -------------------------------------------------------------------

CREATE TABLE habits_v4 (
  ${uuid('id')} PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0 AND length(name) <= 80),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  schedule_kind TEXT NOT NULL CHECK (schedule_kind IN ('days', 'per-week', 'interval')),
  weekdays INTEGER CHECK (weekdays IS NULL OR weekdays BETWEEN 1 AND 127),
  times_per_week INTEGER CHECK (times_per_week IS NULL OR times_per_week BETWEEN 1 AND 7),
  interval_days INTEGER CHECK (interval_days IS NULL OR interval_days BETWEEN 1 AND 365),
  ${day('start_date')},
  archived_at TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  ${stamps},
  CHECK ((schedule_kind = 'days') = (weekdays IS NOT NULL)),
  CHECK ((schedule_kind = 'per-week') = (times_per_week IS NOT NULL)),
  CHECK ((schedule_kind = 'interval') = (interval_days IS NOT NULL))
) STRICT;

INSERT INTO habits_v4 (id, name, description, schedule_kind, weekdays, times_per_week,
  start_date, archived_at, created_at, updated_at)
SELECT h.id, h.name, coalesce(h.description, ''),
       CASE h.frequency WHEN 'weekly' THEN 'per-week' ELSE 'days' END,
       CASE h.frequency WHEN 'weekly' THEN NULL ELSE 127 END,
       CASE h.frequency WHEN 'weekly' THEN min(h.target_per_period, 7) END,
       min(date(h.created_at),
           coalesce((SELECT min(l.log_date) FROM habit_logs l WHERE l.habit_id = h.id),
                    date(h.created_at))),
       h.archived_at, h.created_at, h.updated_at
  FROM habits h;

CREATE TABLE habit_logs_v4 (
  ${uuid('id')} PRIMARY KEY,
  ${uuid('habit_id')} REFERENCES habits_v4 (id) ON DELETE CASCADE,
  ${day('log_date')},
  created_at TEXT NOT NULL,
  UNIQUE (habit_id, log_date)
) STRICT;

INSERT INTO habit_logs_v4 (id, habit_id, log_date, created_at)
SELECT id, habit_id, log_date, created_at FROM habit_logs;

DROP TABLE habit_logs;
DROP TABLE habits;
ALTER TABLE habits_v4 RENAME TO habits;
ALTER TABLE habit_logs_v4 RENAME TO habit_logs;
CREATE INDEX habits_by_state ON habits (archived_at, sort_order);
CREATE INDEX habit_logs_by_date ON habit_logs (log_date);

-- Goals --------------------------------------------------------------------

CREATE TABLE goals_v4 (
  ${uuid('id')} PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 120),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  kind TEXT NOT NULL CHECK (kind IN ('measurable', 'milestones')),
  ${day('start_date')},
  ${day('target_date', true)},
  unit TEXT CHECK (unit IS NULL OR length(unit) <= 20),
  start_milli INTEGER CHECK (start_milli IS NULL OR start_milli >= 0),
  target_milli INTEGER CHECK (target_milli IS NULL OR target_milli >= 0),
  current_milli INTEGER CHECK (current_milli IS NULL OR current_milli >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed')),
  completed_at TEXT,
  archived_at TEXT,
  ${stamps},
  CHECK ((kind = 'measurable') = (start_milli IS NOT NULL)),
  CHECK ((kind = 'measurable') = (target_milli IS NOT NULL)),
  CHECK (kind = 'measurable' OR (unit IS NULL AND current_milli IS NULL)),
  CHECK (start_milli IS NULL OR start_milli <> target_milli),
  CHECK ((status = 'completed') = (completed_at IS NOT NULL)),
  CHECK (target_date IS NULL OR target_date >= start_date)
) STRICT;

INSERT INTO goals_v4 (id, title, description, kind, start_date, target_date, status,
  completed_at, archived_at, created_at, updated_at)
SELECT id, title, coalesce(description, ''), 'milestones',
       CASE WHEN target_date IS NOT NULL AND target_date < date(created_at)
            THEN target_date ELSE date(created_at) END,
       target_date,
       CASE status WHEN 'completed' THEN 'completed' ELSE 'active' END,
       CASE status WHEN 'completed' THEN coalesce(completed_at, updated_at) END,
       CASE status WHEN 'abandoned' THEN updated_at END,
       created_at, updated_at
  FROM goals;

CREATE TABLE goal_milestones_v4 (
  ${uuid('id')} PRIMARY KEY,
  ${uuid('goal_id')} REFERENCES goals_v4 (id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 120),
  ${day('due_date', true)},
  completed_at TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

INSERT INTO goal_milestones_v4 (id, goal_id, title, due_date, completed_at, sort_order,
  created_at, updated_at)
SELECT id, goal_id, title, due_date, completed_at, sort_order, created_at, updated_at
  FROM goal_milestones;

CREATE TABLE goal_updates (
  ${uuid('id')} PRIMARY KEY,
  ${uuid('goal_id')} REFERENCES goals_v4 (id) ON DELETE CASCADE,
  ${day('recorded_on')},
  value_milli INTEGER NOT NULL CHECK (value_milli >= 0),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  created_at TEXT NOT NULL
) STRICT;

DROP TABLE goal_milestones;
DROP TABLE goals;
ALTER TABLE goals_v4 RENAME TO goals;
ALTER TABLE goal_milestones_v4 RENAME TO goal_milestones;
CREATE INDEX goals_by_state ON goals (archived_at, status, target_date);
CREATE INDEX goal_milestones_by_goal ON goal_milestones (goal_id, sort_order);
CREATE INDEX goal_milestones_open_by_due ON goal_milestones (due_date) WHERE completed_at IS NULL;
CREATE INDEX goal_updates_by_goal ON goal_updates (goal_id, recorded_on, created_at);

-- Calendar events ------------------------------------------------------------

CREATE TABLE calendar_events_v4 (
  ${uuid('id')} PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 120),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  location TEXT NOT NULL DEFAULT '' CHECK (length(location) <= 200),
  all_day INTEGER NOT NULL DEFAULT 0 CHECK (all_day IN (0, 1)),
  ${day('start_date')},
  ${time('start_time')},
  ${day('end_date')},
  ${time('end_time')},
  ${stamps},
  CHECK ((all_day = 1) = (start_time IS NULL)),
  CHECK ((all_day = 1) = (end_time IS NULL)),
  CHECK (end_date || 'T' || coalesce(end_time, '') >= start_date || 'T' || coalesce(start_time, ''))
) STRICT;

INSERT INTO calendar_events_v4 (id, title, description, location, all_day, start_date,
  start_time, end_date, end_time, created_at, updated_at)
SELECT id, title, coalesce(description, ''), coalesce(location, ''), all_day,
       date(starts_at), CASE all_day WHEN 1 THEN NULL ELSE strftime('%H:%M', starts_at) END,
       date(ends_at), CASE all_day WHEN 1 THEN NULL ELSE strftime('%H:%M', ends_at) END,
       created_at, updated_at
  FROM calendar_events;

DROP TABLE calendar_events;
ALTER TABLE calendar_events_v4 RENAME TO calendar_events;
CREATE INDEX calendar_events_by_dates ON calendar_events (start_date, end_date);
`,
};
