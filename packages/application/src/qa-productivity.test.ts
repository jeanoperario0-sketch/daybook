import {
  BUDGET_MAX_MINOR,
  createId,
  groceryTotals,
  QUANTITY_MAX_MILLI,
  UNIT_PRICE_MAX_MINOR,
  type GroceryCategoryId,
  type GroceryItemContent,
  type GroceryItemId,
  type GroceryListContent,
  type GroceryListId,
  type LocalDate,
  type TaskCategoryId,
  type TaskContent,
  type TaskId,
  type TaskPriority,
} from '@daybook/core';
import { describe, expect, it } from 'vitest';
import type { ApplicationServices } from './services';
import { createTestDevice, resultValue } from './testing';

// QA coverage for task management and grocery shopping, through the services
// on the real encrypted database. The device day is 2026-12-21.

const day = (value: string) => value as LocalDate;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const listContent = (overrides: Partial<GroceryListContent> = {}): GroceryListContent => ({
  name: 'Weekly shop',
  budgetMinor: 5000,
  currency: 'USD',
  plannedFor: null,
  ...overrides,
});

const itemContent = (overrides: Partial<GroceryItemContent> = {}): GroceryItemContent => ({
  name: 'Coffee',
  categoryId: null,
  quantityMilli: 1000,
  unit: '',
  unitPriceMinor: null,
  notes: '',
  ...overrides,
});

const task = (overrides: Partial<TaskContent> = {}): TaskContent => ({
  title: 'Water the plants',
  notes: '',
  categoryId: null,
  priority: 0,
  dueDate: null,
  repeat: null,
  ...overrides,
});

const newList = async (
  services: ApplicationServices,
  overrides: Partial<GroceryListContent> = {},
) =>
  resultValue(
    await services.groceries.createList(
      createId<'grocery-list'>() as GroceryListId,
      listContent(overrides),
    ),
  );

const newItem = async (
  services: ApplicationServices,
  listId: GroceryListId,
  overrides: Partial<GroceryItemContent> = {},
) =>
  resultValue(
    await services.groceries.addItem(
      createId<'grocery-item'>() as GroceryItemId,
      listId,
      itemContent(overrides),
    ),
  );

const newTask = async (services: ApplicationServices, overrides: Partial<TaskContent> = {}) =>
  resultValue(await services.todos.create(createId<'task'>() as TaskId, task(overrides)));

const errorOf = (result: { ok: boolean; error?: { kind: string; message: string } }) =>
  result.ok ? null : result.error;

