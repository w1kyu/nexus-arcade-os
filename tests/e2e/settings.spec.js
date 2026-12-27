// Settings main flows: search and deep links, theme, language, accessibility, shortcuts, PIN
// lock, licenses, and backup → change → restore.
import { expect, test } from '@playwright/test';
import {
  collectErrors,
  modKey,
  openAppFromPalette,
  pressMod,
  startNexus,
  waitForDesktop,
  waitForStored,
} from '../helpers/nexus.js';

/** @typedef {import('@playwright/test').Page} Page */

const settings = (/** @type {Page} */ page) => page.locator('.nx-windows [data-testid="settings"]');
const nav = (/** @type {Page} */ page, /** @type {string} */ id) =>
  settings(page).locator(`[data-testid="settings-nav"][data-page="${id}"]`);
const row = (/** @type {Page} */ page, /** @type {string} */ id) => settings(page).locator(`[data-setting="${id}"]`);

async function openSettings(/** @type {Page} */ page) {
  await page.keyboard.press('Escape');
  await pressMod(page, 'Comma');
  await expect(settings(page)).toBeVisible();
}

test.describe('settings', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop flows');

  test('search, theme, palette deep link, language, accessibility, shortcuts, lock, licenses', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = collectErrors(page);
    await startNexus(page);
    await openSettings(page);

    // Each nav item shows its icon and its label once (regression: the label refresh used to
    // overwrite the icon with a second copy of the label).
    const personalization = nav(page, 'personalization');
    await expect(personalization.locator('svg.nx-icon')).toHaveCount(1);
    await expect(personalization).toHaveText('Personalization');

    // Search finds a single setting and jumps to it.
    await settings(page).getByTestId('settings-search').fill('dock position');
    await settings(page).getByTestId('settings-result').first().click();
    await expect(row(page, 'system/dockPosition')).toHaveClass(/is-highlighted/);
    await expect(nav(page, 'desktop')).toHaveAttribute('aria-current', 'page');

    // Changing the theme applies at once, including time-based schedule controls.
    await nav(page, 'personalization').click();
    await row(page, 'system/theme').locator('select').selectOption('schedule');
    await expect(row(page, 'system/themeScheduleLightStart').locator('input[type="time"]')).toBeVisible();
    await expect(row(page, 'system/themeScheduleDarkStart').locator('input[type="time"]')).toBeVisible();
    await row(page, 'system/themeScheduleLightStart').locator('input[type="time"]').fill('06:30');
    await row(page, 'system/theme').locator('select').selectOption('synthwave');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'synthwave');

    // The palette's @ mode opens a setting in Settings.
    await pressMod(page, 'k');
    await page.keyboard.type('@Keyboard focus ring');
    await expect(page.getByRole('option', { name: /Keyboard focus ring/ }).first()).toBeVisible();
    await page.keyboard.press('Enter');
    await page.getByRole('option', { name: 'Open in Settings' }).click();
    await expect(nav(page, 'accessibility')).toHaveAttribute('aria-current', 'page');
    await expect(row(page, 'system/focusRing')).toHaveClass(/is-highlighted/);

    // Accessibility options take effect on the whole OS.
    await row(page, 'system/focusRing')
      .getByRole('radio', { name: /Strong/ })
      .click();
    await expect(page.locator('html')).toHaveAttribute('data-focus-ring', 'strong');
    // The switch's checkbox covers the control, so a normal check waits until it is visible and stable.
    await row(page, 'system/largeTargets').locator('input').check();
    await expect(page.locator('html')).toHaveAttribute('data-large-targets', 'true');

    // Language: the whole app switches.
    await nav(page, 'language').click();
    await row(page, 'system/language').getByRole('radio', { name: 'German' }).click();
    await expect(nav(page, 'language')).toContainText('Sprache & Region');
    await row(page, 'system/language').getByRole('radio', { name: 'Englisch' }).click();
    await expect(nav(page, 'language')).toContainText('Language & Region');

    // Shortcuts: record a new one for "Change theme…".
    await nav(page, 'shortcuts').click();
    await settings(page).getByPlaceholder('Filter shortcuts').fill('change theme');
    const themeRow = settings(page).locator('[data-command="system.theme.pick"]');
    await themeRow.getByRole('button', { name: 'Change', exact: true }).click();
    await page.keyboard.press('Control+Alt+j');
    await expect(themeRow.locator('kbd')).toHaveText((await modKey(page)) === 'Meta' ? '⌃⌥J' : 'Ctrl+Alt+J');
    await page.keyboard.press('Control+Alt+j');
    await expect(page.locator('.nx-palette-input')).toBeFocused();
    await page.keyboard.press('Escape'); // back from the theme list
    await page.keyboard.press('Escape'); // close the palette
    await expect(page.locator('.nx-palette-input')).toBeHidden();

    // PIN lock: set, then remove.
    await nav(page, 'profiles').click();
    await settings(page).getByRole('button', { name: 'Set a PIN or password' }).click();
    const pin = page.getByRole('dialog', { name: 'Set a PIN or password' });
    await pin.getByLabel('New PIN or password').fill('2468');
    await pin.getByLabel('Repeat').fill('2468');
    await pin.getByRole('button', { name: 'Save' }).click();
    await expect(settings(page)).toContainText('Locked with a PIN');
    await settings(page).getByRole('button', { name: 'Remove lock' }).click();
    const remove = page.getByRole('dialog', { name: 'Remove lock' });
    await remove.getByLabel('Current PIN or password').fill('2468');
    await remove.getByRole('button', { name: 'Remove lock' }).click();
    await expect(settings(page)).toContainText('No lock');

    // About lists the bundled licenses.
    await nav(page, 'about').click();
    await expect(
      settings(page).getByTestId('licenses').locator('details', { hasText: 'codemirror' }).first(),
    ).toBeVisible();
    await expect(settings(page).getByTestId('licenses').locator('details', { hasText: 'JetBrains Mono' })).toHaveCount(
      1,
    );

    // The page survives a reload.
    await waitForStored(page, 'kv', /"state":\{"page":"about"/);
    await page.reload();
    await waitForDesktop(page);
    await expect(nav(page, 'about')).toHaveAttribute('aria-current', 'page');
    expect(errors).toEqual([]);
  });

  test('a refresh keeps a click on a navigation label', async ({ page }) => {
    await startNexus(page);
    await openSettings(page);
    await nav(page, 'accessibility').click();
    const strong = row(page, 'system/focusRing').getByRole('radio', { name: /Strong/ });
    await expect(strong).toHaveAttribute('aria-checked', 'false');

    // WebKit drops the click if the label's text node changes during the press.
    const language = nav(page, 'language');
    await language.locator('.nx-set-nav-label').hover();
    await page.mouse.down();
    await strong.dispatchEvent('click');
    await expect(strong).toHaveAttribute('aria-checked', 'true'); // the refresh ran
    await page.mouse.up();
    await expect(language).toHaveAttribute('aria-current', 'page');
  });

  test('a custom theme survives a cancelled theme preview and the high-contrast switch', async ({ page }) => {
    await startNexus(page);
    await openSettings(page);
    await nav(page, 'themeEditor').click();
    await settings(page).getByTestId('theme-generate').click();
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'custom');

    // Both ways to the list of themes: the command and the setting.
    for (const query of ['Change theme', 'Theme']) {
      await pressMod(page, 'k');
      await page.keyboard.type(query);
      await page.locator('.nx-palette-item, [role="option"]').filter({ hasText: query }).first().click();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await expect(html).not.toHaveAttribute('data-theme', 'custom');
      await page.keyboard.press('Escape');
      await expect(html).toHaveAttribute('data-theme', 'custom');
      await page.keyboard.press('Escape');
    }

    await nav(page, 'accessibility').click();
    const contrast = settings(page).locator('label.nx-set-switch', { has: page.locator('#nx-set-high-contrast') });
    await contrast.click();
    await expect(html).toHaveAttribute('data-theme', 'high-contrast');
    await contrast.click();
    await expect(html).toHaveAttribute('data-theme', 'custom');
  });

  test('a theme preview saves nothing, so a quick Escape or a reload keeps the custom theme', async ({ page }) => {
    await startNexus(page);
    await openSettings(page);
    await nav(page, 'themeEditor').click();
    await settings(page).getByTestId('theme-generate').click();
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'custom');

    for (const query of ['Change theme', 'Theme']) {
      await pressMod(page, 'k');
      await page.keyboard.type(query);
      await page.locator('.nx-palette-item, [role="option"]').filter({ hasText: query }).first().click();
      await expect(page.locator('.nx-palette-item, [role="option"]').filter({ hasText: 'Matrix' })).toBeVisible();
      // In one step: no time for a write to finish between the preview and Escape.
      await page.evaluate(() => {
        for (const key of ['ArrowDown', 'ArrowDown', 'Escape'])
          document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      });
      await page.waitForTimeout(500);
      await expect(html).toHaveAttribute('data-theme', 'custom');
      await page.keyboard.press('Escape');
    }

    // "Open in Settings" ends the preview too.
    await pressMod(page, 'k');
    await page.keyboard.type('@Theme');
    await page
      .getByRole('option', { name: /^Theme/ })
      .first()
      .click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(html).not.toHaveAttribute('data-theme', 'custom');
    await page.getByRole('option', { name: 'Open in Settings' }).click();
    await expect(html).toHaveAttribute('data-theme', 'custom');

    await pressMod(page, 'k');
    await page.keyboard.type('Change theme');
    await page.locator('.nx-palette-item, [role="option"]').filter({ hasText: 'Change theme' }).first().click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(html).not.toHaveAttribute('data-theme', 'custom');
    await page.waitForTimeout(500);
    await page.reload();
    await waitForDesktop(page);
    await expect(html).toHaveAttribute('data-theme', 'custom');
  });

  test('a built-in theme replaces the custom theme, also the one that was chosen before it', async ({ page }) => {
    await startNexus(page);
    const html = page.locator('html');
    const before = /** @type {string} */ (await html.getAttribute('data-theme'));
    await openSettings(page);
    await nav(page, 'themeEditor').click();
    await settings(page).getByTestId('theme-generate').click();
    await expect(html).toHaveAttribute('data-theme', 'custom');
    await waitForStored(page, 'settings', /"key":"customTheme"/);
    await pressMod(page, 'k');
    await page.keyboard.type('Change theme');
    await page.locator('.nx-palette-item, [role="option"]').filter({ hasText: 'Change theme' }).first().click();
    await page.locator('.nx-palette-item, [role="option"]').filter({ hasText: 'Nexus HUD' }).first().click();
    await expect(html).toHaveAttribute('data-theme', before);
    await waitForStored(page, 'settings', /^(?!.*"key":"customTheme")/); // a default value has no record
    await page.reload();
    await waitForDesktop(page);
    await expect(html).toHaveAttribute('data-theme', before);
  });

  // Regression (found while working on #7): a page refresh between pointerdown and pointerup replaced the pressed button.
  test('a page refresh during a press keeps the click', async ({ page }) => {
    const errors = collectErrors(page);
    await startNexus(page);
    await openSettings(page);
    await nav(page, 'themeEditor').click();
    await settings(page).getByTestId('theme-generate').hover();
    await page.mouse.down();
    const trafficLights = row(page, 'system/titlebarStyle').getByRole('radio', { name: /Traffic lights/ });
    await trafficLights.dispatchEvent('click');
    await expect(page.locator('html')).toHaveAttribute('data-titlebar', 'macos');
    await page.waitForTimeout(300); // longer than the 60-ms refresh delay
    await page.mouse.up();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'custom');
    // The delayed refresh still runs after the release.
    await expect(trafficLights).toHaveAttribute('aria-checked', 'true');
    expect(errors).toEqual([]);
  });

  test('backup → change → restore brings the data back', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = collectErrors(page);
    await startNexus(page);
    await openSettings(page);
    await nav(page, 'personalization').click();
    await row(page, 'system/theme').locator('select').selectOption('matrix');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'matrix');

    // Export with a password.
    await nav(page, 'backup').click();
    await settings(page).getByLabel('Password (optional)').fill('secret');
    await settings(page).getByLabel('Repeat password').fill('secret');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      settings(page).getByTestId('backup-export').click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.nexus-backup$/);
    const file = await download.path();

    // Change something, then restore the backup (replace).
    await nav(page, 'personalization').click();
    await row(page, 'system/theme').locator('select').selectOption('paper');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper');
    await nav(page, 'backup').click();
    await settings(page).getByTestId('backup-file').setInputFiles(file);
    const preview = settings(page).getByTestId('backup-preview');
    await expect(preview).toContainText('encrypted');
    // A wrong password: the field stays for the next try.
    await preview.getByLabel('Password (optional)').fill('wrong');
    await preview.getByRole('button', { name: 'Open' }).click();
    await expect(preview).toContainText('That password is wrong');
    await preview.getByLabel('Password (optional)').fill('secret');
    await preview.getByRole('button', { name: 'Open' }).click();
    await expect(preview).toContainText('Made with');
    await expect(preview).not.toContainText('null');

    // Another tab would write its old data over the restored data.
    const restore = async () => {
      await preview.getByTestId('backup-restore').click();
      await page.locator('.nx-modal').getByRole('button', { name: 'Restore', exact: true }).click();
    };
    const other = await page.context().newPage();
    await other.goto(page.url());
    await waitForDesktop(other);
    await page.bringToFront(); // WebKit draws a tab in the background so rarely that a click waits too long
    await restore();
    await expect(page.locator('.nx-toast', { hasText: 'open in another tab' })).toBeVisible();
    await other.close();
    // Unsaved input must not stop the reload: after a restore this page can no longer save anything.
    const http = await openAppFromPalette(page, 'HTTP Client', 'nexus.httpclient');
    await http.getByPlaceholder(/^Enter URL/).fill('https://api.example/items');
    /** @type {string[]} */
    const dialogs = [];
    page.on('dialog', (dialog) => (dialogs.push(dialog.type()), dialog.accept()));
    await openSettings(page);
    await restore();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'matrix');
    await waitForDesktop(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'matrix');
    expect(dialogs).toEqual([]);
    expect(errors).toEqual([]);
  });
});

