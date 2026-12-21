import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/**
 * Times the app with a large diary (3,000 entries, 20 photos of 350 KB, 400
 * tasks, 120 events this month, 6 habits with a year of history), restored
 * from a backup made by packages/application/src/perf-fixture.test.ts.
 * The mobile project runs with the CPU slowed 4× to stand in for a mid-range
 * phone. Runs only when DAYBOOK_PERF_DIR names the fixture folder.
 */
const DIR = process.env['DAYBOOK_PERF_DIR'];
const PIN = '739164';

test.skip(!DIR || !existsSync(join(DIR, 'large.daybook')), 'no performance fixture');
test.setTimeout(600_000);

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1024) < 768;

async function navigateTo(page: Page, title: string) {
  if (!isMobile(page)) {
    await page.getByRole('complementary').getByRole('link', { name: title, exact: true }).click();
    return;
  }
  const tabBar = page.getByRole('navigation', { name: 'Main' }).last();
  const tab = tabBar.getByRole('link', { name: title, exact: true });
  if (await tab.count()) return tab.click();
  await tabBar.getByRole('button', { name: 'More' }).click();
  await page
    .getByRole('dialog')
    .getByRole('link', { name: new RegExp(`^${title}`) })
    .click();
}

let step = 0;
const timed = async (work: () => Promise<unknown>) => {
  const start = Date.now();
  await work();
  const ms = Date.now() - start;
  step += 1;
  process.stdout.write(`step ${step}: ${ms} ms\n`);
  return ms;
};

const heapMb = async (page: Page) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('HeapProfiler.collectGarbage');
  const { metrics } = await cdp.send('Performance.getMetrics');
  await cdp.detach();
  const used = metrics.find((metric) => metric.name === 'JSHeapUsedSize')?.value ?? 0;
  return Math.round(used / 1024 / 1024);
};

test('large diary: restore, start, unlock, journal, search, calendar, photos, memory', async ({
  page,
}, info) => {
  const { recoveryKey } = JSON.parse(readFileSync(join(DIR!, 'large.json'), 'utf8')) as {
    recoveryKey: string;
  };
  const backup = readFileSync(join(DIR!, 'large.daybook'));
  if (isMobile(page)) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  const results: Record<string, number> = {};

  await page.goto('/');
  await page.getByRole('button', { name: 'Restore from a backup' }).click();
  const form = page.getByRole('form', { name: 'Choose a backup' });
  await form.getByLabel('Backup file').setInputFiles({
    name: 'large.daybook',
    mimeType: 'application/octet-stream',
    buffer: backup,
  });
  await form.getByLabel('Recovery key').fill(recoveryKey);
  results['checkBackupMs'] = await timed(async () => {
    await form.getByRole('button', { name: 'Check the backup' }).click();
    await expect(page.getByRole('heading', { name: 'This backup is complete' })).toBeVisible({
      timeout: 300_000,
    });
  });
  await page.getByRole('button', { name: 'Choose a PIN' }).click();
  await page.getByLabel('Choose a six-digit PIN').pressSequentially(PIN);
  results['setupAndRestoreMs'] = await timed(async () => {
    await page.getByLabel('Type it again').pressSequentially(PIN);
    await expect(page.getByRole('navigation').first()).toBeVisible({ timeout: 300_000 });
  });

  // Cold start of the installed app (service worker cache) to the lock screen.
  results['coldStartToLockScreenMs'] = await timed(async () => {
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Daybook is locked' })).toBeVisible({
      timeout: 60_000,
    });
  });
  results['unlockToDashboardMs'] = await timed(async () => {
    await page.getByLabel('PIN', { exact: true }).pressSequentially(PIN);
    await expect(page).toHaveTitle('Dashboard · Daybook', { timeout: 120_000 });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
  results['heapAfterUnlockMb'] = await heapMb(page);

  results['journalHomeMs'] = await timed(async () => {
    await navigateTo(page, 'Journal');
    await expect(
      page
        .getByRole('main')
        .getByRole('link', { name: /Lighthouse album/ })
        .first(),
    ).toBeVisible({
      timeout: 60_000,
    });
  });
  await page.getByRole('main').getByRole('link', { name: 'Search entries' }).click();
  results['searchMs'] = await timed(async () => {
    await page.getByLabel('Search titles and text').fill('lantern ferry');
    await expect(page.getByRole('main').getByRole('heading', { name: /^[\d,]+ entr/ })).toBeVisible(
      {
        timeout: 60_000,
      },
    );
  });
  results['searchNoMatchMs'] = await timed(async () => {
    await page.getByLabel('Search titles and text').fill('volcano');
    await expect(page.getByRole('main').getByText('No entries match.')).toBeVisible({
      timeout: 60_000,
    });
  });

  results['openAlbumWith20PhotosMs'] = await timed(async () => {
    await page.getByLabel('Search titles and text').fill('Lighthouse album');
    await page
      .getByRole('main')
      .getByRole('link', { name: /Lighthouse album/ })
      .first()
      .click();
    const prints = page.getByRole('list', { name: 'Photos' }).locator('img');
    await expect(prints).toHaveCount(20, { timeout: 60_000 });
    await expect
      .poll(
        () =>
          prints.evaluateAll(
            (images) =>
              images.filter(
                (img) =>
                  (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
              ).length,
          ),
        {
          timeout: 60_000,
        },
      )
      .toBe(20);
  });
  results['openPhotoViewerMs'] = await timed(async () => {
    await page.getByRole('list', { name: 'Photos' }).getByRole('button').first().click();
    const full = page.getByRole('dialog').locator('img').first();
    await expect
      .poll(
        () =>
          full.evaluate(
            (img) =>
              (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0,
          ),
        {
          timeout: 60_000,
        },
      )
      .toBe(true);
  });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The entry editor is full screen on a phone (no tab bar): go back to the search page first.
  await page.goBack();
  await expect(page.getByLabel('Search titles and text')).toBeVisible();

  results['calendarMonthMs'] = await timed(async () => {
    await navigateTo(page, 'Calendar');
    await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible();
    await expect(
      page
        .getByRole('main')
        .getByText(/lantern|ferry|harbour|gulls|lamp|tide/i)
        .first(),
    ).toBeVisible({
      timeout: 60_000,
    });
  });
  results['todoMs'] = await timed(async () => {
    await navigateTo(page, 'To-Do');
    await expect(
      page
        .getByRole('main')
        .getByText(/open tasks/)
        .first(),
    ).toBeVisible({ timeout: 60_000 });
  });
  results['habitsMs'] = await timed(async () => {
    await navigateTo(page, 'Habits');
    await expect(page.getByRole('main').getByText('Habit 6').first()).toBeVisible({
      timeout: 60_000,
    });
  });
  results['heapAfterTourMb'] = await heapMb(page);

  info.annotations.push({ type: 'performance', description: JSON.stringify(results) });
  // Generous ceilings: they catch regressions, the report gives the measured numbers.
  const ceiling = isMobile(page) ? 4 : 1;
  expect(results['coldStartToLockScreenMs']).toBeLessThan(5_000 * ceiling);
  expect(results['journalHomeMs']).toBeLessThan(3_000 * ceiling);
  expect(results['searchMs']).toBeLessThan(3_000 * ceiling);
  expect(results['calendarMonthMs']).toBeLessThan(3_000 * ceiling);
  expect(results['heapAfterTourMb']).toBeLessThan(400);
});
