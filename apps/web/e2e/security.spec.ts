import { expect, test } from '@playwright/test';
import { PIN, setUpDaybook, unlock } from './helpers';

test('setup, reload locks, a wrong PIN is refused and the right one unlocks', async ({ page }) => {
  await setUpDaybook(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Daybook is locked' })).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);

  await page.getByLabel('PIN', { exact: true }).pressSequentially('000001');
  await expect(page.getByText(/That PIN is not right. 4 tries left/)).toBeVisible({
    timeout: 20_000,
  });

  await unlock(page);
  await expect(page).toHaveTitle('Dashboard · Daybook', { timeout: 20_000 });
});

test('locks by hand and reopens with the PIN', async ({ page }) => {
  await setUpDaybook(page);
  const lockButton = page
    .getByRole('button', { name: 'Lock Daybook' })
    .locator('visible=true')
    .first();
  await lockButton.click();
  await unlock(page);
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible({
    timeout: 20_000,
  });
});

test('recovers a forgotten PIN with the recovery key, offline', async ({ page, context }) => {
  const recoveryKey = await setUpDaybook(page);
  await page.reload();
  // Offline use starts once the service worker holds the app's files.
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20_000 });
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Forgot your PIN?' }).click();
  await page.getByLabel('Recovery key').fill(recoveryKey.toLowerCase());
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('New PIN', { exact: true }).pressSequentially('730264');
  await page.getByLabel('Confirm new PIN').pressSequentially('730264');
  await expect(page).toHaveTitle('Dashboard · Daybook', { timeout: 20_000 });
  await context.setOffline(false);
});

test('stores the database and key vault only as ciphertext', async ({ page }) => {
  const recoveryKey = await setUpDaybook(page);
  // Settle any write still in flight.
  await page.waitForTimeout(500);

  const stored = await page.evaluate(async () => {
    const read = (name: string, store: string) =>
      new Promise<unknown[]>((resolve, reject) => {
        const open = indexedDB.open(name);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const request = open.result.transaction(store).objectStore(store).getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        };
      });
    const images = (await read('daybook-database', 'images')) as {
      ciphertext: ArrayBuffer | Uint8Array;
    }[];
    const vault = await read('daybook-vault', 'records');
    const keys = (await read('daybook-device-keys', 'keys')) as CryptoKey[];
    const bytes = new Uint8Array(images[0]!.ciphertext as ArrayBuffer);
    const head = String.fromCharCode(...bytes.subarray(0, 16));
    let ascii = '';
    for (const byte of bytes) ascii += byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '.';
    return {
      imageCount: images.length,
      size: bytes.length,
      head,
      containsSchema: ascii.includes('CREATE TABLE') || ascii.includes('journal_entries'),
      vault: JSON.stringify(vault),
      deviceKeyExtractable: keys.map((key) => key.extractable),
    };
  });

  expect(stored.imageCount).toBe(1);
  expect(stored.size).toBeGreaterThan(4096);
  expect(stored.head).not.toContain('SQLite format 3');
  expect(stored.containsSchema).toBe(false);
  expect(stored.vault).not.toContain(PIN);
  expect(stored.vault).not.toContain(recoveryKey);
  expect(stored.vault).not.toContain('daybook-key-vault');
  expect(stored.deviceKeyExtractable).toEqual([false]);
});

test('a second tab is refused while the first holds the database', async ({ page, context }) => {
  await setUpDaybook(page);
  const second = await context.newPage();
  await second.goto('/');
  await unlock(second);
  await expect(second.getByText(/open in another tab/)).toBeVisible({ timeout: 20_000 });
});

test('writes nothing to the browser console', async ({ page }) => {
  const messages: string[] = [];
  page.on('console', (message) => {
    // Vite preview and Workbox print nothing in production; anything here is ours.
    messages.push(`${message.type()}: ${message.text()}`);
  });
  await setUpDaybook(page);
  await page.reload();
  await unlock(page);
  await expect(page).toHaveTitle('Dashboard · Daybook', { timeout: 20_000 });
  expect(messages).toEqual([]);
});