test.describe('system apps on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone layout');

  // Regression (14.5): the narrow-window rules sat in a container query on the container itself,
  // so Settings pages and App Center's list stayed in the 200-px sidebar column on phones.
  for (const [query, option, selector] of [
    ['Settings', /^Settings/, '.nx-windows .nx-set-main'],
    ['App Center', /^App Center/, '.nx-windows .nx-ac-main'],
    ['Help', /^Help/, '.nx-windows .nx-help-main'],
  ]) {
    test(`${query} content uses the full width`, async ({ page }) => {
      await startNexus(page);
      await page.getByRole('navigation', { name: 'App bar' }).getByRole('button', { name: /Apps/ }).tap();
      await page.locator('.nx-launcher-search').fill(String(query));
      await page.locator('.nx-launcher-tile').filter({ hasText: option }).first().tap();
      // Settings opens on its last page; on a fresh profile that is Personalization.
      const box = await page.locator(String(selector)).first().boundingBox();
      expect(box?.width ?? 0).toBeGreaterThan(330);
    });
  }
});

test.describe('apps on the app frame, on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone layout');

  // 14.5: the sidebar of these apps is a sheet on phones, opened from the frame's toggle.
  for (const [query, option, appId] of [
    ['Nexus Notes', /^Nexus Notes/, 'nexus.notes'],
    ['Tasks', /^Tasks/, 'nexus.tasks'],
    ['Bookmarks', /^Bookmarks/, 'nexus.bookmarks'],
  ]) {
    test(`${query}: sidebar is a sheet, content is full width`, async ({ page }) => {
      await startNexus(page);
      await page.getByRole('navigation', { name: 'App bar' }).getByRole('button', { name: /Apps/ }).tap();
      await page.locator('.nx-launcher-search').fill(String(query));
      await page.locator('.nx-launcher-tile').filter({ hasText: option }).first().tap();
      const win = page.locator(`.nx-windows .nx-window[data-app="${appId}"]`);
      const frame = win.locator('.nx-app-frame.is-narrow').first();
      await expect(frame).toBeVisible();
      const sidebar = frame.locator('> .nx-app-frame-sidebar');
      await expect(sidebar).toHaveJSProperty('inert', true);
      const content = await frame.locator('> .nx-app-frame-content').boundingBox();
      expect(content?.width ?? 0).toBeGreaterThan(330);
      await frame.locator('.nx-app-frame-side-toggle').first().tap();
      await expect(sidebar).toHaveJSProperty('inert', false);
      await expect(frame.locator('> .nx-app-frame-scrim')).toBeVisible();
    });
  }
});
