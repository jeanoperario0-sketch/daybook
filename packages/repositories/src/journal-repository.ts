import type {
  JournalCategory,
  JournalCategoryId,
  JournalEntry,
  JournalEntryContent,
  JournalEntryId,
  JournalEntryStatus,
  JournalTag,
  JournalTagId,
  LocalDate,
  Result,
} from '@daybook/core';
import type { RepositoryError } from './repository';

export type JournalSort = 'newest' | 'oldest';

/** Every filter is optional; together they narrow the result (AND). */
export interface JournalQuery {
  /** Words to find in titles and text. Each word must match; a word also matches longer words it starts. */
  readonly text?: string;
  readonly from?: LocalDate;
  readonly to?: LocalDate;
  readonly categoryId?: JournalCategoryId;
  /** Entries carrying every one of these tags. */
  readonly tagIds?: readonly JournalTagId[];
  readonly favoritesOnly?: boolean;
  readonly status?: JournalEntryStatus;
  readonly sort?: JournalSort;
  readonly limit?: number;
  readonly offset?: number;
}

/** One entry as lists show it: no full body. */
export interface JournalEntrySummary {
  readonly id: JournalEntryId;
  readonly entryDate: LocalDate;
  readonly title: string;
  /** Plain-text opening of the body. */
  readonly excerpt: string;
  /**
   * For text searches, the matching passage. Matched words are wrapped in
   * U+0002 (start) and U+0003 (end), which never occur in typed text.
   */
  readonly snippet: string | null;
  readonly status: JournalEntryStatus;
  readonly isFavorite: boolean;
  readonly categoryId: JournalCategoryId | null;
  readonly tags: readonly JournalTag[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const SNIPPET_MARK_START = '\u0002';
export const SNIPPET_MARK_END = '\u0003';

export interface JournalPage {
  readonly entries: readonly JournalEntrySummary[];
  /** Matches across all pages. */
  readonly total: number;
}

export interface JournalStats {
  /** Saved entries (drafts excluded). */
  readonly totalEntries: number;
  readonly drafts: number;
  readonly favorites: number;
}

/** How many entries (drafts included) each day has. Days with none are absent. */
export interface JournalDayActivity {
  readonly date: LocalDate;
  readonly count: number;
}

export interface JournalEntryCreate extends JournalEntryContent {
  /** Chosen by the caller, so repeating the same create is harmless. */
  readonly id: JournalEntryId;
}

/**
 * Persistence for journal entries, tags and categories. Every write runs in
 * one transaction. Deleted entries are invisible to every read.
 */
export interface JournalRepository {
  get(id: JournalEntryId): Promise<JournalEntry | undefined>;
  /**
   * Inserts the entry. Creating an id that already exists returns the stored
   * entry unchanged, so a repeated submission never makes a duplicate.
   * Fails with `not-found` if that id was deleted.
   */
  create(entry: JournalEntryCreate, now: string): Promise<Result<JournalEntry, RepositoryError>>;
  /**
   * Replaces the content of the entry if it is still at `expectedVersion`.
   * Fails with `conflict` if it changed since, `not-found` if it is gone.
   * `createdAt` never changes; `updatedAt` becomes `now`.
   */
  update(
    id: JournalEntryId,
    expectedVersion: number,
    content: JournalEntryContent,
    now: string,
  ): Promise<Result<JournalEntry, RepositoryError>>;
  setFavorite(
    id: JournalEntryId,
    isFavorite: boolean,
    now: string,
  ): Promise<Result<JournalEntry, RepositoryError>>;
  /** Hides the entry everywhere. It can be restored until it is purged. */
  remove(id: JournalEntryId, now: string): Promise<Result<void, RepositoryError>>;
  restore(id: JournalEntryId, now: string): Promise<Result<JournalEntry, RepositoryError>>;
  /** Permanently deletes entries removed before `before`. Returns how many. */
  purgeRemoved(before: string): Promise<number>;

  search(query: JournalQuery): Promise<JournalPage>;
  stats(): Promise<JournalStats>;
  /** Saved entries per day (drafts are not counted), for days that have any. */
  activity(from: LocalDate, to: LocalDate): Promise<readonly JournalDayActivity[]>;

  /** Tags used by at least one entry, by name. */
  listTags(): Promise<readonly JournalTag[]>;
  listCategories(): Promise<readonly JournalCategory[]>;
  /** Returns the existing category when the name is taken (case-insensitive). */
  createCategory(name: string, now: string): Promise<Result<JournalCategory, RepositoryError>>;
}
