import {
  createId,
  type Clock,
  type GroceryListId,
  type LocalDate,
  type TaskContent,
  type TaskId,
} from '@daybook/core';
import { describe, expect, it } from 'vitest';
import { createApplicationServices } from './services';
import { createTestSecurity } from './testing';

const PIN = '482915';
const day = (value: string) => value as LocalDate;

const unlocked = async () => {
  let now = Date.parse('2026-12-21T09:00:00.000Z');
  const clock: Clock = { now: () => new Date(now) };
  const security = createTestSecurity(clock);
  const services = createApplicationServices({ clock, security: security.support() });
  await services.lock.start();
  const setup = await services.lock.setupPin(PIN);
  if (!setup.ok) throw new Error('setup failed');
  const restart = async () => {
    await services.lock.lock();
    const next = createApplicationServices({ clock, security: security.support() });
    await next.lock.start();
    const result = await next.lock.unlock(PIN);
    if (!result.ok) throw new Error('unlock failed');
    return next;
  };
  return { services, advanceDays: (days: number) => (now += days * 86_400_000), restart };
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

describe('TodoService', () => {
  it('refuses invalid tasks with a message', async () => {
    const { services } = await unlocked();
    const id = createId<'task'>() as TaskId;
    const cases: [Partial<TaskContent>, RegExp][] = [
      [{ title: '  ' }, /title/],
      [{ title: 'x'.repeat(201) }, /under 200/],
      [{ repeat: { unit: 'week', interval: 1, until: null } }, /needs a due date/],
      [
        { dueDate: day('2026-12-21'), repeat: { unit: 'week', interval: 0, until: null } },
        /Repeat every/,
      ],
      [
        {
          dueDate: day('2026-12-21'),
          repeat: { unit: 'day', interval: 1, until: day('2026-12-01') },
        },
        /end date/,
      ],
    ];
    for (const [overrides, message] of cases) {
      const result = await services.todos.create(id, task(overrides));
      expect(!result.ok && result.error).toMatchObject({
        kind: 'invalid',
        message: expect.stringMatching(message),
      });
    }
    expect((await services.todos.search({})).total).toBe(0);
  });

  it('completes a daily task on the device day and notifies listeners', async () => {
    const { services, advanceDays } = await unlocked();
    const seen: number[] = [];
    services.todos.subscribe(() => seen.push(services.todos.getRevision()));
    const created = await services.todos.create(
      createId<'task'>() as TaskId,
      task({ dueDate: day('2026-12-21'), repeat: { unit: 'day', interval: 1, until: null } }),
    );
    if (!created.ok) throw created.error;
    const first = await services.todos.complete(created.value);
    if (!first.ok) throw first.error;
    expect(first.value.task.dueDate).toBe('2026-12-22');
    expect(first.value.completion.completedOn).toBe('2026-12-21');

    // Two days later the task is overdue; completing it moves it past today.
    advanceDays(2);
    const second = await services.todos.complete(first.value.task);
    expect(second.ok && second.value.task.dueDate).toBe('2026-12-24');
    expect(seen).toEqual([1, 2, 3]);
    const stats = await services.todos.stats();
    expect(stats).toMatchObject({ completedLast7: 2, onTimeLast30: 1, withDueLast30: 2 });
  });

  it('purges deleted tasks on the next unlock and keeps the rest after restart', async () => {
    const { services, restart, advanceDays } = await unlocked();
    const kept = await services.todos.create(createId<'task'>() as TaskId, task({ title: 'Kept' }));
    const gone = await services.todos.create(createId<'task'>() as TaskId, task({ title: 'Gone' }));
    if (!kept.ok || !gone.ok) throw new Error('create failed');
    await services.todos.remove(gone.value.id);
    advanceDays(1 / 24);
    const next = await restart();
    expect((await next.todos.search({})).tasks.map((t) => t.title)).toEqual(['Kept']);
    expect((await next.todos.restore(gone.value.id)).ok).toBe(false);
  });
});

describe('GroceryService', () => {
  const listContent = { name: 'Weekly shop', budgetMinor: 5000, currency: 'USD', plannedFor: null };

  it('validates lists and items', async () => {
    const { services } = await unlocked();
    const id = createId<'grocery-list'>() as GroceryListId;
    const bad = [
      { ...listContent, name: ' ' },
      { ...listContent, currency: 'usd' },
      { ...listContent, currency: 'XYZ1' },
      { ...listContent, budgetMinor: -1 },
      { ...listContent, budgetMinor: 1.5 },
    ];
    for (const content of bad) {
      const result = await services.groceries.createList(id, content);
      expect(!result.ok && result.error.kind).toBe('invalid');
    }
    const list = await services.groceries.createList(id, listContent);
    if (!list.ok) throw list.error;
    const badItem = await services.groceries.addItem(createId(), id, {
      name: 'Milk',
      categoryId: null,
      quantityMilli: 0,
      unit: '',
      unitPriceMinor: null,
      notes: '',
    });
    expect(!badItem.ok && badItem.error.message).toMatch(/quantity/);
  });

  it('adds items from quick entry and remembers their category', async () => {
    const { services } = await unlocked();
    const id = createId<'grocery-list'>() as GroceryListId;
    await services.groceries.createList(id, listContent);
    const [dairy] = (await services.groceries.listCategories()).filter(
      (c) => c.name === 'Dairy and Eggs',
    );
    const first = await services.groceries.quickAdd(createId(), id, '2 l milk', dairy!.id);
    expect(first.ok && first.value).toMatchObject({ name: 'milk', quantityMilli: 2000, unit: 'l' });
    const second = await services.groceries.quickAdd(createId(), id, 'Milk');
    expect(second.ok && second.value.categoryId).toBe(dairy!.id);
    const blank = await services.groceries.quickAdd(createId(), id, '   ');
    expect(!blank.ok && blank.error.kind).toBe('invalid');
  });

  it('keeps shopping history across restarts', async () => {
    const { services, restart } = await unlocked();
    const id = createId<'grocery-list'>() as GroceryListId;
    await services.groceries.createList(id, listContent);
    const coffee = await services.groceries.addItem(createId(), id, {
      name: 'Coffee',
      categoryId: null,
      quantityMilli: 2000,
      unit: 'bags',
      unitPriceMinor: 899,
      notes: '',
    });
    if (!coffee.ok) throw coffee.error;
    await services.groceries.setPurchased(coffee.value.id, true);
    await services.groceries.setArchived(id, true);
    const next = await restart();
    const [history] = await next.groceries.listHistory();
    expect(history).toMatchObject({
      name: 'Weekly shop',
      purchasedMinor: 1798,
      purchasedCount: 1,
      archivedAt: '2026-12-21T09:00:00.000Z',
    });
  });
});