describe('QA: grocery lists', () => {
  it('creates idempotently, renames with versions and refuses stale writes', async () => {
    const { services } = await createTestDevice();
    const id = createId<'grocery-list'>() as GroceryListId;
    const created = resultValue(await services.groceries.createList(id, listContent()));
    expect(created).toMatchObject({ name: 'Weekly shop', version: 1, archivedAt: null });

    // A repeated create (a double tap) returns the stored list and changes nothing.
    const again = resultValue(
      await services.groceries.createList(id, listContent({ name: 'Something else' })),
    );
    expect(again).toMatchObject({ name: 'Weekly shop', version: 1 });

    const renamed = resultValue(
      await services.groceries.updateList(id, 1, listContent({ name: '  Party   food ' })),
    );
    expect(renamed).toMatchObject({ name: 'Party food', version: 2 });

    const stale = await services.groceries.updateList(id, 1, listContent({ name: 'Lost edit' }));
    expect(errorOf(stale)).toMatchObject({ kind: 'conflict' });
    expect((await services.groceries.getList(id))?.name).toBe('Party food');

    const missing = await services.groceries.updateList(
      createId<'grocery-list'>() as GroceryListId,
      1,
      listContent(),
    );
    expect(errorOf(missing)).toMatchObject({ kind: 'not-found' });
  });

  it('refuses invalid list input with a message and saves nothing', async () => {
    const { services } = await createTestDevice();
    const id = createId<'grocery-list'>() as GroceryListId;
    const cases: [Partial<GroceryListContent>, RegExp][] = [
      [{ name: '' }, /name/],
      [{ name: 'x'.repeat(81) }, /under 80/],
      [{ budgetMinor: BUDGET_MAX_MINOR + 1 }, /budget/],
      [{ budgetMinor: Number.NaN }, /budget/],
      [{ currency: '' }, /currency/],
      [{ currency: 'US' }, /currency/],
      [{ plannedFor: day('2026-02-30') }, /shopping day/],
      [{ plannedFor: day('tomorrow') }, /shopping day/],
    ];
    for (const [overrides, message] of cases) {
      const result = await services.groceries.createList(id, listContent(overrides));
      expect(errorOf(result)).toMatchObject({
        kind: 'invalid',
        message: expect.stringMatching(message),
      });
    }
    expect(await services.groceries.listActive()).toEqual([]);
    expect(services.groceries.getRevision()).toBe(0);

    // The edges are allowed: an 80-character name, a zero budget, no budget.
    const edge = await services.groceries.createList(
      id,
      listContent({ name: 'x'.repeat(80), budgetMinor: 0 }),
    );
    expect(edge.ok).toBe(true);
    const none = await newList(services, { budgetMinor: null, currency: 'JPY' });
    expect(none).toMatchObject({ budgetMinor: null, currency: 'JPY' });
  });

  it('archives into shopping history and back, most recently archived first', async () => {
    const { services, advance } = await createTestDevice();
    const first = await newList(services, { name: 'First trip' });
    const second = await newList(services, { name: 'Second trip' });

    resultValue(await services.groceries.setArchived(first.id, true));
    advance(HOUR);
    const archived = resultValue(await services.groceries.setArchived(second.id, true));
    expect(archived.archivedAt).toBe(
      new Date(Date.parse('2026-12-21T09:00:00') + HOUR).toISOString(),
    );

    // Archiving again keeps the first archive time.
    advance(HOUR);
    const repeat = resultValue(await services.groceries.setArchived(second.id, true));
    expect(repeat.archivedAt).toBe(archived.archivedAt);

    expect(await services.groceries.listActive()).toEqual([]);
    expect((await services.groceries.listHistory()).map((l) => l.name)).toEqual([
      'Second trip',
      'First trip',
    ]);
    expect(await services.groceries.listHistory(1)).toHaveLength(1);

    const back = resultValue(await services.groceries.setArchived(first.id, false));
    expect(back.archivedAt).toBeNull();
    expect((await services.groceries.listActive()).map((l) => l.name)).toEqual(['First trip']);
  });

  it('deletes a list with its items, restores it whole, and purges on the next unlock', async () => {
    const { services, advance, restart } = await createTestDevice();
    const list = await newList(services);
    const milk = await newItem(services, list.id, { name: 'Milk', unitPriceMinor: 120 });
    await newItem(services, list.id, { name: 'Bread', unitPriceMinor: 300 });

    resultValue(await services.groceries.removeList(list.id));
    expect(await services.groceries.getList(list.id)).toBeUndefined();
    expect(await services.groceries.listActive()).toEqual([]);
    // Writes to a deleted list are refused.
    expect(errorOf(await services.groceries.removeList(list.id))).toMatchObject({
      kind: 'not-found',
    });
    expect(errorOf(await services.groceries.updateList(list.id, 1, listContent()))).toMatchObject({
      kind: 'not-found',
    });
    expect(errorOf(await services.groceries.setArchived(list.id, true))).toMatchObject({
      kind: 'not-found',
    });
    const late = await services.groceries.addItem(createId(), list.id, itemContent());
    expect(errorOf(late)).toMatchObject({ kind: 'not-found' });
    const quick = await services.groceries.quickAdd(createId(), list.id, '2 apples');
    expect(errorOf(quick)).toMatchObject({ kind: 'not-found' });
    // An item of a deleted list cannot be brought back on its own.
    resultValue(await services.groceries.removeItem(milk.id));
    expect(errorOf(await services.groceries.restoreItem(milk.id))).toMatchObject({
      kind: 'not-found',
    });

    // Undo brings the list back with the items it had.
    const restored = resultValue(await services.groceries.restoreList(list.id));
    expect(restored.name).toBe('Weekly shop');
    expect((await services.groceries.items(list.id)).map((i) => i.name)).toEqual(['Bread']);
    expect(errorOf(await services.groceries.restoreList(list.id))).toMatchObject({
      kind: 'not-found',
    });

    // Deleted again and left past the next unlock, it is gone for good.
    resultValue(await services.groceries.removeList(list.id));
    advance(HOUR);
    const next = await restart(services);
    expect(await next.groceries.getList(list.id)).toBeUndefined();
    expect(await next.groceries.items(list.id)).toEqual([]);
    expect(errorOf(await next.groceries.restoreList(list.id))).toMatchObject({ kind: 'not-found' });
  });

  it('duplicates a list for a new trip with every item to buy again', async () => {
    const { services } = await createTestDevice();
    const list = await newList(services, { plannedFor: day('2026-12-24') });
    const coffee = await newItem(services, list.id, { unitPriceMinor: 899, quantityMilli: 2000 });
    await newItem(services, list.id, { name: 'Tea' });
    resultValue(await services.groceries.setPurchased(coffee.id, true));

    const copyId = createId<'grocery-list'>() as GroceryListId;
    const copy = resultValue(await services.groceries.duplicateList(list, copyId));
    expect(copy).toMatchObject({
      name: 'Weekly shop (copy)',
      budgetMinor: 5000,
      currency: 'USD',
      plannedFor: null,
    });
    const items = await services.groceries.items(copyId);
    expect(items.map((i) => [i.name, i.purchasedAt, i.unitPriceMinor])).toEqual([
      ['Coffee', null, 899],
      ['Tea', null, null],
    ]);
    // Repeating the same duplicate makes nothing new.
    resultValue(await services.groceries.duplicateList(list, copyId));
    expect(await services.groceries.items(copyId)).toHaveLength(2);
    expect(await services.groceries.listActive()).toHaveLength(2);

    const blank = await services.groceries.duplicateList(list, createId(), '   ');
    expect(errorOf(blank)).toMatchObject({ kind: 'invalid' });
  });

  it('refuses a duplicate name longer than a list name may be', async () => {
    const { services } = await createTestDevice();
    const list = await newList(services);
    const id = createId<'grocery-list'>() as GroceryListId;
    const long = await services.groceries.duplicateList(list, id, 'y'.repeat(200));
    expect(errorOf(long)).toMatchObject({ kind: 'invalid', message: /under 80/ });
    expect(await services.groceries.getList(id)).toBeUndefined();
  });

  it('shows planned lists in a date range, archived or not', async () => {
    const { services } = await createTestDevice();
    const eve = await newList(services, { name: 'Eve', plannedFor: day('2026-12-24') });
    await newList(services, { name: 'Later', plannedFor: day('2027-01-10') });
    await newList(services, { name: 'Unplanned' });
    resultValue(await services.groceries.setArchived(eve.id, true));
    const planned = await services.groceries.listPlanned(day('2026-12-21'), day('2026-12-31'));
    expect(planned.map((l) => l.name)).toEqual(['Eve']);
  });
});

