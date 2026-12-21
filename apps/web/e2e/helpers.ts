import { expect, type Page } from '@playwright/test';

export const PIN = '482915';

/** First run through the UI: choose a PIN, read the recovery key, type it back. */
export async function setUpDaybook(page: Page, path = '/'): Promise<string> {
  await page.goto(path);
  await expect(page.getByRole('heading', { name: 'Choose a PIN' })).toBeVisible();
  await page.getByLabel('Choose a six-digit PIN').pressSequentially(PIN);
  await page.getByLabel('Type it again').pressSequentially(PIN);

  const groups = page.getByRole('list', { name: /Recovery key/ });
  await expect(groups).toBeVisible({ timeout: 20_000 });
  const recoveryKey = (await groups.getByRole('listitem').allTextContents()).join('-');

  await page.getByRole('button', { name: 'I have written it down' }).click();
  await page.getByLabel('Recovery key').fill(recoveryKey);
  await page.getByRole('button', { name: 'Confirm recovery key' }).click();
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Check your recovery key' })).toBeHidden();
  return recoveryKey;
}

export async function unlock(page: Page, pin = PIN) {
  await expect(page.getByRole('heading', { name: 'Daybook is locked' })).toBeVisible();
  await page.getByLabel('PIN', { exact: true }).pressSequentially(pin);
}
