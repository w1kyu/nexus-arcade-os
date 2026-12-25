// @ts-check
// Phone screen and touch: faults found in the phone audit. Runs in the `web-mobile` project only.
import { expect, test } from '@playwright/test';
import { startNexus } from '../helpers/nexus.js';

/** @typedef {import('@playwright/test').Page} Page */

test.skip(({ isMobile }) => !isMobile, 'phone layout');
// Without the service worker: its notice "ready to work offline" comes at any time and covers controls for 6 s.
test.use({ actionTimeout: 6000, serviceWorkers: 'block' });

/** Opens an app through the launcher and returns its window. */
async function openApp(/** @type {Page} */ page, /** @type {string} */ id) {
  await page.getByRole('navigation', { name: 'App bar' }).getByRole('button', { name: 'Apps' }).tap();
  await page.locator(`.nx-launcher [data-app="${id}"]`).filter({ visible: true }).first().tap();
  const win = page.locator(`.nx-windows .nx-window[data-app="${id}"]`);
  await expect(win).toHaveClass(/is-focused/);
  await expect(page.locator('.nx-launcher-backdrop')).toBeHidden();
  await win.evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)));
  return win;
}

/** A real finger: the browser decides itself if the movement is a scroll. Chromium only. */
async function drag(
  /** @type {Page} */ page,
  /** @type {[number, number]} */ from,
  /** @type {[number, number]} */ to,
) {
  const cdp = await page.context().newCDPSession(page);
  const send = (/** @type {'touchStart' | 'touchMove' | 'touchEnd'} */ type, /** @type {number[][]} */ points) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ x, y })) });
  await send('touchStart', [from]);
  for (let i = 1; i <= 10; i++)
    await send('touchMove', [[from[0] + ((to[0] - from[0]) * i) / 10, from[1] + ((to[1] - from[1]) * i) / 10]]);
  await send('touchEnd', []);
  await cdp.detach();
}

test('Calendar: scrolling the week with a finger creates no events', async ({ page }) => {
  await startNexus(page);
  const win = await openApp(page, 'nexus.calendar');
  await win.getByRole('button', { name: 'Week', exact: true }).tap();
  const events = win.locator('.nx-cal-timed-event');
  const before = await events.count();
  const scroller = win.locator('.nx-cal-timegrid-scroll');
  const top = () => scroller.evaluate((el) => el.scrollTop);
  await expect.poll(top).toBeGreaterThan(0); // the grid starts at 08:00
  const start = await top();
  const box = /** @type {{ x: number, y: number, width: number, height: number }} */ (await scroller.boundingBox());
  const x = box.x + box.width - 20;
  await drag(page, [x, box.y + box.height - 60], [x, box.y + 60]);
  await expect.poll(top).toBeGreaterThan(start);

  await win.locator('.nx-window-title').tap(); // the next release of a finger created the event
  await page.waitForTimeout(300);
  await expect(events).toHaveCount(before);
});

for (const [id, selector] of [
  ['nexus.paint', '.nx-paint-stage'],
  ['nexus.whiteboard', '.nx-whiteboard-viewport'],
  ['nexus.pixelart', '.nx-pixelart-canvas'],
  ['nexus.life', '.nx-life-canvas'],
  ['nexus.pathfinding', '.nx-pathfinding-canvas'],
  ['nexus.graphlab', '.nx-graphlab-svg'],
])
  test(`${id}: a finger draws the whole stroke`, async ({ page }) => {
    await startNexus(page);
    const win = await openApp(page, id);
    await page.evaluate(() => {
      const seen = /** @type {any} */ (window);
      seen.strokes = [];
      for (const type of ['pointermove', 'pointerup', 'pointercancel'])
        window.addEventListener(type, () => seen.strokes.push(type), true);
    });
    // A free point of the surface, not near a button: the browser moves a tap to a control next to it.
    const [x, y] = await win.locator(selector).evaluate((el) => {
      const free = (/** @type {number} */ px, /** @type {number} */ py) =>
        [-20, 0, 20].every((d) => el.contains(document.elementFromPoint(px + d, py + d)));
      const r = el.getBoundingClientRect();
      for (let py = Math.max(r.top, 90) + 4; py < innerHeight - 220; py += 8)
        for (let px = Math.max(r.left, 0) + 4; px < innerWidth - 40; px += 8) if (free(px, py)) return [px, py];
      return [0, 0];
    });
    expect(x, 'visible surface').toBeGreaterThan(0);
    await drag(page, [x, y], [x + 20, y + 120]);
    const strokes = await page.evaluate(() => /** @type {any} */ (window).strokes);
    expect(strokes).not.toContain('pointercancel');
    expect(strokes.at(-1)).toBe('pointerup');
  });

