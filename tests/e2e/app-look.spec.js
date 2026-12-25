// @ts-check
// What a user sees in the app windows: nothing covered, cut or unreadable, in a small window and in a light theme too.
// Regression: each test here failed on a fault that was found by looking at pictures of all apps.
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
    await expect(win.locator('select').first()).toBeAttached();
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

test('Chess, Sudoku and Typing fit a small window', async ({ page }) => {
  await start(page);
  const chess = await open(page, 'chess');
  await shrink(page, chess);
  const board = await chess.locator('.nx-chess-board').boundingBox();
  const body = await chess.locator('.nx-window-body').boundingBox();
  if (!board || !body) throw new Error('no board');
  expect(board.x).toBeGreaterThanOrEqual(body.x);
  expect(board.x + board.width).toBeLessThanOrEqual(body.x + body.width);
  // Just wide enough for the move list beside the board, and wide but low.
  for (const size of [
    { width: '700px', height: '640px', left: '0px' },
    { width: '1000px', height: '420px', left: '0px' },
  ]) {
    await chess.evaluate((el, css) => Object.assign(el.style, css), size);
    const parts = await chess
      .locator('.nx-window-body, .nx-chess-layout, [data-testid="chess-status"], .nx-chess-board, .nx-chess-panel')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
    for (const part of parts.slice(1)) {
      expect(part.left).toBeGreaterThanOrEqual(parts[0].left);
      expect(part.right).toBeLessThanOrEqual(parts[0].right);
      expect(part.top).toBeGreaterThanOrEqual(parts[1].top);
      expect(part.bottom).toBeLessThanOrEqual(parts[1].bottom);
    }
  }
  await chess.locator('[data-action="close"]').click();

  const sudoku = await open(page, 'sudoku');
  await shrink(page, sudoku);
  await noSidewaysScroll(sudoku.locator('.nx-sudoku-app'));
  await sudoku.locator('[data-action="close"]').click();

  const typing = await open(page, 'typing');
  await shrink(page, typing);
  await noSidewaysScroll(typing.locator('.nx-typing-app'));
  // No part is squeezed below its content, so none lies on the next one.
  const squeezed = await typing
    .locator('.nx-typing-app > *')
    .evaluateAll((parts) => parts.filter((p) => p.scrollHeight > p.clientHeight + 4).map((p) => p.className));
  expect(squeezed).toEqual([]);
});

test('a small window still reaches the top of centred content', async ({ page }) => {
  await start(page);
  for (const [folder, main] of [
    ['quiz', '.nx-quiz-main'],
    ['match3', '.nx-match3-main'],
    ['uttt', '.nx-uttt-main'],
    ['recorder', '.nx-recorder-main'],
  ]) {
    const win = await open(page, folder);
    await shrink(page, win);
    const cut = await win.locator(main).evaluate((el) => {
      el.scrollTo(0, 0);
      const { top, left } = el.getBoundingClientRect();
      const boxes = [...el.children].filter((c) => c.checkVisibility()).map((c) => c.getBoundingClientRect());
      return Math.max(top - Math.min(...boxes.map((b) => b.top)), left - Math.min(...boxes.map((b) => b.left)));
    });
    expect(cut, folder).toBeLessThanOrEqual(0);
    await win.locator('[data-action="close"]').click();
  }
});

test('a small window shows all controls of an app without a sideways scroll', async ({ page }) => {
  await start(page);
  for (const [folder, root] of [
    ['photos', '.nx-photos-header'],
    ['focus', '.nx-focus'],
    ['colorlab', '.nx-colorlab-app'],
    ['converter', '.nx-converter'],
    ['grades', '.nx-grades-whatif-section'],
    ['clipboard', '.nx-clipboard'],
    ['recorder', '.nx-recorder-main'],
  ]) {
    const win = await open(page, folder);
    await shrink(page, win);
    const outside = await win.locator(root).evaluate((el) => {
      const body = /** @type {Element} */ (el.closest('.nx-window-body')).getBoundingClientRect();
      return [...el.querySelectorAll('button, input, select')]
        .filter((c) => c.checkVisibility() && !c.closest('.nx-colorlab-nav')) // this row scrolls on purpose
        .filter((c) => c.getBoundingClientRect().right > body.right + 1)
        .map((c) => c.textContent || c.className);
    });
    expect(outside, folder).toEqual([]);
    if (folder === 'recorder')
      await expect(win.locator('.nx-recorder-main button:visible').first()).toBeInViewport({ ratio: 1 });
    await win.locator('[data-action="close"]').click();
  }
  const monitor = await open(page, 'monitor');
  await shrink(page, monitor);
  const note = await monitor.locator('.nx-mon-note').first().boundingBox();
  const body = await monitor.locator('.nx-window-body').boundingBox();
  if (!note || !body) throw new Error('no note');
  expect(note.x + note.width).toBeLessThanOrEqual(body.x + body.width);
});

