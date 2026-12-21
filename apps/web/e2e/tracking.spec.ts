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

/** Opening a URL starts the app again, which locks it. */
const open = async (page: Page, path: string) => {
  await page.goto(path);
  await unlock(page);
};

test('tracks mood, habits, goals and events offline, and keeps them after a restart', async ({
  page,
  context,
}) => {
  await setUpDaybook(page, '/mood');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'How is today?' })).toBeVisible();
  await goOffline(page, context);
  const today = await localToday(page);

  // Mood: one primary mood a day, changed in place.
  const scale = main.getByRole('radiogroup', { name: /^Mood for/ });
  await scale.getByRole('radio', { name: 'Good' }).click();
  await main.getByRole('button', { name: 'Log mood' }).click();
  await expect(page.getByText('Logged “Good”.')).toBeVisible();
  await scale.getByRole('radio', { name: 'Great' }).click();
  await main.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Mood updated.')).toBeVisible();

  // Habits: create one and tick today.
  await open(page, '/habits/new');
  await page.getByLabel('Name').fill('Stretch');
  await page.getByRole('button', { name: 'Create habit' }).click();
  await expect(main.getByRole('heading', { name: 'Stretch' })).toBeVisible();
  await main.getByRole('link', { name: 'Habits' }).click();
  const tick = main.getByRole('button', { name: 'Stretch: done today' });
  await tick.click();
  await expect(tick).toHaveAttribute('aria-pressed', 'true');
  await expect(main.getByText('1 in a row')).toBeVisible();

  // Goals: a measurable goal with a recorded value.
  await open(page, '/goals/new');
  await page.getByLabel('Goal', { exact: true }).fill('Run 50 km');
  await page.getByLabel('Target', { exact: true }).fill('50');
  await page.getByLabel(/^Unit/).fill('km');
  await page.getByRole('button', { name: 'Create goal' }).click();
  await expect(main.getByRole('heading', { name: 'Run 50 km' })).toBeVisible();
  await page.getByLabel(/^Where you are/).fill('12.5');
  await main.getByRole('button', { name: 'Record' }).click();
  await expect(main.getByText('12.5 km of 50 km')).toBeVisible();
  await expect(main.getByText('25%').first()).toBeVisible();

  // Calendar: an event on today's timeline.
  await open(page, `/calendar?view=day&date=${today}`);
  await main.getByRole('button', { name: 'New event' }).first().click();
  await page.getByLabel('Title').fill('Dentist');
  await page.getByRole('button', { name: 'Add event' }).click();
  await expect(main.getByRole('list', { name: /^Events for/ })).toContainText('Dentist');

  // Everything is still there after a restart, and the dashboard brings it together.
  await open(page, '/');
  await expect(main.getByRole('region', { name: 'Today’s mood' })).toContainText('Great', {
    timeout: 20_000,
  });
  await expect(main.getByRole('list', { name: 'Habits today' })).toContainText('Stretch');
  await expect(main.getByRole('list', { name: 'Active goals' })).toContainText('Run 50 km');
  await expect(main.getByRole('list', { name: 'Events today' })).toContainText('Dentist');

  // The month marks today's mood and event.
  await open(page, `/calendar?date=${today}`);
  await expect(main.getByRole('button', { name: /1 event, mood Great$/ })).toBeVisible({
    timeout: 20_000,
  });
});