test('arcade games scale to the phone and follow its rotation', async ({ page }) => {
  await startNexus(page);
  const win = await openApp(page, 'nexus.pong');
  await win.getByRole('button', { name: 'Start Match' }).tap();
  const canvas = win.locator('canvas');
  // The opponent's pink paddle is at the right edge of the 800 px court.
  const pink = () =>
    canvas.evaluate((/** @type {HTMLCanvasElement} */ el) => {
      const from = Math.floor(el.width * 0.8);
      const { data } = /** @type {CanvasRenderingContext2D} */ (el.getContext('2d')).getImageData(
        from,
        0,
        el.width - from,
        el.height,
      );
      for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] < 90 && data[i + 2] > 100) return true;
      return false;
    });
  await expect.poll(pink).toBe(true);

  const fits = () =>
    canvas.evaluate((el) => {
      const [a, b] = [el, /** @type {Element} */ (el.closest('.nx-window-body'))].map((e) => e.getBoundingClientRect());
      return Math.abs(a.width - b.width) < 3 && a.bottom <= b.bottom + 1;
    });
  await expect.poll(fits).toBe(true);
  await page.setViewportSize({ width: 700, height: 360 });
  await expect.poll(fits).toBe(true);
  await page.setViewportSize({ width: 412, height: 839 });
  await expect.poll(fits).toBe(true);
});

test('the app bar works while the launcher or the notification center is open', async ({ page }) => {
  await startNexus(page);
  const bar = page.getByRole('navigation', { name: 'App bar' });
  const tap = (/** @type {string} */ name) => bar.getByRole('button', { name }).tap();
  const launcher = page.locator('.nx-launcher-backdrop');
  const center = page.locator('.nx-center-backdrop');
  const switcher = page.locator('.nx-overview');

  await tap('Apps');
  await expect(launcher).toBeVisible();
  await tap('Home');
  await expect(launcher).toBeHidden();

  await page.locator('.nx-tb-bell').tap();
  await expect(center).toBeVisible();
  await tap('Switcher');
  await expect(center).toBeHidden();
  await expect(switcher).toBeVisible();
});

test('a phone held sideways keeps the phone layout and every key can be reached', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await startNexus(page);
  await expect(page.locator('html')).toHaveAttribute('data-mobile', '');
  await expect(page.locator('.nx-dock')).toBeHidden();
  const win = await openApp(page, 'nexus.calculator');
  const bar = /** @type {{ y: number }} */ (await page.locator('.nx-mbar').boundingBox());
  for (const key of ['7', '×', '6', '=']) {
    const button = win.locator('.nx-calc-key', { hasText: key }).first();
    await button.tap(); // scrolls the sheet
    const box = /** @type {{ y: number, height: number }} */ (await button.boundingBox());
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y + 1);
  }
  await expect(win.locator('.nx-window-body')).toContainText('42');
});

test('every button in the header and tool rows of an app is on the screen', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await startNexus(page);
  /** @type {Record<string, string[]>} */
  const cut = {};
  for (const id of [
    'beatlab',
    'bookmarks',
    'budget',
    'clock',
    'devtools',
    'journal',
    'mindmap',
    'music',
    'paint',
    'present',
    'synth',
    'video',
    'whiteboard',
    'write',
  ]) {
    const win = await openApp(page, `nexus.${id}`);
    await expect(win.locator('.nx-window-body').locator('button:visible').first()).toBeVisible();
    const names = await win.locator('.nx-window-body').evaluate((body) => {
      const scrolls = (/** @type {Element | null} */ el) => {
        for (; el && el !== body; el = el.parentElement)
          if (/auto|scroll/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth) return true;
        return false;
      };
      const hidden = (/** @type {Element | null} */ el) => {
        for (; el && el !== body; el = el.parentElement) if (el.clientWidth === 0 && el.tagName === 'DIV') return true;
        return false;
      };
      return [...body.querySelectorAll('button, select')]
        .filter((el) => {
          const box = el.getBoundingClientRect();
          return box.width > 0 && box.right > innerWidth + 2 && !scrolls(el) && !hidden(el);
        })
        .map((el) => el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || el.className);
    });
    if (names.length) cut[id] = names;
  }
  expect(cut).toEqual({});
});

