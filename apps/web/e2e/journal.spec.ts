import { expect, test } from '@playwright/test';
import { setUpDaybook, unlock } from './helpers';

test('writes, autosaves, finds and deletes an entry, all offline', async ({ page, context }) => {
  await setUpDaybook(page, '/journal');
  await expect(page.getByText('Your journal is empty.')).toBeVisible();
  // Wait until the service worker controls the page, then cut the network.
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20_000 });
  await context.setOffline(true);

  const main = page.getByRole('main');
  await main.getByRole('link', { name: 'New entry' }).click();
  await page.getByLabel('Title').fill('Harbour walk');
  await page.getByLabel('Entry text').fill('Gulls over the **water** at dusk.');
  await page.getByLabel('Add a tag').fill('sea');
  await page.getByLabel('Add a tag').press('Enter');
  await page.getByRole('button', { name: 'Favorite' }).click();
  await expect(page.getByText(/^Saved at/)).toBeVisible({ timeout: 10_000 });
  const entryUrl = page.url();

  // Autosaved text survives a restart.
  await page.reload();
  await unlock(page);
  await expect(page.getByLabel('Title')).toHaveValue('Harbour walk', { timeout: 20_000 });
  expect(page.url()).toBe(entryUrl);
  await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(page).toHaveURL('/journal');
  await expect(page.getByText('Entry saved')).toBeVisible();
  await expect(main.getByText('1 entry · 1 favorite', { exact: true })).toBeVisible();
  await expect(main.getByRole('list', { name: 'Recent entries' })).toContainText('Harbour walk');

  // Search and filters.
  await main.getByRole('link', { name: 'Search entries' }).click();
  await page.getByLabel('Search titles and text').fill('wat');
  await expect(main.getByRole('heading', { name: '1 entry' })).toBeVisible();
  await expect(main.locator('mark')).toHaveText('water');
  await page.getByLabel('Search titles and text').fill('volcano');
  await expect(main.getByText('No entries match.')).toBeVisible();
  await page.getByLabel('Search titles and text').fill('');
  if (await page.getByRole('button', { name: /^Filters/ }).isVisible()) {
    await page.getByRole('button', { name: /^Filters/ }).click();
  }
  await page.getByRole('button', { name: 'Favorites only' }).click();
  await expect(page).toHaveURL(/favorites=1/);
  await expect(main.getByRole('heading', { name: '1 entry' })).toBeVisible();

  // The calendar shows the same entry under its day.
  await main.getByRole('link', { name: 'Journal' }).click();
  await main
    .getByRole('list', { name: 'Entries per day' })
    .getByRole('link', { name: /: 1 entry$/ })
    .click();
  await expect(page).toHaveURL(/\/calendar\?date=/);
  await expect(main.getByRole('list', { name: /^Entries for/ })).toContainText('Harbour walk');

  // Delete with confirmation, then undo.
  await main.getByRole('link', { name: /Harbour walk/ }).click();
  await page.getByRole('button', { name: 'Delete entry' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete entry' }).click();
  await expect(page).toHaveURL('/journal');
  await expect(page.getByText('Entry deleted')).toBeVisible();
  await expect(main.getByText('Your journal is empty.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Entry restored')).toBeVisible();
  await expect(main.getByRole('list', { name: 'Recent entries' })).toContainText('Harbour walk');

  await context.setOffline(false);
});

test('saves the entry when the person leaves straight after typing', async ({ page }) => {
  await setUpDaybook(page, '/journal/new');
  await page.getByLabel('Title').fill('Typed then left');
  await page.getByRole('main').getByRole('link', { name: 'Journal' }).click();
  await expect(page).toHaveURL('/journal');
  await expect(page.getByRole('main').getByRole('list', { name: 'Drafts' })).toContainText(
    'Typed then left',
  );
});

test('switches to the dark theme and keeps it after restart', async ({ page }) => {
  await setUpDaybook(page, '/settings');
  await page.getByText('Dark', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  // Applied before unlock, on the lock screen.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await unlock(page);
});
