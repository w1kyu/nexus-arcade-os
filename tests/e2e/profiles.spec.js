// The way in that every user takes: first start, login screen, several profiles, lock and unlock,
// setup and tour. Also with a second tab, a full disk, double clicks and the keyboard only.
import { expect, test } from '@playwright/test';
import { collectErrors, modKey, pressMod, startNexus, waitForDesktop } from '../helpers/nexus.js';

/** @typedef {import('@playwright/test').Page} Page */

const login = (/** @type {Page} */ page) => page.locator('.nx-lock.is-login');
const secret = (/** @type {Page} */ page) => page.locator('.nx-lock-secret');
const entry = (/** @type {Page} */ page, /** @type {string} */ name) =>
  login(page).locator('[data-profile]').filter({ hasText: name });

/** The stored profiles. @param {Page} page @returns {Promise<any[]>} */
const stored = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('nexus-system');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('profiles').objectStore('profiles').getAll();
          all.onsuccess = () => {
            open.result.close();
            resolve(all.result);
          };
        };
      }),
  );
const names = async (/** @type {Page} */ page) => (await stored(page)).map((p) => p.name).sort();

/** Adds profiles as another tab would. @param {Page} page @param {string[]} list */
const addProfiles = (page, list) =>
  page.evaluate(
    (all) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('nexus-system');
        open.onsuccess = () => {
          const tx = open.result.transaction('profiles', 'readwrite');
          for (const [i, name] of all.entries()) {
            const id = `p${i}`;
            tx.objectStore('profiles').put({
              id,
              name,
              username: id,
              accent: '#3ef0ff',
              avatar: { kind: 'identicon', seed: id },
              createdAt: 1,
              lastUsedAt: 1,
            });
          }
          tx.onerror = () => reject(tx.error);
          tx.oncomplete = () => {
            open.result.close();
            resolve(undefined);
          };
        };
      }),
    list,
  );

/** From the desktop to the login screen. @param {Page} page */
async function openLogin(page) {
  await page.evaluate(() => sessionStorage.setItem('nexus:login', '1'));
  await page.reload();
  await expect(login(page)).toBeVisible();
}

/** Creates a profile on the login screen and waits for its desktop. @param {Page} page @param {string} name @param {string} [pin] */
async function createProfile(page, name, pin) {
  await login(page).getByRole('button', { name: 'Create profile' }).click();
  await login(page).getByLabel('Name').fill(name);
  if (pin) await login(page).getByLabel(/PIN/).fill(pin);
  await page.keyboard.press('Enter');
  await waitForDesktop(page);
}

/** Opens Settings → Profiles. @param {Page} page */
async function openProfileSettings(page) {
  await page.keyboard.press('Escape');
  await pressMod(page, 'Comma');
  await page.locator('.nx-windows [data-testid="settings-nav"][data-page="profiles"]').click();
}

