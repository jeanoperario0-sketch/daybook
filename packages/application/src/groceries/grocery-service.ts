import {
  BUDGET_MAX_MINOR,
  GROCERY_CATEGORY_MAX,
  GROCERY_ITEM_NAME_MAX,
  GROCERY_LIST_NAME_MAX,
  GROCERY_NOTES_MAX,
  GROCERY_UNIT_MAX,
  isCurrencyCode,
  parseLocalDate,
  parseQuickItem,
  QUANTITY_MAX_MILLI,
  UNIT_PRICE_MAX_MINOR,
  type Clock,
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
} from '@daybook/core';
import type { GroceryRepository } from '@daybook/repositories';
import { invalid, ModuleService, type ServiceResult } from '../service-base';

const isAmount = (value: number, max: number) =>
  Number.isSafeInteger(value) && value >= 0 && value <= max;

export const listProblem = (content: GroceryListContent): string | null => {
  const name = content.name.trim();
  if (!name) return 'Give the list a name.';
  if (name.length > GROCERY_LIST_NAME_MAX) {
    return `Keep list names under ${GROCERY_LIST_NAME_MAX} characters.`;
  }
  if (content.budgetMinor !== null && !isAmount(content.budgetMinor, BUDGET_MAX_MINOR)) {
    return 'Enter a budget of zero or more.';
  }
  if (!isCurrencyCode(content.currency)) return 'Choose a currency.';
  if (content.plannedFor !== null && !parseLocalDate(content.plannedFor)) {
    return 'Choose a valid shopping day.';
  }
  return null;
};

export const itemProblem = (content: GroceryItemContent): string | null => {
  const name = content.name.trim();
  if (!name) return 'Give the item a name.';
  if (name.length > GROCERY_ITEM_NAME_MAX) {
    return `Keep item names under ${GROCERY_ITEM_NAME_MAX} characters.`;
  }
  if (
    !Number.isSafeInteger(content.quantityMilli) ||
    content.quantityMilli < 1 ||
    content.quantityMilli > QUANTITY_MAX_MILLI
  ) {
    return 'Enter a quantity greater than zero.';
  }
  if (content.unit.trim().length > GROCERY_UNIT_MAX) {
    return `Keep the unit under ${GROCERY_UNIT_MAX} characters.`;
  }
  if (content.unitPriceMinor !== null && !isAmount(content.unitPriceMinor, UNIT_PRICE_MAX_MINOR)) {
    return 'Enter a price of zero or more.';
  }
  if (content.notes.length > GROCERY_NOTES_MAX) return 'These notes are too long to save.';
  return null;
};

/** Groceries use cases: validation, quick entry, and change notifications. */
export class GroceryService extends ModuleService {
  readonly #repository: GroceryRepository;

  constructor(repository: GroceryRepository, clock: Clock) {
    super(clock);
    this.#repository = repository;
  }

  listActive(): Promise<readonly GroceryListSummary[]> {
    return this.#repository.listActive();
  }

  listHistory(limit?: number): Promise<readonly GroceryListSummary[]> {
    return this.#repository.listHistory(limit);
  }

  listPlanned(from: LocalDate, to: LocalDate): Promise<readonly GroceryListSummary[]> {
    return this.#repository.listPlanned(from, to);
  }

  getList(id: GroceryListId): Promise<GroceryListSummary | undefined> {
    return this.#repository.getList(id);
  }

  items(listId: GroceryListId): Promise<readonly GroceryItem[]> {
    return this.#repository.items(listId);
  }

  listCategories(): Promise<readonly GroceryCategory[]> {
    return this.#repository.listCategories();
  }