describe('QA: grocery items and totals', () => {
  it('adds, edits, checks and unchecks items, keeping their order', async () => {
    const { services, advance } = await createTestDevice();
    const list = await newList(services);
    const a = await newItem(services, list.id, { name: 'Apples' });
    const b = await newItem(services, list.id, { name: 'Bread' });
    const c = await newItem(services, list.id, { name: 'Cheese' });
    expect([a, b, c].map((i) => i.sortOrder)).toEqual([1, 2, 3]);

    // Editing keeps the place on the list.
    const edited = resultValue(
      await services.groceries.updateItem(
        a.id,
        a.version,
        itemContent({ name: '  Green   apples ', quantityMilli: 1500, unit: ' kg ' }),
      ),
    );
    expect(edited).toMatchObject({ name: 'Green apples', unit: 'kg', version: 2, sortOrder: 1 });
    const stale = await services.groceries.updateItem(a.id, a.version, itemContent());
    expect(errorOf(stale)).toMatchObject({ kind: 'conflict' });

    const checked = resultValue(await services.groceries.setPurchased(b.id, true));
    advance(HOUR);
    // Ticking twice keeps the first purchase time.
    const twice = resultValue(await services.groceries.setPurchased(b.id, true));
    expect(twice.purchasedAt).toBe(checked.purchasedAt);
    const unchecked = resultValue(await services.groceries.setPurchased(b.id, false));
    expect(unchecked.purchasedAt).toBeNull();

    expect((await services.groceries.items(list.id)).map((i) => i.name)).toEqual([
      'Green apples',
      'Bread',
      'Cheese',
    ]);

    // A removed item can be put back, at the same place.
    resultValue(await services.groceries.removeItem(b.id));
    expect((await services.groceries.items(list.id)).map((i) => i.name)).toEqual([
      'Green apples',
      'Cheese',
    ]);
    expect(errorOf(await services.groceries.removeItem(b.id))).toMatchObject({ kind: 'not-found' });
    expect(errorOf(await services.groceries.setPurchased(b.id, true))).toMatchObject({
      kind: 'not-found',
    });
    expect(errorOf(await services.groceries.updateItem(b.id, 99, itemContent()))).toMatchObject({
      kind: 'not-found',
    });
    resultValue(await services.groceries.restoreItem(b.id));
    expect((await services.groceries.items(list.id)).map((i) => i.name)).toEqual([
      'Green apples',
      'Bread',
      'Cheese',
    ]);
    // A new item after a removal still goes to the end.
    const d = await newItem(services, list.id, { name: 'Dates' });
    expect(d.sortOrder).toBe(4);
  });

  it('refuses invalid items with a message', async () => {
    const { services } = await createTestDevice();
    const list = await newList(services);
    const cases: [Partial<GroceryItemContent>, RegExp][] = [
      [{ name: '   ' }, /name/],
      [{ name: 'x'.repeat(121) }, /under 120/],
      [{ quantityMilli: 0 }, /quantity/],
      [{ quantityMilli: -1000 }, /quantity/],
      [{ quantityMilli: 1.5 }, /quantity/],
      [{ quantityMilli: QUANTITY_MAX_MILLI + 1 }, /quantity/],
      [{ unit: 'x'.repeat(21) }, /unit/],
      [{ unitPriceMinor: -1 }, /price/],
      [{ unitPriceMinor: 2.5 }, /price/],
      [{ unitPriceMinor: UNIT_PRICE_MAX_MINOR + 1 }, /price/],
      [{ notes: 'x'.repeat(2001) }, /too long/],
    ];
    for (const [overrides, message] of cases) {
      const result = await services.groceries.addItem(createId(), list.id, itemContent(overrides));
      expect(errorOf(result)).toMatchObject({
        kind: 'invalid',
        message: expect.stringMatching(message),
      });
    }
    const unknownCategory = await services.groceries.addItem(
      createId(),
      list.id,
      itemContent({ categoryId: createId<'grocery-category'>() as GroceryCategoryId }),
    );
    expect(errorOf(unknownCategory)).toMatchObject({ kind: 'not-found' });
    expect(await services.groceries.items(list.id)).toEqual([]);
  });

  it('totals checked and unchecked items in minor units, with unpriced items apart', async () => {
    const { services, restart } = await createTestDevice();
    const list = await newList(services, { budgetMinor: 2000 });
    // 1.5 × 3.33 = 4.995, which rounds half up to 5.00.
    const flour = await newItem(services, list.id, { quantityMilli: 1500, unitPriceMinor: 333 });
    const eggs = await newItem(services, list.id, { quantityMilli: 12_000, unitPriceMinor: 25 });
    await newItem(services, list.id, { name: 'Salt' });
    const salt2 = await newItem(services, list.id, { name: 'Pepper' });
    resultValue(await services.groceries.setPurchased(eggs.id, true));
    resultValue(await services.groceries.setPurchased(salt2.id, true));

    const summary = (await services.groceries.getList(list.id))!;
    expect(summary).toMatchObject({
      itemCount: 4,
      purchasedCount: 2,
      estimatedMinor: 800,
      purchasedMinor: 300,
      remainingMinor: 500,
      unpricedCount: 2,
    });
    // The database totals agree with the core rule.
    const items = await services.groceries.items(list.id);
    expect(groceryTotals(items)).toMatchObject({
      itemCount: 4,
      purchasedCount: 2,
      estimatedMinor: 800,
      purchasedMinor: 300,
      remainingMinor: 500,
      unpricedCount: 2,
    });

    // Removed items leave the totals; the totals survive a restart.
    resultValue(await services.groceries.removeItem(flour.id));
    const next = await restart(services);
    expect(await next.groceries.getList(list.id)).toMatchObject({
      itemCount: 3,
      estimatedMinor: 300,
      remainingMinor: 0,
    });
  });

  it('keeps the largest allowed amounts exact', async () => {
    const { services } = await createTestDevice();
    const list = await newList(services, { budgetMinor: BUDGET_MAX_MINOR });
    await newItem(services, list.id, {
      quantityMilli: QUANTITY_MAX_MILLI,
      unitPriceMinor: UNIT_PRICE_MAX_MINOR,
    });
    await newItem(services, list.id, { quantityMilli: 1, unitPriceMinor: 499 });
    const items = await services.groceries.items(list.id);
    const summary = (await services.groceries.getList(list.id))!;
    // 100 000 × 1 000 000 000 = 10^14, plus 0.001 × 4.99 rounded to zero.
    expect(summary.estimatedMinor).toBe(100_000_000_000_000);
    expect(summary.estimatedMinor).toBe(groceryTotals(items).estimatedMinor);
  });

  it('completes a shopping trip: everything bought, archived, kept in history', async () => {
    const { services, restart, advance } = await createTestDevice();
    const list = await newList(services, { name: 'Saturday', budgetMinor: 1000 });
    const ids = [
      await newItem(services, list.id, { name: 'Milk', unitPriceMinor: 129, quantityMilli: 2000 }),
      await newItem(services, list.id, { name: 'Oats', unitPriceMinor: 349 }),
      await newItem(services, list.id, { name: 'Basil' }),
    ].map((item) => item.id);
    for (const id of ids) resultValue(await services.groceries.setPurchased(id, true));
    advance(HOUR);
    resultValue(await services.groceries.setArchived(list.id, true));

    const next = await restart(services);
    const [trip] = await next.groceries.listHistory();
    expect(trip).toMatchObject({
      name: 'Saturday',
      itemCount: 3,
      purchasedCount: 3,
      purchasedMinor: 607,
      remainingMinor: 0,
      unpricedCount: 1,
    });
    expect(await next.groceries.listActive()).toEqual([]);
    // History keeps every item with its purchase time.
    const items = await next.groceries.items(list.id);
    expect(items.every((item) => item.purchasedAt !== null)).toBe(true);
  });

  it('remembers categories by item name and offers custom categories', async () => {
    const { services } = await createTestDevice();
    const defaults = await services.groceries.listCategories();
    expect(defaults.map((c) => c.name)).toContain('Fruits and Vegetables');

    expect(errorOf(await services.groceries.createCategory('  '))).toMatchObject({
      kind: 'invalid',
    });
    expect(errorOf(await services.groceries.createCategory('x'.repeat(41)))).toMatchObject({
      kind: 'invalid',
    });
    const bakery = resultValue(await services.groceries.createCategory('  Bakery   goods '));
    expect(bakery.name).toBe('Bakery goods');
    // The same name in another case is the same category.
    const same = resultValue(await services.groceries.createCategory('BAKERY GOODS'));
    expect(same.id).toBe(bakery.id);
    expect((await services.groceries.listCategories()).at(-1)?.name).toBe('Bakery goods');

    const list = await newList(services);
    resultValue(await services.groceries.quickAdd(createId(), list.id, 'Sourdough', bakery.id));
    const again = resultValue(await services.groceries.quickAdd(createId(), list.id, 'sourdough'));
    expect(again.categoryId).toBe(bakery.id);
    // Quick entry reads quantities and units.
    const flour = resultValue(
      await services.groceries.quickAdd(createId(), list.id, '1,5 kg flour'),
    );
    expect(flour).toMatchObject({ name: 'flour', quantityMilli: 1500, unit: 'kg' });
    const eggs = resultValue(await services.groceries.quickAdd(createId(), list.id, 'eggs x12'));
    expect(eggs).toMatchObject({ name: 'eggs', quantityMilli: 12_000, unit: '' });
  });

  it('changes nothing and notifies no one when a write fails', async () => {
    const { services } = await createTestDevice();
    const list = await newList(services);
    const before = services.groceries.getRevision();
    let calls = 0;
    services.groceries.subscribe(() => (calls += 1));
    await services.groceries.addItem(createId(), list.id, itemContent({ name: '' }));
    await services.groceries.updateList(list.id, 99, listContent());
    await services.groceries.setPurchased(createId(), true);
    expect(services.groceries.getRevision()).toBe(before);
    expect(calls).toBe(0);
  });
});

