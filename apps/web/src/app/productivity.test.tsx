import type { ApplicationServices } from '@daybook/application';
import {
  addDays,
  createId,
  formatMoney,
  type GroceryListId,
  type TaskContent,
  type TaskId,
} from '@daybook/core';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderApp } from '../test/render-app';

// QA: task management and grocery shopping through the whole app, with roles
// and accessible names, so these tests also check the screens' accessibility.

/** Every focusable control on the page must have an accessible name. */
const unnamedControls = () =>
  [...document.body.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea')]
    .filter((element) => {
      try {
        expect(element).toHaveAccessibleName();
        return false;
      } catch {
        return true;
      }
    })
    .map((element) => element.outerHTML.slice(0, 160));

/** Money as the screen shows it, with spaces normalised as Testing Library compares text. */
const usd = (minor: number) => formatMoney(minor, 'USD').replace(/\s/g, ' ');

const ok = <T,>(result: { ok: true; value: T } | { ok: false; error: { message: string } }) => {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

const seedTask = async (services: ApplicationServices, overrides: Partial<TaskContent> = {}) =>
  ok(
    await services.todos.create(createId<'task'>() as TaskId, {
      title: 'Water the plants',
      notes: '',
      categoryId: null,
      priority: 0,
      dueDate: null,
      repeat: null,
      ...overrides,
    }),
  );

const seedList = async (
  services: ApplicationServices,
  name = 'Weekly shop',
  budgetMinor: number | null = 1000,
) =>
  ok(
    await services.groceries.createList(createId<'grocery-list'>() as GroceryListId, {
      name,
      budgetMinor,
      currency: 'USD',
      plannedFor: null,
    }),
  );

describe('to-do home', () => {
  it('shows empty states, and every control is named', async () => {
    await renderApp('/todo');
    expect(await screen.findByText('Nothing due today.')).toBeInTheDocument();
    expect(await screen.findByText('Nothing due this week.')).toBeInTheDocument();
    expect(await screen.findByText('Nothing completed yet.')).toBeInTheDocument();
    expect(await screen.findByText('0 open tasks · 0 due today')).toBeInTheDocument();
    expect(unnamedControls()).toEqual([]);
  });

  it('adds a task quickly, completes it and undoes the completion', async () => {
    const user = userEvent.setup();
    const { services } = await renderApp('/todo');
    const add = await screen.findByRole('button', { name: 'Add task' });
    // A blank title cannot be added.
    expect(add).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: 'New task' }), '   ');
    expect(add).toBeDisabled();

    await user.clear(screen.getByRole('textbox', { name: 'New task' }));
    await user.type(screen.getByRole('textbox', { name: 'New task' }), 'Buy stamps');
    await user.click(add);
    expect(await screen.findByText('Added “Buy stamps”.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'New task' })).toHaveValue('');
    const todayList = await screen.findByRole('list', { name: "Today's tasks" });
    expect(within(todayList).getByRole('link', { name: 'Buy stamps' })).toBeInTheDocument();

    await user.click(within(todayList).getByRole('button', { name: 'Complete “Buy stamps”' }));
    expect(await screen.findByText('Completed “Buy stamps”.')).toBeInTheDocument();
    expect(await screen.findByText('Nothing due today.')).toBeInTheDocument();
    const done = await screen.findByRole('list', { name: 'Recently completed' });
    expect(within(done).getByRole('link', { name: 'Buy stamps' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    const back = await screen.findByRole('list', { name: "Today's tasks" });
    expect(within(back).getByRole('button', { name: 'Complete “Buy stamps”' })).toBeInTheDocument();
    const [task] = (await services.todos.search({})).tasks;
    expect(task).toMatchObject({ status: 'pending', completedAt: null });
    expect(await services.todos.completions()).toEqual([]);
  });

  it('puts overdue, upcoming and undated tasks in their sections', async () => {
    const { services, router } = await renderApp('/todo');
    const today = services.todos.today();
    await seedTask(services, { title: 'Renew passport', dueDate: addDays(today, -2) });
    await seedTask(services, { title: 'Book dentist', dueDate: addDays(today, 3) });
    await seedTask(services, { title: 'Learn Welsh', priority: 2 });
    await router.navigate('/todo/tasks');
    await router.navigate('/todo');
    const overdue = await screen.findByRole('list', { name: 'Overdue tasks' });
    expect(within(overdue).getByText('Renew passport')).toBeInTheDocument();
    expect(
      within(await screen.findByRole('list', { name: 'Upcoming tasks' })).getByText('Book dentist'),
    ).toBeInTheDocument();
    expect(
      within(await screen.findByRole('list', { name: 'Tasks without a due date' })).getByText(
        'Learn Welsh',
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText('3 open tasks · 1 overdue · 0 due today')).toBeInTheDocument();
  });
});

describe('task editor', () => {
  const title = () => screen.getByRole('textbox', { name: 'Title' });

  it('refuses a blank title, then creates a task', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/todo');
    await user.click(await screen.findByRole('link', { name: /New task/ }));
    expect(await screen.findByRole('heading', { name: 'New task' })).toBeInTheDocument();
    expect(unnamedControls()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Save task' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Give the task a title.');
    expect((await services.todos.search({})).total).toBe(0);

    await user.type(title(), 'File taxes');
    await user.click(screen.getByRole('radio', { name: 'High' }));
    const due = addDays(services.todos.today(), 5);
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: due } });
    await user.type(screen.getByRole('textbox', { name: 'Notes' }), 'Receipts in the blue folder');
    await user.click(screen.getByRole('button', { name: 'Save task' }));
    expect(await screen.findByText('Saved “File taxes”.')).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe('/todo'));
    const [created] = (await services.todos.search({})).tasks;
    expect(created).toMatchObject({
      title: 'File taxes',
      priority: 3,
      dueDate: due,
      notes: 'Receipts in the blue folder',
    });
  });

  it('edits a task, refuses a cleared title, and deletes it with undo', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/todo');
    const created = await seedTask(services, {
      title: 'File taxes',
      dueDate: services.todos.today(),
    });
    await user.click(await screen.findByRole('link', { name: 'File taxes' }));
    expect(await screen.findByRole('heading', { name: 'Edit task' })).toBeInTheDocument();
    await waitFor(() => expect(title()).toHaveValue('File taxes'));
    expect(screen.getByRole('button', { name: 'Save task' })).toBeDisabled();
    // The history loads on its own query, after the form.
    expect(await screen.findByText('Not completed yet.')).toBeInTheDocument();
    await user.clear(title());
    // Clearing the title of an existing task is refused too.
    await user.click(screen.getByRole('button', { name: 'Save task' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Give the task a title.');
    await user.type(title(), 'File the tax return');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'In progress');
    await user.click(screen.getByRole('button', { name: 'Save task' }));
    expect(await screen.findByText('Saved “File the tax return”.')).toBeInTheDocument();
    expect(await services.todos.get(created.id)).toMatchObject({
      title: 'File the tax return',
      status: 'in_progress',
    });

    // Delete, keep, delete, undo.
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Keep task' }),
    );
    expect(await services.todos.get(created.id)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete task' }),
    );
    expect(await screen.findByText('Deleted “File the tax return”.')).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe('/todo'));
    expect(await services.todos.get(created.id)).toBeUndefined();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await services.todos.get(created.id)).toBeDefined());
    expect(await screen.findByRole('link', { name: 'File the tax return' })).toBeInTheDocument();
  });

  it('completes a task from the editor status', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/todo');
    const task = await seedTask(services, { dueDate: services.todos.today() });
    await router.navigate(`/todo/${task.id}`);
    await waitFor(() => expect(title()).toHaveValue('Water the plants'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'Completed');
    await user.click(screen.getByRole('button', { name: 'Save task' }));
    expect(await screen.findByText('Saved “Water the plants”.')).toBeInTheDocument();
    expect(await services.todos.get(task.id)).toMatchObject({ status: 'completed' });
    const history = await screen.findByRole('list', { name: 'Completion history' });
    expect(history).toHaveTextContent('Completed');
  });

  it('skips an occurrence of a repeating task and records it', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/todo');
    const today = services.todos.today();
    const task = await seedTask(services, {
      title: 'Bins out',
      dueDate: today,
      repeat: { unit: 'day', interval: 1, until: null },
    });
    await router.navigate(`/todo/${task.id}`);
    await user.click(await screen.findByRole('button', { name: /Skip this occurrence/ }));
    expect(await screen.findByText(/^Skipped “Bins out”\. Next due/)).toBeInTheDocument();
    const history = await screen.findByRole('list', { name: 'Completion history' });
    expect(history).toHaveTextContent('Skipped');
    await waitFor(() => expect(screen.getByLabelText('Due date')).toHaveValue(addDays(today, 1)));
    expect((await services.todos.get(task.id))?.dueDate).toBe(addDays(today, 1));
  });

  it('refuses a repeat interval out of range', async () => {
    const user = userEvent.setup();
    const { services } = await renderApp('/todo/new');
    await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'Back up photos');
    await user.click(screen.getByRole('checkbox', { name: 'Repeats' }));
    const every = screen.getByRole('spinbutton', { name: 'Every' });
    await user.clear(every);
    await user.type(every, '0');
    await user.click(screen.getByRole('button', { name: 'Save task' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Repeat every 1 to 365.');
    expect((await services.todos.search({})).total).toBe(0);
    expect(unnamedControls()).toEqual([]);
  });

  it('says when a task does not exist', async () => {
    await renderApp(`/todo/${createId()}`);
    expect(await screen.findByRole('heading', { name: 'Task not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to To-Do' })).toBeInTheDocument();
  });

  it('reopens a cancelled repeating task without losing its history', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/todo');
    const today = services.todos.today();
    const task = await seedTask(services, {
      title: 'Stretch',
      dueDate: today,
      repeat: { unit: 'day', interval: 1, until: null },
    });
    const done = ok(await services.todos.complete(task)).task;
    ok(await services.todos.setStatus(done.id, 'cancelled'));
    await router.navigate('/todo/tasks?status=cancelled');
    await user.click(await screen.findByRole('button', { name: 'Reopen “Stretch”' }));
    await waitFor(async () =>
      expect(await services.todos.get(task.id)).toMatchObject({ status: 'pending' }),
    );
    expect((await services.todos.get(task.id))?.dueDate).toBe(addDays(today, 1));
    expect(await services.todos.completions({ taskId: task.id })).toHaveLength(1);
  });
});

