import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { setUpDaybook, unlock } from './helpers';

// Chromium's fake microphone and camera, allowed without a prompt.
test.use({
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
});

/** A real PNG drawn by the browser, so decoding and re-encoding run for real. */
const drawPng = async (page: Page, colour: string): Promise<Buffer> => {
  const base64 = await page.evaluate(async (fill) => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const context = canvas.getContext('2d')!;
    context.fillStyle = fill;
    context.fillRect(0, 0, 640, 480);
    context.fillStyle = '#fff';
    context.fillRect(200, 140, 240, 200);
    return canvas.toDataURL('image/png').split(',')[1]!;
  }, colour);
  return Buffer.from(base64, 'base64');
};

const newEntry = async (page: Page, title: string) => {
  const main = page.getByRole('main');
  await main.getByRole('link', { name: 'New entry' }).click();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Entry text').fill('Gulls over the water.');
  await expect(page.getByText(/^Saved at/)).toBeVisible({ timeout: 10_000 });
};

test('attaches photos and a voice note offline, keeps them through a restart, and removes them', async ({
  page,
  context,
}) => {
  await setUpDaybook(page, '/journal');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20_000 });
  await context.setOffline(true);
  await newEntry(page, 'Harbour walk');

  // Photos: one real PNG, one file that only pretends to be a photo.
  await page.getByTestId('photo-input').setInputFiles([
    { name: 'Pier.png', mimeType: 'image/png', buffer: await drawPng(page, '#1d5c63') },
    { name: 'trick.png', mimeType: 'image/png', buffer: Buffer.from('<svg onload="x()"/>') },
  ]);
  await expect(page.getByText('Photo added')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('alert')).toContainText('trick: Only photos');
  const prints = page.getByRole('list', { name: 'Photos' });
  await expect(prints.locator('img')).toHaveCount(1);
  // The thumbnail really decoded: a re-encoded image with a size.
  await expect
    .poll(() => prints.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  // Voice note from the fake microphone.
  await page.getByRole('button', { name: 'Record voice note' }).click();
  const recorder = page.getByRole('group', { name: 'Voice recorder' });
  await expect(recorder.getByText('Recording')).toBeVisible();
  await page.waitForTimeout(1500);
  await recorder.getByRole('button', { name: 'Pause' }).click();
  await expect(recorder.getByText('Paused')).toBeVisible();
  await recorder.getByRole('button', { name: 'Resume' }).click();
  await page.waitForTimeout(800);
  await recorder.getByRole('button', { name: 'Stop and save' }).click();
  await expect(page.getByText('Voice note saved')).toBeVisible({ timeout: 10_000 });
  const notes = page.getByRole('list', { name: 'Voice notes' });
  await notes.getByRole('button', { name: /^Rename / }).click();
  await notes.getByLabel('Name for this voice note').fill('Foghorn');
  await notes.getByLabel('Name for this voice note').press('Enter');
  await expect(notes.getByText('Foghorn')).toBeVisible();
  await notes.getByRole('button', { name: 'Play Foghorn' }).click();
  await expect(notes.getByRole('button', { name: 'Pause Foghorn' })).toBeVisible();
  await notes.getByRole('button', { name: 'Pause Foghorn' }).click();

  // Nothing readable lands in browser storage: no photo bytes, no names.
  const leaked = await page.evaluate(async () => {
    const open = indexedDB.open('daybook-files');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const all = await new Promise<unknown[]>((resolve) => {
      const request = db.transaction('files').objectStore('files').getAll();
      request.onsuccess = () => resolve(request.result);
    });
    db.close();
    const text = all.map((value) => new TextDecoder('latin1').decode(value as Uint8Array)).join('');
    return { count: all.length, png: text.includes('PNG'), webm: text.includes('webm') };
  });
  expect(leaked).toEqual({ count: 3, png: false, webm: false });

  // Survives a restart, offline.
  await page.reload();
  await unlock(page);
  await expect(prints.locator('img')).toHaveCount(1, { timeout: 20_000 });
  await expect(notes.getByText('Foghorn')).toBeVisible();

  // Full-screen view, then remove with undo.
  await prints.getByRole('button', { name: /^Pier, photo 1 of 1/ }).click();
  const viewer = page.getByRole('dialog');
  await expect(viewer.getByRole('img', { name: 'Pier' })).toBeVisible();
  await expect(viewer.getByText(/640 × 480/)).toBeVisible();
  await viewer.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByText('Photo removed')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(prints.locator('img')).toHaveCount(1);

  // Removed for good: the files are deleted after the next unlock.
  await notes.getByRole('button', { name: 'Delete Foghorn' }).click();
  await expect(page.getByText('Voice note removed')).toBeVisible();
  await page.reload();
  await unlock(page);
  await expect(prints.locator('img')).toHaveCount(1, { timeout: 20_000 });
  await expect(page.getByRole('list', { name: 'Voice notes' })).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const open = indexedDB.open('daybook-files');
        const db = await new Promise<IDBDatabase>(
          (resolve) => (open.onsuccess = () => resolve(open.result)),
        );
        const count = await new Promise<number>((resolve) => {
          const request = db.transaction('files').objectStore('files').count();
          request.onsuccess = () => resolve(request.result);
        });
        db.close();
        return count;
      }),
    )
    .toBe(2);
});