describe('QA: tasks', () => {
  it('refuses invalid tasks with a message', async () => {
    const { services } = await createTestDevice();
    const id = createId<'task'>() as TaskId;
    const cases: [Partial<TaskContent>, RegExp][] = [
      [{ title: '' }, /title/],
      [{ notes: 'x'.repeat(10_001) }, /too long/],
      [{ priority: 4 as TaskPriority }, /priority/],
      [{ dueDate: day('2026-13-01') }, /due date/],
      [
        {
          dueDate: day('2026-12-21'),
          repeat: { unit: 'fortnight' as never, interval: 1, until: null },
        },
        /how often/,
      ],
      [{ dueDate: day('2026-12-21'), repeat: { unit: 'day', interval: 1.5, until: null } }, /1 to/],
      [{ dueDate: day('2026-12-21'), repeat: { unit: 'day', interval: 366, until: null } }, /1 to/],
      [
        {
          dueDate: day('2026-12-21'),
          repeat: { unit: 'day', interval: 1, until: day('2026-02-30') },
        },
        /end date/,
      ],
    ];
    for (const [overrides, message] of cases) {
      const result = await services.todos.create(id, task(overrides));
      expect(errorOf(result)).toMatchObject({
        kind: 'invalid',
        message: expect.stringMatching(message),
      });
    }
    expect((await services.todos.search({})).total).toBe(0);
    const trimmed = await newTask(services, { title: '  Call the bank  ' });
    expect(trimmed.title).toBe('Call the bank');
  });

  it('edits with versions and refuses stale or missing writes', async () => {
    const { services } = await createTestDevice();
    const created = await newTask(services);
    const edited = resultValue(
      await services.todos.update(created.id, created.version, task({ title: 'Water the ferns' })),
    );
    expect(edited.version).toBe(2);
    const stale = await services.todos.update(created.id, created.version, task());
    expect(errorOf(stale)).toMatchObject({ kind: 'conflict' });
    const missing = await services.todos.update(createId(), 1, task());
    expect(errorOf(missing)).toMatchObject({ kind: 'not-found' });
    expect((await services.todos.get(created.id))?.title).toBe('Water the ferns');
  });

  it('completes a weekly task into its next occurrence and finishes at the end date', async () => {
    const { services } = await createTestDevice();
    const weekly = await newTask(services, {
      title: 'Bins',
      dueDate: day('2026-12-21'),
      repeat: { unit: 'week', interval: 1, until: day('2027-01-04') },
    });
    const first = resultValue(await services.todos.complete(weekly));
    expect(first.task).toMatchObject({ status: 'pending', dueDate: '2026-12-28' });
    expect(first.completion).toMatchObject({
      occurrenceDate: '2026-12-21',
      completedOn: '2026-12-21',
      outcome: 'completed',
    });
    // A second tap with the old version does not complete two occurrences.
    const doubleTap = await services.todos.complete(weekly);
    expect(errorOf(doubleTap)).toMatchObject({ kind: 'conflict' });

    const second = resultValue(await services.todos.complete(first.task));
    expect(second.task.dueDate).toBe('2027-01-04');
    // The last occurrence finishes the task.
    const last = resultValue(await services.todos.complete(second.task));
    expect(last.task).toMatchObject({ status: 'completed', dueDate: '2027-01-04' });
    expect(last.task.completedAt).not.toBeNull();
    const again = await services.todos.complete(last.task);
    expect(errorOf(again)).toMatchObject({ kind: 'conflict', message: /already completed/ });
    expect(await services.todos.completions({ taskId: weekly.id })).toHaveLength(3);
  });

  it('keeps a monthly task on its day of the month', async () => {
    const { services } = await createTestDevice();
    const monthly = await newTask(services, {
      dueDate: day('2027-01-31'),
      repeat: { unit: 'month', interval: 1, until: null },
    });
    const feb = resultValue(await services.todos.complete(monthly)).task;
    expect(feb.dueDate).toBe('2027-02-28');
    const mar = resultValue(await services.todos.complete(feb)).task;
    expect(mar.dueDate).toBe('2027-03-31');
    // Editing the title keeps the schedule's anchor.
    const edited = resultValue(
      await services.todos.update(mar.id, mar.version, {
        ...task({ title: 'Pay rent' }),
        dueDate: mar.dueDate,
        repeat: mar.repeat,
      }),
    );
    expect(edited.repeatAnchor).toBe('2027-01-31');
    // Moving the due date starts the schedule again from it.
    const moved = resultValue(
      await services.todos.update(edited.id, edited.version, {
        ...task({ title: 'Pay rent' }),
        dueDate: day('2027-04-15'),
        repeat: mar.repeat,
      }),
    );
    expect(moved.repeatAnchor).toBe('2027-04-15');
  });

  it('skips only repeating tasks, and skips do not count as completions', async () => {
    const { services } = await createTestDevice();
    const once = await newTask(services, { dueDate: day('2026-12-21') });
    const refused = await services.todos.complete(once, 'skipped');
    expect(errorOf(refused)).toMatchObject({ kind: 'conflict', message: /repeating/ });

    const daily = await newTask(services, {
      dueDate: day('2026-12-21'),
      repeat: { unit: 'day', interval: 1, until: null },
    });
    const skipped = resultValue(await services.todos.complete(daily, 'skipped'));
    expect(skipped.task.dueDate).toBe('2026-12-22');
    expect(skipped.completion.outcome).toBe('skipped');
    expect(await services.todos.stats()).toMatchObject({ completedLast7: 0, completedLast30: 0 });
    expect(await services.todos.completionsByDay(day('2026-12-01'), day('2026-12-31'))).toEqual([]);
    expect(await services.todos.completions()).toHaveLength(1);
  });

  it('undoes the latest completion of a task', async () => {
    const { services } = await createTestDevice();
    const once = await newTask(services, { dueDate: day('2026-12-21') });
    resultValue(await services.todos.complete(once));
    const reopened = resultValue(await services.todos.reopen(once.id));
    expect(reopened).toMatchObject({ status: 'pending', completedAt: null });
    expect(await services.todos.completions({ taskId: once.id })).toEqual([]);

    const daily = await newTask(services, {
      dueDate: day('2026-12-21'),
      repeat: { unit: 'day', interval: 1, until: null },
    });
    const done = resultValue(await services.todos.complete(daily)).task;
    expect(done.dueDate).toBe('2026-12-22');
    const undone = resultValue(await services.todos.reopen(daily.id));
    expect(undone.dueDate).toBe('2026-12-21');
    expect(await services.todos.completions({ taskId: daily.id })).toEqual([]);
  });

  it('reopens a cancelled repeating task without erasing its history', async () => {
    const { services } = await createTestDevice();
    const daily = await newTask(services, {
      title: 'Stretch',
      dueDate: day('2026-12-21'),
      repeat: { unit: 'day', interval: 1, until: null },
    });
    const done = resultValue(await services.todos.complete(daily)).task;
    expect(done.dueDate).toBe('2026-12-22');
    resultValue(await services.todos.setStatus(daily.id, 'cancelled'));

    // "Reopen" on a cancelled task (its status box) only reopens it.
    const reopened = resultValue(await services.todos.reopen(daily.id));
    expect(reopened).toMatchObject({ status: 'pending', dueDate: '2026-12-22' });
    expect(await services.todos.completions({ taskId: daily.id })).toHaveLength(1);
  });

  it('reopens a cancelled one-off task', async () => {
    const { services } = await createTestDevice();
    const once = await newTask(services, { dueDate: day('2026-12-21') });
    resultValue(await services.todos.setStatus(once.id, 'cancelled'));
    const reopened = resultValue(await services.todos.reopen(once.id));
    expect(reopened).toMatchObject({ status: 'pending', dueDate: '2026-12-21' });
  });

  it('moves through statuses and reopens a completed task when set back to pending', async () => {
    const { services } = await createTestDevice();
    const created = await newTask(services, { dueDate: day('2026-12-21') });
    const started = resultValue(await services.todos.setStatus(created.id, 'in_progress'));
    expect(await services.todos.stats()).toMatchObject({ open: 1, inProgress: 1, dueToday: 1 });
    resultValue(await services.todos.complete(started));
    expect(await services.todos.stats()).toMatchObject({ open: 0, completedLast7: 1 });
    const back = resultValue(await services.todos.setStatus(created.id, 'pending'));
    expect(back).toMatchObject({ status: 'pending', completedAt: null });
    expect(await services.todos.completions({ taskId: created.id })).toEqual([]);
    expect(errorOf(await services.todos.setStatus(createId(), 'pending'))).toMatchObject({
      kind: 'not-found',
    });
  });

  it('finds overdue tasks, and only open ones', async () => {
    const { services, advance } = await createTestDevice();
    const late = await newTask(services, { title: 'Late', dueDate: day('2026-12-20') });
    await newTask(services, { title: 'Today', dueDate: day('2026-12-21') });
    await newTask(services, { title: 'Soon', dueDate: day('2026-12-25') });
    await newTask(services, { title: 'Far', dueDate: day('2027-02-01') });
    await newTask(services, { title: 'Someday' });
    const doneLate = await newTask(services, { title: 'Done late', dueDate: day('2026-12-01') });
    resultValue(await services.todos.complete(doneLate));
    const cancelled = await newTask(services, { title: 'Dropped', dueDate: day('2026-12-02') });
    resultValue(await services.todos.setStatus(cancelled.id, 'cancelled'));

    const titles = async (due: 'overdue' | 'today' | 'upcoming' | 'none') =>
      (await services.todos.search({ due, statuses: ['pending', 'in_progress'] })).tasks.map(
        (t) => t.title,
      );
    expect(await titles('overdue')).toEqual(['Late']);
    expect(await titles('today')).toEqual(['Today']);
    expect(await titles('upcoming')).toEqual(['Soon']);
    expect(await titles('none')).toEqual(['Someday']);
    expect(await services.todos.stats()).toMatchObject({ open: 5, overdue: 1, dueToday: 1 });

    // A day later, today's task is overdue too.
    advance(DAY);
    expect(await titles('overdue')).toEqual(['Late', 'Today']);
    // Completing an overdue task counts as late.
    resultValue(await services.todos.complete(late));
    expect(await services.todos.stats()).toMatchObject({ onTimeLast30: 0, withDueLast30: 2 });
  });

  it('deletes with undo, and refuses writes to a deleted task', async () => {
    const { services } = await createTestDevice();
    const created = await newTask(services, {
      dueDate: day('2026-12-21'),
      repeat: { unit: 'day', interval: 1, until: null },
    });
    const done = resultValue(await services.todos.complete(created)).task;
    resultValue(await services.todos.remove(created.id));
    expect(await services.todos.get(created.id)).toBeUndefined();
    expect((await services.todos.search({})).total).toBe(0);
    expect(await services.todos.completions()).toEqual([]);
    expect(await services.todos.stats()).toMatchObject({ open: 0, completedLast7: 0 });
    expect(errorOf(await services.todos.remove(created.id))).toMatchObject({ kind: 'not-found' });
    expect(errorOf(await services.todos.complete(done))).toMatchObject({ kind: 'not-found' });
    expect(errorOf(await services.todos.update(created.id, done.version, task()))).toMatchObject({
      kind: 'not-found',
    });
    expect(errorOf(await services.todos.reopen(created.id))).toMatchObject({ kind: 'not-found' });

    // Undo brings it back with its history.
    const restored = resultValue(await services.todos.restore(created.id));
    expect(restored.dueDate).toBe('2026-12-22');
    expect(await services.todos.completions({ taskId: created.id })).toHaveLength(1);
    expect(errorOf(await services.todos.restore(created.id))).toMatchObject({ kind: 'not-found' });
  });

  it('files tasks under categories and filters by them', async () => {
    const { services } = await createTestDevice();
    expect(errorOf(await services.todos.createCategory(' '))).toMatchObject({ kind: 'invalid' });
    expect(errorOf(await services.todos.createCategory('x'.repeat(41)))).toMatchObject({
      kind: 'invalid',
    });
    const work = resultValue(await services.todos.createCategory(' Work  stuff '));
    expect(work.name).toBe('Work stuff');
    expect(resultValue(await services.todos.createCategory('work STUFF')).id).toBe(work.id);

    await newTask(services, { title: 'Report', categoryId: work.id, priority: 3 });
    await newTask(services, { title: 'Groceries', priority: 1 });
    const missing = await services.todos.create(
      createId(),
      task({ categoryId: createId<'task-category'>() as TaskCategoryId }),
    );
    expect(errorOf(missing)).toMatchObject({ kind: 'not-found' });

    const inWork = await services.todos.search({ categoryId: work.id });
    expect(inWork.tasks.map((t) => t.title)).toEqual(['Report']);
    const urgent = await services.todos.search({ minPriority: 2 });
    expect(urgent.tasks.map((t) => t.title)).toEqual(['Report']);
    const byText = await services.todos.search({ text: 'groc' });
    expect(byText.tasks.map((t) => t.title)).toEqual(['Groceries']);
  });
});