test.describe('profiles', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop flows');

  test('two tabs at the very first start make one profile', async ({ page, context }) => {
    const other = await context.newPage();
    await Promise.all([page.goto('/'), other.goto('/')]);
    await Promise.all([waitForDesktop(page), waitForDesktop(other)]);
    expect(await names(page)).toEqual(['User']);
  });

  test('a double Enter or click makes one profile', async ({ page }) => {
    await startNexus(page);
    await openLogin(page);
    await login(page).getByRole('button', { name: 'Create profile' }).click();
    await login(page).getByLabel('Name').fill('Twice');
    await page.locator('.nx-lock-create').evaluate((/** @type {HTMLFormElement} */ form) => {
      form.requestSubmit();
      form.requestSubmit();
    });
    await waitForDesktop(page);
    expect(await names(page)).toEqual(['Twice', 'User']);

    await openLogin(page);
    await login(page)
      .getByRole('button', { name: 'Try Demo Profile' })
      .evaluate((/** @type {HTMLButtonElement} */ button) => {
        button.click();
        button.click();
      });
    await waitForDesktop(page);
    expect(await names(page)).toEqual(['Demo Explorer', 'Twice', 'User']);
  });

  test('a reload of the login screen does not open a profile', async ({ page }) => {
    await startNexus(page);
    await openLogin(page);
    await page.reload();
    await expect(login(page)).toBeVisible();
    await entry(page, 'User').click();
    await waitForDesktop(page);
    await page.reload();
    await waitForDesktop(page);
    await expect(login(page)).toHaveCount(0);
  });

  test('the login screen asks for a PIN that another tab has just set', async ({ page, context }) => {
    test.setTimeout(90_000);
    await startNexus(page);
    const other = await context.newPage();
    await other.goto('/');
    await waitForDesktop(other);
    await openLogin(page);

    await openProfileSettings(other);
    await other.getByRole('button', { name: 'Set a PIN or password' }).click();
    const dialog = other.getByRole('dialog', { name: 'Set a PIN or password' });
    await dialog.getByLabel('New PIN or password').fill('2468');
    await dialog.getByLabel('Repeat').fill('2468');
    await other.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);

    await entry(page, 'User').click();
    await secret(page).fill('2468');
    await page.keyboard.press('Enter');
    await waitForDesktop(page);
  });

  test('a new PIN allows five wrong attempts, also with "Switch profile" and a reload', async ({ page }) => {
    test.setTimeout(90_000);
    await startNexus(page);
    await openLogin(page);
    await createProfile(page, 'Locked', '2468');
    await openLogin(page);
    const wrong = async () => {
      await secret(page).fill('1111');
      await page.keyboard.press('Enter');
      await expect(secret(page)).toHaveValue('');
      await expect(page.locator('.nx-lock-error')).not.toBeEmpty();
    };
    await entry(page, 'Locked').click();
    await wrong();
    await wrong();
    await login(page).getByRole('button', { name: 'Switch profile' }).click();
    await entry(page, 'Locked').click();
    await wrong();
    await page.reload();
    await entry(page, 'Locked').click();
    await wrong();
    await expect(secret(page)).toBeEditable();
    await wrong();
    await expect(secret(page)).not.toBeEditable();
    await page.reload();
    await entry(page, 'Locked').click();
    await expect(page.locator('.nx-lock-error')).toContainText('Too many');
    await expect(secret(page)).toBeEditable({ timeout: 35_000 });
    await secret(page).fill('2468');
    await page.keyboard.press('Enter');
    await waitForDesktop(page);
  });

  test('a profile deleted in another tab: the login screen stays, the open desktop says so', async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    await startNexus(page);
    const other = await context.newPage();
    await other.goto('/');
    await waitForDesktop(other);
    await openLogin(other);
    await createProfile(other, 'Bea');
    const third = await context.newPage();
    await third.goto('/');
    await waitForDesktop(third);
    await openLogin(third);

    await openProfileSettings(other);
    await other
      .locator('.nx-windows')
      .getByRole('button', { name: /Delete.*User/ })
      .click();
    await other.locator('.nx-modal').getByRole('button', { name: 'Delete' }).click();
    await expect(async () => expect(await names(other)).toEqual(['Bea'])).toPass();

    await expect(page.getByRole('alertdialog')).toContainText('storage was closed');
    await entry(third, 'User').click();
    await expect(entry(third, 'User')).toHaveCount(0);
    await entry(third, 'Bea').click();
    await waitForDesktop(third);
  });

  test('a reload keeps the profile of the tab while another tab uses a different one', async ({ page, context }) => {
    await startNexus(page);
    const other = await context.newPage();
    await other.goto('/');
    await waitForDesktop(other);
    await openLogin(other);
    await createProfile(other, 'Bea');
    const profile = (/** @type {Page} */ tab) => tab.locator('.nx-tb-profile');
    await page.reload();
    await waitForDesktop(page);
    await expect(profile(page)).toHaveAttribute('data-tooltip', 'User');
    await expect(profile(other)).toHaveAttribute('data-tooltip', 'Bea');
    // The demo command still leads to the new profile.
    await page.keyboard.press('Escape');
    await openProfileSettings(page);
    await page.locator('.nx-windows').getByRole('button', { name: 'Try Demo Profile' }).last().click();
    await expect(profile(page)).toHaveAttribute('data-tooltip', 'Demo Explorer');
  });

  test('the login screen starts at the profile of the tab, not at the one another tab used last', async ({
    page,
    context,
  }) => {
    await startNexus(page);
    const other = await context.newPage();
    await other.goto('/');
    await waitForDesktop(other);
    await openLogin(other);
    await createProfile(other, 'Bea');
    await openLogin(page);
    await expect(entry(page, 'User')).toBeFocused();
  });

  test('a new name shows at once in the top bar', async ({ page }) => {
    await startNexus(page);
    const errors = collectErrors(page);
    await openProfileSettings(page);
    const name = page.locator('.nx-windows [data-testid="settings"]').getByLabel('Name', { exact: true });
    await name.fill('Ada');
    await name.press('Enter');
    await expect(page.locator('.nx-tb-profile')).toHaveAttribute('data-tooltip', 'Ada');
    expect(errors, errors.join('\n')).toEqual([]);
  });

  for (const [width, height] of [
    [320, 480],
    [640, 400],
  ]) {
    test(`the login screen can be scrolled to every button at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await startNexus(page);
      await addProfiles(
        page,
        Array.from({ length: 12 }, (_, i) => (i % 3 ? `User ${i}` : 'W'.repeat(64))),
      );
      await openLogin(page);
      expect(await login(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      for (const button of await login(page).getByRole('button').all()) {
        await button.scrollIntoViewIfNeeded();
        await expect(button).toBeInViewport({ ratio: 0.9 });
      }
      await login(page).getByRole('button', { name: 'Create profile' }).click();
      for (const button of await login(page).getByRole('button').all()) {
        await button.scrollIntoViewIfNeeded();
        await expect(button).toBeInViewport({ ratio: 0.9 });
      }
    });
  }

  test('a click on the background of the login screen keeps the focus inside', async ({ page }) => {
    await startNexus(page);
    await openLogin(page);
    await page.mouse.click(5, 300);
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('.nx-lock'))).toBe(true);
  });
});

test.describe('storage trouble at the start', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop flows');

  test('a full disk still opens the desktop with the files of the user', async ({ page, context }) => {
    await startNexus(page);
    await page.close();
    const full = await context.newPage();
    await full.addInitScript(() => {
      IDBObjectStore.prototype.put = () => {
        throw new DOMException('full', 'QuotaExceededError');
      };
    });
    await full.goto('/');
    await waitForDesktop(full);
    await expect(full.locator('html')).toHaveAttribute('data-storage', 'indexeddb');
    expect(await names(full)).toEqual(['User']);
  });

  test('a start that fails says so and offers a reload', async ({ page, context }) => {
    await startNexus(page);
    await page.close();
    const broken = await context.newPage();
    await broken.addInitScript(() => {
      const { open } = IDBFactory.prototype;
      IDBFactory.prototype.open = function (name, version) {
        if (name === 'nexus-system') throw new DOMException('Internal error opening backing store', 'UnknownError');
        return open.call(this, name, version);
      };
    });
    await broken.goto('/');
    await expect(broken.getByText('Nexus could not start')).toBeVisible();
    await expect(broken.getByRole('button', { name: 'Reload' })).toBeVisible();
  });
});

test.describe('setup and tour with the keyboard', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop flows');

  test('the focus stays on the controls through the language, the setup and the tour', async ({ page }) => {
    await startNexus(page);
    const active = () => page.evaluate(() => document.activeElement?.textContent?.trim());
    const setup = page.getByRole('dialog', { name: /Welcome|Willkommen/ }).first();
    await setup.getByRole('radio', { name: 'Deutsch' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect.poll(active).toBe('Deutsch');
    await expect(setup.getByRole('radio', { name: 'Bernstein' })).toBeVisible();
    await setup.getByRole('button', { name: 'Nexus verwenden' }).focus();
    await page.keyboard.press('Enter');
    await expect.poll(active).toMatch(/Tour starten/);
    await page.keyboard.press('Enter');
    const tour = page.locator('.nx-tour');
    await expect(tour).toBeVisible();
    await expect.poll(active).toBe('Weiter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(tour).toContainText((await modKey(page)) === 'Meta' ? 'Cmd+K' : 'Strg+K');
    await page.keyboard.press('Escape');
    await expect(tour).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  });
});
