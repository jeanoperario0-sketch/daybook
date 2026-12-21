import type {
  GroceryCategory,
  GroceryCategoryId,
  GroceryItem,
  GroceryItemContent,
  GroceryItemId,
  GroceryList,
  GroceryListContent,
  GroceryListId,
  GroceryListSummary,
  LocalDate,
  Result,
} from '@daybook/core';
import type { RepositoryError } from './repository';

export interface GroceryListCreate extends GroceryListContent {
  readonly id: GroceryListId;
}

export interface GroceryItemCreate extends GroceryItemContent {
  readonly id: GroceryItemId;
  readonly listId: GroceryListId;
}

/**
 * Shopping lists and their items on the encrypted database. Money is integer
 * minor units throughout. Archived lists are the shopping history.
 */
export interface GroceryRepository {
  /** Active lists (not archived), most recently changed first, with totals. */
  listActive(): Promise<readonly GroceryListSummary[]>;
  /** Archived lists, most recently archived first, with totals. */
  listHistory(limit?: number): Promise<readonly GroceryListSummary[]>;
  /** Lists planned for a day in the range, archived or not. */
  listPlanned(from: LocalDate, to: LocalDate): Promise<readonly GroceryListSummary[]>;
  getList(id: GroceryListId): Promise<GroceryListSummary | undefined>;
  items(listId: GroceryListId): Promise<readonly GroceryItem[]>;

  /** Idempotent on the list id. */
  createList(list: GroceryListCreate, now: string): Promise<Result<GroceryList, RepositoryError>>;
  updateList(
    id: GroceryListId,
    expectedVersion: number,
    content: GroceryListContent,
    now: string,
  ): Promise<Result<GroceryList, RepositoryError>>;
  /**
   * Copies a list and its items, all marked as not purchased, under a new id.
   * Idempotent on the new id.
   */
  duplicateList(
    sourceId: GroceryListId,
    newId: GroceryListId,
    name: string,
    now: string,
  ): Promise<Result<GroceryList, RepositoryError>>;
  /** Moves the list to shopping history (true) or back to active lists (false). */
  setArchived(
    id: GroceryListId,
    archived: boolean,
    now: string,
  ): Promise<Result<GroceryList, RepositoryError>>;
  removeList(id: GroceryListId, now: string): Promise<Result<void, RepositoryError>>;
  restoreList(id: GroceryListId, now: string): Promise<Result<GroceryList, RepositoryError>>;

  /** Idempotent on the item id. New items go to the end of the list. */
  addItem(item: GroceryItemCreate, now: string): Promise<Result<GroceryItem, RepositoryError>>;
  updateItem(
    id: GroceryItemId,
    expectedVersion: number,
    content: GroceryItemContent,
    now: string,
  ): Promise<Result<GroceryItem, RepositoryError>>;
  /** Marks an item purchased (stamping the time) or not purchased. Repeating it is harmless. */
  setPurchased(
    id: GroceryItemId,
    purchased: boolean,
    now: string,
  ): Promise<Result<GroceryItem, RepositoryError>>;
  removeItem(id: GroceryItemId, now: string): Promise<Result<void, RepositoryError>>;
  restoreItem(id: GroceryItemId, now: string): Promise<Result<GroceryItem, RepositoryError>>;

  /** Permanently deletes lists and items removed before `before`. Returns how many rows. */
  purgeRemoved(before: string): Promise<number>;

  listCategories(): Promise<readonly GroceryCategory[]>;
  createCategory(name: string, now: string): Promise<Result<GroceryCategory, RepositoryError>>;
  /** The category last used for an item with this name (any list), if any. */
  suggestCategory(name: string): Promise<GroceryCategoryId | null>;
}
