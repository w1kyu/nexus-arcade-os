import { expect, test } from '@playwright/test';
import { collectErrors, startNexus, waitForDesktop } from '../helpers/nexus.js';

test.beforeEach(() => {
  if (process.env.NEXUS_BASE_URL) test.setTimeout(240_000);
});

/** The desktop is up: kernel ready, top bar, and the Welcome window on first start. */
async function expectDesktop(page) {
  await expect(page.locator('html')).toHaveAttribute('data-kernel', 'ready', { timeout: 15_000 });
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('dialog', { name: /Welcome|Willkommen/ }).first()).toBeVisible();
}

test('website loads the desktop with no console errors', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await expectDesktop(page);
  await expect(page.locator('html')).toHaveAttribute('data-storage', 'indexeddb');
  await expect(page.locator('html')).toHaveAttribute('data-search', 'worker');
  expect(await page.evaluate(() => window.NEXUS_EDITION)).toBe('web');
  await page.evaluate(() => navigator.serviceWorker.ready);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('still loads after going offline and reloading', async ({ page, context }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  // The first visit installs the Service Worker and precaches the app.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expectDesktop(page);

  await context.setOffline(true);
  await page.reload();
  // The kernel (incl. lazily loaded chunks like the search worker and the app) boots offline.
  await expectDesktop(page);
  // Fonts come from the precache too.
  expect(await page.evaluate(() => document.fonts.check('16px "Inter Variable"'))).toBe(true);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('starts with a clean profile and seed data', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-kernel', 'ready');
  await page.evaluate(() => localStorage.setItem('leftover', 'from a previous test'));

  await startNexus(page, { seed: (value) => localStorage.setItem('seeded', value), seedArg: 'yes' });

  expect(await page.evaluate(() => localStorage.getItem('leftover'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('seeded'))).toBe('yes');
});

test('serves the web app manifest and icons', async ({ request }) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: 'Nexus Arcade OS', display: 'standalone', start_url: '/' });
  for (const icon of manifest.icons) {
    expect((await request.get(`/${icon.src}`)).ok(), icon.src).toBe(true);
  }
});

test('says at the start that the storage is limited', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { value: undefined }));
  await page.goto('/');
  await waitForDesktop(page);
  await expect(page.locator('.nx-toast', { hasText: 'Storage is limited' })).toBeVisible();
});

test('storage that does not answer shows a message, not an empty desktop', async ({ page }) => {
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    const waiting = [];
    let stalled = true;
    IDBFactory.prototype.open = function (...args) {
      if (!stalled) return open.apply(this, args);
      const request = {};
      waiting.push(() => {
        const real = open.apply(this, args);
        for (const type of ['onupgradeneeded', 'onsuccess', 'onerror', 'onblocked']) {
          real[type] = (e) => {
            for (const key of ['result', 'transaction', 'error']) {
              try {
                request[key] = real[key];
              } catch {
                // Not readable in this state.
              }
            }
            request[type]?.(e);
          };
        }
      });
      return request;
    };
    window.answerStorage = () => {
      stalled = false;
      for (const run of waiting) run();
    };
  });
  await page.goto('/');
  const message = page.getByRole('alertdialog', { name: /storage does not answer|antwortet nicht/ });
  await expect(message).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('html')).not.toHaveAttribute('data-kernel', 'ready');
  await page.evaluate(() => window.answerStorage());
  await expect(message).toBeHidden();
  await expectDesktop(page);
  await expect(page.locator('html')).toHaveAttribute('data-storage', 'indexeddb');
});

test('says so when the browser deletes its data while Nexus runs', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'needs the DevTools protocol');
  await startNexus(page);
  const devtools = await page.context().newCDPSession(page);
  const origin = await page.evaluate(() => location.origin);
  await devtools.send('Storage.clearDataForOrigin', { origin, storageTypes: 'indexeddb' });
  const message = page.getByRole('alertdialog', { name: /storage was closed|wurde geschlossen/ });
  await expect(message).toHaveCount(1);
  await message.getByRole('button', { name: /Stay here|Hier bleiben/ }).click();
  await expect(message).toBeHidden();

  await page.reload();
  await expectDesktop(page);
});