/** Stands in for the browser's "Save as" dialog and keeps what was written. */
const stubSavePicker = (page: Page) =>
  page.addInitScript(() => {
    const target = window as unknown as {
      savedFiles: { name: string; base64: string }[];
      showSaveFilePicker: (options: { suggestedName: string }) => Promise<unknown>;
    };
    target.savedFiles = [];
    target.showSaveFilePicker = async ({ suggestedName }) => ({
      createWritable: async () => {
        const parts: Blob[] = [];
        return {
          write: async (data: Blob) => void parts.push(data),
          close: async () => {
            const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
            let binary = '';
            for (const byte of bytes) binary += String.fromCharCode(byte);
            target.savedFiles.push({ name: suggestedName, base64: btoa(binary) });
          },
        };
      },
    });
  });

const savedFiles = async (page: Page) =>
  (
    await page.evaluate(
      () => (window as unknown as { savedFiles: { name: string; base64: string }[] }).savedFiles,
    )
  ).map(({ name, base64 }) => ({ name, bytes: Buffer.from(base64, 'base64') }));

const makeDiaryWithPhoto = async (page: Page) => {
  const recoveryKey = await setUpDaybook(page, '/journal');
  await newEntry(page, 'Lighthouse');
  await page.getByTestId('photo-input').setInputFiles({
    name: 'Lamp.png',
    mimeType: 'image/png',
    buffer: await drawPng(page, '#5b2a4a'),
  });
  await expect(page.getByText('Photo added')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(page).toHaveURL('/journal');
  return recoveryKey;
};

const expectLighthouseWithPhoto = async (page: Page) => {
  await page
    .getByRole('main')
    .getByRole('link', { name: /Lighthouse/ })
    .first()
    .click();
  await expect(page.getByRole('list', { name: 'Photos' }).locator('img')).toHaveCount(1, {
    timeout: 15_000,
  });
};

test('saves an encrypted backup where the person chooses, and restores it over newer data', async ({
  page,
}) => {
  await stubSavePicker(page);
  const recoveryKey = await makeDiaryWithPhoto(page);

  await page.goto('/settings');
  await unlock(page);
  await expect(page.getByText(/^1 photo · 0 voice notes/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Create backup' }).click();
  await expect(page.getByText(/^Backup saved/)).toBeVisible({ timeout: 20_000 });
  const [saved] = await savedFiles(page);
  expect(saved!.name).toMatch(/^daybook-backup-\d{4}-\d{2}-\d{2}\.daybook$/);
  expect(saved!.bytes.subarray(0, 14).toString()).toBe('DAYBOOK-BACKUP');
  expect(saved!.bytes.includes('Lighthouse')).toBe(false);

  // Delete the entry, then bring it back from the backup.
  await page.goto('/journal');
  await unlock(page);
  await page
    .getByRole('main')
    .getByRole('link', { name: /Lighthouse/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Delete entry' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete entry' }).click();
  await expect(page.getByText('Your journal is empty.')).toBeVisible();

  await page.goto('/settings');
  await unlock(page);
  await page.getByRole('button', { name: 'Restore…' }).click();
  const form = page.getByRole('form', { name: 'Choose a backup' });
  await form.getByLabel('Backup file').setInputFiles({
    name: saved!.name,
    mimeType: 'application/octet-stream',
    buffer: saved!.bytes,
  });
  await expect(form.getByText(/ · made /)).toBeVisible();
  await form.getByLabel('Recovery key').fill(recoveryKey);
  await form.getByRole('button', { name: 'Check the backup' }).click();

  const preview = page.getByRole('region', { name: 'Backup to restore' });
  await expect(preview.getByRole('row', { name: /Journal entries/ })).toHaveText(/1\s*0/, {
    timeout: 20_000,
  });
  await preview.getByRole('button', { name: 'Back up this Daybook first' }).click();
  await expect(preview.getByText(/^Backup saved/)).toBeVisible({ timeout: 20_000 });
  // The stub starts empty on each page load, so this is the second backup alone.
  const [second] = await savedFiles(page);
  expect(second!.bytes.subarray(0, 14).toString()).toBe('DAYBOOK-BACKUP');

  await preview.getByRole('button', { name: 'Replace with the backup' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Replace with the backup' })
    .click();
  await expect(page.getByText('Backup restored')).toBeVisible({ timeout: 20_000 });

  await page.goto('/journal');
  await unlock(page);
  await expectLighthouseWithPhoto(page);
});

test('restores a downloaded backup on a fresh installation with only the recovery key', async ({
  page,
  browser,
}) => {
  // This browser has no "Save as" dialog, so the backup is downloaded.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  const recoveryKey = await makeDiaryWithPhoto(page);
  await page.goto('/settings');
  await unlock(page);
  await expect(page.getByText(/^1 photo · 0 voice notes/)).toBeVisible({ timeout: 20_000 });
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Create backup' }).click();
  const download = await downloading;
  const backup = await readFile((await download.path())!);

  // A different browser profile: nothing of the first installation is there.
  const fresh = await browser.newContext();
  const other = await fresh.newPage();
  await other.goto('/');
  await expect(other.getByRole('heading', { name: 'Choose a PIN' })).toBeVisible();
  await other.getByRole('button', { name: 'Restore from a backup' }).click();
  const form = other.getByRole('form', { name: 'Choose a backup' });
  await form.getByLabel('Backup file').setInputFiles({
    name: download.suggestedFilename(),
    mimeType: 'application/octet-stream',
    buffer: backup,
  });
  await form.getByLabel('Recovery key').fill('AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG');
  await form.getByRole('button', { name: 'Check the backup' }).click();
  await expect(form.getByRole('alert')).toBeVisible({ timeout: 20_000 });
  await form.getByLabel('Recovery key').fill(recoveryKey);
  await form.getByRole('button', { name: 'Check the backup' }).click();

  await expect(other.getByRole('heading', { name: 'This backup is complete' })).toBeVisible({
    timeout: 20_000,
  });
  await other.getByRole('button', { name: 'Choose a PIN' }).click();
  await other.getByLabel('Choose a six-digit PIN').pressSequentially('739164');
  await other.getByLabel('Type it again').pressSequentially('739164');
  // The app itself opens: no recovery key screen, since the key stays the same.
  await expect(other.getByRole('navigation').first()).toBeVisible({ timeout: 30_000 });
  await expect(other.getByRole('heading', { name: /recovery key/i })).toBeHidden();

  await other.goto('/journal');
  await unlock(other, '739164');
  await expectLighthouseWithPhoto(other);
  await fresh.close();
});
