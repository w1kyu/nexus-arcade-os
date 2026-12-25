import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { collectErrors, liteUrl, pressMod, waitForDesktop } from '../helpers/nexus.js';

test('nexus-lite.html runs the desktop from file:// with no console errors', async ({ page }) => {
  const errors = collectErrors(page);
  /** @type {string[]} */
  const requests = [];
  page.on('request', (request) => {
    if (!request.url().startsWith('data:') && !request.url().startsWith('blob:')) requests.push(request.url());
  });

  await page.goto(liteUrl);
  await expect(page.locator('html')).toHaveAttribute('data-kernel', 'ready');
  expect(await page.evaluate(() => window.NEXUS_EDITION)).toBe('lite');
  expect(await page.evaluate(() => navigator.serviceWorker?.controller ?? null)).toBeNull();
  await expect(page.getByRole('dialog', { name: /Welcome|Willkommen/ }).first()).toBeVisible();
  // IndexedDB works on file://, and the search worker starts from an inline Blob URL.
  await expect(page.locator('html')).toHaveAttribute('data-storage', 'indexeddb');
  await expect(page.locator('html')).toHaveAttribute('data-search', 'worker');

  // Fully self-contained: no secondary file/network requests (Firefox does not emit a request event for top-level file:// navigation).
  expect(requests.filter((u) => u !== liteUrl)).toEqual([]);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('nexus-lite.html offline: profile with a PIN, reload, lock and unlock', async ({ page, context }) => {
  const errors = collectErrors(page);
  await page.goto(liteUrl);
  await waitForDesktop(page);
  await context.setOffline(true);
  await page.evaluate(() => sessionStorage.setItem('nexus:login', '1'));
  await page.reload();
  const login = page.locator('.nx-lock.is-login');
  await login.getByRole('button', { name: 'Create profile' }).click();
  await login.getByLabel('Name').fill('Zoë 😀');
  await login.getByLabel(/PIN/).fill('2468');
  await page.keyboard.press('Enter');
  await waitForDesktop(page);

  await page.reload();
  await login.locator('[data-profile]').filter({ hasText: 'Zoë 😀' }).click();
  await page.locator('.nx-lock-secret').fill('2468');
  await page.keyboard.press('Enter');
  await waitForDesktop(page);

  await expect(login).toHaveCount(0);
  await pressMod(page, 'l');
  await page.locator('.nx-lock-secret').fill('1357');
  await page.keyboard.press('Enter');
  await expect(page.locator('.nx-lock-error')).toHaveText('Wrong PIN');
  await page.locator('.nx-lock-secret').fill('2468');
  await page.keyboard.press('Enter');
  await expect(page.locator('.nx-lock')).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('nexus-lite.html imports and exports a file, keeps it, and moves everything to another browser', async ({
  page,
  browser,
}) => {
  const errors = collectErrors(page);
  const open = async (/** @type {import('@playwright/test').Page} */ tab, /** @type {string} */ app) => {
    await tab.keyboard.press('Escape'); // leaves the Welcome window
    await pressMod(tab, 'k');
    await tab.keyboard.type(app);
    await expect(tab.getByRole('option', { name: new RegExp(app) }).first()).toBeVisible();
    await tab.keyboard.press('Enter');
  };
  /** Downloads the file from a new Files window. */
  const download = async (/** @type {import('@playwright/test').Page} */ tab) => {
    await open(tab, 'File Explorer');
    const file = tab.locator('.nx-windows .is-focused .nx-files-item', { hasText: 'Grüße.txt' });
    // Again when the click was meant for an older Files window that lost the focus to the new one.
    await expect(() => file.click({ button: 'right', timeout: 2000 })).toPass();
    const [saved] = await Promise.all([
      tab.waitForEvent('download'),
      tab.getByRole('menuitem', { name: 'Download' }).click(),
    ]);
    expect(saved.suggestedFilename()).toBe('Grüße.txt');
    return readFile(await saved.path(), 'utf8');
  };
  await page.goto(liteUrl);
  await waitForDesktop(page);
  await open(page, 'File Explorer');
  const buffer = Buffer.from('from the computer 😀');
  await page
    .locator('.nx-windows [data-testid="files"] input[type=file]')
    .setInputFiles([{ name: 'Grüße.txt', mimeType: 'text/plain', buffer }]);
  await expect(page.locator('.nx-files-item', { hasText: 'Grüße.txt' })).toBeVisible();
  await page.reload();
  await waitForDesktop(page);
  expect(await download(page)).toBe(buffer.toString());

  await open(page, 'Settings');
  const settings = (/** @type {import('@playwright/test').Page} */ tab) =>
    tab.locator('.nx-windows [data-testid="settings"]');
  await settings(page).locator('[data-page="backup"]').click();
  const [backup] = await Promise.all([
    page.waitForEvent('download'),
    settings(page).getByTestId('backup-export').click(),
  ]);

  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto(liteUrl);
  await waitForDesktop(other);
  await open(other, 'Settings');
  await settings(other).locator('[data-page="backup"]').click();
  await settings(other)
    .getByTestId('backup-file')
    .setInputFiles(await backup.path());
  await settings(other).getByTestId('backup-restore').click();
  await Promise.all([
    other.waitForEvent('load'),
    other.locator('.nx-modal').getByRole('button', { name: 'Restore', exact: true }).click(),
  ]);
  await waitForDesktop(other);
  expect(await download(other)).toBe(buffer.toString());
  await context.close();
  expect(errors, errors.join('\n')).toEqual([]);
});