describe('task list', () => {
  it('filters by status, text, priority and due window, with an empty state', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/todo');
    const today = services.todos.today();
    await seedTask(services, { title: 'Call plumber', priority: 3, dueDate: today });
    await seedTask(services, { title: 'Read novel', priority: 1 });
    const done = await seedTask(services, { title: 'Pay rent', dueDate: addDays(today, -1) });
    ok(await services.todos.complete(done));
    await router.navigate('/todo/tasks');

    const results = async () =>
      within(await screen.findByRole('list', { name: 'Tasks' }))
        .getAllByRole('link')
        .map((link) => link.textContent);
    expect(await screen.findByRole('heading', { name: '2 tasks' })).toBeInTheDocument();
    expect(await results()).toEqual(['Call plumber', 'Read novel']);
    expect(unnamedControls()).toEqual([]);

    const status = screen.getByRole('group', { name: 'Status' });
    await user.click(within(status).getByRole('button', { name: 'Completed' }));
    expect(within(status).getByRole('button', { name: 'Completed' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await screen.findByRole('heading', { name: '1 task' })).toBeInTheDocument();
    expect(await results()).toEqual(['Pay rent']);
    await user.click(within(status).getByRole('button', { name: 'All' }));
    expect(await screen.findByRole('heading', { name: '3 tasks' })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Priority' }), 'High only');
    expect(await screen.findByRole('heading', { name: '1 task' })).toBeInTheDocument();
    expect(await results()).toEqual(['Call plumber']);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Priority' }), 'Any priority');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Due' }), 'No due date');
    expect(await screen.findByRole('heading', { name: '1 task' })).toBeInTheDocument();
    expect(await results()).toEqual(['Read novel']);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Due' }), 'Any time');

    await user.type(screen.getByRole('searchbox', { name: 'Search tasks' }), 'zebra');
    expect(await screen.findByText('No tasks match.')).toBeInTheDocument();
    expect(router.state.location.search).toContain('q=zebra');
  });

  it('shows an error with a retry when tasks cannot be loaded', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/todo');
    await seedTask(services, { title: 'Call plumber' });
    const search = vi.spyOn(services.todos, 'search').mockRejectedValueOnce(new Error('disk'));
    await router.navigate('/todo/tasks');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Tasks could not be loaded.');
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Call plumber' })).toBeInTheDocument();
    search.mockRestore();
  });
});

