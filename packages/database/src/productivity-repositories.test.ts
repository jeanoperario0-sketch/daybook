import {
  createId,
  DEFAULT_GROCERY_CATEGORIES,
  groceryTotals,
  type GroceryItemContent,
  type GroceryListId,
  type LocalDate,
  type TaskContent,
  type TaskId,
} from '@daybook/core';
import type { GroceryRepository, TodoRepository } from '@daybook/repositories';
import { DataKey } from '@daybook/security';
import { afterEach, describe, expect, it } from 'vitest';
import { createGroceryRepository } from './grocery-repository';
import { DatabaseManager } from './manager';
import { createTestDriver, type DriverFlavor } from './testing';
import { createTodoRepository } from './todo-repository';

const day = (value: string) => value as LocalDate;
const T0 = '2026-12-21T09:00:00.000Z';
const T1 = '2026-12-21T09:05:00.000Z';
const T2 = '2026-12-21T09:10:00.000Z';
const TODAY = day('2026-12-21');

const managers: DatabaseManager[] = [];
afterEach(async () => {
  for (const manager of managers.splice(0)) await manager.close();
});

const open = async (flavor: DriverFlavor) => {
  const driver = createTestDriver(flavor);
  const key = DataKey.generate();
  const bytes = key.exportBytes();
  const manager = new DatabaseManager(driver);
  await manager.open(key);
  managers.push(manager);
  const repos = (m: DatabaseManager) => ({
    todos: createTodoRepository(() => m.connection()),
    groceries: createGroceryRepository(() => m.connection()),
  });
  const reopen = async () => {
    await manager.close();
    const next = new DatabaseManager(driver);
    await next.open(DataKey.adopt(new Uint8Array(bytes)));
    managers.push(next);
    return { manager: next, ...repos(next) };
  };
  return { manager, ...repos(manager), reopen };
};

const task = (overrides: Partial<TaskContent> = {}): TaskContent => ({
  title: 'Water the plants',
  notes: '',
  categoryId: null,
  priority: 0,
  dueDate: null,
  repeat: null,
  ...overrides,
});

const createTask = async (repo: TodoRepository, overrides: Partial<TaskContent> = {}) => {
  const result = await repo.create({ id: createId<'task'>() as TaskId, ...task(overrides) }, T0);
  if (!result.ok) throw result.error;
  return result.value;
};

const item = (overrides: Partial<GroceryItemContent> = {}): GroceryItemContent => ({
  name: 'Apples',
  categoryId: null,
  quantityMilli: 1000,
  unit: '',
  unitPriceMinor: null,
  notes: '',
  ...overrides,
});

const createList = async (
  repo: GroceryRepository,
  name = 'Weekly shop',
  budgetMinor: number | null = null,
) => {
  const result = await repo.createList(
    {
      id: createId<'grocery-list'>() as GroceryListId,
      name,
      budgetMinor,
      currency: 'USD',
      plannedFor: null,
    },
    T0,
  );
  if (!result.ok) throw result.error;
  return result.value;
};

const addItem = async (
  repo: GroceryRepository,
  listId: GroceryListId,
  overrides: Partial<GroceryItemContent> = {},
) => {
  const result = await repo.addItem({ id: createId(), listId, ...item(overrides) } as never, T0);
  if (!result.ok) throw result.error;
  return result.value;
};

