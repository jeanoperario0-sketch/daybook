import { expect, test } from '@playwright/test';
import { setUpDaybook, unlock } from '../helpers';

test('locks by itself after five minutes without activity, and unlocks to the same data', async ({
  page,
}) => {
  await setUpDaybook(page, '/journal/new');
  await page.getByLabel('Title').fill('Before the timeout');
  await page.getByLabel('Entry text').fill('Still here after locking.');
  await expect(page.getByText(/^Saved at/)).toBeVisible({ timeout: 10_000 });
  await page.goto('/journal');
  await unlock(page);
  await expect(page.getByRole('main').getByText('Before the timeout').first()).toBeVisible();

  // Take over the page's clock from here on, then let the idle time pass.
  await page.clock.install();
  // A key press counts as activity and restarts the idle timer under the installed clock.
  await page.keyboard.press('Shift');
  await page.clock.runFor(4 * 60_000);
  await expect(page.getByRole('heading', { name: 'Daybook is locked' })).toBeHidden();
  await page.clock.runFor(2 * 60_000);
  await expect(page.getByRole('heading', { name: 'Daybook is locked' })).toBeVisible();
  await expect(page.getByRole('main').getByText('Before the timeout')).toHaveCount(0);

  await page.clock.resume();
  await unlock(page);
  await expect(page.getByRole('main').getByText('Before the timeout').first()).toBeVisible({
    timeout: 20_000,
  });
});
