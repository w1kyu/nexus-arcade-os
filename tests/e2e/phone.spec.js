// @ts-check
// Phone screen and touch: faults found in the phone audit. Runs in the `web-mobile` project only.
import { expect, test } from '@playwright/test';
import { startNexus } from '../helpers/nexus.js';

/** @typedef {import('@playwright/test').Page} Page */

test.skip(({ isMobile }) => !isMobile, 'phone layout');
test.use({ actionTimeout: 6000 });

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
