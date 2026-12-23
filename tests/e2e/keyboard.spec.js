// Keyboard and screen reader use of the shell and Settings: the focus stays where the user works,
// controls have a name and a state, and text can be read in the default themes.
import { expect, test } from '@playwright/test';
import { pressMod, startNexus } from '../helpers/nexus.js';

/** @typedef {import('@playwright/test').Page} Page */

test.skip(({ isMobile }) => isMobile, 'desktop shell');

/** Starts with an empty desktop: the Welcome window is closed. @param {Page} page */
async function start(page) {
  await startNexus(page);
  await page.locator('.nx-windows .nx-window.is-focused [data-action="close"]').press('Enter');
  await expect(page.locator('.nx-windows .nx-window')).toHaveCount(0);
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
