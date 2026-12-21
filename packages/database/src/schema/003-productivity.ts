import { DEFAULT_GROCERY_CATEGORIES } from '@daybook/core';
import type { Migration } from '../migration';

const HEX = '[0-9a-f]';
const UUID_GLOB = `${HEX.repeat(8)}-${HEX.repeat(4)}-4${HEX.repeat(3)}-[89ab]${HEX.repeat(3)}-${HEX.repeat(12)}`;
const uuid = (column: string, nullable = false) =>
  `${column} TEXT${nullable ? '' : ' NOT NULL'} CHECK (${column} IS NULL OR ${column} GLOB '${UUID_GLOB}')`;
const day = (column: string, nullable = false) =>
  `${column} TEXT${nullable ? '' : ' NOT NULL'} CHECK (${column} IS NULL OR date(${column}) = ${column})`;

/** A random UUID v4 generated inside SQLite, for backfilled rows. */
const SQL_UUID = `lower(
  hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' ||
  substr('89ab', 1 + abs(random()) % 4, 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))
)`;
const SQL_NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

/**
 * To-Do and Groceries (Phase 4).
 *
 * `todos` and `grocery_items` are rebuilt, because their new rules need
 * table-level CHECK constraints that ALTER TABLE cannot add: a task's status
 * agrees with its completion time, a repeat schedule is complete and has a
 * due date, and grocery quantities and prices are integers (thousandths and
 * minor units) instead of floating-point values. Existing rows are copied.
 *
 * A repeating task is one row whose due date moves forward when an
 * occurrence is done; each completion is recorded in `todo_completions`.
 * Future occurrences are computed when needed, never stored.
 */
export const productivitySchema: Migration = {
  version: 3,
  description: 'To-Do statuses, recurrence and history; grocery prices, budgets and categories',
  sql: /* sql */ `
CREATE TABLE todos_v3 (
  ${uuid('id')} PRIMARY KEY,
  ${uuid('category_id', true)} REFERENCES todo_categories (id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 200),
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 10000),
  ${day('due_date', true)},
  priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 3),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'completed', 'cancelled')),
  completed_at TEXT,
  repeat_unit TEXT CHECK (repeat_unit IS NULL OR repeat_unit IN ('day', 'week', 'month', 'year')),
  repeat_interval INTEGER CHECK (repeat_interval IS NULL OR repeat_interval BETWEEN 1 AND 365),
  ${day('repeat_anchor', true)},
  ${day('repeat_until', true)},
  sort_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((status = 'completed') = (completed_at IS NOT NULL)),
  CHECK ((repeat_unit IS NULL) = (repeat_interval IS NULL)),
  CHECK ((repeat_unit IS NULL) = (repeat_anchor IS NULL)),
  CHECK (repeat_unit IS NULL OR due_date IS NOT NULL),
  CHECK (repeat_until IS NULL OR (repeat_unit IS NOT NULL AND repeat_until >= repeat_anchor))
) STRICT;

INSERT INTO todos_v3
  (id, category_id, title, notes, due_date, priority, status, completed_at, sort_order,
   created_at, updated_at)
SELECT id, category_id, substr(title, 1, 200), substr(coalesce(notes, ''), 1, 10000), due_date,
       priority, CASE WHEN completed_at IS NULL THEN 'pending' ELSE 'completed' END, completed_at,
       sort_order, created_at, updated_at
  FROM todos;

DROP TABLE todos;
ALTER TABLE todos_v3 RENAME TO todos;

CREATE INDEX todos_open_by_due ON todos (due_date)
  WHERE deleted_at IS NULL AND status IN ('pending', 'in_progress');
CREATE INDEX todos_by_category ON todos (category_id) WHERE deleted_at IS NULL;
CREATE INDEX todos_deleted ON todos (deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE todo_completions (
  ${uuid('id')} PRIMARY KEY,
  ${uuid('todo_id')} REFERENCES todos (id) ON DELETE CASCADE,
  ${day('occurrence_date', true)},
  outcome TEXT NOT NULL CHECK (outcome IN ('completed', 'skipped')),
  ${day('completed_on')},
  completed_at TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX todo_completions_by_day ON todo_completions (completed_on DESC, completed_at DESC);
CREATE INDEX todo_completions_by_todo ON todo_completions (todo_id, completed_at DESC);

-- Tasks completed before this version keep a history entry.
INSERT INTO todo_completions (id, todo_id, occurrence_date, outcome, completed_on, completed_at, created_at)
SELECT ${SQL_UUID}, id, due_date, 'completed', substr(completed_at, 1, 10), completed_at, ${SQL_NOW}
  FROM todos WHERE completed_at IS NOT NULL;

ALTER TABLE grocery_lists ADD COLUMN budget_minor INTEGER
  CHECK (budget_minor IS NULL OR budget_minor BETWEEN 0 AND 100000000000);
ALTER TABLE grocery_lists ADD COLUMN currency TEXT NOT NULL DEFAULT 'USD'
  CHECK (length(currency) = 3 AND currency = upper(currency));
ALTER TABLE grocery_lists ADD COLUMN planned_for TEXT
  CHECK (planned_for IS NULL OR date(planned_for) = planned_for);
ALTER TABLE grocery_lists ADD COLUMN version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1);
ALTER TABLE grocery_lists ADD COLUMN deleted_at TEXT;

CREATE INDEX grocery_lists_by_state ON grocery_lists (archived_at, updated_at DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX grocery_lists_planned ON grocery_lists (planned_for)
  WHERE planned_for IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX grocery_lists_deleted ON grocery_lists (deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE grocery_items_v3 (
  ${uuid('id')} PRIMARY KEY,
  ${uuid('list_id')} REFERENCES grocery_lists (id) ON DELETE CASCADE,
  ${uuid('category_id', true)} REFERENCES grocery_categories (id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0 AND length(name) <= 120),
  quantity_milli INTEGER NOT NULL DEFAULT 1000
    CHECK (quantity_milli BETWEEN 1 AND 100000000),
  unit TEXT NOT NULL DEFAULT '' CHECK (length(unit) <= 20),
  unit_price_minor INTEGER
    CHECK (unit_price_minor IS NULL OR unit_price_minor BETWEEN 0 AND 1000000000),
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
  purchased_at TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

INSERT INTO grocery_items_v3
  (id, list_id, category_id, name, quantity_milli, unit, purchased_at, sort_order,
   created_at, updated_at)
SELECT id, list_id, category_id, substr(name, 1, 120),
       CASE WHEN quantity IS NULL THEN 1000
            ELSE min(100000000, max(1, CAST(round(quantity * 1000) AS INTEGER))) END,
       substr(coalesce(unit, ''), 1, 20), checked_at, sort_order, created_at, updated_at
  FROM grocery_items;

DROP TABLE grocery_items;
ALTER TABLE grocery_items_v3 RENAME TO grocery_items;

CREATE INDEX grocery_items_by_list ON grocery_items (list_id, sort_order) WHERE deleted_at IS NULL;
CREATE INDEX grocery_items_by_category ON grocery_items (category_id);
CREATE INDEX grocery_items_by_name ON grocery_items (name COLLATE NOCASE, updated_at DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX grocery_items_deleted ON grocery_items (deleted_at) WHERE deleted_at IS NOT NULL;

${DEFAULT_GROCERY_CATEGORIES.map(
  (category, index) =>
    `INSERT INTO grocery_categories (id, name, sort_order, created_at, updated_at)
VALUES ('${category.id}', '${category.name}', ${index}, ${SQL_NOW}, ${SQL_NOW})
ON CONFLICT (name) DO NOTHING;`,
).join('\n')}
`,
};
