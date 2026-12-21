import type { EntityId } from './id';
import type { LocalDate } from './local-date';
import { lineTotal, parseQuantity, QUANTITY_SCALE, type MinorUnits } from './money';

export type GroceryListId = EntityId<'grocery-list'>;
export type GroceryItemId = EntityId<'grocery-item'>;
export type GroceryCategoryId = EntityId<'grocery-category'>;

export const GROCERY_LIST_NAME_MAX = 80;
export const GROCERY_ITEM_NAME_MAX = 120;
export const GROCERY_UNIT_MAX = 20;
export const GROCERY_NOTES_MAX = 2_000;
export const GROCERY_CATEGORY_MAX = 40;

/** Categories every Daybook starts with. The ids are fixed so the schema can seed them. */
export const DEFAULT_GROCERY_CATEGORIES: readonly { id: GroceryCategoryId; name: string }[] = [
  { id: '6f0d1a3e-1c2b-4f6a-9d1e-0a0000000001', name: 'Fruits and Vegetables' },
  { id: '6f0d1a3e-1c2b-4f6a-9d1e-0a0000000002', name: 'Meat and Seafood' },
  { id: '6f0d1a3e-1c2b-4f6a-9d1e-0a0000000003', name: 'Dairy and Eggs' },
  { id: '6f0d1a3e-1c2b-4f6a-9d1e-0a0000000004', name: 'Snacks and Beverages' },
  { id: '6f0d1a3e-1c2b-4f6a-9d1e-0a0000000005', name: 'Household Supplies' },
  { id: '6f0d1a3e-1c2b-4f6a-9d1e-0a0000000006', name: 'Personal Care' },
  { id: '6f0d1a3e-1c2b-4f6a-9d1e-0a0000000007', name: 'Other' },
] as { id: GroceryCategoryId; name: string }[];

export interface GroceryCategory {
  readonly id: GroceryCategoryId;
  readonly name: string;
  readonly sortOrder: number;
}

/** What the person edits on a list. */
export interface GroceryListContent {
  readonly name: string;
  /** Spending limit in minor units, or null for none. */
  readonly budgetMinor: MinorUnits | null;
  /** ISO 4217 code, for example "USD". */
  readonly currency: string;
  /** Day the person plans to shop; shown in the calendar. */
  readonly plannedFor: LocalDate | null;
}

export interface GroceryList extends GroceryListContent {
  readonly id: GroceryListId;
  /** Set when the list is done and moved to shopping history. */
  readonly archivedAt: string | null;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface GroceryTotals {
  readonly itemCount: number;
  readonly purchasedCount: number;
  /** All items with a price. */
  readonly estimatedMinor: MinorUnits;
  /** Purchased items with a price. */
  readonly purchasedMinor: MinorUnits;
  /** Items still to buy, with a price. */
  readonly remainingMinor: MinorUnits;
  /** Items with no price, so the estimate leaves them out. */
  readonly unpricedCount: number;
}

export interface GroceryListSummary extends GroceryList, GroceryTotals {}

export interface GroceryItemContent {
  readonly name: string;
  readonly categoryId: GroceryCategoryId | null;
  /** Thousandths: 1500 is 1.5. */
  readonly quantityMilli: number;
  readonly unit: string;
  readonly unitPriceMinor: MinorUnits | null;
  readonly notes: string;
}

export interface GroceryItem extends GroceryItemContent {
  readonly id: GroceryItemId;
  readonly listId: GroceryListId;
  readonly purchasedAt: string | null;
  readonly sortOrder: number;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Totals for a set of items, all in integer minor units. */
export const groceryTotals = (
  items: readonly Pick<GroceryItem, 'quantityMilli' | 'unitPriceMinor' | 'purchasedAt'>[],
): GroceryTotals => {
  let estimatedMinor = 0;
  let purchasedMinor = 0;
  let purchasedCount = 0;
  let unpricedCount = 0;
  for (const item of items) {
    const purchased = item.purchasedAt !== null;
    if (purchased) purchasedCount += 1;
    if (item.unitPriceMinor === null) {
      unpricedCount += 1;
      continue;
    }
    const total = lineTotal(item.quantityMilli, item.unitPriceMinor);
    estimatedMinor += total;
    if (purchased) purchasedMinor += total;
  }
  return {
    itemCount: items.length,
    purchasedCount,
    estimatedMinor,
    purchasedMinor,
    remainingMinor: estimatedMinor - purchasedMinor,
    unpricedCount,
  };
};

const UNITS = new Set([
  'g',
  'kg',
  'mg',
  'lb',
  'lbs',
  'oz',
  'l',
  'ml',
  'cl',
  'dl',
  'gal',
  'qt',
  'pt',
  'cup',
  'cups',
  'tsp',
  'tbsp',
  'pc',
  'pcs',
  'piece',
  'pieces',
  'pack',
  'packs',
  'packet',
  'packets',
  'box',
  'boxes',
  'bag',
  'bags',
  'bottle',
  'bottles',
  'can',
  'cans',
  'jar',
  'jars',
  'bunch',
  'bunches',
  'dozen',
  'loaf',
  'loaves',
  'roll',
  'rolls',
  'tray',
  'trays',
  'carton',
  'cartons',
  'head',
  'heads',
  'slice',
  'slices',
]);

export interface QuickItem {
  readonly name: string;
  readonly quantityMilli: number;
  readonly unit: string;
}

/**
 * Reads a quick entry such as "2 kg apples", "1.5l milk", "eggs x12" or
 * "bread". A leading or trailing number is the quantity, a known unit after
 * it is the unit, and the rest is the name. Returns null for blank text.
 */
export const parseQuickItem = (text: string): QuickItem | null => {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  const leading = /^(\d+(?:[.,]\d+)?)\s*([a-zA-Z]+)?\s+(.+)$/.exec(clean);
  if (leading) {
    const [, amount, maybeUnit, rest] = leading as unknown as [
      string,
      string,
      string | undefined,
      string,
    ];
    const quantity = parseQuantity(amount);
    if (quantity !== undefined) {
      if (maybeUnit && UNITS.has(maybeUnit.toLowerCase())) {
        return { name: rest, quantityMilli: quantity, unit: maybeUnit.toLowerCase() };
      }
      if (!maybeUnit) return { name: rest, quantityMilli: quantity, unit: '' };
      return { name: `${maybeUnit} ${rest}`, quantityMilli: quantity, unit: '' };
    }
  }
  const trailing = /^(.+?)\s*[x×]\s*(\d+(?:[.,]\d+)?)$/i.exec(clean);
  if (trailing) {
    const quantity = parseQuantity(trailing[2]!);
    if (quantity !== undefined) return { name: trailing[1]!, quantityMilli: quantity, unit: '' };
  }
  return { name: clean, quantityMilli: QUANTITY_SCALE, unit: '' };
};