test('an app that scrolls to one of its parts does not push its window off the screen', async ({ page }) => {
  await startNexus(page);
  const win = await openApp(page, 'nexus.calculator');
  const x = (await win.boundingBox())?.x;
  // Turing Machine and the Calendar editor do this with scrollIntoView() and focus().
  await win
    .locator('.nx-calc-key')
    .last()
    .evaluate((el) => el.scrollIntoView({ inline: 'start' }));
  expect((await win.boundingBox())?.x).toBe(x);
});

test('Notes: there is room to read and write on a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await startNexus(page);
  const win = await openApp(page, 'nexus.notes');
  const text = win.locator('.nx-notes-editor-pane');
  await text.scrollIntoViewIfNeeded();
  const box = /** @type {{ y: number, height: number }} */ (await text.boundingBox());
  const bar = /** @type {{ y: number }} */ (await page.locator('.nx-mbar').boundingBox());
  expect(Math.min(box.y + box.height, bar.y) - box.y).toBeGreaterThan(120);
});

test('Calendar: the event editor uses the whole width and no field is cut', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startNexus(page);
  const win = await openApp(page, 'nexus.calendar');
  await win.getByRole('button', { name: 'Add', exact: true }).tap();
  const editor = win.locator('.nx-cal-inspector');
  await expect(editor).toBeVisible();
  const cut = await editor.evaluate((el) =>
    [...el.querySelectorAll('input, select, textarea, button')]
      .map((field) => field.getBoundingClientRect())
      .filter((box) => box.width && (box.left < 0 || box.right > innerWidth)),
  );
  expect(cut).toEqual([]);
  expect((await editor.boundingBox())?.width).toBeGreaterThan(370);
  await editor.locator('button').first().tap(); // close
  await expect(editor).toBeHidden();
});

test('a side panel does not squeeze the main area of an app', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await startNexus(page);
  for (const [id, main] of [
    ['automata', '.nx-automata-canvas-wrap'],
    ['circuits', '.nx-circuits-canvas-wrap'],
    ['code', '.nx-code-editor-pane'],
    ['datastructures', '.nx-ds-view-pane'],
    ['devtools', '.nx-tool-pane'],
    ['focus', '.nx-focus-timer-layout > *'],
    ['graphlab', '.nx-graphlab-canvas-wrap'],
    ['griddefense', '.nx-gd-viewport'],
    ['paint', '.nx-paint-viewport'],
    ['pathfinding', '.nx-pathfinding-grid-wrap'],
    ['pixelart', '.nx-pixelart-workspace > :last-child'],
    ['present', '.nx-present-stage'],
    ['sorting', '.nx-sorting-canvas-wrap'],
    ['turing', '.nx-turing-tape-pane'],
    ['write', '.nx-write-page'],
  ]) {
    const win = await openApp(page, `nexus.${id}`);
    const box = await win.locator(main).filter({ visible: true }).first().boundingBox();
    expect.soft(box?.width, id).toBeGreaterThan(320);
    expect.soft(box?.height, id).toBeGreaterThan(110);
    expect.soft(box?.x, id).toBeGreaterThanOrEqual(0);
  }
});

