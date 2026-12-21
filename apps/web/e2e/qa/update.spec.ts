import { expect, test } from '@playwright/test';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { PIN, setUpDaybook, unlock } from '../helpers';

/**
 * A new version is published while Daybook is open. It must download in the
 * background, never replace the page while Daybook is unlocked, install by
 * itself as soon as Daybook locks, and keep the data intact.
 */
const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

let folder = '';
let root = '';
let server: Server;
let origin = '';

test.beforeAll(async () => {
  const dist = resolve(import.meta.dirname, '../../dist');
  root = mkdtempSync(join(tmpdir(), 'daybook-update-'));
  // Version 1 is the current build; version 2 is the same build with a changed page,
  // which gives its service worker a new revision for index.html.
  for (const version of ['v1', 'v2']) cpSync(dist, join(root, version), { recursive: true });
  const v2 = join(root, 'v2');
  const html = readFileSync(join(v2, 'index.html'), 'utf8');
  writeFileSync(
    join(v2, 'index.html'),
    html.replace('<head>', '<head><meta name="daybook-test-build" content="2">'),
  );
  const sw = readFileSync(join(v2, 'sw.js'), 'utf8');
  writeFileSync(
    join(v2, 'sw.js'),
    sw.replace(/(\{url:"index\.html",revision:")[0-9a-f]+/, '$1updatedupdatedupdated'),
  );
  folder = join(root, 'v1');

  server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://x').pathname;
    const file = join(folder, path.endsWith('/') ? 'index.html' : path);
    try {
      const body = readFileSync(file);
      response.writeHead(200, {
        'content-type': types[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-cache',
      });
      response.end(body);
    } catch {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(readFileSync(join(folder, 'index.html')));
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  origin = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

test.afterAll(async () => {
  await new Promise((done) => server.close(done));
  rmSync(root, { recursive: true, force: true });
});

test('installs a new version by itself once Daybook locks, and keeps the data', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await setUpDaybook(page, `${origin}/journal`);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20_000 });

  await page.getByRole('main').getByRole('link', { name: 'New entry' }).click();
  await page.getByLabel('Title').fill('Before the update');
  await page.getByLabel('Entry text').fill('Written in version one.');
  await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(page.getByText('Entry saved')).toBeVisible();
  await page.evaluate(() => Object.assign(window, { stillTheSamePage: true }));

  // Publish version 2 and let the open page find it.
  folder = join(root, 'v2');
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());

  const notice = page.getByRole('region', { name: 'A new version of Daybook is ready' });
  await expect(notice).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => 'stillTheSamePage' in window)).toBe(true);
  expect(await page.locator('meta[name="daybook-test-build"]').count()).toBe(0);

  // "Later": nothing changes, the open page keeps running the old version.
  await notice.getByRole('button', { name: 'Later' }).click();
  await expect(notice).toBeHidden();
  expect(await page.evaluate(() => 'stillTheSamePage' in window)).toBe(true);

  // Locking Daybook installs the waiting version by itself.
  const nav = page.getByRole('navigation', { name: 'Main' });
  if (await nav.first().getByRole('link', { name: 'Settings' }).isVisible()) {
    await nav.first().getByRole('link', { name: 'Settings' }).click();
  } else {
    await nav.last().getByRole('button', { name: 'More' }).click();
    await page
      .getByRole('dialog')
      .getByRole('link', { name: /^Settings/ })
      .click();
  }
  await page.getByRole('button', { name: 'Lock now' }).click();
  await expect(page.locator('meta[name="daybook-test-build"]')).toHaveCount(1, { timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Daybook is locked' })).toBeVisible();
  expect(await page.evaluate(() => 'stillTheSamePage' in window)).toBe(false);

  await page.goto(`${origin}/journal`);
  await unlock(page, PIN);
  await expect(page.getByText('Before the update').first()).toBeVisible();
});