describe('groceries home', () => {
  it('shows empty states, refuses a bad budget and creates a list', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/groceries');
    expect(await screen.findByText('No lists yet.')).toBeInTheDocument();
    expect(screen.getByText('No finished lists.')).toBeInTheDocument();
    expect(unnamedControls()).toEqual([]);

    const create = screen.getByRole('button', { name: 'Create list' });
    expect(create).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Weekend shop');
    await user.type(screen.getByRole('textbox', { name: 'Budget' }), 'lots');
    await user.click(create);
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter the budget as an amount');
    expect(await services.groceries.listActive()).toEqual([]);

    await user.clear(screen.getByRole('textbox', { name: 'Budget' }));
    await user.type(screen.getByRole('textbox', { name: 'Budget' }), '25.50');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Currency' }), 'EUR');
    await user.click(create);
    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/^\/groceries\/[0-9a-f-]+$/),
    );
    expect(await screen.findByRole('heading', { name: 'Weekend shop' })).toBeInTheDocument();
    expect(await screen.findByText('This list is empty.')).toBeInTheDocument();
    const [list] = await services.groceries.listActive();
    expect(list).toMatchObject({ name: 'Weekend shop', budgetMinor: 2550, currency: 'EUR' });
  });

  it('shows an error with a retry when lists cannot be loaded', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/todo');
    await seedList(services, 'Party');
    const active = vi
      .spyOn(services.groceries, 'listActive')
      .mockRejectedValueOnce(new Error('disk'));
    await router.navigate('/groceries');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Your lists could not be loaded.');
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: /Party/ })).toBeInTheDocument();
    active.mockRestore();
  });
});

