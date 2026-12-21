import { expect, test, type Page } from '@playwright/test';
import { setUpDaybook } from './helpers';

const areas = [
  { title: 'Journal', path: '/journal' },
  { title: 'Calendar', path: '/calendar' },
  { title: 'To-Do', path: '/todo' },
  { title: 'Groceries', path: '/groceries' },
  { title: 'Mood Tracker', path: '/mood' },
  { title: 'Habits', path: '/habits' },
  { title: 'Goals', path: '/goals' },
  { title: 'Settings', path: '/settings' },
] as const;

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1024) < 768;

/** Opens an area the way a person would on the current layout. */
async function navigateTo(page: Page, title: string) {
  if (!isMobile(page)) {
    await page.getByRole('complementary').getByRole('link', { name: title, exact: true }).click();
    return;
  }
  const tabBar = page.getByRole('navigation', { name: 'Main' }).last();
  // count() does not wait, so wait for the shell to render first.
  await expect(tabBar).toBeVisible();
  const tab = tabBar.getByRole('link', { name: title, exact: true });
  if (await tab.count()) {
    await tab.click();
    return;
  }
  await tabBar.getByRole('button', { name: 'More' }).click();
  await page
    .getByRole('dialog')
    .getByRole('link', { name: new RegExp(`^${title}`) })
    .click();
}

test('dashboard loads with today and every area', async ({ page }) => {
  await setUpDaybook(page);
  await expect(page).toHaveTitle('Dashboard · Daybook');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  for (const area of areas) {
    await expect(
      page.getByRole('main').getByRole('link', { name: new RegExp(area.title) }),
    ).toBeVisible();
  }
});

test('every area is reachable through navigation', async ({ page }) => {
  await setUpDaybook(page);
  for (const area of areas) {
    await navigateTo(page, area.title);
    await expect(page).toHaveURL(area.path);
    await expect(page.getByRole('heading', { level: 1, name: area.title })).toBeVisible();
  }
});

test('layout matches the screen size', async ({ page }) => {
  await setUpDaybook(page);
  const sidebar = page.getByRole('complementary');
  const tabBar = page.getByRole('navigation', { name: 'Main' }).last();
  if (isMobile(page)) {
    await expect(sidebar).toBeHidden();
    await expect(tabBar).toBeVisible();
    await expect(tabBar.getByRole('button', { name: 'More' })).toBeVisible();
  } else {
    await expect(sidebar).toBeVisible();
    await expect(page.getByRole('button', { name: 'More' })).toBeHidden();
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
});

test('deep links load directly', async ({ page }) => {
  await setUpDaybook(page, '/goals');
  await expect(page.getByRole('heading', { level: 1, name: 'Goals' })).toBeVisible();
});

test('serves a valid web app manifest and registers a service worker', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();

  const response = await request.get(href!);
  expect(response.ok()).toBe(true);
  const manifest = (await response.json()) as {
    name: string;
    display: string;
    start_url: string;
    icons: { src: string; sizes: string; purpose?: string }[];
  };
  expect(manifest.name).toBe('Daybook');
  expect(manifest.display).toBe('standalone');
  expect(manifest.start_url).toBe('./');
  for (const icon of manifest.icons) {
    expect((await request.get(`/${icon.src}`)).ok(), icon.src).toBe(true);
  }

  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(scope).toBe('http://localhost:4173/');
});

test('serves the install page with a link to the newest Android app', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20_000 });
  // The service worker must hand the install page through, not answer with the app.
  await page.goto('/install/');
  await expect(page).toHaveTitle('Install Daybook');
  await expect(page.getByRole('link', { name: 'Download for Android' })).toHaveAttribute(
    'href',
    'https://github.com/jeanoperario0-sketch/daybook/releases/latest/download/daybook.apk',
  );
  await expect(page.getByRole('link', { name: 'Add to Obtainium' })).toHaveAttribute(
    'href',
    'obtainium://add/https://github.com/jeanoperario0-sketch/daybook',
  );
  await page.getByRole('link', { name: 'Use Daybook in your browser instead' }).click();
  await expect(page.getByRole('heading', { name: /Choose a PIN|Daybook is locked/ })).toBeVisible();
});