test('Mahjong: a blocked tile hides the signs of the tiles below it', async ({ page }) => {
  await start(page);
  const win = await open(page, 'mahjong');
  await expect(win.locator('.nx-mahjong-tile.dimmed').first()).toHaveCSS('opacity', '1');
});

test('Synth: sliders stay in their module and key names are readable', async ({ page }) => {
  await start(page, 'nexus-hud');
  const win = await open(page, 'synth');
  const outside = await win.locator('.nx-synth-param-row').evaluateAll(
    (rows) =>
      rows.filter((row) => {
        const right = row.closest('.nx-synth-module')?.getBoundingClientRect().right ?? 0;
        return [...row.children].some((c) => c.getBoundingClientRect().right > right);
      }).length,
  );
  expect(outside).toBe(0);
  expect(await contrast(win.locator('.nx-synth-key-white').first())).toBeGreaterThan(4.5);
});

test('Profile: a small window does not scroll sideways', async ({ page }) => {
  await start(page);
  const win = await open(page, 'profile');
  await shrink(page, win);
  await noSidewaysScroll(win.locator('.nx-window-body'));
  await noSidewaysScroll(win.locator('.nx-profile-app'));
});

test('Mind Map: the map is in the middle of the window, also after a resize', async ({ page }) => {
  await start(page);
  const win = await open(page, 'mindmap');
  /** How far the middle of the bright pixels (the nodes) is from the middle of the canvas, as a part of its width. */
  const offCentre = () =>
    win.locator('canvas').evaluate((node) => {
      const canvas = /** @type {HTMLCanvasElement} */ (node);
      const { width, height } = canvas;
      const { data } = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')).getImageData(
        0,
        0,
        width,
        height,
      );
      let [min, max] = [width, 0];
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] + data[i + 1] + data[i + 2] < 330) continue;
        const x = (i / 4) % width;
        min = Math.min(min, x);
        max = Math.max(max, x);
      }
      return Math.abs((min + max) / 2 / width - 0.5);
    });
  await expect.poll(offCentre).toBeLessThan(0.05);
  await win.locator('[data-action="maximize"]').click();
  await expect.poll(offCentre).toBeLessThan(0.05);
});

test('light theme: texts in Grid Defense, Connect Four and the note graph are readable', async ({ page }) => {
  await start(page, 'arctic-light');
  const defense = await open(page, 'griddefense');
  expect(await contrast(defense.locator('.nx-gd-build.selected .nx-gd-build-cost'))).toBeGreaterThan(4.5);
  await defense.locator('[data-action="close"]').click();

  const four = await open(page, 'connectfour');
  expect(await contrast(four.locator('.nx-gs-status[data-turn]'))).toBeGreaterThan(3);
  await four.locator('[data-action="close"]').click();

  const notes = await open(page, 'notes');
  await notes.getByRole('button', { name: 'Graph View' }).first().click();
  await expect
    .poll(() =>
      notes.locator('.nx-notes-graph-canvas').evaluate((node) => {
        const canvas = /** @type {HTMLCanvasElement} */ (node);
        const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
        const { data } = g.getImageData(0, 0, canvas.width, canvas.height);
        let dark = 0;
        for (let i = 0; i < data.length; i += 4)
          if (data[i + 3] > 200 && data[i] + data[i + 1] + data[i + 2] < 200) dark++;
        return dark;
      }),
    )
    .toBeGreaterThan(20);
});