describe('grocery list', () => {
  it('quick-adds and checks items, with filters', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/groceries');
    const list = await seedList(services);
    await router.navigate(`/groceries/${list.id}`);
    const entry = await screen.findByRole('textbox', { name: 'Add an item' });
    const add = screen.getByRole('button', { name: 'Add' });
    expect(add).toBeDisabled();
    await user.type(entry, '2 kg apples{Enter}');
    await user.type(entry, 'eggs x12{Enter}');
    expect(await screen.findByRole('checkbox', { name: 'Bought eggs' })).toBeInTheDocument();
    expect(entry).toHaveValue('');
    expect(screen.getByText('2 kg')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(unnamedControls()).toEqual([]);

    const apples = screen.getByRole('checkbox', { name: 'Bought apples' });
    expect(apples).toHaveAttribute('aria-checked', 'false');
    await user.click(apples);
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'Bought apples' })).toHaveAttribute(
        'aria-checked',
        'true',
      ),
    );
    const show = screen.getByRole('group', { name: 'Show' });
    await user.click(within(show).getByRole('button', { name: /To buy/ }));
    expect(screen.queryByRole('checkbox', { name: 'Bought apples' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Bought eggs' })).toBeInTheDocument();
    await user.click(within(show).getByRole('button', { name: /Bought/ }));
    expect(screen.getByRole('checkbox', { name: 'Bought apples' })).toBeInTheDocument();
    await user.type(screen.getByRole('searchbox', { name: 'Search items' }), 'kiwi');
    expect(await screen.findByText('No items match.')).toBeInTheDocument();

    // Unchecking puts it back to buy.
    await user.clear(screen.getByRole('searchbox', { name: 'Search items' }));
    await user.click(within(show).getByRole('button', { name: /All/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Bought apples' }));
    await waitFor(async () =>
      expect((await services.groceries.getList(list.id))?.purchasedCount).toBe(0),
    );
  });

  it('prices items, shows the budget and warns when over it', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/groceries');
    const list = await seedList(services, 'Weekly shop', 1000);
    ok(await services.groceries.quickAdd(createId(), list.id, '2 kg apples'));
    await router.navigate(`/groceries/${list.id}`);

    await user.click(await screen.findByRole('button', { name: 'Edit apples' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit item' });
    expect(unnamedControls()).toEqual([]);
    await user.type(within(sheet).getByRole('textbox', { name: 'Price each' }), '3.50');
    expect(within(sheet).getByText(`Line total ${usd(700)}`)).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Save item' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Estimate uses 70% of the budget')).toBeInTheDocument();
    expect(screen.queryByText('Over budget.')).not.toBeInTheDocument();

    // A wrong price is refused in the editor.
    await user.click(screen.getByRole('button', { name: 'Edit apples' }));
    const again = await screen.findByRole('dialog', { name: 'Edit item' });
    const price = within(again).getByRole('textbox', { name: 'Price each' });
    await user.clear(price);
    await user.type(price, 'cheap');
    await user.click(within(again).getByRole('button', { name: 'Save item' }));
    expect(await within(again).findByRole('alert')).toHaveTextContent('Enter the price');
    await user.clear(price);
    await user.type(price, '6');
    await user.click(within(again).getByRole('button', { name: 'Save item' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // 2 × 6.00 = 12.00 against a 10.00 budget.
    const warning = await screen.findByText('Over budget.');
    expect(warning.parentElement).toHaveTextContent(
      `Over budget. The estimate is ${usd(200)} more than your budget (120%).`,
    );
    expect(
      screen.getByRole('img', {
        name: (name) =>
          name.replace(/\s/g, ' ') ===
          `${usd(1200)} estimated of a ${usd(1000)} budget, ${usd(0)} bought`,
      }),
    ).toBeInTheDocument();
  });

  it('does not show an infinite percentage for a zero budget', async () => {
    const { services, router } = await renderApp('/groceries');
    const list = await seedList(services, 'Free shop', 0);
    ok(
      await services.groceries.addItem(createId(), list.id, {
        name: 'Bread',
        categoryId: null,
        quantityMilli: 1000,
        unit: '',
        unitPriceMinor: 250,
        notes: '',
      }),
    );
    await router.navigate(`/groceries/${list.id}`);
    const warning = await screen.findByText('Over budget.');
    expect(warning.parentElement).toHaveTextContent(
      `The estimate is ${usd(250)} more than your budget. Remove`,
    );
    expect(document.body).not.toHaveTextContent(/Infinity/);
  });

  it('removes an item with undo', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/groceries');
    const list = await seedList(services);
    ok(await services.groceries.quickAdd(createId(), list.id, 'butter'));
    await router.navigate(`/groceries/${list.id}`);
    await user.click(await screen.findByRole('button', { name: 'Edit butter' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit item' });
    await user.click(within(sheet).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Removed “butter”.')).toBeInTheDocument();
    expect(await screen.findByText('This list is empty.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByRole('checkbox', { name: 'Bought butter' })).toBeInTheDocument();
  });

  it('deletes a list with undo, and archives one into history', async () => {
    const user = userEvent.setup();
    const { services, router } = await renderApp('/groceries');
    const list = await seedList(services, 'Party food');
    const trip = await seedList(services, 'Last Saturday');
    await router.navigate(`/groceries/${list.id}`);

    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('“Party food” and its 0 items are deleted.');
    await user.click(within(dialog).getByRole('button', { name: 'Delete list' }));
    expect(await screen.findByText('Deleted “Party food”.')).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe('/groceries'));
    expect(await services.groceries.getList(list.id)).toBeUndefined();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    const inUse = await screen.findByRole('list', { name: 'Lists in use' });
    await waitFor(() => expect(within(inUse).getAllByRole('link')).toHaveLength(2));

    await router.navigate(`/groceries/${trip.id}`);
    await user.click(await screen.findByRole('button', { name: 'Archive' }));
    expect(
      await screen.findByText('Moved “Last Saturday” to shopping history.'),
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Restore' })).toBeInTheDocument();
    await router.navigate('/groceries');
    const history = await screen.findByRole('list', { name: 'Shopping history' });
    expect(within(history).getByRole('link', { name: /Last Saturday/ })).toBeInTheDocument();
  });

  it('says when a list does not exist', async () => {
    await renderApp(`/groceries/${createId()}`);
    expect(await screen.findByRole('heading', { name: 'List not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Groceries' })).toBeInTheDocument();
  });
});
