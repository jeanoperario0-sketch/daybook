import {
  createId,
  ok,
  type GroceryCategory,
  type GroceryCategoryId,
  type GroceryItem,
  type GroceryItemContent,
  type GroceryItemId,
  type GroceryList,
  type GroceryListContent,
  type GroceryListId,
  type GroceryListSummary,
  type LocalDate,
  type Result,
} from '@daybook/core';
import type {
  GroceryItemCreate,
  GroceryListCreate,
  GroceryRepository,
  RepositoryError,
} from '@daybook/repositories';
import type { DatabaseConnection, SqlExecutor, SqlValue } from './driver';
import { clampLimit, cleanName, failure } from './sql-helpers';

interface ListRow {
  [column: string]: SqlValue;
  id: string;
  name: string;
  budget_minor: number | null;
  currency: string;
  planned_for: string | null;
  archived_at: string | null;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface SummaryRow extends ListRow {
  item_count: number;
  purchased_count: number;
  estimated_minor: number;
  purchased_minor: number;
  unpriced_count: number;
}

interface ItemRow {
  [column: string]: SqlValue;
  id: string;
  list_id: string;
  category_id: string | null;
  name: string;
  quantity_milli: number;
  unit: string;
  unit_price_minor: number | null;
  notes: string;
  purchased_at: string | null;
  sort_order: number;
  version: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

const LIST_COLUMNS = `l.id, l.name, l.budget_minor, l.currency, l.planned_for, l.archived_at,
  l.version, l.deleted_at, l.created_at, l.updated_at`;

const ITEM_COLUMNS = `i.id, i.list_id, i.category_id, i.name, i.quantity_milli, i.unit,
  i.unit_price_minor, i.notes, i.purchased_at, i.sort_order, i.version, i.deleted_at,
  i.created_at, i.updated_at`;

/**
 * Line total in integer minor units, rounded half up; the same rule as
 * `lineTotal` in core. SQLite integer division truncates, and the values are
 * never negative, so adding half the scale first rounds half up.
 */
const LINE_TOTAL = '((i.quantity_milli * i.unit_price_minor + 500) / 1000)';

const SUMMARY_SELECT = `SELECT ${LIST_COLUMNS},
    count(i.id) AS item_count,
    coalesce(sum(i.purchased_at IS NOT NULL), 0) AS purchased_count,
    coalesce(sum(${LINE_TOTAL}), 0) AS estimated_minor,
    coalesce(sum(CASE WHEN i.purchased_at IS NOT NULL THEN ${LINE_TOTAL} END), 0) AS purchased_minor,
    coalesce(sum(i.id IS NOT NULL AND i.unit_price_minor IS NULL), 0) AS unpriced_count,
    max(l.updated_at, coalesce(max(i.updated_at), '')) AS last_activity
  FROM grocery_lists l
  LEFT JOIN grocery_items i ON i.list_id = l.id AND i.deleted_at IS NULL`;

const toList = (row: ListRow): GroceryList => ({
  id: row.id as GroceryListId,
  name: row.name,
  budgetMinor: row.budget_minor,
  currency: row.currency,
  plannedFor: (row.planned_for as LocalDate | null) ?? null,
  archivedAt: row.archived_at,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toSummary = (row: SummaryRow): GroceryListSummary => ({
  ...toList(row),
  itemCount: row.item_count,
  purchasedCount: row.purchased_count,
  estimatedMinor: row.estimated_minor,
  purchasedMinor: row.purchased_minor,
  remainingMinor: row.estimated_minor - row.purchased_minor,
  unpricedCount: row.unpriced_count,
});

const toItem = (row: ItemRow): GroceryItem => ({
  id: row.id as GroceryItemId,
  listId: row.list_id as GroceryListId,
  categoryId: (row.category_id as GroceryCategoryId | null) ?? null,
  name: row.name,
  quantityMilli: row.quantity_milli,
  unit: row.unit,
  unitPriceMinor: row.unit_price_minor,
  notes: row.notes,
  purchasedAt: row.purchased_at,
  sortOrder: row.sort_order,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const listNotFound = () => failure('not-found', 'This list no longer exists.');
const itemNotFound = () => failure('not-found', 'This item no longer exists.');
const categoryMissing = () => failure('not-found', 'That category no longer exists.');

async function readListRow(db: SqlExecutor, id: string) {
  const [row] = await db.query<ListRow>(
    `SELECT ${LIST_COLUMNS} FROM grocery_lists l WHERE l.id = ?`,
    [id],
  );
  return row;
}

async function readList(db: SqlExecutor, id: string): Promise<GroceryList | undefined> {
  const row = await readListRow(db, id);
  return row && row.deleted_at === null ? toList(row) : undefined;
}

async function readItemRow(db: SqlExecutor, id: string) {
  const [row] = await db.query<ItemRow>(
    `SELECT ${ITEM_COLUMNS} FROM grocery_items i WHERE i.id = ?`,
    [id],
  );
  return row;
}

async function readItem(db: SqlExecutor, id: string): Promise<GroceryItem | undefined> {
  const row = await readItemRow(db, id);
  return row && row.deleted_at === null ? toItem(row) : undefined;
}

async function categoryExists(db: SqlExecutor, id: GroceryCategoryId | null) {
  if (id === null) return true;
  return (await db.query('SELECT 1 FROM grocery_categories WHERE id = ?', [id])).length > 0;
}

async function summaries(db: SqlExecutor, where: string, order: string, params: SqlValue[]) {
  const rows = await db.query<SummaryRow>(
    `${SUMMARY_SELECT} WHERE l.deleted_at IS NULL AND ${where} GROUP BY l.id ORDER BY ${order}`,
    params,
  );
  return rows.map(toSummary);
}

const listValues = (content: GroceryListContent): SqlValue[] => [
  cleanName(content.name),
  content.budgetMinor,
  content.currency,
  content.plannedFor,
];

const itemValues = (content: GroceryItemContent): SqlValue[] => [
  content.categoryId,
  cleanName(content.name),
  content.quantityMilli,
  content.unit.trim(),
  content.unitPriceMinor,
  content.notes,
];

async function insertItem(
  db: SqlExecutor,
  id: string,
  listId: string,
  content: GroceryItemContent,
  purchasedAt: string | null,
  now: string,
) {
  await db.execute(
    `INSERT INTO grocery_items (id, list_id, category_id, name, quantity_milli, unit,
       unit_price_minor, notes, purchased_at, sort_order, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?,
       (SELECT coalesce(max(sort_order), 0) + 1 FROM grocery_items WHERE list_id = ?), 1, ?, ?)`,
    [id, listId, ...itemValues(content), purchasedAt, listId, now, now],
  );
}

/** Shopping lists on the encrypted SQLite database (web and Android). */
export const createGroceryRepository = (
  connection: () => DatabaseConnection,
): GroceryRepository => ({
  listActive: () =>
    summaries(connection(), 'l.archived_at IS NULL', 'last_activity DESC, l.created_at DESC', []),

  listHistory: (limit) =>
    summaries(connection(), 'l.archived_at IS NOT NULL', 'l.archived_at DESC LIMIT ?', [
      clampLimit(limit, 100),
    ]),

  listPlanned: (from, to) =>
    summaries(connection(), 'l.planned_for BETWEEN ? AND ?', 'l.planned_for, l.created_at', [
      from,
      to,
    ]),

  getList: async (id) => (await summaries(connection(), 'l.id = ?', 'l.id', [id]))[0],

  items: async (listId) => {
    const rows = await connection().query<ItemRow>(
      `SELECT ${ITEM_COLUMNS} FROM grocery_items i
        WHERE i.list_id = ? AND i.deleted_at IS NULL ORDER BY i.sort_order, i.created_at`,
      [listId],
    );
    return rows.map(toItem);
  },

  createList: (list: GroceryListCreate, now) =>
    connection().transaction(async (tx): Promise<Result<GroceryList, RepositoryError>> => {
      const existing = await readListRow(tx, list.id);
      if (existing) return existing.deleted_at === null ? ok(toList(existing)) : listNotFound();
      await tx.execute(
        `INSERT INTO grocery_lists (id, name, budget_minor, currency, planned_for, version,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
        [list.id, ...listValues(list), now, now],
      );
      return ok((await readList(tx, list.id))!);
    }),

  updateList: (id, expectedVersion, content, now) =>
    connection().transaction(async (tx): Promise<Result<GroceryList, RepositoryError>> => {
      const row = await readListRow(tx, id);
      if (!row || row.deleted_at !== null) return listNotFound();
      if (row.version !== expectedVersion) {
        return failure('conflict', 'This list was changed elsewhere after you opened it.');
      }
      await tx.execute(
        `UPDATE grocery_lists SET name = ?, budget_minor = ?, currency = ?, planned_for = ?,
                version = version + 1, updated_at = ?
          WHERE id = ? AND version = ?`,
        [...listValues(content), now, id, expectedVersion],
      );
      return ok((await readList(tx, id))!);
    }),

  duplicateList: (sourceId, newId, name, now) =>
    connection().transaction(async (tx): Promise<Result<GroceryList, RepositoryError>> => {
      const existing = await readListRow(tx, newId);
      if (existing) return existing.deleted_at === null ? ok(toList(existing)) : listNotFound();
      const source = await readList(tx, sourceId);
      if (!source) return listNotFound();
      await tx.execute(
        `INSERT INTO grocery_lists (id, name, budget_minor, currency, planned_for, version,
           created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, 1, ?, ?)`,
        [newId, cleanName(name), source.budgetMinor, source.currency, now, now],
      );
      const items = await tx.query<ItemRow>(
        `SELECT ${ITEM_COLUMNS} FROM grocery_items i
          WHERE i.list_id = ? AND i.deleted_at IS NULL ORDER BY i.sort_order, i.created_at`,
        [sourceId],
      );
      for (const item of items) {
        await insertItem(tx, createId(), newId, toItem(item), null, now);
      }
      return ok((await readList(tx, newId))!);
    }),

  setArchived: (id, archived, now) =>
    connection().transaction(async (tx): Promise<Result<GroceryList, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE grocery_lists
            SET archived_at = CASE WHEN ? THEN coalesce(archived_at, ?) ELSE NULL END,
                version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NULL`,
        [archived ? 1 : 0, now, now, id],
      );
      return changes === 0 ? listNotFound() : ok((await readList(tx, id))!);
    }),

  removeList: (id, now) =>
    connection().transaction(async (tx): Promise<Result<void, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE grocery_lists SET deleted_at = ?, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NULL`,
        [now, now, id],
      );
      return changes === 0 ? listNotFound() : ok(undefined);
    }),

  restoreList: (id, now) =>
    connection().transaction(async (tx): Promise<Result<GroceryList, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE grocery_lists SET deleted_at = NULL, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NOT NULL`,
        [now, id],
      );
      return changes === 0 ? listNotFound() : ok((await readList(tx, id))!);
    }),

  addItem: (item: GroceryItemCreate, now) =>
    connection().transaction(async (tx): Promise<Result<GroceryItem, RepositoryError>> => {
      const existing = await readItemRow(tx, item.id);
      if (existing) return existing.deleted_at === null ? ok(toItem(existing)) : itemNotFound();
      if (!(await readList(tx, item.listId))) return listNotFound();
      if (!(await categoryExists(tx, item.categoryId))) return categoryMissing();
      await insertItem(tx, item.id, item.listId, item, null, now);
      return ok((await readItem(tx, item.id))!);
    }),

  updateItem: (id, expectedVersion, content, now) =>
    connection().transaction(async (tx): Promise<Result<GroceryItem, RepositoryError>> => {
      const row = await readItemRow(tx, id);
      if (!row || row.deleted_at !== null) return itemNotFound();
      if (row.version !== expectedVersion) {
        return failure('conflict', 'This item was changed elsewhere after you opened it.');
      }
      if (!(await categoryExists(tx, content.categoryId))) return categoryMissing();
      await tx.execute(
        `UPDATE grocery_items SET category_id = ?, name = ?, quantity_milli = ?, unit = ?,
                unit_price_minor = ?, notes = ?, version = version + 1, updated_at = ?
          WHERE id = ? AND version = ?`,
        [...itemValues(content), now, id, expectedVersion],
      );
      return ok((await readItem(tx, id))!);
    }),

  setPurchased: (id, purchased, now) =>
    connection().transaction(async (tx): Promise<Result<GroceryItem, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE grocery_items
            SET purchased_at = CASE WHEN ? THEN coalesce(purchased_at, ?) ELSE NULL END,
                version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NULL`,
        [purchased ? 1 : 0, now, now, id],
      );
      return changes === 0 ? itemNotFound() : ok((await readItem(tx, id))!);
    }),

  removeItem: (id, now) =>
    connection().transaction(async (tx): Promise<Result<void, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE grocery_items SET deleted_at = ?, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NULL`,
        [now, now, id],
      );
      return changes === 0 ? itemNotFound() : ok(undefined);
    }),

  restoreItem: (id, now) =>
    connection().transaction(async (tx): Promise<Result<GroceryItem, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE grocery_items SET deleted_at = NULL, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NOT NULL
            AND list_id IN (SELECT id FROM grocery_lists WHERE deleted_at IS NULL)`,
        [now, id],
      );
      return changes === 0 ? itemNotFound() : ok((await readItem(tx, id))!);
    }),

  purgeRemoved: (before) =>
    connection().transaction(async (tx) => {
      const items = await tx.execute(
        'DELETE FROM grocery_items WHERE deleted_at IS NOT NULL AND deleted_at < ?',
        [before],
      );
      // Deleting a list removes its items too (ON DELETE CASCADE).
      const lists = await tx.execute(
        'DELETE FROM grocery_lists WHERE deleted_at IS NOT NULL AND deleted_at < ?',
        [before],
      );
      return items.changes + lists.changes;
    }),

  listCategories: async () => {
    const rows = await connection().query<{ id: string; name: string; sort_order: number }>(
      'SELECT id, name, sort_order FROM grocery_categories ORDER BY sort_order, name COLLATE NOCASE',
    );
    return rows.map((row): GroceryCategory => ({
      id: row.id as GroceryCategoryId,
      name: row.name,
      sortOrder: row.sort_order,
    }));
  },

  createCategory: (name, now) =>
    connection().transaction(async (tx): Promise<Result<GroceryCategory, RepositoryError>> => {
      const clean = cleanName(name);
      if (!clean) return failure('conflict', 'A category needs a name.');
      await tx.execute(
        `INSERT INTO grocery_categories (id, name, sort_order, created_at, updated_at)
         VALUES (?, ?, (SELECT coalesce(max(sort_order), 0) + 1 FROM grocery_categories), ?, ?)
         ON CONFLICT (name) DO NOTHING`,
        [createId(), clean, now, now],
      );
      const [row] = await tx.query<{ id: string; name: string; sort_order: number }>(
        'SELECT id, name, sort_order FROM grocery_categories WHERE name = ?',
        [clean],
      );
      return ok({ id: row!.id as GroceryCategoryId, name: row!.name, sortOrder: row!.sort_order });
    }),

  suggestCategory: async (name) => {
    const [row] = await connection().query<{ category_id: string }>(
      `SELECT category_id FROM grocery_items
        WHERE name = ? COLLATE NOCASE AND category_id IS NOT NULL AND deleted_at IS NULL
        ORDER BY updated_at DESC LIMIT 1`,
      [cleanName(name)],
    );
    return (row?.category_id as GroceryCategoryId | undefined) ?? null;
  },
});