for (const [id, key] of [
  ['blockfall', 'left'],
  ['breakout', 'launch'],
  ['drifter', 'fire'],
  ['invaders', 'left'],
  ['pong', 'up'],
  ['racer', 'up'],
  ['runner', 'right'],
  ['sokoban', 'right'],
])
  test(`${id}: can be played with on-screen keys`, async ({ page }) => {
    await startNexus(page);
    const win = await openApp(page, `nexus.${id}`);
    const start = win.getByRole('button', { name: /^(Start|Launch Mission|Play campaign)/ });
    if (await start.count()) await start.first().tap();
    const button = win.getByTestId('touchpad').locator(`[data-key="${key}"]`);
    const box = /** @type {{ x: number, y: number, width: number, height: number }} */ (await button.boundingBox());
    const bar = /** @type {{ y: number }} */ (await page.locator('.nx-mbar').boundingBox());
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
    await page.evaluate(() => {
      const seen = /** @type {any} */ (window);
      seen.keys = [];
      for (const type of ['keydown', 'keyup'])
        addEventListener(type, (e) => seen.keys.push(`${type} ${/** @type {KeyboardEvent} */ (e).code}`));
    });
    await button.tap();
    const keys = await page.evaluate(() => /** @type {any} */ (window).keys);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(/^keydown /);
    expect(keys[1]).toBe(keys[0].replace('keydown', 'keyup'));
    if (id === 'sokoban') await expect(win.locator('.nx-window-body')).toContainText(/Steps\s*1/);

    // Held sideways, the keys are still on the screen without scrolling.
    await page.setViewportSize({ width: 844, height: 390 });
    const gap = async () => {
      const [pad, below] = [await button.boundingBox(), await page.locator('.nx-mbar').boundingBox()];
      return pad && below ? below.y - pad.y - pad.height : -1;
    };
    await expect.poll(gap).toBeGreaterThanOrEqual(0);
  });

test('hidden parts of an app are not drawn', async ({ page }) => {
  await startNexus(page);
  for (const [id, part] of [
    ['runner', '.nx-runner-editor-bar'],
    ['sokoban', '.nx-sk-editor-bar'],
    ['tasks', '.nx-tasks-undo-banner'],
  ])
    await expect((await openApp(page, `nexus.${id}`)).locator(part)).toBeHidden();
});

for (const [width, height] of [
  [390, 844],
  [360, 640],
])
  test(`board games fit the width of a ${width}x${height} phone`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await startNexus(page);
    for (const { id, part, variants = [''] } of [
      { id: 'match3', part: '.nx-match3-cell' },
      { id: 'solitaire', part: '.nx-sol-slot, .nx-sol-col', variants: ['klondike1', 'freecell', 'spider1'] },
      { id: 'mahjong', part: '.nx-mahjong-tile' },
      { id: 'minesweeper', part: 'button, .nx-minesweeper-cell' },
    ]) {
      const win = await openApp(page, `nexus.${id}`);
      for (const variant of variants) {
        if (variant) await win.locator('select').first().selectOption(variant);
        const parts = win.locator('.nx-window-body').locator(part);
        await expect(parts.first()).toBeVisible();
        const cut = await parts.evaluateAll(
          (els) =>
            els.map((el) => el.getBoundingClientRect()).filter((box) => box.left < 0 || box.right > innerWidth).length,
        );
        expect.soft(cut, `${id} ${variant}`).toBe(0);
      }
    }
  });

test('Minesweeper: the first column of a wide board can be reached', async ({ page }) => {
  await startNexus(page);
  const win = await openApp(page, 'nexus.minesweeper');
  await win.getByRole('button', { name: 'Expert' }).tap();
  const left = await win.locator('.nx-minesweeper-board-wrap').evaluate((wrap) => {
    wrap.scrollLeft = 0;
    return /** @type {Element} */ (wrap.querySelector('.nx-minesweeper-cell')).getBoundingClientRect().left;
  });
  expect(left).toBeGreaterThanOrEqual(0);
});

for (const [width, height] of [
  [390, 844],
  [360, 640],
])
  test(`Battleships and Nonogram: a finger can hit one cell on a ${width}x${height} phone`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await startNexus(page);
    const size = async (/** @type {import('@playwright/test').Locator} */ cell) => (await cell.boundingBox())?.width;

    const ships = await openApp(page, 'nexus.battleships');
    expect(await size(ships.locator('.nx-bs-cell').first())).toBeGreaterThan(30);
    await ships.getByTestId('bs-random').tap();
    await ships.getByTestId('bs-ready').tap();
    await expect(ships.getByTestId('bs-enemy-grid')).toBeInViewport({ ratio: 0.8 });

    const nonogram = await openApp(page, 'nexus.nonogram');
    for (const puzzle of ['0', '2', '4']) {
      await nonogram.getByTestId('ng-puzzle-select').selectOption(puzzle);
      expect(await size(nonogram.locator('.nx-ng-cell').first())).toBeGreaterThanOrEqual(26);
      const left = await nonogram.getByTestId('ng-stage').evaluate((stage) => {
        stage.scrollLeft = 0;
        return /** @type {Element} */ (stage.firstElementChild).getBoundingClientRect().left;
      });
      expect(left).toBeGreaterThanOrEqual(0);
    }
  });

