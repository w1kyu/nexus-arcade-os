// @ts-check
// What a user sees in the app windows, second part: small and maximized windows, the phone, German texts, empty apps.
// Regression: each test here failed on a fault that was found by looking at pictures.
import { existsSync, readdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { pressMod, startNexus } from '../helpers/nexus.js';

test.skip(({ isMobile }) => isMobile, 'windows');

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').Locator} Locator */

const APPS = new URL('../../src/apps/', import.meta.url);
/** @type {Record<string, { id: string, name: Record<string, string> }>} folder → manifest */
const apps = {};
for (const folder of readdirSync(APPS))
  if (existsSync(new URL(`${folder}/manifest.js`, APPS)))
    apps[folder] = (await import(new URL(`${folder}/manifest.js`, APPS).href)).default;

/** Opens an app by its folder name and returns its window. */
async function open(/** @type {Page} */ page, /** @type {string} */ folder, lang = 'en') {
  const { id, name } = apps[folder];
  await pressMod(page, 'k');
  await expect(page.locator('.nx-palette-input')).toBeFocused();
  await page.locator('.nx-palette-input').fill(name[lang]);
  await page.locator('.nx-palette-list').getByRole('option', { name: name[lang] }).first().click();
  const win = page.locator(`.nx-windows .nx-window[data-app="${id}"]`);
  await expect(win.locator('.nx-window-body > *').first()).toBeVisible();
  // A window grows while it opens: a place measured then is wrong.
  await win.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  return win;
}

/** Makes the window as small as it goes. */
async function shrink(/** @type {Page} */ page, /** @type {Locator} */ win) {
  const box = /** @type {{ x: number, y: number, width: number, height: number }} */ (await win.boundingBox());
  // By the left corner: a message can lie on the right one.
  await page.mouse.move(box.x + 2, box.y + box.height - 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 60, box.y + 60, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await win.boundingBox())?.width).toBeLessThan(box.width);
}

test.beforeEach(async ({ page }) => {
  await startNexus(page);
  await page.keyboard.press('Escape');
  await page.locator('.nx-windows [data-app="nexus.welcome"] [data-action="close"]').click();
});

/** How far an element sticks out of another one, in pixels. */
async function sticksOut(/** @type {Locator} */ inner, /** @type {Locator} */ outer) {
  const [a, b] = [await inner.boundingBox(), await outer.boundingBox()];
  if (!a || !b) return Infinity;
  return Math.max(b.x - a.x, b.y - a.y, a.x + a.width - b.x - b.width, a.y + a.height - b.y - b.height);
}