test('no sign is cut or covered in Clipboard, Turing Machine and Solitaire', async ({ page }) => {
  await start(page);
  const clipboard = await open(page, 'clipboard');
  const icon = await clipboard.locator('.nx-cb-search-icon').boundingBox();
  const input = clipboard.locator('.nx-cb-search-bar input');
  const text = await input.evaluate(
    (el) => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft),
  );
  expect(text).toBeGreaterThanOrEqual((icon?.x ?? Infinity) + (icon?.width ?? 0));
  await clipboard.locator('[data-action="close"]').click();

  const turing = await open(page, 'turing');
  const covered = await turing.locator('.nx-tape-head-pointer').evaluate((el) => {
    const cell = /** @type {Element} */ (el.parentElement).getBoundingClientRect();
    return el.getBoundingClientRect().bottom - cell.top;
  });
  expect(covered).toBeLessThan(6); // it jumps a little
  await turing.locator('[data-action="close"]').click();

  const solitaire = await open(page, 'solitaire');
  await shrink(page, solitaire);
  const cut = await solitaire.locator('.nx-card-center').evaluateAll(
    (signs) =>
      signs.filter((s) => {
        const card = /** @type {Element} */ (s.parentElement).getBoundingClientRect();
        const { bottom, right } = s.getBoundingClientRect();
        return bottom > card.bottom || right > card.right;
      }).length,
  );
  expect(cut).toBe(0);
});

test.describe('in German', () => {
  test.use({ locale: 'de-DE' });
  test('Mind Map, Notes, Journal and Profile show no English word and no year with a dot', async ({ page }) => {
    await start(page);
    const mindmap = await open(page, 'mindmap', 'de');
    await expect(mindmap.getByRole('button', { name: 'Löschen' }).first()).toBeVisible();
    await mindmap.locator('[data-action="close"]').click();
    const notes = await open(page, 'notes', 'de');
    const tools = notes.locator('.nx-notes-toolbar');
    await expect(tools).toContainText('Liste');
    await expect(tools).not.toContainText(/List\b|Task|Table|Math/);
    await notes.locator('[data-action="close"]').click();
    const journal = await open(page, 'journal', 'de');
    await journal.getByPlaceholder('Titel').fill('Leer');
    await journal.getByRole('button', { name: 'Speichern' }).click();
    await expect(journal).toContainText('Kein Text');
    await journal.locator('[data-action="close"]').click();
    const profile = await open(page, 'profile', 'de');
    await profile.getByText('Rückblick', { exact: false }).first().click();
    await expect(profile).toContainText(new RegExp(`Rückblick ${new Date().getFullYear()}`));
  });
});

test('Checkers and Connect Four: the whole board is in the window, with its right shape', async ({ page }) => {
  await start(page);
  for (const [folder, board, shape] of /** @type {[string, string, number][]} */ ([
    ['checkers', '.nx-ck-board', 1],
    ['connectfour', '.nx-c4-board', 7 / 6],
  ])) {
    const win = await open(page, folder);
    const check = async () => {
      const area = await win.locator('.nx-gs-main').boundingBox();
      const box = await win.locator(board).boundingBox();
      if (!area || !box) throw new Error('no board');
      expect(box.y + box.height, folder).toBeLessThanOrEqual(area.y + area.height);
      expect(box.width / box.height, folder).toBeCloseTo(shape, 1);
    };
    await check();
    await shrink(page, win);
    await check();
    await win.locator('[data-action="close"]').click();
  }
});

test.describe('on a narrow screen', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('Grades and Photos keep their controls on the screen', async ({ page }) => {
    await start(page);
    for (const [folder, root] of [
      ['grades', '.nx-grades-whatif-section'],
      ['photos', '.nx-photos-header'],
    ]) {
      const win = await open(page, folder);
      const right = await win
        .locator(`${root} :is(button, input, select)`)
        .evaluateAll((all) => Math.max(...all.map((c) => c.getBoundingClientRect().right)));
      expect(right, folder).toBeLessThanOrEqual(390);
      if (folder === 'grades')
        expect((await win.locator('.nx-grades-list-section').boundingBox())?.height).toBeGreaterThan(200);
    }
  });
});