test('Nonogram and the Breakout editor: a finger draws over several cells', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await startNexus(page);
  /** Drags over the first four cells of a row. */
  const dragRow = async (/** @type {import('@playwright/test').Locator} */ cells) => {
    const [from, to] = [await cells.nth(0).boundingBox(), await cells.nth(3).boundingBox()];
    if (!from || !to) throw new Error('no cells');
    expect(to.x + to.width).toBeLessThanOrEqual(360);
    const y = from.y + from.height / 2;
    await drag(page, [from.x + from.width / 2, y], [to.x + to.width / 2, y]);
  };

  const nonogram = await openApp(page, 'nexus.nonogram');
  await dragRow(nonogram.locator('.nx-ng-cell'));
  await expect(nonogram.locator('.nx-ng-cell.filled')).toHaveCount(4);

  const breakout = await openApp(page, 'nexus.breakout');
  await breakout.getByRole('button', { name: 'Level Editor' }).tap();
  const cells = breakout.locator('.nx-editor-cell');
  const color = (/** @type {number} */ i) => cells.nth(i).evaluate((el) => el.style.background);
  const empty = await color(4);
  const back = breakout.getByRole('button', { name: 'Back' });
  await expect(back).toBeInViewport({ ratio: 1 });
  await dragRow(cells);
  for (const i of [0, 1, 2, 3]) expect(await color(i)).not.toBe(empty);
  expect(await color(4)).toBe(empty);
  // A tap directly after a fast drag must still reach the button
  await back.tap();
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'OK' }).tap(); // the level is not saved
  await expect(cells).toHaveCount(0);
});

test('Reaction Trainer: the tests with buttons, an answer field and arrow keys can be played', async ({ page }) => {
  await startNexus(page);
  const win = await openApp(page, 'nexus.reaction');
  const app = win.locator('.nx-reaction-app');
  const restart = async (/** @type {string} */ name) => {
    await win.getByRole('button', { name: 'Close' }).tap();
    await expect(win).toHaveCount(0); // it saves its state first
    await openApp(page, 'nexus.reaction');
    await app.locator('.nx-reaction-card', { hasText: name }).tap();
  };

  await app.locator('.nx-reaction-card').first().tap();
  await app.locator('.nx-reaction-screen').tap(); // too soon
  await app.getByRole('button', { name: 'Try Again' }).tap();
  await expect(app).toContainText('Wait for Green');

  await restart('Number');
  const number = String(await app.locator('h1').last().textContent());
  await app.locator('.nx-reaction-answer').tap();
  await app.locator('.nx-reaction-answer').fill(number);
  await app.getByRole('button', { name: 'Submit' }).tap();
  await expect(app).toContainText('Level 2');

  await restart('Choice');
  for (let i = 0; i < 10; i++) {
    const text = await app.locator('.nx-reaction-center-content p').textContent();
    const key = String(text).split(':')[1].trim().toLowerCase();
    await app.locator(`[data-key="${key}"]`).tap();
  }
  await expect(app.locator('.nx-game-score-num')).toContainText('ms');
});

test('a new window takes the keyboard focus, and only one window is on the screen', async ({ page }) => {
  await startNexus(page);
  const focused = () => page.evaluate(() => document.activeElement?.closest('.nx-window')?.getAttribute('data-app'));
  for (const id of ['nexus.calculator', 'nexus.notes']) {
    await openApp(page, id);
    await expect.poll(focused).toBe(id);
  }
  await expect(page.locator('.nx-windows .nx-window').filter({ visible: true })).toHaveCount(1);
});

