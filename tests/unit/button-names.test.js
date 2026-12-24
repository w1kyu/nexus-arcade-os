// @vitest-environment jsdom
// A button that shows only an icon needs a name for screen readers.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { builtInApps } from '../../src/apps/index.js';
import { bootAllApps, stubBrowserGaps } from '../helpers/all-apps.js';

let system;
beforeEach(async () => {
  stubBrowserGaps();
  ({ system } = await bootAllApps());
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await system?.stop();
  document.body.innerHTML = '';
});

it('every button of every app has a name', async () => {
  await system.vfs.writeFile(`${system.vfs.home}/Pictures/a.png`, 'image'); // a photo has a favorite button
  const nameless = [];
  for (const { id } of builtInApps) {
    const instance = await system.lifecycle.launch(id);
    await new Promise((done) => setTimeout(done, 20)); // first data
    for (const el of document.querySelectorAll('button, [role="button"]')) {
      const name = ['aria-label', 'aria-labelledby', 'title'].map((a) => el.getAttribute(a)).join('') + el.textContent;
      if (!name.trim()) nameless.push(`${id}: ${el.outerHTML.slice(0, 160)}`);
    }
    await system.lifecycle.close(instance, { force: true });
  }
  expect(nameless).toEqual([]);
}, 60_000);
