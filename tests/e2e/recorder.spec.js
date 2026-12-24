// A real recording with the test tone of Chromium: the parts that are kept over a reload must not
// change the file that a normal recording gives.
import { expect, test } from '@playwright/test';
import { pressMod, startNexus } from '../helpers/nexus.js';

test.use({
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});
test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'needs the test tone of Chromium');

test('Voice Recorder keeps a recording over a reload, and a normal one knows its length', async ({ page }) => {
  test.setTimeout(60_000);
  // The length that the browser reads from the file, before anything is played.
  await page.addInitScript(() => {
    const w = /** @type {any} */ (window);
    w.lengths = [];
    addEventListener('loadedmetadata', (e) => w.lengths.push(/** @type {any} */ (e.target).duration), true);
    const { Audio } = window;
    w.Audio = function () {
      const audio = new Audio();
      audio.addEventListener('loadedmetadata', () => w.lengths.push(audio.duration));
      return audio;
    };
  });
  await startNexus(page);
  await page.keyboard.press('Escape');
  await pressMod(page, 'k');
  await page.locator('.nx-palette-input').fill('Voice Recorder');
  await page.locator('.nx-palette-list').getByRole('option', { name: 'Voice Recorder' }).first().click();
  await page.getByTitle('Record', { exact: true }).click();
  await page.getByTitle('Add Bookmark').click({ delay: 500 });
  await page.waitForTimeout(5000);
  await page.reload();

  const items = page.locator('.nx-recorder-item');
  await expect(items).toHaveCount(1, { timeout: 15_000 });
  await items.click();
  await expect(page.locator('.nx-recorder-trim-panel button', { hasText: '00:0' })).toHaveCount(1);
  await expect(page.locator('.nx-recorder-trim-panel')).toContainText(/\/ 00:0[3-6]/);

  await page.getByTitle('Record', { exact: true }).click();
  await page.waitForTimeout(3000);
  await page.getByTitle('Stop', { exact: true }).click();
  await expect(items).toHaveCount(2);
  await page.evaluate(() => /** @type {any} */ ((window).lengths = []));
  await items.first().click();
  await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).lengths[0])).toBeGreaterThan(2);
  expect(await page.evaluate(() => /** @type {any} */ (window).lengths[0])).toBeLessThan(5);

  await page.reload();
  await expect(items).toHaveCount(2);
  await page.waitForTimeout(500);
  await expect(items).toHaveCount(2); // the parts of the finished recording are gone
});