for (const [width, height] of [
  [390, 844],
  [360, 640],
])
  test(`nothing is cut or out of reach on a ${width}x${height} phone`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    await startNexus(page);
    /** @type {Record<string, string[]>} */
    const faults = {};
    for (const [id, parts] of [
      ['2048', '.nx-2048-hint'],
      ['calendar', '.nx-cal-timegrid-allday-cell'],
      ['camera', '.nx-camera-topbar select, .nx-camera-toolbar'],
      ['chess', '.nx-chess-sq'],
      ['code', '.nx-code-status-group'],
      ['datastructures', '.nx-ds-view-pane text'],
      ['files', '.nx-files-toolbar button'],
      ['monitor', '.nx-mon-note'],
      ['photos', '.nx-photos-toolbar button'],
      ['playground', '.nx-playground-console-field'],
      ['profile', '.nx-profile-xp-block, .nx-profile-tabs > *'],
      ['reaction', '.nx-reaction-title, .nx-reaction-card'],
      ['screenrecorder', '.nx-screenrecorder-preview-wrap > :first-child'],
      ['synth', '.nx-synth-key-white'],
      ['typing', '.nx-typing-key'],
    ]) {
      const win = await openApp(page, `nexus.${id}`);
      if (id === 'calendar') await win.getByRole('button', { name: 'Week', exact: true }).tap();
      const body = win.locator('.nx-window-body');
      await expect(body.locator(parts).filter({ visible: true }).first()).toBeAttached();
      const lost = await body.evaluate((app, selector) => {
        /** Walks up to the app: a scroller hides only what lies before its start, other boxes cut what sticks out. */
        const isLost = (/** @type {Element} */ el) => {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) return false;
          if (r.width > innerWidth) return true;
          let [x, y] = [true, true]; // false: a scroller already takes care of this direction
          for (
            let p = /** @type {Element} */ (el.parentElement);
            p !== app;
            p = /** @type {Element} */ (p.parentElement)
          ) {
            const [style, box] = [getComputedStyle(p), p.getBoundingClientRect()];
            const cuts = (/** @type {string} */ overflow) => /hidden|clip/.test(overflow);
            const scrolls = (/** @type {string} */ overflow) => /auto|scroll/.test(overflow);
            if (x && cuts(style.overflowX) && (r.left < box.left - 2 || r.right > box.right + 2)) return true;
            if (y && cuts(style.overflowY) && (r.top < box.top - 2 || r.bottom > box.bottom + 2)) return true;
            if (x && scrolls(style.overflowX) && p.scrollWidth > p.clientWidth) {
              if (r.left - box.left + p.scrollLeft < -2) return true;
              x = false;
            }
            if (y && scrolls(style.overflowY) && p.scrollHeight > p.clientHeight) {
              if (r.top - box.top + p.scrollTop < -2) return true;
              y = false;
            }
          }
          return x && (r.left < -2 || r.right > innerWidth + 2);
        };
        return [...app.querySelectorAll(selector)]
          .filter(isLost)
          .map((el) => `${el.getAttribute('class') ?? el.tagName} ${el.textContent?.trim().slice(0, 20)}`);
      }, parts);
      if (lost.length) faults[id] = lost;
    }
    expect(faults).toEqual({});
  });

test('an app scrolls up and down, not sideways', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await startNexus(page);
  for (const [id, scroller] of [
    ['arcade', '.nx-arcade-app'],
    ['budget', '.nx-budget-main'],
    ['colorlab', '.nx-colorlab-content'],
    ['profile', '.nx-window-body'],
  ]) {
    const win = await openApp(page, `nexus.${id}`);
    const extra = await win.locator(scroller).evaluate((el) => el.scrollWidth - el.clientWidth);
    expect.soft(extra, id).toBeLessThanOrEqual(1);
  }
});

test('the parts of an app keep their room on a small phone', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 360, height: 640 });
  await startNexus(page);
  for (const [id, part, width, height] of /** @type {[string, string, number, number][]} */ ([
    ['automata', '.nx-automata-canvas-wrap', 320, 110],
    ['circuits', '.nx-circuits-svg', 320, 110],
    ['converter', '.nx-conv-grid select', 240, 40],
    ['datastructures', '.nx-ds-view-pane', 320, 110],
    ['graphlab', '.nx-graphlab-canvas-wrap', 320, 110],
    ['pathfinding', '.nx-pathfinding-grid-wrap', 320, 110],
    ['playground', '.nx-playground-preview-container', 120, 200],
    ['recorder', '.nx-recorder-sidebar', 340, 60],
    ['sorting', '.nx-sorting-canvas-wrap', 320, 110],
    ['synth', '.nx-synth-dashboard', 320, 110],
    ['turing', '.nx-turing-tape-pane', 320, 110],
  ])) {
    const win = await openApp(page, `nexus.${id}`);
    const box = await win.locator(part).first().boundingBox();
    expect.soft(box?.width, id).toBeGreaterThan(width);
    expect.soft(box?.height, id).toBeGreaterThan(height);
    // The highlighted line of the pseudocode does not scroll the app away from its start.
    expect.soft(await win.locator('.nx-window-body').evaluate((el) => el.scrollTop), id).toBeLessThan(5);
  }
});

