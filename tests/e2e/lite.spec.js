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