describe.each<DriverFlavor>(['web', 'android-bridge'])('to-do repository (%s)', (flavor) => {
  it('creates idempotently, updates with versions and keeps created_at', async () => {
    const { todos } = await open(flavor);
    const id = createId<'task'>() as TaskId;
    const first = await todos.create({ id, ...task() }, T0);
    const again = await todos.create({ id, ...task({ title: 'Different' }) }, T1);
    expect(again).toEqual(first);
    expect((await todos.search({})).total).toBe(1);

    const updated = await todos.update(id, 1, task({ title: 'Water the ferns', priority: 3 }), T1);
    expect(updated.ok && updated.value).toMatchObject({
      title: 'Water the ferns',
      priority: 3,
      version: 2,
      createdAt: T0,
      updatedAt: T1,
    });
    const stale = await todos.update(id, 1, task(), T2);
    expect(!stale.ok && stale.error.kind).toBe('conflict');
  });

  it('moves through statuses, completes and reopens a one-off task', async () => {
    const { todos } = await open(flavor);
    const created = await createTask(todos, { dueDate: day('2026-12-20') });
    const started = await todos.setStatus(created.id, 'in_progress', T1);
    expect(started.ok && started.value.status).toBe('in_progress');

    const done = await todos.complete(created.id, 2, 'completed', TODAY, T1);
    if (!done.ok) throw done.error;
    expect(done.value.task).toMatchObject({ status: 'completed', completedAt: T1 });
    expect(done.value.completion).toMatchObject({
      outcome: 'completed',
      occurrenceDate: '2026-12-20',
      completedOn: TODAY,
      taskTitle: 'Water the plants',
    });
    // A second tap with the old version cannot complete it again.
    const repeat = await todos.complete(created.id, 2, 'completed', TODAY, T2);
    expect(!repeat.ok && repeat.error.kind).toBe('conflict');
    const skip = await todos.complete(created.id, 3, 'skipped', TODAY, T2);
    expect(!skip.ok && skip.error.kind).toBe('conflict');

    const reopened = await todos.reopen(created.id, T2);
    expect(reopened.ok && reopened.value).toMatchObject({ status: 'pending', completedAt: null });
    expect(await todos.completions({ taskId: created.id })).toEqual([]);

    const cancelled = await todos.setStatus(created.id, 'cancelled', T2);
    expect(cancelled.ok && cancelled.value.status).toBe('cancelled');
  });

  it('advances a repeating task, records history and undoes the last completion', async () => {
    const { todos } = await open(flavor);
    const weekly = await createTask(todos, {
      title: 'Take out the bins',
      dueDate: day('2026-11-30'),
      repeat: { unit: 'week', interval: 1, until: null },
    });
    expect(weekly.repeatAnchor).toBe('2026-11-30');

    // Overdue by three weeks: catches up to the next Monday after today.
    const first = await todos.complete(weekly.id, 1, 'completed', TODAY, T1);
    if (!first.ok) throw first.error;
    expect(first.value.task).toMatchObject({
      status: 'pending',
      dueDate: '2026-12-28',
      version: 2,
    });
    expect(first.value.completion.occurrenceDate).toBe('2026-11-30');

    const skipped = await todos.complete(weekly.id, 2, 'skipped', TODAY, T2);
    expect(skipped.ok && skipped.value.task.dueDate).toBe('2027-01-04');
    expect((await todos.completions({ taskId: weekly.id })).map((c) => c.outcome)).toEqual([
      'skipped',
      'completed',
    ]);

    const undone = await todos.reopen(weekly.id, T2);
    expect(undone.ok && undone.value.dueDate).toBe('2026-12-28');
    expect(await todos.completions({ taskId: weekly.id })).toHaveLength(1);
  });

  it('keeps a monthly anchor through edits and finishes at the end date', async () => {
    const { todos } = await open(flavor);
    const monthly = await createTask(todos, {
      dueDate: day('2027-01-31'),
      repeat: { unit: 'month', interval: 1, until: day('2027-03-31') },
    });
    const feb = await todos.complete(monthly.id, 1, 'completed', day('2027-01-31'), T1);
    expect(feb.ok && feb.value.task.dueDate).toBe('2027-02-28');
    // Editing the title keeps the anchor, so March is the 31st again.
    const edited = await todos.update(
      monthly.id,
      2,
      task({ title: 'Pay rent', dueDate: day('2027-02-28'), repeat: monthly.repeat }),
      T1,
    );
    expect(edited.ok && edited.value.repeatAnchor).toBe('2027-01-31');
    const march = await todos.complete(monthly.id, 3, 'completed', day('2027-02-28'), T1);
    expect(march.ok && march.value.task.dueDate).toBe('2027-03-31');
    const last = await todos.complete(monthly.id, 4, 'completed', day('2027-03-31'), T2);
    expect(last.ok && last.value.task).toMatchObject({
      status: 'completed',
      dueDate: '2027-03-31',
    });
  });

  it('searches, filters by due window and sorts', async () => {
    const { todos } = await open(flavor);
    const category = await todos.createCategory('Home', T0);
    if (!category.ok) throw category.error;
    await createTask(todos, {
      title: 'Fix the 100% broken tap',
      dueDate: day('2026-12-19'),
      priority: 3,
    });
    await createTask(todos, { title: 'Buy stamps', dueDate: TODAY, categoryId: category.value.id });
    await createTask(todos, {
      title: 'Book dentist',
      notes: 'Ask about Tuesday',
      dueDate: day('2026-12-24'),
    });
    await createTask(todos, { title: 'Read a novel', priority: 1 });

    const titles = async (query: Parameters<TodoRepository['search']>[0]) =>
      (await todos.search(query)).tasks.map((t) => t.title);
    expect(await titles({ text: '100%' })).toEqual(['Fix the 100% broken tap']);
    expect(await titles({ text: 'tuesday' })).toEqual(['Book dentist']);
    expect(await titles({ due: 'overdue', today: TODAY })).toEqual(['Fix the 100% broken tap']);
    expect(await titles({ due: 'today', today: TODAY })).toEqual(['Buy stamps']);
    expect(await titles({ due: 'upcoming', today: TODAY })).toEqual(['Book dentist']);
    expect(await titles({ due: 'none', today: TODAY })).toEqual(['Read a novel']);
    expect(await titles({ categoryId: category.value.id })).toEqual(['Buy stamps']);
    expect(await titles({ minPriority: 1, sort: 'priority', descending: true })).toEqual([
      'Fix the 100% broken tap',
      'Read a novel',
    ]);
    expect(await titles({ sort: 'due' })).toEqual([
      'Fix the 100% broken tap',
      'Buy stamps',
      'Book dentist',
      'Read a novel',
    ]);
    expect((await titles({ sort: 'due', descending: true })).at(-1)).toBe('Read a novel');
    expect(await titles({ sort: 'title' })).toEqual([
      'Book dentist',
      'Buy stamps',
      'Fix the 100% broken tap',
      'Read a novel',
    ]);
  });

  it('reports statistics and calendar data', async () => {
    const { todos } = await open(flavor);
    const late = await createTask(todos, { title: 'Late', dueDate: day('2026-12-18') });
    await createTask(todos, { title: 'Today', dueDate: TODAY });
    const weekly = await createTask(todos, {
      title: 'Weekly',
      dueDate: day('2026-12-22'),
      repeat: { unit: 'week', interval: 1, until: null },
    });
    await todos.complete(late.id, 1, 'completed', TODAY, T1);
    await todos.complete(weekly.id, 1, 'completed', TODAY, T1);
    expect(await todos.stats(TODAY)).toEqual({
      open: 2,
      inProgress: 0,
      overdue: 0,
      dueToday: 1,
      completedLast7: 2,
      completedLast30: 2,
      onTimeLast30: 1,
      withDueLast30: 2,
    });
    expect(await todos.completionsByDay(day('2026-12-01'), day('2026-12-31'))).toEqual([
      { date: TODAY, count: 2 },
    ]);
    const calendar = await todos.calendar(day('2026-12-01'), day('2026-12-31'));
    expect(calendar.tasks.map((t) => t.title)).toEqual(['Today', 'Weekly']);
    expect(calendar.completions.map((c) => c.taskTitle).sort()).toEqual(['Late', 'Weekly']);
  });

  it('soft-deletes with restore, purges with history, and persists after reopening', async () => {
    const { todos, reopen } = await open(flavor);
    const kept = await createTask(todos, { title: 'Kept' });
    const gone = await createTask(todos, { title: 'Gone', dueDate: TODAY });
    await todos.complete(gone.id, 1, 'completed', TODAY, T1);
    await todos.remove(gone.id, T1);
    expect(await todos.get(gone.id)).toBeUndefined();
    expect(await todos.completions({})).toEqual([]);
    await todos.restore(gone.id, T1);
    expect(await todos.completions({})).toHaveLength(1);
    await todos.remove(gone.id, T1);
    expect(await todos.purgeRemoved(T2)).toBe(1);

    const { todos: after, manager } = await reopen();
    expect((await after.search({})).tasks.map((t) => t.id)).toEqual([kept.id]);
    expect(await manager.connection().query('SELECT count(*) AS n FROM todo_completions')).toEqual([
      { n: 0 },
    ]);
    expect(await manager.connection().query('PRAGMA foreign_key_check')).toEqual([]);
  });

  it('refuses a missing category and rolls back the whole write', async () => {
    const { todos, manager } = await open(flavor);
    const result = await todos.create(
      { id: createId<'task'>() as TaskId, ...task({ categoryId: createId() as never }) },
      T0,
    );
    expect(!result.ok && result.error.kind).toBe('not-found');
    expect(await manager.connection().query('SELECT count(*) AS n FROM todos')).toEqual([{ n: 0 }]);
  });
});