test('CS labs: every button is big enough for a finger', async ({ page }) => {
  test.setTimeout(90_000);
  await startNexus(page);
  for (const id of [
    'automata',
    'circuits',
    'cslab',
    'datastructures',
    'graphlab',
    'pathfinding',
    'sorting',
    'turing',
  ]) {
    const win = await openApp(page, `nexus.${id}`);
    const buttons = win.locator('.nx-cs-btn, .nx-cslab-card .nx-btn').filter({ visible: true });
    await expect(buttons.first()).toBeVisible();
    const small = await buttons.evaluateAll((els) =>
      els
        .filter((el) => Math.min(el.getBoundingClientRect().width, el.getBoundingClientRect().height) < 43.9)
        .map((el) => el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent),
    );
    expect.soft(small, id).toEqual([]);
    // The tools do not cover the first input.
    if (id === 'circuits') await win.locator('.nx-circuits-svg g', { hasText: /^A: 1$/ }).tap({ trial: true });
  }
});

test('Sheets: a finger selects a range, fills cells with the handle, and still scrolls', async ({ page }) => {
  await startNexus(page);
  const win = await openApp(page, 'nexus.sheets');
  const active = win.locator('.nx-sheets-cell.is-active');
  const selected = win.locator('.nx-sheets-cell.is-selected');
  const fives = win.locator('.nx-sheets-cell', { hasText: /^5$/ });
  const box = async () =>
    /** @type {{ x: number, y: number, width: number, height: number }} */ (await active.boundingBox());

  const a1 = await box();
  /** @type {[number, number]} */
  const middle = [a1.x + a1.width / 2, a1.y + a1.height / 2];
  await drag(page, middle, [middle[0] + a1.width, middle[1] + 2 * a1.height]);
  await expect(selected).toHaveCount(6);

  await page.waitForTimeout(500); // right after a drag, Chromium makes no click from a tap
  await page.touchscreen.tap(...middle);
  await expect(selected).toHaveCount(1);
  const formula = win.locator('.nx-sheets-formula');
  await formula.fill('5');
  await formula.press('Enter');
  await page.touchscreen.tap(...middle);
  await expect(fives).toHaveCount(1);

  /** @type {[number, number]} */
  const nextToHandle = [a1.x + a1.width - 2, a1.y + a1.height + 12];
  await page.touchscreen.tap(...nextToHandle);
  await expect(fives).toHaveCount(1); // a tap fills nothing, it selects the cell under the finger
  await expect.poll(async () => (await box()).y).toBeCloseTo(a1.y + a1.height, 0);
  await page.touchscreen.tap(...middle);
  await drag(page, nextToHandle, [nextToHandle[0], nextToHandle[1] + 2 * a1.height]);
  await expect(fives).toHaveCount(3);

  const viewport = win.locator('.nx-sheets-viewport');
  await drag(page, [middle[0] + a1.width, middle[1] + 9 * a1.height], [middle[0] + a1.width, middle[1] + a1.height]);
  await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(50);
});

test('Sheets: a tap next to the fill handle selects the cell under the finger', async ({ page }) => {
  await startNexus(page);
  const win = await openApp(page, 'nexus.sheets');
  const active = win.locator('.nx-sheets-cell.is-active');
  const box = async () => {
    const { x, y } = /** @type {{ x: number, y: number }} */ (await active.boundingBox());
    return [Math.round(x), Math.round(y)];
  };
  const a1 = /** @type {{ x: number, y: number, width: number, height: number }} */ (await active.boundingBox());
  const [right, bottom] = [a1.x + a1.width, a1.y + a1.height];
  for (const [x, y, cell] of /** @type {[number, number, [number, number]][]} */ ([
    [right + 12, a1.y + a1.height / 2, [right, a1.y]],
    [right - 12, bottom + a1.height / 2, [a1.x, bottom]],
  ])) {
    await page.touchscreen.tap(x, y);
    await expect.poll(box).toEqual(cell.map(Math.round));
    await page.touchscreen.tap(a1.x + 20, a1.y + a1.height / 2);
    await expect.poll(box).toEqual([Math.round(a1.x), Math.round(a1.y)]);
  }
});

