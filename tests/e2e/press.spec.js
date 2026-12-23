// @ts-check
// A redraw that the user did not start (another browser tab, a timer, a save that ends late) must not
// replace a control between pointerdown and pointerup: the browser then sends no click.
import { expect, test } from '@playwright/test';
import { collectErrors, pressMod, startNexus, waitForDesktop } from '../helpers/nexus.js';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').Locator} Locator */

const changed = (/** @type {string} */ scope, /** @type {string} */ collection) => ({
  type: 'storage:changed',
  payload: { scope, collection, type: 'put', id: 'other-tab' },
});

/** Sends a change the way another browser tab of the same profile does. */
const fromOtherTab = (/** @type {Page} */ page, /** @type {object} */ message) =>
  page.evaluate(async (data) => {
    for (const { name } of await indexedDB.databases()) new BroadcastChannel(`nexus:${name}`).postMessage(data);
  }, message);

async function openApp(/** @type {Page} */ page, /** @type {string} */ title) {
  await pressMod(page, 'k');
  await page.locator('.nx-palette-input').fill(title);
  await page.locator('.nx-palette-list').getByRole('option', { name: title }).first().click();
}

/** @type {{ app: string, title: string, control: string, message: object, tab?: RegExp }[]} */
const CASES = [
  {
    app: 'bookmarks',
    title: 'Bookmarks',
    control: '.nx-bm-nav-item',
    message: changed('nexus.bookmarks', 'bookmarks'),
  },
  { app: 'budget', title: 'Budget', control: '.nx-budget button', message: changed('nexus.budget', 'transactions') },
  { app: 'calendar', title: 'Calendar', control: '.nx-cal-mini-day', message: changed('nexus.calendar', 'events') },
  { app: 'clipboard', title: 'Clipboard', control: '.nx-cb-tab', message: { type: 'clipboard:changed' } },
  {
    app: 'clock',
    title: 'Clock',
    control: '.nx-clock-nav button',
    message: changed('nexus.clock', 'timers'),
    tab: /Timers/,
  },
  {
    app: 'files',
    title: 'File Explorer',
    control: '.nx-files-place',
    message: { type: 'vfs:changed', payload: { type: 'create', path: '/other-tab.txt', nodeType: 'file' } },
  },
  { app: 'habits', title: 'Habits', control: '.nx-habits button', message: changed('nexus.habits', 'logs') },
  { app: 'journal', title: 'Journal', control: '.nx-journal button', message: changed('nexus.journal', 'entries') },
  {
    app: 'profile',
    title: 'Profile',
    control: '.nx-profile-app button',
    message: { type: 'settings:changed', payload: { scope: 'system', key: 'doNotDisturb', value: false } }, // unlocks one
  },
  {
    app: 'snippets',
    title: 'Snippet Manager',
    control: '.nx-snippet-item',
    message: changed('nexus.snippets', 'snippets'),
  },
  { app: 'tasks', title: 'Tasks', control: '.nx-tasks-nav-item', message: changed('nexus.tasks', 'tasks') },
];

/** Holds the mouse on a control while `redraw` causes a redraw; the control must get its click. */
async function expectClick(
  /** @type {Page} */ page,
  /** @type {Locator} */ control,
  /** @type {() => unknown} */ redraw,
) {
  await control.hover();
  await page.waitForTimeout(600); // redraws of the start are over
  await page.mouse.down();
  // Only now: a widget that redraws every second could replace the control before the press.
  const el = await control.elementHandle();
  await el?.evaluate((node) => node.addEventListener('click', () => node.setAttribute('data-clicked', '')));
  await redraw();
  await page.waitForTimeout(700); // longer than the longest delay (400 ms, Files)
  await page.mouse.up();
  expect(await el?.evaluate((node) => node.hasAttribute('data-clicked'))).toBe(true);
}

const WIDGETS = [
  { key: 'nexus.habits/habits-widget', message: changed('nexus.habits', 'logs') },
  { key: 'nexus.journal/journal-widget', message: changed('nexus.journal', 'entries') },
  { key: 'nexus.widgets/pomodoro' }, // redraws every second while it runs
];

test.describe('a redraw during a press keeps the click', () => {
  test.skip(({ isMobile }) => isMobile, 'mouse');

  for (const { app, title, control, message, tab } of CASES) {
    test(app, async ({ page }) => {
      const errors = collectErrors(page);
      await startNexus(page);
      await openApp(page, title);
      const win = page.locator(`.nx-windows .nx-window[data-app="nexus.${app}"]`);
      if (tab) await win.getByRole('button', { name: tab }).click();
      await expectClick(page, win.locator(control).first(), () => fromOtherTab(page, message));
      expect(errors).toEqual([]);
    });
  }

  for (const { key, message } of WIDGETS) {
    test(`widget ${key}`, async ({ page }) => {
      await startNexus(page);
      await page.locator('.nx-windows .nx-window').getByRole('button', { name: 'Close' }).click(); // Welcome
      await page.locator('.nx-desk-grid').click({ button: 'right', position: { x: 900, y: 600 } });
      await page.getByRole('menuitem', { name: /Add widgets/ }).click();
      await page.locator(`.nx-widget-card[data-key="${key}"]`).click();
      await page.keyboard.press('Escape');
      const widget = page.locator(`.nx-widget[data-key="${key}"]`);
      if (!message) await widget.getByRole('button', { name: 'Start' }).click();
      const control = message ? widget.locator('.nx-btn').first() : widget.getByRole('button', { name: 'Pause' });
      await expectClick(page, control, () => (message ? fromOtherTab(page, message) : page.waitForTimeout(600)));
    });
  }

  test('files: a file that another browser tab creates', async ({ page }) => {
    await startNexus(page);
    await openApp(page, 'File Explorer');
    const other = await page.context().newPage();
    await other.goto('/');
    await waitForDesktop(other);
    await openApp(other, 'Terminal');
    await other.locator('[data-testid="term-input"]').first().fill('touch ~/other-tab.txt');
    const items = page.getByTestId('files-item');
    await expectClick(page, items.first(), () => other.keyboard.press('Enter'));
    await expect(items.filter({ hasText: 'other-tab.txt' })).toBeVisible(); // the redraw came after the release
  });

  test('tasks: a task that is saved during the press', async ({ page }) => {
    const errors = collectErrors(page);
    await startNexus(page);
    await openApp(page, 'Tasks');
    const win = page.locator('.nx-windows .nx-window[data-app="nexus.tasks"]');
    await expectClick(page, win.locator('.nx-tasks-nav-item', { hasText: 'Statistics' }), () =>
      win.locator('.nx-tasks-row input[type="checkbox"]').first().dispatchEvent('click'),
    );
    await expect(win.locator('.nx-tasks-stats')).toBeVisible();
    // The delayed redraw still runs after the release.
    await expect(win.locator('.nx-tasks-nav-item', { hasText: 'Completed' })).toContainText('1');
    expect(errors).toEqual([]);
  });
});