describe.each<DriverFlavor>(['web', 'android-bridge'])('grocery repository (%s)', (flavor) => {
  it('seeds the default categories and adds custom ones', async () => {
    const { groceries } = await open(flavor);
    const names = (await groceries.listCategories()).map((c) => c.name);
    expect(names).toEqual(DEFAULT_GROCERY_CATEGORIES.map((c) => c.name));
    const bakery = await groceries.createCategory('  Bakery ', T0);
    expect(bakery.ok && bakery.value.name).toBe('Bakery');
    const again = await groceries.createCategory('bakery', T0);
    expect(again.ok && bakery.ok && again.value.id).toBe(bakery.ok && bakery.value.id);
    expect((await groceries.listCategories()).at(-1)?.name).toBe('Bakery');
  });

  it('calculates totals in integer minor units, matching the core rule', async () => {
    const { groceries } = await open(flavor);
    const list = await createList(groceries, 'Weekly shop', 2000);
    const apples = await addItem(groceries, list.id, { quantityMilli: 1500, unitPriceMinor: 199 });
    await addItem(groceries, list.id, { name: 'Milk', quantityMilli: 2000, unitPriceMinor: 125 });
    await addItem(groceries, list.id, { name: 'Bread', quantityMilli: 1000, unitPriceMinor: null });
    await addItem(groceries, list.id, { name: 'Cheese', quantityMilli: 333, unitPriceMinor: 1000 });
    await groceries.setPurchased(apples.id, true, T1);

    const summary = await groceries.getList(list.id);
    const items = await groceries.items(list.id);
    expect(summary).toMatchObject({
      itemCount: 4,
      purchasedCount: 1,
      estimatedMinor: 299 + 250 + 333,
      purchasedMinor: 299,
      remainingMinor: 250 + 333,
      unpricedCount: 1,
    });
    const {
      itemCount,
      purchasedCount,
      estimatedMinor,
      purchasedMinor,
      remainingMinor,
      unpricedCount,
    } = summary!;
    expect({
      itemCount,
      purchasedCount,
      estimatedMinor,
      purchasedMinor,
      remainingMinor,
      unpricedCount,
    }).toEqual(groceryTotals(items));
  });

  it('keeps the first purchase time, and unmarks purchases', async () => {
    const { groceries } = await open(flavor);
    const list = await createList(groceries);
    const milk = await addItem(groceries, list.id, { name: 'Milk' });
    await groceries.setPurchased(milk.id, true, T1);
    const twice = await groceries.setPurchased(milk.id, true, T2);
    expect(twice.ok && twice.value.purchasedAt).toBe(T1);
    const undone = await groceries.setPurchased(milk.id, false, T2);
    expect(undone.ok && undone.value.purchasedAt).toBeNull();
  });

  it('edits items with versions, orders them, and suggests a category from earlier use', async () => {
    const { groceries } = await open(flavor);
    const dairy = DEFAULT_GROCERY_CATEGORIES[2]!.id;
    const list = await createList(groceries);
    const milk = await addItem(groceries, list.id, { name: 'Milk', categoryId: dairy });
    const eggs = await addItem(groceries, list.id, { name: 'Eggs' });
    expect((await groceries.items(list.id)).map((i) => i.name)).toEqual(['Milk', 'Eggs']);
    expect(eggs.sortOrder).toBeGreaterThan(milk.sortOrder);

    const edited = await groceries.updateItem(
      eggs.id,
      1,
      item({ name: 'Eggs', quantityMilli: 12000, unit: 'pcs' }),
      T1,
    );
    expect(edited.ok && edited.value).toMatchObject({
      quantityMilli: 12000,
      unit: 'pcs',
      version: 2,
    });
    const stale = await groceries.updateItem(eggs.id, 1, item(), T2);
    expect(!stale.ok && stale.error.kind).toBe('conflict');

    expect(await groceries.suggestCategory('  milk ')).toBe(dairy);
    expect(await groceries.suggestCategory('bread')).toBeNull();
  });

  it('renames, duplicates, archives into history and plans lists for the calendar', async () => {
    const { groceries } = await open(flavor);
    const list = await createList(groceries, 'Weekly shop', 5000);
    const a = await addItem(groceries, list.id, { name: 'Rice', unitPriceMinor: 300 });
    await addItem(groceries, list.id, { name: 'Beans', unitPriceMinor: 150 });
    await groceries.setPurchased(a.id, true, T1);

    const renamed = await groceries.updateList(
      list.id,
      1,
      { name: 'Christmas shop', budgetMinor: 6000, currency: 'EUR', plannedFor: day('2026-12-23') },
      T1,
    );
    expect(renamed.ok && renamed.value).toMatchObject({
      name: 'Christmas shop',
      currency: 'EUR',
      version: 2,
    });

    const copyId = createId<'grocery-list'>() as GroceryListId;
    const copy = await groceries.duplicateList(list.id, copyId, 'Christmas shop (copy)', T1);
    const copyAgain = await groceries.duplicateList(list.id, copyId, 'Other', T2);
    expect(copyAgain).toEqual(copy);
    expect(copy.ok && copy.value).toMatchObject({
      budgetMinor: 6000,
      currency: 'EUR',
      plannedFor: null,
    });
    const copied = await groceries.items(copyId);
    expect(copied.map((i) => [i.name, i.purchasedAt])).toEqual([
      ['Rice', null],
      ['Beans', null],
    ]);

    const archived = await groceries.setArchived(list.id, true, T2);
    expect(archived.ok && archived.value.archivedAt).toBe(T2);
    expect((await groceries.listActive()).map((l) => l.id)).toEqual([copyId]);
    const history = await groceries.listHistory();
    expect(history.map((l) => [l.name, l.purchasedMinor, l.purchasedCount])).toEqual([
      ['Christmas shop', 300, 1],
    ]);
    expect(
      (await groceries.listPlanned(day('2026-12-01'), day('2026-12-31'))).map((l) => l.id),
    ).toEqual([list.id]);

    const back = await groceries.setArchived(list.id, false, T2);
    expect(back.ok && back.value.archivedAt).toBeNull();
  });

  it('soft-deletes lists and items, cascades purges, and keeps history after reopening', async () => {
    const { groceries, reopen } = await open(flavor);
    const done = await createList(groceries, 'Last week');
    const bought = await addItem(groceries, done.id, { name: 'Coffee', unitPriceMinor: 899 });
    await groceries.setPurchased(bought.id, true, T1);
    await groceries.setArchived(done.id, true, T1);

    const scrap = await createList(groceries, 'Scrap');
    const stray = await addItem(groceries, scrap.id, { name: 'Stray' });
    await groceries.removeItem(stray.id, T1);
    expect(await groceries.items(scrap.id)).toEqual([]);
    const restored = await groceries.restoreItem(stray.id, T1);
    expect(restored.ok).toBe(true);
    await groceries.removeList(scrap.id, T1);
    expect(await groceries.getList(scrap.id)).toBeUndefined();
    // Items of a deleted list cannot be restored on their own.
    await groceries.removeItem(stray.id, T1);
    expect((await groceries.restoreItem(stray.id, T1)).ok).toBe(false);
    expect(await groceries.purgeRemoved(T2)).toBe(2);

    const { groceries: after, manager } = await reopen();
    const history = await after.listHistory();
    expect(history.map((l) => [l.name, l.purchasedMinor])).toEqual([['Last week', 899]]);
    expect((await after.items(done.id))[0]).toMatchObject({ name: 'Coffee', purchasedAt: T1 });
    expect(await manager.connection().query('PRAGMA foreign_key_check')).toEqual([]);
    expect(await manager.connection().query('SELECT count(*) AS n FROM grocery_items')).toEqual([
      { n: 1 },
    ]);
  });

  it('refuses items for a missing list or category', async () => {
    const { groceries } = await open(flavor);
    const missingList = await groceries.addItem(
      { id: createId(), listId: createId(), ...item() } as never,
      T0,
    );
    expect(!missingList.ok && missingList.error.kind).toBe('not-found');
    const list = await createList(groceries);
    const missingCategory = await groceries.addItem(
      { id: createId(), listId: list.id, ...item({ categoryId: createId() as never }) } as never,
      T0,
    );
    expect(!missingCategory.ok && missingCategory.error.kind).toBe('not-found');
  });
});