  async createCategory(name: string): Promise<ServiceResult<GroceryCategory>> {
    const clean = name.replace(/\s+/g, ' ').trim();
    if (!clean) return invalid('Give the category a name.');
    if (clean.length > GROCERY_CATEGORY_MAX) {
      return invalid(`Keep category names under ${GROCERY_CATEGORY_MAX} characters.`);
    }
    return this.write(() => this.#repository.createCategory(clean, this.now()));
  }

  /** Creates the list under the caller's id. Safe to repeat. */
  async createList(
    id: GroceryListId,
    content: GroceryListContent,
  ): Promise<ServiceResult<GroceryList>> {
    const problem = listProblem(content);
    if (problem) return invalid(problem);
    return this.write(() => this.#repository.createList({ id, ...content }, this.now()));
  }

  async updateList(
    id: GroceryListId,
    expectedVersion: number,
    content: GroceryListContent,
  ): Promise<ServiceResult<GroceryList>> {
    const problem = listProblem(content);
    if (problem) return invalid(problem);
    return this.write(() => this.#repository.updateList(id, expectedVersion, content, this.now()));
  }

  async duplicateList(
    source: Pick<GroceryList, 'id' | 'name'>,
    newId: GroceryListId,
    name = `${source.name} (copy)`.slice(0, GROCERY_LIST_NAME_MAX),
  ): Promise<ServiceResult<GroceryList>> {
    if (!name.trim()) return invalid('Give the list a name.');
    if (name.trim().length > GROCERY_LIST_NAME_MAX) {
      return invalid(`Keep list names under ${GROCERY_LIST_NAME_MAX} characters.`);
    }
    return this.write(() => this.#repository.duplicateList(source.id, newId, name, this.now()));
  }

  setArchived(id: GroceryListId, archived: boolean): Promise<ServiceResult<GroceryList>> {
    return this.write(() => this.#repository.setArchived(id, archived, this.now()));
  }

  removeList(id: GroceryListId): Promise<ServiceResult<void>> {
    return this.write(() => this.#repository.removeList(id, this.now()));
  }

  restoreList(id: GroceryListId): Promise<ServiceResult<GroceryList>> {
    return this.write(() => this.#repository.restoreList(id, this.now()));
  }

  async addItem(
    id: GroceryItemId,
    listId: GroceryListId,
    content: GroceryItemContent,
  ): Promise<ServiceResult<GroceryItem>> {
    const problem = itemProblem(content);
    if (problem) return invalid(problem);
    return this.write(() => this.#repository.addItem({ id, listId, ...content }, this.now()));
  }

  /**
   * Adds an item from one line of text ("2 kg apples"). The category is the
   * one last used for an item of the same name, when there is one.
   */
  async quickAdd(
    id: GroceryItemId,
    listId: GroceryListId,
    text: string,
    categoryId: GroceryCategoryId | null = null,
  ): Promise<ServiceResult<GroceryItem>> {
    const parsed = parseQuickItem(text);
    if (!parsed) return invalid('Type an item to add.');
    let category = categoryId;
    if (category === null) {
      try {
        category = await this.#repository.suggestCategory(parsed.name);
      } catch {
        category = null;
      }
    }
    return this.addItem(id, listId, {
      ...parsed,
      categoryId: category,
      unitPriceMinor: null,
      notes: '',
    });
  }

  async updateItem(
    id: GroceryItemId,
    expectedVersion: number,
    content: GroceryItemContent,
  ): Promise<ServiceResult<GroceryItem>> {
    const problem = itemProblem(content);
    if (problem) return invalid(problem);
    return this.write(() => this.#repository.updateItem(id, expectedVersion, content, this.now()));
  }

  setPurchased(id: GroceryItemId, purchased: boolean): Promise<ServiceResult<GroceryItem>> {
    return this.write(() => this.#repository.setPurchased(id, purchased, this.now()));
  }

  removeItem(id: GroceryItemId): Promise<ServiceResult<void>> {
    return this.write(() => this.#repository.removeItem(id, this.now()));
  }

  restoreItem(id: GroceryItemId): Promise<ServiceResult<GroceryItem>> {
    return this.write(() => this.#repository.restoreItem(id, this.now()));
  }

  /** Permanently deletes lists and items removed before now. Run once per unlock. */
  async purgeRemoved(): Promise<number> {
    const purged = await this.#repository.purgeRemoved(this.now());
    if (purged > 0) this.changed();
    return purged;
  }
}
