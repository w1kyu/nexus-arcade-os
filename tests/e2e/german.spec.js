// @ts-check
// Opens every app in German and looks for a missing text: the interface shows its key then ("list.empty").
import { existsSync, readdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { collectErrors, startNexus } from '../helpers/nexus.js';

test.use({ locale: 'de-DE' });
test.skip(({ isMobile, browserName }) => isMobile || browserName !== 'chromium', 'the texts are the same everywhere');

const APPS = new URL('../../src/apps/', import.meta.url);
const folders = readdirSync(APPS).filter((folder) => existsSync(new URL(`${folder}/manifest.js`, APPS)));

for (const half of [0, 1])
  test(`no app shows a raw text key in German (${half + 1}/2)`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await startNexus(page);
    await page.keyboard.press('Escape');
    await page.locator('.nx-windows [data-app="nexus.welcome"] [data-action="close"]').click();
    /** @type {string[]} */
    const raw = [];
    for (const folder of folders.filter((_, i) => i % 2 === half)) {
      const { default: app } = await import(new URL(`${folder}/manifest.js`, APPS).href);
      await page.keyboard.press('Control+k');
      const input = page.locator('.nx-palette-input');
      await expect(input).toBeFocused();
      await input.fill(app.name.de);
      await page.locator('.nx-palette-list').getByRole('option', { name: app.name.de }).first().click();
      const win = page.locator(`.nx-windows .nx-window[data-app="${app.id}"]`);
      await expect(win.locator('.nx-window-body > *').first()).toBeAttached();
      const found = await win.evaluate((el) => {
        const texts = [];
        for (const n of [el, ...el.querySelectorAll('*')]) {
          for (const name of ['placeholder', 'title', 'aria-label', 'data-tooltip']) texts.push(n.getAttribute(name));
          for (const child of n.childNodes) if (child.nodeType === Node.TEXT_NODE) texts.push(child.nodeValue);
        }
        const key = /^[a-z]\w*(\.\w+)+$/;
        const file = /\.(js|css|html|svg|png|md|txt|json|csv)$/;
        return texts.map((s) => s?.trim() ?? '').filter((s) => key.test(s) && !file.test(s));
      });
      raw.push(...found.map((s) => `${folder}: ${s}`));
      await win.locator('[data-action="close"]').first().click();
      await expect(win).toHaveCount(0);
    }
    expect(raw).toEqual([]);
    expect(errors).toEqual([]);
  });
