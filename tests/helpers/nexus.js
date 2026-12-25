// Playwright helpers: start Nexus with a clean profile and optional seed data, and catch console errors.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from '@playwright/test';

/** file:// URL of the built Lite file. */
export const liteUrl = pathToFileURL(resolve(import.meta.dirname, '../../dist/nexus-lite.html')).href;

/**
 * Records console errors and uncaught exceptions. Call before navigating; assert with
 * `expect(errors).toEqual([])` at the end of the test.
 * @param {import('@playwright/test').Page} page
 */
export function collectErrors(page) {
  /** @type {string[]} */
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

/**
 * Opens Nexus with an empty profile (all IndexedDB databases, localStorage and sessionStorage
 * deleted), runs `seed`, then loads the desktop on exactly that data. Storage is cleared from a
 * same-origin page without the app (the icon), so no open connection blocks the deletion.
 * Service Worker caches are kept: they are the installed app, not user data.
 * @template T
 * @param {import('@playwright/test').Page} page
 * @param {{ url?: string, seed?: (arg: T) => unknown, seedArg?: T }} [options]
 */
export async function startNexus(page, { url = '/', seed, seedArg } = {}) {
  await page.goto('/icons/icon.svg');
  await page.evaluate(async () => {
    localStorage.clear();
    sessionStorage.clear();
    const databases = (await indexedDB.databases?.()) ?? [];
    await Promise.all(
      databases.map(
        ({ name }) =>
          new Promise((done) => {
            const request = indexedDB.deleteDatabase(/** @type {string} */ (name));
            request.onsuccess = request.onerror = request.onblocked = done;
          }),
      ),
    );
  });
  if (seed) await page.evaluate(seed, /** @type {T} */ (seedArg));
  await page.goto(url);
  await waitForDesktop(page);
}

/**
 * Waits until the kernel is ready and the boot screen has gone. The boot screen stays up for a
 * minimum time after the kernel is ready; a click while it is up only skips it.
 * @param {import('@playwright/test').Page} page
 */
export async function waitForDesktop(page) {
  await expect(page.locator('html')).toHaveAttribute('data-kernel', 'ready', { timeout: 30_000 });
  await expect(page.locator('.nx-boot')).toHaveCount(0);
}

/**
 * The records of an object store of the profile, as they are stored now.
 * @param {import('@playwright/test').Page} page
 * @param {string} store for example `kv`, `vfs-content` or `app:nexus.tasks/tasks`
 * @returns {Promise<any[]>}
 */
export function storedRecords(page, store) {
  return page.evaluate(async (name) => {
    /** @type {<T>(request: IDBRequest<T>) => Promise<T>} */
    const done = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const profile = (await indexedDB.databases()).find((d) => d.name?.startsWith('nexus-profile-'));
    const db = await done(indexedDB.open(/** @type {string} */ (profile?.name)));
    try {
      return await done(db.transaction(name).objectStore(name).getAll());
    } finally {
      db.close();
    }
  }, store);
}

/**
 * Waits until the records of a store of the profile match every pattern. Use it before a reload: saves are
 * debounced and storage can be slow, so no fixed time is always long enough.
 * @param {import('@playwright/test').Page} page
 * @param {'jobs' | 'kv' | 'settings'} store `kv` holds the session (windows with their state, workspaces, widgets) and
 *   the drafts, `jobs` the reminders
 * @param {...(RegExp | string)} patterns for the JSON of the records
 */
export async function waitForStored(page, store, ...patterns) {
  await expect(async () => {
    const json = JSON.stringify(await storedRecords(page, store));
    for (const pattern of patterns) expect(json).toMatch(pattern);
  }).toPass({ timeout: 15_000, intervals: [100] });
}

/**
 * Modifier Nexus maps `Mod+...` to in this browser (`Meta` on Apple platforms, `Control` elsewhere).
 * @param {import('@playwright/test').Page} page
 */
export async function modKey(page) {
  const apple = await page.evaluate(() =>
    /mac|iphone|ipad|ipod/i.test(/** @type {any} */ (navigator).userAgentData?.platform ?? navigator.platform ?? ''),
  );
  return apple ? 'Meta' : 'Control';
}

/**
 * Presses a `Mod+<key>` shortcut matching the running browser's platform (`Control` or `Meta`).
 * @param {import('@playwright/test').Page} page
 * @param {string} key
 */
export async function pressMod(page, key) {
  await page.keyboard.press(`${await modKey(page)}+${key}`);
}

/**
 * Opens an app with the command palette and returns its window.
 * @param {import('@playwright/test').Page} page
 * @param {string} name
 * @param {string} appId
 */
export async function openAppFromPalette(page, name, appId) {
  await pressMod(page, 'k');
  await expect(page.locator('.nx-palette-input')).toBeFocused();
  await page.keyboard.type(name);
  const opt = page.getByRole('option', { name: new RegExp(`^${name}`) }).first();
  await expect(opt).toBeVisible();
  await page.keyboard.press('Enter');
  const win = page.locator(`.nx-windows .nx-window[data-app="${appId}"]`);
  await expect(win).toBeVisible();
  return win;
}
