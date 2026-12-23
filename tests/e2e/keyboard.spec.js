// Keyboard and screen reader use of the shell and Settings: the focus stays where the user works,
// controls have a name and a state, and text can be read in the default themes.
import { expect, test } from '@playwright/test';
import { pressMod, startNexus } from '../helpers/nexus.js';

/** @typedef {import('@playwright/test').Page} Page */

test.skip(({ isMobile }) => isMobile, 'desktop shell');

/** Starts an app from the command palette. @param {Page} page @param {string} name */
async function launch(page, name) {
  await pressMod(page, 'k');
  await page.locator('.nx-palette-input').fill(name);
  await expect(page.locator('.nx-palette-list [role=option]').first()).toContainText(name);
  await page.keyboard.press('Enter');
  await expect(page.locator('.nx-windows .nx-window.is-focused')).toContainText(name);
}

/** Starts with an empty desktop: the Welcome window is closed. @param {Page} page */
async function start(page) {
  await startNexus(page);
  await page.locator('.nx-windows .nx-window.is-focused [data-action="close"]').press('Enter');
  await expect(page.locator('.nx-windows .nx-window')).toHaveCount(0);
}

/** @param {Page} page @param {string} id */
async function settingsPage(page, id) {
  await pressMod(page, 'Comma');
  await page.locator(`[data-testid="settings-nav"][data-page="${id}"]`).press('Enter');
  await expect(page.locator(`[data-page="${id}"][aria-current="page"]`)).toBeVisible();
  // Settings opens on Personalization: only another page moves the focus to its heading.
  if (id !== 'personalization') await expect(page.locator('.nx-set-heading')).toBeFocused();
}

test('Shift+Tab stays in the notification center, and menus move from the end and back to the parent', async ({
  page,
}) => {
  await start(page);
  await page.locator('.nx-tb-bell').press('Enter');
  await expect(page.locator('.nx-center')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('.nx-center'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('.nx-tb-bell')).toBeFocused();

  await page.locator('.nx-desk-grid').focus();
  await page.keyboard.press('Shift+F10');
  const items = page.locator('.nx-menu').first().locator('.nx-menu-item');
  await page.keyboard.press('ArrowUp');
  await expect(items.last()).toBeFocused();
  const parent = items.and(page.locator('[aria-haspopup]')).first();
  await parent.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.nx-menu')).toHaveCount(2);
  await page.keyboard.press('ArrowLeft');
  await expect(parent).toBeFocused();
});

test('a button that redraws its own list keeps the focus', async ({ page }) => {
  await start(page);
  await page.locator('.nx-tb-launcher').press('Enter');
  const chip = page.locator('.nx-launcher-chip').nth(1);
  await chip.press('Enter');
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(chip).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.nx-launcher')).toBeHidden();

  const workspace = page.locator('.nx-tb-ws').nth(1);
  await workspace.press('Enter');
  await expect(workspace).toHaveAttribute('aria-pressed', 'true');
  await expect(workspace).toBeFocused();

  await pressMod(page, 'k');
  await page.locator('.nx-palette-input').fill('>tour');
  await expect(page.locator('.nx-palette-list [role=option]').first()).toContainText(/tour/i);
  await page.keyboard.press('Enter');
  const next = page.getByTestId('tour-next');
  await next.press('Enter');
  await expect(page.locator('.nx-tour-head')).toContainText('2');
  await expect(next).toBeFocused();
});

test('the overview keeps the keyboard, and the switcher names the chosen window', async ({ page }) => {
  await start(page);
  await launch(page, 'Settings');
  await launch(page, 'Calculator');
  const overview = page.locator('.nx-overview');
  await pressMod(page, 'Shift+Space');
  await expect(overview.getByRole('button', { name: 'Calculator' })).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(overview.locator('.nx-ov-win')).toHaveCount(1);
  await expect(overview.getByRole('button', { name: /Settings/ })).toBeFocused();
  const second = overview.locator('.nx-ov-ws').nth(1);
  await second.press('Enter');
  await expect(second).toHaveAttribute('aria-current', 'true');
  await expect(second).toBeFocused();
  await overview.locator('.nx-ov-ws').first().press('Enter');
  await page.keyboard.press('Escape');
  await expect(overview).toBeHidden();
  expect(await page.evaluate(() => !!document.activeElement?.closest('.nx-window'))).toBe(true);

  await launch(page, 'Calculator');
  await page.keyboard.down('Alt');
  await page.keyboard.press('`');
  await expect(page.getByRole('listbox', { name: 'Switch windows' })).toBeVisible();
  await expect(page.getByRole('option', { name: /Settings/, selected: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.up('Alt');
  expect(await page.evaluate(() => !!document.activeElement?.closest('.nx-window'))).toBe(true);
});

test('the lock screen keeps the focus, also after five wrong PINs, and gives it back', async ({ page }) => {
  await start(page);
  await settingsPage(page, 'profiles');
  await page.getByRole('button', { name: 'Set a PIN or password' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Set a PIN or password' });
  await dialog.getByLabel('New PIN or password').fill('2468');
  await dialog.getByLabel('Repeat').fill('2468');
  await dialog.getByRole('button', { name: 'Save' }).press('Enter');
  await expect(dialog).toHaveCount(0);

  const search = page.getByTestId('settings-search');
  await search.focus();
  await pressMod(page, 'l');
  const pin = page.locator('.nx-lock-secret');
  await pin.fill('2468');
  await page.keyboard.press('Enter');
  await expect(search).toBeFocused();
  await expect(page.locator('.nx-lock')).toHaveCount(0); // the old screen fades out

  await pressMod(page, 'l');
  await expect(pin).toBeFocused();
  await page.mouse.click(20, 400); // the background: Shift+Tab from there must not reach the desktop
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('.nx-lock'))).toBe(true);
  for (let i = 1; i <= 5; i++) {
    await pin.fill('1111');
    await page.keyboard.press('Enter');
    await expect(pin).toHaveValue('');
  }
  await expect(page.locator('.nx-lock-error')).toContainText('30');
  await expect(pin).toBeFocused();
  await page.keyboard.type('2468');
  await expect(pin).toHaveValue('');
});

test('Settings keeps the focus on the control that was used', async ({ page }) => {
  await start(page);
  await settingsPage(page, 'personalization');
  const motion = page.locator('[data-setting="system/animation"] [role=radio]');
  await motion.first().focus();
  for (let i = 1; i <= 3; i++) {
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('html')).toHaveAttribute('data-motion', ['', 'full', 'reduced', 'off'][i]);
    await page.waitForTimeout(250); // the page redraws after the change
    await expect(motion.nth(i)).toBeFocused();
  }

  await settingsPage(page, 'privacy');
  await page.getByTestId('clear-log').press('Enter');
  await page.waitForTimeout(250);
  await expect(page.getByTestId('clear-log')).toBeFocused();

  await settingsPage(page, 'shortcuts');
  const row = page.locator('[data-command="shell.palette"]');
  await row.getByRole('button', { name: 'Change' }).press('Enter');
  await expect(page.locator('.nx-set-record')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(row.getByRole('button', { name: 'Change' })).toBeFocused();
  await expect(row.getByRole('button', { name: 'Change' })).toHaveAccessibleDescription('Command palette');
  await row.getByRole('button', { name: /^Reset/ }).press('Enter');
  await page.waitForTimeout(250);
  await expect(row.getByRole('button', { name: /^Reset/ })).toBeFocused();
});
