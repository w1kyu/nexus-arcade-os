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

/** Another browser tab of the same profile. */
async function otherTab(/** @type {Page} */ page) {
  const other = await page.context().newPage();
  await other.goto('/');
  await waitForDesktop(other);
  return other;
}

/** Types `line` in the Terminal; the returned function runs it. */
async function command(/** @type {Page} */ page, /** @type {string} */ line) {
  if (!(await page.getByTestId('term-input').count())) await openApp(page, 'Terminal');
  await page.getByTestId('term-input').first().fill(line);
  return () => page.getByTestId('term-input').first().press('Enter');
}

const closeWelcome = (/** @type {Page} */ page) =>
  page.locator('.nx-windows .nx-window').getByRole('button', { name: 'Close' }).click();

/** The running phase of Focus (25 minutes) ends now. */
const endPhase = (/** @type {Page} */ page) =>
  page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 25 * 60_000;
  });

async function startFocus(/** @type {Page} */ page) {
  await openApp(page, 'Focus');
  const win = page.locator('.nx-windows .nx-window[data-app="nexus.focus"]');
  await win.getByRole('button', { name: 'Start', exact: true }).click();
  return win;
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
  { key: 'nexus.focus/goal', message: changed('nexus.focus', 'sessions') },
  { key: 'nexus.budget/budget-widget', message: changed('nexus.budget', 'transactions') },
  { key: 'nexus.timetable/now-next', message: changed('nexus.timetable', 'courses') },
  { key: 'nexus.tasks/today', message: changed('nexus.tasks', 'tasks'), filledBy: 'Tasks' },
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

  for (const { key, message, filledBy } of WIDGETS) {
    test(`widget ${key}`, async ({ page }) => {
      await startNexus(page);
      await closeWelcome(page);
      if (filledBy) {
        await openApp(page, filledBy); // its first start adds examples
        await expect(page.locator('.nx-tasks-row').first()).toBeVisible();
        await page.keyboard.press('Alt+w');
      }
      await page.locator('.nx-desk-grid').click({ button: 'right', position: { x: 900, y: 600 } });
      await page.getByRole('menuitem', { name: /Add widgets/ }).click();
      await page.locator(`.nx-widget-card[data-key="${key}"]`).click();
      await page.keyboard.press('Escape');
      const widget = page.locator(`.nx-widget[data-key="${key}"]`);
      if (!message) await widget.getByRole('button', { name: 'Start' }).click();
      const control = message
        ? widget.locator('.nx-btn, input').first()
        : widget.getByRole('button', { name: 'Pause' });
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

  test('desktop: a file that another browser tab creates', async ({ page }) => {
    await startNexus(page);
    await closeWelcome(page);
    const other = await otherTab(page);
    await (
      await command(other, 'touch ~/Desktop/old.txt')
    )();
    const icon = (/** @type {string} */ name) => page.locator(`.nx-desk-icon[data-path$="/${name}"]`);
    await expect(icon('old.txt')).toBeVisible();
    const place = await icon('old.txt').boundingBox();
    await expectClick(page, icon('old.txt'), await command(other, 'touch ~/Desktop/new.txt'));
    await expect(icon('new.txt')).toBeVisible();
    expect(await icon('old.txt').boundingBox()).toEqual(place); // the new file does not take its place

    // During a drag: the icon goes where it is dropped.
    const x = /** @type {{ x: number }} */ (place).x + 40;
    const y = /** @type {{ y: number }} */ (place).y + 40;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 150, y + 100, { steps: 4 });
    await (
      await command(other, 'touch ~/Desktop/newer.txt')
    )();
    await page.waitForTimeout(400);
    await page.mouse.move(x + 92 * 4, y + 100 * 2, { steps: 4 });
    await page.mouse.up();
    await expect(icon('newer.txt')).toBeVisible();
    expect((await icon('old.txt').boundingBox())?.x).toBeCloseTo(x - 40 + 92 * 4, 0);
  });

  test('top bar: the name of an app whose timer runs', async ({ page }) => {
    await startNexus(page);
    await startFocus(page);
    const name = page.locator('.nx-tb-app');
    await expectClick(page, name, () => page.waitForTimeout(600));
    await page.keyboard.press('Escape');
    await name.focus();
    await page.waitForTimeout(1200);
    await expect(name).toBeFocused();
  });

  test('top bar: workspaces while a window opens', async ({ page }) => {
    await startNexus(page);
    await expectClick(page, page.locator('.nx-tb-ws').nth(1), () => page.keyboard.press('Alt+w'));
    await expect(page.locator('.nx-tb-ws').nth(1)).toHaveAttribute('aria-pressed', 'true');
  });

  test('top bar: the bell and the volume while another browser tab changes them', async ({ page }) => {
    await startNexus(page);
    const other = await otherTab(page);
    // A press on the icon itself, which the redraw replaces.
    await expectClick(page, page.locator('.nx-tb-bell'), await command(other, 'notify hello'));
    await expect(page.locator('.nx-center')).toBeVisible();
    await page.keyboard.press('Escape');
    await other.keyboard.press('Alt+n');
    const volume = page.getByRole('button', { name: /^Volume/ });
    await expectClick(page, volume, () => other.locator('[data-tile="mute"]').click());
    await expect(page.locator('.nx-tb-volume')).toBeVisible();
  });

  test('notification center: another browser tab notifies and changes a setting', async ({ page }) => {
    await startNexus(page);
    const other = await otherTab(page);
    await (
      await command(other, 'notify one')
    )();
    await page.keyboard.press('Alt+n');
    const items = page.locator('.nx-center-item');
    await expect(items).toHaveCount(1);
    await expectClick(page, items.first().getByRole('button'), await command(other, 'notify two'));
    await expect(items).toHaveCount(1);
    await expect(items).toContainText('two');
    await other.keyboard.press('Alt+n');
    await expectClick(page, page.locator('[data-tile="mute"]'), () => other.locator('[data-tile="saver"]').click());
    await expect(page.locator('[data-tile="mute"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('launcher widget: an app that starts during the press', async ({ page }) => {
    await startNexus(page);
    await closeWelcome(page);
    await page.locator('.nx-desk-grid').click({ button: 'right', position: { x: 900, y: 600 } });
    await page.getByRole('menuitem', { name: /Add widgets/ }).click();
    await page.locator('.nx-widget-card[data-key="nexus.widgets/launcher"]').click();
    await page.keyboard.press('Escape');
    await expectClick(page, page.locator('.nx-wlaunch button').first(), () =>
      // Its window does not cover the widget.
      page.locator('.nx-wlaunch button[title="Terminal"]').dispatchEvent('click'),
    );
  });

  test('command palette: the results of the last typed letters come', async ({ page }) => {
    await startNexus(page);
    await pressMod(page, 'k');
    const input = page.locator('.nx-palette-input');
    await input.fill('App');
    const entry = page.locator('.nx-palette-item', { hasText: 'App Center', has: page.locator('mark') }).first();
    await expectClick(page, entry, () => input.fill('App C'));
    await expect(page.locator('.nx-windows .nx-window[data-app="nexus.appcenter"]')).toBeVisible();
  });

  test('app center: another browser tab uninstalls an app', async ({ page }) => {
    await startNexus(page);
    await openApp(page, 'App Center');
    const other = await otherTab(page);
    await openApp(other, 'App Center');
    const cards = page.getByTestId('appcenter-card');
    const before = await cards.count();
    await other.locator('[data-testid="appcenter-card"][data-app="nexus.snake"] button').click();
    await other.getByTestId('uninstall').click();
    await expectClick(page, page.locator('.nx-ac-cat').nth(2), () =>
      other.locator('.nx-btn.is-danger', { hasText: 'Uninstall' }).click(),
    );
    await page.locator('.nx-ac-cat').first().click();
    await expect(cards).toHaveCount(before);
    await expect(page.locator('[data-app="nexus.snake"]')).toHaveClass(/is-hidden/);
  });

  test('focus: the phase ends during the press', async ({ page }) => {
    const errors = collectErrors(page);
    await startNexus(page);
    let win = await startFocus(page);
    await expectClick(page, win.getByRole('button', { name: 'Pause' }), async () => {
      await endPhase(page);
      await page.waitForTimeout(1000);
    });
    // Pause did not start the break.
    await expect(win.locator('.nx-focus-phase-badge')).toHaveText('Short Break');
    await expect(win.getByRole('button', { name: 'Start', exact: true })).toBeVisible();

    // A volume that is dragged stays in the hand.
    win = await startFocus(page);
    await win.getByRole('tab', { name: 'Sounds' }).click();
    const slider = win.locator('input[type=range]').first();
    const box = /** @type {{ x: number, y: number, width: number, height: number }} */ (await slider.boundingBox());
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + 5, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.3, y, { steps: 3 });
    await endPhase(page);
    await page.waitForTimeout(1500);
    await page.mouse.move(box.x + box.width * 0.9, y, { steps: 3 });
    await page.mouse.up();
    expect(Number(await slider.inputValue())).toBeGreaterThan(80);
    expect(errors).toEqual([]);
  });
});
