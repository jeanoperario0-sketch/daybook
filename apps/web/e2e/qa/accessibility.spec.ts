import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { PIN, setUpDaybook, unlock } from '../helpers';

/**
 * Automated WCAG 2.1 A/AA checks (axe-core) on every screen, in the light and
 * dark themes. Automated checks find only part of what matters; keyboard and
 * screen-reader checks are listed in QA_REPORT.md.
 */

const screens = [
  '/',
  '/journal',
  '/journal/new',
  '/calendar',
  '/todo',
  '/groceries',
  '/mood',
  '/habits',
  '/goals',
  '/settings',
] as const;

type Finding = { screen: string; theme: string; id: string; impact: string; targets: string[] };

const audit = async (page: Page, screen: string, theme: string): Promise<Finding[]> => {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return result.violations.map((violation) => ({
    screen,
    theme,
    id: violation.id,
    impact: violation.impact ?? 'unknown',
    targets: violation.nodes
      .slice(0, 5)
      .map(
        (node) =>
          `${node.target.join(' ')} — ${node.html.slice(0, 120)} — ${node.any[0]?.message ?? ''}`,
      ),
  }));
};

const setTheme = async (page: Page, theme: 'Light' | 'Dark') => {
  await page.goto('/settings');
  await unlock(page);
  await page.getByText(theme, { exact: true }).click();
};

test('cover screens pass WCAG 2.1 AA checks', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Choose a PIN' })).toBeVisible();
  const findings = await audit(page, 'setup', 'cover');
  await page.getByLabel('Choose a six-digit PIN').pressSequentially(PIN);
  await expect(page.getByLabel('Type it again')).toBeVisible();
  findings.push(...(await audit(page, 'setup-confirm', 'cover')));
  await page.getByLabel('Type it again').pressSequentially(PIN);
  await expect(page.getByRole('list', { name: /Recovery key/ })).toBeVisible({ timeout: 20_000 });
  findings.push(...(await audit(page, 'recovery-key', 'cover')));
  const key = (
    await page
      .getByRole('list', { name: /Recovery key/ })
      .getByRole('listitem')
      .allTextContents()
  ).join('-');
  await page.getByRole('button', { name: 'I have written it down' }).click();
  findings.push(...(await audit(page, 'recovery-check', 'cover')));
  await page.getByLabel('Recovery key').fill(key);
  await page.getByRole('button', { name: 'Confirm recovery key' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Daybook is locked' })).toBeVisible();
  findings.push(...(await audit(page, 'lock', 'cover')));
  await page.getByLabel('PIN', { exact: true }).pressSequentially('000001');
  await expect(page.getByText(/That PIN is not right/)).toBeVisible({ timeout: 20_000 });
  findings.push(...(await audit(page, 'lock-wrong-pin', 'cover')));
  test.info().annotations.push({ type: 'axe', description: JSON.stringify(findings) });
  expect(findings).toEqual([]);
});

for (const theme of ['Light', 'Dark'] as const) {
  test(`every screen passes WCAG 2.1 AA checks (${theme.toLowerCase()} theme, empty)`, async ({
    page,
  }) => {
    await setUpDaybook(page, '/settings');
    await page.getByText(theme, { exact: true }).click();
    const findings: Finding[] = [];
    for (const screen of screens) {
      await page.goto(screen);
      await unlock(page);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({
        timeout: 20_000,
      });
      findings.push(...(await audit(page, screen, theme)));
    }
    test.info().annotations.push({ type: 'axe', description: JSON.stringify(findings) });
    expect(findings).toEqual([]);
  });
}

test('screens with records pass WCAG 2.1 AA checks (dark theme)', async ({ page }) => {
  await setUpDaybook(page, '/journal/new');
  await page.getByLabel('Title').fill('Harbour walk');
  await page.getByLabel('Entry text').fill('Gulls over the water.');
  await expect(page.getByText(/^Saved at/)).toBeVisible({ timeout: 10_000 });
  await setTheme(page, 'Dark');
  const findings: Finding[] = [];
  for (const screen of ['/', '/journal', '/calendar']) {
    await page.goto(screen);
    await unlock(page);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
    findings.push(...(await audit(page, screen, 'dark')));
  }
  await page.goto('/journal');
  await unlock(page);
  await page
    .getByRole('main')
    .getByRole('link', { name: /Harbour walk/ })
    .first()
    .click();
  await expect(page.getByLabel('Title')).toHaveValue('Harbour walk');
  findings.push(...(await audit(page, 'journal editor', 'dark')));
  test.info().annotations.push({ type: 'axe', description: JSON.stringify(findings) });
  expect(findings).toEqual([]);
});

test('the install page passes WCAG 2.1 AA checks', async ({ page }) => {
  await page.goto('/install/');
  await expect(page.getByRole('link', { name: 'Download for Android' })).toBeVisible();
  expect(await audit(page, 'install', 'cover')).toEqual([]);
});
