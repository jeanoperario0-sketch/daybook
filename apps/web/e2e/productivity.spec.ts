import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { setUpDaybook, unlock } from './helpers';

const localToday = (page: Page) =>
  page.evaluate(() => {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });

const goOffline = async (page: Page, context: BrowserContext) => {
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20_000 });
  await context.setOffline(true);
};

test('plans, completes and repeats tasks, all offline', async ({ page, context }) => {
  await setUpDaybook(page, '/todo');
  const main = page.getByRole('main');
  await expect(main.getByText('Nothing due today.')).toBeVisible();
  await goOffline(page, context);
  const today = await localToday(page);

  // Quick entry: due today.
  await main.getByLabel('New task').fill('Buy stamps');
  await main.getByRole('button', { name: 'Add task' }).click();
  await expect(main.getByRole('list', { name: "Today's tasks" })).toContainText('Buy stamps');

  // A weekly task from the full form.
  await main.getByRole('link', { name: 'New task' }).click();
  await page.getByLabel('Title').fill('Take out the bins');
  await page.getByLabel('Due date').fill(today);
  await page.getByRole('radio', { name: 'High' }).check({ force: true });
  await page.getByLabel('Repeats').check();
  await page.getByLabel('Unit').selectOption('week');
  await page.getByRole('button', { name: 'Save task' }).click();
  await expect(page).toHaveURL('/todo');
  const todayList = main.getByRole('list', { name: "Today's tasks" });
  await expect(todayList).toContainText('Take out the bins');
  await expect(todayList).toContainText('Every week');
  await expect(main.getByText('2 open tasks · 2 due today', { exact: true })).toBeVisible();

  // Completing a repeating task moves it to next week; Undo brings it back.
  await main.getByRole('button', { name: 'Complete “Take out the bins”' }).click();
  await expect(page.getByText(/Completed “Take out the bins”\. Next due/)).toBeVisible();
  await expect(main.getByRole('list', { name: 'Upcoming tasks' })).toContainText(
    'Take out the bins',
  );
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(todayList).toContainText('Take out the bins');

  // A one-off task completes for good and lands in the history.
  await main.getByRole('button', { name: 'Complete “Buy stamps”' }).click();
  await expect(main.getByRole('list', { name: 'Recently completed' })).toContainText('Buy stamps');
  await expect(main.getByText('Completed this week').locator('..')).toContainText('1');

  // Everything is still there after a restart.
  await page.reload();
  await unlock(page);
  await expect(main.getByRole('list', { name: 'Recently completed' })).toContainText('Buy stamps', {
    timeout: 20_000,
  });
  await expect(main.getByRole('list', { name: "Today's tasks" })).toContainText(
    'Take out the bins',
  );

  // Search and filters.
  await main.getByRole('link', { name: 'All tasks' }).click();
  await page.getByLabel('Search tasks').fill('bins');
  await expect(main.getByRole('heading', { name: '1 task' })).toBeVisible();
  await page.getByLabel('Search tasks').fill('');
  await main.getByRole('button', { name: 'Completed' }).click();
  await expect(page).toHaveURL(/status=completed/);
  await expect(main.getByRole('list', { name: 'Tasks' })).toContainText('Buy stamps');

  // The calendar reads the same task; nothing is copied.
  await page.goto(`/calendar?date=${today}`);
  await unlock(page);
  await expect(main.getByRole('list', { name: /^Tasks for/ })).toContainText('Take out the bins', {
    timeout: 20_000,
  });

  // Delete with confirmation, then undo.
  await main
    .getByRole('list', { name: /^Tasks for/ })
    .getByRole('link', { name: 'Take out the bins' })
    .first()
    .click();
  await expect(page.getByLabel('Title')).toHaveValue('Take out the bins');
  await main.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete task' }).click();
  await expect(page).toHaveURL('/todo');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(main.getByRole('list', { name: "Today's tasks" })).toContainText(
    'Take out the bins',
  );

  await context.setOffline(false);
});

test('shops from a list with a budget and keeps the history, all offline', async ({
  page,
  context,
}) => {
  await setUpDaybook(page, '/groceries');
  const main = page.getByRole('main');
  await expect(main.getByText('No lists yet.')).toBeVisible();
  await goOffline(page, context);

  await main.getByLabel('Name').fill('Weekly shop');
  await main.getByLabel('Budget').fill('10');
  await main.getByLabel('Currency').selectOption('USD');
  await main.getByRole('button', { name: 'Create list' }).click();
  await expect(main.getByRole('heading', { name: 'Weekly shop' })).toBeVisible();

  for (const text of ['2 kg apples', 'milk', 'eggs x12']) {
    await main.getByLabel('Add an item').fill(text);
    await main.getByLabel('Add an item').press('Enter');
    await expect(main.getByLabel('Add an item')).toHaveValue('');
  }
  await expect(main.getByRole('button', { name: 'All 3' })).toBeVisible();

  // Prices: 2 kg × $2.50 and 1 × $6.00 come to $11.00, over the $10.00 budget.
  await main.getByRole('button', { name: 'Edit apples' }).click();
  await page.getByLabel('Price each').fill('2.50');
  await expect(page.getByText('Line total $5.00')).toBeVisible();
  await page.getByRole('button', { name: 'Save item' }).click();
  await main.getByRole('button', { name: 'Edit milk' }).click();
  await page.getByLabel('Price each').fill('6');
  await page.getByRole('dialog').getByLabel('Category').selectOption({ label: 'Dairy and Eggs' });
  await page.getByRole('button', { name: 'Save item' }).click();
  await expect(main.getByText('Over budget.')).toBeVisible();
  await expect(main.getByRole('region', { name: 'Dairy and Eggs' })).toContainText('milk');

  // Check off apples: bought $5.00, still to buy $6.00.
  await main.getByRole('checkbox', { name: 'Bought apples' }).click();
  await expect(main.getByRole('checkbox', { name: 'Bought apples' })).toBeChecked();
  const totals = main.getByRole('complementary');
  await expect(totals.getByText('Bought').first().locator('..')).toContainText('$5.00');
  await expect(totals.getByText('Still to buy').first().locator('..')).toContainText('$6.00');
  await main.getByRole('button', { name: 'Bought 1' }).click();
  await expect(main.getByRole('checkbox', { name: /^Bought / })).toHaveCount(1);
  await main.getByRole('button', { name: 'All 3' }).click();

  // Archive into the shopping history, which survives a restart.
  await main.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText('Moved “Weekly shop” to shopping history.')).toBeVisible();
  await main.getByRole('link', { name: 'Groceries' }).click();
  const history = main.getByRole('list', { name: 'Shopping history' });
  await expect(history).toContainText('Weekly shop');
  await expect(history).toContainText('$5.00');
  await page.reload();
  await unlock(page);
  await expect(history).toContainText('Weekly shop', { timeout: 20_000 });

  // Duplicate for the next trip: same items, none bought.
  await history.getByRole('link', { name: /Weekly shop/ }).click();
  await main.getByRole('button', { name: 'Duplicate' }).click();
  await expect(main.getByRole('heading', { name: 'Weekly shop (copy)' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'To buy 3' })).toBeVisible();

  await context.setOffline(false);
});