test('Sheets: a pen fills each cell once', async ({ page }) => {
  await startNexus(page);
  const win = await openApp(page, 'nexus.sheets');
  const active = win.locator('.nx-sheets-cell.is-active');
  const fives = win.locator('.nx-sheets-cell', { hasText: /^5$/ });
  const formula = win.locator('.nx-sheets-formula');
  const a1 = /** @type {{ x: number, y: number, width: number, height: number }} */ (await active.boundingBox());
  await formula.fill('5');
  await formula.press('Enter');
  await page.touchscreen.tap(a1.x + a1.width / 2, a1.y + a1.height / 2);

  const cdp = await page.context().newCDPSession(page);
  const pen = (/** @type {'mousePressed' | 'mouseMoved' | 'mouseReleased'} */ type, /** @type {number} */ y) =>
    cdp.send('Input.dispatchMouseEvent', {
      type,
      x: a1.x + a1.width - 2,
      y,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
      pointerType: 'pen',
    });
  const handle = a1.y + a1.height + 2;
  await pen('mousePressed', handle);
  await pen('mouseMoved', handle + a1.height);
  await pen('mouseReleased', handle + 2 * a1.height);
  await expect(fives).toHaveCount(3);
  await win.getByRole('button', { name: /^Undo/ }).click();
  await expect(fives).toHaveCount(1); // a fill is one step, so a second fill would leave more
});

/** Resolves when no control and no text of the element reaches over its left or right edge. */
async function fitsAcross(/** @type {import('@playwright/test').Locator} */ el) {
  const outside = () =>
    el.evaluate((root) => {
      const { left, right } = root.getBoundingClientRect();
      return [...root.querySelectorAll('button, input, textarea, span, p, div')]
        .map((e) => ({ name: e.getAttribute('aria-label') || e.textContent, box: e.getBoundingClientRect() }))
        .filter(({ box }) => box.width && (box.left < left - 1 || box.right > right + 1))
        .map(({ name }) => name);
    });
  await expect.poll(outside).toEqual([]);
}

test('Vault: every button is in reach on a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await startNexus(page);
  const win = await openApp(page, 'nexus.vault');
  for (const field of await win.locator('input[type=password]').all()) await field.fill('Horse-9-battery!');
  await win.getByRole('button', { name: 'Save' }).tap();
  await win.getByPlaceholder('e.g. GitHub').fill('Mail');
  await win.getByPlaceholder('username or email').fill('somebody.with.a.long.name@mail.example.com');
  await win.getByRole('button', { name: 'Save' }).tap();
  await expect(win.getByRole('button', { name: 'Edit Entry' })).toBeVisible();
  await fitsAcross(win.locator('.nx-vault-toolbar'));
  for (const row of await win.locator('.nx-vault-field-val-row').all()) await fitsAcross(row);

  const dialog = page.locator('.nx-modal');
  await win.getByRole('button', { name: 'Generator' }).tap();
  await fitsAcross(dialog);
  await dialog.getByRole('button', { name: 'Copy' }).tap();
  await dialog.getByRole('button', { name: 'OK' }).tap(); // the notice "Copied"
  await expect(dialog).toHaveCount(0);
  await win.getByRole('button', { name: 'Security Audit' }).tap();
  await fitsAcross(dialog);
  await dialog.getByRole('button', { name: 'Close' }).tap();
  await expect(dialog).toHaveCount(0);
});

test('Journal: the dialogs fit on a small phone and close', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await startNexus(page);
  const win = await openApp(page, 'nexus.journal');
  const dialog = page.locator('.nx-modal');
  for (const name of ['Set Journal Password', 'Mood Analytics']) {
    await win.getByRole('button', { name }).tap();
    await fitsAcross(dialog);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

test('Calendar: the views are one row on a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await startNexus(page);
  const win = await openApp(page, 'nexus.calendar');
  const views = win.locator('.nx-cal-toolbar .nx-btn-group');
  await fitsAcross(views);
  const tops = await views.locator('.nx-btn').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
});
