// Keyboard and screen reader use of the shell and Settings: the focus stays where the user works,
// controls have a name and a state, and text can be read in the default themes.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { pressMod, startNexus, waitForStored } from '../helpers/nexus.js';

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

/** @param {Page} page @param {string} include @param {string[]} rules */
async function violations(page, include, rules) {
  // Opening animations would be measured half transparent.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
  const result = await new AxeBuilder({ page }).include(include).withRules(rules).analyze();
  return result.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`));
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

  await page.locator('.nx-desk-grid').click({ button: 'right', position: { x: 600, y: 400 } }); // macOS has no Shift+F10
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
  await expect(page.locator('.nx-windows .nx-window')).toHaveCount(1); // the closed one fades out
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
    if (i < 5) await page.keyboard.press('Enter');
    else await page.locator('.nx-lock-form button[type=submit]').press('Enter');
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

test('the AI provider form is a dialog, and every Settings switch has a name', async ({ page }) => {
  await start(page);
  await settingsPage(page, 'accessibility');
  expect(await violations(page, '.nx-set-body', ['label', 'select-name'])).toEqual([]);
  await settingsPage(page, 'ai');
  expect(await violations(page, '.nx-set-body', ['label', 'select-name'])).toEqual([]);
  const add = page.getByTestId('btn-add-profile');
  await add.press('Enter');
  const form = page.getByRole('dialog', { name: 'Add AI Provider' });
  await expect(form.getByRole('textbox', { name: 'Name:' })).toBeFocused();
  await expect(form.getByLabel('Base URL:')).toHaveValue('http://localhost:11434');
  expect(await violations(page, '.nx-modal', ['label', 'select-name'])).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);
  await expect(add).toBeFocused();

  // The list redraws after a save: the focus stays on the button that opened the form, not on the first one.
  await add.press('Enter');
  await form.getByRole('textbox', { name: 'Name:' }).fill('Second');
  await form.getByRole('button', { name: 'Save' }).press('Enter');
  await expect(form).toHaveCount(0);
  await page.waitForTimeout(250);
  await expect(add).toBeFocused();
  const edit = page.locator('.nx-ai-profile-card', { hasText: 'Second' }).getByRole('button', { name: 'Edit' });
  await edit.press('Enter');
  const again = page.getByRole('dialog', { name: 'Edit AI Provider' });
  await again.getByRole('button', { name: 'Save' }).press('Enter');
  await expect(again).toHaveCount(0);
  await page.waitForTimeout(250);
  await expect(edit).toBeFocused();
});

test('the command palette keeps the chosen result in view and says when there is none', async ({ page }) => {
  await start(page);
  await pressMod(page, 'k');
  const input = page.locator('.nx-palette-input');
  await input.fill('e');
  const results = page.locator('.nx-palette-list [role=option]');
  await expect(results.nth(15)).toBeAttached();
  for (let i = 1; i <= 15; i++) await page.keyboard.press('ArrowDown');
  await expect(page.locator('#nx-palette-opt-15')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#nx-palette-opt-15')).toBeInViewport({ ratio: 0.9 });
  await input.fill('a');
  await expect(page.locator('#nx-palette-opt-0')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#nx-palette-opt-0')).toBeInViewport({ ratio: 0.9 });
  await input.fill('qqxxzz');
  await expect(page.locator('.nx-palette [role=status]')).toHaveText('Nothing found');
});

test('Arctic Light: the shortcuts overlay and the lock screen can be read', async ({ page }) => {
  await start(page);
  await settingsPage(page, 'personalization');
  await page.locator('[data-setting="system/theme"] select').selectOption('arctic-light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'arctic-light');
  await pressMod(page, 'k'); // Mod+/ held for long, as on a busy machine, would only peek
  await page.locator('.nx-palette-input').fill('>Keyboard shortcuts');
  await expect(page.locator('.nx-palette-list [role=option]').first()).toContainText('Keyboard shortcuts');
  await page.keyboard.press('Enter');
  await expect(page.locator('.nx-shortcuts')).toBeVisible();
  expect(await violations(page, '.nx-shortcuts', ['color-contrast'])).toEqual([]);
  await page.keyboard.press('Escape');
  await pressMod(page, 'l');
  await expect(page.locator('.nx-lock')).toBeVisible();
  expect(await violations(page, '.nx-lock', ['color-contrast'])).toEqual([]);
  await expect(page.locator('.nx-lock')).toHaveCSS('backdrop-filter', /blur/); // or the desktop shows through
});

test('a desktop icon keeps the focus after a rename and gets it back from the bar', async ({ page }) => {
  await start(page);
  for (const name of ['aaa', 'bbb', 'ccc']) {
    await page.locator('.nx-desk-grid').click({ button: 'right', position: { x: 600, y: 400 } });
    await page.getByRole('menuitem', { name: 'New folder' }).press('Enter');
    await page.locator('.nx-desk-rename').fill(name);
    await page.keyboard.press('Enter');
    await expect(page.locator(`.nx-desk-icon[data-path$="/${name}"]`)).toBeFocused();
  }
  await page.locator('.nx-tb-launcher').focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('.nx-desk-icon[data-path$="/ccc"]')).toBeFocused();
  // The way out is the grid itself, which must not send the focus back. Before it is only the browser's own toolbar.
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('.nx-desk-grid')).toBeFocused();

  // Leaving the name for another control saves it and does not call the focus back.
  await page.locator('.nx-desk-icon[data-path$="/ccc"]').press('F2');
  await page.locator('.nx-desk-rename').fill('ddd');
  await page.locator('.nx-tb-launcher').focus();
  await expect(page.locator('.nx-desk-icon[data-path$="/ddd"]')).toBeVisible();
  await page.waitForTimeout(250);
  await expect(page.locator('.nx-tb-launcher')).toBeFocused();
});

test('removing the last widget keeps the focus with the widgets and away from the icons', async ({ page }) => {
  await start(page);
  await page.locator('.nx-desk-grid').click({ button: 'right', position: { x: 600, y: 400 } });
  await page.getByRole('menuitem', { name: /Add widgets/ }).click();
  await page.locator('.nx-widget-card[data-key="nexus.widgets/clock"]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.nx-widget')).toHaveCount(1);
  await page.locator('.nx-widget').press('Delete');
  await expect(page.locator('.nx-widget')).toHaveCount(0);
  await expect(page.locator('.nx-widgets')).toBeFocused();
  await expect(page.locator('.nx-desk-icon[aria-selected="true"]')).toHaveCount(0); // one more Delete does nothing
});

test('widgets: the content fits at the default size, and a removed Pomodoro sends no reminder', async ({ page }) => {
  await start(page);
  const add = async (/** @type {string} */ key) => {
    await page.locator('.nx-desk-grid').click({ button: 'right', position: { x: 900, y: 500 } });
    await page.getByRole('menuitem', { name: /Add widgets/ }).click();
    await page.locator(`.nx-widget-card[data-key="${key}"]`).click();
    return page.locator(`.nx-widget[data-key="${key}"]`);
  };
  for (const key of ['nexus.journal/journal-widget', 'nexus.budget/budget-widget', 'nexus.timetable/now-next']) {
    const body = (await add(key)).locator('.nx-widget-body');
    await expect(body.locator('button').last()).toBeVisible();
    const cut = await body.evaluate((el) =>
      Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight),
    );
    expect.soft(cut, key).toBeLessThanOrEqual(1); // both numbers are rounded
  }

  const pomodoro = await add('nexus.widgets/pomodoro');
  await pomodoro.getByRole('button', { name: 'Start' }).click();
  await waitForStored(page, 'jobs', /Focus time is over/);
  await pomodoro.press('Delete');
  await waitForStored(page, 'jobs', /^(?!.*Focus time is over)/);
});

test('the calendar in the top bar has no broken table roles', async ({ page }) => {
  await start(page);
  await page.locator('.nx-tb-clock').press('Enter');
  await expect(page.locator('.nx-tb-cal')).toBeVisible();
  expect(await violations(page, '.nx-tb-cal', ['aria-required-children', 'aria-required-parent'])).toEqual([]);
});
