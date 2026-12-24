// @ts-check
// What a user sees in the app windows: nothing covered, cut or unreadable, in a small window and in a light theme too.
// Regression: each test here failed on a fault that was found by looking at pictures of all apps.
import { existsSync, readdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { startNexus } from '../helpers/nexus.js';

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
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.locator('.nx-palette-input')).toBeFocused();
  await page.locator('.nx-palette-input').fill(name[lang]);
  await page.locator('.nx-palette-list').getByRole('option', { name: name[lang] }).first().click();
  const win = page.locator(`.nx-windows .nx-window[data-app="${id}"]`);
  await expect(win.locator('.nx-window-body > *').first()).toBeVisible();
  return win;
}

/** Makes the window as small as it goes. */
async function shrink(/** @type {Page} */ page, /** @type {Locator} */ win) {
  await win.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const box = /** @type {{ x: number, y: number, width: number, height: number }} */ (await win.boundingBox());
  // By the left corner: a message can lie on the right one.
  await page.mouse.move(box.x + 2, box.y + box.height - 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 60, box.y + 60, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await win.boundingBox())?.width).toBeLessThan(box.width);
}

async function start(/** @type {Page} */ page, theme = '') {
  await startNexus(page);
  await page.keyboard.press('Escape');
  await page.locator('.nx-windows [data-app="nexus.welcome"] [data-action="close"]').click();
  if (!theme) return;
  const settings = await open(page, 'settings');
  await settings.locator('[data-setting="system/theme"] select').selectOption(theme);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await settings.locator('[data-action="close"]').click();
}

const noSidewaysScroll = (/** @type {Locator} */ el) =>
  expect.poll(() => el.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(1);

/** WCAG contrast of the text color of an element and the first solid background behind it. */
const contrast = (/** @type {Locator} */ el) =>
  el.evaluate((node) => {
    const g = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
    const light = (/** @type {string} */ color) => {
      g.clearRect(0, 0, 1, 1);
      g.fillStyle = color;
      g.fillRect(0, 0, 1, 1);
      const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
      const [x, y, z] = [r, gr, b].map((v) =>
        v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
      );
      return { l: 0.2126 * x + 0.7152 * y + 0.0722 * z, a };
    };
    const text = light(getComputedStyle(node).color).l;
    /** @type {Element | null} */
    let behind = node;
    while (behind && light(getComputedStyle(behind).backgroundColor).a < 255) behind = behind.parentElement;
    const back = light(getComputedStyle(behind ?? document.body).backgroundColor).l;
    return (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05);
  });

test('menus, dialogs and the overview blur what is behind them', async ({ page }) => {
  await start(page);
  const filters = await page.evaluate(() =>
    ['nx-glass', 'nx-overview'].map((name) => {
      const el = document.body.appendChild(Object.assign(document.createElement('div'), { className: name }));
      const { backdropFilter } = getComputedStyle(el);
      el.remove();
      return backdropFilter;
    }),
  );
  for (const filter of filters) expect(filter).toContain('blur');
});

test('a list in a toolbar is as wide as its texts, not as the window', async ({ page }) => {
  await start(page);
  for (const folder of ['automata', 'turing', 'sorting', 'tasks', 'timetable']) {
    const win = await open(page, folder);
    const widths = await win.locator('select').evaluateAll((all) => all.map((s) => s.getBoundingClientRect().width));
    expect(Math.max(...widths), folder).toBeGreaterThan(0);
    expect(Math.max(...widths), folder).toBeLessThan(330);
    await win.locator('[data-action="close"]').click();
  }
});

test('Circuits: the tools do not cover the drawing', async ({ page }) => {
  await start(page);
  const win = await open(page, 'circuits');
  const tools = await win.locator('.nx-circuits-tools').boundingBox();
  const drawing = await win.locator('.nx-circuits-svg').boundingBox();
  expect(drawing?.y).toBeGreaterThanOrEqual((tools?.y ?? 0) + (tools?.height ?? Infinity) - 1);
});
