import {
  createId,
  err,
  excerpt,
  normalizeTagNames,
  ok,
  type JournalCategory,
  type JournalCategoryId,
  type JournalEntry,
  type JournalEntryContent,
  type JournalEntryId,
  type JournalEntryStatus,
  type JournalTag,
  type JournalTagId,
  type LocalDate,
  type Result,
} from '@daybook/core';
import {
  RepositoryError,
  type JournalDayActivity,
  type JournalEntryCreate,
  type JournalEntrySummary,
  type JournalPage,
  type JournalQuery,
  type JournalRepository,
  type JournalStats,
} from '@daybook/repositories';
import type { DatabaseConnection, SqlExecutor, SqlValue } from './driver';

interface EntryRow {
  [column: string]: SqlValue;
  id: string;
  entry_date: string;
  title: string | null;
  body: string;
  status: string;
  is_favorite: number;
  category_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

interface SummaryRow {
  [column: string]: SqlValue;
  id: string;
  entry_date: string;
  title: string | null;
  body_start: string;
  status: string;
  is_favorite: number;
  category_id: string | null;
  created_at: string;
  updated_at: string;
}

const ENTRY_COLUMNS =
  'id, entry_date, title, body, status, is_favorite, category_id, version, created_at, updated_at';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 500;
const MAX_SEARCH_WORDS = 12;

/**
 * Turns typed words into a safe FTS5 query: each word becomes a quoted prefix
 * term, and all must match. Operators and punctuation typed by the person are
 * never passed to FTS5. Returns null when there is nothing to search for.
 */
export const toFtsQuery = (text: string): string | null => {
  const words = text
    .normalize('NFKC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, MAX_SEARCH_WORDS);
  return words.length ? words.map((word) => `"${word}"*`).join(' ') : null;
};

const titleValue = (title: string) => (title.trim() === '' ? null : title.trim());

const toEntry = (row: EntryRow, tags: readonly JournalTag[]): JournalEntry => ({
  id: row.id as JournalEntryId,
  entryDate: row.entry_date as LocalDate,
  title: row.title ?? '',
  body: row.body,
  status: row.status as JournalEntryStatus,
  isFavorite: row.is_favorite === 1,
  categoryId: (row.category_id as JournalCategoryId | null) ?? null,
  tags,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const notFound = () => err(new RepositoryError('not-found', 'This entry no longer exists.'));

async function readTags(db: SqlExecutor, entryIds: readonly string[]) {
  const byEntry = new Map<string, JournalTag[]>();
  if (entryIds.length === 0) return byEntry;
  const rows = await db.query<{ entry_id: string; id: string; name: string }>(
    `SELECT et.entry_id, t.id, t.name
       FROM journal_entry_tags et JOIN journal_tags t ON t.id = et.tag_id
      WHERE et.entry_id IN (${entryIds.map(() => '?').join(', ')})
      ORDER BY t.name COLLATE NOCASE`,
    entryIds,
  );
  for (const row of rows) {
    const tags = byEntry.get(row.entry_id) ?? [];
    tags.push({ id: row.id as JournalTagId, name: row.name });
    byEntry.set(row.entry_id, tags);
  }
  return byEntry;
}

async function readEntry(db: SqlExecutor, id: string): Promise<JournalEntry | undefined> {
  const [row] = await db.query<EntryRow>(
    `SELECT ${ENTRY_COLUMNS} FROM journal_entries WHERE id = ? AND deleted_at IS NULL`,
    [id],
  );
  if (!row) return undefined;
  const tags = await readTags(db, [id]);
  return toEntry(row, tags.get(id) ?? []);
}

async function categoryExists(db: SqlExecutor, id: JournalCategoryId | null) {
  if (id === null) return true;
  return (await db.query('SELECT 1 FROM journal_categories WHERE id = ?', [id])).length > 0;
}

async function replaceTags(
  db: SqlExecutor,
  entryId: string,
  names: readonly string[],
  now: string,
) {
  await db.execute('DELETE FROM journal_entry_tags WHERE entry_id = ?', [entryId]);
  for (const name of normalizeTagNames(names)) {
    await db.execute(
      `INSERT INTO journal_tags (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (name) DO NOTHING`,
      [createId(), name, now, now],
    );
    const [tag] = await db.query<{ id: string }>('SELECT id FROM journal_tags WHERE name = ?', [
      name,
    ]);
    await db.execute(
      'INSERT INTO journal_entry_tags (entry_id, tag_id, created_at) VALUES (?, ?, ?)',
      [entryId, tag!.id, now],
    );
  }
}

/** Why an update changed no row: the entry is gone, or someone changed it first. */
async function explainNoChange(db: SqlExecutor, id: string) {
  const [row] = await db.query<{ deleted_at: string | null }>(
    'SELECT deleted_at FROM journal_entries WHERE id = ?',
    [id],
  );
  if (!row || row.deleted_at !== null) return notFound();
  return err(
    new RepositoryError('conflict', 'This entry was changed elsewhere after you opened it.'),
  );
}

function filters(query: JournalQuery) {
  const where = ['e.deleted_at IS NULL'];
  const params: SqlValue[] = [];
  const fts = query.text ? toFtsQuery(query.text) : null;
  if (fts) {
    where.push('e.id IN (SELECT entry_id FROM journal_search WHERE journal_search MATCH ?)');
    params.push(fts);
  }
  if (query.from) {
    where.push('e.entry_date >= ?');
    params.push(query.from);
  }
  if (query.to) {
    where.push('e.entry_date <= ?');
    params.push(query.to);
  }
  if (query.categoryId) {
    where.push('e.category_id = ?');
    params.push(query.categoryId);
  }
  if (query.favoritesOnly) where.push('e.is_favorite = 1');
  if (query.status) {
    where.push('e.status = ?');
    params.push(query.status);
  }
  const tagIds = [...new Set(query.tagIds ?? [])];
  if (tagIds.length) {
    where.push(
      `e.id IN (SELECT entry_id FROM journal_entry_tags WHERE tag_id IN (${tagIds
        .map(() => '?')
        .join(', ')}) GROUP BY entry_id HAVING count(*) = ?)`,
    );
    params.push(...tagIds, tagIds.length);
  }
  return { where: where.join(' AND '), params, fts };
}

/** Journal persistence on the encrypted SQLite database (web and Android). */
export const createJournalRepository = (
  connection: () => DatabaseConnection,
): JournalRepository => ({
  get: (id) => readEntry(connection(), id),

  create: (entry: JournalEntryCreate, now) =>
    connection().transaction(async (tx): Promise<Result<JournalEntry, RepositoryError>> => {
      const [existing] = await tx.query<{ deleted_at: string | null }>(
        'SELECT deleted_at FROM journal_entries WHERE id = ?',
        [entry.id],
      );
      if (existing) {
        if (existing.deleted_at !== null) return notFound();
        return ok((await readEntry(tx, entry.id))!);
      }
      if (!(await categoryExists(tx, entry.categoryId))) {
        return err(new RepositoryError('not-found', 'That category no longer exists.'));
      }
      await tx.execute(
        `INSERT INTO journal_entries
           (id, entry_date, title, body, status, is_favorite, category_id, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          entry.id,
          entry.entryDate,
          titleValue(entry.title),
          entry.body,
          entry.status,
          entry.isFavorite ? 1 : 0,
          entry.categoryId,
          now,
          now,
        ],
      );
      await replaceTags(tx, entry.id, entry.tagNames, now);
      return ok((await readEntry(tx, entry.id))!);
    }),

  update: (id, expectedVersion, content: JournalEntryContent, now) =>
    connection().transaction(async (tx): Promise<Result<JournalEntry, RepositoryError>> => {
      if (!(await categoryExists(tx, content.categoryId))) {
        return err(new RepositoryError('not-found', 'That category no longer exists.'));
      }
      const { changes } = await tx.execute(
        `UPDATE journal_entries
            SET entry_date = ?, title = ?, body = ?, status = ?, is_favorite = ?, category_id = ?,
                version = version + 1, updated_at = ?
          WHERE id = ? AND version = ? AND deleted_at IS NULL`,
        [
          content.entryDate,
          titleValue(content.title),
          content.body,
          content.status,
          content.isFavorite ? 1 : 0,
          content.categoryId,
          now,
          id,
          expectedVersion,
        ],
      );
      if (changes === 0) return explainNoChange(tx, id);
      await replaceTags(tx, id, content.tagNames, now);
      return ok((await readEntry(tx, id))!);
    }),

  setFavorite: (id, isFavorite, now) =>
    connection().transaction(async (tx): Promise<Result<JournalEntry, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE journal_entries SET is_favorite = ?, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NULL`,
        [isFavorite ? 1 : 0, now, id],
      );
      return changes === 0 ? notFound() : ok((await readEntry(tx, id))!);
    }),

  remove: (id, now) =>
    connection().transaction(async (tx): Promise<Result<void, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE journal_entries SET deleted_at = ?, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NULL`,
        [now, now, id],
      );
      return changes === 0 ? notFound() : ok(undefined);
    }),

  restore: (id, now) =>
    connection().transaction(async (tx): Promise<Result<JournalEntry, RepositoryError>> => {
      const { changes } = await tx.execute(
        `UPDATE journal_entries SET deleted_at = NULL, version = version + 1, updated_at = ?
          WHERE id = ? AND deleted_at IS NOT NULL`,
        [now, id],
      );
      return changes === 0 ? notFound() : ok((await readEntry(tx, id))!);
    }),

  purgeRemoved: (before) =>
    connection().transaction(async (tx) => {
      const { changes } = await tx.execute(
        'DELETE FROM journal_entries WHERE deleted_at IS NOT NULL AND deleted_at < ?',
        [before],
      );
      if (changes > 0) {
        await tx.execute(
          'DELETE FROM journal_tags WHERE id NOT IN (SELECT tag_id FROM journal_entry_tags)',
        );
      }
      return changes;
    }),

  search: async (query: JournalQuery): Promise<JournalPage> => {
    const db = connection();
    const { where, params, fts } = filters(query);
    const order = query.sort === 'oldest' ? 'ASC' : 'DESC';
    const limit = Math.min(Math.max(query.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
    const offset = Math.max(query.offset ?? 0, 0);
    const rows = await db.query<SummaryRow>(
      `SELECT e.id, e.entry_date, e.title, substr(e.body, 1, 1000) AS body_start,
              e.status, e.is_favorite, e.category_id, e.created_at, e.updated_at
         FROM journal_entries e
        WHERE ${where}
        ORDER BY e.entry_date ${order}, e.created_at ${order}
        LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    // Snippets for this page in one full-text pass. A per-row subquery repeated the whole
    // match for every row (entry_id is not indexed), which grew with the number of matches.
    const snippets = new Map<string, string | null>();
    if (fts && rows.length > 0) {
      const found = await db.query<{ entry_id: string; snippet: string | null }>(
        `SELECT entry_id, snippet(journal_search, -1, char(2), char(3), '…', 14) AS snippet
           FROM journal_search
          WHERE journal_search MATCH ? AND entry_id IN (${rows.map(() => '?').join(', ')})`,
        [fts, ...rows.map((row) => row.id)],
      );
      for (const row of found) snippets.set(row.entry_id, row.snippet);
    }
    const [count] = await db.query<{ total: number }>(
      `SELECT count(*) AS total FROM journal_entries e WHERE ${where}`,
      params,
    );
    const tags = await readTags(
      db,
      rows.map((row) => row.id),
    );
    const entries = rows.map((row): JournalEntrySummary => ({
      id: row.id as JournalEntryId,
      entryDate: row.entry_date as LocalDate,
      title: row.title ?? '',
      excerpt: excerpt(row.body_start),
      snippet: fts ? (snippets.get(row.id) ?? null) : null,
      status: row.status as JournalEntryStatus,
      isFavorite: row.is_favorite === 1,
      categoryId: (row.category_id as JournalCategoryId | null) ?? null,
      tags: tags.get(row.id) ?? [],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    return { entries, total: count?.total ?? 0 };
  },

  stats: async (): Promise<JournalStats> => {
    const [row] = await connection().query<{ saved: number; drafts: number; favorites: number }>(
      `SELECT coalesce(sum(status = 'saved'), 0) AS saved,
              coalesce(sum(status = 'draft'), 0) AS drafts,
              coalesce(sum(is_favorite = 1), 0) AS favorites
         FROM journal_entries WHERE deleted_at IS NULL`,
    );
    return {
      totalEntries: row?.saved ?? 0,
      drafts: row?.drafts ?? 0,
      favorites: row?.favorites ?? 0,
    };
  },

  activity: async (from, to): Promise<readonly JournalDayActivity[]> =>
    (
      await connection().query<{ date: string; count: number }>(
        `SELECT entry_date AS date, count(*) AS count FROM journal_entries
          WHERE deleted_at IS NULL AND status = 'saved' AND entry_date BETWEEN ? AND ?
          GROUP BY entry_date ORDER BY entry_date`,
        [from, to],
      )
    ).map((row) => ({ date: row.date as LocalDate, count: row.count })),

  listTags: async () =>
    (
      await connection().query<{ id: string; name: string }>(
        `SELECT DISTINCT t.id, t.name FROM journal_tags t
           JOIN journal_entry_tags et ON et.tag_id = t.id
           JOIN journal_entries e ON e.id = et.entry_id AND e.deleted_at IS NULL
          ORDER BY t.name COLLATE NOCASE`,
      )
    ).map((row) => ({ id: row.id as JournalTagId, name: row.name })),

  listCategories: async () =>
    (
      await connection().query<{ id: string; name: string }>(
        'SELECT id, name FROM journal_categories ORDER BY sort_order, name COLLATE NOCASE',
      )
    ).map((row): JournalCategory => ({ id: row.id as JournalCategoryId, name: row.name })),

  createCategory: (name, now) =>
    connection().transaction(async (tx): Promise<Result<JournalCategory, RepositoryError>> => {
      const clean = name.replace(/\s+/g, ' ').trim();
      if (!clean) return err(new RepositoryError('conflict', 'A category needs a name.'));
      await tx.execute(
        `INSERT INTO journal_categories (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (name) DO NOTHING`,
        [createId(), clean, now, now],
      );
      const [row] = await tx.query<{ id: string; name: string }>(
        'SELECT id, name FROM journal_categories WHERE name = ?',
        [clean],
      );
      return ok({ id: row!.id as JournalCategoryId, name: row!.name });
    }),
});