const middle = async (/** @type {Locator} */ el) => {
  const box = /** @type {{ x: number, y: number, width: number, height: number }} */ (await el.boundingBox());
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test('Beat Lab: the pattern list shows its whole text', async ({ page }) => {
  const win = await open(page, 'beatlab');
  for (const name of ['Pattern', 'Drum kit'])
    expect(
      await win.getByRole('combobox', { name }).evaluate((el) => {
        const { offsetWidth } = el;
        el.style.cssText = 'width: max-content; max-width: none';
        return /** @type {HTMLElement} */ (el).offsetWidth - offsetWidth;
      }),
      name,
    ).toBeLessThanOrEqual(0);
});

test('Circuits: the whole circuit is in a small window', async ({ page }) => {
  const win = await open(page, 'circuits');
  await shrink(page, win);
  for (const part of await win.locator('.nx-circuits-svg > g').all())
    await expect.poll(() => sticksOut(part, win.locator('.nx-circuits-svg'))).toBeLessThanOrEqual(1);
});

test('Pathfinding: the whole map is in a small window, and a click meets its cell', async ({ page }) => {
  const win = await open(page, 'pathfinding');
  await shrink(page, win);
  const canvas = win.locator('.nx-pathfinding-canvas');
  await expect.poll(() => sticksOut(canvas, win.locator('.nx-pathfinding-grid-wrap'))).toBeLessThanOrEqual(0);

  // Column 30, row 20 of 39 × 23: a wall is almost black.
  const box = /** @type {{ width: number, height: number }} */ (await canvas.boundingBox());
  await canvas.click({ position: { x: (30.5 / 39) * box.width, y: (20.5 / 23) * box.height } });
  const color = await canvas.evaluate((el) => [
    .../** @type {CanvasRenderingContext2D} */ (/** @type {HTMLCanvasElement} */ (el).getContext('2d')).getImageData(
      30 * 22 + 11,
      20 * 22 + 11,
      1,
      1,
    ).data,
  ]);
  expect(color).toEqual([5, 6, 13, 255]);
});

test('Flashcards: the card list shows no Markdown signs', async ({ page }) => {
  const win = await open(page, 'flashcards');
  await expect(win.getByRole('cell', { name: 'What is virtual memory?' })).toBeVisible();
  await expect(win.locator('table')).not.toContainText('**');
});

test('an empty app says what to do', async ({ page }) => {
  const empty = async (/** @type {string} */ folder, /** @type {string} */ text, /** @type {string} */ view = '') => {
    const win = await open(page, folder);
    if (view) await win.getByRole('button', { name: view, exact: true }).click();
    await expect(win.locator('.nx-empty').filter({ hasText: text })).toBeVisible();
    return win;
  };
  await empty('music', 'Import music files', 'Albums');
  const recorder = await empty('recorder', 'Press Record');
  await shrink(page, recorder);
  await expect(recorder.getByText('Press Record')).toBeInViewport({ ratio: 1 });
  await expect(recorder.locator('.nx-recorder-record')).toBeInViewport({ ratio: 1 });
  await empty('pdf', 'Open a PDF file', 'Viewer');
  const video = await empty('video', 'Open a video file');
  const choosing = page.waitForEvent('filechooser');
  await video.locator('.nx-empty').getByRole('button').click();
  await choosing;
  const sheets = await open(page, 'sheets');
  await sheets.getByRole('button', { name: 'Chart' }).click();
  await expect(sheets.locator('.nx-sheets-chart-overlay .nx-empty')).toContainText('Select cells with numbers');
});

test('the pause sign of the games is an icon, not a tiny letter', async ({ page }) => {
  for (const folder of ['checkers', 'racer', 'life']) {
    const win = await open(page, folder);
    const box = await win.getByRole('button', { name: 'Pause', exact: true }).locator('svg').boundingBox();
    expect(box?.height, folder).toBeGreaterThanOrEqual(16);
    await win.locator('[data-action="close"]').click();
  }
});

test.describe('maximized on a large screen', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  const openLarge = async (/** @type {Page} */ page, /** @type {string} */ folder) => {
    const win = await open(page, folder);
    await win.locator('[data-action="maximize"]').click();
    await expect.poll(async () => (await win.boundingBox())?.width).toBeGreaterThan(1800);
    return win;
  };

  for (const [folder, tool] of [
    ['graphlab', 'addNode'],
    ['automata', 'addState'],
  ])
    test(`${folder}: the drawing is in the middle, and the pointer meets it`, async ({ page }) => {
      const win = await openLarge(page, folder);
      const svg = win.locator(`.nx-${folder}-svg`);
      const circles = svg.locator('g > circle:first-child');
      await expect
        .poll(async () => {
          const places = await Promise.all((await circles.all()).map(middle));
          const xs = places.map((p) => p.x);
          return Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - (await middle(svg)).x);
        })
        .toBeLessThan(20);

      // A dragged circle and a new one are under the pointer.
      const from = await middle(circles.first());
      const to = { x: from.x - 200, y: from.y + 120 };
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 3 });
      await page.mouse.up();
      const dragged = await middle(circles.first());
      expect(Math.hypot(dragged.x - to.x, dragged.y - to.y)).toBeLessThan(3);

      await win.locator(`select:has(option[value="${tool}"])`).selectOption(tool);
      await page.mouse.click(to.x, to.y + 100);
      const added = await middle(circles.last());
      expect(Math.hypot(added.x - to.x, added.y - to.y - 100)).toBeLessThan(3);
    });

  test('Clock and Calculator keep their size', async ({ page }) => {
    const clock = await openLarge(page, 'clock');
    expect((await clock.locator('.nx-clock-grid > *').first().boundingBox())?.height).toBeLessThan(400);
    const calculator = await openLarge(page, 'calculator');
    const key = await calculator.locator('.nx-calc-key').first().boundingBox();
    expect(key?.width).toBeLessThan(200);
    expect(key?.width).toBeGreaterThan(100);
    expect(key?.height).toBeLessThan(120);
  });
});

