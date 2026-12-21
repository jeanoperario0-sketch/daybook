import { expect, test, type Page } from '@playwright/test';
import { PIN, setUpDaybook, unlock } from '../helpers';

/** Words that appear nowhere in the app, so finding one in storage means plaintext leaked. */
const MARKERS = ['Quokka', 'Wombatbody', 'Pelican', 'Narwhal', 'Kumquat', 'Axolotl', 'Capybara'];

const open = async (page: Page, path: string) => {
  await page.goto(path);
  await unlock(page);
};

/** Everything the browser keeps for this origin, as text (binary as Latin-1). */
const dumpStorage = (page: Page) =>
  page.evaluate(async () => {
    const text = (value: unknown): string => {
      if (value instanceof ArrayBuffer) return text(new Uint8Array(value));
      if (ArrayBuffer.isView(value)) {
        const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        let out = '';
        for (const byte of bytes) out += String.fromCharCode(byte);
        return out;
      }
      if (value instanceof Blob) return '[blob]';
      if (typeof CryptoKey !== 'undefined' && value instanceof CryptoKey) return '[CryptoKey]';
      if (value && typeof value === 'object') {
        return Object.entries(value as Record<string, unknown>)
          .map(([key, item]) => `${key}=${text(item)}`)
          .join('|');
      }
      return String(value);
    };
    const parts: { where: string; text: string }[] = [];
    for (const info of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(info.name!);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const store of Array.from(db.objectStoreNames)) {
        const [values, keys] = await Promise.all(
          ['getAll', 'getAllKeys'].map(
            (method) =>
              new Promise<unknown[]>((resolve, reject) => {
                const request = (
                  db.transaction(store).objectStore(store) as unknown as Record<
                    string,
                    () => IDBRequest<unknown[]>
                  >
                )[method]!();
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
              }),
          ),
        );
        parts.push({ where: `idb:${info.name}/${store}`, text: text(keys) + text(values) });
      }
      db.close();
    }
    for (const [name, storage] of [
      ['localStorage', localStorage],
      ['sessionStorage', sessionStorage],
    ] as const) {
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i)!;
        parts.push({ where: `${name}:${key}`, text: `${key}=${storage.getItem(key)}` });
      }
    }
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const response = await cache.match(request);
        const body = response ? new Uint8Array(await response.arrayBuffer()) : new Uint8Array();
        parts.push({ where: `cache:${name}:${request.url}`, text: request.url + text(body) });
      }
    }
    parts.push({ where: 'cookie', text: document.cookie });
    return parts;
  });

test('keeps personal data off the network, out of storage in plaintext, and off locked screens', async ({
  page,
  baseURL,
}) => {
  const requests: { method: string; url: string; body: string | null }[] = [];
  page.on('request', (request) =>
    requests.push({ method: request.method(), url: request.url(), body: request.postData() }),
  );
  const consoleMessages: string[] = [];
  page.on('console', (message) => consoleMessages.push(message.text()));

  const recoveryKey = await setUpDaybook(page, '/journal/new');
  const main = page.getByRole('main');

  await page.getByLabel('Title').fill(MARKERS[0]!);
  await page.getByLabel('Entry text').fill(`${MARKERS[1]} by the harbour.`);
  await expect(page.getByText(/^Saved at/)).toBeVisible({ timeout: 10_000 });

  await open(page, '/todo');
  await main.getByLabel('New task').fill(MARKERS[2]!);
  await main.getByRole('button', { name: 'Add task' }).click();
  await expect(main.getByText(MARKERS[2]!)).toBeVisible();

  await open(page, '/groceries');
  await main.getByLabel('Name').fill(MARKERS[3]!);
  await main.getByRole('button', { name: 'Create list' }).click();
  await main.getByLabel('Add an item').fill(MARKERS[4]!);
  await main.getByLabel('Add an item').press('Enter');
  await expect(main.getByText(MARKERS[4]!)).toBeVisible();

  await open(page, '/habits/new');
  await page.getByLabel('Name').fill(MARKERS[5]!);
  await page.getByRole('button', { name: 'Create habit' }).click();
  await expect(main.getByRole('heading', { name: MARKERS[5]! })).toBeVisible();

  await open(page, '/goals/new');
  await page.getByLabel('Goal', { exact: true }).fill(MARKERS[6]!);
  await page.getByLabel('Target', { exact: true }).fill('10');
  await page.getByRole('button', { name: 'Create goal' }).click();
  await expect(main.getByRole('heading', { name: MARKERS[6]! })).toBeVisible();

  // Let the last write reach storage, then lock.
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Daybook is locked' })).toBeVisible();

  // Locked: nothing personal is in the page.
  const lockedHtml = await page.content();
  for (const marker of MARKERS) expect(lockedHtml).not.toContain(marker);

  // Storage: no marker, PIN or recovery key in plaintext anywhere this origin keeps data.
  const stored = await dumpStorage(page);
  expect(stored.length).toBeGreaterThan(3);
  const recoveryCompact = recoveryKey.replaceAll('-', '');
  const leaks = stored.flatMap(({ where, text }) =>
    [...MARKERS, recoveryKey, recoveryCompact, `pin=${PIN}`, `"${PIN}"`]
      .filter((secret) => text.includes(secret))
      .map((secret) => `${secret} in ${where}`),
  );
  expect(leaks).toEqual([]);

  // Network: only this origin, only GET (the app has no server to send anything to).
  const origin = new URL(baseURL!).origin;
  const offending = requests.filter(
    (request) =>
      (!request.url.startsWith(origin) &&
        !request.url.startsWith('data:') &&
        !request.url.startsWith('blob:')) ||
      request.method !== 'GET' ||
      request.body !== null ||
      MARKERS.some((marker) => request.url.includes(marker)),
  );
  expect(offending).toEqual([]);

  // Logs: nothing at all, so nothing personal.
  expect(consoleMessages).toEqual([]);
});
