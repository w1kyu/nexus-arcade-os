import { expect, test } from '@playwright/test';
import { openAppFromPalette, startNexus } from '../helpers/nexus.js';

// Scrollbars that take space, as on Windows and Linux. The browser takes this option only for a whole file.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('Sheets: opening draws the grid once', async ({ page }) => {
  await startNexus(page);
  await page.keyboard.press('Escape');
  await page.addStyleTag({ content: '.nx-sheets-viewport::-webkit-scrollbar { width: 15px; height: 15px }' });
  await page.evaluate(() => {
    const drawn = /** @type {any} */ (window.drawn = []);
    new MutationObserver((changes) => {
      // Every drawing of the grid makes a new corner.
      for (const { addedNodes } of changes)
        for (const node of addedNodes)
          if (/** @type {Element} */ (node).className === 'nx-sheets-corner') drawn.push(node);
    }).observe(document.body, { childList: true, subtree: true });
  });
  const win = await openAppFromPalette(page, 'Nexus Sheets', 'nexus.sheets');
  await win.locator('.nx-sheets-formula').click(); // waits until the window stands still
  expect(await page.evaluate(() => /** @type {any} */ (window).drawn.length)).toBe(1);
});