test.describe('in German', () => {
  test.use({ locale: 'de-DE' });

  test('Turing Machine: the rule table fits in a small window', async ({ page }) => {
    const win = await open(page, 'turing', 'de');
    await shrink(page, win);
    const table = win.locator('.nx-table-view');
    const preset = win.getByRole('combobox').first();
    for (const value of await preset.locator('option').evaluateAll((all) => all.map((o) => o.getAttribute('value')))) {
      if (!value) continue;
      await preset.selectOption(value);
      expect(await table.evaluate((el) => el.offsetWidth - Number(el.parentElement?.clientWidth)), value).toBe(0);
    }
    await expect(win.getByText('Kopfposition')).toBeInViewport({ ratio: 1 });
  });

  test('numbers, dates and keys are German', async ({ page }) => {
    const grades = await open(page, 'grades', 'de');
    await expect(grades.locator('.nx-grades-card-val').first()).toHaveText('1,65');
    await expect(grades).not.toContainText(/\d\.\d/);

    const exams = await open(page, 'exams', 'de');
    await expect(exams.getByText('📅').first()).toHaveText(/📅 \d\d\.\d\d\.\d{4}/);

    const tasks = await open(page, 'tasks', 'de');
    await expect(tasks.locator('.nx-tasks-row-meta').first()).toContainText(/📅 \d\d\.\d\d\.\d{4}/);
    await tasks.getByRole('textbox', { name: /Schnelleingabe/ }).fill('Lesen morgen');
    await expect(tasks.locator('.nx-tasks-chip', { hasText: '📅' })).toHaveText(/📅 \d\d\.\d\d\.\d{4}/);

    for (const folder of ['pong', 'uttt']) await expect(await open(page, folder, 'de')).toContainText('gegen KI');

    await pressMod(page, '/');
    const keys = page.locator('kbd.nx-kbd', { hasText: 'Strg+' });
    await expect(keys.first()).toBeVisible();
    await expect(page.locator('kbd.nx-kbd', { hasText: 'Ctrl' })).toHaveCount(0);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Circuits: the whole circuit is in view', async ({ page }) => {
    const win = await open(page, 'circuits');
    for (const part of await win.locator('.nx-circuits-svg > g').all())
      await expect.poll(() => sticksOut(part, win.locator('.nx-circuits-svg'))).toBeLessThanOrEqual(1);
  });

  test('Diff: no button lies on another one', async ({ page }) => {
    const win = await open(page, 'diff');
    const boxes = await win.locator('button:visible').evaluateAll((all) =>
      all.map((el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        return { left, right, top, bottom };
      }),
    );
    const covered = boxes.flatMap((a, i) =>
      boxes
        .slice(i + 1)
        .filter((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1),
    );
    expect(covered).toEqual([]);
  });

  test('the start menu of a game hides the touch buttons behind it', async ({ page }) => {
    for (const folder of ['pong', 'blockfall', 'drifter']) {
      const win = await open(page, folder);
      const color = await win.locator(`.nx-${folder}-menu`).evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(color, folder).toMatch(/^rgb\(/); // no transparency
      await win.locator('[data-action="close"]').click();
    }
  });
});
